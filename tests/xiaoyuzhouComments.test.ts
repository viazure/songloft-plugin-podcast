import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearXiaoyuzhouCommentsCache,
  fetchXiaoyuzhouEpisodeComments,
  parseXiaoyuzhouEpisodeCommentsHtml,
  resolveVerifiedXiaoyuzhouEpisodeEid,
  XIAOYUZHOU_COMMENTS_BLOCKED_TTL_MS,
  XIAOYUZHOU_COMMENTS_CACHE_TTL_MS,
  XIAOYUZHOU_COMMENTS_GLOBAL_COOLDOWN_MS,
  XIAOYUZHOU_COMMENTS_MAX_CONCURRENCY,
} from "../src/xiaoyuzhouComments";

const SAMPLE_EID = "6b29e9a1f59d3cbe2273ae77";
const SAMPLE_PID = "682c566cc7c5f17595635a2c";
const SAMPLE_EP_URL = `https://www.xiaoyuzhoufm.com/episode/${SAMPLE_EID}`;

function makeEpisodeHtml(pageProps: Record<string, unknown>): string {
  const payload = JSON.stringify({ props: { pageProps } });
  return `<!doctype html><html><head></head><body><script id="__NEXT_DATA__" type="application/json">${payload}</script></body></html>`;
}

function fakeResponse(body: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    text: async () => body,
  } as unknown as Response;
}

describe("resolveVerifiedXiaoyuzhouEpisodeEid", () => {
  it("extracts verified 24-hex eid from canonical episode guid or link", () => {
    expect(
      resolveVerifiedXiaoyuzhouEpisodeEid({
        guid: `https://www.xiaoyuzhoufm.com/episode/${SAMPLE_EID}`,
      })
    ).toBe(SAMPLE_EID);
    expect(
      resolveVerifiedXiaoyuzhouEpisodeEid({
        guid: "rss-item-1",
        link: `https://xiaoyuzhoufm.com/episode/${SAMPLE_EID.toUpperCase()}?s=eyJ1IjoiIn0%3D`,
      })
    ).toBe(SAMPLE_EID);
  });

  it("allows bare 24-hex guid only when feedUrl is a verified Xiaoyuzhou podcast URL", () => {
    expect(
      resolveVerifiedXiaoyuzhouEpisodeEid({
        feedUrl: `https://xiaoyuzhoufm.com/podcast/${SAMPLE_PID}`,
        guid: SAMPLE_EID,
      })
    ).toBe(SAMPLE_EID);
  });

  it("rejects ordinary RSS GUIDs (including bare 24-hex), non-Xiaoyuzhou hosts, and podcast URLs", () => {
    expect(
      resolveVerifiedXiaoyuzhouEpisodeEid({
        feedUrl: "https://feeds.example.com/podcast.xml",
        guid: SAMPLE_EID,
      })
    ).toBeNull();
    expect(
      resolveVerifiedXiaoyuzhouEpisodeEid({
        feedUrl: "https://feeds.example.com/podcast.xml",
        guid: "ep-12345",
      })
    ).toBeNull();
    expect(
      resolveVerifiedXiaoyuzhouEpisodeEid({
        guid: `https://xiaoyuzhoufm.com.evil.com/episode/${SAMPLE_EID}`,
      })
    ).toBeNull();
    expect(
      resolveVerifiedXiaoyuzhouEpisodeEid({
        guid: `https://www.xiaoyuzhoufm.com/podcast/${SAMPLE_PID}`,
      })
    ).toBeNull();
    expect(
      resolveVerifiedXiaoyuzhouEpisodeEid({
        guid: "https://www.xiaoyuzhoufm.com/episode/not-hex-24",
      })
    ).toBeNull();
  });
});

describe("parseXiaoyuzhouEpisodeCommentsHtml", () => {
  it("parses first-screen comments from __NEXT_DATA__ pageProps.comments", () => {
    const html = makeEpisodeHtml({
      statusCode: 200,
      episode: { eid: SAMPLE_EID, commentCount: 270 },
      comments: [
        {
          id: "c1",
          text: "第一行\n第二行",
          likeCount: 40,
          createdAt: "2026-12-22T12:01:02.626Z",
          status: "NORMAL",
          pinned: true,
          ipLoc: "广东",
          author: { nickname: "Sunnyyue" },
        },
        {
          id: "c2",
          text: "已删除评论",
          likeCount: 1,
          status: "DELETED",
          author: { nickname: "Ghost" },
        },
        {
          id: "c3",
          text: "   ",
          likeCount: 0,
          status: "NORMAL",
          author: { nickname: "Empty" },
        },
      ],
    });

    const res = parseXiaoyuzhouEpisodeCommentsHtml(html, SAMPLE_EID);
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.eid).toBe(SAMPLE_EID);
    expect(res.episodeUrl).toBe(SAMPLE_EP_URL);
    expect(res.partial).toBe(true);
    expect(res.totalCommentCount).toBe(270);
    expect(res.comments).toHaveLength(1);
    expect(res.comments[0]).toMatchObject({
      id: "c1",
      author: "Sunnyyue",
      text: "第一行\n第二行",
      likeCount: 40,
      pinned: true,
      ipLoc: "广东",
    });
    expect(res.comments[0].createdAtMs).toBe(Date.parse("2026-12-22T12:01:02.626Z"));
  });

  it("returns empty when public page loads with zero comments", () => {
    const html = makeEpisodeHtml({
      statusCode: 200,
      episode: { eid: SAMPLE_EID, commentCount: 0 },
      comments: [],
    });
    const res = parseXiaoyuzhouEpisodeCommentsHtml(html, SAMPLE_EID);
    expect(res.status).toBe("empty");
    expect(res.comments).toEqual([]);
    expect(res.episodeUrl).toBe(SAMPLE_EP_URL);
  });

  it("degrades to unavailable when __NEXT_DATA__ is missing or structure changes", () => {
    const noScript = parseXiaoyuzhouEpisodeCommentsHtml("<html><body>no data</body></html>", SAMPLE_EID);
    expect(noScript.status).toBe("unavailable");
    expect(noScript.episodeUrl).toBe(SAMPLE_EP_URL);

    const noCommentsField = parseXiaoyuzhouEpisodeCommentsHtml(
      makeEpisodeHtml({ statusCode: 200, episode: { eid: SAMPLE_EID } }),
      SAMPLE_EID
    );
    expect(noCommentsField.status).toBe("unavailable");

    const notFound = parseXiaoyuzhouEpisodeCommentsHtml(
      makeEpisodeHtml({ statusCode: 404 }),
      SAMPLE_EID
    );
    expect(notFound.status).toBe("unavailable");
  });
});

describe("fetchXiaoyuzhouEpisodeComments", () => {
  beforeEach(() => {
    clearXiaoyuzhouCommentsCache();
  });

  afterEach(() => {
    clearXiaoyuzhouCommentsCache();
  });

  it("returns unsupported without calling fetch for ordinary RSS episodes", async () => {
    const fetchMock = vi.fn();
    const res = await fetchXiaoyuzhouEpisodeComments(
      { feedUrl: "https://example.com/rss.xml", guid: "ordinary-guid-1" },
      { fetchImpl: fetchMock as unknown as typeof fetch }
    );
    expect(res.status).toBe("unsupported");
    expect(res.eid).toBeNull();
    expect(res.episodeUrl).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("caches successful responses briefly and deduplicates in-flight requests", async () => {
    let now = 1_000_000;
    let resolveFetch!: (r: Response) => void;
    const html = makeEpisodeHtml({
      statusCode: 200,
      episode: { eid: SAMPLE_EID, commentCount: 12 },
      comments: [
        { id: "c1", text: "好听", likeCount: 5, status: "NORMAL", author: { nickname: "A" } },
      ],
    });
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    const p1 = fetchXiaoyuzhouEpisodeComments(
      { guid: SAMPLE_EP_URL },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => now }
    );
    const p2 = fetchXiaoyuzhouEpisodeComments(
      { guid: SAMPLE_EP_URL },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => now }
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(SAMPLE_EP_URL);

    resolveFetch(fakeResponse(html, 200));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.status).toBe("ok");
    expect(r2.status).toBe("ok");

    // Subsequent call within TTL hits cache without fetching.
    const r3 = await fetchXiaoyuzhouEpisodeComments(
      { guid: SAMPLE_EP_URL },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => now + 60_000 }
    );
    expect(r3.status).toBe("ok");
    expect(r3.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // After TTL expires, fetches again.
    fetchMock.mockResolvedValueOnce(fakeResponse(html, 200));
    const r4 = await fetchXiaoyuzhouEpisodeComments(
      { guid: SAMPLE_EP_URL },
      {
        fetchImpl: fetchMock as unknown as typeof fetch,
        now: () => now + XIAOYUZHOU_COMMENTS_CACHE_TTL_MS + 1,
      }
    );
    expect(r4.status).toBe("ok");
    expect(r4.cached).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns unavailable and stops retrying during cooldown on 401/403", async () => {
    let now = 2_000_000;
    const fetchMock = vi.fn(async () => fakeResponse("Forbidden", 403));

    const r1 = await fetchXiaoyuzhouEpisodeComments(
      { guid: SAMPLE_EP_URL },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => now }
    );
    expect(r1.status).toBe("unavailable");
    if (r1.status === "unavailable") {
      expect(r1.httpStatus).toBe(403);
      expect(r1.retryBlocked).toBe(true);
      expect(r1.episodeUrl).toBe(SAMPLE_EP_URL);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Within cooldown, must NOT retry network request.
    const r2 = await fetchXiaoyuzhouEpisodeComments(
      { guid: SAMPLE_EP_URL },
      {
        fetchImpl: fetchMock as unknown as typeof fetch,
        now: () => now + XIAOYUZHOU_COMMENTS_BLOCKED_TTL_MS - 1000,
      }
    );
    expect(r2.status).toBe("unavailable");
    expect(r2.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns unavailable on 401 and blocks retries", async () => {
    const fetchMock = vi.fn(async () => fakeResponse("Unauthorized", 401));
    const r1 = await fetchXiaoyuzhouEpisodeComments(
      { guid: SAMPLE_EP_URL },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => 5_000_000 }
    );
    expect(r1.status).toBe("unavailable");
    if (r1.status === "unavailable") {
      expect(r1.httpStatus).toBe(401);
      expect(r1.retryBlocked).toBe(true);
    }
    await fetchXiaoyuzhouEpisodeComments(
      { guid: SAMPLE_EP_URL },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => 5_010_000 }
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns unavailable without throwing on network error", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    const res = await fetchXiaoyuzhouEpisodeComments(
      { guid: SAMPLE_EP_URL },
      { fetchImpl: fetchMock as unknown as typeof fetch }
    );
    expect(res.status).toBe("unavailable");
    expect(res.episodeUrl).toBe(SAMPLE_EP_URL);
  });
});

// --- Frontend rendering & ShowNote dialog integration ---

const { apiMock, openModalMock } = vi.hoisted(() => ({
  apiMock: {
    getProgressOne: vi.fn(),
    getEpisodes: vi.fn(),
    getEpisodeComments: vi.fn(),
  },
  openModalMock: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("../ui/lib/api.js", () => ({ api: apiMock }));
vi.mock("../ui/lib/modal.js", () => ({
  openModal: openModalMock,
  closeModal: vi.fn(),
  uiConfirm: vi.fn(async () => true),
  closePopovers: vi.fn(),
}));
vi.mock("../ui/lib/toast.js", () => ({ toast: vi.fn(), clearToast: vi.fn() }));
vi.mock("../ui/lib/host.js", () => ({
  hasSetQueue: vi.fn(() => true),
  getState: vi.fn(async () => ({ is_playing: false, queue: [] })),
}));
vi.mock("../ui/lib/actions.js", () => ({
  episodePayload: (ep: unknown) => ep,
  playEpisode: vi.fn(),
  toggleQueueMembership: vi.fn(),
  toggleFavorite: vi.fn(),
  onQueueChange: vi.fn(() => () => {}),
  castToSpeaker: vi.fn(),
  seekCurrentEpisodeTo: vi.fn(),
}));
vi.mock("../ui/views/channel-dialog.js", () => ({
  openChannelDialog: vi.fn(() => Promise.resolve()),
}));

import {
  extractXiaoyuzhouEpisodeEid,
  openShowNote,
  renderXiaoyuzhouCommentsHtml,
} from "../ui/views/show-note.js";
import { patch } from "../ui/lib/store.js";

function installMiniDom() {
  const slots: Record<string, { innerHTML: string; scrollTop: number }> = {};
  const g = globalThis as unknown as {
    document?: {
      createElement: (tag: string) => Record<string, unknown>;
      querySelector?: () => null;
    };
  };
  g.document = {
    createElement: (tag: string) => {
      const el: Record<string, unknown> = {
        tagName: tag.toUpperCase(),
        className: "",
        innerHTML: "",
        style: {},
        querySelector: (sel: string) => {
          if (sel === "#snComments") {
            if (!slots["#snComments"]) slots["#snComments"] = { innerHTML: "", scrollTop: 0 };
            return slots["#snComments"];
          }
          if (sel === "#snBody") {
            if (!slots["#snBody"]) slots["#snBody"] = { innerHTML: "", scrollTop: 0 };
            return slots["#snBody"];
          }
          return null;
        },
        querySelectorAll: () => [],
      };
      return el;
    },
    querySelector: () => null,
  };
  return slots;
}

describe("ShowNote Xiaoyuzhou comments UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    patch({ queueSongs: [], queueMeta: null, subs: [] });
  });

  it("escapes XSS payloads in author, text, and reason, and preserves newlines", () => {
    const html = renderXiaoyuzhouCommentsHtml({
      eid: SAMPLE_EID,
      episodeUrl: SAMPLE_EP_URL,
      status: "ok",
      totalCommentCount: 100,
      comments: [
        {
          id: "c1",
          author: '<script>alert("a")</script>',
          text: '第一行\n<img src=x onerror="alert(1)">',
          likeCount: 12,
          createdAtMs: Date.parse("2026-12-22T12:00:00Z"),
          pinned: true,
          ipLoc: "<b>北京</b>",
        },
      ],
    });
    expect(html).toContain("部分热评");
    expect(html).toContain("到小宇宙看评论");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("<br />");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img ");
    expect(html).not.toContain("<b>北京</b>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img ");

    const unavailHtml = renderXiaoyuzhouCommentsHtml({
      eid: SAMPLE_EID,
      episodeUrl: SAMPLE_EP_URL,
      status: "unavailable",
      reason: "<script>bad()</script>",
      comments: [],
    });
    expect(unavailHtml).toContain("暂时无法读取小宇宙热评");
    expect(unavailHtml).not.toContain('class="sn-comments__ext"');
    expect(unavailHtml).toContain("到小宇宙看评论");
    expect(unavailHtml).not.toContain("<script>bad()</script>");
  });

  it("renders nothing for unsupported episodes", () => {
    expect(extractXiaoyuzhouEpisodeEid({ feedUrl: "https://a.com/rss", guid: SAMPLE_EID })).toBeNull();
    expect(renderXiaoyuzhouCommentsHtml(null)).toBe("");
    expect(renderXiaoyuzhouCommentsHtml({ eid: SAMPLE_EID, status: "unsupported" })).toBe("");
  });

  it("does not request comments when opening an ordinary RSS episode", () => {
    installMiniDom();
    openShowNote({
      title: "Ordinary",
      feedUrl: "https://example.com/rss.xml",
      guid: "ordinary-1",
      showNote: "hello",
      durationSec: 120,
    });
    expect(openModalMock).toHaveBeenCalledTimes(1);
    expect(apiMock.getEpisodeComments).not.toHaveBeenCalled();
    const body = openModalMock.mock.calls[0][0].body as { innerHTML: string };
    expect(body.innerHTML).not.toContain("snComments");
  });

  it("opens modal immediately for Xiaoyuzhou episode and paints comments asynchronously", async () => {
    const slots = installMiniDom();
    let resolveComments!: (v: unknown) => void;
    apiMock.getEpisodeComments.mockImplementation(
      () =>
        new Promise((r) => {
          resolveComments = r;
        })
    );

    openShowNote({
      title: "XYZ Ep",
      feedUrl: `https://xiaoyuzhoufm.com/podcast/${SAMPLE_PID}`,
      guid: SAMPLE_EP_URL,
      showNote: "note",
      durationSec: 300,
    });

    expect(openModalMock).toHaveBeenCalledTimes(1);
    expect(apiMock.getEpisodeComments).toHaveBeenCalledTimes(1);
    const body = openModalMock.mock.calls[0][0].body as { innerHTML: string };
    expect(body.innerHTML).toContain("部分热评");
    expect(body.innerHTML).toContain('aria-busy="true"');
    expect(body.innerHTML).toContain("sn-comments__skeleton");

    resolveComments({
      ok: true,
      status: "ok",
      eid: SAMPLE_EID,
      episodeUrl: SAMPLE_EP_URL,
      partial: true,
      totalCommentCount: 50,
      comments: [{ id: "c1", author: "听友甲", text: "很棒的一期", likeCount: 8, pinned: false }],
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(slots["#snComments"].innerHTML).toContain("听友甲");
    expect(slots["#snComments"].innerHTML).toContain("很棒的一期");
    expect(slots["#snComments"].innerHTML).toContain("赞 8");
  });
});

describe("fetchXiaoyuzhouEpisodeComments cooldown and concurrency hardening", () => {
  beforeEach(() => {
    clearXiaoyuzhouCommentsCache();
  });

  it("enforces 2-minute process-level global cooldown on 401/403/429 even with bypassCache", async () => {
    const eidA = "aaaaaaaaaaaaaaaaaaaaaaaa";
    const eidB = "bbbbbbbbbbbbbbbbbbbbbbbb";
    let clock = 1_000_000;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(fakeResponse("rate limited", 429))
      .mockResolvedValue(
        fakeResponse(
          makeEpisodeHtml({
            statusCode: 200,
            episode: { eid: eidB, commentCount: 1 },
            comments: [{ id: "c1", text: "ok", likeCount: 1, status: "NORMAL", author: { nickname: "A" } }],
          })
        )
      );

    const r1 = await fetchXiaoyuzhouEpisodeComments(
      { guid: `https://www.xiaoyuzhoufm.com/episode/${eidA}` },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => clock }
    );
    expect(r1.status).toBe("unavailable");
    expect(r1.httpStatus).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Different eid within 2 minutes: blocked by global cooldown even with bypassCache
    clock += 30_000;
    const r2 = await fetchXiaoyuzhouEpisodeComments(
      { guid: `https://www.xiaoyuzhoufm.com/episode/${eidB}` },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => clock, bypassCache: true }
    );
    expect(r2.status).toBe("unavailable");
    expect(r2.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Same eid within 15 minutes with bypassCache: still blocked by per-eid cooldown
    clock += XIAOYUZHOU_COMMENTS_GLOBAL_COOLDOWN_MS + 1_000;
    const r3 = await fetchXiaoyuzhouEpisodeComments(
      { guid: `https://www.xiaoyuzhoufm.com/episode/${eidA}` },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => clock, bypassCache: true }
    );
    expect(r3.status).toBe("unavailable");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Different eid after 2-minute global cooldown expires: allowed to fetch
    const r4 = await fetchXiaoyuzhouEpisodeComments(
      { guid: `https://www.xiaoyuzhoufm.com/episode/${eidB}` },
      { fetchImpl: fetchMock as unknown as typeof fetch, now: () => clock }
    );
    expect(r4.status).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("caps concurrent outbound comment fetches to 2 across distinct eids", async () => {
    expect(XIAOYUZHOU_COMMENTS_MAX_CONCURRENCY).toBe(2);
    const eids = [
      "111111111111111111111111",
      "222222222222222222222222",
      "333333333333333333333333",
      "444444444444444444444444",
    ];
    let active = 0;
    let peak = 0;
    const resolvers: Array<() => void> = [];

    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          active += 1;
          if (active > peak) peak = active;
          resolvers.push(() => {
            active -= 1;
            resolve(
              fakeResponse(
                makeEpisodeHtml({
                  statusCode: 200,
                  episode: { eid: SAMPLE_EID, commentCount: 1 },
                  comments: [{ id: "c1", text: "hi", likeCount: 2, status: "NORMAL", author: { nickname: "U" } }],
                })
              )
            );
          });
        })
    );

    const promises = eids.map((eid) =>
      fetchXiaoyuzhouEpisodeComments(
        { guid: `https://www.xiaoyuzhoufm.com/episode/${eid}` },
        { fetchImpl: fetchMock as unknown as typeof fetch }
      )
    );

    await Promise.resolve();
    expect(peak).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    while (resolvers.length > 0 || active > 0) {
      const next = resolvers.shift();
      if (next) next();
      await new Promise((r) => setTimeout(r, 0));
    }

    const results = await Promise.all(promises);
    expect(peak).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(results.every((r) => r.status === "ok")).toBe(true);
  });
});

describe("ShowNote Xiaoyuzhou comments UI polish", () => {
  it("shows first 3 comments with expand button, hides 0 likes, and renders bottom note when expanded", () => {
    const comments = [1, 2, 3, 4, 5].map((n) => ({
      id: `c${n}`,
      author: `听友${n}`,
      text: `内容${n}`,
      likeCount: n === 1 ? 0 : n * 10,
      pinned: n === 1,
    }));

    const collapsed = renderXiaoyuzhouCommentsHtml({
      eid: SAMPLE_EID,
      episodeUrl: SAMPLE_EP_URL,
      status: "ok",
      totalCommentCount: 42,
      comments,
      expanded: false,
    });
    expect(collapsed).toContain("5 / 42 条");
    expect(collapsed).toContain("内容3");
    expect(collapsed).not.toContain("内容4");
    expect(collapsed).toContain("展开其余 2 条热评");
    expect(collapsed).not.toContain("赞 0");
    expect(collapsed).toContain("赞 20");
    expect(collapsed).not.toContain("仅展示小宇宙公开页面部分热评");

    const expanded = renderXiaoyuzhouCommentsHtml({
      eid: SAMPLE_EID,
      episodeUrl: SAMPLE_EP_URL,
      status: "ok",
      totalCommentCount: 42,
      comments,
      expanded: true,
    });
    expect(expanded).toContain("内容5");
    expect(expanded).toContain("收起热评");
    expect(expanded).toContain("仅展示小宇宙公开页面部分热评，完整讨论请到小宇宙查看");
  });

  it("renders empty state cleanly without extra boilerplate", () => {
    const html = renderXiaoyuzhouCommentsHtml({
      eid: SAMPLE_EID,
      episodeUrl: SAMPLE_EP_URL,
      status: "empty",
      comments: [],
    });
    expect(html).toContain('class="sn-comments__ext"');
    expect(html).toContain("暂无公开热评");
  });
});
describe("comment concurrency slot handoff", () => {
  beforeEach(() => {
    clearXiaoyuzhouCommentsCache();
  });

  it("transfers released slots in FIFO order and keeps newcomers within the limit", async () => {
    const ids = Array.from({ length: 8 }, (_, i) => String(i + 1).repeat(24));
    const started: string[] = [];
    const pending: Array<() => void> = [];
    let active = 0;
    let peak = 0;
    const fetchMock = vi.fn((url: string | URL | Request) => {
      started.push(String(url).split("/").pop() || "");
      return new Promise<Response>((resolve) => {
        active += 1;
        peak = Math.max(peak, active);
        pending.push(() => {
          active -= 1;
          resolve(fakeResponse(makeEpisodeHtml({
            statusCode: 200,
            episode: { eid: SAMPLE_EID, commentCount: 0 },
            comments: [],
          })));
        });
      });
    });
    const load = (id: string) =>
      fetchXiaoyuzhouEpisodeComments(
        { guid: "https://www.xiaoyuzhoufm.com/episode/" + id },
        { fetchImpl: fetchMock as unknown as typeof fetch }
      );

    const promises = ids.slice(0, 4).map(load);
    expect(started).toEqual(ids.slice(0, 2));
    for (let i = 0; i < pending.length; i += 1) {
      pending[i]();
      // Race a newcomer against the microtasks that resume the queued waiter.
      for (let j = 0; j < i % 5; j += 1) await Promise.resolve();
      const nextId = ids[promises.length];
      if (nextId) promises.push(load(nextId));
      await new Promise((r) => setTimeout(r, 0));
    }
    await Promise.all(promises);
    expect(peak).toBe(2);
    expect(started).toHaveLength(ids.length);
    expect(started.slice(0, 4)).toEqual(ids.slice(0, 4));
    expect(active).toBe(0);
  });
});
