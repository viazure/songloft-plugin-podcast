import { beforeEach, describe, expect, it } from "vitest";
import {
  addSubscription,
  indexSubscriptionHistory,
  refreshSubscription,
  updateSubscriptionUrl,
} from "../src/refresh";
import {
  defaultHistoryIndexFields,
  loadAllProgress,
  loadFavorites,
  loadHistory,
  loadSubscriptions,
  MAX_HISTORY_INDEX,
  recordHistory,
  saveSettings,
  toggleFavorite,
  upsertProgress,
  upsertSubscription,
  type EpisodeSummary,
  type Subscription,
} from "../src/store";

/**
 * Keep-previous retention:
 *  - refresh and first subscribe merge the feed with stored episodes;
 *  - stored episodes stay even outside the newest batch or gone from the feed;
 *  - only MAX_HISTORY_INDEX caps the list (newest 1999 + earliest);
 *  - channels stored before the rule fetch once without conditional headers.
 */

type Bag = Record<string, unknown>;

function installStorage(initial: Bag = {}) {
  const bag: Bag = { ...initial };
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
  return bag;
}

const URL_A = "https://example.com/a.xml";

function dateOf(seq: number) {
  return new Date(Date.UTC(2020, 0, 1) + seq * 86_400_000).toUTCString();
}

/** Feed listing episode numbers `seqs` (any order; written newest first). */
function rssOf(seqs: number[], title = "Show A"): string {
  const items = seqs
    .slice()
    .sort((a, b) => b - a)
    .map(
      (seq) => `    <item>
      <title>Ep ${seq}</title>
      <guid>g-${seq}</guid>
      <pubDate>${dateOf(seq)}</pubDate>
      <itunes:duration>600</itunes:duration>
      <enclosure url="https://cdn.example.com/${seq}.mp3" type="audio/mpeg"/>
    </item>`
    )
    .join("\n");
  return `<?xml version="1.0"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>${title}</title>
${items}
  </channel>
</rss>`;
}

function range(from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = from; i <= to; i++) out.push(i);
  return out;
}

type Seen = Record<string, string>;

function fetchFeed(seqs: number[], seen?: Seen[]) {
  const body = rssOf(seqs);
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    seen?.push({ ...(((init && init.headers) as Seen) || {}) });
    return new Response(body, {
      status: 200,
      headers: { "Content-Type": "application/rss+xml", ETag: '"v2"' },
    });
  }) as typeof fetch;
}

function fetch304(seen?: Seen[]) {
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    seen?.push({ ...(((init && init.headers) as Seen) || {}) });
    return new Response(null, { status: 304, headers: { ETag: '"v1"' } });
  }) as typeof fetch;
}

function fetchFail(seen?: Seen[]) {
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    seen?.push({ ...(((init && init.headers) as Seen) || {}) });
    return new Response("nope", { status: 500 });
  }) as typeof fetch;
}

function row(seq: number): EpisodeSummary {
  return {
    title: `Ep ${seq}`,
    guid: `g-${seq}`,
    guidSource: "rss",
    pubDate: dateOf(seq),
    pubDateMs: Date.UTC(2020, 0, 1) + seq * 86_400_000,
    durationSec: 600,
    coverUrl: null,
    enclosureUrl: `https://cdn.example.com/${seq}.mp3`,
    dedupKey: `g-${seq}`,
  };
}

async function seedChannel(
  seqs: number[],
  extra: Partial<Subscription> & Record<string, unknown> = {}
): Promise<Subscription> {
  const { feedIdFromUrl } = await import("../src/hash");
  const episodes = seqs
    .slice()
    .sort((a, b) => b - a)
    .map(row);
  const sub = {
    id: feedIdFromUrl(URL_A),
    url: URL_A,
    title: "Show A",
    author: null,
    description: null,
    coverUrl: null,
    createdAt: 1,
    updatedAt: 1,
    lastSuccessAt: Date.UTC(2026, 0, 1),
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
    starredAt: null,
    episodes,
    ...extra,
  } as Subscription;
  await upsertSubscription(sub);
  return sub;
}

async function storedGuids(): Promise<Set<string>> {
  const subs = await loadSubscriptions();
  return new Set(subs[0].episodes.map((e) => String(e.guid)));
}

function hasConditional(h: Seen) {
  return "If-None-Match" in h || "If-Modified-Since" in h;
}

beforeEach(() => installStorage());

describe("refresh keeps previously stored episodes", () => {
  it("keeps stored old episodes that are still in the RSS but outside the newest 50", async () => {
    // Old rule stored the newest 60 of a 120-episode feed (g-61..g-120).
    const sub = await seedChannel(range(61, 120));
    const r = await refreshSubscription(sub.id, { fetchImpl: fetchFeed(range(1, 120)) });
    expect(r.ok).toBe(true);
    const guids = await storedGuids();
    expect(guids.size).toBe(120);
    expect(guids.has("g-61")).toBe(true);
    expect(guids.has("g-1")).toBe(true);
  });

  it("keeps stored old episodes that have disappeared from the RSS", async () => {
    const sub = await seedChannel(range(1, 60));
    // Source dropped g-1..g-10 and published g-61.
    const r = await refreshSubscription(sub.id, { fetchImpl: fetchFeed(range(11, 61)) });
    expect(r.ok).toBe(true);
    const guids = await storedGuids();
    expect(guids.has("g-1")).toBe(true);
    expect(guids.has("g-10")).toBe(true);
    expect(guids.has("g-61")).toBe(true);
    expect(guids.size).toBe(61);
  });

  it("does not depend on historyIndexed", async () => {
    const sub = await seedChannel(range(1, 30), { historyIndexed: false });
    await refreshSubscription(sub.id, { fetchImpl: fetchFeed(range(31, 40)) });
    const subs = await loadSubscriptions();
    expect(subs[0].episodes).toHaveLength(40);
    expect(subs[0].historyIndexed).toBe(false);
  });

  it("a channel that ran 索引历史 does not lose episodes after upgrade", async () => {
    const sub = await seedChannel(range(1, 300), {
      historyIndexed: true,
      historyIndexStatus: "success",
      retainMerged: true,
    });
    const r = await refreshSubscription(sub.id, { fetchImpl: fetchFeed(range(250, 301)) });
    expect(r.ok).toBe(true);
    const subs = await loadSubscriptions();
    expect(subs[0].episodes.length).toBe(301);
    expect(subs[0].historyIndexed).toBe(true);
    expect(subs[0].episodes.some((e) => e.guid === "g-1")).toBe(true);
  });

  it("304 does not delete stored episodes", async () => {
    const sub = await seedChannel(range(1, 80), { retainMerged: true });
    const seen: Seen[] = [];
    const r = await refreshSubscription(sub.id, { fetchImpl: fetch304(seen) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.notModified).toBe(true);
    expect(hasConditional(seen[0])).toBe(true);
    expect((await storedGuids()).size).toBe(80);
  });
});

describe("first subscribe and the 2000 cap", () => {
  it("stores every episode the feed lists, not just the newest 50", async () => {
    const added = await addSubscription(URL_A, { fetchImpl: fetchFeed(range(1, 320)) });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.subscription.episodes).toHaveLength(320);
    expect(added.subscription.episodes.some((e) => e.guid === "g-1")).toBe(true);
    const subs = await loadSubscriptions();
    expect(subs[0].episodes).toHaveLength(320);
    expect(subs[0].retainMerged).toBe(true);
  });

  it("caps a first subscribe at 2000, keeping the newest 1999 and the earliest", async () => {
    const added = await addSubscription(URL_A, { fetchImpl: fetchFeed(range(1, 2100)) });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const guids = new Set(added.subscription.episodes.map((e) => e.guid));
    expect(added.subscription.episodes).toHaveLength(MAX_HISTORY_INDEX);
    expect(guids.has("g-1")).toBe(true);
    expect(guids.has("g-2100")).toBe(true);
    expect(guids.has("g-102")).toBe(true);
    expect(guids.has("g-101")).toBe(false);
    expect(added.subscription.historyIndexCapped).toBe(true);
    // Survives reload (normaliser no longer trims to the old window).
    expect((await loadSubscriptions())[0].episodes).toHaveLength(MAX_HISTORY_INDEX);
  });

  it("caps a later refresh the same way and keeps a stored earliest that left the feed", async () => {
    const sub = await seedChannel(range(1, 1990), { retainMerged: true });
    const r = await refreshSubscription(sub.id, { fetchImpl: fetchFeed(range(100, 2110)) });
    expect(r.ok).toBe(true);
    const subs = await loadSubscriptions();
    const guids = new Set(subs[0].episodes.map((e) => e.guid));
    expect(subs[0].episodes).toHaveLength(MAX_HISTORY_INDEX);
    expect(guids.has("g-1")).toBe(true);
    expect(guids.has("g-2110")).toBe(true);
  });
});

describe("stored maxEpisodes no longer decides storage", () => {
  it("ignores a small stored setting", async () => {
    await saveSettings({ maxEpisodes: 2 });
    const added = await addSubscription(URL_A, { fetchImpl: fetchFeed(range(1, 70)) });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.subscription.episodes).toHaveLength(70);
    await saveSettings({ maxEpisodes: 1 });
    const again = await refreshSubscription(added.subscription.id, {
      fetchImpl: fetchFeed(range(1, 71)),
    });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.subscription.episodes).toHaveLength(71);
  });
});

describe("upgrade mark: one unconditional refresh per old channel", () => {
  it("fetches without conditional headers, merges, then marks the channel", async () => {
    const sub = await seedChannel(range(61, 110));
    expect((await loadSubscriptions())[0].retainMerged).toBe(false);
    const seen: Seen[] = [];
    const r = await refreshSubscription(sub.id, { fetchImpl: fetchFeed(range(1, 110), seen) });
    expect(r.ok).toBe(true);
    expect(hasConditional(seen[0])).toBe(false);
    const subs = await loadSubscriptions();
    expect(subs[0].retainMerged).toBe(true);
    expect(subs[0].episodes).toHaveLength(110);

    // Next refresh is conditional again.
    const seen2: Seen[] = [];
    await refreshSubscription(sub.id, { fetchImpl: fetch304(seen2) });
    expect(seen2[0]["If-None-Match"]).toBe('"v2"');
    expect(seen2[0]["If-Modified-Since"]).toBeTruthy();
  });

  it("a failed refresh keeps the mark unset and the stored list", async () => {
    const sub = await seedChannel(range(61, 110));
    const seen: Seen[] = [];
    const r = await refreshSubscription(sub.id, { fetchImpl: fetchFail(seen) });
    expect(r.ok).toBe(false);
    expect(hasConditional(seen[0])).toBe(false);
    const subs = await loadSubscriptions();
    expect(subs[0].retainMerged).toBe(false);
    expect(subs[0].episodes).toHaveLength(50);

    // Retry still asks for the full feed.
    const seen2: Seen[] = [];
    await refreshSubscription(sub.id, { fetchImpl: fetchFeed(range(1, 110), seen2) });
    expect(hasConditional(seen2[0])).toBe(false);
    expect((await loadSubscriptions())[0].retainMerged).toBe(true);
  });

  it("a 304 while unmarked keeps the mark unset and deletes nothing", async () => {
    const sub = await seedChannel(range(61, 110));
    const r = await refreshSubscription(sub.id, { fetchImpl: fetch304() });
    expect(r.ok).toBe(true);
    const subs = await loadSubscriptions();
    expect(subs[0].retainMerged).toBe(false);
    expect(subs[0].episodes).toHaveLength(50);
  });

  it("索引历史 also marks the channel as merged", async () => {
    const sub = await seedChannel(range(61, 110));
    const r = await indexSubscriptionHistory(sub.id, { fetchImpl: fetchFeed(range(1, 110)) });
    expect(r.ok).toBe(true);
    const subs = await loadSubscriptions();
    expect(subs[0].retainMerged).toBe(true);
    expect(subs[0].episodes).toHaveLength(110);
  });

  it("does not request anything at load time", async () => {
    await seedChannel(range(61, 110));
    await loadSubscriptions();
    expect((await loadSubscriptions())[0].retainMerged).toBe(false);
  });
});

describe("progress, favorites and listening history are untouched", () => {
  it("keeps them across the upgrade refresh", async () => {
    const sub = await seedChannel(range(61, 110));
    await upsertProgress({
      feedUrl: URL_A,
      guid: "g-70",
      positionSec: 123,
      durationSec: 600,
      completed: false,
      lastSongId: null,
    });
    await toggleFavorite({ feedUrl: URL_A, guid: "g-65", title: "Ep 65" });
    await recordHistory({ feedUrl: URL_A, guid: "g-80", title: "Ep 80", positionSec: 42 });
    const before = {
      progress: await loadAllProgress(),
      favorites: await loadFavorites(),
      history: await loadHistory(),
    };
    expect(before.favorites).toHaveLength(1);
    expect(before.history.length).toBeGreaterThan(0);

    const r = await refreshSubscription(sub.id, { fetchImpl: fetchFeed(range(1, 111)) });
    expect(r.ok).toBe(true);
    expect((await loadSubscriptions())[0].episodes).toHaveLength(111);

    expect(await loadAllProgress()).toEqual(before.progress);
    expect(await loadFavorites()).toEqual(before.favorites);
    expect(await loadHistory()).toEqual(before.history);
  });
});

describe("changing the subscription URL to a new id", () => {
  const URL_B = "https://example.com/b.xml";

  it("fetches the new feed in full, so a 304 cannot leave the list empty", async () => {
    const sub = await seedChannel(range(1, 10), { retainMerged: true });
    const seen: Seen[] = [];
    let refreshCalls = 0;
    const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = { ...(((init && init.headers) as Seen) || {}) };
      seen.push(headers);
      // First call validates the new URL and returns the body.
      if (seen.length === 1) {
        return new Response(rssOf(range(1, 3), "Show B"), {
          status: 200,
          headers: { "Content-Type": "application/rss+xml" },
        });
      }
      refreshCalls++;
      // A server that answers 304 to conditional requests.
      if (hasConditional(headers)) {
        return new Response(null, { status: 304, headers: { ETag: '"v1"' } });
      }
      return new Response(rssOf(range(1, 3), "Show B"), {
        status: 200,
        headers: { "Content-Type": "application/rss+xml", ETag: '"b1"' },
      });
    }) as typeof fetch;

    const r = await updateSubscriptionUrl(sub.id, URL_B, { fetchImpl });
    expect(r.ok).toBe(true);
    expect(refreshCalls).toBe(1);
    expect(hasConditional(seen[1])).toBe(false);
    const subs = await loadSubscriptions();
    expect(subs).toHaveLength(1);
    expect(subs[0].url).toBe(URL_B);
    expect(subs[0].episodes).toHaveLength(3);
    expect(subs[0].retainMerged).toBe(true);
  });
});
