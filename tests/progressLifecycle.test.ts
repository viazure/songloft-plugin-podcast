import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { host, api } = vi.hoisted(() => {
  const host = {
    hasSetQueue: vi.fn(() => true),
    getState: vi.fn(async () => ({ is_playing: false, queue: [] })),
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
    queueAddIds: vi.fn(async () => ({ ok: true, added: 1 })),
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
  __resetProgressFlushForTests,
  flushProgress,
  pauseAndPersistProgress,
  playEpisode,
  seekCurrentEpisodeTo,
  setCapabilities,
} from "../ui/lib/actions.js";

const EP_A = {
  songId: 11,
  title: "A",
  feedUrl: "https://ex/a",
  guid: "g-a",
  durationSec: 900,
};

const EP_B = {
  title: "B",
  feedUrl: "https://ex/b",
  guid: "g-b",
  durationSec: 1200,
};

function playingState(songId: number, extra: Record<string, unknown> = {}) {
  return {
    is_playing: true,
    current_song: { id: songId },
    current_time: 0,
    duration: 900,
    queue: [11, 12, 13],
    play_mode: "order",
    ...extra,
  };
}

function savedForGuid(guid: string) {
  return api.saveProgress.mock.calls
    .map((c) => c[0] as Record<string, unknown>)
    .filter((b) => b && b.guid === guid);
}

describe("episode progress lifecycle contract", () => {
  beforeEach(() => {
    const doc = globalThis as typeof globalThis & {
      document?: { querySelector: (s: string) => null };
    };
    if (!doc.document || typeof doc.document.querySelector !== "function") {
      doc.document = { querySelector: () => null };
    }
    vi.clearAllMocks();
    host.hasSetQueue.mockReturnValue(true);
    host.getState.mockResolvedValue({ is_playing: false, queue: [], play_mode: "order" });
    host.replaceQueueAndPlay.mockResolvedValue(undefined);
    host.setPlayMode.mockResolvedValue(undefined);
    host.pause.mockResolvedValue(undefined);
    host.seek.mockResolvedValue(undefined);
    api.prepare.mockReset();
    api.saveProgress.mockReset();
    api.saveProgress.mockResolvedValue({ ok: true });
    api.getProgressOne.mockResolvedValue({ ok: true, progress: null });
    api.recordHistory.mockResolvedValue({ ok: true });
    setCapabilities({ available: true, hasPlayer: true });
    patch({
      queueSongs: [
        { id: 11, title: "A", feedUrl: EP_A.feedUrl, guid: EP_A.guid },
        { id: 12, title: "C", feedUrl: "https://ex/c", guid: "g-c" },
        { id: 13, title: "D", feedUrl: "https://ex/d", guid: "g-d" },
      ],
      queueMeta: { playlistId: 8, playlistName: "播客" },
    });
    Playback.setPhase("idle", {
      current: null,
      hostSongId: null,
      positionSec: 0,
      durationSec: null,
    });
    __resetProgressFlushForTests();
  });

  afterEach(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    __resetProgressFlushForTests();
  });

  it("flushes A before preparing B replaces Playback.current (A→B→A keeps A)", async () => {
    const events: string[] = [];
    api.saveProgress.mockImplementation(async (body: Record<string, unknown>) => {
      events.push(`save:${String(body.guid)}:${Math.round(Number(body.positionSec) || 0)}`);
      return { ok: true };
    });
    api.prepare.mockImplementation(async () => {
      events.push("prepare");
      return { ok: true, songId: 14 };
    });
    Playback.setPhase("playing", {
      current: { ...EP_A },
      hostSongId: 11,
      positionSec: 120,
      durationSec: 900,
    });
    host.getState
      .mockResolvedValueOnce(
        playingState(11, {
          current_time: 120,
          queue: [11, 12, 13],
          source_playlist_id: 8,
        })
      )
      .mockResolvedValue(
        playingState(14, {
          current_time: 0,
          duration: 1200,
          queue: [11, 12, 13, 14],
          source_playlist_id: 8,
        })
      );

    const ok = await playEpisode(EP_B);
    expect(ok).toBe(true);

    const leave = events.find((e) => e.startsWith("save:g-a:"));
    expect(leave).toBeDefined();
    expect(Number(leave!.split(":")[2])).toBeGreaterThanOrEqual(120);
    expect(events.indexOf("prepare")).toBeGreaterThan(-1);
    expect(events.indexOf(leave!)).toBeLessThan(events.indexOf("prepare"));
    // A's clock must never be written under B's bookmark.
    expect(savedForGuid("g-b").some((b) => Number(b.positionSec) > 5)).toBe(false);
  });

  it("local pause writes the live point captured before the host clock goes stale", async () => {
    host.pause.mockImplementation(async () => {
      // onStateChange (or a sparse snapshot) can report a lower paused clock.
      Playback.setPhase("paused", { positionSec: 95 });
    });
    host.getState.mockResolvedValue({
      is_playing: false,
      current_song: { id: 11 },
      current_time: 95,
      duration: 900,
      queue: [11, 12, 13],
      source_playlist_id: 8,
    });
    Playback.setPhase("playing", {
      current: { ...EP_A },
      hostSongId: 11,
      positionSec: 120,
      durationSec: 900,
    });

    const ok = await pauseAndPersistProgress();
    expect(ok).toBe(true);
    const written = savedForGuid("g-a");
    expect(written).toHaveLength(1);
    expect(Number(written[0].positionSec)).toBeGreaterThanOrEqual(120);
    expect(written[0].seek).toBe(false);
    expect(written[0].completed).toBeUndefined();

    // A later passive/visibility flush while paused stays read-only.
    api.saveProgress.mockClear();
    expect(await flushProgress()).toBe(false);
    expect(api.saveProgress).not.toHaveBeenCalled();
  });

  it("an explicit chapter seek persists backwards while paused", async () => {
    Playback.setPhase("paused", {
      current: {
        ...EP_A,
        progress: { positionSec: 500, durationSec: 900, completed: true },
      },
      hostSongId: 11,
      positionSec: 500,
      durationSec: 900,
    });

    const landed = await seekCurrentEpisodeTo(60, {
      feedUrl: EP_A.feedUrl,
      guid: EP_A.guid,
      durationSec: EP_A.durationSec,
    });

    expect(landed).toBe(60);
    expect(host.seek).toHaveBeenCalledWith(60);
    const written = savedForGuid("g-a");
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      positionSec: 60,
      seek: true,
      completed: false,
    });
    expect(Playback.get().positionSec).toBe(60);
  });
});
