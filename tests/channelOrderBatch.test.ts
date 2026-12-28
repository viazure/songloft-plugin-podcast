import { afterEach, describe, expect, it } from "vitest";
import { addSubscription, __resetHistoryIndexLocksForTests } from "../src/refresh";
import { handleHTTP } from "../src/router";
import type { HTTPRequest } from "@songloft/plugin-sdk";

type Bag = Record<string, unknown>;

function installHost() {
  const bag: Bag = {};
  const songsDb: Array<{ id: number; dedup_key: string; title: string }> = [];
  let songSeq = 1;
  const playlists: Array<{ id: number; name: string; songs: number[] }> = [];
  let plSeq = 1;
  const songRow = (s: { id: number; dedup_key: string; title: string }) => ({
    id: s.id,
    type: "remote",
    title: s.title,
    artist: "",
    album: "",
    year: 0,
    genre: "",
    duration: 0,
    file_path: "",
    url: "",
    cover_url: "",
    file_size: 0,
    format: "",
    bit_rate: 0,
    sample_rate: 0,
    is_live: false,
    is_video: false,
    dedup_key: s.dedup_key,
    source_data: "",
    added_at: "",
    updated_at: "",
  });
  const plRow = (p: { id: number; name: string; songs: number[] }) => ({
    id: p.id,
    type: "normal",
    name: p.name,
    description: "",
    cover_url: "",
    labels: [],
    song_count: p.songs.length,
    created_at: "",
    updated_at: "",
    sort_by: "position",
    sort_order: "asc",
  });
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
    songs: {
      async create(inputs: Array<{ title: string; dedupKey?: string }>) {
        return inputs.map((input) => {
          const key = input.dedupKey || "";
          let hit = songsDb.find((s) => s.dedup_key === key);
          if (!hit) {
            hit = { id: songSeq++, dedup_key: key, title: input.title };
            songsDb.push(hit);
          }
          return songRow(hit);
        });
      },
      async getById(id: number) {
        const hit = songsDb.find((s) => s.id === id);
        return hit ? songRow(hit) : null;
      },
    },
    playlists: {
      async list() {
        return playlists.map(plRow);
      },
      async create(input: { name: string }) {
        const id = plSeq++;
        const p = { id, name: input.name, songs: [] as number[] };
        playlists.push(p);
        return plRow(p);
      },
      async getSongs(playlistId: number) {
        const p = playlists.find((x) => x.id === playlistId);
        return (p?.songs || []).map((id) => songRow(songsDb.find((s) => s.id === id)!));
      },
      async addSongs(playlistId: number, songIds: number[]) {
        const p = playlists.find((x) => x.id === playlistId);
        if (!p) throw new Error("missing");
        let added = 0;
        let skipped = 0;
        for (const id of songIds) {
          if (!p.songs.includes(id)) {
            p.songs.push(id);
            added++;
          } else skipped++;
        }
        return { added, skipped };
      },
      async removeSongs() {},
      async reorder() {},
    },
  };
  return {
    playlistTitles: () => {
      const p = playlists.find((x) => x.name === "播客") || playlists[0];
      return (p?.songs || []).map((id) => songsDb.find((s) => s.id === id)?.title || "");
    },
  };
}

function rssWith(count: number): string {
  const items = Array.from({ length: count }, (_, i) => {
    const seq = count - i;
    const d = new Date(Date.UTC(2020, 0, 1, 0, 0, seq));
    return `    <item>
      <title>Ep ${seq}</title>
      <guid>g-${seq}</guid>
      <pubDate>${d.toUTCString()}</pubDate>
      <enclosure url="https://cdn.example.com/${seq}.mp3" type="audio/mpeg"/>
    </item>`;
  }).join("\n");
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Order Feed</title>${items}</channel></rss>`;
}

async function subscribe(count: number) {
  const body = rssWith(count);
  const added = await addSubscription("https://example.com/order.xml", {
    fetchImpl: async () => new Response(body, { status: 200, headers: { "Content-Type": "application/rss+xml" } }),
  });
  if (!added.ok) throw new Error("subscribe failed");
  return added.subscription.id;
}

function req(method: string, path: string, query = "", body: Record<string, unknown> = {}): HTTPRequest {
  return { method, path, headers: {}, body: body as unknown as HTTPRequest["body"], query };
}

function parse(res: { body?: string | Uint8Array; statusCode?: number }) {
  const raw = res.body;
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return { status: res.statusCode, json: JSON.parse(text || "{}") };
}

const titles = (eps: Array<{ title: string }>) => eps.map((e) => e.title);

describe("channel order and batch add routes", () => {
  afterEach(() => {
    __resetHistoryIndexLocksForTests();
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("keeps newest-first when order is omitted and reverses for order=asc", async () => {
    installHost();
    const id = await subscribe(12);
    const plain = parse(await handleHTTP(req("GET", `/api/subscriptions/${id}/episodes`, "offset=0&limit=3")));
    expect(plain.json.order).toBe("desc");
    expect(titles(plain.json.episodes)).toEqual(["Ep 12", "Ep 11", "Ep 10"]);

    const desc = parse(
      await handleHTTP(req("GET", `/api/subscriptions/${id}/episodes`, "offset=0&limit=3&order=desc"))
    );
    expect(titles(desc.json.episodes)).toEqual(titles(plain.json.episodes));

    const asc = parse(
      await handleHTTP(req("GET", `/api/subscriptions/${id}/episodes`, "offset=0&limit=3&order=asc"))
    );
    expect(asc.json.order).toBe("asc");
    expect(titles(asc.json.episodes)).toEqual(["Ep 1", "Ep 2", "Ep 3"]);
    expect(asc.json.total).toBe(12);
    expect(asc.json.hasMore).toBe(true);
    expect(asc.json.nextOffset).toBe(3);

    const ascNext = parse(
      await handleHTTP(req("GET", `/api/subscriptions/${id}/episodes`, "offset=9&limit=20&order=asc"))
    );
    expect(titles(ascNext.json.episodes)).toEqual(["Ep 10", "Ep 11", "Ep 12"]);
    expect(ascNext.json.hasMore).toBe(false);

    const bogus = parse(
      await handleHTTP(req("GET", `/api/subscriptions/${id}/episodes`, "offset=0&limit=2&order=weird"))
    );
    expect(bogus.json.order).toBe("desc");
    expect(titles(bogus.json.episodes)).toEqual(["Ep 12", "Ep 11"]);
  });

  it("adds the whole show without offset/limit, following order", async () => {
    const host = installHost();
    const id = await subscribe(5);
    const r = parse(await handleHTTP(req("POST", "/api/queue/add-show", "", { subscriptionId: id, order: "asc" })));
    expect(r.json.ok).toBe(true);
    expect(r.json.added).toBe(5);
    expect(host.playlistTitles()).toEqual(["Ep 1", "Ep 2", "Ep 3", "Ep 4", "Ep 5"]);
  });

  it("slices a batch range with the same order and de-dup as the episode list", async () => {
    const host = installHost();
    const id = await subscribe(255);
    // desc: "200 - 101" → offset 55, limit 100
    const listed = parse(
      await handleHTTP(req("GET", `/api/subscriptions/${id}/episodes`, "offset=55&limit=100&order=desc"))
    );
    const r = parse(
      await handleHTTP(
        req("POST", "/api/queue/add-show", "", { subscriptionId: id, order: "desc", offset: 55, limit: 100 })
      )
    );
    expect(r.json.ok).toBe(true);
    expect(r.json.added).toBe(100);
    expect(host.playlistTitles()).toEqual(titles(listed.json.episodes));
    expect(host.playlistTitles()[0]).toBe("Ep 200");
    expect(host.playlistTitles().at(-1)).toBe("Ep 101");

    // Adding the same range again skips everything already in the list.
    const again = parse(
      await handleHTTP(
        req("POST", "/api/queue/add-show", "", { subscriptionId: id, order: "desc", offset: 55, limit: 100 })
      )
    );
    expect(again.json.added).toBe(0);
    expect(again.json.skipped).toBe(100);
  });

  it("slices an ascending partial range from the oldest end", async () => {
    const host = installHost();
    const id = await subscribe(255);
    // asc: "201 - 255" → offset 200, limit 55
    const r = parse(
      await handleHTTP(
        req("POST", "/api/queue/add-show", "", { subscriptionId: id, order: "asc", offset: 200, limit: 55 })
      )
    );
    expect(r.json.added).toBe(55);
    const got = host.playlistTitles();
    expect(got[0]).toBe("Ep 201");
    expect(got.at(-1)).toBe("Ep 255");
  });

  it("returns a gentle empty result when the range is past the end", async () => {
    installHost();
    const id = await subscribe(5);
    const r = parse(
      await handleHTTP(req("POST", "/api/queue/add-show", "", { subscriptionId: id, offset: 50, limit: 10 }))
    );
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true, added: 0, skipped: 0, songIds: [], prepareFailures: 0 });
  });
});
