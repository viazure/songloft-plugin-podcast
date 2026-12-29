/** Display-only subscription sorting. Custom order is whatever the store saved. */

export const SUB_SORT_CUSTOM = "custom";
export const SUB_SORT_NAME = "name";
export const SUB_SORT_ADDED = "added";
export const SUB_SORT_FREQUENT = "frequent";

export const SUB_SORT_OPTIONS = [
  { key: SUB_SORT_CUSTOM, label: "自定义顺序" },
  { key: SUB_SORT_ADDED, label: "按添加时间" },
  { key: SUB_SORT_NAME, label: "按名称" },
  { key: SUB_SORT_FREQUENT, label: "按常听" },
];

export function normalizeSubsSort(raw) {
  return raw === SUB_SORT_NAME || raw === SUB_SORT_ADDED || raw === SUB_SORT_FREQUENT
    ? raw
    : SUB_SORT_CUSTOM;
}

const collator =
  typeof Intl !== "undefined" && typeof Intl.Collator === "function"
    ? new Intl.Collator("zh-Hans-CN", { numeric: true, sensitivity: "base" })
    : null;

function compareName(a, b) {
  const left = a ? String(a.customTitle || a.title || a.url || "") : "";
  const right = b ? String(b.customTitle || b.title || b.url || "") : "";
  if (collator) return collator.compare(left, right);
  return left.localeCompare(right);
}

/** Starts in the last 30 days, as delivered on each subscription row. */
function recentStartCount(sub) {
  const n = Number(sub && sub.recentStartCount);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function createdAt(sub) {
  const n = Number(sub && sub.createdAt);
  return Number.isFinite(n) ? n : 0;
}

/**
 * @param {any[]} list subscriptions in custom/saved order
 * @param {string} mode custom | name | added | frequent
 * @returns {any[]} a new array; never mutates the input
 */
export function sortSubscriptions(list, mode) {
  const items = Array.isArray(list) ? list.slice() : [];
  const sort = normalizeSubsSort(mode);
  if (sort === SUB_SORT_NAME) {
    return items.sort((a, b) => compareName(a, b) || createdAt(a) - createdAt(b));
  }
  if (sort === SUB_SORT_ADDED) {
    return items.sort((a, b) => createdAt(b) - createdAt(a) || compareName(a, b));
  }
  if (sort === SUB_SORT_FREQUENT) {
    // More recent starts first; equal counts keep the saved custom order.
    return items
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          recentStartCount(b.item) - recentStartCount(a.item) || a.index - b.index
      )
      .map((entry) => entry.item);
  }
  return items;
}

/**
 * Fill the original slots of the dragged ids with a new group order. Other
 * groups/rows keep their absolute positions.
 * @param {string[]} allIds full custom order
 * @param {string[]} groupIds ids of the visible group, new relative order
 */
export function applyGroupOrder(allIds, groupIds) {
  const all = (Array.isArray(allIds) ? allIds : []).map(String);
  const wanted = (Array.isArray(groupIds) ? groupIds : []).map(String);
  const wantedSet = new Set(wanted);
  const slots = [];
  for (let i = 0; i < all.length; i++) if (wantedSet.has(all[i])) slots.push(i);
  const ordered = wanted.filter((id) => all.includes(id));
  for (const id of all) if (wantedSet.has(id) && !ordered.includes(id)) ordered.push(id);
  const next = all.slice();
  slots.forEach((slot, i) => {
    if (ordered[i] != null) next[slot] = ordered[i];
  });
  return next;
}
