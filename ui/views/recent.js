/** 「更新」tab（页内标题「最近更新」）: 订阅频道新上架的单集，不是收听记录. */

import { $, escapeHtml } from "../lib/dom.js";
import { dateGroupKey } from "../lib/format.js";
import { getData } from "../lib/store.js";
import { episodeRowHtml, moreMenuHtml } from "../lib/rows.js";
import { notify, onQueueChange, reloadRecent, reloadSubs } from "../lib/actions.js";
import { api } from "../lib/api.js";
import {
  REFRESH_BUSY_TOAST,
  REFRESH_STILL_RUNNING_TOAST,
  applyRefreshButtonBusy,
  applyRefreshHint,
  awaitRefreshAccept,
  humanizeRefreshFailure,
  isFullRefreshBusy,
  isSkippedBusy,
  onFeedRefreshState,
  runFeedRefresh,
  trackRemoteRefreshBusy,
  wrapRefreshCall,
} from "../lib/feedRefresh.js";
import { markFeedSynced } from "../lib/uiCache.js";
import {
  buildQueueIndex,
  queueButtonAttrs,
  queueButtonState,
  repaintQueueButtons,
} from "../lib/queueMembership.js";
import { EPISODE_PAGE_SIZE, pageEpisodes } from "../lib/episodePages.js";
import * as Playback from "../lib/playback.js";
import { bindRowInteractions } from "./row-events.js";

/** How many episodes are currently rendered (paging window). */
let recentShown = 0;
/** Inline list error (load / refresh); cleared on a successful paint. */
let recentError = null;

/**
 * Stable signature of the「最近更新」list. Queue membership and live
 * positionSec are intentionally left out: those update in place via
 * repaint/paintRows, and a periodic sync must not rebuild the DOM (flash
 * covers / reset「加载更多」) just because playback progressed.
 */
export function recentListSignature(items) {
  if (!Array.isArray(items) || !items.length) return "empty";
  return items
    .map((ep) => {
      const prog = (ep && ep.progress) || {};
      return [
        (ep && ep.feedUrl) || "",
        (ep && ep.guid) || "",
        (ep && ep.title) || "",
        (ep && ep.favorited) ? "1" : "0",
        (ep && ep.coverUrl) || "",
        prog.completed ? "1" : "0",
        (ep && (ep.pubDateMs || ep.pubDate)) || "",
      ].join("\t");
    })
    .join("\n");
}

/**
 * Next shown-count after a「加载更多」click. Pure helper for tests.
 * @param {number} prevShown
 * @param {number} total
 * @param {number} [pageSize]
 */
export function nextRecentShown(prevShown, total, pageSize = EPISODE_PAGE_SIZE) {
  const page = pageEpisodes(
    Array.from({ length: Math.max(0, Number(total) || 0) }),
    prevShown,
    pageSize
  );
  return page.nextOffset;
}

/** @param {string | null | undefined} msg */
export function setRecentListError(msg) {
  recentError = msg ? String(msg) : null;
}

export function getRecentListError() {
  return recentError;
}

export function getRecentShownCount() {
  return recentShown;
}

function membershipOpts() {
  const data = getData();
  return {
    currentSongId: Playback.currentSongId(),
    queueSongs: data.queueSongs,
  };
}

/** 更多 menu: cast only — queue membership lives on the inline icon. */
function actionsFor(ep, idx) {
  return moreMenuHtml(
    [{ key: "cast", label: "投放到音箱", iconName: "speaker", attrs: `data-idx="${idx}"` }],
    "recent-" + idx
  );
}

function rowHtml(ep, idx, queueIndex, qOpts) {
  const queueState = queueButtonState(ep, queueIndex, qOpts);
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
      {
        act: "fav",
        iconName: "star",
        title: "收藏",
        cls: "icon-btn--star",
        attrs: `aria-pressed="${ep.favorited ? "true" : "false"}"`,
      },
    ],
    moreHtml: actionsFor(ep, idx),
  });
}

/** Group only the provided rows (already a rendered window, not the full feed). */
function groupedHtml(rows, queueIndex, qOpts) {
  const groups = new Map();
  for (const { ep, idx } of rows) {
    const ms = ep.pubDateMs || (ep.pubDate ? Date.parse(ep.pubDate) : 0);
    const key = dateGroupKey(ms);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ep, idx });
  }
  return Array.from(groups.entries())
    .map(([label, groupRows]) => {
      const cards = groupRows.map(({ ep, idx }) => rowHtml(ep, idx, queueIndex, qOpts)).join("");
      return (
        `<div class="date-group">` +
        `<div class="date-label">${escapeHtml(label)}</div>` +
        cards +
        `</div>`
      );
    })
    .join("");
}

function pagerHtml(hasMore) {
  return (
    `<div class="recent-pager" id="recentPager">` +
    `<button type="button" class="btn btn--ghost btn--sm" id="recentLoadMore"${
      hasMore ? "" : " hidden"
    }>加载更多</button>` +
    `</div>`
  );
}

function errorBannerHtml(msg) {
  if (!msg) return "";
  return `<div class="recent-list-error empty" id="recentListError" role="alert">${escapeHtml(msg)}</div>`;
}

function paintRecentPager(box, total) {
  const more = box && box.querySelector("#recentLoadMore");
  if (!more) return;
  const hasMore = recentShown < total;
  more.hidden = !hasMore;
}

function bindRecentLoadMore(box) {
  const more = box.querySelector("#recentLoadMore");
  if (!more || more.dataset.bound === "1") return;
  more.dataset.bound = "1";
  more.addEventListener("click", () => {
    appendRecentPage(box, getData().recent || []);
  });
}

/**
 * Append the next page into an existing list without rebuilding earlier rows
 * (avoids cover flash / scroll jump). Date groups only cover this batch; if the
 * trailing group shares the same label, rows merge into it.
 */
function appendRecentPage(box, allItems) {
  const items = allItems || getData().recent || [];
  const page = pageEpisodes(items, recentShown, EPISODE_PAGE_SIZE);
  if (!page.items.length) {
    paintRecentPager(box, items.length);
    return;
  }

  const qOpts = membershipOpts();
  const queueIndex = buildQueueIndex(qOpts.queueSongs);
  const startIdx = recentShown;
  const rows = page.items.map((ep, i) => ({ ep, idx: startIdx + i }));

  const groups = new Map();
  for (const row of rows) {
    const ms = row.ep.pubDateMs || (row.ep.pubDate ? Date.parse(row.ep.pubDate) : 0);
    const key = dateGroupKey(ms);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const pager = box.querySelector("#recentPager");
  const wrapper = document.createElement("div");

  for (const [label, groupRows] of groups.entries()) {
    const cardsHtml = groupRows.map(({ ep, idx }) => rowHtml(ep, idx, queueIndex, qOpts)).join("");
    const trailing = trailingDateGroup(box, pager);
    if (trailing && trailingLabel(trailing) === label) {
      const tmp = document.createElement("div");
      tmp.innerHTML = cardsHtml;
      bindRowInteractions(tmp, items);
      while (tmp.firstChild) trailing.appendChild(tmp.firstChild);
    } else {
      const groupEl = document.createElement("div");
      groupEl.className = "date-group";
      groupEl.innerHTML = `<div class="date-label">${escapeHtml(label)}</div>${cardsHtml}`;
      bindRowInteractions(groupEl, items);
      wrapper.appendChild(groupEl);
    }
  }

  while (wrapper.firstChild) {
    if (pager) box.insertBefore(wrapper.firstChild, pager);
    else box.appendChild(wrapper.firstChild);
  }

  recentShown = page.nextOffset;
  paintRecentPager(box, items.length);
}

function trailingDateGroup(box, pager) {
  const children = Array.from(box.children).filter((el) => el !== pager && el.id !== "recentListError");
  for (let i = children.length - 1; i >= 0; i -= 1) {
    if (children[i].classList && children[i].classList.contains("date-group")) return children[i];
  }
  return null;
}

function trailingLabel(groupEl) {
  const lab = groupEl && groupEl.querySelector(".date-label");
  return lab ? lab.textContent : "";
}

export function renderRecent() {
  const box = $("recentList");
  if (!box) return;
  const items = getData().recent || [];
  const sig = recentListSignature(items);
  if (box.dataset.renderSig === sig && !recentError) {
    // Signature unchanged: keep DOM (covers, open menus, scroll, paging window).
    return;
  }

  const sigChanged = box.dataset.renderSig !== sig;
  box.dataset.renderSig = sig;
  box.classList.remove("is-skeleton");

  if (!items.length) {
    if (box.dataset.bootPending === "1" && !recentError) return;
    recentShown = 0;
    const emptyMsg = recentError
      ? recentError
      : "还没有更新。先在「订阅」里添加频道。";
    box.innerHTML =
      `<div class="empty${recentError ? " recent-list-error" : ""}"${
        recentError ? ' role="alert"' : ""
      }>${escapeHtml(emptyMsg)}</div>`;
    return;
  }

  delete box.dataset.bootPending;
  // Signature change resets to the first page.
  if (sigChanged || recentShown <= 0) recentShown = 0;

  const qOpts = membershipOpts();
  const queueIndex = buildQueueIndex(qOpts.queueSongs);
  const page = pageEpisodes(items, 0, EPISODE_PAGE_SIZE);
  // After a soft re-render with the same sig we never reach here; on sig change
  // always start at page 1. (Load-more grows recentShown without changing sig.)
  const initial = page.items.map((ep, idx) => ({ ep, idx }));
  recentShown = page.nextOffset;

  const err = recentError;
  // A successful paint of real rows clears a stale load/refresh banner.
  recentError = null;

  box.innerHTML =
    (err ? errorBannerHtml(err) : "") +
    groupedHtml(initial, queueIndex, qOpts) +
    pagerHtml(page.hasMore);

  bindRowInteractions(box, items);
  bindRecentLoadMore(box);
}

/**
 * Keep「加入「播客」列表」/「已在「播客」列表」in step with the queue without
 * re-rendering the list (a full render would collapse open menus and jump scroll).
 */
let unbindQueueRepaint = null;
export function bindRecentQueueState() {
  if (unbindQueueRepaint) return;
  unbindQueueRepaint = onQueueChange((index, opts) => {
    const box = $("recentList");
    if (!box) return;
    repaintQueueButtons(box, index, opts);
  });
}

function noteRecentFailure(err, fallback) {
  const msg = humanizeRefreshFailure(err, fallback || "加载失败");
  setRecentListError(msg);
  const box = $("recentList");
  if (!box) return;
  // Force the next renderRecent to run even if the signature is unchanged.
  delete box.dataset.renderSig;
  renderRecent();
}

/** Shared feed refresh used by the toolbar and the once-per-page-open boot path. */
export function requestFeedRefresh({ quietBusy = false } = {}) {
  // Only gate on full refresh — channel refreshes may run in parallel.
  if (isFullRefreshBusy()) return Promise.resolve({ noop: true });
  return runFeedRefresh({
    refreshAll: () => wrapRefreshCall(() => api.refreshAll()),
    afterRefresh: async (r) => {
      if (!r || r.noop) return;
      const wait = await awaitRefreshAccept(r, api);
      if (wait.skipped) {
        if (!quietBusy) notify(REFRESH_BUSY_TOAST, "warn");
        return;
      }
      if (wait.timedOut) {
        if (!quietBusy) notify(REFRESH_STILL_RUNNING_TOAST, "warn");
        return;
      }
      try {
        await reloadRecent();
        await reloadSubs();
        markFeedSynced();
        setRecentListError(null);
      } catch (e) {
        if (!quietBusy) {
          notify(humanizeRefreshFailure(e, "刷新后读取更新失败"), "err");
          noteRecentFailure(e, "刷新后读取更新失败");
        }
        return;
      }
      // No success toast when feeds are already up to date / async accept has no "added" count.
      if (!quietBusy && r.ok === false && !r.started && !isSkippedBusy(r)) {
        const msg = humanizeRefreshFailure(r, "部分刷新失败");
        notify(msg, "warn");
        noteRecentFailure(r, "部分刷新失败");
      }
    },
  });
}

/** Wire the recent toolbar (refresh only; the old「全部加入」was removed). */
export function bindRecentToolbar() {
  const btn = $("btnRecentRefresh");
  const hint = $("recentRefreshHint");
  if (!btn) return;

  onFeedRefreshState(() => {
    const busy = isFullRefreshBusy();
    applyRefreshButtonBusy(btn, busy);
    applyRefreshHint(hint, busy);
  });

  btn.addEventListener("click", async () => {
    if (isFullRefreshBusy()) return;
    try {
      const r = await requestFeedRefresh({ quietBusy: false });
      if (r && r.noop) return;
      renderRecent();
    } catch (e) {
      if (isSkippedBusy(e)) {
        notify(REFRESH_BUSY_TOAST, "warn");
        void trackRemoteRefreshBusy(api);
        return;
      }
      notify(humanizeRefreshFailure(e), "err");
      noteRecentFailure(e, "刷新失败");
    }
  });
}

export { actionsFor };
