import { beforeEach, describe, expect, it } from "vitest";
import { updateSubscriptionSkip } from "../src/refresh";
import {
  clampSkipSec,
  defaultHistoryIndexFields,
  loadSubscriptions,
  MAX_SKIP_SEC,
  normalizeChapters,
  publicSubscription,
  upsertSubscription,
  type Subscription,
} from "../src/store";

type Bag = Record<string, unknown>;

function installStorage() {
  const bag: Bag = {};
  (globalThis as { songloft?: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return bag[key] ?? null;
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
    },
    log: { info() {}, warn() {}, error() {} },
  };
  return bag;
}

function baseSub(partial: Partial<Subscription> = {}): Subscription {
  return {
    id: "sub-1",
    url: "https://feed.example.com/show.xml",
    title: "Show",
    author: null,
    description: null,
    coverUrl: null,
    createdAt: 1,
    updatedAt: 1,
    lastSuccessAt: null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: 0,
    truncated: false,
    ...defaultHistoryIndexFields(),
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    episodes: [],
    ...partial,
  };
}

describe("clampSkipSec / normalizeChapters", () => {
  it("clamps skip seconds", () => {
    expect(clampSkipSec(-1)).toBe(0);
    expect(clampSkipSec(12.4)).toBe(12);
    expect(clampSkipSec(MAX_SKIP_SEC + 1)).toBe(MAX_SKIP_SEC);
  });

  it("normalizes chapters: sort, dedupe, cap title", () => {
    const long = "x".repeat(200);
    const chapters = normalizeChapters([
      { startSec: 90, title: "B" },
      { startSec: 30, title: long },
      { startSec: 90, title: "B2" },
      { startSec: -1, title: "bad" },
    ]);
    expect(chapters).toHaveLength(2);
    expect(chapters![0].startSec).toBe(30);
    expect(chapters![0].title.length).toBeLessThanOrEqual(121);
    expect(chapters![1]).toEqual({ startSec: 90, title: "B" });
  });
});

describe("subscription skip fields", () => {
  beforeEach(() => {
    installStorage();
  });

  it("defaults missing skip fields to 0 on load and publicSubscription", async () => {
    const bag = installStorage();
    // Legacy row without skip fields.
    bag.subscriptions = [
      {
        id: "legacy",
        url: "https://feed.example.com/legacy.xml",
        title: "Legacy",
        episodes: [],
      },
    ];
    const list = await loadSubscriptions();
    expect(list[0].skipIntroSec).toBe(0);
    expect(list[0].skipOutroSec).toBe(0);
    const pub = publicSubscription(list[0]);
    expect(pub.skipIntroSec).toBe(0);
    expect(pub.skipOutroSec).toBe(0);
  });

  it("updateSubscriptionSkip persists without refetching", async () => {
    await upsertSubscription(baseSub({ skipIntroSec: 0, skipOutroSec: 0 }));
    const r = await updateSubscriptionSkip("sub-1", { skipIntroSec: 90, skipOutroSec: 30 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.subscription.skipIntroSec).toBe(90);
    expect(r.subscription.skipOutroSec).toBe(30);
    const again = await loadSubscriptions();
    expect(again[0].skipIntroSec).toBe(90);
    expect(again[0].skipOutroSec).toBe(30);
  });

  it("caps oversized skip values on write", async () => {
    await upsertSubscription(baseSub());
    const r = await updateSubscriptionSkip("sub-1", {
      skipIntroSec: 9999,
      skipOutroSec: -5,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.subscription.skipIntroSec).toBe(MAX_SKIP_SEC);
    expect(r.subscription.skipOutroSec).toBe(0);
  });
});
