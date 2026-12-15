import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetProgressFlushForTests,
  hostPosTrailSuggestsScrub,
  previousSongIdInQueue,
  pushHostPosTrail,
  queueIdsFromHostState,
  shouldArmHostPrevBounceHold,
} from "../ui/lib/actions.js";

describe("queueIdsFromHostState / previousSongIdInQueue", () => {
  it("reads live queue ids from getState shapes", () => {
    expect(queueIdsFromHostState({ queue: [1, 2, 3] })).toEqual([1, 2, 3]);
    expect(queueIdsFromHostState({ songs: [{ id: 9 }, { id: 8 }] })).toEqual([9, 8]);
    expect(queueIdsFromHostState(null)).toEqual([]);
  });

  it("picks the predecessor for host prev promotion", () => {
    expect(previousSongIdInQueue([10, 20, 30], 20)).toBe(10);
    expect(previousSongIdInQueue([10, 20], 10)).toBeNull();
  });
});

describe("shouldArmHostPrevBounceHold", () => {
  const queue = [10, 20, 30];

  it("arms only for A@~0 → previous(A), not same-song scrub", () => {
    expect(
      shouldArmHostPrevBounceHold({ fromId: 20, toId: 20, fromPos: 0, queue })
    ).toBe(false);
    expect(
      shouldArmHostPrevBounceHold({ fromId: 20, toId: 10, fromPos: 0.5, queue })
    ).toBe(true);
  });

  it("does not arm when leaving mid-track to a non-previous id", () => {
    expect(
      shouldArmHostPrevBounceHold({ fromId: 20, toId: 30, fromPos: 0, queue })
    ).toBe(false);
    expect(
      shouldArmHostPrevBounceHold({ fromId: 20, toId: 10, fromPos: 40, queue })
    ).toBe(false);
  });
});

describe("hostPosTrail scrub vs prev restart", () => {
  beforeEach(() => {
    __resetProgressFlushForTests();
  });

  it("treats a single mid→0 jump as prev restart (not scrub)", () => {
    const t0 = 1_000_000;
    pushHostPosTrail(20, 120, t0);
    pushHostPosTrail(20, 0, t0 + 50);
    expect(hostPosTrailSuggestsScrub(20, 120, 0, t0 + 50)).toBe(false);
  });

  it("treats a descending scrub chain ending at 0 as scrub", () => {
    const t0 = 2_000_000;
    pushHostPosTrail(20, 120, t0);
    pushHostPosTrail(20, 80, t0 + 100);
    pushHostPosTrail(20, 40, t0 + 200);
    pushHostPosTrail(20, 0, t0 + 300);
    expect(hostPosTrailSuggestsScrub(20, 40, 0, t0 + 300)).toBe(true);
  });

  it("clears trail on forward playback so later mid→0 is not a scrub", () => {
    const t0 = 3_000_000;
    pushHostPosTrail(20, 100, t0);
    pushHostPosTrail(20, 110, t0 + 100);
    pushHostPosTrail(20, 120, t0 + 200);
    pushHostPosTrail(20, 0, t0 + 250);
    expect(hostPosTrailSuggestsScrub(20, 120, 0, t0 + 250)).toBe(false);
  });
});

describe("UI host prev promotion policy", () => {
  it("promotes only on uiPrevPromoteNeed; no blind mid→0 Host.play(prev)", () => {
    const src = readFileSync(resolve(process.cwd(), "ui/lib/actions.js"), "utf8");
    expect(src).toMatch(/function noteSameSongSeekToStart/);
    expect(src).toMatch(/no_need_skip_promote/);
    expect(src).toMatch(/uiPrevPromoteNeed/);
    expect(src).toMatch(/ackUiPrevPromote/);
    expect(src).toMatch(/Never arm blind delayed promote/);
    expect(src).not.toMatch(/maybePromoteHostPrevRestart/);
    expect(src).not.toMatch(/Single mid→0 jump → promote immediately/);
  });
});
