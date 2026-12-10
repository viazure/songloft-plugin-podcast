import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { feedIdFromUrl } from "../src/hash";
import { fetchRss } from "../src/rss";
import { refreshSubscription } from "../src/refresh";
import { defaultHistoryIndexFields, getSubscription, upsertSubscription } from "../src/store";

const SAMPLE = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Ok</title>
  <item><title>E</title><guid>g1</guid>
  <enclosure url="https://cdn.example.com/e.mp3" type="audio/mpeg"/>
      </item>
</channel></rss>`;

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

describe("conditional RSS GET", () => {
  beforeEach(() => installStorage());
  afterEach(() => {
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("sends If-None-Match and If-Modified-Since from the last success", async () => {
    const seen: Record<string, string>[] = [];
    const fetchImpl = async (_url: RequestInfo | URL, init?: RequestInit) => {
      seen.push((init && (init.headers as Record<string, string>)) || {});
      return new Response(null, { status: 304, headers: { ETag: '"abc"' } });
    };
    const r = await fetchRss("https://example.com/feed.xml", fetchImpl as typeof fetch, {
      etag: '"abc"',
      lastSuccessAt: Date.UTC(2026, 0, 1, 0, 0, 0),
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.notModified).toBe(true);
    expect(seen[0]["If-None-Match"]).toBe('"abc"');
    expect(seen[0]["If-Modified-Since"]).toMatch(/2026/);
  });

  it("skips XML and duration probes on 304 refresh", async () => {
    const url = "https://example.com/feed.xml";
    const id = feedIdFromUrl(url);
    await upsertSubscription({
      id,
      url,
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
      episodeCount: 1,
      truncated: false,
      ...defaultHistoryIndexFields(),
      episodes: [
        {
          title: "E",
          guid: "g1",
          guidSource: "rss",
          pubDate: null,
          pubDateMs: null,
          durationSec: null,
          coverUrl: null,
          enclosureUrl: "https://cdn.example.com/e.mp3",
          dedupKey: "d1",
        },
      ],
    });

    let bodies = 0;
    const fetchImpl = async () => {
      bodies += 1;
      return new Response(null, { status: 304, headers: { ETag: '"v1"' } });
    };
    const r = await refreshSubscription(id, { fetchImpl: fetchImpl as typeof fetch });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.notModified).toBe(true);
    expect(bodies).toBe(1);
    const sub = await getSubscription(id);
    expect(sub?.episodes).toHaveLength(1);
    expect(sub?.episodes[0].title).toBe("E");
  });

  it("stores ETag from a 200 so the next pass can 304", async () => {
    const url = "https://example.com/feed.xml";
    const id = feedIdFromUrl(url);
    await upsertSubscription({
      id,
      url,
      title: "Ok",
      author: null,
      description: null,
      coverUrl: null,
      createdAt: 1,
      updatedAt: 1,
      lastSuccessAt: null,
      lastError: null,
      lastSkippedNonAudio: 0,
      episodeCount: 0,
      truncated: false,
      ...defaultHistoryIndexFields(),
      episodes: [],
    });

    const fetchImpl = async () =>
      new Response(SAMPLE, {
        status: 200,
        headers: { ETag: '"fresh"', "Last-Modified": "Wed, 01 Jan 2026 00:00:00 GMT" },
      });
    const r = await refreshSubscription(id, { fetchImpl: fetchImpl as typeof fetch });
    expect(r.ok).toBe(true);
    const sub = await getSubscription(id);
    expect(sub?.rssEtag).toBe('"fresh"');
    expect(sub?.rssLastModified).toMatch(/2026/);
  });
});
