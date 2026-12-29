/**
 * On-demand remote song preparation (songs.create). Does not download media.
 *
 * Like bili: leave url empty; put enclosure in sourceData so the host resolves
 * playback via POST /api/music/url (with User-Agent / Referer headers).
 */

import { episodeDedupKey } from "./dedup";
import { feedIdFromUrl } from "./hash";
import { findPreviewEpisode } from "./preview";
import { normalizeFeedUrl } from "./hash";
import {
  appendLog,
  defaultHistoryIndexFields,
  episodeIdentityKey,
  getSubscription,
  loadSubscriptions,
  loadSubscriptionsWithEpisodes,
  sanitizeReason,
  upsertSubscription,
  type EpisodeSummary,
  type Subscription,
} from "./store";

export type SongsApi = {
  create(
    songs: Array<{
      url?: string;
      title: string;
      artist?: string;
      album?: string;
      coverUrl?: string;
      duration?: number;
      dedupKey?: string;
      sourceData?: string;
    }>
  ): Promise<Song[]>;
  getById?(id: number): Promise<Song | null>;
  delete?(id: number): Promise<void>;
};

export type PrepareOk = {
  ok: true;
  songId: number;
  created: boolean;
  episode: EpisodeSummary;
  subscription: Subscription;
};

export type PrepareFail = {
  ok: false;
  reason: string;
  code: "not_found" | "no_enclosure" | "create_failed";
};

export type PrepareResult = PrepareOk | PrepareFail;

export type PrepareInput = {
  subscriptionId?: string;
  guid?: string;
  dedupKey?: string;
  enclosureUrl?: string;
  feedUrl?: string;
  songId?: number;
};

function asPositiveSongId(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function findEpisode(
  sub: Subscription,
  opts: { guid?: string; dedupKey?: string; enclosureUrl?: string; songId?: number }
): EpisodeSummary | null {
  const guid = opts.guid != null ? String(opts.guid) : "";
  const dedupKey = opts.dedupKey != null ? String(opts.dedupKey) : "";
  const enc = opts.enclosureUrl != null ? String(opts.enclosureUrl).trim() : "";
  const hit = sub.episodes.find((ep) => {
    if (dedupKey && ep.dedupKey === dedupKey) return true;
    if (guid) {
      const id = episodeIdentityKey(sub.url, ep.guid, ep.enclosureUrl);
      if (id.guid === guid || ep.guid === guid) return true;
    }
    if (enc && ep.enclosureUrl === enc) return true;
    return false;
  });
  if (hit) return hit;
  const songId = asPositiveSongId(opts.songId);
  if (songId == null) return null;
  return sub.episodes.find((ep) => ep.songId === songId) || null;
}

function sameFeed(a: string, b: string): boolean {
  const left = normalizeFeedUrl(a) || String(a || "").trim();
  const right = normalizeFeedUrl(b) || String(b || "").trim();
  return !!left && left === right;
}

async function resolveSubscriptionAndEpisode(
  opts: PrepareInput
): Promise<{ sub: Subscription | null; ep: EpisodeSummary | null }> {
  const tried = new Set<string>();
  const candidates: Subscription[] = [];

  const subscriptionId = typeof opts.subscriptionId === "string" ? opts.subscriptionId.trim() : "";
  if (subscriptionId) {
    const byId = await getSubscription(subscriptionId);
    if (byId) {
      candidates.push(byId);
      tried.add(byId.id);
    }
  }

  const feedUrl = typeof opts.feedUrl === "string" ? opts.feedUrl.trim() : "";
  if (feedUrl) {
    const metas = await loadSubscriptions();
    for (const meta of metas) {
      if (tried.has(meta.id)) continue;
      if (!sameFeed(meta.url, feedUrl)) continue;
      const sub = await getSubscription(meta.id);
      if (!sub) continue;
      candidates.push(sub);
      tried.add(sub.id);
    }
  }

  for (const sub of candidates) {
    const ep = findEpisode(sub, opts);
    if (ep) return { sub, ep };
  }

  const songId = asPositiveSongId(opts.songId);
  if (songId != null) {
    const pool = candidates.length ? candidates : await loadSubscriptionsWithEpisodes();
    for (const sub of pool) {
      const ep = sub.episodes.find((e) => e.songId === songId) || null;
      if (ep) return { sub, ep };
    }
  }

  return { sub: candidates[0] || null, ep: null };
}

function enclosureFromSong(song: Song | null | undefined): string {
  const sd = parseSourceData((song as (Song & { source_data?: unknown }) | null | undefined)?.source_data);
  return sd && typeof sd.enclosureUrl === "string" ? sd.enclosureUrl.trim() : "";
}

function stubSubscription(opts: PrepareInput, song: Song, episode: EpisodeSummary): Subscription {
  const sd = parseSourceData((song as Song & { source_data?: unknown }).source_data);
  const feedId = sd && typeof sd.feedId === "string" ? sd.feedId.trim() : "";
  const feedUrl =
    (typeof opts.feedUrl === "string" && opts.feedUrl.trim()) ||
    (sd && typeof sd.feedUrl === "string" ? sd.feedUrl : "") ||
    "";
  return {
    id: (typeof opts.subscriptionId === "string" && opts.subscriptionId.trim()) || feedId || "unknown",
    url: feedUrl,
    title: song.album || song.artist || "Podcast",
    author: song.artist || null,
    description: null,
    coverUrl: song.cover_url || null,
    createdAt: 0,
    updatedAt: 0,
    lastSuccessAt: null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: 1,
    truncated: false,
    ...defaultHistoryIndexFields(),
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    starredAt: null,
    episodes: [episode],
  };
}

function episodeFromExistingSong(opts: PrepareInput, song: Song): EpisodeSummary {
  const sd = parseSourceData((song as Song & { source_data?: unknown }).source_data);
  const guid =
    (typeof opts.guid === "string" && opts.guid.trim()) ||
    (sd && typeof sd.guid === "string" ? sd.guid.trim() : "") ||
    null;
  const duration =
    typeof song.duration === "number" && Number.isFinite(song.duration) && song.duration > 0
      ? song.duration
      : null;
  const cover =
    (typeof song.cover_url === "string" && song.cover_url) ||
    (sd && typeof sd.coverUrl === "string" ? sd.coverUrl : null) ||
    null;
  return {
    title: song.title || "Untitled",
    guid,
    guidSource: "rss",
    pubDate: sd && typeof sd.pubDate === "string" ? sd.pubDate : null,
    pubDateMs: null,
    durationSec: duration,
    coverUrl: cover,
    enclosureUrl: enclosureFromSong(song) || (typeof opts.enclosureUrl === "string" ? opts.enclosureUrl : ""),
    dedupKey: typeof opts.dedupKey === "string" ? opts.dedupKey : "",
    songId: song.id,
  };
}

async function tryReuseExistingSong(
  opts: PrepareInput,
  songsApi: SongsApi,
  sub: Subscription | null
): Promise<PrepareOk | null> {
  const songId = asPositiveSongId(opts.songId);
  if (songId == null || typeof songsApi.getById !== "function") return null;
  try {
    const existing = await songsApi.getById(songId);
    const enc = enclosureFromSong(existing) || (typeof opts.enclosureUrl === "string" ? opts.enclosureUrl.trim() : "");
    if (!songHasResolvableSource(existing, enc)) return null;
    const episode = episodeFromExistingSong(opts, existing);
    return {
      ok: true,
      songId,
      created: false,
      episode,
      subscription: sub || stubSubscription(opts, existing, episode),
    };
  } catch {
    return null;
  }
}

function parseSourceData(raw: unknown): Record<string, unknown> | null {
  if (raw == null) return null;
  if (typeof raw === "object") return raw as Record<string, unknown>;
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function songHasResolvableSource(song: Song | null | undefined, enclosureUrl: string): boolean {
  if (!song) return false;
  const sd = parseSourceData((song as Song & { source_data?: string }).source_data);
  const enc = sd && typeof sd.enclosureUrl === "string" ? sd.enclosureUrl.trim() : "";
  if (enc && enc === enclosureUrl) return true;
  // Legacy songs: feedUrl+guid still resolvable via music/url store lookup.
  if (sd && typeof sd.feedUrl === "string" && typeof sd.guid === "string") return true;
  return false;
}

function toCreateInput(sub: Subscription, ep: EpisodeSummary) {
  const dedupKey = ep.dedupKey || episodeDedupKey(sub.id, ep.guid, ep.enclosureUrl);
  const identity = episodeIdentityKey(sub.url, ep.guid, ep.enclosureUrl);
  const input: {
    title: string;
    artist: string;
    album: string;
    coverUrl?: string;
    duration?: number;
    dedupKey: string;
    sourceData: string;
  } = {
    // No direct url — host must call /api/music/url (bili pattern).
    title: ep.title,
    artist: sub.author || sub.title || "Podcast",
    album: sub.title,
    dedupKey,
    sourceData: JSON.stringify({
      enclosureUrl: ep.enclosureUrl,
      feedId: sub.id,
      feedUrl: normalizeFeedUrl(sub.url),
      guid: identity.guid,
      guidSource: ep.guidSource || identity.guidSource,
      pubDate: ep.pubDate,
      coverUrl: ep.coverUrl || sub.coverUrl || null,
      // Keep a short note so queue UI can show ShowNote even if feed index is stale.
      showNote: ep.description ? String(ep.description).slice(0, 4000) : null,
    }),
  };
  if (ep.coverUrl) input.coverUrl = ep.coverUrl;
  else if (sub.coverUrl) input.coverUrl = sub.coverUrl;
  if (ep.durationSec != null && ep.durationSec > 0) input.duration = ep.durationSec;
  return input;
}

/**
 * Prepare one episode: songs.create → cache songId on subscription episode index.
 *
 * History / host-bar rows may only have feedUrl+guid+songId. If the episode has
 * already dropped out of the RSS window, reuse the existing host song instead
 * of failing with「剧集不存在」.
 */
function previewPrepareTarget(opts: PrepareInput): { sub: Subscription; ep: EpisodeSummary } | null {
  const feedUrl = typeof opts.feedUrl === "string" ? normalizeFeedUrl(opts.feedUrl) || opts.feedUrl.trim() : "";
  if (!feedUrl) return null;
  const hit = findPreviewEpisode(feedUrl, opts);
  if (!hit) return null;
  const sub: Subscription = {
    id: feedIdFromUrl(hit.channel.url),
    url: hit.channel.url,
    title: hit.channel.title,
    author: hit.channel.author,
    description: null,
    coverUrl: hit.channel.coverUrl,
    createdAt: 0,
    updatedAt: 0,
    lastSuccessAt: null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: hit.channel.episodes.length,
    truncated: false,
    ...defaultHistoryIndexFields(),
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    starredAt: null,
    episodes: hit.channel.episodes,
  };
  return { sub, ep: hit.episode };
}

async function createPreparedSong(
  sub: Subscription,
  ep: EpisodeSummary,
  songsApi: SongsApi
): Promise<PrepareResult> {
  if (!ep.enclosureUrl) return { ok: false, reason: "缺少音频地址", code: "no_enclosure" };
  try {
    const input = toCreateInput(sub, ep);
    const hostDedupKey = input.dedupKey + ":v2";
    const batch = await songsApi.create([{ ...input, dedupKey: hostDedupKey }]);
    const song = Array.isArray(batch) ? batch[0] : null;
    const songId = song && typeof song.id === "number" ? song.id : null;
    if (songId == null) {
      const reused = await tryReuseExistingSong(
        { feedUrl: sub.url, guid: ep.guid || undefined, enclosureUrl: ep.enclosureUrl },
        songsApi,
        sub
      );
      if (reused) return reused;
      return { ok: false, reason: "入库未返回 songId", code: "create_failed" };
    }
    const updatedEp = { ...ep, songId, dedupKey: input.dedupKey };
    return { ok: true, songId, created: true, episode: updatedEp, subscription: sub };
  } catch (e) {
    const reused = await tryReuseExistingSong(
      { feedUrl: sub.url, guid: ep.guid || undefined, enclosureUrl: ep.enclosureUrl },
      songsApi,
      sub
    );
    if (reused) return reused;
    return { ok: false, reason: sanitizeReason(e), code: "create_failed" };
  }
}

export async function prepareEpisode(opts: PrepareInput, songsApi: SongsApi): Promise<PrepareResult> {
  const { sub, ep } = await resolveSubscriptionAndEpisode(opts);
  if (!sub) {
    const reused = await tryReuseExistingSong(opts, songsApi, null);
    if (reused) return reused;
    const preview = previewPrepareTarget(opts);
    if (preview) return createPreparedSong(preview.sub, preview.ep, songsApi);
    return { ok: false, reason: "订阅不存在", code: "not_found" };
  }

  if (!ep) {
    const reused = await tryReuseExistingSong(opts, songsApi, sub);
    if (reused) return reused;
    return { ok: false, reason: "剧集不存在", code: "not_found" };
  }
  if (!ep.enclosureUrl) return { ok: false, reason: "缺少音频地址", code: "no_enclosure" };

  if (typeof ep.songId === "number" && Number.isFinite(ep.songId)) {
    let reusable = true;
    if (typeof songsApi.getById === "function") {
      try {
        const existing = await songsApi.getById(ep.songId);
        reusable = songHasResolvableSource(existing, ep.enclosureUrl);
        if (!reusable && typeof songsApi.delete === "function") {
          try {
            await songsApi.delete(ep.songId);
          } catch {
            /* ignore stale delete */
          }
        }
      } catch {
        reusable = false;
      }
    }
    if (reusable) {
      return { ok: true, songId: ep.songId, created: false, episode: ep, subscription: sub };
    }
  }

  try {
    const input = toCreateInput(sub, ep);
    // Host-side dedup bump so stale url-only rows are not reused; episode.dedupKey stays stable.
    const hostDedupKey = `${input.dedupKey}:v2`;
    const batch = await songsApi.create([{ ...input, dedupKey: hostDedupKey }]);
    const song = Array.isArray(batch) ? batch[0] : null;
    const songId = song && typeof song.id === "number" ? song.id : null;
    if (songId == null) {
      const reused = await tryReuseExistingSong(opts, songsApi, sub);
      if (reused) return reused;
      return { ok: false, reason: "入库未返回 songId", code: "create_failed" };
    }

    const episodes = sub.episodes.map((e) =>
      e.dedupKey === ep.dedupKey || e.guid === ep.guid ? { ...e, songId, dedupKey: input.dedupKey } : e
    );
    const next: Subscription = { ...sub, episodes, updatedAt: Date.now() };
    await upsertSubscription(next, {
      songIdPatch: {
        guid: ep.guid ?? undefined,
        dedupKey: ep.dedupKey,
        songId,
        nextDedupKey: input.dedupKey,
      },
    });
    const updatedEp = episodes.find((e) => e.dedupKey === input.dedupKey) || {
      ...ep,
      songId,
      dedupKey: input.dedupKey,
    };
    return {
      ok: true,
      songId,
      created: true,
      episode: updatedEp,
      subscription: next,
    };
  } catch (e) {
    const reused = await tryReuseExistingSong(opts, songsApi, sub);
    if (reused) return reused;
    const reason = sanitizeReason(e);
    await appendLog("error", `准备音频失败 ${sub.title}/${ep.title}: ${reason}`);
    return { ok: false, reason, code: "create_failed" };
  }
}

/** Maximum songs sent in a single host songs.create batch. */
export const MAX_SONGS_CREATE_BATCH = 100;

type PendingCreateEntry = {
  idx: number;
  item: PrepareInput;
  sub: Subscription;
  ep: EpisodeSummary;
  persist: boolean;
  input: ReturnType<typeof toCreateInput>;
  hostDedupKey: string;
};

async function createSingleFallback(
  entry: PendingCreateEntry,
  songsApi: SongsApi
): Promise<PrepareResult> {
  try {
    const batch = await songsApi.create([{ ...entry.input, dedupKey: entry.hostDedupKey }]);
    const song = Array.isArray(batch) ? batch[0] : null;
    const songId = song && typeof song.id === "number" && Number.isFinite(song.id) ? song.id : null;
    if (songId == null) {
      const reused = await tryReuseExistingSong(entry.item, songsApi, entry.sub);
      if (reused) return reused;
      return { ok: false, reason: "入库未返回 songId", code: "create_failed" };
    }
    return {
      ok: true,
      songId,
      created: true,
      episode: { ...entry.ep, songId, dedupKey: entry.input.dedupKey },
      subscription: entry.sub,
    };
  } catch (e) {
    const reused = await tryReuseExistingSong(entry.item, songsApi, entry.sub);
    if (reused) return reused;
    const reason = sanitizeReason(e);
    await appendLog("error", `准备音频失败 ${entry.sub.title}/${entry.ep.title}: ${reason}`);
    return { ok: false, reason, code: "create_failed" };
  }
}

/**
 * Prepare many episodes:
 * - Chunks newly created songs into songs.create batches of up to 100 items
 *   (keeping default metadata probing so MIot timers have duration).
 * - Automatically falls back to per-episode songs.create([item]) if a multi-item
 *   batch throws or returns a mismatched count.
 * - Aggregates songId writebacks per channel into a single locked upsert.
 */
export async function prepareEpisodes(
  items: Array<PrepareInput>,
  songsApi: SongsApi
): Promise<{
  ok: boolean;
  results: Array<PrepareResult & { subscriptionId: string }>;
  songIds: number[];
}> {
  if (!items.length) return { ok: true, results: [], songIds: [] };
  if (items.length === 1) {
    const r = await prepareEpisode(items[0], songsApi);
    return {
      ok: r.ok,
      results: [{ ...r, subscriptionId: items[0].subscriptionId || "" }],
      songIds: r.ok ? [r.songId] : [],
    };
  }

  const slots: Array<(PrepareResult & { subscriptionId: string }) | null> = new Array(items.length).fill(null);
  const pending: PendingCreateEntry[] = [];

  for (let idx = 0; idx < items.length; idx += 1) {
    const item = items[idx];
    const subIdTag = item.subscriptionId || "";
    const { sub, ep } = await resolveSubscriptionAndEpisode(item);
    if (!sub) {
      const reused = await tryReuseExistingSong(item, songsApi, null);
      if (reused) {
        slots[idx] = { ...reused, subscriptionId: subIdTag };
        continue;
      }
      const preview = previewPrepareTarget(item);
      if (preview) {
        if (!preview.ep.enclosureUrl) {
          slots[idx] = { ok: false, reason: "缺少音频地址", code: "no_enclosure", subscriptionId: subIdTag };
          continue;
        }
        const input = toCreateInput(preview.sub, preview.ep);
        pending.push({
          idx,
          item,
          sub: preview.sub,
          ep: preview.ep,
          persist: false,
          input,
          hostDedupKey: `${input.dedupKey}:v2`,
        });
        continue;
      }
      slots[idx] = { ok: false, reason: "订阅不存在", code: "not_found", subscriptionId: subIdTag };
      continue;
    }

    if (!ep) {
      const reused = await tryReuseExistingSong(item, songsApi, sub);
      slots[idx] = reused
        ? { ...reused, subscriptionId: subIdTag }
        : { ok: false, reason: "剧集不存在", code: "not_found", subscriptionId: subIdTag };
      continue;
    }

    if (!ep.enclosureUrl) {
      slots[idx] = { ok: false, reason: "缺少音频地址", code: "no_enclosure", subscriptionId: subIdTag };
      continue;
    }

    if (typeof ep.songId === "number" && Number.isFinite(ep.songId)) {
      let reusable = true;
      if (typeof songsApi.getById === "function") {
        try {
          const existing = await songsApi.getById(ep.songId);
          reusable = songHasResolvableSource(existing, ep.enclosureUrl);
          if (!reusable && typeof songsApi.delete === "function") {
            try {
              await songsApi.delete(ep.songId);
            } catch {
              /* ignore stale delete */
            }
          }
        } catch {
          reusable = false;
        }
      }
      if (reusable) {
        slots[idx] = {
          ok: true,
          songId: ep.songId,
          created: false,
          episode: ep,
          subscription: sub,
          subscriptionId: subIdTag,
        };
        continue;
      }
    }

    const input = toCreateInput(sub, ep);
    pending.push({
      idx,
      item,
      sub,
      ep,
      persist: true,
      input,
      hostDedupKey: `${input.dedupKey}:v2`,
    });
  }

  // Group successful new songIds per persisted subscription for one locked writeback each.
  const patchesBySub = new Map<
    string,
    {
      sub: Subscription;
      patches: Array<{ guid?: string; dedupKey?: string; songId: number; nextDedupKey?: string }>;
    }
  >();

  const recordPatch = (entry: PendingCreateEntry, songId: number) => {
    if (!entry.persist) return;
    let bucket = patchesBySub.get(entry.sub.id);
    if (!bucket) {
      bucket = { sub: entry.sub, patches: [] };
      patchesBySub.set(entry.sub.id, bucket);
    }
    bucket.patches.push({
      guid: entry.ep.guid ?? undefined,
      dedupKey: entry.ep.dedupKey,
      songId,
      nextDedupKey: entry.input.dedupKey,
    });
  };

  for (let offset = 0; offset < pending.length; offset += MAX_SONGS_CREATE_BATCH) {
    const chunk = pending.slice(offset, offset + MAX_SONGS_CREATE_BATCH);
    if (chunk.length === 1) {
      const entry = chunk[0];
      const r = await createSingleFallback(entry, songsApi);
      slots[entry.idx] = { ...r, subscriptionId: entry.item.subscriptionId || "" };
      if (r.ok && r.created) recordPatch(entry, r.songId);
      continue;
    }

    let batchOk = false;
    try {
      const created = await songsApi.create(
        chunk.map((entry) => ({ ...entry.input, dedupKey: entry.hostDedupKey }))
      );
      if (
        Array.isArray(created) &&
        created.length === chunk.length &&
        created.every((s) => s && typeof s.id === "number" && Number.isFinite(s.id))
      ) {
        batchOk = true;
        for (let k = 0; k < chunk.length; k += 1) {
          const entry = chunk[k];
          const songId = created[k].id;
          slots[entry.idx] = {
            ok: true,
            songId,
            created: true,
            episode: { ...entry.ep, songId, dedupKey: entry.input.dedupKey },
            subscription: entry.sub,
            subscriptionId: entry.item.subscriptionId || "",
          };
          recordPatch(entry, songId);
        }
      }
    } catch {
      batchOk = false;
    }

    if (!batchOk) {
      for (const entry of chunk) {
        const r = await createSingleFallback(entry, songsApi);
        slots[entry.idx] = { ...r, subscriptionId: entry.item.subscriptionId || "" };
        if (r.ok && r.created) recordPatch(entry, r.songId);
      }
    }
  }

  // Single locked writeback per channel.
  const now = Date.now();
  for (const { sub, patches } of patchesBySub.values()) {
    await upsertSubscription({ ...sub, updatedAt: now }, { songIdPatches: patches });
  }

  const results = slots.map((r, i) =>
    r || { ok: false as const, reason: "准备音频失败", code: "create_failed" as const, subscriptionId: items[i].subscriptionId || "" }
  );
  const songIds: number[] = [];
  let allOk = true;
  for (const r of results) {
    if (r.ok) songIds.push(r.songId);
    else allOk = false;
  }
  return { ok: allOk, results, songIds };
}
