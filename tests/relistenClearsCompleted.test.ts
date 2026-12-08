import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { host, api, queuePlayFront } = vi.hoisted(() => {
  const host = {
    hasSetQueue: vi.fn(() => true),
    getState: vi.fn(async () => ({ is_playing: false, queue: [] })),
    onStateChange: vi.fn(() => () => {}),
    play: vi.fn(async () => {}),
    pause: vi.fn(async () => {}),
    replaceQueueAndPlay: vi.fn(async () => {}),
    setPlayMode: vi.fn(async () => {}),
    seek: vi.fn(async () => {}),
  };
  const api = {
    prepare: vi.fn(),
    saveProgress: vi.fn(async () => ({ ok: true })),
    recordHistory: vi.fn(async () => ({ ok: true })),
    getProgressOne: vi.fn(async () => ({ ok: true, progress: null })),
    rememberSongMapping: vi.fn(async () => ({ ok: true })),
    queueReorder: vi.fn(),
    queueRemove: vi.fn(async () => ({ ok: true })),
    queuePlayFront: vi.fn(async () => ({ ok: true, moved: false, songIds: [] })),
    queue: vi.fn(async () => ({ ok: true, songs: [], meta: null })),
  };
  return { host, api, queuePlayFront: api.queuePlayFront };
});

vi.mock("../ui/lib/toast.js", () => ({ toast: vi.fn(), clearToast: vi.fn() }));
vi.mock("../ui/lib/modal.js", () => ({
  openModal: vi.fn(),
  closeModal: vi.fn(),
  uiConfirm: vi.fn(async () => true),
  closePopovers: vi.fn(),
}));
vi.mock("../ui/lib/host.js", () => host);
vi.mock("../ui/lib/api.js", () => ({ api }));

import * as Playback from "../ui/lib/playback.js";
import { getData, patch } from "../ui/lib/store.js";
import {
  __resetProgressFlushForTests,
  playEpisode,
  setCapabilities,
  startProgressTracking,
} from "../ui/lib/actions.js";

type Body = Record<string, unknown>;

const SONGS = [
  {
    id: 11,
    title: "Agili",
    feedUrl: "https://ex/a",
    guid: "agili",
    duration: 994,
    progress: { positionSec: 18, durationSec: 994, completed: false },
  },
  {
    id: 12,
    title: "Randy",
    feedUrl: "https://ex/b",
    guid: "randy",
    duration: 600,
    // Already「已听完」.
    progress: { positionSec: 600, durationSec: 600, completed: true },
  },
];

function savedBodies(): Body[] {
  return api.saveProgress.mock.calls.map((c) => c[0] as Body);
}
function relistenClears(guid: string): Body[] {
  return savedBodies().filter(
    (b) => b.guid === guid && b.seek === true && b.completed === false && b.positionSec === 0
  );
}

function installDocument() {
  const g = globalThis as typeof globalThis & { document?: Document };
  if (!g.document || typeof g.document.addEventListener !== "function") {
    const listeners = new Map<string, Set<EventListener>>();
    g.document = {
      visibilityState: "visible",
      hidden: false,
      addEventListener(type: string, fn: EventListener) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: EventListener) {
        listeners.get(type)?.delete(fn);
      },
      querySelector: () => null,
    } as unknown as Document;
  }
}

describe("P2 relisten clears completed (UI)", () => {
  let stopTracking: (() => void) | null = null;
  let stateListener: ((st: unknown) => void) | null = null;

  beforeEach(() => {
    installDocument();
    vi.clearAllMocks();
    vi.useFakeTimers();
    __resetProgressFlushForTests();
    setCapabilities({ available: true, hasPlayer: true });
    host.onStateChange.mockImplementation((cb: (st: unknown) => void) => {
      stateListener = cb;
      return () => {};
    });
    api.queue.mockImplementation(async () => ({
      ok: true,
      songs: SONGS.map((s) => ({ ...s, progress: { ...s.progress } })),
      meta: null,
      playlistId: 8,
      playlistName: "播客",
    }));
    queuePlayFront.mockImplementation(async (songId: number) => {
      const others = SONGS.map((s) => s.id).filter((id) => id !== Number(songId));
      return {
        ok: true,
        moved: true,
        playlistId: 8,
        playlistName: "播客",
        songIds: [Number(songId), ...others],
      };
    });
    patch({
      queueSongs: SONGS.map((s) => ({ ...s, progress: { ...s.progress } })),
      queueMeta: { playlistId: 8, playlistName: "播客" },
    });
    Playback.setPhase("idle", {
      current: null,
      hostSongId: null,
      positionSec: 0,
      durationSec: null,
    });
  });

  afterEach(() => {
    if (stopTracking) {
      stopTracking();
      stopTracking = null;
    }
    vi.useRealTimers();
    __resetProgressFlushForTests();
  });

  it("explicit plugin play of a finished episode clears completed with seek 0", async () => {
    host.getState
      .mockResolvedValueOnce({ is_playing: false, queue: [], play_mode: "order" })
      .mockResolvedValue({
        is_playing: true,
        current_song: { id: 12, title: "Randy" },
        current_time: 0,
        duration: 600,
        queue: [12, 11],
        current_index: 0,
        play_mode: "order",
      });

    const p = playEpisode(
      { songId: 12, title: "Randy", feedUrl: "https://ex/b", guid: "randy", durationSec: 600 },
      { fromWaitlist: true }
    );
    await vi.runAllTimersAsync();
    await p;

    expect(host.replaceQueueAndPlay).toHaveBeenCalled();
    await vi.waitFor(() => expect(relistenClears("randy")).toHaveLength(1));
    // No plain max-mode touch that could race the clear.
    const plainTouch = savedBodies().filter(
      (b) => b.guid === "randy" && b.seek !== true && b.positionSec === undefined
    );
    expect(plainTouch).toHaveLength(0);
  });

  it("explicit plugin play of an unfinished mid-track episode does not clear / rewind", async () => {
    host.getState
      .mockResolvedValueOnce({ is_playing: false, queue: [], play_mode: "order" })
      .mockResolvedValue({
        is_playing: true,
        current_song: { id: 11, title: "Agili" },
        current_time: 0,
        duration: 994,
        queue: [11, 12],
        current_index: 0,
        play_mode: "order",
      });
    host.seek.mockResolvedValue(undefined);

    const p = playEpisode(
      { songId: 11, title: "Agili", feedUrl: "https://ex/a", guid: "agili", durationSec: 994 },
      { fromWaitlist: true }
    );
    await vi.runAllTimersAsync();
    await p;

    expect(relistenClears("agili")).toHaveLength(0);
  });

  it("pause → resume of the current finished episode does not clear completed", async () => {
    host.getState.mockResolvedValue({
      is_playing: false,
      current_song: { id: 12, title: "Randy" },
      current_time: 600,
      duration: 600,
      queue: [12, 11],
      current_index: 0,
      source_playlist_id: 8,
    });

    const p = playEpisode({
      songId: 12,
      title: "Randy",
      feedUrl: "https://ex/b",
      guid: "randy",
      durationSec: 600,
    });
    await vi.runAllTimersAsync();
    await p;

    expect(host.play).toHaveBeenCalled();
    expect(host.replaceQueueAndPlay).not.toHaveBeenCalled();
    expect(relistenClears("randy")).toHaveLength(0);
  });

  it("queue auto-advance onto a finished episode clears completed", async () => {
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 500,
      durationSec: 994,
    });
    stopTracking = startProgressTracking();
    expect(stateListener).toBeTypeOf("function");

    stateListener!({
      is_playing: true,
      current_song: { id: 12, title: "Randy" },
      current_time: 0,
      duration: 600,
      queue: [11, 12],
    });
    await vi.advanceTimersByTimeAsync(600);
    await vi.waitFor(() => expect(relistenClears("randy")).toHaveLength(1));
  });

  it("Host.onStateChange progress write omits completed:false (only ended sends true)", async () => {
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 100,
      durationSec: 994,
    });
    stopTracking = startProgressTracking();
    api.saveProgress.mockClear();

    stateListener!({
      is_playing: true,
      current_song: { id: 11, title: "Agili" },
      current_time: 140,
      duration: 994,
      queue: [11, 12],
    });
    await vi.advanceTimersByTimeAsync(10);

    const mine = savedBodies().filter((b) => b.guid === "agili");
    expect(mine.length).toBeGreaterThan(0);
    for (const b of mine) {
      expect(b.completed).toBeUndefined();
      expect(b.seek).not.toBe(true);
    }
  });
});
