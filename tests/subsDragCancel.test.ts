import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { bindSubDragHandle } from "../ui/lib/subDrag.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), "utf8");
const subs = read("ui/views/subs.js");

function between(source: string, start: string, end: string): string {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  expect(a, `missing ${start}`).toBeGreaterThanOrEqual(0);
  expect(b, `missing ${end}`).toBeGreaterThan(a);
  return source.slice(a, b);
}

class FakeClassList {
  private set = new Set<string>();
  add(name: string) {
    this.set.add(name);
  }
  remove(name: string) {
    this.set.delete(name);
  }
  contains(name: string) {
    return this.set.has(name);
  }
}

class FakeElement {
  attrs: Record<string, string> = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  classList = new FakeClassList();
  listeners = new Map<string, Set<(ev: any) => void>>();
  top = 0;
  height = 100;

  constructor(public cardId: string | null, public doc: FakeDocument | null) {}

  getAttribute(name: string) {
    if (name === "data-sub-id") return this.cardId;
    return this.attrs[name] ?? null;
  }

  setAttribute(name: string, value: string) {
    this.attrs[name] = value;
  }

  closest(selector: string) {
    return selector === "[data-sub-card]" && this.cardId != null ? this : null;
  }

  appendChild(node: FakeElement) {
    if (node.parent) node.parent.children = node.parent.children.filter((c) => c !== node);
    node.parent = this;
    this.children.push(node);
    return node;
  }

  after(node: FakeElement) {
    if (!this.parent) return;
    const parent = this.parent;
    parent.children = parent.children.filter((c) => c !== node);
    const at = parent.children.indexOf(this);
    parent.children.splice(at + 1, 0, node);
    node.parent = parent;
  }

  before(node: FakeElement) {
    if (!this.parent) return;
    const parent = this.parent;
    parent.children = parent.children.filter((c) => c !== node);
    const at = parent.children.indexOf(this);
    parent.children.splice(at, 0, node);
    node.parent = parent;
  }

  querySelectorAll(selector: string) {
    if (selector !== "[data-sub-card]") return [];
    return this.children.filter((c) => c.cardId != null);
  }

  contains(node: FakeElement | null) {
    let cur: FakeElement | null = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parent;
    }
    return false;
  }

  getBoundingClientRect() {
    return { top: this.top, height: this.height, bottom: this.top + this.height };
  }

  addEventListener(type: string, fn: (ev: any) => void) {
    const set = this.listeners.get(type) || new Set();
    set.add(fn);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, fn: (ev: any) => void) {
    this.listeners.get(type)?.delete(fn);
  }

  dispatch(type: string, ev: any) {
    for (const fn of Array.from(this.listeners.get(type) || [])) fn(ev);
  }

  setPointerCapture() {
    /* no-op */
  }
}

class FakeDocument {
  listeners = new Map<string, Set<(ev: any) => void>>();
  under: FakeElement | null = null;

  elementFromPoint() {
    return this.under;
  }

  addEventListener(type: string, fn: (ev: any) => void) {
    const set = this.listeners.get(type) || new Set();
    set.add(fn);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, fn: (ev: any) => void) {
    this.listeners.get(type)?.delete(fn);
  }

  dispatch(type: string, ev: any) {
    for (const fn of Array.from(this.listeners.get(type) || [])) fn(ev);
  }
}

function setupDrag() {
  const doc = new FakeDocument();
  const box = new FakeElement(null, doc);
  const a = new FakeElement("a", doc);
  const b = new FakeElement("b", doc);
  const c = new FakeElement("c", doc);
  a.top = 0;
  b.top = 100;
  c.top = 200;
  box.appendChild(a);
  box.appendChild(b);
  box.appendChild(c);
  const handle = new FakeElement(null, doc);
  a.appendChild(handle);

  const onDrop = vi.fn();
  const onCancel = vi.fn();
  const onStart = vi.fn();
  bindSubDragHandle({
    handle,
    card: a,
    box,
    doc,
    startOrder: () => ["a", "b", "c"],
    onStart,
    onDrop,
    onCancel,
  });

  const order = () => box.querySelectorAll("[data-sub-card]").map((el) => el.cardId);

  const pointerDown = () =>
    handle.dispatch("pointerdown", {
      button: 0,
      pointerId: 1,
      clientY: 10,
      preventDefault() {},
      stopPropagation() {},
    });
  const dragBelowB = () => {
    doc.under = b;
    // Below b's midpoint (top 100 + half of 100) → insert a after b.
    doc.dispatch("pointermove", { clientX: 10, clientY: 170 });
  };

  return { doc, box, a, b, c, handle, onDrop, onCancel, onStart, order, pointerDown, dragBelowB };
}

describe("subscription drag pointercancel", () => {
  it("really restores the pre-drag order and never calls the save/drop path", () => {
    const d = setupDrag();
    expect(d.order()).toEqual(["a", "b", "c"]);

    d.pointerDown();
    expect(d.onStart).toHaveBeenCalledTimes(1);
    expect(d.a.classList.contains("dragging")).toBe(true);
    d.dragBelowB();
    expect(d.order()).toEqual(["b", "a", "c"]);

    d.doc.dispatch("pointercancel", {});

    // Restored exactly, no optimistic patch / reorder request (both live in
    // onDrop), no failure notification.
    expect(d.order()).toEqual(["a", "b", "c"]);
    expect(d.onDrop).not.toHaveBeenCalled();
    expect(d.onCancel).toHaveBeenCalledTimes(1);
    expect(d.onCancel.mock.calls[0][0]).toMatchObject({ moved: true });
    expect(d.a.classList.contains("dragging")).toBe(false);
  });

  it("calls the drop path with the new order on pointerup", () => {
    const d = setupDrag();
    d.pointerDown();
    d.dragBelowB();
    d.doc.dispatch("pointerup", {});

    expect(d.onCancel).not.toHaveBeenCalled();
    expect(d.onDrop).toHaveBeenCalledTimes(1);
    expect(d.onDrop.mock.calls[0][0]).toMatchObject({
      moved: true,
      nextOrder: ["b", "a", "c"],
      startOrder: ["a", "b", "c"],
    });
    expect(d.order()).toEqual(["b", "a", "c"]);
  });

  it("keeps the subs cancel callback free of save/failure notifications", () => {
    const drag = between(subs, "function bindSubDrag", "function syncSubClear");
    const cancelBlock = between(drag, "onCancel: ({ moved })", "onDrop:");
    expect(cancelBlock).not.toContain("reorderSubscriptions");
    expect(cancelBlock).not.toContain("notify(");
    expect(drag).toContain("bindSubDragHandle({");
  });
});

describe("subscription reorder keeps frequent and recent start counts", () => {
  it("reuses the in-memory frequent flag when a returned row omits it", () => {
    const reorderBlock = between(
      subs,
      "const r = await api.reorderSubscriptions(nextOrder)",
      "patch({ subs: merged });"
    );
    expect(reorderBlock).toContain('for (const key of ["frequent", "recentStartCount"])');
    expect(reorderBlock).toContain("hasOwnProperty.call(kept, key)");
    expect(reorderBlock).toContain("kept = { ...kept, [key]: previous[key] };");
  });
});
