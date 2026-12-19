/**
 * Subscription group filter helpers (pure).
 *
 * Filter keys:
 * - "" = all
 * - "__ungrouped__" = no group
 * - otherwise exact group label
 */

export const UNGROUPED_FILTER = "__ungrouped__";
/** Until there are more groups than this, every chip stays visible. */
export const GROUP_CHIP_VISIBLE_MAX = 3;

export function collectGroupNames(subs) {
  const set = new Set();
  for (const s of Array.isArray(subs) ? subs : []) {
    const g = s && typeof s.group === "string" ? s.group.trim() : "";
    if (g) set.add(g);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, "zh"));
}

export function filterSubsByGroup(subs, filterKey) {
  const list = Array.isArray(subs) ? subs : [];
  const key = filterKey == null ? "" : String(filterKey);
  if (!key) return list.slice();
  if (key === UNGROUPED_FILTER) {
    return list.filter((s) => !(s && typeof s.group === "string" && s.group.trim()));
  }
  return list.filter((s) => s && String(s.group || "").trim() === key);
}

export function countUngrouped(subs) {
  return filterSubsByGroup(subs, UNGROUPED_FILTER).length;
}

/** Starred channels, newest star first. Group filtering deliberately ignored. */
export function starredSubs(subs) {
  return (Array.isArray(subs) ? subs : [])
    .filter((s) => s && typeof s.starredAt === "number" && s.starredAt > 0)
    .sort((a, b) => b.starredAt - a.starredAt);
}

/**
 * Chip strip HTML. `active` is the current filter key.
 * Beyond GROUP_CHIP_VISIBLE_MAX groups, only 全部 / 未分组 / the active group
 * stay outside; the rest move into a「更多分组」details menu.
 */
export function groupFilterChipsHtml(subs, active, escapeHtml, opts = {}) {
  const groups = collectGroupNames(subs);
  const ungrouped = countUngrouped(subs);
  // No named group means the row has no filtering purpose: hide chips + manage.
  if (!groups.length) return "";
  const esc = typeof escapeHtml === "function" ? escapeHtml : (s) => String(s || "");
  const cur = active == null ? "" : String(active);
  const chip = (key, label) => {
    const on = cur === key;
    return (
      `<button type="button" class="chip-btn sub-group-chip${on ? " is-on" : ""}" ` +
      `data-group-filter="${esc(key)}" aria-pressed="${on ? "true" : "false"}">` +
      `${esc(label)}` +
      `</button>`
    );
  };
  const parts = [chip("", "全部")];
  if (ungrouped) parts.push(chip(UNGROUPED_FILTER, "未分组"));
  const collapse = groups.length > GROUP_CHIP_VISIBLE_MAX;
  const currentGroup = cur && cur !== UNGROUPED_FILTER ? cur : "";
  const visibleGroups = collapse ? groups.filter((g) => g === currentGroup) : groups;
  const hiddenGroups = collapse ? groups.filter((g) => g !== currentGroup) : [];
  for (const g of visibleGroups) parts.push(chip(g, g));
  if (hiddenGroups.length) {
    parts.push(
      `<details class="sub-group-overflow">` +
        `<summary class="chip-btn sub-group-overflow__toggle">更多分组</summary>` +
        `<div class="sub-group-overflow__menu" role="group" aria-label="更多分组">` +
        hiddenGroups.map((g) => chip(g, g)).join("") +
        `</div>` +
        `</details>`
    );
  }
  const manage = opts && opts.manageIconHtml
    ? `<button type="button" class="icon-btn sub-group-manage" data-group-manage title="管理分组" aria-label="管理分组">${opts.manageIconHtml}</button>`
    : "";
  return `<div class="sub-group-chips" role="toolbar" aria-label="按分组筛选">${parts.join("")}${manage}</div>`;
}
