/**
 * 频道剧集弹窗 — shared by every place a channel can be opened from.
 *
 * Episodes page in batches so a long index does not block the sheet, and the
 * channel header stays put while more rows append. Refresh / history index
 * can refill without dropping the channel context or already-visible window.
 */

import { escapeHtml } from "../lib/dom.js";
import { absoluteCoverUrl, colorFromString, fmtTime } from "../lib/format.js";
import { hydrateIconSlots, replaceIcon } from "../lib/icons.js";
import { api, isFailedResult, mutationFailureMessage } from "../lib/api.js";
import { openModal, closeModal, uiConfirm } from "../lib/modal.js";
import {
  mirrorPodcastAddsToHostQueue,
  notify,
  onQueueChange,
  reloadQueue,
  reloadSubs,
  rememberListProgress,
} from "../lib/actions.js";
import { copyText } from "../lib/clipboard.js";
import { trimSecondsFor } from "../lib/playbackTrim.js";
import {
  REFRESH_BUSY_TOAST,
  REFRESH_STILL_RUNNING_TOAST,
  applyRefreshButtonBusy,
  awaitRefreshAccept,
  humanizeRefreshFailure,
  isChannelRefreshBusy,
  isSkippedBusy,
  onFeedRefreshState,
  runFeedRefreshOne,
  trackRemoteRefreshBusy,
} from "../lib/feedRefresh.js";
import { episodeRowHtml, moreMenuHtml, completionMenuItem } from "../lib/rows.js";
import {
  buildQueueIndex,
  queueButtonAttrs,
  queueButtonState,
  repaintQueueButtons,
} from "../lib/queueMembership.js";
import * as Playback from "../lib/playback.js";
import { getData } from "../lib/store.js";
import { bindRowInteractions } from "./row-events.js";
import { renderSubs } from "./subs.js";
import { bindSkipEditor, renderSkipEditor, skipSummary } from "../lib/skipEditor.js";
import {
  BATCH_ADD_CHUNK,
  DEFAULT_HISTORY_INDEX_LIMIT,
  EPISODE_PAGE_SIZE,
  REFRESH_UP_TO_DATE_TOAST,
  buildBatchRanges,
  historyIndexCopy,
  pageEpisodes,
  preservedRenderCount,
} from "../lib/episodePages.js";

function emptyChannelState(subId = "") {
  return {
    modal: null,
    subId,
    title: "",
    customTitle: null,
    autoRefreshPaused: false,
    /** Channel star (starredAt > 0 on the subscription). Separate from episode favourites. */
    starred: false,
    author: "",
    description: "",
    url: "",
    coverUrl: null,
    lastSuccessAt: null,
    lastError: null,
    aboutExpanded: false,
    skipIntroSec: 0,
    skipOutroSec: 0,
    skipEditorRefresh: null,
    episodes: [],
    rendered: 0,
    busy: false,
    /** True until the first episode payload arrives — avoid flashing「共 0 集」. */
    loading: false,
    done: false,
    /** Server page cursor for GET /episodes?limit&offset */
    nextOffset: 0,
    hasMore: false,
    /** Next batch is being fetched/appended — list tail shows「正在加载…」. */
    loadingMore: false,
    /** Next batch failed — keep shown rows, tail offers retry, no auto retry. */
    loadFailed: false,
    total: 0,
    truncated: false,
    feedEpisodeCount: 0,
    capped: false,
    earliestConfirmed: false,
    historyIndexLimit: DEFAULT_HISTORY_INDEX_LIMIT,
    /** "desc" = newest first (default on every open), "asc" = oldest first. */
    order: "desc",
    /** Bumps on every (re)load so a stale response from a previous order is dropped. */
    loadSeq: 0,
    /** Bottom batch sheet state while it is open. */
    batch: null,
  };
}

/** Seed hero fields from the in-memory subscription row before network load. */
function prefillChannelFromSubs(subId) {
  const sub = (getData().subs || []).find((s) => s && s.id === subId);
  if (!sub) return;
  state.title = sub.title || "";
  state.customTitle = typeof sub.customTitle === "string" && sub.customTitle.trim() ? sub.customTitle.trim() : null;
  state.autoRefreshPaused = sub.autoRefreshPaused === true;
  state.starred = typeof sub.starredAt === "number" && sub.starredAt > 0;
  state.author = sub.author || "";
  state.description = sub.description || "";
  state.url = sub.channelUrl || sub.url || "";
  state.coverUrl = sub.coverUrl || null;
  state.lastSuccessAt = sub.lastSuccessAt || null;
  state.lastError = sub.lastError || null;
  const known =
    typeof sub.episodeCount === "number" && sub.episodeCount >= 0
      ? sub.episodeCount
      : Array.isArray(sub.episodes)
        ? sub.episodes.length
        : 0;
  if (known > 0) state.total = known;
  state.skipIntroSec = trimSecondsFor(sub.skipIntroSec, 0);
  state.skipOutroSec = trimSecondsFor(sub.skipOutroSec, 0);
}

let state = emptyChannelState();
/**
 * Monotonic across channel opens/closes (state.loadSeq restarts at 0 on reset),
 * so a page requested by a previous channel session can never look current.
 */
let loadSeqCounter = 0;

function captureLoadToken() {
  return { seq: state.loadSeq, subId: state.subId, order: currentOrder() };
}

function isStaleLoad(token) {
  return (
    !token ||
    token.seq !== state.loadSeq ||
    token.subId !== state.subId ||
    token.order !== currentOrder()
  );
}

function resetChannelState() {
  state = emptyChannelState();
}

function episodeFingerprint(ep) {
  if (!ep) return "";
  return String(ep.guid || ep.enclosureUrl || ep.id || ep.title || "");
}

function paintIndexStatus(body) {
  const el = body.querySelector("#channelIndexStatus");
  if (!el) return;
  const copy = historyIndexCopy({
    indexedCount: state.total,
    feedAvailableCount: state.feedEpisodeCount,
    capped: state.capped,
    cap: state.historyIndexLimit || DEFAULT_HISTORY_INDEX_LIMIT,
    earliestConfirmed: state.earliestConfirmed,
    earliestKept: state.earliestConfirmed,
  });
  el.hidden = !copy.text;
  el.className = "channel-index-status muted" + (copy.tone ? " is-" + copy.tone : "");
  el.textContent = copy.text;
}

/**
 * Tail row inside the episode list (scrolls with the rows):
 * - loading the next batch:「正在加载…」
 * - next batch failed: clickable「加载失败，点此重试」
 * - otherwise (normal scrolling, or everything loaded): nothing.
 * No fixed footer count /「加载更多」button any more.
 */
function paintTail(body) {
  const list = body.querySelector("#channelEpList");
  if (!list) return;
  const existing = list.querySelector("#channelEpTail");
  let mode = "";
  if (state.rendered > 0 && !state.done) {
    if (state.loadingMore) mode = "loading";
    else if (state.loadFailed) mode = "failed";
  }
  if (!mode) {
    if (existing) existing.remove();
    return;
  }
  const tail = existing || document.createElement("div");
  if (!existing) {
    tail.id = "channelEpTail";
    tail.className = "channel-ep-tail muted";
  }
  if (tail.dataset.mode !== mode) {
    tail.dataset.mode = mode;
    if (mode === "loading") {
      tail.setAttribute("role", "status");
      tail.innerHTML = `<span class="channel-ep-tail__loading">正在加载…</span>`;
    } else {
      tail.removeAttribute("role");
      tail.innerHTML =
        `<button type="button" class="channel-ep-tail__retry" id="channelEpRetry">加载失败，重试</button>`;
      const retry = tail.querySelector("#channelEpRetry");
      if (retry) retry.addEventListener("click", () => retryNextBatch(body));
    }
  }
  // Keep the tail as the last child even after rows were appended.
  if (tail.parentNode !== list || list.lastElementChild !== tail) list.appendChild(tail);
}

/** User tapped the failed tail: clear the failure and try the next batch again. */
async function retryNextBatch(body) {
  if (state.busy || state.done || state.loadingMore) return;
  const token = captureLoadToken();
  state.loadFailed = false;
  state.busy = true;
  state.loadingMore = true;
  paintTail(body);
  try {
    await renderNextBatch(body);
    if (isStaleLoad(token)) return;
    if (!state.loadFailed) await fillToScroll(body);
  } catch (_) {
    if (!isStaleLoad(token)) state.loadFailed = true;
  } finally {
    // A newer session (order / channel / reload) owns busy and the tail now.
    if (!isStaleLoad(token)) {
      state.loadingMore = false;
      state.busy = false;
      paintTail(body);
    }
  }
}

/** Load the next batch from scrolling. Skipped while the tail is in the failed state. */
function loadNextBatchAuto(body) {
  if (state.done || state.busy || state.loadFailed) return;
  const token = captureLoadToken();
  state.busy = true;
  Promise.resolve(renderNextBatch(body))
    .catch(() => {
      if (!isStaleLoad(token)) state.loadFailed = true;
    })
    .finally(() => {
      if (isStaleLoad(token)) return;
      state.busy = false;
      paintTail(body);
    });
}

function channelCoverHtml() {
  const abs = absoluteCoverUrl(state.coverUrl);
  if (abs) {
    return `<img class="channel-dialog__cover" src="${escapeHtml(abs)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`;
  }
  const letter = String(state.title || "?").trim().charAt(0).toUpperCase() || "?";
  return (
    `<div class="channel-dialog__cover cover-ph" style="background:${colorFromString(state.title || "")}">` +
    `${escapeHtml(letter)}</div>`
  );
}

/** Star button label and pressed state follow the subscription's star. */
function paintChannelStar(body) {
  const btn = body.querySelector("#channelStar");
  if (!btn) return;
  const starred = !!state.starred;
  const label = btn.querySelector("[data-channel-star-label]");
  if (label) label.textContent = starred ? "取消星标" : "星标";
  else btn.textContent = starred ? "取消星标" : "星标";
  btn.setAttribute("aria-pressed", starred ? "true" : "false");
  // Phones hide the text, so the accessible name lives on the button itself.
  const name = starred ? "取消星标" : "星标";
  btn.setAttribute("aria-label", name);
  btn.setAttribute("title", name);
  btn.classList.toggle("is-on", starred);
}

/** Repaint the subscription list / star rail behind the dialog, if it is on the page. */
function refreshSubsBehind() {
  try {
    if (document.getElementById("subList")) renderSubs();
  } catch (_) {}
}

function paintHero(body) {
  const cover = body.querySelector("#channelHeroCover");
  const title = body.querySelector("#channelHeroTitle");
  const author = body.querySelector("#channelHeroAuthor");
  const count = body.querySelector("#channelHeroCount");
  const desc = body.querySelector("#channelDesc");
  const moreBtn = body.querySelector("#channelDescMore");
  const extra = body.querySelector("#channelAboutExtra");
  const urlEl = body.querySelector("#channelUrl");
  const lastEl = body.querySelector("#channelLastSuccess");
  const displayTitle = state.customTitle || state.title || "";
  if (cover) cover.innerHTML = channelCoverHtml();
  if (title) title.textContent = displayTitle;
  if (author) {
    const a = String(state.author || "").trim();
    author.hidden = !a;
    author.textContent = a;
  }
  if (count) {
    const baseCount =
      state.loading && !state.total
        ? "加载中…"
        : state.total
          ? `共 ${state.total} 集`
          : "共 0 集";
    count.innerHTML =
      escapeHtml(baseCount) +
      (state.autoRefreshPaused
        ? ' <span class="channel-dialog__paused-badge">已暂停自动更新</span>'
        : "");
  }
  const text = String(state.description || "").trim();
  const hasDesc = !!text;
  if (desc) {
    desc.hidden = !hasDesc;
    desc.textContent = text;
    desc.classList.toggle("is-expanded", !!state.aboutExpanded);
  }
  if (moreBtn) {
    // No isolated 更多/收起 when there is no blurb to expand.
    moreBtn.hidden = !hasDesc;
    moreBtn.textContent = state.aboutExpanded ? "收起" : "更多";
    moreBtn.setAttribute("aria-expanded", state.aboutExpanded ? "true" : "false");
  }
  if (extra) {
    // With blurb: reveal URL / last success only after 更多.
    // Without blurb: keep them visible so the address is not trapped behind a missing toggle.
    extra.hidden = hasDesc ? !state.aboutExpanded : false;
  }
  if (urlEl) {
    urlEl.textContent = state.url || "";
    urlEl.title = state.url || "";
  }
  if (lastEl) {
    if (state.loading && !state.lastSuccessAt) lastEl.textContent = "加载中…";
    else {
      lastEl.textContent = state.lastSuccessAt
        ? `上次刷新成功 ${fmtTime(state.lastSuccessAt)}`
        : "还没有成功刷新记录";
    }
  }
  const pauseToggle = body.querySelector("#channelToggleAutoRefresh");
  if (pauseToggle) {
    pauseToggle.textContent = state.autoRefreshPaused ? "恢复自动更新" : "暂停自动更新";
    pauseToggle.setAttribute("aria-pressed", state.autoRefreshPaused ? "true" : "false");
  }
  paintChannelStar(body);
  const aliasInput = body.querySelector("#channelAliasInput");
  if (aliasInput && document.activeElement !== aliasInput) {
    aliasInput.value = state.customTitle || "";
    aliasInput.placeholder = state.title ? `原名：${state.title}（留空还原）` : "显示别名（留空还原原名）";
  }
  const aliasReset = body.querySelector("#channelAliasReset");
  if (aliasReset) {
    aliasReset.hidden = !state.customTitle;
  }
  paintSkipEditor(body);
}

/** Keep the action-row summary current; only build the form when expanded. */
function paintSkipEditor(body) {
  const box = body.querySelector("#channelSkipPanel");
  const mount = body.querySelector("#channelSkipMount");
  const valueEl = body.querySelector("[data-channel-skip-value]");
  if (!box || !mount) return;

  const toggle = body.querySelector("#channelSkipToggle");
  const currentEl = body.querySelector("[data-channel-skip-current]");
  const updateSummary = (intro, outro) => {
    const text = skipSummary(intro, outro);
    const configured = text !== "未设置";
    if (valueEl) {
      valueEl.textContent = text;
      // Unset channels keep the button short; the value only shows once set.
      valueEl.hidden = !configured;
    }
    if (currentEl) currentEl.textContent = text;
    if (toggle) {
      toggle.classList.toggle("is-set", configured);
      const label = configured ? `跳过片头片尾，${text}` : "跳过片头片尾";
      toggle.setAttribute("aria-label", label);
      toggle.title = label;
    }
  };
  updateSummary(state.skipIntroSec, state.skipOutroSec);

  if (box.dataset.boundReady === "1") {
    if (state.skipEditorRefresh) {
      state.skipEditorRefresh({
        skipIntroSec: state.skipIntroSec,
        skipOutroSec: state.skipOutroSec,
      });
    }
    return;
  }
  box.dataset.boundReady = "1";

  const build = () => {
    if (state.skipEditorRefresh || mount.childElementCount) return;
    const onSaved = (v) => {
      state.skipIntroSec = v.intro;
      state.skipOutroSec = v.outro;
      updateSummary(v.intro, v.outro);
    };
    const editor = renderSkipEditor({
      subscriptionId: state.subId,
      skipIntroSec: state.skipIntroSec,
      skipOutroSec: state.skipOutroSec,
      onSaved,
    });
    mount.appendChild(editor);
    const handle = bindSkipEditor(editor, {
      subscriptionId: state.subId,
      skipIntroSec: state.skipIntroSec,
      skipOutroSec: state.skipOutroSec,
      onSaved,
    });
    state.skipEditorRefresh = handle.refresh;
  };

  const setOpen = (open) => {
    box.hidden = !open;
    if (toggle) {
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.classList.toggle("is-open", open);
    }
    if (open) build();
  };
  if (toggle) {
    toggle.addEventListener("click", () => setOpen(box.hidden));
  }
  // Already open (e.g. restored markup) — mount immediately.
  if (!box.hidden) build();
}

/**
 * The top bar only holds the back button; the dialog is named by the channel
 * name in the hero (#channelHeroTitle), so nothing is written into the bar.
 */
function labelDialogByHeroTitle() {
  const dialog = document.getElementById("appModal");
  if (!dialog || typeof dialog.setAttribute !== "function") return;
  if (!document.getElementById("channelHeroTitle")) return;
  dialog.setAttribute("aria-labelledby", "channelHeroTitle");
  if (dialog.classList) dialog.classList.add("modal--channel-nav");
}

/**
 * @returns {Promise<"ready"|"end"|"failed">} "failed" keeps hasMore so the
 * batch can be retried; it is not treated as the end of the list.
 */
async function ensureLocalEpisodeBuffer(subId) {
  if (state.rendered < state.episodes.length) return "ready";
  if (!state.hasMore) return "end";
  const token = captureLoadToken();
  let more;
  try {
    more = await api.getEpisodes(subId, {
      limit: EPISODE_PAGE_SIZE,
      offset: state.nextOffset,
      order: token.order,
    });
  } catch (_) {
    return isStaleLoad(token) ? "stale" : "failed";
  }
  if (isStaleLoad(token)) return "stale";
  if (!more || !more.ok) return "failed";
  applyEpisodePayload(more, subId, { append: true });
  if (state.episodes.length > state.rendered) return "ready";
  // Server said ok but sent nothing new while promising more → treat as failure.
  return state.hasMore ? "failed" : "end";
}

async function renderNextBatch(body) {
  const list = body.querySelector("#channelEpList");
  if (!list || state.done) return;
  const token = captureLoadToken();
  // Only batches after the first screen count as「下一批」for the tail status.
  if (state.rendered > 0 && state.rendered >= state.episodes.length && state.hasMore) {
    state.loadingMore = true;
    paintTail(body);
  }
  if (state.rendered >= state.episodes.length) {
    const result = await ensureLocalEpisodeBuffer(state.subId);
    if (result === "stale" || isStaleLoad(token)) return;
    if (result !== "ready") {
      if (result === "failed") state.loadFailed = true;
      else state.done = true;
      state.loadingMore = false;
      paintTail(body);
      return;
    }
  }
  const page = pageEpisodes(state.episodes, state.rendered, EPISODE_PAGE_SIZE);
  if (!page.items.length) {
    state.done = !state.hasMore;
    if (!state.done) state.loadFailed = true;
    state.loadingMore = false;
    paintTail(body);
    return;
  }

  const startIdx = state.rendered;
  const qOpts = {
    currentSongId: Playback.currentSongId(),
    queueSongs: getData().queueSongs,
  };
  const queueIndex = buildQueueIndex(qOpts.queueSongs);
  const html = page.items
    .map((ep, i) => {
      const idx = startIdx + i;
      const queueState = queueButtonState(ep, queueIndex, qOpts);
      return episodeRowHtml(ep, idx, {
        showDate: true,
        // Channel dialog rows: no repeated show name;「日期 · 时长」, date shown on phones too.
        dateDurationMeta: true,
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
            title: ep.favorited ? "取消收藏" : "收藏",
            cls: "icon-btn--star",
            attrs: `aria-pressed="${ep.favorited ? "true" : "false"}"`,
          },
        ],
        moreHtml: moreMenuHtml(
          [
            { key: "cast", label: "投放到音箱", iconName: "speaker", attrs: `data-idx="${idx}"` },
            completionMenuItem(ep, idx),
          ],
          "ch-" + idx
        ),
      });
    })
    .join("");

  const wrapper = document.createElement("div");
  wrapper.innerHTML = html;
  bindRowInteractions(wrapper, state.episodes);
  while (wrapper.firstChild) list.appendChild(wrapper.firstChild);

  state.rendered = page.nextOffset;
  state.done = state.rendered >= state.episodes.length && !state.hasMore;
  state.loadFailed = false;
  state.loadingMore = false;
  paintTail(body);
}

async function fillToScroll(body) {
  const list = body.querySelector("#channelEpList");
  if (!list) return;
  const token = captureLoadToken();
  let guard = 0;
  while (
    !isStaleLoad(token) &&
    !state.done &&
    !state.loadFailed &&
    list.scrollHeight <= list.clientHeight + 8 &&
    guard < 50
  ) {
    const before = state.rendered;
    await renderNextBatch(body);
    guard += 1;
    if (state.rendered === before) break;
  }
}

function applyEpisodePayload(data, subId, opts = {}) {
  const append = !!opts.append;
  state.subId = subId;
  state.title = data.title || subId;
  const cachedSub = (getData().subs || []).find((s) => s && s.id === subId);
  state.customTitle = data.customTitle !== undefined ? (typeof data.customTitle === "string" && data.customTitle.trim() ? data.customTitle.trim() : null) : (cachedSub && cachedSub.customTitle ? cachedSub.customTitle : null);
  state.autoRefreshPaused = data.autoRefreshPaused !== undefined ? data.autoRefreshPaused === true : Boolean(cachedSub && cachedSub.autoRefreshPaused);
  state.author = typeof data.author === "string" ? data.author : "";
  state.description = typeof data.description === "string" ? data.description : "";
  state.url =
    typeof data.channelUrl === "string" && data.channelUrl
      ? data.channelUrl
      : typeof data.url === "string"
        ? data.url
        : state.url || "";
  state.coverUrl = data.coverUrl || null;
  state.lastSuccessAt =
    typeof data.lastSuccessAt === "number" && Number.isFinite(data.lastSuccessAt)
      ? data.lastSuccessAt
      : null;
  state.lastError = typeof data.lastError === "string" && data.lastError ? data.lastError : null;
  state.skipIntroSec = trimSecondsFor(
    data.skipIntroSec != null
      ? data.skipIntroSec
      : (getData().subs || []).find((s) => s && s.id === subId)?.skipIntroSec,
    0
  );
  state.skipOutroSec = trimSecondsFor(
    data.skipOutroSec != null
      ? data.skipOutroSec
      : (getData().subs || []).find((s) => s && s.id === subId)?.skipOutroSec,
    0
  );
  const batch = (data.episodes || []).map((ep) => ({
    ...ep,
    subscriptionId: ep.subscriptionId || subId,
    showTitle: ep.showTitle || state.title,
  }));
  state.episodes = append ? state.episodes.concat(batch) : batch;
  rememberListProgress(batch);
  state.total = Number(data.total != null ? data.total : state.episodes.length) || state.episodes.length;
  state.hasMore = !!data.hasMore;
  state.nextOffset =
    data.nextOffset != null && Number.isFinite(Number(data.nextOffset))
      ? Number(data.nextOffset)
      : state.episodes.length;
  state.truncated = !!data.truncated;
  state.feedEpisodeCount = Number(data.feedEpisodeCount) || state.total;
  state.capped = !!data.capped;
  state.earliestConfirmed = !!data.earliestConfirmed;
  state.historyIndexLimit = Number(data.historyIndexLimit || data.cap) || DEFAULT_HISTORY_INDEX_LIMIT;
}

function currentOrder() {
  return state.order === "asc" ? "asc" : "desc";
}

function paintOrderButton(body) {
  const btn = body.querySelector("#channelOrder");
  if (!btn) return;
  const asc = currentOrder() === "asc";
  const label = asc ? "最早在前" : "最新在前";
  const hint = asc
    ? "当前最早在前，点击切换为最新在前"
    : "当前最新在前，点击切换为最早在前";
  btn.classList.toggle("is-on", asc);
  btn.setAttribute("aria-pressed", asc ? "true" : "false");
  btn.setAttribute("aria-label", hint);
  btn.setAttribute("title", hint);
  const slot = btn.querySelector("[data-icon]");
  if (slot) slot.setAttribute("data-icon", asc ? "sortAsc" : "sortDesc");
  replaceIcon(btn, asc ? "sortAsc" : "sortDesc", 16);
  const text = btn.querySelector(".channel-order-btn__label");
  if (text) text.textContent = label;
}

/** 「批量加入」is unavailable while the first page loads or when there is nothing to add. */
function paintBatchButton(body) {
  const btn = body.querySelector("#channelAddAll");
  if (!btn || btn.dataset.busy === "1") return;
  const count = Number(state.total) || 0;
  btn.disabled = !!state.loading || count <= 0;
}

function batchResultToast(r, range) {
  const added = Number(r && r.added) || 0;
  const skipped = Number(r && r.skipped) || 0;
  if (!range) {
    if (added > 0) return { text: `已追加 ${added} 集到「播客」列表末尾`, kind: "ok" };
    if (skipped > 0) return { text: `这 ${skipped} 集已经在「播客」列表里`, kind: "muted" };
    return { text: "没有可加入的剧集", kind: "warn" };
  }
  const span = range.from === range.to ? `${range.from}` : `${range.from}–${range.to}`;
  if (added > 0 && skipped > 0) return { text: `已加入 ${added} 集，${skipped} 集已在列表`, kind: "ok" };
  if (added > 0) return { text: `已加入第 ${span} 集（共 ${added} 集）`, kind: "ok" };
  if (skipped > 0) return { text: `第 ${span} 集已在「播客」列表里`, kind: "muted" };
  return { text: "没有可加入的剧集", kind: "warn" };
}

async function afterBatchAdded(r) {
  if ((Number(r && r.added) || 0) <= 0) return;
  await reloadQueue().catch(() => {});
  if (Array.isArray(r.songIds) && r.songIds.length) {
    void mirrorPodcastAddsToHostQueue(r.songIds);
  }
}

function onBatchKeydown(ev) {
  if (!ev || ev.key !== "Escape") return;
  if (!state.batch) return;
  // Close only the sheet; the channel dialog underneath stays open.
  if (typeof ev.preventDefault === "function") ev.preventDefault();
  if (typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
  else if (typeof ev.stopPropagation === "function") ev.stopPropagation();
  if (state.batch.busy) return;
  closeBatchSheet(state.batch.body);
}

function closeBatchSheet(body, opts = {}) {
  const sheet = body && body.querySelector("#channelBatchSheet");
  if (state.batch && state.batch.onKey) {
    document.removeEventListener("keydown", state.batch.onKey, true);
  }
  state.batch = null;
  if (sheet) {
    sheet.hidden = true;
    sheet.setAttribute("hidden", "");
    const grid = sheet.querySelector("#channelBatchGrid");
    if (grid) grid.innerHTML = "";
  }
  if (opts.focus !== false) {
    const btn = body && body.querySelector("#channelAddAll");
    if (btn && typeof btn.focus === "function") btn.focus();
  }
}

function setBatchBusy(sheet, busy, activeBtn) {
  sheet.querySelectorAll("[data-batch-range]").forEach((b) => {
    b.disabled = busy;
    if (b !== activeBtn && b.dataset.label) b.textContent = b.dataset.label;
  });
  const cancel = sheet.querySelector("#channelBatchCancel");
  if (cancel) cancel.disabled = busy;
  if (activeBtn && busy) {
    activeBtn.classList.add("is-busy");
    activeBtn.textContent = `正在加入 ${activeBtn.dataset.label}…`;
  } else if (activeBtn) {
    activeBtn.classList.remove("is-busy");
    activeBtn.textContent = activeBtn.dataset.label || activeBtn.textContent;
  }
}

function openBatchSheet(body, subId) {
  const sheet = body.querySelector("#channelBatchSheet");
  if (!sheet) return;
  if (state.batch) closeBatchSheet(body, { focus: false });
  const total = Number(state.total) || 0;
  const order = currentOrder();
  const ranges = buildBatchRanges(total, order, BATCH_ADD_CHUNK);
  const sub = sheet.querySelector("#channelBatchSub");
  if (sub) {
    sub.textContent =
      order === "asc"
        ? `共 ${total} 集 · 当前最早在前（第 1 集为最早），追加到列表末尾`
        : `共 ${total} 集 · 当前最新在前（第 ${total} 集为最新），追加到列表末尾`;
  }
  const grid = sheet.querySelector("#channelBatchGrid");
  grid.innerHTML = ranges
    .map(
      (r, i) =>
        `<button type="button" class="channel-batch-sheet__range${r.fullWidth ? " is-full" : ""}" data-batch-range="${i}" data-label="${escapeHtml(r.label)}">${escapeHtml(r.label)}</button>`
    )
    .join("");
  const cancel = sheet.querySelector("#channelBatchCancel");
  if (cancel) cancel.disabled = false;

  const onKey = (ev) => onBatchKeydown(ev);
  state.batch = { body, subId, ranges, busy: false, onKey };
  document.addEventListener("keydown", onKey, true);

  grid.querySelectorAll("[data-batch-range]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-batch-range"));
      void runBatchRange(body, subId, idx, btn);
    });
  });

  sheet.hidden = false;
  sheet.removeAttribute("hidden");
  const panel = sheet.querySelector(".channel-batch-sheet__panel");
  const first = grid.querySelector("[data-batch-range]");
  const focusTarget = first || panel;
  if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
}

async function runBatchRange(body, subId, idx, btn) {
  const batch = state.batch;
  if (!batch || batch.busy) return;
  const range = batch.ranges[idx];
  const sheet = body.querySelector("#channelBatchSheet");
  if (!range || !sheet) return;
  batch.busy = true;
  setBatchBusy(sheet, true, btn);
  let r;
  try {
    r = await api.queueAddShow(subId, {
      order: currentOrder(),
      offset: range.offset,
      limit: range.limit,
    });
  } catch (e) {
    r = { ok: false, error: String((e && e.message) || e) };
  }
  // The dialog may have closed, or the sheet been replaced, while waiting.
  if (state.batch !== batch) return;
  if (!r || r.ok === false) {
    batch.busy = false;
    setBatchBusy(sheet, false, btn);
    const why = r && r.error ? `：${String(r.error)}` : "";
    notify(`加入「播客」列表失败${why}`, "err");
    return;
  }
  const result = batchResultToast(r, range);
  closeBatchSheet(body);
  notify(result.text, result.kind);
  await afterBatchAdded(r);
}

/** ≤100 episodes: append the whole show in the current order, no sheet. */
async function addWholeShow(btn, subId) {
  if (btn.dataset.busy === "1") return;
  const prevHtml = btn.innerHTML;
  btn.dataset.busy = "1";
  btn.disabled = true;
  btn.textContent = "正在加入…";
  try {
    const r = await api.queueAddShow(subId, { order: currentOrder() });
    if (!r || r.ok === false) {
      notify((r && r.error) || "加入「播客」列表失败", "err");
      return;
    }
    const result = batchResultToast(r, null);
    notify(result.text, result.kind);
    await afterBatchAdded(r);
  } catch (e) {
    notify(`加入「播客」列表失败：${String((e && e.message) || e)}`, "err");
  } finally {
    btn.dataset.busy = "";
    btn.disabled = false;
    btn.innerHTML = prevHtml;
  }
}

/**
 * Read the channel's episodes. When `preserve` is set, already-shown rows and
 * the current scroll stay instead of jumping back to an empty loading state.
 */
async function loadEpisodes(body, subId, opts = {}) {
  const list = body.querySelector("#channelEpList");
  if (!list) return;

  const preserve = !!opts.preserve && state.subId === subId && state.rendered > 0;
  const keepShown = preserve
    ? preservedRenderCount({
        previousShown: state.rendered,
        previousSubId: state.subId,
        nextSubId: subId,
        nextTotal: state.total,
      })
    : 0;
  const scrollTop = preserve ? list.scrollTop : 0;

  if (!preserve) {
    state.rendered = 0;
    state.done = false;
    list.innerHTML = '<div class="empty">加载中…</div>';
  }
  state.loadFailed = false;
  state.loadingMore = false;
  state.busy = true;
  paintTail(body);

  state.loadSeq = ++loadSeqCounter;
  const seq = state.loadSeq;
  const order = state.order === "asc" ? "asc" : "desc";

  let data;
  try {
    // First page only — do not follow hasMore here (that re-downloads the whole channel).
    data = await api.getEpisodes(subId, { limit: EPISODE_PAGE_SIZE, offset: 0, order });
  } catch (e) {
    if (seq !== state.loadSeq) return;
    list.innerHTML = `<div class="empty">加载剧集失败：${escapeHtml(String(e))}</div>`;
    state.loading = false;
    state.busy = false;
    state.done = true;
    paintHero(body);
    paintBatchButton(body);
    paintTail(body);
    return;
  }

  if (seq !== state.loadSeq) return;
  if (!data || !data.ok) {
    list.innerHTML = `<div class="empty">${escapeHtml((data && data.error) || "加载剧集失败")}</div>`;
    state.loading = false;
    state.busy = false;
    state.done = true;
    paintHero(body);
    paintBatchButton(body);
    paintTail(body);
    return;
  }

  applyEpisodePayload(data, subId, { append: false });
  state.loading = false;
  paintHero(body);
  paintIndexStatus(body);

  const target = preserve
    ? preservedRenderCount({
        previousShown: keepShown || state.rendered,
        previousSubId: subId,
        nextSubId: subId,
        nextTotal: state.total,
      })
    : 0;

  // After refresh, pull enough server pages to restore the previously shown rows.
  const want = Math.max(EPISODE_PAGE_SIZE, target);
  let restoreFailed = false;
  while (seq === state.loadSeq && state.episodes.length < want && state.hasMore) {
    let more = null;
    try {
      more = await api.getEpisodes(subId, {
        limit: EPISODE_PAGE_SIZE,
        offset: state.nextOffset,
        order,
      });
    } catch (_) {
      more = null;
    }
    if (seq !== state.loadSeq) return;
    if (!more || !more.ok) {
      restoreFailed = true;
      break;
    }
    applyEpisodePayload(more, subId, { append: true });
  }

  if (seq !== state.loadSeq) return;
  state.rendered = 0;
  state.done = false;
  list.innerHTML = "";
  paintBatchButton(body);
  if (!state.episodes.length) {
    list.innerHTML = '<div class="empty">这个频道还没有剧集。点「刷新」重新拉取。</div>';
    state.busy = false;
    state.done = true;
    paintTail(body);
    return;
  }

  while (seq === state.loadSeq && state.rendered < want && state.rendered < state.episodes.length) {
    await renderNextBatch(body);
  }
  if (seq !== state.loadSeq) return;
  // done only when local buffer is exhausted and the server has no more pages
  if (state.rendered >= state.episodes.length && !state.hasMore) state.done = true;
  // A failed restore page is a failed next batch, not the end of the list.
  if (restoreFailed && !state.done) state.loadFailed = true;
  state.busy = false;
  paintBatchButton(body);
  paintTail(body);
  requestAnimationFrame(() => {
    void fillToScroll(body).then(() => {
      if (seq !== state.loadSeq) return;
      list.scrollTop = preserve ? scrollTop : 0;
    });
  });
}

export function closeChannelDialog() {
  resetChannelState();
  closeModal();
}

export async function openChannelDialog(subId) {
  if (!subId) return;

  state = emptyChannelState(subId);
  state.busy = true;
  state.loading = true;
  prefillChannelFromSubs(subId);

  const body = document.createElement("div");
  body.className = "channel-dialog";
  const initialCount =
    state.loading && !state.total ? "加载中…" : state.total ? `共 ${state.total} 集` : "加载中…";
  body.innerHTML =
    `<div class="channel-dialog__head">` +
    `<div class="channel-dialog__hero">` +
    `<div class="channel-dialog__cover-wrap" id="channelHeroCover"></div>` +
    `<div class="channel-dialog__hero-text">` +
    `<div class="channel-dialog__hero-title" id="channelHeroTitle"></div>` +
    `<div class="channel-dialog__hero-author muted" id="channelHeroAuthor" hidden></div>` +
    `<div class="channel-dialog__hero-count muted" id="channelHeroCount">${escapeHtml(initialCount)}</div>` +
    `</div>` +
    // Subscribed channel only: unsubscribe + channel star on the right of the cover row.
    // Desktop shows short text; phones show icons only (labels hidden by CSS, names via aria-label).
    `<div class="channel-dialog__hero-actions">` +
    `<button type="button" class="btn btn--ghost channel-dialog__manage-btn" id="channelUnsubscribe" aria-label="取消订阅" title="取消订阅">` +
    `<span class="channel-dialog__unsub-icon" data-icon="circleMinus" data-size="18"></span><span class="channel-dialog__btn-label">取消订阅</span></button>` +
    `<button type="button" class="btn btn--ghost channel-dialog__manage-btn channel-dialog__star-btn" id="channelStar" aria-pressed="${state.starred ? "true" : "false"}" aria-label="${state.starred ? "取消星标" : "星标"}" title="${state.starred ? "取消星标" : "星标"}">` +
    `<span data-icon="star" data-size="14"></span><span class="channel-dialog__btn-label" data-channel-star-label>${state.starred ? "取消星标" : "星标"}</span></button>` +
    `</div></div>` +
    `<div class="channel-dialog__about">` +
    `<div class="channel-dialog__desc" id="channelDesc" hidden></div>` +
    `<button type="button" class="channel-dialog__more" id="channelDescMore" aria-expanded="false" hidden>更多</button>` +
    `<div class="channel-dialog__about-extra" id="channelAboutExtra" hidden>` +
    `<div class="channel-dialog__url-row">` +
    `<code class="channel-dialog__url" id="channelUrl"></code>` +
    `<button type="button" class="btn btn--ghost btn--sm" id="channelCopyUrl" title="复制源地址">` +
    `<span data-icon="copy" data-size="14"></span><span>复制</span></button>` +
    `</div>` +
    `<div class="channel-dialog__meta-row">` +
    `<div class="channel-dialog__last-success muted" id="channelLastSuccess"></div>` +
    `<button type="button" class="btn btn--ghost btn--sm" id="channelToggleAutoRefresh" aria-pressed="false">暂停自动更新</button>` +
    `</div>` +
    `<div class="channel-dialog__alias-row">` +
    `<input type="text" id="channelAliasInput" maxlength="80" placeholder="显示别名（留空还原原名）" aria-label="频道显示别名" />` +
    `<button type="button" class="btn btn--ghost btn--sm" id="channelAliasSave">保存别名</button>` +
    `<button type="button" class="btn btn--ghost btn--sm" id="channelAliasReset" hidden>还原原名</button>` +
    `</div>` +
    `</div></div>` +
    `<div class="channel-dialog__actions">` +
    `<button type="button" class="chip-btn" id="channelRefresh" title="刷新该频道的节目">` +
    `<span data-icon="rotateCcw" data-size="14"></span><span data-refresh-label>刷新</span></button>` +
    `<button type="button" class="chip-btn" id="channelAddAll" title="把剧集追加到「播客」列表末尾" disabled>` +
    `<span data-icon="listPlus" data-size="14"></span><span>批量加入</span></button>` +
    `<button type="button" class="chip-btn channel-skip-btn" id="channelSkipToggle" aria-expanded="false" aria-controls="channelSkipPanel" aria-label="跳过片头片尾" title="跳过片头片尾">` +
    `<span data-icon="clock" data-size="14"></span>` +
    `<span class="channel-skip-btn__label">跳过片头片尾</span>` +
    `<span class="channel-skip-btn__short" aria-hidden="true">跳过</span>` +
    `<span class="channel-dialog__skip-value" data-channel-skip-value hidden></span>` +
    `</button>` +
    `<button type="button" class="chip-btn channel-order-btn" id="channelOrder" aria-pressed="false" aria-label="当前最新在前，点击切换为最早在前" title="当前最新在前，点击切换为最早在前">` +
    `<span data-icon="sortDesc" data-size="16"></span><span class="channel-order-btn__label">最新在前</span></button>` +
    `</div>` +
    `<div class="channel-dialog__skip" id="channelSkipPanel" hidden>` +
    `<div class="channel-dialog__skip-head">` +
    `<span class="channel-dialog__skip-title">跳过片头片尾</span>` +
    `<span class="muted channel-dialog__skip-current" data-channel-skip-current></span>` +
    `</div>` +
    `<p class="muted channel-dialog__skip-hint">本机生效，不影响投放音箱。有中途进度时仍从进度续播。</p>` +
    `<div class="channel-dialog__skip-mount" id="channelSkipMount"></div>` +
    `</div>` +
    `</div>` +
    `<div class="channel-batch-sheet" id="channelBatchSheet" hidden>` +
    `<div class="channel-batch-sheet__mask" data-batch-mask></div>` +
    `<div class="channel-batch-sheet__panel" role="dialog" aria-modal="true" aria-labelledby="channelBatchTitle" tabindex="-1">` +
    `<div class="channel-batch-sheet__grab" aria-hidden="true"></div>` +
    `<div class="channel-batch-sheet__head">` +
    `<span class="channel-batch-sheet__icon" data-icon="listPlus" data-size="16"></span>` +
    `<div class="channel-batch-sheet__titles">` +
    `<div class="channel-batch-sheet__title" id="channelBatchTitle">批量加入「播客」列表</div>` +
    `<div class="channel-batch-sheet__sub muted" id="channelBatchSub"></div>` +
    `</div></div>` +
    `<div class="channel-batch-sheet__grid" id="channelBatchGrid"></div>` +
    `<button type="button" class="btn btn--ghost channel-batch-sheet__cancel" id="channelBatchCancel">取消</button>` +
    `</div></div>` +
    `<div class="channel-index-status muted" id="channelIndexStatus" hidden></div>` +
    `<div class="ep-list channel-dialog__list" id="channelEpList"></div>`;

  const list = body.querySelector("#channelEpList");
  list.innerHTML = '<div class="empty">加载中…</div>';
  hydrateIconSlots(body);

  const channelRefreshBtn = body.querySelector("#channelRefresh");
  const stopRefreshUi = onFeedRefreshState(() => {
    applyRefreshButtonBusy(channelRefreshBtn, isChannelRefreshBusy(subId));
  });
  paintHero(body);

  body.querySelector("#channelDescMore").addEventListener("click", () => {
    state.aboutExpanded = !state.aboutExpanded;
    paintHero(body);
  });
  body.querySelector("#channelCopyUrl").addEventListener("click", async () => {
    const ok = await copyText(String(state.url || ""));
    if (ok) notify("已复制源地址", "ok");
    else notify("复制失败，请手动选择地址复制", "warn");
  });

  const pauseToggleBtn = body.querySelector("#channelToggleAutoRefresh");
  if (pauseToggleBtn) {
    pauseToggleBtn.addEventListener("click", async () => {
      const nextPaused = !state.autoRefreshPaused;
      pauseToggleBtn.disabled = true;
      try {
        const r = await api.setAutoRefreshPaused(subId, nextPaused);
        if (!r || !r.ok) {
          notify((r && r.error) || "自动更新设置保存失败", "err");
          return;
        }
        state.autoRefreshPaused = nextPaused;
        paintHero(body);
        notify(nextPaused ? "已暂停该频道自动更新" : "已恢复该频道自动更新", "ok");
        void reloadSubs();
      } catch (e) {
        notify(String(e), "err");
      } finally {
        pauseToggleBtn.disabled = false;
      }
    });
  }

  const saveAlias = async (rawValue) => {
    const saveBtn = body.querySelector("#channelAliasSave");
    const resetBtn = body.querySelector("#channelAliasReset");
    const val = typeof rawValue === "string" ? rawValue.trim() : "";
    if (saveBtn) saveBtn.disabled = true;
    if (resetBtn) resetBtn.disabled = true;
    try {
      const r = await api.updateSubscriptionCustomTitle(subId, val || null);
      if (!r || !r.ok) {
        notify((r && r.error) || "别名保存失败", "err");
        return;
      }
      state.customTitle =
        r.subscription && typeof r.subscription.customTitle === "string" && r.subscription.customTitle
          ? r.subscription.customTitle
          : null;
      paintHero(body);
      notify(state.customTitle ? "已更新显示别名" : "已还原原名", "ok");
      void reloadSubs();
    } catch (e) {
      notify(String(e), "err");
    } finally {
      if (saveBtn) saveBtn.disabled = false;
      if (resetBtn) resetBtn.disabled = false;
    }
  };
  const aliasSaveBtn = body.querySelector("#channelAliasSave");
  const aliasResetBtn = body.querySelector("#channelAliasReset");
  const aliasInputEl = body.querySelector("#channelAliasInput");
  if (aliasSaveBtn && aliasInputEl) {
    aliasSaveBtn.addEventListener("click", () => void saveAlias(aliasInputEl.value));
    aliasInputEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        void saveAlias(aliasInputEl.value);
      }
    });
  }
  if (aliasResetBtn) {
    aliasResetBtn.addEventListener("click", () => void saveAlias(""));
  }

  const starBtn = body.querySelector("#channelStar");
  if (starBtn) {
    starBtn.addEventListener("click", async () => {
      if (starBtn.disabled) return;
      const next = !state.starred;
      starBtn.disabled = true;
      try {
        // Same endpoint and feedback as the subscription list's「星标 / 取消星标」.
        const r = await api.starSubscription(subId, next);
        if (!r || !r.ok) {
          notify(r && r.error ? mutationFailureMessage(r.error, "星标保存失败") : "星标保存失败", "err");
          return;
        }
        const saved = r.subscription && typeof r.subscription.starredAt === "number" && r.subscription.starredAt > 0;
        state.starred = r.subscription ? saved : next;
        paintChannelStar(body);
        notify(state.starred ? "已星标" : "已取消星标", "ok");
        await reloadSubs();
        refreshSubsBehind();
      } catch (e) {
        notify(mutationFailureMessage(e, "星标保存失败"), "err");
      } finally {
        starBtn.disabled = false;
      }
    });
  }

  const unsubscribeBtn = body.querySelector("#channelUnsubscribe");
  if (unsubscribeBtn) {
    unsubscribeBtn.addEventListener("click", async () => {
      if (unsubscribeBtn.disabled) return;
      unsubscribeBtn.disabled = true;
      // The shared confirm replaces the single modal, which closes this dialog.
      // Cancelling the confirm reopens the channel; confirming leaves it closed.
      let ok = false;
      try {
        ok = await uiConfirm({
          title: "取消订阅",
          message: "取消后该频道将从订阅列表移除。「播客」列表与进度不会自动清除。",
          okText: "取消订阅",
          danger: true,
        });
      } catch (_) {
        ok = false;
      }
      if (!ok) {
        await openChannelDialog(subId);
        return;
      }
      // The confirm already closed this channel dialog. If the delete fails
      // (expired login, no permission, request error) say so and reopen it,
      // so the screen does not look as if the channel was unsubscribed.
      try {
        const r = await api.deleteSubscription(subId);
        if (isFailedResult(r)) {
          notify(mutationFailureMessage(r.error || r.reason || "", "取消订阅失败"), "err");
          await openChannelDialog(subId);
          return;
        }
        notify("已取消订阅", "ok");
        await reloadSubs();
        refreshSubsBehind();
      } catch (e) {
        notify(mutationFailureMessage(e, "取消订阅失败"), "err");
        await openChannelDialog(subId);
      }
    });
  }

  const stopQueueUi = onQueueChange((index, opts) => {
    const listEl = body.querySelector("#channelEpList");
    if (!listEl) return;
    repaintQueueButtons(listEl, index, opts);
  });

  openModal({
    title: "",
    body,
    size: "wide",
    actions: [],
    closeIcon: "arrowLeft",
    closeLabel: "返回",
    closeLeading: true,
    onClose: () => {
      try {
        stopRefreshUi();
      } catch (_) {}
      try {
        stopQueueUi();
      } catch (_) {}
      closeBatchSheet(body, { focus: false });
      resetChannelState();
    },
  });
  labelDialogByHeroTitle();

  body.querySelector("#channelAddAll").addEventListener("click", () => {
    const btn = body.querySelector("#channelAddAll");
    if (!btn || btn.disabled || btn.dataset.busy === "1" || state.loading) return;
    const count = Number(state.total) || state.episodes.length;
    if (!count) {
      notify("没有可加入的剧集", "warn");
      return;
    }
    if (count > BATCH_ADD_CHUNK) {
      openBatchSheet(body, subId);
      return;
    }
    void addWholeShow(btn, subId);
  });

  body.querySelector("#channelOrder").addEventListener("click", async () => {
    if (state.batch && state.batch.busy) return;
    if (state.batch) closeBatchSheet(body, { focus: false });
    state.order = currentOrder() === "asc" ? "desc" : "asc";
    paintOrderButton(body);
    notify(state.order === "asc" ? "已切换为最早在前" : "已切换为最新在前", "muted");
    const listEl = body.querySelector("#channelEpList");
    if (listEl) listEl.scrollTop = 0;
    await loadEpisodes(body, subId);
    if (listEl) listEl.scrollTop = 0;
  });

  const batchSheet = body.querySelector("#channelBatchSheet");
  batchSheet.querySelector("[data-batch-mask]").addEventListener("click", () => {
    if (state.batch && state.batch.busy) return;
    closeBatchSheet(body);
  });
  batchSheet.querySelector("#channelBatchCancel").addEventListener("click", () => {
    if (state.batch && state.batch.busy) return;
    closeBatchSheet(body);
  });
  paintOrderButton(body);
  paintBatchButton(body);

  channelRefreshBtn.addEventListener("click", async () => {
    if (isChannelRefreshBusy(subId)) return;
    const prevTotal = state.total;
    const prevTop = episodeFingerprint(state.episodes[0]);
    try {
      const r = await runFeedRefreshOne({
        subscriptionId: subId,
        refreshOne: () => api.refreshOne(subId),
        afterRefresh: async (result) => {
          if (!result || result.noop) return;
          const wait = await awaitRefreshAccept(result, api, { subscriptionId: subId });
          if (wait.skipped) {
            notify(REFRESH_BUSY_TOAST, "warn");
            return;
          }
          if (wait.timedOut) {
            notify(REFRESH_STILL_RUNNING_TOAST, "warn");
            return;
          }
          // Accept path: outcome lives on lastError / episode fingerprint after idle.
          await loadEpisodes(body, subId, { preserve: true });
          if (state.lastError) {
            notify(humanizeRefreshFailure(state.lastError), "err");
            return;
          }
          if (result.ok || result.started) {
            const unchanged =
              state.total === prevTotal && episodeFingerprint(state.episodes[0]) === prevTop;
            notify(unchanged ? REFRESH_UP_TO_DATE_TOAST : "已刷新该频道", unchanged ? "muted" : "ok");
          } else {
            notify(humanizeRefreshFailure(result), "err");
          }
        },
      });
      if (r && r.noop) return;
    } catch (e) {
      if (isSkippedBusy(e)) {
        notify(REFRESH_BUSY_TOAST, "warn");
        void trackRemoteRefreshBusy(api);
        return;
      }
      notify(humanizeRefreshFailure(e), "err");
      await loadEpisodes(body, subId, { preserve: true });
    }
  });

  list.addEventListener(
    "scroll",
    () => {
      if (list.scrollTop + list.clientHeight >= list.scrollHeight - 120) {
        loadNextBatchAuto(body);
      }
    },
    { passive: true }
  );

  await loadEpisodes(body, subId);
}
