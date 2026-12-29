import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  __resetStorageLocksForTests,
  defaultHistoryIndexFields,
  ensureSubscriptionsSplit,
  getSubscription,
  loadSubscriptions,
  loadSubscriptionsWithEpisodes,
  removeSubscription,
  replaceSubscription,
  saveSubscriptions,
  setSubscriptionStar,
  upsertSubscription,
  type EpisodeSummary,
  type Subscription,
} from "../src/store";
import {
  SUBS_KEY,
  SUBS_LAYOUT_KEY,
  SUBS_PRE_SPLIT_KEY,
  subEpisodesKey,
} from "../src/subscriptionSplit";
import { handleHTTP } from "../src/router";
import { refreshSubscription, updateSubscriptionSkip } from "../src/refresh";
import type { HTTPRequest } from "@songloft/plugin-sdk";

type Bag = Record<string, unknown>;

function installStorage(bag: Bag = {}) {
  __resetStorageLocksForTests();
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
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
      async create() {
        return [];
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

function ep(guid: string, title: string): EpisodeSummary {
  return {
    title,
    guid,
    guidSource: "rss",
    enclosureUrl: `https://cdn.example/${guid}.mp3`,
    pubDate: "2024-01-01",
    pubDateMs: Date.parse("2024-01-01T00:00:00Z"),
    durationSec: 60,
    coverUrl: null,
    description: `note-${guid}`,
    dedupKey: `dk-${guid}`,
    // songId omitted until prepared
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
    url: `https://example.com/${id}.xml`,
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

async function readJson(res: { body?: string | Uint8Array | null }) {
  const body = typeof res.body === "string" ? res.body : "";
  return JSON.parse(body || "{}");
}

describe("subscription storage split", () => {
  let bag: Bag;

  beforeEach(() => {
    bag = installStorage();
  });

  afterEach(() => {
    __resetStorageLocksForTests();
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("migrates embedded episodes into per-channel keys and keeps pre_split", async () => {
    const a = sub("a", [ep("g1", "One"), ep("g2", "Two")], { starredAt: 42, group: "晨间" });
    const b = sub("b", [ep("g3", "Three")]);
    bag[SUBS_KEY] = [a, b];

    await ensureSubscriptionsSplit();

    expect(bag[SUBS_LAYOUT_KEY]).toMatchObject({ version: 2, state: "ready" });
    expect(Array.isArray(bag[SUBS_PRE_SPLIT_KEY])).toBe(true);
    expect((bag[SUBS_PRE_SPLIT_KEY] as unknown[]).length).toBe(2);
    expect(bag[subEpisodesKey("a")]).toHaveLength(2);
    expect(bag[subEpisodesKey("b")]).toHaveLength(1);

    const metas = bag[SUBS_KEY] as Array<{ id: string; episodes?: unknown; episodeCount: number; starredAt: number; group: string }>;
    expect(metas.map((m) => m.id)).toEqual(["a", "b"]);
    expect(metas.every((m) => !m.episodes || (Array.isArray(m.episodes) && m.episodes.length === 0))).toBe(true);
    expect(metas.find((m) => m.id === "a")).toMatchObject({
      episodeCount: 2,
      starredAt: 42,
      group: "晨间",
    });

    const list = await loadSubscriptions();
    expect(list.map((s) => s.id)).toEqual(["a", "b"]);
    expect(list.every((s) => s.episodes.length === 0)).toBe(true);
    expect(list.find((s) => s.id === "a")?.episodeCount).toBe(2);

    const full = await getSubscription("a");
    expect(full?.episodes.map((e) => e.guid)).toEqual(["g1", "g2"]);
  });

  it("does not mark ready when subscriptions JSON is malformed", async () => {
    bag[SUBS_KEY] = '[{"id":"broken"';
    await expect(ensureSubscriptionsSplit()).rejects.toThrow();
    expect(bag[SUBS_LAYOUT_KEY]).toMatchObject({ version: 2, state: "migrating" });
    expect(bag[SUBS_KEY]).toBe('[{"id":"broken"');
  });

  it("restores from pre_split when metas were stripped before ready", async () => {
    const full = [sub("a", [ep("g1", "One"), ep("g2", "Two")])];
    bag[SUBS_PRE_SPLIT_KEY] = full;
    bag[SUBS_KEY] = [{ ...full[0], episodes: [], episodeCount: 2 }];
    bag[SUBS_LAYOUT_KEY] = { version: 2, state: "migrating" };

    await ensureSubscriptionsSplit();

    expect(bag[SUBS_LAYOUT_KEY]).toMatchObject({ state: "ready" });
    expect(bag[subEpisodesKey("a")]).toHaveLength(2);
    expect((await getSubscription("a"))?.episodes).toHaveLength(2);
    expect(bag[SUBS_PRE_SPLIT_KEY]).toBeTruthy();
  });

  it("getSubscription does not require loading sibling channel episodes", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "One")]),
      sub("b", Array.from({ length: 5 }, (_, i) => ep("b" + i, "B" + i))),
    ]);

    const reads: string[] = [];
    const storage = (globalThis as unknown as { songloft: { storage: { get: (k: string) => Promise<unknown> } } })
      .songloft.storage;
    const origGet = storage.get.bind(storage);
    storage.get = async (key: string) => {
      reads.push(key);
      return origGet(key);
    };

    const got = await getSubscription("a");
    expect(got?.episodes).toHaveLength(1);
    expect(reads).toContain(SUBS_KEY);
    expect(reads).toContain(subEpisodesKey("a"));
    expect(reads).not.toContain(subEpisodesKey("b"));
  });

  it("preserves star/group/skip across refresh-style upsert", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "One")], {
        starredAt: 99,
        group: "夜听",
        skipIntroSec: 15,
        skipOutroSec: 5,
      }),
    ]);

    await upsertSubscription(
      sub("a", [ep("g1", "One"), ep("g2", "Two")], {
        starredAt: null,
        group: null,
        skipIntroSec: 0,
        skipOutroSec: 0,
        title: "Renamed",
      })
    );

    const got = await getSubscription("a");
    expect(got).toMatchObject({
      title: "Renamed",
      starredAt: 99,
      group: "夜听",
      skipIntroSec: 15,
      skipOutroSec: 5,
    });
    expect(got?.episodes).toHaveLength(2);

    await setSubscriptionStar("a", false);
    await upsertSubscription(sub("a", [ep("g1", "One")], { starredAt: 123 }), {
      preserveUserFields: true,
    });
    expect((await getSubscription("a"))?.starredAt).toBeNull();
  });

  it("replaceSubscription deletes the old episode key", async () => {
    await saveSubscriptions([sub("old", [ep("g1", "One")])]);
    await replaceSubscription(
      "old",
      sub("new", [], { url: "https://example.com/new.xml", retainMerged: false })
    );
    expect(bag[subEpisodesKey("old")]).toBeUndefined();
    expect(bag[subEpisodesKey("new")]).toEqual([]);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["new"]);
  });

  it("replaceSubscription keeps the old episode key when writing metadata fails", async () => {
    await saveSubscriptions([sub("old", [ep("g1", "One")])]);
    const storage = (globalThis as unknown as { songloft: { storage: { set(key: string, value: unknown): Promise<void> } } })
      .songloft.storage;
    const realSet = storage.set.bind(storage);
    storage.set = async (key: string, value: unknown) => {
      if (key === SUBS_KEY) throw new Error("meta write failed");
      await realSet(key, value);
    };
    await expect(
      replaceSubscription(
        "old",
        sub("new", [ep("g1", "One")], { url: "https://example.com/new.xml", retainMerged: false })
      )
    ).rejects.toThrow(/meta write failed/);
    storage.set = realSet;
    expect(bag[subEpisodesKey("old")]).toHaveLength(1);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["old"]);
  });

  it("removeSubscription deletes the episode key after meta update", async () => {
    await saveSubscriptions([sub("a", [ep("g1", "One")]), sub("b", [ep("g2", "Two")])]);
    await removeSubscription("a");
    expect(bag[subEpisodesKey("a")]).toBeUndefined();
    expect(bag[subEpisodesKey("b")]).toHaveLength(1);
  });

  it("episodes route pages with limit without returning the whole channel", async () => {
    const episodes = Array.from({ length: 45 }, (_, i) => ep("e" + i, "T" + i));
    await saveSubscriptions([sub("a", episodes)]);

    const req = {
      method: "GET",
      path: "/api/subscriptions/a/episodes",
      query: "limit=20&offset=0",
      headers: {},
      body: null,
    } as unknown as HTTPRequest;
    const res = await handleHTTP(req);
    const body = await readJson(res as { body?: string });
    expect(body.ok).toBe(true);
    expect(body.episodes).toHaveLength(20);
    expect(body.total).toBe(45);
    expect(body.hasMore).toBe(true);
    expect(body.nextOffset).toBe(20);
    expect(body.episodes[0].showNote).toBe("note-e0");

    const req2 = {
      method: "GET",
      path: "/api/subscriptions/a/episodes",
      query: "limit=20&offset=20",
      headers: {},
      body: null,
    } as unknown as HTTPRequest;
    const res2 = await handleHTTP(req2);
    const body2 = await readJson(res2 as { body?: string });
    expect(body2.episodes).toHaveLength(20);
    expect(body2.episodes[0].guid).toBe("e20");
  });

  it("loadSubscriptionsWithEpisodes still returns every channel for full-scan paths", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "One")]),
      sub("b", [ep("g2", "Two"), ep("g3", "Three")]),
    ]);
    const all = await loadSubscriptionsWithEpisodes();
    expect(all.find((s) => s.id === "a")?.episodes).toHaveLength(1);
    expect(all.find((s) => s.id === "b")?.episodes).toHaveLength(2);
  });

  it("refresh write keeps a songId saved after the refresh snapshot", async () => {
    const snapshot = [ep("g1", "One")];
    await saveSubscriptions([sub("a", snapshot)]);
    await upsertSubscription(sub("a", [{ ...snapshot[0], songId: 77 }]), {
      songIdPatch: { guid: "g1", dedupKey: "dk-g1", songId: 77 },
    });
    await upsertSubscription(
      sub("a", [ep("g1", "One"), ep("g2", "Two")], { title: "Renamed" }),
      { episodeSnapshot: snapshot }
    );
    const got = await getSubscription("a");
    expect(got?.title).toBe("Renamed");
    expect(got?.episodes.find((e) => e.guid === "g1")?.songId).toBe(77);
    expect(got?.episodes.map((e) => e.guid).sort()).toEqual(["g1", "g2"]);
  });

  it("skip update keeps a star changed from an earlier snapshot", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "One")], { starredAt: null, skipIntroSec: 0 }),
    ]);
    await setSubscriptionStar("a", true);
    const stale = await getSubscription("a");
    await upsertSubscription(
      { ...stale!, starredAt: null, skipIntroSec: 12, episodes: [] },
      {
        preserveUserFields: false,
        preserveStar: true,
        preserveGroup: true,
        keepStoredEpisodes: true,
      }
    );
    const got = await getSubscription("a");
    expect(got?.starredAt).toBeTruthy();
    expect(got?.skipIntroSec).toBe(12);
    expect(got?.episodes).toHaveLength(1);
  });

  it("skip settings API keeps the star and the stored episodes", async () => {
    await saveSubscriptions([
      sub("a", [ep("g1", "One")], { starredAt: 55, group: "晨间" }),
    ]);
    const result = await updateSubscriptionSkip("a", { skipIntroSec: 8 });
    expect(result.ok).toBe(true);
    const got = await getSubscription("a");
    expect(got?.starredAt).toBe(55);
    expect(got?.group).toBe("晨间");
    expect(got?.skipIntroSec).toBe(8);
    expect(got?.episodes).toHaveLength(1);
  });
});
