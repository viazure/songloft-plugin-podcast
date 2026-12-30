/**
 * Shared list-row rendering + painting.
 *
 * Every playable row from any tab produces the same markup contract so a single
 * `paintRows()` pass can keep playback state and progress in sync across the
 * whole app:
 *
 *   <div data-row data-song-id data-duration data-progress='{...}'>
 *     [data-title-tap]   → opens ShowNote
 *     [data-now-badge]   → 「正在播放」badge
 *     [data-prog-slot]   → progress badge
 *     [data-play-btn]    → play / pause icon
 *   </div>
 */

import { escapeHtml } from "./dom.js";
import { icon, replaceIcon } from "./icons.js";
import {
  fmtSec,
  fmtTime,
  absoluteCoverUrl,
  colorFromString,
  progressRatio,
  resolveDurationSec,
  effectiveProgress,
} from "./format.js";
import { currentSongId, phaseLabel, liveProgressFor, get as getSnap } from "./playback.js";
import { playButtonLabel } from "./playThrough.js";
import { getData } from "./store.js";

/**
 * Progress badge.
 *
 * Default (更新 / 收藏 / 历史…): total duration on top, thin bar below when
 * mid-progress — width stays stable even for long `h:mm:ss` totals.
 * 「播客」列表 (`showPosition: true`): `pos / dur` + bar so the bookmark is exact.
 * Completed: duration + checkmark.
 *
 * @param {object|null|undefined} prog
 * @param {number|null|undefined} durationSec
 * @param {{ showPosition?: boolean }} [opts]
 */
export function progressBadgeHtml(prog, durationSec, opts = {}) {
  const showPosition = opts.showPosition === true;
  const healed = effectiveProgress(prog, durationSec);
  const dur = healed ? healed.durationSec : resolveDurationSec(null, durationSec);
  const durText = dur ? fmtSec(dur) : "";
  const pos = healed ? healed.positionSec : 0;
  if (healed && healed.completed) {
    return (
      `<span class="prog-badge done" title="已听完">` +
      (durText ? `<span class="t">${escapeHtml(durText)}</span>` : "") +
      `<span class="prog-check">${icon("checkCircle", 14)}</span>` +
      `</span>`
    );
  }
  const ratio = progressRatio(prog, durationSec);
  if (ratio > 0 && durText) {
    const pct = Math.max(2, Math.round(ratio * 100));
    const timeLabel = showPosition ? `${fmtSec(pos)} / ${durText}` : durText;
    return (
      `<span class="prog-badge" title="进度 ${pct}%">` +
      `<span class="t">${escapeHtml(timeLabel)}</span>` +
      `<span class="bar" style="--p:${pct}"><i></i></span>` +
      `</span>`
    );
  }
  return durText
    ? `<span class="prog-badge"><span class="t">${escapeHtml(durText)}</span></span>`
    : "";
}

/** Queue rows show pos/dur; other lists only show total + bar. */
export function progressBadgeOptsForRow(row) {
  if (!row) return {};
  if (row.classList && row.classList.contains("q-row")) return { showPosition: true };
  if (row.hasAttribute && row.hasAttribute("data-from-waitlist")) return { showPosition: true };
  return {};
}

/**
 * True when a row's episode should show「已听完」— manual mark, near-end, or a
 * sticky completed flag with no trustworthy mid-track position.
 */
export function episodeIsCompleted(ep) {
  if (!ep) return false;
  const prog =
    ep.progress ||
    (ep.positionSec !== undefined || ep.completed !== undefined
      ? {
          positionSec: ep.positionSec,
          durationSec: ep.durationSec,
          completed: ep.completed,
          manualCompleted: ep.manualCompleted,
          manualUncompleted: ep.manualUncompleted,
        }
      : null);
  const dur = ep.durationSec != null ? ep.durationSec : ep.duration;
  const healed = effectiveProgress(prog, dur);
  return !!(healed && healed.completed);
}

/**
 * Rewrite a row's「更多」completion item in place (label, tooltip and icon).
 * Signature-stable lists keep their rows, so the item written at paint time
 * would otherwise keep showing a stale「取消已听完」/「标记已听完」.
 */
export function paintCompletionMenuOnRow(row, completed) {
  if (!row || typeof row.querySelectorAll !== "function") return;
  const label = completed ? "取消已听完" : "标记已听完";
  const iconName = completed ? "checkCircle" : "check";
  row.querySelectorAll('[data-more-act="toggle-completed"]').forEach((btn) => {
    const span = btn.querySelector("span:not(.ico)");
    const stale = !!span && span.textContent !== label;
    if (stale) span.textContent = label;
    if (btn.getAttribute("title") !== label) btn.setAttribute("title", label);
    if (stale) replaceIcon(btn, iconName, 14);
  });
}

/** 「更多」item for 标记已听完 / 取消已听完. */
export function completionMenuItem(ep, idx) {
  const completed = episodeIsCompleted(ep);
  return {
    key: "toggle-completed",
    label: completed ? "取消已听完" : "标记已听完",
    iconName: completed ? "checkCircle" : "check",
    attrs: `data-idx="${idx}"`,
  };
}

/** Cover image, or a coloured initial when no absolute url is available. */
export function coverHtml(url, title, cls) {
  const klass = cls || "ep-cover";
  const abs = absoluteCoverUrl(url);
  const letterSrc = String(title || "?").trim();
  const letter = letterSrc.charAt(0).toUpperCase() || "?";
  const color = colorFromString(letterSrc === "?" ? "" : letterSrc);
  if (abs) {
    return (
      `<img class="${klass}" src="${escapeHtml(abs)}" alt="" loading="lazy" referrerpolicy="no-referrer" ` +
      `data-cover data-cover-letter="${escapeHtml(letter)}" data-cover-color="${escapeHtml(color)}" />`
    );
  }
  return (
    `<div class="cover-ph ${klass === "ep-cover" ? "" : klass}" ` +
    `style="background:${color}">${escapeHtml(letter)}</div>`
  );
}

/** Replace broken cover <img> nodes with the letter placeholder. */
export function bindCoverFallbacks(root) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  root.querySelectorAll("img[data-cover]").forEach((img) => {
    if (img.dataset.coverBound === "1") return;
    img.dataset.coverBound = "1";
    const fail = () => {
      if (!img || !img.parentNode) return;
      const letter = img.getAttribute("data-cover-letter") || "?";
      const color = img.getAttribute("data-cover-color") || colorFromString("");
      const ph = (img.ownerDocument || document).createElement("div");
      ph.className = "cover-ph";
      if (img.classList.contains("sub-card__cover")) ph.classList.add("sub-card__cover");
      else if (img.classList.contains("ep-cover")) {
        /* keep square size via .cover-ph rules next to .ep-cover */
      }
      ph.setAttribute("aria-hidden", "true");
      ph.style.background = color;
      ph.textContent = letter;
      img.replaceWith(ph);
    };
    img.addEventListener("error", fail);
    if (img.complete && !(Number(img.naturalWidth) > 0) && img.currentSrc) fail();
  });
}

export function showNoteAvailable(ep) {
  if (!ep) return false;
  if (ep.hasShowNote === true) return true;
  const note = ep.showNote || ep.description || "";
  if (!note) return false;
  const text = String(note).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return !!text || /<img\b/i.test(String(note));
}

function rowDataset(ep) {
  const attrs = [];
  if (ep.songId != null && String(ep.songId) !== "") {
    const n = Number(ep.songId);
    const val = Number.isFinite(n) ? String(n) : escapeHtml(String(ep.songId));
    attrs.push(`data-song-id="${val}"`);
  }
  if (ep.feedUrl) attrs.push(`data-feed="${escapeHtml(ep.feedUrl)}"`);
  if (ep.guid) attrs.push(`data-guid="${escapeHtml(ep.guid)}"`);
  const dur = ep.durationSec || (ep.progress && ep.progress.durationSec) || null;
  if (dur) attrs.push(`data-duration="${Number(dur)}"`);
  if (ep.progress) attrs.push(`data-progress="${escapeHtml(JSON.stringify(ep.progress))}"`);
  return attrs.join(" ");
}

/**
 * Prefer in-memory「播客」progress over the row's data-progress attribute.
 * Signature-stable list renders skip DOM rebuilds, so the attribute can lag
 * leave/flush writes in getData().queueSongs — paint must follow memory.
 */
function progressBaseForRow(row, songId) {
  if (songId != null && Number.isFinite(Number(songId))) {
    const songs = getData().queueSongs || [];
    const hit = songs.find((s) => s && Number(s.id) === Number(songId));
    if (hit && hit.progress) return hit.progress;
  }
  return readRowProgress(row);
}

function readRowProgress(row) {
  const raw = row.getAttribute("data-progress");
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Render one episode row.
 *
 * @param {object} ep
 * @param {number} idx
 * @param {object} [opts]
 * @param {boolean} [opts.showDate]
 * @param {string}  [opts.extraClass]
 * @param {string}  [opts.leadHtml]  leading slot (drag handle / checkbox)
 * @param {Array<{act:string,iconName:string,title:string,attrs?:string,cls?:string}>} [opts.actions]
 * @param {string}  [opts.moreHtml]  trailing「更多」popover markup
 * @param {boolean} [opts.channelLink] make the channel name open the show
 * @param {string}  [opts.coverHtml]   optional pre-rendered cover (history chain)
 * @param {boolean} [opts.pending]     loading placeholder in the queue
 * @param {boolean} [opts.showPosition] progress badge shows `pos / dur` (「播客」列表)
 */
/** Date part only (2026/12/20), no clock time. */
function channelDateLabel(dateMs) {
  const label = fmtTime(dateMs);
  if (!label || label === "—") return "";
  return String(label).split(" ")[0] || "";
}

/**
 * Channel dialog meta: 日期 · 时长. The date is not wrapped in hide-sm,
 * so it stays visible on phones. Duration keeps the existing progress badge
 * (progress bar / 已听完 check).
 */
function channelDateDurationHtml(ep, dateMs, showDate, prog, showPosition) {
  const date = showDate ? channelDateLabel(dateMs) : "";
  const dur = progressBadgeHtml(prog, ep.durationSec, { showPosition });
  const parts = [];
  if (date) parts.push(`<span class="ep-date">${escapeHtml(date)}</span>`);
  if (date && dur) parts.push(`<span class="dot" aria-hidden="true">·</span>`);
  // Always present so live progress repaints can find the slot.
  parts.push(`<span data-prog-slot>${dur}</span>`);
  return parts.join("");
}

export function episodeRowHtml(ep, idx, opts = {}) {
  const snap = getSnap();
  const playingId = currentSongId(snap);
  const isCurrent = ep.songId != null && playingId === ep.songId;
  const prog = isCurrent
    ? liveProgressFor({ id: ep.songId, progress: ep.progress, duration: ep.durationSec }, snap)
    : ep.progress;
  const label = phaseLabel(snap.phase);
  const dateMs = ep.pubDateMs || (ep.pubDate ? Date.parse(ep.pubDate) : null);
  const showDate = opts.showDate !== false && dateMs && Number.isFinite(dateMs);
  const pending = !!opts.pending;
  const isPlaying = isCurrent && snap.phase === "playing";
  const activeCurrent =
    isCurrent &&
    (ep.songId == null ||
      (snap.current && snap.current.songId != null && Number(snap.current.songId) === Number(ep.songId)));
  const isBuffering =
    !pending &&
    activeCurrent &&
    (snap.buffering === true || snap.phase === "play_request" || snap.phase === "preparing");
  const playIcon = isPlaying ? "pause" : "play";
  const playLabel = playButtonLabel({
    isCurrent,
    phase: snap.phase,
    pending,
    fromWaitlist: !!opts.fromWaitlist,
    buffering: isBuffering,
  });
  const statusLabel = isBuffering ? "正在缓冲" : label;

  const lead = opts.leadHtml || "";
  const fromWaitlist = !!opts.fromWaitlist;
  const showPosition =
    opts.showPosition === true || fromWaitlist || /\bq-row\b/.test(String(opts.extraClass || ""));
  const headGrid = lead ? "ep-head q-head" : "ep-head";

  // Cover + title → episode details; channel name → channel (when enabled).
  const channelAttr = opts.channelLink ? `data-channel-tap data-idx="${idx}"` : "";
  const titleAttr = `data-title-tap data-idx="${idx}"`;
  const art = opts.coverHtml || coverHtml(ep.coverUrl, ep.title || ep.showTitle);
  const cover =
    `<button type="button" class="cover-btn" ${titleAttr} title="查看详情">` +
    art +
    `</button>`;
  // Channel dialog rows drop the repeated show name and read「日期 · 时长」.
  const dateDuration = opts.dateDurationMeta === true;
  const showName = dateDuration
    ? ""
    : ep.showTitle
    ? opts.channelLink
      ? `<button type="button" class="channel-link" ${channelAttr}>${escapeHtml(ep.showTitle)}</button>`
      : `<span>${escapeHtml(ep.showTitle)}</span>`
    : "";

  const actions = (opts.actions || [])
    .map(
      (a) =>
        `<button type="button" class="icon-btn ${a.cls || ""}" data-act="${a.act}" data-idx="${idx}" ` +
        `title="${escapeHtml(a.title)}" ${a.attrs || ""}>${icon(a.iconName, 16)}</button>`
    )
    .join("");

  return (
    `<div class="ep-row${isCurrent ? " is-current" : ""}${pending ? " is-pending" : ""}${opts.extraClass ? " " + opts.extraClass : ""}" ` +
    `data-row data-idx="${idx}" ${pending ? 'aria-busy="true" ' : ""}${fromWaitlist ? 'data-from-waitlist="1" ' : ""}${rowDataset(ep)}>` +
    `<div class="${headGrid}">` +
    lead +
    cover +
    `<div>` +
    `<button type="button" class="ep-title--tap" data-title-tap data-idx="${idx}" title="查看详情">` +
    `${escapeHtml(ep.title || "未命名")}</button>` +
    `<div class="meta-line">` +
    showName +
    (pending
      ? `<span class="q-pending">正在加入…</span>`
      : dateDuration
        ? channelDateDurationHtml(ep, dateMs, showDate, prog, showPosition) +
          `<span data-now-badge ${isCurrent && statusLabel ? "" : "hidden"}>${escapeHtml(isCurrent ? statusLabel : "")}</span>`
        : `<span data-now-badge ${isCurrent && statusLabel ? "" : "hidden"}>${escapeHtml(isCurrent ? statusLabel : "")}</span>` +
          `<span data-prog-slot>${progressBadgeHtml(prog, ep.durationSec, { showPosition })}</span>` +
          (showDate ? `<span class="hide-sm">${escapeHtml(fmtTime(dateMs))}</span>` : "")) +
    `</div>` +
    `</div>` +
    `</div>` +
    `<div class="actions-row">` +
    `<button type="button" class="icon-btn icon-btn--play${isBuffering ? " is-buffering" : ""}" data-play-btn data-idx="${idx}" title="${playLabel}" aria-label="${playLabel}"${pending ? " disabled" : ""}${isBuffering ? ' aria-busy="true" aria-disabled="true"' : ""}>` +
    `${pending || isBuffering ? '<span class="q-spinner" aria-hidden="true"></span>' : icon(playIcon, 16)}</button>` +
    actions +
    (opts.moreHtml || "") +
    `</div>` +
    `</div>`
  );
}

/**
 * Popover markup for「更多」.
 *
 * Every item keeps `data-more-act`, so its click path is unchanged even when the
 * control reports「已在「播客」列表」. Blocked remove (current song) is expressed
 * with `aria-disabled` (inside `attrs`) instead of a native `disabled` attribute,
 * which keeps the item keyboard reachable and able to show its tooltip / toast.
 */
export function moreMenuHtml(items, wrapKey) {
  const body = items
    .map((it) => {
      const label = escapeHtml(it.label);
      const cls = it.danger ? "danger-text" : "";
      return (
        `<button type="button" class="${cls}" data-more-act="${escapeHtml(it.key)}" ` +
        `title="${label}" ${it.attrs || ""}>` +
        (it.iconName ? icon(it.iconName, 14) : "") +
        `<span>${label}</span></button>`
      );
    })
    .join("");
  return (
    `<div class="more-wrap" data-more-wrap="${escapeHtml(String(wrapKey))}">` +
    `<button type="button" class="icon-btn" data-more-toggle title="更多">${icon("moreHorizontal", 16)}</button>` +
    `<div class="more-menu">${body}</div>` +
    `</div>`
  );
}

/**
 * Update only the playing row's progress badge from the last host-synced
 * snapshot. Other rows stay as bookmarks — no full-list thrash every tick.
 * Actual position changes come from host state events / the 1s host poll.
 */
export function paintPlayingRowProgress(snap) {
  const current = snap || getSnap();
  if (current.phase !== "playing") return;
  const playingId = currentSongId(current);
  if (playingId == null) return;

  document.querySelectorAll("[data-row]").forEach((row) => {
    const rawId = row.getAttribute("data-song-id");
    const songId = rawId != null ? Number(rawId) : null;
    if (songId == null || songId !== playingId) return;
    const slot = row.querySelector("[data-prog-slot]");
    if (!slot) return;
    const dur = Number(row.getAttribute("data-duration")) || null;
    const base = progressBaseForRow(row, songId);
    const prog = liveProgressFor({ id: songId, progress: base, duration: dur }, current);
    if (prog || dur) slot.innerHTML = progressBadgeHtml(prog, dur, progressBadgeOptsForRow(row));
  });
}

/** Repaint the current row while playing; direction changes come from host sync. */
let rowProgressTick = null;
function ensureRowProgressTick(phase) {
  if (phase === "playing") {
    if (rowProgressTick != null) return;
    rowProgressTick = setInterval(() => {
      const snap = getSnap();
      if (snap.phase !== "playing") {
        clearInterval(rowProgressTick);
        rowProgressTick = null;
        return;
      }
      paintPlayingRowProgress(snap);
    }, 250);
    return;
  }
  if (rowProgressTick != null) {
    clearInterval(rowProgressTick);
    rowProgressTick = null;
  }
}

/**
 * Repaint every playable row from the current snapshot, so all tabs stay in sync.
 */
export function paintRows(snap) {
  const current = snap || getSnap();
  const playingId = currentSongId(current);
  const label = phaseLabel(current.phase);
  const cur = current.current || {};
  const curFeed = cur.feedUrl ? String(cur.feedUrl) : "";
  const curGuid = cur.guid ? String(cur.guid) : "";

  document.querySelectorAll("[data-row]").forEach((row) => {
    const rawId = row.getAttribute("data-song-id");
    const songId = rawId != null ? Number(rawId) : null;
    const rowFeed = row.getAttribute("data-feed") || "";
    const rowGuid = row.getAttribute("data-guid") || "";

    // Song id is authoritative for "now playing". feed+guid only styles rows that
    // are not prepared yet — never drive live progress overlay (that caused the
    // previous row's badge to pick up the newly selected track's clock).
    const idMatch = songId != null && playingId != null && playingId === songId;
    const feedMatch = !!(curFeed && curGuid && rowFeed === curFeed && rowGuid === curGuid);
    const isCurrent = idMatch || (!idMatch && feedMatch && (songId == null || playingId == null));
    const pending = row.classList.contains("is-pending");
    const activeCurrent =
      isCurrent &&
      (songId == null ||
        (cur.songId != null && Number(cur.songId) === Number(songId)));
    const isBuffering =
      activeCurrent &&
      !pending &&
      (current.buffering === true ||
        current.phase === "play_request" ||
        current.phase === "preparing");

    row.classList.toggle("is-current", !!isCurrent);

    const badge = row.querySelector("[data-now-badge]");
    if (badge) {
      const text = isCurrent ? (isBuffering ? "正在缓冲" : label) : "";
      badge.hidden = !text;
      badge.textContent = text;
    }

    const playBtn = row.querySelector("[data-play-btn]");
    if (playBtn) {
      const iconName = isCurrent && current.phase === "playing" ? "pause" : "play";
      const fromWaitlist = row.hasAttribute("data-from-waitlist");
      const playLabel = playButtonLabel({
        isCurrent,
        phase: current.phase,
        pending,
        fromWaitlist,
        buffering: isBuffering,
      });
      playBtn.classList.toggle("is-buffering", !!isBuffering);
      if (!pending) {
        playBtn.innerHTML = isBuffering
          ? '<span class="q-spinner" aria-hidden="true"></span>'
          : icon(iconName, 16);
      }
      if (isBuffering) {
        playBtn.setAttribute("aria-busy", "true");
        playBtn.setAttribute("aria-disabled", "true");
      } else {
        playBtn.removeAttribute("aria-busy");
        playBtn.removeAttribute("aria-disabled");
      }
      playBtn.title = playLabel;
      playBtn.setAttribute("aria-label", playLabel);
    }

    const slot = row.querySelector("[data-prog-slot]");
    if (!slot) return;
    const dur = Number(row.getAttribute("data-duration")) || null;
    const base = progressBaseForRow(row, songId);
    // Live overlay only when this row's song id is the host current — never via
    // stale feed+guid while another songId is already playing.
    const prog = idMatch
      ? liveProgressFor({ id: songId, progress: base, duration: dur }, current)
      : base;
    if (prog) {
      try {
        row.setAttribute("data-progress", JSON.stringify(prog));
      } catch (_) {
        /* ignore */
      }
    }
    if (prog || dur) slot.innerHTML = progressBadgeHtml(prog, dur, progressBadgeOptsForRow(row));
  });

  ensureRowProgressTick(current.phase);
}
