import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  __resetStorageLocksForTests,
  defaultHistoryIndexFields,
  loadSubscriptions,
  loadSubscriptionsDeduped,
  saveSubscriptions,
  upsertSubscription,
  type Subscription,
} from "../src/store";

function subscription(id: string, title: string, patch: Partial<Subscription> = {}): Subscription {
  return {
    id,
    url: `https://example.com/${id}.xml`,
    title,
    author: null,
    description: null,
    coverUrl: null,
    createdAt: 1,
    updatedAt: 1,
    lastSuccessAt: null,
    rssEtag: null,
    rssLastModified: null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: 0,
    truncated: false,
    ...defaultHistoryIndexFields(),
    feedEpisodeCount: 0,
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    starredAt: null,
    episodes: [],
    ...patch,
  };
}

describe("subscription storage serialisation", () => {
  let bag: Record<string, unknown>;
  let writingSubscriptions: number;

  beforeEach(() => {
    bag = {};
    writingSubscriptions = 0;
    (globalThis as unknown as { songloft: unknown }).songloft = {
      storage: {
        async get(key: string) {
          if (key === "subscriptions" && writingSubscriptions > 0) {
            throw new SyntaxError("subscription file is midway through a non-atomic write");
          }
          const value = bag[key];
          return value === undefined ? null : JSON.parse(JSON.stringify(value));
        },
        async set(key: string, value: unknown) {
          if (key === "subscriptions") {
            writingSubscriptions += 1;
            await new Promise((r) => setTimeout(r, 5));
            bag[key] = JSON.parse(JSON.stringify(value));
            writingSubscriptions -= 1;
          } else {
            bag[key] = value;
          }
        },
        async delete(key: string) {
          delete bag[key];
        },
        async keys() {
          return Object.keys(bag);
        },
      },
      log: { info() {}, warn() {}, error() {} },
    };
    __resetStorageLocksForTests();
  });

  afterEach(() => {
    __resetStorageLocksForTests();
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("serialises concurrent upserts instead of losing one subscription", async () => {
    await saveSubscriptions([subscription("seed", "Seed")]);

    await Promise.all([
      upsertSubscription(subscription("a", "A")),
      upsertSubscription(subscription("b", "B")),
    ]);

    const ids = (await loadSubscriptions()).map((s) => s.id).sort();
    expect(ids).toEqual(["a", "b", "seed"]);
  });

  it("lets reads wait for an in-flight write instead of returning an empty list", async () => {
    await saveSubscriptions([subscription("seed", "Seed")]);

    const pending = upsertSubscription(subscription("a", "A"));
    for (let i = 0; i < 40 && writingSubscriptions === 0; i += 1) {
      await new Promise((r) => setTimeout(r, 1));
    }
    expect(writingSubscriptions).toBeGreaterThan(0);

    const during = await loadSubscriptions();
    expect(during.map((s) => s.id).sort()).toEqual(["a", "seed"]);
    await pending;
  });

  it("does not turn malformed subscription JSON into an empty list", async () => {
    bag.subscriptions = '[{"id":"broken"';
    await expect(loadSubscriptions()).rejects.toThrow();
  });

  it("awaits duplicate-collapse persistence before releasing the store lock", async () => {
    await saveSubscriptions([
      subscription("old", "Same Show", { author: "A", episodeCount: 3 }),
      subscription("new", "Same Show", { author: "A", episodeCount: 10, lastSuccessAt: 2 }),
    ]);

    const kept = await loadSubscriptionsDeduped();
    expect(kept.map((s) => s.id)).toEqual(["new"]);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["new"]);
  });
});
