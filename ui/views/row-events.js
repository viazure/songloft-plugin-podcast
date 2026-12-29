/**
 * Row interaction wiring shared by every list view.
 *
 * Handles the common contract produced by `episodeRowHtml`:
 * cover/title tap → ShowNote, channel name → channel dialog, play button →
 * play/pause, `data-act` buttons, and the `data-more-act` popover items. Views
 * can override individual actions through the `handlers` map.
 *
 * Bindings are idempotent (`data-row-ev-bound`): lazy list patches must not
 * double-fire clicks on rows that were already wired.
 */

import { togglePopover, closePopovers } from "../lib/modal.js";
import { getData } from "../lib/store.js";
import { openSkipEditorModal, resolveSubscriptionIdForEpisode } from "../lib/skipEditor.js";
import {
  notify,
  playEpisode,
  toggleQueueMembership,
  toggleFavorite,
  castToSpeaker,
  episodePayload,
  pauseAndPersistProgress,
  toggleEpisodeCompleted,
} from "../lib/actions.js";
import * as Playback from "../lib/playback.js";
import { episodeSongId } from "../lib/playThrough.js";
import { openShowNote } from "./show-note.js";
import { openChannelDialog } from "./channel-dialog.js";
import { bindCoverFallbacks } from "../lib/rows.js";

async function defaultPlayToggle(ep, row, items, opts = {}) {
  const snap = Playback.get();
  const songId = episodeSongId(ep);
  const isCurrent = songId != null && snap.current && snap.current.songId === songId;
  if (
    isCurrent &&
    (snap.buffering === true || snap.phase === "play_request" || snap.phase === "preparing")
  ) {
    return;
  }
  const playOpts = { fromWaitlist: !!opts.fromWaitlist };
  if (isCurrent && snap.phase === "playing") {
    try {
      await pauseAndPersistProgress();
    } catch (e) {
      notify(String(e), "err");
    }
    return;
  }
  if (songId != null) {
    await playEpisode({ ...episodePayload(ep), songId, showTitle: ep.showTitle }, playOpts);
  } else {
    await playEpisode(episodePayload(ep), playOpts);
  }
}

function markBound(el) {
  if (!el || el.dataset.rowEvBound === "1") return false;
  el.dataset.rowEvBound = "1";
  return true;
}

/**
 * Resolve the episode for a control at click time so lazy reorder/insert can
 * update `data-idx` without rebinding every row.
 * @param {Element | null} el
 * @param {Array<object>} items
 */
export function episodeFromRow(el, items) {
  const row = el && el.closest ? el.closest("[data-row]") : null;
  if (!row || !Array.isArray(items)) return { ep: null, idx: -1, row };
  const songId = row.getAttribute("data-song-id");
  const feed = row.getAttribute("data-feed") || "";
  const guid = row.getAttribute("data-guid") || "";
  let idx = -1;
  if (songId) {
    const n = Number(songId);
    idx = items.findIndex((it) => {
      if (!it) return false;
      const id = it.songId != null ? it.songId : it.id;
      if (id == null) return false;
      if (Number.isFinite(n) && Number(id) === n) return true;
      return String(id) === String(songId);
    });
  }
  if (idx < 0 && (feed || guid)) {
    idx = items.findIndex(
      (it) => String((it && it.feedUrl) || "") === feed && String((it && it.guid) || "") === guid
    );
  }
  if (idx < 0) {
    const fallback = Number(row.getAttribute("data-idx"));
    if (Number.isFinite(fallback) && items[fallback]) idx = fallback;
  }
  return { ep: idx >= 0 ? items[idx] : null, idx, row };
}

/**
 * @param {HTMLElement} box
 * @param {Array<object>} items
 * @param {object} [handlers] extra/override handlers keyed by action name
 */
export function bindRowInteractions(box, items, handlers = {}) {
  if (!box) return;
  const playOpts = handlers.playOpts || {};
  const list = Array.isArray(items) ? items : [];
  bindCoverFallbacks(box);

  box.querySelectorAll("[data-title-tap]").forEach((btn) => {
    if (!markBound(btn)) return;
    btn.addEventListener("click", () => {
      const { ep } = episodeFromRow(btn, list);
      if (ep) openShowNote(ep, playOpts);
    });
    btn.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        const { ep } = episodeFromRow(btn, list);
        if (ep) openShowNote(ep, playOpts);
      }
    });
  });

  // Channel name → channel episode list.
  box.querySelectorAll("[data-channel-tap]").forEach((btn) => {
    if (!markBound(btn)) return;
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const { ep, idx } = episodeFromRow(btn, list);
      if (!ep) return;
      if (handlers.channel) return handlers.channel(ep, idx, btn);
      if (ep.subscriptionId) openChannelDialog(ep.subscriptionId);
    });
  });

  box.querySelectorAll("[data-play-btn]").forEach((btn) => {
    if (!markBound(btn)) return;
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const { ep, idx, row } = episodeFromRow(btn, list);
      if (!ep) return;
      if (handlers.play) return handlers.play(ep, idx, btn);
      await defaultPlayToggle(ep, row, list, playOpts);
    });
  });

  box.querySelectorAll("[data-act]").forEach((btn) => {
    if (!markBound(btn)) return;
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      closePopovers();
      const act = btn.getAttribute("data-act");
      const { ep, idx } = episodeFromRow(btn, list);
      if (handlers[act]) return handlers[act](ep, idx, btn);
      if (!ep) return;
      if (act === "queue") await toggleQueueMembership(ep, btn);
      else if (act === "fav") await toggleFavorite(ep, btn);
    });
  });

  box.querySelectorAll("[data-more-toggle]").forEach((btn) => {
    if (!markBound(btn)) return;
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      togglePopover(btn.closest(".more-wrap"));
    });
  });

  box.querySelectorAll("[data-more-act]").forEach((btn) => {
    if (!markBound(btn)) return;
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      closePopovers();
      const act = btn.getAttribute("data-more-act");
      const { ep, idx } = episodeFromRow(btn, list);
      if (handlers[act]) return handlers[act](ep, idx, btn);
      if (!ep) return;
      if (act === "queue") await toggleQueueMembership(ep, btn);
      else if (act === "cast") await castToSpeaker(ep.songId, { prepareIfMissing: ep });
      else if (act === "fav") await toggleFavorite(ep, null);
      else if (act === "toggle-completed") await toggleEpisodeCompleted(ep);
      else if (act === "skip") {
        const subId = resolveSubscriptionIdForEpisode(ep);
        if (!subId) {
          notify("这一集找不到所属频道，无法设置跳过片头片尾", "warn");
          return;
        }
        const sub = (getData().subs || []).find((s) => s && String(s.id) === subId) || null;
        const progressPos =
          ep.progress && ep.progress.positionSec != null ? ep.progress.positionSec : null;
        openSkipEditorModal({
          subscriptionId: subId,
          showTitle: (sub && sub.title) || ep.showTitle || "",
          skipIntroSec: sub && sub.skipIntroSec,
          skipOutroSec: sub && sub.skipOutroSec,
          // Queue/recent rows keep progress under ep.progress; history keeps it top-level.
          positionSec: progressPos != null ? progressPos : ep.positionSec != null ? ep.positionSec : null,
        });
      }
    });
  });
}
