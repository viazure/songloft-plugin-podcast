import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Minimal document/dialog stand-in. The project intentionally has no jsdom, so
 * this only implements what ui/lib/modal.js touches: one <dialog>, its named
 * child slots, classList/style/dataset, showModal/close and enough of
 * innerHTML/querySelector to prove which body is currently mounted.
 */
class FakeNode {
  tagName: string;
  id = "";
  className = "";
  textContent = "";
  parentElement: FakeNode | null = null;
  isConnected = false;
  open = false;
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  children: FakeNode[] = [];
  private attrs = new Map<string, string>();
  private html = "";
  readonly isDialog: boolean;

  constructor(tag: string, private registry: Map<string, FakeNode>, isDialog = false) {
    this.tagName = tag.toUpperCase();
    this.isDialog = isDialog;
  }

  get innerHTML(): string {
    return this.html;
  }

  set innerHTML(value: string) {
    this.html = String(value ?? "");
    if (this.isDialog) return;
    this.clearChildren();
    // Only ids matter here: the stats body keeps its #historyStats mount.
    for (const match of this.html.matchAll(/id="([^"]+)"/g)) {
      const child = new FakeNode("div", this.registry);
      child.id = match[1];
      this.appendChild(child);
    }
  }

  get firstElementChild(): FakeNode | null {
    return this.children[0] || null;
  }

  get nextElementSibling(): FakeNode | null {
    if (!this.parentElement) return null;
    const siblings = this.parentElement.children;
    const idx = siblings.indexOf(this);
    return idx >= 0 ? siblings[idx + 1] || null : null;
  }

  classList = {
    set: new Set<string>(),
    add: (...names: string[]) => names.forEach((n) => this.classList.set.add(n)),
    remove: (...names: string[]) => names.forEach((n) => this.classList.set.delete(n)),
    contains: (name: string) => this.classList.set.has(name),
    toggle: (name: string, on?: boolean) => {
      const next = on === undefined ? !this.classList.set.has(name) : on;
      if (next) this.classList.set.add(name);
      else this.classList.set.delete(name);
      return next;
    },
  };

  setAttribute(name: string, value: unknown) {
    this.attrs.set(name, String(value));
    if (name === "open") this.open = true;
  }

  getAttribute(name: string): string | null {
    return this.attrs.has(name) ? String(this.attrs.get(name)) : null;
  }

  hasAttribute(name: string) {
    return this.attrs.has(name);
  }

  removeAttribute(name: string) {
    this.attrs.delete(name);
    if (name === "open") this.open = false;
  }

  addEventListener() {}
  removeEventListener() {}

  appendChild(child: FakeNode) {
    child.parentElement = this;
    child.isConnected = this.isConnected;
    this.children.push(child);
    if (child.id) this.registry.set(child.id, child);
    return child;
  }

  insertBefore(child: FakeNode, before: FakeNode) {
    const idx = this.children.indexOf(before);
    if (idx < 0) return this.appendChild(child);
    child.parentElement = this;
    child.isConnected = this.isConnected;
    this.children.splice(idx, 0, child);
    if (child.id) this.registry.set(child.id, child);
    return child;
  }

  querySelector(selector: string): FakeNode | null {
    if (selector.startsWith("#")) return this.findById(selector.slice(1));
    if (selector.startsWith(".")) return this.findByClass(selector.slice(1));
    return null;
  }

  querySelectorAll() {
    return [];
  }

  showModal() {
    this.open = true;
    this.isConnected = true;
  }

  close() {
    this.open = false;
  }

  private clearChildren() {
    for (const child of this.children) {
      if (child.id) this.registry.delete(child.id);
      child.clearChildren();
    }
    this.children = [];
  }

  private findById(id: string): FakeNode | null {
    if (this.id === id) return this;
    for (const child of this.children) {
      const found = child.findById(id);
      if (found) return found;
    }
    return null;
  }

  private findByClass(name: string): FakeNode | null {
    if (this.classList.contains(name) || this.className.split(/\s+/).includes(name)) return this;
    for (const child of this.children) {
      const found = child.findByClass(name);
      if (found) return found;
    }
    return null;
  }
}

function installDom() {
  const registry = new Map<string, FakeNode>();
  const body = new FakeNode("body", registry);
  body.isConnected = true;

  const makeDialog = () => {
    const dialog = new FakeNode("dialog", registry, true);
    const panel = new FakeNode("div", registry);
    panel.className = "modal__panel";
    const head = new FakeNode("div", registry);
    head.className = "modal__head";
    const title = new FakeNode("div", registry);
    title.id = "appModalTitle";
    const close = new FakeNode("button", registry);
    close.id = "appModalClose";
    const bodyEl = new FakeNode("div", registry);
    bodyEl.id = "appModalBody";
    const foot = new FakeNode("div", registry);
    foot.id = "appModalFoot";
    head.appendChild(title);
    head.appendChild(close);
    panel.appendChild(head);
    panel.appendChild(bodyEl);
    panel.appendChild(foot);
    dialog.appendChild(panel);
    return dialog;
  };

  const doc = {
    body,
    createElement(tag: string) {
      return tag === "dialog" ? makeDialog() : new FakeNode(tag, registry);
    },
    getElementById(id: string) {
      return registry.get(id) || null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener() {},
  };
  (globalThis as any).document = doc;
  (globalThis as any).Node = FakeNode;
  return { doc, body, registry, dialog: () => registry.get("appModal") as FakeNode };
}

afterEach(() => {
  vi.resetModules();
  delete (globalThis as any).document;
  delete (globalThis as any).Node;
});

describe("openModal replaces a live dialog safely", () => {
  it("runs the replaced dialog's onClose once and settles its promise", async () => {
    const { doc } = installDom();
    const { openModal, closeModal } = await import("../ui/lib/modal.js");
    const firstClose = vi.fn();
    const secondClose = vi.fn();

    const first = openModal({
      title: "第一",
      body: doc.createElement("div"),
      onClose: firstClose,
    });
    expect(firstClose).not.toHaveBeenCalled();

    openModal({ title: "第二", body: doc.createElement("div"), onClose: secondClose });
    expect(firstClose).toHaveBeenCalledTimes(1);
    await expect(first).resolves.toBeUndefined();

    // The old cleanup must not run again when the replacement closes.
    closeModal();
    expect(firstClose).toHaveBeenCalledTimes(1);
    expect(secondClose).toHaveBeenCalledTimes(1);

    // A later normal open/close starts fresh; no stale callback is replayed.
    openModal({ title: "第三", body: doc.createElement("div"), onClose: secondClose });
    closeModal();
    expect(secondClose).toHaveBeenCalledTimes(2);
  });

  it("does not let a throwing old onClose block the replacement", async () => {
    const { doc, dialog } = installDom();
    const { openModal } = await import("../ui/lib/modal.js");
    openModal({
      title: "坏的",
      body: doc.createElement("div"),
      onClose: () => {
        throw new Error("old cleanup failed");
      },
    });

    expect(() =>
      openModal({ title: "仍然打开", body: doc.createElement("div") })
    ).not.toThrow();
    expect(dialog().open).toBe(true);
    expect(dialog().querySelector("#appModalTitle")?.innerHTML).toBe("仍然打开");
  });
});

describe("history stats dialog recovers after being replaced", () => {
  it("reopens when the stats dialog was replaced by another modal", async () => {
    const { doc, dialog } = installDom();
    const { openModal } = await import("../ui/lib/modal.js");
    const { openHistoryStats } = await import("../ui/views/history.js");

    openHistoryStats();
    expect(dialog().open).toBe(true);
    expect(dialog().querySelector("#appModalTitle")?.innerHTML).toBe("收听统计");
    expect(dialog().querySelector("#historyStats")).not.toBeNull();

    // Another dialog takes over the shared root; the stats body is gone.
    openModal({ title: "别的弹窗", body: doc.createElement("div") });
    expect(dialog().querySelector("#historyStats")).toBeNull();

    // The stats button must still be able to open stats again (no stuck flag).
    openHistoryStats();
    expect(dialog().querySelector("#appModalTitle")?.innerHTML).toBe("收听统计");
    expect(dialog().querySelector("#historyStats")).not.toBeNull();
  });
});
