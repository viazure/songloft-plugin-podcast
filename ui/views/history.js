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
import { closePopovers, openModal, togglePopover } from "../lib/modal.js";
import { api } from "../lib/api.js";
import { downloadOrCopyExport } from "../lib/exportDownload.js";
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
/** @type {"all" | "uncompleted" | "completed"} */
let filter = "all";
const FILTERS = ["all", "uncompleted", "completed"];
const FILTER_LABELS = { all: "全部", uncompleted: "未听完", completed: "已听完" };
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
  else if (filter === "uncompleted") list = list.filter((h) => !isCompletedEntry(h));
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

/** Seconds →「3 小时 12 分」/「18 分钟」/「0 分钟」. */
function fmtListeningDuration(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  if (total <= 0) return "0 分钟";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
  if (m > 0) return `${m} 分钟`;
  return `${total} 秒`;
}

function historyStatsHtml(stats) {
  const totalListenedSec = Number(stats && stats.totalListenedSec) || 0;
  const startCount = Number(stats && stats.startCount) || 0;
  const finishCount = Number(stats && stats.finishCount) || 0;
  const byDay = Array.isArray(stats && stats.byDay) ? stats.byDay : [];
  const byChannel = Array.isArray(stats && stats.byChannel) ? stats.byChannel : [];
  const hasFlow = totalListenedSec > 0 || startCount > 0 || finishCount > 0;

  const dayHtml = byDay
    .map(
      (d) =>
        `<div class="history-stats__row">` +
        `<span class="history-stats__row-label">${escapeHtml(d.date || "")}</span>` +
        `<span class="history-stats__row-meta">${escapeHtml(fmtListeningDuration(d.listenedSec))}` +
        ` · 开始 ${Number(d.startCount) || 0} · 听完 ${Number(d.finishCount) || 0}</span>` +
        `</div>`
    )
    .join("");

  const channelHtml = byChannel
    .map((c, idx) => {
      const name = String(c.feedTitle || c.feedUrl || "未知频道");
      return (
        `<div class="history-stats__row">` +
        `<span class="history-stats__rank">${idx + 1}</span>` +
        `<span class="history-stats__row-label" title="${escapeHtml(name)}">${escapeHtml(name)}</span>` +
        `<span class="history-stats__row-meta">${escapeHtml(fmtListeningDuration(c.listenedSec))}</span>` +
        `</div>`
      );
    })
    .join("");

  return (
    `<div class="history-stats__metrics">` +
    `<div class="history-stats__metric"><span class="history-stats__label">总收听时长</span>` +
    `<strong class="history-stats__value">${escapeHtml(fmtListeningDuration(totalListenedSec))}</strong></div>` +
    `<div class="history-stats__metric"><span class="history-stats__label">开始次数</span>` +
    `<strong class="history-stats__value">${startCount}</strong></div>` +
    `<div class="history-stats__metric"><span class="history-stats__label">听完次数</span>` +
    `<strong class="history-stats__value">${finishCount}</strong></div>` +
    `</div>` +
    (hasFlow
      ? `<div class="history-stats__sections">` +
        (dayHtml
          ? `<div class="history-stats__block"><div class="history-stats__title">按天汇总</div>${dayHtml}</div>`
          : "") +
        (channelHtml
          ? `<div class="history-stats__block"><div class="history-stats__title">频道排行</div>${channelHtml}</div>`
          : "") +
        `</div>`
      : `<div class="history-stats__hint muted">还没有收听流水，开始收听后会在这里统计。</div>`)
  );
}

function renderHistoryStats(stats, mount) {
  const target = mount || $("historyStats");
  if (!target) return;
  target.innerHTML = historyStatsHtml(stats);
}

/**
 * The stats dialog is the live #appModal whose body still contains
 * #historyStats. closeModal does not clear the body, so a closed dialog can
 * still hold that node; the `open` check is what proves it is on screen.
 */
function isHistoryStatsVisible() {
  const dialog = document.getElementById("appModal");
  if (!dialog) return false;
  const open =
    dialog.open === true ||
    (typeof dialog.hasAttribute === "function" && dialog.hasAttribute("open"));
  if (!open) return false;
  return typeof dialog.querySelector === "function" && !!dialog.querySelector("#historyStats");
}

/** Open listening stats in a dialog; the list itself stays free of the cards. */
export function openHistoryStats() {
  if (isHistoryStatsVisible()) return;
  const body = document.createElement("div");
  body.className = "history-stats-modal";
  body.innerHTML =
    '<div id="historyStats" class="history-stats history-stats--modal" aria-live="polite">' +
    '<div class="history-stats__hint muted">正在读取统计…</div></div>';
  void openModal({
    title: "收听统计",
    body,
    size: "wide",
    actions: [{ label: "关闭", close: true }],
  });
  void refreshHistoryStats(true);
}

/** Refresh only from GET /api/listening-stats (never derived from history/progress). */
export async function refreshHistoryStats(force = false) {
  if (!force && !isHistoryStatsVisible()) return;
  const mount = $("historyStats");
  if (!mount) return;
  try {
    const r = await api.listeningStats();
    if (!r || !r.ok) {
      mount.innerHTML =
        '<div class="history-stats__hint muted">统计读取失败，请稍后再试。</div>';
      return;
    }
    renderHistoryStats(r, mount);
  } catch (_) {
    mount.innerHTML = '<div class="history-stats__hint muted">统计读取失败，请稍后再试。</div>';
  }
}

/** True when the 历史 tab is the currently visible page. */
function isHistoryTabVisible() {
  const tab = $("tab-history");
  return !!tab && !tab.classList.contains("hidden");
}

/**
 * Finish / leave also write the append-only ledger, but history itself is only
 * written when playback starts. Repaint the visible stats after the host state
 * settles (a short one-shot delay lets the backend append the end row first).
 * No polling: this only runs on playback state transitions.
 */
let statsRefreshTimer = null;
let lastPlaybackPhase = null;
let lastPlaybackSongId = null;
let historyPlaybackBound = false;

function scheduleHistoryStatsRefresh() {
  if (!isHistoryTabVisible()) return;
  if (statsRefreshTimer != null) clearTimeout(statsRefreshTimer);
  statsRefreshTimer = setTimeout(() => {
    statsRefreshTimer = null;
    if (isHistoryTabVisible()) refreshHistoryStats();
  }, 400);
}

function playbackSongIdOf(snap) {
  const current = snap && snap.current;
  if (current && current.songId != null) return Number(current.songId);
  if (snap && snap.hostSongId != null) return Number(snap.hostSongId);
  return null;
}

function bindHistoryPlaybackStats() {
  if (historyPlaybackBound) return;
  historyPlaybackBound = true;
  const initial = Playback.get();
  lastPlaybackPhase = initial.phase || null;
  lastPlaybackSongId = playbackSongIdOf(initial);
  Playback.onChange((snap) => {
    const phase = snap && snap.phase ? snap.phase : null;
    const songId = playbackSongIdOf(snap);
    const prevPhase = lastPlaybackPhase;
    const prevSongId = lastPlaybackSongId;
    lastPlaybackPhase = phase;
    lastPlaybackSongId = songId;
    if (prevPhase == null) return;

    const finished = phase === "ended" && prevPhase !== "ended";
    const changedSong =
      prevSongId != null && songId != null && Number(prevSongId) !== Number(songId);
    const stopped =
      (prevPhase === "playing" || prevPhase === "play_request" || prevPhase === "preparing") &&
      (phase === "paused" ||
        phase === "idle" ||
        phase === "play_error" ||
        phase === "prepare_error" ||
        phase === "ended");
    if (finished || changedSong || stopped) scheduleHistoryStatsRefresh();
  });
}

/** Export the full listening ledger; the format menu is JSON / CSV. */
async function exportListeningLog(format) {
  try {
    const r = await api.exportListeningLog(format);
    if (!r || !r.ok) {
      notify("导出失败", "err");
      return;
    }
    if (!r.count) {
      notify("还没有可导出的收听流水", "warn");
      return;
    }
    const isCsv = format === "csv";
    const stamp = String(r.exportedAt || new Date().toISOString()).slice(0, 10).replace(/-/g, "");
    await downloadOrCopyExport({
      content: isCsv
        ? String(r.content || "")
        : JSON.stringify(
            { ok: true, count: r.count, exportedAt: r.exportedAt, items: r.items || [] },
            null,
            2
          ),
      filename: isCsv
        ? r.filename || `podcast-listening-log-${stamp}.csv`
        : `podcast-listening-log-${stamp}.json`,
      mimeType: isCsv ? r.mimeType || "text/csv;charset=utf-8" : "application/json;charset=utf-8",
      title: isCsv ? "导出收听流水 CSV" : "导出收听流水 JSON",
      successMessage: "已导出收听流水",
    });
  } catch (_) {
    notify("导出失败", "err");
  }
}

/** False until the history tab has finished its first reload. */
let historyViewLoaded = false;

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
      !query.trim() && filter === "completed"
        ? "没有已听完的记录"
        : !query.trim() && filter === "uncompleted"
          ? "没有未听完的记录"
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
                title: entry.favorited ? "取消收藏" : "收藏",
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
        // Re-filter「已听完」/「未听完」so a toggled row leaves the view it no longer matches.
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
  bindHistoryPlaybackStats();
  const exportBtn = $("btnHistoryExport");
  const exportWrap = exportBtn ? exportBtn.closest(".more-wrap") : null;
  if (exportBtn && exportWrap) {
    exportBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      togglePopover(exportWrap);
    });
    const menu = $("historyExportMenu");
    if (menu) {
      menu.addEventListener("click", (ev) => {
        const hit =
          ev.target instanceof Element ? ev.target.closest("[data-history-export]") : null;
        if (!hit) return;
        ev.stopPropagation();
        closePopovers();
        exportListeningLog(hit.getAttribute("data-history-export") || "json");
      });
    }
  }

  const statsBtn = $("btnHistoryStats");
  if (statsBtn) {
    statsBtn.addEventListener("click", () => openHistoryStats());
  }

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

  const filterGroup = $("historyFilter");
  const cycleBtn = $("historyFilterCycle");
  const syncCycleUi = () => {
    if (!cycleBtn) return;
    const idx = Math.max(0, FILTERS.indexOf(filter));
    const cur = FILTERS[idx];
    const next = FILTERS[(idx + 1) % FILTERS.length];
    cycleBtn.dataset.filter = cur;
    const label = cycleBtn.querySelector(".history-filter-cycle__label");
    if (label) label.textContent = FILTER_LABELS[cur];
    else cycleBtn.textContent = FILTER_LABELS[cur];
    cycleBtn.setAttribute(
      "aria-label",
      "收听状态筛选：当前" + FILTER_LABELS[cur] + "，点击切换到" + FILTER_LABELS[next]
    );
  };
  if (filterGroup) {
    const options = () =>
      Array.from(filterGroup.querySelectorAll("[data-history-filter]"));
    const syncFilterUi = () => {
      for (const opt of options()) {
        const on = opt.getAttribute("data-history-filter") === filter;
        opt.setAttribute("aria-checked", on ? "true" : "false");
        opt.tabIndex = on ? 0 : -1;
      }
      syncCycleUi();
    };
    const choose = (next, focus) => {
      if (!FILTERS.includes(next)) return;
      filter = next;
      syncFilterUi();
      if (focus) {
        const target = options().find(
          (opt) => opt.getAttribute("data-history-filter") === next
        );
        if (target) target.focus();
      }
      renderHistory();
    };
    syncFilterUi();
    filterGroup.addEventListener("click", (ev) => {
      const opt =
        ev.target instanceof Element
          ? ev.target.closest("[data-history-filter]")
          : null;
      if (!opt || !filterGroup.contains(opt)) return;
      choose(opt.getAttribute("data-history-filter"), false);
    });
    // Radio keyboard pattern: arrows move and select, Home / End jump to ends.
    filterGroup.addEventListener("keydown", (ev) => {
      const idx = FILTERS.indexOf(filter);
      let next = null;
      if (ev.key === "ArrowRight" || ev.key === "ArrowDown") {
        next = FILTERS[(idx + 1) % FILTERS.length];
      } else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") {
        next = FILTERS[(idx - 1 + FILTERS.length) % FILTERS.length];
      } else if (ev.key === "Home") {
        next = FILTERS[0];
      } else if (ev.key === "End") {
        next = FILTERS[FILTERS.length - 1];
      }
      if (!next) return;
      ev.preventDefault();
      choose(next, true);
    });
    // 很窄时三段收成一个按钮：点一下（或 Enter / 空格）按 全部 → 未听完 → 已听完 → 全部 切换。
    if (cycleBtn) {
      cycleBtn.addEventListener("click", () => {
        const idx = Math.max(0, FILTERS.indexOf(filter));
        choose(FILTERS[(idx + 1) % FILTERS.length], false);
      });
    }
  } else {
    syncCycleUi();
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
    // Playback progress also feeds the append-only ledger, so keep the visible
    // stats in step with the history repaint.
    refreshHistoryStats();
  });
}

/** Called when switching to the tab. Paint cache first so a slow reload cannot blank the view. */
export async function loadHistoryView() {
  const box = $("historyList");
  const cached = getData().history || [];
  // Boot no longer fetches history, and bootPending is cleared after the
  // priority lists. Keep the empty state from claiming "还没有收听记录"
  // before this first reload finishes.
  if (!historyViewLoaded && !cached.length && box) {
    box.dataset.bootPending = "1";
  }
  renderHistory();
  refreshHistoryStats();
  await reloadHistory();
  historyViewLoaded = true;
  if (box) delete box.dataset.bootPending;
  renderHistory();
}
