import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HTTPRequest } from "@songloft/plugin-sdk";
import { handleHTTP } from "../src/router";
import { BACKUP_FORMAT } from "../src/backup";
import {
  __resetStorageLocksForTests,
  defaultHistoryIndexFields,
  loadSubscriptions,
  saveSubscriptions,
  type EpisodeSummary,
  type Subscription,
} from "../src/store";
import { SUBS_KEY, SUBS_LAYOUT_KEY, SUBS_PRE_SPLIT_KEY, subEpisodesKey } from "../src/subscriptionSplit";
import { __resetListeningSessionsForTests } from "../src/listeningLog";

type Bag = Record<string, unknown>;

function installStorage(bag: Bag = {}) {
  __resetStorageLocksForTests();
  __resetListeningSessionsForTests();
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
  };
}

function sub(id: string, episodes: EpisodeSummary[], patch: Partial<Subscription> = {}): Subscription {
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

function req(method: string, pathName: string, body: Record<string, unknown> = {}): HTTPRequest {
  return {
    method,
    path: pathName,
    headers: {},
    body: body as unknown as HTTPRequest["body"],
    query: "",
  };
}

function parse(res: { body?: string | Uint8Array; statusCode?: number }) {
  const raw = res.body;
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return { status: res.statusCode, json: JSON.parse(text || "{}") };
}

async function seedFullState() {
  await saveSubscriptions([
    sub("alpha", [ep("g1", "One")]),
    sub("beta", [ep("g2", "Two")]),
  ]);
  const bag = (globalThis as unknown as { __bag: Bag }).__bag;
  bag.progress = {
    "https://example.com/alpha.xml::g1": {
      feedUrl: "https://example.com/alpha.xml",
      guid: "g1",
      positionSec: 12,
      durationSec: 60,
      completed: false,
      updatedAt: 11,
    },
  };
  bag.play_history = [
    {
      feedUrl: "https://example.com/alpha.xml",
      guid: "g1",
      title: "One",
      showTitle: "ALPHA",
      playedAt: 22,
      positionSec: 12,
      completed: false,
    },
  ];
  bag.favorites = [
    {
      feedUrl: "https://example.com/alpha.xml",
      guid: "g1",
      title: "One",
      showTitle: "ALPHA",
      coverUrl: null,
      dedupKey: "dk-g1",
      subscriptionId: "alpha",
      durationSec: 60,
      favoritedAt: 33,
    },
  ];
  bag.settings = { showBadges: false, showChapters: true, maxEpisodes: 50 };
  bag.listening_log = [
    {
      id: "evt-1",
      ts: 44,
      event: "start",
      feedUrl: "https://example.com/alpha.xml",
      feedTitle: "ALPHA",
      guid: "g1",
      episodeTitle: "One",
      positionSec: 0,
      durationSec: 60,
      listenedSec: 0,
      source: "ui",
    },
  ];
  bag.listening_sessions = {
    "https://example.com/alpha.xml::g1": { listenedSec: 8, positionSec: 12, updatedAt: 55 },
  };
  bag.subscriptions_layout = { version: 2, state: "ready" };
  return bag;
}

describe("podcast full backup", () => {
  let bag: Bag;

  beforeEach(async () => {
    bag = installStorage();
    (globalThis as unknown as { __bag: Bag }).__bag = bag;
  });

  afterEach(() => {
    __resetStorageLocksForTests();
    __resetListeningSessionsForTests();
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
    delete (globalThis as unknown as { __bag?: Bag }).__bag;
  });

  it("exports a complete backup document", async () => {
    await seedFullState();
    const res = parse(await handleHTTP(req("GET", "/api/backup/export")));
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.filename).toMatch(/^podcast-backup-\d{8}\.json$/);

    const backup = res.json.backup;
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.formatVersion).toBe(1);
    expect(typeof backup.exportedAt).toBe("string");
    expect(typeof backup.checksum).toBe("string");
    expect(backup.checksum.length).toBeGreaterThanOrEqual(8);
    expect(Array.isArray(backup.data.subscriptions)).toBe(true);
    expect(backup.data.subscriptions.map((s: { id: string }) => s.id)).toEqual(["alpha", "beta"]);
    expect(backup.data[subEpisodesKey("alpha")]).toHaveLength(1);
    expect(backup.data[subEpisodesKey("beta")]).toHaveLength(1);
    expect(backup.data.progress["https://example.com/alpha.xml::g1"].positionSec).toBe(12);
    expect(backup.data.play_history).toHaveLength(1);
    expect(backup.data.favorites).toHaveLength(1);
    expect(backup.data.settings.showBadges).toBe(false);
    expect(backup.data.listening_log).toHaveLength(1);
    expect(backup.data.listening_sessions["https://example.com/alpha.xml::g1"].listenedSec).toBe(8);
    expect(backup.data.subscriptions_layout).toMatchObject({ version: 2, state: "ready" });
    expect(JSON.parse(res.json.content).checksum).toBe(backup.checksum);
  });

  it("round-trips through import and restores subscriptions", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    const text = exported.json.content as string;

    await saveSubscriptions([sub("other", [ep("gx", "Other")])]);
    bag.progress = {};
    bag.play_history = [];
    bag.favorites = [];
    bag.settings = { showBadges: true };
    bag.listening_log = [];
    bag.subscriptions_pre_split = [{ id: "stale", episodes: [ep("old", "Old")] }];

    const imported = parse(
      await handleHTTP(req("POST", "/api/backup/import", { text, confirmed: true }))
    );
    expect(imported.status).toBe(200);
    expect(imported.json.ok).toBe(true);

    const list = await loadSubscriptions();
    expect(list.map((s) => s.id)).toEqual(["alpha", "beta"]);
    expect(bag[subEpisodesKey("alpha")]).toHaveLength(1);
    expect(bag[subEpisodesKey("other")]).toBeUndefined();
    expect((bag.progress as Record<string, { positionSec: number }>)["https://example.com/alpha.xml::g1"].positionSec).toBe(12);
    expect(bag.play_history).toHaveLength(1);
    expect(bag.favorites).toHaveLength(1);
    expect((bag.settings as { showBadges: boolean }).showBadges).toBe(false);
    expect(bag.listening_log).toHaveLength(1);
    expect(bag[SUBS_LAYOUT_KEY]).toMatchObject({ version: 2, state: "ready" });
    expect(bag[SUBS_PRE_SPLIT_KEY]).toEqual([{ id: "stale", episodes: [ep("old", "Old")] }]);

    const again = await loadSubscriptions();
    expect(again.map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("rejects a file that is not this plugin backup and leaves data unchanged", async () => {
    await seedFullState();
    const before = JSON.stringify({
      subscriptions: bag[SUBS_KEY],
      episodes: bag[subEpisodesKey("alpha")],
      progress: bag.progress,
    });

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", {
          text: JSON.stringify({ format: "other-app", hello: true }),
          confirmed: true,
        })
      )
    );
    expect(res.status).toBe(400);
    expect(res.json.ok).toBe(false);
    expect(String(res.json.error)).toMatch(/不是本插件的备份/);
    expect(
      JSON.stringify({
        subscriptions: bag[SUBS_KEY],
        episodes: bag[subEpisodesKey("alpha")],
        progress: bag.progress,
      })
    ).toBe(before);
  });

  it("rejects a damaged backup whose checksum does not match", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    const backup = JSON.parse(exported.json.content);
    backup.data.favorites = [];
    const beforeFav = JSON.stringify(bag.favorites);

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", {
          text: JSON.stringify(backup),
          confirmed: true,
        })
      )
    );
    expect(res.status).toBe(400);
    expect(res.json.ok).toBe(false);
    expect(String(res.json.error)).toMatch(/校验值不符|损坏/);
    expect(JSON.stringify(bag.favorites)).toBe(beforeFav);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("does not import when confirmed is not true", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    await saveSubscriptions([sub("keep", [ep("gk", "Keep")])]);
    const before = JSON.stringify(bag[SUBS_KEY]);

    const missing = parse(
      await handleHTTP(req("POST", "/api/backup/import", { text: exported.json.content }))
    );
    expect(missing.json.ok).toBe(false);
    expect(missing.json.needsConfirm).toBe(true);
    expect(JSON.stringify(bag[SUBS_KEY])).toBe(before);

    const denied = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { text: exported.json.content, confirmed: false })
      )
    );
    expect(denied.json.ok).toBe(false);
    expect(JSON.stringify(bag[SUBS_KEY])).toBe(before);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["keep"]);
  });

  it("still imports when current subscriptions data is corrupt", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));

    bag[SUBS_KEY] = "";
    bag[subEpisodesKey("alpha")] = "";

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { text: exported.json.content, confirmed: true })
      )
    );
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.preImportSaved).toBe(false);

    const list = await loadSubscriptions();
    expect(list.map((s) => s.id)).toEqual(["alpha", "beta"]);
    expect(bag[subEpisodesKey("alpha")]).toHaveLength(1);
    expect(bag[SUBS_LAYOUT_KEY]).toMatchObject({ state: "ready" });
  });

  it("still imports when current subscriptions are zero-filled and keeps pre_split", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    bag.subscriptions_pre_split = [{ id: "old", episodes: [] }];
    bag[SUBS_KEY] = String.fromCharCode(0).repeat(64);
    bag[subEpisodesKey("alpha")] = String.fromCharCode(0).repeat(32);

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { text: exported.json.content, confirmed: true })
      )
    );
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.preImportSaved).toBe(false);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
    expect(bag[subEpisodesKey("alpha")]).toHaveLength(1);
    expect(bag[SUBS_PRE_SPLIT_KEY]).toEqual([{ id: "old", episodes: [] }]);
  });

  it("rejects invalid JSON and leaves data unchanged", async () => {
    await seedFullState();
    const before = JSON.stringify(bag[SUBS_KEY]);
    const res = parse(
      await handleHTTP(req("POST", "/api/backup/import", { text: "{not json", confirmed: true }))
    );
    expect(res.status).toBe(400);
    expect(res.json.ok).toBe(false);
    expect(JSON.stringify(bag[SUBS_KEY])).toBe(before);
  });

  it("saves a pre-import copy of readable current keys", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));
    await saveSubscriptions([sub("later", [ep("gl", "Later")])]);
    bag.progress = { changed: true };

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { text: exported.json.content, confirmed: true })
      )
    );
    expect(res.json.ok).toBe(true);
    expect(res.json.preImportSaved).toBe(true);
    expect(Array.isArray(bag.pre_import_manifest)).toBe(true);
    expect(bag.pre_import_manifest).toContain("subscriptions");
    expect(bag.pre_import_manifest).toContain("progress");
    expect((bag.pre_import_subscriptions as Array<{ id: string }>).map((s) => s.id)).toEqual(["later"]);
    expect(bag.pre_import_progress).toEqual({ changed: true });
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
  });

  it("deletes leftover episode keys that are absent from the backup", async () => {
    await seedFullState();
    const exported = parse(await handleHTTP(req("GET", "/api/backup/export")));

    await saveSubscriptions([
      sub("alpha", [ep("g1", "One")]),
      sub("gone", [ep("gg", "Gone")]),
    ]);
    expect(bag[subEpisodesKey("gone")]).toHaveLength(1);

    const res = parse(
      await handleHTTP(
        req("POST", "/api/backup/import", { text: exported.json.content, confirmed: true })
      )
    );
    expect(res.json.ok).toBe(true);
    expect(bag[subEpisodesKey("gone")]).toBeUndefined();
    expect(bag[subEpisodesKey("alpha")]).toHaveLength(1);
    expect(bag[subEpisodesKey("beta")]).toHaveLength(1);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["alpha", "beta"]);
  });
});
