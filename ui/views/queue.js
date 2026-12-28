/**
 * 「播客」queue view (the real playback queue).
 *
 * Desktop: right column card. Mobile: bottom sheet toggled from the app header.
 * Panel-level operations live in the 「更多」icon menu; rows keep only play and
 * a per-row 更多 menu (details / cast / remove).
 */

import { $, setHidden } from "../lib/dom.js";
import { icon, setButtonIcon } from "../lib/icons.js";
import { getData, patch } from "../lib/store.js";
import { episodeRowHtml, moreMenuHtml, coverHtml, progressBadgeHtml, completionMenuItem, episodeIsCompleted, paintCompletionMenuOnRow } from "../lib/rows.js";
import { absoluteCoverUrl } from "../lib/format.js";
import { currentSongId } from "../lib/playback.js";
import {
  adoptHostPlaybackOrder,
  castQueueToSpeaker,
  clearQueue,
  notify,
  onEnsureQueueVisible,
  onQueueViewChange,
  reloadQueue,
  removePlayed,
  removeSongs,
  reorderQueue,
  replaceQueueAndPlay,
  setQueueAfterPlayRunner,
  toggleFavorite,
} from "../lib/actions.js";
import { closePopovers, togglePopover, uiConfirm } from "../lib/modal.js";
import { bindRowInteractions } from "./row-events.js";
import {
  autoScrollDelta,
  createQueuePointerDrag,
  FRONT_MOVED_TO_FIRST,
  placeAfterFromClientY,
  planReorderResult,
  settleDurationMs,
  useHtml5RowDrag,
} from "../lib/queueDrag.js";

const selectState = { mode: false, ids: new Set() };
let dragId = null;
let pointerDrag = null;

function maybeHintMovedToFirst(beforeIds, nextIds, fromId) {
  const from = Number(fromId);
  const before = (Array.isArray(beforeIds) ? beforeIds : []).map(Number);
  const next = (Array.isArray(nextIds) ? nextIds : []).map(Number);
  if (!Number.isFinite(from) || !next.length) return;
  if (next[0] === from && before[0] !== from) {
    notify(FRONT_MOVED_TO_FIRST, "ok");
  }
}

function isMobile() {
  return window.matchMedia("(max-width: 720px)").matches;
}

export function setQueueOpen(open) {
  const panel = $("queuePanel");
  if (!panel) return;
  const next = !!open;
  if (isMobile()) {
    panel.classList.toggle("is-open", next);
  } else {
    panel.classList.toggle("is-collapsed", !next);
  }
  // Keep the layout grid in step with the collapsed state on desktop.
  const layout = $("layout");
  if (layout) layout.classList.toggle("queue-hidden", !next && !isMobile());
  patch({ queueOpen: next });
  syncQueueToggleButtons(next);
}

/** Both toggles read the same state: label, tooltip and icon must agree. */
function syncQueueToggleButtons(open) {
  const label = open ? "隐藏「播客」列表" : "显示「播客」列表";
  const btnTop = $("btnToggleQueue");
  if (btnTop) {
    btnTop.setAttribute("aria-pressed", open ? "true" : "false");
    btnTop.setAttribute("title", label);
    btnTop.setAttribute("aria-label", label);
    setButtonIcon(btnTop, "listMusic", 16);
  }
}

export function toggleQueue() {
  setQueueOpen(!getData().queueOpen);
}

/**
 * Rows that can be checked in multi-select. Pending (still being added) rows
 * render no checkbox, so they are never part of 全选. The playing row is selectable.
 */
export function selectableQueueIds(songs) {
  return (Array.isArray(songs) ? songs : [])
    .filter((s) => s && !s.pending && s.id != null && s.id !== "")
    .map((s) => Number(s.id))
    .filter((id) => Number.isFinite(id));
}

/** Button state for「全选 / 取消全选」. */
export function queueSelectAllState(songs, selectedIds) {
  const ids = selectableQueueIds(songs);
  const selected = selectedIds instanceof Set ? selectedIds : new Set(selectedIds || []);
  const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));
  return {
    disabled: ids.length === 0,
    allSelected,
    label: allSelected ? "取消全选" : "全选",
  };
}

/** Drop checked ids whose row left the list or is no longer selectable (pending). */
export function pruneQueueSelection(songs, selectedIds) {
  const selected = selectedIds instanceof Set ? selectedIds : new Set(selectedIds || []);
  const allowed = new Set(selectableQueueIds(songs));
  for (const id of Array.from(selected)) {
    if (!allowed.has(Number(id))) selected.delete(id);
  }
  return selected;
}

function syncSelectUi() {
  const bar = $("queueSelectBar");
  const del = $("btnQueueDeleteSelected");
  setHidden(bar, !selectState.mode);
  if (selectState.mode) pruneQueueSelection(getData().queueSongs || [], selectState.ids);
  if (del) del.disabled = selectState.ids.size === 0;
  const all = $("btnQueueSelectAll");
  if (all) {
    const st = queueSelectAllState(getData().queueSongs || [], selectState.ids);
    all.disabled = st.disabled;
    if (all.textContent !== st.label) all.textContent = st.label;
    all.setAttribute("aria-pressed", st.allSelected ? "true" : "false");
  }
}

function toggleSelectAll() {
  const ids = selectableQueueIds(getData().queueSongs || []);
  if (!ids.length) return;
  const allSelected = ids.every((id) => selectState.ids.has(id));
  selectState.ids.clear();
  if (!allSelected) ids.forEach((id) => selectState.ids.add(id));
  const box = $("queueList");
  if (box) {
    box.querySelectorAll("input[data-sel]").forEach((input) => {
      input.checked = selectState.ids.has(Number(input.getAttribute("data-sel")));
    });
  }
  syncSelectUi();
}

function setSelectMode(on) {
  selectState.mode = !!on;
  if (!on) selectState.ids.clear();
  syncSelectUi();
  renderQueue();
}

/**
 * Push in-memory progress onto already-painted rows without rebuilding them.
 * `queueListSignature` intentionally ignores progress (avoid cover flash), so
 * leave/flush writes would otherwise leave the DOM badge stuck on the old value.
 */
export function syncQueueProgressFromMemory(box, songs) {
  if (!box || typeof box.querySelectorAll !== "function") return;
  const list = Array.isArray(songs) ? songs : [];
  const byId = new Map();
  for (const s of list) {
    if (!s || s.id == null) continue;
    byId.set(String(s.id), s);
  }
  const playingId = currentSongId();
  box.querySelectorAll("[data-row]").forEach((row) => {
    const id = row.getAttribute("data-song-id");
    if (id == null || id === "") return;
    // Current row: paintRows / live clock own the badge.
    if (playingId != null && Number(id) === Number(playingId)) return;
    const s = byId.get(String(id));
    if (!s) return;
    const prog = s.progress || null;
    if (prog) {
      try {
        row.setAttribute("data-progress", JSON.stringify(prog));
      } catch (_) {
        /* ignore */
      }
    } else {
      row.removeAttribute("data-progress");
    }
    const slot = row.querySelector("[data-prog-slot]");
    if (!slot) return;
    const dur =
      (typeof s.duration === "number" && s.duration > 0 ? s.duration : null) ||
      (typeof s.durationSec === "number" && s.durationSec > 0 ? s.durationSec : null) ||
      Number(row.getAttribute("data-duration")) ||
      null;
    slot.innerHTML = progressBadgeHtml(prog, dur, { showPosition: true });
  });
}

/**
 * Keep each row's「更多」completion item in step with memory, including the
 * current row (whose badge is owned by the live clock). Rows are kept when the
 * order is unchanged, so a cleared「已听完」would otherwise leave「取消已听完」.
 */
export function syncQueueCompletionMenus(box, songs) {
  if (!box || typeof box.querySelectorAll !== "function") return;
  const byId = new Map();
  for (const s of Array.isArray(songs) ? songs : []) {
    if (!s || s.id == null) continue;
    byId.set(String(songDomId(s)), s);
  }
  box.querySelectorAll("[data-row]").forEach((row) => {
    const id = row.getAttribute("data-song-id");
    if (id == null || id === "") return;
    const s = byId.get(String(songDomId({ id })));
    if (!s) return;
    paintCompletionMenuOnRow(row, episodeIsCompleted(s));
  });
}

/**
 * Identity + chrome that requires a list patch. Progress and the current row
 * update in place via paintRows — a periodic sync must not rebuild rows
 * (cover flash) just because playback moved.
 */
export function queueListSignature(songs, extras) {
  const select = extras && extras.selectMode ? "1" : "0";
  if (!Array.isArray(songs) || !songs.length) return `empty\t${select}`;
  return (
    select +
    "\n" +
    songs
      .map((s) =>
        [
          s && s.id != null ? String(s.id) : "",
          s && s.pending ? "1" : "0",
          s && s.favorited ? "1" : "0",
          (s && s.title) || "",
          (s && (s.album || s.artist)) || "",
          (s && (s.coverUrl || s.cover_url)) || "",
        ].join("\t")
      )
      .join("\n")
  );
}

/**
 * How to update an already-painted queue list. `keep` = same ids in the same
 * order (chrome-only patch). `patch` = move/insert/remove existing nodes.
 */
export function planQueueRowPatch(existingIds, nextIds) {
  const existing = (existingIds || []).map((id) => String(id)).filter((id) => id !== "");
  const next = (nextIds || []).map((id) => String(id)).filter((id) => id !== "");
  if (!next.length) return { kind: "empty", order: [] };
  if (!existing.length) return { kind: "insert-all", order: next };
  const nextSet = new Set(next);
  const existingSet = new Set(existing);
  const remove = existing.filter((id) => !nextSet.has(id));
  const insert = next.filter((id) => !existingSet.has(id));
  if (!remove.length && !insert.length && existing.join("\n") === next.join("\n")) {
    return { kind: "keep", order: next, remove, insert };
  }
  return { kind: "patch", order: next, remove, insert };
}

function songDomId(s) {
  if (!s || s.id == null || s.id === "") return "";
  const n = Number(s.id);
  return Number.isFinite(n) ? String(n) : String(s.id);
}

function leadHtmlFor(s) {
  const pending = !!s.pending;
  const selected = selectState.ids.has(s.id);
  if (pending) return `<span class="q-pending-lead" aria-hidden="true"></span>`;
  if (selectState.mode) {
    return `<input type="checkbox" class="sel-box" data-sel="${s.id}" ${
      selected ? "checked" : ""
    } aria-label="选择" />`;
  }
  return `<span class="drag-handle" title="拖拽排序" aria-hidden="true">${icon("gripVertical", 16)}</span>`;
}

function moreHtmlFor(s, idx) {
  if (s.pending || selectState.mode) return "";
  const canFav = !!(s.feedUrl && s.guid);
  return moreMenuHtml(
    [
      {
        key: "fav",
        label: s.favorited ? "取消收藏" : "收藏",
        iconName: "star",
        attrs: `data-idx="${idx}"${!canFav ? " disabled" : ""}`,
      },
      { key: "cast", label: "投放到音箱", iconName: "speaker", attrs: `data-idx="${idx}"` },
      completionMenuItem(s, idx),
      { key: "skip", label: "跳过片头片尾", iconName: "clock", attrs: `data-idx="${idx}"` },
      {
        key: "remove",
        label: "移出列表",
        iconName: "trash",
        danger: true,
        attrs: `data-idx="${idx}"`,
      },
    ],
    "queue-" + idx
  );
}

function queueSongHtml(s, idx) {
  const pending = !!s.pending;
  return episodeRowHtml(
    {
      ...s,
      songId: s.id,
      durationSec: s.duration,
      // album = channel title; artist = author (host music fields).
      showTitle: s.album || s.artist || "",
      progress: s.progress || null,
    },
    idx,
    {
      showDate: false,
      extraClass: "q-row",
      pending,
      fromWaitlist: true,
      channelLink: !!(s && s.subscriptionId),
      leadHtml: leadHtmlFor(s),
      actions: [],
      moreHtml: moreHtmlFor(s, idx),
    }
  );
}

function htmlToRow(html) {
  const wrap = document.createElement("div");
  wrap.innerHTML = html;
  return wrap.firstElementChild;
}

function liveSongFromBtn(btn) {
  const row = btn && btn.closest && btn.closest("[data-row]");
  const raw = row && row.getAttribute("data-song-id");
  const songs = getData().queueSongs || [];
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (Number.isFinite(n)) return songs.find((s) => Number(s && s.id) === n) || null;
  return songs.find((s) => String(s && s.id) === String(raw)) || null;
}

function queueRowHandlers() {
  return {
    playOpts: { fromWaitlist: true },
    remove: async (ep, idx, btn) => {
      const song = liveSongFromBtn(btn) || ep;
      const id = song && song.id;
      if (id == null) return;
      await removeSongs([id]);
    },
    cast: async (ep, idx, btn) => {
      const song = liveSongFromBtn(btn) || ep;
      if (!song) return;
      const live = getData().queueSongs || [];
      const songIds = live
        .map((s) => Number(s && s.id))
        .filter((id) => Number.isFinite(id) && id > 0);
      await castQueueToSpeaker({ songIds, songId: song.id, startTitle: song.title || "" });
    },
    fav: async (ep, idx, btn) => {
      const song = liveSongFromBtn(btn) || ep;
      if (!song || !song.feedUrl || !song.guid) return;
      await toggleFavorite(
        {
          feedUrl: song.feedUrl,
          guid: song.guid,
          title: song.title,
          showTitle: song.album || song.artist || "",
          coverUrl: song.coverUrl || song.cover_url,
          subscriptionId: song.subscriptionId,
          durationSec: song.duration,
          favorited: song.favorited,
        },
        btn
      );
    },
  };
}

function patchQueueCover(row, s) {
  const abs = absoluteCoverUrl(s.coverUrl || s.cover_url);
  const img = row.querySelector("[data-cover]");
  if (img) {
    if (abs && img.getAttribute("src") !== abs) img.setAttribute("src", abs);
    return;
  }
  if (!abs) return;
  const btn = row.querySelector(".cover-btn");
  if (btn) btn.innerHTML = coverHtml(s.coverUrl || s.cover_url, s.title);
}

function replaceLead(row, s) {
  const head = row.querySelector(".q-head");
  if (!head || !head.firstElementChild) return;
  const old = head.firstElementChild;
  if (!old.matches(".drag-handle, .sel-box, .q-pending-lead")) return;
  const next = htmlToRow(leadHtmlFor(s));
  if (next) head.replaceChild(next, old);
}

function bindSelectRow(row) {
  const input = row.querySelector("input[data-sel]");
  if (input && input.dataset.selBound !== "1") {
    input.dataset.selBound = "1";
    input.addEventListener("click", (ev) => ev.stopPropagation());
    input.addEventListener("change", () => {
      const id = Number(input.getAttribute("data-sel"));
      if (input.checked) selectState.ids.add(id);
      else selectState.ids.delete(id);
      syncSelectUi();
    });
  }
  if (row.dataset.selRowBound === "1") return;
  row.dataset.selRowBound = "1";
  row.addEventListener("click", (ev) => {
    if (!selectState.mode) return;
    if (ev.target instanceof Element && ev.target.closest("input")) return;
    const inp = row.querySelector("input[data-sel]");
    if (!inp) return;
    inp.checked = !inp.checked;
    const id = Number(inp.getAttribute("data-sel"));
    if (inp.checked) selectState.ids.add(id);
    else selectState.ids.delete(id);
    syncSelectUi();
  });
}

/**
 * Update chrome on an existing row. Returns `replace` when pending flipped
 * (structure change — rebuild that one node only).
 */
function patchQueueRowChrome(row, s, idx) {
  row.setAttribute("data-idx", String(idx));
  row.querySelectorAll("[data-idx]").forEach((el) => el.setAttribute("data-idx", String(idx)));
  const titleBtn = row.querySelector(".ep-title--tap");
  const title = s.title || "未命名";
  if (titleBtn && titleBtn.textContent !== title) titleBtn.textContent = title;
  patchQueueCover(row, s);
  // Prefer the text span — `span` alone hits `.ico` first and replaces the star with「收藏」.
  const favLabel = row.querySelector('[data-more-act="fav"] span:not(.ico)');
  if (favLabel) favLabel.textContent = s.favorited ? "取消收藏" : "收藏";
  const wantPending = !!s.pending;
  const isPending = row.classList.contains("is-pending");
  if (wantPending !== isPending) return "replace";
  const wantSelect = selectState.mode && !wantPending;
  const hasSelect = !!row.querySelector("input[data-sel]");
  if (wantSelect !== hasSelect) replaceLead(row, s);
  else if (hasSelect) {
    const input = row.querySelector("input[data-sel]");
    if (input) input.checked = selectState.ids.has(s.id);
  }
  return "ok";
}

function applyQueueDom(box, songs) {
  const byId = new Map();
  box.querySelectorAll("[data-row]").forEach((row) => {
    const id = row.getAttribute("data-song-id");
    if (id) byId.set(id, row);
  });
  box.querySelectorAll(":scope > .empty").forEach((el) => el.remove());

  const nextRows = [];
  songs.forEach((s, idx) => {
    const id = songDomId(s);
    let row = id ? byId.get(id) : null;
    if (row) {
      byId.delete(id);
      if (patchQueueRowChrome(row, s, idx) === "replace") {
        const next = htmlToRow(queueSongHtml(s, idx));
        row.replaceWith(next);
        row = next;
      }
      nextRows.push(row);
    } else {
      nextRows.push(htmlToRow(queueSongHtml(s, idx)));
    }
  });
  byId.forEach((row) => row.remove());

  const scrollTop = box.scrollTop;
  const frag = document.createDocumentFragment();
  nextRows.forEach((row) => {
    if (row) frag.appendChild(row);
  });
  box.appendChild(frag);
  box.scrollTop = scrollTop;
}

function finishQueuePaint(box, songs) {
  // Pointer drag may leave translate/classes when keepPaint bridges settle→commit;
  // always reset before the next interactive paint or the sheet looks gapped/stacked.
  clearDragMarks(box);
  if (selectState.mode) {
    box.querySelectorAll("[data-row]").forEach((row) => bindSelectRow(row));
    syncSelectUi();
    return;
  }
  bindRowInteractions(box, songs, queueRowHandlers());
  wireDragAndDrop(box);
  syncSelectUi();
}

export function renderQueue() {
  if (pointerDrag && pointerDrag.isActive()) return;
  const data = getData();
  const songs = data.queueSongs || [];

  const metaEl = $("queueMeta");
  if (metaEl) {
    // Title already says「播客」列表; don't echo playlistName ("播客") again.
    metaEl.textContent = `${songs.length} 集`;
  }

  const box = $("queueList");
  if (!box) return;

  const replaceBtn = document.querySelector('[data-queue-act="replace"]');
  if (replaceBtn) replaceBtn.disabled = !songs.length;

  const sig = queueListSignature(songs, { selectMode: selectState.mode });
  if (box.dataset.renderSig === sig) {
    // Order/membership unchanged — still refresh progress badges from memory.
    syncQueueProgressFromMemory(box, songs);
    syncQueueCompletionMenus(box, songs);
    syncSelectUi();
    return;
  }

  box.classList.remove("is-skeleton");
  if (!songs.length) {
    if (box.dataset.bootPending === "1") {
      syncSelectUi();
      return;
    }
    box.dataset.renderSig = sig;
    box.innerHTML = '<div class="empty">「播客」列表为空。在「更新」里加入单集，点播放时会从这一集开始顺序播完。</div>';
    syncSelectUi();
    return;
  }
  delete box.dataset.bootPending;

  const existingIds = Array.from(box.querySelectorAll("[data-row]"))
    .map((row) => row.getAttribute("data-song-id"))
    .filter(Boolean);
  const plan = planQueueRowPatch(
    existingIds,
    songs.map((s) => songDomId(s))
  );

  if (plan.kind === "insert-all" || !existingIds.length) {
    box.innerHTML = songs.map((s, idx) => queueSongHtml(s, idx)).join("");
  } else if (plan.kind === "keep") {
    const rows = Array.from(box.querySelectorAll("[data-row]"));
    songs.forEach((s, idx) => {
      const row = rows[idx];
      if (!row) return;
      if (patchQueueRowChrome(row, s, idx) === "replace") {
        const next = htmlToRow(queueSongHtml(s, idx));
        row.replaceWith(next);
      }
    });
  } else {
    applyQueueDom(box, songs);
  }
  box.dataset.renderSig = sig;
  syncQueueProgressFromMemory(box, songs);
  syncQueueCompletionMenus(box, songs);
  finishQueuePaint(box, songs);
}

function clearDragMarks(box) {
  box.querySelectorAll("[data-row]").forEach((row) => {
    row.classList.remove(
      "dragging",
      "drag-over",
      "is-lifted",
      "is-shifting",
      "is-settling"
    );
    row.style.transform = "";
  });
}

function rowBoxes(box) {
  return Array.from(box.querySelectorAll("[data-row]")).map((row) => {
    const rect = row.getBoundingClientRect();
    return {
      id: Number(row.getAttribute("data-song-id")),
      top: rect.top,
      bottom: rect.bottom,
    };
  });
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function motionTransform(x, y) {
  return "translate(" + (Number(x) || 0) + "px, " + (Number(y) || 0) + "px)";
}

function paintPointerMotion(box, fromId, motion, settling) {
  if (!motion) return;
  const shifts = motion.shifts || [];
  box.querySelectorAll("[data-row]").forEach((row) => {
    const id = Number(row.getAttribute("data-song-id"));
    if (id === fromId) {
      const t = settling ? motion.settle : motion.follow;
      row.classList.add("is-lifted");
      row.classList.toggle("is-settling", !!settling);
      row.classList.remove("is-shifting", "drag-over", "dragging");
      row.style.transform = motionTransform(t && t.x, t && t.y);
      return;
    }
    const shift = shifts.find((s) => s.id === id);
    row.classList.add("is-shifting");
    row.classList.remove("is-lifted", "is-settling", "drag-over");
    row.style.transform = motionTransform(0, shift ? shift.y : 0);
  });
}

function waitForRowSettle(row, reduced) {
  const ms = settleDurationMs(reduced);
  if (!ms || !row) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      row.removeEventListener("transitionend", onEnd);
      resolve();
    };
    const onEnd = (ev) => {
      if (!ev || ev.propertyName === "transform") finish();
    };
    row.addEventListener("transitionend", onEnd);
    setTimeout(finish, ms + 40);
  });
}

let bindQueuePointerHandle = null;

function wirePointerReorder(box) {
  if (!bindQueuePointerHandle) {
    let lastPointer = null;
    let scrollRaf = 0;

    function stopAutoScroll() {
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      scrollRaf = 0;
    }

    function tickAutoScroll() {
      if (!pointerDrag || !pointerDrag.isActive() || !lastPointer) {
        stopAutoScroll();
        return;
      }
      scrollRaf = requestAnimationFrame(() => {
        if (!pointerDrag || !pointerDrag.isActive() || !lastPointer) {
          stopAutoScroll();
          return;
        }
        const view = box.getBoundingClientRect();
        const delta = autoScrollDelta({
          pointerY: lastPointer.clientY,
          viewTop: view.top,
          viewBottom: view.bottom,
          scrollTop: box.scrollTop,
          scrollHeight: box.scrollHeight,
          clientHeight: box.clientHeight,
        });
        if (delta) {
          box.scrollTop += delta;
          pointerDrag.onPointerMove(lastPointer);
        }
        tickAutoScroll();
      });
    }

    pointerDrag = createQueuePointerDrag({
      getRows: () => rowBoxes(box),
      getScrollTop: () => box.scrollTop,
      threshold: 8,
      onDragStart(fromId) {
        const row = box.querySelector('[data-song-id="' + fromId + '"]');
        if (row) row.classList.add("is-lifted");
        tickAutoScroll();
      },
      onDragMove(motion) {
        if (!motion) return;
        paintPointerMotion(box, motion.fromId, motion, false);
      },
      async onSettle(motion) {
        stopAutoScroll();
        if (!motion) return;
        const lifted =
          box.querySelector('[data-song-id="' + motion.fromId + '"]') ||
          box.querySelector(".q-row.is-lifted");
        const reduced = prefersReducedMotion();
        paintPointerMotion(box, motion.fromId, motion, false);
        if (lifted) lifted.getBoundingClientRect();
        paintPointerMotion(box, motion.fromId, motion, true);
        await waitForRowSettle(lifted, reduced);
      },
      onDragEnd(info) {
        stopAutoScroll();
        lastPointer = null;
        // keepPaint: leave transforms until commit's renderQueue → finishQueuePaint.
        // If order did not change (or commit never runs), clear here.
        if (!(info && info.keepPaint)) clearDragMarks(box);
      },
      commit: async (nextIds) => {
        try {
          await applyOrderIds(nextIds);
        } finally {
          // Commit may no-op / fail without a paint; never leave lift transforms stuck.
          clearDragMarks(box);
        }
      },
    });

    bindQueuePointerHandle = (handle) => {
      if (!handle || handle.dataset.pointerBound === "1") return;
      handle.dataset.pointerBound = "1";
      handle.addEventListener("pointerdown", (ev) => {
        // This path is only wired when HTML5 DnD is off, so accept every pointer type
        // (some mobile webviews report mouse, or a narrow desktop window has no HTML5 path).
        const row = handle.closest("[data-row]");
        const songId = Number(row && row.getAttribute("data-song-id"));
        if (!Number.isFinite(songId)) return;
        lastPointer = ev;
        pointerDrag.onPointerDown(ev, songId);
        try {
          handle.setPointerCapture(ev.pointerId);
        } catch (_) {
          /* capture is best-effort */
        }
      });
      handle.addEventListener("pointermove", (ev) => {
        lastPointer = ev;
        pointerDrag.onPointerMove(ev);
      });
      handle.addEventListener("pointerup", (ev) => {
        lastPointer = ev;
        pointerDrag.onPointerUp(ev);
      });
      handle.addEventListener("pointercancel", () => {
        lastPointer = null;
        stopAutoScroll();
        if (pointerDrag) pointerDrag.cancel();
      });
    };
  }

  box.querySelectorAll("[data-row] .drag-handle").forEach((handle) => bindQueuePointerHandle(handle));
}

function wireHtml5Reorder(box) {
  box.querySelectorAll("[data-row]").forEach((row) => {
    if (row.dataset.dragBound === "1") return;
    row.dataset.dragBound = "1";
    row.setAttribute("draggable", "true");
    row.draggable = true;

    // Buttons inside a draggable row must stay clickable.
    row.querySelectorAll(".actions-row, button, a, input").forEach((el) => {
      el.addEventListener("mousedown", () => {
        row.draggable = false;
      });
      el.addEventListener("mouseup", () => {
        row.draggable = true;
      });
      el.addEventListener("mouseleave", () => {
        row.draggable = true;
      });
    });

    row.addEventListener("dragstart", (ev) => {
      const songId = Number(row.getAttribute("data-song-id"));
      dragId = songId;
      row.classList.add("dragging");
      try {
        ev.dataTransfer.effectAllowed = "move";
        ev.dataTransfer.setData("text/plain", String(songId));
      } catch (_) {
        /* older webviews */
      }
    });

    row.addEventListener("dragend", () => {
      row.classList.remove("dragging");
      row.draggable = true;
      box.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
      dragId = null;
    });

    row.addEventListener("dragover", (ev) => {
      ev.preventDefault();
      row.classList.add("drag-over");
      try {
        ev.dataTransfer.dropEffect = "move";
      } catch (_) {
        /* ignore */
      }
    });

    row.addEventListener("dragleave", () => {
      row.classList.remove("drag-over");
    });

    row.addEventListener("drop", async (ev) => {
      ev.preventDefault();
      row.classList.remove("drag-over");
      const toId = Number(row.getAttribute("data-song-id"));
      const fromId = dragId != null ? dragId : Number(ev.dataTransfer.getData("text/plain"));
      const rect = row.getBoundingClientRect();
      const placeAfter = placeAfterFromClientY(rect.top, rect.bottom, ev.clientY);
      await applyOrder(fromId, toId, { placeAfter });
    });
  });
}

function wireDragAndDrop(box) {
  const html5 = useHtml5RowDrag({
    pointerFine: window.matchMedia("(pointer: fine)").matches,
    mobile: isMobile(),
  });
  if (html5) {
    if (!(pointerDrag && pointerDrag.isActive())) pointerDrag = null;
    wireHtml5Reorder(box);
  } else {
    box.querySelectorAll("[data-row]").forEach((row) => {
      row.setAttribute("draggable", "false");
    });
    wirePointerReorder(box);
  }
}

async function applyOrder(fromId, toId, opts = null) {
  const ids = (getData().queueSongs || []).map((s) => s.id);
  const result = planReorderResult(ids, fromId, toId, opts);
  if (result.blocked) return;
  if (!result.next) return;
  maybeHintMovedToFirst(ids, result.next, fromId);
  await reorderQueue(result.next);
}

async function applyOrderIds(nextIds) {
  const before = (getData().queueSongs || []).map((s) => s.id);
  const next = (Array.isArray(nextIds) ? nextIds : []).map(Number).filter(Number.isFinite);
  if (!next.length) return;
  maybeHintMovedToFirst(before, next, next[0]);
  await reorderQueue(next);
}

/** Brief highlight on the row that just started playing (no reorder involved). */
function flashPlayingRow(songId) {
  const box = $("queueList");
  if (!box) return;
  const id = Number(songId);
  const row = Number.isFinite(id) ? box.querySelector('[data-song-id="' + id + '"]') : null;
  if (!row) return;
  row.classList.remove("is-pin-flash");
  void row.offsetWidth;
  row.classList.add("is-pin-flash");
}

export function bindQueuePanel() {
  onQueueViewChange(() => renderQueue());
  onEnsureQueueVisible(() => setQueueOpen(true));
  setQueueAfterPlayRunner((songId) => {
    flashPlayingRow(songId);
  });
  const panel = $("queuePanel");
  const backdrop = $("queueBackdrop");
  if (backdrop) backdrop.addEventListener("click", () => setQueueOpen(false));

  const grab = $("queueGrab");
  if (grab) {
    grab.addEventListener("click", () => {
      if (isMobile()) setQueueOpen(false);
    });
  }

  const btnTop = $("btnToggleQueue");
  if (btnTop) btnTop.addEventListener("click", () => toggleQueue());

  const menuBtn = $("btnQueueMenu");
  if (menuBtn) {
    menuBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      togglePopover(menuBtn.closest(".more-wrap"));
    });
  }

  if (panel) {
    panel.querySelectorAll("[data-queue-act]").forEach((btn) => {
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        closePopovers();
        const act = btn.getAttribute("data-queue-act");
        if (act === "select") setSelectMode(!selectState.mode);
        else if (act === "remove-played") await removePlayed();
        else if (act === "cast-all") await castQueueToSpeaker();
        else if (act === "adopt-host-order") await adoptHostPlaybackOrder();
        else if (act === "refresh") {
          renderQueue();
          await reloadQueue();
          renderQueue();
        }
        else if (act === "replace") await replaceQueueAndPlay();
        else if (act === "clear") await clearQueue();
      });
    });
  }

  const cancel = $("btnQueueSelectCancel");
  if (cancel) cancel.addEventListener("click", () => setSelectMode(false));

  const selectAll = $("btnQueueSelectAll");
  if (selectAll) selectAll.addEventListener("click", () => toggleSelectAll());

  const del = $("btnQueueDeleteSelected");
  if (del) {
    del.addEventListener("click", async () => {
      pruneQueueSelection(getData().queueSongs || [], selectState.ids);
      const ids = Array.from(selectState.ids);
      if (!ids.length) {
        syncSelectUi();
        return;
      }
      const ok = await uiConfirm({
        title: "删除所选",
        message: `从「播客」列表删除选中的 ${ids.length} 首？`,
        okText: "删除",
        danger: true,
      });
      if (!ok) return;
      const r = await removeSongs(ids);
      if (r && r.ok !== false) {
        notify(`已删除 ${ids.length} 首`, "ok");
        setSelectMode(false);
      }
    });
  }

  // Desktop keeps the panel visible; mobile starts closed.
  if (isMobile()) setQueueOpen(false);
  else setQueueOpen(true);

  // Keep state sane when the viewport crosses the mobile breakpoint.
  let wasMobile = isMobile();
  window.addEventListener(
    "resize",
    () => {
      const nowMobile = isMobile();
      if (nowMobile === wasMobile) return;
      wasMobile = nowMobile;
      setQueueOpen(!nowMobile);
    },
    { passive: true }
  );
}

export function isSelectMode() {
  return selectState.mode;
}
