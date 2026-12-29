/**
 * Apple Podcasts public search (iTunes Search API).
 *
 * Browser CORS is unreliable inside the host WebView, so the UI only calls this
 * plugin route; the backend fetches Apple. No key is involved. Keep the public
 * endpoint comfortable: short-lived result cache + a hard ~20/min budget.
 */

import { fetchWithDeadline, isTimeoutError, withDeadline } from "./httpDeadline";
import { normalizeFeedUrl } from "./hash";

const SEARCH_URL = "https://itunes.apple.com/search";
const USER_AGENT =
  "SongloftPodcastPlugin/1.0 (+https://github.com/viazure/songloft-plugin-podcast)";
const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = 20;
const MAX_RESULTS = 20;
const MAX_CACHE_ENTRIES = 40;

export type PodcastSearchResult = {
  title: string;
  author: string;
  coverUrl: string | null;
  feedUrl: string;
};

type CacheEntry = { at: number; results: PodcastSearchResult[] };

const cache = new Map<string, CacheEntry>();
const requestTimes: number[] = [];

function normalizeTerm(raw: unknown): string {
  return String(raw == null ? "" : raw)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function cacheKey(term: string): string {
  return term.toLowerCase();
}

function pruneCache(now: number): void {
  for (const [key, entry] of cache) {
    if (now - entry.at > CACHE_TTL_MS) cache.delete(key);
  }
  while (cache.size > MAX_CACHE_ENTRIES) {
    const first = cache.keys().next().value;
    if (first == null) break;
    cache.delete(first);
  }
}

function takeRateSlot(now: number): boolean {
  while (requestTimes.length && now - requestTimes[0] > RATE_WINDOW_MS) requestTimes.shift();
  if (requestTimes.length >= RATE_MAX) return false;
  requestTimes.push(now);
  return true;
}

/** iTunes artwork URLs encode a square size; ask for a card-friendly 600px copy. */
function enlargeArtwork(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const url = raw.trim();
  return url.replace(/\/\d+x\d+bb\./i, "/600x600bb.");
}

function normalizeResults(payload: unknown): PodcastSearchResult[] {
  const rows =
    payload && typeof payload === "object" && Array.isArray((payload as { results?: unknown }).results)
      ? ((payload as { results: unknown[] }).results)
      : [];
  const seen = new Set<string>();
  const out: PodcastSearchResult[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const feedUrlRaw = typeof o.feedUrl === "string" ? o.feedUrl.trim() : "";
    if (!feedUrlRaw) continue;
    const feedUrl = normalizeFeedUrl(feedUrlRaw) || feedUrlRaw;
    const key = feedUrl.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const title =
      typeof o.collectionName === "string" && o.collectionName.trim()
        ? o.collectionName.trim()
        : typeof o.trackName === "string" && o.trackName.trim()
          ? o.trackName.trim()
          : feedUrl;
    const author =
      typeof o.artistName === "string" && o.artistName.trim() ? o.artistName.trim() : "";
    out.push({
      title,
      author,
      coverUrl: enlargeArtwork(o.artworkUrl600 ?? o.artworkUrl100),
      feedUrl,
    });
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

export type PodcastSearchOutcome =
  | { ok: true; results: PodcastSearchResult[]; cached?: boolean }
  | { ok: false; error: string; rateLimited?: boolean };

/**
 * Search Apple Podcasts. `fetchImpl` is injectable for tests.
 */
export async function searchApplePodcasts(
  rawTerm: unknown,
  deps: { fetchImpl?: typeof fetch; now?: () => number } = {}
): Promise<PodcastSearchOutcome> {
  const term = normalizeTerm(rawTerm);
  if (!term) return { ok: true, results: [] };
  const now = (deps.now || Date.now)();
  const key = cacheKey(term);
  const hit = cache.get(key);
  if (hit && now - hit.at <= CACHE_TTL_MS) {
    return { ok: true, results: hit.results, cached: true };
  }
  pruneCache(now);
  if (!takeRateSlot(now)) {
    return { ok: false, error: "搜索太频繁，请稍后再试", rateLimited: true };
  }

  const url =
    SEARCH_URL +
    "?media=podcast&country=cn&limit=" +
    String(MAX_RESULTS) +
    "&term=" +
    encodeURIComponent(term);
  try {
    const res = await fetchWithDeadline(
      url,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": USER_AGENT,
        },
      },
      { timeoutMs: REQUEST_TIMEOUT_MS, fetchImpl: deps.fetchImpl }
    );
    if (!res || !res.ok) {
      return { ok: false, error: "搜索失败，请稍后重试" };
    }
    const text = await withDeadline(Promise.resolve(res.text()), {
      timeoutMs: REQUEST_TIMEOUT_MS,
    });
    const payload = JSON.parse(text);
    const results = normalizeResults(payload);
    cache.set(key, { at: (deps.now || Date.now)(), results });
    pruneCache((deps.now || Date.now)());
    return { ok: true, results };
  } catch (e) {
    if (isTimeoutError(e)) return { ok: false, error: "搜索失败，请稍后重试" };
    return { ok: false, error: "搜索失败，请稍后重试" };
  }
}

/** Test helper. */
export function __resetPodcastSearchForTests(): void {
  cache.clear();
  requestTimes.length = 0;
}
