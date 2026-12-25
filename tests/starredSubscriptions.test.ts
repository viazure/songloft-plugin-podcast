import * as fs from "node:fs";
import * as path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { deleteSubscriptions } from "../src/refresh";
import {
  __resetStorageLocksForTests,
  defaultHistoryIndexFields,
  loadSubscriptions,
  saveSubscriptions,
  setSubscriptionStar,
  setSubscriptionsStar,
  type Subscription,
} from "../src/store";
import { updateSubscriptionGroups } from "../src/refresh";
import { starredSubs } from "../ui/lib/subGroups.js";

type Bag = Record<string, unknown>;

function installStorage() {
  __resetStorageLocksForTests();
  const bag: Bag = {};
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return bag[key];
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
    },
    log: { info() {}, warn() {}, error() {} },
  };
  return bag;
}

function stub(
  id: string,
  url: string,
  title: string,
  opts: { group?: string | null; starredAt?: number | null } = {}
): Subscription {
  const now = Date.now();
  return {
    id,
    url,
    title,
    author: null,
    description: null,
    coverUrl: null,
    createdAt: now,
    updatedAt: now,
    lastSuccessAt: null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: 0,
    truncated: false,
    ...defaultHistoryIndexFields(),
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: opts.group ?? null,
    starredAt: opts.starredAt ?? null,
    episodes: [],
  };
}

describe("starred subscriptions", () => {
  beforeEach(() => {
    installStorage();
  });

  it("sets and clears starredAt", async () => {
    await saveSubscriptions([stub("a", "https://a.example/feed.xml", "A")]);
    const starred = await setSubscriptionStar("a", true);
    expect(starred.ok).toBe(true);
    expect(await loadSubscriptions()).toMatchObject([
      { id: "a", starredAt: expect.any(Number) },
    ]);

    await setSubscriptionStar("a", false);
    expect((await loadSubscriptions())[0].starredAt).toBeNull();
  });

  it("batch star fills only unstarred channels and keeps existing timestamps", async () => {
    await saveSubscriptions([
      stub("a", "https://a.example/feed.xml", "A", { starredAt: 100 }),
      stub("b", "https://b.example/feed.xml", "B"),
      stub("c", "https://c.example/feed.xml", "C"),
    ]);
    const r = await setSubscriptionsStar(["a", "b"], true);
    expect(r).toMatchObject({ ok: true, updated: 1 });
    const afterStar = await loadSubscriptions();
    expect(afterStar.find((s) => s.id === "a")?.starredAt).toBe(100);
    expect(afterStar.find((s) => s.id === "b")?.starredAt).toBeGreaterThan(0);
    expect(afterStar.find((s) => s.id === "c")?.starredAt).toBeNull();

    await setSubscriptionsStar(["a", "b", "c"], false);
    expect((await loadSubscriptions()).every((s) => s.starredAt === null)).toBe(true);
  });

  it("star and group are independent", async () => {
    await saveSubscriptions([
      stub("a", "https://a.example/feed.xml", "A", { starredAt: 500, group: "科技" }),
    ]);
    await updateSubscriptionGroups(["a"], "闲谈");
    let [sub] = await loadSubscriptions();
    expect(sub.group).toBe("闲谈");
    expect(sub.starredAt).toBe(500);

    await setSubscriptionStar("a", true);
    [sub] = await loadSubscriptions();
    expect(sub.group).toBe("闲谈");
    expect(sub.starredAt).toBe(500);
  });

  it("deleting a subscription drops its star with the record", async () => {
    await saveSubscriptions([
      stub("a", "https://a.example/feed.xml", "A", { starredAt: 100 }),
      stub("b", "https://b.example/feed.xml", "B", { starredAt: 200 }),
    ]);
    const r = await deleteSubscriptions(["a"]);
    expect(r.ok).toBe(true);
    const left = await loadSubscriptions();
    expect(left.map((s) => s.id)).toEqual(["b"]);
    expect(left[0].starredAt).toBe(200);
  });

  it("sorts newest star first and ignores group filters", () => {
    const sorted = starredSubs([
      stub("a", "https://a/feed.xml", "A", { starredAt: 100, group: "科技" }),
      stub("b", "https://b/feed.xml", "B", { starredAt: 300, group: "闲谈" }),
      stub("c", "https://c/feed.xml", "C"),
      stub("d", "https://d/feed.xml", "D", { starredAt: 200 }),
    ]);
    expect(sorted.map((s) => s.id)).toEqual(["b", "d", "a"]);
  });

  it("places star menu before 设置分组 and uses the required wording", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    expect(src).toContain('"取消星标"');
    expect(src).toContain('"星标"');
    expect(src.indexOf('key: typeof s.starredAt')).toBeGreaterThan(-1);
    expect(src.indexOf('key: typeof s.starredAt')).toBeLessThan(
      src.indexOf('key: "set-group"')
    );
  });

  it("sizes star rail covers at 72px with no 2px left inset", () => {
    const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");
    const itemRule = css.match(/\.subs-star-strip__item\s*\{([^}]*)\}/)?.[1] || "";
    expect(itemRule).toContain("width: 72px");
    expect(itemRule).toContain("height: 72px");
    const stripRule = css.match(/\.subs-star-strip\s*\{([^}]*)\}/)?.[1] || "";
    expect(stripRule).toMatch(/padding:\s*0\s+0\s+10px/);
    expect(stripRule).not.toMatch(/padding:\s*0\s+2px/);
  });

  it("star rail has no corner unstar control; cancel star stays on more-menu / multi-select", () => {
    const js = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");
    expect(js).not.toContain("subs-star-strip__unstar");
    expect(js).not.toContain("data-star-remove");
    expect(css).not.toContain(".subs-star-strip__unstar");
    expect(js).toContain('data-star-open="${id}"');
    expect(js).toContain('"取消星标"');
    expect(js).toContain("btnSubsStarSelected");
  });

  it("star rail shows only when compact, starred, and not searching", () => {
    const js = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    expect(js).toContain("shouldShowStarredSections");
    expect(js).toContain('subsLayout === "compact"');
    expect(js).toContain("!subQuery.trim()");
    expect(js).toContain("paintAllSubsTitle");
    expect(js).toContain("所有订阅");
    expect(js).toContain("星标订阅");
    // The 「所有订阅」 bar no longer follows the star-rail condition.
    const paintIdx = js.indexOf("function paintAllSubsTitle");
    const paintEnd = js.indexOf("\n}", paintIdx);
    expect(js.slice(paintIdx, paintEnd)).not.toContain("shouldShowStarredSections");
    expect(js.slice(paintIdx, paintEnd)).toContain("shouldShowAllSubsBar");
  });

  it("所有订阅 bar stays visible whenever subscriptions exist (any layout, stars, search)", () => {
    const js = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    expect(js).toContain("function shouldShowAllSubsBar(all)");
    expect(js).toMatch(
      /function shouldShowAllSubsBar\(all\)\s*\{\s*return Array\.isArray\(all\)\s*&&\s*all\.length > 0;/
    );
    const paintIdx = js.indexOf("function paintAllSubsTitle");
    const paintEnd = js.indexOf("\n}", paintIdx);
    const paint = js.slice(paintIdx, paintEnd);
    expect(paint).toContain('$("subsAllBar")');
    expect(paint).toContain("!shouldShowAllSubsBar(all)");
  });

  it("DOM order: star strip, 所有订阅 bar/title, then group chips (chips sit under the title)", () => {
    const html = fs.readFileSync(path.join(process.cwd(), "static/index.html"), "utf8");
    const search = html.indexOf('id="subSearch"');
    const rail = html.indexOf('id="subsStarStrip"');
    const allBar = html.indexOf('id="subsAllBar"');
    const allTitle = html.indexOf('id="subsAllTitle"');
    const chips = html.indexOf('id="subsGroupChips"');
    const select = html.indexOf('id="subsSelectBar"');
    const list = html.indexOf('id="subList"');
    expect(search).toBeGreaterThan(-1);
    expect(rail).toBeGreaterThan(search);
    expect(allBar).toBeGreaterThan(rail);
    expect(allTitle).toBeGreaterThan(allBar);
    expect(allTitle).toBeLessThan(chips);
    expect(chips).toBeGreaterThan(allTitle);
    expect(select).toBeGreaterThan(chips);
    expect(list).toBeGreaterThan(select);
    expect(html).toContain(">所有订阅<");
    expect(html).toContain('id="btnSubsStarSelected"');
  });

  it("sort entry lives at the right of the 所有订阅 bar, not in the toolbar", () => {
    const html = fs.readFileSync(path.join(process.cwd(), "static/index.html"), "utf8");
    const toolbarStart = html.indexOf('<div class="toolbar">');
    const toolbarEnd = html.indexOf("</div>", html.indexOf('id="btnOpenAddSub"'));
    const toolbar = html.slice(toolbarStart, toolbarEnd);
    expect(toolbar).not.toContain('data-more-wrap="subs-sort"');
    expect(toolbar).not.toContain('id="btnSubsSort"');
    const barStart = html.indexOf('id="subsAllBar"');
    const barEnd = html.indexOf('id="subsGroupChips"');
    const bar = html.slice(barStart, barEnd);
    expect(bar).toContain('data-more-wrap="subs-sort"');
    expect(bar).toContain('id="btnSubsSort"');
    expect(bar).toContain('id="subsSortMenu"');
    // Folder (manage groups) sits in the same row, left of the sort entry.
    expect(bar).toContain('id="btnSubsManageGroups"');
    expect(bar.indexOf('id="btnSubsManageGroups"')).toBeLessThan(bar.indexOf('id="btnSubsSort"'));
    expect(bar).toContain('data-icon="folder"');
    // Title then controls (left title, right controls).
    expect(bar.indexOf('id="subsAllTitle"')).toBeLessThan(bar.indexOf('id="btnSubsSort"'));
  });

  it("separates 完成排序 from the sort options with a brand-purple, check-free row", () => {
    const js = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");
    const menuFn = js.slice(
      js.indexOf("function syncSubsSortUi()"),
      js.indexOf("function setSubsSorting(")
    );
    const optionsTemplate = menuFn.slice(
      menuFn.indexOf("const options"),
      menuFn.indexOf("const done")
    );
    const doneTemplate = menuFn.slice(
      menuFn.indexOf("const done"),
      menuFn.indexOf("menu.innerHTML")
    );
    // Only the sorting-mode branch adds the separator, and it sits above 完成排序.
    expect(optionsTemplate).not.toContain('<div class="sep"></div>');
    expect(doneTemplate).toContain("subsSorting");
    expect(doneTemplate).toContain(': "";');
    expect(doneTemplate).toContain('<div class="sep"></div>');
    expect(doneTemplate.indexOf('<div class="sep"></div>')).toBeLessThan(
      doneTemplate.indexOf("data-sort-done")
    );
    // 完成排序 is brand purple and keeps an empty check column (no checkmark).
    expect(doneTemplate).toContain('class="brand-text" data-sort-done');
    expect(doneTemplate).toContain(
      '<span class="more-menu__check"></span><span>完成排序</span>'
    );
    expect(doneTemplate).not.toContain('icon("check"');
    const brandRule =
      css.match(/\.more-menu button\.brand-text\s*\{([^}]*)\}/)?.[1] || "";
    expect(brandRule).toContain("color: var(--brand)");
  });

  it("sort button reuses the slim arrowUpDown glyph with a plain, backgroundless style", () => {
    const html = fs.readFileSync(path.join(process.cwd(), "static/index.html"), "utf8");
    const icons = fs.readFileSync(path.join(process.cwd(), "ui/lib/icons.js"), "utf8");
    const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");
    // arrowUpDown is the side-by-side pair: left arrow up, right arrow down.
    const upDown =
      icons.match(/arrowUpDown:\s*'([^']*)'/)?.[1] || "";
    expect(upDown).toContain('<path d="m21 16-4 4-4-4"></path>');
    expect(upDown).toContain('<path d="M17 20V4"></path>');
    expect(upDown).toContain('<path d="m3 8 4-4 4 4"></path>');
    expect(upDown).toContain('<path d="M7 4v16"></path>');
    const sortId = html.indexOf('id="btnSubsSort"');
    const btn = html.slice(html.lastIndexOf("<button", sortId), html.indexOf("</button>", sortId));
    expect(btn).toContain('data-icon="arrowUpDown"');
    expect(btn).toContain("icon-btn--plain");
    expect(btn).not.toContain('data-icon="arrowDownWideNarrow"');
    // The dedicated class removes the grey tile on default, hover and sort mode,
    // while the base .icon-btn still supplies the 32px tap target.
    const plainRule =
      css.match(/\.icon-btn--plain,\s*\.icon-btn--plain:hover,\s*\.icon-btn--plain\.is-on\s*\{([^}]*)\}/)?.[1] || "";
    expect(plainRule).toContain("background: transparent");
    expect(css).toMatch(/\.icon-btn--plain\s*\{\s*color:\s*var\(--muted\);/);
    expect(css).toMatch(/\.icon-btn--plain:hover\s*\{\s*color:\s*var\(--text\);/);
    expect(css).toMatch(/\.icon-btn--plain\.is-on\s*\{\s*color:\s*var\(--brand\);/);
  });

  it("large layout paints a display-only bottom-left star badge on starred covers", () => {
    const js = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");
    expect(js).toContain("sub-card__star-badge");
    expect(js).toContain('title="已星标"');
    expect(js).toContain('aria-hidden="true"');
    expect(js).toMatch(/const isStarred = typeof s\.starredAt === "number" && s\.starredAt > 0/);
    expect(js).toMatch(/subCoverHtml\(s\) \+\s*\n\s*starBadge/);
    const badgeRule =
      css.match(/\.sub-grid\.is-large \.sub-card__star-badge\s*\{([^}]*)\}/)?.[1] || "";
    expect(badgeRule).toContain("pointer-events: none");
    expect(badgeRule).toContain("left: 6px");
    expect(badgeRule).toContain("bottom: 6px");
    expect(badgeRule).toContain("border-radius: var(--badge-radius)");
    expect(badgeRule).toMatch(/display:\s*inline-flex/);
    const hiddenRule = css.match(/\.sub-card__star-badge\s*\{([^}]*)\}/)?.[1] || "";
    expect(hiddenRule).toContain("display: none");
    expect(css).toMatch(
      /\.sub-grid\.is-large \.sub-card__star-badge \.ico svg\s*\{[^}]*fill:\s*currentColor/
    );
  });

  it("compact list shows a star badge on the right, before 常听", () => {
    const js = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");
    expect(js).toContain('class="sub-card__star"');
    expect(js).toMatch(/starLabel \+\s*\n\s*frequentLabel \+\s*\n\s*more/);
    const rule = css.match(/\.sub-card__star\s*\{([^}]*)\}/)?.[1] || "";
    expect(rule).toContain("height: 20px");
    expect(rule).toContain("width: 20px");
    expect(rule).toContain("border-radius: var(--badge-radius)");
    expect(css).toMatch(/\.sub-grid\.is-large \.sub-card__star\s*\{\s*display:\s*none/);
  });

  it("shows only one of star and 常听, and star wins", () => {
    const js = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    expect(js).toContain("const isFrequent = s.frequent === true && !isStarred;");
  });

  it("syncSubsLayoutUi refreshes star rail / 所有订阅 when layout flips", () => {
    const js = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    const syncIdx = js.indexOf("function syncSubsLayoutUi()");
    const paintInSync = js.indexOf("paintStarStrip(getData().subs || [])", syncIdx);
    const syncEnd = js.indexOf("\nexport function applySubsLayoutSetting", syncIdx);
    expect(syncIdx).toBeGreaterThan(-1);
    expect(paintInSync).toBeGreaterThan(syncIdx);
    expect(paintInSync).toBeLessThan(syncEnd);
  });
});
