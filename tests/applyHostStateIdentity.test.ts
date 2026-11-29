import { beforeEach, describe, expect, it } from "vitest";
import * as Playback from "../ui/lib/playback.js";

describe("applyHostState identity", () => {
  beforeEach(() => {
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

  it("does not carry feedUrl/guid onto the next host songId", () => {
    Playback.beginPlayRequest({
      songId: 1,
      feedUrl: "https://agili.example/feed.xml",
      guid: "agili-ep",
      title: "Agili ep",
      showTitle: "Agili",
      durationSec: 1928,
    });
    expect(Playback.get().positionSec).toBe(0);
    Playback.applyHostState({
      is_playing: true,
      current_time: 10,
      duration: 1928,
      current_song: { id: 1, title: "Agili ep", artist: "Agili" },
    });

    Playback.applyHostState({
      is_playing: true,
      current_time: 41,
      duration: 7623,
      current_song: { id: 2, title: "爱否科技", artist: "爱否科技", album: "爱否科技" },
    });

    const snap = Playback.get();
    expect(snap.current?.songId).toBe(2);
    expect(snap.current?.feedUrl).toBeUndefined();
    expect(snap.current?.guid).toBeUndefined();
    expect(snap.current?.title).toContain("爱否");
  });

  it("beginPlayRequest drops the previous track clock before host switches", () => {
    Playback.setPhase("playing", {
      current: {
        songId: 1,
        feedUrl: "https://a.example/feed.xml",
        guid: "ep-a",
        title: "A",
      },
      hostSongId: 1,
      positionSec: 1856,
      durationSec: 3600,
    });
    Playback.beginPlayRequest({
      songId: 2,
      feedUrl: "https://b.example/feed.xml",
      guid: "ep-b",
      title: "B",
      durationSec: 7200,
    });
    const snap = Playback.get();
    expect(snap.current?.songId).toBe(2);
    expect(snap.current?.feedUrl).toBe("https://b.example/feed.xml");
    expect(snap.positionSec).toBe(0);
    expect(snap.durationSec).toBe(7200);
    expect(snap.hostSongId).toBe(2);
  });
});
