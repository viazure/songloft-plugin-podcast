/**
 * Subscription refresh: fetch RSS → update episode index only.
 * Does NOT songs.create, does NOT touch the fixed「播客」playlist / listen-later.
 */

import { episodeDedupKey } from "./dedup";
import { mergeEpisodeIndex } from "./episodeIndex";
import { episodeAliasKeys, episodeKey, retainedRangeText } from "./historyCap";
import { enrichEpisodeDurations } from "./audioDuration";
import { feedIdFromUrl, normalizeFeedUrl } from "./hash";
import {
  CHAPTERS_JSON_TIMEOUT_MS,
  enrichEpisodeChaptersFromUrls,
  extractShowNoteTimestamps,
  fetchRss,
  mergeEpisodeChapters,
  type RssChapter,
  type RssEpisode,
  type RssChannel,
} from "./rss";
import {
  appendLog,
  clampSkipSec,
  defaultHistoryIndexFields,
  episodeIdentityKey,
  findByUrl,
  getSubscription,
  loadSubscriptions,
  MAX_HISTORY_INDEX,
  normalizeGroupName,
  removeSubscription,
  removeSubscriptions,
  sanitizeReason,
  upsertSubscription,
  replaceSubscription,
  reorderSubscriptions as reorderSubscriptionsStore,
  type EpisodeSummary,
  type Subscription,
} from "./store";
import { refreshScheduler } from "./schedule";

const historyIndexLocks = new Set<string>();

/* ---------- refresh jobs: full coalesce + per-channel + mutation queue ---------- */

type FullRefreshResult = {
  ok: boolean;
  results: Array<{ id: string; title: string; ok: boolean; reason?: string }>;
};

type ChannelSlot = {
  promise: Promise<RefreshResult>;
  resolve: (r: RefreshResult) => void;
};

type FullJob = {
  promise: Promise<FullRefreshResult>;
  pendingIds: string[];
  /** Channels whose refreshSubscription promise has not settled yet. */
  activeIds: Set<string>;
  completedIds: Set<string>;
  snapshotIds: Set<string>;
  channelSlots: Map<string, ChannelSlot>;
  deps: RefreshDeps;
};

let fullJob: FullJob | null = null;
const oneJobs = new Map<string, Promise<RefreshResult>>();

type MutationItem = {
  run: () => Promise<unknown>;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
};
const mutationQueue: MutationItem[] = [];
let mutationRunning = false;
let drainingMutations: Promise<void> | null = null;

let fullStartArm: Promise<void> | null = null;
/** Ids accepted via startManualRefreshOne while fullStartArm is still loading the list. */
const oneArmIds = new Set<string>();

export function isRefreshJobBusy(): boolean {
  return !!(fullJob || fullStartArm || oneJobs.size > 0 || oneArmIds.size > 0 || mutationRunning || mutationQueue.length > 0);
}

/**
 * Snapshot for clients that wait on full vs per-channel refresh separately.
 * `oneIds` = standalone oneJobs + channels still in a full pass + accept-arming ids.
 */
export function getRefreshJobSnapshot(): {
  busy: boolean;
  full: boolean;
  oneIds: string[];
  activeIds: string[];
  pendingCount: number;
  completedCount: number;
  totalCount: number;
} {
  const oneIds = new Set<string>(oneArmIds);
  const activeIds = new Set<string>();
  for (const id of oneJobs.keys()) {
    oneIds.add(id);
    activeIds.add(id);
  }
  if (fullJob) {
    for (const id of fullJob.activeIds) {
      oneIds.add(id);
      activeIds.add(id);
    }
    for (const id of fullJob.pendingIds) oneIds.add(id);
  }
  return {
    busy: isRefreshJobBusy(),
    full: !!(fullJob || fullStartArm),
    oneIds: Array.from(oneIds),
    activeIds: Array.from(activeIds),
    pendingCount: fullJob ? fullJob.pendingIds.length : 0,
    completedCount: fullJob ? fullJob.completedIds.size : 0,
    totalCount: fullJob ? fullJob.snapshotIds.size : 0,
  };
}

export function __resetHistoryIndexLocksForTests(): void {
  historyIndexLocks.clear();
  fullJob = null;
  oneJobs.clear();
  oneArmIds.clear();
  mutationQueue.length = 0;
  mutationRunning = false;
  drainingMutations = null;
  fullStartArm = null;
}

export function __resetRefreshJobsForTests(): void {
  __resetHistoryIndexLocksForTests();
}

function ensureChannelSlot(job: FullJob, id: string): ChannelSlot {
  let slot = job.channelSlots.get(id);
  if (!slot) {
    let resolve!: (r: RefreshResult) => void;
    const promise = new Promise<RefreshResult>((r) => {
      resolve = r;
    });
    slot = { promise, resolve };
    job.channelSlots.set(id, slot);
  }
  return slot;
}

async function drainMutations(): Promise<void> {
  if (drainingMutations) return drainingMutations;
  drainingMutations = (async () => {
    while (mutationQueue.length) {
      const item = mutationQueue.shift()!;
      mutationRunning = true;
      try {
        item.resolve(await item.run());
      } catch (e) {
        item.reject(e);
      } finally {
        mutationRunning = false;
      }
    }
  })().finally(() => {
    drainingMutations = null;
  });
  return drainingMutations;
}

function kickMutationsIfIdle(): void {
  if (!fullJob && !fullStartArm && oneJobs.size === 0 && mutationQueue.length) {
    void drainMutations();
  }
}

/** Add/update/delete/OPML — wait in line; never return skipped_busy. */
export function runStoreMutation<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    mutationQueue.push({
      run: () => fn(),
      resolve: (v) => resolve(v as T),
      reject,
    });
    if (!fullJob && !fullStartArm) kickMutationsIfIdle();
    else if (fullJob && fullJob.activeIds.size === 0) void drainMutations();
  });
}

/** Default full-refresh parallelism. Low to limit xyzfm-style IP ACL 403s. */
export const DEFAULT_REFRESH_CONCURRENCY = 2;
/** Hard cap — never unbounded. */
export const MAX_REFRESH_CONCURRENCY = 4;

export function clampRefreshConcurrency(value: unknown, fallback = DEFAULT_REFRESH_CONCURRENCY): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(MAX_REFRESH_CONCURRENCY, Math.floor(n)));
}

export interface RefreshDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  maxEpisodes?: number;
  /** RSS wait budget override (tests). Default RSS_FETCH_TIMEOUT_MS in rss.ts. */
  fetchTimeoutMs?: number;
  fetchDelay?: (ms: number) => Promise<void>;
  /**
   * Full-refresh parallelism. Default {@link DEFAULT_REFRESH_CONCURRENCY}, clamped to
   * 1..{@link MAX_REFRESH_CONCURRENCY}. Not a settings-page switch — override via deps
   * (tests / callers). Do not pass Infinity.
   */
  concurrency?: number;
}

export interface RefreshOk {
  ok: true;
  subscription: Subscription;
  skippedNonAudio: number;
  truncated: boolean;
  notModified?: boolean;
}

export interface RefreshFail {
  ok: false;
  skipped?: boolean;
  reason: string;
  subscription?: Subscription;
}

export type RefreshResult = RefreshOk | RefreshFail;

function toSummaries(feedId: string, feedUrl: string, eps: RssEpisode[]): EpisodeSummary[] {
  return eps.map((ep) => {
    const identity = episodeIdentityKey(feedUrl, ep.guid, ep.enclosure.url);
    const summary: EpisodeSummary = {
      title: ep.title,
      guid: ep.guid,
      guidSource: identity.guidSource,
      pubDate: ep.pubDate,
      pubDateMs: ep.pubDateMs,
      durationSec: ep.durationSec,
      coverUrl: ep.coverUrl,
      enclosureUrl: ep.enclosure.url,
      dedupKey: episodeDedupKey(feedId, ep.guid, ep.enclosure.url),
      description: ep.description || null,
    };
    if (Array.isArray(ep.chapters) && ep.chapters.length) {
      summary.chapters = ep.chapters;
    }
    // Persist the Podcasting 2.0 chapters JSON URL so later passes (including
    // a 304 backfill) can still fetch remote chapters for chapter-less episodes.
    const chaptersUrl =
      typeof ep.chaptersUrl === "string" ? ep.chaptersUrl.trim() : "";
    if (chaptersUrl && /^https?:\/\//i.test(chaptersUrl)) {
      summary.chaptersUrl = chaptersUrl;
    }
    return summary;
  });
}


function previousDurationLookup(previous: EpisodeSummary[] | null | undefined): Map<string, number> {
  const prevDur = new Map<string, number>();
  for (const ep of Array.isArray(previous) ? previous : []) {
    if (!(typeof ep.durationSec === "number" && ep.durationSec > 0)) continue;
    for (const key of episodeAliasKeys(ep)) prevDur.set(key, ep.durationSec);
  }
  return prevDur;
}

function carryForwardDurations(
  episodes: EpisodeSummary[],
  prevDur: Map<string, number>
): EpisodeSummary[] {
  if (!prevDur.size) return episodes;
  return episodes.map((ep) => {
    if (typeof ep.durationSec === "number" && ep.durationSec > 0) return ep;
    for (const key of episodeAliasKeys(ep)) {
      const d = prevDur.get(key);
      if (d) return { ...ep, durationSec: d };
    }
    return ep;
  });
}

/** Probe MP3 Xing/Info only for episodes that just appeared (not every refresh). */
async function withProbedDurations(
  episodes: EpisodeSummary[],
  previous: EpisodeSummary[] | null | undefined,
  deps: RefreshDeps
): Promise<EpisodeSummary[]> {
  const prevDur = previousDurationLookup(previous);
  const filled = carryForwardDurations(episodes, prevDur);
  const known = new Set<string>();
  for (const ep of Array.isArray(previous) ? previous : []) {
    for (const key of episodeAliasKeys(ep)) known.add(key);
  }
  const isKnown = (ep: EpisodeSummary) => episodeAliasKeys(ep).some((key) => known.has(key));
  const newcomers = filled.filter(
    (ep) =>
      !isKnown(ep) &&
      !(typeof ep.durationSec === "number" && ep.durationSec > 0) &&
      !!ep.enclosureUrl
  );
  if (!newcomers.length) return filled;
  const probed = await enrichEpisodeDurations(newcomers, {
    fetchImpl: deps.fetchImpl || fetch,
    timeoutMs: Math.min(deps.fetchTimeoutMs || 8000, 8000),
    delay: deps.fetchDelay,
    limit: Math.min(40, newcomers.length),
    concurrency: 2,
  });
  const durByEnc = new Map<string, number>();
  for (const ep of probed) {
    if (typeof ep.durationSec === "number" && ep.durationSec > 0 && ep.enclosureUrl) {
      durByEnc.set(ep.enclosureUrl, ep.durationSec);
    }
  }
  if (!durByEnc.size) return filled;
  return filled.map((ep) => {
    if (typeof ep.durationSec === "number" && ep.durationSec > 0) return ep;
    const d = ep.enclosureUrl ? durByEnc.get(ep.enclosureUrl) : undefined;
    return d ? { ...ep, durationSec: d } : ep;
  });
}

function refreshIndexNote(merged: {
  capped?: boolean;
  retainedRange?: Parameters<typeof retainedRangeText>[0];
}): string {
  const range = retainedRangeText(merged.retainedRange);
  if (merged.capped) {
    return range ? `（已达本地上限 ${MAX_HISTORY_INDEX} 集${range}）` : `（已达本地上限 ${MAX_HISTORY_INDEX} 集）`;
  }
  return "";
}

export async function validateFeedUrl(
  url: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; channel: RssChannel } | { ok: false; reason: string }> {
  const result = await fetchRss(url, fetchImpl);
  if (!result.ok) return result;
  if (result.notModified || !result.channel) {
    return { ok: false, reason: "源无正文" };
  }
  return { ok: true, channel: result.channel };
}

/**
 * Backfill missing channel description (and sparse title/author/cover) from the
 * live feed without merging episodes or touching refresh schedule timestamps.
 * Older subscriptions predate description persistence; opening the channel page
 * should still surface the show blurb when the feed has one.
 */
export async function ensureChannelDescription(
  subId: string,
  deps: RefreshDeps = {}
): Promise<Subscription | null> {
  return runStoreMutation(async () => {
    const sub = await getSubscription(subId);
    if (!sub) return null;
    if (typeof sub.description === "string" && sub.description.trim()) return sub;

    const parsed = await fetchRss(sub.url, deps.fetchImpl || fetch, rssFetchOpts(deps));
    if (!parsed.ok) return sub;
    if (parsed.notModified || !parsed.channel) return sub;

    const ch = parsed.channel;
    const description =
      typeof ch.description === "string" && ch.description.trim() ? ch.description.trim() : null;
    const author = sub.author || ch.author || null;
    const coverUrl = sub.coverUrl || ch.coverUrl || null;
    const title = (ch.title && ch.title.trim()) || sub.title;
    if (
      !description &&
      author === sub.author &&
      coverUrl === sub.coverUrl &&
      title === sub.title
    ) {
      return sub;
    }

    const now = (deps.now || Date.now)();
    const next: Subscription = {
      ...sub,
      title,
      author,
      coverUrl,
      description: description || sub.description || null,
      updatedAt: now,
    };
    await upsertSubscription(next);
    return next;
  });
}

function rssFetchOpts(deps: RefreshDeps): { timeoutMs?: number; delay?: (ms: number) => Promise<void> } {
  const opts: { timeoutMs?: number; delay?: (ms: number) => Promise<void> } = {};
  if (typeof deps.fetchTimeoutMs === "number" && deps.fetchTimeoutMs > 0) {
    opts.timeoutMs = deps.fetchTimeoutMs;
  }
  if (deps.fetchDelay) opts.delay = deps.fetchDelay;
  return opts;
}

/* ---------- 304 chapter backfill (local index heal, no feed XML) ---------- */

/**
 * Same display threshold as the UI chapter panel (`chaptersForShowNote`):
 * fewer than 2 usable entries reads as「没有章节」.
 */
function hasUsableChapters(ep: EpisodeSummary): boolean {
  return Array.isArray(ep.chapters) && ep.chapters.length >= 2;
}

/** Remote chapters JSON fetches per 304 backfill pass (best-effort, bounded). */
export const CHAPTERS_BACKFILL_REMOTE_LIMIT = 20;
/** Parallel remote chapters fetches during a 304 backfill. */
export const CHAPTERS_BACKFILL_CONCURRENCY = 2;

/** View a stored EpisodeSummary as an RssEpisode so chapter helpers accept it. */
function toRssEpisodeLike(ep: EpisodeSummary): RssEpisode {
  return {
    title: ep.title,
    guid: ep.guid,
    pubDate: ep.pubDate,
    pubDateMs: ep.pubDateMs,
    durationSec: ep.durationSec,
    coverUrl: ep.coverUrl,
    enclosure: { url: ep.enclosureUrl || "", type: "audio/mpeg" },
    description: ep.description ?? null,
    ...(Array.isArray(ep.chapters) && ep.chapters.length ? { chapters: ep.chapters } : {}),
    ...(ep.chaptersUrl ? { chaptersUrl: ep.chaptersUrl } : {}),
  };
}

/**
 * Backfill chapters into the stored episode index without feed XML.
 *
 * When the source keeps answering 304, previously-stored episodes that never
 * got chapters (older installs, enrich-limit truncation, sparse shownotes)
 * would stay chapter-less forever. Two sources, both offline-first / bounded:
 *
 *  1. Show-note timestamps re-derived from the already-stored description
 *     (pure local parse, no network, respects the 6000-char truncation).
 *  2. Podcasting 2.0 chapters JSON via the persisted `chaptersUrl`, bounded by
 *     {@link CHAPTERS_BACKFILL_REMOTE_LIMIT} / concurrency / the per-URL wait
 *     budget so a dead chapters host cannot stall the refresh. Failures keep
 *     existing data and are retried on a later pass.
 *
 * Episodes that already have ≥2 chapters are never touched (merge keeps the
 * old list when nothing better parses, same rule as the normal merge path).
 * Returns null when nothing changed.
 */
async function backfillLocalEpisodeChapters(
  sub: Subscription,
  deps: RefreshDeps
): Promise<{ episodes: EpisodeSummary[]; filled: number } | null> {
  const episodes = Array.isArray(sub.episodes) ? sub.episodes : [];
  if (!episodes.length || !episodes.some((ep) => !hasUsableChapters(ep))) return null;

  let changed = false;
  let next = episodes.map((ep) => {
    if (hasUsableChapters(ep)) return ep;
    const note = typeof ep.description === "string" ? ep.description : "";
    if (!note.trim()) return ep;
    const extracted = extractShowNoteTimestamps(note);
    if (!extracted || extracted.length < 2) return ep;
    const merged = mergeEpisodeChapters(extracted, ep.chapters);
    if (!merged || merged.length < 2) return ep;
    changed = true;
    return { ...ep, chapters: merged };
  });

  const remoteTargets = next.filter((ep) => !hasUsableChapters(ep) && !!ep.chaptersUrl);
  if (remoteTargets.length) {
    const enriched = await enrichEpisodeChaptersFromUrls(
      remoteTargets.map(toRssEpisodeLike),
      {
        fetchImpl: deps.fetchImpl || fetch,
        delay: deps.fetchDelay,
        limit: CHAPTERS_BACKFILL_REMOTE_LIMIT,
        concurrency: CHAPTERS_BACKFILL_CONCURRENCY,
        timeoutMs: Math.min(
          typeof deps.fetchTimeoutMs === "number" && deps.fetchTimeoutMs > 0
            ? deps.fetchTimeoutMs
            : CHAPTERS_JSON_TIMEOUT_MS,
          CHAPTERS_JSON_TIMEOUT_MS
        ),
      }
    );
    const remoteChapters = new Map<EpisodeSummary, RssChapter[]>();
    enriched.forEach((candidate, i) => {
      const chapters = candidate.chapters;
      if (Array.isArray(chapters) && chapters.length >= 2) {
        remoteChapters.set(remoteTargets[i], chapters);
      }
    });
    if (remoteChapters.size) {
      next = next.map((ep) => {
        const chapters = remoteChapters.get(ep);
        if (!chapters) return ep;
        changed = true;
        return { ...ep, chapters };
      });
    }
  }

  if (!changed) return null;
  const filled = next.filter((ep) => hasUsableChapters(ep)).length -
    episodes.filter((ep) => hasUsableChapters(ep)).length;
  return { episodes: next, filled };
}

export async function refreshSubscription(
  subId: string,
  deps: RefreshDeps = {}
): Promise<RefreshResult> {
  const now = (deps.now || Date.now)();
  const sub = await getSubscription(subId);
  if (!sub) return { ok: false, reason: "订阅不存在" };

  // Channels stored before the keep-previous rule have no retainMerged mark.
  // Their next refresh asks for the full feed (no If-None-Match /
  // If-Modified-Since) so old episodes still in the source come back even when
  // the source would otherwise answer 304. Other channels refresh as before.
  const needsFullFeed = sub.retainMerged !== true;

  // fetchRss deadline settles this await (success or timeout). Per-channel
  // oneJobs / full-job slots MUST be released in the caller's finally when this
  // returns — even though the host HTTP may still occupy a connection.
  const parsed = await fetchRss(sub.url, deps.fetchImpl || fetch, {
    ...rssFetchOpts(deps),
    ...(needsFullFeed
      ? {}
      : {
          etag: sub.rssEtag,
          lastModified: sub.rssLastModified,
          lastSuccessAt: sub.lastSuccessAt,
        }),
  });
  if (!parsed.ok) {
    const next: Subscription = {
      ...sub,
      updatedAt: now,
      lastError: sanitizeReason(parsed.reason),
    };
    await upsertSubscription(next);
    await appendLog("error", `刷新失败 ${sub.title}: ${parsed.reason}`);
    return { ok: false, reason: parsed.reason, subscription: next };
  }

  if (parsed.notModified) {
    // 304 means the wire copy is unchanged — the only way a stored episode can
    // still gain chapters is from data we already have locally (description
    // timestamps) or its persisted chaptersUrl. Best-effort; nothing happens
    // when every episode already has chapters.
    const backfilled = await backfillLocalEpisodeChapters(sub, deps);
    const next: Subscription = {
      ...sub,
      ...(backfilled ? { episodes: backfilled.episodes, episodeCount: backfilled.episodes.length } : {}),
      updatedAt: now,
      lastSuccessAt: now,
      lastError: null,
      rssEtag: parsed.etag || sub.rssEtag || null,
      rssLastModified: parsed.lastModified || sub.rssLastModified || null,
    };
    await upsertSubscription(next);
    await appendLog(
      "info",
      backfilled
        ? `「${sub.title}」无更新；已补齐 ${backfilled.filled} 集章节`
        : `「${sub.title}」无更新`
    );
    return {
      ok: true,
      subscription: next,
      skippedNonAudio: sub.lastSkippedNonAudio || 0,
      truncated: !!sub.truncated,
      notModified: true,
    };
  }

  const channel = parsed.channel;
  const incoming = toSummaries(sub.id, sub.url, channel.episodes);
  // Merge: new episodes are added, known ones updated, and previously stored
  // episodes stay even when they fell out of the newest batch or left the feed.
  const merged = mergeEpisodeIndex(sub.episodes, incoming, {
    mode: "history",
    cap: MAX_HISTORY_INDEX,
    keepPrevious: true,
    pinnedEarliestKey: sub.historyEarliestDedupKey,
    pinnedEarliestConfirmed: sub.historyEarliestConfirmed,
  });
  const episodes = await withProbedDurations(merged.episodes, sub.episodes, deps);

  const next: Subscription = {
    ...defaultHistoryIndexFields(),
    ...sub,
    title: channel.title,
    author: channel.author,
    description: channel.description || null,
    coverUrl: channel.coverUrl,
    updatedAt: now,
    lastSuccessAt: now,
    lastError: null,
    rssEtag: parsed.etag || sub.rssEtag || null,
    rssLastModified: parsed.lastModified || sub.rssLastModified || null,
    lastSkippedNonAudio: channel.skippedNonAudio,
    episodeCount: episodes.length,
    truncated: merged.truncated,
    feedEpisodeCount: merged.feedCount,
    historyIndexed: !!sub.historyIndexed,
    historyIndexStatus: sub.historyIndexStatus || "idle",
    historyIndexError: sub.historyIndexError || null,
    historyIndexAt: sub.historyIndexAt || null,
    historyIndexCapped: merged.capped,
    historyEarliestDedupKey: merged.earliestDedupKey || sub.historyEarliestDedupKey,
    historyEarliestConfirmed: merged.earliestDedupKey
      ? merged.earliestConfirmed
      : sub.historyEarliestConfirmed,
    // Full body merged under the keep-previous rule: conditional refresh is fine again.
    retainMerged: true,
    episodes,
  };
  await upsertSubscription(next);
  await appendLog(
    "info",
    `已刷新「${channel.title}」：${episodes.length} 集` +
      refreshIndexNote(merged) +
      (channel.skippedNonAudio ? `；跳过非音频 ${channel.skippedNonAudio}` : "")
  );
  return {
    ok: true,
    subscription: next,
    skippedNonAudio: channel.skippedNonAudio,
    truncated: merged.truncated,
  };
}

export async function indexSubscriptionHistory(
  id: string,
  deps: RefreshDeps = {}
): Promise<
  | {
      ok: true;
      subscription: Subscription;
      indexedCount: number;
      feedAvailableCount: number;
      truncated: boolean;
      capped: boolean;
      sourceLimited: boolean;
      skippedNonAudio: number;
      earliestConfirmed: boolean;
      cap: number;
    }
  | {
      ok: false;
      reason: string;
      alreadyRunning?: boolean;
      subscription?: Subscription;
    }
> {
  if (!id) return { ok: false, reason: "订阅不存在" };
  if (historyIndexLocks.has(id)) {
    const existing = await getSubscription(id);
    return {
      ok: false,
      reason: "already_running",
      alreadyRunning: true,
      subscription: existing,
    };
  }

  historyIndexLocks.add(id);
  try {
    const sub = await getSubscription(id);
    if (!sub) return { ok: false, reason: "订阅不存在" };

    const now0 = (deps.now || Date.now)();
    const running: Subscription = {
      ...sub,
      historyIndexStatus: "running",
      historyIndexError: null,
      historyIndexAt: now0,
      updatedAt: now0,
    };
    await upsertSubscription(running);

    const parsed = await fetchRss(sub.url, deps.fetchImpl || fetch, rssFetchOpts(deps));
    if (!parsed.ok) {
      const failed: Subscription = {
        ...running,
        historyIndexStatus: "error",
        historyIndexError: sanitizeReason(parsed.reason),
        updatedAt: (deps.now || Date.now)(),
      };
      await upsertSubscription(failed);
      await appendLog("error", `深索引失败「${sub.title}」: ${parsed.reason}`);
      return { ok: false, reason: parsed.reason, subscription: failed };
    }
    if (parsed.notModified || !parsed.channel) {
      const next: Subscription = {
        ...running,
        historyIndexStatus: "success",
        historyIndexError: null,
        historyIndexAt: (deps.now || Date.now)(),
        updatedAt: (deps.now || Date.now)(),
      };
      await upsertSubscription(next);
      return {
        ok: true,
        subscription: next,
        indexedCount: next.episodes.length,
        feedAvailableCount: next.feedEpisodeCount || next.episodes.length,
        truncated: !!next.truncated,
        capped: !!next.historyIndexCapped,
        sourceLimited: false,
        skippedNonAudio: next.lastSkippedNonAudio || 0,
        earliestConfirmed: !!next.historyEarliestConfirmed,
        cap: MAX_HISTORY_INDEX,
      };
    }

    const channel = parsed.channel;
    const incoming = toSummaries(sub.id, sub.url, channel.episodes);
    const merged = mergeEpisodeIndex(sub.episodes, incoming, {
      mode: "history",
      windowSize: MAX_HISTORY_INDEX,
      cap: MAX_HISTORY_INDEX,
      keepPrevious: true,
      pinnedEarliestKey: sub.historyEarliestDedupKey,
      pinnedEarliestConfirmed: sub.historyEarliestConfirmed,
    });
    const episodes = await withProbedDurations(merged.episodes, sub.episodes, deps);

    const now = (deps.now || Date.now)();
    const next: Subscription = {
      ...defaultHistoryIndexFields(),
      ...sub,
      title: channel.title,
      author: channel.author,
      description: channel.description || null,
      coverUrl: channel.coverUrl,
      updatedAt: now,
      lastSuccessAt: now,
      lastError: null,
      lastSkippedNonAudio: channel.skippedNonAudio,
      episodeCount: episodes.length,
      truncated: merged.truncated,
      feedEpisodeCount: merged.feedCount,
      historyIndexed: true,
      historyIndexStatus: "success",
      historyIndexError: null,
      historyIndexAt: now,
      historyIndexCapped: merged.capped,
      historyEarliestDedupKey: merged.earliestDedupKey || sub.historyEarliestDedupKey,
      historyEarliestConfirmed: merged.earliestConfirmed,
      // History index pulls the full feed and merges, same as the new rule.
      retainMerged: true,
      episodes,
    };
    await upsertSubscription(next);
    await appendLog(
      "info",
      `深索引「${channel.title}」：${episodes.length} 集` +
        refreshIndexNote(merged) +
        (channel.skippedNonAudio ? `；跳过非音频 ${channel.skippedNonAudio}` : "")
    );

    return {
      ok: true,
      subscription: next,
      indexedCount: episodes.length,
      feedAvailableCount: merged.feedCount,
      truncated: merged.truncated,
      capped: merged.capped,
      sourceLimited: !merged.capped,
      skippedNonAudio: channel.skippedNonAudio,
      earliestConfirmed: merged.earliestConfirmed,
      cap: MAX_HISTORY_INDEX,
    };
  } finally {
    historyIndexLocks.delete(id);
  }
}

async function addSubscriptionUnlocked(
  urlRaw: string,
  deps: RefreshDeps
): Promise<RefreshResult & { already?: boolean }> {
  const url = normalizeFeedUrl(urlRaw);
  if (!url) return { ok: false, reason: "URL 为空" };
  const list = await loadSubscriptions();
  const existing = findByUrl(list, url);
  if (existing) {
    const r = await refreshSubscription(existing.id, deps);
    return { ...r, already: true };
  }

  const validated = await validateFeedUrl(url, deps.fetchImpl || fetch);
  if (!validated.ok) return { ok: false, reason: validated.reason };

  // Same show under a different feed path (common in OPML mirrors).
  const titleNorm = String(validated.channel.title || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const authorNorm = String(validated.channel.author || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (titleNorm) {
    const twin = list.find((s) => {
      const t = String(s.title || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
      if (t !== titleNorm) return false;
      const a = String(s.author || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
      return !authorNorm || !a || a === authorNorm;
    });
    if (twin) {
      const r = await refreshSubscription(twin.id, deps);
      return { ...r, already: true };
    }
  }

  const now = (deps.now || Date.now)();
  const id = feedIdFromUrl(url);
  const stub: Subscription = {
    id,
    url,
    title: validated.channel.title,
    author: validated.channel.author,
    description: validated.channel.description || null,
    coverUrl: validated.channel.coverUrl,
    createdAt: now,
    updatedAt: now,
    lastSuccessAt: null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: 0,
    truncated: false,
    ...defaultHistoryIndexFields(),
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    starredAt: null,
    episodes: [],
  };
  await upsertSubscription(stub);
  await appendLog("info", `已添加订阅「${stub.title}」`);
  return refreshSubscription(id, deps);
}

export async function addSubscription(
  urlRaw: string,
  deps: RefreshDeps = {}
): Promise<RefreshResult & { already?: boolean }> {
  return runStoreMutation(() => addSubscriptionUnlocked(urlRaw, deps));
}

async function updateSubscriptionUrlUnlocked(
  id: string,
  urlRaw: string,
  deps: RefreshDeps
): Promise<RefreshResult> {
  const url = normalizeFeedUrl(urlRaw);
  if (!url) return { ok: false, reason: "URL 为空" };
  const sub = await getSubscription(id);
  if (!sub) return { ok: false, reason: "订阅不存在" };

  const list = await loadSubscriptions();
  const conflict = findByUrl(list, url);
  if (conflict && conflict.id !== id) {
    return {
      ok: false,
      reason: `该 URL 已被订阅「${conflict.title}」占用`,
      subscription: sub,
    };
  }

  const validated = await validateFeedUrl(url, deps.fetchImpl || fetch);
  if (!validated.ok) return { ok: false, reason: validated.reason };

  const newId = feedIdFromUrl(url);
  const now = (deps.now || Date.now)();
  if (newId !== sub.id) {
    const migrated: Subscription = {
      ...sub,
      id: newId,
      url,
      title: validated.channel.title,
      author: validated.channel.author,
      description: validated.channel.description || null,
      coverUrl: validated.channel.coverUrl,
      updatedAt: now,
      lastError: null,
      episodes: [],
      episodeCount: 0,
      ...defaultHistoryIndexFields(),
      // The list was emptied and the source changed: drop the old source's
      // validators and the keep-previous mark, so the next refresh fetches the
      // full feed instead of accepting a 304 and leaving the list empty.
      retainMerged: false,
      rssEtag: null,
      rssLastModified: null,
      lastSuccessAt: null,
    };
    await replaceSubscription(sub.id, migrated);
    await appendLog("info", `已改订阅 URL「${sub.title}」→「${migrated.title}」`);
    return refreshSubscription(newId, deps);
  }

  const patched: Subscription = {
    ...sub,
    url,
    title: validated.channel.title,
    author: validated.channel.author,
    description: validated.channel.description || null,
    coverUrl: validated.channel.coverUrl,
    updatedAt: now,
    lastError: null,
  };
  await upsertSubscription(patched);
  return refreshSubscription(id, deps);
}

export async function updateSubscriptionUrl(
  id: string,
  urlRaw: string,
  deps: RefreshDeps = {}
): Promise<RefreshResult> {
  return runStoreMutation(() => updateSubscriptionUrlUnlocked(id, urlRaw, deps));
}

export type SubscriptionSkipPatch = {
  skipIntroSec?: number;
  skipOutroSec?: number;
};

async function updateSubscriptionSkipUnlocked(
  id: string,
  patch: SubscriptionSkipPatch
): Promise<{ ok: true; subscription: Subscription } | { ok: false; reason: string }> {
  const sub = await getSubscription(id);
  if (!sub) return { ok: false, reason: "订阅不存在" };
  const next: Subscription = {
    ...sub,
    skipIntroSec:
      patch.skipIntroSec !== undefined ? clampSkipSec(patch.skipIntroSec, 0) : sub.skipIntroSec,
    skipOutroSec:
      patch.skipOutroSec !== undefined ? clampSkipSec(patch.skipOutroSec, 0) : sub.skipOutroSec,
    updatedAt: Date.now(),
  };
  await upsertSubscription(next);
  await appendLog(
    "info",
    `已更新「${next.title}」跳过头尾：片头 ${next.skipIntroSec}s / 片尾 ${next.skipOutroSec}s`
  );
  return { ok: true, subscription: next };
}

/** Persist skip-intro / skip-outro without refetching the feed. */
export async function updateSubscriptionSkip(
  id: string,
  patch: SubscriptionSkipPatch
): Promise<{ ok: true; subscription: Subscription } | { ok: false; reason: string }> {
  return runStoreMutation(() => updateSubscriptionSkipUnlocked(id, patch));
}

/** Persist subscription group label without refetching the feed. Pass null/"" to clear. */
export async function updateSubscriptionGroup(
  id: string,
  group: string | null
): Promise<{ ok: true; subscription: Subscription } | { ok: false; reason: string }> {
  return runStoreMutation(async () => {
    const sub = await getSubscription(id);
    if (!sub) return { ok: false, reason: "订阅不存在" };
    const nextGroup = normalizeGroupName(group);
    const next: Subscription = {
      ...sub,
      group: nextGroup,
      updatedAt: Date.now(),
    };
    await upsertSubscription(next);
    await appendLog(
      "info",
      nextGroup
        ? `已将「${next.title}」分到「${nextGroup}」`
        : `已清除「${next.title}」的分组`
    );
    return { ok: true, subscription: next };
  });
}

/** Persist a custom display order for the ids provided (group-scoped drags). */
export async function reorderSubscriptions(
  ids: string[]
): Promise<{ ok: true; subscriptions: Subscription[] } | { ok: false; reason: string }> {
  return runStoreMutation(async () => {
    if (!Array.isArray(ids) || !ids.length) return { ok: false, reason: "需要频道" };
    const next = await reorderSubscriptionsStore(ids);
    return { ok: true, subscriptions: next };
  });
}

/**
 * Move several subscriptions to one group in a single store mutation.
 * `null` clears their group labels. Unknown ids are ignored.
 */
export async function updateSubscriptionGroups(
  ids: string[],
  group: string | null
): Promise<
  | { ok: true; updated: number; group: string | null }
  | { ok: false; reason: string }
> {
  return runStoreMutation(async () => {
    const unique = Array.from(
      new Set(
        (Array.isArray(ids) ? ids : [])
          .map((id) => String(id == null ? "" : id).trim())
          .filter(Boolean)
      )
    );
    if (!unique.length) return { ok: false, reason: "需要频道" };
    const nextGroup = normalizeGroupName(group);
    let updated = 0;
    for (const id of unique) {
      const sub = await getSubscription(id);
      if (!sub) continue;
      if ((sub.group || null) === nextGroup) continue;
      await upsertSubscription({
        ...sub,
        group: nextGroup,
        updatedAt: Date.now(),
      });
      updated += 1;
    }
    if (nextGroup) {
      await appendLog("info", `已将 ${updated} 个频道移到「${nextGroup}」`);
    } else if (updated > 0) {
      await appendLog("info", `已清除 ${updated} 个频道的分组`);
    }
    return { ok: true, updated, group: nextGroup };
  });
}

async function deleteSubscriptionUnlocked(id: string): Promise<{
  ok: boolean;
  reason?: string;
  tip?: string;
  removed?: Subscription;
}> {
  const { removed } = await removeSubscription(id);
  if (!removed) return { ok: false, reason: "订阅不存在" };
  await appendLog("info", `已删除订阅「${removed.title}」`);
  return {
    ok: true,
    tip: "已移除订阅；播放列表与收听进度未自动清除。",
    removed,
  };
}

export async function deleteSubscription(
  id: string
): Promise<{ ok: boolean; reason?: string; tip?: string; removed?: Subscription; skipped?: boolean }> {
  return runStoreMutation(() => deleteSubscriptionUnlocked(id));
}

async function deleteSubscriptionsUnlocked(ids: string[]): Promise<{
  ok: boolean;
  reason?: string;
  tip?: string;
  removed?: Subscription[];
  removedCount?: number;
}> {
  const unique = Array.from(
    new Set((ids || []).map((x) => String(x || "").trim()).filter(Boolean))
  );
  if (!unique.length) return { ok: false, reason: "需要 ids" };
  const { removed } = await removeSubscriptions(unique);
  if (!removed.length) return { ok: false, reason: "没有匹配的订阅" };
  await appendLog("info", `已批量删除 ${removed.length} 条订阅`);
  return {
    ok: true,
    tip: `已删除 ${removed.length} 条订阅；播放列表与收听进度未自动清除。`,
    removed,
    removedCount: removed.length,
  };
}

export async function deleteSubscriptions(
  ids: string[]
): Promise<{
  ok: boolean;
  reason?: string;
  tip?: string;
  removed?: Subscription[];
  removedCount?: number;
  skipped?: boolean;
}> {
  return runStoreMutation(() => deleteSubscriptionsUnlocked(ids));
}

/**
 * Limited-concurrency full pass.
 *
 * Concurrency slots are released when the per-channel refresh promise *settles*
 * (ok / fail / RSS deadline from knife 4). We do **not** wait for a late host HTTP
 * that may still occupy a connection after fetchWithDeadline abandons waiting.
 * Knife 5 and any future pool must use that same settle point — never the TCP teardown.
 *
 * Failures are isolated: one channel's error/timeout does not cancel siblings.
 * Mutations only run while activeIds is empty (same safety as sequential knife 2+3).
 */
async function processFullJob(job: FullJob): Promise<FullRefreshResult> {
  const byId = new Map<string, FullRefreshResult["results"][number]>();
  let allOk = true;
  const concurrency = clampRefreshConcurrency(
    job.deps.concurrency,
    DEFAULT_REFRESH_CONCURRENCY
  );
  const running = new Set<Promise<void>>();

  const record = (id: string, result: RefreshResult) => {
    if (!result.ok) {
      allOk = false;
      byId.set(id, {
        id,
        title: (result.subscription && result.subscription.title) || id,
        ok: false,
        reason: result.reason,
      });
    } else {
      byId.set(id, { id, title: result.subscription.title, ok: true });
    }
  };

  const runOne = async (id: string): Promise<void> => {
    job.activeIds.add(id);
    const slot = ensureChannelSlot(job, id);
    let result: RefreshResult;
    try {
      try {
        const existing = oneJobs.get(id);
        if (existing) {
          result = await existing;
        } else {
          // Slot release = settle of this promise (incl. RSS timeout).
          const p = refreshSubscription(id, job.deps);
          oneJobs.set(id, p);
          try {
            result = await p;
          } finally {
            oneJobs.delete(id);
          }
        }
      } catch (e) {
        result = { ok: false, reason: String(e ?? "刷新失败") };
      }
      slot.resolve(result);
      job.completedIds.add(id);
      record(id, result);
    } finally {
      job.activeIds.delete(id);
    }
  };

  try {
    while (job.pendingIds.length > 0 || running.size > 0) {
      if (job.activeIds.size === 0) {
        await drainMutations();
      }
      while (job.pendingIds.length > 0 && running.size < concurrency) {
        const id = job.pendingIds.shift()!;
        const p = runOne(id).finally(() => {
          running.delete(p);
        });
        running.add(p);
      }
      if (running.size === 0) break;
      await Promise.race(running);
    }
    await drainMutations();
    const results: FullRefreshResult["results"] = [];
    for (const id of job.snapshotIds) {
      const row = byId.get(id);
      if (row) results.push(row);
    }
    return { ok: allOk, results };
  } finally {
    for (const [cid, slot] of job.channelSlots) {
      if (!job.completedIds.has(cid)) {
        slot.resolve({ ok: false, reason: "未在本轮刷新" });
      }
    }
    if (fullJob === job) fullJob = null;
    kickMutationsIfIdle();
  }
}

function beginFullJob(deps: RefreshDeps, ids: string[]): FullJob {
  const job: FullJob = {
    promise: null as unknown as Promise<FullRefreshResult>,
    pendingIds: [...ids],
    activeIds: new Set(),
    completedIds: new Set(),
    snapshotIds: new Set(ids),
    channelSlots: new Map(),
    deps,
  };
  job.promise = processFullJob(job);
  fullJob = job;
  return job;
}

export async function refreshAll(deps: RefreshDeps = {}): Promise<
  FullRefreshResult & { started?: boolean; joined?: boolean }
> {
  if (fullStartArm) await fullStartArm;
  if (fullJob) {
    const r = await fullJob.promise;
    return { ...r, started: true, joined: true };
  }
  const list = await loadSubscriptions();
  const ids = list.map((s) => s.id);
  const job = beginFullJob(deps, ids);
  const r = await job.promise;
  return { ...r, started: true, joined: false };
}

export async function runScheduledRefreshAll(): Promise<void> {
  const result = await refreshAll({});
  await refreshScheduler.noteAttemptFinished(!!result.ok);
}

export async function runManualRefreshAll(): Promise<
  | { skipped: false; ok: boolean; results: FullRefreshResult["results"]; joined?: boolean; started?: boolean }
> {
  const result = await refreshAll({});
  if (result.ok && !result.joined) await refreshScheduler.noteSuccess();
  return { skipped: false, ok: result.ok, results: result.results, joined: result.joined, started: result.started };
}

/**
 * Accept a manual refresh without holding the HTTP handler for the full RSS pass.
 * Duplicate calls join the in-flight full job (started: true) instead of 409 skipped_busy.
 */
export function startManualRefreshAll(): { skipped: false; started: true; joined?: boolean } {
  if (fullJob || fullStartArm) return { skipped: false, started: true, joined: true };
  fullStartArm = (async () => {
    try {
      if (fullJob) return;
      const list = await loadSubscriptions();
      if (fullJob) return;
      const job = beginFullJob(
        {},
        list.map((s) => s.id)
      );
      // HTTP returns before RSS settles — still advance the schedule clock when
      // this pass finishes, otherwise「上次刷新」stays stuck on an older auto run.
      void job.promise
        .then(async (result) => {
          await refreshScheduler.noteAttemptFinished(!!result.ok);
        })
        .catch(async () => {
          await refreshScheduler.noteAttemptFinished(false);
        });
    } catch (e) {
      try {
        await appendLog("error", `手动刷新异常: ${sanitizeReason(e)}`);
      } catch {
        /* ignore */
      }
    } finally {
      fullStartArm = null;
      kickMutationsIfIdle();
    }
  })();
  return { skipped: false, started: true, joined: false };
}

/**
 * Kick a single-subscription refresh without awaiting RSS settle.
 * Mirrors `startManualRefreshAll`: HTTP returns immediately; clients poll refreshBusy.
 */
export async function startManualRefreshOne(
  id: string
): Promise<{ ok: true; started: true; joined: boolean } | { ok: false; reason: "not_found" }> {
  if (!id) return { ok: false, reason: "not_found" };
  const sub = await getSubscription(id);
  if (!sub) return { ok: false, reason: "not_found" };

  if (oneJobs.has(id)) {
    return { ok: true, started: true, joined: true };
  }

  const job = fullJob;
  if (job && (job.activeIds.has(id) || job.pendingIds.includes(id))) {
    if (!job.activeIds.has(id)) {
      job.pendingIds = [id, ...job.pendingIds.filter((x) => x !== id)];
    }
    // Attach to the full-job slot; do not await the channel promise.
    ensureChannelSlot(job, id);
    return { ok: true, started: true, joined: true };
  }

  if (fullStartArm) {
    // Arm is loading the subscription list; schedule after it without holding HTTP.
    // Keep id in oneArmIds so clients polling refreshOneIds do not think we finished early.
    const arm = fullStartArm;
    oneArmIds.add(id);
    void (async () => {
      try {
        await arm;
        if (oneJobs.has(id) || (fullJob && (fullJob.activeIds.has(id) || fullJob.pendingIds.includes(id)))) {
          if (fullJob && (fullJob.activeIds.has(id) || fullJob.pendingIds.includes(id))) {
            if (!fullJob.activeIds.has(id)) {
              fullJob.pendingIds = [id, ...fullJob.pendingIds.filter((x) => x !== id)];
            }
            ensureChannelSlot(fullJob, id);
          }
          return;
        }
        if (oneJobs.has(id)) return;
        const p = refreshSubscription(id, {});
        oneJobs.set(id, p);
        try {
          await p;
          // One-channel refresh must not push the global schedule clock.
        } finally {
          oneJobs.delete(id);
          kickMutationsIfIdle();
        }
      } catch {
        /* ignore */
      } finally {
        oneArmIds.delete(id);
      }
    })();
    return { ok: true, started: true, joined: true };
  }

  const p = refreshSubscription(id, {});
  oneJobs.set(id, p);
  void (async () => {
    try {
      await p;
      // One-channel refresh must not push the global schedule clock.
    } finally {
      oneJobs.delete(id);
      kickMutationsIfIdle();
    }
  })();
  return { ok: true, started: true, joined: false };
}

/** Await a single-subscription refresh (tests / internal callers). Prefer `startManualRefreshOne` on HTTP. */
export async function runManualRefreshOne(id: string): Promise<
  | { skipped: false; result: RefreshResult; joined?: boolean }
  | { skipped: true; reason: "skipped_busy" }
> {
  if (!id) return { skipped: false, result: { ok: false, reason: "订阅不存在" } };

  if (fullStartArm) await fullStartArm;

  // Coalesce with standalone in-flight.
  const existingOne = oneJobs.get(id);
  if (existingOne) {
    const result = await existingOne;
    return { skipped: false, result, joined: true };
  }

  const job = fullJob;
  if (job) {
    if (job.activeIds.has(id) || job.pendingIds.includes(id)) {
      if (!job.activeIds.has(id)) {
        // Jump unstarted channel to the front of the pending queue.
        job.pendingIds = [id, ...job.pendingIds.filter((x) => x !== id)];
      }
      const result = await ensureChannelSlot(job, id).promise;
      return { skipped: false, result, joined: true };
    }
    // Already finished in this full pass (or not in snapshot): allow a fresh one.
  }

  const p = refreshSubscription(id, {});
  oneJobs.set(id, p);
  try {
    const result = await p;
    // One-channel refresh must not push the global schedule clock.
    return { skipped: false, result, joined: false };
  } finally {
    oneJobs.delete(id);
    kickMutationsIfIdle();
  }
}
