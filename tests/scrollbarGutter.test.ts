import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

describe("symmetric card insets and desktop scrollbars", () => {
  const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");

  it("removes the asymmetric right padding from the shared list scroller", () => {
    const base = /^\.scroll-body\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(base).toMatch(/overflow:\s*auto/);
    expect(base).not.toMatch(/padding-right:\s*10px/);
    expect(base).not.toMatch(/scrollbar-gutter/);
    // The host theme colors every element with the standard property, which
    // disables the webkit pseudo styles unless these lists reset it to auto.
    expect(base).toMatch(/scrollbar-color:\s*auto/);
  });

  it("uses symmetric gutters pulled into the card padding on desktop", () => {
    const start = css.indexOf("@media (min-width: 721px)");
    const end = css.indexOf("/* ---------- search ---------- */", start);
    const block = start >= 0 && end > start ? css.slice(start, end) : "";

    expect(block).toMatch(
      /\.scroll-body,\s*\.channel-dialog__list\s*\{[^}]*margin-left:\s*-8px;\s*margin-right:\s*-8px;\s*scrollbar-gutter:\s*stable both-edges;/s
    );
    expect(block).toMatch(/::-webkit-scrollbar\s*\{[^}]*width:\s*8px;\s*height:\s*8px;/s);
    expect(block).toMatch(
      /::-webkit-scrollbar-thumb\s*\{[^}]*border:\s*2px solid transparent;[^}]*border-radius:\s*999px;[^}]*background-color:\s*transparent;[^}]*background-clip:\s*padding-box;/s
    );
    expect(block).toMatch(/\.scroll-body:hover::-webkit-scrollbar-thumb/);
    expect(block).toMatch(/\.scroll-body:has\(:focus-visible\)::-webkit-scrollbar-thumb/);
    expect(block).not.toMatch(/:focus-within::-webkit-scrollbar-thumb/);
    expect(block).toContain("color-mix(in srgb, var(--text) 26%, transparent)");
  });

  it("hides list scrollbars on mobile widths", () => {
    const start = css.indexOf("@media (max-width: 720px)");
    const end = css.indexOf("@media", start + 1);
    const block = start >= 0 && end > start ? css.slice(start, end) : "";
    expect(block).toMatch(/\.scroll-body,\s*\.channel-dialog__list\s*\{[^}]*scrollbar-width:\s*none;/s);
    expect(block).toMatch(/\.scroll-body::-webkit-scrollbar,\s*\.channel-dialog__list::-webkit-scrollbar\s*\{[^}]*display:\s*none;/s);
  });

  it("keeps the channel-dialog list horizontally symmetric", () => {
    const rule = /^\.channel-dialog__list\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(rule).toMatch(/padding:\s*10px 0 6px 0/);
    expect(rule).not.toMatch(/scrollbar-gutter/);
    expect(rule).toMatch(/scrollbar-color:\s*auto/);
  });
});

describe("channel dialog desktop scrollbar stays inside the clipped dialog", () => {
  const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");

  it("pads the desktop channel dialog so the pulled-out gutter is not clipped", () => {
    const start = css.indexOf("@media (min-width: 721px)");
    const end = css.indexOf("/* ---------- search ---------- */", start);
    const block = css.slice(start, end);
    // The list keeps the shared symmetric gutter treatment.
    expect(block).toMatch(
      /\.scroll-body,\s*\.channel-dialog__list\s*\{[^}]*margin-left:\s*-8px;\s*margin-right:\s*-8px;\s*scrollbar-gutter:\s*stable both-edges;/s
    );
    // .channel-dialog is overflow:hidden, so it must extend its clip box by the
    // same 8px the list is pulled outward, otherwise the right gutter is cut.
    expect(block).toMatch(
      /\.channel-dialog\s*\{[^}]*padding-left:\s*8px;\s*padding-right:\s*8px;/s
    );
    expect(css).toMatch(/\.channel-dialog\s*\{[^}]*overflow:\s*hidden;/s);
  });

  it("does not add that padding on narrow screens where scrollbars are hidden", () => {
    const base = /^\.channel-dialog\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(base).not.toMatch(/padding/);
  });
});
