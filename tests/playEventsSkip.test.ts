import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetPlayEventStateForTests,
  computePlaySeekTarget,
  handlePlayEvent,
  pollOutroWatch,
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
  getState?: ReturnType<typeof vi.fn>;
} = {}) {
  __resetStorageLocksForTests();
  __resetPlayEventStateForTests();
  const bag: Bag = {};
  const songs: Record<number, unknown> = {};
  bag.__songs = songs;
  const seek = opts.seek || vi.fn(async () => {});
  const getState =
    opts.getState ||
    vi.fn(async () => ({
      current_song: { id: 99 },
      current_time: 0,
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
    player: { seek, getState },
    log: { info() {}, warn() {} },
  };
  return { bag, songs, seek, getState };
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
