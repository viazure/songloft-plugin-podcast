import { describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

const src = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");

function section(start: string, end: string) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error("Missing source: " + start);
  return src.slice(a, b);
}

class FakeEl {
  value = "";
  hidden = false;
  disabled = false;
  private text = "";
  private html = "";
  attrs = new Map<string, string>();
  listeners = new Map<string, Array<(ev?: any) => any>>();
  rows: FakeEl[] = [];
  button: FakeEl | null = null;
  classes = new Set<string>();
  classList = {
    add: (c: string) => this.classes.add(c),
    remove: (c: string) => this.classes.delete(c),
    contains: (c: string) => this.classes.has(c),
    toggle: (c: string, on: boolean) => (on ? this.classes.add(c) : this.classes.delete(c)),
  };

  constructor(public id = "") {}

  get textContent() {
    return this.text;
  }
  set textContent(v: string) {
    this.text = String(v);
    this.html = String(v);
  }
  get innerHTML() {
    return this.html;
  }
  set innerHTML(v: string) {
    this.html = String(v);
    this.text = this.html.replace(/<[^>]*>/g, "");
    if (this.id === "podcastSearchResults") {
      this.rows = this.html
        .split('<div class="podcast-search__row" data-search-row')
        .slice(1)
        .map((chunk) => {
          const row = new FakeEl();
          row.attrs.set("data-feed-url", chunk.match(/data-feed-url="([^"]*)"/)![1]);
          const button = new FakeEl();
          const m = chunk.match(/data-search-subscribe\s+(disabled)?>\s*(.*?)<\/button>/)!;
          button.disabled = !!m[1];
          button.textContent = m[2];
          row.button = button;
          return row;
        });
    }
  }

  setAttribute(k: string, v: string) { this.attrs.set(k, String(v)); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string) { this.attrs.delete(k); }
  appendChild() {}
  focus() {}
  querySelector(selector: string) {
    return selector === "[data-search-subscribe]" ? this.button : null;
  }
  querySelectorAll(selector: string) {
    return selector === "[data-search-row]" ? this.rows : [];
  }
  addEventListener(type: string, fn: (ev?: any) => any) {
    this.listeners.set(type, [...(this.listeners.get(type) || []), fn]);
  }
  emit(type: string, ev: any = {}) {
    return Promise.all((this.listeners.get(type) || []).map((fn) => fn(ev)));
  }
}

const feeds = ["https://example.com/a.xml", "https://example.com/b.xml", "https://example.com/c.xml"];

function setup() {
  const els: Record<string, FakeEl> = {};
  for (const id of [
    "btnAdd", "feedUrl", "podcastSearch", "podcastSearchClear",
    "podcastSearchStatus", "podcastSearchResults",
  ]) els[id] = new FakeEl(id);
  els.btnAdd.textContent = "添加并拉取";
  els.feedUrl.value = feeds[0];

  const requests: Array<{ url: string; resolve: (v: any) => void; reject: (e: any) => void }> = [];
  const api = {
    addSubscription: vi.fn((url: string) => new Promise((resolve, reject) => {
      requests.push({ url, resolve, reject });
    })),
    searchPodcasts: vi.fn(async () => ({
      ok: true,
      results: feeds.map((feedUrl, i) => ({ feedUrl, title: "节目 " + i, subscribed: i === 2 })),
    })),
  };
  const notify = vi.fn();
  const closeAddSubCard = vi.fn();
  const reloadSubs = vi.fn(async () => {});
  const renderSubs = vi.fn();
  const addedSubscriptionNotice = vi.fn(() => "已添加「节目」并拉取索引");

  const code = [
    section("function setSubscribeButtonBusy(", "/** OPML import controls"),
    section('  const btnAdd = $("btnAdd");', "  bindOpmlControls({ closeAddSubCard });"),
    "bindPodcastSearch({ closeAddSubCard });",
  ].join("\n");
  const deps: Record<string, any> = {
    $: (id: string) => els[id] || null,
    document: { createElement: () => new FakeEl() },
    escapeHtml: (v: unknown) => String(v ?? ""),
    api, notify, closeAddSubCard, reloadSubs, renderSubs, addedSubscriptionNotice,
    openChannelDialog: vi.fn(), openChannelPreview: vi.fn(),
  };
  new Function(...Object.keys(deps), code)(...Object.values(deps));

  const search = async () => {
    els.podcastSearch.value = "节目";
    await els.podcastSearch.emit("keydown", { key: "Enter", preventDefault() {} });
    await flush();
  };
  return {
    els, requests, api, notify, closeAddSubCard, reloadSubs, renderSubs, search,
    button: (i: number) => els.podcastSearchResults.rows[i].button!,
  };
}

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

function expectBusy(btn: FakeEl, label: string) {
  expect(btn.disabled).toBe(true);
  expect(btn.textContent).toBe(label);
  expect(btn.innerHTML).toContain('class="q-spinner"');
  expect(btn.getAttribute("aria-busy")).toBe("true");
}

function expectIdle(btn: FakeEl, label: string) {
  expect(btn.disabled).toBe(false);
  expect(btn.textContent).toBe(label);
  expect(btn.innerHTML).not.toContain("q-spinner");
  expect(btn.getAttribute("aria-busy")).toBeNull();
  expect(btn.classList.contains("is-subscribing")).toBe(false);
}

describe("add subscription waiting feedback", () => {
  it("shows waiting immediately and restores the add button after success", async () => {
    const t = setup();
    const done = t.els.btnAdd.emit("click");
    expectBusy(t.els.btnAdd, "添加中…");
    await t.els.btnAdd.emit("click");
    expect(t.api.addSubscription).toHaveBeenCalledTimes(1);
    expect(t.api.addSubscription).toHaveBeenCalledWith(feeds[0]);

    t.requests[0].resolve({ ok: true });
    await done;
    expect(t.notify).toHaveBeenCalledWith("已添加「节目」并拉取索引", "ok");
    expect(t.els.feedUrl.value).toBe("");
    expect(t.closeAddSubCard).toHaveBeenCalledTimes(1);
    expect(t.reloadSubs).toHaveBeenCalledTimes(1);
    expect(t.renderSubs).toHaveBeenCalledTimes(1);
    expectIdle(t.els.btnAdd, "添加并拉取");
  });

  it.each(["error", "throw"])("restores the add button after %s and allows retry", async (kind) => {
    const t = setup();
    const done = t.els.btnAdd.emit("click");
    expectBusy(t.els.btnAdd, "添加中…");
    if (kind === "error") t.requests[0].resolve({ ok: false, error: "拉取失败" });
    else t.requests[0].reject(new Error("network down"));
    await done;
    expect(t.notify).toHaveBeenCalledWith(expect.any(String), "err");
    expect(t.els.feedUrl.value).toBe(feeds[0]);
    expect(t.closeAddSubCard).not.toHaveBeenCalled();
    expectIdle(t.els.btnAdd, "添加并拉取");

    const retry = t.els.btnAdd.emit("click");
    expectBusy(t.els.btnAdd, "添加中…");
    expect(t.api.addSubscription).toHaveBeenCalledTimes(2);
    t.requests[1].resolve({ ok: true });
    await retry;
    expectIdle(t.els.btnAdd, "添加并拉取");
  });

  it("does not show waiting for an empty URL", async () => {
    const t = setup();
    t.els.feedUrl.value = "  ";
    await t.els.btnAdd.emit("click");
    expect(t.api.addSubscription).not.toHaveBeenCalled();
    expect(t.notify).toHaveBeenCalledWith("请填写 RSS URL", "warn");
    expectIdle(t.els.btnAdd, "添加并拉取");
  });

  it("shows waiting on the clicked search result and then marks it subscribed", async () => {
    const t = setup();
    await t.search();
    const btn = t.button(0);
    const done = btn.emit("click");
    expectBusy(btn, "订阅中…");
    expectIdle(t.button(1), "订阅");
    await btn.emit("click");
    expect(t.api.addSubscription).toHaveBeenCalledTimes(1);

    t.requests[0].resolve({ ok: true });
    await done;
    expect(t.notify).toHaveBeenCalledWith("已添加「节目」并拉取索引", "ok");
    expect(t.button(0).textContent).toBe("已订阅");
    expect(t.button(0).disabled).toBe(true);
    expect(t.button(0).innerHTML).not.toContain("q-spinner");
    expect(t.reloadSubs).toHaveBeenCalledTimes(1);
    expect(t.renderSubs).toHaveBeenCalledTimes(1);
  });

  it.each(["error", "throw"])("restores the search result button after %s", async (kind) => {
    const t = setup();
    await t.search();
    const done = t.button(0).emit("click");
    expectBusy(t.button(0), "订阅中…");
    if (kind === "error") t.requests[0].resolve({ ok: false, error: "订阅失败" });
    else t.requests[0].reject(new Error("network down"));
    await done;
    expect(t.notify).toHaveBeenCalledWith(expect.any(String), "err");
    expectIdle(t.button(0), "订阅");

    const retry = t.button(0).emit("click");
    expectBusy(t.button(0), "订阅中…");
    t.requests[1].resolve({ ok: true });
    await retry;
    expect(t.button(0).textContent).toBe("已订阅");
  });

  it("keeps waiting feedback when another subscription or a new search repaints results", async () => {
    const t = setup();
    await t.search();
    const first = t.button(0).emit("click");
    const second = t.button(1).emit("click");
    t.requests[0].resolve({ ok: true });
    await first;
    expect(t.button(0).textContent).toBe("已订阅");
    expectBusy(t.button(1), "订阅中…");

    await t.search();
    expectBusy(t.button(1), "订阅中…");
    await t.button(1).emit("click");
    expect(t.api.addSubscription).toHaveBeenCalledTimes(2);

    t.requests[1].resolve({ ok: false, error: "订阅失败" });
    await second;
    expectIdle(t.button(1), "订阅");
    expect(t.button(2).textContent).toBe("已订阅");
    expect(t.button(2).disabled).toBe(true);
  });
});
