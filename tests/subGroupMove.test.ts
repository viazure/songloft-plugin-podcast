import { afterEach, describe, expect, it } from "vitest";
import type { HTTPRequest } from "@songloft/plugin-sdk";
import { handleHTTP } from "../src/router";
import {
  defaultHistoryIndexFields,
  loadSubscriptions,
  upsertSubscription,
  type Subscription,
} from "../src/store";

type Bag = Record<string, unknown>;

function installStorage() {
  const bag: Bag = {};
  (globalThis as unknown as { songloft?: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return bag[key] ?? null;
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
    },
    log: { info() {}, warn() {}, error() {} },
  };
  return bag;
}

function baseSub(id: string, group: string | null): Subscription {
  return {
    id,
    url: `https://feed.example.com/${id}.xml`,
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
    ...defaultHistoryIndexFields(),
    skipIntroSec: 0,
    skipOutroSec: 0,
    group,
    episodes: [],
  };
}

function postMove(ids: string[], group: string | null): HTTPRequest {
  return {
    method: "POST",
    path: "/api/subscriptions/group-move",
    headers: {},
    body: { ids, group } as unknown as HTTPRequest["body"],
    query: "",
  };
}

async function parse(res: { body?: string | Uint8Array; statusCode?: number }) {
  const raw = res.body;
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return { status: res.statusCode, json: JSON.parse(text || "{}") };
}

describe("batch subscription group move", () => {
  afterEach(() => {
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("moves multiple channels, merges by name, and can clear labels only", async () => {
    installStorage();
    await upsertSubscription(baseSub("a", "商业"));
    await upsertSubscription(baseSub("b", "商业"));
    await upsertSubscription(baseSub("c", null));

    const moved = await parse(await handleHTTP(postMove(["a", "b", "c"], "科技")));
    expect(moved.json).toMatchObject({ ok: true, updatedCount: 3, group: "科技" });
    expect((await loadSubscriptions()).every((s) => s.group === "科技")).toBe(true);

    // Rename to an existing name is just a batch move: both groups merge.
    await upsertSubscription(baseSub("d", "商业"));
    const merged = await parse(await handleHTTP(postMove(["d"], "科技")));
    expect(merged.json).toMatchObject({ ok: true, updatedCount: 1, group: "科技" });
    expect((await loadSubscriptions()).every((s) => s.group === "科技")).toBe(true);

    // Delete group = clear labels, subscriptions remain.
    const cleared = await parse(await handleHTTP(postMove(["a", "b", "c", "d"], null)));
    expect(cleared.json).toMatchObject({ ok: true, updatedCount: 4, group: null });
    const after = await loadSubscriptions();
    expect(after.map((s) => s.id).sort()).toEqual(["a", "b", "c", "d"]);
    expect(after.every((s) => s.group === null)).toBe(true);
  });

  it("rejects an empty id list", async () => {
    installStorage();
    const res = await parse(await handleHTTP(postMove([], "科技")));
    expect(res.status).toBe(400);
    expect(res.json.ok).toBe(false);
  });
});
