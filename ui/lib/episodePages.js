/**
 * Client helpers for the channel episode list: paging and history-index copy.
 * Does not talk to the host or mutate waitlist / progress / favorites.
 */

export const EPISODE_PAGE_SIZE = 20;

/** Single rendered/request page ceiling. Decoupled from the history safety cap. */
export const MAX_EPISODE_PAGE = 100;

export const DEFAULT_HISTORY_INDEX_LIMIT = 2000;

/** Toast when a channel refresh finds no newer episodes. */
export const REFRESH_UP_TO_DATE_TOAST = "已是最新";

export function pageEpisodes(episodes, offset = 0, limit = EPISODE_PAGE_SIZE) {
  const list = Array.isArray(episodes) ? episodes : [];
  const off = Math.max(0, Math.floor(Number(offset) || 0));
  const hasLimit = limit != null && limit !== "" && Number.isFinite(Number(limit));
  const remaining = Math.max(0, list.length - off);
  const lim = hasLimit
    ? Math.max(1, Math.min(MAX_EPISODE_PAGE, Math.floor(Number(limit) || EPISODE_PAGE_SIZE)))
    : remaining;
  const items = list.slice(off, off + lim);
  return {
    items,
    offset: off,
    limit: hasLimit ? lim : items.length,
    total: list.length,
    hasMore: off + items.length < list.length,
    nextOffset: off + items.length,
    shown: Math.min(off + items.length, list.length),
  };
}

/** Keep already-rendered rows when the full list is replaced after an index/refresh. */
export function preservedRenderCount({ previousShown, previousSubId, nextSubId, nextTotal } = {}) {
  if (previousSubId && nextSubId && String(previousSubId) !== String(nextSubId)) return 0;
  const shown = Math.max(0, Math.floor(Number(previousShown) || 0));
  const total = Math.max(0, Math.floor(Number(nextTotal) || 0));
  if (!shown) return 0;
  return Math.min(shown, total);
}

/** Episodes per segment in the channel「批量加入」sheet. */
export const BATCH_ADD_CHUNK = 100;

/**
 * Segments for「批量加入」. Episode numbers: 1 = oldest, `total` = newest.
 * Blocks align to hundreds (1..100, 101..200, ...).
 * - desc (newest first): newest block first; `offset` counts from the newest end.
 * - asc (oldest first): oldest block first; `offset` counts from the oldest end.
 * When the segment count is odd, the partial block spans the full row:
 * the first segment in desc, the last segment in asc.
 */
export function buildBatchRanges(total, order = "desc", chunkSize = BATCH_ADD_CHUNK) {
  const n = Math.max(0, Math.floor(Number(total) || 0));
  const size = Math.max(1, Math.floor(Number(chunkSize) || BATCH_ADD_CHUNK));
  if (!n) return [];
  const asc = [];
  for (let start = 1; start <= n; start += size) {
    const end = Math.min(n, start + size - 1);
    asc.push({
      label: start === end ? `${start}` : `${start} - ${end}`,
      from: start,
      to: end,
      offset: start - 1,
      limit: end - start + 1,
      count: end - start + 1,
      fullWidth: false,
    });
  }
  const odd = asc.length % 2 === 1;
  if (order === "asc") {
    if (odd) asc[asc.length - 1].fullWidth = true;
    return asc;
  }
  const desc = asc
    .slice()
    .reverse()
    .map((r) => ({
      label: r.from === r.to ? `${r.to}` : `${r.to} - ${r.from}`,
      from: r.to,
      to: r.from,
      offset: n - r.to,
      limit: r.count,
      count: r.count,
      fullWidth: false,
    }));
  if (odd) desc[0].fullWidth = true;
  return desc;
}

function episodeLabel(ep) {
  if (!ep) return "";
  const t = typeof ep.title === "string" ? ep.title.trim() : "";
  return t || (typeof ep.pubDate === "string" ? ep.pubDate : "") || "";
}

export function retainedRangeCopy(range) {
  if (!range || !range.newest || !range.oldest) return "";
  const a = episodeLabel(range.newest);
  const b = episodeLabel(range.oldest);
  if (!a && !b) return "";
  if (a === b) return `（已保留《${a}》）`;
  return `（已保留从《${a}》到《${b}》）`;
}

/**
 * Cap notice shown between the channel actions and the episode list.
 * Only a channel that reached the local cap gets text; everything else stays blank.
 * It depends on the capped flag alone, not on any earlier manual index run.
 */
export function historyIndexCopy(info = {}) {
  const indexed = Number(info.indexedCount) || 0;
  const feed = Number(info.feedAvailableCount) || 0;
  const cap = Number(info.cap) || DEFAULT_HISTORY_INDEX_LIMIT;
  if (info.capped) {
    if (info.earliestKept === true || info.earliestConfirmed === true) {
      return {
        tone: "ok",
        text: `源中共 ${feed} 集，本地安全上限 ${cap}，已保留最近 ${Math.max(0, cap - 1)} 集和最早一集，中间未收录`,
      };
    }
    return {
      tone: "ok",
      text: `源中共 ${feed} 集，本地安全上限 ${cap}，未能确认第一期，已保留最近 ${indexed} 集${retainedRangeCopy(info.retainedRange)}`,
    };
  }
  return { tone: "muted", text: "" };
}
