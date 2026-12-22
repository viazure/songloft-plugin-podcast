import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { host, api } = vi.hoisted(() => {
  const host = {
    hasSetQueue: vi.fn(() => true),
    canApplyLiveQueuePatches: vi.fn(() => false),
    applyLiveQueuePatches: vi.fn(async () => false),
    getState: vi.fn(async () => ({ is_playing: false, queue: [] })),
    onStateChange: vi.fn(() => () => {}),
    play: vi.fn(async () => {}),
    pause: vi.fn(async () => {}),
    replaceQueueAndPlay: vi.fn(async () => {}),
    setPlayMode: vi.fn(async () => {}),
    seek: vi.fn(async () => {}),
  };
  const api = {
    saveProgress: vi.fn(async () => ({ ok: true })),
    rememberSongMapping: vi.fn(async () => ({ ok: true })),
    queueRemove: vi.fn(async () => ({ ok: true })),
    queue: vi.fn(async () => ({ ok: true, songs: [], meta: null })),
  };
  return { host, api };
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
  FOREGROUND_FLUSH_INTERVAL_MS,
  HOST_SYNC_INTERVAL_MS,
  __resetProgressFlushForTests,
  flushLeavingTrackProgress,
  flushProgress,
  resyncProgressFromHost,
  setCapabilities,
  startProgressTracking,
} from "../ui/lib/actions.js";

function setVisibility(state: "visible" | "hidden") {
  const doc = globalThis as typeof globalThis & {
    document: Document & { hidden: boolean; visibilityState: string };
  };
  Object.defineProperty(doc.document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  Object.defineProperty(doc.document, "hidden", {
    configurable: true,
    get: () => state === "hidden",
  });
}

describe("foreground progress flush (visibility + timer)", () => {
  let stopTracking: (() => void) | null = null;

  beforeEach(() => {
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
        dispatchEvent(ev: Event) {
          for (const fn of listeners.get(ev.type) || []) fn(ev);
          return true;
        },
        querySelector: () => null,
      } as unknown as Document;
    }
    setVisibility("visible");
    vi.clearAllMocks();
    vi.useFakeTimers();
    __resetProgressFlushForTests();
    setCapabilities({ available: true, hasPlayer: true });
    patch({
      queueSongs: [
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
          progress: { positionSec: 0, durationSec: 600, completed: false },
        },
      ],
      queueMeta: { playlistId: 8, playlistName: "播客" },
      settings: {},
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

  it("visibility resync writes the current host position for the playing episode", async () => {
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 18,
      durationSec: 994,
    });
    host.getState.mockResolvedValue({
      is_playing: true,
      current_song: { id: 11, title: "Agili" },
      current_time: 187,
      duration: 994,
      queue: [11, 12],
    });

    await resyncProgressFromHost();

    expect(host.getState).toHaveBeenCalled();
    expect(api.saveProgress).toHaveBeenCalledTimes(1);
    expect(api.saveProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        feedUrl: "https://ex/a",
        guid: "agili",
        positionSec: 187,
        durationSec: 994,
        lastSongId: 11,
      })
    );
  });

  it("skips an identical second flush within the dedupe window", async () => {
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 120,
      durationSec: 994,
    });
    host.getState.mockResolvedValue({
      is_playing: true,
      current_song: { id: 11 },
      current_time: 120,
      duration: 994,
      queue: [11],
    });

    await resyncProgressFromHost();
    await flushProgress();
    expect(api.saveProgress).toHaveBeenCalledTimes(1);
  });

  it("does not run the foreground timer while document is hidden", async () => {
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 40,
      durationSec: 994,
    });
    stopTracking = startProgressTracking();
    api.saveProgress.mockClear();

    setVisibility("hidden");
    await vi.advanceTimersByTimeAsync(FOREGROUND_FLUSH_INTERVAL_MS * 3);
    expect(api.saveProgress).not.toHaveBeenCalled();
  });

  it("foreground timer flushes while visible and playing", async () => {
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 40,
      durationSec: 994,
    });
    stopTracking = startProgressTracking();
    api.saveProgress.mockClear();
    setVisibility("visible");

    await vi.advanceTimersByTimeAsync(FOREGROUND_FLUSH_INTERVAL_MS);
    expect(api.saveProgress).toHaveBeenCalled();
    const body = api.saveProgress.mock.calls[0][0];
    expect(body.feedUrl).toBe("https://ex/a");
    expect(body.guid).toBe("agili");
    expect(body.completed).toBeUndefined();
    expect(Number(body.positionSec)).toBeGreaterThanOrEqual(40);
  });

  it("track change without near-end does not mark the previous episode completed", async () => {
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 18,
      durationSec: 994,
    });
    host.getState.mockResolvedValue({
      is_playing: true,
      current_song: { id: 12, title: "Randy" },
      current_time: 5,
      duration: 600,
      queue: [12],
    });

    await resyncProgressFromHost();

    const completedPrev = api.saveProgress.mock.calls.filter(
      (c) => c[0]?.guid === "agili" && c[0]?.completed === true
    );
    expect(completedPrev).toHaveLength(0);
    // Current track may be flushed once hydrated; if identity missing, flush no-ops.
    const completedCurrent = api.saveProgress.mock.calls.filter((c) => c[0]?.completed === true);
    expect(completedCurrent).toHaveLength(0);
    // Leaving mid-track must still persist the just-heard position (max-mode).
    const leftAgili = api.saveProgress.mock.calls.filter(
      (c) => c[0]?.guid === "agili" && c[0]?.completed !== true
    );
    expect(leftAgili.length).toBeGreaterThan(0);
    expect(Number(leftAgili[0][0].positionSec)).toBeGreaterThanOrEqual(18);
  });

  it("flushLeavingTrackProgress writes mid-track leave and ignores restart-at-0 stubs", async () => {
    patch({
      queueSongs: [
        {
          id: 11,
          feedUrl: "https://ex/a",
          guid: "agili",
          title: "Agili",
          durationSec: 994,
          progress: { positionSec: 10, durationSec: 994 },
        },
      ],
    });
    expect(
      await flushLeavingTrackProgress(
        11,
        { feedUrl: "https://ex/a", guid: "agili", durationSec: 994 },
        240,
        994
      )
    ).toBe(true);
    expect(api.saveProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        feedUrl: "https://ex/a",
        guid: "agili",
        positionSec: 240,
      })
    );
    expect(api.saveProgress.mock.calls[0][0].seek).toBeUndefined();
    expect(getData().queueSongs[0].progress.positionSec).toBe(240);

    api.saveProgress.mockClear();
    expect(
      await flushLeavingTrackProgress(
        11,
        { feedUrl: "https://ex/a", guid: "agili", durationSec: 994 },
        0.5,
        994
      )
    ).toBe(false);
    expect(api.saveProgress).not.toHaveBeenCalled();
  });

  it("ended completed:true still writes after a recent position flush", async () => {
    let listener: ((st: Record<string, unknown>) => void) | null = null;
    host.onStateChange.mockImplementation((fn: (st: Record<string, unknown>) => void) => {
      listener = fn;
      return () => {};
    });
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 40,
      durationSec: 994,
    });
    stopTracking = startProgressTracking();
    expect(listener).toBeTypeOf("function");
    listener!({
      is_playing: true,
      current_song: { id: 11, title: "Agili" },
      current_time: 40,
      duration: 994,
      queue: [11, 12],
    });
    await Promise.resolve();
    api.saveProgress.mockClear();
    listener!({
      is_playing: false,
      current_song: { id: 11, title: "Agili" },
      current_time: 994,
      duration: 994,
      queue: [11, 12],
    });
    await Promise.resolve();
    const completed = api.saveProgress.mock.calls.filter((c) => c[0]?.completed === true);
    expect(completed.length).toBeGreaterThan(0);
  });

  it("a host clock reset after a play request never saves the previous track's position", async () => {
    let listener: ((st: Record<string, unknown>) => void) | null = null;
    host.onStateChange.mockImplementation((fn: (st: Record<string, unknown>) => void) => {
      listener = fn;
      return () => {};
    });
    Playback.beginPlayRequest({
      songId: 11,
      title: "Agili",
      feedUrl: "https://ex/a",
      guid: "agili",
      durationSec: 994,
    });
    stopTracking = startProgressTracking();
    expect(listener).toBeTypeOf("function");

    // The host swaps in the requested song while still carrying the old 7502s clock.
    listener!({
      is_playing: true,
      current_song: { id: 11, title: "Agili" },
      current_time: 7502.285,
      duration: 9216,
      queue: [11, 12],
    });
    await Promise.resolve();
    listener!({
      is_playing: true,
      current_song: { id: 11, title: "Agili" },
      current_time: 0,
      duration: 994,
      queue: [11, 12],
    });
    await Promise.resolve();
    await Promise.resolve();

    const bodies = api.saveProgress.mock.calls.map((c) => c[0] as Record<string, unknown>);
    const agili = bodies.filter((b) => b.guid === "agili");
    expect(agili.every((b) => Number(b.positionSec || 0) < 10)).toBe(true);
    expect(Playback.get().positionSec).toBeLessThan(2);
  });

  it("ended marks completed and, by default, removes the row from「播客」", async () => {
    let listener: ((st: Record<string, unknown>) => void) | null = null;
    host.onStateChange.mockImplementation((fn: (st: Record<string, unknown>) => void) => {
      listener = fn;
      return () => {};
    });
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 992,
      durationSec: 994,
    });
    stopTracking = startProgressTracking();
    expect(listener).toBeTypeOf("function");
    listener!({
      is_playing: false,
      current_song: { id: 11, title: "Agili" },
      current_time: 994,
      duration: 994,
      queue: [11, 12],
    });
    await Promise.resolve();
    await vi.waitFor(() => expect(api.queueRemove).toHaveBeenCalledWith([11]));
    // The finished row leaves the list; the next episode stays put.
    expect(getData().queueSongs.map((s: { id: number }) => s.id)).not.toContain(11);
    const completed = api.saveProgress.mock.calls.filter((c) => c[0]?.completed === true);
    expect(completed.length).toBeGreaterThan(0);
  });

  it("keeps the row when「播完后从列表移除」is turned off", async () => {
    patch({ settings: { removeFinishedFromQueue: false } });
    let listener: ((st: Record<string, unknown>) => void) | null = null;
    host.onStateChange.mockImplementation((fn: (st: Record<string, unknown>) => void) => {
      listener = fn;
      return () => {};
    });
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 992,
      durationSec: 994,
    });
    stopTracking = startProgressTracking();
    listener!({
      is_playing: false,
      current_song: { id: 11, title: "Agili" },
      current_time: 994,
      duration: 994,
      queue: [11, 12],
    });
    await Promise.resolve();
    expect(api.queueRemove).not.toHaveBeenCalled();
    expect(getData().queueSongs.map((s: { id: number }) => s.id)).toEqual([11, 12]);
  });

  it("near-end track change marks completed and removes the finished row", async () => {
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 992,
      durationSec: 994,
    });
    host.getState.mockResolvedValue({
      is_playing: true,
      current_song: { id: 12, title: "Randy" },
      current_time: 5,
      duration: 600,
      queue: [12],
    });

    await resyncProgressFromHost();

    await vi.waitFor(() => expect(api.queueRemove).toHaveBeenCalledWith([11]));
    const completedPrev = api.saveProgress.mock.calls.filter(
      (c) => c[0]?.guid === "agili" && c[0]?.completed === true
    );
    expect(completedPrev.length).toBeGreaterThan(0);
  });

  it("paused visibility resync must not overwrite shared progress", async () => {
    // Another client may have written a newer bookmark into plugin storage.
    // This endpoint is paused at an older host clock — opening the plugin must
    // not push that stale position as「最新」.
    Playback.setPhase("paused", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 40,
      durationSec: 994,
    });
    host.getState.mockResolvedValue({
      is_playing: false,
      current_song: { id: 11, title: "Agili" },
      current_time: 40,
      duration: 994,
      queue: [11, 12],
    });

    await resyncProgressFromHost();
    expect(host.getState).toHaveBeenCalled();
    expect(api.saveProgress).not.toHaveBeenCalled();
    expect(await flushProgress()).toBe(false);
    expect(api.saveProgress).not.toHaveBeenCalled();
  });

  it("skips resync entirely while hidden", async () => {
    setVisibility("hidden");
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 18,
      durationSec: 994,
    });
    host.getState.mockResolvedValue({
      is_playing: true,
      current_song: { id: 11 },
      current_time: 200,
      duration: 994,
    });
    await resyncProgressFromHost();
    expect(host.getState).not.toHaveBeenCalled();
    expect(api.saveProgress).not.toHaveBeenCalled();
  });

  it("latest leave uses the actual played point instead of an old completed row bookmark", async () => {
    let listener: ((st: Record<string, unknown>) => void) | null = null;
    host.onStateChange.mockImplementation((fn: (st: Record<string, unknown>) => void) => {
      listener = fn;
      return () => {};
    });
    patch({
      queueSongs: [
        {
          id: 11,
          title: "Agili",
          feedUrl: "https://ex/a",
          guid: "agili",
          duration: 994,
          progress: { positionSec: 994, durationSec: 994, completed: true },
        },
        {
          id: 12,
          title: "Randy",
          feedUrl: "https://ex/b",
          guid: "randy",
          duration: 600,
          progress: { positionSec: 0, durationSec: 600, completed: false },
        },
      ],
      queueMeta: { playlistId: 8, playlistName: "播客" },
    });
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 5,
      durationSec: 994,
    });
    __resetProgressFlushForTests();
    stopTracking = startProgressTracking();
    api.saveProgress.mockClear();
    api.queueRemove.mockClear();

    listener!({
      is_playing: true,
      current_song: { id: 12, title: "Randy" },
      current_time: 0,
      duration: 600,
      queue: [11, 12],
      source_playlist_id: 8,
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    const left = api.saveProgress.mock.calls
      .map((c) => c[0] as Record<string, unknown>)
      .filter((b) => b.guid === "agili");
    expect(left.length).toBeGreaterThan(0);
    expect(Number(left[left.length - 1].positionSec)).toBeLessThan(10);
    expect(left.every((b) => b.completed !== true)).toBe(true);
    expect(api.queueRemove).not.toHaveBeenCalledWith([11]);
    expect(
      getData().queueSongs.find((s: { id: number }) => s.id === 11)?.progress?.positionSec
    ).toBeLessThan(10);
  });

  it("does not advance while the host is buffering, then follows real host ticks via polling", async () => {
    const stateAt = (time: number) => ({
      is_playing: true,
      current_song: { id: 11, title: "Agili" },
      current_time: time,
      duration: 994,
      queue: [11, 12],
      source_playlist_id: 8,
    });
    host.getState.mockResolvedValue(stateAt(0));
    Playback.setPhase("playing", {
      current: {
        songId: 11,
        feedUrl: "https://ex/a",
        guid: "agili",
        title: "Agili",
        durationSec: 994,
      },
      hostSongId: 11,
      positionSec: 0,
      durationSec: 994,
    });
    stopTracking = startProgressTracking();

    await vi.advanceTimersByTimeAsync(HOST_SYNC_INTERVAL_MS * 5);
    expect(Playback.get().positionSec).toBe(0);
    expect(Playback.livePositionSec(Playback.get())).toBe(0);

    host.getState.mockResolvedValue(stateAt(1.2));
    await vi.advanceTimersByTimeAsync(HOST_SYNC_INTERVAL_MS);
    expect(Playback.get().positionSec).toBe(1.2);
    expect(Playback.livePositionSec(Playback.get())).toBe(1.2);

    host.getState.mockResolvedValue(stateAt(2.4));
    await vi.advanceTimersByTimeAsync(HOST_SYNC_INTERVAL_MS);
    expect(Playback.get().positionSec).toBe(2.4);
  });
});

describe("near-zero flush for a「已听完」episode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetProgressFlushForTests();
    setCapabilities({ available: true, hasPlayer: true });
    Playback.setPhase("idle", { current: null, hostSongId: null, positionSec: 0, durationSec: null });
  });

  function setup(completed: boolean) {
    patch({
      queueSongs: [],
      recent: [],
      favorites: [],
      history: [
        {
          songId: 21,
          feedUrl: "https://ex/h",
          guid: "done",
          positionSec: 0,
          durationSec: 2179,
          completed,
          manualCompleted: false,
        },
      ],
      settings: {},
    });
    Playback.setPhase("paused", {
      current: { songId: 21, feedUrl: "https://ex/h", guid: "done", title: "H", durationSec: 2179 },
      hostSongId: 21,
      positionSec: 0,
      durationSec: 2179,
    });
  }

  it("saves the intro position when the episode is still「已听完」", async () => {
    setup(true);
    expect(await flushProgress({ positionSec: 0, force: true })).toBe(true);
    expect(api.saveProgress).toHaveBeenCalledWith(
      expect.objectContaining({ guid: "done", positionSec: 0, seek: false })
    );
    const body = api.saveProgress.mock.calls[0][0] as Record<string, unknown>;
    expect(body.completed).toBeUndefined();
  });

  it("still drops intro noise for an episode that is not「已听完」", async () => {
    setup(false);
    expect(await flushProgress({ positionSec: 0, force: true })).toBe(false);
    expect(api.saveProgress).not.toHaveBeenCalled();
  });
});
