import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Stale channel paging responses after an order switch or channel switch must be
 * dropped and must not clear the newer session's busy / loading state.
 * Reuses the tiny DOM from channelTailLoading.test.ts.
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

function episodes(prefix: string, from: number, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    guid: prefix + "-" + (from + i),
    title: prefix + " " + (from + i),
    feedUrl: "https://feed.example/" + prefix,
    enclosureUrl: "https://cdn.example/" + prefix + "/" + (from + i) + ".mp3",
  }));
}

function page(prefix: string, offset: number, total: number, order = "desc", size = 20) {
  const count = Math.max(0, Math.min(size, total - offset));
  return {
    ok: true,
    title: prefix,
    episodes: episodes(prefix, offset, count),
    total,
    order,
    hasMore: offset + count < total,
    nextOffset: offset + count,
  };
}

type Pending = { id: string; offset: number; order: string; resolve: (v: unknown) => void; reject: (e: unknown) => void };
let pending: Pending[] = [];
let holdPages = false;

function installApi() {
  api.getEpisodes.mockImplementation((id: string, opts: any) => {
    const offset = opts.offset || 0;
    const order = opts.order || "desc";
    if (holdPages && offset > 0) {
      return new Promise((resolve, reject) => pending.push({ id, offset, order, resolve, reject }));
    }
    return Promise.resolve(page(id, offset, 60, order));
  });
}

async function openChannel(id = "A") {
  const mod = await import("../ui/views/channel-dialog.js");
  await mod.openChannelDialog(id);
  await flush();
  const call = openModal.mock.calls.at(-1) as any[];
  return { body: call[0].body as El, opts: call[0], mod };
}

function listOf(body: El) {
  return body.querySelector("#channelEpList")!;
}
function rowTitles(body: El) {
  return listOf(body)
    .querySelectorAll("[data-row]")
    .map((r) => r.textContent);
}
function tailText(body: El) {
  const t = body.querySelector("#channelEpTail");
  return t ? t.textContent : null;
}
function scrollToBottom(body: El) {
  const list = listOf(body);
  list.scrollTop = list.scrollHeight;
  list.dispatch("scroll");
}

beforeEach(() => {
  vi.clearAllMocks();
  pending = [];
  holdPages = false;
  installDom();
  installApi();
});

describe("stale channel paging responses", () => {
  it("drops a slow next page after desc -> asc -> desc and keeps the new session busy", async () => {
    const { body } = await openChannel("A");
    expect(rowTitles(body).length).toBe(20);

    // Slow next page in the original desc session.
    holdPages = true;
    scrollToBottom(body);
    await flush(3);
    expect(pending.length).toBe(1);
    const stale = pending.shift()!;
    expect(tailText(body)).toBe("正在加载…");

    // Switch order twice; hold the asc first page so desc -> asc -> desc is mid-flight.
    const orderBtn = body.querySelector("#channelOrder")!;
    let releaseAsc!: (v: unknown) => void;
    api.getEpisodes.mockImplementationOnce(
      () =>
        new Promise((r) => {
          releaseAsc = r;
        })
    );
    orderBtn.click(); // desc -> asc
    await flush(2);
    orderBtn.click(); // asc -> desc
    await flush();
    releaseAsc(page("A", 0, 60, "asc"));
    await flush();
    expect(rowTitles(body).length).toBe(20);
    expect(rowTitles(body)[0]).toContain("A 0");

    // New desc session starts loading its own next page (still held).
    scrollToBottom(body);
    await flush(3);
    expect(pending.length).toBe(1);
    expect(tailText(body)).toBe("正在加载…");

    // The stale page from the first session resolves with old rows.
    stale.resolve(page("OLD", 20, 60, "desc"));
    await flush();
    expect(rowTitles(body).some((t) => t.includes("OLDOLD"))).toBe(false);
    expect(rowTitles(body).length).toBe(20);
    // New session is still loading: its tail and busy flag must survive.
    expect(tailText(body)).toBe("正在加载…");
    const callsBefore = pending.length;
    scrollToBottom(body);
    await flush(3);
    expect(pending.length).toBe(callsBefore);

    const fresh = pending.shift()!;
    fresh.resolve(page("A", 20, 60, "desc"));
    await flush();
    expect(rowTitles(body).length).toBe(40);
    expect(tailText(body)).toBeNull();
  });

  it("drops a slow next page from the previous channel after switching channels", async () => {
    const first = await openChannel("A");
    holdPages = true;
    scrollToBottom(first.body);
    await flush(3);
    expect(pending.length).toBe(1);
    const stale = pending.shift()!;
    first.opts.onClose();

    holdPages = false;
    const second = await openChannel("B");
    expect(rowTitles(second.body)[0]).toContain("B 0");
    holdPages = true;
    scrollToBottom(second.body);
    await flush(3);
    expect(pending.length).toBe(1);
    expect(tailText(second.body)).toBe("正在加载…");

    stale.resolve(page("A", 20, 60, "desc"));
    await flush();
    expect(tailText(second.body)).toBe("正在加载…");

    pending.shift()!.resolve(page("B", 20, 60, "desc"));
    await flush();
    const titles = rowTitles(second.body);
    expect(titles.some((t) => t.includes("AA "))).toBe(false);
    expect(titles.length).toBe(40);
    expect(titles[20]).toContain("B 20");
  });

  it("drops a stale failed next page instead of marking the new session failed", async () => {
    const { body } = await openChannel("A");
    holdPages = true;
    scrollToBottom(body);
    await flush(3);
    const stale = pending.shift()!;

    body.querySelector("#channelOrder")!.click();
    await flush();
    scrollToBottom(body);
    await flush(3);
    expect(pending.length).toBe(1);

    stale.reject(new Error("network"));
    await flush();
    expect(tailText(body)).toBe("正在加载…");
    pending.shift()!.resolve(page("A", 20, 60, "asc"));
    await flush();
    expect(rowTitles(body).length).toBe(40);
  });
});
