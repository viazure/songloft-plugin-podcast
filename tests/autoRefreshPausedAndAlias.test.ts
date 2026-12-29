import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HTTPRequest } from "@songloft/plugin-sdk";
import { handleHTTP } from "../src/router";
function installMockSongloft() {
  const bag: Record<string, unknown> = {};
  const storage = {
    async get(key: string) {
      return bag[key];
    },
    async set(key: string, value: unknown) {
      bag[key] = value;
    },
    async delete(key: string) {
      delete bag[key];
    },
  };
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage,
    log: { info: () => {}, warn: () => {}, error: () => {} },
    songs: { create: async () => [] },
  };
  return { bag, storage };
}
import {
  defaultHistoryIndexFields,
  getSubscription,
  publicSubscription,
  setSubscriptionAutoRefreshPaused,
  setSubscriptionsAutoRefreshPaused,
  updateSubscriptionCustomTitle,
  upsertSubscription,
  type Subscription,
} from "../src/store";
import {
  __resetRefreshJobsForTests,
  isRefreshJobBusy,
  refreshAll,
  refreshSubscription,
  runScheduledRefreshAll,
} from "../src/refresh";
import { refreshScheduler } from "../src/schedule";
import { subDisplayTitle } from "../ui/views/subs.js";

const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Original Feed Title</title>
  <item>
    <title>Episode 1</title>
    <guid>ep-1</guid>
    <pubDate>Tue, 22 Dec 2026 10:00:00 GMT</pubDate>
    <enclosure url="https://cdn.example.com/ep1.mp3" type="audio/mpeg" length="1234" />
  </item>
</channel></rss>`;

function makeSub(id: string, overrides: Partial<Subscription> = {}): Subscription {
  return {
    id,
    url: `https://example.com/${id}.xml`,
    title: `Original ${id}`,
    author: "Author",
    description: null,
    coverUrl: null,
    createdAt: 1,
    updatedAt: 1,
    lastSuccessAt: 1,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: 1,
    truncated: false,
    ...defaultHistoryIndexFields(),
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    starredAt: null,
    episodes: [
      {
        title: "Existing Ep",
        guid: `${id}-existing`,
        guidSource: "rss",
        pubDate: "2026-12-01",
        pubDateMs: 1_700_000_000_000,
        durationSec: 300,
        coverUrl: null,
        enclosureUrl: `https://cdn.example.com/${id}/existing.mp3`,
        dedupKey: `${id}:existing`,
      },
    ],
    ...overrides,
  };
}

describe("autoRefreshPaused and customTitle", () => {
  beforeEach(() => {
    installMockSongloft();
    __resetRefreshJobsForTests();
  });

  it("toggles autoRefreshPaused per-channel and in batch without deleting episodes", async () => {
    await upsertSubscription(makeSub("s1"));
    await upsertSubscription(makeSub("s2"));

    const r1 = await setSubscriptionAutoRefreshPaused("s1", true);
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(publicSubscription(r1.subscription).autoRefreshPaused).toBe(true);
      expect(r1.subscription.episodes).toHaveLength(1);
    }

    const rBatch = await setSubscriptionsAutoRefreshPaused(["s1", "s2"], true);
    expect(rBatch).toEqual({ ok: true, updated: 1 });

    const s2 = await getSubscription("s2");
    expect(s2?.autoRefreshPaused).toBe(true);
    expect(s2?.episodes).toHaveLength(1);
  });

  it("skips paused channels in scheduled and manual refreshAll, counts skippedPaused, and allows manual single refresh", async () => {
    await upsertSubscription(makeSub("active1", { autoRefreshPaused: false }));
    await upsertSubscription(makeSub("paused1", { autoRefreshPaused: true }));

    const fetchedUrls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).endsWith(".xml")) fetchedUrls.push(String(url));
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => SAMPLE_RSS,
      } as unknown as Response;
    }) as unknown as typeof fetch;

    // Manual refresh-all skips paused1
    const manualRes = await refreshAll({ fetchImpl }, { mode: "manual" });
    expect(manualRes.ok).toBe(true);
    expect(manualRes.skippedPaused).toBe(1);
    expect(manualRes.mode).toBe("manual");
    expect(fetchedUrls).toEqual(["https://example.com/active1.xml"]);

    // Scheduled refresh-all also skips paused1
    fetchedUrls.length = 0;
    const schedRes = await refreshAll({ fetchImpl }, { mode: "scheduled" });
    expect(schedRes.ok).toBe(true);
    expect(schedRes.skippedPaused).toBe(1);
    expect(schedRes.mode).toBe("scheduled");
    expect(fetchedUrls).toEqual(["https://example.com/active1.xml"]);

    // Manual single-channel refresh still refreshes paused1
    fetchedUrls.length = 0;
    const oneRes = await refreshSubscription("paused1", { fetchImpl });
    expect(oneRes.ok).toBe(true);
    expect(fetchedUrls).toEqual(["https://example.com/paused1.xml"]);

    // Refresh preserves autoRefreshPaused flag
    const freshPaused = await getSubscription("paused1");
    expect(freshPaused?.autoRefreshPaused).toBe(true);
  });

  it("advances lastSuccessAt in runScheduledRefreshAll even when all channels are paused", async () => {
    await upsertSubscription(makeSub("onlyPaused", { autoRefreshPaused: true }));
    const noteSpy = vi.spyOn(refreshScheduler, "noteAttemptFinished").mockResolvedValue();
    await runScheduledRefreshAll();
    expect(noteSpy).toHaveBeenCalledWith(true);
    noteSpy.mockRestore();
  });

  it("sets and clears customTitle without mutating url, id, guid, or source title", async () => {
    await upsertSubscription(makeSub("c1"));

    const rSet = await updateSubscriptionCustomTitle("c1", "  我的播客别名  ");
    expect(rSet.ok).toBe(true);
    if (rSet.ok) {
      expect(rSet.subscription.id).toBe("c1");
      expect(rSet.subscription.url).toBe("https://example.com/c1.xml");
      expect(rSet.subscription.title).toBe("Original c1");
      expect(rSet.subscription.customTitle).toBe("我的播客别名");
      expect(rSet.subscription.episodes[0].guid).toBe("c1-existing");
      expect(publicSubscription(rSet.subscription).customTitle).toBe("我的播客别名");
      expect(subDisplayTitle(publicSubscription(rSet.subscription))).toBe("我的播客别名");
    }

    // Clearing customTitle restores original title
    const rClear = await updateSubscriptionCustomTitle("c1", "   ");
    expect(rClear.ok).toBe(true);
    if (rClear.ok) {
      expect(rClear.subscription.customTitle).toBeNull();
      expect(rClear.subscription.title).toBe("Original c1");
      expect(subDisplayTitle(publicSubscription(rClear.subscription))).toBe("Original c1");
    }
  });
});

describe("POST /api/refresh skippedPaused snapshot", () => {
  beforeEach(() => {
    installMockSongloft();
    __resetRefreshJobsForTests();
  });

  it("returns the actual job's paused count for the initial and joined requests", async () => {
    await upsertSubscription(makeSub("active"));
    await upsertSubscription(makeSub("paused", { autoRefreshPaused: true }));

    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    vi.stubGlobal("fetch", async () => {
      await hold;
      return new Response(SAMPLE_RSS, { status: 200, headers: { "Content-Type": "application/rss+xml" } });
    });
    const call = async () => {
      const res = await handleHTTP({
        method: "POST",
        path: "/api/refresh",
        headers: {},
        body: {} as unknown as HTTPRequest["body"],
        query: "",
      });
      const body = typeof res.body === "string" ? res.body : new TextDecoder().decode(res.body);
      return JSON.parse(body || "{}");
    };
    try {
      const first = await call();
      expect(first).toMatchObject({ ok: true, started: true, joined: false, skippedPaused: 1 });

      await setSubscriptionAutoRefreshPaused("paused", false);
      const joined = await call();
      expect(joined).toMatchObject({ ok: true, started: true, joined: true, skippedPaused: 1 });
    } finally {
      release();
      for (let i = 0; i < 80 && (isRefreshJobBusy() || refreshScheduler.isBusy()); i += 1) {
        await new Promise((r) => setTimeout(r, 10));
      }
      vi.unstubAllGlobals();
    }
  });
});
