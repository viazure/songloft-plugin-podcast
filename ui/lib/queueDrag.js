/**
 * Waitlist reorder helpers. These only plan the persisted「播客」list order
 * the user maintains by dragging; they never rebuild the host's now-playing
 * queue and never pin a row to the front for playback.
 */

export const FRONT_MOVED_TO_FIRST = "已排到第一位";

/**
 * @param {number[]} ids
 * @param {number} fromId
 * @param {number} toId
 * @param {{ placeAfter?: boolean }|null} [opts]
 *   When `placeAfter` is true, insert after `toId` (needed to land on the
 *   true end of the list; drop-on-row alone can only insert before a target).
 * @returns {{ next: number[]|null, blocked: boolean }}
 */
export function planReorderResult(ids, fromId, toId, opts = null) {
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite);
  const from = Number(fromId);
  const to = Number(toId);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) {
    return { next: null, blocked: false };
  }
  const fromIndex = list.indexOf(from);
  if (fromIndex < 0 || list.indexOf(to) < 0) {
    return { next: null, blocked: false };
  }
  const placeAfter = !!(opts && opts.placeAfter);
  const next = list.slice();
  const [moved] = next.splice(fromIndex, 1);
  let insertAt = next.indexOf(to);
  if (insertAt < 0) return { next: null, blocked: false };
  if (placeAfter) insertAt += 1;
  next.splice(insertAt, 0, moved);
  if (next.length === list.length && next.every((id, i) => id === list[i])) {
    return { next: null, blocked: false };
  }
  return { next, blocked: false };
}

export function planReorder(ids, fromId, toId, opts = null) {
  return planReorderResult(ids, fromId, toId, opts).next;
}

/** Drop on the lower half of a row → insert after that row. */
export function placeAfterFromClientY(rowTop, rowBottom, clientY) {
  const top = Number(rowTop);
  const bottom = Number(rowBottom);
  const y = Number(clientY);
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || !Number.isFinite(y)) return false;
  if (!(bottom > top)) return false;
  return y > top + (bottom - top) / 2;
}

/**
 * Row id under `clientY`, or the nearest row if the pointer is outside the list.
 * @param {{ id: number, top: number, bottom: number }[]} rows
 * @param {number} clientY
 * @returns {number|null}
 */
export function dropTargetIdAtY(rows, clientY) {
  if (!Array.isArray(rows) || !rows.length || !Number.isFinite(clientY)) return null;
  for (const row of rows) {
    const top = Number(row && row.top);
    const bottom = Number(row && row.bottom);
    const id = Number(row && row.id);
    if (!Number.isFinite(id) || !Number.isFinite(top) || !Number.isFinite(bottom)) continue;
    if (clientY >= top && clientY <= bottom) return id;
  }
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (clientY < Number(first.top)) return Number(first.id);
  return Number(last.id);
}

/** Desktop mouse keeps HTML5 drag; touch / mobile sheet uses pointer events. */
export function useHtml5RowDrag({ pointerFine = false, mobile = false } = {}) {
  return !!pointerFine && !mobile;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

/**
 * Convert bounding boxes to slots whose stride includes list gap.
 * @param {{ id: number, top: number, bottom: number }[]} boxes
 */
export function rowSlotsFromBoxes(boxes) {
  const list = (Array.isArray(boxes) ? boxes : [])
    .map((b) => ({
      id: Number(b && b.id),
      top: Number(b && b.top),
      bottom: Number(b && b.bottom),
    }))
    .filter((b) => Number.isFinite(b.id) && Number.isFinite(b.top) && Number.isFinite(b.bottom));
  return list.map((b, i) => {
    const height = b.bottom - b.top;
    const stride =
      i < list.length - 1
        ? list[i + 1].top - b.top
        : i > 0
          ? b.top - list[i - 1].top
          : height;
    return { ...b, height, slot: stride > 0 ? stride : height };
  });
}

/** Client-space adjustment when the list scrolls during a drag. */
export function scrollAdjustedSlots(slots, scrollDelta) {
  const delta = Number(scrollDelta) || 0;
  return (Array.isArray(slots) ? slots : []).map((s) => ({
    ...s,
    top: s.top - delta,
    bottom: s.bottom - delta,
  }));
}

export function followTranslate(startX, startY, x, y, { maxX = 56, scrollDelta = 0 } = {}) {
  return {
    x: clamp((Number(x) || 0) - (Number(startX) || 0), -maxX, maxX),
    y: (Number(y) || 0) - (Number(startY) || 0) + (Number(scrollDelta) || 0),
  };
}

export function targetIndexForCenter(slots, fromId, centerY) {
  const list = Array.isArray(slots) ? slots : [];
  const fromIndex = list.findIndex((s) => s.id === Number(fromId));
  if (fromIndex < 0 || !Number.isFinite(centerY)) return Math.max(0, fromIndex);
  let insert = 0;
  for (const s of list) {
    if (s.id === Number(fromId)) continue;
    if (centerY > s.top + s.height / 2) insert += 1;
  }
  return insert;
}

export function planReorderToIndex(ids, fromId, toIndex) {
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite);
  const from = Number(fromId);
  const fromIndex = list.indexOf(from);
  if (fromIndex < 0) return null;
  const dest = clamp(Math.round(Number(toIndex)), 0, Math.max(0, list.length - 1));
  if (dest === fromIndex) return null;
  const next = list.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(dest, 0, moved);
  if (next.every((id, i) => id === list[i])) return null;
  return next;
}

export function shiftMapForMove(slots, fromId, toIndex) {
  const list = Array.isArray(slots) ? slots : [];
  const fromIndex = list.findIndex((s) => s.id === Number(fromId));
  if (fromIndex < 0) return [];
  const dest = clamp(Math.round(Number(toIndex)), 0, Math.max(0, list.length - 1));
  const lifted = list[fromIndex].slot;
  return list.map((s, i) => {
    if (i === fromIndex) return { id: s.id, y: 0, isDragged: true };
    let y = 0;
    if (fromIndex < dest && i > fromIndex && i <= dest) y = -lifted;
    else if (dest < fromIndex && i >= dest && i < fromIndex) y = lifted;
    return { id: s.id, y, isDragged: false };
  });
}

export function settleTranslate(slots, fromId, toIndex) {
  const list = Array.isArray(slots) ? slots : [];
  const fromIndex = list.findIndex((s) => s.id === Number(fromId));
  if (fromIndex < 0 || !list.length) return { x: 0, y: 0 };
  const dest = clamp(Math.round(Number(toIndex)), 0, list.length - 1);
  const originTop = list[fromIndex].top;
  const ids = list.map((s) => s.id);
  const order = planReorderToIndex(ids, fromId, dest) || ids;
  let top = list[0].top;
  for (const id of order) {
    if (id === Number(fromId)) break;
    const row = list.find((s) => s.id === id);
    top += row ? row.slot : 0;
  }
  return { x: 0, y: top - originTop };
}

export function planPointerMotion({
  slots,
  fromId,
  startX,
  startY,
  x,
  y,
  maxX = 56,
  scrollDelta = 0,
} = {}) {
  const follow = followTranslate(startX, startY, x, y, { maxX, scrollDelta });
  const from = (Array.isArray(slots) ? slots : []).find((s) => s.id === Number(fromId));
  const centerY = from ? from.top + from.height / 2 + follow.y : Number(y) || 0;
  const toIndex = targetIndexForCenter(slots, fromId, centerY);
  const shifts = shiftMapForMove(slots, fromId, toIndex);
  const settle = settleTranslate(slots, fromId, toIndex);
  const nextIds = planReorderToIndex(
    (Array.isArray(slots) ? slots : []).map((s) => s.id),
    fromId,
    toIndex
  );
  return { fromId: Number(fromId), follow, toIndex, shifts, settle, nextIds };
}

/**
 * Programmatic list scroll when the pointer sits on a viewport edge.
 * Returns the applied scrollTop delta, or 0 at bounds / away from edges.
 */
export function autoScrollDelta({
  pointerY,
  viewTop,
  viewBottom,
  scrollTop,
  scrollHeight,
  clientHeight,
  edge = 40,
  step = 14,
} = {}) {
  const maxScroll = Math.max(0, (Number(scrollHeight) || 0) - (Number(clientHeight) || 0));
  const top = Number(scrollTop) || 0;
  if (maxScroll <= 0 || !Number.isFinite(pointerY)) return 0;
  const edgeSize = Math.max(1, Number(edge) || 40);
  const maxStep = Math.max(1, Number(step) || 14);
  let delta = 0;
  if (pointerY < viewTop + edgeSize) {
    const t = (viewTop + edgeSize - pointerY) / edgeSize;
    delta = -Math.ceil(maxStep * clamp(t, 0.25, 1));
  } else if (pointerY > viewBottom - edgeSize) {
    const t = (pointerY - (viewBottom - edgeSize)) / edgeSize;
    delta = Math.ceil(maxStep * clamp(t, 0.25, 1));
  }
  if (!delta) return 0;
  const next = clamp(top + delta, 0, maxScroll);
  return next - top;
}

export function settleDurationMs(reducedMotion) {
  return reducedMotion ? 0 : 180;
}

/**
 * Pointer-driven row drag for touch (and any case where HTML5 DnD never fires drop).
 * `commit` receives the next id list, or is skipped when the order is unchanged.
 * @param {{
 *   getRows?: () => { id: number, top: number, bottom: number }[],
 *   getScrollTop?: () => number,
 *   commit?: (nextIds: number[]) => (void|Promise<void>),
 *   onDragStart?: (fromId: number) => void,
 *   onDragMove?: (motion: ReturnType<typeof planPointerMotion>) => void,
 *   onSettle?: (motion: ReturnType<typeof planPointerMotion>) => (void|Promise<void>),
 *   onDragEnd?: (info?: { keepPaint?: boolean }) => void,
 *   threshold?: number,
 *   maxX?: number,
 * }} [opts]
 */
export function createQueuePointerDrag(opts = {}) {
  const threshold = Number.isFinite(Number(opts.threshold)) ? Number(opts.threshold) : 8;
  let session = null;
  let restSlots = null;
  let restScrollTop = 0;

  function scrollTopNow() {
    return typeof opts.getScrollTop === "function" ? Number(opts.getScrollTop()) || 0 : 0;
  }

  function currentSlots() {
    if (restSlots) return scrollAdjustedSlots(restSlots, scrollTopNow() - restScrollTop);
    return rowSlotsFromBoxes(typeof opts.getRows === "function" ? opts.getRows() || [] : []);
  }

  function motionAt(x, y) {
    if (!session) return null;
    return planPointerMotion({
      slots: currentSlots(),
      fromId: session.fromId,
      startX: session.startX,
      startY: session.startY,
      x,
      y,
      maxX: opts.maxX,
      scrollDelta: scrollTopNow() - restScrollTop,
    });
  }

  function clear(info) {
    const had = session;
    session = null;
    restSlots = null;
    restScrollTop = 0;
    if (had && had.started && typeof opts.onDragEnd === "function") opts.onDragEnd(info || {});
  }

  return {
    isActive() {
      return !!(session && (session.started || session.settling));
    },
    onPointerDown(ev, fromId) {
      const id = Number(fromId);
      if (!Number.isFinite(id) || !ev) return;
      session = {
        fromId: id,
        pointerId: ev.pointerId,
        startX: ev.clientX ?? 0,
        startY: ev.clientY ?? 0,
        lastX: ev.clientX ?? 0,
        lastY: ev.clientY ?? 0,
        started: false,
        settling: false,
      };
    },
    onPointerMove(ev) {
      if (!session || (ev && ev.pointerId != null && ev.pointerId !== session.pointerId)) return;
      const x = ev && ev.clientX != null ? ev.clientX : session.lastX;
      const y = ev && ev.clientY != null ? ev.clientY : session.lastY;
      session.lastX = x;
      session.lastY = y;
      if (!session.started) {
        if (Math.hypot(x - session.startX, y - session.startY) < threshold) return;
        session.started = true;
        restSlots = currentSlots();
        restScrollTop = scrollTopNow();
        if (typeof opts.onDragStart === "function") opts.onDragStart(session.fromId);
      }
      if (session.settling) return;
      const motion = motionAt(x, y);
      if (motion && typeof opts.onDragMove === "function") opts.onDragMove(motion);
    },
    async onPointerUp(ev) {
      if (!session || (ev && ev.pointerId != null && ev.pointerId !== session.pointerId)) return;
      const x = ev && ev.clientX != null ? ev.clientX : session.lastX;
      const y = ev && ev.clientY != null ? ev.clientY : session.lastY;
      if (!session.started) {
        clear();
        return;
      }
      session.settling = true;
      const mine = session;
      const motion = motionAt(x, y);
      if (typeof opts.onSettle === "function") await opts.onSettle(motion);
      if (session !== mine) return;
      const nextIds = motion && motion.nextIds;
      clear({ keepPaint: !!nextIds });
      if (nextIds && typeof opts.commit === "function") await opts.commit(nextIds);
    },
    cancel() {
      clear();
    },
  };
}