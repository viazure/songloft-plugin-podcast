import { describe, expect, it } from "vitest";
import {
  enrichEpisodeChaptersFromUrls,
  extractPodcastChaptersUrl,
  extractShowNoteTimestamps,
  fetchPodcastChaptersJson,
  mergeEpisodeChapters,
  parsePodcastChaptersJson,
  parsePodloveChapters,
  parseRssXml,
} from "../src/rss";

describe("parsePodloveChapters", () => {
  it("reads psc:chapter start/title attributes", () => {
    const xml = `
      <item>
        <title>Ep</title>
        <enclosure url="https://cdn.example.com/a.mp3" type="audio/mpeg"/>
        <psc:chapters>
          <psc:chapter start="00:00:00" title="Intro"/>
          <psc:chapter start="00:05:30" title="Main"/>
          <psc:chapter start="1:02:03" title="Outro"/>
        </psc:chapters>
      </item>`;
    expect(parsePodloveChapters(xml)).toEqual([
      { startSec: 0, title: "Intro" },
      { startSec: 330, title: "Main" },
      { startSec: 3723, title: "Outro" },
    ]);
  });

  it("dedupes by startSec and sorts ascending", () => {
    const xml = `
      <psc:chapters>
        <psc:chapter start="90" title="B"/>
        <psc:chapter start="30" title="A"/>
        <psc:chapter start="90" title="B2"/>
      </psc:chapters>`;
    expect(parsePodloveChapters(xml)).toEqual([
      { startSec: 30, title: "A" },
      { startSec: 90, title: "B" },
    ]);
  });
});

describe("extractShowNoteTimestamps", () => {
  it("requires at least two line-leading timestamps", () => {
    expect(extractShowNoteTimestamps("00:12 Opening remarks")).toBeUndefined();
    expect(
      extractShowNoteTimestamps("00:12 Opening\n01:30 Main topic\n")
    ).toEqual([
      { startSec: 12, title: "Opening" },
      { startSec: 90, title: "Main topic" },
    ]);
  });

  it("accepts common separators and strips trailing punctuation", () => {
    const note = `
00:00 - 开场。
05:00、中段！
1:02:03 — 收尾
`;
    expect(extractShowNoteTimestamps(note)).toEqual([
      { startSec: 0, title: "开场" },
      { startSec: 300, title: "中段" },
      { startSec: 3723, title: "收尾" },
    ]);
  });

  it("ignores mid-line times that are not chapter markers", () => {
    expect(
      extractShowNoteTimestamps("We met at 12:30 for coffee and left at 13:00.")
    ).toBeUndefined();
  });
});

describe("mergeEpisodeChapters + parseRssXml", () => {
  it("prefers Podlove over shownote on the same startSec", () => {
    const merged = mergeEpisodeChapters(
      [{ startSec: 0, title: "Podlove Intro" }],
      [
        { startSec: 0, title: "Note Intro" },
        { startSec: 60, title: "Note Two" },
      ]
    );
    expect(merged).toEqual([
      { startSec: 0, title: "Podlove Intro" },
      { startSec: 60, title: "Note Two" },
    ]);
  });

  it("attaches chapters onto parsed RSS items", () => {
    const xml = `<?xml version="1.0"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"
  xmlns:psc="http://podlove.org/simple-chapters">
  <channel>
    <title>Chapters Feed</title>
    <item>
      <title>With chapters</title>
      <guid>ch-1</guid>
      <enclosure url="https://cdn.example.com/ch.mp3" type="audio/mpeg"/>
      <description><![CDATA[
00:00 Intro
05:00 Body
      ]]></description>
      <psc:chapters>
        <psc:chapter start="00:00" title="PSC Intro"/>
        <psc:chapter start="10:00" title="PSC Later"/>
      </psc:chapters>
    </item>
  </channel>
</rss>`;
    const parsed = parseRssXml(xml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.notModified) return;
    const ep = parsed.channel.episodes[0];
    expect(ep.chapters).toEqual([
      { startSec: 0, title: "PSC Intro" },
      { startSec: 300, title: "Body" },
      { startSec: 600, title: "PSC Later" },
    ]);
  });
});

describe("extractPodcastChaptersUrl", () => {
  it("reads podcast:chapters url", () => {
    const xml = `<item>
      <podcast:chapters url="https://cdn.example.com/ep/chapters.json" type="application/json+chapters" />
      <enclosure url="https://cdn.example.com/a.mp3" type="audio/mpeg"/>
    </item>`;
    expect(extractPodcastChaptersUrl(xml)).toBe("https://cdn.example.com/ep/chapters.json");
  });

  it("ignores Podlove psc:chapters without url", () => {
    const xml = `<psc:chapters>
      <psc:chapter start="0" title="A"/>
    </psc:chapters>`;
    expect(extractPodcastChaptersUrl(xml)).toBeNull();
  });

  it("stores chaptersUrl on parsed items", () => {
    const xml = `<?xml version="1.0"?>
<rss version="2.0" xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    <title>Feed</title>
    <item>
      <title>Ep</title>
      <enclosure url="https://cdn.example.com/a.mp3" type="audio/mpeg"/>
      <podcast:chapters url="https://cdn.example.com/chapters.json" type="application/json+chapters" />
    </item>
  </channel>
</rss>`;
    const parsed = parseRssXml(xml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.notModified) return;
    expect(parsed.channel.episodes[0].chaptersUrl).toBe("https://cdn.example.com/chapters.json");
  });
});

describe("parsePodcastChaptersJson", () => {
  it("reads startTime + title", () => {
    expect(
      parsePodcastChaptersJson({
        version: "1.2.0",
        chapters: [
          { startTime: 0, title: "Intro" },
          { startTime: 90.4, title: "Main" },
        ],
      })
    ).toEqual([
      { startSec: 0, title: "Intro" },
      { startSec: 90, title: "Main" },
    ]);
  });

  it("accepts string body and clock startTime", () => {
    expect(
      parsePodcastChaptersJson(
        JSON.stringify({
          chapters: [
            { startTime: "00:01:00", title: "One" },
            { startTime: "5:00", title: "Five" },
          ],
        })
      )
    ).toEqual([
      { startSec: 60, title: "One" },
      { startSec: 300, title: "Five" },
    ]);
  });

  it("returns undefined for garbage", () => {
    expect(parsePodcastChaptersJson("not-json")).toBeUndefined();
    expect(parsePodcastChaptersJson({ chapters: [] })).toBeUndefined();
  });
});

describe("fetchPodcastChaptersJson + enrich", () => {
  it("fetches JSON and merges over inline chapters", async () => {
    const fetchImpl = async () =>
      ({
        ok: true,
        text: async () =>
          JSON.stringify({
            chapters: [
              { startTime: 0, title: "JSON Intro" },
              { startTime: 120, title: "JSON Two" },
            ],
          }),
      }) as Response;

    const remote = await fetchPodcastChaptersJson("https://cdn.example.com/c.json", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      timeoutMs: 1000,
    });
    expect(remote).toEqual([
      { startSec: 0, title: "JSON Intro" },
      { startSec: 120, title: "JSON Two" },
    ]);

    const enriched = await enrichEpisodeChaptersFromUrls(
      [
        {
          title: "Ep",
          guid: "1",
          pubDate: null,
          pubDateMs: null,
          durationSec: null,
          coverUrl: null,
          enclosure: { url: "https://cdn.example.com/a.mp3", type: "audio/mpeg" },
          description: null,
          chapters: [
            { startSec: 0, title: "Inline Intro" },
            { startSec: 60, title: "Inline Only" },
          ],
          chaptersUrl: "https://cdn.example.com/c.json",
        },
      ],
      { fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs: 1000 }
    );
    expect(enriched[0].chapters).toEqual([
      { startSec: 0, title: "JSON Intro" },
      { startSec: 60, title: "Inline Only" },
      { startSec: 120, title: "JSON Two" },
    ]);
  });

  it("keeps inline chapters when fetch fails", async () => {
    const fetchImpl = async () => {
      throw new Error("network");
    };
    const enriched = await enrichEpisodeChaptersFromUrls(
      [
        {
          title: "Ep",
          guid: "1",
          pubDate: null,
          pubDateMs: null,
          durationSec: null,
          coverUrl: null,
          enclosure: { url: "https://cdn.example.com/a.mp3", type: "audio/mpeg" },
          description: null,
          chapters: [{ startSec: 0, title: "A" }, { startSec: 10, title: "B" }],
          chaptersUrl: "https://cdn.example.com/missing.json",
        },
      ],
      { fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs: 100 }
    );
    expect(enriched[0].chapters).toEqual([
      { startSec: 0, title: "A" },
      { startSec: 10, title: "B" },
    ]);
  });

  it("dedupes the same chaptersUrl across episodes", async () => {
    let hits = 0;
    const fetchImpl = async () => {
      hits += 1;
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            chapters: [
              { startTime: 0, title: "Shared" },
              { startTime: 30, title: "Shared Two" },
            ],
          }),
      } as Response;
    };
    const base = {
      title: "Ep",
      guid: "1",
      pubDate: null as string | null,
      pubDateMs: null as number | null,
      durationSec: null as number | null,
      coverUrl: null as string | null,
      enclosure: { url: "https://cdn.example.com/a.mp3", type: "audio/mpeg" },
      description: null as string | null,
      chaptersUrl: "https://cdn.example.com/shared.json",
    };
    await enrichEpisodeChaptersFromUrls(
      [
        { ...base, guid: "1", enclosure: { url: "https://cdn.example.com/a.mp3", type: "audio/mpeg" } },
        { ...base, guid: "2", enclosure: { url: "https://cdn.example.com/b.mp3", type: "audio/mpeg" } },
      ],
      { fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs: 1000 }
    );
    expect(hits).toBe(1);
  });
});
