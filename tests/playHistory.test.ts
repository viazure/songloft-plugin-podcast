import { beforeEach, describe, expect, it } from "vitest";
import {
  clearHistory,
  loadHistory,
  MAX_HISTORY,
  recordHistory,
  removeHistoryEntry,
  saveSubscriptions,
  touchHistoryProgress,
} from "../src/store";

type Bag = Record<string, unknown>;

function installStorage() {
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
  };
  return bag;
}

function entry(n: number, at = 1000 + n) {
  return {
    feedUrl: `https://example.com/feed${n}.xml`,
    guid: `guid-${n}`,
    title: `Ep ${n}`,
    showTitle: `Show ${n}`,
    playedAt: at,
    positionSec: 0,
  };
}

describe("play history", () => {
  beforeEach(() => installStorage());

  it("records an entry and reads it back", async () => {
    const list = await recordHistory(entry(1));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: "Ep 1", showTitle: "Show 1" });

    const loaded = await loadHistory();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].guid).toBe("guid-1");
  });

  it("keeps the newest first", async () => {
    await recordHistory(entry(1, 100));
    await recordHistory(entry(2, 300));
    await recordHistory(entry(3, 200));

    const loaded = await loadHistory();
    expect(loaded.map((h) => h.guid)).toEqual(["guid-2", "guid-3", "guid-1"]);
  });

  it("replaying an episode moves it to the top instead of duplicating", async () => {
    await recordHistory(entry(1, 100));
    await recordHistory(entry(2, 200));
    await recordHistory({ ...entry(1, 300) });

    const loaded = await loadHistory();
    expect(loaded).toHaveLength(2);
    expect(loaded[0].guid).toBe("guid-1");
    expect(loaded[0].playedAt).toBe(300);
  });

  it("keeps metadata when a later record omits it", async () => {
    await recordHistory({ ...entry(1), coverUrl: "https://cdn/x.jpg", durationSec: 600 });
    await recordHistory({ feedUrl: entry(1).feedUrl, guid: "guid-1", playedAt: 2000 });

    const [first] = await loadHistory();
    expect(first.coverUrl).toBe("https://cdn/x.jpg");
    expect(first.durationSec).toBe(600);
  });

  it("caps the list at MAX_HISTORY", async () => {
    for (let i = 0; i < MAX_HISTORY + 25; i++) {
      await recordHistory(entry(i, 1000 + i));
    }
    const loaded = await loadHistory();
    expect(loaded).toHaveLength(MAX_HISTORY);
    // Newest kept.
    expect(loaded[0].guid).toBe(`guid-${MAX_HISTORY + 24}`);
  });

  it("ignores entries without identity", async () => {
    expect(await recordHistory({ feedUrl: "", guid: "", title: "x" })).toHaveLength(0);
    expect(await recordHistory({ feedUrl: "https://a", guid: "", title: "x" })).toHaveLength(0);
  });

  it("updates progress fields without reordering", async () => {
    await recordHistory(entry(1, 100));
    await recordHistory(entry(2, 200));

    await touchHistoryProgress(entry(1).feedUrl, "guid-1", {
      positionSec: 42,
      completed: false,
    });

    const loaded = await loadHistory();
    expect(loaded.map((h) => h.guid)).toEqual(["guid-2", "guid-1"]);
    const target = loaded.find((h) => h.guid === "guid-1");
    expect(target?.positionSec).toBe(42);
    expect(target?.completed).toBe(false);
  });

  it("touch on an unknown episode does not create a row", async () => {
    await touchHistoryProgress("https://nope.example/f.xml", "missing", { positionSec: 10 });
    expect(await loadHistory()).toEqual([]);
  });

  it("removes one entry", async () => {
    await recordHistory(entry(1, 100));
    await recordHistory(entry(2, 200));

    const left = await removeHistoryEntry(entry(1).feedUrl, "guid-1");
    expect(left.map((h) => h.guid)).toEqual(["guid-2"]);
    expect(await loadHistory()).toHaveLength(1);
  });

  it("clears everything", async () => {
    await recordHistory(entry(1, 100));
    await recordHistory(entry(2, 200));
    await clearHistory();
    expect(await loadHistory()).toEqual([]);
  });

  it("drops malformed stored rows instead of throwing", async () => {
    const bag = installStorage();
    bag.play_history = [
      { feedUrl: "", guid: "x" },
      { feedUrl: "https://ok.example/f.xml", guid: "g", title: "Kept", playedAt: 5 },
      "not an object",
    ];
    const loaded = await loadHistory();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].title).toBe("Kept");
  });

  it("normalises feed urls so the same feed matches", async () => {
    await recordHistory({ ...entry(1), feedUrl: "https://Example.com/feed.xml" });
    await recordHistory({ ...entry(1), feedUrl: "https://example.com/feed.xml", playedAt: 2000 });
    const loaded = await loadHistory();
    expect(loaded).toHaveLength(1);
  });


  it("does not let null, empty, or non-absolute covers overwrite a stored episode cover", async () => {
    await recordHistory({ ...entry(1), coverUrl: "https://cdn.example/ep.jpg" });

    await recordHistory({ feedUrl: entry(1).feedUrl, guid: "guid-1", coverUrl: null, playedAt: 2000 });
    expect((await loadHistory())[0].coverUrl).toBe("https://cdn.example/ep.jpg");

    await recordHistory({ feedUrl: entry(1).feedUrl, guid: "guid-1", coverUrl: "", playedAt: 3000 });
    expect((await loadHistory())[0].coverUrl).toBe("https://cdn.example/ep.jpg");

    await recordHistory({
      feedUrl: entry(1).feedUrl,
      guid: "guid-1",
      coverUrl: "/relative.png",
      playedAt: 4000,
    });
    expect((await loadHistory())[0].coverUrl).toBe("https://cdn.example/ep.jpg");
  });

  it("accepts a later valid episode cover and still starts from null when nothing usable exists", async () => {
    await recordHistory({ ...entry(1), coverUrl: null });
    expect((await loadHistory())[0].coverUrl).toBeNull();

    await recordHistory({
      feedUrl: entry(1).feedUrl,
      guid: "guid-1",
      coverUrl: "https://cdn.example/new.jpg",
      playedAt: 2000,
    });
    expect((await loadHistory())[0].coverUrl).toBe("https://cdn.example/new.jpg");
  });
});

describe("history title backfill", () => {
  beforeEach(() => installStorage());

  it("lets a later real title replace a stored Untitled", async () => {
    const feedUrl = "https://example.com/feed.xml";
    await recordHistory({ feedUrl, guid: "g", title: "Untitled", playedAt: 1 });
    await recordHistory({ feedUrl, guid: "g", title: "Real Title", playedAt: 2 });
    expect((await loadHistory())[0].title).toBe("Real Title");
  });

  it("fills Untitled titles from the subscription index and persists them", async () => {
    const bag = installStorage();
    const feedUrl = "https://feed.xyzfm.space/m3dda867gh7j";
    const guid = "6aa41efc492687f6aad88f7f";
    const title = "No.233 单口｜手机为什么要折叠？Apple 为什么要「跟风」？";
    bag["play_history"] = [
      {
        feedUrl,
        guid,
        title: "Untitled",
        showTitle: "",
        coverUrl: null,
        playedAt: 1,
        positionSec: 0,
        completed: true,
        songId: 6574,
      },
    ];
    await saveSubscriptions([
      {
        id: "san",
        url: feedUrl,
        title: "三五环",
        author: null,
        coverUrl: "https://cdn/show.jpg",
        createdAt: 1,
        updatedAt: 1,
        lastSuccessAt: 1,
        lastError: null,
        lastSkippedNonAudio: 0,
        episodeCount: 1,
        truncated: false,
        episodes: [
          {
            title,
            guid,
            guidSource: "rss",
            pubDate: null,
            pubDateMs: null,
            durationSec: 3600,
            coverUrl: "https://cdn/ep.jpg",
            enclosureUrl: "https://cdn/ep.mp3",
            dedupKey: "dk",
          },
        ],
      },
    ]);
    const loaded = await loadHistory();
    expect(loaded[0]).toMatchObject({
      title,
      showTitle: "三五环",
      coverUrl: "https://cdn/ep.jpg",
    });
    const stored = bag["play_history"] as Array<{ title: string }>;
    expect(stored[0].title).toBe(title);
  });

  it("heals showTitle that was stored as the channel author", async () => {
    const bag = installStorage();
    const feedUrl = "https://example.com/zhongqing.xml";
    bag["play_history"] = [
      {
        feedUrl,
        guid: "ep-1",
        title: "某一集",
        showTitle: "重轻",
        coverUrl: "https://cdn/ep.jpg",
        playedAt: 1,
        positionSec: 10,
        completed: false,
        songId: 1,
      },
    ];
    await saveSubscriptions([
      {
        id: "zq",
        url: feedUrl,
        title: "不在场",
        author: "重轻",
        coverUrl: "https://cdn/show.jpg",
        createdAt: 1,
        updatedAt: 1,
        lastSuccessAt: 1,
        lastError: null,
        lastSkippedNonAudio: 0,
        episodeCount: 1,
        truncated: false,
        episodes: [
          {
            title: "某一集",
            guid: "ep-1",
            guidSource: "rss",
            pubDate: null,
            pubDateMs: null,
            durationSec: 3600,
            coverUrl: "https://cdn/ep.jpg",
            enclosureUrl: "https://cdn/ep.mp3",
            dedupKey: "dk1",
          },
        ],
      },
    ]);
    const loaded = await loadHistory();
    expect(loaded[0].showTitle).toBe("不在场");
    const stored = bag["play_history"] as Array<{ showTitle: string }>;
    expect(stored[0].showTitle).toBe("不在场");
  });
});
describe("history sticky completed (P1-2 / P2)", () => {
  beforeEach(() => installStorage());
  const feedUrl = "https://example.com/feed1.xml";

  it("max-mode completed:false does not clear sticky completed when duration is unknown", async () => {
    await recordHistory({ ...entry(1), positionSec: 931, durationSec: null, completed: true });
    await touchHistoryProgress(feedUrl, "guid-1", {
      positionSec: 931,
      completed: false,
      mode: "max",
    });
    const [h] = await loadHistory();
    expect(h.durationSec).toBeNull();
    expect(h.completed).toBe(true);
  });

  it("max-mode mid-track flush without a flag keeps sticky completed (unknown duration)", async () => {
    await recordHistory({ ...entry(1), positionSec: 931, durationSec: null, completed: true });
    await touchHistoryProgress(feedUrl, "guid-1", { positionSec: 400, mode: "max" });
    const [h] = await loadHistory();
    expect(h.completed).toBe(true);
  });

  it("explicit replay (seek mode, position 0, completed:false) clears completed and rewinds", async () => {
    await recordHistory({ ...entry(1), positionSec: 600, durationSec: 600, completed: true });
    await touchHistoryProgress(feedUrl, "guid-1", {
      positionSec: 0,
      completed: false,
      mode: "seek",
    });
    let [h] = await loadHistory();
    expect(h.completed).toBe(false);
    expect(h.positionSec).toBe(0);

    // Afterwards the replay's own mid-track progress is what the row follows.
    await touchHistoryProgress(feedUrl, "guid-1", { positionSec: 45 });
    [h] = await loadHistory();
    expect(h.positionSec).toBe(45);
    expect(h.completed).toBe(false);
  });

  it("seek mode without a flag clears completed unless the new position is near the end", async () => {
    await recordHistory({ ...entry(1), positionSec: 600, durationSec: 600, completed: true });
    await touchHistoryProgress(feedUrl, "guid-1", { positionSec: 120, mode: "seek" });
    let [h] = await loadHistory();
    expect(h.completed).toBe(false);

    await touchHistoryProgress(feedUrl, "guid-1", { positionSec: 599, mode: "seek" });
    [h] = await loadHistory();
    expect(h.completed).toBe(true);
  });

  it("completed:true still marks the history row done", async () => {
    await recordHistory({ ...entry(1), positionSec: 10, durationSec: null });
    await touchHistoryProgress(feedUrl, "guid-1", { completed: true });
    const [h] = await loadHistory();
    expect(h.completed).toBe(true);
  });

  it("latest lower position clears a completed history row even without duration", async () => {
    await recordHistory({ ...entry(1), positionSec: 931, durationSec: null, completed: true });
    await touchHistoryProgress(feedUrl, "guid-1", { positionSec: 3 });
    const [h] = await loadHistory();
    expect(h.positionSec).toBe(3);
    expect(h.completed).toBe(false);
  });

  it("metadata-only history writes keep completed while a new position still clears it", async () => {
    await recordHistory({
      ...entry(1),
      positionSec: 120,
      durationSec: null,
      completed: true,
    });

    await touchHistoryProgress(feedUrl, "guid-1", { durationSec: 600 });
    let [h] = await loadHistory();
    expect(h.durationSec).toBe(600);
    expect(h.completed).toBe(true);

    await recordHistory({ feedUrl: entry(1).feedUrl, guid: "guid-1", durationSec: 600 });
    [h] = await loadHistory();
    expect(h.completed).toBe(true);

    await touchHistoryProgress(feedUrl, "guid-1", { positionSec: 3 });
    [h] = await loadHistory();
    expect(h.positionSec).toBe(3);
    expect(h.completed).toBe(false);
  });
});
