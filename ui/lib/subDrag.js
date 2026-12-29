/**
 * Testable subscription card drag wiring for custom order.
 *
 * `ui/views/subs.js` keeps the optimistic store update / reorder request; this
 * module only owns pointer capture, live row reordering and the cancel-vs-drop
 * decision so the pointercancel path can be driven by a real fake DOM in tests.
 */

const CARD_SELECTOR = "[data-sub-card]";

function cardsIn(box) {
  return Array.from(box.querySelectorAll(CARD_SELECTOR));
}

function orderOf(box) {
  return cardsIn(box)
    .map((card) => card.getAttribute("data-sub-id"))
    .filter(Boolean);
}

/**
 * Bind one drag handle.
 *
 * @param {object} opts
 * @param {any} opts.handle       pointerdown target (drag handle)
 * @param {any} opts.card         card element that moves
 * @param {any} opts.box          container owning all cards
 * @param {() => string[]} opts.startOrder snapshot supplier (called on pointerdown)
 * @param {(result: { startOrder: string[] }) => void} [opts.onStart]
 * @param {(result: { nextOrder: string[], moved: boolean, startOrder: string[] }) => void} [opts.onDrop]
 * @param {(result: { moved: boolean, startOrder: string[] }) => void} [opts.onCancel]
 * @param {any} [opts.doc]        document override (tests); defaults to card.ownerDocument
 */
export function bindSubDragHandle(opts) {
  const handle = opts && opts.handle;
  const card = opts && opts.card;
  const box = opts && opts.box;
  if (!handle || !card || !box || typeof handle.addEventListener !== "function") {
    return () => {};
  }
  const doc =
    (opts && opts.doc) ||
    card.ownerDocument ||
    (typeof document !== "undefined" ? document : null);
  if (!doc || typeof doc.addEventListener !== "function") return () => {};

  const onPointerDown = (ev) => {
    if (ev && ev.button != null && ev.button !== 0) return;
    if (ev && typeof ev.preventDefault === "function") ev.preventDefault();
    if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();

    const startOrder =
      typeof opts.startOrder === "function"
        ? (opts.startOrder() || []).slice()
        : Array.isArray(opts.startOrder)
          ? opts.startOrder.slice()
          : orderOf(box);
    let moved = false;

    if (typeof opts.onStart === "function") opts.onStart({ startOrder: startOrder.slice() });
    card.classList.add("dragging");
    try {
      if (typeof handle.setPointerCapture === "function") {
        handle.setPointerCapture(ev && ev.pointerId);
      }
    } catch (_) {
      /* pointer capture is best-effort */
    }

    const onMove = (moveEv) => {
      const under =
        typeof doc.elementFromPoint === "function"
          ? doc.elementFromPoint(moveEv.clientX, moveEv.clientY)
          : null;
      const target =
        under && typeof under.closest === "function" ? under.closest(CARD_SELECTOR) : null;
      if (!target || target === card || typeof box.contains !== "function" || !box.contains(target)) {
        return;
      }
      const rect = target.getBoundingClientRect();
      const after = moveEv.clientY > rect.top + rect.height / 2;
      if (after && typeof target.after === "function") target.after(card);
      else if (!after && typeof target.before === "function") target.before(card);
      else return;
      moved = true;
    };

    const cleanup = () => {
      doc.removeEventListener("pointermove", onMove);
      doc.removeEventListener("pointerup", onPointerUp);
      doc.removeEventListener("pointercancel", onPointerCancel);
    };

    const restoreStartOrder = () => {
      const byId = new Map(
        cardsIn(box).map((el) => [el.getAttribute("data-sub-id"), el])
      );
      for (const id of startOrder) {
        const el = byId.get(id);
        if (el && typeof box.appendChild === "function") box.appendChild(el);
      }
    };

    // pointercancel (host gesture / lost capture) is not a drop: put the rows
    // back where they started and never call onDrop (no save / failure toast).
    const onPointerCancel = () => {
      cleanup();
      card.classList.remove("dragging");
      restoreStartOrder();
      if (typeof opts.onCancel === "function") {
        opts.onCancel({ moved, startOrder: startOrder.slice() });
      }
    };

    const onPointerUp = () => {
      cleanup();
      card.classList.remove("dragging");
      if (typeof opts.onDrop === "function") {
        opts.onDrop({
          nextOrder: orderOf(box),
          moved,
          startOrder: startOrder.slice(),
        });
      }
    };

    doc.addEventListener("pointermove", onMove);
    doc.addEventListener("pointerup", onPointerUp);
    doc.addEventListener("pointercancel", onPointerCancel);
  };

  handle.addEventListener("pointerdown", onPointerDown);
  return () => {
    if (typeof handle.removeEventListener === "function") {
      handle.removeEventListener("pointerdown", onPointerDown);
    }
  };
}
