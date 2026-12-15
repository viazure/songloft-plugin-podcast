import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

describe("date group batch modal", () => {
  const recentSrc = fs.readFileSync(path.join(process.cwd(), "ui/views/recent.js"), "utf8");
  const start = recentSrc.indexOf("async function openDateGroupBatchModal");
  const end = recentSrc.indexOf("function bindRecentDateBatch", start);
  const block = start >= 0 && end > start ? recentSrc.slice(start, end) : "";

  it("uses the same standard dialog size as channel and episode details", () => {
    expect(block).toMatch(/openModal\(\{/);
    expect(block).toMatch(/size:\s*"wide"/);
    expect(block).not.toMatch(/size:\s*"sheet"/);
  });
});
