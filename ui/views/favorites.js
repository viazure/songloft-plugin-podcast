/** 「收藏」view with instant client-side search. */

import { $, escapeHtml } from "../lib/dom.js";
import { matchesQuery } from "../lib/format.js";
import { getData } from "../lib/store.js";
import { episodeRowHtml, moreMenuHtml, completionMenuItem } from "../lib/rows.js";
import {
  buildQueueIndex,
  queueButtonAttrs,
  queueButtonState,
  repaintQueueButtons,
} from "../lib/queueMembership.js";
import * as Playback from "../lib/playback.js";
import { bindRowInteractions } from "./row-events.js";
import { closePopovers } from "../lib/modal.js";
import { onQueueChange, toggleFavorite, notify } from "../lib/actions.js";
import { api } from "../lib/api.js";
import { downloadOrCopyExport } from "../lib/exportDownload.js";

let query = "";

function filtered(items) {
  if (!query.trim()) return items;
  return items.filter(
    (ep) => matchesQuery(ep.title, query) || matchesQuery(ep.showTitle, query)
  );
}

function membershipOpts() {
  const data = getData();
  return {
    currentSongId: Playback.currentSongId(),
    queueSongs: data.queueSongs,
  };
}

export function renderFavorites() {
  const box = $("favList");
  if (!box) return;
  const all = getData().favorites || [];
  if (!all.length) {
    box.innerHTML = '<div class="empty">还没有收藏。在「更新」里点星标即可。</div>';
    syncClearButton();
    return;
  }

  const items = filtered(all);
  if (!items.length) {
    box.innerHTML = `<div class="empty">没有匹配「${escapeHtml(query)}」的收藏。</div>`;
    syncClearButton();
    return;
  }
  const qOpts = membershipOpts();
  const queueIndex = buildQueueIndex(qOpts.queueSongs);

  box.innerHTML = items
    .map((ep, idx) => {
      const queueState = queueButtonState(ep, queueIndex, qOpts);
      // Queue membership is the inline icon only; 更多 keeps cast / unfav.
      const more = moreMenuHtml(
        [
          { key: "cast", label: "投放到音箱", iconName: "speaker", attrs: `data-idx="${idx}"` },
          completionMenuItem(ep, idx),
          { key: "unfav", label: "取消收藏", iconName: "star", danger: true, attrs: `data-idx="${idx}"` },
        ],
        "fav-" + idx
      );
      return episodeRowHtml(ep, idx, {
        showDate: false,
        channelLink: true,
        actions: [
          {
            act: "queue",
            iconName: queueState.iconName,
            title: queueState.label,
            cls: queueState.inQueue ? "is-in-queue" : "",
            attrs: queueButtonAttrs(ep, queueIndex, qOpts),
          },
        ],
        moreHtml: more,
      });
    })
    .join("");

  bindRowInteractions(box, items, {
    unfav: async (ep) => {
      closePopovers();
      if (!ep) return;
      await toggleFavorite({ ...ep, favorited: true }, null);
      renderFavorites();
    },
  });
  syncClearButton();
}

function syncClearButton() {
  const clear = $("favSearchClear");
  if (clear) clear.classList.toggle("hidden", !query.trim());
}

/** Export every favourite (ignores the current search), falling back to copy. */
async function exportFavorites() {
  try {
    const r = await api.exportFavorites();
    if (!r || !r.ok) {
      notify("导出失败", "err");
      return;
    }
    if (!r.count) {
      notify("还没有可导出的收藏", "warn");
      return;
    }
    const stamp = String(r.exportedAt || new Date().toISOString()).slice(0, 10).replace(/-/g, "");
    await downloadOrCopyExport({
      content: JSON.stringify(
        { ok: true, count: r.count, exportedAt: r.exportedAt, items: r.items || [] },
        null,
        2
      ),
      filename: `podcast-favorites-${stamp}.json`,
      mimeType: "application/json;charset=utf-8",
      title: "导出全部收藏",
      successMessage: "已导出全部收藏",
    });
  } catch (_) {
    notify("导出失败", "err");
  }
}

/** In-place queue button state (no re-render). */
let unbindQueueRepaint = null;
export function bindFavoritesQueueState() {
  if (unbindQueueRepaint) return;
  unbindQueueRepaint = onQueueChange((index, opts) => {
    const box = $("favList");
    if (!box) return;
    repaintQueueButtons(box, index, opts);
  });
}

export function bindFavoritesToolbar() {
  const input = $("favSearch");
  const clear = $("favSearchClear");
  const exportBtn = $("btnFavoritesExport");
  if (exportBtn) exportBtn.addEventListener("click", exportFavorites);
  if (!input) return;
  input.addEventListener("input", () => {
    query = input.value;
    renderFavorites();
  });
  if (clear) {
    clear.addEventListener("click", () => {
      query = "";
      input.value = "";
      renderFavorites();
      input.focus();
    });
  }
}

export function getFavoritesQuery() {
  return query;
}
