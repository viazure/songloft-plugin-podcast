/**
 * Episode index merge, paging, and history-index status.
 * Every merge (first subscribe, auto/manual refresh, history index) keeps
 * previously stored episodes and only adds or updates what the feed carries,
 * capped at MAX_HISTORY_INDEX. Progress / favorites / waitlist are stored
 * elsewhere and are never written here.
 */

import {
  applyHistorySafetyCap,
  episodeAliasKeys,
  episodeKey,
  pickEarliestFromFeed,
  retainedRangeOf,
  sortNewest,
  type HistoryCapResult,
} from "./historyCap";
import { MAX_HISTORY_INDEX, type EpisodeSummary } from "./store";

export type HistoryIndexStatus = "idle" | "running" | "success" | "error";

/** Frontend-style page size. Decoupled from the history safety cap. */
export const DEFAULT_EPISODE_PAGE = 20;

/** Single-response page ceiling when a limit is requested. Not the history cap. */
export const MAX_EPISODE_PAGE = 100;

export function mergeSongIds(prev: EpisodeSummary[], next: EpisodeSummary[]): EpisodeSummary[] {
  const byAlias = new Map<string, EpisodeSummary>();
  for (const ep of Array.isArray(prev) ? prev : []) {
    for (const key of episodeAliasKeys(ep)) {
      if (!byAlias.has(key)) byAlias.set(key, ep);
    }
  }
  return (Array.isArray(next) ? next : []).map((ep) => {
    let prevEp: EpisodeSummary | undefined;
    for (const key of episodeAliasKeys(ep)) {
      const hit = byAlias.get(key);
      if (hit) {
        prevEp = hit;
        break;
      }
    }
    if (!prevEp) return ep;
    return preferEpisode(ep, prevEp);
  });
}

export type MergeEpisodeIndexOpts = {
  /** Accepted for older callers; both modes merge and keep previous rows. */
  mode?: "window" | "history";
  /** Accepted for older callers; no longer limits what is stored. */
  windowSize?: number;
  cap?: number;
  keepPrevious?: boolean;
  pinnedEarliestKey?: string | null;
  pinnedEarliestConfirmed?: boolean;
};

export type MergeEpisodeIndexResult = {
  episodes: EpisodeSummary[];
  truncated: boolean;
  feedCount: number;
  keptPrevious: number;
  capped: boolean;
  earliestKept: boolean;
  earliestConfirmed: boolean;
  earliestDedupKey: string | null;
  retainedRange: HistoryCapResult<EpisodeSummary>["retainedRange"];
};


function preferEpisode<T extends EpisodeSummary>(incoming: T, existing: T | undefined): T {
  if (!existing) return incoming;
  const incomingChapters =
    Array.isArray(incoming.chapters) && incoming.chapters.length ? incoming.chapters : null;
  const existingChapters =
    Array.isArray(existing.chapters) && existing.chapters.length ? existing.chapters : null;
  return {
    ...incoming,
    songId: typeof incoming.songId === "number" ? incoming.songId : existing.songId,
    // Keep a previously probed / healed duration when the feed still omits it.
    durationSec:
      typeof incoming.durationSec === "number" && incoming.durationSec > 0
        ? incoming.durationSec
        : existing.durationSec,
    description: incoming.description || existing.description,
    // Keep previously parsed chapters when this refresh has none.
    chapters: incomingChapters || existingChapters || undefined,
    // Keep a previously persisted chapters JSON URL so a later pass can still
    // backfill remote chapters (same spirit as keeping old chapters).
    chaptersUrl: incoming.chaptersUrl || existing.chaptersUrl || undefined,
  };
}

/**
 * Collapse rows that share guid or enclosure identity (history key drift,
 * signed CDN URLs, or duplicate RSS items) into one map keyed by episodeKey.
 */
function collapseByAliases<T extends EpisodeSummary>(list: T[]): Map<string, T> {
  const byPrimary = new Map<string, T>();
  const aliasToPrimary = new Map<string, string>();

  const rememberAliases = (primary: string, ep: T) => {
    for (const alias of episodeAliasKeys(ep)) aliasToPrimary.set(alias, primary);
  };

  for (const ep of list) {
    const aliases = episodeAliasKeys(ep);
    let primary: string | null = null;
    for (const alias of aliases) {
      const hit = aliasToPrimary.get(alias);
      if (hit) {
        primary = hit;
        break;
      }
    }
    if (!primary) {
      primary = episodeKey(ep);
      const merged = preferEpisode(ep, byPrimary.get(primary));
      byPrimary.set(primary, merged);
      rememberAliases(primary, merged);
      continue;
    }
    const existing = byPrimary.get(primary);
    const merged = preferEpisode(ep, existing);
    // If the preferred primary key changed (incoming has a better dedupKey), re-key.
    const nextPrimary = episodeKey(merged);
    if (nextPrimary !== primary) {
      byPrimary.delete(primary);
      primary = nextPrimary;
    }
    byPrimary.set(primary, merged);
    rememberAliases(primary, merged);
  }
  return byPrimary;
}

export function uniqueEpisodes(list: EpisodeSummary[] | null | undefined): EpisodeSummary[] {
  return Array.from(collapseByAliases(Array.isArray(list) ? list : []).values()).sort(sortNewest);
}

export function mergeEpisodeIndex(
  prev: EpisodeSummary[] | null | undefined,
  incoming: EpisodeSummary[] | null | undefined,
  opts: MergeEpisodeIndexOpts
): MergeEpisodeIndexResult {
  // Retention no longer depends on mode / keepPrevious / windowSize: previous
  // rows are always kept, bounded only by the shared history safety cap.
  const cap = Number.isFinite(Number(opts.cap)) ? Math.max(1, Number(opts.cap)) : MAX_HISTORY_INDEX;
  const prevList = Array.isArray(prev) ? prev : [];
  const incomingDocOrder = Array.isArray(incoming) ? incoming.slice() : [];
  const incomingList = incomingDocOrder.slice().sort(sortNewest);
  const feedCount = incomingList.length; // raw wire count before alias collapse

  // Drop duplicate items inside the feed payload before merging (same guid /
  // enclosure appearing twice in one RSS document).
  const incomingUnique = Array.from(collapseByAliases(incomingList).values()).sort(sortNewest);
  const feedCountUnique = incomingUnique.length;

  const byKey = collapseByAliases([...prevList, ...incomingUnique]);

  const findCollapsed = (key: string | null | undefined): EpisodeSummary | null => {
    if (!key) return null;
    const direct = byKey.get(key);
    if (direct) return direct;
    for (const ep of byKey.values()) {
      if (episodeKey(ep) === key || episodeAliasKeys(ep).includes(key)) return ep;
    }
    return null;
  };

  let pinKey = opts.pinnedEarliestKey || null;
  let pinConfirmed = !!pinKey && opts.pinnedEarliestConfirmed !== false;
  let pinEpisode: EpisodeSummary | null = findCollapsed(pinKey);
  if (!pinEpisode) {
    // Older rows kept from earlier refreshes may predate everything still in
    // the feed. When the stored rows carry dates, the earliest dated row of the
    // merged set is the first episode to pin; otherwise fall back to the feed.
    const datedPrev = prevList.some(
      (ep) => typeof ep.pubDateMs === "number" && Number.isFinite(ep.pubDateMs)
    );
    const picked = datedPrev
      ? pickEarliestFromFeed(Array.from(byKey.values()))
      : pickEarliestFromFeed(incomingDocOrder);
    if (picked.episode) {
      pinEpisode = findCollapsed(episodeKey(picked.episode)) || picked.episode;
      pinKey = episodeKey(pinEpisode);
      pinConfirmed = picked.confirmed;
    } else {
      pinKey = null;
      pinConfirmed = false;
    }
  }

  const cappedResult = applyHistorySafetyCap(Array.from(byKey.values()), cap, {
    key: pinKey,
    episode: pinEpisode,
    confirmed: pinConfirmed,
  });
  const keptPrevious = prevList.filter((ep) =>
    cappedResult.episodes.some((row) => episodeKey(row) === episodeKey(ep))
  ).length;
  const earliestDedupKey = cappedResult.earliest ? episodeKey(cappedResult.earliest) : pinKey;

  return {
    episodes: mergeSongIds(prevList, cappedResult.episodes),
    truncated: feedCountUnique > cappedResult.episodes.length || cappedResult.capped,
    feedCount: feedCountUnique,
    keptPrevious,
    capped: cappedResult.capped,
    earliestKept: cappedResult.earliestKept,
    earliestConfirmed: cappedResult.earliestKept,
    earliestDedupKey: earliestDedupKey || null,
    retainedRange: cappedResult.retainedRange || retainedRangeOf(cappedResult.episodes),
  };
}

export function pageEpisodes<T>(
  episodes: T[] | null | undefined,
  offset = 0,
  limit?: number | null
): {
  items: T[];
  offset: number;
  limit: number;
  total: number;
  hasMore: boolean;
  nextOffset: number;
} {
  const list = Array.isArray(episodes) ? episodes : [];
  const off = Math.max(0, Math.floor(Number(offset) || 0));
  const hasLimit = limit != null && limit !== "" && Number.isFinite(Number(limit));
  const remaining = Math.max(0, list.length - off);
  const lim = hasLimit
    ? Math.max(1, Math.min(MAX_EPISODE_PAGE, Math.floor(Number(limit))))
    : remaining;
  const items = list.slice(off, off + lim);
  return {
    items,
    offset: off,
    limit: hasLimit ? lim : items.length,
    total: list.length,
    hasMore: off + items.length < list.length,
    nextOffset: off + items.length,
  };
}

export function parseStaleHistoryIndex(
  status: HistoryIndexStatus | string | null | undefined,
  at: number | null | undefined,
  now = Date.now(),
  staleMs = 15 * 60 * 1000
): { status: HistoryIndexStatus; error: string | null } {
  if (status !== "running") {
    const next: HistoryIndexStatus =
      status === "success" || status === "error" || status === "idle" ? status : "idle";
    return { status: next, error: null };
  }
  const ts = Number(at);
  if (!Number.isFinite(ts) || now - ts > staleMs) {
    return { status: "error", error: "上次索引未完成，可以重试" };
  }
  return { status: "running", error: null };
}