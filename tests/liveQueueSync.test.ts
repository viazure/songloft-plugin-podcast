import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  idsToAppendToLiveQueue,
  planLiveQueuePatches,
  planRebuildLiveQueue,
  readHostPlaybackSnapshot,
  rebuildLiveQueueFromPodcast,
} from "../src/liveQueueSync";

describe("readHostPlaybackSnapshot", () => {
  it("reads snake_case getState fields", () => {
    const host = readHostPlaybackSnapshot({
      current_song: { id: 12 },
      current_time: 34.5,
      is_playing: false,
      queue: [{ id: 10 }, { id: 12 }, { id: 13 }],
      source_playlist_id: 7,
    });
    expect(host).toMatchObject({
      available: true,
      currentId: 12,
      currentTime: 34.5,
      isPlaying: false,
      queue: [10, 12, 13],
      sourcePlaylistId: 7,
    });
  });
});

describe("idsToAppendToLiveQueue", () => {
  it("appends only new ids when source playlist matches", () => {
    const pending = idsToAppendToLiveQueue({
      host: {
        available: true,
        currentId: 1,
        currentTime: 10,
        isPlaying: true,
        queue: [1, 2],
        sourcePlaylistId: 8,
      },
      podcastPlaylistId: 8,
      addedSongIds: [2, 3, 4],
      podcastMemberIds: [1, 2, 3, 4],
    });
    expect(pending).toEqual([3, 4]);
  });

  it("returns empty when host is idle", () => {
    expect(
      idsToAppendToLiveQueue({
        host: {
          available: true,
          currentId: null,
          currentTime: null,
          isPlaying: null,
          queue: [],
          sourcePlaylistId: null,
        },
        podcastPlaylistId: 8,
        addedSongIds: [9],
        podcastMemberIds: [9],
      })
    ).toEqual([]);
  });

  it("returns empty for a different source playlist", () => {
    expect(
      idsToAppendToLiveQueue({
        host: {
          available: true,
          currentId: 99,
          currentTime: 1,
          isPlaying: true,
          queue: [99],
          sourcePlaylistId: 3,
        },
        podcastPlaylistId: 8,
        addedSongIds: [1],
        podcastMemberIds: [1],
      })
    ).toEqual([]);
  });

  it("does not treat a foreign source as ours when currentId is a podcast member", () => {
    expect(
      idsToAppendToLiveQueue({
        host: {
          available: true,
          currentId: 1,
          currentTime: 10,
          isPlaying: true,
          queue: [1, 99],
          sourcePlaylistId: 3,
        },
        podcastPlaylistId: 8,
        addedSongIds: [2],
        podcastMemberIds: [1, 2],
      })
    ).toEqual([]);
    expect(
      planRebuildLiveQueue({
        host: {
          available: true,
          currentId: 1,
          currentTime: 10,
          isPlaying: true,
          queue: [1, 99],
          sourcePlaylistId: 3,
        },
        podcastPlaylistId: 8,
        nextIds: [2, 1],
        podcastMemberIds: [1, 2],
      })
    ).toBeNull();
  });

  it("falls back to current-song membership when sourcePlaylistId is missing", () => {
    const pending = idsToAppendToLiveQueue({
      host: {
        available: true,
        currentId: 5,
        currentTime: 20,
        isPlaying: true,
        queue: [5, 6],
        sourcePlaylistId: null,
      },
      podcastPlaylistId: 8,
      addedSongIds: [7],
      podcastMemberIds: [5, 6, 7],
    });
    expect(pending).toEqual([7]);
  });
});

describe("planRebuildLiveQueue", () => {
  it("keeps current track index and resume position", () => {
    const plan = planRebuildLiveQueue({
      host: {
        available: true,
        currentId: 2,
        currentTime: 123,
        isPlaying: true,
        queue: [1, 2, 3],
        sourcePlaylistId: 8,
      },
      podcastPlaylistId: 8,
      nextIds: [3, 2, 1],
      podcastMemberIds: [1, 2, 3],
    });
    expect(plan).toEqual({ ids: [3, 2, 1], startIndex: 1, resumeSec: 123 });
  });

  it("returns null when the current track was removed", () => {
    expect(
      planRebuildLiveQueue({
        host: {
          available: true,
          currentId: 2,
          currentTime: 50,
          isPlaying: false,
          queue: [1, 2, 3],
          sourcePlaylistId: 8,
        },
        podcastPlaylistId: 8,
        nextIds: [1, 3],
        podcastMemberIds: [1, 3],
      })
    ).toBeNull();
  });

  it("dropCurrentIfMissing advances to the next survivor when finished current was removed", () => {
    expect(
      planRebuildLiveQueue({
        host: {
          available: true,
          currentId: 2,
          currentTime: 3600,
          isPlaying: false,
          queue: [1, 2, 3],
          sourcePlaylistId: 8,
        },
        podcastPlaylistId: 8,
        nextIds: [1, 3],
        podcastMemberIds: [1, 2, 3],
        dropCurrentIfMissing: true,
      })
    ).toEqual({ ids: [1, 3], startIndex: 1, resumeSec: null });
  });

  it("dropCurrentIfMissing still refuses to yank an actively playing current", () => {
    expect(
      planRebuildLiveQueue({
        host: {
          available: true,
          currentId: 2,
          currentTime: 50,
          isPlaying: true,
          queue: [1, 2, 3],
          sourcePlaylistId: 8,
        },
        podcastPlaylistId: 8,
        nextIds: [1, 3],
        podcastMemberIds: [1, 2, 3],
        dropCurrentIfMissing: true,
      })
    ).toBeNull();
  });

  it("allows rebuilding to an empty list for a podcast session", () => {
    expect(
      planRebuildLiveQueue({
        host: {
          available: true,
          currentId: 1,
          currentTime: 10,
          isPlaying: true,
          queue: [1],
          sourcePlaylistId: 8,
        },
        podcastPlaylistId: 8,
        nextIds: [],
        podcastMemberIds: [],
      })
    ).toEqual({ ids: [], startIndex: 0, resumeSec: null });
  });
});

describe("planLiveQueuePatches", () => {
  it("plans reorder-only ops for a permutation", () => {
    expect(planLiveQueuePatches([1, 2, 3], [3, 2, 1])).toEqual([
      { op: "reorder", from: 2, to: 0 },
      { op: "reorder", from: 2, to: 1 },
    ]);
  });

  it("plans clear when the desired list is empty", () => {
    expect(planLiveQueuePatches([1, 2], [])).toEqual([{ op: "clear" }]);
  });

  it("returns empty when already matched", () => {
    expect(planLiveQueuePatches([1, 2, 3], [1, 2, 3])).toEqual([]);
  });
});

describe("rebuildLiveQueueFromPodcast silent sync", () => {
  beforeEach(() => {
    (globalThis as unknown as { songloft: unknown }).songloft = {
      log: { info() {}, warn() {} },
    };
  });

  it("uses reorderQueue while paused and never setQueue", async () => {
    const reorderQueue = vi.fn(async () => {});
    const setQueue = vi.fn(async () => {});
    const pause = vi.fn(async () => {});
    const getState = vi.fn(async () => ({
      current_song: { id: 2 },
      current_time: 40,
      is_playing: false,
      queue: [1, 2, 3],
      source_playlist_id: 8,
    }));
    (globalThis as unknown as { songloft: { player: unknown; log: unknown } }).songloft.player = {
      getState,
      setQueue,
      reorderQueue,
      pause,
      seek: vi.fn(async () => {}),
    };

    const r = await rebuildLiveQueueFromPodcast({
      playlistId: 8,
      nextIds: [3, 2, 1],
    });
    expect(r.rebuilt).toBe(true);
    expect(reorderQueue).toHaveBeenCalled();
    expect(setQueue).not.toHaveBeenCalled();
    expect(pause).not.toHaveBeenCalled();
  });

  it("skips setQueue while paused when silent APIs are missing", async () => {
    const setQueue = vi.fn(async () => {});
    const getState = vi.fn(async () => ({
      current_song: { id: 2 },
      current_time: 40,
      is_playing: false,
      queue: [1, 2, 3],
      source_playlist_id: 8,
    }));
    (globalThis as unknown as { songloft: { player: unknown; log: unknown } }).songloft.player = {
      getState,
      setQueue,
      pause: vi.fn(async () => {}),
      seek: vi.fn(async () => {}),
    };

    const r = await rebuildLiveQueueFromPodcast({
      playlistId: 8,
      nextIds: [3, 2, 1],
    });
    expect(r.rebuilt).toBe(false);
    expect(setQueue).not.toHaveBeenCalled();
  });

  it("falls back to setQueue when already playing and silent APIs are missing", async () => {
    const setQueue = vi.fn(async () => {});
    const getState = vi.fn(async () => ({
      current_song: { id: 2 },
      current_time: 40,
      is_playing: true,
      queue: [1, 2, 3],
      source_playlist_id: 8,
    }));
    (globalThis as unknown as { songloft: { player: unknown; log: unknown } }).songloft.player = {
      getState,
      setQueue,
      seek: vi.fn(async () => {}),
      pause: vi.fn(async () => {}),
    };

    const r = await rebuildLiveQueueFromPodcast({
      playlistId: 8,
      nextIds: [3, 2, 1],
    });
    expect(r.rebuilt).toBe(true);
    expect(setQueue).toHaveBeenCalledWith([3, 2, 1], {
      startIndex: 1,
      sourcePlaylistId: 8,
    });
  });
});
