import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { feedIdFromUrl } from "../src/hash";
import { enrichEpisodeChaptersFromUrls, type RssEpisode } from "../src/rss";
import { refreshSubscription } from "../src/refresh";
import {
  defaultHistoryIndexFields,
  getSubscription,
  upsertSubscription,
  type EpisodeSummary,
  type Subscription,
} from "../src/store";

const FEED_URL = "https://example.com/feed.xml";

function installStorage() {
  const bag: Record<string, unknown> = {};
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return bag[key];
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
    },
    log: { info() {}, warn() {}, error() {} },
  };
}

function seedSubscription(episodes: EpisodeSummary[]): Subscription {
  return {
    id: feedIdFromUrl(FEED_URL),
    url: FEED_URL,
    title: "Ok",
    author: null,
    description: null,
    coverUrl: null,
    createdAt: 1,
    updatedAt: 1,
    lastSuccessAt: 1000,
    rssEtag: '"v1"',
    rssLastModified: "Wed, 01 Jan 2026 00:00:00 GMT",
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: episodes.length,
    truncated: false,
    ...defaultHistoryIndexFields(),
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    episodes,
  };
}

function episode(partial: Partial<EpisodeSummary> & { guid: string }): EpisodeSummary {
  return {
    title: `Ep ${partial.guid}`,
    guidSource: "rss",
    pubDate: null,
    pubDateMs: null,
    durationSec: null,
    coverUrl: null,
    enclosureUrl: `https://cdn.example.com/${partial.guid}.mp3`,
    dedupKey: `dedup-${partial.guid}`,
    description: null,
    ...partial,
  };
}

const notModifiedFetch = async (): Promise<Response> =>
  new Response(null, { status: 304, headers: { ETag: '"v1"' } });

function chaptersJsonResponse(): Response {
  return new Response(
    JSON.stringify({
      version: "1.2.0",
      chapters: [
        { startTime: 0, title: "远程开场" },
        { startTime: 120, title: "远程中段" },
      ],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

describe("304 refresh chapter backfill", () => {
  beforeEach(() => installStorage());
  afterEach(() => {
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("backfills chapters from the stored description timeline on 304", async () => {
    await upsertSubscription(
      seedSubscription([
        episode({
          guid: "g1",
          description: "00:12 开场\n01:30 主题\n12:00 收尾",
        }),
      ])
    );

    const r = await refreshSubscription(feedIdFromUrl(FEED_URL), {
      fetchImpl: notModifiedFetch as typeof fetch,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.notModified).toBe(true);

    const sub = await getSubscription(feedIdFromUrl(FEED_URL));
    expect(sub?.episodes[0].chapters).toEqual([
      { startSec: 12, title: "开场" },
      { startSec: 90, title: "主题" },
      { startSec: 720, title: "收尾" },
    ]);
  });

  it("keeps existing chapters and leaves unparseable episodes untouched on 304", async () => {
    const existingChapters = [
      { startSec: 0, title: "Intro" },
      { startSec: 60, title: "Main" },
    ];
    await upsertSubscription(
      seedSubscription([
        episode({
          guid: "g-keep",
          description: "00:00 另一份时间轴\n05:00 不该覆盖",
          chapters: existingChapters,
        }),
        episode({
          guid: "g-plain",
          description: "这一集介绍里没有时间轴。",
        }),
      ])
    );

    const r = await refreshSubscription(feedIdFromUrl(FEED_URL), {
      fetchImpl: notModifiedFetch as typeof fetch,
    });
    expect(r.ok).toBe(true);

    const sub = await getSubscription(feedIdFromUrl(FEED_URL));
    expect(sub?.episodes[0].chapters).toEqual(existingChapters);
    expect(sub?.episodes[1].chapters).toBeUndefined();
  });

  it("backfills remote chapters via the persisted chaptersUrl on 304", async () => {
    await upsertSubscription(
      seedSubscription([
        episode({
          guid: "g-remote",
          chaptersUrl: "https://cdn.example.com/g-remote.json",
        }),
        episode({
          guid: "g-done",
          chapters: [
            { startSec: 0, title: "已有" },
            { startSec: 30, title: "章节" },
          ],
          chaptersUrl: "https://cdn.example.com/g-done.json",
        }),
      ])
    );

    let chapterFetches = 0;
    const fetchImpl = async (url: RequestInfo | URL): Promise<Response> => {
      const u = String(url);
      if (u === FEED_URL) return notModifiedFetch();
      if (u === "https://cdn.example.com/g-remote.json") {
        chapterFetches += 1;
        return chaptersJsonResponse();
      }
      throw new Error(`unexpected url: ${u}`);
    };

    const r = await refreshSubscription(feedIdFromUrl(FEED_URL), {
      fetchImpl: fetchImpl as typeof fetch,
    });
    expect(r.ok).toBe(true);
    expect(r.notModified).toBe(true);
    expect(chapterFetches).toBe(1);

    const sub = await getSubscription(feedIdFromUrl(FEED_URL));
    expect(sub?.episodes[0].chapters).toEqual([
      { startSec: 0, title: "远程开场" },
      { startSec: 120, title: "远程中段" },
    ]);
    expect(sub?.episodes[1].chapters).toEqual([
      { startSec: 0, title: "已有" },
      { startSec: 30, title: "章节" },
    ]);
  });

  it("persists chaptersUrl during a 200 refresh so later 304 passes can backfill", async () => {
    await upsertSubscription(seedSubscription([]));

    const xml = `<?xml version="1.0"?>
<rss version="2.0" xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel><title>Ok</title>
    <item>
      <title>Remote Ep</title>
      <guid>g-new</guid>
      <enclosure url="https://cdn.example.com/g-new.mp3" type="audio/mpeg"/>
      <podcast:chapters url="https://cdn.example.com/g-new.json" type="application/json+chapters" />
    </item>
  </channel>
</rss>`;
    const fetchImpl = async (url: RequestInfo | URL): Promise<Response> => {
      const u = String(url);
      if (u === FEED_URL) {
        return new Response(xml, { status: 200, headers: { ETag: '"v2"' } });
      }
      if (u === "https://cdn.example.com/g-new.json") return chaptersJsonResponse();
      throw new Error(`unexpected url: ${u}`);
    };

    const r = await refreshSubscription(feedIdFromUrl(FEED_URL), {
      fetchImpl: fetchImpl as typeof fetch,
    });
    expect(r.ok).toBe(true);

    const sub = await getSubscription(feedIdFromUrl(FEED_URL));
    expect(sub?.episodes[0].chaptersUrl).toBe("https://cdn.example.com/g-new.json");
    expect(sub?.episodes[0].chapters).toEqual([
      { startSec: 0, title: "远程开场" },
      { startSec: 120, title: "远程中段" },
    ]);
  });
});

describe("enrichEpisodeChaptersFromUrls priority (P2)", () => {
  function fakeEpisode(guid: string, chaptersUrl: string, chapters?: RssEpisode["chapters"]): RssEpisode {
    return {
      title: `Ep ${guid}`,
      guid,
      pubDate: null,
      pubDateMs: null,
      durationSec: null,
      coverUrl: null,
      enclosure: { url: `https://cdn.example.com/${guid}.mp3`, type: "audio/mpeg" },
      description: null,
      ...(chapters && chapters.length ? { chapters } : {}),
      chaptersUrl,
    };
  }

  it("serves chapter-less episodes' URLs first when unique URLs exceed the limit", async () => {
    const hits = new Set<string>();
    const fetchImpl = async (url: RequestInfo | URL): Promise<Response> => {
      hits.add(String(url));
      return chaptersJsonResponse();
    };

    const episodes: RssEpisode[] = [];
    // 40 episodes with inline chapters + unique URLs (feed order first)…
    for (let i = 0; i < 40; i += 1) {
      episodes.push(
        fakeEpisode(`inline-${i}`, `https://cdn.example.com/inline-${i}.json`, [
          { startSec: 0, title: "内联开头" },
          { startSec: 60, title: "内联中段" },
        ])
      );
    }
    // …then 5 chapter-less episodes whose URLs sit past the old feed-order cut.
    for (let i = 0; i < 5; i += 1) {
      episodes.push(fakeEpisode(`bare-${i}`, `https://cdn.example.com/bare-${i}.json`));
    }

    const enriched = await enrichEpisodeChaptersFromUrls(episodes, {
      fetchImpl: fetchImpl as typeof fetch,
      timeoutMs: 1000,
    });

    // Default limit 40: the 5 chapter-less URLs must be among them.
    expect(hits.size).toBe(40);
    for (let i = 0; i < 5; i += 1) {
      expect(hits.has(`https://cdn.example.com/bare-${i}.json`)).toBe(true);
    }
    // The oldest inline-only URLs were pushed out instead.
    expect(hits.has("https://cdn.example.com/inline-35.json")).toBe(false);

    const bare = enriched.find((ep) => ep.guid === "bare-0");
    expect(bare?.chapters).toEqual([
      { startSec: 0, title: "远程开场" },
      { startSec: 120, title: "远程中段" },
    ]);
    // Untouched inline chapters survive.
    const untouched = enriched.find((ep) => ep.guid === "inline-35");
    expect(untouched?.chapters).toEqual([
      { startSec: 0, title: "内联开头" },
      { startSec: 60, title: "内联中段" },
    ]);
  });
});
