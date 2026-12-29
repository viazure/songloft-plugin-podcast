import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetListeningSessionsForTests,
  advanceListenedSeconds,
  aggregateListeningStats,
  appendListeningEvent,
  buildListeningLogExport,
  FREQUENT_WINDOW_MS,
  getActiveListeningSession,
  LISTENING_CSV_BOM,
  LISTENING_CSV_HEADER,
  csvEscape,
  listeningLogToCsv,
  listeningSessionKey,
  loadListeningLog,
  recordListeningFinish,
  recordListeningLeave,
  recordListeningProgress,
  recordListeningStart,
  type ListeningEvent,
} from "../src/listeningLog";
import { loadHistory, recordHistory, saveFavorites, saveSubscriptions, MAX_HISTORY, type Subscription } from "../src/store";
import { handleHTTP } from "../src/router";
import type { HTTPRequest } from "@songloft/plugin-sdk";

type Bag = Record<string, unknown>;

function installStorage() {
  const bag: Bag = {};
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return bag[key];
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
    },
  };
  return bag;
}

function episode(n: number) {
  return {
    feedUrl: `https://example.com/feed${n}.xml`,
    guid: `guid-${n}`,
    feedTitle: `Show ${n}`,
    episodeTitle: `Episode ${n}`,
    durationSec: 600,
  };
}

/** Cumulative listenedSec mirrored into the separate session store. */
function savedListenedSec(bag: Bag, ep: ReturnType<typeof episode>): number | undefined {
  const map = bag["listening_sessions"] as
    | Record<string, { listenedSec?: number }>
    | undefined;
  const row = map && map[listeningSessionKey(ep.feedUrl, ep.guid)];
  return row ? row.listenedSec : undefined;
}

function day(year: number, month: number, date: number, hours = 12): number {
  return new Date(year, month - 1, date, hours, 0, 0, 0).getTime();
}

function getReq(path: string, query = ""): HTTPRequest {
  return {
    method: "GET",
    path,
    headers: {},
    body: undefined,
    query,
  };
}

function postReq(path: string, body: unknown): HTTPRequest {
  return {
    method: "POST",
    path,
    headers: {},
    body: JSON.stringify(body),
    query: "",
  };
}

function subscriptionRow(id: string, url: string): Subscription {
  return {
    id,
    url,
    title: id,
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
    historyIndexed: false,
    historyIndexStatus: "idle" as const,
    historyIndexError: null,
    historyIndexAt: null,
    feedEpisodeCount: 0,
    historyIndexCapped: false,
    historyEarliestDedupKey: null,
    historyEarliestConfirmed: false,
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    starredAt: null,
    episodes: [],
  };
}

function parseResponse(res: { body?: string | Uint8Array; statusCode?: number }) {
  const raw = res.body;
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return { status: res.statusCode, json: JSON.parse(text || "{}") };
}

describe("append-only listening log", () => {
  beforeEach(() => {
    installStorage();
    __resetListeningSessionsForTests();
  });

  it("keeps every row past 200 and never touches deduped play_history", async () => {
    const bag = installStorage();
    __resetListeningSessionsForTests();

    await recordHistory({
      feedUrl: "https://example.com/history.xml",
      guid: "h1",
      title: "History",
      playedAt: 1,
    });
    const historyBefore = JSON.stringify(bag["play_history"]);

    for (let i = 0; i < 260; i++) {
      await appendListeningEvent({
        feedUrl: `https://example.com/log${i}.xml`,
        guid: `log-${i}`,
        event: "start",
        ts: 1000 + i,
        feedTitle: `Log ${i}`,
      });
    }

    const log = await loadListeningLog();
    expect(log).toHaveLength(260);
    expect(log[0].guid).toBe("log-0");
    expect(log[log.length - 1].guid).toBe("log-259");

    // play_history keeps its own dedupe + 200 cap semantics unchanged.
    expect(JSON.stringify(bag["play_history"])).toBe(historyBefore);
    expect(await loadHistory()).toHaveLength(1);
    expect(MAX_HISTORY).toBe(200);
  });

  it("records one start per session and treats pause→resume as the same session", async () => {
    const ep = episode(1);
    expect(await recordListeningStart(ep, 1000)).toMatchObject({ event: "start" });

    // Host emits another play for the same episode after a pause — no new start.
    expect(await recordListeningStart(ep, 5000)).toBeNull();
    expect(await recordListeningStart(ep, 9000)).toBeNull();

    const log = await loadListeningLog();
    expect(log.filter((e) => e.event === "start")).toHaveLength(1);
    expect(log).toHaveLength(1);
  });

  it("writes finish and leave rows with their session listenedSec", async () => {
    const a = episode(1);
    await recordListeningStart(a, 0);
    await recordListeningProgress({ ...a, positionSec: 10 }, 10_000);
    await recordListeningProgress({ ...a, positionSec: 20 }, 20_000);
    const finished = await recordListeningFinish({ ...a, positionSec: 30 }, 30_000);
    expect(finished).toMatchObject({
      event: "finish",
      positionSec: 30,
      durationSec: 600,
      listenedSec: 30,
    });

    const b = episode(2);
    await recordListeningStart(b, 100_000);
    await recordListeningProgress({ ...b, positionSec: 5 }, 105_000);
    const left = await recordListeningLeave({ ...b, positionSec: 5 }, 105_000);
    expect(left).toMatchObject({ event: "leave", positionSec: 5, listenedSec: 5 });

    const log = await loadListeningLog();
    expect(log.map((e) => e.event)).toEqual(["start", "finish", "start", "leave"]);
  });

  it("ignores a late progress flush after finish instead of opening a phantom start", async () => {
    const ep = episode(1);
    await recordListeningStart(ep, 0);
    await recordListeningProgress({ ...ep, positionSec: 30 }, 30_000);
    await recordListeningFinish({ ...ep, positionSec: 30 }, 30_000);
    await recordListeningProgress({ ...ep, positionSec: 31 }, 30_500);

    const log = await loadListeningLog();
    expect(log.map((e) => e.event)).toEqual(["start", "finish"]);
  });

  it("closes the previous session with leave when switching episodes", async () => {
    const a = episode(1);
    const b = episode(2);
    await recordListeningStart(a, 0);
    await recordListeningProgress({ ...a, positionSec: 12 }, 12_000);
    await recordListeningStart(b, 20_000);

    const log = await loadListeningLog();
    expect(log.map((e) => [e.guid, e.event, e.listenedSec])).toEqual([
      ["guid-1", "start", 0],
      ["guid-1", "leave", 12],
      ["guid-2", "start", 0],
    ]);
  });

  it("serialises concurrent session-path appends without losing rows", async () => {
    const eps = Array.from({ length: 24 }, (_, i) => episode(100 + i));
    // No in-memory session exists, so each finish uses the session fallback
    // append path. Without the storage lock most of these rows are clobbered.
    await Promise.all(
      eps.map((ep, i) => recordListeningFinish({ ...ep, positionSec: 1 }, 1000 + i))
    );

    const log = await loadListeningLog();
    expect(log).toHaveLength(eps.length);
    expect(log.filter((e) => e.event === "finish")).toHaveLength(eps.length);
    expect(new Set(log.map((e) => e.guid)).size).toBe(eps.length);
  });

  it("reuses an open persisted start after a reload instead of appending another", async () => {
    const ep = episode(1);
    await recordListeningStart(ep, 1000);
    // Simulate a plugin reload: in-memory sessions disappear, ledger survives.
    __resetListeningSessionsForTests();

    expect(await recordListeningStart(ep, 10_000)).toBeNull();
    await recordListeningProgress({ ...ep, positionSec: 30 }, 40_000);

    const log = await loadListeningLog();
    expect(log.map((e) => e.event)).toEqual(["start"]);
    // The recovered session keeps accumulating listened seconds.
    const finished = await recordListeningFinish({ ...ep, positionSec: 40 }, 50_000);
    expect(finished).toMatchObject({ event: "finish", listenedSec: 40 });
  });

  it("lets startIfMissing recover an open start after reload without a duplicate row", async () => {
    const ep = episode(2);
    await recordListeningStart(ep, 1000);
    __resetListeningSessionsForTests();

    await recordListeningProgress({ ...ep, positionSec: 12 }, 12_000);
    const log = await loadListeningLog();
    expect(log.filter((e) => e.event === "start")).toHaveLength(1);
  });

  it("adopts an open persisted start even when progress must not start a session", async () => {
    const ep = episode(4);
    await recordListeningStart(ep, 1000);
    __resetListeningSessionsForTests();

    await recordListeningProgress(
      { ...ep, positionSec: 20 },
      20_000,
      { startIfMissing: false }
    );

    expect(getActiveListeningSession(ep.feedUrl, ep.guid)).not.toBeNull();
    const log = await loadListeningLog();
    expect(log.filter((e) => e.event === "start")).toHaveLength(1);
  });

  it("records a new start after a reload when the latest row already ended", async () => {
    const ep = episode(3);
    await recordListeningStart(ep, 1000);
    await recordListeningFinish({ ...ep, positionSec: 60 }, 60_000);
    __resetListeningSessionsForTests();

    const restarted = await recordListeningStart(ep, 100_000);
    expect(restarted).toMatchObject({ event: "start" });

    const log = await loadListeningLog();
    expect(log.map((e) => e.event)).toEqual(["start", "finish", "start"]);
  });

  it("keeps pre-reload listenedSec when finishing directly after a reload", async () => {
    const bag = installStorage();
    __resetListeningSessionsForTests();
    const ep = episode(20);
    await recordListeningStart(ep, 0);
    await recordListeningProgress({ ...ep, positionSec: 10 }, 10_000);
    await recordListeningProgress({ ...ep, positionSec: 20 }, 20_000);
    expect(savedListenedSec(bag, ep)).toBe(20);

    // Reload: only the in-memory map is lost, both stores survive.
    __resetListeningSessionsForTests();
    const finished = await recordListeningFinish({ ...ep, positionSec: 20 }, 30_000);

    // Recovery restores the saved 20s; the reload gap is not estimated from the
    // position difference.
    expect(finished).toMatchObject({ event: "finish", listenedSec: 20 });
    expect(await loadListeningLog()).toHaveLength(2);
    expect(savedListenedSec(bag, ep)).toBeUndefined();
  });

  it("keeps pre-reload listenedSec when leaving directly after a reload", async () => {
    const bag = installStorage();
    __resetListeningSessionsForTests();
    const ep = episode(21);
    await recordListeningStart(ep, 0);
    await recordListeningProgress({ ...ep, positionSec: 12 }, 12_000);
    __resetListeningSessionsForTests();

    const left = await recordListeningLeave({ ...ep, positionSec: 12 }, 20_000);
    expect(left).toMatchObject({ event: "leave", listenedSec: 12 });
    expect((await loadListeningLog()).map((e) => e.event)).toEqual(["start", "leave"]);
    expect(savedListenedSec(bag, ep)).toBeUndefined();
  });

  it("keeps pre-reload listenedSec when progress arrives before finishing after a reload", async () => {
    const bag = installStorage();
    __resetListeningSessionsForTests();
    const ep = episode(22);
    await recordListeningStart(ep, 0);
    await recordListeningProgress({ ...ep, positionSec: 20 }, 20_000);
    __resetListeningSessionsForTests();

    // First post-reload sample re-baselines without counting the reload gap,
    // but the persisted 20s stays.
    await recordListeningProgress({ ...ep, positionSec: 30 }, 30_000);
    expect(savedListenedSec(bag, ep)).toBe(20);
    const finished = await recordListeningFinish({ ...ep, positionSec: 40 }, 40_000);

    expect(finished).toMatchObject({ event: "finish", listenedSec: 30 });
    expect(savedListenedSec(bag, ep)).toBeUndefined();
  });

  it("writes leave for the previous episode after a reload when starting another", async () => {
    const bag = installStorage();
    __resetListeningSessionsForTests();
    const a = episode(23);
    const b = episode(24);
    await recordListeningStart(a, 0);
    await recordListeningProgress({ ...a, positionSec: 18 }, 18_000);
    __resetListeningSessionsForTests();

    const started = await recordListeningStart(b, 30_000);
    expect(started).toMatchObject({ event: "start", guid: b.guid });

    const log = await loadListeningLog();
    expect(log.map((e) => [e.guid, e.event, e.listenedSec])).toEqual([
      [a.guid, "start", 0],
      [a.guid, "leave", 18],
      [b.guid, "start", 0],
    ]);
    expect(savedListenedSec(bag, a)).toBeUndefined();
  });

  it("counts only natural forward progress and filters drag / rewind jumps", async () => {
    expect(advanceListenedSeconds(0, 10, 10_000)).toBe(10);
    // 110s jump after only 2s wall time — treated as a drag, not listening.
    expect(advanceListenedSeconds(10, 120, 2_000)).toBe(0);
    // Genuine 40s of playback with 40s wall time is accepted even though > 30.
    expect(advanceListenedSeconds(10, 50, 40_000)).toBe(40);
    expect(advanceListenedSeconds(50, 20, 10_000)).toBe(0);

    const ep = episode(1);
    await recordListeningStart(ep, 0);
    await recordListeningProgress({ ...ep, positionSec: 10 }, 10_000);
    await recordListeningProgress({ ...ep, positionSec: 120 }, 12_000); // drag
    await recordListeningProgress({ ...ep, positionSec: 130 }, 22_000); // natural +10
    await recordListeningProgress({ ...ep, positionSec: 50 }, 32_000); // rewind
    await recordListeningProgress({ ...ep, positionSec: 60 }, 42_000); // natural +10
    const finished = await recordListeningFinish({ ...ep, positionSec: 60 }, 42_000);
    expect(finished?.listenedSec).toBe(30);
  });

  it("does not invent listenedSec for a speaker finish without progress", async () => {
    const ep = { ...episode(1), source: "miot" };
    await recordListeningStart(ep, 0);
    const finished = await recordListeningFinish(
      { ...ep, positionSec: 600, source: "miot" },
      1_000
    );
    expect(finished).toMatchObject({
      event: "finish",
      source: "miot",
      listenedSec: 0,
    });
  });
});

describe("listening stats", () => {
  beforeEach(() => {
    installStorage();
    __resetListeningSessionsForTests();
  });

  it("aggregates totals, days and channels from the log only", async () => {
    const oldDay = day(2026, 12, 17);
    const newDay = day(2026, 12, 18);
    const rows: Array<Partial<ListeningEvent>> = [
      {
        ts: oldDay,
        event: "start",
        feedUrl: "https://a.example/feed.xml",
        feedTitle: "A",
        guid: "a1",
      },
      {
        ts: oldDay + 1,
        event: "finish",
        feedUrl: "https://a.example/feed.xml",
        feedTitle: "A",
        guid: "a1",
        listenedSec: 100,
      },
      {
        ts: newDay,
        event: "start",
        feedUrl: "https://a.example/feed.xml",
        feedTitle: "A",
        guid: "a2",
      },
      {
        ts: newDay + 1,
        event: "leave",
        feedUrl: "https://a.example/feed.xml",
        feedTitle: "A",
        guid: "a2",
        listenedSec: 50,
      },
      {
        ts: newDay + 2,
        event: "start",
        feedUrl: "https://b.example/feed.xml",
        feedTitle: "B",
        guid: "b1",
      },
      {
        ts: newDay + 3,
        event: "finish",
        feedUrl: "https://b.example/feed.xml",
        feedTitle: "B",
        guid: "b1",
        listenedSec: 200,
      },
    ];
    for (const row of rows) {
      await appendListeningEvent({ ...episode(9), ...row } as never);
    }

    const stats = aggregateListeningStats(await loadListeningLog());
    expect(stats.totalListenedSec).toBe(350);
    expect(stats.startCount).toBe(3);
    expect(stats.finishCount).toBe(2);
    expect(stats.byDay.map((d) => [d.date, d.listenedSec, d.startCount, d.finishCount])).toEqual([
      ["2026-12-18", 250, 2, 1],
      ["2026-12-17", 100, 1, 1],
    ]);
    expect(stats.byChannel).toEqual([
      {
        feedUrl: "https://b.example/feed.xml",
        feedTitle: "B",
        listenedSec: 200,
        startCount: 1,
        finishCount: 1,
      },
      {
        feedUrl: "https://a.example/feed.xml",
        feedTitle: "A",
        listenedSec: 150,
        startCount: 2,
        finishCount: 1,
      },
    ]);
  });

  it("marks a channel frequent only with >= 3 starts in the last 30 days", async () => {
    const now = day(2026, 12, 19);
    const recent = now - 3 * 86400 * 1000;
    const tooOld = now - FREQUENT_WINDOW_MS - 86400 * 1000;

    // 3 recent starts → frequent. http/https and www variants normalise together.
    for (const [i, url] of [
      "http://example.com/feed.xml",
      "https://example.com/feed.xml",
      "https://www.example.com/feed.xml",
    ].entries()) {
      await appendListeningEvent({
        feedUrl: url,
        guid: `a-${i}`,
        event: "start",
        ts: recent + i,
      });
    }
    // Only 2 starts → not frequent.
    for (let i = 0; i < 2; i++) {
      await appendListeningEvent({
        feedUrl: "https://two.example/feed.xml",
        guid: `t-${i}`,
        event: "start",
        ts: recent + i,
      });
    }
    // 3 starts, but older than 30 days → not frequent.
    for (let i = 0; i < 3; i++) {
      await appendListeningEvent({
        feedUrl: "https://old.example/feed.xml",
        guid: `o-${i}`,
        event: "start",
        ts: tooOld + i,
      });
    }

    const stats = aggregateListeningStats(await loadListeningLog(), now);
    expect(stats.frequentFeedUrls).toEqual(["https://example.com/feed.xml"]);
  });
});

describe("listening log export", () => {
  beforeEach(() => {
    installStorage();
    __resetListeningSessionsForTests();
  });

  it("returns JSON items and an ISO exportedAt", async () => {
    await appendListeningEvent({
      feedUrl: "https://a.example/feed.xml",
      guid: "g1",
      event: "start",
      ts: 123,
    });
    const now = day(2026, 12, 19);
    const exported = buildListeningLogExport(await loadListeningLog(), "json", now);
    expect(exported).toMatchObject({ ok: true, count: 1 });
    expect(exported.exportedAt).toBe(new Date(now).toISOString());
    if ("items" in exported) {
      expect(exported.items).toHaveLength(1);
      expect(exported.items[0].guid).toBe("g1");
    }
  });

  it("handles an empty log without throwing", async () => {
    const json = buildListeningLogExport([], "json");
    expect(json).toMatchObject({ ok: true, count: 0, items: [] });

    const csv = buildListeningLogExport([], "csv");
    expect(csv).toMatchObject({ ok: true, count: 0 });
    if ("content" in csv) {
      expect(csv.content).toBe(`${LISTENING_CSV_BOM}${LISTENING_CSV_HEADER.join(",")}`);
      expect(csv.mimeType).toBe("text/csv;charset=utf-8");
      expect(csv.filename).toMatch(/\.csv$/);
    }
    expect(listeningLogToCsv([])).toBe(`${LISTENING_CSV_BOM}${LISTENING_CSV_HEADER.join(",")}`);
  });

  it("starts with a UTF-8 BOM and neutralises spreadsheet formulas in text cells", async () => {
    await appendListeningEvent({
      feedUrl: "https://a.example/feed.xml",
      guid: "g1",
      event: "start",
      ts: 1000,
      feedTitle: "=SUM(1,2)",
      episodeTitle: "+cmd",
      source: "@src",
    });

    const csv = listeningLogToCsv(await loadListeningLog());
    expect(csv.startsWith(LISTENING_CSV_BOM)).toBe(true);
    const [header, row] = csv.slice(1).split("\r\n");
    expect(header).toBe(LISTENING_CSV_HEADER.join(","));
    // Text that looks like a formula is prefixed with a single quote (and then
    // quoted normally because of the comma).
    expect(row).toContain('"' + "'=SUM(1,2)" + '"');
    expect(row).toContain("'+cmd");
    expect(row).toContain("'@src");
    // Actual numeric cells stay numbers; negative values are not mistaken for
    // formulas.
    expect(csvEscape(-42, false)).toBe("-42");
    expect(csvEscape("-42", false)).toBe("-42");
    expect(csvEscape("-42", true)).toBe("'-42");
  });

  it("escapes commas, quotes, CR and LF in CSV cells", async () => {
    await appendListeningEvent({
      feedUrl: "https://a.example/feed.xml",
      guid: "g1",
      event: "finish",
      ts: 1000,
      feedTitle: 'A, "B"\nC',
      episodeTitle: 'Ep, "Q"\r\nnext',
      positionSec: 10,
      durationSec: 20,
      listenedSec: 5,
      source: "miot",
    });
    const csv = listeningLogToCsv(await loadListeningLog());
    expect(csv).toContain('"A, ""B""\nC"');
    expect(csv).toContain('"Ep, ""Q""\r\nnext"');
    // Header is intact and there is exactly one data row.
    expect(csv.split("\r\n")[0]).toBe(`${LISTENING_CSV_BOM}${LISTENING_CSV_HEADER.join(",")}`);
    expect(csv).toContain(",miot");
  });
});

describe("listening / favorites export routes", () => {
  beforeEach(() => {
    installStorage();
    __resetListeningSessionsForTests();
  });

  it("exports all favorites regardless of list filters", async () => {
    await saveFavorites([
      {
        feedUrl: "https://a.example/feed.xml",
        guid: "g1",
        title: "One",
        showTitle: "Show",
        coverUrl: null,
        dedupKey: "d1",
        subscriptionId: "s1",
        durationSec: 100,
        favoritedAt: 1,
      },
      {
        feedUrl: "https://b.example/feed.xml",
        guid: "g2",
        title: "Two",
        showTitle: "Show",
        coverUrl: null,
        dedupKey: "d2",
        subscriptionId: "s2",
        durationSec: 200,
        favoritedAt: 2,
      },
    ]);
    const { json } = parseResponse(await handleHTTP(getReq("/api/favorites/export")));
    expect(json).toMatchObject({ ok: true, count: 2 });
    expect(json.items.map((f: { guid: string }) => f.guid).sort()).toEqual(["g1", "g2"]);
    expect(typeof json.exportedAt).toBe("string");
  });

  it("exports the listening log as JSON or CSV", async () => {
    await appendListeningEvent({
      feedUrl: "https://a.example/feed.xml",
      guid: "g1",
      event: "leave",
      ts: 1000,
      feedTitle: "A, B",
      listenedSec: 12,
      source: "miot",
    });

    const asJson = parseResponse(
      await handleHTTP(getReq("/api/listening-log/export"))
    ).json;
    expect(asJson).toMatchObject({ ok: true, count: 1 });
    expect(asJson.items[0].listenedSec).toBe(12);

    const asCsv = parseResponse(
      await handleHTTP(getReq("/api/listening-log/export", "format=csv"))
    ).json;
    expect(asCsv).toMatchObject({
      ok: true,
      count: 1,
      mimeType: "text/csv;charset=utf-8",
    });
    expect(asCsv.content).toContain('"A, B"');
    expect(asCsv.content.split("\r\n")[0]).toBe(`${LISTENING_CSV_BOM}${LISTENING_CSV_HEADER.join(",")}`);
  });

  it("returns stats and marks frequent channels on /api/subscriptions", async () => {
    const now = Date.now();
    const url = "https://a.example/feed.xml";
    for (let i = 0; i < 3; i++) {
      await appendListeningEvent({
        feedUrl: url,
        guid: `g${i}`,
        event: "start",
        ts: now - i * 1000,
      });
    }
    await saveSubscriptions([
      {
        id: "s1",
        url,
        title: "A",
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
        historyIndexed: false,
        historyIndexStatus: "idle" as const,
        historyIndexError: null,
        historyIndexAt: null,
        feedEpisodeCount: 0,
        historyIndexCapped: false,
        historyEarliestDedupKey: null,
        historyEarliestConfirmed: false,
        skipIntroSec: 0,
        skipOutroSec: 0,
        group: null,
        starredAt: null,
        episodes: [],
      },
    ]);

    const stats = parseResponse(await handleHTTP(getReq("/api/listening-stats"))).json;
    expect(stats).toMatchObject({ ok: true, startCount: 3 });
    expect(stats.frequentFeedUrls).toEqual([url]);

    const subs = parseResponse(await handleHTTP(getReq("/api/subscriptions"))).json;
    expect(subs.frequentFeedUrls).toEqual([url]);
    expect(subs.subscriptions[0].frequent).toBe(true);
  });

  it("returns frequent flags on POST /api/subscriptions/reorder", async () => {
    const now = Date.now();
    const frequentUrl = "https://a.example/feed.xml";
    const otherUrl = "https://b.example/feed.xml";
    for (let i = 0; i < 3; i++) {
      await appendListeningEvent({
        feedUrl: frequentUrl,
        guid: `r${i}`,
        event: "start",
        ts: now - i * 1000,
      });
    }
    await saveSubscriptions([
      subscriptionRow("s2", otherUrl),
      subscriptionRow("s1", frequentUrl),
    ]);

    const res = parseResponse(
      await handleHTTP(postReq("/api/subscriptions/reorder", { ids: ["s1", "s2"] }))
    );
    expect(res.json.ok).toBe(true);
    expect(res.json.subscriptions.map((s: { id: string }) => s.id)).toEqual(["s1", "s2"]);
    expect(
      res.json.subscriptions.find((s: { url: string }) => s.url === frequentUrl).frequent
    ).toBe(true);
    expect(
      res.json.subscriptions.find((s: { url: string }) => s.url === otherUrl).frequent
    ).toBe(false);
  });

  it("returns recent 30-day start counts on GET /api/subscriptions and reorder", async () => {
    const now = Date.now();
    const a = "https://a.example/feed.xml";
    const b = "https://b.example/feed.xml";
    const c = "https://c.example/feed.xml";
    // A: 2 recent starts (below the「常听」threshold, still counted) + 3 old starts.
    for (let i = 0; i < 2; i++) {
      await appendListeningEvent({ feedUrl: a, guid: "a" + i, event: "start", ts: now - i * 1000 });
    }
    for (let i = 0; i < 3; i++) {
      await appendListeningEvent({
        feedUrl: a,
        guid: "old" + i,
        event: "start",
        ts: now - FREQUENT_WINDOW_MS - (i + 1) * 86400 * 1000,
      });
    }
    // B: 4 starts, recorded with http/www variants that normalise to the same feed.
    const variants = [
      "http://b.example/feed.xml",
      "https://www.b.example/feed.xml",
      b,
      "https://b.example/feed.xml/",
    ];
    for (const [i, url] of variants.entries()) {
      await appendListeningEvent({ feedUrl: url, guid: "b" + i, event: "start", ts: now - i * 1000 });
    }
    // Finish / leave events are not starts.
    await appendListeningEvent({ feedUrl: b, guid: "bf", event: "finish", ts: now, listenedSec: 30 });
    await appendListeningEvent({ feedUrl: b, guid: "bl", event: "leave", ts: now, listenedSec: 30 });

    await saveSubscriptions([
      subscriptionRow("s1", a),
      subscriptionRow("s2", b),
      subscriptionRow("s3", c),
    ]);

    const counts = (json: { subscriptions: { id: string; recentStartCount: number }[] }) =>
      Object.fromEntries(json.subscriptions.map((s) => [s.id, s.recentStartCount]));

    const subs = parseResponse(await handleHTTP(getReq("/api/subscriptions"))).json;
    expect(counts(subs)).toEqual({ s1: 2, s2: 4, s3: 0 });
    // The「常听」flag itself is unchanged: 2 starts is not frequent, 4 is.
    expect(subs.subscriptions.map((s: { frequent: boolean }) => s.frequent)).toEqual([
      false,
      true,
      false,
    ]);

    const reordered = parseResponse(
      await handleHTTP(postReq("/api/subscriptions/reorder", { ids: ["s3", "s2", "s1"] }))
    ).json;
    expect(reordered.subscriptions.map((s: { id: string }) => s.id)).toEqual(["s3", "s2", "s1"]);
    expect(counts(reordered)).toEqual({ s3: 0, s2: 4, s1: 2 });
  });
});
