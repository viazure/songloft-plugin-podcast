import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");

function ruleBody(src: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(escaped + "\\s*\\{([^}]+)\\}");
  const m = src.match(re);
  return m ? m[1] : "";
}

function classList() {
  const set = new Set<string>();
  return {
    add(c: string) {
      set.add(c);
    },
    remove(c: string) {
      set.delete(c);
    },
    contains(c: string) {
      return set.has(c);
    },
  };
}

type Rect = { left: number; right: number; top: number; bottom: number; width?: number; height?: number };

function installPopoverDom(opts: {
  rect: Rect;
  menuWidth?: number;
  menuHeight?: number;
  innerWidth?: number;
  innerHeight?: number;
  clip?: Rect & { overflow?: string };
  /** Ancestor that is the containing block for position:fixed (e.g. transformed sheet). */
  fixedCb?: Rect & { transform?: string; clientLeft?: number; clientTop?: number };
}) {
  const menu: any = {
    classList: classList(),
    offsetWidth: opts.menuWidth ?? 148,
    offsetHeight: opts.menuHeight ?? 160,
    style: { top: "", left: "", right: "", bottom: "" },
    parentElement: null,
  };
  const wrap: any = {
    classList: classList(),
    parentElement: null,
    querySelector(sel: string) {
      return sel === ".more-menu" ? menu : null;
    },
    getBoundingClientRect() {
      const r = opts.rect;
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width ?? r.right - r.left,
        height: r.height ?? r.bottom - r.top,
      };
    },
  };
  menu.parentElement = wrap;
  let fixedCbEl: any = null;
  if (opts.fixedCb) {
    const f = opts.fixedCb;
    fixedCbEl = {
      parentElement: null,
      clientLeft: f.clientLeft ?? 0,
      clientTop: f.clientTop ?? 0,
      getBoundingClientRect() {
        return { left: f.left, right: f.right, top: f.top, bottom: f.bottom };
      },
    };
  }
  let clipEl: any = null;
  if (opts.clip) {
    const c = opts.clip;
    clipEl = {
      parentElement: null,
      getBoundingClientRect() {
        return {
          left: c.left,
          right: c.right,
          top: c.top ?? 0,
          bottom: c.bottom ?? opts.innerHeight ?? 800,
          width: c.width ?? c.right - c.left,
          height: c.height ?? (c.bottom ?? opts.innerHeight ?? 800) - (c.top ?? 0),
        };
      },
    };
    wrap.parentElement = clipEl;
  }
  if (fixedCbEl) {
    if (clipEl) clipEl.parentElement = fixedCbEl;
    else wrap.parentElement = fixedCbEl;
  }
  const doc = {
    body: {},
    documentElement: {},
    querySelectorAll() {
      return wrap.classList.contains("open") || wrap.classList.contains("is-open") ? [wrap] : [];
    },
  };
  const innerWidth = opts.innerWidth ?? 390;
  const innerHeight = opts.innerHeight ?? 800;
  const overflow = opts.clip?.overflow ?? "auto";
  const visible = { overflow: "visible", overflowX: "visible", overflowY: "visible" };
  const clipping = { overflow, overflowX: overflow, overflowY: overflow };
  (globalThis as any).document = doc;
  (globalThis as any).window = {
    innerWidth,
    innerHeight,
    getComputedStyle(node: any) {
      if (node === clipEl) return clipping;
      if (fixedCbEl && node === fixedCbEl) {
        return { ...visible, transform: opts.fixedCb?.transform ?? "matrix(1, 0, 0, 1, 0, 0)" };
      }
      return visible;
    },
  };
  return { wrap, menu, innerWidth, innerHeight, clipEl };
}

/** Horizontal extent of the menu, read from the inline fixed coordinates positionPopover writes. */
function menuBox(_wrap: any, menu: any) {
  const width = menu.offsetWidth;
  const left = parseFloat(menu.style.left);
  return { left, right: left + width };
}

afterEach(() => {
  vi.resetModules();
  delete (globalThis as any).document;
  delete (globalThis as any).window;
});

describe("more-menu popover alignment", () => {
  it("defaults to right alignment and flips start without a leftover --down class", () => {
    const base = ruleBody(css, ".more-menu");
    expect(base).toMatch(/left:\s*auto/);
    expect(base).toMatch(/right:\s*0/);
    expect(base).not.toMatch(/left:\s*0/);
    const up = ruleBody(css, ".more-menu.more-menu--up");
    expect(up).toMatch(/top:\s*auto/);
    expect(up).toMatch(/bottom:\s*calc\(100%\s*\+\s*6px\)/);
    expect(up).not.toMatch(/left:\s*0/);
    const start = ruleBody(css, ".more-menu.more-menu--start");
    expect(start).toMatch(/left:\s*0/);
    expect(start).toMatch(/right:\s*auto/);
    expect(css).not.toMatch(/\.more-menu--down/);
  });

  it("keeps a right-edge trigger's menu inside the viewport", async () => {
    const rect = { left: 358, right: 390, top: 120, bottom: 152 };
    const { wrap, menu, innerWidth } = installPopoverDom({ rect });
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(wrap.classList.contains("open")).toBe(true);
    expect(menu.classList.contains("more-menu--start")).toBe(false);
    const box = menuBox(wrap, menu);
    expect(box.right).toBeLessThanOrEqual(innerWidth);
    expect(box.left).toBeGreaterThanOrEqual(12);
  });

  it("opens rightward when the left side would overflow, without crossing the left edge", async () => {
    const rect = { left: 8, right: 40, top: 120, bottom: 152 };
    const { wrap, menu } = installPopoverDom({ rect });
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.classList.contains("more-menu--start")).toBe(true);
    const box = menuBox(wrap, menu);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.left).toBe(rect.left);
  });

  it("still flips upward near the bottom when there is room above", async () => {
    const menuHeight = 160;
    const innerHeight = 800;
    const rect = { left: 300, right: 332, top: 700, bottom: 740 };
    const { wrap, menu } = installPopoverDom({ rect, menuHeight, innerHeight });
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.classList.contains("more-menu--up")).toBe(true);
    expect(menu.classList.contains("more-menu--start")).toBe(false);
  });

  it("stays downward when there is room below the trigger", async () => {
    const rect = { left: 300, right: 332, top: 80, bottom: 112 };
    const { wrap, menu } = installPopoverDom({ rect });
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.classList.contains("more-menu--up")).toBe(false);
  });

  it("flips upward when a clipping ancestor would crop the menu even if the viewport has room below", async () => {
    const menuHeight = 160;
    const innerHeight = 800;
    const clip = { left: 0, right: 390, top: 80, bottom: 400, overflow: "auto" };
    const rect = { left: 300, right: 332, top: 300, bottom: 332 };
    const { wrap, menu } = installPopoverDom({ rect, menuHeight, innerHeight, clip });
    // Viewport still has plenty of space below; only the scroll area is tight.
    expect(innerHeight - rect.bottom).toBeGreaterThan(menuHeight + 12);
    expect(clip.bottom - rect.bottom).toBeLessThan(menuHeight + 12);
    expect(rect.top - clip.top).toBeGreaterThan(menuHeight + 12);
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.classList.contains("more-menu--up")).toBe(true);
  });

  it("flips start when a padded overflow ancestor would clip a left-opening history menu", async () => {
    // Desktop history row: 「…」 sits mid-left inside a padded .scroll-body.
    // Viewport left is 0, so the old window-only check would not flip.
    const innerWidth = 1280;
    const clip = { left: 240, right: 960, top: 80, bottom: 760, overflow: "auto" };
    const rect = { left: 256, right: 288, top: 140, bottom: 172 };
    const menuWidth = 148;
    const { wrap, menu } = installPopoverDom({ rect, menuWidth, innerWidth, clip });
    expect(rect.right - menuWidth).toBeGreaterThanOrEqual(12);
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.classList.contains("more-menu--start")).toBe(true);
    const box = menuBox(wrap, menu);
    expect(box.left).toBeGreaterThanOrEqual(clip.left);
    expect(box.right).toBeLessThanOrEqual(clip.right);
  });

  it("escapes .scroll-body with position:fixed instead of lifting the scroller's overflow", () => {
    // The old .scroll-body:has(.more-wrap.open) { overflow: visible } hack let the
    // menu out, but switching overflow on open reflowed the list (header row shifted).
    expect(css).not.toMatch(/\.scroll-body:has\([^)]*more-wrap/);
    const base = ruleBody(css, ".more-menu");
    expect(base).toMatch(/position:\s*fixed/);
    expect(base).not.toMatch(/position:\s*absolute/);
    const scroller = ruleBody(css, ".scroll-body");
    expect(scroller).toMatch(/overflow:\s*auto/);
  });

  it("writes inline fixed coordinates below and right-aligned with the trigger", async () => {
    const rect = { left: 300, right: 332, top: 80, bottom: 112 };
    const menuWidth = 148;
    const { wrap, menu } = installPopoverDom({ rect, menuWidth });
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.style.top).toBe(`${rect.bottom + 6}px`);
    expect(menu.style.left).toBe(`${rect.right - menuWidth}px`);
    expect(menu.style.right).toBe("auto");
    expect(menu.style.bottom).toBe("auto");
  });

  it("writes inline fixed coordinates above the trigger when flipped up and left-aligned when --start", async () => {
    const menuHeight = 160;
    const menuWidth = 148;
    const rect = { left: 8, right: 40, top: 700, bottom: 740 };
    const { wrap, menu } = installPopoverDom({ rect, menuHeight, menuWidth, innerHeight: 800 });
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.classList.contains("more-menu--up")).toBe(true);
    expect(menu.classList.contains("more-menu--start")).toBe(true);
    expect(menu.style.top).toBe(`${rect.top - 6 - menuHeight}px`);
    expect(menu.style.left).toBe(`${rect.left}px`);
  });

  it("offsets inline coordinates by a transformed ancestor (mobile .queue-sheet)", async () => {
    // Mobile bottom sheet: .queue-sheet has transform, so it is the containing
    // block for the fixed menu. Viewport coords must be shifted by its padding edge.
    const rect = { left: 330, right: 362, top: 540, bottom: 572 };
    const menuWidth = 148;
    const fixedCb = { left: 0, right: 390, top: 300, bottom: 780, clientLeft: 1, clientTop: 1 };
    const { wrap, menu } = installPopoverDom({ rect, menuWidth, fixedCb });
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.style.top).toBe(`${rect.bottom + 6 - (300 + 1)}px`);
    expect(menu.style.left).toBe(`${rect.right - menuWidth - (0 + 1)}px`);
  });

  it("clears inline coordinates when the menu closes", async () => {
    const rect = { left: 300, right: 332, top: 80, bottom: 112 };
    const { wrap, menu } = installPopoverDom({ rect });
    const { togglePopover, closePopovers } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.style.top).not.toBe("");
    togglePopover(wrap); // toggle closed
    expect(wrap.classList.contains("open")).toBe(false);
    expect(menu.style.top).toBe("");
    expect(menu.style.left).toBe("");
    expect(menu.style.right).toBe("");
    expect(menu.style.bottom).toBe("");

    togglePopover(wrap);
    expect(menu.style.top).not.toBe("");
    closePopovers();
    expect(menu.style.top).toBe("");
    expect(menu.style.left).toBe("");
  });

  it("flips upward in a short clipping ancestor when both sides are shorter than the menu", async () => {
    // One-song mobile queue sheet: #queueList/.scroll-body is barely taller than
    // the row, so neither side can fit menuHeight+12. Prefer the larger side
    // (upward on ties) instead of always opening downward into the clip.
    const menuHeight = 160;
    const need = menuHeight + 12;
    const innerHeight = 800;
    const clip = { left: 0, right: 390, top: 520, bottom: 580, overflow: "auto" };
    const rect = { left: 330, right: 362, top: 540, bottom: 572 };
    const spaceBelow = clip.bottom - rect.bottom;
    const spaceAbove = rect.top - clip.top;
    expect(spaceBelow).toBeLessThan(need);
    expect(spaceAbove).toBeLessThan(need);
    expect(spaceAbove).toBeGreaterThanOrEqual(spaceBelow);
    const { wrap, menu } = installPopoverDom({ rect, menuHeight, innerHeight, clip });
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.classList.contains("more-menu--up")).toBe(true);
  });

  it("picks the side with more room when both edges of a clipping ancestor overflow", async () => {
    const innerWidth = 1280;
    const clip = { left: 100, right: 200, top: 80, bottom: 760, overflow: "hidden" };
    const menuWidth = 148;
    const moreRight = { left: 130, right: 162, top: 140, bottom: 172 };
    const rightDom = installPopoverDom({ rect: moreRight, menuWidth, innerWidth, clip });
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(rightDom.wrap);
    expect(rightDom.menu.classList.contains("more-menu--start")).toBe(true);

    vi.resetModules();
    const moreLeft = { left: 168, right: 200, top: 140, bottom: 172 };
    const leftDom = installPopoverDom({ rect: moreLeft, menuWidth, innerWidth, clip });
    const again = await import("../ui/lib/modal.js");
    again.togglePopover(leftDom.wrap);
    expect(leftDom.menu.classList.contains("more-menu--start")).toBe(false);
  });

  it("flips the mobile queue row menu up when opening downward would cross the viewport bottom", async () => {
    // Phone「播客」sheet, 3 rows, menu on the second row.
    // Inside #queueList the space below the trigger is slightly larger than the
    // space above, so the list-based check keeps the menu downward. The sheet
    // bottom is the viewport bottom, and the downward menu would lose「移出列表」.
    // The fixed menu is not clipped by the list, so it can open upward over the
    // sheet header and still show all five items.
    const menuHeight = 200;
    const innerHeight = 813;
    const rect = { left: 442, right: 474, top: 621, bottom: 653 };
    const clip = { left: 16, right: 484, top: 485, bottom: 797, overflow: "auto" };
    const fixedCb = { left: 0, right: 500, top: 417, bottom: 813 };
    const need = menuHeight + 12;
    const spaceBelow = clip.bottom - rect.bottom;
    const spaceAbove = rect.top - clip.top;
    expect(spaceBelow).toBeLessThan(need);
    expect(spaceAbove).toBeLessThan(spaceBelow);
    expect(rect.bottom + 6 + menuHeight).toBeGreaterThan(innerHeight);
    expect(rect.top - 6 - menuHeight).toBeGreaterThanOrEqual(0);
    const { wrap, menu } = installPopoverDom({ rect, menuHeight, innerHeight, clip, fixedCb });
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    expect(menu.classList.contains("more-menu--up")).toBe(true);
    const top = parseFloat(menu.style.top) + fixedCb.top;
    expect(top).toBe(rect.top - 6 - menuHeight);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top + menuHeight).toBeLessThanOrEqual(innerHeight);
  });

  it("shifts a menu back into the viewport when neither side fits, and scrolls only if it is taller than the viewport", async () => {
    const menuHeight = 200;
    const innerHeight = 360;
    // Trigger near the bottom: downward crosses the viewport, upward crosses the top.
    const rect = { left: 300, right: 332, top: 150, bottom: 190 };
    const { wrap, menu } = installPopoverDom({ rect, menuHeight, innerHeight });
    expect(rect.bottom + 6 + menuHeight).toBeGreaterThan(innerHeight);
    expect(rect.top - 6 - menuHeight).toBeLessThan(0);
    const { togglePopover } = await import("../ui/lib/modal.js");
    togglePopover(wrap);
    const top = parseFloat(menu.style.top);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top + menuHeight).toBeLessThanOrEqual(innerHeight);
    expect(menu.style.maxHeight).toBe("");

    vi.resetModules();
    const tall = installPopoverDom({
      rect: { left: 300, right: 332, top: 40, bottom: 72 },
      menuHeight: 500,
      innerHeight: 360,
    });
    const again = await import("../ui/lib/modal.js");
    again.togglePopover(tall.wrap);
    expect(tall.menu.style.top).toBe("0px");
    expect(tall.menu.style.maxHeight).toBe("360px");
    expect(tall.menu.style.overflowY).toBe("auto");
    again.togglePopover(tall.wrap);
    expect(tall.menu.style.maxHeight).toBe("");
    expect(tall.menu.style.overflowY).toBe("");
  });
});
