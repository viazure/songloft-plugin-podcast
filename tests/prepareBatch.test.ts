import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_SONGS_CREATE_BATCH, prepareEpisodes, type SongsApi } from "../src/prepare";
import { defaultHistoryIndexFields, getSubscription, upsertSubscription, type Subscription } from "../src/store";

function makeSub(id: string, count: number): Subscription {
  const url = `https://example.com/${id}.xml`;
  return {
    id,
    url,
    title: `Show ${id}`,
    author: "Host",
    description: null,
    coverUrl: null,
    createdAt: 1,
    updatedAt: 1,
    lastSuccessAt: 1,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: count,
    truncated: false,
    ...defaultHistoryIndexFields(),
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    starredAt: null,
    episodes: Array.from({ length: count }, (_, i) => ({
      title: `Ep ${i + 1}`,
      guid: `${id}-ep-${i + 1}`,
      guidSource: "rss" as const,
      pubDate: "2026-12-20",
      pubDateMs: 1_700_000_000_000 + i * 1000,
      durationSec: 600,
      coverUrl: null,
      enclosureUrl: `https://cdn.example.com/${id}/${i + 1}.mp3`,
      dedupKey: `${id}:ep:${i + 1}`,
    })),
  };
}

describe("prepareEpisodes batch songs.create", () => {
  function installMockSongloft() {
  const bag: Record<string, unknown> = {};
  const storage = {
    async get(key: string) {
      return bag[key];
    },
    async set(key: string, value: unknown) {
      bag[key] = value;
    },
    async delete(key: string) {
      delete bag[key];
    },
  };
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage,
    log: { info: () => {}, warn: () => {}, error: () => {} },
    songs: { create: async () => [] },
  };
  return { bag, storage };
}

  let host: ReturnType<typeof installMockSongloft>;

  beforeEach(() => {
    host = installMockSongloft();
  });

  it("batches new episodes in one songs.create call without probeMetadata:false and writes back once per channel", async () => {
    await upsertSubscription(makeSub("subA", 3));
    await upsertSubscription(makeSub("subB", 2));

    let nextId = 100;
    const createSpy = vi.fn(async (songs: Array<Record<string, unknown>>) => {
      for (const item of songs) {
        expect(item).not.toHaveProperty("probeMetadata");
      }
      return songs.map((item) => ({ id: nextId++, title: String(item.title || "") })) as unknown as Song[];
    });
    const songsApi: SongsApi = { create: createSpy };

    const setSpy = vi.spyOn(host.storage, "set");
    const res = await prepareEpisodes(
      [
        { subscriptionId: "subA", guid: "subA-ep-1" },
        { subscriptionId: "subA", guid: "subA-ep-2" },
        { subscriptionId: "subA", guid: "subA-ep-3" },
        { subscriptionId: "subB", guid: "subB-ep-1" },
        { subscriptionId: "subB", guid: "subB-ep-2" },
      ],
      songsApi
    );

    expect(res.ok).toBe(true);
    expect(res.songIds).toEqual([100, 101, 102, 103, 104]);
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(createSpy.mock.calls[0][0]).toHaveLength(5);

    // Aggregated writeback: sub_episodes_subA written once, sub_episodes_subB written once
    const epWritesA = setSpy.mock.calls.filter(([k]) => k === "sub_episodes_subA");
    const epWritesB = setSpy.mock.calls.filter(([k]) => k === "sub_episodes_subB");
    expect(epWritesA).toHaveLength(1);
    expect(epWritesB).toHaveLength(1);

    const freshA = await getSubscription("subA");
    expect(Object.fromEntries((freshA?.episodes || []).map((e) => [e.guid, e.songId]))).toEqual({ "subA-ep-1": 100, "subA-ep-2": 101, "subA-ep-3": 102 });
    const freshB = await getSubscription("subB");
    expect(Object.fromEntries((freshB?.episodes || []).map((e) => [e.guid, e.songId]))).toEqual({ "subB-ep-1": 103, "subB-ep-2": 104 });
  });

  it("falls back to per-episode songs.create([item]) when batch create throws or returns wrong length", async () => {
    await upsertSubscription(makeSub("subF", 3));

    let nextId = 500;
    const createSpy = vi.fn(async (songs: Array<{ title: string }>) => {
      if (songs.length > 1) {
        throw new Error("batch unsupported");
      }
      if (songs[0].title === "Ep 2") {
        throw new Error("single item failed");
      }
      return [{ id: nextId++, title: songs[0].title }] as unknown as Song[];
    });
    const songsApi: SongsApi = { create: createSpy };

    const res = await prepareEpisodes(
      [
        { subscriptionId: "subF", guid: "subF-ep-1" },
        { subscriptionId: "subF", guid: "subF-ep-2" },
        { subscriptionId: "subF", guid: "subF-ep-3" },
      ],
      songsApi
    );

    // 1 failed batch attempt + 3 single fallbacks
    expect(createSpy).toHaveBeenCalledTimes(4);
    expect(res.ok).toBe(false);
    expect(res.songIds).toEqual([500, 501]);
    expect(res.results[0].ok).toBe(true);
    expect(res.results[1].ok).toBe(false);
    expect(res.results[2].ok).toBe(true);

    const fresh = await getSubscription("subF");
    expect(Object.fromEntries((fresh?.episodes || []).map((e) => [e.guid, e.songId]))).toEqual({ "subF-ep-1": 500, "subF-ep-2": undefined, "subF-ep-3": 501 });
  });

  it("chunks more than 100 new episodes into batches of at most MAX_SONGS_CREATE_BATCH", async () => {
    expect(MAX_SONGS_CREATE_BATCH).toBe(100);
    await upsertSubscription(makeSub("subBig", 105));

    let nextId = 1000;
    const batchSizes: number[] = [];
    const songsApi: SongsApi = {
      create: vi.fn(async (songs) => {
        batchSizes.push(songs.length);
        return songs.map((s) => ({ id: nextId++, title: s.title })) as unknown as Song[];
      }),
    };

    const items = Array.from({ length: 105 }, (_, i) => ({
      subscriptionId: "subBig",
      guid: `subBig-ep-${i + 1}`,
    }));
    const res = await prepareEpisodes(items, songsApi);
    expect(res.ok).toBe(true);
    expect(res.songIds).toHaveLength(105);
    expect(batchSizes).toEqual([100, 5]);
  });
});
