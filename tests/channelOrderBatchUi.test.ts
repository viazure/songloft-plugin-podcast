import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Channel order toggle and「批量加入」sheet. Reuses the tiny DOM approach of
 * channelTailLoading.test.ts (no jsdom in this project), plus document-level
 * keydown listeners so Esc handling can be exercised.
 */

const { api, openModal, closeModal, toast } = vi.hoisted(() => ({
  api: {
    getEpisodes: vi.fn(),
    queueAddShow: vi.fn(),
    queue: vi.fn(async () => ({ ok: true, songs: [] })),
  },
  openModal: vi.fn(() => Promise.resolve(undefined)),
  closeModal: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("../ui/lib/api.js", () => ({ api }));
vi.mock("../ui/lib/toast.js", () => ({ toast, clearToast: vi.fn(), setToastMount: vi.fn() }));
vi.mock("../ui/lib/modal.js", () => ({
  openModal,
  closeModal,
  uiConfirm: vi.fn(async () => true),
  closePopovers: vi.fn(),
  togglePopover: vi.fn(),
}));
vi.mock("../ui/views/row-events.js", () => ({ bindRowInteractions: vi.fn() }));

const VOID = new Set(["img", "br", "hr", "input", "meta", "link", "source"]);

class El {
  tagName: string;
  childNodes: El[] = [];
  parentNode: El | null = null;
  attrs = new Map<string, string>();
  listeners = new Map<string, Function[]>();
  style: Record<string, string> = {};
  hidden = false;
  disabled = false;
  open = false;
  scrollTop = 0;
  focus() {
    focused = this;
  }
  get clientHeight() {
    return viewportHeight;
  }
  private ownText = "";
  dataset: Record<string, string>;

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
    const self = this;
    this.dataset = new Proxy({} as Record<string, string>, {
      get: (_t, key: string) => {
        const attr = "data-" + key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
        return self.attrs.get(attr);
      },
      set: (_t, key: string, value: unknown) => {
        const attr = "data-" + key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
        self.attrs.set(attr, String(value));
        return true;
      },
    });
  }

  get id() {
    return this.attrs.get("id") || "";
  }
  set id(v: string) {
    this.attrs.set("id", v);
  }
  get className() {
    return this.attrs.get("class") || "";
  }
  set className(v: string) {
    this.attrs.set("class", String(v));
  }
  classList = {
    contains: (n: string) => this.className.split(/\s+/).includes(n),
    add: (...ns: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      ns.forEach((n) => set.add(n));
      this.className = [...set].join(" ");
    },
    remove: (...ns: string[]) => {
      this.className = this.className
        .split(/\s+/)
        .filter((c) => c && !ns.includes(c))
        .join(" ");
    },
    toggle: (n: string, on?: boolean) => {
      const next = on === undefined ? !this.classList.contains(n) : on;
      if (next) this.classList.add(n);
      else this.classList.remove(n);
      return next;
    },
  };

  get children(): El[] {
    return this.childNodes.filter((c) => c.tagName !== "#TEXT");
  }
  get firstChild(): El | null {
    return this.childNodes[0] || null;
  }
  get lastElementChild(): El | null {
    const kids = this.children;
    return kids[kids.length - 1] || null;
  }
  get childElementCount() {
    return this.children.length;
  }
  get parentElement() {
    return this.parentNode;
  }
  get scrollHeight() {
    // Each episode row is tall; the viewport (clientHeight 600) fits fewer than 20.
    const rows = this.querySelectorAll("[data-row]").length;
    return rows * 80 + (this.querySelector("#channelEpTail") ? 40 : 0);
  }

  get textContent(): string {
    if (this.tagName === "#TEXT") return this.ownText;
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v: string) {
    this.childNodes = [];
    const t = new El("#TEXT");
    t.ownText = String(v ?? "");
    t.parentNode = this;
    this.childNodes.push(t);
  }

  get innerHTML(): string {
    return this.childNodes.map((c) => (c.tagName === "#TEXT" ? c.ownText : `<${c.tagName.toLowerCase()}>`)).join("");
  }
  set innerHTML(html: string) {
    this.childNodes = [];
    parseInto(this, String(html ?? ""));
  }

  setAttribute(name: string, value: unknown) {
    this.attrs.set(name, String(value));
    if (name === "hidden") this.hidden = true;
  }
  getAttribute(name: string) {
    return this.attrs.has(name) ? (this.attrs.get(name) as string) : null;
  }
  hasAttribute(name: string) {
    return this.attrs.has(name);
  }
  removeAttribute(name: string) {
    this.attrs.delete(name);
    if (name === "hidden") this.hidden = false;
  }

  appendChild(child: El) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  removeChild(child: El) {
    const i = this.childNodes.indexOf(child);
    if (i >= 0) this.childNodes.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  insertAdjacentHTML() {}

  addEventListener(type: string, fn: Function) {
    const list = this.listeners.get(type) || [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: Function) {
    const list = this.listeners.get(type) || [];
    this.listeners.set(type, list.filter((f) => f !== fn));
  }
  dispatch(type: string, ev: Record<string, unknown> = {}) {
    for (const fn of this.listeners.get(type) || []) fn({ target: this, currentTarget: this, ...ev });
  }
  click() {
    this.dispatch("click");
  }

  matches(sel: string): boolean {
    if (this.tagName === "#TEXT") return false;
    return sel.split(",").some((part) => matchOne(this, part.trim()));
  }
  querySelector(sel: string): El | null {
    return this.querySelectorAll(sel)[0] || null;
  }
  querySelectorAll(sel: string): El[] {
    const out: El[] = [];
    const walk = (node: El) => {
      for (const c of node.children) {
        if (c.matches(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
}

function matchOne(el: El, sel: string): boolean {
  // Supports tag, #id, .class, [attr], [attr="v"], and combinations like div.x[y].
  const re = /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="?([^"]*)"?)?\]/g;
  let m: RegExpExecArray | null;
  let any = false;
  while ((m = re.exec(sel))) {
    any = true;
    if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && el.id !== m[2]) return false;
    if (m[3] && !el.className.split(/\s+/).includes(m[3])) return false;
    if (m[4]) {
      if (!el.attrs.has(m[4])) return false;
      if (m[5] !== undefined && el.attrs.get(m[4]) !== m[5]) return false;
    }
  }
  return any;
}

function parseInto(root: El, html: string) {
  const stack: El[] = [root];
  const re = /<!--[\s\S]*?-->|<(\/)?([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/)?>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) {
      const t = new El("#TEXT");
      (t as any).ownText = m[5];
      t.parentNode = top;
      top.childNodes.push(t);
      continue;
    }
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tagName === tag.toUpperCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const el = new El(tag);
    const attrRe = /([^\s=>/]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(m[3] || ""))) {
      const v = a[2] ?? a[3] ?? a[4] ?? "";
      el.setAttribute(a[1], v);
    }
    el.parentNode = top;
    top.childNodes.push(el);
    if (!m[4] && !VOID.has(tag)) stack.push(el);
  }
}

let viewportHeight = 600;
let focused: El | null = null;
const docListeners: Array<{ type: string; fn: Function; capture: boolean }> = [];

function installDom() {
  viewportHeight = 600;
  const body = new El("body");
  const doc = {
    body,
    createElement: (tag: string) => new El(tag),
    getElementById: (id: string) => body.querySelector("#" + id),
    querySelector: (sel: string) => body.querySelector(sel),
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
    addEventListener(type: string, fn: Function, capture?: unknown) {
      docListeners.push({ type, fn, capture: capture === true || (capture as any)?.capture === true });
    },
    removeEventListener(type: string, fn: Function) {
      const i = docListeners.findIndex((l) => l.type === type && l.fn === fn);
      if (i >= 0) docListeners.splice(i, 1);
    },
  };
  (globalThis as any).document = doc;
  (globalThis as any).requestAnimationFrame = (fn: Function) => setTimeout(() => fn(0), 0);
  return { body };
}

const flush = async (n = 12) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

function episodes(from: number, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    guid: "g-" + (from + i),
    title: "第 " + (from + i) + " 集",
    feedUrl: "https://feed.example/show",
    enclosureUrl: "https://cdn.example/" + (from + i) + ".mp3",
  }));
}

function page(offset: number, total: number, order = "desc", size = 20) {
  const count = Math.max(0, Math.min(size, total - offset));
  return {
    ok: true,
    title: "测试频道",
    episodes: episodes(offset, count),
    total,
    order,
    hasMore: offset + count < total,
    nextOffset: offset + count,
  };
}

let currentTotal = 255;

async function openChannel() {
  const mod = await import("../ui/views/channel-dialog.js");
  await mod.openChannelDialog("sub-1");
  await flush();
  const call = openModal.mock.calls.at(-1) as any[];
  return { body: call[0].body as El, opts: call[0] };
}

function toasts() {
  return toast.mock.calls.map((c) => String(c[0]));
}

/** Simulate Esc reaching document listeners; capture listeners run first. */
function pressEscape() {
  const ev: any = {
    key: "Escape",
    immediate: false,
    preventDefault() {},
    stopPropagation() {},
    stopImmediatePropagation() {
      ev.immediate = true;
    },
  };
  const list = docListeners.filter((l) => l.type === "keydown");
  for (const l of [...list.filter((l) => l.capture), ...list.filter((l) => !l.capture)]) {
    if (ev.immediate) break;
    l.fn(ev);
  }
  return ev;
}

beforeEach(() => {
  vi.clearAllMocks();
  docListeners.length = 0;
  focused = null;
  installDom();
  api.getEpisodes.mockImplementation(async (_id: string, opts: any) =>
    page(opts.offset || 0, currentTotal, opts.order || "desc")
  );
});

describe("channel order toggle", () => {
  it("defaults to newest first and toggles to oldest first, reloading the first page", async () => {
    currentTotal = 255;
    const { body } = await openChannel();
    const btn = body.querySelector("#channelOrder")!;
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.getAttribute("aria-label")).toBe("当前最新在前，点击切换为最早在前");
    expect(btn.classList.contains("is-on")).toBe(false);
    expect(btn.textContent).toContain("最新在前");
    expect(api.getEpisodes.mock.calls[0][1]).toMatchObject({ offset: 0, order: "desc" });

    const list = body.querySelector("#channelEpList")!;
    list.scrollTop = 300;
    btn.click();
    expect(list.scrollTop).toBe(0);
    await flush();
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.getAttribute("aria-label")).toBe("当前最早在前，点击切换为最新在前");
    expect(btn.classList.contains("is-on")).toBe(true);
    expect(btn.textContent).toContain("最早在前");
    const last = api.getEpisodes.mock.calls.at(-1) as any[];
    expect(last[1]).toMatchObject({ offset: 0, order: "asc" });
    expect(toasts()).toContain("已切换为最早在前");
    expect(list.scrollTop).toBe(0);

    btn.click();
    await flush();
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect((api.getEpisodes.mock.calls.at(-1) as any[])[1]).toMatchObject({ order: "desc" });
    expect(toasts()).toContain("已切换为最新在前");
  });

  it("starts every newly opened channel at newest first", async () => {
    currentTotal = 40;
    const first = await openChannel();
    first.body.querySelector("#channelOrder")!.click();
    await flush();
    first.opts.onClose();
    api.getEpisodes.mockClear();
    const second = await openChannel();
    expect(second.body.querySelector("#channelOrder")!.getAttribute("aria-pressed")).toBe("false");
    expect(api.getEpisodes.mock.calls[0][1]).toMatchObject({ order: "desc" });
  });
});

describe("channel batch add", () => {
  it("renames the button to 批量加入 and adds a small show directly in the current order", async () => {
    currentTotal = 100;
    api.queueAddShow.mockResolvedValue({ ok: true, added: 100, skipped: 0, songIds: [1] });
    const { body } = await openChannel();
    const btn = body.querySelector("#channelAddAll")!;
    expect(btn.textContent).toContain("批量加入");
    expect(body.textContent).not.toContain("全部加入");
    expect(body.querySelector("#channelAddAllConfirm")).toBeNull();
    expect(btn.disabled).toBe(false);
    btn.click();
    await flush();
    expect(api.queueAddShow).toHaveBeenCalledWith("sub-1", { order: "desc" });
    expect(body.querySelector("#channelBatchSheet")!.hidden).toBe(true);
    expect(toasts()).toContain("已追加 100 集到「播客」列表末尾");
  });

  it("disables 批量加入 when the channel has no episodes", async () => {
    currentTotal = 0;
    const { body } = await openChannel();
    expect(body.querySelector("#channelAddAll")!.disabled).toBe(true);
  });

  it("opens the bottom sheet for more than 100 episodes with subtitle and ranges", async () => {
    currentTotal = 255;
    const { body } = await openChannel();
    body.querySelector("#channelAddAll")!.click();
    await flush();
    const sheet = body.querySelector("#channelBatchSheet")!;
    expect(sheet.hidden).toBe(false);
    expect(api.queueAddShow).not.toHaveBeenCalled();
    expect(sheet.querySelector("#channelBatchTitle")!.textContent).toBe("批量加入「播客」列表");
    expect(sheet.querySelector("#channelBatchSub")!.textContent).toBe(
      "共 255 集 · 当前最新在前（第 255 集为最新），追加到列表末尾"
    );
    const ranges = sheet.querySelectorAll("[data-batch-range]");
    expect(ranges.map((r) => r.textContent)).toEqual(["255 - 201", "200 - 101", "100 - 1"]);
    expect(ranges[0].classList.contains("is-full")).toBe(true);
    expect(ranges[1].classList.contains("is-full")).toBe(false);
    expect(sheet.querySelector(".channel-batch-sheet__panel")!.getAttribute("role")).toBe("dialog");
    expect(focused).toBe(ranges[0]);
  });

  it("follows oldest-first order in the sheet", async () => {
    currentTotal = 255;
    const { body } = await openChannel();
    body.querySelector("#channelOrder")!.click();
    await flush();
    body.querySelector("#channelAddAll")!.click();
    const sheet = body.querySelector("#channelBatchSheet")!;
    expect(sheet.querySelector("#channelBatchSub")!.textContent).toBe(
      "共 255 集 · 当前最早在前（第 1 集为最早），追加到列表末尾"
    );
    const ranges = sheet.querySelectorAll("[data-batch-range]");
    expect(ranges.map((r) => r.textContent)).toEqual(["1 - 100", "101 - 200", "201 - 255"]);
    expect(ranges[2].classList.contains("is-full")).toBe(true);
  });

  it("closes only the sheet on Esc, cancel, or mask, and returns focus to 批量加入", async () => {
    currentTotal = 255;
    const { body } = await openChannel();
    const addBtn = body.querySelector("#channelAddAll")!;
    const sheet = body.querySelector("#channelBatchSheet")!;

    addBtn.click();
    const ev = pressEscape();
    expect(sheet.hidden).toBe(true);
    expect(ev.immediate).toBe(true);
    expect(closeModal).not.toHaveBeenCalled();
    expect(focused).toBe(addBtn);
    expect(docListeners.filter((l) => l.type === "keydown").length).toBe(0);

    addBtn.click();
    sheet.querySelector("#channelBatchCancel")!.click();
    expect(sheet.hidden).toBe(true);

    addBtn.click();
    sheet.querySelector("[data-batch-mask]")!.click();
    expect(sheet.hidden).toBe(true);
    expect(closeModal).not.toHaveBeenCalled();
  });

  it("keeps the sheet open while a range is added, disables the rest, then closes on success", async () => {
    currentTotal = 255;
    let release!: (v: unknown) => void;
    api.queueAddShow.mockImplementation(
      () =>
        new Promise((r) => {
          release = r;
        })
    );
    const { body } = await openChannel();
    body.querySelector("#channelAddAll")!.click();
    const sheet = body.querySelector("#channelBatchSheet")!;
    const ranges = sheet.querySelectorAll("[data-batch-range]");
    ranges[0].click();
    await flush(2);
    expect(api.queueAddShow).toHaveBeenCalledWith("sub-1", { order: "desc", offset: 0, limit: 55 });
    expect(sheet.hidden).toBe(false);
    expect(ranges[0].textContent).toBe("正在加入 255 - 201…");
    expect(ranges[1].disabled).toBe(true);
    expect(sheet.querySelector("#channelBatchCancel")!.disabled).toBe(true);
    sheet.querySelector("#channelBatchCancel")!.click();
    sheet.querySelector("[data-batch-mask]")!.click();
    pressEscape();
    expect(sheet.hidden).toBe(false);

    release({ ok: true, added: 55, skipped: 0, songIds: [7] });
    await flush();
    expect(sheet.hidden).toBe(true);
    expect(toasts()).toContain("已加入第 255–201 集（共 55 集）");
  });

  it("reports partial and fully-skipped ranges", async () => {
    currentTotal = 255;
    api.queueAddShow.mockResolvedValueOnce({ ok: true, added: 40, skipped: 15, songIds: [] });
    const { body } = await openChannel();
    body.querySelector("#channelAddAll")!.click();
    body.querySelector("#channelBatchSheet")!.querySelectorAll("[data-batch-range]")[1].click();
    await flush();
    expect(api.queueAddShow).toHaveBeenLastCalledWith("sub-1", { order: "desc", offset: 55, limit: 100 });
    expect(toasts()).toContain("已加入 40 集，15 集已在列表");

    api.queueAddShow.mockResolvedValueOnce({ ok: true, added: 0, skipped: 100, songIds: [] });
    body.querySelector("#channelAddAll")!.click();
    body.querySelector("#channelBatchSheet")!.querySelectorAll("[data-batch-range]")[2].click();
    await flush();
    expect(toasts()).toContain("第 100–1 集已在「播客」列表里");
  });

  it("keeps the sheet open after a failure so the range can be retried", async () => {
    currentTotal = 255;
    api.queueAddShow.mockRejectedValueOnce(new Error("network"));
    const { body } = await openChannel();
    body.querySelector("#channelAddAll")!.click();
    const sheet = body.querySelector("#channelBatchSheet")!;
    sheet.querySelectorAll("[data-batch-range]")[0].click();
    await flush();
    expect(sheet.hidden).toBe(false);
    const ranges = sheet.querySelectorAll("[data-batch-range]");
    expect(ranges[0].textContent).toBe("255 - 201");
    expect(ranges.every((r) => !r.disabled)).toBe(true);
    expect(sheet.querySelector("#channelBatchCancel")!.disabled).toBe(false);
    expect(toasts().some((t) => t.includes("加入「播客」列表失败"))).toBe(true);

    api.queueAddShow.mockResolvedValueOnce({ ok: true, added: 55, skipped: 0, songIds: [] });
    ranges[0].click();
    await flush();
    expect(sheet.hidden).toBe(true);
    expect(api.queueAddShow).toHaveBeenCalledTimes(2);
  });

  it("removes the Esc listener when the channel dialog closes", async () => {
    currentTotal = 255;
    const { body, opts } = await openChannel();
    body.querySelector("#channelAddAll")!.click();
    expect(docListeners.filter((l) => l.type === "keydown").length).toBe(1);
    opts.onClose();
    expect(docListeners.filter((l) => l.type === "keydown").length).toBe(0);
  });
});
