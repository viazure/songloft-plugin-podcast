import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("shownote top bar title", () => {
  const src = read("ui/views/show-note.js");
  const modal = read("ui/lib/modal.js");
  const css = read("static/css/app.css");

  it("shows the fixed short title「单集详情」in the shared modal head", () => {
    const at = src.indexOf("export function openShowNote");
    const open = src.indexOf("openModal({", at);
    const head = src.slice(open, open + 200);
    expect(head).toMatch(/title:\s*"单集详情"/);
    expect(head).not.toMatch(/title:\s*""/);
  });

  it("keeps the default × close on the right and does not switch to a back arrow", () => {
    const at = src.indexOf("export function openShowNote");
    const open = src.indexOf("openModal({", at);
    const end = src.indexOf("onClose:", open);
    const opts = src.slice(open, end);
    expect(opts).not.toMatch(/closeLeading/);
    expect(opts).not.toMatch(/closeIcon/);
    expect(modal).toMatch(/opts\.closeIcon \|\| "x"/);
  });

  it("keeps the close button at the shared 32px icon-button size", () => {
    expect(modal).toMatch(/class="icon-btn" id="appModalClose"/);
    expect(css).toMatch(/--action-size:\s*32px/);
    expect(css).toMatch(/\.icon-btn\s*\{[^}]*width:\s*var\(--action-size\)/s);
  });

  it("keeps the full episode title in the content area, not duplicated in the head", () => {
    expect(src).toMatch(/<div class="sn-title">\$\{escapeHtml\(ep\.title \|\| "ShowNote"\)\}<\/div>/);
    expect(src).not.toMatch(/title:\s*ep\.title/);
  });
});
