import { beforeEach, describe, expect, it } from "vitest";
import { addSubscription, refreshSubscription } from "../src/refresh";
import {
  clampMaxEpisodes,
  DEFAULT_MAX_EPISODES,
  loadSettings,
  MAX_AUTO_WINDOW,
  MAX_HISTORY_INDEX,
  saveSettings,
  loadSubscriptions,
  loadSubscriptionsWithEpisodes,
} from "../src/store";

/**
 * Retention:
 *  - every channel stores up to MAX_HISTORY_INDEX (2000), first subscribe and refresh alike;
 *  - the stored maxEpisodes setting is kept but no longer decides what is stored;
 *  - clampMaxEpisodes still clamps the legacy value, never errors.
 */

type Bag = Record<string, unknown>;

function installStorage(initial: Bag = {}) {
  const bag: Bag = { ...initial };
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

function rssWith(count: number): string {
  const items = Array.from({ length: count }, (_, i) => {
    const seq = count - i;
    const d = new Date(Date.UTC(2020, 0, 1, 0, 0, seq));
    return `    <item>
      <title>Ep ${seq}</title>
      <guid>g-${seq}</guid>
      <pubDate>${d.toUTCString()}</pubDate>
      <itunes:duration>600</itunes:duration>
      <enclosure url="https://cdn.example.com/${seq}.mp3" type="audio/mpeg"/>
    </item>`;
  }).join("\n");
  return `<?xml version="1.0"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>Deep Feed</title>
    <itunes:author>Desk</itunes:author>
    <itunes:image href="https://cdn.example.com/c.jpg"/>
${items}
  </channel>
</rss>`;
}

function fetchOf(count: number) {
  const body = rssWith(count);
  return async () =>
    new Response(body, { status: 200, headers: { "Content-Type": "application/rss+xml" } });
}

function episodeRow(i: number) {
  return {
    title: `Ep ${i}`,
    guid: `g-${i}`,
    guidSource: "rss",
    pubDate: null,
    pubDateMs: i * 1000,
    durationSec: null,
    coverUrl: null,
    enclosureUrl: `https://cdn.example.com/${i}.mp3`,
    dedupKey: `d-${i}`,
  };
}

describe("clampMaxEpisodes", () => {
  it("clamps to the auto window instead of erroring or following the history cap", () => {
    expect(clampMaxEpisodes(10000)).toBe(MAX_AUTO_WINDOW);
    expect(clampMaxEpisodes(MAX_HISTORY_INDEX)).toBe(MAX_AUTO_WINDOW);
    expect(clampMaxEpisodes(-5)).toBe(1);
    expect(clampMaxEpisodes(0)).toBe(1);
  });

  it("rounds and keeps valid values untouched", () => {
    expect(clampMaxEpisodes(30)).toBe(30);
    expect(clampMaxEpisodes(30.4)).toBe(30);
    expect(clampMaxEpisodes(30.6)).toBe(31);
    expect(clampMaxEpisodes(MAX_AUTO_WINDOW)).toBe(MAX_AUTO_WINDOW);
  });

  it("falls back for non-numeric input", () => {
    expect(clampMaxEpisodes("abc")).toBe(DEFAULT_MAX_EPISODES);
    expect(clampMaxEpisodes(undefined)).toBe(DEFAULT_MAX_EPISODES);
    expect(clampMaxEpisodes(null)).toBe(DEFAULT_MAX_EPISODES);
  });

  it("default stays below the auto window, and the history cap stays separate", () => {
    expect(DEFAULT_MAX_EPISODES).toBeLessThan(MAX_AUTO_WINDOW);
    expect(DEFAULT_MAX_EPISODES).toBe(50);
    expect(MAX_AUTO_WINDOW).toBe(200);
    expect(MAX_HISTORY_INDEX).toBe(2000);
    expect(MAX_AUTO_WINDOW).toBeLessThan(MAX_HISTORY_INDEX);
  });
});

describe("settings persistence clamps to the auto window", () => {
  beforeEach(() => installStorage());

  it("stores a clamped value when the caller asks for more than the auto window", async () => {
    const saved = await saveSettings({ maxEpisodes: 9999 });
    expect(saved.maxEpisodes).toBe(MAX_AUTO_WINDOW);

    const reloaded = await loadSettings();
    expect(reloaded.maxEpisodes).toBe(MAX_AUTO_WINDOW);
  });

  it("clamps legacy rows on read, including a 2000-era value", async () => {
    installStorage({ settings: { maxEpisodes: 2000 } } as unknown as Bag);
    const s = await loadSettings();
    expect(s.maxEpisodes).toBe(MAX_AUTO_WINDOW);
  });

  it("keeps a sane default when the field is absent", async () => {
    const s = await loadSettings();
    expect(s.maxEpisodes).toBe(DEFAULT_MAX_EPISODES);
  });
});

describe("refresh no longer uses the stored maxEpisodes setting", () => {
  it("stores every episode of a longer feed on first subscribe", async () => {
    installStorage();
    await saveSettings({ maxEpisodes: 3 });

    const added = await addSubscription("https://example.com/deep.xml", {
      fetchImpl: fetchOf(10),
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.subscription.episodes.length).toBe(10);
    expect(added.subscription.episodeCount).toBe(10);
    expect(added.truncated).toBe(false);
    expect(added.subscription.historyIndexed).toBeFalsy();

    const subs = await loadSubscriptionsWithEpisodes();
    expect(subs[0].episodes.length).toBe(10);
  });

  it("does not flag a feed that fits", async () => {
    installStorage();
    await saveSettings({ maxEpisodes: 10 });

    const added = await addSubscription("https://example.com/short.xml", {
      fetchImpl: fetchOf(4),
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.subscription.episodes.length).toBe(4);
    expect(added.truncated).toBe(false);
  });

  it("keeps the list when the stored setting is lowered before a manual refresh", async () => {
    installStorage();
    await saveSettings({ maxEpisodes: 8 });
    const added = await addSubscription("https://example.com/deep.xml", {
      fetchImpl: fetchOf(10),
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.subscription.episodes.length).toBe(10);

    await saveSettings({ maxEpisodes: 2 });
    const again = await refreshSubscription(added.subscription.id, { fetchImpl: fetchOf(10) });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.subscription.episodes.length).toBe(10);
    expect(again.truncated).toBe(false);
  });

  it("ignores an explicit deps.maxEpisodes", async () => {
    installStorage();
    const added = await addSubscription("https://example.com/deep.xml", {
      fetchImpl: fetchOf(10),
      maxEpisodes: 1,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.subscription.episodes.length).toBe(10);
    expect(added.truncated).toBe(false);
  });

  it("keeps more than the old auto window on a first subscribe when the feed is longer", async () => {
    installStorage();
    await saveSettings({ maxEpisodes: 99999 });
    const added = await addSubscription("https://example.com/huge.xml", {
      fetchImpl: fetchOf(MAX_AUTO_WINDOW + 40),
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.subscription.episodes.length).toBe(MAX_AUTO_WINDOW + 40);
    expect(added.truncated).toBe(false);
    expect(added.subscription.episodes.some((e) => e.guid === "g-1")).toBe(true);
  });
});

describe("storage normaliser uses the split caps", () => {
  it("does not trim an unmarked channel back to the old auto window", async () => {
    const many = Array.from({ length: MAX_AUTO_WINDOW + 25 }, (_, i) => episodeRow(MAX_AUTO_WINDOW + 25 - i));
    installStorage({
      subscriptions: [
        {
          id: "legacy",
          url: "https://example.com/legacy.xml",
          title: "Legacy",
          author: null,
          coverUrl: null,
          createdAt: 1,
          updatedAt: 1,
          lastSuccessAt: null,
          lastError: null,
          lastSkippedNonAudio: 0,
          episodeCount: many.length,
          truncated: true,
          episodes: many,
        },
      ],
    });

    const subs = await loadSubscriptionsWithEpisodes();
    expect(subs[0].episodes.length).toBe(MAX_AUTO_WINDOW + 25);
    expect(subs[0].historyIndexed).toBe(false);
  });

  it("does not trim a marked deep index back to the auto window", async () => {
    const many = Array.from({ length: 230 }, (_, i) => episodeRow(230 - i));
    installStorage({
      subscriptions: [
        {
          id: "deep",
          url: "https://example.com/deep.xml",
          title: "Deep",
          author: null,
          coverUrl: null,
          createdAt: 1,
          updatedAt: 1,
          lastSuccessAt: null,
          lastError: null,
          lastSkippedNonAudio: 0,
          episodeCount: many.length,
          truncated: false,
          historyIndexed: true,
          historyIndexStatus: "success",
          historyEarliestDedupKey: "d-1",
          historyEarliestConfirmed: true,
          episodes: many,
        },
      ],
    });

    const subs = await loadSubscriptionsWithEpisodes();
    expect(subs[0].episodes.length).toBe(230);
    expect(subs[0].episodes.some((e) => e.guid === "g-1")).toBe(true);
  });

  it("on a marked deep index over the history cap, keeps the pin and the newest 1999", async () => {
    const many = Array.from({ length: MAX_HISTORY_INDEX + 25 }, (_, i) =>
      episodeRow(MAX_HISTORY_INDEX + 25 - i)
    );
    installStorage({
      subscriptions: [
        {
          id: "huge",
          url: "https://example.com/huge.xml",
          title: "Huge",
          author: null,
          coverUrl: null,
          createdAt: 1,
          updatedAt: 1,
          lastSuccessAt: null,
          lastError: null,
          lastSkippedNonAudio: 0,
          episodeCount: many.length,
          truncated: true,
          historyIndexed: true,
          historyIndexStatus: "success",
          historyEarliestDedupKey: "d-1",
          historyEarliestConfirmed: true,
          episodes: many,
        },
      ],
    });

    const subs = await loadSubscriptionsWithEpisodes();
    const guids = new Set(subs[0].episodes.map((e) => e.guid));
    expect(subs[0].episodes.length).toBe(MAX_HISTORY_INDEX);
    expect(guids.has("g-1")).toBe(true);
    expect(guids.has(`g-${MAX_HISTORY_INDEX + 25}`)).toBe(true);
    expect(guids.has("g-2")).toBe(false);
    expect(subs[0].historyIndexCapped).toBe(true);
    expect(subs[0].historyEarliestConfirmed).toBe(true);
  });
});