/**
 * Minimal RSS 2.0 / Atom-ish podcast feed parser (no DOM).
 * Focus: channel title/author/image + items with audio enclosure.
 */

import { fetchWithDeadline, isTimeoutError, withDeadline } from "./httpDeadline";


export interface RssEnclosure {
  url: string;
  type: string;
  length?: number;
}

export type RssChapter = {
  startSec: number;
  title: string;
};

export interface RssEpisode {
  title: string;
  guid: string | null;
  pubDate: string | null;
  pubDateMs: number | null;
  durationSec: number | null;
  coverUrl: string | null;
  enclosure: RssEnclosure;
  description: string | null;
  /** Inline chapters from Podlove / shownote timestamps (and remote JSON after enrich). */
  chapters?: RssChapter[];
  /** Podcasting 2.0 `<podcast:chapters url>` — fetched during enrich, not parse. */
  chaptersUrl?: string;
}

export interface RssChannel {
  title: string;
  author: string | null;
  link: string | null;
  description: string | null;
  coverUrl: string | null;
  episodes: RssEpisode[];
  /** Count of items skipped for non-audio / missing enclosure. */
  skippedNonAudio: number;
  /** Count of items with no usable enclosure at all. */
  skippedNoEnclosure: number;
}

export interface ParseRssOk {
  ok: true;
  notModified?: false;
  channel: RssChannel;
  etag?: string | null;
  lastModified?: string | null;
}

export interface ParseRssNotModified {
  ok: true;
  notModified: true;
  etag: string | null;
  lastModified: string | null;
}

export interface ParseRssFail {
  ok: false;
  reason: string;
}

export type ParseRssResult = ParseRssOk | ParseRssNotModified | ParseRssFail;

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function stripTags(s: string): string {
  // Unwrap CDATA before removing markup; decode escaped entities only afterwards.
  const unwrapped = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1");
  return decodeEntities(unwrapped.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** First matching tag body (non-greedy). */
function tagBody(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i");
  const m = xml.match(re);
  return m ? m[1] : null;
}

function tagAttr(tagOpen: string, attr: string): string | null {
  const re = new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const m = tagOpen.match(re);
  return m ? (m[1] ?? m[2] ?? null) : null;
}

function firstTagOpen(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}\\b[^>]*>`, "i");
  const m = xml.match(re);
  return m ? m[0] : null;
}

function textField(block: string, names: string[]): string | null {
  for (const name of names) {
    const body = tagBody(block, name);
    if (body != null) {
      const t = stripTags(body);
      if (t) return t;
    }
  }
  return null;
}

const SHOW_NOTE_ALLOWED = new Set([
  "p",
  "br",
  "a",
  "img",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "code",
  "pre",
  "hr",
  "span",
  "div",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
]);

const SHOW_NOTE_VOID = new Set(["br", "hr", "img"]);
const SHOW_NOTE_DROPPED_WITH_CONTENT = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "template",
  "svg",
  "math",
];

/** Only absolute http(s) urls may appear in `href` / `src`. */
export function isSafeShowNoteUrl(value: string | null | undefined): boolean {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:/i.test(raw)) return false;
  if (!/^https?:\/\/[^\s]+/i.test(raw)) return false;
  if (/[\u0000-\u001f\u007f"'<>`\\]/.test(raw)) return false;
  return true;
}

function escapeShowNoteText(value: string): string {
  return String(value).replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeShowNoteAttr(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function readShowNoteAttr(attrs: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "gi");
  let out = "";
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrs)) !== null) {
    out = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] || "";
  }
  return out;
}

/**
 * Keep a small allowlist so ShowNote can render images/links safely.
 *
 * Text is escaped and every attribute except `img[src|alt]` / `a[href]` is
 * dropped, so stored ShowNote can never contain script, event handlers or
 * `javascript:` urls even if a feed tries.
 */
export function sanitizeShowNoteHtml(raw: string): string {
  let html = String(raw || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1");
  html = html.replace(/<!--[\s\S]*?-->/g, "");
  for (const tag of SHOW_NOTE_DROPPED_WITH_CONTENT) {
    html = html.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\s*>`, "gi"), "");
    html = html.replace(new RegExp(`</?${tag}\\b[^>]*>`, "gi"), "");
  }

  const parts: Array<{ text?: string; closing?: boolean; name?: string; attrs?: string }> = [];
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+(?:[^<>"']|"[^"]*"|'[^']*')*)?)(\/?)>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html)) !== null) {
    if (m.index > last) parts.push({ text: html.slice(last, m.index) });
    parts.push({ closing: m[1] === "/", name: m[2].toLowerCase(), attrs: m[3] || "" });
    last = m.index + m[0].length;
  }
  if (last < html.length) parts.push({ text: html.slice(last) });

  const out: string[] = [];
  // Tracks the tag actually emitted for each open element so a degraded
  // `<a>` → `<span>` also closes as `</span>`.
  const stack: string[] = [];

  for (const part of parts) {
    if (part.text !== undefined) {
      out.push(escapeShowNoteText(part.text));
      continue;
    }
    const name = part.name as string;
    if (!SHOW_NOTE_ALLOWED.has(name)) continue;

    if (part.closing) {
      if (SHOW_NOTE_VOID.has(name)) continue;
      // Close the innermost element of this type, if we opened one.
      const at = stack.lastIndexOf(name);
      if (at < 0) continue;
      const emitted = stack.splice(at, 1)[0];
      out.push(`</${emitted}>`);
      continue;
    }

    if (name === "br" || name === "hr") {
      out.push(`<${name} />`);
      continue;
    }

    if (name === "img") {
      const src = readShowNoteAttr(part.attrs || "", "src");
      if (!isSafeShowNoteUrl(src)) continue;
      const alt = readShowNoteAttr(part.attrs || "", "alt");
      out.push(`<img src="${escapeShowNoteAttr(src.trim())}" alt="${escapeShowNoteAttr(alt)}" loading="lazy" />`);
      continue;
    }

    if (name === "a") {
      const href = readShowNoteAttr(part.attrs || "", "href");
      if (!isSafeShowNoteUrl(href)) {
        // Keep the text, drop the link (and close with the matching span).
        stack.push("span");
        out.push("<span>");
        continue;
      }
      stack.push("a");
      out.push(`<a href="${escapeShowNoteAttr(href.trim())}" target="_blank" rel="noopener noreferrer nofollow">`);
      continue;
    }

    stack.push(name);
    out.push(`<${name}>`);
  }

  // Close anything the feed left open so the snippet cannot leak formatting.
  while (stack.length) {
    out.push(`</${stack.pop()}>`);
  }

  return out.join("").replace(/\s{2,}/g, " ").trim();
}

/**
 * Prefer content:encoded; keep sanitized HTML (images/links) for modal ShowNote.
 *
 * `maxLen` mirrors `MAX_SHOW_NOTE_CHARS` in store.ts: the storage normaliser
 * truncates to the same bound, so trimming here keeps what we persist.
 */
export function extractShowNote(itemXml: string, maxLen = 6000): string | null {
  for (const name of ["content:encoded", "itunes:summary", "description", "summary", "content"]) {
    const body = tagBody(itemXml, name);
    if (body == null) continue;
    const html = sanitizeShowNoteHtml(body);
    const text = stripTags(html);
    if (!text && !/<img\b/i.test(html)) continue;
    if (html.length > maxLen) return html.slice(0, maxLen) + "…";
    return html;
  }
  return null;
}

/** itunes:duration → seconds. Accepts HH:MM:SS / MM:SS / raw seconds. */
export function parseDuration(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Math.round(Number(s));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  const parts = s.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 3) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  if (parts.length === 2) return Math.round(parts[0] * 60 + parts[1]);
  return null;
}

const MAX_CHAPTERS = 200;
const MAX_CHAPTER_TITLE_CHARS = 120;

function normalizeChapterList(list: RssChapter[]): RssChapter[] | undefined {
  if (!list.length) return undefined;
  const byStart = new Map<number, RssChapter>();
  for (const ch of list) {
    if (!Number.isFinite(ch.startSec) || ch.startSec < 0) continue;
    const startSec = Math.round(ch.startSec);
    const titleRaw = String(ch.title || "").trim();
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

/**
 * Podlove Simple Chapters (`psc:chapters` / `psc:chapter`).
 * Prefers namespaced tags; also accepts unprefixed `chapters`/`chapter` with start+title attrs.
 */
export function parsePodloveChapters(itemXml: string): RssChapter[] | undefined {
  const xml = String(itemXml || "");
  if (!xml) return undefined;
  const block =
    tagBody(xml, "psc:chapters") ||
    tagBody(xml, "chapters") ||
    null;
  const scope = block || xml;
  const chapters: RssChapter[] = [];
  const re = /<(?:psc:)?chapter\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(scope)) !== null) {
    const attrs = m[1] || "";
    const startRaw = tagAttr(`<x ${attrs}>`, "start");
    const titleRaw = tagAttr(`<x ${attrs}>`, "title");
    const startSec = parseDuration(startRaw);
    if (startSec == null) continue;
    const title = titleRaw != null ? decodeEntities(titleRaw).trim() : "";
    chapters.push({ startSec, title });
  }
  return normalizeChapterList(chapters);
}

/**
 * Extract line-leading timestamps from shownotes, e.g. `00:12 开场` / `1:02:33 - Intro`.
 * Requires at least 2 hits so a lone date/time is not treated as chapters.
 */
export function extractShowNoteTimestamps(text: string): RssChapter[] | undefined {
  const raw = String(text || "");
  if (!raw.trim()) return undefined;
  // Work on a lightly de-HTML'd plain text so <p>00:12 …</p> still matches.
  const plain = raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ");
  const decoded = decodeEntities(plain);
  const chapters: RssChapter[] = [];
  const lineRe =
    /^\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—:、. ]\s*(.+?)\s*$/gm;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(decoded)) !== null) {
    const startSec = parseDuration(m[1]);
    if (startSec == null) continue;
    let title = String(m[2] || "").trim();
    title = title.replace(/[。．.！!？?；;，,]+$/u, "").trim();
    if (!title) continue;
    chapters.push({ startSec, title });
  }
  if (chapters.length < 2) return undefined;
  return normalizeChapterList(chapters);
}

/**
 * Merge chapter lists. Earlier arguments win on the same startSec.
 * Typical call: remote JSON, then Podlove, then shownote timestamps.
 */
export function mergeEpisodeChapters(
  ...lists: Array<RssChapter[] | undefined>
): RssChapter[] | undefined {
  const merged: RssChapter[] = [];
  const seen = new Set<number>();
  for (const list of lists) {
    if (!list || !list.length) continue;
    for (const ch of list) {
      if (seen.has(ch.startSec)) continue;
      seen.add(ch.startSec);
      merged.push(ch);
    }
  }
  return normalizeChapterList(merged);
}

/**
 * Podcasting 2.0 `<podcast:chapters url="..." type="application/json+chapters" />`.
 * Skips Podlove `psc:chapters` blocks (child elements, no url).
 */
export function extractPodcastChaptersUrl(itemXml: string): string | null {
  const xml = String(itemXml || "");
  if (!xml) return null;
  const re = /<(?:podcast:)?chapters\b([^>]*)\/?\s*>/gi;
  let m: RegExpExecArray | null;
  let fallback: string | null = null;
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1] || "";
    // Podlove uses nested <psc:chapter>, not a url attribute on the wrapper.
    if (/\bpsc:/i.test(m[0]) && !/\burl\s*=/i.test(attrs)) continue;
    const urlRaw = tagAttr(`<x ${attrs}>`, "url");
    const url = urlRaw != null ? decodeEntities(urlRaw).trim() : "";
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const type = (tagAttr(`<x ${attrs}>`, "type") || "").toLowerCase();
    if (!type || type.includes("json")) return url;
    if (!fallback) fallback = url;
  }
  return fallback;
}

/**
 * Parse Podcasting 2.0 / Podlove chapters JSON (`chapters[].startTime` + `title`).
 * Also accepts our stored `{ startSec, title }` shape.
 */
export function parsePodcastChaptersJson(data: unknown): RssChapter[] | undefined {
  if (data == null) return undefined;
  let root: unknown = data;
  if (typeof data === "string") {
    const t = data.trim();
    if (!t) return undefined;
    try {
      root = JSON.parse(t);
    } catch {
      return undefined;
    }
  }
  if (!root || typeof root !== "object") return undefined;
  const obj = root as Record<string, unknown>;
  const list = Array.isArray(obj.chapters)
    ? obj.chapters
    : Array.isArray(root)
      ? (root as unknown[])
      : null;
  if (!list || !list.length) return undefined;
  const chapters: RssChapter[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    let startSec: number | null = null;
    if (typeof o.startTime === "number" && Number.isFinite(o.startTime)) {
      startSec = Math.round(o.startTime);
    } else if (typeof o.startTime === "string") {
      startSec = parseDuration(o.startTime);
    } else if (typeof o.startSec === "number" && Number.isFinite(o.startSec)) {
      startSec = Math.round(o.startSec);
    } else if (typeof o.start === "string" || typeof o.start === "number") {
      startSec = parseDuration(String(o.start));
    }
    if (startSec == null || startSec < 0) continue;
    const title =
      typeof o.title === "string"
        ? o.title.trim()
        : typeof o.name === "string"
          ? o.name.trim()
          : "";
    chapters.push({ startSec, title });
  }
  return normalizeChapterList(chapters);
}

export type FetchChaptersJsonOptions = {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  delay?: (ms: number) => Promise<void>;
};

/** Per-chapters-URL wait budget (smaller than full RSS). */
export const CHAPTERS_JSON_TIMEOUT_MS = 8_000;

/**
 * GET a chapters JSON URL. Failures return undefined (caller keeps inline chapters).
 * No AbortController — uses {@link fetchWithDeadline}.
 */
export async function fetchPodcastChaptersJson(
  url: string,
  options: FetchChaptersJsonOptions = {}
): Promise<RssChapter[] | undefined> {
  const trimmed = String(url || "").trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return undefined;
  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : CHAPTERS_JSON_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl || fetch;
  try {
    const res = await fetchWithDeadline(
      trimmed,
      {
        method: "GET",
        headers: {
          Accept: "application/json+chapters, application/json, text/json, */*",
          "User-Agent": "SongloftPodcastPlugin/0.1",
        },
      },
      { timeoutMs, fetchImpl, delay: options.delay }
    );
    if (!res.ok) return undefined;
    let text: string;
    try {
      text = await withDeadline(Promise.resolve(res.text()), {
        timeoutMs,
        delay: options.delay,
        issued: true,
      });
    } catch {
      return undefined;
    }
    return parsePodcastChaptersJson(text);
  } catch {
    return undefined;
  }
}

export type EnrichChaptersOptions = FetchChaptersJsonOptions & {
  /** Max unique chapter URLs to fetch in one pass (default 40). */
  limit?: number;
  /** Parallel fetches (default 2). */
  concurrency?: number;
};

/**
 * For episodes with `chaptersUrl`, fetch remote JSON and merge
 * (remote > existing inline). Same URL is fetched once per call.
 * When unique URLs exceed `limit`, episodes without usable inline chapters
 * (fewer than 2 entries) are served first; the rest keeps feed order.
 * Failures leave inline chapters untouched.
 */
export async function enrichEpisodeChaptersFromUrls(
  episodes: RssEpisode[],
  options: EnrichChaptersOptions = {}
): Promise<RssEpisode[]> {
  if (!Array.isArray(episodes) || !episodes.length) return episodes;
  const limit =
    typeof options.limit === "number" && options.limit > 0 ? Math.floor(options.limit) : 40;
  const concurrency = Math.max(
    1,
    Math.min(
      4,
      typeof options.concurrency === "number" && options.concurrency > 0
        ? Math.floor(options.concurrency)
        : 2
    )
  );

  const seenUrl = new Set<string>();
  // Chapter-less episodes benefit most from a remote fetch, so their URLs jump
  // the queue: with more unique URLs than `limit`, feed-order slicing would let
  // early episodes that already have inline chapters starve the tail.
  const priorityUrls: string[] = [];
  const otherUrls: string[] = [];
  for (const ep of episodes) {
    const u = ep && ep.chaptersUrl ? String(ep.chaptersUrl).trim() : "";
    if (!u || seenUrl.has(u)) continue;
    seenUrl.add(u);
    const hasInline = !!(ep.chapters && ep.chapters.length >= 2);
    (hasInline ? otherUrls : priorityUrls).push(u);
  }
  const urls = [...priorityUrls, ...otherUrls].slice(0, limit);
  if (!urls.length) return episodes;

  const cache = new Map<string, RssChapter[] | undefined>();
  let next = 0;
  async function worker() {
    while (next < urls.length) {
      const i = next;
      next += 1;
      const u = urls[i];
      cache.set(u, await fetchPodcastChaptersJson(u, options));
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, urls.length) }, () => worker());
  await Promise.all(workers);

  return episodes.map((ep) => {
    const u = ep.chaptersUrl ? String(ep.chaptersUrl).trim() : "";
    if (!u || !cache.has(u)) return ep;
    const remote = cache.get(u);
    if (!remote || !remote.length) return ep;
    const merged = mergeEpisodeChapters(remote, ep.chapters);
    if (!merged || !merged.length) return ep;
    return { ...ep, chapters: merged };
  });
}

export function parsePubDate(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

function isAudioType(type: string, url: string): boolean {
  const t = (type || "").toLowerCase().trim();
  if (t.startsWith("audio/")) return true;
  if (t === "audio") return true;
  // Some feeds omit type or use application/octet-stream — sniff extension.
  const u = url.toLowerCase().split("?")[0];
  if (/\.(mp3|m4a|aac|ogg|opus|flac|wav|mp4)$/i.test(u)) {
    // mp4 may be video; only accept when type says audio or extension is clearly audio
    if (u.endsWith(".mp4") && t.startsWith("video/")) return false;
    if (u.endsWith(".mp4") && !t.startsWith("audio/") && t !== "" && t !== "application/octet-stream") {
      return false;
    }
    return !t.startsWith("video/");
  }
  return false;
}

function isVideoType(type: string, url: string): boolean {
  const t = (type || "").toLowerCase().trim();
  if (t.startsWith("video/")) return true;
  const u = url.toLowerCase().split("?")[0];
  if (/\.(mp4|m4v|webm|mov)$/i.test(u) && !t.startsWith("audio/")) return true;
  return false;
}

interface RawEnclosure {
  url: string;
  type: string;
  length?: number;
}

function parseEnclosures(itemXml: string): RawEnclosure[] {
  const out: RawEnclosure[] = [];
  const re = /<enclosure\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(itemXml))) {
    const open = m[0];
    const url = tagAttr(open, "url");
    if (!url) continue;
    const type = tagAttr(open, "type") || "";
    const lengthRaw = tagAttr(open, "length");
    const length = lengthRaw && /^\d+$/.test(lengthRaw) ? Number(lengthRaw) : undefined;
    out.push({ url: decodeEntities(url.trim()), type: type.trim(), length });
  }
  // Media RSS fallback
  const mr = /<media:content\b([^>]*)\/?>/gi;
  while ((m = mr.exec(itemXml))) {
    const open = m[0];
    const url = tagAttr(open, "url");
    if (!url) continue;
    const type = tagAttr(open, "type") || "";
    const medium = (tagAttr(open, "medium") || "").toLowerCase();
    const effectiveType = type || (medium === "audio" ? "audio/mpeg" : medium === "video" ? "video/mp4" : "");
    out.push({ url: decodeEntities(url.trim()), type: effectiveType });
  }
  return out;
}

function pickAudioEnclosure(itemXml: string): {
  enclosure: RawEnclosure | null;
  skippedVideo: boolean;
  skippedNone: boolean;
} {
  const all = parseEnclosures(itemXml);
  if (!all.length) return { enclosure: null, skippedVideo: false, skippedNone: true };
  const audio = all.find((e) => isAudioType(e.type, e.url));
  if (audio) return { enclosure: audio, skippedVideo: false, skippedNone: false };
  const onlyVideo = all.every((e) => isVideoType(e.type, e.url));
  return { enclosure: null, skippedVideo: onlyVideo, skippedNone: !onlyVideo };
}

function extractImage(block: string): string | null {
  // <itunes:image href="..."/>
  const itunesOpen = firstTagOpen(block, "itunes:image");
  if (itunesOpen) {
    const href = tagAttr(itunesOpen, "href");
    if (href) return decodeEntities(href.trim());
  }
  // <image><url>...</url></image>
  const imageBlock = tagBody(block, "image");
  if (imageBlock) {
    const url = textField(imageBlock, ["url"]);
    if (url) return url;
  }
  const mediaThumb = firstTagOpen(block, "media:thumbnail");
  if (mediaThumb) {
    const u = tagAttr(mediaThumb, "url");
    if (u) return decodeEntities(u.trim());
  }
  return null;
}

function splitItems(xml: string): string[] {
  const items: string[] = [];
  const re = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) items.push(m[0]);
  if (items.length) return items;
  // Atom entries
  const re2 = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  while ((m = re2.exec(xml))) items.push(m[0]);
  return items;
}

function parseItem(itemXml: string, channelCover: string | null): {
  episode: RssEpisode | null;
  skippedVideo: boolean;
  skippedNone: boolean;
} {
  const pick = pickAudioEnclosure(itemXml);
  if (!pick.enclosure) {
    return { episode: null, skippedVideo: pick.skippedVideo, skippedNone: pick.skippedNone };
  }
  const title = textField(itemXml, ["title"]) || "Untitled episode";
  let guid = textField(itemXml, ["guid", "id"]);
  if (guid) guid = guid.trim();
  else guid = null;
  const pubDate = textField(itemXml, ["pubDate", "published", "updated"]);
  const durationRaw = textField(itemXml, ["itunes:duration"]);
  const cover = extractImage(itemXml) || channelCover;
  const description = extractShowNote(itemXml);
  const chaptersUrl = extractPodcastChaptersUrl(itemXml);
  const chapters = mergeEpisodeChapters(
    parsePodloveChapters(itemXml),
    extractShowNoteTimestamps(description || "")
  );
  return {
    episode: {
      title,
      guid,
      pubDate,
      pubDateMs: parsePubDate(pubDate),
      durationSec: parseDuration(durationRaw),
      coverUrl: cover,
      enclosure: {
        url: pick.enclosure.url,
        type: pick.enclosure.type || "audio/mpeg",
        length: pick.enclosure.length,
      },
      description,
      ...(chapters && chapters.length ? { chapters } : {}),
      ...(chaptersUrl ? { chaptersUrl } : {}),
    },
    skippedVideo: false,
    skippedNone: false,
  };
}

/**
 * Parse RSS/Atom XML text into channel + audio episodes.
 */
/** Prefer specific copy when the HTML is clearly a 403 / CDN ACL page. */
export function reasonForNonRssHtml(xmlRaw: string): string {
  const head = String(xmlRaw || "").slice(0, 8000);
  if (
    /denied by IP ACL/i.test(head) ||
    /403\s*[·.]?\s*无法访问/i.test(head) ||
    /<title>[^<]*403[^<]*<\/title>/i.test(head) ||
    /<h1>[^<]*403[^<]*<\/h1>/i.test(head) ||
    /403\s+Forbidden/i.test(head) ||
    /You don't have permission to access/i.test(head)
  ) {
    return "源站拒绝访问（CDN/IP 限制或禁止抓取），不是有效的 RSS";
  }
  return "返回了 HTML 页面，不是 RSS（可能需要登录或 URL 不对）";
}

export function parseRssXml(xmlRaw: string): ParseRssResult {
  const xml = String(xmlRaw || "").trim();
  if (!xml) return { ok: false, reason: "空响应：不是有效的 RSS" };
  // Obvious HTML login / error pages
  if (/^<!DOCTYPE html/i.test(xml) || /<html[\s>]/i.test(xml)) {
    return { ok: false, reason: reasonForNonRssHtml(xml) };
  }
  const channelBlock =
    tagBody(xml, "channel") ||
    tagBody(xml, "feed") ||
    null;
  if (!channelBlock && !/<item\b/i.test(xml) && !/<entry\b/i.test(xml)) {
    return { ok: false, reason: "无法识别 RSS channel/feed" };
  }
  const scope = channelBlock || xml;
  // Channel meta must not bleed from the first <item>/<entry> description.
  const headerCut = scope.search(/<(?:item|entry)\b/i);
  const header = headerCut >= 0 ? scope.slice(0, headerCut) : scope;
  const title = textField(header, ["title"]);
  if (!title) {
    return { ok: false, reason: "RSS 缺少 channel title" };
  }
  const author =
    textField(header, ["itunes:author", "author", "managingEditor", "dc:creator"]) || null;
  const link = textField(header, ["link"]) || null;
  const description =
    textField(header, [
      "description",
      "itunes:summary",
      "summary",
      "itunes:subtitle",
      "subtitle",
    ]) || null;
  const coverUrl = extractImage(header) || extractImage(scope);
  const itemBlocks = splitItems(xml);
  const episodes: RssEpisode[] = [];
  let skippedNonAudio = 0;
  let skippedNoEnclosure = 0;
  for (const block of itemBlocks) {
    const parsed = parseItem(block, coverUrl);
    if (parsed.episode) {
      episodes.push(parsed.episode);
    } else if (parsed.skippedVideo) {
      skippedNonAudio += 1;
    } else if (parsed.skippedNone) {
      skippedNoEnclosure += 1;
    } else {
      skippedNonAudio += 1;
    }
  }
  if (!episodes.length) {
    return {
      ok: false,
      reason:
        skippedNonAudio > 0
          ? `未找到可播的音频 enclosure（已跳过 ${skippedNonAudio} 条视频/非音频）`
          : "未找到带 enclosure 的剧集",
    };
  }
  // Newest first when pubDate known
  episodes.sort((a, b) => {
    const am = a.pubDateMs ?? 0;
    const bm = b.pubDateMs ?? 0;
    return bm - am;
  });
  return {
    ok: true,
    channel: {
      title,
      author,
      link,
      description,
      coverUrl,
      episodes,
      skippedNonAudio,
      skippedNoEnclosure,
    },
  };
}

/**
 * Default wait budget for one RSS GET + body read.
 * Cast/MiOT uses 8s on LAN; public RSS XML is larger and slower, so 20s.
 * Timeout abandons waiting only — the host request may still occupy a connection.
 */
export const RSS_FETCH_TIMEOUT_MS = 20_000;

/** Human copy for deadline; never surface HttpDeadlineError / raw codes to UI. */
export const RSS_FETCH_TIMEOUT_REASON = "拉取超时，请稍后再试";

export type FetchRssOptions = {
  /** Override wait budget (tests). Default {@link RSS_FETCH_TIMEOUT_MS}. */
  timeoutMs?: number;
  delay?: (ms: number) => Promise<void>;
  /** Prior ETag → If-None-Match. */
  etag?: string | null;
  /** Prior Last-Modified → If-Modified-Since. */
  lastModified?: string | null;
  /** Fallback If-Modified-Since when the feed never sent Last-Modified. */
  lastSuccessAt?: number | null;
  /**
   * When false, skip Podcasting 2.0 chapters JSON fetches (tests / validate-only).
   * Default true.
   */
  enrichChapters?: boolean;
};

function readResponseHeader(res: Response, name: string): string | null {
  try {
    const headers = res && res.headers;
    const raw = headers && typeof headers.get === "function" ? headers.get(name) : null;
    const t = raw != null ? String(raw).trim() : "";
    return t || null;
  } catch {
    return null;
  }
}

function httpDateFromMs(ms: number | null | undefined): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
  try {
    return new Date(ms).toUTCString();
  } catch {
    return null;
  }
}

/**
 * Fetch + parse one feed.
 *
 * Uses {@link fetchWithDeadline} / {@link withDeadline} (no AbortController).
 * When the deadline fires we return a failed ParseRssResult immediately so the
 * caller can release per-channel in-flight (and, later, concurrency slots).
 * The underlying HTTP may still complete; late results are ignored.
 *
 * Sends If-None-Match / If-Modified-Since when the caller has a prior ETag,
 * Last-Modified, or lastSuccessAt so unchanged feeds can 304 without the XML.
 * Index depth only affects how many episodes we *retain* after a 200 parse.
 */
export async function fetchRss(
  url: string,
  fetchImpl: typeof fetch = fetch,
  options: FetchRssOptions = {}
): Promise<ParseRssResult> {
  const trimmed = String(url || "").trim();
  if (!trimmed) return { ok: false, reason: "URL 为空" };
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    return { ok: false, reason: "URL 格式无效" };
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    return { ok: false, reason: "仅支持 http/https RSS" };
  }

  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : RSS_FETCH_TIMEOUT_MS;

  const headers: Record<string, string> = {
    Accept: "application/rss+xml, application/xml, text/xml, */*",
    "User-Agent": "SongloftPodcastPlugin/0.1",
  };
  const etag = typeof options.etag === "string" && options.etag.trim() ? options.etag.trim() : "";
  if (etag) headers["If-None-Match"] = etag;
  const lastModified =
    (typeof options.lastModified === "string" && options.lastModified.trim()
      ? options.lastModified.trim()
      : "") || httpDateFromMs(options.lastSuccessAt) || "";
  if (lastModified) headers["If-Modified-Since"] = lastModified;

  try {
    const res = await fetchWithDeadline(
      trimmed,
      {
        method: "GET",
        headers,
      },
      { timeoutMs, fetchImpl, delay: options.delay }
    );
    const resEtag = readResponseHeader(res, "etag");
    const resLastModified = readResponseHeader(res, "last-modified");
    if (res.status === 304) {
      return {
        ok: true,
        notModified: true,
        etag: resEtag || etag || null,
        lastModified: resLastModified || lastModified || null,
      };
    }
    if (!res.ok) {
      if (res.status === 403) {
        return { ok: false, reason: "HTTP 403：源站拒绝访问（可能被 CDN/IP 限制）" };
      }
      return { ok: false, reason: `HTTP ${res.status}：无法拉取 RSS` };
    }
    let text: string;
    try {
      // Separate body budget (same length): abandon waiting if the host stalls
      // after headers. Settlement here also releases channel in-flight upstream.
      text = await withDeadline(Promise.resolve(res.text()), {
        timeoutMs,
        delay: options.delay,
        issued: true,
      });
    } catch (e) {
      if (isTimeoutError(e)) return { ok: false, reason: RSS_FETCH_TIMEOUT_REASON };
      return { ok: false, reason: "读取响应失败，请稍后再试" };
    }
    const parsed = parseRssXml(text);
    if (!parsed.ok) return parsed;
    let channel = parsed.channel;
    if (options.enrichChapters !== false && channel && channel.episodes.length) {
      const enriched = await enrichEpisodeChaptersFromUrls(channel.episodes, {
        fetchImpl,
        delay: options.delay,
        timeoutMs: Math.min(timeoutMs, CHAPTERS_JSON_TIMEOUT_MS),
      });
      channel = { ...channel, episodes: enriched };
    }
    return {
      ok: true,
      notModified: false,
      channel,
      etag: resEtag,
      lastModified: resLastModified,
    };
  } catch (e) {
    if (isTimeoutError(e)) return { ok: false, reason: RSS_FETCH_TIMEOUT_REASON };
    return { ok: false, reason: "网络异常，请检查连接后重试" };
  }
}
