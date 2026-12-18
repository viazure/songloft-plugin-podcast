import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { progressBadgeHtml } from "../ui/lib/rows.js";

describe("progressBadgeHtml", () => {
  it("default lists show only total duration above the bar", () => {
    const html = progressBadgeHtml({ positionSec: 2252, durationSec: 2781, completed: false }, 2781);
    expect(html).toContain("46:21");
    expect(html).not.toMatch(/37:32\s*\/\s*46:21/);
    expect(html).toContain('class="bar"');
    expect(html).toMatch(/--p:\d+/);
  });

  it("「播客」列表 shows pos / dur above the bar", () => {
    const html = progressBadgeHtml(
      { positionSec: 2252, durationSec: 2781, completed: false },
      2781,
      { showPosition: true }
    );
    expect(html).toMatch(/37:32\s*\/\s*46:21/);
    expect(html).toContain('class="bar"');
  });

  it("shows duration only when not started", () => {
    const html = progressBadgeHtml(null, 120);
    expect(html).toContain("2:00");
    expect(html).not.toMatch(/\d+:\d+\s*\/\s*\d+/);
    expect(html).not.toContain('class="bar"');
  });

  it("marks completed episodes", () => {
    const html = progressBadgeHtml({ positionSec: 120, durationSec: 120, completed: true }, 120);
    expect(html).toContain("done");
    expect(html).toContain("2:00");
  });

  it("fits the completed 14px check icon without clipping its lower arc", () => {
    const html = progressBadgeHtml({ positionSec: 120, durationSec: 120, completed: true }, 120);
    expect(html).toContain('class="prog-check"');
    expect(html).toContain('style="width:14px;height:14px"');

    const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");
    const checkRule = /^\.prog-badge \.prog-check\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(checkRule).toMatch(/display:\s*inline-flex/);
    expect(checkRule).toMatch(/width:\s*var\(--ico-sm\)/);
    expect(checkRule).toMatch(/height:\s*var\(--ico-sm\)/);
    expect(checkRule).toMatch(/line-height:\s*0/);

    const doneRule = /^\.prog-badge\.done\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(doneRule).toMatch(/overflow:\s*visible/);
  });

  it("prefers episode duration over poisoned progress.durationSec", () => {
    // Progress was contaminated with another episode's ~2h duration while this
    // episode actually ended around 32:08.
    const html = progressBadgeHtml(
      { positionSec: 1928, durationSec: 7623, completed: false },
      1928
    );
    expect(html).toContain("done");
    expect(html).toMatch(/32:08/);
    expect(html).not.toMatch(/2:07:03/);
  });

  it("marks near-end (within ~3s of declared duration) as done", () => {
    const html = progressBadgeHtml(
      { positionSec: 1939, durationSec: 1941, completed: false },
      1941
    );
    expect(html).toContain("done");
    expect(html).not.toContain('class="bar"');
  });

  it("does not mark ~4s remaining as done", () => {
    const html = progressBadgeHtml(
      { positionSec: 1937, durationSec: 1941, completed: false },
      1941
    );
    expect(html).not.toContain("done");
    expect(html).toContain('class="bar"');
    expect(html).toContain("32:21");
    expect(html).not.toMatch(/\d+:\d+\s*\/\s*\d+/);
  });
});
