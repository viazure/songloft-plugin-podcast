import { afterEach, describe, expect, it } from "vitest";
import { handleHTTP } from "../src/router";
import {
  defaultHistoryIndexFields,
  loadSubscriptions,
  upsertSubscription,
  type Subscription,
} from "../src/store";
import type { HTTPRequest } from "@songloft/plugin-sdk";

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

function baseSub(partial: Partial<Subscription> = {}): Subscription {
  return {
    id: "sub-1",
    url: "https://feed.example.com/show.xml",
    title: "Show",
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
    group: null,
    episodes: [],
    ...partial,
  };
}

function putReq(id: string, body: unknown): HTTPRequest {
  return {
    method: "PUT",
    path: `/api/subscriptions/${id}`,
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

function jsonBytes(payload: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(payload));
}

describe("PUT /api/subscriptions/:id group-only save", () => {
  afterEach(() => {
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("sets and clears group without requiring url", async () => {
    installStorage();
    await upsertSubscription(baseSub());

    const setRes = parse(
      await handleHTTP(putReq("sub-1", jsonBytes({ group: "  科技  " })))
    );
    expect(setRes.status).toBe(200);
    expect(setRes.json.ok).toBe(true);
    expect(setRes.json.subscription.group).toBe("科技");

    const list = await loadSubscriptions();
    expect(list[0].group).toBe("科技");

    const clearRes = parse(await handleHTTP(putReq("sub-1", jsonBytes({ group: null }))));
    expect(clearRes.json.subscription.group).toBeNull();
    expect((await loadSubscriptions())[0].group).toBeNull();
  });
});

describe("PUT /api/subscriptions/:id skip-only save", () => {
  afterEach(() => {
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("accepts a skip-only body so「保存」never demands an RSS URL", async () => {
    installStorage();
    await upsertSubscription(baseSub());

    const res = await handleHTTP(
      putReq("sub-1", { skipIntroSec: 90, skipOutroSec: 30 })
    );
    const { status, json } = parse(res);

    expect(status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.subscription).toMatchObject({ skipIntroSec: 90, skipOutroSec: 30 });
    expect(String(json.error || "")).not.toContain("RSS URL");
  });

  it("decodes a byte-encoded body the host bridge may hand over", async () => {
    installStorage();
    await upsertSubscription(baseSub());

    const res = await handleHTTP(
      putReq("sub-1", jsonBytes({ skipIntroSec: 45, skipOutroSec: 15 }))
    );
    const { status, json } = parse(res);

    expect(status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.subscription).toMatchObject({ skipIntroSec: 45, skipOutroSec: 15 });
  });

  it("decodes a JSON string body", async () => {
    installStorage();
    await upsertSubscription(baseSub());

    const res = await handleHTTP(
      putReq("sub-1", JSON.stringify({ skipIntroSec: 12, skipOutroSec: 0 }))
    );
    const { status, json } = parse(res);

    expect(status).toBe(200);
    expect(json.subscription).toMatchObject({ skipIntroSec: 12, skipOutroSec: 0 });
  });

  it("still demands a URL when the body carries neither skip nor url", async () => {
    installStorage();
    await upsertSubscription(baseSub());

    const res = await handleHTTP(putReq("sub-1", {}));
    const { status, json } = parse(res);

    expect(status).toBe(400);
    expect(json.error).toBe("需要 RSS URL");
  });

  it("persists the decoded values to storage", async () => {
    installStorage();
    await upsertSubscription(baseSub());

    await handleHTTP(putReq("sub-1", jsonBytes({ skipIntroSec: 180, skipOutroSec: 60 })));

    const list = await loadSubscriptions();
    expect(list[0].skipIntroSec).toBe(180);
    expect(list[0].skipOutroSec).toBe(60);
  });
});
