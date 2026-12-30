/** ShowNote reader: centered modal on desktop, bottom sheet on mobile. */

import { $, escapeHtml } from "../lib/dom.js";
import { fmtSec, fmtTime } from "../lib/format.js";
import { sanitizeShowNote, looksLikeHtml } from "../lib/sanitize.js";
import { linkifyShowNoteTimestamps } from "../lib/showNoteTimestamps.js";
import { openModal, closeModal } from "../lib/modal.js";
import {
  episodePayload,
  playEpisode,
  toggleQueueMembership,
  toggleFavorite,
  onQueueChange,
  castToSpeaker,
  seekCurrentEpisodeTo,
} from "../lib/actions.js";
import { api } from "../lib/api.js";
import { getData } from "../lib/store.js";
import * as Playback from "../lib/playback.js";
import {
  buildQueueIndex,
  episodeKey,
  normalizeFeedKey,
  queueButtonAttrs,
  repaintQueueButtons,
} from "../lib/queueMembership.js";
import { shownoteFootActions, SHOWNNOTE_FOOT_CLASS } from "../lib/shownoteActions.js";
import { openChannelDialog } from "./channel-dialog.js";

let context = null;
let unbindQueueRepaint = null;
let unbindPlayback = null;
/** Monotonic token so a late progress response cannot paint into a newer ShowNote. */
let shownoteGen = 0;
let shownoteCommentsState = null;

function disposeShownoteQueueBindings() {
  if (typeof unbindQueueRepaint === "function") {
    unbindQueueRepaint();
    unbindQueueRepaint = null;
  }
  if (typeof unbindPlayback === "function") {
    unbindPlayback();
    unbindPlayback = null;
  }
}

/**
 * Prefer row-level duration so opening ShowNote never blocks on HTTP.
 * @returns {number | null}
 */
export function resolveEpisodeDurationSec(ep) {
  if (!ep) return null;
  const top = Number(ep.durationSec);
  if (Number.isFinite(top) && top > 0) return top;
  const fromProg = ep.progress != null ? Number(ep.progress.durationSec) : NaN;
  if (Number.isFinite(fromProg) && fromProg > 0) return fromProg;
  const dur = Number(ep.duration);
  if (Number.isFinite(dur) && dur > 0) return dur;
  return null;
}

function noteBodyOf(ep) {
  if (!ep) return "";
  const raw = ep.showNote || ep.description || "";
  return typeof raw === "string" ? raw : "";
}

/**
 * uiCache slims showNote bodies; soft reload may have fresher copies in the
 * store. Copy any missing note/duration onto `ep` (same object the row holds).
 */
export function hydrateEpisodeFromStore(ep) {
  if (!ep) return ep;
  const key = episodeKey(ep.feedUrl, ep.guid);
  if (!key) return ep;
  const data = getData();
  for (const list of [data.recent, data.episodes, data.favorites, data.history, data.queueSongs]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || episodeKey(item.feedUrl, item.guid) !== key) continue;
      if (!noteBodyOf(ep) && noteBodyOf(item)) {
        ep.showNote = item.showNote || item.description;
        ep.hasShowNote = true;
      }
      if (ep.durationSec == null && item.durationSec != null) ep.durationSec = item.durationSec;
      if (
        (!Array.isArray(ep.chapters) || ep.chapters.length < 2) &&
        Array.isArray(item.chapters) &&
        item.chapters.length >= 2
      ) {
        ep.chapters = item.chapters;
      }
      if (!ep.subscriptionId && item.subscriptionId) ep.subscriptionId = item.subscriptionId;
      if (!ep.showTitle && (item.showTitle || item.album || item.artist)) {
        ep.showTitle = item.showTitle || item.album || item.artist;
      }
      return ep;
    }
  }
  return ep;
}

function renderShowNoteHtml(ep) {
  const note = noteBodyOf(ep);
  if (note.trim() || /<img\b/i.test(note)) {
    const html = looksLikeHtml(note)
      ? sanitizeShowNote(note)
      : `<p>${escapeHtml(note).replace(/\n{2,}/g, "</p><p>").replace(/\n/g, "<br />")}</p>`;
    // Make in-body clocks (00:12 / 1:02:03) seekable — same data-sn-chapter path as the panel.
    return linkifyShowNoteTimestamps(html);
  }
  if (ep && ep.hasShowNote) {
    return `<p class="muted">正在加载单集介绍…</p>`;
  }
  return `<p class="muted">暂无单集介绍。可在「订阅」中刷新该频道后再试。</p>`;
}

/** Normalize chapters for the ShowNote panel; require at least 2 entries. */
export function chaptersForShowNote(ep) {
  const list = ep && Array.isArray(ep.chapters) ? ep.chapters : [];
  const out = [];
  for (const ch of list) {
    if (!ch || typeof ch !== "object") continue;
    const start = Number(ch.startSec);
    if (!Number.isFinite(start) || start < 0) continue;
    const title = typeof ch.title === "string" ? ch.title.trim() : "";
    out.push({ startSec: Math.round(start), title: title || `章节 ${Math.round(start)}s` });
  }
  return out.length >= 2 ? out : [];
}

/** Chapters no longer than this open immediately; longer lists start collapsed. */
export const CHAPTERS_AUTO_OPEN_MAX = 8;

/**
 * Chapters with display metadata: index, end boundary and duration.
 * The last chapter uses the resolved episode duration when available.
 */
export function chapterEntriesForShowNote(ep) {
  const chapters = chaptersForShowNote(ep);
  if (!chapters.length) return [];
  const episodeDuration = resolveEpisodeDurationSec(ep);
  return chapters.map((ch, index) => {
    const nextStart = index + 1 < chapters.length ? chapters[index + 1].startSec : episodeDuration;
    const endSec =
      Number.isFinite(nextStart) && nextStart > ch.startSec ? Number(nextStart) : null;
    return {
      ...ch,
      index,
      endSec,
      durationSec: endSec != null ? Math.max(0, Math.round(endSec - ch.startSec)) : null,
    };
  });
}

/** Index of the chapter containing positionSec; before the first start is chapter 0. */
export function currentChapterIndex(entries, positionSec) {
  if (!Array.isArray(entries) || !entries.length) return -1;
  const pos = Number(positionSec);
  if (!Number.isFinite(pos) || pos < 0) return -1;
  let index = 0;
  for (let i = 0; i < entries.length; i += 1) {
    if (entries[i].startSec <= pos + 0.25) index = i;
    else break;
  }
  return index;
}

/** Pure state for highlighting the current chapter and its remaining time. */
export function chapterPlaybackState(ep, positionSec, active = true) {
  const rows = chapterEntriesForShowNote(ep);
  if (!rows.length) return { rows: [], currentIndex: -1, remainingSec: null };
  const pos = Number(positionSec);
  if (!active || !Number.isFinite(pos) || pos < 0) {
    return { rows, currentIndex: -1, remainingSec: null };
  }
  const currentIndex = currentChapterIndex(rows, pos);
  const current = rows[currentIndex];
  const remainingSec =
    current && current.endSec != null ? Math.max(0, Math.ceil(current.endSec - pos)) : null;
  return { rows, currentIndex, remainingSec };
}

/** Non-current chapters read as whole minutes; current chapter keeps -mm:ss. */
export function formatChapterMinutes(durationSec) {
  const sec = Number(durationSec);
  if (!Number.isFinite(sec) || sec <= 0) return "";
  if (sec < 60) return "不到 1 分钟";
  return `${Math.max(1, Math.round(sec / 60))} 分钟`;
}

/** Render the collapsible chapters block (empty string when fewer than 2). */
export function renderChaptersHtml(ep, opts = {}) {
  if (getData().settings && getData().settings.showChapters === false) return "";
  const entries = chapterEntriesForShowNote(ep);
  if (!entries.length) return "";
  const open =
    opts.open != null ? !!opts.open : entries.length <= CHAPTERS_AUTO_OPEN_MAX;
  const items = entries
    .map(
      (ch, index) =>
        `<button type="button" class="sn-chapters__item" data-sn-chapter="${ch.startSec}" data-chapter-index="${index}">` +
        `<span class="sn-chapters__time">${escapeHtml(fmtSec(ch.startSec))}</span>` +
        `<span class="sn-chapters__title">${escapeHtml(ch.title)}</span>` +
        `<span class="sn-chapters__duration" data-chapter-duration>${escapeHtml(
          formatChapterMinutes(ch.durationSec)
        )}</span>` +
        `</button>`
    )
    .join("");
  return (
    `<details class="sn-chapters"${open ? " open" : ""}>` +
    `<summary class="sn-chapters__summary">章节（${entries.length}）</summary>` +
    `<div class="sn-chapters__list">${items}</div>` +
    `</details>`
  );
}

/**
 * True only when the host is actually on this episode (playing/paused).
 * Ignore `preparing` / `play_request` — those are in-flight intents and must
 * not short-circuit chapter jumps into a bare Host.seek (no replace confirm).
 */
function isPlayingThisEpisode(ep) {
  if (!ep) return false;
  const snap = Playback.get();
  if (!snap || (snap.phase !== "playing" && snap.phase !== "paused")) return false;
  const playingId = Playback.currentSongId(snap);
  if (playingId == null) return false;
  const sid = ep.songId != null && ep.songId !== "" ? Number(ep.songId) : null;
  if (sid != null && Number.isFinite(sid) && Number(playingId) === sid) return true;
  const cur = snap.current;
  if (!cur) return false;
  return !!(
    cur.feedUrl &&
    cur.guid &&
    episodeKey(cur.feedUrl, cur.guid) === episodeKey(ep.feedUrl, ep.guid)
  );
}

function bindShownoteChapters(root, ep) {
  if (!root || !ep) return;
  root.querySelectorAll("[data-sn-chapter]").forEach((btn) => {
    if (btn.dataset.bound === "1") return;
    btn.dataset.bound = "1";
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const startSec = Number(btn.getAttribute("data-sn-chapter"));
      if (!Number.isFinite(startSec) || startSec < 0) return;
      if (isPlayingThisEpisode(ep)) {
        // A chapter click is an explicit seek: persist it even when it moves
        // backwards or the episode is paused. A bare Host.seek only produced a
        // max-mode tick, so the old (higher) bookmark silently won.
        void seekCurrentEpisodeTo(startSec, {
          feedUrl: ep.feedUrl,
          guid: ep.guid,
          durationSec: ep.durationSec || null,
        });
        closeShowNote();
        return;
      }
      // Shared #appModal: close ShowNote so replace-confirm can open. On cancel,
      // reopen so the user can tap the timeline again (and get the dialog again).
      closeShowNote();
      void (async () => {
        const ok = await playEpisode(episodePayload(ep), { startAtSec: startSec });
        if (ok === false) openShowNote(ep);
      })();
    });
  });
}

/** Update current-row highlight and its remaining countdown without rebuilding the list. */
function paintShownoteChaptersState(root, ep) {
  if (!root || !ep || !root.querySelector) return;
  const list = root.querySelector(".sn-chapters__list");
  if (!list) return;
  const items = Array.from(list.querySelectorAll(".sn-chapters__item"));
  if (!items.length) return;
  const snap = Playback.get();
  const active = isPlayingThisEpisode(ep);
  const state = chapterPlaybackState(
    ep,
    active ? Playback.livePositionSec(snap) : NaN,
    active
  );
  items.forEach((item, index) => {
    const entry = state.rows[index];
    const isCurrent = index === state.currentIndex;
    item.classList.toggle("is-current", isCurrent);
    if (isCurrent) item.setAttribute("aria-current", "true");
    else item.removeAttribute("aria-current");
    const durationEl = item.querySelector("[data-chapter-duration]");
    if (!durationEl) return;
    let text = entry ? formatChapterMinutes(entry.durationSec) : "";
    let label = text ? `本段时长 ${text}` : "";
    if (isCurrent && state.remainingSec != null) {
      text = `-${fmtSec(state.remainingSec)}`;
      label = `本段还剩 ${fmtSec(state.remainingSec)}`;
    }
    if (durationEl.textContent !== text) durationEl.textContent = text;
    if (label) durationEl.title = label;
    else durationEl.removeAttribute("title");
  });
}

const XYZ_EPISODE_PATH = /^\/episode\/([0-9a-f]{24})\/?$/i;
const XYZ_PODCAST_PATH = /^\/podcast\/([0-9a-f]{24})\/?$/i;
const BARE_HEX_24 = /^([0-9a-f]{24})$/i;

function parseXiaoyuzhouUrlKind(raw) {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return null;
  let u;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "xiaoyuzhoufm.com") return null;
  const epMatch = XYZ_EPISODE_PATH.exec(u.pathname);
  if (epMatch) return { kind: "episode", id: epMatch[1].toLowerCase() };
  const podMatch = XYZ_PODCAST_PATH.exec(u.pathname);
  if (podMatch) return { kind: "podcast", id: podMatch[1].toLowerCase() };
  return null;
}

/**
 * Extract a verified 24-hex Xiaoyuzhou episode EID from an episode object.
 * Returns null for ordinary RSS episodes (never guesses from plain GUIDs/titles).
 */
export function extractXiaoyuzhouEpisodeEid(ep) {
  if (!ep || typeof ep !== "object") return null;
  const fromGuid = parseXiaoyuzhouUrlKind(ep.guid);
  if (fromGuid && fromGuid.kind === "episode") return fromGuid.id;
  const fromLink = parseXiaoyuzhouUrlKind(ep.link);
  if (fromLink && fromLink.kind === "episode") return fromLink.id;
  const fromFeed = parseXiaoyuzhouUrlKind(ep.feedUrl);
  if (fromFeed && fromFeed.kind === "podcast") {
    const bare = BARE_HEX_24.exec(typeof ep.guid === "string" ? ep.guid.trim() : "");
    if (bare) return bare[1].toLowerCase();
  }
  return null;
}

export function xiaoyuzhouEpisodePageUrl(eid) {
  return `https://www.xiaoyuzhoufm.com/episode/${String(eid || "").toLowerCase()}`;
}

const INITIAL_VISIBLE_COMMENTS = 3;

/** Render the Xiaoyuzhou partial hot-comments block (empty string when unsupported). */
export function renderXiaoyuzhouCommentsHtml(state) {
  if (!state || !state.eid || state.status === "unsupported") return "";
  const url = state.episodeUrl || xiaoyuzhouEpisodePageUrl(state.eid);
  const items = Array.isArray(state.comments) ? state.comments : [];
  const total =
    Number.isFinite(Number(state.totalCommentCount)) && Number(state.totalCommentCount) > 0
      ? Math.floor(Number(state.totalCommentCount))
      : null;
  const countBadge =
    state.status === "ok" && items.length
      ? total && total > items.length
        ? `<span class="sn-comments__count">${items.length} / ${total} 条</span>`
        : `<span class="sn-comments__count">${items.length} 条</span>`
      : "";
  const showHeadExt = state.status !== "unavailable";
  const headExtHtml = showHeadExt
    ? `<a class="sn-comments__ext" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">到小宇宙看评论 ↗</a>`
    : "";

  let inner = "";
  const isBusy = state.status === "loading";
  if (state.status === "loading") {
    inner =
      `<div class="sn-comments__skeletons" aria-hidden="true">` +
      `<div class="sn-comments__skeleton"></div>` +
      `<div class="sn-comments__skeleton"></div>` +
      `</div>`;
  } else if (state.status === "empty") {
    inner = `<div class="sn-comments__state-box">暂无公开热评</div>`;
  } else if (state.status === "unavailable") {
    inner =
      `<div class="sn-comments__state-box">暂时无法读取小宇宙热评 ` +
      `<a class="sn-comments__state-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">到小宇宙看评论 ↗</a>` +
      `</div>`;
  } else if (state.status === "ok" && items.length) {
    const expanded = !!state.expanded;
    const needsFold = items.length > INITIAL_VISIBLE_COMMENTS;
    const visible = needsFold && !expanded ? items.slice(0, INITIAL_VISIBLE_COMMENTS) : items;
    const cards = visible
      .map((c) => {
        const author = escapeHtml((c && c.author) || "小宇宙听友");
        const pinned = c && c.pinned ? `<span class="sn-comment__pin">置顶</span>` : "";
        const likes = Number(c && c.likeCount) || 0;
        const likeHtml =
          likes > 0
            ? `<span class="sn-comment__likes" aria-label="点赞数">赞 ${likes}</span>`
            : "";
        const ms =
          c && c.createdAtMs != null
            ? Number(c.createdAtMs)
            : c && c.createdAt
              ? Date.parse(c.createdAt)
              : NaN;
        const timeStr = Number.isFinite(ms) ? fmtTime(ms) : "";
        const ipLoc = c && typeof c.ipLoc === "string" && c.ipLoc.trim() ? c.ipLoc.trim() : "";
        const metaParts = [];
        if (timeStr && timeStr !== "—") metaParts.push(escapeHtml(timeStr));
        if (ipLoc) metaParts.push(escapeHtml(ipLoc));
        const metaHtml = metaParts.length
          ? `<div class="sn-comment__meta">${metaParts.join(" · ")}</div>`
          : "";
        const bodyHtml = escapeHtml((c && c.text) || "").replace(/\r\n|\r|\n/g, "<br />");
        return (
          `<li class="sn-comment">` +
          `<div class="sn-comment__head">` +
          `<div class="sn-comment__author-wrap"><span class="sn-comment__author">${author}</span>${pinned}</div>` +
          likeHtml +
          `</div>` +
          `<div class="sn-comment__text">${bodyHtml}</div>` +
          metaHtml +
          `</li>`
        );
      })
      .join("");
    const moreBtnHtml = needsFold
      ? `<button type="button" class="sn-comments__more" data-sn-comments-toggle="1" aria-expanded="${expanded ? "true" : "false"}">${
          expanded ? "收起热评" : `展开其余 ${items.length - INITIAL_VISIBLE_COMMENTS} 条热评`
        }</button>`
      : "";
    const noteHtml =
      !needsFold || expanded
        ? `<p class="sn-comments__note">仅展示小宇宙公开页面部分热评，完整讨论请到小宇宙查看</p>`
        : "";
    inner = `<ul class="sn-comments__list">${cards}</ul>${moreBtnHtml}${noteHtml}`;
  } else {
    inner = `<div class="sn-comments__state-box">暂无公开热评</div>`;
  }

  return (
    `<section class="sn-comments" data-sn-comments="1" data-sn-comments-status="${escapeHtml(state.status || "")}"${
      isBusy ? ' aria-busy="true"' : ""
    }>` +
    `<div class="sn-comments__head">` +
    `<div class="sn-comments__title-wrap">` +
    `<h3 class="sn-comments__title">部分热评</h3>` +
    countBadge +
    `</div>` +
    headExtHtml +
    `</div>` +
    inner +
    `</section>`
  );
}

function bindShownoteCommentsToggle(root) {
  if (!root || !root.querySelector) return;
  const btn = root.querySelector("[data-sn-comments-toggle]");
  if (!btn || (btn.dataset && btn.dataset.bound === "1")) return;
  if (btn.dataset) btn.dataset.bound = "1";
  btn.addEventListener("click", (ev) => {
    ev.preventDefault();
    if (!shownoteCommentsState) return;
    shownoteCommentsState = {
      ...shownoteCommentsState,
      expanded: !shownoteCommentsState.expanded,
    };
    paintShownoteComments(root, shownoteCommentsState);
  });
}

function paintShownoteComments(root, state) {
  shownoteCommentsState = state || null;
  const slot = root && root.querySelector ? root.querySelector("#snComments") : null;
  if (!slot) return;
  slot.innerHTML = renderXiaoyuzhouCommentsHtml(state);
  bindShownoteCommentsToggle(root);
  if (context) paintShownoteMeta(root, context);
}

/**
 * On-demand Xiaoyuzhou hot comments loader. Never blocks openModal, playback,
 * chapters, or show-note body. Discards stale responses after episode switch/close.
 */
async function loadShownoteComments(ep, body, gen, eid) {
  if (!ep || !eid) return;
  if (!api || typeof api.getEpisodeComments !== "function") return;
  const episodeUrl = xiaoyuzhouEpisodePageUrl(eid);
  try {
    const res = await api.getEpisodeComments({
      feedUrl: ep.feedUrl || "",
      guid: ep.guid || "",
      link: ep.link || "",
    });
    if (gen !== shownoteGen || context !== ep) return;
    if (!res || res.status === "unsupported") {
      paintShownoteComments(body, null);
      return;
    }
    paintShownoteComments(body, {
      eid: res.eid || eid,
      episodeUrl: res.episodeUrl || episodeUrl,
      status: res.status || "unavailable",
      comments: Array.isArray(res.comments) ? res.comments : [],
      totalCommentCount: res.totalCommentCount ?? null,
      reason: res.reason || "",
    });
  } catch (_) {
    if (gen !== shownoteGen || context !== ep) return;
    paintShownoteComments(body, {
      eid,
      episodeUrl,
      status: "unavailable",
      comments: [],
      reason: "网络异常",
    });
  }
}

function paintShownoteBody(root, ep) {
  const snBody =
    (root && root.querySelector ? root.querySelector("#snNoteContent") : null) ||
    (root && root.querySelector ? root.querySelector("#snBody") : null);
  if (!snBody) return;
  snBody.innerHTML = renderShowNoteHtml(ep);
  // Re-bind: body paint replaces nodes (incl. after enrich / linkify).
  bindShownoteChapters(snBody, ep);
}

/** Swap / insert the chapters panel when enrich later discovers chapters. */
function paintShownoteChapters(root, ep) {
  if (!root || !root.querySelector) return;
  const existing = root.querySelector(".sn-chapters");
  const wasOpen = existing ? existing.hasAttribute("open") : null;
  const next = renderChaptersHtml(ep, wasOpen != null ? { open: wasOpen } : undefined);
  if (!next) {
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    existing.outerHTML = next;
  } else {
    const snBody = root.querySelector("#snBody");
    if (snBody) snBody.insertAdjacentHTML("beforebegin", next);
    else root.insertAdjacentHTML("beforeend", next);
  }
  bindShownoteChapters(root, ep);
  paintShownoteChaptersState(root, ep);
}

function mergeChaptersFromFound(ep, found) {
  if (!ep || !found) return false;
  if (!Array.isArray(found.chapters) || found.chapters.length < 2) return false;
  if (Array.isArray(ep.chapters) && ep.chapters.length >= 2) return false;
  ep.chapters = found.chapters;
  return true;
}

function resolveShownoteSubscriptionId(ep) {
  if (!ep) return "";
  if (ep.subscriptionId) return String(ep.subscriptionId);
  const feed = normalizeFeedKey(ep.feedUrl);
  if (!feed) return "";
  const hit = (getData().subs || []).find((s) => s && normalizeFeedKey(s.url) === feed);
  return hit && hit.id ? String(hit.id) : "";
}

/** Plain meta for tests / duration-only updates. */
export function metaLine(ep) {
  const bits = [];
  const ms = ep.pubDateMs || (ep.pubDate ? Date.parse(ep.pubDate) : null);
  if (ms && Number.isFinite(ms)) bits.push(fmtTime(ms));
  const show = ep.showTitle || ep.album || ep.artist;
  if (show) bits.push(show);
  const dur = resolveEpisodeDurationSec(ep);
  if (dur) bits.push(fmtSec(dur));
  return bits.join(" · ");
}

/** Date part of the existing `fmtTime` label (`2026/11/9 18:20` → `2026/11/9`). */
export function shownoteDateLabel(ep) {
  const ms = ep.pubDateMs || (ep.pubDate ? Date.parse(ep.pubDate) : null);
  if (!ms || !Number.isFinite(ms)) return "";
  const label = fmtTime(ms);
  if (!label || label === "—") return "";
  return String(label).split(" ")[0] || "";
}

/**
 * First header row: `日期 · 节目名` (date only, no clock time). A tappable
 * channel name when we know the subscription. Empty when neither exists.
 */
export function metaLineHtml(ep) {
  const parts = [];
  const date = shownoteDateLabel(ep);
  if (date) parts.push(`<span>${escapeHtml(date)}</span>`);
  const show = ep.showTitle || ep.album || ep.artist;
  if (show) {
    const subId = resolveShownoteSubscriptionId(ep);
    parts.push(
      subId
        ? `<button type="button" class="channel-link sn-channel sn-show-name" data-sn-channel="${escapeHtml(
            subId
          )}" title="查看频道">${escapeHtml(show)}</button>`
        : `<span class="sn-show-name">${escapeHtml(show)}</span>`
    );
  }
  return parts.join(`<span class="sn-meta-sep" aria-hidden="true"> · </span>`);
}

/** Third header row: duration on its own line, same muted style as the first. */
export function durationLineHtml(ep) {
  const dur = resolveEpisodeDurationSec(ep);
  return dur ? escapeHtml(fmtSec(dur)) : "";
}

function setHidden(el, hidden) {
  if (!el) return;
  if (hidden) el.setAttribute("hidden", "");
  else el.removeAttribute("hidden");
}

function paintShownoteMeta(root, ep) {
  if (!root || !root.querySelector) return;
  const meta = root.querySelector(".sn-meta");
  if (meta) {
    const html = metaLineHtml(ep);
    meta.innerHTML = html;
    setHidden(meta, !html);
    const head = root.querySelector(".sn-head");
    if (head && head.classList) head.classList.toggle("sn-head--no-meta", !html);
    bindShownoteChannel(meta);
  }
  const durEl = root.querySelector(".sn-duration");
  if (durEl) {
    const dur = durationLineHtml(ep);
    durEl.innerHTML = dur;
    setHidden(durEl, !dur);
  }
}

function bindShownoteChannel(root) {
  if (!root) return;
  root.querySelectorAll("[data-sn-channel]").forEach((btn) => {
    if (btn.dataset.bound === "1") return;
    btn.dataset.bound = "1";
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const id = btn.getAttribute("data-sn-channel");
      if (!id) return;
      closeShowNote();
      void openChannelDialog(id);
    });
  });
}

function queueOpts() {
  const data = getData();
  return {
    queueIndex: buildQueueIndex(data.queueSongs),
    currentSongId: Playback.currentSongId(),
    queueSongs: data.queueSongs,
  };
}

function paintShownoteQueueFoot() {
  const foot = $("appModalFoot");
  if (!foot || !context) return;
  const opts = queueOpts();
  repaintQueueButtons(foot, opts.queueIndex, opts);
}

/** Flip the favourite foot control after a toggle (labels + aria-pressed). */
function paintShownoteFavoriteFoot() {
  const foot = $("appModalFoot");
  if (!foot || !context) return;
  const btn = foot.querySelector("[data-shownote-fav]");
  if (!btn) return;
  const favAct = shownoteFootActions(context, queueOpts()).find((a) => a.key === "favorite");
  if (!favAct) return;
  btn.setAttribute("aria-pressed", favAct.ariaPressed ? "true" : "false");
  btn.setAttribute("aria-label", favAct.ariaLabel);
  btn.title = favAct.title || favAct.ariaLabel;
  const full = btn.querySelector(".btn-label-full");
  const short = btn.querySelector(".btn-label-short");
  if (full) full.textContent = favAct.label;
  if (short) short.textContent = favAct.shortLabel;
}

/**
 * Optional duration enrich after paint. Never gates openModal.
 * Discarded when the user already closed or opened another episode.
 */
async function enrichShownoteDuration(ep, body, gen) {
  if (!ep || !ep.feedUrl || !ep.guid) return;
  if (resolveEpisodeDurationSec(ep)) return;
  try {
    const pr = await api.getProgressOne(ep.feedUrl, ep.guid);
    if (gen !== shownoteGen || context !== ep) return;
    const next = pr && pr.ok && pr.progress ? Number(pr.progress.durationSec) : NaN;
    if (!Number.isFinite(next) || next <= 0) return;
    ep.durationSec = next;
    paintShownoteMeta(body, ep);
    if (chaptersForShowNote(ep).length) paintShownoteChapters(body, ep);
  } catch (_) {
    /* progress lookup is optional */
  }
}

/**
 * Recover a slimmed-away ShowNote body from the store or one page of the
 * channel index. Never gates openModal.
 */
async function enrichShownoteBody(ep, body, gen) {
  if (!ep) return;
  if (noteBodyOf(ep).trim() || /<img\b/i.test(noteBodyOf(ep))) return;

  hydrateEpisodeFromStore(ep);
  if (noteBodyOf(ep).trim() || /<img\b/i.test(noteBodyOf(ep))) {
    if (gen !== shownoteGen || context !== ep) return;
    paintShownoteBody(body, ep);
    if (chaptersForShowNote(ep).length) paintShownoteChapters(body, ep);
    return;
  }

  let subId = ep.subscriptionId || "";
  if (!subId && ep.feedUrl) {
    const feed = normalizeFeedKey(ep.feedUrl);
    const match = (getData().subs || []).find((s) => s && normalizeFeedKey(s.url) === feed);
    if (match) subId = match.id;
  }
  if (!subId) {
    if (gen !== shownoteGen || context !== ep) return;
    ep.hasShowNote = false;
    paintShownoteBody(body, ep);
    return;
  }

  try {
    const key = episodeKey(ep.feedUrl, ep.guid);
    let found = null;
    let offset = 0;
    let exhausted = true;
    // Walk a few newest pages; deep-index tails stay optional until refresh.
    for (let page = 0; page < 4; page += 1) {
      const r = await api.getEpisodes(subId, { limit: 80, offset });
      if (gen !== shownoteGen || context !== ep) return;
      if (!r || !r.ok) {
        exhausted = true;
        break;
      }
      const batch = Array.isArray(r.episodes) ? r.episodes : [];
      found =
        batch.find((item) => item && episodeKey(item.feedUrl || ep.feedUrl, item.guid) === key) ||
        null;
      if (found) break;
      if (!r.hasMore) {
        exhausted = true;
        break;
      }
      exhausted = false;
      const next = Number(r.nextOffset);
      if (!Number.isFinite(next) || next <= offset) break;
      offset = next;
    }
    if (found && noteBodyOf(found)) {
      ep.showNote = found.showNote || found.description;
      ep.hasShowNote = true;
      if (found.durationSec != null && ep.durationSec == null) ep.durationSec = found.durationSec;
      const chaptersAdded = mergeChaptersFromFound(ep, found);
      paintShownoteBody(body, ep);
      if (chaptersAdded) paintShownoteChapters(body, ep);
    } else {
      // Only claim「暂无」when we finished the index (or failed); partial scans
      // must not clear hasShowNote and lie about a slim-cache hit.
      if (exhausted || found) ep.hasShowNote = false;
      paintShownoteBody(body, { ...ep, hasShowNote: false });
      if (found) {
        const chaptersAdded = mergeChaptersFromFound(ep, found);
        if (chaptersAdded) paintShownoteChapters(body, ep);
      }
    }
    paintShownoteMeta(body, ep);
  } catch (_) {
    if (gen !== shownoteGen || context !== ep) return;
    paintShownoteBody(body, { ...ep, hasShowNote: false });
  }
}

/** Open the ShowNote dialog for an episode. Never awaits network before paint. */
export function openShowNote(ep, opts = {}) {
  if (!ep) return;
  disposeShownoteQueueBindings();
  shownoteGen += 1;
  shownoteCommentsState = null;
  const gen = shownoteGen;
  hydrateEpisodeFromStore(ep);
  context = ep;
  const fromWaitlist = !!opts.fromWaitlist;

  // Seed duration from the row / progress blob before paint (no HTTP).
  const known = resolveEpisodeDurationSec(ep);
  if (known != null && (ep.durationSec == null || ep.durationSec === "")) {
    ep.durationSec = known;
  }

  const body = document.createElement("div");
  body.className = "sn-frame";

  // ShowNote content is untrusted feed HTML: always re-sanitize right before
  // rendering, even though the backend sanitized it at ingest time.
  const xyzEid = extractXiaoyuzhouEpisodeEid(ep);
  const initialCommentsHtml = xyzEid
    ? renderXiaoyuzhouCommentsHtml({
        eid: xyzEid,
        episodeUrl: xiaoyuzhouEpisodePageUrl(xyzEid),
        status: "loading",
        comments: [],
      })
    : "";

  const metaHtml = metaLineHtml(ep);
  const durationHtml = durationLineHtml(ep);
  const html =
    `<div class="sn-head${metaHtml ? "" : " sn-head--no-meta"}">` +
    `<div class="sn-meta"${metaHtml ? "" : " hidden"}>${metaHtml}</div>` +
    `<div class="sn-title" id="snTitle">${escapeHtml(ep.title || "未命名")}</div>` +
    `<div class="sn-duration"${durationHtml ? "" : " hidden"}>${durationHtml}</div>` +
    `</div>` +
    renderChaptersHtml(ep) +
    `<div class="sn-body" id="snBody">` +
    `<div class="sn-note-content" id="snNoteContent">` +
    renderShowNoteHtml(ep) +
    `</div>` +
    (xyzEid ? `<div class="sn-comments-slot" id="snComments">${initialCommentsHtml}</div>` : "") +
    `</div>`;
  body.innerHTML = html;
  bindShownoteChannel(body);
  bindShownoteChapters(body, ep);
  paintShownoteChaptersState(body, ep);

  const membership = queueOpts();
  const [playAct, queueAct, castAct, favAct] = shownoteFootActions(ep, {
    fromWaitlist,
    ...membership,
  });
  const queueAttrs = queueButtonAttrs(ep, membership.queueIndex, membership);
  const key = episodeKey(ep.feedUrl, ep.guid);

  openModal({
    // No visible「单集详情」bar: the shared head is hidden and × moves into
    // .sn-head. The dialog is named by the real episode title.
    title: "",
    contentHead: true,
    labelledBy: "snTitle",
    body,
    size: "wide",
    footClass: SHOWNNOTE_FOOT_CLASS,
    onClose: () => {
      disposeShownoteQueueBindings();
      context = null;
      shownoteCommentsState = null;
      shownoteGen += 1;
    },
    actions: [
      {
        ...playAct,
        onClick: () => {
          playEpisode(episodePayload(ep), { fromWaitlist });
        },
      },
      {
        ...queueAct,
        attrs: queueAttrs,
        dataset: {
          "shownote-queue": "1",
          ...(key ? { "queue-key": key } : {}),
          ...(ep.songId != null && ep.songId !== "" ? { "queue-song": String(ep.songId) } : {}),
          ...(queueAct.inQueue ? { "in-queue": "1" } : {}),
        },
        close: true,
        onClick: async (btn) => {
          const r = await toggleQueueMembership(ep, btn);
          paintShownoteQueueFoot();
          // Keep open after remove / blocked so the foot can flip in place.
          if (r && (r.blocked || r.removed || r.missing || r.already)) return true;
          return undefined;
        },
      },
      {
        ...castAct,
        onClick: () => castToSpeaker(ep.songId, { prepareIfMissing: ep }),
      },
      {
        ...favAct,
        dataset: { "shownote-fav": "1" },
        onClick: async (btn) => {
          await toggleFavorite(ep, btn);
          paintShownoteFavoriteFoot();
          return true;
        },
      },
    ],
  });

  unbindQueueRepaint = onQueueChange(() => {
    paintShownoteQueueFoot();
  });
  unbindPlayback = Playback.onChange(() => {
    paintShownoteQueueFoot();
    paintShownoteChaptersState(body, ep);
  });

  const snBody = body.querySelector("#snBody");
  if (snBody) snBody.scrollTop = 0;

  // Background enrich: note body (uiCache may have slimmed it) and duration.
  if (!noteBodyOf(ep).trim() && !/<img\b/i.test(noteBodyOf(ep))) {
    void enrichShownoteBody(ep, body, gen);
  }
  if (!resolveEpisodeDurationSec(ep)) {
    void enrichShownoteDuration(ep, body, gen);
  }
  if (xyzEid) {
    void loadShownoteComments(ep, body, gen, xyzEid);
  }
}

export function closeShowNote() {
  disposeShownoteQueueBindings();
  context = null;
  shownoteCommentsState = null;
  shownoteGen += 1;
  closeModal();
}

/** Currently open ShowNote episode (null when closed). */
export function currentShowNoteEpisode() {
  return context;
}
