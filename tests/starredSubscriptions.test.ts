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

  it("renders a separate unstar badge after the cover button", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    const openIdx = src.indexOf('data-star-open="${id}"');
    const closeIdx = src.indexOf("`</button>` +", openIdx);
    const removeIdx = src.indexOf('data-star-remove="${id}"');
    expect(openIdx).toBeGreaterThan(-1);
    expect(closeIdx).toBeGreaterThan(openIdx);
    expect(removeIdx).toBeGreaterThan(closeIdx);
    expect(src).toMatch(/data-star-remove="\$\{id\}"[\s\S]*?aria-label="取消星标"/);
    expect(src).toContain('title="取消星标"');
    expect(src).toContain("starSubscription(id, false)");
  });

  it("renders the star rail between search and group chips", () => {
    const html = fs.readFileSync(path.join(process.cwd(), "static/index.html"), "utf8");
    const search = html.indexOf('id="subSearch"');
    const rail = html.indexOf('id="subsStarStrip"');
    const chips = html.indexOf('id="subsGroupChips"');
    expect(search).toBeGreaterThan(-1);
    expect(rail).toBeGreaterThan(search);
    expect(chips).toBeGreaterThan(rail);
    expect(html).toContain('id="btnSubsStarSelected"');
  });
});
