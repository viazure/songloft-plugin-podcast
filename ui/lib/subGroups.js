/**
 * Subscription group filter helpers (pure).
 *
 * Filter keys:
 * - "" = all
 * - "__ungrouped__" = no group
 * - otherwise exact group label
 */

export const UNGROUPED_FILTER = "__ungrouped__";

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

/** Chip strip HTML. `active` is the current filter key. */
export function groupFilterChipsHtml(subs, active, escapeHtml) {
  const groups = collectGroupNames(subs);
  const ungrouped = countUngrouped(subs);
  if (!groups.length && !ungrouped) return "";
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
  for (const g of groups) parts.push(chip(g, g));
  return `<div class="sub-group-chips" role="toolbar" aria-label="按分组筛选">${parts.join("")}</div>`;
}
