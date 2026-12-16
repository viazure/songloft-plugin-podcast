import { afterEach, describe, expect, it } from "vitest";
import { handleHTTP } from "../src/router";
import {
  __resetStorageLocksForTests,
  getProgress,
  saveSettings,
  saveSubscriptions,
  upsertProgress,
} from "../src/store";
import type { HTTPRequest } from "@songloft/plugin-sdk";

type Bag = Record<string, unknown>;

function installStorage() {
  __resetStorageLocksForTests();
  const bag: Bag = {};
  const writes: string[] = [];
  const songs: Record<number, unknown> = {};
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return bag[key];
      },
      async set(key: string, value: unknown) {
        writes.push(key);
        bag[key] = value;
      },
    },
    log: { info() {}, warn() {}, error() {} },
    playlists: {
      async list() {
        return [{ id: 8, name: "播客", type: "normal" }];
      },
      async create() {
        return { id: 8, name: "播客", type: "normal" };
      },
      async getSongs() {
        return [{ id: 11, title: "A", duration: 1800 }];
      },
      async addSongs() {
        return { added: 0, skipped: 0 };
      },
      async removeSongs() {},
      async reorder() {},
    },
    songs: {
      async getById(id: number) {
        if (id === 11) {
          return {
            id: 11,
            title: "A",
            duration: 1800,
            source_data: JSON.stringify({
              feedUrl: "https://ex/a.xml",
              guid: "g-a",
              showTitle: "Show",
            }),
          };
        }
        return songs[id] || null;
      },
    },
  };
  return { bag, writes };
}

function req(method: string, path: string): HTTPRequest {
  return {
    method,
    path,
    headers: {},
    body: {} as unknown as HTTPRequest["body"],
    query: "",
  };
}

function parse(res: { body?: string | Uint8Array; statusCode?: number }) {
  const raw = res.body;
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return { status: res.statusCode, json: JSON.parse(text || "{}") };
}

async function seedStaleDuration() {
  await saveSettings({ podcastPlaylistId: 8, podcastPlaylistName: "播客" });
  await saveSubscriptions([
    {
      id: "s1",
      url: "https://ex/a.xml",
      title: "Show",
      author: null,
      description: null,
      coverUrl: null,
      createdAt: 1,
      updatedAt: 2,
      lastSuccessAt: 2,
      lastError: null,
      lastSkippedNonAudio: 0,
      episodeCount: 1,
      truncated: false,
      historyIndexed: false,
      historyIndexStatus: "idle",
      historyIndexError: null,
      historyIndexAt: null,
      feedEpisodeCount: 1,
      historyIndexCapped: false,
      historyEarliestDedupKey: null,
      historyEarliestConfirmed: false,
      skipIntroSec: 0,
      skipOutroSec: 0,
      group: null,
      episodes: [
        {
          title: "A",
          guid: "g-a",
          guidSource: "rss",
          pubDate: new Date(1700000000000).toUTCString(),
          pubDateMs: 1700000000000,
          durationSec: 1800,
          coverUrl: null,
          enclosureUrl: "https://cdn/a.mp3",
          dedupKey: "d-a",
        },
      ],
    },
  ]);
  await upsertProgress({
    feedUrl: "https://ex/a.xml",
    guid: "g-a",
    positionSec: 40,
    durationSec: 60,
    lastSongId: 11,
  });
}

describe("progress read endpoints never rewrite shared progress", () => {
  afterEach(() => {
    __resetStorageLocksForTests();
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("GET /api/home heals only the response, not stored progress", async () => {
    const { writes } = installStorage();
    await seedStaleDuration();
    const before = await getProgress("https://ex/a.xml", "g-a");
    writes.length = 0;

    const res = parse(await handleHTTP(req("GET", "/api/home")));
    await new Promise((r) => setTimeout(r, 20));

    expect(res.status).toBe(200);
    const row = res.json.recent.find((r: { guid: string }) => r.guid === "g-a");
    expect(row.progress.durationSec).toBe(1800);
    expect(writes).not.toContain("progress");
    expect(await getProgress("https://ex/a.xml", "g-a")).toEqual(before);
  });

  it("GET /api/queue heals only the response, not stored progress", async () => {
    const { writes } = installStorage();
    await seedStaleDuration();
    const before = await getProgress("https://ex/a.xml", "g-a");
    writes.length = 0;

    const res = parse(await handleHTTP(req("GET", "/api/queue")));
    await new Promise((r) => setTimeout(r, 20));

    expect(res.status).toBe(200);
    const row = res.json.songs.find((s: { id: number }) => s.id === 11);
    expect(row.progress.durationSec).toBe(1800);
    expect(writes).not.toContain("progress");
    expect(await getProgress("https://ex/a.xml", "g-a")).toEqual(before);
  });
});

