import { beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { previewChannel, __resetPreviewCacheForTests } from "../src/preview";
import { prepareEpisode } from "../src/prepare";
import {
  loadSubscriptions,
  upsertProgress,
  loadAllProgress,
  recordHistory,
  loadHistory,
} from "../src/store";
import { feedIdFromUrl } from "../src/hash";
import { episodeDedupKey } from "../src/dedup";
import { xiaoyuzhouEpisodeGuid } from "../src/xiaoyuzhou";

const FEED = "https://example.com/preview.xml";
const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel>
<title>Preview Show</title>
<itunes:author xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">Host</itunes:author>
<description>简介</description>
<item>
  <title>试听集</title>
  <guid>g-preview</guid>
  <enclosure url="https://cdn.example.com/preview.mp3" type="audio/mpeg"/>
  <description>单集说明</description>
</item>
</channel></rss>`;

const PID = "5e280fac418a84a0461fb100";
const EID = "61dc633219e8465da2f8f52b";

function nextHtml(pageProps: unknown): string {
  return (
    '<html><script id="__NEXT_DATA__" type="application/json">' +
    JSON.stringify({ props: { pageProps } }) +
    "</script></html>"
  );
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
  __resetPreviewCacheForTests();
});

describe("unsubscribed channel preview", () => {
  it("loads a public RSS channel without writing subscriptions", async () => {
    const fetchImpl = (async () => new Response(RSS, { status: 200 })) as typeof fetch;
    const result = await previewChannel(FEED, { fetchImpl });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.channel.title).toBe("Preview Show");
    expect(result.channel.subscribed).toBe(false);
    expect(result.channel.episodes[0].guid).toBe("g-preview");
    expect(result.channel.episodes[0].enclosureUrl).toBe("https://cdn.example.com/preview.mp3");
    expect(await loadSubscriptions()).toHaveLength(0);
  });

  it("previews a Xiaoyuzhou episode page as its podcast page with unified guid", async () => {
    const podcast = nextHtml({
      podcast: {
        pid: PID,
        title: "声波飞行员",
        author: "声波飞行员",
        description: "节目简介",
        image: { picUrl: "https://image.xyzcdn.net/cover.jpg" },
        episodes: [
          {
            eid: EID,
            pid: PID,
            title: "第一集",
            enclosure: { url: "https://media.xyzcdn.net/" + EID + ".m4a" },
            media: { mimeType: "audio/mp4" },
          },
        ],
      },
    });
    const episode = nextHtml({ episode: { eid: EID, pid: PID, podcast: { pid: PID } } });
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/episode/")) return new Response(episode, { status: 200 });
      if (url.includes("/podcast/" + PID)) return new Response(podcast, { status: 200 });
      return new Response("no", { status: 404 });
    }) as typeof fetch;
    const result = await previewChannel("https://www.xiaoyuzhoufm.com/episode/" + EID, {
      fetchImpl,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.channel.url).toBe("https://xiaoyuzhoufm.com/podcast/" + PID);
    expect(result.channel.episodes[0].guid).toBe(xiaoyuzhouEpisodeGuid(EID));
    expect(await loadSubscriptions()).toHaveLength(0);
  });

  it("prepares a preview episode by feedUrl without creating a subscription", async () => {
    const fetchImpl = (async () => new Response(RSS, { status: 200 })) as typeof fetch;
    const preview = await previewChannel(FEED, { fetchImpl });
    expect(preview.ok).toBe(true);
    const created: Array<{ dedupKey?: string; sourceData?: string }> = [];
    const songsApi = {
      async create(songs: Array<{ dedupKey?: string; sourceData?: string }>) {
        created.push(...songs);
        return [{ id: 77 }];
      },
    };
    const prepared = await prepareEpisode(
      { feedUrl: FEED, guid: "g-preview" },
      songsApi as never
    );
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.songId).toBe(77);
    expect(await loadSubscriptions()).toHaveLength(0);
    const expected = episodeDedupKey(
      feedIdFromUrl(FEED),
      "g-preview",
      "https://cdn.example.com/preview.mp3"
    );
    expect(prepared.episode.dedupKey).toBe(expected);
    const source = JSON.parse(created[0].sourceData || "{}");
    expect(source.feedUrl).toBe("https://example.com/preview.xml");
    expect(source.guid).toBe("g-preview");
    expect(source.enclosureUrl).toBe("https://cdn.example.com/preview.mp3");
  });

  it("records progress and history for an unsubscribed feedUrl", async () => {
    const saved = await upsertProgress({
      feedUrl: FEED,
      guid: "g-preview",
      positionSec: 42,
      durationSec: 100,
    });
    expect(saved.positionSec).toBe(42);
    const progress = await loadAllProgress();
    expect(progress.some((p) => p.guid === "g-preview" && p.positionSec === 42)).toBe(true);
    await recordHistory({
      feedUrl: FEED,
      guid: "g-preview",
      title: "试听集",
      showTitle: "Preview Show",
      positionSec: 42,
    });
    const history = await loadHistory();
    expect(
      history.some((h) => h.guid === "g-preview" && h.feedUrl.includes("example.com/preview.xml"))
    ).toBe(true);
    expect(await loadSubscriptions()).toHaveLength(0);
  });

  it("opens preview from a search result row and keeps the subscribe button", () => {
    const subs = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    const preview = fs.readFileSync(
      path.join(process.cwd(), "ui/views/channel-preview.js"),
      "utf8"
    );
    expect(subs).toMatch(/openChannelPreview/);
    expect(subs).toMatch(/data-search-subscribe/);
    expect(preview).toMatch(/previewSubscribe/);
    expect(preview).toMatch(/channel-dialog/);
    expect(preview).not.toMatch(/取消订阅/);
    expect(preview).not.toMatch(/channelSkipPanel/);
  });
});
