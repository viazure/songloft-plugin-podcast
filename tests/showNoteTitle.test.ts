import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("shownote content header", () => {
  const src = read("ui/views/show-note.js");
  const modal = read("ui/lib/modal.js");
  const css = read("static/css/app.css");

  const openOpts = () => {
    const at = src.indexOf("export function openShowNote");
    const open = src.indexOf("openModal({", at);
    const end = src.indexOf("onClose:", open);
    return src.slice(open, end);
  };

  it("does not show the separate「单集详情」bar and asks the shared modal for a content head", () => {
    const opts = openOpts();
    expect(opts).not.toMatch(/title:\s*"单集详情"/);
    expect(opts).toMatch(/title:\s*""/);
    expect(opts).toMatch(/contentHead:\s*true/);
  });

  it("names the dialog by the real episode title", () => {
    expect(openOpts()).toMatch(/labelledBy:\s*"snTitle"/);
    expect(src).toMatch(/<div class="sn-title" id="snTitle">\$\{escapeHtml\(ep\.title \|\| "未命名"\)\}<\/div>/);
    expect(modal).toMatch(/setAttribute\("aria-labelledby", labelId\)/);
  });

  it("keeps the default × close on the right and does not switch to a back arrow", () => {
    const opts = openOpts();
    expect(opts).not.toMatch(/closeLeading/);
    expect(opts).not.toMatch(/closeIcon/);
    expect(modal).toMatch(/opts\.closeIcon \|\| "x"/);
  });

  it("keeps the close button at the shared 32px icon-button size", () => {
    expect(modal).toMatch(/class="icon-btn" id="appModalClose"/);
    expect(css).toMatch(/--action-size:\s*32px/);
    expect(css).toMatch(/\.icon-btn\s*\{[^}]*width:\s*var\(--action-size\)/s);
  });

  it("only hides the shared head for episode detail and restores it on close and on the next open", () => {
    expect(modal).toMatch(/if \(!opts \|\| !opts\.contentHead\) return;/);
    expect(modal).toMatch(/target\.appendChild\(closeBtn\)/);
    const close = modal.slice(modal.indexOf("export function closeModal"));
    expect(close.slice(0, close.indexOf("const done = modalResolve"))).toMatch(/restoreSharedHead\(dialog\)/);
    const open = modal.slice(modal.indexOf("export function openModal"));
    expect(open.indexOf("restoreSharedHead(dialog)")).toBeGreaterThan(-1);
    expect(open.indexOf("restoreSharedHead(dialog)")).toBeLessThan(open.indexOf("applyContentHead(dialog, opts)"));
    expect(modal).toMatch(/head\.appendChild\(closeBtn\)/);
    expect(modal).toMatch(/removeAttribute\("aria-labelledby"\)/);
    expect(css).toMatch(/\.modal__head\.modal__head--hidden\s*\{\s*display:\s*none/);
  });

  it("orders the header as date · show, then the title, then the duration", () => {
    const at = src.indexOf('`<div class="sn-head${metaHtml');
    const block = src.slice(at, src.indexOf("renderChaptersHtml(ep)", at));
    const meta = block.indexOf('class="sn-meta"');
    const title = block.indexOf('class="sn-title"');
    const dur = block.indexOf('class="sn-duration"');
    expect(meta).toBeGreaterThan(-1);
    expect(title).toBeGreaterThan(meta);
    expect(dur).toBeGreaterThan(title);
  });

  it("shows the date without the clock time and never shows a 热评 anchor", () => {
    expect(src).toMatch(/String\(label\)\.split\(" "\)\[0\]/);
    expect(src).not.toMatch(/sn-meta-anchor/);
    expect(src).not.toMatch(/data-sn-comments-jump/);
  });

  it("lets only the first row yield to the close button and keeps the title full width", () => {
    expect(css).toMatch(/\.modal--content-head \.sn-head > \.sn-meta\s*\{[^}]*grid-column:\s*1;/s);
    expect(css).toMatch(/\.modal--content-head \.sn-head > #appModalClose\s*\{[^}]*grid-column:\s*2;/s);
    expect(css).toMatch(/\.modal--content-head \.sn-head > \.sn-title\s*\{[^}]*grid-column:\s*1 \/ -1;/s);
  });

  it("styles the duration row like the muted first row", () => {
    expect(css).toMatch(/\.modal--content-head \.sn-head > \.sn-duration\s*\{[^}]*color:\s*var\(--muted\)/s);
    expect(css).toMatch(/\.sn-meta\s*\{[^}]*font-size:\s*0\.78rem/s);
  });
});
