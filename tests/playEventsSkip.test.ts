import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetPlayEventStateForTests,
  computePlaySeekTarget,
  handlePlayEvent,
  peekUiPrevPromoteNeed,
  pollOutroWatch,
  previousSongIdInQueue,
  resolveSkipPairForFeed,
} from "../src/playEvents";
import {
  __resetStorageLocksForTests,
  getProgress,
  saveSettings,
  saveSubscriptions,
  upsertProgress,
} from "../src/store";

type Bag = Record<string, unknown>;

function install(opts: {
  seek?: ReturnType<typeof vi.fn>;
  play?: ReturnType<typeof vi.fn>;
  getState?: ReturnType<typeof vi.fn>;
} = {}) {
  __resetStorageLocksForTests();
  __resetPlayEventStateForTests();
  const bag: Bag = {};
  const songs: Record<number, unknown> = {};
  bag.__songs = songs;
  const seek = opts.seek || vi.fn(async () => {});
  const play = opts.play || vi.fn(async () => {});
  const getState =
    opts.getState ||
    vi.fn(async () => ({
      current_song: { id: 99 },
      current_time: 0,
      queue: [99],
    }));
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
    playlists: {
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
      async removeSongs() {},
      async reorder() {},
    },
    player: { seek, play, getState },
    log: { info() {}, warn() {} },
  };
  return { bag, songs, seek, play, getState };
}

describe("computePlaySeekTarget", () => {
  it("jumps to skip-intro when there is no mid-track progress", () => {
    expect(computePlaySeekTarget(null, 3600, 90)).toBe(90);
    expect(computePlaySeekTarget({ positionSec: 0, completed: false }, 3600, 90)).toBe(90);
  });

  it("keeps saved mid-track progress even inside the intro window", () => {
    expect(
      computePlaySeekTarget({ positionSec: 40, durationSec: 3600, completed: false }, 3600, 90)
    ).toBe(40);
  });

  it("returns null when there is nothing to seek", () => {
    expect(computePlaySeekTarget(null, 3600, 0)).toBeNull();
    expect(computePlaySeekTarget({ positionSec: 2, completed: false }, 3600, 0)).toBeNull();
  });
});

describe("previousSongIdInQueue", () => {
  it("returns the predecessor in live queue order", () => {
    expect(previousSongIdInQueue([10, 20, 30], 20)).toBe(10);
    expect(previousSongIdInQueue([10, 20, 30], 30)).toBe(20);
  });

  it("returns null at the head or when current is missing", () => {
    expect(previousSongIdInQueue([10, 20], 10)).toBeNull();
    expect(previousSongIdInQueue([10, 20], 99)).toBeNull();
    expect(previousSongIdInQueue([], 10)).toBeNull();
  });
});

describe("playEvents skip intro/outro", () => {
  afterEach(() => {
    __resetPlayEventStateForTests();
    vi.useRealTimers();
  });

  beforeEach(async () => {
    const { songs } = install();
    songs[99] = {
      id: 99,
      title: "Ep",
      artist: "Show",
      duration: 1000,
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-99",
        enclosureUrl: "https://cdn/a.mp3",
      }),
    };
    await saveSettings({ podcastPlaylistId: 1, podcastPlaylistName: "播客" });
    await saveSubscriptions([
      {
        id: "sub-1",
        url: "https://pod.example/feed.xml",
        title: "Show",
        skipIntroSec: 90,
        skipOutroSec: 60,
        episodes: [
          {
            guid: "ep-99",
            title: "Ep",
            enclosureUrl: "https://cdn/a.mp3",
            durationSec: 1000,
          },
        ],
      } as never,
    ]);
  });

  it("resolveSkipPairForFeed reads subscription skip fields", async () => {
    const pair = await resolveSkipPairForFeed("https://pod.example/feed.xml");
    expect(pair).toEqual({ intro: 90, outro: 60 });
  });

  it("seeks to skip-intro on play when there is no bookmark", async () => {
    const seek = vi.fn(async () => {});
    const getState = vi.fn(async () => ({
      current_song: { id: 99 },
      current_time: 90,
    }));
    install({ seek, getState });
    const { songs } = install({ seek, getState });
    songs[99] = {
      id: 99,
      title: "Ep",
      artist: "Show",
      duration: 1000,
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-99",
        enclosureUrl: "https://cdn/a.mp3",
      }),
    };
    await saveSettings({ podcastPlaylistId: 1, podcastPlaylistName: "播客" });
    await saveSubscriptions([
      {
        id: "sub-1",
        url: "https://pod.example/feed.xml",
        title: "Show",
        skipIntroSec: 90,
        skipOutroSec: 60,
        episodes: [
          {
            guid: "ep-99",
            title: "Ep",
            enclosureUrl: "https://cdn/a.mp3",
            durationSec: 1000,
          },
        ],
      } as never,
    ]);

    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 1000,
    });
    // resumePlaybackPosition is fire-and-forget; give retries a moment.
    await vi.waitFor(() => {
      expect(seek).toHaveBeenCalled();
    });
    expect(seek.mock.calls.some((c) => Number(c[0]) === 90)).toBe(true);
  });

  it("does not pull playhead back to intro when a mid-track bookmark exists", async () => {
    const seek = vi.fn(async () => {});
    const getState = vi.fn(async () => ({
      current_song: { id: 99 },
      current_time: 200,
    }));
    const { songs } = install({ seek, getState });
    songs[99] = {
      id: 99,
      title: "Ep",
      artist: "Show",
      duration: 1000,
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-99",
        enclosureUrl: "https://cdn/a.mp3",
      }),
    };
    await saveSettings({ podcastPlaylistId: 1, podcastPlaylistName: "播客" });
    await saveSubscriptions([
      {
        id: "sub-1",
        url: "https://pod.example/feed.xml",
        title: "Show",
        skipIntroSec: 90,
        skipOutroSec: 60,
        episodes: [
          {
            guid: "ep-99",
            title: "Ep",
            enclosureUrl: "https://cdn/a.mp3",
            durationSec: 1000,
          },
        ],
      } as never,
    ]);
    await upsertProgress({
      feedUrl: "https://pod.example/feed.xml",
      guid: "ep-99",
      positionSec: 200,
      durationSec: 1000,
    });

    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 2000,
    });
    await vi.waitFor(() => {
      expect(seek).toHaveBeenCalled();
    });
    expect(seek.mock.calls.some((c) => Number(c[0]) === 200)).toBe(true);
    expect(seek.mock.calls.every((c) => Number(c[0]) !== 90)).toBe(true);
  });

  it("flags uiPrevPromoteNeed when backend cannot play(previous)", async () => {
    const seek = vi.fn(async () => {});
    const play = vi.fn(async () => {
      throw new Error("player unavailable in plugin backend");
    });
    const getState = vi.fn(async () => ({
      current_song: { id: 99 },
      current_time: 0,
      queue: [98, 99],
    }));
    const { songs } = install({ seek, play, getState });
    songs[99] = {
      id: 99,
      title: "Ep",
      artist: "Show",
      duration: 1000,
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-99",
        enclosureUrl: "https://cdn/a.mp3",
      }),
    };
    await handlePlayEvent({
      type: "skip",
      song: { id: 99, title: "Ep" },
      source: "songloft-player",
      timestamp: 5000,
    });
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep" },
      source: "songloft-player",
      timestamp: 5100,
    });
    const need = peekUiPrevPromoteNeed();
    expect(need).not.toBeNull();
    expect(need!.songId).toBe(99);
  });

  it("promotes host mid-track prev restart into play(previous) track change", async () => {
    const seek = vi.fn(async () => {});
    const play = vi.fn(async () => {});
    let reportedTime = 90;
    const getState = vi.fn(async () => ({
      current_song: { id: 99 },
      current_time: reportedTime,
      queue: [98, 99],
    }));
    const { songs } = install({ seek, play, getState });
    songs[98] = {
      id: 98,
      title: "Prev",
      artist: "Show",
      duration: 800,
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-98",
        enclosureUrl: "https://cdn/b.mp3",
      }),
    };
    songs[99] = {
      id: 99,
      title: "Ep",
      artist: "Show",
      duration: 1000,
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-99",
        enclosureUrl: "https://cdn/a.mp3",
      }),
    };
    await saveSettings({ podcastPlaylistId: 1, podcastPlaylistName: "播客" });
    await saveSubscriptions([
      {
        id: "sub-1",
        url: "https://pod.example/feed.xml",
        title: "Show",
        skipIntroSec: 90,
        skipOutroSec: 0,
        episodes: [
          {
            guid: "ep-98",
            title: "Prev",
            enclosureUrl: "https://cdn/b.mp3",
            durationSec: 800,
          },
          {
            guid: "ep-99",
            title: "Ep",
            enclosureUrl: "https://cdn/a.mp3",
            durationSec: 1000,
          },
        ],
      } as never,
    ]);

    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 1000,
    });
    await vi.waitFor(() => {
      expect(seek).toHaveBeenCalled();
    });
    await new Promise((r) => setTimeout(r, 600));
    seek.mockClear();
    play.mockClear();
    reportedTime = 0;

    // Host「上一曲」mid-track: skip then play same songId (restart from 0).
    await handlePlayEvent({
      type: "skip",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 2000,
    });
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 2100,
    });

    expect(play).toHaveBeenCalledWith(98);
    await new Promise((r) => setTimeout(r, 700));
    expect(seek).not.toHaveBeenCalled();
  });

  it("leaves restart at 0 when already first in the live queue", async () => {
    const seek = vi.fn(async () => {});
    const play = vi.fn(async () => {});
    let reportedTime = 90;
    const getState = vi.fn(async () => ({
      current_song: { id: 99 },
      current_time: reportedTime,
      queue: [99],
    }));
    const { songs } = install({ seek, play, getState });
    songs[99] = {
      id: 99,
      title: "Ep",
      artist: "Show",
      duration: 1000,
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-99",
        enclosureUrl: "https://cdn/a.mp3",
      }),
    };
    await saveSettings({ podcastPlaylistId: 1, podcastPlaylistName: "播客" });
    await saveSubscriptions([
      {
        id: "sub-1",
        url: "https://pod.example/feed.xml",
        title: "Show",
        skipIntroSec: 90,
        skipOutroSec: 0,
        episodes: [
          {
            guid: "ep-99",
            title: "Ep",
            enclosureUrl: "https://cdn/a.mp3",
            durationSec: 1000,
          },
        ],
      } as never,
    ]);

    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 1000,
    });
    await vi.waitFor(() => {
      expect(seek).toHaveBeenCalled();
    });
    await new Promise((r) => setTimeout(r, 600));
    seek.mockClear();
    play.mockClear();
    reportedTime = 0;

    await handlePlayEvent({
      type: "skip",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 2000,
    });
    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 2100,
    });

    expect(play).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 700));
    expect(seek).not.toHaveBeenCalled();
  });

  it("still applies skip-intro when skip was a different song", async () => {
    const seek = vi.fn(async () => {});
    let currentId = 98;
    let reportedTime = 90;
    const getState = vi.fn(async () => ({
      current_song: { id: currentId },
      current_time: reportedTime,
    }));
    const { songs } = install({ seek, getState });
    songs[98] = {
      id: 98,
      title: "Other",
      artist: "Show",
      duration: 800,
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-98",
        enclosureUrl: "https://cdn/b.mp3",
      }),
    };
    songs[99] = {
      id: 99,
      title: "Ep",
      artist: "Show",
      duration: 1000,
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-99",
        enclosureUrl: "https://cdn/a.mp3",
      }),
    };
    await saveSettings({ podcastPlaylistId: 1, podcastPlaylistName: "播客" });
    await saveSubscriptions([
      {
        id: "sub-1",
        url: "https://pod.example/feed.xml",
        title: "Show",
        skipIntroSec: 90,
        skipOutroSec: 0,
        episodes: [
          {
            guid: "ep-98",
            title: "Other",
            enclosureUrl: "https://cdn/b.mp3",
            durationSec: 800,
          },
          {
            guid: "ep-99",
            title: "Ep",
            enclosureUrl: "https://cdn/a.mp3",
            durationSec: 1000,
          },
        ],
      } as never,
    ]);

    await handlePlayEvent({
      type: "play",
      song: { id: 98, title: "Other", artist: "Show" },
      source: "songloft-player",
      timestamp: 1000,
    });
    await vi.waitFor(() => {
      expect(seek).toHaveBeenCalled();
    });
    await new Promise((r) => setTimeout(r, 600));
    seek.mockClear();

    await handlePlayEvent({
      type: "skip",
      song: { id: 98, title: "Other", artist: "Show" },
      source: "songloft-player",
      timestamp: 2000,
    });
    currentId = 99;
    reportedTime = 90;

    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 2100,
    });
    await vi.waitFor(() => {
      expect(seek).toHaveBeenCalled();
    });
    expect(seek.mock.calls.some((c) => Number(c[0]) === 90)).toBe(true);
  });

  it("pollOutroWatch seeks near the end inside the outro window", async () => {
    const seek = vi.fn(async () => {});
    const getState = vi.fn(async () => ({
      current_song: { id: 99, duration: 1000 },
      current_time: 950,
      duration: 1000,
    }));
    const { songs } = install({ seek, getState });
    songs[99] = {
      id: 99,
      title: "Ep",
      artist: "Show",
      duration: 1000,
      source_data: JSON.stringify({
        feedUrl: "https://pod.example/feed.xml",
        guid: "ep-99",
        enclosureUrl: "https://cdn/a.mp3",
      }),
    };
    await saveSettings({
      podcastPlaylistId: 1,
      podcastPlaylistName: "播客",
      removeFinishedFromQueue: false,
    });
    await saveSubscriptions([
      {
        id: "sub-1",
        url: "https://pod.example/feed.xml",
        title: "Show",
        skipIntroSec: 0,
        skipOutroSec: 60,
        episodes: [
          {
            guid: "ep-99",
            title: "Ep",
            enclosureUrl: "https://cdn/a.mp3",
            durationSec: 1000,
          },
        ],
      } as never,
    ]);

    await handlePlayEvent({
      type: "play",
      song: { id: 99, title: "Ep", artist: "Show" },
      source: "songloft-player",
      timestamp: 3000,
    });

    const fired = await pollOutroWatch();
    expect(fired).toBe(true);
    expect(seek).toHaveBeenCalled();
    const last = seek.mock.calls[seek.mock.calls.length - 1][0];
    expect(Number(last)).toBeGreaterThan(990);
    const prog = await getProgress("https://pod.example/feed.xml", "ep-99");
    expect(prog?.completed).toBe(true);
  });
});
