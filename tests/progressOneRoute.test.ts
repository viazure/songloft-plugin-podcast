import { afterEach, describe, expect, it, vi } from "vitest";
import { handleHTTP } from "../src/router";
import type { HTTPRequest } from "@songloft/plugin-sdk";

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

function req(method: string, path: string, query = ""): HTTPRequest {
  return {
    method,
    path,
    headers: {},
    body: {} as unknown as HTTPRequest["body"],
    query,
  };
}

function parse(res: { body?: string | Uint8Array; statusCode?: number }) {
  const raw = res.body;
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return { status: res.statusCode, json: JSON.parse(text || "{}") };
}

describe("GET /api/progress/one", () => {
  afterEach(() => {
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
    vi.unstubAllGlobals();
  });

  it("reads feedUrl+guid from req.query (host shape; path has no ?…)", async () => {
    const feedUrl = "https://pod.example/feed.xml";
    const guid = "ep-42";
    installStorage({
      progress: {
        [`${feedUrl}::${guid}`]: {
          feedUrl,
          guid,
          positionSec: 321,
          durationSec: 1800,
          completed: false,
          updatedAt: Date.now(),
        },
      },
    });

    const r = parse(
      await handleHTTP(
        req(
          "GET",
          "/api/progress/one",
          `feedUrl=${encodeURIComponent(feedUrl)}&guid=${encodeURIComponent(guid)}`
        )
      )
    );
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(r.json.progress?.positionSec).toBe(321);
  });

  it("still accepts query embedded in url (test / older clients)", async () => {
    const feedUrl = "https://pod.example/feed.xml";
    const guid = "ep-7";
    installStorage({
      progress: {
        [`${feedUrl}::${guid}`]: {
          feedUrl,
          guid,
          positionSec: 99,
          durationSec: 600,
          completed: false,
          updatedAt: Date.now(),
        },
      },
    });

    const progressReq = req("GET", "/api/progress/one");
    (progressReq as { url?: string }).url =
      `/api/progress/one?feedUrl=${encodeURIComponent(feedUrl)}&guid=${encodeURIComponent(guid)}`;
    const r = parse(await handleHTTP(progressReq));
    expect(r.status).toBe(200);
    expect(r.json.progress?.positionSec).toBe(99);
  });

  it("400s when query is missing", async () => {
    installStorage({ progress: {} });
    const r = parse(await handleHTTP(req("GET", "/api/progress/one")));
    expect(r.status).toBe(400);
    expect(r.json.ok).toBe(false);
  });
});
