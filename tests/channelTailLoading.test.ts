import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Channel episode list tail states. The project has no jsdom, so this file
 * ships a tiny DOM that covers what channel-dialog.js touches: a small HTML
 * parser for innerHTML, id/class/attribute selectors, events, and removal.
 */

const { api, openModal } = vi.hoisted(() => ({
  api: { getEpisodes: vi.fn() },
  openModal: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("../ui/lib/api.js", () => ({ api }));
vi.mock("../ui/lib/modal.js", () => ({
  openModal,
  closeModal: vi.fn(),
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
  removeEventListener() {}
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

function installDom() {
  viewportHeight = 600;
  const body = new El("body");
  const doc = {
    body,
    createElement: (tag: string) => new El(tag),
    getElementById: (id: string) => body.querySelector("#" + id),
    querySelector: (sel: string) => body.querySelector(sel),
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {},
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
    guid: `g-${from + i}`,
    title: `第 ${from + i} 集`,
    feedUrl: "https://feed.example/show",
    enclosureUrl: `https://cdn.example/${from + i}.mp3`,
    pubDate: "2026-12-01T00:00:00Z",
  }));
}

function page(offset: number, total: number, size = 20) {
  const count = Math.max(0, Math.min(size, total - offset));
  return {
    ok: true,
    title: "测试频道",
    episodes: episodes(offset, count),
    total,
    hasMore: offset + count < total,
    nextOffset: offset + count,
  };
}

async function openChannel() {
  const mod = await import("../ui/views/channel-dialog.js");
  await mod.openChannelDialog("sub-1");
  await flush();
  const call = openModal.mock.calls.at(-1) as any[];
  return call[0].body as El;
}

function rows(body: El) {
  return body.querySelector("#channelEpList")!.querySelectorAll("[data-row]").length;
}
function tail(body: El) {
  return body.querySelector("#channelEpTail");
}
function scrollToBottom(body: El) {
  const list = body.querySelector("#channelEpList")!;
  list.scrollTop = list.scrollHeight;
  list.dispatch("scroll");
}

beforeEach(() => {
  vi.clearAllMocks();
  installDom();
});

describe("channel list tail loading", () => {
  it("has no fixed footer count or 加载更多 button, and shows nothing at the tail while idle", async () => {
    api.getEpisodes.mockImplementation(async (_id: string, opts: any) => page(opts.offset || 0, 60));
    const body = await openChannel();
    expect(body.querySelector(".channel-dialog__foot")).toBeNull();
    expect(body.querySelector("#channelLoadMore")).toBeNull();
    expect(body.querySelector("#epBatchStatus")).toBeNull();
    expect(body.textContent).not.toContain("已显示");
    expect(body.textContent).not.toContain("加载更多");
    expect(rows(body)).toBe(20);
    expect(tail(body)).toBeNull();
  });

  it("shows「正在加载…」at the end of the list while the next batch loads", async () => {
    let release!: (v: unknown) => void;
    api.getEpisodes.mockImplementation(async (_id: string, opts: any) => {
      const offset = opts.offset || 0;
      if (offset === 0) return page(0, 60);
      return new Promise((r) => {
        release = r;
      });
    });
    const body = await openChannel();
    scrollToBottom(body);
    await flush(3);
    const t = tail(body);
    expect(t).not.toBeNull();
    expect(t!.textContent).toBe("正在加载…");
    const list = body.querySelector("#channelEpList")!;
    expect(list.lastElementChild).toBe(t);
    release(page(20, 60));
    await flush();
    expect(rows(body)).toBe(40);
    expect(tail(body)).toBeNull();
  });

  it("keeps loaded rows on failure, offers retry, and does not auto-retry on scroll", async () => {
    let failNext = true;
    let callsAfterFail = 0;
    api.getEpisodes.mockImplementation(async (_id: string, opts: any) => {
      const offset = opts.offset || 0;
      if (offset === 0) return page(0, 60);
      if (failNext) {
        callsAfterFail += 1;
        return { ok: false, error: "boom" };
      }
      return page(offset, 60);
    });
    const body = await openChannel();
    scrollToBottom(body);
    await flush();
    expect(rows(body)).toBe(20);
    const t = tail(body);
    expect(t).not.toBeNull();
    expect(t!.textContent).toBe("加载失败，点此重试");
    expect(t!.querySelector("button")).not.toBeNull();

    const before = callsAfterFail;
    for (let i = 0; i < 5; i++) {
      scrollToBottom(body);
      await flush(3);
    }
    expect(callsAfterFail).toBe(before);
    expect(rows(body)).toBe(20);
    expect(tail(body)!.textContent).toBe("加载失败，点此重试");

    failNext = false;
    tail(body)!.querySelector("#channelEpRetry")!.click();
    await flush();
    expect(rows(body)).toBe(40);
    expect(tail(body)).toBeNull();
  });

  it("treats a thrown next-batch request as a failure too", async () => {
    api.getEpisodes.mockImplementation(async (_id: string, opts: any) => {
      const offset = opts.offset || 0;
      if (offset === 0) return page(0, 60);
      throw new Error("network");
    });
    const body = await openChannel();
    scrollToBottom(body);
    await flush();
    expect(rows(body)).toBe(20);
    expect(tail(body)!.textContent).toBe("加载失败，点此重试");
  });

  it("does not loop through fillToScroll when the next batch fails on a tall screen", async () => {
    let laterCalls = 0;
    api.getEpisodes.mockImplementation(async (_id: string, opts: any) => {
      const offset = opts.offset || 0;
      if (offset === 0) return page(0, 200);
      laterCalls += 1;
      return { ok: false, error: "boom" };
    });
    viewportHeight = 100000;
    const body = await openChannel();
    await flush(20);
    expect(rows(body)).toBe(20);
    expect(laterCalls).toBe(1);
    expect(tail(body)!.textContent).toBe("加载失败，点此重试");
  });

  it("retry that succeeds on a tall screen keeps filling until the list scrolls", async () => {
    let failing = true;
    api.getEpisodes.mockImplementation(async (_id: string, opts: any) => {
      const offset = opts.offset || 0;
      if (offset > 0 && failing) return { ok: false, error: "boom" };
      return page(offset, 200);
    });
    viewportHeight = 3000;
    const body = await openChannel();
    await flush(20);
    expect(tail(body)!.textContent).toBe("加载失败，点此重试");
    failing = false;
    tail(body)!.querySelector("#channelEpRetry")!.click();
    await flush(30);
    // 3000px viewport holds about 37 rows, so fillToScroll keeps going past 40.
    expect(rows(body)).toBeGreaterThanOrEqual(40);
    expect(tail(body)).toBeNull();
  });

  it("leaves the tail empty once every episode is loaded", async () => {
    api.getEpisodes.mockImplementation(async (_id: string, opts: any) => page(opts.offset || 0, 30));
    const body = await openChannel();
    scrollToBottom(body);
    await flush();
    expect(rows(body)).toBe(30);
    expect(tail(body)).toBeNull();
    expect(body.textContent).not.toContain("已经到底");
    scrollToBottom(body);
    await flush();
    expect(tail(body)).toBeNull();
  });
});
