/**
 * Collapse duplicate subscription rows that survived older URL normalizers
 * (www / http) or OPML mirrors of the same show under different feed paths.
 */

import { normalizeFeedUrl } from "./hash";
import type { Subscription } from "./store";

function titleKey(sub: Subscription): string {
  return String(sub.title || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function authorKey(sub: Subscription): string {
  return String(sub.author || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/** Prefer the richer / healthier row when two feeds describe the same show. */
export function preferSubscription(a: Subscription, b: Subscription): Subscription {
  const aEp = Number(a.episodeCount) || (a.episodes && a.episodes.length) || 0;
  const bEp = Number(b.episodeCount) || (b.episodes && b.episodes.length) || 0;
  if (aEp !== bEp) return aEp >= bEp ? a : b;
  const aOk = Number(a.lastSuccessAt) || 0;
  const bOk = Number(b.lastSuccessAt) || 0;
  if (aOk !== bOk) return aOk >= bOk ? a : b;
  const aUp = Number(a.updatedAt) || 0;
  const bUp = Number(b.updatedAt) || 0;
  if (aUp !== bUp) return aUp >= bUp ? a : b;
  return (Number(a.createdAt) || 0) <= (Number(b.createdAt) || 0) ? a : b;
}

function mergeSkip(keeper: Subscription, loser: Subscription): Subscription {
  const intro = Math.max(Number(keeper.skipIntroSec) || 0, Number(loser.skipIntroSec) || 0);
  const outro = Math.max(Number(keeper.skipOutroSec) || 0, Number(loser.skipOutroSec) || 0);
  const group = keeper.group || loser.group || null;
  if (
    intro === (Number(keeper.skipIntroSec) || 0) &&
    outro === (Number(keeper.skipOutroSec) || 0) &&
    group === (keeper.group || null)
  ) {
    return keeper;
  }
  return { ...keeper, skipIntroSec: intro, skipOutroSec: outro, group };
}

function foldInto(
  groups: Map<string, Subscription>,
  removed: Set<string>,
  key: string,
  sub: Subscription
): void {
  const prev = groups.get(key);
  if (!prev) {
    groups.set(key, sub);
    return;
  }
  const winner = preferSubscription(prev, sub);
  const loser = winner.id === prev.id ? sub : prev;
  groups.set(key, mergeSkip(winner, loser));
  removed.add(loser.id);
  removed.delete(winner.id);
}

/**
 * @returns kept list + ids that should be deleted from storage
 */
export function dedupeSubscriptionList(list: Subscription[]): {
  list: Subscription[];
  removedIds: string[];
} {
  if (!Array.isArray(list) || list.length < 2) {
    return { list: list || [], removedIds: [] };
  }

  const byFeed = new Map<string, Subscription>();
  const removed = new Set<string>();

  for (const sub of list) {
    if (!sub || !sub.id) continue;
    const feed = normalizeFeedUrl(sub.url) || String(sub.url || "").trim().toLowerCase();
    foldInto(byFeed, removed, feed || `id:${sub.id}`, sub);
  }

  const afterFeed = [...byFeed.values()].filter((s) => s && !removed.has(s.id));
  const byTitle = new Map<string, Subscription>();
  for (const sub of afterFeed) {
    const t = titleKey(sub);
    if (!t) {
      foldInto(byTitle, removed, `id:${sub.id}`, sub);
      continue;
    }
    const a = authorKey(sub);
    // Same title collapses when authors match, or either side lacks author.
    foldInto(byTitle, removed, a ? `${t}::${a}` : `title:${t}`, sub);
  }

  // Title-only keys can collide across different authors when both empty —
  // preferSubscription already picked; list order follows first-seen feed pass.
  const kept: Subscription[] = [];
  const seen = new Set<string>();
  for (const sub of byTitle.values()) {
    if (!sub || removed.has(sub.id) || seen.has(sub.id)) continue;
    seen.add(sub.id);
    kept.push(sub);
  }

  return { list: kept, removedIds: [...removed].filter((id) => !seen.has(id)) };
}
