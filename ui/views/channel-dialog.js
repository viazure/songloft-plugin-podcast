/**
 * 频道剧集弹窗 — shared by every place a channel can be opened from.
 *
 * Episodes page in batches so a long index does not block the sheet, and the
 * channel header stays put while more rows append. Refresh / history index
 * can refill without dropping the channel context or already-visible window.
 */

import { escapeHtml } from "../lib/dom.js";
import { absoluteCoverUrl, colorFromString, fmtTime } from "../lib/format.js";
import { hydrateIconSlots } from "../lib/icons.js";
import { api } from "../lib/api.js";
import { openModal, closeModal } from "../lib/modal.js";
import {
  mirrorPodcastAddsToHostQueue,
  notify,
  onQueueChange,
  reloadQueue,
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
import { bindSkipEditor, renderSkipEditor, skipSummary } from "../lib/skipEditor.js";
import {
  DEFAULT_HISTORY_INDEX_LIMIT,
  EPISODE_PAGE_SIZE,
  REFRESH_UP_TO_DATE_TOAST,
  addAllConfirmCopy,
  historyIndexCopy,
  pageEpisodes,
  preservedRenderCount,
  shouldConfirmAddAll,
} from "../lib/episodePages.js";

function emptyChannelState(subId = "") {
  return {
    modal: null,
    subId,
    title: "",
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
  };
}

/** Seed hero fields from the in-memory subscription row before network load. */
function prefillChannelFromSubs(subId) {
  const sub = (getData().subs || []).find((s) => s && s.id === subId);
  if (!sub) return;
  state.title = sub.title || "";
  state.author = sub.author || "";
  state.description = sub.description || "";
  state.url = sub.url || "";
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

function resetChannelState() {
  state = emptyChannelState();
}

function episodeFingerprint(ep) {
  if (!ep) return "";
  return String(ep.guid || ep.enclosureUrl || ep.id || ep.title || "");
}

function askAddAllConfirm(body, count, cap = DEFAULT_HISTORY_INDEX_LIMIT) {
  return new Promise((resolve) => {
    const box = body.querySelector("#channelAddAllConfirm");
    const addBtn = body.querySelector("#channelAddAll");
    if (!box) {
      resolve(false);
      return;
    }
    const prevDisabled = addBtn ? addBtn.disabled : false;
    if (addBtn) addBtn.disabled = true;
    box.hidden = false;
    box.innerHTML =
      `<p>${escapeHtml(addAllConfirmCopy(count, cap))}</p>` +
      `<div class="channel-addall-confirm__actions">` +
      `<button type="button" class="btn btn--ghost btn--sm" data-addall="no">取消</button>` +
      `<button type="button" class="btn btn--primary btn--sm" data-addall="yes">确定加入整表</button>` +
      `</div>`;
    const done = (value) => {
      box.hidden = true;
      box.innerHTML = "";
      if (addBtn) addBtn.disabled = prevDisabled;
      resolve(value);
    };
    box.querySelector('[data-addall="yes"]').addEventListener("click", () => done(true));
    box.querySelector('[data-addall="no"]').addEventListener("click", () => done(false));
  });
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
        `<button type="button" class="channel-ep-tail__retry" id="channelEpRetry">加载失败，点此重试</button>`;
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
  state.loadFailed = false;
  state.busy = true;
  state.loadingMore = true;
  paintTail(body);
  try {
    await renderNextBatch(body);
    if (!state.loadFailed) await fillToScroll(body);
  } catch (_) {
    state.loadFailed = true;
  } finally {
    state.loadingMore = false;
    state.busy = false;
    paintTail(body);
  }
}

/** Load the next batch from scrolling. Skipped while the tail is in the failed state. */
function loadNextBatchAuto(body) {
  if (state.done || state.busy || state.loadFailed) return;
  state.busy = true;
  Promise.resolve(renderNextBatch(body))
    .catch(() => {
      state.loadFailed = true;
    })
    .finally(() => {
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
  if (cover) cover.innerHTML = channelCoverHtml();
  if (title) title.textContent = state.title || "";
  if (author) {
    const a = String(state.author || "").trim();
    author.hidden = !a;
    author.textContent = a;
  }
  if (count) {
    if (state.loading && !state.total) count.textContent = "加载中…";
    else count.textContent = state.total ? `共 ${state.total} 集` : "共 0 集";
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
  paintSkipEditor(body);
}

/** Keep the collapsed summary current; only build the form when expanded. */
function paintSkipEditor(body) {
  const box = body.querySelector("#channelSkipPanel");
  const mount = body.querySelector("#channelSkipMount");
  const valueEl = body.querySelector("[data-channel-skip-value]");
  if (!box || !mount) return;

  const updateSummary = (intro, outro) => {
    if (valueEl) valueEl.textContent = skipSummary(intro, outro);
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

  box.addEventListener("toggle", () => {
    if (box.open) build();
  });
  // Already open (e.g. restored markup) — mount immediately.
  if (box.open) build();
}

function setModalTitle(text) {
  const titleEl = document.getElementById("appModalTitle");
  if (!titleEl) return;
  titleEl.textContent = text || "";
  titleEl.style.display = text ? "" : "none";
}

/**
 * @returns {Promise<"ready"|"end"|"failed">} "failed" keeps hasMore so the
 * batch can be retried; it is not treated as the end of the list.
 */
async function ensureLocalEpisodeBuffer(subId) {
  if (state.rendered < state.episodes.length) return "ready";
  if (!state.hasMore) return "end";
  let more;
  try {
    more = await api.getEpisodes(subId, {
      limit: EPISODE_PAGE_SIZE,
      offset: state.nextOffset,
    });
  } catch (_) {
    return "failed";
  }
  if (!more || !more.ok) return "failed";
  applyEpisodePayload(more, subId, { append: true });
  if (state.episodes.length > state.rendered) return "ready";
  // Server said ok but sent nothing new while promising more → treat as failure.
  return state.hasMore ? "failed" : "end";
}

async function renderNextBatch(body) {
  const list = body.querySelector("#channelEpList");
  if (!list || state.done) return;
  // Only batches after the first screen count as「下一批」for the tail status.
  if (state.rendered > 0 && state.rendered >= state.episodes.length && state.hasMore) {
    state.loadingMore = true;
    paintTail(body);
  }
  if (state.rendered >= state.episodes.length) {
    const result = await ensureLocalEpisodeBuffer(state.subId);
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
  let guard = 0;
  while (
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
  state.author = typeof data.author === "string" ? data.author : "";
  state.description = typeof data.description === "string" ? data.description : "";
  state.url = typeof data.url === "string" ? data.url : state.url || "";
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

  let data;
  try {
    // First page only — do not follow hasMore here (that re-downloads the whole channel).
    data = await api.getEpisodes(subId, { limit: EPISODE_PAGE_SIZE, offset: 0 });
  } catch (e) {
    list.innerHTML = `<div class="empty">加载剧集失败：${escapeHtml(String(e))}</div>`;
    state.loading = false;
    state.busy = false;
    state.done = true;
    paintHero(body);
    paintTail(body);
    return;
  }

  if (!data || !data.ok) {
    list.innerHTML = `<div class="empty">${escapeHtml((data && data.error) || "加载剧集失败")}</div>`;
    state.loading = false;
    state.busy = false;
    state.done = true;
    paintHero(body);
    paintTail(body);
    return;
  }

  applyEpisodePayload(data, subId, { append: false });
  state.loading = false;
  setModalTitle(state.title || "");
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
  while (state.episodes.length < want && state.hasMore) {
    let more = null;
    try {
      more = await api.getEpisodes(subId, {
        limit: EPISODE_PAGE_SIZE,
        offset: state.nextOffset,
      });
    } catch (_) {
      more = null;
    }
    if (!more || !more.ok) {
      restoreFailed = true;
      break;
    }
    applyEpisodePayload(more, subId, { append: true });
  }

  state.rendered = 0;
  state.done = false;
  list.innerHTML = "";
  if (!state.episodes.length) {
    list.innerHTML = '<div class="empty">该订阅还没有剧集。点「刷新」重新拉取。</div>';
    state.busy = false;
    state.done = true;
    paintTail(body);
    return;
  }

  while (state.rendered < want && state.rendered < state.episodes.length) await renderNextBatch(body);
  // done only when local buffer is exhausted and the server has no more pages
  if (state.rendered >= state.episodes.length && !state.hasMore) state.done = true;
  // A failed restore page is a failed next batch, not the end of the list.
  if (restoreFailed && !state.done) state.loadFailed = true;
  state.busy = false;
  paintTail(body);
  requestAnimationFrame(() => {
    void fillToScroll(body).then(() => {
      if (preserve) list.scrollTop = scrollTop;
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
    `<div class="channel-dialog__last-success muted" id="channelLastSuccess"></div>` +
    `</div></div>` +
    `<details class="channel-dialog__skip" id="channelSkipPanel">` +
    `<summary class="channel-dialog__skip-summary">` +
    `<span>跳过片头片尾</span>` +
    `<span class="muted channel-dialog__skip-value" data-channel-skip-value></span>` +
    `</summary>` +
    `<p class="muted channel-dialog__skip-hint">本机生效，不影响投放音箱。有中途进度时仍从进度续播。</p>` +
    `<div class="channel-dialog__skip-mount" id="channelSkipMount"></div>` +
    `</details>` +
    `<div class="channel-dialog__actions">` +
    `<button type="button" class="chip-btn" id="channelRefresh" title="刷新该频道的节目">` +
    `<span data-icon="rotateCcw" data-size="14"></span><span data-refresh-label>刷新</span></button>` +
    `<button type="button" class="chip-btn" id="channelAddAll" title="将当前已索引剧集全部追加到「播客」列表末尾">` +
    `<span data-icon="listPlus" data-size="14"></span><span>全部加入</span></button>` +
    `</div>` +
    `</div>` +
    `<div class="channel-addall-confirm" id="channelAddAllConfirm" hidden></div>` +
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
      resetChannelState();
    },
  });

  body.querySelector("#channelAddAll").addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    const count = Number(state.total) || state.episodes.length;
    if (!count) {
      notify("没有可加入的剧集", "warn");
      return;
    }
    if (shouldConfirmAddAll(count)) {
      const accepted = await askAddAllConfirm(body, count, state.historyIndexLimit || DEFAULT_HISTORY_INDEX_LIMIT);
      if (!accepted) {
        notify("已取消，未加入「播客」列表", "muted");
        return;
      }
    }
    // Snapshot the markup, not just the text: the chip has an icon span, and
    // `textContent = prev` used to strip it permanently after the first click.
    const prevHtml = btn.innerHTML;
    if (btn.dataset.busy === "1") return;
    btn.dataset.busy = "1";
    btn.disabled = true;
    btn.textContent = "正在加入…";
    try {
      const r = await api.queueAddShow(subId);
      if (!r || r.ok === false) {
        notify((r && r.error) || "加入「播客」列表失败", "err");
        return;
      }
      const added = Number(r.added) || 0;
      const skipped = Number(r.skipped) || 0;
      if (added > 0) {
        notify(`已追加 ${added} 集到「播客」列表末尾`, "ok");
        await reloadQueue().catch(() => {});
        if (Array.isArray(r.songIds) && r.songIds.length) {
          void mirrorPodcastAddsToHostQueue(r.songIds);
        }
      } else if (skipped > 0) {
        notify(`这 ${skipped} 集已经在「播客」列表里`, "muted");
      } else {
        notify("没有可加入的剧集", "warn");
      }
    } catch (e) {
      // Without this the chip silently did nothing on a thrown request.
      notify(`加入「播客」列表失败：${String((e && e.message) || e)}`, "err");
    } finally {
      btn.dataset.busy = "";
      btn.disabled = false;
      btn.innerHTML = prevHtml;
    }
  });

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
