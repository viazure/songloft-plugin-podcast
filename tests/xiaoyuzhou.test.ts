import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  classifyXiaoyuzhouUrl,
  extractXiaoyuzhouEid,
  fetchSubscriptionSource,
  parseXiaoyuzhouPodcastPage,
  xiaoyuzhouEpisodeGuid,
  xiaoyuzhouFallbackRssUrl,
  subscriptionSourceUrl,
} from "../src/xiaoyuzhou";
import {
  addSubscription,
  refreshSubscription,
  __resetRefreshJobsForTests,
} from "../src/refresh";
import { loadSubscriptions, getSubscription } from "../src/store";

const PID = "682c566cc7c5f17595635a2c";
const EID_1 = "61dc633219e8465da2f8f52b";
const EID_2 = "61dc633219e8465da2f8f52c";
const EID_3 = "61dc633219e8465da2f8f52d";
const PODCAST_URL = "https://www.xiaoyuzhoufm.com/podcast/" + PID;
const NORMALIZED_PODCAST_URL = "https://xiaoyuzhoufm.com/podcast/" + PID;
const EPISODE_URL = "https://www.xiaoyuzhoufm.com/episode/" + EID_1;
const FALLBACK_URL = xiaoyuzhouFallbackRssUrl(PID);

function nextHtml(pageProps: unknown): string {
  return (
    '<!doctype html><html><script id="__NEXT_DATA__" type="application/json">' +
    JSON.stringify({ props: { pageProps } }) +
    "</script></html>"
  );
}

function makePodcastHtml(
  episodes: Array<Record<string, unknown>>,
  extra: Record<string, unknown> = {}
): string {
  return nextHtml({
    podcast: {
      pid: PID,
      title: "半拿铁·周刊",
      author: "半拿铁",
      description: "商业科技周刊",
      episodeCount: 62,
      image: { picUrl: "https://image.xyzcdn.net/pod.jpg" },
      episodes,
      ...extra,
    },
  });
}

function makeEp(eid: string, title: string, extra: Record<string, unknown> = {}) {
  return {
    eid,
    pid: PID,
    title,
    pubDate: "2026-12-20T00:00:00.000Z",
    duration: 1800,
    enclosure: { url: `https://media.xyzcdn.net/${eid}.m4a` },
    media: { mimeType: "audio/mp4", size: 123456 },
    description: "单集简介",
    ...extra,
  };
}

function makeRssgenXml(
  items: Array<{ title: string; guid?: string; link?: string; enclosureUrl: string }>
): string {
  const body = items
    .map(
      (it) => `<item>
  <title>${it.title}</title>
  ${it.guid ? `<guid>${it.guid}</guid>` : ""}
  ${it.link ? `<link>${it.link}</link>` : ""}
  <pubDate>Sun, 20 Dec 2026 00:00:00 GMT</pubDate>
  <enclosure url="${it.enclosureUrl}" type="audio/mp4"/>
  <description>备源简介</description>
</item>`
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>半拿铁·周刊</title>
  <description>商业科技周刊</description>
  ${body}
</channel></rss>`;
}

function installStorage() {
  const bag: Record<string, unknown> = {};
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
  };
}

beforeEach(() => {
  installStorage();
  __resetRefreshJobsForTests();
});

describe("xiaoyuzhou URL classification & eid extraction", () => {
  it("recognizes podcast and episode pages only; ignores other paths and rssgen", () => {
    expect(classifyXiaoyuzhouUrl(PODCAST_URL)).toEqual({
      kind: "podcast",
      pid: PID,
      canonicalUrl: PODCAST_URL,
    });
    expect(classifyXiaoyuzhouUrl("https://xiaoyuzhoufm.com/podcast/" + PID + "/")).toEqual({
      kind: "podcast",
      pid: PID,
      canonicalUrl: PODCAST_URL,
    });
    expect(classifyXiaoyuzhouUrl(EPISODE_URL)).toEqual({
      kind: "episode",
      eid: EID_1,
    });
    expect(classifyXiaoyuzhouUrl("https://www.xiaoyuzhoufm.com/")).toBeNull();
    expect(classifyXiaoyuzhouUrl("https://www.xiaoyuzhoufm.com/user/123")).toBeNull();
    expect(classifyXiaoyuzhouUrl(FALLBACK_URL)).toBeNull();
    expect(classifyXiaoyuzhouUrl("https://example.com/podcast/" + PID)).toBeNull();
  });

  it("extracts 24-hex eid from bare id, canonical url, non-www url, and query url", () => {
    expect(extractXiaoyuzhouEid(EID_1)).toBe(EID_1);
    expect(extractXiaoyuzhouEid("https://www.xiaoyuzhoufm.com/episode/" + EID_1)).toBe(EID_1);
    expect(extractXiaoyuzhouEid("https://xiaoyuzhoufm.com/episode/" + EID_1 + "?s=1")).toBe(EID_1);
    expect(extractXiaoyuzhouEid("not-an-eid")).toBeNull();
  });
});

describe("xiaoyuzhou primary parsing", () => {
  it("maps episodes with unified episode URL guid and skips private/no-audio items", () => {
    const html = makePodcastHtml([
      makeEp(EID_1, "公开单集"),
      makeEp(EID_2, "私有单集", { isPrivateMedia: true }),
      { eid: EID_3, pid: PID, title: "无音频单集" },
    ]);
    const parsed = parseXiaoyuzhouPodcastPage(html);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.channel.episodes).toHaveLength(1);
    expect(parsed.channel.episodes[0].guid).toBe(xiaoyuzhouEpisodeGuid(EID_1));
    expect(parsed.channel.skippedNonAudio).toBe(2);
  });

  it("keeps non-xiaoyuzhou HTML failing as non-RSS", async () => {
    const fetchImpl = (async () =>
      new Response("<html><body>Hello</body></html>", { status: 200 })) as typeof fetch;
    const res = await fetchSubscriptionSource("https://example.com/page.html", fetchImpl);
    expect(res.ok).toBe(false);
  });
});

describe("xiaoyuzhou primary + rssgen fallback contract", () => {
  it("subscribes via episode page, canonicalizes to podcast URL, and deduplicates", async () => {
    const epHtml = nextHtml({ episode: { eid: EID_1, pid: PID, podcast: { pid: PID } } });
    const podHtml = makePodcastHtml([makeEp(EID_1, "第一集")]);
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes("/episode/")) return new Response(epHtml, { status: 200 });
      if (u.includes("/podcast/" + PID)) {
        return new Response(podHtml, { status: 200, headers: { etag: '"xyz-v1"' } });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const r1 = await addSubscription(EPISODE_URL, { fetchImpl });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.subscription.url).toBe(NORMALIZED_PODCAST_URL);
    expect(r1.subscription.rssEtag).toBe('"xyz-v1"');
    expect(r1.subscription.episodes[0].guid).toBe(xiaoyuzhouEpisodeGuid(EID_1));

    const r2 = await addSubscription(PODCAST_URL, { fetchImpl });
    expect(r2.ok).toBe(true);
    expect(r2.already).toBe(true);
    expect(await loadSubscriptions()).toHaveLength(1);
  });

  it("supports primary ETag 304 without calling rssgen fallback", async () => {
    const podHtml = makePodcastHtml([makeEp(EID_1, "第一集")]);
    let seenIfNoneMatch: string | null = null;
    let calledFallback = false;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input);
      if (u.includes("rssgen.podwise.ai")) {
        calledFallback = true;
        return new Response("nope", { status: 500 });
      }
      const headers = (init && init.headers) as Record<string, string> | undefined;
      if (headers && headers["If-None-Match"]) {
        seenIfNoneMatch = headers["If-None-Match"];
        return new Response(null, { status: 304, headers: { etag: '"xyz-v1"' } });
      }
      return new Response(podHtml, { status: 200, headers: { etag: '"xyz-v1"' } });
    }) as typeof fetch;

    const added = await addSubscription(PODCAST_URL, { fetchImpl });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    const refreshed = await refreshSubscription(added.subscription.id, { fetchImpl });
    expect(refreshed.ok).toBe(true);
    if (!refreshed.ok) return;
    expect(refreshed.notModified).toBe(true);
    expect(seenIfNoneMatch).toBe('"xyz-v1"');
    expect(calledFallback).toBe(false);
  });

  it("falls back to rssgen on 403, preserves sub.url/id/etag, and deduplicates same guid", async () => {
    const podHtml = makePodcastHtml([makeEp(EID_1, "第一集")]);
    const rssXml = makeRssgenXml([
      {
        title: "第一集",
        // Deliberately non-www + query to verify EID normalization
        guid: "https://xiaoyuzhoufm.com/episode/" + EID_1 + "?from=rssgen",
        enclosureUrl: `https://media.xyzcdn.net/${EID_1}.m4a`,
      },
      {
        title: "第二集",
        // Missing <guid>, only <link>
        link: "https://www.xiaoyuzhoufm.com/episode/" + EID_2,
        enclosureUrl: `https://media.xyzcdn.net/${EID_2}.m4a`,
      },
    ]);

    let mode: "primary" | "403" = "primary";
    let fallbackCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes("rssgen.podwise.ai")) {
        fallbackCalls += 1;
        return new Response(rssXml, {
          status: 200,
          headers: { etag: '"rssgen-should-not-stick"', "last-modified": "Mon, 21 Dec 2026 00:00:00 GMT" },
        });
      }
      if (mode === "primary") {
        return new Response(podHtml, {
          status: 200,
          headers: { etag: '"primary-etag"', "last-modified": "Sun, 20 Dec 2026 00:00:00 GMT" },
        });
      }
      return new Response("forbidden", { status: 403 });
    }) as typeof fetch;

    const added = await addSubscription(PODCAST_URL, { fetchImpl });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const origId = added.subscription.id;
    const origUrl = added.subscription.url;

    mode = "403";
    const refreshed = await refreshSubscription(origId, { fetchImpl });
    expect(refreshed.ok).toBe(true);
    if (!refreshed.ok) return;
    expect(fallbackCalls).toBe(1);
    expect(refreshed.subscription.id).toBe(origId);
    expect(refreshed.subscription.url).toBe(origUrl);
    expect(refreshed.subscription.rssEtag).toBe('"primary-etag"');
    expect(refreshed.subscription.rssLastModified).toBe("Sun, 20 Dec 2026 00:00:00 GMT");
    expect(refreshed.subscription.episodes).toHaveLength(2);
    const guids = refreshed.subscription.episodes.map((e) => e.guid).sort();
    expect(guids).toEqual([xiaoyuzhouEpisodeGuid(EID_1), xiaoyuzhouEpisodeGuid(EID_2)].sort());
  });

  it("falls back to rssgen on 5xx, parse failure, and abnormal 0 episodes", async () => {
    const rssXml = makeRssgenXml([
      {
        title: "备源单集",
        guid: xiaoyuzhouEpisodeGuid(EID_1),
        enclosureUrl: `https://media.xyzcdn.net/${EID_1}.m4a`,
      },
    ]);
    const cases: Array<() => Response> = [
      () => new Response("bad gateway", { status: 502 }),
      () => new Response("<html><body>no next data</body></html>", { status: 200 }),
      () => new Response(makePodcastHtml([], { episodeCount: 62 }), { status: 200 }),
    ];
    for (const primaryResp of cases) {
      let fallbackCount = 0;
      const fetchImpl = (async (input: RequestInfo | URL) => {
        if (String(input).includes("rssgen.podwise.ai")) {
          fallbackCount += 1;
          return new Response(rssXml, { status: 200 });
        }
        return primaryResp();
      }) as typeof fetch;

      const res = await fetchSubscriptionSource(PODCAST_URL, fetchImpl);
      expect(res.ok).toBe(true);
      expect(fallbackCount).toBe(1);
      if (res.ok && !res.notModified) {
        expect(res.etag).toBeNull();
        expect(res.channel.episodes[0].guid).toBe(xiaoyuzhouEpisodeGuid(EID_1));
      }
    }
  });

  it("does NOT fall back to rssgen on explicit 404 or single-episode fetch failure", async () => {
    let fallbackCount = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (String(input).includes("rssgen.podwise.ai")) {
        fallbackCount += 1;
        return new Response("should not be called", { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const rPod = await fetchSubscriptionSource(PODCAST_URL, fetchImpl);
    expect(rPod.ok).toBe(false);
    expect(fallbackCount).toBe(0);

    const rEp = await fetchSubscriptionSource(EPISODE_URL, fetchImpl);
    expect(rEp.ok).toBe(false);
    expect(fallbackCount).toBe(0);
  });

  it("preserves local episodes and records lastError when both primary and fallback fail", async () => {
    const podHtml = makePodcastHtml([makeEp(EID_1, "已收录单集")]);
    let failAll = false;
    const fetchImpl = (async () => {
      if (failAll) return new Response("error", { status: 503 });
      return new Response(podHtml, { status: 200 });
    }) as typeof fetch;

    const added = await addSubscription(PODCAST_URL, { fetchImpl });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    failAll = true;
    const refreshed = await refreshSubscription(added.subscription.id, { fetchImpl });
    expect(refreshed.ok).toBe(false);
    const stored = await getSubscription(added.subscription.id);
    expect(stored).not.toBeNull();
    expect(stored!.episodes).toHaveLength(1);
    expect(stored!.episodes[0].guid).toBe(xiaoyuzhouEpisodeGuid(EID_1));
    expect(stored!.lastError).toBeTruthy();
  });

  it("does not silently migrate an existing manual rssgen subscription", async () => {
    const rssXml = makeRssgenXml([
      {
        title: "手动 rssgen 单集",
        guid: xiaoyuzhouEpisodeGuid(EID_1),
        enclosureUrl: `https://media.xyzcdn.net/${EID_1}.m4a`,
      },
    ]);
    let hitXiaoyuzhou = false;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (String(input).includes("xiaoyuzhoufm.com")) hitXiaoyuzhou = true;
      return new Response(rssXml, { status: 200 });
    }) as typeof fetch;

    const added = await addSubscription(FALLBACK_URL, { fetchImpl });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.subscription.url).toBe(FALLBACK_URL);
    expect(hitXiaoyuzhou).toBe(false);
  });
});


describe("subscription source address", () => {
  it("maps a stored Xiaoyuzhou episode URL to the podcast page and leaves other URLs alone", async () => {
    const epHtml = nextHtml({ episode: { eid: EID_1, pid: PID, podcast: { pid: PID } } });
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes("/episode/")) return new Response(epHtml, { status: 200 });
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
    await expect(subscriptionSourceUrl(EPISODE_URL, fetchImpl)).resolves.toBe(NORMALIZED_PODCAST_URL);
    await expect(subscriptionSourceUrl(NORMALIZED_PODCAST_URL, fetchImpl)).resolves.toBe(NORMALIZED_PODCAST_URL);
    await expect(subscriptionSourceUrl("https://example.com/feed.xml", fetchImpl)).resolves.toBe(
      "https://example.com/feed.xml"
    );
  });
});

describe("Xiaoyuzhou chapter extraction", () => {
  it("extracts chapters from full untruncated description and shownotes in primary parse", () => {
    const longPrefix = "前情提要：".repeat(1300); // > 6000 chars before timestamps
    const html = nextHtml({
      podcast: {
        pid: PID,
        title: "带章节的节目",
        episodes: [
          {
            eid: EID_1,
            title: "长文带时间轴",
            duration: 3600,
            enclosure: { url: "https://media.xyzcdn.net/long.m4a" },
            description: `${longPrefix}\n01:43 羽绒市场\n29:03 鲍鱼产业\n01:02:09 奶龙奶蛙`,
          },
          {
            eid: EID_2,
            title: "HTML shownotes 带时间轴",
            duration: 1800,
            enclosure: { url: "https://media.xyzcdn.net/html.m4a" },
            shownotes: "<p>00:10 开场</p><p>12:34 正题</p>",
            description: "简短描述无时间轴",
          },
        ],
      },
    });
    const parsed = parseXiaoyuzhouPodcastPage(html);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.channel.episodes[0].chapters).toEqual([
      { startSec: 103, title: "羽绒市场" },
      { startSec: 1743, title: "鲍鱼产业" },
      { startSec: 3729, title: "奶龙奶蛙" },
    ]);
    expect(parsed.channel.episodes[1].chapters).toEqual([
      { startSec: 10, title: "开场" },
      { startSec: 754, title: "正题" },
    ]);
  });

  it("also preserves chapters when falling back to rssgen", async () => {
    const fallbackXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>备源节目</title>
<item>
  <title>备源带时间轴</title>
  <guid>https://www.xiaoyuzhoufm.com/episode/${EID_1}</guid>
  <description><![CDATA[00:15 导语
10:30 主体讨论]]></description>
  <enclosure url="https://media.xyzcdn.net/fb.m4a" type="audio/mp4" />
</item>
</channel></rss>`;
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("xiaoyuzhoufm.com")) return new Response("Forbidden", { status: 403 });
      return new Response(fallbackXml, { status: 200 });
    }) as unknown as typeof fetch;

    const res = await fetchSubscriptionSource(NORMALIZED_PODCAST_URL, fetchImpl, {
      enrichChapters: false,
    });
    expect(res.ok).toBe(true);
    if (!res.ok || res.notModified || !res.channel) return;
    expect(res.channel.episodes[0].chapters).toEqual([
      { startSec: 15, title: "导语" },
      { startSec: 630, title: "主体讨论" },
    ]);
  });
});
