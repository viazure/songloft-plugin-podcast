/**
 * Membership of an episode in the fixed「播客」playlist (the podcast queue).
 *
 * Answers one question for the *existing*「加入「播客」列表」buttons: is this episode
 * already in the queue? Membership is matched by song id when the row has one,
 * and by feedUrl+guid otherwise (a row that has never been prepared has no id).
 *
 * Deliberately narrow: it never merges playlist entry points, never rewrites
 * the global icon set, and never mutates the episode or the queue. The
 * already-in-queue control swaps to the checklist icon (`listChecks`) so it
 * is visually distinct from「加入「播客」列表」(`listPlus`).
 *
 * Clicking an already-in control removes the episode (unless it is the host's
 * current song — including paused). Only that blocked case uses `aria-disabled`
 * (not the native `disabled` attribute), so labels / keyboard / focus keep
 * working on every other already-in control.
 */

import { replaceIcon } from "./icons.js";

/** Feed urls differ by trailing slash / case; compare loosely. */
export function normalizeFeedKey(url) {
  return String(url || "")
    .trim()
    .replace(/\/+$/, "")
    .toLowerCase();
}

/** `feedUrl::guid` key, or "" when the episode has no usable identity. */
export function episodeKey(feedUrl, guid) {
  const feed = normalizeFeedKey(feedUrl);
  const g = String(guid || "").trim();
  if (!feed || !g) return "";
  return `${feed}::${g}`;
}

/**
 * Index one queue snapshot.
 *
 * @param {Array<{ id?: number, feedUrl?: string | null, guid?: string | null }>} queueSongs
 * @returns {{ ids: Set<number>, keys: Set<string> }}
 */
export function buildQueueIndex(queueSongs) {
  const ids = new Set();
  const keys = new Set();
  for (const song of Array.isArray(queueSongs) ? queueSongs : []) {
    if (!song || song.pending) continue;
    const id = Number(song.id);
    if (Number.isFinite(id)) ids.add(id);
    const key = episodeKey(song.feedUrl, song.guid);
    if (key) keys.add(key);
  }
  return { ids, keys };
}

/** @param {{ songId?: number | null, feedUrl?: string, guid?: string }} ep */
export function isInPodcastQueue(ep, index) {
  if (!ep || !index) return false;
  const rawId = ep.songId;
  const songId = rawId == null || rawId === "" ? null : Number(rawId);
  if (songId != null && Number.isFinite(songId) && index.ids.has(songId)) return true;
  const key = episodeKey(ep.feedUrl, ep.guid);
  return !!key && index.keys.has(key);
}

/**
 * Resolve the playlist song id for an episode from the live queue.
 * Prefers `ep.songId`; otherwise matches feedUrl+guid.
 *
 * @param {{ songId?: number | null, feedUrl?: string, guid?: string } | null | undefined} ep
 * @param {Array<{ id?: number, feedUrl?: string | null, guid?: string | null, pending?: boolean }> | null | undefined} queueSongs
 * @returns {number | null}
 */
export function resolveQueueSongId(ep, queueSongs) {
  if (!ep) return null;
  const rawId = ep.songId;
  if (rawId != null && rawId !== "") {
    const id = Number(rawId);
    if (Number.isFinite(id)) return id;
  }
  const key = episodeKey(ep.feedUrl, ep.guid);
  if (!key) return null;
  for (const song of Array.isArray(queueSongs) ? queueSongs : []) {
    if (!song || song.pending) continue;
    if (episodeKey(song.feedUrl, song.guid) !== key) continue;
    const id = Number(song.id);
    if (Number.isFinite(id)) return id;
  }
  return null;
}

/**
 * Whether this episode is the song the host is currently pointing at
 * (playing or paused). Used to block remove-from-queue.
 */
export function isCurrentQueueEpisode(ep, currentSongId, queueSongs) {
  if (currentSongId == null || currentSongId === "") return false;
  const playingId = Number(currentSongId);
  if (!Number.isFinite(playingId)) return false;
  const resolved = resolveQueueSongId(ep, queueSongs);
  return resolved != null && resolved === playingId;
}

export const QUEUE_ADD_LABEL = "加入「播客」列表";
export const QUEUE_IN_LABEL = "已在「播客」列表";
export const QUEUE_ADD_ICON = "listPlus";
export const QUEUE_IN_ICON = "listChecks";

/**
 * Descriptor for a queue toggle control. The label drives the tooltip /
 * aria-label as well, so the visible and announced state cannot drift apart.
 *
 * `ariaDisabled` is true only when the episode is in the queue *and* is the
 * host's current song (cannot be removed). Other already-in controls stay
 * clickable so a second tap removes them.
 *
 * @param {{ songId?: number | null, feedUrl?: string, guid?: string }} ep
 * @param {{ ids: Set<number>, keys: Set<string> }} index
 * @param {{ currentSongId?: number | null, queueSongs?: Array<object> }} [opts]
 */
export function queueButtonState(ep, index, opts = {}) {
  const inQueue = isInPodcastQueue(ep, index);
  const removeBlocked =
    inQueue && isCurrentQueueEpisode(ep, opts.currentSongId, opts.queueSongs);
  return {
    inQueue,
    removeBlocked,
    label: inQueue ? QUEUE_IN_LABEL : QUEUE_ADD_LABEL,
    iconName: inQueue ? QUEUE_IN_ICON : QUEUE_ADD_ICON,
    ariaPressed: inQueue,
    ariaDisabled: removeBlocked,
  };
}

function escapeAttr(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Attributes for an inline icon button rendered by `episodeRowHtml`.
 * `data-queue-song` / `data-queue-key` let `repaintQueueButtons` update the
 * button in place when the queue changes without a full view re-render.
 */
export function queueButtonAttrs(ep, index, opts = {}) {
  return queueMarkers(ep, index, opts);
}

/**
 * Attributes for a 更多 menu item. It keeps `data-more-act` (so the existing
 * click path still runs) and carries the same queue markers, so the item is
 * repainted in place rather than requiring a re-render.
 */
export function queueMenuAttrs(ep, index, idx, opts = {}) {
  const bits = [`data-idx="${idx}"`, queueMarkers(ep, index, opts)];
  return bits.join(" ");
}

function queueMarkers(ep, index, opts = {}) {
  const state = queueButtonState(ep, index, opts);
  const rawId = ep && ep.songId;
  const songId = rawId == null || rawId === "" ? NaN : Number(rawId);
  const key = episodeKey(ep && ep.feedUrl, ep && ep.guid);
  const bits = [
    `aria-pressed="${state.ariaPressed ? "true" : "false"}"`,
    `aria-disabled="${state.ariaDisabled ? "true" : "false"}"`,
    `title="${state.label}"`,
  ];
  if (Number.isFinite(songId)) bits.push(`data-queue-song="${songId}"`);
  if (key) bits.push(`data-queue-key="${escapeAttr(key)}"`);
  if (state.inQueue) bits.push('data-in-queue="1"');
  return bits.join(" ");
}

/**
 * Repaint already-rendered queue controls against a fresh queue snapshot.
 * Safe with a missing root; never re-renders the list.
 *
 * @param {ParentNode | null} root
 * @param {{ ids: Set<number>, keys: Set<string> }} index
 * @param {{ currentSongId?: number | null, queueSongs?: Array<object> }} [opts]
 * @returns {number} number of controls updated
 */
export function repaintQueueButtons(root, index, opts = {}) {
  if (!root || typeof root.querySelectorAll !== "function" || !index) return 0;
  const playingId =
    opts.currentSongId == null || opts.currentSongId === ""
      ? null
      : Number(opts.currentSongId);
  const queueSongs = opts.queueSongs;
  let updated = 0;
  root.querySelectorAll("[data-queue-song], [data-queue-key]").forEach((btn) => {
    const songAttr = btn.getAttribute("data-queue-song");
    const keyAttr = btn.getAttribute("data-queue-key") || "";
    const songId = songAttr != null && songAttr !== "" ? Number(songAttr) : null;
    const inQueue =
      (songId != null && Number.isFinite(songId) && index.ids.has(songId)) ||
      (!!keyAttr && index.keys.has(keyAttr));
    const epStub = {
      songId: Number.isFinite(songId) ? songId : null,
      feedUrl: keyAttr.includes("::") ? keyAttr.split("::")[0] : "",
      guid: keyAttr.includes("::") ? keyAttr.slice(keyAttr.indexOf("::") + 2) : "",
    };
    // Prefer the live song id on the button; fall back to key match via queueSongs.
    let removeBlocked = false;
    if (inQueue && playingId != null && Number.isFinite(playingId)) {
      if (songId != null && Number.isFinite(songId) && songId === playingId) {
        removeBlocked = true;
      } else if (queueSongs) {
        removeBlocked = isCurrentQueueEpisode(epStub, playingId, queueSongs);
      } else if (keyAttr) {
        // Without queueSongs, only song-id equality can block.
        removeBlocked = false;
      }
    }
    const label = inQueue ? QUEUE_IN_LABEL : QUEUE_ADD_LABEL;
    const iconName = inQueue ? QUEUE_IN_ICON : QUEUE_ADD_ICON;

    btn.setAttribute("aria-pressed", inQueue ? "true" : "false");
    btn.setAttribute("aria-disabled", removeBlocked ? "true" : "false");
    if (inQueue) btn.setAttribute("data-in-queue", "1");
    else btn.removeAttribute("data-in-queue");
    btn.setAttribute("title", label);
    btn.classList.toggle("is-in-queue", inQueue);
    replaceIcon(btn, iconName);

    // 更多 menu items carry a visible label span. Icon buttons wrap the SVG
    // in <span class="ico"> — overwriting that replaces the icon with
    // wrapped label text inside a fixed-size button.
    const span = btn.querySelector("span:not(.ico)");
    if (span) span.textContent = label;

    // Shownote foot keeps dual full/short labels.
    const full = btn.querySelector(".btn-label-full");
    const short = btn.querySelector(".btn-label-short");
    if (full) full.textContent = label;
    if (short) short.textContent = inQueue ? "已在列表" : "加入列表";
    if (full || short) {
      btn.setAttribute("aria-label", label);
    }

    updated += 1;
  });
  return updated;
}

/** True when a queue control currently reports "already added". */
export function queueControlIsInQueue(btn) {
  return !!btn && btn.getAttribute("data-in-queue") === "1";
}
