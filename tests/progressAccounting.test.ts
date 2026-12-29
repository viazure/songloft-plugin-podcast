import { beforeEach, describe, expect, it } from "vitest";
import {
  COMPLETED_NEAR_END_SEC,
  getProgress,
  isEpisodeCompleted,
  lookupSongMapping,
  rememberSongMapping,
  removeHistoryEntries,
  removeSongMappingsForEpisodes,
  recordHistory,
  loadHistory,
  loadAllProgress,
  saveSettings,
  saveSubscriptions,
  upsertProgress,
  withStorageLock,
  episodeStorageKey,
  __resetStorageLocksForTests,
} from "../src/store";
import { identityFromSourceData, resolveEpisodeIdentity } from "../src/episodeIdentity";
import {
  __resetPlayEventStateForTests,
  __setFinishLedgerWriteForTests,
  handlePlayEvent,
  isTrustedFinishSource,
} from "../src/playEvents";

type Bag = Record<string, unknown>;

function installStorage() {
  __resetStorageLocksForTests();
  const bag: Bag = {};
  const songs: Record<number, unknown> = {};
  bag.__songs = songs;
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return bag[key];
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
    },
    songs: {
      async getById(id: number) {
        return (songs[id] as object) || null;
      },
    },
    log: {
      info() {},
      warn(msg: string) {
        bag.__lastWarn = msg;
      },
    },
  };
  return bag;
}

describe("progress accounting (P0)", () => {
  beforeEach(() => installStorage());

  it("stores the latest position by default so a replay can replace an older bookmark", async () => {
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 100,
      durationSec: 600,
    });
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 40,
    });
    const p = await getProgress("https://ex.com/f.xml", "g1");
    expect(p?.positionSec).toBe(40);
  });

  it("legacy max mode still ignores near-zero track-start noise over a real bookmark", async () => {
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 180,
      durationSec: 600,
    }, { mode: "max" });
    await upsertProgress(
      {
        feedUrl: "https://ex.com/f.xml",
        guid: "g1",
        positionSec: 0,
      },
      { mode: "max" }
    );
    await upsertProgress(
      {
        feedUrl: "https://ex.com/f.xml",
        guid: "g1",
        positionSec: 1.2,
      },
      { mode: "max" }
    );
    const p = await getProgress("https://ex.com/f.xml", "g1");
    expect(p?.positionSec).toBe(180);
  });

  it("seek mode may write near-zero to clear a bookmark", async () => {
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 180,
      durationSec: 600,
    });
    await upsertProgress(
      {
        feedUrl: "https://ex.com/f.xml",
        guid: "g1",
        positionSec: 0,
        completed: false,
      },
      { mode: "seek" }
    );
    const p = await getProgress("https://ex.com/f.xml", "g1");
    expect(p?.positionSec).toBe(0);
  });

  it("seek mode allows rewind while keeping completed away from the intro", async () => {
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 590,
      durationSec: 600,
      completed: true,
    });
    await upsertProgress(
      {
        feedUrl: "https://ex.com/f.xml",
        guid: "g1",
        positionSec: 30,
        durationSec: 600,
      },
      { mode: "seek" }
    );
    const p = await getProgress("https://ex.com/f.xml", "g1");
    expect(p?.positionSec).toBe(30);
    expect(p?.completed).toBe(true);
  });

  it("rejects a much longer host duration once position already sits at the prior tail", async () => {
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 1928,
      durationSec: 1928,
      completed: true,
    });
    // Next-track host duration must not inflate this episode's length.
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 1928,
      durationSec: 7623,
      completed: true,
    });
    const p = await getProgress("https://ex.com/f.xml", "g1");
    expect(p?.durationSec).toBe(1928);
    expect(p?.completed).toBe(true);
  });

  it("latest replaces an older completed high bookmark but keeps completed mid-track", async () => {
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 1919,
      durationSec: 1919,
      completed: true,
    });
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 432,
      durationSec: 1919,
      completed: false,
    });
    const p = await getProgress("https://ex.com/f.xml", "g1");
    expect(p?.positionSec).toBe(432);
    expect(p?.completed).toBe(true);
  });

  it("latest keeps completed when the new position is still near the end", async () => {
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 1919,
      durationSec: 1919,
      completed: true,
    });
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 1917,
      durationSec: 1919,
      completed: false,
    });
    const p = await getProgress("https://ex.com/f.xml", "g1");
    expect(p?.positionSec).toBe(1917);
    expect(p?.completed).toBe(true);
  });

  it("seek mode keeps completed until the playhead returns to the intro", async () => {
    await upsertProgress({
      feedUrl: "https://ex.com/f.xml",
      guid: "g1",
      positionSec: 1919,
      durationSec: 1919,
      completed: true,
    });
    await upsertProgress(
      {
        feedUrl: "https://ex.com/f.xml",
        guid: "g1",
        positionSec: 432,
        durationSec: 1919,
        completed: false,
      },
      { mode: "seek" }
    );
    const p = await getProgress("https://ex.com/f.xml", "g1");
    expect(p?.positionSec).toBe(432);
    expect(p?.completed).toBe(true);
  });

  it("metadata-only latest writes keep completed when duration is unknown", async () => {
    const feedUrl = "https://ex.com/f.xml";
    const guid = "meta-only-unknown";
    await upsertProgress({
      feedUrl,
      guid,
      positionSec: 120,
      durationSec: null,
      completed: true,
    });
    expect((await getProgress(feedUrl, guid))?.completed).toBe(true);

    const saved = await upsertProgress({
      feedUrl,
      guid,
      lastSongId: 99,
      lastPlayedAt: 123,
    });
    expect(saved.completed).toBe(true);
    const p = await getProgress(feedUrl, guid);
    expect(p?.positionSec).toBe(120);
    expect(p?.completed).toBe(true);
  });

  it("metadata-only latest writes keep completed when the position is not in the tail", async () => {
    const feedUrl = "https://ex.com/f.xml";
    const guid = "meta-only-zero";
    await upsertProgress({
      feedUrl,
      guid,
      positionSec: 0,
      durationSec: 600,
      completed: true,
    });
    expect((await getProgress(feedUrl, guid))?.completed).toBe(true);

    await upsertProgress({ feedUrl, guid, lastSongId: 99, lastPlayedAt: 123 });
    const p = await getProgress(feedUrl, guid);
    expect(p?.positionSec).toBe(0);
    expect(p?.completed).toBe(true);
  });

  it("a latest write with a new earlier mid-track position keeps completed", async () => {
    const feedUrl = "https://ex.com/f.xml";
    const guid = "latest-position-only";
    await upsertProgress({
      feedUrl,
      guid,
      positionSec: 1919,
      durationSec: 1919,
      completed: true,
    });
    await upsertProgress({
      feedUrl,
      guid,
      positionSec: 432,
      durationSec: 1919,
    });
    const p = await getProgress(feedUrl, guid);
    expect(p?.positionSec).toBe(432);
    expect(p?.completed).toBe(true);
  });

  it("serialises upserts; latest keeps the last applied position", async () => {
    const feedUrl = "https://ex.com/f.xml";
    const guid = "race";
    await upsertProgress({ feedUrl, guid, positionSec: 10 });
    await upsertProgress({ feedUrl, guid, positionSec: 55 });
    await upsertProgress({ feedUrl, guid, positionSec: 22 });
    const p = await getProgress(feedUrl, guid);
    expect(p?.positionSec).toBe(22);
  });

  it("withStorageLock runs critical sections one at a time", async () => {
    const order: number[] = [];
    await Promise.all([
      withStorageLock("t", async () => {
        order.push(1);
        await new Promise((r) => setTimeout(r, 20));
        order.push(2);
      }),
      withStorageLock("t", async () => {
        order.push(3);
        order.push(4);
      }),
    ]);
    expect(order).toEqual([1, 2, 3, 4]);
  });

  it("isEpisodeCompleted uses capped absolute near-end window only", () => {
    expect(isEpisodeCompleted(0, 100, true)).toBe(true);
    // 100s → window min(3, max(2, 2)) = 2 → need pos >= 98
    expect(isEpisodeCompleted(98, 100, false)).toBe(true);
    expect(isEpisodeCompleted(97, 100, false)).toBe(false);
    // 31min show with ~70s left must not count as done.
    expect(isEpisodeCompleted(31 * 60 - 70, 31 * 60, false)).toBe(false);
    expect(COMPLETED_NEAR_END_SEC).toBe(3);
  });

  it("still treats a few seconds short of declared end as done", () => {
    // 32:19 / 32:21 — 2s short, within 3s cap.
    expect(isEpisodeCompleted(1939, 1941, false)).toBe(true);
    expect(isEpisodeCompleted(1937, 1941, false)).toBe(false);
  });
});

describe("song mapping + identity (A')", () => {
  beforeEach(() => installStorage());

  it("remembers and looks up songId → feedUrl+guid", async () => {
    await rememberSongMapping(42, "https://Ex.com/feed.xml", "guid-a");
    const hit = await lookupSongMapping(42);
    expect(hit).toMatchObject({
      feedUrl: "https://ex.com/feed.xml",
      guid: "guid-a",
    });
  });

  it("identityFromSourceData requires both feedUrl and guid", () => {
    expect(identityFromSourceData({ feedUrl: "https://a/x.xml", guid: "g" })).toEqual({
      feedUrl: "https://a/x.xml",
      guid: "g",
    });
    expect(identityFromSourceData({ feedUrl: "https://a/x.xml" })).toBeNull();
    expect(identityFromSourceData({ title: "Nope" })).toBeNull();
    expect(identityFromSourceData("{not json")).toBeNull();
  });

  it("refuses to invent keys from title alone", () => {
    expect(identityFromSourceData(JSON.stringify({ title: "Some Episode" }))).toBeNull();
  });
});

describe("history batch delete", () => {
  beforeEach(() => installStorage());

  it("removes selected rows and optional mappings", async () => {
    await recordHistory({
      feedUrl: "https://a/f.xml",
      guid: "1",
      title: "A",
      playedAt: 100,
    });
    await recordHistory({
      feedUrl: "https://a/f.xml",
      guid: "2",
      title: "B",
      playedAt: 200,
    });
    await rememberSongMapping(7, "https://a/f.xml", "1");
    await rememberSongMapping(8, "https://a/f.xml", "2");

    const left = await removeHistoryEntries([{ feedUrl: "https://a/f.xml", guid: "1" }], {
      pruneMappings: true,
    });
    expect(left.map((h) => h.guid)).toEqual(["2"]);
    expect(await lookupSongMapping(7)).toBeNull();
    expect(await lookupSongMapping(8)).not.toBeNull();
  });

  it("removeSongMappingsForEpisodes targets episode keys only", async () => {
    await rememberSongMapping(1, "https://a/f.xml", "x");
    await rememberSongMapping(2, "https://a/f.xml", "y");
    const n = await removeSongMappingsForEpisodes([
      episodeStorageKey("https://a/f.xml", "x"),
    ]);
    expect(n).toBe(1);
    expect(await lookupSongMapping(1)).toBeNull();
    expect((await lookupSongMapping(2))?.guid).toBe("y");
  });
});

describe("play events (P1)", () => {
  let bag: Bag;
  let removedIds: number[];

  beforeEach(() => {
    bag = installStorage();
    removedIds = [];
    __resetPlayEventStateForTests();
    __setFinishLedgerWriteForTests(true);
    const songs = bag.__songs as Record<number, unknown>;
    songs[99] = {
      id: 99,
      title: "Ep",
      artist: "Show",
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-99",
        enclosureUrl: "https://cdn/a.mp3",
      }),
    };
    (globalThis as unknown as { songloft: Record<string, unknown> }).songloft.playlists = {
      async list() {
        return [{ id: 1, name: "播客", type: "normal" }];
      },
      async create() {
        return { id: 1, name: "播客", type: "normal" };
      },
      async getSongs() {
        return [{ id: 99 }];
      },
      async addSongs() {
        return { added: 0, skipped: 0 };
      },
      async removeSongs(_playlistId: number, songIds: number[]) {
        removedIds.push(...songIds);
      },
      async reorder() {},
    };
  });

  it("resolves identity from source_data", async () => {
    const id = await resolveEpisodeIdentity(99);
    expect(id).toMatchObject({
      feedUrl: "https://pod.example/feed.xml",
      guid: "ep-99",
      source: "source_data",
    });
  });

  it("records history on play when source_data resolves", async () => {
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 1000,
    });
    expect(bag.__lastWarn).toBeUndefined();
    const list = await loadHistory();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ guid: "ep-99", title: "Ep" });
    expect((await lookupSongMapping(99))?.guid).toBe("ep-99");
  });

  it("play-start metadata write preserves completed when duration is unknown", async () => {
    const feedUrl = "https://pod.example/feed.xml";
    const guid = "ep-99";
    await upsertProgress({
      feedUrl,
      guid,
      positionSec: 120,
      durationSec: null,
      completed: true,
    });

    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 2000,
    });

    const p = await getProgress(feedUrl, guid);
    expect(p?.positionSec).toBe(120);
    expect(p?.completed).toBe(true);
  });

  it("marks completed on finish and removes from「播客」by default", async () => {
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 1000,
    });
    await handlePlayEvent({
      type: "finish",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 5000,
    });
    const p = await getProgress("https://pod.example/feed.xml", "ep-99");
    expect(p?.completed).toBe(true);
    expect(removedIds).toEqual([99]);
  });

  it("keeps the row when「播完后从列表移除」is turned off", async () => {
    await saveSettings({ removeFinishedFromQueue: false });
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 1000,
    });
    await handlePlayEvent({
      type: "finish",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 5000,
    });
    const p = await getProgress("https://pod.example/feed.xml", "ep-99");
    expect(p?.completed).toBe(true);
    expect(removedIds).toEqual([]);
  });

  it("trusts miot / songloft-player; rejects landing_failed / empty finish", async () => {
    expect(isTrustedFinishSource("miot")).toBe(true);
    expect(isTrustedFinishSource("songloft-player")).toBe(true);
    expect(isTrustedFinishSource("landing_failed")).toBe(false);
    expect(isTrustedFinishSource("miot:landing_failed")).toBe(false);
    expect(isTrustedFinishSource("")).toBe(false);

    for (const source of ["landing_failed", "miot:landing_failed", ""]) {
      __resetPlayEventStateForTests();
      __setFinishLedgerWriteForTests(true);
      await handlePlayEvent({
        type: "finish",
        song: { id: 99, title: "Ep", artist: "Show" },
        source: source as string,
        timestamp: 5000,
      });
    }
    const p = await getProgress("https://pod.example/feed.xml", "ep-99");
    expect(p?.completed).toBeFalsy();
    expect(await loadHistory()).toEqual([]);
  });

  it("marks completed on miot finish and removes from「播客」", async () => {
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "miot",
      timestamp: 1000,
    });
    await handlePlayEvent({
      type: "finish",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "miot",
      timestamp: 5000,
    });
    const p = await getProgress("https://pod.example/feed.xml", "ep-99");
    expect(p?.completed).toBe(true);
    expect(removedIds).toEqual([99]);
  });

  it("near-end advance marks completed and removes the finished row", async () => {
    const songs = bag.__songs as Record<number, unknown>;
    songs[100] = {
      id: 100,
      title: "Next",
      artist: "Show",
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-100",
        enclosureUrl: "https://cdn/b.mp3",
      }),
    };
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 1000,
    });
    await upsertProgress({
      feedUrl: "https://pod.example/feed.xml",
      guid: "ep-99",
      positionSec: 59,
      durationSec: 60,
      lastSongId: 99,
    });
    await handlePlayEvent({
      type: "play",
      song: { id: 100, title: "Next", artist: "Show" },
      source: "songloft-player",
      timestamp: 8000,
    });
    const p = await getProgress("https://pod.example/feed.xml", "ep-99");
    expect(p?.completed).toBe(true);
    expect(removedIds).toEqual([99]);
  });

  it("finish ledger gate blocks writes until enabled", async () => {
    __setFinishLedgerWriteForTests(false);
    await handlePlayEvent({
      type: "finish",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 5000,
    });
    expect(await getProgress("https://pod.example/feed.xml", "ep-99")).toBeFalsy();
    expect(await loadHistory()).toEqual([]);
  });

  it("does not mark completed on skip", async () => {
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "miot",
      timestamp: 1000,
    });
    await handlePlayEvent({
      type: "skip",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "miot",
      timestamp: 5000,
    });
    const p = await getProgress("https://pod.example/feed.xml", "ep-99");
    expect(p?.completed).toBeFalsy();
    const list = await loadHistory();
    expect(list).toHaveLength(1);
    expect(list[0].completed).toBeFalsy();
  });

  it("does not mark completed on play", async () => {
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "miot",
      timestamp: 1000,
    });
    const p = await getProgress("https://pod.example/feed.xml", "ep-99");
    expect(p?.completed).toBeFalsy();
    const list = await loadHistory();
    expect(list).toHaveLength(1);
    expect(list[0].completed).toBeFalsy();
  });

  it("dedupes short-time duplicate play events", async () => {
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 1000,
    });
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 1200,
    });
    const list = await loadHistory();
    expect(list).toHaveLength(1);
    expect(list[0].playedAt).toBe(1000);
  });

  it("writes nothing when identity cannot be resolved", async () => {
    await handlePlayEvent({
      type: "play",
      song: { id: 404, title: "Unknown", artist: "X" },
      source: "songloft-player",
      timestamp: 1,
    });
    expect(await loadHistory()).toEqual([]);
    expect(await loadAllProgress()).toEqual([]);
  });
});

describe("mapping identity enrichment", () => {
  let bag: Bag;

  beforeEach(() => {
    bag = installStorage();
  });

  it("mapping hits still carry the song title instead of Untitled", async () => {
    const feedUrl = "https://feed.xyzfm.space/m3dda867gh7j";
    const guid = "6aa41efc492687f6aad88f7f";
    const title = "No.233 单口｜手机为什么要折叠？Apple 为什么要「跟风」？";
    await rememberSongMapping(6574, feedUrl, guid);
    const songs = bag.__songs as Record<number, unknown>;
    songs[6574] = {
      id: 6574,
      title,
      artist: "三五环",
      cover_url: "https://cdn/ep.jpg",
      source_data: JSON.stringify({
        feedUrl,
        guid,
        showTitle: "三五环",
        coverUrl: "https://cdn/ep.jpg",
      }),
    };
    const id = await resolveEpisodeIdentity(6574);
    expect(id).toMatchObject({
      source: "mapping",
      guid,
      title,
      showTitle: "三五环",
      coverUrl: "https://cdn/ep.jpg",
    });
  });

  it("fills mapping identity from the subscription index when the song title is Untitled", async () => {
    const feedUrl = "https://feed.example/s.xml";
    const guid = "ep-1";
    await rememberSongMapping(8, feedUrl, guid);
    const songs = bag.__songs as Record<number, unknown>;
    songs[8] = {
      id: 8,
      title: "Untitled",
      artist: "",
      source_data: JSON.stringify({ feedUrl, guid }),
    };
    await saveSubscriptions([
      {
        id: "s1",
        url: feedUrl,
        title: "The Show",
        author: null,
        coverUrl: null,
        createdAt: 1,
        updatedAt: 1,
        lastSuccessAt: 1,
        lastError: null,
        lastSkippedNonAudio: 0,
        episodeCount: 1,
        truncated: false,
        episodes: [
          {
            title: "Real Episode",
            guid,
            guidSource: "rss",
            pubDate: null,
            pubDateMs: null,
            durationSec: 120,
            coverUrl: "https://cdn/real.jpg",
            enclosureUrl: "https://cdn/a.mp3",
            dedupKey: "d",
          },
        ],
      },
    ]);
    const id = await resolveEpisodeIdentity(8);
    expect(id).toMatchObject({
      source: "mapping",
      title: "Real Episode",
      showTitle: "The Show",
      coverUrl: "https://cdn/real.jpg",
    });
  });
});
