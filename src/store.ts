import type { RefreshScheduleState } from "./schedule";
import { DEFAULT_REFRESH_SCHEDULE, normalizeIntervalHours } from "./schedule";
import { feedIdFromUrl, normalizeFeedUrl } from "./hash";
import { usableCoverUrl } from "./coverUrl";
import { applyHistorySafetyCap, episodeAliasKeys, episodeKey } from "./historyCap";
import { dedupeSubscriptionList } from "./subscriptionDedupe";
import {
  SUBS_KEY,
  SUBS_LAYOUT_KEY,
  SUBS_PRE_SPLIT_KEY,
  countEpisodesInBlob,
  episodeCountForMeta,
  isSubscriptionsLayoutReady,
  parseSubscriptionsLayout,
  sameEpisodeCounts,
  subEpisodesKey,
  subscriptionMetaForStorage,
  subscriptionsBlobHasEmbeddedEpisodes,
  type SubscriptionsLayout,
} from "./subscriptionSplit";

/**
 * Legacy default of the removed "keep newest N" setting. Stored but no longer
 * read by refresh or storage; kept so the settings shape does not change.
 */
export const DEFAULT_MAX_EPISODES = 50;

/** Legacy ceiling of the removed "keep newest N" setting (clamp only). */
export const MAX_AUTO_WINDOW = 200;

/**
 * Safety ceiling for the stored episode index of every channel.
 * Not a settings item.
 */
export const MAX_HISTORY_INDEX = 2000;

/** Coerce skip-intro / skip-outro seconds into 0..MAX_SKIP_SEC. */
export function clampSkipSec(value: unknown, fallback = 0): number {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string" && !value.trim()) return fallback;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  const rounded = Math.round(n);
  if (rounded < 0) return 0;
  if (rounded > MAX_SKIP_SEC) return MAX_SKIP_SEC;
  return rounded;
}

/**
 * Normalize a raw chapters array from storage or RSS.
 * Drops non-positive starts, sorts ascending, dedupes by startSec, caps length/title.
 */
export function normalizeChapters(raw: unknown): EpisodeChapter[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const byStart = new Map<number, EpisodeChapter>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const start = typeof o.startSec === "number" ? o.startSec : Number(o.startSec);
    if (!Number.isFinite(start) || start < 0) continue;
    const startSec = Math.round(start);
    const titleRaw = typeof o.title === "string" ? o.title.trim() : "";
    const title =
      titleRaw.length > MAX_CHAPTER_TITLE_CHARS
        ? titleRaw.slice(0, MAX_CHAPTER_TITLE_CHARS) + "…"
        : titleRaw || `章节 ${startSec}s`;
    if (!byStart.has(startSec)) byStart.set(startSec, { startSec, title });
  }
  if (!byStart.size) return undefined;
  return Array.from(byStart.values())
    .sort((a, b) => a.startSec - b.startSec)
    .slice(0, MAX_CHAPTERS);
}

/** Coerce any user/legacy value into the valid 1..MAX_AUTO_WINDOW range. */
export function clampMaxEpisodes(value: unknown, fallback = DEFAULT_MAX_EPISODES): number {
  // `null` / `""` mean "unset", not "zero" — fall back to the default instead of
  // collapsing to 1.
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string" && !value.trim()) return fallback;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  const rounded = Math.round(n);
  if (rounded < 1) return 1;
  if (rounded > MAX_AUTO_WINDOW) return MAX_AUTO_WINDOW;
  return rounded;
}

export type GuidSource = "rss" | "enclosure";

/**
 * ShowNote is by far the largest part of the stored index (measured ~88% of the
 * subscriptions file). Capping at 6k characters keeps ~90% of episodes intact
 * while making a deep index affordable: at depth 200 across 29 feeds the file
 * lands around 10 MB instead of 26 MB.
 */
export const MAX_SHOW_NOTE_CHARS = 6000;

/** Per-subscription skip-intro / skip-outro ceiling (seconds). */
export const MAX_SKIP_SEC = 600;

/** Max chapters retained per episode in the local index. */
export const MAX_CHAPTERS = 200;

/** Chapter title cap so the subscriptions file stays lean. */
export const MAX_CHAPTER_TITLE_CHARS = 120;

export type EpisodeChapter = {
  startSec: number;
  title: string;
};

export interface EpisodeSummary {
  title: string;
  guid: string | null;
  /** How episode identity was derived; enclosure-based resume is not guaranteed across URL changes. */
  guidSource: GuidSource;
  pubDate: string | null;
  pubDateMs: number | null;
  durationSec: number | null;
  coverUrl: string | null;
  enclosureUrl: string;
  dedupKey: string;
  /** Plain-text show notes from RSS (content:encoded / description). */
  description?: string | null;
  songId?: number;
  /** Inline chapters from Podlove / shownote timestamps (optional). */
  chapters?: EpisodeChapter[];
  /**
   * Podcasting 2.0 chapters JSON URL from the feed (optional).
   * Persisted so a later refresh (incl. a 304 backfill pass) can fetch remote
   * chapters for episodes whose inline list is missing/too short.
   */
  chaptersUrl?: string;
}

export interface FavoriteEpisode {
  feedUrl: string;
  guid: string;
  title: string;
  showTitle: string;
  coverUrl: string | null;
  dedupKey: string;
  subscriptionId: string;
  durationSec: number | null;
  favoritedAt: number;
}

export interface Subscription {
  id: string;
  url: string;
  title: string;
  author: string | null;
  /** Channel / show description from the feed (plain or light markup). */
  description: string | null;
  coverUrl: string | null;
  createdAt: number;
  updatedAt: number;
  lastSuccessAt: number | null;
  /** HTTP cache from the last 200 RSS response (If-None-Match). */
  rssEtag?: string | null;
  /** HTTP Last-Modified from the last 200 RSS response. */
  rssLastModified?: string | null;
  lastError: string | null;
  lastSkippedNonAudio: number;
  episodeCount: number;
  truncated: boolean;
  /** User asked this channel to keep a deeper history index. */
  historyIndexed: boolean;
  historyIndexStatus: "idle" | "running" | "success" | "error";
  historyIndexError: string | null;
  historyIndexAt: number | null;
  /** Audio items last seen in the feed itself (may exceed what we store). */
  feedEpisodeCount: number;
  /** True when a deep index hit MAX_HISTORY_INDEX and dropped the middle. */
  historyIndexCapped: boolean;
  /** Dedup key of the earliest episode pinned on first successful deep index. */
  historyEarliestDedupKey: string | null;
  historyEarliestConfirmed: boolean;
  /** Skip this many seconds at the start when there is no mid-track progress. 0 = off. */
  skipIntroSec: number;
  /** Treat remaining ≤ this many seconds as finished and seek to the tail. 0 = off. */
  skipOutroSec: number;
  /** Optional user group label for filtering; null/empty = ungrouped. */
  group: string | null;
  /**
   * Channel-level star (separate from episode favourites / groups).
   * null / absent = not starred; number = when it was last starred (ms).
   */
  starredAt: number | null;
  /** Skip this channel in scheduled and manual refresh-all passes. Default false. */
  autoRefreshPaused?: boolean;
  /** Optional user display alias (never mutates url, id, guid, or source title). */
  customTitle?: string | null;
  /**
   * True once this channel has merged a full feed under the keep-previous rule.
   * Absent / false (channels stored before the rule changed) = the next refresh
   * fetches the feed without conditional headers, then sets this after a
   * successful merge. A 304 or a failed fetch leaves it unchanged.
   */
  retainMerged?: boolean;
  /** Episode index (<= MAX_HISTORY_INDEX for every channel). */
  episodes: EpisodeSummary[];
}

/** Max characters kept for a subscription group label. */
export const MAX_GROUP_NAME_CHARS = 40;

/** Normalize a group label: trim, collapse spaces, cap length; empty → null. */
export function normalizeGroupName(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw)
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return null;
  return s.length > MAX_GROUP_NAME_CHARS ? s.slice(0, MAX_GROUP_NAME_CHARS) : s;
}

/** Max characters kept for a user-defined channel display alias. */
export const MAX_CUSTOM_TITLE_CHARS = 80;

/** Normalize a custom channel display alias: trim, collapse spaces, cap length; empty → null. */
export function normalizeCustomTitle(raw: unknown): string | null {
  if (raw == null) return null;
  const v = String(raw)
    .replace(/\s+/g, " ")
    .trim();
  if (!v) return null;
  return v.length > MAX_CUSTOM_TITLE_CHARS ? v.slice(0, MAX_CUSTOM_TITLE_CHARS) : v;
}

export function defaultHistoryIndexFields(): {
  historyIndexed: boolean;
  historyIndexStatus: "idle" | "running" | "success" | "error";
  historyIndexError: string | null;
  historyIndexAt: number | null;
  feedEpisodeCount: number;
  historyIndexCapped: boolean;
  historyEarliestDedupKey: string | null;
  historyEarliestConfirmed: boolean;
} {
  return {
    historyIndexed: false,
    historyIndexStatus: "idle",
    historyIndexError: null,
    historyIndexAt: null,
    feedEpisodeCount: 0,
    historyIndexCapped: false,
    historyEarliestDedupKey: null,
    historyEarliestConfirmed: false,
  };
}

export type SubsLayout = "compact" | "large";
/** Subscription list order: user-dragged custom order vs display-only auto sort. */
export type SubsSort = "custom" | "name" | "added" | "frequent";

export interface PluginSettings {
  maxEpisodes: number;
  /** Persisted id of the fixed host playlist「播客」. */
  podcastPlaylistId: number | null;
  podcastPlaylistName: string;
  /** Inter-plugin action name used to hand a song to the MIoT plugin. */
  castAction: string;
  /**
   * Remove an episode from the host「播客」playlist once it finishes.
   *
   * Kept from the previous version and now opt-out: without it the playlist
   * grows forever, because the host never drops finished tracks by itself.
   * Turning it off means the list only ever shrinks through「移除已听完」.
   */
  removeFinishedFromQueue: boolean;
  /**
   * After a successful cast, best-effort seek the start episode on the
   * speaker to the plugin-saved listening progress (speaker relay).
   * Opt-out like removeFinishedFromQueue: absent (older installs) keeps
   * the relay on; only an explicit false disables it.
   */
  speakerResumeFromProgress: boolean;
  /** Subscription directory layout: compact rows vs large covers. */
  subsLayout: SubsLayout;
  /** Display-only subscription sort. Absent/upgraded installs stay custom. */
  subsSort: SubsSort;
  /** Optional subtle border around each row card; default off. */
  listCardBorders: boolean;
  /** Show the collapsible chapters panel in the episode detail view. */
  showChapters: boolean;
  /**
   * Show the star and「常听」badges on subscription cards (list and large
   * layouts). Display-only: starring and「按常听」sorting keep working when
   * hidden. Opt-out: absent (older installs) keeps the badges visible.
   */
  showBadges: boolean;
}

export function normalizeSubsLayout(raw: unknown, fallback: SubsLayout = "compact"): SubsLayout {
  return raw === "large" ? "large" : raw === "compact" ? "compact" : fallback;
}

export function normalizeSubsSort(raw: unknown, fallback: SubsSort = "custom"): SubsSort {
  return raw === "name" || raw === "added" || raw === "custom" || raw === "frequent"
    ? raw
    : fallback;
}

export interface EpisodeProgress {
  feedUrl: string;
  guid: string;
  positionSec: number;
  durationSec: number | null;
  completed: boolean;
  /**
   * Explicit user「已听完」mark. Kept independent from `completed` so it
   * survives mid-track positions that the healed `completed` flag rejects.
   */
  manualCompleted?: boolean;
  /** User explicitly canceled「已听完」; wins over near-end / sticky completed. */
  manualUncompleted?: boolean;
  updatedAt: number;
  lastSongId: number | null;
  lastPlayedAt: number | null;
}

/**
 * One entry in the playback history.
 *
 * Progress answers "where was I"; history answers "what did I listen to".
 * They are deliberately separate: progress is keyed per episode and is
 * overwritten in place, so it can never represent repeated listens or an
 * ordered feed.
 */
export interface HistoryEntry {
  feedUrl: string;
  guid: string;
  title: string;
  showTitle: string;
  coverUrl: string | null;
  durationSec: number | null;
  songId: number | null;
  subscriptionId: string;
  dedupKey: string;
  /** Last time this episode started playing. */
  playedAt: number;
  /** Highest position reached, for the progress badge in the list. */
  positionSec: number;
  completed: boolean;
  /** Explicit user「已听完」mark (independent of position / natural finish). */
  manualCompleted?: boolean;
  /** User explicitly canceled「已听完」; wins over near-end / sticky completed. */
  manualUncompleted?: boolean;
}

/* SUBS_KEY imported from ./subscriptionSplit */
const SETTINGS_KEY = "settings";
const SCHEDULE_KEY = "refresh_schedule";
const LOG_KEY = "recent_log";
const PROGRESS_KEY = "progress";
const FAVORITES_KEY = "favorites";
const HISTORY_KEY = "play_history";
/**
 * Append-only listening ledger (start/finish/leave). Independent from the
 * deduped, 200-row `play_history`; see src/listeningLog.ts.
 */
export const LISTENING_LOG_KEY = "listening_log";
/**
 * Per-session cumulative listening state (listenedSec + last position).
 * Kept separate from the append-only log so a plugin reload can resume the
 * session without writing progress rows into the ledger.
 */
export const LISTENING_SESSIONS_KEY = "listening_sessions";
/** songId → { feedUrl, guid }. Short-lived bridge; SoT keys stay feedUrl+guid. */
const SONG_MAPPING_KEY = "song_mapping";
const MAX_LOG = 40;
const MAX_FAVORITES = 200;
/** Newest-first playback history. Small on purpose: it is a browsing aid. */
export const MAX_HISTORY = 200;
/** Cap songId→episode bridges; stale ids are pruned opportunistically. */
export const MAX_SONG_MAPPINGS = 500;
export {
  COMPLETED_NEAR_END_SEC,
  COMPLETED_NEAR_END_RATIO,
  isEpisodeCompleted,
  isNearEnd,
  nearEndWindowSec,
  effectiveProgress,
  resolveDurationSec,
} from "./progressMath";
import {
  COMPLETED_NEAR_END_SEC,
  RESUME_MIN_SEC,
  isEpisodeCompleted,
  isNearEnd,
  effectiveProgress,
} from "./progressMath";
export const DEFAULT_PODCAST_PLAYLIST_NAME = "播客";

export const DEFAULT_CAST_ACTION = "play";

/**
 * How incoming positionSec merges with the stored value.
 *
 * `"latest"` / `"seek"` — accept the newest reported position and let
 * `completed` follow it (plus an explicit completed flag); this is the default.
 * A genuine move to a lower position replaces the older bookmark, so replay can
 * recover from a stale high-water/completed record.
 *
 * `"max"` — legacy conservative merge kept for explicit callers. Near-zero
 * samples never wipe a real bookmark and the old completed flag is sticky.
 */
export type ProgressWriteMode = "latest" | "seek" | "max";

export interface SongEpisodeRef {
  feedUrl: string;
  guid: string;
  updatedAt: number;
}

/**
 * Serialise read-modify-write against one storage JSON blob so parallel
 * writers cannot clobber each other.
 */
const storageChains = new Map<string, Promise<unknown>>();
/** In-memory episode map for full-scan paths; invalidated on channel writes. */
let episodesMemoryCache: Map<string, EpisodeSummary[]> | null = null;
/**
 * Per-channel guid -> episode index, same lifetime as episodesMemoryCache.
 * Key is episodeIdentityKey(...).guid; the first episode for a key wins,
 * matching findEpisodeMeta's scan order.
 */
let episodesIndexMemoryCache: Map<string, Map<string, EpisodeSummary>> | null = null;

export function withStorageLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = storageChains.get(key) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  storageChains.set(
    key,
    run.then(
      () => undefined,
      () => undefined
    )
  );
  return run;
}

/** Test-only: drop in-flight lock chains so cases do not share stale queues. */
export function __resetStorageLocksForTests(): void {
  storageChains.clear();
  episodesMemoryCache = null;
  episodesIndexMemoryCache = null;
}

/** Canonical progress / history / mapping key: normalize(feedUrl)::guid */
export function episodeStorageKey(feedUrl: string, guid: string): string {
  return `${normalizeFeedUrl(feedUrl)}::${guid}`;
}

/** Empty or the store fallback "Untitled" — not a real episode title. */
export function isPlaceholderTitle(title?: string | null): boolean {
  const t = String(title || "").trim();
  return !t || t === "Untitled";
}

export type EpisodeDisplayMeta = {
  title?: string;
  showTitle?: string;
  /** Channel author — used to heal history rows that stored author as showTitle. */
  author?: string;
  coverUrl?: string | null;
  durationSec?: number | null;
  subscriptionId?: string;
  dedupKey?: string;
};

/**
 * Look up episode display fields from the subscription index by feedUrl+guid.
 * Channel artwork is not returned as coverUrl (display fallback is separate).
 */
export function findEpisodeMeta(
  subs: Subscription[],
  feedUrl: string,
  guid: string
): EpisodeDisplayMeta | null {
  const targetGuid = String(guid || "").trim();
  const key = episodeStorageKey(feedUrl, guid);
  if (!key.endsWith("::" + targetGuid) || key.startsWith("::")) return null;
  const targetNormUrl = normalizeFeedUrl(feedUrl);
  for (const sub of Array.isArray(subs) ? subs : []) {
    if (!sub) continue;
    // Channel match stays normalizeFeedUrl(feed) — skip other channels entirely.
    if (normalizeFeedUrl(sub.url) !== targetNormUrl) continue;
    for (const ep of sub.episodes || []) {
      if (!ep) continue;
      const id = episodeIdentityKey(sub.url, ep.guid, ep.enclosureUrl);
      if (!id.guid) continue;
      if (id.guid !== targetGuid) continue;
      return episodeDisplayMeta(sub, ep);
    }
  }
  return null;
}

function episodeDisplayMeta(sub: Subscription, ep: EpisodeSummary): EpisodeDisplayMeta {
  const title = !isPlaceholderTitle(ep.title) ? ep.title.trim() : undefined;
  return {
    title,
    showTitle: sub.title && sub.title.trim() ? sub.title.trim() : undefined,
    author: sub.author && String(sub.author).trim() ? String(sub.author).trim() : undefined,
    coverUrl: typeof ep.coverUrl === "string" && ep.coverUrl ? ep.coverUrl : null,
    durationSec: ep.durationSec ?? null,
    subscriptionId: sub.id,
    dedupKey: ep.dedupKey,
  };
}

function channelDisplayMeta(sub: Subscription): EpisodeDisplayMeta {
  return {
    showTitle: sub.title && sub.title.trim() ? sub.title.trim() : undefined,
    author: sub.author && String(sub.author).trim() ? String(sub.author).trim() : undefined,
    subscriptionId: sub.id,
  };
}

/** First subscription whose normalized URL equals the feed. Does not read episodes. */
function findChannelByNormUrl(subs: Subscription[], feedUrl: string): Subscription | null {
  const targetNormUrl = normalizeFeedUrl(feedUrl);
  if (!targetNormUrl) return null;
  for (const sub of Array.isArray(subs) ? subs : []) {
    if (!sub) continue;
    if (normalizeFeedUrl(sub.url) === targetNormUrl) return sub;
  }
  return null;
}

function matchingChannelsByNormUrl(subs: Subscription[], feedUrl: string): Subscription[] {
  const targetNormUrl = normalizeFeedUrl(feedUrl);
  if (!targetNormUrl) return [];
  const out: Subscription[] = [];
  for (const sub of Array.isArray(subs) ? subs : []) {
    if (!sub) continue;
    if (normalizeFeedUrl(sub.url) === targetNormUrl) out.push(sub);
  }
  return out;
}

function episodeIndexForChannel(
  id: string,
  subUrl: string,
  episodes: EpisodeSummary[]
): Map<string, EpisodeSummary> {
  const cached = episodesIndexMemoryCache?.get(id);
  if (cached) return cached;
  const index = new Map<string, EpisodeSummary>();
  for (const ep of episodes || []) {
    if (!ep) continue;
    const ident = episodeIdentityKey(subUrl, ep.guid, ep.enclosureUrl);
    if (!ident.guid) continue;
    if (!index.has(ident.guid)) index.set(ident.guid, ep);
  }
  if (!episodesIndexMemoryCache) episodesIndexMemoryCache = new Map();
  episodesIndexMemoryCache.set(id, index);
  return index;
}

function lookupIndexedEpisode(
  sub: Subscription,
  episodes: EpisodeSummary[],
  feedUrl: string,
  guid: string
): EpisodeSummary | null {
  const targetGuid = String(guid || "").trim();
  const key = episodeStorageKey(feedUrl, guid);
  if (!key.endsWith("::" + targetGuid) || key.startsWith("::")) return null;
  const index = episodeIndexForChannel(sub.id, sub.url, episodes);
  return index.get(targetGuid) || null;
}

export type ChannelDisplayMeta = {
  showTitle?: string;
  author?: string;
  subscriptionId?: string;
};

/**
 * Channel title / author / id for a feed URL. Reads subscription metadata only.
 * Match is normalizeFeedUrl(feedUrl), same as findEpisodeMeta.
 */
export async function findChannelMetaByFeed(feedUrl: string): Promise<ChannelDisplayMeta | null> {
  const subs = await loadSubscriptions();
  const sub = findChannelByNormUrl(subs, feedUrl);
  if (!sub) return null;
  return channelDisplayMeta(sub);
}

/**
 * Episode display fields for one feed + guid.
 * Locates the channel by normalizeFeedUrl, then reads only that channel's episodes.
 */
export async function findEpisodeMetaByFeed(
  feedUrl: string,
  guid: string
): Promise<EpisodeDisplayMeta | null> {
  const targetGuid = String(guid || "").trim();
  const key = episodeStorageKey(feedUrl, guid);
  if (!key.endsWith("::" + targetGuid) || key.startsWith("::")) return null;
  return withStorageLock(SUBS_KEY, async () => {
    const metas = await readSubscriptionsUnlocked();
    const matches = matchingChannelsByNormUrl(metas, feedUrl);
    if (!matches.length) return null;
    if (!episodesMemoryCache) episodesMemoryCache = new Map();
    for (const sub of matches) {
      const episodes = await readEpisodesFromKeyUnlocked(sub.id);
      const ep = lookupIndexedEpisode(sub, episodes, feedUrl, guid);
      if (ep) return episodeDisplayMeta(sub, ep);
    }
    return null;
  });
}

/** Read episode lists for specific channels only. Caller decides which ids. */
export async function loadEpisodesForChannelIds(
  ids: string[]
): Promise<Map<string, EpisodeSummary[]>> {
  return withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
    if (!episodesMemoryCache) episodesMemoryCache = new Map();
    const out = new Map<string, EpisodeSummary[]>();
    for (const id of ids) {
      if (!id || out.has(id)) continue;
      out.set(id, await readEpisodesFromKeyUnlocked(id));
    }
    return out;
  });
}

function preferRealTitle(incoming?: string | null, existing?: string | null): string {
  if (incoming && !isPlaceholderTitle(incoming)) return incoming.trim();
  if (existing && !isPlaceholderTitle(existing)) return existing;
  return "Untitled";
}

function preferShowTitle(incoming?: string | null, existing?: string | null): string {
  const a = incoming && incoming.trim() ? incoming.trim() : "";
  if (a) return a;
  const b = existing && existing.trim() ? existing.trim() : "";
  return b;
}

const DEFAULT_SETTINGS: PluginSettings = {
  maxEpisodes: DEFAULT_MAX_EPISODES,
  podcastPlaylistId: null,
  podcastPlaylistName: DEFAULT_PODCAST_PLAYLIST_NAME,
  castAction: DEFAULT_CAST_ACTION,
  removeFinishedFromQueue: true,
  speakerResumeFromProgress: true,
  subsLayout: "compact",
  subsSort: "custom",
  listCardBorders: false,
  showChapters: true,
  showBadges: true,
};

function asObject(raw: unknown): Record<string, unknown> {
  if (raw == null) return {};
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === "object") return raw as Record<string, unknown>;
  return {};
}

function numOr(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

export function sanitizeReason(raw: unknown): string {
  let s = String(raw ?? "").trim();
  // Strip query strings that may contain tokens.
  s = s.replace(/https?:\/\/[^\s]+/gi, (url) => {
    try {
      const u = new URL(url);
      return `${u.origin}${u.pathname}`;
    } catch {
      return "[url]";
    }
  });
  if (!s) return "未知错误";
  if (s.length > 200) s = s.slice(0, 200) + "…";
  return s;
}

export function episodeIdentityKey(feedUrl: string, guid: string | null, enclosureUrl: string): {
  guid: string;
  guidSource: GuidSource;
} {
  const g = typeof guid === "string" ? guid.trim() : "";
  if (g) return { guid: g, guidSource: "rss" };
  const enc = String(enclosureUrl || "").trim();
  return { guid: enc || "unknown", guidSource: "enclosure" };
}

function normalizeEpisode(raw: unknown): EpisodeSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const title = typeof o.title === "string" ? o.title : "";
  const enclosureUrl = typeof o.enclosureUrl === "string" ? o.enclosureUrl : "";
  const dedupKey = typeof o.dedupKey === "string" ? o.dedupKey : "";
  if (!enclosureUrl && !dedupKey) return null;
  const guidRaw = typeof o.guid === "string" ? o.guid : null;
  const identity = episodeIdentityKey("", guidRaw, enclosureUrl);
  const guidSource: GuidSource =
    o.guidSource === "enclosure" || o.guidSource === "rss" ? o.guidSource : identity.guidSource;
  const ep: EpisodeSummary = {
    title: title || "Untitled",
    guid: guidRaw,
    guidSource,
    pubDate: typeof o.pubDate === "string" ? o.pubDate : null,
    pubDateMs: typeof o.pubDateMs === "number" && Number.isFinite(o.pubDateMs) ? o.pubDateMs : null,
    durationSec:
      typeof o.durationSec === "number" && Number.isFinite(o.durationSec) ? o.durationSec : null,
    coverUrl: typeof o.coverUrl === "string" ? o.coverUrl : null,
    enclosureUrl,
    dedupKey,
  };
  if (typeof o.description === "string" && o.description.trim()) {
    ep.description =
      o.description.length > MAX_SHOW_NOTE_CHARS
        ? o.description.slice(0, MAX_SHOW_NOTE_CHARS) + "…"
        : o.description;
  } else {
    ep.description = null;
  }
  if (typeof o.songId === "number" && Number.isFinite(o.songId)) ep.songId = o.songId;
  const chapters = normalizeChapters(o.chapters);
  if (chapters && chapters.length) ep.chapters = chapters;
  if (typeof o.chaptersUrl === "string" && /^https?:\/\//i.test(o.chaptersUrl.trim())) {
    ep.chaptersUrl = o.chaptersUrl.trim();
  }
  return ep;
}

function favoriteKey(feedUrl: string, guid: string): string {
  return `${normalizeFeedUrl(feedUrl)}::${guid}`;
}

function normalizeFavorite(raw: unknown): FavoriteEpisode | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const feedUrl = typeof o.feedUrl === "string" ? o.feedUrl : "";
  const guid = typeof o.guid === "string" ? o.guid : "";
  if (!feedUrl || !guid) return null;
  return {
    feedUrl,
    guid,
    title: typeof o.title === "string" && o.title.trim() ? o.title.trim() : "Untitled",
    showTitle: typeof o.showTitle === "string" ? o.showTitle : "",
    coverUrl: typeof o.coverUrl === "string" ? o.coverUrl : null,
    dedupKey: typeof o.dedupKey === "string" ? o.dedupKey : "",
    subscriptionId: typeof o.subscriptionId === "string" ? o.subscriptionId : "",
    durationSec:
      typeof o.durationSec === "number" && Number.isFinite(o.durationSec) ? o.durationSec : null,
    favoritedAt: numOr(o.favoritedAt, Date.now()),
  };
}

export async function loadFavorites(): Promise<FavoriteEpisode[]> {
  try {
    const raw = await songloft.storage.get(FAVORITES_KEY);
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(data)) return [];
    return (data.map(normalizeFavorite).filter(Boolean) as FavoriteEpisode[])
      .sort((a, b) => b.favoritedAt - a.favoritedAt)
      .slice(0, MAX_FAVORITES);
  } catch {
    return [];
  }
}

export async function saveFavorites(list: FavoriteEpisode[]): Promise<FavoriteEpisode[]> {
  const next = list
    .slice()
    .sort((a, b) => b.favoritedAt - a.favoritedAt)
    .slice(0, MAX_FAVORITES);
  await songloft.storage.set(FAVORITES_KEY, next);
  return next;
}

export async function isFavorited(feedUrl: string, guid: string): Promise<boolean> {
  const list = await loadFavorites();
  const key = favoriteKey(feedUrl, guid);
  return list.some((f) => favoriteKey(f.feedUrl, f.guid) === key);
}

export async function toggleFavorite(input: {
  feedUrl: string;
  guid: string;
  title?: string;
  showTitle?: string;
  coverUrl?: string | null;
  dedupKey?: string;
  subscriptionId?: string;
  durationSec?: number | null;
}): Promise<{ favorited: boolean; favorites: FavoriteEpisode[] }> {
  const feedUrl = String(input.feedUrl || "").trim();
  const guid = String(input.guid || "").trim();
  if (!feedUrl || !guid) {
    return { favorited: false, favorites: await loadFavorites() };
  }
  const list = await loadFavorites();
  const key = favoriteKey(feedUrl, guid);
  const idx = list.findIndex((f) => favoriteKey(f.feedUrl, f.guid) === key);
  if (idx >= 0) {
    list.splice(idx, 1);
    const favorites = await saveFavorites(list);
    return { favorited: false, favorites };
  }
  list.unshift({
    feedUrl,
    guid,
    title: input.title || "Untitled",
    showTitle: input.showTitle || "",
    coverUrl: input.coverUrl ?? null,
    dedupKey: input.dedupKey || "",
    subscriptionId: input.subscriptionId || "",
    durationSec: input.durationSec ?? null,
    favoritedAt: Date.now(),
  });
  const favorites = await saveFavorites(list);
  return { favorited: true, favorites };
}

/* ------------------------------------------------------------------ */
/* play history                                                        */
/* ------------------------------------------------------------------ */

function normalizeHistoryEntry(raw: unknown): HistoryEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const feedUrl = typeof o.feedUrl === "string" ? o.feedUrl.trim() : "";
  const guid = typeof o.guid === "string" ? o.guid.trim() : "";
  if (!feedUrl || !guid) return null;
  const num = (v: unknown, d: number) =>
    typeof v === "number" && Number.isFinite(v) ? v : d;
  const manualUncompleted = o.manualUncompleted === true;
  const manualCompleted = o.manualCompleted === true && !manualUncompleted;
  return {
    feedUrl: normalizeFeedUrl(feedUrl) || feedUrl,
    guid,
    title: typeof o.title === "string" && o.title.trim() ? o.title : "Untitled",
    showTitle: typeof o.showTitle === "string" ? o.showTitle : "",
    coverUrl: typeof o.coverUrl === "string" && o.coverUrl ? o.coverUrl : null,
    durationSec:
      typeof o.durationSec === "number" && Number.isFinite(o.durationSec) && o.durationSec > 0
        ? o.durationSec
        : null,
    songId: typeof o.songId === "number" && Number.isFinite(o.songId) ? o.songId : null,
    subscriptionId: typeof o.subscriptionId === "string" ? o.subscriptionId : "",
    dedupKey: typeof o.dedupKey === "string" ? o.dedupKey : "",
    playedAt: num(o.playedAt, 0),
    positionSec: Math.max(0, num(o.positionSec, 0)),
    completed: manualUncompleted
      ? false
      : o.completed === true || manualCompleted,
    manualCompleted,
    manualUncompleted,
  };
}

async function loadHistoryUnlocked(): Promise<HistoryEntry[]> {
  try {
    const raw = await songloft.storage.get(HISTORY_KEY);
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(data)) return [];
    return (data.map(normalizeHistoryEntry).filter(Boolean) as HistoryEntry[])
      .sort((a, b) => b.playedAt - a.playedAt)
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

function applyMetaToHistory(entry: HistoryEntry, meta: EpisodeDisplayMeta | null): HistoryEntry {
  if (!meta) return entry;
  let changed = false;
  const next: HistoryEntry = { ...entry };
  if (isPlaceholderTitle(next.title) && meta.title) {
    next.title = meta.title;
    changed = true;
  }
  if (meta.showTitle) {
    const stored = String(next.showTitle || "").trim();
    const author = String(meta.author || "").trim();
    const channel = String(meta.showTitle).trim();
    // Empty, or previously wrote host artist (author) as the show name.
    if (!stored || (author && stored === author && stored !== channel)) {
      next.showTitle = channel;
      changed = true;
    }
  }
  if (!next.coverUrl && meta.coverUrl) {
    next.coverUrl = meta.coverUrl;
    changed = true;
  }
  if ((next.durationSec == null || next.durationSec <= 0) && meta.durationSec && meta.durationSec > 0) {
    next.durationSec = meta.durationSec;
    changed = true;
  }
  if (!next.subscriptionId && meta.subscriptionId) {
    next.subscriptionId = meta.subscriptionId;
    changed = true;
  }
  if (!next.dedupKey && meta.dedupKey) {
    next.dedupKey = meta.dedupKey;
    changed = true;
  }
  return changed ? next : entry;
}

function historyNeedsEpisodeFields(entry: HistoryEntry): boolean {
  return (
    isPlaceholderTitle(entry.title) ||
    !entry.coverUrl ||
    !(entry.durationSec != null && entry.durationSec > 0) ||
    !entry.dedupKey
  );
}

/**
 * Fill history display fields without scanning every channel's episodes.
 *
 * Channel match is normalizeFeedUrl only (not subscriptionId).
 * Channel title / author heal / subscriptionId come from subscription metadata.
 * Episode fields are read only for channels that still miss title, cover,
 * duration, or dedupKey.
 *
 * Caller holds HISTORY_KEY. This takes SUBS_KEY, keeping HISTORY -> SUBS.
 */
async function enrichHistoryFromSubscriptions(list: HistoryEntry[]): Promise<{
  list: HistoryEntry[];
  changed: boolean;
}> {
  if (!list.length) return { list, changed: false };
  return withStorageLock(SUBS_KEY, async () => {
    const subs = await readSubscriptionsUnlocked();
    if (!subs.length) return { list, changed: false };

    const channelsByNorm = new Map<string, Subscription[]>();
    for (const sub of subs) {
      if (!sub) continue;
      const norm = normalizeFeedUrl(sub.url);
      if (!norm) continue;
      const group = channelsByNorm.get(norm);
      if (group) group.push(sub);
      else channelsByNorm.set(norm, [sub]);
    }

    let changed = false;
    const next = list.slice();
    // History indexes that still need episode fields, grouped by matched channels.
    const pending: { channels: Subscription[]; indexes: number[] }[] = [];
    const pendingByFirstId = new Map<string, { channels: Subscription[]; indexes: number[] }>();

    for (let i = 0; i < next.length; i++) {
      const h = next[i];
      const norm = normalizeFeedUrl(h.feedUrl);
      const channels = norm ? channelsByNorm.get(norm) : undefined;
      if (!channels || !channels.length) continue;
      if (historyNeedsEpisodeFields(h)) {
        const firstId = channels[0].id;
        let group = pendingByFirstId.get(firstId);
        if (!group) {
          group = { channels, indexes: [] };
          pendingByFirstId.set(firstId, group);
          pending.push(group);
        }
        group.indexes.push(i);
        continue;
      }
      // Episode fields already complete: still heal showTitle / subscriptionId
      // from channel metadata, without reading episodes.
      const enriched = applyMetaToHistory(h, channelDisplayMeta(channels[0]));
      if (enriched !== h) {
        changed = true;
        next[i] = enriched;
      }
    }

    if (!pending.length) return { list: changed ? next : list, changed };

    if (!episodesMemoryCache) episodesMemoryCache = new Map();
    for (const group of pending) {
      for (const i of group.indexes) {
        const h = next[i];
        let found: EpisodeDisplayMeta | null = null;
        for (const sub of group.channels) {
          const episodes = await readEpisodesFromKeyUnlocked(sub.id);
          const ep = lookupIndexedEpisode(sub, episodes, h.feedUrl, h.guid);
          if (ep) {
            found = episodeDisplayMeta(sub, ep);
            break;
          }
        }
        const meta = found || channelDisplayMeta(group.channels[0]);
        const enriched = applyMetaToHistory(h, meta);
        if (enriched !== h) {
          changed = true;
          next[i] = enriched;
        }
      }
    }
    return { list: changed ? next : list, changed };
  });
}

export async function loadHistory(): Promise<HistoryEntry[]> {
  return withStorageLock(HISTORY_KEY, async () => {
    const list = await loadHistoryUnlocked();
    const enriched = await enrichHistoryFromSubscriptions(list);
    if (enriched.changed) await saveHistoryUnlocked(enriched.list);
    return enriched.list;
  });
}

async function saveHistoryUnlocked(list: HistoryEntry[]): Promise<HistoryEntry[]> {
  const seen = new Set<string>();
  const next: HistoryEntry[] = [];
  for (const item of list.slice().sort((a, b) => b.playedAt - a.playedAt)) {
    const key = episodeStorageKey(item.feedUrl, item.guid);
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(item);
    if (next.length >= MAX_HISTORY) break;
  }
  await songloft.storage.set(HISTORY_KEY, next);
  return next;
}

/**
 * Record that an episode started playing (or advanced).
 *
 * Repeated plays move the existing entry to the top instead of duplicating it —
 * the list reads as "recently listened", not as a raw event log.
 * positionSec stores the newest reported playhead (may rewind).
 */
export async function recordHistory(
  input: Partial<HistoryEntry> & { feedUrl: string; guid: string }
): Promise<HistoryEntry[]> {
  const feedUrl = String(input.feedUrl || "").trim();
  const guid = String(input.guid || "").trim();
  if (!feedUrl || !guid) return loadHistory();

  return withStorageLock(HISTORY_KEY, async () => {
    const list = await loadHistoryUnlocked();
    const key = episodeStorageKey(feedUrl, guid);
    const existing = list.find((h) => episodeStorageKey(h.feedUrl, h.guid) === key);
    const now = Date.now();
    const incomingPos =
      input.positionSec !== undefined ? Math.max(0, Number(input.positionSec) || 0) : null;
    const existingPos = (existing && existing.positionSec) || 0;
    const positionSec = incomingPos == null ? existingPos : incomingPos;
    const durationSec =
      input.durationSec !== undefined
        ? input.durationSec
        : (existing && existing.durationSec) || null;
    // Completed is sticky until the playhead genuinely returns to the intro.
    // A mid-track position write (including `latest` / `seek`) must not drop a
    // natural finish or a manual「已听完」mark.
    const atIntro = incomingPos != null && incomingPos <= RESUME_MIN_SEC;
    const rewindToHead =
      // No "previous position > 5s" requirement: a completed episode whose saved
      // position is already at the intro (e.g. 0) must still clear when a write
      // lands within the first 5s.
      input.completed !== true && atIntro;
    const clearCompletedAtIntro =
      input.completed !== true &&
      rewindToHead &&
      (existing?.completed === true || existing?.manualCompleted === true);
    const completedFlag =
      input.completed !== undefined
        ? !!input.completed
        : clearCompletedAtIntro
          ? false
          : (existing && existing.completed) || false;
    const metadataOnly =
      input.positionSec === undefined &&
      input.completed === undefined &&
      input.manualCompleted === undefined &&
      input.manualUncompleted === undefined;

    let title = preferRealTitle(input.title, existing && existing.title);
    let showTitle = preferShowTitle(input.showTitle, existing && existing.showTitle);
    let coverUrl =
      usableCoverUrl(input.coverUrl) || usableCoverUrl(existing && existing.coverUrl) || null;
    let durationSecFinal = durationSec;
    let subscriptionId = input.subscriptionId || (existing && existing.subscriptionId) || "";
    let dedupKey = input.dedupKey || (existing && existing.dedupKey) || "";
    if (isPlaceholderTitle(title) || !showTitle || !coverUrl) {
      try {
        const meta = await findEpisodeMetaByFeed(feedUrl, guid);
        if (meta) {
          if (isPlaceholderTitle(title) && meta.title) title = meta.title;
          const channel = meta.showTitle && String(meta.showTitle).trim();
          const author = meta.author && String(meta.author).trim();
          const stored = String(showTitle || "").trim();
          if (channel && (!stored || (author && stored === author && stored !== channel))) {
            showTitle = channel;
          }
          if (!coverUrl && meta.coverUrl) coverUrl = usableCoverUrl(meta.coverUrl) || coverUrl;
          if ((durationSecFinal == null || durationSecFinal <= 0) && meta.durationSec) {
            durationSecFinal = meta.durationSec;
          }
          if (!subscriptionId && meta.subscriptionId) subscriptionId = meta.subscriptionId;
          if (!dedupKey && meta.dedupKey) dedupKey = meta.dedupKey;
        }
      } catch {
        /* subscription lookup is best-effort */
      }
    } else if (showTitle) {
      try {
        const meta = await findChannelMetaByFeed(feedUrl);
        if (meta && meta.showTitle) {
          const channel = String(meta.showTitle).trim();
          const author = meta.author && String(meta.author).trim();
          const stored = String(showTitle).trim();
          if (channel && author && stored === author && stored !== channel) showTitle = channel;
        }
      } catch {
        /* best-effort */
      }
    }

    // Only a genuine return to the intro clears the manual mark; an ordinary
    // mid-track position write keeps it.
    const explicitHeadSeek =
      input.completed !== true &&
      incomingPos != null &&
      incomingPos <= RESUME_MIN_SEC;
    let manualCompleted =
      input.manualCompleted !== undefined
        ? input.manualCompleted === true
        : existing?.manualCompleted === true;
    if (explicitHeadSeek) manualCompleted = false;

    let manualUncompleted =
      input.manualUncompleted !== undefined
        ? input.manualUncompleted === true
        : existing?.manualUncompleted === true;
    // A genuine natural finish clears the explicit cancel state.
    if (input.completed === true) manualUncompleted = false;
    // Replay out of the tail and back to the tail again also clears it.
    if (
      manualUncompleted &&
      input.completed !== true &&
      incomingPos != null &&
      isNearEnd(incomingPos, durationSecFinal) &&
      !isNearEnd(existingPos, durationSecFinal)
    ) {
      manualUncompleted = false;
    }
    // Mutual exclusion: the last explicit instruction wins.
    if (manualCompleted) manualUncompleted = false;
    if (manualUncompleted) manualCompleted = false;

    const entry: HistoryEntry = {
      feedUrl: normalizeFeedUrl(feedUrl) || feedUrl,
      guid,
      title,
      showTitle,
      coverUrl,
      durationSec: durationSecFinal,
      songId: input.songId !== undefined ? input.songId : (existing && existing.songId) || null,
      subscriptionId,
      dedupKey,
      playedAt: input.playedAt !== undefined ? input.playedAt : now,
      positionSec,
      completed: metadataOnly
        ? manualUncompleted
          ? false
          : manualCompleted === true || existing?.completed === true
        : isEpisodeCompleted(
            positionSec,
            durationSecFinal,
            completedFlag,
            manualCompleted,
            manualUncompleted
          ),
      manualCompleted,
      manualUncompleted,
    };

    const rest = list.filter((h) => episodeStorageKey(h.feedUrl, h.guid) !== key);
    return saveHistoryUnlocked([entry, ...rest]);
  });
}

/** Update the progress fields of an existing history row (no reordering). */
export async function touchHistoryProgress(
  feedUrl: string,
  guid: string,
  patch: {
    positionSec?: number;
    durationSec?: number | null;
    completed?: boolean;
    manualCompleted?: boolean;
    manualUncompleted?: boolean;
    mode?: ProgressWriteMode;
  }
): Promise<void> {
  if (!feedUrl || !guid) return;
  await withStorageLock(HISTORY_KEY, async () => {
    const list = await loadHistoryUnlocked();
    const key = episodeStorageKey(feedUrl, guid);
    let changed = false;
    const mode: ProgressWriteMode =
      patch.mode === "max" ? "max" : patch.mode === "seek" ? "seek" : "latest";
    const next = list.map((h) => {
      if (episodeStorageKey(h.feedUrl, h.guid) !== key) return h;
      changed = true;
      const prevPositionSec = h.positionSec;
      let positionSec = h.positionSec;
      if (patch.positionSec !== undefined) {
        const incoming = Math.max(0, Number(patch.positionSec) || 0);
        if (mode === "max") {
          if (incoming < RESUME_MIN_SEC && h.positionSec >= RESUME_MIN_SEC) {
            // Legacy max mode: track-start noise must not wipe a bookmark.
            positionSec = h.positionSec;
          } else {
            positionSec = Math.max(h.positionSec || 0, incoming);
          }
        } else {
          positionSec = incoming;
        }
      }
      const durationSec = patch.durationSec !== undefined ? patch.durationSec : h.durationSec;
      // A metadata-only write must not change completion.
      const metadataOnly =
        mode !== "max" &&
        patch.positionSec === undefined &&
        patch.completed === undefined &&
        patch.manualCompleted === undefined &&
        patch.manualUncompleted === undefined;
      // Unified completion rule: natural finish and manual「已听完」both stay
      // sticky until the playhead genuinely returns to the intro.
      const atIntro =
        patch.positionSec !== undefined && positionSec <= RESUME_MIN_SEC;
      const explicitHeadSeek =
        mode === "seek" && patch.completed !== true && atIntro;
      const rewindToHead =
        patch.completed !== true &&
        patch.positionSec !== undefined &&
        atIntro;
      const clearCompletedAtIntro =
        patch.completed !== true &&
        (h.completed === true || h.manualCompleted === true) &&
        (explicitHeadSeek || rewindToHead);
      let completedFlag = h.completed === true;
      if (patch.completed === true) {
        completedFlag = true;
      } else if (clearCompletedAtIntro) {
        completedFlag = false;
      }
      let manualCompleted = h.manualCompleted === true;
      if (patch.manualCompleted !== undefined) {
        manualCompleted = patch.manualCompleted === true;
      } else if (clearCompletedAtIntro) {
        manualCompleted = false;
      }

      let manualUncompleted = h.manualUncompleted === true;
      if (patch.manualUncompleted !== undefined) {
        manualUncompleted = patch.manualUncompleted === true;
      }
      // A genuine natural finish clears the explicit cancel state.
      if (patch.completed === true) manualUncompleted = false;
      // Replay out of the tail and back to the tail again also clears it.
      if (
        manualUncompleted &&
        patch.completed !== true &&
        patch.positionSec !== undefined &&
        isNearEnd(positionSec, durationSec) &&
        !isNearEnd(prevPositionSec, durationSec)
      ) {
        manualUncompleted = false;
      }
      // Mutual exclusion.
      if (manualCompleted) manualUncompleted = false;
      if (manualUncompleted) manualCompleted = false;

      return {
        ...h,
        positionSec,
        durationSec,
        completed: metadataOnly
          ? manualUncompleted
            ? false
            : h.completed === true
          : isEpisodeCompleted(
              positionSec,
              durationSec,
              completedFlag,
              manualCompleted,
              manualUncompleted
            ),
        manualCompleted,
        manualUncompleted,
      };
    });
    if (changed) await saveHistoryUnlocked(next);
  });
}

export async function clearHistory(): Promise<void> {
  await withStorageLock(HISTORY_KEY, () => saveHistoryUnlocked([]));
}

export async function removeHistoryEntry(feedUrl: string, guid: string): Promise<HistoryEntry[]> {
  return withStorageLock(HISTORY_KEY, async () => {
    const list = await loadHistoryUnlocked();
    const key = episodeStorageKey(feedUrl, guid);
    return saveHistoryUnlocked(list.filter((h) => episodeStorageKey(h.feedUrl, h.guid) !== key));
  });
}

/** Delete many history rows in one locked write. Optionally drop matching song mappings. */
export async function removeHistoryEntries(
  items: Array<{ feedUrl: string; guid: string }>,
  opts?: { pruneMappings?: boolean }
): Promise<HistoryEntry[]> {
  const keys = new Set(
    items
      .map((it) => {
        const feedUrl = String(it.feedUrl || "").trim();
        const guid = String(it.guid || "").trim();
        return feedUrl && guid ? episodeStorageKey(feedUrl, guid) : "";
      })
      .filter(Boolean)
  );
  if (!keys.size) return loadHistory();

  const next = await withStorageLock(HISTORY_KEY, async () => {
    const list = await loadHistoryUnlocked();
    return saveHistoryUnlocked(
      list.filter((h) => !keys.has(episodeStorageKey(h.feedUrl, h.guid)))
    );
  });

  if (opts?.pruneMappings) {
    await removeSongMappingsForEpisodes([...keys]).catch(() => {});
  }
  return next;
}

function normalizeSub(raw: unknown): Subscription | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const url = typeof o.url === "string" ? o.url : "";
  if (!url) return null;
  const id = typeof o.id === "string" && o.id.trim() ? o.id.trim() : feedIdFromUrl(url);
  const historyIndexed = o.historyIndexed === true;
  const rawEpisodes = Array.isArray(o.episodes)
    ? (o.episodes.map(normalizeEpisode).filter(Boolean) as EpisodeSummary[])
    : [];
  const pinKey =
    typeof o.historyEarliestDedupKey === "string" && o.historyEarliestDedupKey
      ? o.historyEarliestDedupKey
      : null;
  const pinConfirmed = o.historyEarliestConfirmed === true;
  let historyIndexCapped = o.historyIndexCapped === true;
  let historyEarliestDedupKey = pinKey;
  let historyEarliestConfirmed = pinConfirmed;
  // Every channel may now hold up to MAX_HISTORY_INDEX rows; only the shared
  // safety cap applies on read. Never trims back to the old auto window.
  const capped = applyHistorySafetyCap(rawEpisodes, MAX_HISTORY_INDEX, {
    key: pinKey,
    confirmed: pinConfirmed,
  });
  const episodes: EpisodeSummary[] = capped.episodes;
  if (capped.capped) historyIndexCapped = true;
  if (historyIndexed) {
    if (capped.earliest) {
      historyEarliestDedupKey = episodeKey(capped.earliest);
      historyEarliestConfirmed = capped.earliestKept;
    } else if (capped.capped) {
      historyEarliestConfirmed = false;
    }
  }
  return {
    id,
    url,
    title: typeof o.title === "string" && o.title.trim() ? o.title.trim() : url,
    author: typeof o.author === "string" ? o.author : null,
    description: (() => {
      if (typeof o.description !== "string") return null;
      const d = o.description.trim();
      if (!d) return null;
      return d.length > 4000 ? d.slice(0, 4000) + "…" : d;
    })(),
    coverUrl: typeof o.coverUrl === "string" ? o.coverUrl : null,
    createdAt: numOr(o.createdAt, Date.now()),
    updatedAt: numOr(o.updatedAt, Date.now()),
    lastSuccessAt:
      typeof o.lastSuccessAt === "number" && Number.isFinite(o.lastSuccessAt)
        ? o.lastSuccessAt
        : null,
    rssEtag:
      typeof o.rssEtag === "string" && o.rssEtag.trim() ? o.rssEtag.trim() : null,
    rssLastModified:
      typeof o.rssLastModified === "string" && o.rssLastModified.trim()
        ? o.rssLastModified.trim()
        : null,
    lastError: typeof o.lastError === "string" && o.lastError ? sanitizeReason(o.lastError) : null,
    lastSkippedNonAudio: numOr(o.lastSkippedNonAudio, 0),
    episodeCount:
      Array.isArray(o.episodes) && o.episodes.length > 0
        ? episodes.length
        : Math.max(episodes.length, Math.floor(numOr(o.episodeCount, 0))),
    truncated: o.truncated === true || (historyIndexed && historyIndexCapped),
    historyIndexed,
    historyIndexStatus:
      o.historyIndexStatus === "running" ||
      o.historyIndexStatus === "success" ||
      o.historyIndexStatus === "error"
        ? o.historyIndexStatus
        : "idle",
    historyIndexError:
      typeof o.historyIndexError === "string" && o.historyIndexError
        ? sanitizeReason(o.historyIndexError)
        : null,
    historyIndexAt:
      typeof o.historyIndexAt === "number" && Number.isFinite(o.historyIndexAt)
        ? o.historyIndexAt
        : null,
    feedEpisodeCount: numOr(o.feedEpisodeCount, episodes.length),
    historyIndexCapped,
    historyEarliestDedupKey,
    historyEarliestConfirmed,
    skipIntroSec: clampSkipSec(o.skipIntroSec, 0),
    skipOutroSec: clampSkipSec(o.skipOutroSec, 0),
    group: normalizeGroupName(o.group),
    starredAt:
      typeof o.starredAt === "number" && Number.isFinite(o.starredAt) && o.starredAt > 0
        ? o.starredAt
        : null,
    autoRefreshPaused: o.autoRefreshPaused === true,
    customTitle: normalizeCustomTitle(o.customTitle),
    retainMerged: o.retainMerged === true,
    episodes,
  };
}

/**
 * Read the subscriptions blob while the caller already holds SUBS_KEY's lock.
 *
 * The host persists regular storage values with a non-atomic WriteFile. Never
 * turn a failed/partial read into an empty list here: writers would then save
 * only their own change and silently wipe every other subscription. A missing
 * key is the only legitimate empty state.
 *
 * Layout v2 keeps channel metadata in SUBS_KEY and episodes in sub_episodes_<id>.
 * Until subscriptions_layout.state === "ready", callers keep using the legacy
 * embedded-episodes blob (or restore from subscriptions_pre_split).
 */

function invalidateEpisodesMemoryCache(id?: string): void {
  if (id) {
    if (episodesMemoryCache) episodesMemoryCache.delete(id);
    if (episodesIndexMemoryCache) episodesIndexMemoryCache.delete(id);
    return;
  }
  episodesMemoryCache = null;
  episodesIndexMemoryCache = null;
}

/** Drop in-memory episode maps after an external rewrite (backup import). */
export function invalidateSubscriptionMemoryCache(): void {
  invalidateEpisodesMemoryCache();
}

async function storageDelete(key: string): Promise<void> {
  const storage = songloft.storage as {
    delete?: (key: string) => Promise<void>;
    set: (key: string, value: unknown) => Promise<void>;
  };
  if (typeof storage.delete === "function") {
    await storage.delete(key);
    return;
  }
  await storage.set(key, null);
}

async function readLayoutUnlocked(): Promise<SubscriptionsLayout | null> {
  const raw = await songloft.storage.get(SUBS_LAYOUT_KEY);
  if (raw == null || raw === "") return null;
  const data = typeof raw === "string" ? JSON.parse(raw) : raw;
  return parseSubscriptionsLayout(data);
}

async function writeLayoutUnlocked(layout: SubscriptionsLayout): Promise<void> {
  await songloft.storage.set(SUBS_LAYOUT_KEY, layout);
}

async function readRawSubscriptionsValue(): Promise<unknown> {
  const raw = await songloft.storage.get(SUBS_KEY);
  if (raw == null || raw === "") return null;
  return typeof raw === "string" ? JSON.parse(raw) : raw;
}

function normalizeSubscriptionList(data: unknown): Subscription[] {
  if (!Array.isArray(data)) throw new Error("订阅数据格式异常（期望数组）");
  return data.map(normalizeSub).filter((x): x is Subscription => !!x);
}

async function readEpisodesFromKeyUnlocked(id: string): Promise<EpisodeSummary[]> {
  if (episodesMemoryCache?.has(id)) {
    return episodesMemoryCache.get(id) || [];
  }
  const raw = await songloft.storage.get(subEpisodesKey(id));
  if (raw == null || raw === "") {
    if (episodesMemoryCache) episodesMemoryCache.set(id, []);
    return [];
  }
  const data = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!Array.isArray(data)) throw new Error(`剧集数据格式异常（${id}）`);
  const pin = { key: null as string | null, confirmed: false };
  const capped = applyHistorySafetyCap(
    data.map(normalizeEpisode).filter(Boolean) as EpisodeSummary[],
    MAX_HISTORY_INDEX,
    pin
  );
  if (episodesMemoryCache) episodesMemoryCache.set(id, capped.episodes);
  return capped.episodes;
}

async function writeEpisodesVerifiedUnlocked(
  id: string,
  episodes: EpisodeSummary[]
): Promise<void> {
  const key = subEpisodesKey(id);
  const list = Array.isArray(episodes) ? episodes : [];
  await songloft.storage.set(key, list);
  const raw = await songloft.storage.get(key);
  const data = typeof raw === "string" ? JSON.parse(raw as string) : raw;
  if (!Array.isArray(data)) throw new Error(`剧集写入校验失败（${id}）`);
  if (data.length !== list.length) {
    throw new Error(`剧集写入校验失败（${id}）：数量 ${data.length} != ${list.length}`);
  }
  invalidateEpisodesMemoryCache(id);
  if (episodesMemoryCache) episodesMemoryCache.set(id, list);
}

async function deleteEpisodesKeyUnlocked(id: string): Promise<void> {
  await storageDelete(subEpisodesKey(id));
  invalidateEpisodesMemoryCache(id);
}

function attachEpisodes(meta: Subscription, episodes: EpisodeSummary[]): Subscription {
  return {
    ...meta,
    episodes,
    episodeCount: episodes.length > 0 ? episodes.length : meta.episodeCount,
  };
}

/**
 * Migrate legacy embedded-episode subscriptions into per-channel keys.
 * Caller must hold SUBS_KEY. Failures leave state !== ready.
 */
async function ensureSubscriptionsLayoutUnlocked(): Promise<"legacy" | "ready"> {
  const existing = await readLayoutUnlocked();
  if (isSubscriptionsLayoutReady(existing)) return "ready";

  await writeLayoutUnlocked({ version: 2, state: "migrating" });

  let rawBlob: unknown = null;
  try {
    rawBlob = await readRawSubscriptionsValue();
  } catch (e) {
    // Parse failure: do not write an empty list; stay migrating.
    throw e instanceof Error ? e : new Error(String(e));
  }

  // Partial migration: metas already stripped but not marked ready → restore.
  if (
    rawBlob != null &&
    Array.isArray(rawBlob) &&
    !subscriptionsBlobHasEmbeddedEpisodes(rawBlob)
  ) {
    const preRaw = await songloft.storage.get(SUBS_PRE_SPLIT_KEY);
    if (preRaw != null && preRaw !== "") {
      const preData = typeof preRaw === "string" ? JSON.parse(preRaw as string) : preRaw;
      if (!Array.isArray(preData)) {
        throw new Error("subscriptions_pre_split 格式异常，无法恢复迁移");
      }
      await songloft.storage.set(SUBS_KEY, preData);
      rawBlob = preData;
    } else if (rawBlob.length === 0) {
      // Empty install: nothing to split.
      await writeLayoutUnlocked({ version: 2, state: "ready" });
      invalidateEpisodesMemoryCache();
      return "ready";
    } else {
      // Stripped metas without backup — refuse to invent empty episode lists.
      const anyCount = rawBlob.some(
        (row) =>
          row &&
          typeof row === "object" &&
          Number((row as { episodeCount?: number }).episodeCount) > 0
      );
      if (anyCount) {
        throw new Error("订阅已拆分但缺少 subscriptions_pre_split，拒绝继续");
      }
      await writeLayoutUnlocked({ version: 2, state: "ready" });
      invalidateEpisodesMemoryCache();
      return "ready";
    }
  }

  if (rawBlob == null) {
    await songloft.storage.set(SUBS_KEY, []);
    await writeLayoutUnlocked({ version: 2, state: "ready" });
    invalidateEpisodesMemoryCache();
    return "ready";
  }

  if (!Array.isArray(rawBlob)) {
    throw new Error("订阅数据格式异常（期望数组）");
  }

  const expectedCounts = countEpisodesInBlob(rawBlob);
  // Backup full blob; verify round-trip before rewriting anything else.
  await songloft.storage.set(SUBS_PRE_SPLIT_KEY, rawBlob);
  {
    const preRaw = await songloft.storage.get(SUBS_PRE_SPLIT_KEY);
    const preData = typeof preRaw === "string" ? JSON.parse(preRaw as string) : preRaw;
    if (!Array.isArray(preData)) throw new Error("subscriptions_pre_split 写入校验失败");
    if (preData.length !== rawBlob.length) {
      throw new Error("subscriptions_pre_split 写入校验失败：订阅数量不一致");
    }
    if (!sameEpisodeCounts(expectedCounts, countEpisodesInBlob(preData))) {
      throw new Error("subscriptions_pre_split 写入校验失败：剧集数量不一致");
    }
  }

  const normalized = normalizeSubscriptionList(rawBlob);
  if (normalized.length !== rawBlob.length && rawBlob.length > 0) {
    // Some rows failed normalizeSub; still proceed with valid ones but keep counts
    // aligned to what we persist.
  }

  for (const sub of normalized) {
    await writeEpisodesVerifiedUnlocked(sub.id, Array.isArray(sub.episodes) ? sub.episodes : []);
  }

  // Verify every channel episode key before stripping the blob.
  for (const sub of normalized) {
    const eps = await readEpisodesFromKeyUnlocked(sub.id);
    const expect = expectedCounts.get(sub.id) ?? sub.episodes.length;
    // expectedCounts keys may be url fallback; prefer normalized id length.
    if (eps.length !== (Array.isArray(sub.episodes) ? sub.episodes.length : 0)) {
      throw new Error(`剧集键校验失败（${sub.id}）`);
    }
    void expect;
  }

  const metas = normalized.map((sub) => subscriptionMetaForStorage(sub as unknown as Record<string, unknown>));
  await songloft.storage.set(SUBS_KEY, metas);
  {
    const check = await readRawSubscriptionsValue();
    if (!Array.isArray(check) || check.length !== metas.length) {
      // Restore legacy blob before leaving.
      await songloft.storage.set(SUBS_KEY, rawBlob);
      throw new Error("订阅元数据写入校验失败，已恢复拆分前副本");
    }
    if (subscriptionsBlobHasEmbeddedEpisodes(check)) {
      await songloft.storage.set(SUBS_KEY, rawBlob);
      throw new Error("订阅元数据仍含剧集，已恢复拆分前副本");
    }
  }

  await writeLayoutUnlocked({ version: 2, state: "ready" });
  invalidateEpisodesMemoryCache();
  return "ready";
}

async function readSubscriptionMetasUnlocked(): Promise<Subscription[]> {
  const layout = await ensureSubscriptionsLayoutUnlocked();
  const raw = await readRawSubscriptionsValue();
  if (raw == null) return [];
  const list = normalizeSubscriptionList(raw);
  if (layout === "ready") {
    // Metas must not carry embedded episodes after split.
    return list.map((sub) => ({
      ...sub,
      episodes: [],
      episodeCount: Math.max(sub.episodeCount, 0),
    }));
  }
  return list;
}

async function writeSubscriptionMetasUnlocked(list: Subscription[]): Promise<Subscription[]> {
  const metas = list.map((sub) => subscriptionMetaForStorage(sub as unknown as Record<string, unknown>));
  await songloft.storage.set(SUBS_KEY, metas);
  return list.map((sub) => ({
    ...stripEpisodesLocal(sub),
  }));
}

function stripEpisodesLocal(sub: Subscription): Subscription {
  return {
    ...sub,
    episodeCount: episodeCountForMeta(sub),
    episodes: [],
  };
}

async function readSubscriptionsUnlocked(): Promise<Subscription[]> {
  // Legacy name: metadata only once layout is ready (episodes loaded per channel).
  return readSubscriptionMetasUnlocked();
}

async function writeSubscriptionsUnlocked(list: Subscription[]): Promise<Subscription[]> {
  await ensureSubscriptionsLayoutUnlocked();
  // Persist each channel's episodes when the caller still passes them.
  for (const sub of list) {
    if (Array.isArray(sub.episodes)) {
      await writeEpisodesVerifiedUnlocked(sub.id, sub.episodes);
    }
  }
  return writeSubscriptionMetasUnlocked(list);
}

/** Load channel metadata (episodes arrays empty when layout v2 is ready). */
export async function loadSubscriptions(): Promise<Subscription[]> {
  return withStorageLock(SUBS_KEY, readSubscriptionsUnlocked);
}

/**
 * Load every channel with its episodes. Uses an in-memory cache between writes.
 * For list/OPML/status prefer {@link loadSubscriptions}.
 */
export async function loadSubscriptionsWithEpisodes(): Promise<Subscription[]> {
  return withStorageLock(SUBS_KEY, async () => {
    const metas = await readSubscriptionMetasUnlocked();
    if (!episodesMemoryCache) episodesMemoryCache = new Map();
    const out: Subscription[] = [];
    for (const meta of metas) {
      const episodes = await readEpisodesFromKeyUnlocked(meta.id);
      out.push(attachEpisodes(meta, episodes));
    }
    return out;
  });
}

/** Run migration (or no-op when already ready). Safe to call from onInit. */
export async function ensureSubscriptionsSplit(): Promise<void> {
  await withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
  });
}

/** Load and persist-collapse duplicate feeds (www / mirror paths / same title). */
export async function loadSubscriptionsDeduped(): Promise<Subscription[]> {
  return withStorageLock(SUBS_KEY, async () => {
    const list = await readSubscriptionMetasUnlocked();
    // Prefer richer episode counts when choosing the keeper; attach counts only.
    const withCounts = list;
    const { list: kept, removedIds } = dedupeSubscriptionList(withCounts);
    if (removedIds.length) {
      await writeSubscriptionMetasUnlocked(kept);
      for (const id of removedIds) {
        await deleteEpisodesKeyUnlocked(id);
      }
    }
    return kept;
  });
}

export async function saveSubscriptions(list: Subscription[]): Promise<Subscription[]> {
  return withStorageLock(SUBS_KEY, () => writeSubscriptionsUnlocked(list));
}

export async function getSubscription(id: string): Promise<Subscription | null> {
  return withStorageLock(SUBS_KEY, async () => {
    const list = await readSubscriptionMetasUnlocked();
    const meta = list.find((s) => s.id === id) || null;
    if (!meta) return null;
    const episodes = await readEpisodesFromKeyUnlocked(id);
    return attachEpisodes(meta, episodes);
  });
}

export type UpsertSubscriptionOptions = {
  /**
   * When true (default), starredAt / group / skipIntroSec / skipOutroSec are
   * taken from the locked latest meta so a background refresh cannot clobber
   * user edits. Pass false for star/group/skip writers that intentionally
   * change those fields.
   */
  preserveUserFields?: boolean;
  /** Keep the locked latest star even when preserveUserFields is false. */
  preserveStar?: boolean;
  /** Keep the locked latest group even when preserveUserFields is false. */
  preserveGroup?: boolean;
  /** Keep the locked latest skip settings even when preserveUserFields is false. */
  preserveSkip?: boolean;
  /**
   * This write does not own the episode list. Keep the episodes stored now,
   * instead of writing back a snapshot read before the lock.
   */
  keepStoredEpisodes?: boolean;
  /**
   * Episodes read before this write was computed. If the stored list changed
   * since then, carry later songId values and episodes added after the snapshot.
   */
  episodeSnapshot?: EpisodeSummary[];
  /** Keep the locked latest autoRefreshPaused unless explicitly false. */
  preserveAutoRefreshPaused?: boolean;
  /** Keep the locked latest customTitle unless explicitly false. */
  preserveCustomTitle?: boolean;
  /** Apply only this episode's songId onto the locked latest episode list. */
  songIdPatch?: {
    guid?: string;
    dedupKey?: string;
    songId: number;
    nextDedupKey?: string;
  };
  /** Apply multiple episodes' songIds onto the locked latest episode list in one write. */
  songIdPatches?: Array<{
    guid?: string;
    dedupKey?: string;
    songId: number;
    nextDedupKey?: string;
  }>;
};

function indexEpisodesByAlias(list: EpisodeSummary[]): Map<string, EpisodeSummary> {
  const map = new Map<string, EpisodeSummary>();
  for (const ep of list) {
    for (const key of episodeAliasKeys(ep)) {
      if (!map.has(key)) map.set(key, ep);
    }
  }
  return map;
}

function findEpisodeByAlias(
  index: Map<string, EpisodeSummary>,
  ep: EpisodeSummary
): EpisodeSummary | undefined {
  for (const key of episodeAliasKeys(ep)) {
    const hit = index.get(key);
    if (hit) return hit;
  }
  return undefined;
}

function carrySongIdsFromLatest(
  latest: EpisodeSummary[],
  written: EpisodeSummary[]
): EpisodeSummary[] {
  const index = indexEpisodesByAlias(latest);
  return written.map((ep) => {
    const prev = findEpisodeByAlias(index, ep);
    if (!prev) return ep;
    if (typeof ep.songId === "number" && Number.isFinite(ep.songId)) return ep;
    if (typeof prev.songId === "number" && Number.isFinite(prev.songId)) {
      return { ...ep, songId: prev.songId };
    }
    return ep;
  });
}

function rebaseWrittenEpisodes(
  snapshot: EpisodeSummary[],
  latest: EpisodeSummary[],
  written: EpisodeSummary[]
): EpisodeSummary[] {
  const carried = carrySongIdsFromLatest(latest, written);
  const snapshotIndex = indexEpisodesByAlias(snapshot);
  const carriedIndex = indexEpisodesByAlias(carried);
  const extras = latest.filter(
    (ep) => !findEpisodeByAlias(snapshotIndex, ep) && !findEpisodeByAlias(carriedIndex, ep)
  );
  if (!extras.length) return carried;
  return carried.concat(extras).sort((a, b) => {
    const am = typeof a.pubDateMs === "number" ? a.pubDateMs : 0;
    const bm = typeof b.pubDateMs === "number" ? b.pubDateMs : 0;
    return bm - am;
  });
}

export async function upsertSubscription(
  sub: Subscription,
  opts: UpsertSubscriptionOptions = {}
): Promise<Subscription[]> {
  const preserveUserFields = opts.preserveUserFields !== false;
  return withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
    const list = await readSubscriptionMetasUnlocked();
    const i = list.findIndex((s) => s.id === sub.id);
    const current = i >= 0 ? list[i] : null;
    const latestEpisodes = current ? await readEpisodesFromKeyUnlocked(sub.id) : [];
    let episodes = Array.isArray(sub.episodes) ? sub.episodes : latestEpisodes;
    if (opts.keepStoredEpisodes && current) {
      episodes = latestEpisodes;
    } else if ((opts.songIdPatches && opts.songIdPatches.length || opts.songIdPatch) && current) {
      const patches = opts.songIdPatches && opts.songIdPatches.length
        ? opts.songIdPatches
        : opts.songIdPatch
          ? [opts.songIdPatch]
          : [];
      const byGuid = new Map<string, (typeof patches)[number]>();
      const byDedup = new Map<string, (typeof patches)[number]>();
      for (const p of patches) {
        if (p.guid) byGuid.set(p.guid, p);
        if (p.dedupKey) byDedup.set(p.dedupKey, p);
      }
      episodes = latestEpisodes.map((row) => {
        const hit =
          (row.guid && byGuid.get(row.guid)) ||
          (row.dedupKey && byDedup.get(row.dedupKey)) ||
          null;
        if (!hit) return row;
        return {
          ...row,
          songId: hit.songId,
          dedupKey: hit.nextDedupKey || row.dedupKey,
        };
      });
    } else if (opts.episodeSnapshot && current) {
      episodes = rebaseWrittenEpisodes(opts.episodeSnapshot, latestEpisodes, episodes);
    }

    let next: Subscription = {
      ...sub,
      episodes,
      episodeCount: episodes.length,
    };
    if (current) {
      const keepStar = opts.preserveStar ?? preserveUserFields;
      const keepGroup = opts.preserveGroup ?? preserveUserFields;
      const keepSkip = opts.preserveSkip ?? preserveUserFields;
      const keepPaused = opts.preserveAutoRefreshPaused !== false;
      const keepCustomTitle = opts.preserveCustomTitle !== false;
      next = {
        ...next,
        starredAt: keepStar ? current.starredAt : next.starredAt,
        group: keepGroup ? current.group : next.group,
        skipIntroSec: keepSkip ? current.skipIntroSec : next.skipIntroSec,
        skipOutroSec: keepSkip ? current.skipOutroSec : next.skipOutroSec,
        autoRefreshPaused: keepPaused ? Boolean(current.autoRefreshPaused) : Boolean(next.autoRefreshPaused),
        customTitle: keepCustomTitle ? normalizeCustomTitle(current.customTitle) : normalizeCustomTitle(next.customTitle),
      };
    }

    await writeEpisodesVerifiedUnlocked(next.id, next.episodes);
    const meta = stripEpisodesLocal(next);
    if (i >= 0) list[i] = meta;
    else list.push(meta);
    await writeSubscriptionMetasUnlocked(list);
    return list;
  });
}

/**
 * Replace a subscription while keeping its custom-order slot. Used when a URL
 * change remints the feed id: the rebuilt channel must not jump to the end.
 */
export async function replaceSubscription(
  oldId: string,
  sub: Subscription
): Promise<Subscription[]> {
  return withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
    const list = await readSubscriptionMetasUnlocked();
    const sameIdIndex = list.findIndex((s) => s.id === sub.id && s.id !== oldId);
    if (sameIdIndex >= 0) {
      const dupId = list[sameIdIndex].id;
      list.splice(sameIdIndex, 1);
      await deleteEpisodesKeyUnlocked(dupId);
    }

    const episodes = Array.isArray(sub.episodes) ? sub.episodes : [];
    const meta = stripEpisodesLocal({ ...sub, episodes, episodeCount: episodes.length });

    const oldIndex = list.findIndex((s) => s.id === oldId);
    if (oldIndex >= 0) list[oldIndex] = meta;
    else {
      const i = list.findIndex((s) => s.id === sub.id);
      if (i >= 0) list[i] = meta;
      else list.push(meta);
    }

    await writeEpisodesVerifiedUnlocked(sub.id, episodes);
    // Write the new metadata first: if that fails, the table still points at
    // oldId, whose episode key must still exist.
    await writeSubscriptionMetasUnlocked(list);
    if (oldId && oldId !== sub.id) {
      await deleteEpisodesKeyUnlocked(oldId);
    }
    return list;
  });
}

/**
 * Apply a display order to the ids that were dragged, writing each id into the
 * original slot of the affected group. Untouched rows (other groups) keep both
 * position and relative order.
 */
export async function reorderSubscriptions(ids: string[]): Promise<Subscription[]> {
  const wanted = (Array.isArray(ids) ? ids : [])
    .map((x) => String(x == null ? "" : x).trim())
    .filter(Boolean);
  return withStorageLock(SUBS_KEY, async () => {
    const list = await readSubscriptionMetasUnlocked();
    if (!wanted.length) return list;
    const wantedSet = new Set(wanted);
    const slots: number[] = [];
    for (let i = 0; i < list.length; i++) {
      if (wantedSet.has(list[i].id)) slots.push(i);
    }
    if (!slots.length) return list;
    const byId = new Map(list.map((s) => [s.id, s]));
    const seen = new Set<string>();
    const ordered: Subscription[] = [];
    for (const id of wanted) {
      const sub = byId.get(id);
      if (!sub || seen.has(id)) continue;
      seen.add(id);
      ordered.push(sub);
    }
    // Any dragged id missing from the request keeps its old slot; append unknown
    // requested ids is impossible (all came from the same list).
    for (const idx of slots) {
      if (!seen.has(list[idx].id)) ordered.push(list[idx]);
    }
    const next = list.slice();
    slots.forEach((slot, i) => {
      if (ordered[i]) next[slot] = ordered[i];
    });
    return writeSubscriptionMetasUnlocked(next);
  });
}

export async function removeSubscription(id: string): Promise<{
  removed: Subscription | null;
  list: Subscription[];
}> {
  return withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
    const list = await readSubscriptionMetasUnlocked();
    const i = list.findIndex((s) => s.id === id);
    if (i < 0) return { removed: null, list };
    const removedMeta = list[i];
    const episodes = await readEpisodesFromKeyUnlocked(id);
    const removed = attachEpisodes(removedMeta, episodes);
    list.splice(i, 1);
    await writeSubscriptionMetasUnlocked(list);
    await deleteEpisodesKeyUnlocked(id);
    return { removed, list };
  });
}

export async function removeSubscriptions(ids: string[]): Promise<{
  removed: Subscription[];
  list: Subscription[];
}> {
  const idSet = new Set((ids || []).map((x) => String(x || "").trim()).filter(Boolean));
  return withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
    const list = await readSubscriptionMetasUnlocked();
    if (!idSet.size) return { removed: [], list };
    const removed: Subscription[] = [];
    const next: Subscription[] = [];
    for (const sub of list) {
      if (idSet.has(sub.id)) {
        const episodes = await readEpisodesFromKeyUnlocked(sub.id);
        removed.push(attachEpisodes(sub, episodes));
      } else next.push(sub);
    }
    if (!removed.length) return { removed: [], list };
    await writeSubscriptionMetasUnlocked(next);
    for (const sub of removed) {
      await deleteEpisodesKeyUnlocked(sub.id);
    }
    return { removed, list: next };
  });
}

export function findByUrl(list: Subscription[], url: string): Subscription | null {
  const norm = normalizeFeedUrl(url);
  return (
    list.find((s) => normalizeFeedUrl(s.url) === norm || s.url.trim() === url.trim()) || null
  );
}

/**
 * Set / clear a channel-level star.
 *
 * Starring an already-starred channel keeps its original timestamp; clearing is
 * idempotent. Group membership is left untouched.
 */
export async function setSubscriptionStar(
  id: string,
  starred: boolean
): Promise<{ ok: true; subscription: Subscription } | { ok: false; reason: string }> {
  return withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
    const list = await readSubscriptionMetasUnlocked();
    const sub = list.find((s) => s.id === id);
    if (!sub) return { ok: false, reason: "订阅不存在" };
    if (starred === true) {
      if (!(typeof sub.starredAt === "number" && sub.starredAt > 0)) sub.starredAt = Date.now();
    } else {
      sub.starredAt = null;
    }
    await writeSubscriptionMetasUnlocked(list);
    const episodes = await readEpisodesFromKeyUnlocked(id);
    return { ok: true, subscription: attachEpisodes(sub, episodes) };
  });
}

/**
 * Batch star / unstar.
 *
 * Star: only channels without a star receive a fresh timestamp — existing stars
 * keep their original time (so the strip order does not reshuffle).
 * Unstar: clear every selected channel.
 */
export async function setSubscriptionsStar(
  ids: string[],
  starred: boolean
): Promise<{ ok: true; updated: number } | { ok: false; reason: string }> {
  const idSet = new Set(
    (Array.isArray(ids) ? ids : []).map((x) => String(x ?? "").trim()).filter(Boolean)
  );
  if (!idSet.size) return { ok: false, reason: "需要 ids" };
  return withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
    const list = await readSubscriptionMetasUnlocked();
    const now = Date.now();
    let updated = 0;
    for (const sub of list) {
      if (!idSet.has(sub.id)) continue;
      if (starred === true) {
        if (!(typeof sub.starredAt === "number" && sub.starredAt > 0)) {
          sub.starredAt = now;
          updated += 1;
        }
      } else if (sub.starredAt != null) {
        sub.starredAt = null;
        updated += 1;
      }
    }
    if (updated > 0) await writeSubscriptionMetasUnlocked(list);
    return { ok: true, updated };
  });
}

/**
 * Pause or resume automatic / refresh-all updates for a single channel.
 * Never deletes episodes or touches progress / favorites / history.
 */
export async function setSubscriptionAutoRefreshPaused(
  id: string,
  paused: boolean
): Promise<{ ok: true; subscription: Subscription } | { ok: false; reason: string }> {
  return withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
    const list = await readSubscriptionMetasUnlocked();
    const sub = list.find((s) => s.id === id);
    if (!sub) return { ok: false, reason: "订阅不存在" };
    sub.autoRefreshPaused = paused === true;
    await writeSubscriptionMetasUnlocked(list);
    const episodes = await readEpisodesFromKeyUnlocked(id);
    return { ok: true, subscription: attachEpisodes(sub, episodes) };
  });
}

/** Batch pause / resume auto-refresh for multiple channels. */
export async function setSubscriptionsAutoRefreshPaused(
  ids: string[],
  paused: boolean
): Promise<{ ok: true; updated: number } | { ok: false; reason: string }> {
  const idSet = new Set(
    (Array.isArray(ids) ? ids : []).map((x) => String(x ?? "").trim()).filter(Boolean)
  );
  if (!idSet.size) return { ok: false, reason: "需要 ids" };
  return withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
    const list = await readSubscriptionMetasUnlocked();
    const target = paused === true;
    let updated = 0;
    for (const sub of list) {
      if (!idSet.has(sub.id)) continue;
      if (Boolean(sub.autoRefreshPaused) !== target) {
        sub.autoRefreshPaused = target;
        updated += 1;
      }
    }
    if (updated > 0) await writeSubscriptionMetasUnlocked(list);
    return { ok: true, updated };
  });
}

/**
 * Set or clear a user-defined display alias for a channel.
 * Never mutates sub.url, sub.id, guid, or source title.
 */
export async function updateSubscriptionCustomTitle(
  id: string,
  customTitle: string | null
): Promise<{ ok: true; subscription: Subscription } | { ok: false; reason: string }> {
  return withStorageLock(SUBS_KEY, async () => {
    await ensureSubscriptionsLayoutUnlocked();
    const list = await readSubscriptionMetasUnlocked();
    const sub = list.find((s) => s.id === id);
    if (!sub) return { ok: false, reason: "订阅不存在" };
    sub.customTitle = normalizeCustomTitle(customTitle);
    await writeSubscriptionMetasUnlocked(list);
    const episodes = await readEpisodesFromKeyUnlocked(id);
    return { ok: true, subscription: attachEpisodes(sub, episodes) };
  });
}

export async function loadSettings(): Promise<PluginSettings> {
  try {
    const raw = await songloft.storage.get(SETTINGS_KEY);
    const data = asObject(raw);
    // Legacy rows may hold values above the current cap; clamp on read so the
    // whole app sees the same effective depth.
    const max = clampMaxEpisodes(data.maxEpisodes, DEFAULT_MAX_EPISODES);
    const playlistId =
      typeof data.podcastPlaylistId === "number" && Number.isFinite(data.podcastPlaylistId)
        ? data.podcastPlaylistId
        : null;
    const playlistName =
      typeof data.podcastPlaylistName === "string" && data.podcastPlaylistName.trim()
        ? data.podcastPlaylistName.trim()
        : DEFAULT_PODCAST_PLAYLIST_NAME;
    const castAction =
      typeof data.castAction === "string" && data.castAction.trim()
        ? data.castAction.trim()
        : DEFAULT_CAST_ACTION;
    return {
      maxEpisodes: max,
      podcastPlaylistId: playlistId,
      podcastPlaylistName: playlistName,
      castAction,
      // Absent (older installs) keeps the previous behaviour — remove on finish.
      removeFinishedFromQueue: data.removeFinishedFromQueue !== false,
      // Absent (older installs) keeps the speaker relay on.
      speakerResumeFromProgress: data.speakerResumeFromProgress !== false,
      subsLayout: normalizeSubsLayout(data.subsLayout, DEFAULT_SETTINGS.subsLayout),
      subsSort: normalizeSubsSort(data.subsSort, DEFAULT_SETTINGS.subsSort),
      // Migrate the short-lived listDividers field without losing a user's choice.
      listCardBorders:
        typeof data.listCardBorders === "boolean"
          ? data.listCardBorders === true
          : data.listDividers === true,
      showChapters: data.showChapters !== false,
      // Absent (older installs) keeps the subscription badges visible.
      showBadges: data.showBadges !== false,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(partial: Partial<PluginSettings>): Promise<PluginSettings> {
  const cur = await loadSettings();
  const max =
    partial.maxEpisodes !== undefined
      ? clampMaxEpisodes(partial.maxEpisodes, cur.maxEpisodes)
      : cur.maxEpisodes;
  const next: PluginSettings = {
    maxEpisodes: max,
    podcastPlaylistId:
      partial.podcastPlaylistId !== undefined ? partial.podcastPlaylistId : cur.podcastPlaylistId,
    podcastPlaylistName:
      partial.podcastPlaylistName !== undefined && String(partial.podcastPlaylistName).trim()
        ? String(partial.podcastPlaylistName).trim()
        : cur.podcastPlaylistName,
    castAction:
      partial.castAction !== undefined && String(partial.castAction).trim()
        ? String(partial.castAction).trim().slice(0, 64)
        : cur.castAction,
    removeFinishedFromQueue:
      partial.removeFinishedFromQueue !== undefined
        ? partial.removeFinishedFromQueue === true
        : cur.removeFinishedFromQueue,
    speakerResumeFromProgress:
      partial.speakerResumeFromProgress !== undefined
        ? partial.speakerResumeFromProgress === true
        : cur.speakerResumeFromProgress,
    subsLayout:
      partial.subsLayout !== undefined
        ? normalizeSubsLayout(partial.subsLayout, cur.subsLayout)
        : cur.subsLayout,
    subsSort:
      partial.subsSort !== undefined
        ? normalizeSubsSort(partial.subsSort, cur.subsSort)
        : cur.subsSort,
    listCardBorders:
      partial.listCardBorders !== undefined
        ? partial.listCardBorders === true
        : cur.listCardBorders,
    showChapters:
      partial.showChapters !== undefined ? partial.showChapters === true : cur.showChapters,
    showBadges:
      partial.showBadges !== undefined ? partial.showBadges === true : cur.showBadges,
  };
  await songloft.storage.set(SETTINGS_KEY, next);
  return next;
}

export async function loadRefreshSchedule(): Promise<RefreshScheduleState> {
  try {
    const raw = await songloft.storage.get(SCHEDULE_KEY);
    const data = asObject(raw);
    return {
      enabled: data.enabled === true,
      intervalHours: normalizeIntervalHours(data.intervalHours),
      lastSuccessAt:
        typeof data.lastSuccessAt === "number" && Number.isFinite(data.lastSuccessAt)
          ? data.lastSuccessAt
          : null,
      nextDueAt:
        typeof data.nextDueAt === "number" && Number.isFinite(data.nextDueAt)
          ? data.nextDueAt
          : null,
    };
  } catch {
    return { ...DEFAULT_REFRESH_SCHEDULE };
  }
}

export async function saveRefreshSchedule(
  partial: Partial<RefreshScheduleState>
): Promise<RefreshScheduleState> {
  const cur = await loadRefreshSchedule();
  const next: RefreshScheduleState = {
    enabled: partial.enabled !== undefined ? !!partial.enabled : cur.enabled,
    intervalHours: normalizeIntervalHours(
      partial.intervalHours !== undefined ? partial.intervalHours : cur.intervalHours
    ),
    lastSuccessAt:
      partial.lastSuccessAt !== undefined
        ? partial.lastSuccessAt == null || !Number.isFinite(partial.lastSuccessAt as number)
          ? null
          : (partial.lastSuccessAt as number)
        : cur.lastSuccessAt,
    nextDueAt:
      partial.nextDueAt !== undefined
        ? partial.nextDueAt == null || !Number.isFinite(partial.nextDueAt as number)
          ? null
          : (partial.nextDueAt as number)
        : cur.nextDueAt,
  };
  await songloft.storage.set(SCHEDULE_KEY, next);
  return next;
}

export interface LogEntry {
  ts: number;
  level: "info" | "warn" | "error";
  message: string;
}

export async function loadLog(): Promise<LogEntry[]> {
  try {
    const raw = await songloft.storage.get(LOG_KEY);
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(data)) return [];
    return data
      .map((x) => {
        if (!x || typeof x !== "object") return null;
        const o = x as Record<string, unknown>;
        const message = typeof o.message === "string" ? o.message : "";
        if (!message) return null;
        const level =
          o.level === "error" || o.level === "warn" || o.level === "info" ? o.level : "info";
        return {
          ts: typeof o.ts === "number" ? o.ts : Date.now(),
          level,
          message: sanitizeReason(message),
        } as LogEntry;
      })
      .filter((x): x is LogEntry => !!x)
      .slice(-MAX_LOG);
  } catch {
    return [];
  }
}

export async function appendLog(
  level: "info" | "warn" | "error",
  message: string
): Promise<void> {
  const list = await loadLog();
  list.push({ ts: Date.now(), level, message: sanitizeReason(message) });
  const next = list.slice(-MAX_LOG);
  await songloft.storage.set(LOG_KEY, next);
}

function normalizeProgress(raw: unknown): EpisodeProgress | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const feedUrl = typeof o.feedUrl === "string" ? o.feedUrl : "";
  const guid = typeof o.guid === "string" ? o.guid : "";
  if (!feedUrl || !guid) return null;
  const positionSec = Math.max(0, numOr(o.positionSec, 0));
  const durationSec =
    typeof o.durationSec === "number" && Number.isFinite(o.durationSec) ? o.durationSec : null;
  const manualUncompleted = o.manualUncompleted === true;
  const manualCompleted = o.manualCompleted === true && !manualUncompleted;
  return {
    feedUrl,
    guid,
    positionSec,
    durationSec,
    completed: isEpisodeCompleted(
      positionSec,
      durationSec,
      o.completed === true,
      manualCompleted,
      manualUncompleted
    ),
    manualCompleted,
    manualUncompleted,
    updatedAt: numOr(o.updatedAt, Date.now()),
    lastSongId:
      typeof o.lastSongId === "number" && Number.isFinite(o.lastSongId) ? o.lastSongId : null,
    lastPlayedAt:
      typeof o.lastPlayedAt === "number" && Number.isFinite(o.lastPlayedAt)
        ? o.lastPlayedAt
        : null,
  };
}

async function loadProgressMapUnlocked(): Promise<Record<string, EpisodeProgress>> {
  try {
    const raw = await songloft.storage.get(PROGRESS_KEY);
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const out: Record<string, EpisodeProgress> = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      const p = normalizeProgress(v);
      if (p) out[k] = p;
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadAllProgress(): Promise<EpisodeProgress[]> {
  return withStorageLock(PROGRESS_KEY, async () => {
    const map = await loadProgressMapUnlocked();
    return Object.values(map);
  });
}

export async function getProgress(
  feedUrl: string,
  guid: string
): Promise<EpisodeProgress | null> {
  return withStorageLock(PROGRESS_KEY, async () => {
    const map = await loadProgressMapUnlocked();
    return map[episodeStorageKey(feedUrl, guid)] || null;
  });
}

/**
 * Upsert episode progress keyed by feedUrl+guid.
 *
 * Default mode `"latest"` accepts the newest reported `positionSec` and derives
 * `completed` from it (plus an explicit completed flag). A lower trusted point
 * can therefore replace a stale completed/high bookmark during replay.
 * `"seek"` is the explicit-intent alias with the same merge. Legacy `"max"`
 * still applies the old conservative near-zero guard and sticky completed.
 */
export async function upsertProgress(
  partial: Partial<EpisodeProgress> & { feedUrl: string; guid: string },
  opts?: { mode?: ProgressWriteMode }
): Promise<EpisodeProgress> {
  const mode: ProgressWriteMode =
    opts?.mode === "max" ? "max" : opts?.mode === "seek" ? "seek" : "latest";
  return withStorageLock(PROGRESS_KEY, async () => {
    const map = await loadProgressMapUnlocked();
    const key = episodeStorageKey(partial.feedUrl, partial.guid);
    const cur = map[key];

    let durationSec =
      partial.durationSec !== undefined ? partial.durationSec : (cur?.durationSec ?? null);
    // Host track-change races can report the *next* song's duration while still
    // writing the previous episode's progress key. Keep / restore the shorter
    // stable duration when position already fits that shorter length.
    if (
      cur &&
      typeof cur.durationSec === "number" &&
      cur.durationSec > 0 &&
      typeof durationSec === "number" &&
      durationSec > cur.durationSec * 1.25 &&
      cur.positionSec >= cur.durationSec - COMPLETED_NEAR_END_SEC
    ) {
      durationSec = cur.durationSec;
    }

    const prevPositionSec = cur?.positionSec ?? 0;
    let positionSec = cur?.positionSec ?? 0;
    if (partial.positionSec !== undefined) {
      const incoming = Math.max(0, Number(partial.positionSec) || 0);
      const existing = cur?.positionSec ?? 0;
      if (mode === "max") {
        if (incoming < RESUME_MIN_SEC && existing >= RESUME_MIN_SEC) {
          positionSec = existing;
        } else {
          positionSec = Math.max(existing, incoming);
        }
      } else {
        positionSec = incoming;
      }
    }

    // A metadata-only write must not clear an existing completed flag. Completion
    // (natural or manual) is sticky until the playhead genuinely returns to the
    // intro; mid-track position writes keep it.
    const metadataOnly =
      mode !== "max" &&
      partial.positionSec === undefined &&
      partial.completed === undefined &&
      partial.manualCompleted === undefined &&
      partial.manualUncompleted === undefined;
    const atIntro =
      partial.positionSec !== undefined && positionSec <= RESUME_MIN_SEC;
    const explicitHeadSeek =
      mode === "seek" && partial.completed !== true && atIntro;
    const rewindToHead =
      partial.completed !== true &&
      partial.positionSec !== undefined &&
      atIntro;
    const clearCompletedAtIntro =
      partial.completed !== true &&
      (cur?.completed === true || cur?.manualCompleted === true) &&
      (explicitHeadSeek || rewindToHead);
    let completedFlag = cur?.completed === true;
    if (partial.completed === true) {
      completedFlag = true;
    } else if (clearCompletedAtIntro) {
      completedFlag = false;
    }

    // The explicit user mark is independent from the sticky `completed` flag.
    // A genuine return to the intro clears both; ordinary mid-track writes don't.
    let manualCompleted = cur?.manualCompleted === true;
    if (partial.manualCompleted !== undefined) {
      manualCompleted = partial.manualCompleted === true;
    } else if (clearCompletedAtIntro) {
      manualCompleted = false;
    }

    // Explicit cancel state: stays until a manual re-mark, a genuine natural
    // finish, or a replay that leaves the tail and returns to it.
    let manualUncompleted = cur?.manualUncompleted === true;
    if (partial.manualUncompleted !== undefined) {
      manualUncompleted = partial.manualUncompleted === true;
    }
    if (partial.completed === true) manualUncompleted = false;
    if (
      manualUncompleted &&
      partial.completed !== true &&
      partial.positionSec !== undefined &&
      isNearEnd(positionSec, durationSec) &&
      !isNearEnd(prevPositionSec, durationSec)
    ) {
      manualUncompleted = false;
    }
    // Mutual exclusion: the last explicit instruction wins.
    if (manualCompleted) manualUncompleted = false;
    if (manualUncompleted) manualCompleted = false;

    const next: EpisodeProgress = {
      feedUrl: normalizeFeedUrl(partial.feedUrl) || partial.feedUrl,
      guid: partial.guid,
      positionSec,
      durationSec,
      completed: metadataOnly
        ? manualUncompleted
          ? false
          : manualCompleted === true || cur?.completed === true
        : isEpisodeCompleted(
            positionSec,
            durationSec,
            completedFlag,
            manualCompleted,
            manualUncompleted
          ),
      manualCompleted,
      manualUncompleted,
      updatedAt: Date.now(),
      lastSongId:
        partial.lastSongId !== undefined ? partial.lastSongId : (cur?.lastSongId ?? null),
      lastPlayedAt:
        partial.lastPlayedAt !== undefined ? partial.lastPlayedAt : (cur?.lastPlayedAt ?? null),
    };
    map[key] = next;
    await songloft.storage.set(PROGRESS_KEY, map);
    return next;
  });
}

export type ManualCompletedInput = {
  feedUrl: string;
  guid: string;
  completed: boolean;
  title?: string;
  showTitle?: string;
  coverUrl?: string | null;
  durationSec?: number | null;
  subscriptionId?: string;
  dedupKey?: string;
};

/**
 * Explicit「标记已听完」/「取消已听完」.
 *
 * Never moves `positionSec` to the tail: the user keeps their bookmark and a
 * later cancel simply drops the manual flag. A missing history row is created
 * when marking so the history tab /「只看已听完」can find never-played episodes.
 */
export async function markManualCompleted(
  input: ManualCompletedInput
): Promise<{ progress: EpisodeProgress | null; historyTouched: boolean }> {
  const feedUrl = String(input.feedUrl || "").trim();
  const guid = String(input.guid || "").trim();
  if (!feedUrl || !guid) return { progress: null, historyTouched: false };

  const existing = await getProgress(feedUrl, guid);
  // Always persist the explicit state, even when only a history row existed:
  // otherwise a later ordinary progress tick could re-complete the episode.
  let progress: EpisodeProgress | null = existing;
  progress = await upsertProgress({
    feedUrl,
    guid,
    durationSec:
      input.durationSec !== undefined && input.durationSec !== null
        ? input.durationSec
        : undefined,
    manualCompleted: input.completed === true,
    // Cancel is an explicit「not completed」state, not just a dropped mark:
    // near-end positions / a sticky completed flag must stay overridden.
    manualUncompleted: input.completed !== true,
    // Cancel must drop a sticky `completed` that only the manual mark set.
    completed: input.completed === true ? undefined : false,
  });

  const historyKey = episodeStorageKey(feedUrl, guid);
  const history = await loadHistory();
  const inHistory = history.some((h) => episodeStorageKey(h.feedUrl, h.guid) === historyKey);
  if (inHistory) {
    await touchHistoryProgress(feedUrl, guid, {
      manualCompleted: input.completed === true,
      manualUncompleted: input.completed !== true,
      completed: input.completed === true ? undefined : false,
    });
  } else if (input.completed === true) {
    await recordHistory({
      feedUrl,
      guid,
      title: input.title,
      showTitle: input.showTitle,
      coverUrl: input.coverUrl,
      durationSec:
        input.durationSec !== undefined && input.durationSec !== null
          ? input.durationSec
          : undefined,
      subscriptionId: input.subscriptionId,
      dedupKey: input.dedupKey,
      positionSec: progress?.positionSec ?? 0,
      completed: true,
      manualCompleted: true,
      manualUncompleted: false,
    });
  }
  return { progress, historyTouched: inHistory };
}

/* ------------------------------------------------------------------ */
/* songId → {feedUrl,guid} mapping                                     */
/* ------------------------------------------------------------------ */

function normalizeSongRef(raw: unknown): SongEpisodeRef | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const feedUrl = typeof o.feedUrl === "string" ? normalizeFeedUrl(o.feedUrl) || o.feedUrl.trim() : "";
  const guid = typeof o.guid === "string" ? o.guid.trim() : "";
  if (!feedUrl || !guid) return null;
  return {
    feedUrl,
    guid,
    updatedAt: numOr(o.updatedAt, Date.now()),
  };
}

async function loadSongMappingUnlocked(): Promise<Record<string, SongEpisodeRef>> {
  try {
    const raw = await songloft.storage.get(SONG_MAPPING_KEY);
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const out: Record<string, SongEpisodeRef> = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      const ref = normalizeSongRef(v);
      if (ref) out[k] = ref;
    }
    return out;
  } catch {
    return {};
  }
}

async function saveSongMappingUnlocked(map: Record<string, SongEpisodeRef>): Promise<void> {
  const entries = Object.entries(map).sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const trimmed: Record<string, SongEpisodeRef> = {};
  for (const [k, v] of entries.slice(0, MAX_SONG_MAPPINGS)) trimmed[k] = v;
  await songloft.storage.set(SONG_MAPPING_KEY, trimmed);
}

export async function lookupSongMapping(songId: number): Promise<SongEpisodeRef | null> {
  if (!Number.isFinite(songId)) return null;
  return withStorageLock(SONG_MAPPING_KEY, async () => {
    const map = await loadSongMappingUnlocked();
    return map[String(songId)] || null;
  });
}

export async function rememberSongMapping(
  songId: number,
  feedUrl: string,
  guid: string
): Promise<SongEpisodeRef | null> {
  if (!Number.isFinite(songId) || songId <= 0) return null;
  const feed = String(feedUrl || "").trim();
  const g = String(guid || "").trim();
  if (!feed || !g) return null;
  return withStorageLock(SONG_MAPPING_KEY, async () => {
    const map = await loadSongMappingUnlocked();
    const ref: SongEpisodeRef = {
      feedUrl: normalizeFeedUrl(feed) || feed,
      guid: g,
      updatedAt: Date.now(),
    };
    map[String(songId)] = ref;
    await saveSongMappingUnlocked(map);
    return ref;
  });
}

/** Drop mappings that point at the given episode keys (normalize(feed)::guid). */
export async function removeSongMappingsForEpisodes(episodeKeys: string[]): Promise<number> {
  const drop = new Set(episodeKeys.filter(Boolean));
  if (!drop.size) return 0;
  return withStorageLock(SONG_MAPPING_KEY, async () => {
    const map = await loadSongMappingUnlocked();
    let removed = 0;
    for (const [songId, ref] of Object.entries(map)) {
      if (drop.has(episodeStorageKey(ref.feedUrl, ref.guid))) {
        delete map[songId];
        removed += 1;
      }
    }
    if (removed) await saveSongMappingUnlocked(map);
    return removed;
  });
}

export function publicSubscription(s: Subscription) {
  return {
    id: s.id,
    url: s.url,
    title: s.title,
    author: s.author,
    description: s.description || null,
    coverUrl: s.coverUrl,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    lastSuccessAt: s.lastSuccessAt,
    lastError: s.lastError,
    lastSkippedNonAudio: s.lastSkippedNonAudio,
    episodeCount: s.episodeCount,
    truncated: s.truncated,
    historyIndexed: !!s.historyIndexed,
    historyIndexStatus: s.historyIndexStatus || "idle",
    historyIndexError: s.historyIndexError || null,
    historyIndexAt: s.historyIndexAt || null,
    feedEpisodeCount: s.feedEpisodeCount || 0,
    historyIndexCapped: !!s.historyIndexCapped,
    historyEarliestConfirmed: !!s.historyEarliestConfirmed,
    historyIndexLimit: MAX_HISTORY_INDEX,
    skipIntroSec: clampSkipSec(s.skipIntroSec, 0),
    skipOutroSec: clampSkipSec(s.skipOutroSec, 0),
    group: s.group || null,
    starredAt: typeof s.starredAt === "number" && s.starredAt > 0 ? s.starredAt : null,
    autoRefreshPaused: Boolean(s.autoRefreshPaused),
    customTitle: normalizeCustomTitle(s.customTitle),
  };
}

export function publicEpisode(feedUrl: string, ep: EpisodeSummary, progress?: EpisodeProgress | null) {
  const identity = episodeIdentityKey(feedUrl, ep.guid, ep.enclosureUrl);
  // Prefer the identity guid (trimmed rss / enclosure fallback) so clients
  // favourite-toggle with the same key used by favorited lookups.
  const guid =
    typeof ep.guid === "string" && ep.guid.trim() ? ep.guid.trim() : identity.guid;
  const healed = effectiveProgress(progress, ep.durationSec);
  return {
    feedUrl,
    title: ep.title,
    guid,
    guidSource: ep.guidSource || identity.guidSource,
    pubDate: ep.pubDate,
    pubDateMs: ep.pubDateMs,
    durationSec: ep.durationSec ?? healed?.durationSec ?? null,
    coverUrl: ep.coverUrl,
    dedupKey: ep.dedupKey,
    songId: ep.songId ?? null,
    hasEnclosure: !!ep.enclosureUrl,
    showNote: ep.description || null,
    hasShowNote: !!(
      ep.description &&
      ep.description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
    ),
    chapters: Array.isArray(ep.chapters) && ep.chapters.length ? ep.chapters : undefined,
    progress: healed
      ? {
          positionSec: healed.positionSec,
          durationSec: healed.durationSec,
          completed: healed.completed,
          manualCompleted: healed.manualCompleted === true,
          manualUncompleted: healed.manualUncompleted === true,
          lastPlayedAt: healed.lastPlayedAt,
          updatedAt: healed.updatedAt,
        }
      : null,
  };
}
