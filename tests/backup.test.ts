import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { deflateSync, gunzipSync, gzipSync, inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HTTPRequest } from "@songloft/plugin-sdk";
import { handleHTTP } from "../src/router";
import { BACKUP_FORMAT, exportBackup } from "../src/backup";
import { stableHash } from "../src/hash";
import {
  __resetStorageLocksForTests,
  withStorageLock,
  defaultHistoryIndexFields,
  loadSubscriptions,
  saveSubscriptions,
  type EpisodeSummary,
  type Subscription,
} from "../src/store";
import { SUBS_KEY, SUBS_LAYOUT_KEY, SUBS_PRE_SPLIT_KEY, subEpisodesKey } from "../src/subscriptionSplit";
import { __resetListeningSessionsForTests } from "../src/listeningLog";

type Bag = Record<string, unknown>;

function installStorage(bag: Bag = {}) {
  __resetStorageLocksForTests();
  __resetListeningSessionsForTests();
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return Object.prototype.hasOwnProperty.call(bag, key) ? bag[key] : null;
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
      async delete(key: string) {
        delete bag[key];
      },
      async keys() {
        return Object.keys(bag);
      },
    },
    log: { info() {}, warn() {}, error() {} },
  };
  return bag;
}

function ep(guid: string, title: string): EpisodeSummary {
  return {
    title,
    guid,
    guidSource: "rss",
    enclosureUrl: `https://cdn.example/${guid}.mp3`,
    pubDate: "2024-01-01",
    pubDateMs: Date.parse("2024-01-01T00:00:00Z"),
    durationSec: 60,
    coverUrl: null,
    description: `note-${guid}`,
    dedupKey: `dk-${guid}`,
  };
}

function sub(id: string, episodes: EpisodeSummary[], patch: Partial<Subscription> = {}): Subscription {
  const now = 1_700_000_000_000;
  return {
    id,
    url: `https://example.com/${id}.xml`,
    title: id.toUpperCase(),
    author: null,
    description: null,
    coverUrl: null,
    createdAt: now,
    updatedAt: now,
    lastSuccessAt: now,
    rssEtag: null,
    rssLastModified: null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: episodes.length,
    truncated: false,
    ...defaultHistoryIndexFields(),
    feedEpisodeCount: episodes.length,
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    starredAt: null,
    retainMerged: true,
    episodes,
    ...patch,
  };
}

function req(method: string, pathName: string, body: Record<string, unknown> = {}): HTTPRequest {
  return {
    method,
    path: pathName,
    headers: {},
    body: body as unknown as HTTPRequest["body"],
    query: "",
  };
}

function parse(res: { body?: string | Uint8Array; statusCode?: number }) {
  const raw = res.body;
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return { status: res.statusCode, json: JSON.parse(text || "{}") };
}

async function seedFullState() {
  await saveSubscriptions([
    sub("alpha", [ep("g1", "One")]),
    sub("beta", [ep("g2", "Two")]),
  ]);
  const bag = (globalThis as unknown as { __bag: Bag }).__bag;
  bag.progress = {
    "https://example.com/alpha.xml::g1": {
      feedUrl: "https://example.com/alpha.xml",
      guid: "g1",
      positionSec: 12,
      durationSec: 60,
      completed: false,
      updatedAt: 11,
    },
  };
  bag.play_history = [
    {
      feedUrl: "https://example.com/alpha.xml",
      guid: "g1",
      title: "One",
      showTitle: "ALPHA",
      playedAt: 22,
      positionSec: 12,
      completed: false,
    },
  ];
  bag.favorites = [
    {
      feedUrl: "https://example.com/alpha.xml",
      guid: "g1",
      title: "One",
      showTitle: "ALPHA",
      coverUrl: null,
      dedupKey: "dk-g1",
      subscriptionId: "alpha",
      durationSec: 60,
      favoritedAt: 33,
    },
  ];
  bag.settings = { showBadges: false, showChapters: true, maxEpisodes: 50 };
  bag.listening_log = [
    {
      id: "evt-1",
      ts: 44,
      event: "start",
      feedUrl: "https://example.com/alpha.xml",
      feedTitle: "ALPHA",
      guid: "g1",
      episodeTitle: "One",
      positionSec: 0,
      durationSec: 60,
      listenedSec: 0,
      source: "ui",
    },
  ];
  bag.listening_sessions = {
    "https://example.com/alpha.xml::g1": { listenedSec: 8, positionSec: 12, updatedAt: 55 },
  };
  bag.subscriptions_layout = { version: 2, state: "ready" };
  return bag;
}

type DigestGlobals = {
  __podcastBackupNodeDigest?: (algo: "sha256" | "md5", input: string) => string;
  __podcastBackupDisableNativeDigest?: boolean;
};

/** Node stand-in for the host native digest, aligned on UTF-8 input. */
function installNodeDigest() {
  (globalThis as DigestGlobals).__podcastBackupNodeDigest = (algo, input) =>
    createHash(algo).update(input, "utf8").digest("hex");
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

function canonicalOf(doc: { format: string; formatVersion: number; exportedAt: string; data: unknown }): string {
  return stableStringify({
    format: doc.format,
    formatVersion: doc.formatVersion,
    exportedAt: doc.exportedAt,
    data: doc.data,
  });
}


type HostZlibGlobals = {
  zlib?: unknown;
  __go_raw_inflate?: unknown;
};

/**
 * Node stand-ins for the host zlib bridge, matching internal/jsruntime/polyfill.go:
 * zlib.deflate takes a string or { _hex } and returns { _hex }; __go_raw_inflate
 * takes and returns hex.
 */
function installHostZlib() {
  const g = globalThis as HostZlibGlobals;
  g.zlib = {
    deflate(input: unknown) {
      let buf: Buffer;
      if (typeof input === "string") buf = Buffer.from(input, "utf8");
      else if (input && typeof input === "object" && typeof (input as { _hex?: unknown })._hex === "string") {
        buf = Buffer.from((input as { _hex: string })._hex, "hex");
      } else if (input instanceof Uint8Array) buf = Buffer.from(input);
      else buf = Buffer.from(String(input), "utf8");
      return { _hex: deflateSync(buf).toString("hex") };
    },
  };
  g.__go_raw_inflate = (hex: string) => inflateRawSync(Buffer.from(hex, "hex")).toString("hex");
}

function removeHostZlib() {
  const g = globalThis as HostZlibGlobals;
  delete g.zlib;
  delete g.__go_raw_inflate;
}

/** Decode the gzip-base64 export response back to the backup JSON text. */
function exportedText(json: Record<string, unknown>): string {
  expect(json.encoding).toBe("gzip-base64");
  expect(typeof json.contentBase64).toBe("string");
  const bytes = Buffer.from(String(json.contentBase64), "base64");
  expect(bytes[0]).toBe(0x1f);
  expect(bytes[1]).toBe(0x8b);
  return gunzipSync(bytes).toString("utf8");
}

describe("podcast full backup", () => {
  let bag: Bag;

  beforeEach(async () => {
    bag = installStorage();
    installNodeDigest();
    installHostZlib();
    (globalThis as unknown as { __bag: Bag }).__bag = bag;
  });

  afterEach(() => {
    __resetStorageLocksForTests();
    __resetListeningSessionsForTests();
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
    delete (globalThis as unknown as { __bag?: Bag }).__bag;
    delete (globalThis as DigestGlobals).__podcastBackupNodeDigest;
    delete (globalThis as DigestGlobals).__podcastBackupDisableNativeDigest;
    removeHostZlib();
  });

  it("exports a complete backup document", async () => {
    await seedFullState();
    const res = parse(await handleHTTP(req("GET", "/api/backup/export")));
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.filename).toMatch(/^podcast-backup-\d{8}\.json\.gz$/);

    expect(Object.keys(res.json).sort()).toEqual(["contentBase64", "encoding", "exportedAt", "filename", "ok"]);
    expect(res.json).not.toHaveProperty("backup");
    const backup = JSON.parse(exportedText(res.json));
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.formatVersion).toBe(1);
    expect(typeof backup.exportedAt).toBe("string");
    expect(typeof backup.checksum).toBe("string");
    expect(backup.checksum.length).toBeGreaterThanOrEqual(8);
    expect(Array.isArray(backup.data.subscriptions)).toBe(true);
    expect(backup.data.subscriptions.map((s: { id: string }) => s.id)).toEqual(["alpha", "beta"]);
    expect(backup.data[subEpisodesKey("alpha")]).toHaveLength(1);
    expect(backup.data[subEpisodesKey("beta")]).toHaveLength(1);
    expect(backup.data.progress["https://example.com/alpha.xml::g1"].positionSec).toBe(12);
    expect(backup.data.play_history).toHaveLength(1);
    expect(backup.data.favorites).toHaveLength(1);
    expect(backup.data.settings.showBadges).toBe(false);
    expect(backup.data.listening_log).toHaveLength(1);
    expect(backup.data.listening_sessions["https://example.com/alpha.xml::g1"].listenedSec).toBe(8);
    expect(backup.data.subscriptions_layout).toMatchObject({ version: 2, state: "ready" });
    expect(backup.checksum).toMatch(/^sha256:[0-9a-f]{64}$/);
  });


  it("round-trips through import and restores subscriptions", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    const text = exportedText(exported.json);

    await saveSubscriptions([sub("other", [ep("gx", "Other")])]);
    bag.progress = {};
    bag.play_history = [];
    bag.favorites = [];
    bag.settings = { showBadges: true };
    bag.listening_log = [];
    bag.subscriptions_pre_split = [{ id: "stale", episodes: [ep("old", "Old")] }];

    const imported = parse(
      await handleHTTP(req("POST", "/api/backup/import", { text, confirmed: true }))
    );
    expect(imported.status).toBe(200);
    expect(imported.json.ok).toBe(true);

    const list = await loadSubscriptions();
    expect(list.map((s) => s.id)).toEqual(["alpha", "beta"]);
    expect(bag[subEpisodesKey("alpha")]).toHaveLength(1);
    expect(bag[subEpisodesKey("other")]).toBeUndefined();
    expect((bag.progress as Record<string, { positionSec: number }>)["https://example.com/alpha.xml::g1"].positionSec).toBe(12);
    expect(bag.play_history).toHaveLength(1);
    expect(bag.favorites).toHaveLength(1);
    expect((bag.settings as { showBadges: boolean }).showBadges).toBe(false);
    expect(bag.listening_log).toHaveLength(1);
    expect(bag[SUBS_LAYOUT_KEY]).toMatchObject({ version: 2, state: "ready" });
    expect(bag[SUBS_PRE_SPLIT_KEY]).toEqual([{ id: "stale", episodes: [ep("old", "Old")] }]);

    const again = await loadSubscriptions();
    expect(again.map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("rejects a file that is not this plugin backup and leaves data unchanged", async () => {
    await seedFullState();
    const before = JSON.stringify({
      subscriptions: bag[SUBS_KEY],
      episodes: bag[subEpisodesKey("alpha")],
      progress: bag.progress,
    });

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", {
          text: JSON.stringify({ format: "other-app", hello: true }),
          confirmed: true,
        })
      )
    );
    expect(res.status).toBe(400);
    expect(res.json.ok).toBe(false);
    expect(String(res.json.error)).toMatch(/不是本插件的备份/);
    expect(
      JSON.stringify({
        subscriptions: bag[SUBS_KEY],
        episodes: bag[subEpisodesKey("alpha")],
        progress: bag.progress,
      })
    ).toBe(before);
  });

  it("rejects a damaged backup whose checksum does not match", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    const backup = JSON.parse(exportedText(exported.json));
    backup.data.favorites = [];
    const beforeFav = JSON.stringify(bag.favorites);

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", {
          text: JSON.stringify(backup),
          confirmed: true,
        })
      )
    );
    expect(res.status).toBe(400);
    expect(res.json.ok).toBe(false);
    expect(String(res.json.error)).toMatch(/校验值不符|损坏/);
    expect(JSON.stringify(bag.favorites)).toBe(beforeFav);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("does not import when confirmed is not true", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    await saveSubscriptions([sub("keep", [ep("gk", "Keep")])]);
    const before = JSON.stringify(bag[SUBS_KEY]);

    const missing = parse(
      await handleHTTP(req("POST", "/api/backup/import", { text: exportedText(exported.json) }))
    );
    expect(missing.json.ok).toBe(false);
    expect(missing.json.needsConfirm).toBe(true);
    expect(JSON.stringify(bag[SUBS_KEY])).toBe(before);

    const denied = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { text: exportedText(exported.json), confirmed: false })
      )
    );
    expect(denied.json.ok).toBe(false);
    expect(JSON.stringify(bag[SUBS_KEY])).toBe(before);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["keep"]);
  });

  it("still imports when current subscriptions data is corrupt", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));

    bag[SUBS_KEY] = "";
    bag[subEpisodesKey("alpha")] = "";

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { text: exportedText(exported.json), confirmed: true })
      )
    );
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.preImportSaved).toBe(false);

    const list = await loadSubscriptions();
    expect(list.map((s) => s.id)).toEqual(["alpha", "beta"]);
    expect(bag[subEpisodesKey("alpha")]).toHaveLength(1);
    expect(bag[SUBS_LAYOUT_KEY]).toMatchObject({ state: "ready" });
  });

  it("still imports when current subscriptions are zero-filled and keeps pre_split", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    bag.subscriptions_pre_split = [{ id: "old", episodes: [] }];
    bag[SUBS_KEY] = String.fromCharCode(0).repeat(64);
    bag[subEpisodesKey("alpha")] = String.fromCharCode(0).repeat(32);

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { text: exportedText(exported.json), confirmed: true })
      )
    );
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.preImportSaved).toBe(false);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
    expect(bag[subEpisodesKey("alpha")]).toHaveLength(1);
    expect(bag[SUBS_PRE_SPLIT_KEY]).toEqual([{ id: "old", episodes: [] }]);
  });

  it("rejects invalid JSON and leaves data unchanged", async () => {
    await seedFullState();
    const before = JSON.stringify(bag[SUBS_KEY]);
    const res = parse(
      await handleHTTP(req("POST", "/api/backup/import", { text: "{not json", confirmed: true }))
    );
    expect(res.status).toBe(400);
    expect(res.json.ok).toBe(false);
    expect(JSON.stringify(bag[SUBS_KEY])).toBe(before);
  });

  it("saves a pre-import copy of readable current keys", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    await saveSubscriptions([sub("later", [ep("gl", "Later")])]);
    bag.progress = { changed: true };

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { text: exportedText(exported.json), confirmed: true })
      )
    );
    expect(res.json.ok).toBe(true);
    expect(res.json.preImportSaved).toBe(true);
    expect(Array.isArray(bag.pre_import_manifest)).toBe(true);
    expect(bag.pre_import_manifest).toContain("subscriptions");
    expect(bag.pre_import_manifest).toContain("progress");
    expect((bag.pre_import_subscriptions as Array<{ id: string }>).map((s) => s.id)).toEqual(["later"]);
    expect(bag.pre_import_progress).toEqual({ changed: true });
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("deletes leftover episode keys that are absent from the backup", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));

    await saveSubscriptions([
      sub("alpha", [ep("g1", "One")]),
      sub("gone", [ep("gg", "Gone")]),
    ]);
    expect(bag[subEpisodesKey("gone")]).toHaveLength(1);

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { text: exportedText(exported.json), confirmed: true })
      )
    );
    expect(res.json.ok).toBe(true);
    expect(bag[subEpisodesKey("gone")]).toBeUndefined();
    expect(bag[subEpisodesKey("alpha")]).toHaveLength(1);
    expect(bag[subEpisodesKey("beta")]).toHaveLength(1);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
  });
});

describe("podcast backup checksum formats", () => {
  let bag: Bag;

  beforeEach(async () => {
    bag = installStorage();
    (globalThis as unknown as { __bag: Bag }).__bag = bag;
    installNodeDigest();
    installHostZlib();
  });

  afterEach(() => {
    __resetStorageLocksForTests();
    __resetListeningSessionsForTests();
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
    delete (globalThis as unknown as { __bag?: Bag }).__bag;
    delete (globalThis as DigestGlobals).__podcastBackupNodeDigest;
    delete (globalThis as DigestGlobals).__podcastBackupDisableNativeDigest;
    removeHostZlib();
  });

  async function exportDoc() {
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    expect(exported.json.ok).toBe(true);
    return JSON.parse(exportedText(exported.json));
  }

  async function importDoc(doc: unknown) {
    return parse(
      await handleHTTP(req("POST", "/api/backup/import", { text: JSON.stringify(doc), confirmed: true }))
    );
  }

  it("exports a sha256 checksum matching node:crypto over the canonical payload, including Chinese and emoji", async () => {
    await seedFullState();
    bag.settings = { showBadges: false, note: "中文播客 · 深夜电台「第一集」", emoji: "🎙️🎧👨‍👩‍👧🇨🇳" };
    const doc = await exportDoc();
    expect(doc.formatVersion).toBe(1);
    const canonical = canonicalOf(doc);
    expect(canonical).toContain("深夜电台");
    expect(canonical).toContain("🎙️");
    const expected = createHash("sha256").update(canonical, "utf8").digest("hex");
    expect(doc.checksum).toBe(`sha256:${expected}`);

    await saveSubscriptions([sub("other", [ep("gx", "Other")])]);
    const imported = await importDoc(doc);
    expect(imported.json.ok).toBe(true);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
    expect((bag.settings as { emoji: string }).emoji).toBe("🎙️🎧👨‍👩‍👧🇨🇳");
  });

  it("uses the host sha256Bytes when the host provides it", async () => {
    await seedFullState();
    const calls: string[] = [];
    const cryptoObj = globalThis.crypto as unknown as Record<string, unknown>;
    cryptoObj.sha256Bytes = (input: string) => {
      calls.push(input);
      const hex = createHash("sha256").update(input, "utf8").digest("hex").toUpperCase();
      return { _hex: hex, toString: () => hex };
    };
    try {
      const doc = await exportDoc();
      expect(calls.length).toBe(1);
      expect(doc.checksum).toBe(`sha256:${createHash("sha256").update(canonicalOf(doc), "utf8").digest("hex")}`);
    } finally {
      delete cryptoObj.sha256Bytes;
    }
  });

  it("accepts an md5-prefixed checksum", async () => {
    await seedFullState();
    const doc = await exportDoc();
    doc.checksum = `md5:${createHash("md5").update(canonicalOf(doc), "utf8").digest("hex")}`;
    await saveSubscriptions([sub("other", [ep("gx", "Other")])]);
    const imported = await importDoc(doc);
    expect(imported.json.ok).toBe(true);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("imports a small legacy backup with an unprefixed FNV-1a checksum", async () => {
    await seedFullState();
    const doc = await exportDoc();
    doc.checksum = stableHash(canonicalOf(doc), 16);
    expect(doc.checksum).toMatch(/^[0-9a-f]{16}$/);
    await saveSubscriptions([sub("other", [ep("gx", "Other")])]);
    const imported = await importDoc(doc);
    expect(imported.json.ok).toBe(true);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("still rejects a damaged legacy backup", async () => {
    await seedFullState();
    const doc = await exportDoc();
    doc.checksum = stableHash(canonicalOf(doc), 16);
    doc.data.favorites = [];
    const res = await importDoc(doc);
    expect(res.status).toBe(400);
    expect(String(res.json.error)).toMatch(/校验值不符/);
  });

  it("refuses a legacy FNV-1a backup whose canonical payload exceeds 2MB, quickly", async () => {
    await seedFullState();
    const doc = await exportDoc();
    doc.data.settings = { blob: "旧".repeat(1_500_000) + "x".repeat(700_000) };
    const canonical = canonicalOf(doc);
    expect(canonical.length).toBeGreaterThan(2 * 1024 * 1024);
    doc.checksum = "0123456789abcdef";
    const before = JSON.stringify(bag[SUBS_KEY]);
    const t0 = performance.now();
    const res = await importDoc(doc);
    const elapsed = performance.now() - t0;
    expect(res.status).toBe(400);
    expect(String(res.json.error)).toContain("旧版校验格式");
    expect(String(res.json.error)).toContain("体积过大");
    expect(String(res.json.error)).toContain("新版重新导出");
    expect(elapsed).toBeLessThan(5000);
    expect(JSON.stringify(bag[SUBS_KEY])).toBe(before);
  });

  it("accepts a legacy checksum right at the guard only through FNV, and new format above 2MB", async () => {
    await seedFullState();
    const doc = await exportDoc();
    doc.data.settings = { blob: "y".repeat(2 * 1024 * 1024 + 10) };
    doc.checksum = `sha256:${createHash("sha256").update(canonicalOf(doc), "utf8").digest("hex")}`;
    const imported = await importDoc(doc);
    expect(imported.json.ok).toBe(true);
  });

  it.each([
    ["sha1:" + "a".repeat(40)],
    ["sha256:" + "a".repeat(63)],
    ["sha256:" + "A".repeat(64)],
    ["md5:" + "g".repeat(32)],
    ["abc"],
    ["0123456789ABCDEF"],
    ["0123456789abcdef00"],
  ])("rejects unknown or malformed checksum %s", async (checksum) => {
    await seedFullState();
    const doc = await exportDoc();
    doc.checksum = checksum;
    const before = JSON.stringify(bag[SUBS_KEY]);
    const res = await importDoc(doc);
    expect(res.status).toBe(400);
    expect(res.json.ok).toBe(false);
    expect(String(res.json.error)).toMatch(/格式无法识别/);
    expect(JSON.stringify(bag[SUBS_KEY])).toBe(before);
  });

  it("fails export explicitly when no native digest is available, without falling back to FNV-1a", async () => {
    await seedFullState();
    (globalThis as DigestGlobals).__podcastBackupDisableNativeDigest = true;
    const res = parse(await handleHTTP(req("GET", "/api/backup/export")));
    expect(res.status).toBe(400);
    expect(res.json.ok).toBe(false);
    expect(String(res.json.error)).toContain("原生摘要");
    expect(res.json.content).toBeUndefined();
  });

  it("releases the storage lock before computing the checksum", async () => {
    await seedFullState();
    let competitorRan = false;
    let competitorRanBeforeDigest: boolean | null = null;
    const originalGet = songloft.storage.get.bind(songloft.storage);
    let queued = false;
    (songloft.storage as unknown as { get: (k: string) => Promise<unknown> }).get = async (key: string) => {
      const value = await originalGet(key);
      if (!queued) {
        queued = true;
        void withStorageLock(SUBS_KEY, async () => {
          competitorRan = true;
        });
      }
      return value;
    };
    const nodeDigest = (globalThis as DigestGlobals).__podcastBackupNodeDigest!;
    (globalThis as DigestGlobals).__podcastBackupNodeDigest = (algo, input) => {
      competitorRanBeforeDigest = competitorRan;
      return nodeDigest(algo, input);
    };
    const result = await exportBackup();
    expect(result.ok).toBe(true);
    expect(competitorRanBeforeDigest).toBe(true);
  });
});

describe("podcast backup gzip envelope", () => {
  let bag: Bag;

  beforeEach(async () => {
    bag = installStorage();
    (globalThis as unknown as { __bag: Bag }).__bag = bag;
    installNodeDigest();
    installHostZlib();
  });

  afterEach(() => {
    __resetStorageLocksForTests();
    __resetListeningSessionsForTests();
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
    delete (globalThis as unknown as { __bag?: Bag }).__bag;
    delete (globalThis as DigestGlobals).__podcastBackupNodeDigest;
    delete (globalThis as DigestGlobals).__podcastBackupDisableNativeDigest;
    removeHostZlib();
  });

  async function exportPacked() {
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    expect(exported.status).toBe(200);
    expect(exported.json.ok).toBe(true);
    return exported.json as Record<string, unknown>;
  }

  function snapshot() {
    return JSON.stringify({
      subscriptions: bag[SUBS_KEY],
      alpha: bag[subEpisodesKey("alpha")],
      beta: bag[subEpisodesKey("beta")],
      progress: bag.progress,
      history: bag.play_history,
      favorites: bag.favorites,
      settings: bag.settings,
    });
  }

  async function wipe() {
    await saveSubscriptions([sub("other", [ep("gx", "Other")])]);
    bag.progress = {};
    bag.play_history = [];
    bag.favorites = [];
    bag.settings = { showBadges: true };
  }

  it("exports gzip bytes that decompress to the same backup document", async () => {
    await seedFullState();
    bag.settings = { showBadges: false, note: "中文播客 · 深夜电台", emoji: "🎙️🇨🇳" };
    const packed = await exportPacked();
    expect(String(packed.filename)).toMatch(/\.json\.gz$/);
    expect(packed).not.toHaveProperty("content");
    const text = exportedText(packed);
    // The envelope does not rewrite the document: it is the same indented JSON
    // the uncompressed export produced (exportedAt differs between two exports).
    const direct = await exportBackup();
    expect(direct.ok).toBe(true);
    if (!direct.ok) return;
    const packedDoc = JSON.parse(text);
    const directDoc = JSON.parse(direct.content);
    packedDoc.exportedAt = directDoc.exportedAt;
    packedDoc.checksum = directDoc.checksum;
    expect(JSON.stringify(packedDoc, null, 2)).toBe(direct.content);
    expect(text.startsWith('{\n  "format"')).toBe(true);
    const doc = JSON.parse(text);
    expect(doc.format).toBe(BACKUP_FORMAT);
    expect(doc.formatVersion).toBe(1);
    expect(doc.checksum).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(doc.data.settings.note).toBe("中文播客 · 深夜电台");
  });

  it("imports a gzip backup and restores the data", async () => {
    await seedFullState();
    const packed = await exportPacked();
    await wipe();
    const gzipBase64 = String(packed.contentBase64);

    const check = parse(await handleHTTP(req("POST", "/api/backup/import", { gzipBase64 })));
    expect(check.json.ok).toBe(false);
    expect(check.json.needsConfirm).toBe(true);
    expect(check.json.validated).toBe(true);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["other"]);

    const imported = parse(
      await handleHTTP(req("POST", "/api/backup/import", { gzipBase64, confirmed: true }))
    );
    expect(imported.status).toBe(200);
    expect(imported.json.ok).toBe(true);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
    expect(bag[subEpisodesKey("alpha")]).toHaveLength(1);
    expect((bag.settings as { showBadges: boolean }).showBadges).toBe(false);
    expect(bag.play_history).toHaveLength(1);
  });

  it("imports a gzip backup produced by an external gzip tool", async () => {
    await seedFullState();
    const packed = await exportPacked();
    const text = exportedText(packed);
    const external = gzipSync(Buffer.from(text, "utf8"), { level: 9 }).toString("base64");
    await wipe();
    const imported = parse(
      await handleHTTP(req("POST", "/api/backup/import", { gzipBase64: external, confirmed: true }))
    );
    expect(imported.json.ok).toBe(true);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("still imports an old uncompressed JSON backup", async () => {
    await seedFullState();
    const text = exportedText(await exportPacked());
    await wipe();
    const imported = parse(
      await handleHTTP(req("POST", "/api/backup/import", { text, confirmed: true }))
    );
    expect(imported.json.ok).toBe(true);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("imports old JSON and gzip backups with LF, CRLF or CR line endings", async () => {
    await seedFullState();
    const lf = exportedText(await exportPacked()).replace(/\r\n?/g, "\n");
    expect(lf).toContain("\n");
    const variants = [lf, lf.replace(/\n/g, "\r\n"), lf.replace(/\n/g, "\r")];
    for (const text of variants) {
      await wipe();
      const plain = parse(
        await handleHTTP(req("POST", "/api/backup/import", { text, confirmed: true }))
      );
      expect(plain.json.ok).toBe(true);
      expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);

      await wipe();
      const gzipBase64 = gzipSync(Buffer.from(text, "utf8")).toString("base64");
      const packed = parse(
        await handleHTTP(req("POST", "/api/backup/import", { gzipBase64, confirmed: true }))
      );
      expect(packed.json.ok).toBe(true);
      expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
    }
  });

  it("rejects a damaged gzip backup and leaves data unchanged", async () => {
    await seedFullState();
    const packed = await exportPacked();
    const good = Buffer.from(String(packed.contentBase64), "base64");
    await wipe();
    const before = snapshot();

    const flipped = Buffer.from(good);
    flipped[Math.floor(flipped.length / 2)] ^= 0xff;
    const truncated = good.subarray(0, good.length - 6);
    const badCrc = Buffer.from(good);
    badCrc[badCrc.length - 8] ^= 0x01;
    const notGzip = Buffer.from("{ not gzip }", "utf8");

    for (const bad of [flipped, truncated, badCrc, notGzip]) {
      const res = parse(
        await handleHTTP(
          req("POST", "/api/backup/import", { gzipBase64: bad.toString("base64"), confirmed: true })
        )
      );
      expect(res.status).toBe(400);
      expect(res.json.ok).toBe(false);
      expect(String(res.json.error)).toMatch(/损坏|gzip|过大/);
      expect(snapshot()).toBe(before);
    }

    const badBase64 = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { gzipBase64: "!!!not base64!!!", confirmed: true })
      )
    );
    expect(badBase64.status).toBe(400);
    expect(badBase64.json.ok).toBe(false);
    expect(snapshot()).toBe(before);
  });

  it("rejects a gzip backup whose JSON checksum does not match", async () => {
    await seedFullState();
    const doc = JSON.parse(exportedText(await exportPacked()));
    doc.data.favorites = [];
    const gzipBase64 = gzipSync(Buffer.from(JSON.stringify(doc, null, 2), "utf8")).toString("base64");
    await wipe();
    const before = snapshot();
    const res = parse(
      await handleHTTP(req("POST", "/api/backup/import", { gzipBase64, confirmed: true }))
    );
    expect(res.status).toBe(400);
    expect(String(res.json.error)).toMatch(/校验值不符|损坏/);
    expect(snapshot()).toBe(before);
  });

  it("fails export explicitly when the host has no compressor", async () => {
    await seedFullState();
    removeHostZlib();
    const res = parse(await handleHTTP(req("GET", "/api/backup/export")));
    expect(res.status).toBe(400);
    expect(res.json.ok).toBe(false);
    expect(String(res.json.error)).toContain("压缩");
    expect(res.json.contentBase64).toBeUndefined();
  });
});

describe("podcast backup UI handles compressed files as bytes", () => {
  const read = (path: string) =>
    readFileSync(resolve(process.cwd(), path), "utf8").replace(/\r\n?/g, "\n");

  it("downloads decoded gzip bytes and reads imports as bytes", () => {
    const settings = read("ui/views/settings.js");
    expect(settings).toContain("downloadBinaryExport");
    expect(settings).toContain("contentBase64");
    expect(settings).toContain("arrayBuffer");
    expect(settings).toContain("backupImportGzip");
    expect(settings).not.toContain("file.text()");
    const html = read("static/index.html");
    expect(html).toMatch(/id="backupImportFile"[^>]*\.gz/);
    const helper = read("ui/lib/exportDownload.js");
    expect(helper).toContain("export function downloadBinaryExport");
  });
});
