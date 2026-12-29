/**
 * Xiaoyuzhou public page parser with rssgen.podwise.ai fallback.
 *
 * Primary source: public podcast / episode pages embed __NEXT_DATA__, which
 * provides ETag, shorter latency, and native fields (isPrivateMedia, eid).
 * Fallback source: for podcast-level fetches only, if the primary hits
 * 401/403/429/5xx, network/timeout error, or __NEXT_DATA__ parse failure
 * (including abnormal 0 episodes), fall back at most once to
 * https://rssgen.podwise.ai/rss/xyz/<pid> without rewriting sub.url/sub.id
 * or overwriting primary ETag/Last-Modified. Explicit 404 never falls back.
 */

import { fetchWithDeadline, isTimeoutError, withDeadline } from "./httpDeadline";
import {
  CHAPTERS_JSON_TIMEOUT_MS,
  enrichEpisodeChaptersFromUrls,
  extractShowNoteTimestamps,
  fetchRss,
  mergeEpisodeChapters,
  parseRssXml,
  sanitizeShowNoteHtml,
  type FetchRssOptions,
  type ParseRssResult,
  type RssChannel,
  type RssEpisode,
} from "./rss";

export const XIAOYUZHOU_PAGE_TIMEOUT_MS = 20_000;

export type XiaoyuzhouRef =
  | { kind: "podcast"; pid: string; canonicalUrl: string }
  | { kind: "episode"; eid: string };

const PODCAST_PATH = /^\/podcast\/([0-9a-f]{24})\/?$/i;
const EPISODE_PATH = /^\/episode\/([0-9a-f]{24})\/?$/i;
const EID_IN_URL = /\/episode\/([0-9a-f]{24})(?:[/?#]|$)/i;
const BARE_HEX_24 = /^([0-9a-f]{24})$/i;

export function xiaoyuzhouPodcastUrl(pid: string): string {
  return "https://www.xiaoyuzhoufm.com/podcast/" + pid.toLowerCase();
}

/** Unified episode GUID across primary and rssgen fallback. */
export function xiaoyuzhouEpisodeGuid(eid: string): string {
  return "https://www.xiaoyuzhoufm.com/episode/" + eid.toLowerCase();
}

export function xiaoyuzhouFallbackRssUrl(pid: string): string {
  return "https://rssgen.podwise.ai/rss/xyz/" + pid.toLowerCase();
}

export function extractXiaoyuzhouEid(raw: string | null | undefined): string | null {
  const text = String(raw || "").trim();
  if (!text) return null;
  const bare = BARE_HEX_24.exec(text);
  if (bare) return bare[1].toLowerCase();
  const inUrl = EID_IN_URL.exec(text);
  if (inUrl) return inUrl[1].toLowerCase();
  return null;
}

/** Only public podcast pages and episode pages. Other Xiaoyuzhou URLs stay "not RSS". */
export function classifyXiaoyuzhouUrl(raw: string): XiaoyuzhouRef | null {
  const text = String(raw || "").trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "xiaoyuzhoufm.com") return null;
  const podcast = PODCAST_PATH.exec(url.pathname);
  if (podcast) {
    const pid = podcast[1].toLowerCase();
    return { kind: "podcast", pid, canonicalUrl: xiaoyuzhouPodcastUrl(pid) };
  }
  const episode = EPISODE_PATH.exec(url.pathname);
  if (episode) return { kind: "episode", eid: episode[1].toLowerCase() };
  return null;
}

function readResponseHeader(res: Response, name: string): string | null {
  const headers = res && (res as { headers?: { get?: (k: string) => string | null } }).headers;
  if (!headers || typeof headers.get !== "function") return null;
  const v = headers.get(name);
  return typeof v === "string" && v.trim() ? v.trim() : null;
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

function picUrl(value: unknown): string | null {
  const rec = asRecord(value);
  if (!rec) return null;
  return textOf(rec.picUrl) || textOf(rec.middlePicUrl) || textOf(rec.smallPicUrl);
}

function audioOf(ep: Record<string, unknown>): { url: string; type: string; length?: number } | null {
  if (ep.isPrivateMedia === true) return null;
  const enclosure = asRecord(ep.enclosure);
  const media = asRecord(ep.media);
  const source = media ? asRecord(media.source) : null;
  const url = textOf(enclosure && enclosure.url) || textOf(source && source.url);
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const type = textOf(media && media.mimeType) || "audio/mp4";
  const length = media && typeof media.size === "number" && media.size > 0 ? media.size : undefined;
  return length ? { url, type, length } : { url, type };
}

function shownoteOf(ep: Record<string, unknown>): string | null {
  const raw = textOf(ep.shownotes) || textOf(ep.description);
  if (!raw) return null;
  const html = sanitizeShowNoteHtml(raw);
  if (html.length > 6000) return html.slice(0, 6000) + "…";
  return html;
}

function chaptersOf(ep: Record<string, unknown>) {
  // Extract from full (untruncated) shownotes & description so timestamps past 6000 chars survive.
  const shownotes = textOf(ep.shownotes);
  const description = textOf(ep.description);
  return mergeEpisodeChapters(
    shownotes ? extractShowNoteTimestamps(shownotes) : undefined,
    description && description !== shownotes ? extractShowNoteTimestamps(description) : undefined
  );
}

function mapEpisode(raw: unknown, fallbackCover: string | null): RssEpisode | null {
  const ep = asRecord(raw);
  if (!ep) return null;
  const eid = extractXiaoyuzhouEid(textOf(ep.eid));
  const audio = audioOf(ep);
  if (!eid || !audio) return null;
  const pubDate = textOf(ep.pubDate);
  const pubDateMs = pubDate ? Date.parse(pubDate) : NaN;
  const duration = typeof ep.duration === "number" && ep.duration > 0 ? Math.round(ep.duration) : null;
  const chapters = chaptersOf(ep);
  return {
    title: textOf(ep.title) || "未命名单集",
    guid: xiaoyuzhouEpisodeGuid(eid),
    pubDate,
    pubDateMs: Number.isFinite(pubDateMs) ? pubDateMs : null,
    durationSec: duration,
    coverUrl: picUrl(ep.image) || fallbackCover,
    enclosure: audio,
    description: shownoteOf(ep),
    ...(chapters && chapters.length ? { chapters } : {}),
  };
}

function pagePropsOf(data: unknown): Record<string, unknown> | null {
  const root = asRecord(data);
  const props = root ? asRecord(root.props) : null;
  return props ? asRecord(props.pageProps) : null;
}

export function parseXiaoyuzhouPodcastPage(html: string):
  | { ok: true; channel: RssChannel; pid: string }
  | { ok: false; reason: string } {
  const data = extractNextData(html);
  if (!data) return { ok: false, reason: "小宇宙页面结构变化，无法解析" };
  const props = pagePropsOf(data);
  const podcast = props ? asRecord(props.podcast) : null;
  const pid = podcast ? textOf(podcast.pid) : null;
  if (!podcast || !pid) return { ok: false, reason: "小宇宙页面结构变化，无法解析" };
  const cover = picUrl(podcast.image);
  const rawEps = Array.isArray(podcast.episodes) ? podcast.episodes : null;
  if (!rawEps) return { ok: false, reason: "小宇宙页面结构变化，无法解析" };
  const episodes: RssEpisode[] = [];
  let skipped = 0;
  for (const item of rawEps) {
    const mapped = mapEpisode(item, cover);
    if (!mapped) {
      skipped += 1;
      continue;
    }
    episodes.push(mapped);
  }
  if (!episodes.length) {
    if (rawEps.length > 0) {
      return { ok: false, reason: "小宇宙页面没有可播放的公开音频" };
    }
    return { ok: false, reason: "小宇宙页面解析出 0 集" };
  }
  return {
    ok: true,
    pid: pid.toLowerCase(),
    channel: {
      title: textOf(podcast.title) || "小宇宙节目",
      author: textOf(podcast.author),
      link: xiaoyuzhouPodcastUrl(pid),
      description: textOf(podcast.description) || textOf(podcast.brief),
      coverUrl: cover,
      episodes,
      skippedNonAudio: skipped,
      skippedNoEnclosure: skipped,
    },
  };
}

export function parseXiaoyuzhouEpisodePage(html: string):
  | { ok: true; pid: string; eid: string }
  | { ok: false; reason: string } {
  const data = extractNextData(html);
  if (!data) return { ok: false, reason: "小宇宙页面结构变化，无法解析" };
  const props = pagePropsOf(data);
  const episode = props ? asRecord(props.episode) : null;
  if (!episode) return { ok: false, reason: "小宇宙页面结构变化，无法解析" };
  const podcast = asRecord(episode.podcast);
  const pid = textOf(episode.pid) || (podcast ? textOf(podcast.pid) : null);
  const eid = textOf(episode.eid);
  if (!pid) return { ok: false, reason: "小宇宙页面结构变化，无法解析所属节目" };
  return { ok: true, pid: pid.toLowerCase(), eid: (eid || "").toLowerCase() };
}

type FetchPageResult =
  | { ok: true; notModified: true; etag: string | null; lastModified: string | null }
  | { ok: true; notModified: false; html: string; etag: string | null; lastModified: string | null }
  | { ok: false; reason: string; shouldFallback: boolean };

function isFallbackStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 429 || (status >= 500 && status <= 599);
}

async function fetchPage(
  url: string,
  fetchImpl: typeof fetch,
  options: FetchRssOptions,
  allowConditional: boolean
): Promise<FetchPageResult> {
  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : XIAOYUZHOU_PAGE_TIMEOUT_MS;
  const headers: Record<string, string> = {
    Accept: "text/html,application/xhtml+xml",
    "User-Agent": "SongloftPodcastPlugin/1.0",
  };
  const reqEtag =
    allowConditional && typeof options.etag === "string" && options.etag.trim()
      ? options.etag.trim()
      : "";
  if (reqEtag) headers["If-None-Match"] = reqEtag;
  const reqLastMod =
    allowConditional && typeof options.lastModified === "string" && options.lastModified.trim()
      ? options.lastModified.trim()
      : "";
  if (reqLastMod) headers["If-Modified-Since"] = reqLastMod;

  try {
    const res = await fetchWithDeadline(
      url,
      { method: "GET", headers },
      { timeoutMs, fetchImpl, delay: options.delay }
    );
    const resEtag = readResponseHeader(res, "etag");
    const resLastMod = readResponseHeader(res, "last-modified");
    if (res.status === 304) {
      return {
        ok: true,
        notModified: true,
        etag: resEtag || reqEtag || null,
        lastModified: resLastMod || reqLastMod || null,
      };
    }
    if (res.status === 401) {
      return { ok: false, reason: "HTTP 401：小宇宙页面拒绝访问，未使用登录态", shouldFallback: true };
    }
    if (res.status === 403) {
      return { ok: false, reason: "HTTP 403：小宇宙页面拒绝访问", shouldFallback: true };
    }
    if (!res.ok) {
      return {
        ok: false,
        reason: "HTTP " + res.status + "：无法打开小宇宙页面",
        shouldFallback: isFallbackStatus(res.status),
      };
    }
    let html: string;
    try {
      html = await withDeadline(Promise.resolve(res.text()), {
        timeoutMs,
        delay: options.delay,
        issued: true,
      });
    } catch (e) {
      if (isTimeoutError(e)) return { ok: false, reason: "拉取超时，请稍后再试", shouldFallback: true };
      return { ok: false, reason: "读取小宇宙页面失败，请稍后再试", shouldFallback: true };
    }
    return { ok: true, notModified: false, html, etag: resEtag, lastModified: resLastMod };
  } catch (e) {
    if (isTimeoutError(e)) return { ok: false, reason: "拉取超时，请稍后再试", shouldFallback: true };
    return { ok: false, reason: "网络异常，请检查连接后重试", shouldFallback: true };
  }
}

/** Extract <link> EIDs indexed by enclosure URL from raw RSS XML for fallback items lacking EID in <guid>. */
function extractFallbackLinkEids(xml: string): Map<string, string> {
  const byEnc = new Map<string, string>();
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null) {
    const block = m[1];
    const linkMatch = /<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(block);
    const encMatch = /<enclosure\b[^>]*\burl\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(block);
    const encUrl = encMatch ? (encMatch[1] || encMatch[2] || "").trim() : "";
    const linkText = linkMatch ? linkMatch[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1").trim() : "";
    const eid = extractXiaoyuzhouEid(linkText);
    if (encUrl && eid && !byEnc.has(encUrl)) {
      byEnc.set(encUrl, eid);
    }
  }
  return byEnc;
}

function normalizeFallbackEpisodes(xml: string, episodes: RssEpisode[]): RssEpisode[] {
  const linkEids = extractFallbackLinkEids(xml);
  return episodes.map((ep) => {
    const eid = extractXiaoyuzhouEid(ep.guid) || linkEids.get(ep.enclosure.url) || null;
    if (!eid) return ep;
    return { ...ep, guid: xiaoyuzhouEpisodeGuid(eid) };
  });
}

async function fetchXiaoyuzhouFallback(
  pid: string,
  fetchImpl: typeof fetch,
  options: FetchRssOptions
): Promise<ParseRssResult> {
  const fallbackUrl = xiaoyuzhouFallbackRssUrl(pid);
  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : XIAOYUZHOU_PAGE_TIMEOUT_MS;
  try {
    const res = await fetchWithDeadline(
      fallbackUrl,
      {
        method: "GET",
        headers: {
          Accept: "application/rss+xml, application/xml, text/xml, */*",
          "User-Agent": "SongloftPodcastPlugin/1.0",
        },
      },
      { timeoutMs, fetchImpl, delay: options.delay }
    );
    if (!res.ok) {
      return { ok: false, reason: "HTTP " + res.status + "：备源无法拉取" };
    }
    let xml: string;
    try {
      xml = await withDeadline(Promise.resolve(res.text()), {
        timeoutMs,
        delay: options.delay,
        issued: true,
      });
    } catch (e) {
      if (isTimeoutError(e)) return { ok: false, reason: "备源拉取超时" };
      return { ok: false, reason: "备源读取失败" };
    }
    const parsed = parseRssXml(xml);
    if (!parsed.ok) return parsed;
    if (parsed.notModified || !parsed.channel) return { ok: false, reason: "备源无正文" };
    if (!parsed.channel.episodes.length) return { ok: false, reason: "备源解析出 0 集" };
    let episodes = normalizeFallbackEpisodes(xml, parsed.channel.episodes);
    if (options.enrichChapters !== false && episodes.length) {
      episodes = await enrichEpisodeChaptersFromUrls(episodes, {
        fetchImpl,
        delay: options.delay,
        timeoutMs: Math.min(timeoutMs, CHAPTERS_JSON_TIMEOUT_MS),
      });
    }
    // Never write back fallback ETag/Last-Modified so primary validators stay intact.
    return {
      ok: true,
      notModified: false,
      channel: {
        ...parsed.channel,
        link: xiaoyuzhouPodcastUrl(pid),
        episodes,
      },
      etag: null,
      lastModified: null,
    };
  } catch (e) {
    if (isTimeoutError(e)) return { ok: false, reason: "备源拉取超时" };
    return { ok: false, reason: "备源网络异常" };
  }
}

export async function resolveXiaoyuzhouSubscriptionUrl(
  raw: string,
  fetchImpl: typeof fetch = fetch,
  options: FetchRssOptions = {}
): Promise<
  | { ok: true; url: string }
  | { ok: false; reason: string }
  | { ok: true; url: string; passthrough: true }
> {
  const ref = classifyXiaoyuzhouUrl(raw);
  if (!ref) return { ok: true, url: raw, passthrough: true };
  if (ref.kind === "podcast") return { ok: true, url: ref.canonicalUrl };
  // Single episode URL: extract pid directly from episode page (no rssgen fallback).
  const page = await fetchPage(
    "https://www.xiaoyuzhoufm.com/episode/" + ref.eid,
    fetchImpl,
    options,
    false
  );
  if (!page.ok) return { ok: false, reason: page.reason };
  if (page.notModified) return { ok: false, reason: "小宇宙单集页无正文" };
  const parsed = parseXiaoyuzhouEpisodePage(page.html);
  if (!parsed.ok) return parsed;
  return { ok: true, url: xiaoyuzhouPodcastUrl(parsed.pid) };
}

export async function fetchXiaoyuzhou(
  url: string,
  fetchImpl: typeof fetch = fetch,
  options: FetchRssOptions = {}
): Promise<ParseRssResult> {
  const ref = classifyXiaoyuzhouUrl(url);
  if (!ref) return { ok: false, reason: "不是小宇宙节目页或单集页" };
  let pid: string;
  let podcastUrl: string;
  if (ref.kind === "episode") {
    const resolved = await resolveXiaoyuzhouSubscriptionUrl(url, fetchImpl, options);
    if (!resolved.ok) return resolved;
    const resolvedRef = classifyXiaoyuzhouUrl(resolved.url);
    if (!resolvedRef || resolvedRef.kind !== "podcast") {
      return { ok: false, reason: "小宇宙页面结构变化，无法解析所属节目" };
    }
    pid = resolvedRef.pid;
    podcastUrl = resolvedRef.canonicalUrl;
  } else {
    pid = ref.pid;
    podcastUrl = ref.canonicalUrl;
  }

  const page = await fetchPage(podcastUrl, fetchImpl, options, true);
  if (page.ok) {
    if (page.notModified) {
      return {
        ok: true,
        notModified: true,
        etag: page.etag,
        lastModified: page.lastModified,
      };
    }
    const parsed = parseXiaoyuzhouPodcastPage(page.html);
    if (parsed.ok) {
      return {
        ok: true,
        notModified: false,
        channel: parsed.channel,
        etag: page.etag,
        lastModified: page.lastModified,
      };
    }
    const fallback = await fetchXiaoyuzhouFallback(pid, fetchImpl, options);
    if (fallback.ok) return fallback;
    return { ok: false, reason: parsed.reason };
  }

  if (page.shouldFallback) {
    const fallback = await fetchXiaoyuzhouFallback(pid, fetchImpl, options);
    if (fallback.ok) return fallback;
  }
  return { ok: false, reason: page.reason };
}

/** Dispatch by source: Xiaoyuzhou public pages, otherwise the existing RSS fetch. */
export async function fetchSubscriptionSource(
  url: string,
  fetchImpl: typeof fetch = fetch,
  options: FetchRssOptions = {}
): Promise<ParseRssResult> {
  if (classifyXiaoyuzhouUrl(url)) return fetchXiaoyuzhou(url, fetchImpl, options);
  return fetchRss(url, fetchImpl, options);
}

const episodeChannelUrlCache = new Map<string, string>();

/**
 * Address shown/copied as the subscription source.
 * A Xiaoyuzhou episode page is not the channel feed: map it to the podcast page.
 * Other URLs are returned unchanged. Does not rewrite stored sub.url / sub.id.
 */
export async function subscriptionSourceUrl(
  url: string,
  fetchImpl: typeof fetch = fetch,
  options: FetchRssOptions = {}
): Promise<string> {
  const ref = classifyXiaoyuzhouUrl(url);
  if (!ref || ref.kind !== "episode") return url;
  const cached = episodeChannelUrlCache.get(ref.eid);
  if (cached) return cached;
  const resolved = await resolveXiaoyuzhouSubscriptionUrl(url, fetchImpl, options);
  if (!resolved.ok || "passthrough" in resolved) return url;
  const channel = normalizeDisplayUrl(resolved.url);
  episodeChannelUrlCache.set(ref.eid, channel);
  return channel;
}

function normalizeDisplayUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    if (u.protocol === "http:") u.protocol = "https:";
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) {
      u.pathname = u.pathname.replace(/\/+$/, "");
    }
    return u.toString();
  } catch {
    return url;
  }
}
