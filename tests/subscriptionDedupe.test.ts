import { describe, expect, it } from "vitest";
import { dedupeSubscriptionList, preferSubscription } from "../src/subscriptionDedupe";
import { defaultHistoryIndexFields, type Subscription } from "../src/store";

function sub(partial: Partial<Subscription> & { id: string; url: string; title: string }): Subscription {
  return {
    author: partial.author ?? null,
    description: null,
    coverUrl: null,
    createdAt: partial.createdAt ?? 1,
    updatedAt: partial.updatedAt ?? 1,
    lastSuccessAt: partial.lastSuccessAt ?? null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: partial.episodeCount ?? 0,
    truncated: false,
    ...defaultHistoryIndexFields(),
    skipIntroSec: partial.skipIntroSec ?? 0,
    skipOutroSec: partial.skipOutroSec ?? 0,
    episodes: [],
    ...partial,
  };
}

describe("dedupeSubscriptionList", () => {
  it("collapses www / http variants of the same feed URL", () => {
    const { list, removedIds } = dedupeSubscriptionList([
      sub({
        id: "a",
        url: "http://www.example.com/feed.xml",
        title: "Show",
        episodeCount: 2,
      }),
      sub({
        id: "b",
        url: "https://example.com/feed.xml",
        title: "Show",
        episodeCount: 10,
        skipIntroSec: 30,
      }),
    ]);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe("b");
    expect(list[0].skipIntroSec).toBe(30);
    expect(removedIds).toEqual(["a"]);
  });

  it("collapses Key Change-style mirror paths by title", () => {
    const { list, removedIds } = dedupeSubscriptionList([
      sub({
        id: "old",
        url: "https://keychange.xyz/feed/audio.xml",
        title: "周末变奏 Key Change",
        author: "Fangzhou",
        episodeCount: 3,
      }),
      sub({
        id: "new",
        url: "https://keychange.xyz/episodes/feed.xml",
        title: "周末变奏 Key Change",
        author: "Fangzhou",
        episodeCount: 40,
        lastSuccessAt: 200,
      }),
    ]);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe("new");
    expect(removedIds).toContain("old");
  });

  it("keeps different shows with the same title when authors differ", () => {
    const { list } = dedupeSubscriptionList([
      sub({ id: "1", url: "https://a.example/feed", title: "Daily", author: "A", episodeCount: 1 }),
      sub({ id: "2", url: "https://b.example/feed", title: "Daily", author: "B", episodeCount: 1 }),
    ]);
    expect(list).toHaveLength(2);
  });
});

describe("preferSubscription", () => {
  it("prefers more episodes", () => {
    const a = sub({ id: "a", url: "https://x/a", title: "T", episodeCount: 1 });
    const b = sub({ id: "b", url: "https://x/b", title: "T", episodeCount: 9 });
    expect(preferSubscription(a, b).id).toBe("b");
  });
});
