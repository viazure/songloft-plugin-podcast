/**
 * Full plugin backup / restore.
 *
 * Export writes one JSON document with a format id, version, timestamp and
 * checksum. Import validates the whole document before touching storage,
 * keeps a pre-import copy when current data is still readable, and leaves
 * layout v2 in the ready state so migration cannot restore a stale
 * subscriptions_pre_split blob over the imported data.
 */

import { stableHash } from "./hash";
import { invalidateListeningSessionMemory } from "./listeningLog";
import {
  invalidateSubscriptionMemoryCache,
  LISTENING_LOG_KEY,
  LISTENING_SESSIONS_KEY,
  withStorageLock,
} from "./store";
import {
  SUBS_KEY,
  SUBS_LAYOUT_KEY,
  SUBS_PRE_SPLIT_KEY,
  subEpisodesKey,
} from "./subscriptionSplit";

export const BACKUP_FORMAT = "songloft-podcast-backup";
export const BACKUP_FORMAT_VERSION = 1;
export const PRE_IMPORT_PREFIX = "pre_import_";

const SETTINGS_KEY = "settings";
const PROGRESS_KEY = "progress";
const FAVORITES_KEY = "favorites";
const HISTORY_KEY = "play_history";
const EPISODES_PREFIX = "sub_episodes_";

const CORE_KEYS = [
  SUBS_KEY,
  SUBS_LAYOUT_KEY,
  SUBS_PRE_SPLIT_KEY,
  PROGRESS_KEY,
  HISTORY_KEY,
  FAVORITES_KEY,
  SETTINGS_KEY,
  LISTENING_LOG_KEY,
  LISTENING_SESSIONS_KEY,
] as const;

export type BackupData = {
  subscriptions: unknown;
  subscriptions_layout: unknown;
  progress: unknown;
  play_history: unknown;
  favorites: unknown;
  settings: unknown;
  listening_log: unknown;
  listening_sessions: unknown;
  [episodeKey: string]: unknown;
};

export type BackupDocument = {
  format: string;
  formatVersion: number;
  exportedAt: string;
  data: BackupData;
  checksum: string;
};

export type BackupExportResult =
  | {
      ok: true;
      filename: string;
      exportedAt: string;
      content: string;
    }
  | { ok: false; error: string };

export type BackupImportResult =
  | {
      ok: true;
      imported: true;
      subscriptionCount: number;
      preImportSaved: boolean;
    }
  | {
      ok: false;
      error: string;
      needsConfirm?: boolean;
      validated?: boolean;
    };

type StorageLike = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete?(key: string): Promise<void>;
  keys?(): Promise<string[]>;
};

function storage(): StorageLike {
  return songloft.storage as StorageLike;
}

/**
 * Backup checksums use the host's native digest. The public crypto object
 * exposes SHA-256 as sha256Bytes (UTF-8 string in, hex out) and MD5 as md5.
 * __go_crypto_sha256 is the same native SHA-256 without the hex round trip.
 */
export const BACKUP_CHECKSUM_PREFIX = "sha256:";
/** Legacy unprefixed FNV-1a checksums above this canonical length are refused. */
export const LEGACY_FNV_MAX_CANONICAL_CHARS = 2 * 1024 * 1024;

const MISSING_DIGEST_ERROR = "宿主未提供原生摘要接口，无法计算备份校验值";

type DigestAlgo = "sha256" | "md5";

function lowerHex(value: unknown, length: number): string {
  const hex = typeof value === "string" ? value.trim().toLowerCase() : "";
  return hex.length === length && /^[0-9a-f]+$/.test(hex) ? hex : "";
}

function hostCrypto(): Record<string, unknown> | null {
  const c = (globalThis as { crypto?: unknown }).crypto;
  return c && typeof c === "object" ? (c as Record<string, unknown>) : null;
}

function hostSha256(input: string): string | null {
  const c = hostCrypto();
  if (c && typeof c.sha256Bytes === "function") {
    const out = (c.sha256Bytes as (s: string) => unknown).call(c, input);
    if (typeof out === "string") return lowerHex(out, 64) || null;
    if (out && typeof out === "object") {
      const buf = out as { _hex?: unknown; toString?: (fmt?: string) => string };
      if (typeof buf._hex === "string") return lowerHex(buf._hex, 64) || null;
      if (typeof buf.toString === "function") return lowerHex(buf.toString("hex"), 64) || null;
    }
    return null;
  }
  const bridge = (globalThis as { __go_crypto_sha256?: unknown }).__go_crypto_sha256;
  if (typeof bridge === "function") {
    return lowerHex((bridge as (s: string) => unknown)(input), 64) || null;
  }
  return null;
}

function hostMd5(input: string): string | null {
  const c = hostCrypto();
  if (c && typeof c.md5 === "function") {
    return lowerHex((c.md5 as (s: string) => unknown).call(c, input), 32) || null;
  }
  return null;
}

/**
 * Node/Vitest only. The plugin bundle cannot ship node:crypto (the builder rejects
 * Node builtins), so the test setup installs a node:crypto backed digest here.
 * QuickJS has no process.versions.node, so this is never consulted on the host.
 */
type BackupTestDigest = (algo: DigestAlgo, input: string) => string;

function nodeTestDigest(): BackupTestDigest | null {
  const proc = (globalThis as { process?: { versions?: { node?: string }; env?: Record<string, string | undefined> } }).process;
  if (!proc || !proc.versions || !proc.versions.node) return null;
  if (!proc.env || !(proc.env.VITEST || proc.env.NODE_ENV === "test")) return null;
  const fn = (globalThis as { __podcastBackupNodeDigest?: unknown }).__podcastBackupNodeDigest;
  return typeof fn === "function" ? (fn as BackupTestDigest) : null;
}

/** Test hook: forces the "no native digest" path so the explicit error can be asserted. */
function nativeDigestDisabledForTests(): boolean {
  return (globalThis as { __podcastBackupDisableNativeDigest?: unknown }).__podcastBackupDisableNativeDigest === true;
}

function nativeDigest(algo: DigestAlgo, input: string): string {
  if (!nativeDigestDisabledForTests()) {
    const fromHost = algo === "sha256" ? hostSha256(input) : hostMd5(input);
    if (fromHost) return fromHost;
    const fromNode = nodeTestDigest();
    if (fromNode) {
      const hex = lowerHex(fromNode(algo, input), algo === "sha256" ? 64 : 32);
      if (hex) return hex;
    }
  }
  throw new Error(MISSING_DIGEST_ERROR);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

function canonicalPayload(doc: {
  format: string;
  formatVersion: number;
  exportedAt: string;
  data: unknown;
}): string {
  return stableStringify({
    format: doc.format,
    formatVersion: doc.formatVersion,
    exportedAt: doc.exportedAt,
    data: doc.data,
  });
}

/** New exports: "sha256:" + 64 lowercase hex. Never falls back to the JS FNV-1a hash. */
function checksumPayload(doc: {
  format: string;
  formatVersion: number;
  exportedAt: string;
  data: unknown;
}): string {
  return BACKUP_CHECKSUM_PREFIX + nativeDigest("sha256", canonicalPayload(doc));
}

function verifyChecksum(
  checksum: string,
  doc: { format: string; formatVersion: number; exportedAt: string; data: unknown }
): { ok: true } | { ok: false; error: string } {
  const damaged = "备份内容已损坏（校验值不符），已拒绝导入";
  const sha = /^sha256:([0-9a-f]{64})$/.exec(checksum);
  const md5 = sha ? null : /^md5:([0-9a-f]{32})$/.exec(checksum);
  const legacy = !sha && !md5 && /^[0-9a-f]{16}$/.test(checksum);
  if (!sha && !md5 && !legacy) {
    return { ok: false, error: "备份校验值格式无法识别，已拒绝导入" };
  }
  const canonical = canonicalPayload(doc);
  if (legacy) {
    if (canonical.length > LEGACY_FNV_MAX_CANONICAL_CHARS) {
      return {
        ok: false,
        error: "这是旧版校验格式的备份，且体积过大，旧版校验会超时，已拒绝导入。请用新版重新导出后再导入",
      };
    }
    const a = stableHash(canonical, 16);
    return a === checksum ? { ok: true } : { ok: false, error: damaged };
  }
  let actual: string;
  try {
    actual = sha ? nativeDigest("sha256", canonical) : nativeDigest("md5", canonical);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : MISSING_DIGEST_ERROR };
  }
  const expected = sha ? sha[1] : md5![1];
  return actual === expected ? { ok: true } : { ok: false, error: damaged };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseStored(raw: unknown): { ok: true; value: unknown } | { ok: false } {
  if (raw == null) return { ok: true, value: null };
  if (typeof raw === "string") {
    if (!raw.trim()) return { ok: false };
    try {
      return { ok: true, value: JSON.parse(raw) };
    } catch {
      return { ok: false };
    }
  }
  return { ok: true, value: raw };
}

function storedEquals(actual: unknown, expected: unknown): boolean {
  // Same reference (in-memory stores) — still reject unreadable strings.
  if (actual === expected) return parseStored(actual).ok;
  // Host storage keeps the exact JSON text it was given; identical text is identical data.
  if (typeof actual === "string" && typeof expected === "string" && actual === expected) {
    return parseStored(actual).ok;
  }
  const left = parseStored(actual);
  const right = parseStored(expected);
  if (!left.ok || !right.ok) return false;
  if (left.value === right.value) return true;
  // Key order preserved by JSON round trips: plain stringify is a cheap positive check.
  // A mismatch falls through to the order-independent comparison, so semantics stay the same.
  try {
    if (JSON.stringify(left.value) === JSON.stringify(right.value)) return true;
  } catch {
    /* fall through */
  }
  return stableStringify(left.value) === stableStringify(right.value);
}

async function storageDelete(key: string): Promise<void> {
  const s = storage();
  if (typeof s.delete === "function") {
    await s.delete(key);
    return;
  }
  await s.set(key, null);
}

async function listKeys(): Promise<string[]> {
  const s = storage();
  if (typeof s.keys === "function") {
    const keys = await s.keys();
    return Array.isArray(keys) ? keys.map(String) : [];
  }
  return [];
}

function episodeKeysFromSubscriptions(subscriptions: unknown): string[] {
  if (!Array.isArray(subscriptions)) return [];
  const keys: string[] = [];
  for (const row of subscriptions) {
    if (!row || typeof row !== "object") continue;
    const id = typeof (row as { id?: unknown }).id === "string" ? (row as { id: string }).id.trim() : "";
    if (!id) continue;
    try {
      keys.push(subEpisodesKey(id));
    } catch {
      /* skip invalid ids */
    }
  }
  return keys;
}

function backupFilename(exportedAt: string): string {
  const stamp = exportedAt.slice(0, 10).replace(/-/g, "") || "backup";
  return `podcast-backup-${stamp}.json.gz`;
}

function invalidateCaches(): void {
  invalidateSubscriptionMemoryCache();
  invalidateListeningSessionMemory();
}

async function readCurrentKeys(): Promise<string[]> {
  const keys = new Set<string>(CORE_KEYS);
  for (const key of await listKeys()) {
    if (key.startsWith(EPISODES_PREFIX) && !key.startsWith(PRE_IMPORT_PREFIX)) keys.add(key);
  }
  const subsRaw = await storage().get(SUBS_KEY);
  const parsed = parseStored(subsRaw);
  if (parsed.ok) {
    for (const key of episodeKeysFromSubscriptions(parsed.value)) keys.add(key);
  }
  return Array.from(keys);
}

async function currentDataReadable(): Promise<boolean> {
  let keys: string[];
  try {
    keys = await readCurrentKeys();
  } catch {
    return false;
  }
  for (const key of keys) {
    if (key === SUBS_PRE_SPLIT_KEY) continue;
    let raw: unknown;
    try {
      raw = await storage().get(key);
    } catch {
      return false;
    }
    if (raw == null || raw === "") {
      if (key === SUBS_KEY && raw === "") return false;
      continue;
    }
    if (!parseStored(raw).ok) return false;
  }
  let subsRaw: unknown;
  try {
    subsRaw = await storage().get(SUBS_KEY);
  } catch {
    return false;
  }
  const subs = parseStored(subsRaw);
  if (!subs.ok) return false;
  if (subs.value != null && !Array.isArray(subs.value)) return false;
  return true;
}

async function savePreImportSnapshot(): Promise<boolean> {
  if (!(await currentDataReadable())) return false;
  const keys = await readCurrentKeys();
  const manifest: string[] = [];
  for (const key of keys) {
    const raw = await storage().get(key);
    if (raw == null) continue;
    // storage.set serialises immediately; the host keeps its own copy.
    await storage().set(`${PRE_IMPORT_PREFIX}${key}`, raw);
    const check = await storage().get(`${PRE_IMPORT_PREFIX}${key}`);
    if (!storedEquals(check, raw) && check !== raw) {
      throw new Error("导入前副本写入失败");
    }
    manifest.push(key);
  }
  await storage().set(`${PRE_IMPORT_PREFIX}manifest`, manifest);
  return true;
}

async function restorePreImportSnapshot(): Promise<void> {
  const manifestRaw = await storage().get(`${PRE_IMPORT_PREFIX}manifest`);
  const parsed = parseStored(manifestRaw);
  const manifest = parsed.ok && Array.isArray(parsed.value) ? parsed.value.map(String) : [];
  const currentKeys = await readCurrentKeys();
  const keep = new Set(manifest);

  for (const key of currentKeys) {
    if (keep.has(key)) continue;
    if (CORE_KEYS.includes(key as (typeof CORE_KEYS)[number]) || key.startsWith(EPISODES_PREFIX)) {
      await storageDelete(key);
    }
  }

  for (const key of manifest) {
    const raw = await storage().get(`${PRE_IMPORT_PREFIX}${key}`);
    if (raw == null) await storageDelete(key);
    else await storage().set(key, raw);
  }
  invalidateCaches();
}

function collectEpisodeMap(data: Record<string, unknown>): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!key.startsWith(EPISODES_PREFIX)) continue;
    if (!Array.isArray(value)) {
      throw new Error(`备份里的 ${key} 不是单集列表`);
    }
    out[key] = value;
  }
  return out;
}

function splitEmbeddedEpisodes(subscriptions: unknown[]): {
  metas: unknown[];
  episodes: Record<string, unknown[]>;
} {
  const metas: unknown[] = [];
  const episodes: Record<string, unknown[]> = {};
  for (const row of subscriptions) {
    if (!row || typeof row !== "object") {
      metas.push(row);
      continue;
    }
    const rec = row as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    const embedded = Array.isArray(rec.episodes) ? rec.episodes : null;
    if (id && embedded) {
      episodes[subEpisodesKey(id)] = embedded;
    }
    const { episodes: _drop, ...meta } = rec;
    metas.push({
      ...meta,
      episodeCount:
        embedded && embedded.length
          ? embedded.length
          : Math.max(0, Math.floor(Number(rec.episodeCount) || 0)),
    });
  }
  return { metas, episodes };
}

export function validateBackupText(text: string): { ok: true; backup: BackupDocument } | { ok: false; error: string } {
  const raw = String(text ?? "");
  if (!raw.trim()) return { ok: false, error: "需要备份文本" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "备份文件不是有效的 JSON，已拒绝导入" };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: "这不是本插件的备份文件" };
  }
  if (parsed.format !== BACKUP_FORMAT) {
    return { ok: false, error: "这不是本插件的备份文件" };
  }
  if (parsed.formatVersion !== BACKUP_FORMAT_VERSION) {
    return { ok: false, error: "备份格式版本不受支持，已拒绝导入" };
  }
  if (typeof parsed.exportedAt !== "string" || !parsed.exportedAt.trim()) {
    return { ok: false, error: "备份缺少导出时间，已拒绝导入" };
  }
  if (typeof parsed.checksum !== "string" || !parsed.checksum.trim()) {
    return { ok: false, error: "备份缺少校验值，内容可能已损坏" };
  }
  if (!isPlainObject(parsed.data)) {
    return { ok: false, error: "备份内容不完整，已拒绝导入" };
  }

  const verdict = verifyChecksum(parsed.checksum, {
    format: String(parsed.format),
    formatVersion: Number(parsed.formatVersion),
    exportedAt: String(parsed.exportedAt),
    data: parsed.data,
  });
  if (!verdict.ok) return verdict;

  const data = parsed.data;
  if (!Array.isArray(data.subscriptions)) {
    return { ok: false, error: "备份缺少订阅名单，已拒绝导入" };
  }
  if (data.progress != null && !isPlainObject(data.progress) && !Array.isArray(data.progress)) {
    return { ok: false, error: "备份里的进度数据格式异常，已拒绝导入" };
  }
  if (data.play_history != null && !Array.isArray(data.play_history)) {
    return { ok: false, error: "备份里的收听历史格式异常，已拒绝导入" };
  }
  if (data.favorites != null && !Array.isArray(data.favorites)) {
    return { ok: false, error: "备份里的收藏格式异常，已拒绝导入" };
  }
  if (data.settings != null && !isPlainObject(data.settings)) {
    return { ok: false, error: "备份里的设置格式异常，已拒绝导入" };
  }
  if (data.listening_log != null && !Array.isArray(data.listening_log)) {
    return { ok: false, error: "备份里的收听流水格式异常，已拒绝导入" };
  }
  if (data.listening_sessions != null && !isPlainObject(data.listening_sessions)) {
    return { ok: false, error: "备份里的收听会话格式异常，已拒绝导入" };
  }
  try {
    collectEpisodeMap(data);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "备份里的单集数据格式异常，已拒绝导入" };
  }

  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      exportedAt: String(parsed.exportedAt),
      data: data as BackupData,
      checksum: String(parsed.checksum),
    },
  };
}

async function readExportValue(key: string, fallback: unknown): Promise<unknown> {
  const raw = await storage().get(key);
  if (raw == null || raw === "") return fallback;
  const parsed = parseStored(raw);
  if (!parsed.ok) throw new Error(`当前数据无法读取（${key}）`);
  return parsed.value == null ? fallback : parsed.value;
}

export async function exportBackup(): Promise<BackupExportResult> {
  try {
    // Only the storage snapshot is taken under the lock; canonicalisation,
    // digest and serialisation run after it is released.
    const snapshot = await withStorageLock(SUBS_KEY, async (): Promise<
      { ok: true; data: BackupData } | { ok: false; error: string }
    > => {
      const subsRaw = await storage().get(SUBS_KEY);
      if (subsRaw === "") {
        return { ok: false, error: "当前订阅数据无法读取，不能导出备份" };
      }
      const subscriptions = await readExportValue(SUBS_KEY, []);
      if (!Array.isArray(subscriptions)) {
        return { ok: false, error: "当前订阅数据无法读取，不能导出备份" };
      }

      const data: BackupData = {
        subscriptions,
        subscriptions_layout: await readExportValue(SUBS_LAYOUT_KEY, { version: 2, state: "ready" }),
        progress: await readExportValue(PROGRESS_KEY, {}),
        play_history: await readExportValue(HISTORY_KEY, []),
        favorites: await readExportValue(FAVORITES_KEY, []),
        settings: await readExportValue(SETTINGS_KEY, {}),
        listening_log: await readExportValue(LISTENING_LOG_KEY, []),
        listening_sessions: await readExportValue(LISTENING_SESSIONS_KEY, {}),
      };

      const episodeKeys = new Set<string>(episodeKeysFromSubscriptions(subscriptions));
      for (const key of await listKeys()) {
        if (key.startsWith(EPISODES_PREFIX) && !key.startsWith(PRE_IMPORT_PREFIX)) episodeKeys.add(key);
      }
      for (const key of episodeKeys) {
        const raw = await storage().get(key);
        if (raw == null || raw === "") {
          data[key] = [];
          continue;
        }
        const parsed = parseStored(raw);
        if (!parsed.ok || !Array.isArray(parsed.value)) {
          return { ok: false, error: `当前单集数据无法读取（${key}），不能导出备份` };
        }
        data[key] = parsed.value;
      }
      return { ok: true, data };
    });
    if (!snapshot.ok) return snapshot;
    // The lock chain hands off through a few promise jobs; a macrotask lets every
    // writer already queued on the lock run before the CPU-heavy steps below.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const data = snapshot.data;
    const exportedAt = new Date().toISOString();
    const unsigned = {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      exportedAt,
      data,
    };
    const backup: BackupDocument = {
      ...unsigned,
      checksum: checksumPayload(unsigned),
    };
    return {
      ok: true,
      filename: backupFilename(exportedAt),
      exportedAt,
      content: JSON.stringify(backup, null, 2),
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "导出备份失败" };
  }
}

function normalizeImportData(backup: BackupDocument): {
  writes: Record<string, unknown>;
  episodeKeys: string[];
} {
  const data = backup.data;
  // The parsed backup is not reused after import, and storage.set serialises
  // synchronously, so the write set can reference the parsed data directly.
  let subscriptions: unknown = data.subscriptions;
  let episodes = collectEpisodeMap(data as Record<string, unknown>);

  if (Array.isArray(subscriptions)) {
    const hasEmbedded = subscriptions.some(
      (row) =>
        row &&
        typeof row === "object" &&
        Array.isArray((row as { episodes?: unknown }).episodes) &&
        ((row as { episodes: unknown[] }).episodes.length > 0)
    );
    if (hasEmbedded) {
      const split = splitEmbeddedEpisodes(subscriptions);
      subscriptions = split.metas;
      episodes = { ...split.episodes, ...episodes };
    } else {
      subscriptions = subscriptions.map((row) => {
        if (!row || typeof row !== "object") return row;
        const rec = row as Record<string, unknown>;
        const { episodes: _drop, ...meta } = rec;
        return meta;
      });
    }
  }

  const writes: Record<string, unknown> = {
    [SUBS_KEY]: subscriptions,
    [SUBS_LAYOUT_KEY]: { version: 2, state: "ready" },
    [PROGRESS_KEY]: data.progress == null ? {} : data.progress,
    [HISTORY_KEY]: data.play_history == null ? [] : data.play_history,
    [FAVORITES_KEY]: data.favorites == null ? [] : data.favorites,
    [SETTINGS_KEY]: data.settings == null ? {} : data.settings,
    [LISTENING_LOG_KEY]: data.listening_log == null ? [] : data.listening_log,
    [LISTENING_SESSIONS_KEY]: data.listening_sessions == null ? {} : data.listening_sessions,
  };

  const episodeKeys = Object.keys(episodes);
  for (const key of episodeKeys) writes[key] = episodes[key];

  if (Array.isArray(subscriptions)) {
    for (const key of episodeKeysFromSubscriptions(subscriptions)) {
      if (!(key in writes)) {
        writes[key] = [];
        episodeKeys.push(key);
      }
    }
  }

  return { writes, episodeKeys: Array.from(new Set(episodeKeys)) };
}

async function writeAndVerify(writes: Record<string, unknown>, episodeKeys: string[]): Promise<void> {
  // Mark layout ready before rewriting subscriptions so a concurrent load
  // cannot restore subscriptions_pre_split over the imported metas.
  await storage().set(SUBS_LAYOUT_KEY, writes[SUBS_LAYOUT_KEY]);

  const existingEpisodeKeys = new Set<string>();
  for (const key of await listKeys()) {
    if (key.startsWith(EPISODES_PREFIX) && !key.startsWith(PRE_IMPORT_PREFIX)) existingEpisodeKeys.add(key);
  }
  const parsedSubs = writes[SUBS_KEY];
  for (const key of episodeKeysFromSubscriptions(parsedSubs)) existingEpisodeKeys.add(key);

  const keepEpisodes = new Set(episodeKeys);
  for (const key of existingEpisodeKeys) {
    if (!keepEpisodes.has(key)) await storageDelete(key);
  }

  for (const [key, value] of Object.entries(writes)) {
    if (key === SUBS_LAYOUT_KEY) continue;
    await storage().set(key, value);
  }

  // subscriptions_pre_split is left untouched: layout is written as ready
  // before subscriptions, so migration never reads it, and it stays available
  // as the older recovery copy.
  for (const [key, value] of Object.entries(writes)) {
    const raw = await storage().get(key);
    if (!storedEquals(raw, value)) {
      throw new Error(`导入后回读校验失败（${key}）`);
    }
  }

  const leftover = (await listKeys()).filter(
    (key) => key.startsWith(EPISODES_PREFIX) && !key.startsWith(PRE_IMPORT_PREFIX) && !keepEpisodes.has(key)
  );
  if (leftover.length) {
    throw new Error("导入后仍有多余的单集数据，已中止");
  }

  const layout = parseStored(await storage().get(SUBS_LAYOUT_KEY));
  if (
    !layout.ok ||
    !isPlainObject(layout.value) ||
    layout.value.version !== 2 ||
    layout.value.state !== "ready"
  ) {
    throw new Error("导入后存储布局未能保持就绪");
  }
}

export async function importBackup(text: string, confirmed: boolean): Promise<BackupImportResult> {
  const validated = validateBackupText(text);
  if (!validated.ok) return validated;

  if (confirmed !== true) {
    return {
      ok: false,
      needsConfirm: true,
      validated: true,
      error: "导入会覆盖当前数据，请确认后再导入",
    };
  }

  return withStorageLock(SUBS_KEY, async () => {
    let preImportSaved = false;
    try {
      preImportSaved = await savePreImportSnapshot();
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : "保存导入前副本失败，已取消导入",
      };
    }

    const { writes, episodeKeys } = normalizeImportData(validated.backup);
    try {
      await writeAndVerify(writes, episodeKeys);
      invalidateCaches();
      const subs = writes[SUBS_KEY];
      return {
        ok: true,
        imported: true,
        subscriptionCount: Array.isArray(subs) ? subs.length : 0,
        preImportSaved,
      };
    } catch (e) {
      if (preImportSaved) {
        try {
          await restorePreImportSnapshot();
        } catch {
          /* best-effort rollback */
        }
      }
      invalidateCaches();
      return {
        ok: false,
        error: e instanceof Error ? `导入失败：${e.message}` : "导入失败",
      };
    }
  });
}

export function readBackupImportText(body: Record<string, unknown>): string {
  if (typeof body.text === "string") return body.text;
  if (typeof body.backup === "string") return body.backup;
  if (isPlainObject(body.backup)) return JSON.stringify(body.backup);
  if (body.format === BACKUP_FORMAT) return JSON.stringify(body);
  return "";
}
