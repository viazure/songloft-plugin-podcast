import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { feedIdFromUrl } from "../src/hash";
import {
  __resetHistoryIndexLocksForTests,
  isRefreshJobBusy,
  runManualRefreshAll,
  runManualRefreshOne,
  runScheduledRefreshAll,
  startManualRefreshAll,
} from "../src/refresh";
import { handleHTTP } from "../src/router";
import { refreshScheduler } from "../src/schedule";
import {
  defaultHistoryIndexFields,
  loadSubscriptionsWithEpisodes,
  upsertSubscription,
} from "../src/store";
import { shouldBootFeedRefresh } from "../ui/lib/uiCache.js";
import type { HTTPRequest } from "@songloft/plugin-sdk";

const HOUR = 3600 * 1000;
const OLD = Date.now() - 8 * HOUR;

const SAMPLE = `<?xml version="1.0"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>News Daily</title>
    <item>
      <title>Morning</title>
      <guid>g-morning</guid>
      <enclosure url="https://cdn.example.com/morning.mp3" type="audio/mpeg"/>
      <itunes:duration>60</itunes:duration>
    </item>
  </channel>
</rss>`;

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
    playlists: {
      async list() {
        return [];
      },
      async getSongs() {
        return [];
      },
    },
  };
  return bag;
}

async function seedSub(url: string, title: string, withEpisode = false) {
  const id = feedIdFromUrl(url);
  await upsertSubscription({
    id,
    url,
    title,
    author: null,
    coverUrl: null,
    createdAt: 1,
    updatedAt: 1,
    lastSuccessAt: null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: withEpisode ? 1 : 0,
    truncated: false,
    ...defaultHistoryIndexFields(),
    episodes: withEpisode
      ? [
          {
            guid: "kept-old",
            title: "Kept",
            pubDate: null,
            durationSec: 60,
            coverUrl: null,
            enclosureUrl: "https://cdn.example.com/kept.mp3",
            dedupKey: "kept-old",
          },
        ]
      : [],
  });
  return id;
}

function stubFetch(failUrls: Set<string>) {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    if ([...failUrls].some((bad) => url.startsWith(bad))) {
      return new Response("<html>nope</html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      });
    }
    return new Response(SAMPLE, {
      status: 200,
      headers: { "Content-Type": "application/rss+xml" },
    });
  });
}

async function armSchedule(enabled = true) {
  await refreshScheduler.applyState(
    {
      enabled,
      intervalHours: 6,
      lastSuccessAt: OLD,
      nextDueAt: enabled ? OLD + 6 * HOUR : null,
    },
    { persist: false, rearm: false }
  );
}

async function waitIdle() {
  for (let i = 0; i < 120 && isRefreshJobBusy(); i += 1) {
    await new Promise((r) => setTimeout(r, 10));
  }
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

describe("full refresh clock counts a finished round", () => {
  beforeEach(async () => {
    installStorage();
    __resetHistoryIndexLocksForTests();
    refreshScheduler.setPersist(null);
    await armSchedule(true);
  });

  afterEach(async () => {
    await waitIdle();
    __resetHistoryIndexLocksForTests();
    refreshScheduler.stopTimer();
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
    vi.unstubAllGlobals();
  });

  it("scheduled round with one failed channel still updates last refresh and next due", async () => {
    const okId = await seedSub("https://example.com/ok.xml", "OK");
    const badUrl = "https://example.com/bad.xml";
    const badId = await seedSub(badUrl, "Bad", true);
    stubFetch(new Set([badUrl]));

    const before = Date.now();
    await runScheduledRefreshAll();
    const st = refreshScheduler.getState();
    expect(st.lastSuccessAt).toBeGreaterThanOrEqual(before);
    expect(st.nextDueAt).toBe((st.lastSuccessAt as number) + 6 * HOUR);

    const subs = await loadSubscriptionsWithEpisodes();
    const bad = subs.find((s) => s.id === badId)!;
    const ok = subs.find((s) => s.id === okId)!;
    expect(ok.lastError).toBeNull();
    expect(bad.lastError).toBeTruthy();
    expect(bad.episodes.map((e) => e.guid)).toContain("kept-old");

    expect(
      shouldBootFeedRefresh(
        { feedSyncedAt: null },
        { lastSuccessAt: st.lastSuccessAt, intervalHours: st.intervalHours },
        Date.now()
      )
    ).toBe(false);
  });

  it("scheduled round where every channel fails still updates last refresh", async () => {
    const a = "https://example.com/fail-a.xml";
    const b = "https://example.com/fail-b.xml";
    await seedSub(a, "A", true);
    await seedSub(b, "B", true);
    stubFetch(new Set([a, b]));

    const before = Date.now();
    await runScheduledRefreshAll();
    const st = refreshScheduler.getState();
    expect(st.lastSuccessAt).toBeGreaterThanOrEqual(before);
    expect(st.nextDueAt).toBe((st.lastSuccessAt as number) + 6 * HOUR);
  });

  it("manual async refresh with a failed channel updates last refresh", async () => {
    await seedSub("https://example.com/ok2.xml", "OK");
    const badUrl = "https://example.com/bad2.xml";
    await seedSub(badUrl, "Bad");
    stubFetch(new Set([badUrl]));

    const before = Date.now();
    const started = startManualRefreshAll();
    expect(started.joined).toBeFalsy();
    await waitIdle();
    for (let i = 0; i < 40 && (refreshScheduler.getState().lastSuccessAt ?? 0) < before; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const st = refreshScheduler.getState();
    expect(st.lastSuccessAt).toBeGreaterThanOrEqual(before);
    expect(st.nextDueAt).toBe((st.lastSuccessAt as number) + 6 * HOUR);
  });

  it("awaited manual refresh with a failed channel updates last refresh", async () => {
    await seedSub("https://example.com/ok3.xml", "OK");
    const badUrl = "https://example.com/bad3.xml";
    await seedSub(badUrl, "Bad");
    stubFetch(new Set([badUrl]));

    const before = Date.now();
    const result = await runManualRefreshAll();
    expect(result.ok).toBe(false);
    const st = refreshScheduler.getState();
    expect(st.lastSuccessAt).toBeGreaterThanOrEqual(before);
  });

  it("a round that fails before listing subscriptions leaves last refresh unchanged", async () => {
    const bag = installStorage();
    void bag;
    await armSchedule(true);
    const storage = (globalThis as unknown as { songloft: { storage: { get: (k: string) => Promise<unknown> } } }).songloft.storage;
    const orig = storage.get.bind(storage);
    storage.get = async (key: string) => {
      if (key === "subscriptions") throw new Error("list failed");
      return orig(key);
    };

    startManualRefreshAll();
    await new Promise((r) => setTimeout(r, 40));
    await waitIdle();
    expect(refreshScheduler.getState().lastSuccessAt).toBe(OLD);

    refreshScheduler.setOnTick(async () => {
      await runScheduledRefreshAll();
    });
    // Drive the scheduled tick the same way the timer does: a thrown tick notes failure only.
    await refreshScheduler.applyState(
      { enabled: true, intervalHours: 6, lastSuccessAt: OLD, nextDueAt: Date.now() - 1000 },
      { persist: false, rearm: false }
    );
    refreshScheduler.catchUpIfOverdue();
    await new Promise((r) => setTimeout(r, 80));
    const st = refreshScheduler.getState();
    expect(st.lastSuccessAt).toBe(OLD);
    expect(st.nextDueAt).toBeGreaterThan(Date.now());
  });

  it("joining an in-flight full refresh does not record completion twice", async () => {
    await seedSub("https://example.com/join.xml", "Join");
    let release!: () => void;
    const hold = new Promise<void>((r) => {
      release = r;
    });
    let hits = 0;
    vi.stubGlobal("fetch", async () => {
      hits += 1;
      await hold;
      return new Response(SAMPLE, {
        status: 200,
        headers: { "Content-Type": "application/rss+xml" },
      });
    });

    const first = startManualRefreshAll();
    expect(first.joined).toBeFalsy();
    for (let i = 0; i < 50 && !isRefreshJobBusy(); i += 1) {
      await new Promise((r) => setTimeout(r, 5));
    }
    const joined = startManualRefreshAll();
    expect(joined.joined).toBe(true);
    const scheduledJoin = runScheduledRefreshAll();
    release();
    await scheduledJoin;
    await waitIdle();
    const recorded = refreshScheduler.getState().lastSuccessAt;
    expect(recorded).toBeGreaterThan(OLD);
    await new Promise((r) => setTimeout(r, 30));
    expect(refreshScheduler.getState().lastSuccessAt).toBe(recorded);
    expect(hits).toBe(1);
  });

  it("single-channel refresh does not change the full-refresh clock", async () => {
    const id = await seedSub("https://example.com/one.xml", "One");
    stubFetch(new Set());
    const before = refreshScheduler.getState();
    const result = await runManualRefreshOne(id);
    expect(result.skipped).toBe(false);
    const after = refreshScheduler.getState();
    expect(after.lastSuccessAt).toBe(before.lastSuccessAt);
    expect(after.nextDueAt).toBe(before.nextDueAt);
  });

  it("HTTP refresh route records a finished round that contains a failure", async () => {
    await seedSub("https://example.com/http-ok.xml", "OK");
    const badUrl = "https://example.com/http-bad.xml";
    await seedSub(badUrl, "Bad");
    stubFetch(new Set([badUrl]));
    const before = Date.now();
    const res = await handleHTTP(req("POST", "/api/refresh"));
    expect(res.statusCode).toBe(200);
    await waitIdle();
    for (let i = 0; i < 40 && (refreshScheduler.getState().lastSuccessAt ?? 0) < before; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(refreshScheduler.getState().lastSuccessAt).toBeGreaterThanOrEqual(before);
  });
});
