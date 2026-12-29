import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

describe("add subscription card on narrow screens", () => {
  const root = process.cwd();
  const css = fs.readFileSync(path.join(root, "static/css/app.css"), "utf8");
  const subs = fs.readFileSync(path.join(root, "ui/views/subs.js"), "utf8");
  const html = fs.readFileSync(path.join(root, "static/index.html"), "utf8");

  it("keeps the add card after the subscription list in markup (desktop order unchanged)", () => {
    const list = html.indexOf('class="card card--fill"');
    const add = html.indexOf('id="addSubCard"');
    expect(list).toBeGreaterThan(-1);
    expect(add).toBeGreaterThan(list);
  });

  it("moves the add card above the subscription list only on narrow screens", () => {
    const narrow = /#tab-subs:has\(> #addSubCard:not\(\[hidden\]\)\) > #addSubCard \{\s*order: -1;/.exec(css);
    expect(narrow).not.toBeNull();
    const outside = css.replace(narrow![0], "");
    expect(outside).not.toMatch(/#addSubCard\s*\{[^}]*order:/);
  });

  it("pads the open panel by the keyboard inset on narrow screens", () => {
    expect(css).toMatch(/padding-bottom:\s*var\(--keyboard-inset, 0px\)/);
  });

  it("scrolls the subscriptions tab to the top when the add card opens", () => {
    const open = /btnOpenAdd\.addEventListener\("click", \(\) => \{([\s\S]*?)\n    \}\);/.exec(subs)?.[1] || "";
    expect(open).toMatch(/setHidden\(addCard, false\)/);
    expect(open).toMatch(/tab\.scrollTop = 0/);
    expect(subs).toMatch(/visualViewport/);
    expect(subs).toMatch(/--keyboard-inset/);
  });
});
