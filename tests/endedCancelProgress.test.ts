import { beforeEach, describe, expect, it, vi } from "vitest";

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
import { __resetProgressFlushForTests, flushProgress } from "../ui/lib/actions.js";

describe("ended write after explicit cancel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetProgressFlushForTests();
    patch({
      queueSongs: [
        {
          id: 7,
          title: "Ep",
          feedUrl: "https://ex/f",
          guid: "g",
          duration: 600,
          progress: {
            positionSec: 600,
            durationSec: 600,
            completed: false,
            manualCompleted: false,
            manualUncompleted: true,
          },
        },
      ],
      history: [],
      settings: { removeFinishedFromQueue: false },
    });
    Playback.setPhase("ended", {
      current: { songId: 7, feedUrl: "https://ex/f", guid: "g", durationSec: 600 },
      hostSongId: 7,
      positionSec: 600,
      durationSec: 600,
    });
  });

  it("does not write completed:true while the cancelled episode is still ended", async () => {
    await flushProgress();
    const completedWrites = api.saveProgress.mock.calls.filter(
      (call) => call[0] && call[0].completed === true
    );
    expect(completedWrites).toHaveLength(0);
    const song = (getData().queueSongs || []).find((s) => Number(s.id) === 7);
    expect(song?.progress?.manualUncompleted).toBe(true);
  });

  it("writes completed:true after the cancelled episode plays again and ends", async () => {
    Playback.setPhase("playing", {
      current: { songId: 7, feedUrl: "https://ex/f", guid: "g", durationSec: 600 },
      hostSongId: 7,
      positionSec: 40,
      durationSec: 600,
    });
    await flushProgress();
    api.saveProgress.mockClear();
    __resetProgressFlushForTests();
    Playback.setPhase("ended", {
      current: { songId: 7, feedUrl: "https://ex/f", guid: "g", durationSec: 600 },
      hostSongId: 7,
      positionSec: 600,
      durationSec: 600,
    });
    await flushProgress();
    expect(api.saveProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        feedUrl: "https://ex/f",
        guid: "g",
        completed: true,
      })
    );
  });

  it("writes completed:true on ended when the episode was not cancelled", async () => {
    patch({
      queueSongs: [
        {
          id: 7,
          title: "Ep",
          feedUrl: "https://ex/f",
          guid: "g",
          duration: 600,
          progress: {
            positionSec: 600,
            durationSec: 600,
            completed: true,
            manualUncompleted: false,
          },
        },
      ],
    });
    await flushProgress();
    expect(api.saveProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        feedUrl: "https://ex/f",
        guid: "g",
        completed: true,
      })
    );
  });
});
