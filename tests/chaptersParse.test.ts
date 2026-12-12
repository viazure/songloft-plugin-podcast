import { describe, expect, it } from "vitest";
import {
  extractShowNoteTimestamps,
  mergeEpisodeChapters,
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
