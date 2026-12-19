import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { episodeRowHtml, moreMenuHtml } from "../ui/lib/rows.js";

function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(escaped + "\\s*\\{([^}]+)\\}");
  const m = css.match(re);
  return m ? m[1] : "";
}

describe("waitlist channel label", () => {
  it("prefers album (channel title) over artist (author) for showTitle", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "ui/views/queue.js"), "utf8");
    expect(src).toMatch(/showTitle:\s*s\.album\s*\|\|\s*s\.artist/);
    expect(src).not.toMatch(/showTitle:\s*s\.artist\s*\|\|\s*s\.album/);
  });
});

describe("waitlist card layout contract", () => {
  const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");

  it("keeps cover/title/play/more in one row markup for queue cards", () => {
    const html = episodeRowHtml(
      {
        songId: 7,
        title: "这一集的标题有点长，用来占两行",
        showTitle: "当前节目",
        durationSec: 3600,
        progress: { durationSec: 3600, positionSec: 120 },
      },
      0,
      {
        showDate: false,
        extraClass: "q-row",
        fromWaitlist: true,
        leadHtml: `<span class="drag-handle" title="拖拽排序"></span>`,
        actions: [],
        moreHtml: moreMenuHtml(
          [
            { key: "fav", label: "收藏", iconName: "star" },
            { key: "remove", label: "移出列表", iconName: "trash" },
          ],
          "queue-0"
        ),
      }
    );

    expect(html).toContain('class="ep-row q-row"');
    expect(html).toContain("ep-head q-head");
    expect(html).toContain("drag-handle");
    expect(html).toContain("data-play-btn");
    expect(html).toContain("more-wrap");
    expect(html).toContain('data-more-act="fav"');
    expect(html).not.toContain('data-act="fav"');

    const headOpen = html.indexOf('<div class="ep-head q-head">');
    const actionsOpen = html.indexOf('<div class="actions-row">');
    expect(headOpen).toBeGreaterThan(-1);
    expect(actionsOpen).toBeGreaterThan(headOpen);
  });

  it("lays queue rows out as a horizontal cover|title|play|more grid with progress under the title", () => {
    const row = ruleBody(css, ".q-row");
    expect(row).toMatch(/display:\s*grid/);
    expect(row).toMatch(/grid-template-columns:/);
    expect(css).toMatch(/\.q-row \.ep-head,\s*\.q-row \.actions-row\s*\{[^}]*display:\s*contents/s);
    expect(css).toMatch(/\.q-row \.meta-line\s*\{[^}]*flex-direction:\s*column/s);
    expect(css).toMatch(/\.q-row \.prog-badge \.bar\s*\{[^}]*height:\s*3px/s);
    expect(css).toMatch(/\.layout\s*\{[^}]*minmax\(300px,\s*440px\)/s);
    expect(css).toMatch(/\.drag-handle[\s\S]{0,200}touch-action:\s*none/);
  });

  it("keeps the same strip on the mobile queue sheet with the shared 32px action size", () => {
    expect(css).toMatch(/--action-size:\s*32px/);
    expect(css).not.toMatch(/--action-size:\s*(33|34|40)px/);
    expect(css).toMatch(
      /@media\s*\(max-width:\s*720px\)\s*\{[\s\S]*\.q-row \.icon-btn::after\s*\{[^}]*inset:\s*-4px/
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*720px\)\s*\{[\s\S]*\.queue-panel\s*\{[\s\S]*position:\s*fixed/
    );
  });
});
