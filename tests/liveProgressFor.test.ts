import { beforeEach, describe, expect, it } from "vitest";
import * as Playback from "../ui/lib/playback.js";

describe("liveProgressFor", () => {
  beforeEach(() => {
    Playback.clearResumeHold(null);
    Playback.setPhase("idle", {
      current: null,
      hostSongId: null,
      positionSec: 0,
      durationSec: null,
      error: null,
      hostHint: null,
      sourcePlaylistId: null,
    });
  });

  it("keeps resume bookmark while host still reports near 0", () => {
    Playback.setPhase("playing", {
      current: { songId: 7, feedUrl: "https://ex/f", guid: "g", durationSec: 1941 },
      hostSongId: 7,
      positionSec: 4,
      durationSec: 7623,
    });
    Playback.holdResumeProgress(7, 1856);

    const prog = Playback.liveProgressFor(
      {
        id: 7,
        duration: 1941,
        progress: { positionSec: 1856, durationSec: 1941, completed: false },
      },
      Playback.get()
    );

    expect(prog?.positionSec).toBe(1856);
    // Prefer episode duration over poisoned host duration.
    expect(prog?.durationSec).toBe(1941);
  });

  it("does not overlay live progress onto a different song id", () => {
    Playback.setPhase("playing", {
      current: { songId: 8, feedUrl: "https://ex/f", guid: "g8", durationSec: 3600 },
      hostSongId: 8,
      positionSec: 900,
      durationSec: 3600,
    });

    const prog = Playback.liveProgressFor(
      {
        id: 7,
        duration: 1941,
        progress: { positionSec: 120, durationSec: 1941, completed: false },
      },
      Playback.get()
    );

    expect(prog?.positionSec).toBe(120);
    expect(prog?.durationSec).toBe(1941);
  });

  it("follows host scrub instead of pinning a stale stored bookmark", () => {
    Playback.setPhase("playing", {
      current: { songId: 7, feedUrl: "https://ex/f", guid: "g", durationSec: 3600 },
      hostSongId: 7,
      positionSec: 600,
      durationSec: 3600,
    });

    const prog = Playback.liveProgressFor(
      {
        id: 7,
        duration: 3600,
        progress: { positionSec: 1856, durationSec: 3600, completed: false },
      },
      Playback.get()
    );

    expect(prog?.positionSec).toBe(600);
  });

  it("play-from-start at ~0 does not pin a mid-track stored bookmark", () => {
    Playback.clearResumeHold(null);
    Playback.setPhase("playing", {
      current: { songId: 7, feedUrl: "https://ex/f", guid: "g", durationSec: 4379 },
      hostSongId: 7,
      positionSec: 0,
      durationSec: 4379,
    });

    const prog = Playback.liveProgressFor(
      {
        id: 7,
        duration: 4379,
        progress: { positionSec: 3933, durationSec: 4379, completed: false },
      },
      Playback.get()
    );

    expect(prog?.positionSec).toBeLessThan(5);
  });

  it("track change without current_time does not inherit previous position", () => {
    Playback.setPhase("playing", {
      current: { songId: 7, feedUrl: "https://ex/f", guid: "g7", durationSec: 3600 },
      hostSongId: 7,
      positionSec: 900,
      durationSec: 3600,
    });
    Playback.holdResumeProgress(7, 900);

    Playback.applyHostState({
      is_playing: true,
      current_song: { id: 8, title: "Next" },
      // deliberately omit current_time / duration — web host sometimes does
      duration: 1800,
    });

    const snap = Playback.get();
    expect(snap.hostSongId).toBe(8);
    expect(snap.positionSec).toBe(0);
    expect(snap.current?.songId).toBe(8);

    const prog = Playback.liveProgressFor(
      {
        id: 8,
        duration: 1800,
        progress: { positionSec: 60, durationSec: 1800, completed: false },
      },
      snap
    );
    expect(prog?.positionSec).toBeLessThan(5);
  });

  it("drops resume hold when host position diverges after a scrub", () => {
    Playback.setPhase("playing", {
      current: { songId: 7, feedUrl: "https://ex/f", guid: "g", durationSec: 3600 },
      hostSongId: 7,
      positionSec: 400,
      durationSec: 3600,
    });
    Playback.holdResumeProgress(7, 1856);

    const prog = Playback.liveProgressFor(
      {
        id: 7,
        duration: 3600,
        progress: { positionSec: 1856, durationSec: 3600, completed: false },
      },
      Playback.get()
    );

    // livePositionSec may advance a fraction while phase === "playing".
    expect(prog?.positionSec).toBeCloseTo(400, 0);
  });

  it("keeps an explicit cancel while the player is still ended", () => {
    Playback.setPhase("ended", {
      current: { songId: 7, feedUrl: "https://ex/f", guid: "g", durationSec: 600 },
      hostSongId: 7,
      positionSec: 600,
      durationSec: 600,
    });

    const prog = Playback.liveProgressFor(
      {
        id: 7,
        duration: 600,
        progress: {
          positionSec: 600,
          durationSec: 600,
          completed: false,
          manualCompleted: false,
          manualUncompleted: true,
        },
      },
      Playback.get()
    );

    expect(prog?.manualUncompleted).toBe(true);
    expect(prog?.completed).toBe(false);
  });

  it("still treats ended as completed when the cancel flag is not set", () => {
    Playback.setPhase("ended", {
      current: { songId: 7, feedUrl: "https://ex/f", guid: "g", durationSec: 600 },
      hostSongId: 7,
      positionSec: 600,
      durationSec: 600,
    });

    const prog = Playback.liveProgressFor(
      {
        id: 7,
        duration: 600,
        progress: {
          positionSec: 600,
          durationSec: 600,
          completed: true,
          manualUncompleted: false,
        },
      },
      Playback.get()
    );

    expect(prog?.completed).toBe(true);
    expect(prog?.manualUncompleted).toBe(false);
  });
});
