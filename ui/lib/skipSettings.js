/**
 * Resolve a subscription's skip-intro / skip-outro for playback.
 *
 * The value lives on the subscription (one pair per channel), but playback used
 * to read it only from the in-memory `subs` list. That list can be empty or
 * partial — first load failed, cache cleared, or a cached episode row without
 * `subscriptionId` — and the lookup then silently returned 0. The episode
 * started from the top with no hint that the setting was ignored.
 *
 * So: answer from memory when we can, otherwise ask the server once and cache
 * it. A miss now means "the channel genuinely has no skip set", not "we did not
 * happen to have the list".
 */

import { api } from "./api.js";
import { getData } from "./store.js";
import { normalizeFeedKey } from "./queueMembership.js";
import { trimSecondsFor } from "./playbackTrim.js";

/**
 * How long a fetched pair stays usable.
 *
 * Only used after a successful save (which refreshes it) or when memory cannot
 * answer, so a stale value can at worst survive one session of edits made on
 * another device.
 */
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Two indexes over the same cache entries.
 *
 * The episode row does not always carry `subscriptionId`, and the feed URL is
 * then the only thing we can match on. Caching by id alone would lose the value
 * for the per-tick outro check, which has no id to look up.
 */
const byId = new Map();
const byFeed = new Map();

/** Test helper. */
export function __resetSkipCacheForTests() {
  byId.clear();
  byFeed.clear();
}

/**
 * Drop one channel from the cache after its settings changed.
 * Called by the edit paths so a save is visible immediately.
 */
export function invalidateSkipCache(subscriptionId) {
  const id = String(subscriptionId || "");
  if (!id) return;
  const hit = byId.get(id);
  byId.delete(id);
  if (hit && hit.feed) byFeed.delete(hit.feed);
}

/**
 * Record a pair we just saved.
 *
 * Playback prefers this cache when the in-memory subscription list cannot
 * answer (empty after a failed load, or a row without `subscriptionId`), so
 * seeding it on save makes「改完立刻生效」true even then.
 */
export function primeSkipCache(subscriptionId, intro, outro, now = Date.now()) {
  writeCache(
    { id: subscriptionId, feed: "" },
    trimSecondsFor(intro, 0),
    trimSecondsFor(outro, 0),
    now
  );
}

/** @returns {{intro:number, outro:number}|null} */
function readEntry(entry, now) {
  if (!entry) return null;
  if (now - entry.at > CACHE_TTL_MS) return null;
  return { intro: entry.intro, outro: entry.outro };
}

function readCache(subscriptionId, feedKey, now) {
  const id = String(subscriptionId || "");
  if (id) {
    const hit = readEntry(byId.get(id), now);
    if (hit) return hit;
  }
  if (feedKey) {
    const hit = readEntry(byFeed.get(feedKey), now);
    if (hit) return hit;
  }
  return null;
}

function writeCache({ id, feed }, intro, outro, now) {
  const key = String(id || "");
  const entry = { intro, outro, at: now, feed: feed || "" };
  if (key) byId.set(key, entry);
  if (feed) byFeed.set(feed, entry);
}

/**
 * Pick the subscription that owns this episode, from whatever memory we have.
 * `null` means "cannot tell", which callers must not confuse with "no skip".
 */
export function findLocalSub(ep, ctx, subs) {
  const list = Array.isArray(subs) ? subs : [];
  if (!list.length) return null;
  const subId = (ep && ep.subscriptionId) || (ctx && ctx.subscriptionId) || "";
  if (subId) {
    const hit = list.find((s) => s && String(s.id) === String(subId));
    if (hit) return hit;
  }
  const feed = normalizeFeedKey((ctx && ctx.feedUrl) || (ep && ep.feedUrl) || "");
  if (!feed) return null;
  return list.find((s) => s && normalizeFeedKey(s.url) === feed) || null;
}

function pairOf(sub) {
  return {
    intro: trimSecondsFor(sub && sub.skipIntroSec, 0),
    outro: trimSecondsFor(sub && sub.skipOutroSec, 0),
  };
}

/**
 * Ask the server for one channel's pair.
 *
 * Tries the id we know first (`/api/subscriptions/:id`), then the full list when
 * we only have a feed URL. Both are read-only routes. The answer carries the
 * resolved id + feed so it can be cached under both keys.
 */
async function fetchPair(subscriptionId, feedUrl) {
  const id = String(subscriptionId || "");
  if (id) {
    try {
      const r = await api.getSubscription(id);
      if (r && r.ok && r.subscription) {
        return {
          ...pairOf(r.subscription),
          id,
          feed: normalizeFeedKey(r.subscription.url) || normalizeFeedKey(feedUrl),
        };
      }
    } catch (_) {
      /* fall through to the list lookup */
    }
  }
  if (!id && !feedUrl) return null;
  try {
    const r = await api.listSubscriptions();
    if (!r || !r.ok) return null;
    const list = r.subscriptions || [];
    const feed = normalizeFeedKey(feedUrl);
    const hit =
      (id ? list.find((s) => s && String(s.id) === id) : null) ||
      (feed ? list.find((s) => s && normalizeFeedKey(s.url) === feed) : null);
    if (!hit) return null;
    return {
      ...pairOf(hit),
      id: hit.id,
      feed: normalizeFeedKey(hit.url) || feed,
    };
  } catch (_) {
    return null;
  }
}

/**
 * Skip settings for one playback start.
 *
 * Never throws. Only reports zero after actually asking (or after memory said
 * zero), so "did not skip" no longer conflates with "never looked".
 *
 * @param {object|null} ep episode row (may carry subscriptionId / feedUrl)
 * @param {object|null} ctx playback context (same fields)
 * @returns {Promise<{intro:number, outro:number}>}
 */
export async function resolveSkipSettings(ep, ctx) {
  const now = Date.now();
  const local = findLocalSub(ep, ctx, getData().subs || []);
  if (local) {
    const pair = pairOf(local);
    // Memory is authoritative when present (it came from the server list), so
    // cache it — including a genuine 0/0 — and skip the round trip.
    writeCache({ id: local.id, feed: normalizeFeedKey(local.url) }, pair.intro, pair.outro, now);
    return pair;
  }

  const subId = (ep && ep.subscriptionId) || (ctx && ctx.subscriptionId) || "";
  const feedKey = normalizeFeedKey((ctx && ctx.feedUrl) || (ep && ep.feedUrl) || "");
  const cached = readCache(subId, feedKey, now);
  if (cached) return cached;

  const fetched = await fetchPair(subId, feedKey);
  if (fetched) {
    writeCache(fetched, fetched.intro, fetched.outro, now);
    return { intro: fetched.intro, outro: fetched.outro };
  }
  return { intro: 0, outro: 0 };
}

/**
 * Synchronous variant for the per-tick outro check.
 *
 * The tick runs every few seconds and must not await a network round trip on
 * every pass, so it reads memory/cache only. The first playback start primes
 * the cache through {@link resolveSkipSettings}.
 */
export function peekSkipSettings(ep, ctx) {
  const local = findLocalSub(ep, ctx, getData().subs || []);
  if (local) return pairOf(local);
  const subId = (ep && ep.subscriptionId) || (ctx && ctx.subscriptionId) || "";
  const feedKey = normalizeFeedKey((ctx && ctx.feedUrl) || (ep && ep.feedUrl) || "");
  return readCache(subId, feedKey, Date.now()) || { intro: 0, outro: 0 };
}
