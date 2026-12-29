/**
 * Xiaoyuzhou public episode page hot-comments loader.
 *
 * Strictly decoupled from subscription, refresh, and playback:
 * - Only runs on demand when an episode carries a verified 24-hex Xiaoyuzhou EID.
 * - Reads first-screen comments from #__NEXT_DATA__ on the public episode page
 *   (https://www.xiaoyuzhoufm.com/episode/<eid>), with no login state and no
 *   separate private comment API.
 * - Distinguishes ok / empty / unavailable / unsupported, caches briefly in
 *   memory with in-flight deduplication, and suppresses retries on 401/403.
 */

import { fetchWithDeadline, isTimeoutError, withDeadline } from "./httpDeadline";
import { classifyXiaoyuzhouUrl, xiaoyuzhouEpisodeGuid } from "./xiaoyuzhou";

export const XIAOYUZHOU_COMMENTS_TIMEOUT_MS = 12_000;
export const XIAOYUZHOU_COMMENTS_CACHE_TTL_MS = 5 * 60_000;
export const XIAOYUZHOU_COMMENTS_ERROR_TTL_MS = 60_000;
export const XIAOYUZHOU_COMMENTS_BLOCKED_TTL_MS = 15 * 60_000;
export const XIAOYUZHOU_COMMENTS_GLOBAL_COOLDOWN_MS = 2 * 60_000;
export const XIAOYUZHOU_COMMENTS_MAX_CONCURRENCY = 2;
const MAX_CACHE_ENTRIES = 200;

const BARE_HEX_24 = /^([0-9a-f]{24})$/i;

export type XiaoyuzhouComment = {
  id: string;
  author: string;
  text: string;
  likeCount: number;
  createdAt: string | null;
  createdAtMs: number | null;
  pinned: boolean;
  ipLoc: string | null;
};

export type XiaoyuzhouCommentsStatus = "ok" | "empty" | "unavailable" | "unsupported";

export type XiaoyuzhouCommentsResult =
  | {
      ok: true;
      status: "ok";
      eid: string;
      episodeUrl: string;
      partial: true;
      totalCommentCount: number | null;
      comments: XiaoyuzhouComment[];
      cached: boolean;
    }
  | {
      ok: true;
      status: "empty";
      eid: string;
      episodeUrl: string;
      partial: true;
      totalCommentCount: number | null;
      comments: [];
      cached: boolean;
    }
  | {
      ok: true;
      status: "unavailable";
      eid: string;
      episodeUrl: string;
      reason: string;
      httpStatus?: number;
      retryBlocked?: boolean;
      comments: [];
      cached: boolean;
    }
  | {
      ok: true;
      status: "unsupported";
      eid: null;
      episodeUrl: null;
      reason: string;
      comments: [];
      cached: false;
    };

export type XiaoyuzhouEpisodeIdentityInput = {
  feedUrl?: string | null;
  guid?: string | null;
  link?: string | null;
};

export type FetchXiaoyuzhouCommentsDeps = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  delay?: (ms: number) => Promise<void>;
  now?: () => number;
  bypassCache?: boolean;
};

type CacheEntry = {
  expiresAt: number;
  result: Exclude<XiaoyuzhouCommentsResult, { status: "unsupported" }>;
};

const commentsCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<Exclude<XiaoyuzhouCommentsResult, { status: "unsupported" }>>>();
let globalCooldownUntil = 0;
let globalCooldownHttpStatus: number | undefined;
let activeNetworkRequests = 0;
const concurrencyWaitQueue: Array<() => void> = [];

export function clearXiaoyuzhouCommentsCache(): void {
  commentsCache.clear();
  inFlightRequests.clear();
  globalCooldownUntil = 0;
  globalCooldownHttpStatus = undefined;
}

function isRateLimitOrBlockedStatus(status: number | undefined): boolean {
  return status === 401 || status === 403 || status === 429;
}

function isCooldownResult(
  result: Exclude<XiaoyuzhouCommentsResult, { status: "unsupported" }>
): result is Extract<XiaoyuzhouCommentsResult, { status: "unavailable" }> {
  return (
    result.status === "unavailable" &&
    (result.retryBlocked === true || isRateLimitOrBlockedStatus(result.httpStatus))
  );
}

function buildGlobalCooldownResult(eid: string): Extract<XiaoyuzhouCommentsResult, { status: "unavailable" }> {
  const episodeUrl = xiaoyuzhouEpisodeGuid(eid);
  const status = globalCooldownHttpStatus;
  const reason =
    status === 401
      ? "HTTP 401：公开页面需要验证，冷却期内已降级为外链"
      : status === 429
        ? "HTTP 429：请求过于频繁，冷却期内已降级为外链"
        : "HTTP 403：公开页面限制访问，冷却期内已降级为外链";
  return {
    ok: true,
    status: "unavailable",
    eid,
    episodeUrl,
    reason,
    ...(status != null ? { httpStatus: status } : {}),
    retryBlocked: true,
    comments: [],
    cached: true,
  };
}

function waitForConcurrencySlot(): Promise<void> {
  return new Promise<void>((resolve) => {
    concurrencyWaitQueue.push(resolve);
  });
}

function releaseConcurrencySlot(): void {
  if (concurrencyWaitQueue.length > 0) {
    // Hand the occupied slot directly to the oldest waiter.
    const next = concurrencyWaitQueue.shift()!;
    next();
    return;
  }
  activeNetworkRequests -= 1;
}

/**
 * Extract a verified 24-hex Xiaoyuzhou episode EID.
 *
 * Never guesses from plain RSS GUIDs or titles:
 * - Accepts a canonical Xiaoyuzhou episode URL in `guid` or `link`.
 * - Accepts a bare 24-hex `guid` only when `feedUrl` itself is a verified
 *   Xiaoyuzhou podcast page URL (legacy compatibility).
 */
export function resolveVerifiedXiaoyuzhouEpisodeEid(
  input: XiaoyuzhouEpisodeIdentityInput | null | undefined
): string | null {
  if (!input || typeof input !== "object") return null;
  const fromGuid = classifyXiaoyuzhouUrl(String(input.guid || ""));
  if (fromGuid && fromGuid.kind === "episode") return fromGuid.eid;

  const fromLink = classifyXiaoyuzhouUrl(String(input.link || ""));
  if (fromLink && fromLink.kind === "episode") return fromLink.eid;

  const fromFeed = classifyXiaoyuzhouUrl(String(input.feedUrl || ""));
  if (fromFeed && fromFeed.kind === "podcast") {
    const bare = BARE_HEX_24.exec(String(input.guid || "").trim());
    if (bare) return bare[1].toLowerCase();
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t || null;
}

function nonNegInt(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

function extractNextData(html: string): unknown | null {
  const m = /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

export function parseXiaoyuzhouEpisodeCommentsHtml(
  html: string,
  eid: string
): Exclude<XiaoyuzhouCommentsResult, { status: "unsupported" }> {
  const normalizedEid = eid.toLowerCase();
  const episodeUrl = xiaoyuzhouEpisodeGuid(normalizedEid);

  const nextData = extractNextData(html);
  const root = asRecord(nextData);
  const props = asRecord(root?.props);
  const pageProps = asRecord(props?.pageProps);
  if (!pageProps) {
    return {
      ok: true,
      status: "unavailable",
      eid: normalizedEid,
      episodeUrl,
      reason: "小宇宙页面结构变化，无法解析热评",
      comments: [],
      cached: false,
    };
  }

  const statusCode = typeof pageProps.statusCode === "number" ? pageProps.statusCode : null;
  if (statusCode != null && statusCode >= 400) {
    return {
      ok: true,
      status: "unavailable",
      eid: normalizedEid,
      episodeUrl,
      reason: statusCode === 404 ? "单集页面不存在或已下架" : `页面返回状态 ${statusCode}`,
      httpStatus: statusCode,
      comments: [],
      cached: false,
    };
  }

  const episode = asRecord(pageProps.episode);
  if (!episode) {
    return {
      ok: true,
      status: "unavailable",
      eid: normalizedEid,
      episodeUrl,
      reason: "小宇宙页面结构变化，缺少单集信息",
      comments: [],
      cached: false,
    };
  }

  const rawComments = Array.isArray(pageProps.comments)
    ? pageProps.comments
    : Array.isArray(episode.comments)
      ? episode.comments
      : null;

  if (!rawComments) {
    return {
      ok: true,
      status: "unavailable",
      eid: normalizedEid,
      episodeUrl,
      reason: "小宇宙页面结构变化，未找到评论数据",
      comments: [],
      cached: false,
    };
  }

  const totalCommentCount = nonNegInt(episode.commentCount);
  const comments: XiaoyuzhouComment[] = [];

  for (let i = 0; i < rawComments.length; i += 1) {
    const rec = asRecord(rawComments[i]);
    if (!rec) continue;
    const status = textOf(rec.status);
    if (status && status.toUpperCase() !== "NORMAL") continue;
    const text = typeof rec.text === "string" ? rec.text.trim() : "";
    if (!text) continue;

    const authorRec = asRecord(rec.author);
    const author = textOf(authorRec?.nickname) || "小宇宙听友";
    const id = textOf(rec.id) || `${normalizedEid}:${i}`;
    const likeCount = nonNegInt(rec.likeCount) ?? 0;
    const createdAt = textOf(rec.createdAt);
    const parsedMs = createdAt ? Date.parse(createdAt) : NaN;
    const createdAtMs = Number.isFinite(parsedMs) ? parsedMs : null;
    const pinned = rec.pinned === true;
    const ipLoc = textOf(rec.ipLoc) || textOf(authorRec?.ipLoc) || null;

    comments.push({
      id,
      author,
      text,
      likeCount,
      createdAt,
      createdAtMs,
      pinned,
      ipLoc,
    });
  }

  if (comments.length === 0) {
    return {
      ok: true,
      status: "empty",
      eid: normalizedEid,
      episodeUrl,
      partial: true,
      totalCommentCount,
      comments: [],
      cached: false,
    };
  }

  return {
    ok: true,
    status: "ok",
    eid: normalizedEid,
    episodeUrl,
    partial: true,
    totalCommentCount,
    comments,
    cached: false,
  };
}

function cacheTtlFor(result: Exclude<XiaoyuzhouCommentsResult, { status: "unsupported" }>): number {
  if (result.status === "ok" || result.status === "empty") {
    return XIAOYUZHOU_COMMENTS_CACHE_TTL_MS;
  }
  if (isCooldownResult(result)) {
    return XIAOYUZHOU_COMMENTS_BLOCKED_TTL_MS;
  }
  return XIAOYUZHOU_COMMENTS_ERROR_TTL_MS;
}

function writeCache(
  eid: string,
  result: Exclude<XiaoyuzhouCommentsResult, { status: "unsupported" }>,
  nowMs: number
): void {
  if (commentsCache.size >= MAX_CACHE_ENTRIES && !commentsCache.has(eid)) {
    const oldest = commentsCache.keys().next().value;
    if (oldest) commentsCache.delete(oldest);
  }
  commentsCache.set(eid, {
    expiresAt: nowMs + cacheTtlFor(result),
    result,
  });
}

async function loadFromNetwork(
  eid: string,
  deps: FetchXiaoyuzhouCommentsDeps
): Promise<Exclude<XiaoyuzhouCommentsResult, { status: "unsupported" }>> {
  const episodeUrl = xiaoyuzhouEpisodeGuid(eid);
  const fetchImpl = deps.fetchImpl || fetch;
  const timeoutMs =
    typeof deps.timeoutMs === "number" && deps.timeoutMs > 0
      ? deps.timeoutMs
      : XIAOYUZHOU_COMMENTS_TIMEOUT_MS;

  try {
    const res = await fetchWithDeadline(
      episodeUrl,
      {
        method: "GET",
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "User-Agent": "SongloftPodcastPlugin/1.0",
        },
      },
      { timeoutMs, fetchImpl, delay: deps.delay }
    );

    if (res.status === 401 || res.status === 403 || res.status === 429) {
      return {
        ok: true,
        status: "unavailable",
        eid,
        episodeUrl,
        reason:
          res.status === 401
            ? "HTTP 401：公开页面需要验证，已降级为外链"
            : res.status === 429
              ? "HTTP 429：请求过于频繁，已降级为外链"
              : "HTTP 403：公开页面限制访问，已降级为外链",
        httpStatus: res.status,
        retryBlocked: true,
        comments: [],
        cached: false,
      };
    }

    if (!res.ok) {
      return {
        ok: true,
        status: "unavailable",
        eid,
        episodeUrl,
        reason:
          res.status === 404
            ? "HTTP 404：未找到该小宇宙单集页面"
            : `HTTP ${res.status}：无法读取小宇宙单集页面`,
        httpStatus: res.status,
        comments: [],
        cached: false,
      };
    }

    let html: string;
    try {
      html = await withDeadline(Promise.resolve(res.text()), {
        timeoutMs,
        delay: deps.delay,
        issued: true,
      });
    } catch (e) {
      return {
        ok: true,
        status: "unavailable",
        eid,
        episodeUrl,
        reason: isTimeoutError(e) ? "读取超时，请稍后再试" : "读取小宇宙页面失败",
        comments: [],
        cached: false,
      };
    }

    return parseXiaoyuzhouEpisodeCommentsHtml(html, eid);
  } catch (e) {
    return {
      ok: true,
      status: "unavailable",
      eid,
      episodeUrl,
      reason: isTimeoutError(e) ? "加载超时，请稍后再试" : "网络异常，暂时无法加载热评",
      comments: [],
      cached: false,
    };
  }
}

export async function fetchXiaoyuzhouEpisodeComments(
  input: XiaoyuzhouEpisodeIdentityInput,
  deps: FetchXiaoyuzhouCommentsDeps = {}
): Promise<XiaoyuzhouCommentsResult> {
  const eid = resolveVerifiedXiaoyuzhouEpisodeEid(input);
  if (!eid) {
    return {
      ok: true,
      status: "unsupported",
      eid: null,
      episodeUrl: null,
      reason: "非小宇宙单集，未接入评论",
      comments: [],
      cached: false,
    };
  }

  const nowFn = deps.now || Date.now;
  const nowMs = nowFn();

  const hit = commentsCache.get(eid);
  if (hit && hit.expiresAt <= nowMs) {
    commentsCache.delete(eid);
  } else if (hit) {
    // Cooldown windows (401/403/429) must be obeyed even when bypassCache is true.
    if (isCooldownResult(hit.result) || !deps.bypassCache) {
      return { ...hit.result, cached: true };
    }
  }

  if (globalCooldownUntil > nowMs) {
    return buildGlobalCooldownResult(eid);
  }

  const existing = inFlightRequests.get(eid);
  if (existing) {
    const res = await existing;
    return { ...res, cached: false };
  }

  const acquiredImmediately =
    activeNetworkRequests < XIAOYUZHOU_COMMENTS_MAX_CONCURRENCY && concurrencyWaitQueue.length === 0;
  if (acquiredImmediately) activeNetworkRequests += 1;

  const task = (async () => {
    if (!acquiredImmediately) {
      await waitForConcurrencySlot();
    }
    try {
      if (!acquiredImmediately) {
        const slotNow = nowFn();
        if (globalCooldownUntil > slotNow) {
          return buildGlobalCooldownResult(eid);
        }
      }
      const result = await loadFromNetwork(eid, deps);
      const doneMs = nowFn();
      if (isCooldownResult(result)) {
        globalCooldownUntil = Math.max(
          globalCooldownUntil,
          doneMs + XIAOYUZHOU_COMMENTS_GLOBAL_COOLDOWN_MS
        );
        globalCooldownHttpStatus = result.httpStatus;
      }
      writeCache(eid, result, doneMs);
      return result;
    } finally {
      releaseConcurrencySlot();
    }
  })().finally(() => {
    inFlightRequests.delete(eid);
  });

  inFlightRequests.set(eid, task);
  return task;
}
