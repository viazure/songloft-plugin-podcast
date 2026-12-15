import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Playback from "../ui/lib/playback.js";
import { episodeRowHtml } from "../ui/lib/rows.js";
import { playButtonLabel } from "../ui/lib/playThrough.js";

const BASE_TIME = new Date("2026-12-15T08:00:00.000Z").getTime();

function idlePlayback() {
  Playback.setPhase("idle", {
    current: null,
    hostSongId: null,
    positionSec: 0,
    durationSec: null,
    error: null,
    hostHint: null,
    sourcePlaylistId: null,
  });
}

describe("buffering playback UI", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
    idlePlayback();
  });

  afterEach(() => {
    idlePlayback();
    vi.useRealTimers();
  });

  it("keeps buffering while host current_time is frozen, then clears on real progress", () => {
    Playback.beginPlayRequest({
      songId: 2,
      feedUrl: "https://ex/b.xml",
      guid: "ep-b",
      title: "B",
      durationSec: 100,
    });
    expect(Playback.get().buffering).toBe(true);

    Playback.applyHostState({
      is_playing: true,
      current_song: { id: 2 },
      current_time: 0,
      duration: 100,
    });
    vi.advanceTimersByTime(5000);
    Playback.applyHostState({
      is_playing: true,
      current_song: { id: 2 },
      current_time: 0,
      duration: 100,
    });
    expect(Playback.get().buffering).toBe(true);
    expect(Playback.livePositionSec(Playback.get())).toBe(0);

    vi.advanceTimersByTime(1000);
    Playback.applyHostState({
      is_playing: true,
      current_song: { id: 2 },
      current_time: 1,
      duration: 100,
    });
    expect(Playback.get().buffering).toBe(false);
    expect(Playback.get().positionSec).toBe(1);

    vi.advanceTimersByTime(1000);
    Playback.applyHostState({
      is_playing: true,
      current_song: { id: 2 },
      current_time: 2,
      duration: 100,
    });
    expect(Playback.get().positionSec).toBe(2);
  });

  it("does not mistake a seek jump for audible playback progress", () => {
    Playback.beginPlayRequest({
      songId: 2,
      feedUrl: "https://ex/b.xml",
      guid: "ep-b",
      title: "B",
      durationSec: 3600,
    });
    Playback.applyHostState({
      is_playing: true,
      current_song: { id: 2 },
      current_time: 0,
      duration: 3600,
    });
    vi.advanceTimersByTime(1000);
    Playback.setPhase("playing", { positionSec: 80 });
    Playback.applyHostState({
      is_playing: true,
      current_song: { id: 2 },
      current_time: 80,
      duration: 3600,
    });
    expect(Playback.get().buffering).toBe(true);

    vi.advanceTimersByTime(1000);
    Playback.applyHostState({
      is_playing: true,
      current_song: { id: 2 },
      current_time: 80.3,
      duration: 3600,
    });
    expect(Playback.get().buffering).toBe(false);
    expect(Playback.get().positionSec).toBe(80.3);
  });

  it("renders a spinner and buffering label on the loading row until playback starts", () => {
    Playback.beginPlayRequest({
      songId: 2,
      feedUrl: "https://ex/b.xml",
      guid: "ep-b",
      title: "B",
      durationSec: 100,
    });
    const ep = {
      songId: 2,
      title: "B",
      showTitle: "Show",
      durationSec: 100,
      progress: null,
    };
    const html = episodeRowHtml(ep, 0, { showDate: false });
    expect(html).toContain("is-buffering");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('<span class="q-spinner" aria-hidden="true"></span>');
    expect(html).toContain("正在缓冲");

    Playback.applyHostState({
      is_playing: true,
      current_song: { id: 2 },
      current_time: 0,
      duration: 100,
    });
    expect(Playback.get().buffering).toBe(true);
    Playback.applyHostState({
      is_playing: false,
      current_song: { id: 2 },
      current_time: 0,
      duration: 100,
    });
    expect(Playback.get().buffering).toBe(false);
    const idleHtml = episodeRowHtml(ep, 0, { showDate: false });
    expect(idleHtml).not.toContain("is-buffering");
    expect(idleHtml).not.toContain("正在缓冲");
  });

  it("labels the active buffering control as loading", () => {
    expect(
      playButtonLabel({ isCurrent: true, phase: "playing", buffering: true })
    ).toBe("正在缓冲…");
    expect(playButtonLabel({ isCurrent: true, phase: "playing" })).toBe("暂停");
  });
});
