import { beforeEach, describe, expect, it } from "vitest";
import { prepareEpisode } from "../src/prepare";
import { saveSubscriptions, type EpisodeSummary, type Subscription } from "../src/store";

type Bag = Record<string, unknown>;

function episode(partial: Partial<EpisodeSummary> & Pick<EpisodeSummary, "title" | "enclosureUrl">): EpisodeSummary {
  return {
    guid: partial.guid ?? "g-keep",
    guidSource: partial.guidSource || "rss",
    pubDate: partial.pubDate ?? null,
    pubDateMs: partial.pubDateMs ?? null,
    durationSec: partial.durationSec ?? 600,
    coverUrl: partial.coverUrl ?? null,
    dedupKey: partial.dedupKey || "dk-keep",
    ...partial,
  };
}

function installMocks() {
  const bag: Bag = {};
  const songsDb: Array<{
    id: number;
    title: string;
    source_data: string;
  }> = [];

  const songsApi = {
    async create() {
      throw new Error("should not create");
    },
    async getById(id: number) {
      const hit = songsDb.find((s) => s.id === id);
      if (!hit) return null;
      return {
        id: hit.id,
        type: "remote" as const,
        title: hit.title,
        artist: "Agili",
        album: "Agili 的 Hacker Podcast",
        year: 0,
        genre: "",
        duration: 1093,
        file_path: "",
        url: "",
        cover_url: "",
        file_size: 0,
        format: "",
        bit_rate: 0,
        sample_rate: 0,
        is_live: false,
        is_video: false,
        source_data: hit.source_data,
        added_at: "",
        updated_at: "",
      };
    },
  };

  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return bag[key];
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
    },
    log: { info: () => {}, warn: () => {}, error: () => {} },
    songs: songsApi,
  };

  return { bag, songsDb, songsApi };
}

const FEED = "https://example.com/agili.xml";

async function seedSub(episodes: EpisodeSummary[], id = "sub-agili") {
  const sub: Subscription = {
    id,
    url: FEED,
    title: "Agili 的 Hacker Podcast",
    author: "Agili",
    description: null,
    coverUrl: null,
    createdAt: 1,
    updatedAt: 1,
    lastSuccessAt: 1,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: episodes.length,
    truncated: false,
    historyIndexed: false,
    historyIndexStatus: "idle",
    historyIndexError: null,
    historyIndexAt: null,
    feedEpisodeCount: episodes.length,
    historyIndexCapped: false,
    historyEarliestDedupKey: null,
    historyEarliestConfirmed: false,
    episodes,
  };
  await saveSubscriptions([sub]);
  return sub;
}

describe("prepare from history rows", () => {
  beforeEach(() => {
    installMocks();
  });

  it("reuses the host song when the episode has dropped out of the RSS window", async () => {
    const ctx = installMocks();
    await seedSub([
      episode({
        title: "newer",
        guid: "g-new",
        enclosureUrl: "https://cdn.example.com/new.mp3",
        dedupKey: "dk-new",
      }),
    ]);
    ctx.songsDb.push({
      id: 77,
      title: "Agili 的 Hacker Podcast 2026-11-23",
      source_data: JSON.stringify({
        enclosureUrl: "https://cdn.example.com/2026-11-23.mp3",
        feedId: "sub-agili",
        feedUrl: FEED,
        guid: "g-old",
      }),
    });

    const prep = await prepareEpisode(
      {
        subscriptionId: "sub-agili",
        guid: "g-old",
        feedUrl: FEED,
        songId: 77,
      },
      ctx.songsApi
    );

    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    expect(prep.created).toBe(false);
    expect(prep.songId).toBe(77);
  });

  it("finds the subscription by feedUrl when history has a stale id", async () => {
    const ctx = installMocks();
    await seedSub(
      [
        episode({
          title: "Agili 的 Hacker Podcast 2026-11-23",
          guid: "g-old",
          enclosureUrl: "https://cdn.example.com/2026-11-23.mp3",
          dedupKey: "dk-old",
          songId: 77,
        }),
      ],
      "sub-new-id"
    );
    ctx.songsDb.push({
      id: 77,
      title: "Agili 的 Hacker Podcast 2026-11-23",
      source_data: JSON.stringify({
        enclosureUrl: "https://cdn.example.com/2026-11-23.mp3",
        feedId: "sub-new-id",
        feedUrl: FEED,
        guid: "g-old",
      }),
    });

    const prep = await prepareEpisode(
      {
        subscriptionId: "stale-id",
        guid: "g-old",
        feedUrl: FEED,
      },
      ctx.songsApi
    );

    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    expect(prep.songId).toBe(77);
    expect(prep.subscription.id).toBe("sub-new-id");
  });

  it("still fails with 剧集不存在 when there is no song to reuse", async () => {
    const ctx = installMocks();
    await seedSub([
      episode({
        title: "newer",
        guid: "g-new",
        enclosureUrl: "https://cdn.example.com/new.mp3",
      }),
    ]);

    const prep = await prepareEpisode(
      {
        subscriptionId: "sub-agili",
        guid: "g-old",
        feedUrl: FEED,
      },
      ctx.songsApi
    );

    expect(prep.ok).toBe(false);
    if (prep.ok) return;
    expect(prep.code).toBe("not_found");
    expect(prep.reason).toBe("剧集不存在");
  });
});
