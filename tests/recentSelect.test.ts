import { describe, expect, it } from "vitest";
import { dedupeRecentRows, selectRecentRows } from "../src/recentSelect";

type Ep = { title: string; pubDateMs: number | null };

function source(id: string, updatedAt: number, episodes: Ep[]) {
  return { id, url: `https://example.com/${id}.xml`, title: id, updatedAt, episodes };
}

const sortMsOf = (ep: Ep, sub: { updatedAt: number }) => ep.pubDateMs ?? sub.updatedAt;

describe("selectRecentRows", () => {
  it("returns the newest N across all subscriptions, newest first", () => {
    const subs = [
      source("a", 1, [
        { title: "a-old", pubDateMs: 100 },
        { title: "a-new", pubDateMs: 900 },
      ]),
      source("b", 2, [
        { title: "b-mid", pubDateMs: 500 },
        { title: "b-newest", pubDateMs: 1000 },
      ]),
    ];
    const rows = selectRecentRows(subs, 3, sortMsOf);
    expect(rows.map((r) => r.episode.title)).toEqual(["b-newest", "a-new", "b-mid"]);
    expect(rows.every((r) => r.feedUrl.startsWith("https://example.com/"))).toBe(true);
  });

  it("matches a full sort + slice on the same fixtures", () => {
    const subs = [
      source("a", 7, Array.from({ length: 50 }, (_, i) => ({ title: `a${i}`, pubDateMs: i * 10 }))),
      source("b", 3, Array.from({ length: 50 }, (_, i) => ({ title: `b${i}`, pubDateMs: i * 10 + 5 }))),
      source("c", 99, Array.from({ length: 50 }, (_, i) => ({ title: `c${i}`, pubDateMs: null }))),
    ];
    const all = [];
    for (const s of subs) for (const ep of s.episodes) all.push({ ep, s, sortMs: sortMsOf(ep, s) });
    const expected = all
      .map((x, order) => ({ ...x, order }))
      .sort((a, b) => (b.sortMs - a.sortMs) || (a.order - b.order))
      .slice(0, 40)
      .map((x) => x.ep.title);

    const actual = selectRecentRows(subs, 40, sortMsOf).map((r) => r.episode.title);
    expect(actual).toEqual(expected);
  });

  it("keeps tie-breaking stable by discovery order (earlier subscription wins)", () => {
    const subs = [
      source("first", 0, [{ title: "first-tie", pubDateMs: 500 }]),
      source("second", 0, [{ title: "second-tie", pubDateMs: 500 }]),
    ];
    const rows = selectRecentRows(subs, 5, sortMsOf);
    expect(rows.map((r) => r.episode.title)).toEqual(["first-tie", "second-tie"]);
  });

  it("carries the subscription identity needed by the response", () => {
    const rows = selectRecentRows([source("abc", 1, [{ title: "e", pubDateMs: 5 }])], 1, sortMsOf);
    expect(rows[0]).toMatchObject({
      subscriptionId: "abc",
      feedUrl: "https://example.com/abc.xml",
      showTitle: "abc",
    });
  });

  it("handles empty, zero-limit and malformed input without throwing", () => {
    expect(selectRecentRows([], 40, sortMsOf)).toEqual([]);
    expect(selectRecentRows([source("a", 1, [{ title: "e", pubDateMs: 1 }])], 0, sortMsOf)).toEqual(
      []
    );
    expect(
      selectRecentRows(
        [{ id: "x", url: "u", title: "t", updatedAt: 0, episodes: undefined as unknown as Ep[] }],
        5,
        sortMsOf
      )
    ).toEqual([]);
  });

  it("keeps only `limit` rows even when a subscription is deep", () => {
    const deep = source(
      "deep",
      0,
      Array.from({ length: 200 }, (_, i) => ({ title: `e${i}`, pubDateMs: i }))
    );
    const rows = selectRecentRows([deep], 40, sortMsOf);
    expect(rows).toHaveLength(40);
    expect(rows[0].episode.title).toBe("e199");
    expect(rows[39].episode.title).toBe("e160");
  });
});

describe("dedupeRecentRows", () => {
  it("keeps one row when two feeds carry the same enclosure leaf", () => {
    const rows = selectRecentRows(
      [
        {
          id: "http",
          url: "http://keychange.xyz/feed/audio.xml",
          title: "周末变奏 Key Change",
          updatedAt: 1,
          episodes: [
            {
              title: "孙晓凡：在日常的细流中，拼贴不宏大的爱",
              guid: "http://keychange.xyz/episodes/xiaofan-not-grand-love-interview",
              enclosureUrl: "https://r.typlog.com/token/keychangefm/8203887421_240255.mp3",
              pubDateMs: 1000,
            },
          ],
        },
        {
          id: "https",
          url: "https://keychange.xyz/feed/audio.xml",
          title: "周末变奏 Key Change",
          updatedAt: 2,
          episodes: [
            {
              title: "孙晓凡：在日常的细流中，拼贴不宏大的爱",
              guid: "http://keychange.xyz/episodes/xiaofan-not-grand-love-interview",
              enclosureUrl: "https://r.typlog.com/token2/keychangefm/8203887421_240255.mp3?x=1",
              pubDateMs: 1000,
            },
          ],
        },
      ],
      10,
      (ep) => ep.pubDateMs ?? 0
    );
    expect(rows).toHaveLength(2);
    expect(dedupeRecentRows(rows)).toHaveLength(1);
    expect(dedupeRecentRows(rows)[0].subscriptionId).toBe("http");
  });

  it("collapses same-show clones that only differ by guid and enclosure", () => {
    const rows = [
      {
        feedUrl: "https://catcher.fm/feed.xml",
        subscriptionId: "a",
        showTitle: "天才捕手FM-最带劲的职业故事",
        sortMs: 2,
        episode: {
          title: "最近半年，我被播客吓到了",
          guid: "guid-1",
          enclosureUrl: "https://cdn1.example/one.mp3",
          pubDateMs: 1000,
          durationSec: 240,
        },
      },
      {
        feedUrl: "https://www.xiaoyuzhoufm.com/podcast/catcher",
        subscriptionId: "b",
        showTitle: "天才捕手FM-最带劲的职业故事",
        sortMs: 1,
        episode: {
          title: "最近半年，我被播客吓到了",
          guid: "guid-2",
          enclosureUrl: "https://cdn2.example/two.mp3",
          pubDateMs: 1000,
          durationSec: 240,
        },
      },
    ];
    const out = dedupeRecentRows(rows);
    expect(out).toHaveLength(1);
    expect(out[0].subscriptionId).toBe("a");
  });

  it("collapses same-show same-title clones even when duration is missing on one row", () => {
    const rows = [
      {
        feedUrl: "https://keychange.xyz/feed/audio.xml",
        subscriptionId: "a",
        showTitle: "周末变奏 Key Change",
        sortMs: 2,
        episode: {
          title: "Ezra Collective: 爵士乐里生长出灵魂的圣殿",
          guid: "g-1",
          enclosureUrl: "https://cdn1.example/one.mp3",
          pubDateMs: 1000,
          durationSec: 3534,
        },
      },
      {
        feedUrl: "https://keychange.xyz/feed/audio.xml",
        subscriptionId: "a",
        showTitle: "周末变奏 Key Change",
        sortMs: 1,
        episode: {
          title: "Ezra Collective: 爵士乐里生长出灵魂的圣殿",
          guid: "g-2",
          enclosureUrl: "https://cdn2.example/two.mp3",
          pubDateMs: 1001,
          durationSec: null,
        },
      },
    ];
    expect(dedupeRecentRows(rows)).toHaveLength(1);
  });

  it("keeps same-show same-title episodes on different days", () => {
    const rows = [
      {
        feedUrl: "https://news.example/feed.xml",
        subscriptionId: "a",
        showTitle: "每日新闻",
        sortMs: 2,
        episode: {
          title: "每日新闻",
          guid: "g-today",
          enclosureUrl: "https://cdn.example/today.mp3",
          pubDateMs: Date.UTC(2026, 11, 9),
          durationSec: 1800,
        },
      },
      {
        feedUrl: "https://news.example/feed.xml",
        subscriptionId: "a",
        showTitle: "每日新闻",
        sortMs: 1,
        episode: {
          title: "每日新闻",
          guid: "g-yesterday",
          enclosureUrl: "https://cdn.example/yesterday.mp3",
          pubDateMs: Date.UTC(2026, 11, 8),
          durationSec: 1800,
        },
      },
    ];
    expect(dedupeRecentRows(rows)).toHaveLength(2);
  });
});
