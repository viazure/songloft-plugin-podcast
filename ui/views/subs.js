/** 「订阅」view: channel cards with cover icons, search and a 更多 menu. */

import { $, escapeHtml, setHidden } from "../lib/dom.js";
import { matchesQuery, colorFromString, absoluteCoverUrl } from "../lib/format.js";
import { getData, patch } from "../lib/store.js";
import { moreMenuHtml, bindCoverFallbacks } from "../lib/rows.js";
import { reloadSubs, notify } from "../lib/actions.js";
import { copyText } from "../lib/clipboard.js";
import { api, isFailedResult, mutationFailureMessage } from "../lib/api.js";
import {
  REFRESH_BUSY_TOAST,
  REFRESH_MENU_BUSY_LABEL,
  REFRESH_MENU_IDLE_LABEL,
  REFRESH_STILL_RUNNING_TOAST,
  applyRefreshMenuBusy,
  awaitRefreshAccept,
  humanizeRefreshFailure,
  isChannelRefreshBusy,
  isSkippedBusy,
  onFeedRefreshState,
  runFeedRefreshOne,
  trackRemoteRefreshBusy,
} from "../lib/feedRefresh.js";
import { openModal, uiConfirm, togglePopover, closePopovers } from "../lib/modal.js";
import { closeAddSubForm, resetOpmlImport } from "../lib/addSubForm.js";
import { icon, setButtonIcon } from "../lib/icons.js";
import {
  UNGROUPED_FILTER,
  collectGroupNames,
  filterSubsByGroup,
  groupFilterChipsHtml,
  starredSubs,
} from "../lib/subGroups.js";
import { openChannelDialog } from "./channel-dialog.js";
import { openChannelPreview } from "./channel-preview.js";
import {
  SUB_SORT_ADDED,
  SUB_SORT_CUSTOM,
  SUB_SORT_NAME,
  SUB_SORT_OPTIONS,
  applyGroupOrder,
  normalizeSubsSort,
  sortSubscriptions,
} from "../lib/subSort.js";
import { bindSubDragHandle } from "../lib/subDrag.js";

/** Success toast after adding an RSS subscription, including the channel name. */
export function addedSubscriptionNotice(result) {
  const title =
    result && result.subscription && typeof result.subscription.title === "string"
      ? result.subscription.title.trim()
      : "";
  if (result && result.already) {
    return title ? `「${title}」已存在，已刷新索引` : "已存在，已刷新索引";
  }
  return title ? `已添加「${title}」并拉取索引` : "已添加并拉取索引";
}


let subQuery = "";
/** "" = all; UNGROUPED_FILTER; or exact group name. */
let subGroupFilter = "";
/** compact | large — mirrored from settings. */
let subsLayout = "compact";
/** custom | name | added | frequent — display-only; custom keeps the saved order. */
let subsSort = "custom";
/** Sort icon toggles drag handles on only while this is true. */
let subsSorting = false;
let dragJustFinished = false;
const pendingState = { opmlText: null };
const selectState = { mode: false, keys: new Set(), selectedOnly: false };

/** Display title prefers user custom alias without altering source title/url/id. */
export function subDisplayTitle(sub) {
  if (!sub) return "";
  const custom = typeof sub.customTitle === "string" ? sub.customTitle.trim() : "";
  if (custom) return custom;
  const title = typeof sub.title === "string" ? sub.title.trim() : "";
  return title || (typeof sub.url === "string" ? sub.url : "");
}

function currentFilteredSubs(all) {
  const grouped = sortSubscriptions(filterSubsByGroup(all, subGroupFilter), subsSort);
  if (!subQuery.trim()) return grouped;
  return grouped.filter(
    (item) =>
      matchesQuery(subDisplayTitle(item), subQuery) ||
      matchesQuery(item.title, subQuery) ||
      matchesQuery(item.url, subQuery)
  );
}

/** Drag handles only exist in compact custom order, outside multi-select. */
function canSortSubsNow() {
  return subsLayout === "compact" && subsSort === SUB_SORT_CUSTOM && !selectState.mode;
}

function syncSubsLayoutUi() {
  const box = $("subList");
  if (box) box.classList.toggle("is-large", subsLayout === "large");
  // Large covers never drag. Leaving the compact layout must also hide handles.
  if (subsLayout !== "compact") subsSorting = false;
  const btn = $("btnSubsLayout");
  if (btn) {
    const large = subsLayout === "large";
    btn.classList.toggle("is-on", large);
    btn.setAttribute("aria-pressed", large ? "true" : "false");
    btn.title = large ? "列表布局" : "大图布局";
    setButtonIcon(btn, large ? "layoutList" : "layoutGrid", 16);
  }
  // Keep compact star rail / 「所有订阅」 title in sync when layout flips
  // without a full list rebuild (large badges are CSS-driven via .is-large).
  paintStarStrip(getData().subs || []);
  syncSubsSortUi();
}

function syncSubsSortUi() {
  const btn = $("btnSubsSort");
  const menu = $("subsSortMenu");
  if (!btn) return;
  const current = normalizeSubsSort(subsSort);
  const currentOption = SUB_SORT_OPTIONS.find((opt) => opt.key === current);
  const label = currentOption ? currentOption.label : "自定义顺序";
  btn.title = subsSorting ? `排序：${label}（拖动手柄已显示）` : `排序：${label}`;
  btn.setAttribute("aria-label", btn.title);
  btn.classList.toggle("is-on", subsSorting);
  if (!menu) return;
  const options = SUB_SORT_OPTIONS.map((opt) => {
    const on = opt.key === current;
    return (
      `<button type="button" data-sort-option="${opt.key}" role="menuitemradio" aria-checked="${on ? "true" : "false"}">` +
      `<span class="more-menu__check">${on ? icon("check", 14) : ""}</span>` +
      `<span>${opt.label}</span>` +
      `</button>`
    );
  }).join("");
  const done = subsSorting
    ? `<div class="sep"></div>` +
      `<button type="button" class="brand-text" data-sort-done role="menuitem">` +
      `<span class="more-menu__check"></span><span>完成排序</span>` +
      `</button>`
    : "";
  menu.innerHTML = options + done;
}

function setSubsSorting(on) {
  const next = !!on && canSortSubsNow();
  if (next === subsSorting) {
    syncSubsSortUi();
    return;
  }
  subsSorting = next;
  syncSubsSortUi();
  if ($("subList")) renderSubs();
}

/** Apply layout from /api/settings (or saveSettings response). */
export function applySubsLayoutSetting(raw) {
  const next = raw === "large" ? "large" : "compact";
  if (next === subsLayout) {
    syncSubsLayoutUi();
    return;
  }
  const wasSorting = subsSorting;
  subsLayout = next;
  syncSubsLayoutUi();
  if (wasSorting) renderSubs();
}

/** Apply sort mode from /api/settings without rebuilding the saved order. */
export function applySubsSortSetting(raw) {
  subsSort = normalizeSubsSort(raw);
  syncSubsSortUi();
  if ($("subList")) renderSubs();
}

let groupChipsResizeBound = false;

/** Reveal the right fade/chevron only while chips are hidden past the edge. */
function updateSubsGroupChipsHint() {
  const mount = $("subsGroupChips");
  if (!mount || mount.hidden) return;
  const scroller = mount.querySelector(".sub-group-chips");
  if (!scroller) {
    mount.classList.remove("has-more-right");
    return;
  }
  const remaining = scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft;
  mount.classList.toggle("has-more-right", remaining > 1);
}

function bindSubsGroupChipsResize() {
  if (groupChipsResizeBound || typeof window === "undefined") return;
  groupChipsResizeBound = true;
  window.addEventListener("resize", updateSubsGroupChipsHint);
}

function paintSubsGroupChips(all) {
  const mount = $("subsGroupChips");
  if (!mount) return;
  const groups = collectGroupNames(all);
  if (!groups.length) {
    subGroupFilter = "";
    mount.hidden = true;
    mount.classList.remove("has-more-right");
    mount.innerHTML = "";
    return;
  }
  if (
    subGroupFilter &&
    subGroupFilter !== UNGROUPED_FILTER &&
    !groups.includes(subGroupFilter)
  ) {
    subGroupFilter = "";
  }
  // The ungrouped entry is no longer offered in the UI. If an old saved state
  // (or a stale click) left the filter there, fall back to 全部 so the list
  // cannot stay filtered with no way back.
  if (subGroupFilter === UNGROUPED_FILTER) {
    subGroupFilter = "";
  }
  const html = groupFilterChipsHtml(all, subGroupFilter, escapeHtml);
  if (!html) {
    mount.hidden = true;
    mount.classList.remove("has-more-right");
    mount.innerHTML = "";
    return;
  }
  // Rebuilding innerHTML resets scrollLeft; remember it so picking a filter
  // deep in the row does not snap the strip back to its left edge.
  const prevScroll = mount.querySelector(".sub-group-chips")?.scrollLeft || 0;
  mount.hidden = false;
  mount.innerHTML = html;
  const scroller = mount.querySelector(".sub-group-chips");
  if (scroller) {
    if (prevScroll > 0) scroller.scrollLeft = prevScroll;
    // Listeners live on the freshly created scroller, so each rebuild drops them.
    scroller.addEventListener("scroll", updateSubsGroupChipsHint, { passive: true });
  }
  mount.querySelectorAll("[data-group-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-group-filter") || "";
      subGroupFilter = key;
      renderSubs();
    });
  });
  updateSubsGroupChipsHint();
  bindSubsGroupChipsResize();
}

async function openSetGroupModal(sub) {
  const all = getData().subs || [];
  const known = collectGroupNames(all);
  const body = document.createElement("div");
  body.className = "sub-group-form";
  const hints =
    known.length > 0
      ? `<div class="sub-group-form__hints">` +
        known
          .map(
            (g) =>
              `<button type="button" class="chip-btn sub-group-form__hint" data-pick-group="${escapeHtml(
                g
              )}">${escapeHtml(g)}</button>`
          )
          .join("") +
        `</div>`
      : `<p class="muted">还没有分组。输入新名称即可创建。</p>`;
  body.innerHTML =
    `<label class="muted" for="subGroupInput">分组名称（留空清除）</label>` +
    `<input id="subGroupInput" type="text" maxlength="40" value="${escapeHtml(
      (sub && sub.group) || ""
    )}" placeholder="例如：科技 / 闲谈" autocomplete="off" />` +
    hints;

  const input = body.querySelector("#subGroupInput");
  body.querySelectorAll("[data-pick-group]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (input) input.value = btn.getAttribute("data-pick-group") || "";
      if (input) input.focus();
    });
  });

  await openModal({
    title: `设置分组 · ${sub.title || "频道"}`,
    body,
    size: "compact",
    actions: [
      { label: "取消", kind: "ghost", value: false, close: true },
      {
        label: "清除分组",
        kind: "ghost",
        value: "clear",
        onClick: async () => {
          const r = await api.updateSubscriptionGroup(sub.id, null);
          if (!r || !r.ok) {
            notify((r && r.error) || "清除分组失败", "err");
            return true;
          }
          notify("已清除分组", "muted");
          await reloadSubs();
          renderSubs();
          return false;
        },
      },
      {
        label: "保存",
        kind: "primary",
        value: true,
        onClick: async () => {
          const name = input ? String(input.value || "").trim() : "";
          const r = await api.updateSubscriptionGroup(sub.id, name || null);
          if (!r || !r.ok) {
            notify((r && r.error) || "保存分组失败", "err");
            return true;
          }
          notify(name ? `已分到「${name}」` : "已清除分组", "ok");
          await reloadSubs();
          renderSubs();
          return false;
        },
      },
    ],
  });
}

function subscriptionIdsInGroup(name) {
  return (getData().subs || [])
    .filter((s) => s && typeof s.group === "string" && s.group.trim() === name)
    .map((s) => s.id);
}

async function openRenameGroupDialog(oldName) {
  const body = document.createElement("div");
  body.className = "sub-group-form";
  body.innerHTML =
    `<label class="muted" for="subGroupRenameInput">新的分组名称</label>` +
    `<input id="subGroupRenameInput" type="text" maxlength="40" value="${escapeHtml(
      oldName
    )}" autocomplete="off" />`;
  const input = body.querySelector("#subGroupRenameInput");
  await openModal({
    title: `重命名分组 · ${oldName}`,
    body,
    size: "compact",
    actions: [
      { label: "取消", kind: "ghost", value: false, close: true },
      {
        label: "保存",
        kind: "primary",
        value: true,
        onClick: async () => {
          const name = String((input && input.value) || "").trim();
          if (!name) {
            notify("分组名称不能为空", "warn");
            return true;
          }
          if (name === oldName) return false;
          const ids = subscriptionIdsInGroup(oldName);
          if (!ids.length) {
            notify("这个分组已经没有频道", "muted");
            return false;
          }
          try {
            const r = await api.moveSubscriptionsToGroup(ids, name);
            if (!r || !r.ok) {
              notify((r && r.error) || "重命名失败", "err");
              return true;
            }
            const saved =
              typeof r.group === "string" && r.group.trim() ? r.group.trim() : name;
            if (subGroupFilter === oldName) subGroupFilter = saved;
            notify(
              saved === oldName
                ? `分组名称未变化`
                : `已重命名为「${saved}」`,
              "ok"
            );
            await reloadSubs();
            renderSubs();
            return false;
          } catch (e) {
            notify(String((e && e.message) || e), "err");
            return true;
          }
        },
      },
    ],
  });
  await openManageGroupsSheet();
}

async function openDeleteGroupConfirm(name) {
  const ids = subscriptionIdsInGroup(name);
  if (!ids.length) {
    await reloadSubs();
    renderSubs();
    if (collectGroupNames(getData().subs || []).length) await openManageGroupsSheet();
    return;
  }
  const ok = await uiConfirm({
    title: "删除分组",
    message: `删除分组「${name}」？组内 ${ids.length} 个频道会变为未分组，订阅不会被取消。`,
    okText: "删除分组",
    danger: true,
  });
  if (ok) {
    try {
      const r = await api.moveSubscriptionsToGroup(ids, null);
      if (!r || !r.ok) {
        notify((r && r.error) || "删除分组失败", "err");
      } else {
        if (subGroupFilter === name) subGroupFilter = "";
        notify(`已删除分组「${name}」，频道保留为未分组`, "ok");
        await reloadSubs();
        renderSubs();
      }
    } catch (e) {
      notify(String((e && e.message) || e), "err");
    }
  }
  if (collectGroupNames(getData().subs || []).length) await openManageGroupsSheet();
}

/** Bottom sheet: rename or delete existing groups. Groups are just labels on channels. */
async function openManageGroupsSheet() {
  const subs = getData().subs || [];
  const groups = collectGroupNames(subs);
  const body = document.createElement("div");
  body.className = "sub-group-manager";
  if (!groups.length) {
    body.innerHTML =
      '<p class="muted">还没有分组。可以在频道的「更多」里用「设置分组」创建。</p>';
  } else {
    body.innerHTML = groups
      .map((name) => {
        const count = subs.filter(
          (s) => s && typeof s.group === "string" && s.group.trim() === name
        ).length;
        return (
          `<div class="sub-group-manager__row">` +
          `<div class="sub-group-manager__label">` +
          `<span class="sub-group-manager__name">${escapeHtml(name)}</span>` +
          `<span class="sub-group-manager__count muted">${count} 个频道</span>` +
          `</div>` +
          `<div class="sub-group-manager__actions">` +
          `<button type="button" class="btn btn--ghost btn--sm" data-group-rename="${escapeHtml(
            name
          )}">重命名</button>` +
          `<button type="button" class="btn btn--ghost btn--sm danger-text" data-group-delete="${escapeHtml(
            name
          )}">删除</button>` +
          `</div>` +
          `</div>`
        );
      })
      .join("");
  }
  body.querySelectorAll("[data-group-rename]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.getAttribute("data-group-rename") || "";
      if (name) void openRenameGroupDialog(name);
    });
  });
  body.querySelectorAll("[data-group-delete]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.getAttribute("data-group-delete") || "";
      if (name) void openDeleteGroupConfirm(name);
    });
  });
  await openModal({
    title: "管理分组",
    body,
    size: "wide",
    actions: [{ label: "关闭", kind: "ghost", close: true }],
  });
}

async function openMoveSelectedToGroupModal() {
  const ids = Array.from(selectState.keys);
  if (!ids.length) return;
  const all = getData().subs || [];
  const known = collectGroupNames(all);
  const body = document.createElement("div");
  body.className = "sub-group-form";
  const hints =
    known.length > 0
      ? `<div class="sub-group-form__hints">` +
        known
          .map(
            (g) =>
              `<button type="button" class="chip-btn sub-group-form__hint" data-pick-group="${escapeHtml(
                g
              )}">${escapeHtml(g)}</button>`
          )
          .join("") +
        `</div>`
      : `<p class="muted">还没有分组。输入新名称即可创建。</p>`;
  body.innerHTML =
    `<label class="muted" for="subGroupMoveInput">分组名称（留空移到未分组）</label>` +
    `<input id="subGroupMoveInput" type="text" maxlength="40" placeholder="例如：科技 / 闲谈" autocomplete="off" />` +
    hints;
  const input = body.querySelector("#subGroupMoveInput");
  body.querySelectorAll("[data-pick-group]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (input) input.value = btn.getAttribute("data-pick-group") || "";
      if (input) input.focus();
    });
  });
  await openModal({
    title: `移到分组 · ${ids.length} 个频道`,
    body,
    size: "compact",
    actions: [
      { label: "取消", kind: "ghost", value: false, close: true },
      {
        label: "移动",
        kind: "primary",
        value: true,
        onClick: async () => {
          const name = String((input && input.value) || "").trim();
          try {
            const r = await api.moveSubscriptionsToGroup(ids, name || null);
            if (!r || !r.ok) {
              notify((r && r.error) || "移到分组失败", "err");
              return true;
            }
            const saved =
              typeof r.group === "string" && r.group.trim() ? r.group.trim() : null;
            notify(
              saved
                ? `已将 ${ids.length} 个频道移到「${saved}」`
                : `已清除 ${ids.length} 个频道的分组`,
              "ok"
            );
            selectState.keys.clear();
            setSubsSelectMode(false);
            await reloadSubs();
            renderSubs();
            return false;
          } catch (e) {
            notify(String((e && e.message) || e), "err");
            return true;
          }
        },
      },
    ],
  });
}

/** Drop selected ids whose subscriptions no longer exist. */
function pruneSubsSelection() {
  if (!selectState.keys.size) return;
  const existing = new Set((getData().subs || []).filter(Boolean).map((s) => s.id));
  let removed = false;
  for (const key of selectState.keys) {
    if (!existing.has(key)) {
      selectState.keys.delete(key);
      removed = true;
    }
  }
  if (removed && selectState.keys.size === 0) selectState.selectedOnly = false;
}

function syncSubsSelectUi() {
  pruneSubsSelection();
  const bar = $("subsSelectBar");
  const selectAllBtn = $("btnSubsSelectAll");
  const selectedOnlyBtn = $("btnSubsSelectedOnly");
  const del = $("btnSubsDeleteSelected");
  const move = $("btnSubsMoveGroup");
  const star = $("btnSubsStarSelected");
  const pauseBtn = $("btnSubsPauseSelected");
  const count = $("subsSelectCount");
  const toggle = $("btnSubsSelect");
  const sort = $("btnSubsSort");
  setHidden(bar, !selectState.mode);
  // Sorting is a browse action; multi-select only manages the chosen rows.
  if (sort) {
    sort.disabled = selectState.mode;
    sort.setAttribute("aria-disabled", selectState.mode ? "true" : "false");
  }
  const all = getData().subs || [];
  const filtered = currentFilteredSubs(all);
  if (selectAllBtn) {
    const allVisibleSelected =
      filtered.length > 0 && filtered.every((item) => selectState.keys.has(item.id));
    selectAllBtn.disabled = filtered.length === 0;
    selectAllBtn.textContent = allVisibleSelected ? "取消全选" : "全选当前";
  }
  if (selectedOnlyBtn) {
    selectedOnlyBtn.classList.toggle("is-on", selectState.selectedOnly);
    selectedOnlyBtn.setAttribute("aria-pressed", selectState.selectedOnly ? "true" : "false");
    selectedOnlyBtn.disabled = !selectState.selectedOnly && selectState.keys.size === 0;
  }
  if (del) del.disabled = selectState.keys.size === 0;
  if (move) move.disabled = selectState.keys.size === 0;
  const selected = all.filter((item) => item && selectState.keys.has(item.id));
  if (star) {
    const allStarred =
      selected.length > 0 &&
      selected.length === selectState.keys.size &&
      selected.every((item) => typeof item.starredAt === "number" && item.starredAt > 0);
    star.disabled = selectState.keys.size === 0;
    star.textContent = allStarred ? "取消星标" : "星标";
  }
  if (pauseBtn) {
    const allPaused =
      selected.length > 0 &&
      selected.length === selectState.keys.size &&
      selected.every((item) => item.autoRefreshPaused === true);
    pauseBtn.disabled = selectState.keys.size === 0;
    pauseBtn.textContent = allPaused ? "恢复自动更新" : "暂停自动更新";
  }
  if (count) {
    count.textContent = selectState.mode
      ? selectState.keys.size
        ? `已选 ${selectState.keys.size} 个`
        : "点选订阅"
      : "";
  }
  if (toggle) {
    toggle.classList.toggle("is-on", selectState.mode);
    toggle.setAttribute("aria-pressed", selectState.mode ? "true" : "false");
    toggle.title = selectState.mode ? "退出多选" : "多选";
    setButtonIcon(toggle, "listChecks", 16);
  }
}

function setSubsSelectMode(on) {
  selectState.mode = !!on;
  if (!on) {
    selectState.keys.clear();
    selectState.selectedOnly = false;
  }
  if (selectState.mode) {
    // Multi-select only manages rows; leave sortable mode and its handles.
    subsSorting = false;
    closePopovers();
  }
  syncSubsSelectUi();
  renderSubs();
}

function subCoverHtml(sub) {
  const abs = absoluteCoverUrl(sub.coverUrl);
  const letterSrc = String(subDisplayTitle(sub) || "?").trim();
  const letter = letterSrc.charAt(0).toUpperCase() || "?";
  const color = colorFromString(letterSrc === "?" ? "" : letterSrc);
  if (abs) {
    return (
      `<img class="sub-card__cover" src="${escapeHtml(abs)}" alt="" loading="lazy" referrerpolicy="no-referrer" ` +
      `data-cover data-cover-letter="${escapeHtml(letter)}" data-cover-color="${escapeHtml(color)}" />`
    );
  }
  return (
    `<div class="sub-card__cover cover-ph" style="background:${color}">` +
    `${escapeHtml(letter)}</div>`
  );
}

/** Compact list only: show the star rail when starred and not searching. */
function shouldShowStarredSections(all) {
  return (
    subsLayout === "compact" &&
    !subQuery.trim() &&
    starredSubs(all).length > 0
  );
}

/** The 「所有订阅」 bar owns the sort entry, so it stays visible whenever there
 * is at least one subscription — in both layouts, with or without stars, and
 * while searching. It only disappears when there is nothing to sort. */
function shouldShowAllSubsBar(all) {
  return Array.isArray(all) && all.length > 0;
}

function paintAllSubsTitle(all) {
  const bar = $("subsAllBar") || $("subsAllTitle");
  if (!bar) return;
  bar.hidden = !shouldShowAllSubsBar(all);
  // The folder entry only appears when named groups exist — the same
  // condition that makes the group-filter row (and its old manage button)
  // visible. It is a static button, so its listener is bound once in
  // bindSubsToolbar instead of being re-attached on every repaint.
  const manage = $("btnSubsManageGroups");
  if (manage) manage.hidden = collectGroupNames(all).length === 0;
}

/** 「星标订阅」horizontal cover rail: compact + has stars + no search. No unstar control. */
function paintStarStrip(all) {
  const mount = $("subsStarStrip");
  if (!mount) {
    paintAllSubsTitle(all);
    return;
  }
  const starred = starredSubs(all);
  if (!shouldShowStarredSections(all)) {
    mount.hidden = true;
    mount.innerHTML = "";
    paintAllSubsTitle(all);
    return;
  }
  mount.hidden = false;
  mount.innerHTML =
    `<div class="subs-star-strip__title">星标订阅</div>` +
    `<div class="subs-star-strip__track">` +
    starred
      .map((sub) => {
        const label = subDisplayTitle(sub) || "频道";
        const id = escapeHtml(sub.id);
        return (
          `<span class="subs-star-strip__cell">` +
          `<button type="button" class="subs-star-strip__item" data-star-open="${id}" title="${escapeHtml(
            label
          )}" aria-label="${escapeHtml(label)}">` +
          subCoverHtml(sub) +
          `</button>` +
          `</span>`
        );
      })
      .join("") +
    `</div>`;
  bindCoverFallbacks(mount);
  mount.querySelectorAll("[data-star-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-star-open");
      if (id) void openEpisodes(id);
    });
  });
  paintAllSubsTitle(all);
}

/** 「显示徽章」: absent (older installs, settings not loaded yet) stays on. */
function showSubscriptionBadges() {
  const settings = getData().settings;
  return !settings || settings.showBadges !== false;
}

export function renderSubs() {
  pruneSubsSelection();
  const box = $("subList");
  if (!box) return;
  const all = getData().subs || [];
  syncSubsLayoutUi();
  paintStarStrip(all);
  paintSubsGroupChips(all);
  if (!all.length) {
    box.innerHTML = '<div class="empty">还没有订阅。用右上角的「添加订阅」，可以搜索节目、粘贴 RSS URL 或导入 OPML。</div>';
    syncSubClear();
    syncSubsSelectUi();
    return;
  }

  const filtered = currentFilteredSubs(all);
  const list =
    selectState.mode && selectState.selectedOnly
      ? filtered.filter((item) => selectState.keys.has(item.id))
      : filtered;

  if (!list.length) {
    const emptyMsg =
      selectState.mode && selectState.selectedOnly
        ? "当前筛选下没有已选频道。"
        : subQuery.trim()
          ? `没有匹配「${escapeHtml(subQuery)}」的频道。`
          : subGroupFilter === UNGROUPED_FILTER
            ? "没有未分组的频道。"
            : subGroupFilter
              ? `「${escapeHtml(subGroupFilter)}」里还没有频道。`
              : "没有匹配的频道。";
    box.innerHTML = `<div class="empty">${emptyMsg}</div>`;
    syncSubClear();
    syncSubsSelectUi();
    return;
  }

  box.innerHTML = list
    .map((s, idx) => {
      const selected = selectState.keys.has(s.id);
      const lead = selectState.mode
        ? `<input type="checkbox" class="sel-box" data-sel-key="${escapeHtml(s.id)}" ${
            selected ? "checked" : ""
          } aria-label="选择订阅" />`
        : subsLayout === "compact" && subsSort === "custom" && subsSorting
          ? `<span class="drag-handle sub-card__drag" data-sub-drag title="拖拽排序" aria-hidden="true">${icon(
              "gripVertical",
              16
            )}</span>`
          : "";
      const author = typeof s.author === "string" ? s.author.trim() : "";
      const authorHtml = author
        ? `<div class="sub-card__author">${escapeHtml(author)}</div>`
        : "";
      const groupName = typeof s.group === "string" ? s.group.trim() : "";
      const groupHtml = groupName
        ? `<div class="sub-card__group">${escapeHtml(groupName)}</div>`
        : "";
      const more = selectState.mode
        ? ""
        : moreMenuHtml(
            [
              {
                key: "refresh",
                label: isChannelRefreshBusy(s.id) ? REFRESH_MENU_BUSY_LABEL : REFRESH_MENU_IDLE_LABEL,
                iconName: "rotateCcw",
                attrs: `data-idx="${idx}" data-sub-id="${escapeHtml(s.id)}"`,
              },
              {
                key: typeof s.starredAt === "number" && s.starredAt > 0 ? "unstar" : "star",
                label: typeof s.starredAt === "number" && s.starredAt > 0 ? "取消星标" : "星标",
                iconName: "star",
                attrs: `data-idx="${idx}"`,
              },
              {
                key: s.autoRefreshPaused ? "resume-auto-refresh" : "pause-auto-refresh",
                label: s.autoRefreshPaused ? "恢复自动更新" : "暂停自动更新",
                iconName: s.autoRefreshPaused ? "play" : "pause",
                attrs: `data-idx="${idx}"`,
              },
              {
                key: "set-group",
                label: "设置分组",
                iconName: "folder",
                attrs: `data-idx="${idx}"`,
              },
              {
                key: "copy-url",
                label: "复制源地址",
                iconName: "copy",
                attrs: `data-idx="${idx}"`,
              },
              {
                key: "delete",
                label: "取消订阅",
                iconName: "trash",
                danger: true,
                attrs: `data-idx="${idx}"`,
              },
            ],
            "sub-" + s.id
          );
      const isStarred = typeof s.starredAt === "number" && s.starredAt > 0;
      // 「显示徽章」only hides these marks. Star state, the「星标订阅」rail and
      // 「按常听」sorting still read the stored data.
      const badgesOn = showSubscriptionBadges();
      const starBadge = badgesOn && isStarred
        ? `<span class="sub-card__star-badge" aria-hidden="true" title="已星标">` +
          icon("star", 12) +
          `</span>`
        : "";
      // 「常听」comes from the backend flag (recent-window start count), never a
      // manual marker. Compact layout shows it inline before「更多」; large
      // covers show a 20px badge at the cover bottom-left.
      // A channel shows only one of these badges. Star wins over 「常听」.
      const isFrequent = s.frequent === true && !isStarred;
      const frequentBadge = badgesOn && isFrequent
        ? `<span class="sub-card__frequent-badge" title="常听">常听</span>`
        : "";
      const frequentLabel = badgesOn && isFrequent
        ? `<span class="sub-card__frequent" title="常听">常听</span>`
        : "";
      // Compact list marks a starred channel on the right, before 「常听」.
      // Large covers already show the bottom-left star badge.
      const starLabel = badgesOn && isStarred
        ? `<span class="sub-card__star" aria-hidden="true" title="已星标">` +
          icon("star", 12) +
          `</span>`
        : "";
      return (
        `<div class="sub-card${selectState.mode ? " select-mode" : ""}${
          selected ? " is-selected" : ""
        }" data-sub-card data-sub-id="${escapeHtml(s.id)}" data-idx="${idx}" role="button" tabindex="0">` +
        lead +
        subCoverHtml(s) +
        starBadge +
        frequentBadge +
        `<div class="sub-card__body">` +
        `<div class="sub-card__title">${escapeHtml(subDisplayTitle(s))}${
          s.autoRefreshPaused
            ? '<span class="sub-card__paused" title="已暂停自动更新">已暂停</span>'
            : ""
        }</div>` +
        authorHtml +
        groupHtml +
        `</div>` +
        starLabel +
        frequentLabel +
        more +
        `</div>`
      );
    })
    .join("");

  bindCoverFallbacks(box);

  if (selectState.mode) {
    box.querySelectorAll("input[data-sel-key]").forEach((input) => {
      input.addEventListener("click", (ev) => ev.stopPropagation());
      input.addEventListener("change", () => {
        const key = input.getAttribute("data-sel-key");
        if (!key) return;
        if (input.checked) selectState.keys.add(key);
        else selectState.keys.delete(key);
        const card = input.closest(".sub-card");
        if (card) card.classList.toggle("is-selected", input.checked);
        syncSubsSelectUi();
      });
    });
    box.querySelectorAll("[data-sub-card]").forEach((card) => {
      card.addEventListener("click", (ev) => {
        if (ev.target instanceof Element && ev.target.closest("input")) return;
        const input = card.querySelector("input[data-sel-key]");
        if (!input) return;
        input.checked = !input.checked;
        const key = input.getAttribute("data-sel-key");
        if (!key) return;
        if (input.checked) selectState.keys.add(key);
        else selectState.keys.delete(key);
        card.classList.toggle("is-selected", input.checked);
        syncSubsSelectUi();
      });
    });
    syncSubClear();
    syncSubsSelectUi();
    return;
  }

  box.querySelectorAll(".sub-card").forEach((card) => {
    const idx = Number(card.getAttribute("data-idx"));
    const sub = list[idx];
    if (!sub) return;

    const open = () => {
      void openEpisodes(sub.id);
    };
    card.addEventListener("click", (ev) => {
      if (dragJustFinished) return;
      if (ev.target instanceof Element && ev.target.closest(".more-wrap, input, [data-sub-drag]")) return;
      open();
    });
    card.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      if (ev.target instanceof Element && ev.target.closest(".more-wrap, input")) return;
      ev.preventDefault();
      open();
    });

    card.querySelectorAll("[data-more-toggle]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        togglePopover(btn.closest(".more-wrap"));
      });
    });

    card.querySelectorAll("[data-more-act]").forEach((btn) => {
      const act = btn.getAttribute("data-more-act");
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        closePopovers();
        if (act === "refresh") {
          if (isChannelRefreshBusy(sub.id)) return;
          try {
            const r = await runFeedRefreshOne({
              subscriptionId: sub.id,
              refreshOne: () => api.refreshOne(sub.id),
              afterRefresh: async (result) => {
                if (!result || result.noop) return;
                const wait = await awaitRefreshAccept(result, api, { subscriptionId: sub.id });
                if (wait.skipped) {
                  notify(REFRESH_BUSY_TOAST, "warn");
                  return;
                }
                if (wait.timedOut) {
                  notify(REFRESH_STILL_RUNNING_TOAST, "warn");
                  return;
                }
                await reloadSubs();
                renderSubs();
                const fresh = (getData().subs || []).find((s) => s.id === sub.id);
                if (fresh && fresh.lastError) {
                  notify(humanizeRefreshFailure(fresh.lastError), "err");
                  return;
                }
                if (result.ok || result.started) {
                  notify("已刷新该频道", "ok");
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
          }
        } else if (act === "star" || act === "unstar") {
          const starred = act === "star";
          try {
            const r = await api.starSubscription(sub.id, starred);
            if (!r || !r.ok) {
              notify((r && r.error) || "星标保存失败", "err");
              return;
            }
            notify(starred ? "已星标" : "已取消星标", "ok");
            await reloadSubs();
            renderSubs();
          } catch (e) {
            notify(String(e), "err");
          }
        } else if (act === "pause-auto-refresh" || act === "resume-auto-refresh") {
          const paused = act === "pause-auto-refresh";
          try {
            const r = await api.setAutoRefreshPaused(sub.id, paused);
            if (!r || !r.ok) {
              notify((r && r.error) || "自动更新设置保存失败", "err");
              return;
            }
            notify(paused ? "已暂停该频道自动更新" : "已恢复该频道自动更新", "ok");
            await reloadSubs();
            renderSubs();
          } catch (e) {
            notify(String(e), "err");
          }
        } else if (act === "set-group") {
          await openSetGroupModal(sub);
        } else if (act === "copy-url") {
          const ok = await copyText(String(sub.channelUrl || sub.url || ""));
          if (ok) notify("已复制源地址", "ok");
          else notify("复制失败，请手动选择地址复制", "warn");
        } else if (act === "delete") {
          const ok = await uiConfirm({
            title: "取消订阅",
            message: "取消后该频道将从订阅列表移除。「播客」列表与进度不会自动清除。",
            okText: "取消订阅",
            danger: true,
          });
          if (!ok) return;
          // Previously uncaught: an expired login rejected here and nothing was shown.
          try {
            const r = await api.deleteSubscription(sub.id);
            if (isFailedResult(r)) {
              notify(mutationFailureMessage(r.error || r.reason || "", "取消订阅失败"), "err");
              return;
            }
            notify("已取消订阅", "ok");
            await reloadSubs();
            renderSubs();
          } catch (e) {
            notify(mutationFailureMessage(e, "取消订阅失败"), "err");
          }
        }
      });
    });
  });

  bindSubDrag(box, list);
  bindLargeCustomDragHint(box);
  syncSubClear();
  syncSubsSelectUi();
}

/**
 * Large covers do not render a drag handle, so custom order cannot be dragged
 * there. Detect a mouse drag from a card only to point the user at the list
 * layout: no sorting, no layout switch, no save. Plain clicks still open the
 * channel; touch scrolling is left untouched to avoid false warnings.
 */
function bindLargeCustomDragHint(box) {
  if (!box || subsLayout !== "large" || subsSort !== SUB_SORT_CUSTOM || selectState.mode) return;
  box.querySelectorAll("[data-sub-card]").forEach((card) => {
    card.addEventListener("pointerdown", (ev) => {
      if (ev.pointerType !== "mouse") return;
      if (ev.button != null && ev.button !== 0) return;
      if (ev.target instanceof Element && ev.target.closest(".more-wrap, input, button, a, [data-sub-drag]")) {
        return;
      }
      const startX = ev.clientX;
      const startY = ev.clientY;
      let hinted = false;
      const onMove = (moveEv) => {
        if (hinted || moveEv.pointerId !== ev.pointerId) return;
        const dx = moveEv.clientX - startX;
        const dy = moveEv.clientY - startY;
        if (dx * dx + dy * dy < 100) return;
        hinted = true;
        // Suppress the click that the same gesture would otherwise fire, so a
        // drag attempt does not open the channel.
        dragJustFinished = true;
        setTimeout(() => {
          dragJustFinished = false;
        }, 350);
        notify("请切换到列表布局调整顺序", "warn");
        cleanup();
      };
      const onUp = () => cleanup();
      const cleanup = () => {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        document.removeEventListener("pointercancel", onUp);
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
      document.addEventListener("pointercancel", onUp);
    });
  });
}

/**
 * Custom-order drag handle. Pointer events cover mouse + touch; rows are
 * reordered live, then persisted once on release. Auto sort never binds here.
 */
function bindSubDrag(box, list) {
  if (!box || subsLayout !== "compact" || subsSort !== "custom" || !subsSorting || selectState.mode) return;
  const cards = Array.from(box.querySelectorAll("[data-sub-card]"));
  cards.forEach((card) => {
    const handle = card.querySelector("[data-sub-drag]");
    if (!handle) return;
    bindSubDragHandle({
      handle,
      card,
      box,
      startOrder: () =>
        cards.map((c) => c.getAttribute("data-sub-id")).filter(Boolean),
      onStart: () => {
        dragJustFinished = false;
      },
      onCancel: ({ moved }) => {
        if (moved) {
          dragJustFinished = true;
          setTimeout(() => {
            dragJustFinished = false;
          }, 350);
        } else {
          dragJustFinished = false;
        }
      },
      onDrop: async ({ nextOrder, moved, startOrder }) => {
        const changed =
          moved ||
          nextOrder.length !== startOrder.length ||
          nextOrder.some((id, i) => id !== startOrder[i]);
        if (!changed) {
          dragJustFinished = false;
          return;
        }
        dragJustFinished = true;
        setTimeout(() => {
          dragJustFinished = false;
        }, 350);
        const all = getData().subs || [];
        // Snapshot the pre-drag order so a failed save can roll back in memory
        // immediately, without waiting on (or depending on) reloadSubs.
        const prevSubs = all.slice();
        const allIds = all.map((s) => s.id);
        const optimistic = applyGroupOrder(allIds, nextOrder);
        const byId = new Map(all.map((s) => [s.id, s]));
        patch({ subs: optimistic.map((id) => byId.get(id)).filter(Boolean) });
        try {
          const r = await api.reorderSubscriptions(nextOrder);
          if (!r || !r.ok) {
            patch({ subs: prevSubs });
            notify("顺序保存失败", "err");
            renderSubs();
            return;
          }
          if (Array.isArray(r.subscriptions)) {
            // The reorder response now carries「常听」like GET /api/subscriptions.
            // Older hosts may omit it; in that case keep the in-memory flag for
            // the same subscription instead of dropping the badge.
            const merged = r.subscriptions.map((next) => {
              if (!next || typeof next !== "object") return next;
              const previous = byId.get(next.id);
              if (!previous) return next;
              // Older hosts may omit「常听」or the recent start count used by
              //「按常听」; keep the in-memory values for the same subscription.
              let kept = next;
              for (const key of ["frequent", "recentStartCount"]) {
                if (Object.prototype.hasOwnProperty.call(kept, key)) continue;
                if (!Object.prototype.hasOwnProperty.call(previous, key)) continue;
                kept = { ...kept, [key]: previous[key] };
              }
              return kept;
            });
            patch({ subs: merged });
          }
          renderSubs();
        } catch (e) {
          patch({ subs: prevSubs });
          notify("顺序保存失败", "err");
          renderSubs();
        }
      },
    });
  });
}

function syncSubClear() {
  const clear = $("subSearchClear");
  if (clear) clear.classList.toggle("hidden", !subQuery.trim());
}

/**
 * Open a channel's episode list.
 *
 * Uses the shared modal dialog with batched lazy loading instead of an inline
 * card, so the list stays responsive and the page keeps its scroll position.
 */
export async function openEpisodes(id) {
  await openChannelDialog(id);
}

export function bindSubsToolbar() {
  onFeedRefreshState(() => {
    const root = document.getElementById("subList") || document;
    const busyIds = [];
    root.querySelectorAll('[data-more-act="refresh"][data-sub-id]').forEach((el) => {
      const id = el.getAttribute("data-sub-id");
      if (id && isChannelRefreshBusy(id)) busyIds.push(id);
    });
    applyRefreshMenuBusy(root, busyIds);
  });

  const input = $("subSearch");
  const clear = $("subSearchClear");
  if (input) {
    input.addEventListener("input", () => {
      subQuery = input.value;
      renderSubs();
    });
  }
  if (clear) {
    clear.addEventListener("click", () => {
      subQuery = "";
      if (input) input.value = "";
      renderSubs();
      if (input) input.focus();
    });
  }

  const layoutBtn = $("btnSubsLayout");
  if (layoutBtn) {
    layoutBtn.addEventListener("click", async () => {
      const next = subsLayout === "large" ? "compact" : "large";
      const prev = subsLayout;
      const wasSorting = subsSorting;
      subsLayout = next;
      syncSubsLayoutUi();
      if (wasSorting) renderSubs();
      try {
        const r = await api.saveSettings({ subsLayout: next });
        if (!r || r.ok === false) {
          subsLayout = prev;
          syncSubsLayoutUi();
          notify((r && r.error) || "布局保存失败", "err");
          return;
        }
        if (r.subsLayout === "large" || r.subsLayout === "compact") {
          subsLayout = r.subsLayout;
          syncSubsLayoutUi();
        }
        patch({ settings: { ...(getData().settings || {}), subsLayout } });
      } catch (e) {
        subsLayout = prev;
        syncSubsLayoutUi();
        notify(String((e && e.message) || e), "err");
      }
    });
  }

  const manageGroupsBtn = $("btnSubsManageGroups");
  if (manageGroupsBtn) {
    manageGroupsBtn.addEventListener("click", () => {
      void openManageGroupsSheet();
    });
  }

  const sortBtn = $("btnSubsSort");
  const sortWrap = sortBtn ? sortBtn.closest(".more-wrap") : null;
  if (sortBtn && sortWrap) {
    sortBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      // Multi-select owns the toolbar; do not open the sort menu mid-selection.
      if (selectState.mode) return;
      // First click in compact custom order enters sort mode; auto sorts and the
      // large layout only open the menu (they have no drag handles). Once sort
      // mode is on, the icon keeps opening the menu so the user can switch sort
      // without leaving sort mode first; exiting stays on「完成排序」/auto sort.
      if (canSortSubsNow()) setSubsSorting(true);
      syncSubsSortUi();
      togglePopover(sortWrap);
    });
    const menu = $("subsSortMenu");
    if (menu) {
      menu.addEventListener("click", async (ev) => {
        const target = ev.target instanceof Element ? ev.target : null;
        if (target && target.closest("[data-sort-done]")) {
          ev.stopPropagation();
          closePopovers();
          setSubsSorting(false);
          return;
        }
        const btn = target ? target.closest("[data-sort-option]") : null;
        if (!btn) return;
        ev.stopPropagation();
        closePopovers();
        if (selectState.mode) return;
        const next = normalizeSubsSort(btn.getAttribute("data-sort-option"));
        if (next === subsSort) {
          // Re-choosing 自定义顺序 is an explicit way to enter sort mode.
          if (next === SUB_SORT_CUSTOM) setSubsSorting(true);
          return;
        }
        const prev = subsSort;
        subsSort = next;
        // Choosing an automatic sort leaves sortable mode immediately.
        subsSorting = next === SUB_SORT_CUSTOM && canSortSubsNow();
        syncSubsLayoutUi();
        renderSubs();
        try {
          const r = await api.saveSettings({ subsSort: next });
          if (!r || r.ok === false) {
            subsSort = prev;
            subsSorting = false;
            syncSubsLayoutUi();
            renderSubs();
            notify((r && r.error) || "排序保存失败", "err");
            return;
          }
          patch({ settings: { ...(getData().settings || {}), subsSort } });
        } catch (e) {
          subsSort = prev;
          subsSorting = false;
          syncSubsLayoutUi();
          renderSubs();
          notify(String((e && e.message) || e), "err");
        }
      });
    }
  }

  const selectBtn = $("btnSubsSelect");
  if (selectBtn) {
    selectBtn.addEventListener("click", () => setSubsSelectMode(!selectState.mode));
  }
  const selectCancel = $("btnSubsSelectCancel");
  if (selectCancel) {
    selectCancel.addEventListener("click", () => setSubsSelectMode(false));
  }
  const selectAllBtn = $("btnSubsSelectAll");
  if (selectAllBtn) {
    selectAllBtn.addEventListener("click", () => {
      const filtered = currentFilteredSubs(getData().subs || []);
      const allSelected =
        filtered.length > 0 && filtered.every((item) => selectState.keys.has(item.id));
      if (allSelected) {
        for (const item of filtered) selectState.keys.delete(item.id);
      } else {
        for (const item of filtered) selectState.keys.add(item.id);
      }
      syncSubsSelectUi();
      renderSubs();
    });
  }
  const selectedOnlyBtn = $("btnSubsSelectedOnly");
  if (selectedOnlyBtn) {
    selectedOnlyBtn.addEventListener("click", () => {
      selectState.selectedOnly = !selectState.selectedOnly;
      syncSubsSelectUi();
      renderSubs();
    });
  }
  const pauseSelected = $("btnSubsPauseSelected");
  if (pauseSelected) {
    pauseSelected.addEventListener("click", async () => {
      const ids = Array.from(selectState.keys);
      if (!ids.length) return;
      const selected = (getData().subs || []).filter((item) => item && selectState.keys.has(item.id));
      const paused = selected.some((item) => item.autoRefreshPaused !== true);
      try {
        const r = await api.batchAutoRefreshPaused(ids, paused);
        if (!r || !r.ok) {
          notify((r && r.error) || "自动更新设置保存失败", "err");
          return;
        }
        notify(paused ? "已暂停所选频道自动更新" : "已恢复所选频道自动更新", "ok");
        selectState.keys.clear();
        setSubsSelectMode(false);
        await reloadSubs();
        renderSubs();
      } catch (e) {
        notify(String(e), "err");
      }
    });
  }
  const deleteSelected = $("btnSubsDeleteSelected");
  if (deleteSelected) {
    deleteSelected.addEventListener("click", async () => {
      const ids = Array.from(selectState.keys);
      if (!ids.length) return;
      const ok = await uiConfirm({
        title: "删除所选订阅",
        message: `删除选中的 ${ids.length} 个订阅？「播客」列表与进度不会自动清除。`,
        okText: "删除",
        danger: true,
      });
      if (!ok) return;
      deleteSelected.disabled = true;
      try {
        const r = await api.batchDeleteSubscriptions(ids);
        if (!r.ok) {
          notify(r.error || "删除失败", "err");
          return;
        }
        notify(r.tip || `已删除 ${r.removedCount || ids.length} 个订阅`, "ok");
        selectState.keys.clear();
        setSubsSelectMode(false);
        await reloadSubs();
        renderSubs();
      } catch (e) {
        notify(String(e), "err");
      } finally {
        syncSubsSelectUi();
      }
    });
  }
  const moveSelected = $("btnSubsMoveGroup");
  if (moveSelected) {
    moveSelected.addEventListener("click", () => {
      if (!selectState.keys.size) return;
      void openMoveSelectedToGroupModal();
    });
  }
  const starSelected = $("btnSubsStarSelected");
  if (starSelected) {
    starSelected.addEventListener("click", async () => {
      const ids = Array.from(selectState.keys);
      if (!ids.length) return;
      const selected = (getData().subs || []).filter((s) => s && selectState.keys.has(s.id));
      const starred = selected.some(
        (s) => !(typeof s.starredAt === "number" && s.starredAt > 0)
      );
      try {
        const r = await api.batchStarSubscriptions(ids, starred);
        if (!r || !r.ok) {
          notify((r && r.error) || "星标保存失败", "err");
          return;
        }
        notify(starred ? "已星标" : "已取消星标", "ok");
        selectState.keys.clear();
        setSubsSelectMode(false);
        await reloadSubs();
        renderSubs();
      } catch (e) {
        notify(String(e), "err");
      }
    });
  }

  const btnExport = $("btnOpmlExport");
  if (btnExport) btnExport.addEventListener("click", exportOpml);

  const btnOpenAdd = $("btnOpenAddSub");
  const addCard = $("addSubCard");

  /** Close the add-subscription card and clear leftover form/OPML state. */
  function closeAddSubCard() {
    closeAddSubForm(
      {
        card: addCard,
        feedUrl: $("feedUrl"),
        opmlText: $("opmlText"),
        opmlFile: $("opmlFile"),
        opmlSummary: $("opmlSummary"),
        importBtn: $("btnOpmlImport"),
      },
      pendingState
    );
  }

  if (btnOpenAdd && addCard) {
    btnOpenAdd.addEventListener("click", () => {
      setHidden(addCard, false);
      // Narrow screens put the add card above the subscription list; start at the top
      // so the search box is not left below the fold or behind the soft keyboard.
      const tab = $("tab-subs");
      if (tab) tab.scrollTop = 0;
      // Default focus goes to the program search box, not the RSS URL field.
      const field = $("podcastSearch") || $("feedUrl");
      if (field) {
        try {
          field.focus({ preventScroll: true });
        } catch {
          field.focus();
        }
      }
      if (tab) tab.scrollTop = 0;
      syncAddSubKeyboardInset();
    });
    bindAddSubKeyboardInset(addCard);
  }
  const btnCloseAdd = $("btnCloseAddSub");
  if (btnCloseAdd && addCard) {
    btnCloseAdd.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      closeAddSubCard();
    });
  }
  const btnCancelAdd = $("btnCancelAddSub");
  if (btnCancelAdd && addCard) {
    btnCancelAdd.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      closeAddSubCard();
    });
  }

  const btnAdd = $("btnAdd");
  if (btnAdd) {
    btnAdd.addEventListener("click", async () => {
      if (btnAdd.disabled) return;
      const url = ($("feedUrl").value || "").trim();
      if (!url) {
        notify("请填写 RSS URL", "warn");
        return;
      }
      setSubscribeButtonBusy(btnAdd, "添加中…");
      try {
        const r = await api.addSubscription(url);
        if (!r.ok) notify(r.error || "添加失败", "err");
        else {
          notify(addedSubscriptionNotice(r), "ok");
          $("feedUrl").value = "";
          closeAddSubCard();
          await reloadSubs();
          await renderSubs();
        }
      } catch (e) {
        notify(String(e), "err");
      } finally {
        btnAdd.classList.remove("is-subscribing");
        btnAdd.removeAttribute("aria-busy");
        btnAdd.textContent = "添加并拉取";
        btnAdd.disabled = false;
      }
    });
  }

  bindOpmlControls({ closeAddSubCard });
  bindPodcastSearch({ closeAddSubCard });
}

/**
 * Soft keyboards on phones often cover the bottom of the layout viewport without
 * shrinking it. Expose the covered height as --keyboard-inset so the open
 * add-subscription panel can pad its scroll area, and keep the focused field
 * inside the visible part above the keyboard.
 */
function keyboardInsetPx() {
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  if (!vv) return 0;
  const overlap = window.innerHeight - (vv.height + vv.offsetTop);
  return overlap > 80 ? Math.round(overlap) : 0;
}

function syncAddSubKeyboardInset() {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty("--keyboard-inset", `${keyboardInsetPx()}px`);
}

function keepAddSubFieldAboveKeyboard() {
  const card = $("addSubCard");
  const tab = $("tab-subs");
  if (!card || !tab || card.hasAttribute("hidden")) return;
  syncAddSubKeyboardInset();
  const active = document.activeElement;
  if (!active || !card.contains(active) || typeof active.getBoundingClientRect !== "function") return;
  const vv = window.visualViewport;
  const visibleTop = vv ? vv.offsetTop : 0;
  const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const rect = active.getBoundingClientRect();
  const margin = 12;
  if (rect.bottom > visibleBottom - margin) {
    tab.scrollTop += rect.bottom - (visibleBottom - margin);
  } else if (rect.top < visibleTop + margin) {
    tab.scrollTop -= visibleTop + margin - rect.top;
  }
}

let addSubKeyboardBound = false;
function bindAddSubKeyboardInset(card) {
  if (addSubKeyboardBound || typeof window === "undefined" || !card) return;
  addSubKeyboardBound = true;
  const vv = window.visualViewport;
  const onViewport = () => {
    // Wait a frame so the keyboard animation has settled the viewport.
    const run = () => keepAddSubFieldAboveKeyboard();
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else run();
  };
  if (vv && typeof vv.addEventListener === "function") {
    vv.addEventListener("resize", onViewport);
    vv.addEventListener("scroll", onViewport);
  }
  window.addEventListener("resize", onViewport);
  card.addEventListener("focusin", () => {
    setTimeout(keepAddSubFieldAboveKeyboard, 50);
    setTimeout(keepAddSubFieldAboveKeyboard, 300);
  });
}

function setSubscribeButtonBusy(btn, label) {
  btn.disabled = true;
  btn.classList.add("is-subscribing");
  btn.setAttribute("aria-busy", "true");
  btn.innerHTML = '<span class="q-spinner" aria-hidden="true"></span>' + label;
}

function resetSearchSubscribeButton(btn) {
  btn.classList.remove("is-subscribing");
  btn.removeAttribute("aria-busy");
  btn.textContent = "订阅";
  btn.disabled = false;
}

/** Apple Podcasts search inside the add-subscription card (backend proxy). */
function bindPodcastSearch(hooks = {}) {
  const input = $("podcastSearch");
  const clear = $("podcastSearchClear");
  const status = $("podcastSearchStatus");
  const resultsBox = $("podcastSearchResults");
  if (!input || !status || !resultsBox) return;

  let timer = null;
  let seq = 0;
  let results = [];
  let resultsCollapsed = false;
  const pendingSearches = new Set();

  const renderResultsBar = () => {
    if (!results.length) return;
    status.hidden = false;
    status.textContent = "";
    const summary = document.createElement("span");
    summary.textContent = `找到 ${results.length} 个节目`;
    status.appendChild(summary);
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "btn btn--ghost btn--sm podcast-search__toggle";
    toggle.setAttribute("data-search-collapse-toggle", "1");
    toggle.setAttribute("aria-expanded", resultsCollapsed ? "false" : "true");
    toggle.textContent = resultsCollapsed ? `展开结果（${results.length}）` : "收起结果";
    toggle.addEventListener("click", () => {
      resultsCollapsed = !resultsCollapsed;
      resultsBox.hidden = resultsCollapsed;
      renderResultsBar();
    });
    status.appendChild(toggle);
  };

  const setStatus = (text, withRetry = false) => {
    status.hidden = !text;
    status.textContent = "";
    if (!text) return;
    status.textContent = text;
    if (withRetry) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "btn btn--ghost btn--sm podcast-search__retry";
      retry.textContent = "重试";
      retry.addEventListener("click", () => {
        void runSearch(true);
      });
      status.appendChild(retry);
    }
  };

  const resultRowHtml = (item) => {
    const cover = item.coverUrl
      ? `<img class="podcast-search__cover" src="${escapeHtml(item.coverUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`
      : `<div class="podcast-search__cover cover-ph" aria-hidden="true"></div>`;
    const author = item.author ? `<div class="podcast-search__author muted">${escapeHtml(item.author)}</div>` : "";
    const subscribed = !!item.subscribed;
    return (
      `<div class="podcast-search__row" data-search-row data-feed-url="${escapeHtml(item.feedUrl)}">` +
      cover +
      `<div class="podcast-search__body">` +
      `<div class="podcast-search__title">${escapeHtml(item.title)}</div>` +
      author +
      `</div>` +
      `<button type="button" class="btn btn--ghost btn--sm podcast-search__sub" data-search-subscribe ` +
      `${subscribed ? "disabled" : ""}>${subscribed ? "已订阅" : "订阅"}</button>` +
      `</div>`
    );
  };

  const paintResults = () => {
    resultsBox.innerHTML = results.map(resultRowHtml).join("");
    resultsBox.hidden = results.length === 0;
    resultsBox.querySelectorAll("[data-search-row]").forEach((row) => {
      row.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-search-subscribe]")) return;
        const feedUrl = row.getAttribute("data-feed-url") || "";
        if (!feedUrl) return;
        const item = results.find((x) => x.feedUrl === feedUrl) || {};
        if (item.subscribed && item.subscriptionId) {
          void openChannelDialog(item.subscriptionId);
          return;
        }
        void openChannelPreview(feedUrl, item);
      });
      const btn = row.querySelector("[data-search-subscribe]");
      if (!btn || btn.disabled) return;
      if (pendingSearches.has(row.getAttribute("data-feed-url") || "")) {
        setSubscribeButtonBusy(btn, "订阅中…");
      }
      btn.addEventListener("click", async () => {
        const feedUrl = row.getAttribute("data-feed-url") || "";
        if (!feedUrl) return;
        if (btn.disabled || pendingSearches.has(feedUrl)) return;
        pendingSearches.add(feedUrl);
        setSubscribeButtonBusy(btn, "订阅中…");
        const restore = () => {
          pendingSearches.delete(feedUrl);
          let current = btn;
          resultsBox.querySelectorAll("[data-search-row]").forEach((currentRow) => {
            if ((currentRow.getAttribute("data-feed-url") || "") === feedUrl) {
              current = currentRow.querySelector("[data-search-subscribe]") || current;
            }
          });
          if (current === btn || current.getAttribute("aria-busy") === "true") {
            resetSearchSubscribeButton(current);
          }
        };
        try {
          const r = await api.addSubscription(feedUrl);
          if (!r || !r.ok) {
            notify((r && r.error) || "添加失败", "err");
            restore();
            return;
          }
          notify(addedSubscriptionNotice(r), "ok");
          pendingSearches.delete(feedUrl);
          const item = results.find((x) => x.feedUrl === feedUrl);
          if (item) item.subscribed = true;
          paintResults();
          await reloadSubs();
          renderSubs();
        } catch (e) {
          notify(String((e && e.message) || e), "err");
          if (pendingSearches.has(feedUrl)) {
            restore();
          } else {
            btn.disabled = false;
          }
        }
      });
    });
  };

  const runSearch = async (force = false) => {
    const term = String(input.value || "").trim();
    clear.classList.toggle("hidden", !term);
    if (!term) {
      results = [];
      resultsBox.hidden = true;
      resultsBox.innerHTML = "";
      setStatus("");
      return;
    }
    const mySeq = ++seq;
    setStatus("正在搜索…");
    if (!force) resultsBox.hidden = true;
    try {
      const r = await api.searchPodcasts(term);
      if (mySeq !== seq) return;
      if (!r || !r.ok) {
        results = [];
        resultsCollapsed = false;
        resultsBox.hidden = true;
        resultsBox.innerHTML = "";
        const errMsg =
          (r && typeof r.error === "string" && r.error.trim()) ||
          (r && r.rateLimited ? "搜索过于频繁，请稍后再试" : "搜索失败");
        setStatus(errMsg, true);
        return;
      }
      results = Array.isArray(r.results) ? r.results : [];
      resultsCollapsed = false;
      if (!results.length) {
        resultsBox.hidden = true;
        resultsBox.innerHTML = "";
        setStatus("没有找到节目。可以改用下面的 RSS URL。");
        return;
      }
      renderResultsBar();
      resultsBox.hidden = false;
      paintResults();
    } catch (e) {
      if (mySeq !== seq) return;
      results = [];
      resultsCollapsed = false;
      resultsBox.hidden = true;
      resultsBox.innerHTML = "";
      const errMsg =
        (e && typeof e.message === "string" && e.message.trim()) || "搜索失败";
      setStatus(errMsg, true);
    }
  };

  input.addEventListener("input", () => {
    clear.classList.toggle("hidden", !String(input.value || "").trim());
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void runSearch();
    }, 600);
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      void runSearch(true);
    } else if (ev.key === "Escape" && results.length && !resultsCollapsed) {
      ev.preventDefault();
      resultsCollapsed = true;
      resultsBox.hidden = true;
      renderResultsBar();
    }
  });
  if (clear) {
    clear.addEventListener("click", () => {
      input.value = "";
      clear.classList.add("hidden");
      seq += 1;
      results = [];
      resultsBox.hidden = true;
      resultsBox.innerHTML = "";
      setStatus("");
      input.focus();
    });
  }

  // Closing the add card clears the temporary search state; opening starts clean.
  const closeBtn = $("btnCloseAddSub");
  const cancelBtn = $("btnCancelAddSub");
  const reset = () => {
    seq += 1;
    results = [];
    resultsBox.hidden = true;
    resultsBox.innerHTML = "";
    setStatus("");
    input.value = "";
    clear.classList.add("hidden");
  };
  for (const btn of [closeBtn, cancelBtn]) {
    if (btn) btn.addEventListener("click", reset);
  }
  void hooks;
}

/** OPML import controls (preview → import) and export. */
function bindOpmlControls(hooks = {}) {
  const closeAddSubCard = typeof hooks.closeAddSubCard === "function" ? hooks.closeAddSubCard : null;
  const file = $("opmlFile");
  if (file) {
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      $("opmlText").value = await f.text();
    });
  }

  const preview = $("btnOpmlPreview");
  if (preview) {
    preview.addEventListener("click", async () => {
      const text = $("opmlText").value;
      if (!text.trim()) {
        notify("需要 OPML 文本", "warn");
        return;
      }
      try {
        const r = await api.opmlPreview(text);
        if (!r.ok) {
          notify(r.error || "预览失败", "err");
          pendingState.opmlText = null;
          $("btnOpmlImport").disabled = true;
          return;
        }
        pendingState.opmlText = text;
        $("btnOpmlImport").disabled = false;
        const s = r.summary || {};
        $("opmlSummary").textContent =
          `新增 ${s.neu ?? s.new ?? 0} · 重复 ${s.duplicate ?? 0} · 无效 ${s.invalid ?? 0}`;
        notify("预览完成，确认后才会写入", "ok");
      } catch (e) {
        notify(String(e), "err");
      }
    });
  }

  const imp = $("btnOpmlImport");
  if (imp) {
    imp.addEventListener("click", async () => {
      if (!pendingState.opmlText) return;
      imp.disabled = true;
      try {
        const r = await api.opmlImport(pendingState.opmlText);
        if (!r.ok) notify(r.error || "导入失败", "err");
        else {
          notify(r.tip || "导入完成", "ok");
          pendingState.opmlText = null;
          if (closeAddSubCard) closeAddSubCard();
          await reloadSubs();
          renderSubs();
        }
      } catch (e) {
        notify(String(e), "err");
      } finally {
        if (pendingState.opmlText) imp.disabled = false;
      }
    });
  }

  const cancel = $("btnOpmlCancel");
  if (cancel) {
    cancel.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      // OPML「取消」only resets import fields; keep the add card open.
      resetOpmlImport(
        {
          opmlText: $("opmlText"),
          opmlFile: $("opmlFile"),
          opmlSummary: $("opmlSummary"),
          importBtn: $("btnOpmlImport"),
        },
        pendingState
      );
    });
  }
}

/** Download the exported OPML, degrading to a copy dialog when blocked. */
async function exportOpml() {
  try {
    const r = await api.opmlExport();
    if (!r || !r.ok) {
      notify((r && r.error) || "导出失败", "err");
      return;
    }
    if (!r.count) {
      notify("还没有可导出的订阅", "warn");
      return;
    }

    let downloaded = false;
    try {
      const blob = new Blob([r.opml], { type: "text/x-opml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = r.filename || "podcasts.opml";
      a.rel = "noopener";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(url);
        a.remove();
      }, 2000);
      downloaded = true;
    } catch (_) {
      downloaded = false;
    }

    if (downloaded) {
      notify(`已导出 ${r.count} 个订阅`, "ok");
      return;
    }

    // Fallback: show the XML for manual copy.
    const ta = document.createElement("div");
    ta.innerHTML =
      `<p class="muted">当前环境可能阻止下载，可复制下面的内容保存为 <code>${escapeHtml(
        r.filename || "podcasts.opml"
      )}</code>。</p>` +
      `<textarea id="opmlExportText" readonly style="min-height:220px"></textarea>`;
    const dlg = openModal({
      title: "导出 OPML",
      body: ta,
      size: "wide",
      actions: [
        {
          label: "复制",
          kind: "primary",
          iconName: "copy",
          close: false,
          onClick: async () => {
            const area = document.getElementById("opmlExportText");
            if (!area) return false;
            area.select();
            const ok = await copyText(area.value);
            if (ok) notify("已复制到剪贴板", "ok");
            else notify("复制失败，请手动选择复制", "warn");
            return false;
          },
        },
        { label: "关闭", kind: "ghost", close: true },
      ],
    });
    const area = document.getElementById("opmlExportText");
    if (area) area.value = r.opml;
    await dlg;
  } catch (e) {
    notify(String(e), "err");
  }
}
