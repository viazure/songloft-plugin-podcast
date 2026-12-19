import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { api, toast } = vi.hoisted(() => ({
  api: {
    markEpisodeCompleted: vi.fn(),
    history: vi.fn(async () => ({ items: [] })),
  },
  toast: vi.fn(),
}));

vi.mock("../ui/lib/toast.js", () => ({ toast, clearToast: vi.fn() }));
vi.mock("../ui/lib/modal.js", () => ({
  openModal: vi.fn(),
  closeModal: vi.fn(),
  uiConfirm: vi.fn(async () => true),
  closePopovers: vi.fn(),
}));
vi.mock("../ui/lib/host.js", () => ({
  hasSetQueue: vi.fn(() => true),
  getState: vi.fn(async () => ({ is_playing: false, queue: [] })),
}));
vi.mock("../ui/lib/api.js", () => ({ api }));

/* ---- minimal DOM: enough for history render + toolbar binding ---- */
type Listener = (ev: any) => unknown;

class FakeEl {
  id = "";
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  listeners: Record<string, Listener[]> = {};
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  tabIndex = 0;
  value = "";
  focused = false;
  classes = new Set<string>();
  _html = "";
  _text = "";
  classList = {
    add: (...n: string[]) => n.forEach((x) => this.classes.add(x)),
    remove: (...n: string[]) => n.forEach((x) => this.classes.delete(x)),
    toggle: (n: string, on?: boolean) => {
      const want = on === undefined ? !this.classes.has(n) : !!on;
      if (want) this.classes.add(n);
      else this.classes.delete(n);
      return want;
    },
    contains: (n: string) => this.classes.has(n),
  };
  get innerHTML() {
    return this._html;
  }
  set innerHTML(v: string) {
    this._html = String(v);
    this.children = [];
  }
  get textContent() {
    return this._text;
  }
  set textContent(v: string) {
    this._text = String(v);
  }
  getAttribute(n: string) {
    return n in this.attrs ? this.attrs[n] : null;
  }
  setAttribute(n: string, v: string) {
    this.attrs[n] = String(v);
  }
  removeAttribute(n: string) {
    delete this.attrs[n];
  }
  addEventListener(type: string, fn: Listener) {
    (this.listeners[type] ||= []).push(fn);
  }
  async dispatch(type: string, ev: Record<string, unknown> = {}) {
    const e = { target: this, preventDefault() {}, stopPropagation() {}, ...ev };
    for (const fn of this.listeners[type] || []) await fn(e);
    // bubble to parent (radio group keydown / click delegation)
    if (this.parent) await this.parent.dispatch(type, { ...e, target: e.target });
  }
  focus() {
    this.focused = true;
  }
  contains(el: FakeEl) {
    return el === this || this.children.includes(el);
  }
  closest(sel: string): FakeEl | null {
    if (sel === "[data-history-filter]" && "data-history-filter" in this.attrs) return this;
    return null;
  }
  querySelectorAll(sel: string): FakeEl[] {
    if (sel === "[data-history-filter]") {
      return this.children.filter((c) => "data-history-filter" in c.attrs);
    }
    return [];
  }
  querySelector() {
    return null;
  }
}

const els = new Map<string, FakeEl>();
function el(id: string) {
  const e = new FakeEl();
  e.id = id;
  els.set(id, e);
  return e;
}

const list = el("historyList");
const search = el("historySearch");
el("historySearchClear");
el("btnClearHistory");
el("btnHistorySelect");
el("btnHistorySelectCancel");
el("btnHistoryDeleteSelected");
el("historySelectBar");
el("historySelectCount");
el("tab-history");
const cycle = el("historyFilterCycle");
cycle.dataset.filter = "all";
const group = el("historyFilter");
const opts = ["all", "uncompleted", "completed"].map((k) => {
  const b = new FakeEl();
  b.attrs["data-history-filter"] = k;
  b.attrs.role = "radio";
  b.parent = group;
  group.children.push(b);
  return b;
});

const g = globalThis as any;
g.Element = FakeEl;
g.document = {
  getElementById: (id: string) => els.get(id) || null,
  querySelectorAll: () => [],
  querySelector: () => null,
};

import { patch } from "../ui/lib/store.js";
import { renderHistory, bindHistoryToolbar } from "../ui/views/history.js";

const FEED = "https://example.com/feed.xml";
const entry = (guid: string, over: Record<string, unknown> = {}) => ({
  feedUrl: FEED,
  guid,
  title: guid,
  showTitle: "节目甲",
  positionSec: 60,
  durationSec: 3600,
  completed: false,
  playedAt: 1_700_000_000_000,
  ...over,
});

const HISTORY = [
  entry("进行中的一集"),
  entry("标记已听完的一集", { completed: true }),
  entry("接近结尾的一集", { positionSec: 3598 }),
  entry("手动取消已听完的一集", { completed: true, manualUncompleted: true }),
  entry("另一节目的一集", { showTitle: "节目乙" }),
];

function titles() {
  const html = list.innerHTML;
  if (html.includes('class="empty"')) return [];
  return HISTORY.map((h) => h.title).filter((t) => html.includes(`>${t}<`) || html.includes(t));
}
function emptyText() {
  const m = list.innerHTML.match(/<div class="empty">([^<]*)<\/div>/);
  return m ? m[1] : null;
}
async function pick(k: string) {
  const b = opts.find((o) => o.attrs["data-history-filter"] === k)!;
  await b.dispatch("click");
}
function checked() {
  return opts
    .filter((o) => o.attrs["aria-checked"] === "true")
    .map((o) => o.attrs["data-history-filter"]);
}
async function typeSearch(q: string) {
  search.value = q;
  await search.dispatch("input");
}

bindHistoryToolbar();

beforeEach(async () => {
  patch({ history: HISTORY.map((h) => ({ ...h })), subs: [] });
  await typeSearch("");
  await pick("all");
});

describe("history status filter: 全部 / 未听完 / 已听完", () => {
  it("defaults to 全部 and marks it as the checked radio", () => {
    expect(checked()).toEqual(["all"]);
    expect(titles().sort()).toEqual(HISTORY.map((h) => h.title).sort());
  });

  it("只看已听完 keeps completed and near-end rows, not manual-uncompleted", async () => {
    await pick("completed");
    expect(checked()).toEqual(["completed"]);
    expect(titles().sort()).toEqual(["接近结尾的一集", "标记已听完的一集"].sort());
  });

  it("只看未听完 is the complement, and a manual cancel counts as 未听完", async () => {
    await pick("uncompleted");
    expect(checked()).toEqual(["uncompleted"]);
    expect(titles().sort()).toEqual(
      ["另一节目的一集", "手动取消已听完的一集", "进行中的一集"].sort()
    );
  });

  it("combines the status filter with the search query", async () => {
    await typeSearch("节目乙");
    await pick("uncompleted");
    expect(titles()).toEqual(["另一节目的一集"]);
    await pick("completed");
    expect(titles()).toEqual([]);
    expect(emptyText()).toBe("没有匹配的记录");
    await typeSearch("已听完");
    await pick("completed");
    expect(titles()).toEqual(["标记已听完的一集"]);
    await pick("uncompleted");
    expect(titles()).toEqual(["手动取消已听完的一集"]);
  });

  it("shows the status-specific empty text only when there is no search query", async () => {
    patch({
      history: [entry("只有进行中", { positionSec: 10 })],
      subs: [],
    });
    await pick("completed");
    expect(emptyText()).toBe("没有已听完的记录");
    await typeSearch("zzz");
    expect(emptyText()).toBe("没有匹配的记录");
    await typeSearch("");

    patch({ history: [entry("只有已听完", { completed: true })], subs: [] });
    await pick("uncompleted");
    expect(emptyText()).toBe("没有未听完的记录");
    await typeSearch("zzz");
    expect(emptyText()).toBe("没有匹配的记录");
  });

  it("keeps 还没有收听记录 when there is no history at all", async () => {
    patch({ history: [], subs: [] });
    await pick("uncompleted");
    expect(emptyText()).toBe("还没有收听记录");
  });

  it("moves selection with arrow keys and keeps one tab stop", async () => {
    await group.dispatch("keydown", { key: "ArrowRight" });
    expect(checked()).toEqual(["uncompleted"]);
    await group.dispatch("keydown", { key: "End" });
    expect(checked()).toEqual(["completed"]);
    expect(opts.map((o) => o.tabIndex)).toEqual([-1, -1, 0]);
    await group.dispatch("keydown", { key: "Home" });
    expect(checked()).toEqual(["all"]);
  });

  it("re-filters after toggling 已听完 inside a filtered view", async () => {
    // The row menu handler re-renders after a successful toggle.
    const src = readFileSync(resolve(process.cwd(), "ui/views/history.js"), "utf8");
    const block = src.slice(src.indexOf('"toggle-completed":'), src.indexOf('"remove-history":'));
    expect(block).toMatch(/renderHistory\(\)/);

    await pick("completed");
    expect(titles()).toContain("标记已听完的一集");
    patch({
      history: HISTORY.map((h) =>
        h.guid === "标记已听完的一集" ? { ...h, completed: false, manualUncompleted: true } : { ...h }
      ),
      subs: [],
    });
    renderHistory();
    expect(titles()).not.toContain("标记已听完的一集");
    await pick("uncompleted");
    expect(titles()).toContain("标记已听完的一集");
  });
});

describe("history filter markup", () => {
  it("replaces the 只看已听完 switch with a three-option radiogroup", () => {
    const html = readFileSync(resolve(process.cwd(), "static/index.html"), "utf8");
    expect(html).not.toContain("historyCompletedOnly");
    expect(html).not.toContain("只看已听完");
    expect(html).toMatch(/id="historyFilter"[^>]*role="radiogroup"/);
    for (const k of ["all", "uncompleted", "completed"]) {
      expect(html).toContain(`data-history-filter="${k}"`);
    }
  });
});

const tick = () => new Promise((r) => setTimeout(r, 0));
async function clickCycle() {
  await cycle.dispatch("click");
  await tick();
}
function cycleLabel() {
  return cycle.textContent;
}

describe("history narrow cycle button: 全部 → 未听完 → 已听完 → 全部", () => {
  it("cycles in order and wraps back to 全部", async () => {
    await pick("all");
    const seen: string[] = [cycle.dataset.filter];
    for (let i = 0; i < 4; i++) {
      await clickCycle();
      seen.push(cycle.dataset.filter);
    }
    expect(seen).toEqual(["all", "uncompleted", "completed", "all", "uncompleted"]);
    await pick("all");
  });

  it("shows the current 档 on the button and names current and next in aria-label", async () => {
    await pick("all");
    expect(cycleLabel()).toBe("全部");
    expect(cycle.getAttribute("aria-label")).toBe("收听状态筛选：当前全部，点击切换到未听完");
    await clickCycle();
    expect(cycleLabel()).toBe("未听完");
    expect(cycle.getAttribute("aria-label")).toBe("收听状态筛选：当前未听完，点击切换到已听完");
    await clickCycle();
    expect(cycleLabel()).toBe("已听完");
    expect(cycle.getAttribute("aria-label")).toBe("收听状态筛选：当前已听完，点击切换到全部");
    await pick("all");
  });

  it("applies the same filter logic and stays in sync with the three-option group", async () => {
    await pick("all");
    await clickCycle(); // 未听完
    expect(checked()).toEqual(["uncompleted"]);
    expect(titles().sort()).toEqual(
      ["另一节目的一集", "手动取消已听完的一集", "进行中的一集"].sort()
    );
    await typeSearch("节目乙");
    expect(titles()).toEqual(["另一节目的一集"]);
    await typeSearch("");
    await clickCycle(); // 已听完
    expect(checked()).toEqual(["completed"]);
    expect(titles().sort()).toEqual(["接近结尾的一集", "标记已听完的一集"].sort());
    await pick("uncompleted"); // 三段里直接选，按钮跟着变
    expect(cycle.dataset.filter).toBe("uncompleted");
    expect(cycleLabel()).toBe("未听完");
    await clickCycle(); // 接着从 未听完 切到 已听完
    expect(checked()).toEqual(["completed"]);
    await pick("all");
  });
});

describe("history cycle button markup and narrow CSS", () => {
  it("adds one cycle button after the radiogroup with an accessible name", () => {
    const html = readFileSync(resolve(process.cwd(), "static/index.html"), "utf8");
    expect(html).toMatch(/id="historyFilterCycle"[^>]*aria-label="收听状态筛选：当前全部，点击切换到未听完"/);
    expect(html.indexOf('id="historyFilterCycle"')).toBeGreaterThan(html.indexOf('id="historyFilter"'));
  });

  it("collapses to the cycle button by container width and never puts the three options on their own row", () => {
    const css = readFileSync(resolve(process.cwd(), "static/css/app.css"), "utf8");
    expect(css).toMatch(/@container history-tools \(max-width: 415px\)/);
    expect(css).not.toMatch(/@container history-tools \(max-width: 368px\)/);
    const block = css.slice(css.indexOf("@container history-tools (max-width: 415px)"));
    const body = block.slice(0, block.indexOf("\n}"));
    expect(body).toMatch(/\.history-filter \{\s*display: none;/);
    expect(body).toMatch(/\.history-filter-cycle \{\s*display: inline-grid;/);
    const tools = css.slice(css.indexOf(".history-tools {"));
    expect(tools.slice(0, tools.indexOf("}"))).toMatch(/flex-wrap: nowrap;/);
  });
});
