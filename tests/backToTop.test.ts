import { beforeEach, describe, expect, it, vi } from "vitest";
import { bindBackToTop, edgeOffset, refreshBackToTopTargets } from "../ui/lib/back-to-top.js";

type Listener = (ev?: unknown) => void;

class FakeClassList {
  private set = new Set<string>();
  constructor(initial: string[] = []) {
    initial.forEach((c) => this.set.add(c));
  }
  add(c: string) { this.set.add(c); }
  remove(c: string) { this.set.delete(c); }
  contains(c: string) { return this.set.has(c); }
  toggle(c: string, force?: boolean) {
    const on = force === undefined ? !this.set.has(c) : !!force;
    if (on) this.set.add(c);
    else this.set.delete(c);
    return on;
  }
}

class FakeEl {
  id = "";
  dataset: Record<string, string> = {};
  classList: FakeClassList;
  style: Record<string, string> = {};
  scrollTop = 0;
  attrs: Record<string, string> = {};
  listeners: Record<string, Listener[]> = {};
  children: FakeEl[] = [];
  rect = { width: 0, height: 0, right: 0, bottom: 0, left: 0, top: 0 };
  constructor(id: string, classes: string[] = []) {
    this.id = id;
    this.classList = new FakeClassList(classes);
  }
  getAttribute(name: string) { return this.attrs[name] ?? null; }
  setAttribute(name: string, value: string) { this.attrs[name] = value; }
  querySelector(sel: string) {
    if (sel === ".ico") return this.children.find((c) => c.classList.contains("ico")) || null;
    return null;
  }
  addEventListener(type: string, fn: Listener) {
    (this.listeners[type] ||= []).push(fn);
  }
  dispatch(type: string) {
    for (const fn of this.listeners[type] || []) fn();
  }
  scrollTo(opts: { top: number; behavior?: string }) {
    this.scrollTop = opts.top;
    (this as FakeEl & { lastScroll?: unknown }).lastScroll = opts;
    this.dispatch("scroll");
  }
  getBoundingClientRect() { return this.rect; }
}

function installDom(opts: {
  width: number;
  height: number;
  tab: string;
  mainRight: number;
  mainBottom: number;
  queueOpen?: boolean;
  mobile?: boolean;
}) {
  const els = new Map<string, FakeEl>();
  const make = (id: string, classes: string[] = []) => {
    const el = new FakeEl(id, classes);
    els.set(id, el);
    return el;
  };
  const btn = make("btnBackToTop");
  const recent = make("recentList");
  const fav = make("favList");
  const history = make("historyList");
  const subs = make("subList");
  const queue = make("queueList");
  const panel = make("queuePanel", opts.queueOpen ? ["is-open"] : []);
  const layout = make("layout");
  const main = new FakeEl("main");
  main.rect = {
    width: opts.mainRight,
    height: opts.mainBottom,
    right: opts.mainRight,
    bottom: opts.mainBottom,
    left: 0,
    top: 0,
  };

  const navButtons = ["recent", "favorites", "history", "subs", "settings"].map((tab) => {
    const b = new FakeEl("nav-" + tab);
    b.setAttribute("data-tab", tab);
    if (tab === opts.tab) b.setAttribute("aria-current", "page");
    return b;
  });

  const winListeners: Record<string, Listener[]> = {};
  const media = (query: string) => ({
    matches:
      (query.includes("max-width: 720px") && !!opts.mobile) ||
      (query.includes("prefers-reduced-motion") && false),
    addEventListener() {},
  });

  const documentMock = {
    getElementById(id: string) { return els.get(id) || null; },
    querySelector(sel: string) {
      if (sel === "main") return main;
      if (sel === '.nav button[aria-current="page"]') {
        return navButtons.find((b) => b.getAttribute("aria-current") === "page") || null;
      }
      return null;
    },
    querySelectorAll() { return []; },
  };

  const windowMock = {
    innerWidth: opts.width,
    innerHeight: opts.height,
    matchMedia: media,
    addEventListener(type: string, fn: Listener) {
      (winListeners[type] ||= []).push(fn);
    },
    scrollY: 0,
    scrollTo() {},
  };

  vi.stubGlobal("document", documentMock);
  vi.stubGlobal("window", windowMock);
  vi.stubGlobal("ResizeObserver", class { observe() {} });
  vi.stubGlobal("MutationObserver", class { observe() {} });

  return { btn, recent, fav, history, subs, queue, panel, main, navButtons, windowMock };
}

function setTab(navButtons: FakeEl[], tab: string) {
  for (const b of navButtons) {
    if (b.getAttribute("data-tab") === tab) b.setAttribute("aria-current", "page");
    else b.attrs["aria-current"] = "false";
  }
}

describe("back to top ownership", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not let the queue list take over the button", () => {
    const dom = installDom({
      width: 1440,
      height: 900,
      tab: "recent",
      mainRight: 908,
      mainBottom: 880,
    });
    bindBackToTop();
    dom.recent.scrollTop = 100;
    dom.recent.dispatch("scroll");
    expect(dom.btn.classList.contains("show")).toBe(false);

    dom.queue.scrollTop = 900;
    dom.queue.dispatch("scroll");
    expect(dom.btn.classList.contains("show")).toBe(false);

    dom.recent.scrollTop = 600;
    dom.recent.dispatch("scroll");
    expect(dom.btn.classList.contains("show")).toBe(true);

    dom.queue.scrollTop = 0;
    dom.queue.dispatch("scroll");
    expect(dom.btn.classList.contains("show")).toBe(true);

    dom.btn.dispatch("click");
    expect(dom.recent.scrollTop).toBe(0);
    expect(dom.queue.scrollTop).toBe(0);
  });

  it("follows the newly opened tab instead of the previous list", () => {
    const dom = installDom({
      width: 1440,
      height: 900,
      tab: "recent",
      mainRight: 908,
      mainBottom: 880,
    });
    bindBackToTop();
    dom.recent.scrollTop = 800;
    dom.recent.dispatch("scroll");
    expect(dom.btn.classList.contains("show")).toBe(true);

    dom.fav.scrollTop = 20;
    setTab(dom.navButtons, "favorites");
    refreshBackToTopTargets();
    expect(dom.btn.classList.contains("show")).toBe(false);

    dom.history.scrollTop = 700;
    setTab(dom.navButtons, "history");
    refreshBackToTopTargets();
    expect(dom.btn.classList.contains("show")).toBe(true);

    dom.btn.dispatch("click");
    expect(dom.history.scrollTop).toBe(0);
    expect(dom.recent.scrollTop).toBe(800);

    setTab(dom.navButtons, "settings");
    refreshBackToTopTargets();
    expect(dom.btn.classList.contains("show")).toBe(false);
  });

  it("hides while the phone queue sheet is open and restores afterwards", () => {
    const dom = installDom({
      width: 390,
      height: 844,
      tab: "recent",
      mainRight: 390,
      mainBottom: 760,
      mobile: true,
      queueOpen: false,
    });
    bindBackToTop();
    dom.recent.scrollTop = 640;
    dom.recent.dispatch("scroll");
    expect(dom.btn.classList.contains("show")).toBe(true);

    dom.panel.classList.add("is-open");
    refreshBackToTopTargets();
    expect(dom.btn.classList.contains("show")).toBe(false);

    dom.panel.classList.remove("is-open");
    refreshBackToTopTargets();
    expect(dom.btn.classList.contains("show")).toBe(true);
  });

  it("places the desktop button on the left column, not the window edge", () => {
    const dom = installDom({
      width: 1440,
      height: 900,
      tab: "recent",
      mainRight: 908,
      mainBottom: 884,
    });
    bindBackToTop();
    // 1440 - 908 + 18 = 550, far from the 18px window inset.
    expect(dom.btn.style.right).toBe("550px");
    expect(edgeOffset(1440, 908, 18)).toBe(550);
    expect(edgeOffset(1440, 1420, 18)).toBe(38);
  });

  it("keeps the stacked 721-900 layout button on the main column", () => {
    const dom = installDom({
      width: 800,
      height: 1000,
      tab: "subs",
      mainRight: 784,
      mainBottom: 520,
    });
    bindBackToTop();
    dom.subs.scrollTop = 900;
    refreshBackToTopTargets();
    expect(dom.btn.classList.contains("show")).toBe(true);
    expect(dom.btn.style.right).toBe("34px");
    // main ends at 520, so the button sits above the queue stacked below.
    expect(dom.btn.style.bottom).toContain("496px");
  });
});
