/**
 * 「更新日期」按日期分组批量加入「播客」列表。
 * Pure helpers stay free of DOM side-effects where possible so vitest can cover them.
 */

import { escapeHtml } from "./dom.js";
import { episodeKey } from "./queueMembership.js";

/**
 * Resolve episode objects for rows currently rendered inside a `.date-group`.
 * Prefers feedUrl+guid match against `items`; falls back to data-idx.
 */
export function episodesFromDateGroup(groupEl, items) {
  const list = Array.isArray(items) ? items : [];
  if (!groupEl || typeof groupEl.querySelectorAll !== "function") return [];
  const rows = Array.from(groupEl.querySelectorAll("[data-row]"));
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const feed = row.getAttribute("data-feed") || "";
    const guid = row.getAttribute("data-guid") || "";
    let ep = null;
    if (feed || guid) {
      const key = episodeKey(feed, guid);
      ep = list.find((item) => item && episodeKey(item.feedUrl, item.guid) === key) || null;
    }
    if (!ep) {
      const idx = Number(row.getAttribute("data-idx"));
      if (Number.isFinite(idx) && idx >= 0 && idx < list.length) ep = list[idx];
    }
    if (!ep) continue;
    const key = episodeKey(ep.feedUrl, ep.guid) || `${ep.title || ""}\t${out.length}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ep);
  }
  return out;
}

/** Checklist markup for the batch-add modal. Default: all checked. */
export function dateGroupBatchBodyHtml(episodes, opts = {}) {
  const list = Array.isArray(episodes) ? episodes : [];
  const inQueue = typeof opts.isInQueue === "function" ? opts.isInQueue : () => false;
  if (!list.length) {
    return `<p class="muted date-batch__empty">这一天还没有可加入的节目</p>`;
  }
  const items = list
    .map((ep, i) => {
      const title = escapeHtml((ep && ep.title) || "未命名");
      const show = escapeHtml((ep && (ep.showTitle || ep.channelTitle)) || "");
      const already = inQueue(ep);
      const meta = already
        ? `<span class="muted date-batch__meta">已在「播客」列表</span>`
        : show
          ? `<span class="muted date-batch__meta">${show}</span>`
          : "";
      return (
        `<label class="date-batch__row${already ? " is-in-queue" : ""}">` +
        `<input type="checkbox" class="date-batch__check" data-batch-idx="${i}" checked />` +
        `<span class="date-batch__text">` +
        `<span class="date-batch__title">${title}</span>` +
        meta +
        `</span>` +
        `</label>`
      );
    })
    .join("");
  return (
    `<div class="date-batch">` +
    `<div class="date-batch__toolbar">` +
    `<button type="button" class="btn btn--ghost btn--sm" data-batch-select="all">全选</button>` +
    `<button type="button" class="btn btn--ghost btn--sm" data-batch-select="none">全不选</button>` +
    `</div>` +
    `<div class="date-batch__list" role="group" aria-label="选择要加入的节目">${items}</div>` +
    `</div>`
  );
}

/** Indices of checked checkboxes under root. */
export function checkedBatchIndices(root) {
  if (!root || typeof root.querySelectorAll !== "function") return [];
  return Array.from(root.querySelectorAll(".date-batch__check:checked"))
    .map((el) => Number(el.getAttribute("data-batch-idx")))
    .filter((n) => Number.isFinite(n) && n >= 0);
}

export function pickEpisodesByIndices(episodes, indices) {
  const list = Array.isArray(episodes) ? episodes : [];
  const out = [];
  const seen = new Set();
  for (const i of indices || []) {
    const ep = list[i];
    if (!ep) continue;
    const key = episodeKey(ep.feedUrl, ep.guid) || String(i);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ep);
  }
  return out;
}

export function summarizeBatchQueueResults(results) {
  const list = Array.isArray(results) ? results : [];
  let added = 0;
  let already = 0;
  let failed = 0;
  let pending = 0;
  for (const r of list) {
    if (!r) {
      failed += 1;
      continue;
    }
    if (r.pending) pending += 1;
    else if (r.added) added += 1;
    else if (r.already || r.ok) already += 1;
    else failed += 1;
  }
  return { added, already, failed, pending, total: list.length };
}

export function formatBatchQueueToast(summary) {
  const s = summary || { added: 0, already: 0, failed: 0, pending: 0, total: 0 };
  if (!s.total) return { message: "没有选中节目", kind: "warn" };
  const bits = [];
  if (s.added) bits.push(`已追加 ${s.added} 集到「播客」列表末尾`);
  if (s.already) bits.push(`${s.already} 集已在列表里`);
  if (s.pending) bits.push(`${s.pending} 集正在加入`);
  if (s.failed) bits.push(`${s.failed} 集失败`);
  if (!bits.length) return { message: "没有可加入的节目", kind: "warn" };
  const kind = s.failed && !s.added ? "err" : s.added ? "ok" : "muted";
  return { message: bits.join("；"), kind };
}

/** Wire toolbar select-all / select-none inside a batch modal body. */
export function bindDateBatchToolbar(root) {
  if (!root || root.dataset.batchBound === "1") return;
  root.dataset.batchBound = "1";
  root.addEventListener("click", (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest("[data-batch-select]") : null;
    if (!btn || !root.contains(btn)) return;
    ev.preventDefault();
    const mode = btn.getAttribute("data-batch-select");
    const checks = root.querySelectorAll(".date-batch__check");
    checks.forEach((el) => {
      el.checked = mode === "all";
    });
  });
}
