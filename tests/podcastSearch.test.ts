import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetPodcastSearchForTests,
  searchApplePodcasts,
} from "../src/podcastSearch";

function jsonResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    async text() {
      return JSON.stringify(payload);
    },
  } as unknown as Response;
}

function fetchReturning(payload: unknown) {
  return vi.fn(async () => jsonResponse(payload)) as unknown as typeof fetch;
}

function fetchCalls(fetchImpl: typeof fetch): number {
  return (fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls.length;
}

describe("Apple Podcast search", () => {
  beforeEach(() => {
    __resetPodcastSearchForTests();
  });

  it("keeps only rows with a feedUrl, dedupes by normalized URL and shapes title/author/cover", async () => {
    const fetchImpl = fetchReturning({
      resultCount: 5,
      results: [
        {
          feedUrl: "https://Example.com/show/",
          collectionName: "  Show A  ",
          artistName: "  Author A  ",
          artworkUrl600: "https://cdn.example.com/a/100x100bb.jpg",
        },
        {
          // Same feed after trimming the trailing slash / lowercasing host.
          feedUrl: "https://example.com/show",
          collectionName: "Duplicate show",
          artistName: "Someone else",
        },
        {
          // Missing feedUrl is unusable for subscription.
          collectionName: "No feed",
          artistName: "Nobody",
        },
        {
          feedUrl: "https://b.example/feed",
          trackName: "Track B",
          artistName: "   ",
        },
        {
          feedUrl: "https://c.example/feed",
          collectionName: "Show C",
          artworkUrl100: "https://cdn.example.com/c/60x60bb.jpg",
        },
      ],
    });

    const out = await searchApplePodcasts("  test  ", { fetchImpl });

    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.results).toEqual([
      {
        title: "Show A",
        author: "Author A",
        coverUrl: "https://cdn.example.com/a/600x600bb.jpg",
        feedUrl: "https://example.com/show",
      },
      {
        title: "Track B",
        author: "",
        coverUrl: null,
        feedUrl: "https://b.example/feed",
      },
      {
        title: "Show C",
        author: "",
        coverUrl: "https://cdn.example.com/c/600x600bb.jpg",
        feedUrl: "https://c.example/feed",
      },
    ]);
    expect(fetchCalls(fetchImpl)).toBe(1);
  });

  it("serves a repeated term from the short-lived cache without another request", async () => {
    const fetchImpl = fetchReturning({
      results: [{ feedUrl: "https://a.example/feed", collectionName: "A" }],
    });
    let now = 1_000;
    const deps = { fetchImpl, now: () => now };

    const first = await searchApplePodcasts("Cache Me", deps);
    now += 30_000;
    const second = await searchApplePodcasts("  cache me  ", deps);

    expect(first.ok && !first.cached).toBe(true);
    expect(second.ok && second.cached).toBe(true);
    if (first.ok && second.ok) expect(second.results).toEqual(first.results);
    expect(fetchCalls(fetchImpl)).toBe(1);
  });

  it("refetches once the short-lived cache expires", async () => {
    const fetchImpl = fetchReturning({
      results: [{ feedUrl: "https://a.example/feed", collectionName: "A" }],
    });
    let now = 10_000;
    const deps = { fetchImpl, now: () => now };

    await searchApplePodcasts("expire me", deps);
    now += 5 * 60 * 1000 + 1;
    const second = await searchApplePodcasts("expire me", deps);

    expect(second.ok && !second.cached).toBe(true);
    expect(fetchCalls(fetchImpl)).toBe(2);
  });

  it("caps upstream lookups at about 20 per minute", async () => {
    const fetchImpl = fetchReturning({
      results: [{ feedUrl: "https://a.example/feed", collectionName: "A" }],
    });
    let now = 2_000;
    const deps = { fetchImpl, now: () => now };

    for (let i = 0; i < 20; i++) {
      const out = await searchApplePodcasts(`term ${i}`, deps);
      expect(out.ok).toBe(true);
    }
    const blocked = await searchApplePodcasts("term 20", deps);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.rateLimited).toBe(true);
      expect(blocked.error).toContain("频繁");
    }
    expect(fetchCalls(fetchImpl)).toBe(20);

    // The rolling window frees slots again after a minute.
    now += 61_000;
    const allowed = await searchApplePodcasts("term later", deps);
    expect(allowed.ok).toBe(true);
    expect(fetchCalls(fetchImpl)).toBe(21);
  });

  it("returns an empty result for a blank term without calling upstream", async () => {
    const fetchImpl = fetchReturning({ results: [] });
    const out = await searchApplePodcasts("   ", { fetchImpl });
    expect(out).toEqual({ ok: true, results: [] });
    expect(fetchCalls(fetchImpl)).toBe(0);
  });

  it("reports a friendly failure when upstream is unavailable", async () => {
    const badStatus = vi.fn(async () => ({
      ok: false,
      status: 503,
      async text() {
        return "";
      },
    })) as unknown as typeof fetch;
    const down = await searchApplePodcasts("anything", { fetchImpl: badStatus });
    expect(down).toEqual({ ok: false, error: "搜索失败，请稍后重试" });

    const throwing = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const thrown = await searchApplePodcasts("anything else", { fetchImpl: throwing });
    expect(thrown).toEqual({ ok: false, error: "搜索失败，请稍后重试" });

    const badJson = vi.fn(async () => ({
      ok: true,
      status: 200,
      async text() {
        return "not json";
      },
    })) as unknown as typeof fetch;
    const malformed = await searchApplePodcasts("bad payload", { fetchImpl: badJson });
    expect(malformed).toEqual({ ok: false, error: "搜索失败，请稍后重试" });
  });
});
