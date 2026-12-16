import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { uiConfirm, host, queuePlayFront } = vi.hoisted(() => {
  const uiConfirm = vi.fn(async () => true);
  const queuePlayFront = vi.fn(async (songId: number) => ({ ok: true, moved: false, songIds: [] }));
  const host = {
    hasSetQueue: vi.fn(() => true),
    getState: vi.fn(async () => ({ is_playing: false, queue: [] })),
    play: vi.fn(async () => {}),
    replaceQueueAndPlay: vi.fn(async () => {}),
    setPlayMode: vi.fn(async () => {}),
    seek: vi.fn(async () => {}),
  };
  return { uiConfirm, host, queuePlayFront };
});

vi.mock("../ui/lib/toast.js", () => ({ toast: vi.fn(), clearToast: vi.fn() }));
vi.mock("../ui/lib/modal.js", () => ({
  openModal: vi.fn(),
  closeModal: vi.fn(),
  uiConfirm: (...args: unknown[]) => uiConfirm(...args),
  closePopovers: vi.fn(),
}));
vi.mock("../ui/lib/host.js", () => host);
vi.mock("../ui/lib/api.js", () => ({
  api: {
    prepare: vi.fn(),
    saveProgress: vi.fn(async () => ({ ok: true })),
    recordHistory: vi.fn(async () => ({ ok: true })),
    getProgressOne: vi.fn(async () => ({ ok: true, progress: null })),
    queueReorder: vi.fn(),
    queuePlayFront: (...args: [number]) => queuePlayFront(...args),
    queueAddIds: vi.fn(async () => ({ ok: true, added: 1 })),
    queue: vi.fn(),
  },
}));

import * as Playback from "../ui/lib/playback.js";
import { getData, patch } from "../ui/lib/store.js";
import {
  ensureSequentialPlayMode,
  episodePayload,
  onQueueViewChange,
  playEpisode,
  replaceQueueAndPlay,
  setCapabilities,
} from "../ui/lib/actions.js";

const SONGS = [
  { id: 11, title: "one", feedUrl: "https://ex/1", guid: "g1" },
  { id: 12, title: "two", feedUrl: "https://ex/2", guid: "g2" },
  { id: 13, title: "three", feedUrl: "https://ex/3", guid: "g3" },
];

function idleState(extra: Record<string, unknown> = {}) {
  return { is_playing: false, queue: [], ...extra };
}

function playingState(songId: number, extra: Record<string, unknown> = {}) {
  return {
    is_playing: true,
    current_song: { id: songId },
    current_time: 0,
    duration: 60,
    queue: [songId],
    ...extra,
  };
}

describe("playEpisode starts from the tapped row without reordering「播客」", () => {
  beforeEach(() => {
    const doc = globalThis as typeof globalThis & { document?: { querySelector: (s: string) => null } };
    if (!doc.document || typeof doc.document.querySelector !== "function") {
      doc.document = { querySelector: () => null };
    }
    vi.clearAllMocks();
    // Reset once-queue left by prior cases (mockResolvedValue alone keeps Once entries).
    uiConfirm.mockReset();
    uiConfirm.mockResolvedValue(true);
    host.hasSetQueue.mockReturnValue(true);
    host.getState.mockResolvedValue(idleState({ play_mode: "order" }));
    host.replaceQueueAndPlay.mockResolvedValue(undefined);
    host.setPlayMode.mockResolvedValue(undefined);
    queuePlayFront.mockImplementation(async (songId: number) => {
      const others = SONGS.map((s) => s.id).filter((id) => id !== Number(songId));
      return { ok: true, moved: true, playlistId: 8, playlistName: "播客", songIds: [Number(songId), ...others] };
    });
    setCapabilities({ available: true, hasPlayer: true });
    patch({ queueSongs: SONGS.map((s) => ({ ...s })), queueMeta: { playlistId: 8, playlistName: "播客" } });
  });

  afterEach(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

  it("plays from the tapped row and leaves the saved order untouched", async () => {
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "order" }))
      .mockResolvedValue(playingState(12, { play_mode: "order", queue: [11, 12, 13], current_index: 1 }));

    await playEpisode(
      { songId: 12, title: "two", feedUrl: "https://ex/2", guid: "g2", showTitle: "Show" },
      { fromWaitlist: true }
    );

    expect(host.replaceQueueAndPlay).toHaveBeenCalledTimes(1);
    expect(host.replaceQueueAndPlay).toHaveBeenCalledWith([11, 12, 13], 1, { sourcePlaylistId: 8 });
    expect(queuePlayFront).not.toHaveBeenCalled();
    expect(getData().queueSongs.map((s: { id: number }) => s.id)).toEqual([11, 12, 13]);
    expect(host.setPlayMode).toHaveBeenCalledWith("order");
    expect(host.setPlayMode).not.toHaveBeenCalledWith("autoAdvance");
    expect(host.play).not.toHaveBeenCalled();
    expect(host.seek).not.toHaveBeenCalled();
  });

  it("seeks to saved mid-track progress after play starts", async () => {
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "order" }))
      .mockResolvedValue(
        playingState(12, { play_mode: "order", queue: [12, 11, 13], current_index: 0, current_time: 900 })
      );

    await playEpisode(
      {
        songId: 12,
        title: "two",
        feedUrl: "https://ex/2",
        guid: "g2",
        showTitle: "Show",
        durationSec: 1800,
        progress: { positionSec: 900, durationSec: 1800, completed: false },
      },
      { fromWaitlist: true }
    );

    await vi.waitFor(() => expect(host.seek).toHaveBeenCalledWith(900));
    expect(host.replaceQueueAndPlay).toHaveBeenCalled();
  });

  it("keeps mid-track progress through episodePayload (row/shownote click path)", async () => {
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "order" }))
      .mockResolvedValue(playingState(12, { play_mode: "order", queue: [12, 11, 13], current_index: 0, current_time: 900 }));

    const row = {
      songId: 12,
      title: "two",
      feedUrl: "https://ex/2",
      guid: "g2",
      showTitle: "Show",
      durationSec: 1800,
      progress: { positionSec: 900, durationSec: 1800, completed: false },
      coverUrl: "https://ex/c.jpg",
      extraIgnored: true,
    };
    const payload = episodePayload(row);
    expect(payload.progress).toEqual(row.progress);
    expect(payload).not.toHaveProperty("extraIgnored");

    await playEpisode(payload, { fromWaitlist: true });
    await vi.waitFor(() => expect(host.seek).toHaveBeenCalledWith(900));
  });

  it("waits for the new track before resume seek (ignores leftover previous playing state)", async () => {
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "order" }))
      // syncPlayStateAfterRequest used to return true on any "playing" phase.
      .mockResolvedValueOnce(playingState(11, { play_mode: "order", queue: [11, 12, 13], current_index: 0 }))
      .mockResolvedValue(
        playingState(12, {
          play_mode: "order",
          queue: [12, 11, 13],
          current_index: 0,
          current_time: 900,
        })
      );

    await playEpisode(
      {
        songId: 12,
        title: "two",
        feedUrl: "https://ex/2",
        guid: "g2",
        showTitle: "Show",
        durationSec: 1800,
        progress: { positionSec: 900, durationSec: 1800, completed: false },
      },
      { fromWaitlist: true }
    );

    await vi.waitFor(() => expect(host.seek).toHaveBeenCalledWith(900));
  });

  it("appends a row outside the list instead of prepending it", async () => {
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "order" }))
      .mockResolvedValue(playingState(99, { queue: [11, 12, 13, 99], current_index: 3 }));

    await playEpisode({ songId: 99, title: "new", feedUrl: "https://ex/9", guid: "g9" });

    expect(host.replaceQueueAndPlay).toHaveBeenCalledWith([11, 12, 13, 99], 3, {
      sourcePlaylistId: 8,
    });
    expect(getData().queueSongs.map((s: { id: number }) => s.id)).toEqual([11, 12, 13]);
    const { api } = await import("../ui/lib/api.js");
    await vi.waitFor(() =>
      expect(api.queueAddIds).toHaveBeenCalledWith([99])
    );
  });

  it("does not reorder or play when the user declines single play mode", async () => {
    uiConfirm.mockResolvedValue(false);
    host.getState.mockResolvedValue(idleState({ play_mode: "single" }));

    await playEpisode({ songId: 11, title: "one" }, { fromWaitlist: true });

    expect(uiConfirm).toHaveBeenCalled();
    expect(queuePlayFront).not.toHaveBeenCalled();
    expect(host.replaceQueueAndPlay).not.toHaveBeenCalled();
    expect(host.setPlayMode).not.toHaveBeenCalled();
  });

  it("switches single mode to order before playing", async () => {
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "single" }))
      .mockResolvedValueOnce(idleState({ play_mode: "single" }))
      .mockResolvedValue(playingState(13, { play_mode: "order", queue: [11, 12, 13], current_index: 2 }));

    await playEpisode({ songId: 13, title: "three" }, { fromWaitlist: true });

    expect(uiConfirm).toHaveBeenCalled();
    expect(host.setPlayMode).toHaveBeenCalledWith("order");
    expect(host.replaceQueueAndPlay).toHaveBeenCalledWith([11, 12, 13], 2, {
      sourcePlaylistId: 8,
    });
  });

  it("does not play when the replacement confirm is cancelled", async () => {
    // Explicit foreign playlist → confirm-replace; decline must touch nothing.
    uiConfirm.mockResolvedValueOnce(false);
    host.getState.mockResolvedValue(
      playingState(11, { queue: [11], current_index: 0, source_playlist_id: 55 })
    );

    const cancelled = await playEpisode({ songId: 12, title: "two" });

    expect(cancelled).toBe(false);
    expect(uiConfirm).toHaveBeenCalled();
    expect(queuePlayFront).not.toHaveBeenCalled();
    expect(host.replaceQueueAndPlay).not.toHaveBeenCalled();
    expect(host.play).not.toHaveBeenCalled();
  });

  it("asks replace-confirm before prepare, and asks again after a cancel", async () => {
    const { api } = await import("../ui/lib/api.js");
    uiConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
    host.getState.mockResolvedValue(
      playingState(11, {
        queue: [11],
        current_index: 0,
        source_playlist_id: 55,
        current_song: { id: 11, title: "other show" },
      })
    );

    const first = await playEpisode({
      title: "need prepare",
      feedUrl: "https://ex/new",
      guid: "g-new",
      subscriptionId: "sub1",
    });
    expect(first).toBe(false);
    expect(uiConfirm).toHaveBeenCalledTimes(1);
    expect(api.prepare).not.toHaveBeenCalled();

    const second = await playEpisode({
      title: "need prepare",
      feedUrl: "https://ex/new",
      guid: "g-new",
      subscriptionId: "sub1",
    });
    expect(second).toBe(false);
    expect(uiConfirm).toHaveBeenCalledTimes(2);
    expect(api.prepare).not.toHaveBeenCalled();
  });

  it("resumes a paused episode that is already first without rebuilding the queue", async () => {
    host.getState.mockResolvedValue({
      is_playing: false,
      current_song: { id: 12 },
      current_time: 30,
      queue: [12, 11, 13],
      current_index: 0,
      source_playlist_id: 8,
    });

    await playEpisode({ songId: 12, title: "two" });

    expect(host.play).toHaveBeenCalled();
    expect(queuePlayFront).not.toHaveBeenCalled();
    expect(host.replaceQueueAndPlay).not.toHaveBeenCalled();
  });

  it("does not seek again when the resumed track is already at the saved bookmark", async () => {
    host.getState
      .mockResolvedValueOnce({
        is_playing: false,
        current_song: { id: 12 },
        current_time: 30.4,
        duration: 1800,
        queue: [12, 11, 13],
        current_index: 0,
        source_playlist_id: 8,
        play_mode: "order",
      })
      .mockResolvedValue({
        is_playing: true,
        current_song: { id: 12 },
        current_time: 31,
        duration: 1800,
        queue: [12, 11, 13],
        current_index: 0,
        source_playlist_id: 8,
        play_mode: "order",
      });
    Playback.setPhase("paused", {
      current: {
        songId: 12,
        title: "two",
        feedUrl: "https://ex/2",
        guid: "g2",
        durationSec: 1800,
      },
      hostSongId: 12,
      positionSec: 30,
      durationSec: 1800,
    });

    await playEpisode({
      songId: 12,
      title: "two",
      feedUrl: "https://ex/2",
      guid: "g2",
      durationSec: 1800,
      progress: { positionSec: 30, durationSec: 1800, completed: false },
    });

    expect(host.play).toHaveBeenCalled();
    expect(host.seek).not.toHaveBeenCalled();
    expect(host.replaceQueueAndPlay).not.toHaveBeenCalled();
  });

  it("ignores a duplicate play request while the first play request is still in flight", async () => {
    let release: ((state: Record<string, unknown>) => void) | null = null;
    const gate = new Promise<Record<string, unknown>>((resolve) => {
      release = resolve;
    });
    host.getState
      .mockReturnValueOnce(gate)
      .mockResolvedValue(playingState(12, { queue: [11, 12, 13], source_playlist_id: 8 }));

    const first = playEpisode({ songId: 12, title: "two" });
    const duplicate = await playEpisode({ songId: 12, title: "two" });
    expect(duplicate).toBe(false);

    release!(idleState({ play_mode: "order" }));
    await first;
    expect(host.replaceQueueAndPlay).toHaveBeenCalledTimes(1);
  });

  it("seeks to bookmark when resuming a paused front episode stuck near 0", async () => {
    host.getState.mockResolvedValue({
      is_playing: false,
      current_song: { id: 12 },
      current_time: 0,
      queue: [12, 11, 13],
      current_index: 0,
      source_playlist_id: 8,
    });

    await playEpisode({
      songId: 12,
      title: "two",
      feedUrl: "https://ex/2",
      guid: "g2",
      durationSec: 1800,
      progress: { positionSec: 900, durationSec: 1800, completed: false },
    });

    expect(host.play).toHaveBeenCalled();
    expect(host.seek).toHaveBeenCalledWith(900);
    expect(host.replaceQueueAndPlay).not.toHaveBeenCalled();
  });

  it("does not restart an episode that is first and already playing", async () => {
    host.getState.mockResolvedValue({
      is_playing: true,
      current_song: { id: 12 },
      current_time: 30,
      queue: [12, 11, 13],
      current_index: 0,
      source_playlist_id: 8,
    });

    await playEpisode({ songId: 12, title: "two" });

    expect(host.play).not.toHaveBeenCalled();
    expect(queuePlayFront).not.toHaveBeenCalled();
    expect(host.replaceQueueAndPlay).not.toHaveBeenCalled();
  });

  it("does nothing when the tapped episode is the one already playing", async () => {
    host.getState.mockResolvedValue({
      is_playing: true,
      current_song: { id: 12 },
      queue: [11, 12, 13],
      current_index: 1,
      source_playlist_id: 55,
    });

    await playEpisode({ songId: 12, title: "two" });

    expect(queuePlayFront).not.toHaveBeenCalled();
    expect(host.replaceQueueAndPlay).not.toHaveBeenCalled();
    expect(getData().queueSongs.map((s: { id: number }) => s.id)).toEqual([11, 12, 13]);
  });

  it("define ensureSequentialPlayMode and keep replace-from-start on order", async () => {
    expect(typeof ensureSequentialPlayMode).toBe("function");
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "order" }))
      .mockResolvedValue(playingState(11, { queue: [11, 12, 13] }));

    await replaceQueueAndPlay();

    expect(host.replaceQueueAndPlay).toHaveBeenCalledWith([11, 12, 13], 0, {
      sourcePlaylistId: 8,
    });
    expect(host.setPlayMode).toHaveBeenCalledWith("order");
    expect(host.setPlayMode).not.toHaveBeenCalledWith("autoAdvance");
  });

  it("does not throw if host state cannot be read before setQueue", async () => {
    host.getState
      .mockRejectedValueOnce(new Error("no state"))
      .mockRejectedValueOnce(new Error("no state"))
      .mockResolvedValue(playingState(11));

    await playEpisode({ songId: 11, title: "one" }, { fromWaitlist: true });

    expect(host.replaceQueueAndPlay).toHaveBeenCalledWith([11, 12, 13], 0, {
      sourcePlaylistId: 8,
    });
    expect(host.setPlayMode).toHaveBeenCalledWith("order");
  });

  it("says the list order is untouched when setQueue throws", async () => {
    const { toast } = await import("../ui/lib/toast.js");
    host.getState.mockResolvedValue(idleState({ play_mode: "order" }));
    host.replaceQueueAndPlay.mockRejectedValueOnce(new Error("setQueue rejected"));

    await playEpisode({ songId: 12, title: "two" });

    expect(queuePlayFront).not.toHaveBeenCalled();
    expect(getData().queueSongs.map((s: { id: number }) => s.id)).toEqual([11, 12, 13]);
    const messages = (toast as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) =>
      String(c[0])
    );
    expect(messages.some((m) => m.includes("播放请求失败") && m.includes("列表顺序未改"))).toBe(true);
  });

  it("never falls back to play(id) when setQueue is unavailable", async () => {
    host.hasSetQueue.mockReturnValue(false);

    await playEpisode({ songId: 12, title: "two" });

    expect(host.play).not.toHaveBeenCalled();
    expect(queuePlayFront).not.toHaveBeenCalled();
    expect(host.replaceQueueAndPlay).not.toHaveBeenCalled();
  });

  it("does not call the retired play-front route at all", async () => {
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "order" }))
      .mockResolvedValue(playingState(12, { play_mode: "order", queue: [11, 12, 13], current_index: 1 }));

    const done = playEpisode({ songId: 12, title: "two", feedUrl: "https://ex/2", guid: "g2" });
    await vi.waitFor(() => expect(host.replaceQueueAndPlay).toHaveBeenCalledTimes(1));
    await done;

    expect(queuePlayFront).not.toHaveBeenCalled();
    const { api } = await import("../ui/lib/api.js");
    expect(api.queueAddIds).not.toHaveBeenCalled();
  });

  it("adds an episode outside the list once, without reordering the rest", async () => {
    const { api } = await import("../ui/lib/api.js");
    (api.queueAddIds as ReturnType<typeof vi.fn>).mockClear();
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "order" }))
      .mockResolvedValue(playingState(99, { play_mode: "order", queue: [11, 12, 13, 99], current_index: 3 }));

    await playEpisode({ songId: 99, title: "new", feedUrl: "https://ex/9", guid: "g9" });
    await vi.waitFor(() => expect(api.queueAddIds).toHaveBeenCalledWith([99]));

    expect(host.replaceQueueAndPlay).toHaveBeenCalledWith([11, 12, 13, 99], 3, {
      sourcePlaylistId: 8,
    });
    expect(queuePlayFront).not.toHaveBeenCalled();
  });

  it("prepares with feedUrl and songId when RSS no longer lists the episode", async () => {
    const { api } = await import("../ui/lib/api.js");
    (api.prepare as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, songId: 77 });
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "order" }))
      .mockResolvedValue(playingState(77, { play_mode: "order", queue: [11, 12, 13, 77], current_index: 3 }));

    await playEpisode(
      {
        title: "old ep",
        feedUrl: "https://agili.example/feed.xml",
        guid: "g-old",
        songId: 77,
        enclosureUrl: "https://cdn/old.mp3",
        dedupKey: "dk-old",
      },
      { forcePrepare: true, fromWaitlist: true }
    );

    expect(api.prepare).toHaveBeenCalledWith(
      expect.objectContaining({
        feedUrl: "https://agili.example/feed.xml",
        guid: "g-old",
        songId: 77,
        enclosureUrl: "https://cdn/old.mp3",
        dedupKey: "dk-old",
      })
    );
  });

  it("keeps the saved order and starts at the target's index", async () => {
    const views: number[][] = [];
    const stop = onQueueViewChange(() => {
      views.push(getData().queueSongs.map((s: { id: number }) => s.id));
    });
    host.getState
      .mockResolvedValueOnce(idleState({ play_mode: "order" }))
      .mockResolvedValue(playingState(12, { play_mode: "order", queue: [11, 12, 13], current_index: 1 }));

    await playEpisode({ songId: 12, title: "two" });
    stop();

    expect(host.replaceQueueAndPlay).toHaveBeenCalled();
    expect(getData().queueSongs.map((s: { id: number }) => s.id)).toEqual([11, 12, 13]);
    expect(views.every((v) => v.join(",") === "11,12,13")).toBe(true);
  });
});
