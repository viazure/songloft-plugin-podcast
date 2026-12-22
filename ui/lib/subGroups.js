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

/** Starred channels, newest star first. Group filtering deliberately ignored. */
export function starredSubs(subs) {
  return (Array.isArray(subs) ? subs : [])
    .filter((s) => s && typeof s.starredAt === "number" && s.starredAt > 0)
    .sort((a, b) => b.starredAt - a.starredAt);
}

/**
 * Chip strip HTML. `active` is the current filter key.
 * Every named group gets its own chip in a single horizontally scrolling row —
 * nothing is collapsed into a secondary menu. The mount adds a fade + chevron
 * on the right when more chips are off-screen. The ungrouped filter stays
 * supported internally for old saved state, but is never offered here.
 */
export function groupFilterChipsHtml(subs, active, escapeHtml) {
  const groups = collectGroupNames(subs);
  // No named group means the row has no filtering purpose: hide the whole row.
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
  for (const g of groups) parts.push(chip(g, g));
  // Decorative scroll hint (fade + chevron); never intercepts clicks, and the
  // mount toggles `has-more-right` to reveal it only while content overflows.
  const more =
    `<span class="sub-group-chips__more" aria-hidden="true">` +
    `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" ` +
    `stroke="currentColor" stroke-width="2" stroke-linecap="round" ` +
    `stroke-linejoin="round"><path d="m9 18 6-6-6-6"></path></svg>` +
    `</span>`;
  return (
    `<div class="sub-group-chips" role="toolbar" aria-label="按分组筛选">` +
    `${parts.join("")}` +
    `</div>` +
    more
  );
}
