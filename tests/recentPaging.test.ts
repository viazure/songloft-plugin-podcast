import { describe, expect, it } from "vitest";
import { EPISODE_PAGE_SIZE, pageEpisodes } from "../ui/lib/episodePages.js";
import {
  nextRecentShown,
  recentListSignature,
} from "../ui/views/recent.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ep = (i: number, over: Record<string, unknown> = {}) => ({
  feedUrl: "https://feed.example/show",
  guid: `g-${i}`,
  title: `第 ${i} 期`,
  favorited: false,
  coverUrl: `https://img.example/${i}.jpg`,
  pubDateMs: 1_700_000_000_000 - i * 86_400_000,
  progress: { positionSec: 0, completed: false },
  ...over,
});

describe("recent paging helpers", () => {
  it("uses the shared 20-item page size for the first screen", () => {
    expect(EPISODE_PAGE_SIZE).toBe(20);
    const items = Array.from({ length: 45 }, (_, i) => ep(i));
    const page = pageEpisodes(items, 0, EPISODE_PAGE_SIZE);
    expect(page.items).toHaveLength(20);
    expect(page.hasMore).toBe(true);
    expect(page.nextOffset).toBe(20);
  });

  it("appends another 20 on load-more and hides when exhausted", () => {
    expect(nextRecentShown(0, 45)).toBe(20);
    expect(nextRecentShown(20, 45)).toBe(40);
    expect(nextRecentShown(40, 45)).toBe(45);
    expect(nextRecentShown(45, 45)).toBe(45);

    const last = pageEpisodes(
      Array.from({ length: 45 }, (_, i) => ep(i)),
      40,
      EPISODE_PAGE_SIZE
    );
    expect(last.items).toHaveLength(5);
    expect(last.hasMore).toBe(false);
  });

  it("treats a signature change as a reset-to-page-1 signal (queue membership excluded)", () => {
    const a = recentListSignature(Array.from({ length: 30 }, (_, i) => ep(i)));
    const b = recentListSignature(
      Array.from({ length: 30 }, (_, i) => ep(i, { songId: 100 + i, inQueue: true }))
    );
    expect(a).toBe(b);

    const c = recentListSignature(Array.from({ length: 31 }, (_, i) => ep(i)));
    expect(c).not.toBe(a);
    // Caller resets shown→0 when signature changes; first page is again 20.
    expect(nextRecentShown(0, 31)).toBe(20);
  });
});

describe("recent.js paging contract", () => {
  const src = readFileSync(resolve(process.cwd(), "ui/views/recent.js"), "utf8");

  it("pages with pageEpisodes / EPISODE_PAGE_SIZE and a load-more control", () => {
    expect(src).toMatch(/pageEpisodes/);
    expect(src).toMatch(/EPISODE_PAGE_SIZE/);
    expect(src).toMatch(/recentLoadMore/);
    expect(src).toMatch(/加载更多/);
    expect(src).not.toMatch(/AbortController/);
  });

  it("keeps empty / failure copy and bootPending guard", () => {
    expect(src).toMatch(/还没有更新/);
    expect(src).toMatch(/bootPending/);
    expect(src).toMatch(/recent-list-error|recentListError|setRecentListError/);
  });
});
