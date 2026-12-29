/** 「更新」tab（页内标题「最近更新」）: 订阅频道新上架的单集，不是收听记录. */

import { $, escapeHtml } from "../lib/dom.js";
import { dateGroupKey, dateGroupParts, absoluteCoverUrl, fmtTime } from "../lib/format.js";
import { getData } from "../lib/store.js";
import { episodeRowHtml, moreMenuHtml, coverHtml, progressBadgeHtml, completionMenuItem, episodeIsCompleted, paintCompletionMenuOnRow } from "../lib/rows.js";
import { addToQueue, notify, onQueueChange, reloadQueue, reloadRecent, reloadSubs } from "../lib/actions.js";
import { api } from "../lib/api.js";
import { openModal } from "../lib/modal.js";
import {
  bindDateBatchToolbar,
  checkedBatchIndices,
  dateGroupBatchBodyHtml,
  episodesFromDateGroup,
  formatBatchQueueToast,
  pickEpisodesByIndices,
  summarizeBatchQueueResults,
} from "../lib/dateGroupQueue.js";
import { isInPodcastQueue } from "../lib/queueMembership.js";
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
import { loadUiCache, markFeedSynced } from "../lib/uiCache.js";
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
/** Last identity sequence painted — used to prepend without wiping covers. */
let lastRecentPainted = [];
/** Last known successful feed sync (ms). Prefer schedule.lastSuccessAt. */
let recentLastSuccessAt = 0;

export function setRecentLastSuccessAt(ms) {
  const n = Number(ms);
  recentLastSuccessAt = Number.isFinite(n) && n > 0 ? n : 0;
}

export function getRecentLastSuccessAt() {
  return recentLastSuccessAt;
}

export function formatRecentIdleHint(ms = recentLastSuccessAt) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "还没有刷新记录";
  return `上次刷新 ${fmtTime(n)}`;
}

function paintRecentRefreshHint(busy) {
  const hint = $("recentRefreshHint");
  applyRefreshHint(hint, !!busy, null, formatRecentIdleHint());
}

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

/** Stable identity for a「最近更新」row (not title/cover, which patch in place). */
export function recentEpisodeKey(ep) {
  return `${(ep && ep.feedUrl) || ""}\t${(ep && ep.guid) || ""}`;
}

/**
 * How to update an already-painted recent list.
 * `prepend` = new episodes landed on top of the previous identity sequence.
 */
export function planRecentListPatch(prevItems, nextItems) {
  const prev = Array.isArray(prevItems) ? prevItems : [];
  const next = Array.isArray(nextItems) ? nextItems : [];
  if (!next.length) return { kind: "empty", added: [] };
  if (!prev.length) return { kind: "replace", added: [] };
  const prevKeys = prev.map(recentEpisodeKey);
  const nextKeys = next.map(recentEpisodeKey);
  if (nextKeys.join("\n") === prevKeys.join("\n")) {
    return { kind: "same-identity", added: [] };
  }
  if (
    prevKeys.length <= nextKeys.length &&
    nextKeys.slice(nextKeys.length - prevKeys.length).join("\n") === prevKeys.join("\n")
  ) {
    return { kind: "prepend", added: next.slice(0, nextKeys.length - prevKeys.length) };
  }
  return { kind: "replace", added: [] };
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

/** 更多 menu: cast + skip-intro/outro; queue membership lives on the inline icon. */
function actionsFor(ep, idx) {
  return moreMenuHtml(
    [
      { key: "cast", label: "投放到音箱", iconName: "speaker", attrs: `data-idx="${idx}"` },
      completionMenuItem(ep, idx),
      { key: "skip", label: "跳过片头片尾", iconName: "clock", attrs: `data-idx="${idx}"` },    ],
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
        title: ep && ep.favorited ? "取消收藏" : "收藏",
        cls: "icon-btn--star",
        attrs: `aria-pressed="${ep.favorited ? "true" : "false"}"`,
      },
    ],
    moreHtml: actionsFor(ep, idx),
  });
}

function dateLabelHtmlFromKey(label) {
  const m = /^(\d+)\s*\/\s*(\d+)\s*月$/.exec(String(label || "").trim());
  const inner = !m
    ? escapeHtml(label || "未知日期")
    : `<span class="date-label__day">${escapeHtml(m[1])}</span>` +
      `<span class="date-label__sep" aria-hidden="true">/</span>` +
      `<span class="date-label__month"><span class="date-label__num">${escapeHtml(m[2])}</span>月</span>`;
  const aria = !m
    ? escapeHtml(label || "未知日期")
    : `${escapeHtml(m[1])} 日 ${escapeHtml(m[2])} 月`;
  return (
    `<button type="button" class="date-label" data-date-batch title="选择这一天的节目加入列表" aria-label="选择 ${aria} 的节目加入「播客」列表">` +
    inner +
    `</button>`
  );
}

function dateLabelHtmlFromMs(ms) {
  const parts = dateGroupParts(ms);
  if (!parts) {
    return (
      `<button type="button" class="date-label" data-date-batch title="选择这一天的节目加入列表" aria-label="选择未知日期的节目加入「播客」列表">` +
      `未知日期` +
      `</button>`
    );
  }
  return dateLabelHtmlFromKey(`${parts.day} / ${parts.month} 月`);
}

/** Group only the provided rows (already a rendered window, not the full feed). */
function groupedHtml(rows, queueIndex, qOpts) {
  const groups = new Map();
  for (const { ep, idx } of rows) {
    const ms = ep.pubDateMs || (ep.pubDate ? Date.parse(ep.pubDate) : 0);
    const key = dateGroupKey(ms);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ep, idx, ms });
  }
  return Array.from(groups.entries())
    .map(([label, groupRows]) => {
      const cards = groupRows.map(({ ep, idx }) => rowHtml(ep, idx, queueIndex, qOpts)).join("");
      const ms = groupRows[0] && groupRows[0].ms;
      return (
        `<div class="date-group">` +
        (ms != null ? dateLabelHtmlFromMs(ms) : dateLabelHtmlFromKey(label)) +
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

async function openDateGroupBatchModal(groupEl) {
  const items = getData().recent || [];
  const episodes = episodesFromDateGroup(groupEl, items);
  if (!episodes.length) {
    notify("这一天还没有可加入的节目", "warn");
    return;
  }
  const qOpts = membershipOpts();
  const queueIndex = buildQueueIndex(qOpts.queueSongs);
  const body = document.createElement("div");
  body.innerHTML = dateGroupBatchBodyHtml(episodes, {
    isInQueue: (ep) => isInPodcastQueue(ep, queueIndex),
  });
  bindDateBatchToolbar(body);

  const labelEl = groupEl.querySelector(".date-label");
  const titleText = (labelEl && labelEl.textContent ? labelEl.textContent : "这一天").trim();

  await openModal({
    title: `加入「播客」列表 · ${titleText}`,
    body,
    size: "wide",
    actions: [
      { label: "取消", kind: "ghost", value: false, close: true },
      {
        label: "加入「播客」列表",
        kind: "primary",
        value: true,
        onClick: async (btn) => {
          const picked = pickEpisodesByIndices(episodes, checkedBatchIndices(body));
          if (!picked.length) {
            notify("请先勾选要加入的节目", "warn");
            return true; // keep modal open
          }
          const prev = btn.innerHTML;
          btn.disabled = true;
          btn.setAttribute("aria-busy", "true");
          btn.textContent = "正在加入…";
          try {
            const results = [];
            for (const ep of picked) {
              results.push(await addToQueue(ep, null, { quiet: true }));
            }
            await reloadQueue().catch(() => {});
            const toast = formatBatchQueueToast(summarizeBatchQueueResults(results));
            notify(toast.message, toast.kind);
          } finally {
            btn.disabled = false;
            btn.removeAttribute("aria-busy");
            btn.innerHTML = prev;
          }
          return false; // close after batch
        },
      },
    ],
  });
}

function bindRecentDateBatch(box) {
  if (!box || box.dataset.dateBatchBound === "1") return;
  box.dataset.dateBatchBound = "1";
  box.addEventListener("click", (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest("[data-date-batch]") : null;
    if (!btn || !box.contains(btn)) return;
    ev.preventDefault();
    ev.stopPropagation();
    const group = btn.closest(".date-group");
    if (!group) return;
    void openDateGroupBatchModal(group);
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
      groupEl.innerHTML = `${dateLabelHtmlFromKey(label)}${cardsHtml}`;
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

function patchRecentCover(row, ep) {
  const abs = absoluteCoverUrl(ep && ep.coverUrl);
  const img = row.querySelector("[data-cover]");
  if (img) {
    if (abs && img.getAttribute("src") !== abs) img.setAttribute("src", abs);
    return;
  }
  if (!abs) return;
  const btn = row.querySelector(".cover-btn");
  if (btn) btn.innerHTML = coverHtml(ep.coverUrl, ep.title || ep.showTitle);
}

/** Only the「更多」completion item; used when the recent signature is unchanged. */
function patchRecentCompletionMenus(box, items) {
  const byKey = new Map();
  box.querySelectorAll("[data-row]").forEach((row) => {
    byKey.set(`${row.getAttribute("data-feed") || ""}\t${row.getAttribute("data-guid") || ""}`, row);
  });
  (items || []).forEach((ep) => {
    const row = byKey.get(recentEpisodeKey(ep));
    if (row) paintCompletionMenuOnRow(row, episodeIsCompleted(ep));
  });
}

function patchRecentRowChrome(box, items) {
  const byKey = new Map();
  box.querySelectorAll("[data-row]").forEach((row) => {
    const key = `${row.getAttribute("data-feed") || ""}\t${row.getAttribute("data-guid") || ""}`;
    byKey.set(key, row);
  });
  (items || []).forEach((ep, idx) => {
    const row = byKey.get(recentEpisodeKey(ep));
    if (!row) return;
    row.setAttribute("data-idx", String(idx));
    row.querySelectorAll("[data-idx]").forEach((el) => el.setAttribute("data-idx", String(idx)));
    const titleBtn = row.querySelector(".ep-title--tap");
    const title = (ep && ep.title) || "未命名";
    if (titleBtn && titleBtn.textContent !== title) titleBtn.textContent = title;
    patchRecentCover(row, ep);
    const fav = row.querySelector('[data-act="fav"]');
    if (fav) {
      fav.setAttribute("aria-pressed", ep && ep.favorited ? "true" : "false");
      fav.setAttribute("title", ep && ep.favorited ? "取消收藏" : "收藏");
    }
    const prog = (ep && ep.progress) || null;
    if (prog) row.setAttribute("data-progress", JSON.stringify(prog));
    const slot = row.querySelector("[data-prog-slot]");
    if (slot) slot.innerHTML = progressBadgeHtml(prog, ep && ep.durationSec);
    paintCompletionMenuOnRow(row, episodeIsCompleted(ep));
  });
}

/**
 * Insert newly arrived episodes at the top without rebuilding already-painted
 * rows (covers, scroll,「加载更多」window stay).
 */
function prependRecentRows(box, added, allItems) {
  if (!added.length) return;
  const qOpts = membershipOpts();
  const queueIndex = buildQueueIndex(qOpts.queueSongs);
  const rows = added.map((ep, idx) => ({ ep, idx }));
  const tmp = document.createElement("div");
  tmp.innerHTML = groupedHtml(rows, queueIndex, qOpts);
  bindRowInteractions(tmp, allItems);

  const newGroups = Array.from(tmp.querySelectorAll(".date-group"));
  const existingFirst = box.querySelector(".date-group");
  const pager = box.querySelector("#recentPager");

  if (
    existingFirst &&
    newGroups.length &&
    trailingLabel(newGroups[newGroups.length - 1]) === trailingLabel(existingFirst)
  ) {
    const merge = newGroups.pop();
    const cards = Array.from(merge.children).filter(
      (el) => !(el.classList && el.classList.contains("date-label"))
    );
    let anchor = existingFirst.querySelector(".date-label");
    for (const card of cards) {
      if (anchor) anchor.after(card);
      else existingFirst.insertBefore(card, existingFirst.firstChild);
      anchor = card;
    }
  }

  const before = existingFirst || pager || null;
  for (const group of newGroups) {
    box.insertBefore(group, before);
  }

  recentShown += added.length;
  paintRecentPager(box, allItems.length);
}

export function renderRecent() {
  const box = $("recentList");
  if (!box) return;
  const items = getData().recent || [];
  const sig = recentListSignature(items);
  if (box.dataset.renderSig === sig && !recentError) {
    lastRecentPainted = items.slice();
    patchRecentCompletionMenus(box, items);
    return;
  }

  const plan = planRecentListPatch(lastRecentPainted, items);
  const hasRows = !!box.querySelector("[data-row]");

  if (plan.kind === "same-identity" && hasRows && !recentError) {
    box.dataset.renderSig = sig;
    box.classList.remove("is-skeleton");
    patchRecentRowChrome(box, items);
    lastRecentPainted = items.slice();
    bindRowInteractions(box, items);
    return;
  }

  if (plan.kind === "prepend" && hasRows && !recentError) {
    box.dataset.renderSig = sig;
    box.classList.remove("is-skeleton");
    delete box.dataset.bootPending;
    prependRecentRows(box, plan.added, items);
    lastRecentPainted = items.slice();
    return;
  }

  const sigChanged = box.dataset.renderSig !== sig;
  box.dataset.renderSig = sig;
  box.classList.remove("is-skeleton");

  if (!items.length) {
    if (box.dataset.bootPending === "1" && !recentError) return;
    recentShown = 0;
    lastRecentPainted = [];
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
  // Full rebuild (identity reshuffle): reset to the first page.
  if (sigChanged || recentShown <= 0) recentShown = 0;

  const qOpts = membershipOpts();
  const queueIndex = buildQueueIndex(qOpts.queueSongs);
  const page = pageEpisodes(items, 0, EPISODE_PAGE_SIZE);
  const initial = page.items.map((ep, idx) => ({ ep, idx }));
  recentShown = page.nextOffset;

  const err = recentError;
  recentError = null;

  box.innerHTML =
    (err ? errorBannerHtml(err) : "") +
    groupedHtml(initial, queueIndex, qOpts) +
    pagerHtml(page.hasMore);

  lastRecentPainted = items.slice();
  bindRowInteractions(box, items);
  bindRecentLoadMore(box);
  bindRecentDateBatch(box);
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
      let lastCompleted = -1;
      const wait = await awaitRefreshAccept(r, api, {
        onStatus: async (status) => {
          const completed = Number(status && status.refreshCompletedCount) || 0;
          if (completed === lastCompleted) return;
          lastCompleted = completed;
          if (completed <= 0) return;
          try {
            await reloadRecent();
            renderRecent();
          } catch (_) {
            /* next tick retries */
          }
        },
      });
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
        setRecentLastSuccessAt(Date.now());
        paintRecentRefreshHint(false);
        setRecentListError(null);
        renderRecent();
        const skippedPaused = Number(r && r.skippedPaused) || 0;
        if (!quietBusy && skippedPaused > 0) {
          notify(`已刷新，跳过 ${skippedPaused} 个已暂停自动更新的频道`, "muted");
        }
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
  if (!btn) return;

  // Seed idle hint from local cache; status/settings may refine it later.
  const cached = loadUiCache();
  if (cached && cached.feedSyncedAt) setRecentLastSuccessAt(cached.feedSyncedAt);
  paintRecentRefreshHint(isFullRefreshBusy());

  onFeedRefreshState(() => {
    const busy = isFullRefreshBusy();
    applyRefreshButtonBusy(btn, busy);
    paintRecentRefreshHint(busy);
  });

  // Best-effort: prefer the server schedule timestamp when available.
  void (async () => {
    try {
      const status = await api.status();
      const last =
        status &&
        status.schedule &&
        typeof status.schedule.lastSuccessAt === "number"
          ? status.schedule.lastSuccessAt
          : null;
      if (last) {
        setRecentLastSuccessAt(last);
        if (!isFullRefreshBusy()) paintRecentRefreshHint(false);
      }
    } catch (_) {
      /* keep cache fallback */
    }
  })();

  btn.addEventListener("click", async () => {
    if (isFullRefreshBusy()) return;
    try {
      const r = await requestFeedRefresh({ quietBusy: false });
      if (r && r.noop) return;
      setRecentLastSuccessAt(Date.now());
      paintRecentRefreshHint(false);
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
