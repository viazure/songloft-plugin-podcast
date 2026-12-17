/** 「历史」tab（页内标题「收听历史」）: 你听过的记录，不是频道新上架. */

import { $, escapeHtml, setHidden } from "../lib/dom.js";
import { matchesQuery, isNearEnd } from "../lib/format.js";
import { getData } from "../lib/store.js";
import { enrichHistoryEntry } from "../lib/episodeMeta.js";
import { setButtonIcon } from "../lib/icons.js";
import { episodeRowHtml, moreMenuHtml, completionMenuItem } from "../lib/rows.js";
import { bindHistoryCoverRoot, channelCoverFromSubs, historyCoverHtml } from "../lib/historyCover.js";
import {
  buildQueueIndex,
  queueButtonAttrs,
  queueButtonState,
  repaintQueueButtons,
} from "../lib/queueMembership.js";
import * as Playback from "../lib/playback.js";
import { bindRowInteractions } from "./row-events.js";
import {
  batchDeleteHistoryItems,
  clearPlayHistory,
  onQueueChange,
  reloadHistory,
  removeHistoryItem,
  setHistoryChangeHandler,
  notify,
  toggleEpisodeCompleted,
} from "../lib/actions.js";

let query = "";
/** @type {"all" | "completed"} */
let filter = "all";
const selectState = { mode: false, keys: new Set() };
let unbindHistoryCovers = null;

function disposeHistoryCovers() {
  if (typeof unbindHistoryCovers === "function") {
    unbindHistoryCovers();
    unbindHistoryCovers = null;
  }
}

function entryKey(entry) {
  return `${entry.feedUrl}::${entry.guid}`;
}

/** "已听完" matches list badge / progress SoT (30s or ≥95%). */
function isCompletedEntry(entry) {
  if (entry && entry.manualUncompleted === true) return false;
  if (entry && entry.completed) return true;
  const pos = Number(entry && entry.positionSec) || 0;
  const dur = Number(entry && entry.durationSec) || 0;
  return isNearEnd(pos, dur);
}

function withEpisodeMeta(entry) {
  return enrichHistoryEntry(entry, getData().subs || []);
}

function filtered(items) {
  let list = (items || []).map(withEpisodeMeta);
  if (filter === "completed") list = list.filter(isCompletedEntry);
  if (query.trim()) {
    list = list.filter(
      (h) => matchesQuery(h.title, query) || matchesQuery(h.showTitle, query)
    );
  }
  return list;
}

/**
 * History rows are `HistoryEntry` shaped, not `Episode` shaped. Normalise the
 * few fields the shared row renderer reads, and surface the played-at time in
 * the date slot so the list reads as a timeline.
 */
function toRowItem(entry) {
  const item = withEpisodeMeta(entry);
  return {
    ...item,
    // `progress` drives the badge; history keeps the highest position reached.
    progress: {
      positionSec: item.positionSec || 0,
      durationSec: item.durationSec || null,
      completed: isCompletedEntry(item),
      manualCompleted: item.manualCompleted === true,
      manualUncompleted: item.manualUncompleted === true,
    },
    // Reuse the date column for "played at".
    pubDateMs: item.playedAt || null,
    pubDate: null,
  };
}

function syncSelectUi() {
  const bar = $("historySelectBar");
  const del = $("btnHistoryDeleteSelected");
  const count = $("historySelectCount");
  const toggle = $("btnHistorySelect");
  setHidden(bar, !selectState.mode);
  if (del) del.disabled = selectState.keys.size === 0;
  if (count) {
    count.textContent = selectState.mode
      ? selectState.keys.size
        ? `已选 ${selectState.keys.size} 条`
        : "点选条目"
      : "";
  }
  if (toggle) {
    toggle.classList.toggle("is-on", selectState.mode);
    toggle.setAttribute("aria-pressed", selectState.mode ? "true" : "false");
    toggle.title = selectState.mode ? "退出多选" : "多选";
    setButtonIcon(toggle, "listChecks", 16);
  }
}

function setSelectMode(on) {
  selectState.mode = !!on;
  if (!on) selectState.keys.clear();
  syncSelectUi();
  renderHistory();
}

function syncSearchClear() {
  const clear = $("historySearchClear");
  if (clear) clear.classList.toggle("hidden", !query.trim());
}

export function renderHistory() {
  const box = $("historyList");
  if (!box) return;
  disposeHistoryCovers();
  const all = getData().history || [];
  box.classList.remove("is-skeleton");
  if (!all.length) {
    if (box.dataset.bootPending === "1") {
      syncSelectUi();
      return;
    }
    box.innerHTML = '<div class="empty">还没有收听记录</div>';
    syncSelectUi();
    return;
  }
  delete box.dataset.bootPending;

  const items = filtered(all);
  if (!items.length) {
    box.innerHTML = `<div class="empty">${
      filter === "completed" && !query.trim()
        ? "没有已听完的记录"
        : "没有匹配的记录"
    }</div>`;
    syncSelectUi();
    return;
  }

  const rows = items.map(toRowItem);
  const subs = getData().subs || [];
  const qOpts = {
    currentSongId: Playback.currentSongId(),
    queueSongs: getData().queueSongs,
  };
  const queueIndex = buildQueueIndex(qOpts.queueSongs);

  box.innerHTML = rows
    .map((entry, idx) => {
      const key = entryKey(entry);
      const lead = selectState.mode
        ? `<input type="checkbox" class="sel-box" data-sel-key="${escapeHtml(key)}" ${
            selectState.keys.has(key) ? "checked" : ""
          } aria-label="选择" />`
        : "";

      const queueState = queueButtonState(entry, queueIndex, qOpts);
      // Queue membership is the inline icon only; 更多 keeps cast / remove.
      const more = moreMenuHtml(
        [
          { key: "cast", label: "投放到音箱", iconName: "speaker", attrs: `data-idx="${idx}"` },
          completionMenuItem(entry, idx),
          {
            key: "remove-history",
            label: "从历史中移除",
            iconName: "trash",
            danger: true,
            attrs: `data-idx="${idx}"`,
          },
        ],
        "history-" + idx
      );
      return episodeRowHtml(entry, idx, {
        // Show "played at" rather than the episode's publish date.
        showDate: true,
        channelLink: true,
        coverHtml: historyCoverHtml(entry, {
          channelCoverUrl: channelCoverFromSubs(entry.feedUrl, subs),
        }),
        leadHtml: lead,
        actions: selectState.mode
          ? []
          : [
              {
                act: "queue",
                iconName: queueState.iconName,
                title: queueState.label,
                cls: queueState.inQueue ? "is-in-queue" : "",
                attrs: queueButtonAttrs(entry, queueIndex, qOpts),
              },
              {
                act: "fav",
                iconName: "star",
                title: "收藏",
                cls: "icon-btn--star",
                attrs: `aria-pressed="${entry.favorited ? "true" : "false"}"`,
              },
            ],
        moreHtml: selectState.mode ? "" : more,
      });
    })
    .join("");

  unbindHistoryCovers = bindHistoryCoverRoot(box);

  if (selectState.mode) {
    box.querySelectorAll("input[data-sel-key]").forEach((input) => {
      input.addEventListener("click", (ev) => ev.stopPropagation());
      input.addEventListener("change", () => {
        const key = input.getAttribute("data-sel-key");
        if (!key) return;
        if (input.checked) selectState.keys.add(key);
        else selectState.keys.delete(key);
        syncSelectUi();
      });
    });
    box.querySelectorAll("[data-row]").forEach((row) => {
      row.addEventListener("click", (ev) => {
        if (ev.target instanceof Element && ev.target.closest("input")) return;
        const input = row.querySelector("input[data-sel-key]");
        if (!input) return;
        input.checked = !input.checked;
        const key = input.getAttribute("data-sel-key");
        if (!key) return;
        if (input.checked) selectState.keys.add(key);
        else selectState.keys.delete(key);
        syncSelectUi();
      });
    });
    syncSelectUi();
    return;
  }

  bindRowInteractions(box, rows, {
    "toggle-completed": async (entry) => {
      const r = await toggleEpisodeCompleted(entry);
      if (r && r.ok) {
        // Re-filter「只看已听完」so a cancel removes the row from that view.
        renderHistory();
      }
    },
    "remove-history": async (entry, idx) => {
      const target = rows[idx];
      if (!target) return;
      const ok = await removeHistoryItem(target);
      if (ok) {
        notify("已从历史中移除", "ok");
        renderHistory();
      }
    },
  });
  syncSelectUi();
}

/** In-place queue button state (no full list re-render). */
let unbindQueueRepaint = null;
export function bindHistoryQueueState() {
  if (unbindQueueRepaint) return;
  unbindQueueRepaint = onQueueChange((index, opts) => {
    const box = $("historyList");
    if (!box) return;
    repaintQueueButtons(box, index, opts);
  });
}

export function bindHistoryToolbar() {
  const clear = $("btnClearHistory");
  if (clear) {
    clear.addEventListener("click", async () => {
      const ok = await clearPlayHistory();
      if (ok) {
        setSelectMode(false);
        renderHistory();
      }
    });
  }

  const input = $("historySearch");
  const searchClear = $("historySearchClear");
  if (input) {
    input.addEventListener("input", () => {
      query = input.value;
      syncSearchClear();
      renderHistory();
    });
  }
  if (searchClear) {
    searchClear.addEventListener("click", () => {
      query = "";
      if (input) input.value = "";
      syncSearchClear();
      renderHistory();
    });
  }

  const completedOnly = $("historyCompletedOnly");
  if (completedOnly) {
    completedOnly.checked = filter === "completed";
    completedOnly.setAttribute("aria-checked", completedOnly.checked ? "true" : "false");
    completedOnly.addEventListener("change", () => {
      filter = completedOnly.checked ? "completed" : "all";
      completedOnly.setAttribute("aria-checked", completedOnly.checked ? "true" : "false");
      renderHistory();
    });
  }

  const selectBtn = $("btnHistorySelect");
  if (selectBtn) {
    selectBtn.addEventListener("click", () => setSelectMode(!selectState.mode));
  }
  const cancel = $("btnHistorySelectCancel");
  if (cancel) cancel.addEventListener("click", () => setSelectMode(false));

  const del = $("btnHistoryDeleteSelected");
  if (del) {
    del.addEventListener("click", async () => {
      const all = getData().history || [];
      const selected = all.filter((h) => selectState.keys.has(entryKey(h)));
      if (!selected.length) return;
      const ok = await batchDeleteHistoryItems(selected);
      if (ok) {
        setSelectMode(false);
        renderHistory();
      }
    });
  }

  // Playback writes history; repaint when that happens and this tab is visible.
  setHistoryChangeHandler(() => {
    if (!$("tab-history") || $("tab-history").classList.contains("hidden")) return;
    renderHistory();
  });
}

/** Called when switching to the tab. Paint cache first so a slow reload cannot blank the view. */
export async function loadHistoryView() {
  renderHistory();
  await reloadHistory();
  renderHistory();
}
