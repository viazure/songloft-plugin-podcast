import { describe, expect, it } from "vitest";
import {
  DEFAULT_HISTORY_INDEX_LIMIT,
  EPISODE_PAGE_SIZE,
  MAX_EPISODE_PAGE,
  REFRESH_UP_TO_DATE_TOAST,
  historyIndexCopy,
  pageEpisodes,
  preservedRenderCount,
  buildBatchRanges,
} from "../ui/lib/episodePages.js";
import * as fs from "node:fs";
import * as path from "node:path";

describe("episodePages", () => {
  it("uses a stable page size and reports leftover rows", () => {
    expect(EPISODE_PAGE_SIZE).toBe(20);
    const page = pageEpisodes(Array.from({ length: 45 }, (_, i) => i), 20);
    expect(page.items).toHaveLength(20);
    expect(page.hasMore).toBe(true);
    expect(page.shown).toBe(40);
  });

  it("can page through more than 200 client-side rows and does not clamp to 2000", () => {
    const page = pageEpisodes(Array.from({ length: 230 }, (_, i) => i), 210, 20);
    expect(page.items).toHaveLength(20);
    expect(page.hasMore).toBe(false);
    expect(page.shown).toBe(230);
    expect(page.items[19]).toBe(229);
    const oversized = pageEpisodes(Array.from({ length: 230 }, (_, i) => i), 0, 2000);
    expect(oversized.items).toHaveLength(MAX_EPISODE_PAGE);
    expect(MAX_EPISODE_PAGE).toBe(100);
    expect(MAX_EPISODE_PAGE).toBeLessThan(DEFAULT_HISTORY_INDEX_LIMIT);
  });

  it("keeps the already-shown window for the same channel and resets on a different one", () => {
    expect(
      preservedRenderCount({ previousShown: 40, previousSubId: "a", nextSubId: "a", nextTotal: 80 })
    ).toBe(40);
    expect(
      preservedRenderCount({ previousShown: 40, previousSubId: "a", nextSubId: "a", nextTotal: 12 })
    ).toBe(12);
    expect(
      preservedRenderCount({ previousShown: 40, previousSubId: "a", nextSubId: "b", nextTotal: 80 })
    ).toBe(0);
  });

  it("keeps success quiet in the status strip and reserves urgent copy for capped/running/error", () => {
    const limited = historyIndexCopy({ status: "success", indexedCount: 12, feedAvailableCount: 12 });
    expect(limited.tone).toBe("muted");
    expect(limited.text).toBe("");
    expect(REFRESH_UP_TO_DATE_TOAST).toBe("已是最新");
    const capped = historyIndexCopy({
      status: "success",
      indexedCount: 2000,
      feedAvailableCount: 2300,
      capped: true,
      cap: 2000,
      earliestConfirmed: true,
    });
    expect(capped.text).toMatch(/本地安全上限 2000/);
    expect(capped.text).toMatch(/最早一集/);
    expect(capped.text).toMatch(/中间未收录/);
    expect(capped.text).not.toMatch(/源当前露出/);
    expect(capped.text).not.toMatch(/该 RSS/);
    const unconfirmed = historyIndexCopy({
      status: "success",
      indexedCount: 2000,
      feedAvailableCount: 2300,
      capped: true,
      cap: 2000,
      earliestConfirmed: false,
      retainedRange: { newest: { title: "Ep 2300" }, oldest: { title: "Ep 301" } },
    });
    expect(unconfirmed.text).toMatch(/未能确认第一期/);
    expect(unconfirmed.text).toMatch(/Ep 2300/);
    // Running / error states belonged to the removed history-index action.
    expect(historyIndexCopy({ status: "error", error: "网络错误" }).text).toBe("");
    expect(historyIndexCopy({ status: "running" }).text).toBe("");
    expect(historyIndexCopy({ truncated: true, indexedCount: 20 }).text).toBe("");
    // A capped channel shows the cap notice even if it never ran a manual index.
    expect(
      historyIndexCopy({
        status: "idle",
        indexedCount: 2000,
        feedAvailableCount: 2300,
        capped: true,
        cap: 2000,
        earliestConfirmed: true,
      }).text
    ).toMatch(/本地安全上限 2000/);
    expect(historyIndexCopy({ indexedCount: 20 }).text).toBe("");
  });

});

describe("waitlist toggle markup", () => {
  const html = fs.readFileSync(path.join(process.cwd(), "static/index.html"), "utf8");

  it("keeps a single header entry with the list icon and no covering queue fab", () => {
    expect(html.match(/id="btnToggleQueue"/g)?.length).toBe(1);
    expect(html).not.toMatch(/btnToggleQueueInline/);
    expect(html).toMatch(/id="btnToggleQueue"[\s\S]{0,240}data-icon="listMusic"/);
    expect(html).not.toMatch(/id="btnToggleQueue"[\s\S]{0,240}data-icon="panelRight/);
    expect(html).toMatch(/id="btnBackToTop"/);
    expect(html).not.toMatch(/id="btnBackToTop"[\s\S]{0,200}待听/);
    expect(html).toMatch(/aria-label="「播客」列表"/);
    expect(html).not.toMatch(/待听列表/);
  });

  it("no longer offers the removed keep-newest-N setting", () => {
    expect(html).not.toMatch(/id="maxEpisodes"/);
    expect(html).not.toMatch(/btnSaveIndex/);
    expect(html).not.toMatch(/保留最近多少集/);
  });
});
describe("buildBatchRanges", () => {
  const brief = (total: number, order: "desc" | "asc") =>
    buildBatchRanges(total, order).map((r) => [r.label, r.offset, r.limit, r.fullWidth]);

  it("matches the 255-episode example in both orders", () => {
    expect(buildBatchRanges(255, "desc")).toEqual([
      { label: "255 - 201", from: 255, to: 201, offset: 0, limit: 55, count: 55, fullWidth: true },
      { label: "200 - 101", from: 200, to: 101, offset: 55, limit: 100, count: 100, fullWidth: false },
      { label: "100 - 1", from: 100, to: 1, offset: 155, limit: 100, count: 100, fullWidth: false },
    ]);
    expect(buildBatchRanges(255, "asc")).toEqual([
      { label: "1 - 100", from: 1, to: 100, offset: 0, limit: 100, count: 100, fullWidth: false },
      { label: "101 - 200", from: 101, to: 200, offset: 100, limit: 100, count: 100, fullWidth: false },
      { label: "201 - 255", from: 201, to: 255, offset: 200, limit: 55, count: 55, fullWidth: true },
    ]);
  });

  it.each([50, 100, 101, 200, 255, 300, 1050])("covers every episode exactly once for %i episodes", (total) => {
    for (const order of ["desc", "asc"] as const) {
      const ranges = buildBatchRanges(total, order);
      expect(ranges.length).toBe(Math.ceil(total / 100));
      expect(ranges.reduce((sum, r) => sum + r.count, 0)).toBe(total);
      // Offsets tile the ordered list without gaps.
      let cursor = 0;
      for (const r of ranges) {
        expect(r.offset).toBe(cursor);
        expect(r.limit).toBe(r.count);
        expect(r.count).toBeLessThanOrEqual(100);
        cursor += r.limit;
      }
      const odd = ranges.length % 2 === 1;
      ranges.forEach((r, i) => {
        const partialIndex = order === "desc" ? 0 : ranges.length - 1;
        expect(r.fullWidth).toBe(odd && i === partialIndex);
      });
      if (order === "desc") {
        expect(ranges[0].from).toBe(total);
        expect(ranges[ranges.length - 1].to).toBe(1);
      } else {
        expect(ranges[0].from).toBe(1);
        expect(ranges[ranges.length - 1].to).toBe(total);
      }
    }
  });

  it("lays out even and odd segment counts", () => {
    expect(brief(200, "desc")).toEqual([
      ["200 - 101", 0, 100, false],
      ["100 - 1", 100, 100, false],
    ]);
    expect(brief(101, "asc")).toEqual([
      ["1 - 100", 0, 100, false],
      ["101", 100, 1, false],
    ]);
    expect(brief(300, "desc")[0]).toEqual(["300 - 201", 0, 100, true]);
    expect(brief(1050, "asc").at(-1)).toEqual(["1001 - 1050", 1000, 50, true]);
    expect(brief(50, "desc")).toEqual([["50 - 1", 0, 50, true]]);
    expect(buildBatchRanges(0)).toEqual([]);
  });
});
