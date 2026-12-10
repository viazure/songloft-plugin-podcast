import { describe, expect, it } from "vitest";
import { planRecentListPatch, recentListSignature } from "../ui/views/recent.js";

const ep = (over = {}) => ({
  feedUrl: "https://feed.example/show",
  guid: "g-1",
  title: "一期",
  favorited: false,
  coverUrl: "https://img.example/a.jpg",
  pubDateMs: 1,
  progress: { positionSec: 0, completed: false },
  ...over,
});

describe("recentListSignature", () => {
  it("is empty for a missing or blank list", () => {
    expect(recentListSignature([])).toBe("empty");
    expect(recentListSignature(null)).toBe("empty");
  });

  it("stays stable when only queue-related fields change", () => {
    const a = recentListSignature([ep(), ep({ guid: "g-2", title: "二期" })]);
    const b = recentListSignature([
      ep({ inQueue: true, songId: 11 }),
      ep({ guid: "g-2", title: "二期", songId: 12 }),
    ]);
    expect(a).toBe(b);
  });

  it("stays stable when only live positionSec changes (paging must not reset)", () => {
    const a = recentListSignature([ep({ progress: { positionSec: 0, completed: false } })]);
    const b = recentListSignature([ep({ progress: { positionSec: 90, completed: false } })]);
    expect(a).toBe(b);
  });

  it("changes when title, favorite, cover, completed or identity changes", () => {
    const base = recentListSignature([ep()]);
    expect(recentListSignature([ep({ title: "改了" })])).not.toBe(base);
    expect(recentListSignature([ep({ favorited: true })])).not.toBe(base);
    expect(recentListSignature([ep({ coverUrl: "https://img.example/b.jpg" })])).not.toBe(base);
    expect(recentListSignature([ep({ progress: { positionSec: 0, completed: true } })])).not.toBe(
      base
    );
    expect(recentListSignature([ep({ guid: "other" })])).not.toBe(base);
    expect(recentListSignature([ep(), ep({ guid: "g-2" })])).not.toBe(base);
  });
});

describe("planRecentListPatch", () => {
  it("prepends new episodes that landed on top of the previous sequence", () => {
    const prev = [ep({ guid: "old-1" }), ep({ guid: "old-2" })];
    const next = [ep({ guid: "new" }), ep({ guid: "old-1" }), ep({ guid: "old-2" })];
    const plan = planRecentListPatch(prev, next);
    expect(plan.kind).toBe("prepend");
    expect(plan.added.map((e) => e.guid)).toEqual(["new"]);
  });

  it("keeps identity when only title / favorite / cover changes", () => {
    const prev = [ep(), ep({ guid: "g-2", title: "二期" })];
    const next = [ep({ title: "改了", favorited: true }), ep({ guid: "g-2", title: "二期" })];
    expect(planRecentListPatch(prev, next).kind).toBe("same-identity");
  });

  it("replaces when the sequence is not a prefix extension", () => {
    const prev = [ep({ guid: "a" }), ep({ guid: "b" })];
    const next = [ep({ guid: "b" }), ep({ guid: "a" })];
    expect(planRecentListPatch(prev, next).kind).toBe("replace");
  });
});
