import { beforeEach, describe, expect, it, vi } from "vitest";
import { __resetPlayEventStateForTests, handlePlayEvent } from "../src/playEvents";
import {
  __resetStorageLocksForTests,
  getProgress,
  saveSettings,
  upsertProgress,
} from "../src/store";

type Bag = Record<string, unknown>;

const FEED = "https://pod.example/feed.xml";
/** Agili Hacker Podcast 2026-12-22, 19:42. */
const A = 13856;
const B = 13903;
const C = 13948;
const DUR_A = 19 * 60 + 42; // 1182s
const T_A = Date.parse("2026-12-28T07:10:42+08:00");
const T_B = Date.parse("2026-12-28T07:30:25+08:00");

function song(id: number, guid: string, duration: number | null) {
  return {
    id,
    title: guid,
    artist: "Show",
    ...(duration != null ? { duration } : {}),
    source_data: JSON.stringify({ feedUrl: FEED, guid, enclosureUrl: "https://cdn/" + guid + ".mp3" }),
  };
}

let bag: Bag;
let removedIds: number[];
let liveSongId: number;

function install() {
  __resetStorageLocksForTests();
  __resetPlayEventStateForTests();
  bag = {};
  removedIds = [];
  liveSongId = B;
  const songs: Record<number, unknown> = {
    [A]: song(A, "agili", DUR_A),
    [B]: song(B, "vol-181", 2400),
    [C]: song(C, "third", 1800),
  };
  bag.__songs = songs;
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
        return [{ id: A }, { id: B }, { id: C }];
      },
      async addSongs() {
        return { added: 0, skipped: 0 };
      },
      async removeSongs(_playlistId: number, songIds: number[]) {
        removedIds.push(...songIds);
      },
      async reorder() {},
    },
    player: {
      getState: vi.fn(async () => ({ current_song: { id: liveSongId }, current_time: 0 })),
    },
    log: { info() {}, warn() {} },
  };
}

function play(id: number, timestamp: number) {
  return handlePlayEvent({
    type: "play",
    song: { id, title: "x", artist: "Show" },
    source: "songloft-player",
    timestamp,
  });
}

function skip(id: number, timestamp: number) {
  return handlePlayEvent({
    type: "skip",
    song: { id, title: "x", artist: "Show" },
    source: "songloft-player",
    timestamp,
  });
}

async function prog(guid: string) {
  return getProgress(FEED, guid);
}

/** Simulate a plugin hot reload: in-memory play state is lost, storage stays. */
function hotReload() {
  __resetPlayEventStateForTests();
}

describe("background natural completion without saved position", () => {
  beforeEach(() => {
    install();
  });

  it("marks the previous episode completed when the next play arrives after a full listen", async () => {
    await play(A, T_A);
    await play(B, T_B);
    const p = await prog("agili");
    expect(p?.completed).toBe(true);
    expect(p?.positionSec).toBe(DUR_A);
    expect(removedIds).toEqual([A]);
    expect(removedIds).not.toContain(B);
  });

  it("does not remove the finished episode when it is still the host current song", async () => {
    liveSongId = A;
    await play(A, T_A);
    await play(B, T_B);
    expect((await prog("agili"))?.completed).toBe(true);
    expect(removedIds).toEqual([]);
  });

  it("keeps the row when「播完后从列表移除」is off", async () => {
    await saveSettings({ removeFinishedFromQueue: false });
    await play(A, T_A);
    await play(B, T_B);
    expect((await prog("agili"))?.completed).toBe(true);
    expect(removedIds).toEqual([]);
  });

  it("keeps the saved-position path: remaining time since the last save", async () => {
    await play(A, T_A);
    await upsertProgress({
      feedUrl: FEED,
      guid: "agili",
      positionSec: 1000,
      durationSec: DUR_A,
      lastSongId: A,
    });
    // Saved position > 0 and the save is recent in wall time? The old path
    // compares Date.now() with updatedAt, so a save made just now plus a
    // remaining 182s does not qualify. It must not fall back to full-length
    // wall clock either.
    await play(B, T_B);
    const p = await prog("agili");
    expect(p?.completed).toBeFalsy();
    expect(p?.positionSec).toBe(1000);
    expect(removedIds).toEqual([]);
  });

  it("saved position > 0 still completes when the old remaining-time estimate matches", async () => {
    await play(A, T_A);
    await upsertProgress({
      feedUrl: FEED,
      guid: "agili",
      positionSec: DUR_A - 20,
      durationSec: DUR_A,
      lastSongId: A,
    });
    // Backdate the save so elapsed since save covers the remaining 20s.
    const map = bag.progress as Record<string, { updatedAt: number }>;
    for (const row of Object.values(map)) row.updatedAt = Date.now() - 22_000;
    await play(B, T_A + 22_000);
    expect((await prog("agili"))?.completed).toBe(true);
  });

  it("does not mark completed after a skip in the middle", async () => {
    await play(A, T_A);
    await skip(A, T_A + DUR_A * 1000);
    await play(B, T_B);
    expect((await prog("agili"))?.completed).toBeFalsy();
    expect(removedIds).toEqual([]);
  });

  it("does not mark completed when the user switches early without skip", async () => {
    await play(A, T_A);
    await play(B, T_A + 60_000);
    expect((await prog("agili"))?.completed).toBeFalsy();
  });

  it("does not mark completed when a pause pushes the gap past duration + 45s", async () => {
    await play(A, T_A);
    await play(B, T_A + (DUR_A + 46) * 1000);
    expect((await prog("agili"))?.completed).toBeFalsy();
  });

  it("still marks completed after pausing and resuming the same episode", async () => {
    await play(A, T_A);
    // Pause, then resume the same episode 20s later. Resume must not move the segment start.
    await play(A, T_A + 300_000);
    await play(A, T_A + 320_000);
    await play(B, T_B + 20_000);
    const p = await prog("agili");
    expect(p?.completed).toBe(true);
    expect(p?.positionSec).toBe(DUR_A);
  });

  it("does not use a later lastPlayedAt as the segment start", async () => {
    await play(A, T_A);
    await upsertProgress({
      feedUrl: FEED,
      guid: "agili",
      positionSec: 0,
      durationSec: DUR_A,
      lastSongId: A,
      lastPlayedAt: T_B - 30_000,
    });
    await play(B, T_B);
    expect((await prog("agili"))?.completed).toBe(true);
  });

  it("does not mark completed when the user explicitly canceled「已听完」", async () => {
    await play(A, T_A);
    await upsertProgress({
      feedUrl: FEED,
      guid: "agili",
      manualUncompleted: true,
    });
    await play(B, T_B);
    expect((await prog("agili"))?.completed).toBeFalsy();
  });

  it("does not mark completed when the episode duration is unknown", async () => {
    const songs = bag.__songs as Record<number, { duration?: number }>;
    delete songs[A].duration;
    await play(A, T_A);
    await play(B, T_B);
    expect((await prog("agili"))?.completed).toBeFalsy();
  });

  it("hot reload before the next episode starts can still complete the previous one", async () => {
    await play(A, T_A);
    hotReload();
    await play(B, T_B);
    const p = await prog("agili");
    expect(p?.completed).toBe(true);
    expect(removedIds).toEqual([A]);
  });

  it("hot reload after a skip does not complete that episode", async () => {
    await play(A, T_A);
    await skip(A, T_A + 600_000);
    hotReload();
    await play(B, T_B);
    expect((await prog("agili"))?.completed).toBeFalsy();
  });

  it("hot reload after the next episode started does not rewrite the earlier one", async () => {
    await play(A, T_A);
    // Next episode starts too early to count as a full listen.
    await play(B, T_A + 60_000);
    expect((await prog("agili"))?.completed).toBeFalsy();
    hotReload();
    // A later play must judge B (the persisted current episode), not go back to A.
    await play(C, T_A + 60_000 + 2400_000);
    expect((await prog("agili"))?.completed).toBeFalsy();
    expect((await prog("vol-181"))?.completed).toBe(true);
  });

  it("hot reload of the same episode keeps the original segment start", async () => {
    await play(A, T_A);
    hotReload();
    await play(A, T_A + 400_000);
    await play(B, T_B);
    expect((await prog("agili"))?.completed).toBe(true);
  });
});
