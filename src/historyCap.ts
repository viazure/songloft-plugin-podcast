/**
 * History-index safety cap helpers.
 * Kept in a store-free module so `normalizeSub` can apply the same rule
 * without an import cycle through episodeIndex.ts.
 *
 * When a deep index would exceed the local ceiling: keep the pinned
 * earliest episode plus the newest (cap - 1) episodes, and drop the middle.
 * Never silently drop the first episode just because it is the oldest.
 */

import { normalizeFeedUrl, stableEnclosureKey } from "./hash";

export type CapEpisode = {
  dedupKey?: string | null;
  guid?: string | null;
  enclosureUrl?: string | null;
  pubDateMs?: number | null;
  title?: string | null;
  pubDate?: string | null;
  durationSec?: number | null;
};


export function episodeKey(ep: CapEpisode): string {
  return ep.dedupKey || `${ep.guid || ""}::${ep.enclosureUrl || ""}`;
}

/** Guid key shared by alias rows of the same episode inside one feed. */
export function episodeGuidKey(ep: CapEpisode): string {
  const g = typeof ep.guid === "string" ? ep.guid.trim() : "";
  if (!g) return "";
  if (/^https?:\/\//i.test(g)) return `g:${normalizeFeedUrl(g) || g.toLowerCase()}`;
  return `g:${g}`;
}

/** Enclosure key that survives CDN query tokens / rotating signed path prefixes. */
export function episodeEnclosureKey(ep: CapEpisode): string {
  const k = stableEnclosureKey(ep.enclosureUrl);
  return k ? `e:${k}` : "";
}

function normalizedEpisodeTitle(title: string | null | undefined): string {
  const t = String(title || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!t || t === "untitled") return "";
  return t;
}

/**
 * Same-feed RSS clones often keep the title and pubDate but mint a new guid
 * and a second enclosure. Collapse those on title+pubDate so「最近更新」
 * does not show the same card twice.
 */
export function episodeTitleDateKey(ep: CapEpisode): string {
  const title = normalizedEpisodeTitle(ep.title);
  if (!title) return "";
  if (typeof ep.pubDateMs === "number" && Number.isFinite(ep.pubDateMs) && ep.pubDateMs > 0) {
    return `td:${title}::${Math.floor(ep.pubDateMs / 86_400_000)}`;
  }
  return "";
}

/**
 * Same-feed clones that share a title and duration but mint a new guid.
 * When pubDate is known, bucket by UTC day so weekly same-title shows stay distinct.
 */
export function episodeTitleDurationKey(ep: CapEpisode): string {
  const title = normalizedEpisodeTitle(ep.title);
  const dur =
    typeof ep.durationSec === "number" && Number.isFinite(ep.durationSec) && ep.durationSec > 0
      ? Math.round(ep.durationSec)
      : 0;
  if (!title || !dur) return "";
  if (typeof ep.pubDateMs === "number" && Number.isFinite(ep.pubDateMs) && ep.pubDateMs > 0) {
    return `tn:${title}::${dur}::${Math.floor(ep.pubDateMs / 86_400_000)}`;
  }
  return `tn:${title}::${dur}`;
}

/** All identity aliases used when collapsing duplicate index rows. */
export function episodeAliasKeys(ep: CapEpisode): string[] {
  const keys = [episodeKey(ep)];
  const g = episodeGuidKey(ep);
  const e = episodeEnclosureKey(ep);
  const td = episodeTitleDateKey(ep);
  const tn = episodeTitleDurationKey(ep);
  if (g) keys.push(g);
  if (e) keys.push(e);
  if (td) keys.push(td);
  if (tn) keys.push(tn);
  return keys.filter(Boolean);
}

/**
 * Cross-feed content identity for「最近更新」.
 * Prefer stable enclosure (CDN leaf), then absolute guid URL, else feed+guid.
 */
export function recentContentKey(
  feedUrl: string,
  ep: CapEpisode
): string {
  const enc = episodeEnclosureKey(ep);
  if (enc) return enc;
  const g = typeof ep.guid === "string" ? ep.guid.trim() : "";
  if (g && /^https?:\/\//i.test(g)) return `g:${normalizeFeedUrl(g) || g.toLowerCase()}`;
  const feed = normalizeFeedUrl(feedUrl) || String(feedUrl || "").trim();
  if (g) return `fg:${feed}::${g}`;
  const title = typeof ep.title === "string" ? ep.title.trim() : "";
  return `t:${feed}::${title}`;
}

export function sortNewest<T extends CapEpisode>(a: T, b: T): number {
  return (b.pubDateMs ?? 0) - (a.pubDateMs ?? 0);
}

export function pickEarliestFromFeed<T extends CapEpisode>(
  incomingInDocOrder: T[] | null | undefined
): { episode: T | null; confirmed: boolean; source: "min-date" | "feed-last" | "unknown" } {
  const list = Array.isArray(incomingInDocOrder) ? incomingInDocOrder : [];
  if (!list.length) return { episode: null, confirmed: false, source: "unknown" };
  const dated = list.filter((ep) => typeof ep.pubDateMs === "number" && Number.isFinite(ep.pubDateMs));
  if (dated.length) {
    let best = dated[0];
    for (const ep of dated) {
      if ((ep.pubDateMs as number) < (best.pubDateMs as number)) best = ep;
    }
    return { episode: best, confirmed: true, source: "min-date" };
  }
  return { episode: list[list.length - 1], confirmed: true, source: "feed-last" };
}

export type RetainedRange<T extends CapEpisode> = { newest: T; oldest: T };

export type HistoryCapResult<T extends CapEpisode> = {
  episodes: T[];
  capped: boolean;
  earliestKept: boolean;
  earliest: T | null;
  retainedRange: RetainedRange<T> | null;
};

export function retainedRangeOf<T extends CapEpisode>(eps: T[]): RetainedRange<T> | null {
  if (!eps.length) return null;
  return { newest: eps[0], oldest: eps[eps.length - 1] };
}

export function retainedRangeText(range: RetainedRange<CapEpisode> | null | undefined): string {
  if (!range || !range.newest || !range.oldest) return "";
  const a = episodeLabel(range.newest);
  const b = episodeLabel(range.oldest);
  if (!a && !b) return "";
  if (a === b) return `（已保留《${a}》）`;
  return `（已保留从《${a}》到《${b}》）`;
}

function episodeLabel(ep: CapEpisode): string {
  const t = typeof ep.title === "string" ? ep.title.trim() : "";
  return t || (typeof ep.pubDate === "string" ? ep.pubDate : "") || "";
}

/**
 * Apply the history safety ceiling. Callers must pass the pin from the first
 * successful deep index when they have one. If the pin cannot be found, we
 * keep the newest `cap` rows and report that the first episode is unconfirmed.
 */
export function applyHistorySafetyCap<T extends CapEpisode>(
  episodes: T[] | null | undefined,
  cap: number,
  pinned?: { key?: string | null; episode?: T | null; confirmed?: boolean } | null
): HistoryCapResult<T> {
  const list = Array.isArray(episodes) ? episodes.slice() : [];
  const safeCap = Math.max(1, Math.floor(Number(cap) || 1));
  const pinKey =
    (pinned?.key && String(pinned.key)) || (pinned?.episode ? episodeKey(pinned.episode) : "");
  let earliest: T | null = pinKey ? list.find((ep) => episodeKey(ep) === pinKey) || null : null;
  if (!earliest && pinned?.episode) {
    const key = episodeKey(pinned.episode);
    earliest = list.find((ep) => episodeKey(ep) === key) || null;
  }
  const confirmed = !!earliest && pinned?.confirmed !== false;

  if (list.length <= safeCap) {
    const sorted = list.sort(sortNewest);
    return {
      episodes: sorted,
      capped: false,
      earliestKept: confirmed,
      earliest: earliest || null,
      retainedRange: retainedRangeOf(sorted),
    };
  }

  if (earliest) {
    const key = episodeKey(earliest);
    const newest = list
      .filter((ep) => episodeKey(ep) !== key)
      .sort(sortNewest)
      .slice(0, safeCap - 1);
    const episodesOut = [...newest, earliest].sort(sortNewest);
    return {
      episodes: episodesOut,
      capped: true,
      earliestKept: confirmed,
      earliest,
      retainedRange: retainedRangeOf(episodesOut),
    };
  }

  const newestOnly = list.sort(sortNewest).slice(0, safeCap);
  return {
    episodes: newestOnly,
    capped: true,
    earliestKept: false,
    earliest: null,
    retainedRange: retainedRangeOf(newestOnly),
  };
}