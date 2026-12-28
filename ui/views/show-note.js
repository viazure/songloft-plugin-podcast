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
    return `<p class="muted">正在加载 ShowNote…</p>`;
  }
  return `<p class="muted">暂无 ShowNote。可在「订阅」中刷新该节目后再试。</p>`;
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

function paintShownoteBody(root, ep) {
  const snBody = root && root.querySelector ? root.querySelector("#snBody") : null;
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

/** Meta HTML with a tappable channel name when we know the subscription. */
export function metaLineHtml(ep) {
  const parts = [];
  const ms = ep.pubDateMs || (ep.pubDate ? Date.parse(ep.pubDate) : null);
  if (ms && Number.isFinite(ms)) parts.push(`<span>${escapeHtml(fmtTime(ms))}</span>`);
  const show = ep.showTitle || ep.album || ep.artist;
  if (show) {
    const subId = resolveShownoteSubscriptionId(ep);
    parts.push(
      subId
        ? `<button type="button" class="channel-link sn-channel" data-sn-channel="${escapeHtml(
            subId
          )}" title="查看频道">${escapeHtml(show)}</button>`
        : `<span>${escapeHtml(show)}</span>`
    );
  }
  const dur = resolveEpisodeDurationSec(ep);
  if (dur) parts.push(`<span>${escapeHtml(fmtSec(dur))}</span>`);
  return parts.join(`<span class="sn-meta-sep" aria-hidden="true"> · </span>`);
}

function paintShownoteMeta(root, ep) {
  const meta = root && root.querySelector ? root.querySelector(".sn-meta") : null;
  if (!meta) return;
  meta.innerHTML = metaLineHtml(ep);
  bindShownoteChannel(meta);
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
  const html =
    `<div class="sn-head">` +
    `<div class="sn-meta">${metaLineHtml(ep)}</div>` +
    `<div class="sn-title">${escapeHtml(ep.title || "ShowNote")}</div>` +
    `</div>` +
    renderChaptersHtml(ep) +
    `<div class="sn-body" id="snBody">` +
    renderShowNoteHtml(ep) +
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
    // Fixed short title on the left; the full episode title stays in .sn-title.
    title: "单集详情",
    body,
    size: "wide",
    footClass: SHOWNNOTE_FOOT_CLASS,
    onClose: () => {
      disposeShownoteQueueBindings();
      context = null;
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
}

export function closeShowNote() {
  disposeShownoteQueueBindings();
  context = null;
  shownoteGen += 1;
  closeModal();
}

/** Currently open ShowNote episode (null when closed). */
export function currentShowNoteEpisode() {
  return context;
}
