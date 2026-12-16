import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp("^" + escaped + "\\s*\\{([^}]*)\\}", "m").exec(css);
  return m ? m[1] : "";
}

describe("uniform fixed-height centered cards", () => {
  it("uses a fixed program-card height and vertically centers the content block", () => {
    const title = rule(".ep-title--tap");
    expect(title).toMatch(/-webkit-line-clamp:\s*2/);
    expect(title).toMatch(/line-clamp:\s*2/);
    expect(title).toMatch(/max-height:\s*calc\(1\.35em \* 2\)/);

    const card = rule(".ep-row:not(.q-row)");
    expect(card).toMatch(/display:\s*flex/);
    expect(card).toMatch(/flex-direction:\s*column/);
    expect(card).toMatch(/justify-content:\s*center/);
    expect(card).toMatch(/height:\s*calc\(/);
    expect(card).toMatch(/var\(--row-pad\)/);
    expect(card).toMatch(/var\(--action-size\)/);

    expect(rule(".ep-row:not(.q-row) > .ep-head")).toMatch(/align-items:\s*center/);

    const meta = rule(".ep-row:not(.q-row) > .ep-head > :last-child > .meta-line");
    expect(meta).toMatch(/flex-wrap:\s*nowrap/);
    expect(meta).toMatch(/min-height:\s*18px/);
    expect(meta).toMatch(/margin-top:\s*6px/);
  });

  it("fixes queue-card height and vertically centers title plus footer", () => {
    expect(rule(".q-row")).toMatch(/height:\s*96px/);
    const textCol = rule(".q-row .ep-head > :last-child");
    expect(textCol).toMatch(/justify-content:\s*center/);
    expect(textCol).not.toMatch(/min-height/);

    const meta = rule(".q-row .meta-line");
    expect(meta).toMatch(/margin-top:\s*2px/);
    expect(meta).not.toMatch(/min-height/);
    expect(meta).not.toMatch(/margin-top:\s*auto/);

    const progress = rule(".q-row .prog-badge");
    expect(progress).toMatch(/min-height:\s*15px/);
    expect(progress).toMatch(/justify-content:\s*center/);

    expect(css).toMatch(
      /\.layout\.queue-hidden #tab-recent \.ep-row,\s*\.layout\.queue-hidden #tab-history \.ep-row\s*\{[^}]*justify-content:\s*flex-start/
    );
  });

  it("pulls the next borderless row up only while the desktop playlist is collapsed", () => {
    const pull =
      /html:not\(\.list-card-borders\) \.layout\.queue-hidden #tab-recent \.ep-row \+ \.ep-row,\s*html:not\(\.list-card-borders\) \.layout\.queue-hidden #tab-history \.ep-row \+ \.ep-row\s*\{([^}]*)\}/.exec(
        css
      );
    expect(pull?.[1]).toMatch(/margin-top:\s*-36px/);
    expect(css).not.toMatch(
      /html\.list-card-borders[^{]*\.ep-row \+ \.ep-row\s*\{[^}]*margin-top:\s*-/
    );
    expect(css).not.toMatch(/#tab-favorites[^{]*\.ep-row \+ \.ep-row\s*\{[^}]*margin-top:\s*-36px/);

    const card = rule(".ep-row:not(.q-row)");
    expect(card).toMatch(/height:\s*calc\(/);
    expect(rule(".ep-list, .q-list, .fav-list")).toMatch(/gap:\s*var\(--row-gap\)/);
  });

  it("uses the body/UI font for the month numeral in date headers", () => {
    const recentSrc = fs.readFileSync(path.join(process.cwd(), "ui/views/recent.js"), "utf8");
    const month = rule(".date-label__month");
    expect(month).toMatch(/font-family:\s*inherit/);
    const num = rule(".date-label__num");
    expect(num).toMatch(/font-family:\s*inherit/);
    expect(num).toMatch(/font-size:\s*0\.95em/);
    expect(num).toMatch(/margin-right:\s*0\.08em/);
    expect(num).not.toMatch(/var\(--date-num-font\)/);
    expect(recentSrc).toContain("</span>月</span>");
    // The day numeral keeps the condensed display face.
    expect(rule(".date-label__day")).toMatch(/font-family:\s*var\(--date-num-font\)/);
  });
});
