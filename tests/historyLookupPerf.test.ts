import { beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  __resetStorageLocksForTests,
  defaultHistoryIndexFields,
  findChannelMetaByFeed,
  findEpisodeMeta,
  findEpisodeMetaByFeed,
  loadHistory,
  recordHistory,
  saveSubscriptions,
  toggleFavorite,
  type EpisodeSummary,
  type Subscription,
} from "../src/store";
import { subEpisodesKey } from "../src/subscriptionSplit";
import { handleHTTP } from "../src/router";
import type { HTTPRequest } from "@songloft/plugin-sdk";

type Bag = Record<string, unknown>;

let gets: string[] = [];

function installStorage(bag: Bag = {}) {
  __resetStorageLocksForTests();
  gets = [];
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
        gets.push(key);
        return Object.prototype.hasOwnProperty.call(bag, key) ? bag[key] : null;
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
      async delete(key: string) {
        delete bag[key];
      },
      async keys() {
        return Object.keys(bag);
      },
    },
    log: { info() {}, warn() {}, error() {} },
    songs: {
      async getById() {
        return null;
      },
    },
    playlists: {
      async list() {
        return [];
      },
    },
  };
  return bag;
}

function episodeGets(): string[] {
  return gets.filter((k) => k.startsWith("sub_episodes_"));
}

function ep(guid: string, title: string, extra: Partial<EpisodeSummary> = {}): EpisodeSummary {
  return {
    title,
    guid,
    guidSource: "rss",
    enclosureUrl: "https://cdn.example/" + guid + ".mp3",
    pubDate: "2024-01-01",
    pubDateMs: Date.parse("2024-01-01T00:00:00Z"),
    durationSec: 120,
    coverUrl: "https://cdn.example/" + guid + ".jpg",
    description: null,
    dedupKey: "dk-" + guid,
    ...extra,
  };
}

function sub(
  id: string,
  episodes: EpisodeSummary[],
  patch: Partial<Subscription> = {}
): Subscription {
  const now = 1_700_000_000_000;
  return {
    id,
    url: "https://example.com/" + id + ".xml",
    title: id.toUpperCase(),
    author: null,
    description: null,
    coverUrl: null,
    createdAt: now,
    updatedAt: now,
    lastSuccessAt: now,
    rssEtag: null,
    rssLastModified: null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: episodes.length,
    truncated: false,
    ...defaultHistoryIndexFields(),
    feedEpisodeCount: episodes.length,
    skipIntroSec: 0,
    skipOutroSec: 0,
    group: null,
    starredAt: null,
    retainMerged: true,
    episodes,
    ...patch,
  };
}

function historyRow(patch: Record<string, unknown>) {
  return {
    feedUrl: "https://example.com/a.xml",
    guid: "g1",
    title: "Real title",
    showTitle: "A",
    coverUrl: "https://cdn.example/g1.jpg",
    durationSec: 120,
    subscriptionId: "a",
    dedupKey: "dk-g1",
    playedAt: 10,
    positionSec: 0,
    completed: false,
    ...patch,
  };
}

function req(method: string, pathName: string): HTTPRequest {
  return { method, path: pathName, query: {}, headers: {}, body: null } as unknown as HTTPRequest;
}

async function readJson(res: { body?: string | Uint8Array | null }) {
  const body = typeof res.body === "string" ? res.body : "";
  return JSON.parse(body || "{}");
}

describe("history lookup performance", () => {
  let bag: Bag;

  beforeEach(() => {
    bag = installStorage();
  });

  it("findEpisodeMeta skips other channels and keeps first matching episode", () => {
    const subs = [
      sub("other", [ep("g1", "Wrong")]),
      sub("a", [ep("g1", "First"), ep("g1", "Second")]),
    ];
    expect(findEpisodeMeta(subs, "http://www.example.com/a.xml/", "g1")).toMatchObject({
      title: "First",
      subscriptionId: "a",
    });
    expect(findEpisodeMeta(subs, "https://example.com/a.xml", " missing ")).toBeNull();
  });

  it("does not read episode keys when history matches no subscription", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "A1")]),
      sub("b", [ep("g2", "B1")]),
    ]);
    bag["play_history"] = [
      historyRow({
        feedUrl: "https://gone.example/feed.xml",
        guid: "old",
        title: "Untitled",
        coverUrl: null,
        durationSec: null,
        subscriptionId: "",
        dedupKey: "",
      }),
    ];
    gets = [];
    const loaded = await loadHistory();
    expect(loaded[0].title).toBe("Untitled");
    expect(episodeGets()).toEqual([]);
  });

  it("does not read episode keys when matched history is already complete", async () => {
    await saveSubscriptions([sub("a", [ep("g1", "A1")], { title: "频道甲", author: "作者" })]);
    bag["play_history"] = [historyRow({ showTitle: "作者", subscriptionId: "" })];
    gets = [];
    const loaded = await loadHistory();
    expect(loaded[0].showTitle).toBe("频道甲");
    expect(loaded[0].subscriptionId).toBe("a");
    expect(episodeGets()).toEqual([]);
  });

  it("reads only the channel that still misses episode fields", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "补全标题")]),
      sub("b", [ep("g2", "B1")]),
      sub("c", [ep("g3", "C1")]),
    ]);
    bag["play_history"] = [
      historyRow({ title: "Untitled", coverUrl: null, dedupKey: "", subscriptionId: "" }),
      historyRow({
        feedUrl: "https://example.com/b.xml",
        guid: "g2",
        title: "B kept",
        showTitle: "B",
        subscriptionId: "b",
        dedupKey: "dk-g2",
      }),
    ];
    gets = [];
    const loaded = await loadHistory();
    const filled = loaded.find((h) => h.guid === "g1");
    expect(filled?.title).toBe("补全标题");
    expect(filled?.dedupKey).toBe("dk-g1");
    expect(episodeGets()).toEqual([subEpisodesKey("a")]);
  });

  it("still fills placeholder title, cover, duration, subscriptionId and dedupKey", async () => {
    await saveSubscriptions([sub("a", [ep("g1", "真标题")], { title: "频道甲", author: "作者" })]);
    bag["play_history"] = [
      historyRow({
        title: "Untitled",
        showTitle: "作者",
        coverUrl: null,
        durationSec: null,
        subscriptionId: "",
        dedupKey: "",
      }),
    ];
    const loaded = await loadHistory();
    expect(loaded[0]).toMatchObject({
      title: "真标题",
      showTitle: "频道甲",
      coverUrl: "https://cdn.example/g1.jpg",
      durationSec: 120,
      subscriptionId: "a",
      dedupKey: "dk-g1",
    });
  });

  it("matches enclosure-derived guids through the channel index", async () => {
    const enclosure = "https://cdn.example/no-guid.mp3";
    await saveSubscriptions([
      sub("a", [ep("", "无 guid", { guid: null, enclosureUrl: enclosure, dedupKey: "dk-enc" })]),
    ]);
    bag["play_history"] = [
      historyRow({
        guid: enclosure,
        title: "Untitled",
        coverUrl: null,
        dedupKey: "",
        subscriptionId: "",
      }),
    ];
    const loaded = await loadHistory();
    expect(loaded[0].title).toBe("无 guid");
    expect(loaded[0].dedupKey).toBe("dk-enc");
  });

  it("drops the channel index after episodes are rewritten", async () => {
    await saveSubscriptions([sub("a", [ep("g1", "旧标题")])]);
    expect(await findEpisodeMetaByFeed("https://example.com/a.xml", "g1")).toMatchObject({
      title: "旧标题",
    });
    await saveSubscriptions([sub("a", [ep("g1", "新标题")])]);
    expect(await findEpisodeMetaByFeed("http://example.com/a.xml/", "g1")).toMatchObject({
      title: "新标题",
    });
  });

  it("findEpisodeMetaByFeed reads only the matched channel", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "A1")]),
      sub("b", [ep("g2", "B1")]),
    ]);
    __resetStorageLocksForTests();
    gets = [];
    const meta = await findEpisodeMetaByFeed("https://example.com/b.xml", "g2");
    expect(meta).toMatchObject({ title: "B1", subscriptionId: "b" });
    expect(episodeGets()).toEqual([subEpisodesKey("b")]);
  });

  it("findChannelMetaByFeed reads metadata only", async () => {
    await saveSubscriptions([sub("a", [ep("g1", "A1")], { title: "频道甲", author: "作者" })]);
    gets = [];
    const meta = await findChannelMetaByFeed("http://www.example.com/a.xml");
    expect(meta).toMatchObject({ showTitle: "频道甲", author: "作者", subscriptionId: "a" });
    expect(episodeGets()).toEqual([]);
    expect(await findChannelMetaByFeed("https://missing.example/x.xml")).toBeNull();
  });

  it("recordHistory fills a placeholder from the matched channel only", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "记录标题")]),
      sub("b", [ep("g2", "B1")]),
    ]);
    __resetStorageLocksForTests();
    gets = [];
    await recordHistory({
      feedUrl: "https://example.com/a.xml",
      guid: "g1",
      title: "Untitled",
    });
    const loaded = await loadHistory();
    expect(loaded[0].title).toBe("记录标题");
    expect(episodeGets().every((k) => k === subEpisodesKey("a"))).toBe(true);
    expect(episodeGets().length).toBeGreaterThan(0);
  });

  it("recordHistory heals author showTitle without reading episodes", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "某一集")], { title: "不在场", author: "重轻" }),
      sub("b", [ep("g2", "B1")]),
    ]);
    __resetStorageLocksForTests();
    gets = [];
    await recordHistory({
      feedUrl: "https://example.com/a.xml",
      guid: "g1",
      title: "某一集",
      showTitle: "重轻",
      coverUrl: "https://cdn.example/g1.jpg",
      durationSec: 120,
      dedupKey: "dk-g1",
    });
    expect(episodeGets()).toEqual([]);
    const stored = bag["play_history"] as Array<{ showTitle: string }>;
    expect(stored[0].showTitle).toBe("不在场");
  });

  it("empty favorites do not read episode keys", async () => {
    await saveSubscriptions([sub("a", [ep("g1", "A1")])]);
    gets = [];
    const res = await readJson(await handleHTTP(req("GET", "/api/favorites")));
    expect(res).toEqual({ ok: true, favorites: [] });
    expect(episodeGets()).toEqual([]);
  });

  it("favorites read only channels the favorites belong to", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "A1", { description: "note-a" })]),
      sub("b", [ep("g2", "B1")]),
      sub("c", [ep("g3", "C1")]),
    ]);
    await toggleFavorite({
      feedUrl: "https://example.com/a.xml",
      guid: "g1",
      title: "A1",
      subscriptionId: "a",
    });
    __resetStorageLocksForTests();
    gets = [];
    const res = await readJson(await handleHTTP(req("GET", "/api/favorites")));
    expect(res.ok).toBe(true);
    expect(res.favorites).toHaveLength(1);
    expect(res.favorites[0].showNote).toBe("note-a");
    expect(res.favorites[0].hasShowNote).toBe(true);
    expect(episodeGets()).toEqual([subEpisodesKey("a")]);
  });
});

describe("history tab loading", () => {
  const main = fs.readFileSync(path.join(process.cwd(), "ui/main.js"), "utf8");
  const history = fs.readFileSync(path.join(process.cwd(), "ui/views/history.js"), "utf8");

  it("does not request history during boot deferred loads", () => {
    const deferred = main.slice(main.indexOf("const deferredLoads"), main.indexOf("const loads"));
    expect(deferred).not.toMatch(/reloadHistory/);
    expect(deferred).toMatch(/reloadFavorites/);
    expect(deferred).toMatch(/reloadSubs/);
    const switchTab = main.slice(main.indexOf("function switchTab"), main.indexOf("function bindNav"));
    expect(switchTab).toMatch(/name === "history"\) loadHistoryView\(\)/);
  });

  it("refreshFromHost reloads history only on the history tab", () => {
    const fn = main.slice(main.indexOf("async function refreshFromHost"), main.indexOf("function startEntrySkeletons"));
    expect(fn).toMatch(/actions\.reloadQueue\(\)/);
    expect(fn).toMatch(/activeTab === "history"\) jobs\.push\(actions\.reloadHistory\(\)\)/);
    expect(fn).toMatch(/activeTab === "recent"\) jobs\.push\(actions\.reloadRecent\(\)\)/);
    expect(fn).toMatch(/activeTab === "favorites"\) jobs\.push\(actions\.reloadFavorites\(\)\)/);
    expect(fn).not.toMatch(/reloadHistory\(\),\s*\n\s*\]/);
  });

  it("keeps the first history visit from showing the empty state before reload", () => {
    const fn = history.slice(history.indexOf("export async function loadHistoryView"));
    expect(fn).toMatch(/bootPending/);
    expect(fn.indexOf("bootPending")).toBeLessThan(fn.indexOf("await reloadHistory()"));
    expect(history).toMatch(/bootPending === "1"/);
  });
});
