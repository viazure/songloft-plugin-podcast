import { describe, expect, it } from "vitest";
import {
  decidePlayAction,
  idsToAppendToLiveQueue,
  planAdoptHostOrder,
  planRebuildLiveQueue,
  readHostPlayback,
} from "../ui/lib/playSession.js";

describe("readHostPlayback", () => {
  it("reads snake_case getState fields", () => {
    const host = readHostPlayback({
      current_song: { id: 12 },
      current_time: 34.5,
      is_playing: true,
      queue: [{ id: 10 }, { id: 12 }, { id: 13 }],
      current_index: 1,
      source_playlist_id: 7,
    });
    expect(host).toMatchObject({
      available: true,
      currentId: 12,
      currentTime: 34.5,
      isPlaying: true,
      queue: [10, 12, 13],
      currentIndex: 1,
      sourcePlaylistId: 7,
    });
  });

  it("falls back to camelCase but prefers snake_case", () => {
    const host = readHostPlayback({
      current_song: { id: 2 },
      currentSong: { id: 99 },
      current_time: 8,
      currentTime: 1,
      is_playing: false,
      isPlaying: true,
      queue: [2],
      source_playlist_id: 5,
      sourcePlaylistId: 9,
    });
    expect(host.currentId).toBe(2);
    expect(host.currentTime).toBe(8);
    expect(host.isPlaying).toBe(false);
    expect(host.sourcePlaylistId).toBe(5);
  });

  it("marks missing state as unavailable", () => {
    expect(readHostPlayback(null).available).toBe(false);
    expect(readHostPlayback(undefined).available).toBe(false);
  });
});

describe("decidePlayAction", () => {
  const ids = [1, 2, 3];

  it("confirms when host state is missing, and starts from the target's own row", () => {
    const action = decidePlayAction({
      host: readHostPlayback(null),
      targetSongId: 2,
      intendedIds: ids,
    });
    expect(action).toMatchObject({
      type: "confirm-replace",
      reason: "unknown",
      ids: [1, 2, 3],
      startIndex: 1,
      playMode: "order",
    });
  });

  it("sets the queue when the host is idle", () => {
    const action = decidePlayAction({
      host: readHostPlayback({ is_playing: false, queue: [] }),
      targetSongId: 1,
      intendedIds: ids,
    });
    expect(action).toMatchObject({
      type: "set-queue",
      ids: [1, 2, 3],
      startIndex: 0,
      playMode: "order",
    });
  });

  it("appends a target that is not in the list instead of prepending it", () => {
    const action = decidePlayAction({
      host: readHostPlayback({ is_playing: false, queue: [] }),
      targetSongId: 9,
      intendedIds: ids,
    });
    expect(action).toMatchObject({ type: "set-queue", ids: [1, 2, 3, 9], startIndex: 3 });
  });

  it("resumes the same paused episode without rebuilding, even mid-list", () => {
    const action = decidePlayAction({
      host: readHostPlayback({
        current_song: { id: 2 },
        current_time: 90,
        is_playing: false,
        queue: [1, 2, 3],
        current_index: 1,
        source_playlist_id: 100,
      }),
      targetSongId: 2,
      intendedIds: ids,
      podcastPlaylistId: 100,
    });
    expect(action.type).toBe("resume");
    expect(action.ids).toEqual([1, 2, 3]);
    expect(action.startIndex).toBe(1);
  });

  it("does not restart the same episode that is already playing", () => {
    const action = decidePlayAction({
      host: readHostPlayback({
        current_song: { id: 2 },
        is_playing: true,
        queue: [1, 2, 3],
        current_index: 1,
      }),
      targetSongId: 2,
      intendedIds: [1, 2, 3],
    });
    expect(action.type).toBe("noop-playing");
  });

  it("does not restart an already-playing episode, wherever it sits in the list", () => {
    const action = decidePlayAction({
      host: readHostPlayback({
        current_song: { id: 2 },
        is_playing: true,
        queue: [1, 2, 3],
        current_index: 1,
        source_playlist_id: 55,
      }),
      targetSongId: 2,
      intendedIds: [1, 2, 3],
      podcastPlaylistId: 100,
    });
    expect(action).toMatchObject({ type: "noop-playing", ids: [1, 2, 3], startIndex: 1 });
  });

  it("confirms when another song is current, even if the queue ids happen to match", () => {
    const action = decidePlayAction({
      host: readHostPlayback({
        current_song: { id: 9 },
        is_playing: true,
        queue: [1, 2, 3],
        current_index: 0,
        source_playlist_id: 3,
      }),
      targetSongId: 2,
      intendedIds: [1, 2, 3],
    });
    expect(action).toMatchObject({ type: "confirm-replace", reason: "different-source" });
  });

  it("does not treat a matching intended id list alone as the same session", () => {
    const action = decidePlayAction({
      host: readHostPlayback({
        queue: [1, 2, 3],
        is_playing: false,
      }),
      targetSongId: 2,
      intendedIds: [1, 2, 3],
    });
    // No current episode at all: not verifiable, so ask before replacing.
    expect(action.type).toBe("confirm-replace");
  });

  it("rebuilds our own「播客」queue for another episode without asking, keeping order", () => {
    const action = decidePlayAction({
      host: readHostPlayback({
        current_song: { id: 1 },
        is_playing: true,
        queue: [1, 2, 3],
        current_index: 0,
        source_playlist_id: 100,
      }),
      targetSongId: 3,
      intendedIds: [1, 2, 3],
      podcastPlaylistId: 100,
    });
    expect(action).toMatchObject({ type: "set-queue", ids: [1, 2, 3], startIndex: 2 });
  });

  it("skips confirm when sourcePlaylistId is missing but current is already in「播客」order", () => {
    const action = decidePlayAction({
      host: readHostPlayback({
        current_song: { id: 1 },
        is_playing: true,
        queue: [1, 2, 3],
        current_index: 0,
      }),
      targetSongId: 3,
      intendedIds: [1, 2, 3],
      podcastPlaylistId: 100,
    });
    expect(action).toMatchObject({ type: "set-queue", ids: [1, 2, 3], startIndex: 2 });
  });

  it("still confirms when switching from an explicitly foreign playlist", () => {
    const action = decidePlayAction({
      host: readHostPlayback({
        current_song: { id: 1 },
        is_playing: true,
        queue: [1, 2, 3],
        source_playlist_id: 55,
      }),
      targetSongId: 3,
      intendedIds: [1, 2, 3],
      podcastPlaylistId: 100,
    });
    expect(action).toMatchObject({ type: "confirm-replace", reason: "different-source" });
  });

  it("paused but not current is not treated as a resume", () => {
    const action = decidePlayAction({
      host: readHostPlayback({
        current_song: { id: 2 },
        is_playing: false,
        queue: [1, 2, 3],
        current_index: 1,
        source_playlist_id: 100,
      }),
      targetSongId: 3,
      intendedIds: [1, 2, 3],
      podcastPlaylistId: 100,
    });
    expect(action.type).toBe("set-queue");
    expect(action.startIndex).toBe(2);
  });
});

describe("idsToAppendToLiveQueue / planRebuildLiveQueue", () => {
  it("mirrors new ids onto an active podcast session", () => {
    expect(
      idsToAppendToLiveQueue({
        host: readHostPlayback({
          current_song: { id: 1 },
          queue: [1, 2],
          source_playlist_id: 8,
        }),
        podcastPlaylistId: 8,
        addedSongIds: [2, 3],
        podcastMemberIds: [1, 2, 3],
      })
    ).toEqual([3]);
  });

  it("rebuild keeps the current index after reorder", () => {
    expect(
      planRebuildLiveQueue({
        host: readHostPlayback({
          current_song: { id: 2 },
          current_time: 44,
          queue: [1, 2, 3],
          source_playlist_id: 8,
        }),
        podcastPlaylistId: 8,
        nextIds: [3, 2],
        podcastMemberIds: [2, 3],
      })
    ).toEqual({ ids: [3, 2], startIndex: 1, resumeSec: 44 });
  });

  it("dropCurrentIfMissing reshapes after auto-removing a finished current", () => {
    expect(
      planRebuildLiveQueue({
        host: readHostPlayback({
          current_song: { id: 2 },
          current_time: 1800,
          is_playing: false,
          queue: [1, 2, 3],
          source_playlist_id: 8,
        }),
        podcastPlaylistId: 8,
        nextIds: [1, 3],
        podcastMemberIds: [1, 2, 3],
        dropCurrentIfMissing: true,
      })
    ).toEqual({ ids: [1, 3], startIndex: 1, resumeSec: null });
  });
});

describe("planAdoptHostOrder", () => {
  it("adopts a pure host reorder under the podcast source playlist", () => {
    expect(
      planAdoptHostOrder({
        host: readHostPlayback({
          current_song: { id: 2 },
          queue: [3, 2, 1],
          source_playlist_id: 8,
        }),
        podcastPlaylistId: 8,
        podcastIds: [1, 2, 3],
      })
    ).toEqual({ nextIds: [3, 2, 1] });
  });

  it("returns null when order already matches", () => {
    expect(
      planAdoptHostOrder({
        host: readHostPlayback({
          queue: [1, 2, 3],
          source_playlist_id: 8,
        }),
        podcastPlaylistId: 8,
        podcastIds: [1, 2, 3],
      })
    ).toBeNull();
  });

  it("returns null for a different source playlist or membership drift", () => {
    expect(
      planAdoptHostOrder({
        host: readHostPlayback({
          queue: [3, 2, 1],
          source_playlist_id: 9,
        }),
        podcastPlaylistId: 8,
        podcastIds: [1, 2, 3],
      })
    ).toBeNull();
    expect(
      planAdoptHostOrder({
        host: readHostPlayback({
          queue: [3, 2],
          source_playlist_id: 8,
        }),
        podcastPlaylistId: 8,
        podcastIds: [1, 2, 3],
      })
    ).toBeNull();
  });
});
