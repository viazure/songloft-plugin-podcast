import { describe, expect, it } from "vitest";
import {
  linkifyShowNoteTimestamps,
  parseShowNoteClock,
} from "../ui/lib/showNoteTimestamps.js";

describe("parseShowNoteClock", () => {
  it("parses MM:SS and H:MM:SS", () => {
    expect(parseShowNoteClock("0:00")).toBe(0);
    expect(parseShowNoteClock("1:02")).toBe(62);
    expect(parseShowNoteClock("12:34")).toBe(12 * 60 + 34);
    expect(parseShowNoteClock("1:02:03")).toBe(3723);
  });

  it("rejects invalid clocks", () => {
    expect(parseShowNoteClock("")).toBeNull();
    expect(parseShowNoteClock("abc")).toBeNull();
    expect(parseShowNoteClock("1:60")).toBeNull();
    expect(parseShowNoteClock("1:02:60")).toBeNull();
  });
});

describe("linkifyShowNoteTimestamps", () => {
  it("wraps clocks in text nodes with data-sn-chapter buttons", () => {
    const html = linkifyShowNoteTimestamps("<p>Intro 0:00 then Main 12:34 end</p>");
    expect(html).toContain('data-sn-chapter="0"');
    expect(html).toContain('data-sn-chapter="754"');
    expect(html).toContain('class="sn-time"');
    expect(html).toMatch(/<button type="button" class="sn-time" data-sn-chapter="0">0:00<\/button>/);
    expect(html).toMatch(
      /<button type="button" class="sn-time" data-sn-chapter="754">12:34<\/button>/
    );
  });

  it("does not rewrite clocks inside tag attributes", () => {
    const html = linkifyShowNoteTimestamps('<img alt="shot at 12:34" src="x.jpg" /><p>1:00</p>');
    expect(html).toContain('alt="shot at 12:34"');
    expect(html).toContain('data-sn-chapter="60"');
    expect(html).not.toMatch(/alt="[^"]*sn-time/);
  });

  it("leaves HTML without clocks unchanged", () => {
    const src = "<p>No timeline here</p>";
    expect(linkifyShowNoteTimestamps(src)).toBe(src);
  });
});
