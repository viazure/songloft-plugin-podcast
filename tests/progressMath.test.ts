import { describe, expect, it } from "vitest";
import {
  COMPLETED_NEAR_END_SEC,
  effectiveProgress,
  isEpisodeCompleted,
  isNearEnd,
  nearEndWindowSec,
  resolveDurationSec,
  resumeSeekSec,
} from "../src/progressMath";

describe("progressMath", () => {
  it("resolves poisoned progress duration down to episode length", () => {
    expect(resolveDurationSec(7623, 1941)).toBe(1941);
    expect(resolveDurationSec(1941, null)).toBe(1941);
    expect(resolveDurationSec(null, 1941)).toBe(1941);
  });

  it("prefers slightly shorter host/file duration over longer RSS", () => {
    // 29:00 file vs 29:36 iTunes — host advances at file end; UI must not show ~36s left.
    expect(resolveDurationSec(1740, 1776, 1740)).toBe(1740);
    expect(resolveDurationSec(1740, 1776, 100)).toBe(1740);
    // Absurdly short host duration mid-track still loses to RSS.
    expect(resolveDurationSec(60, 1776, 100)).toBe(1776);
  });

  it("marks within ~3s of end as completed after heal", () => {
    const healed = effectiveProgress(
      { positionSec: 1939, durationSec: 7623, completed: false },
      1941
    );
    expect(healed?.durationSec).toBe(1941);
    expect(healed?.completed).toBe(true);
    expect(COMPLETED_NEAR_END_SEC).toBe(3);
    expect(isEpisodeCompleted(1939, 1941, false)).toBe(true);
    // 4s+ short must not count as done under the tighter window.
    expect(isEpisodeCompleted(1937, 1941, false)).toBe(false);
  });

  it("does not treat short-episode mid-play as near end", () => {
    expect(nearEndWindowSec(20)).toBe(2);
    expect(isNearEnd(1, 20)).toBe(false);
    expect(isNearEnd(18, 20)).toBe(true);
    expect(isNearEnd(30, 60)).toBe(false);
    expect(isNearEnd(58, 60)).toBe(true);
    expect(isNearEnd(56, 60)).toBe(false);
  });

  it("does not mark a 31min show done with more than ~3s remaining", () => {
    const dur = 31 * 60;
    expect(isNearEnd(dur - 70, dur)).toBe(false);
    expect(isNearEnd(dur - 10, dur)).toBe(false);
    expect(isNearEnd(dur - 4, dur)).toBe(false);
    expect(isNearEnd(dur - 3, dur)).toBe(true);
  });

  it("keeps longer host duration when position already passed a too-short episode length", () => {
    // RSS said ~32min but audio is ~2h; user is at 40min — must not snap to 32min「已听完」.
    expect(resolveDurationSec(7623, 1941, 2400)).toBe(7623);
    const healed = effectiveProgress(
      { positionSec: 2400, durationSec: 7623, completed: true },
      1941
    );
    expect(healed?.durationSec).toBe(7623);
    // Completion is sticky now: only a return to the intro clears it.
    expect(healed?.completed).toBe(true);
  });

  it("keeps sticky completed even while position is mid-track", () => {
    expect(isEpisodeCompleted(300, 3600, true)).toBe(true);
    expect(isEpisodeCompleted(3597, 3600, true)).toBe(true);
    expect(isEpisodeCompleted(3590, 3600, true)).toBe(true);
    expect(isEpisodeCompleted(300, 3600, true, false, true)).toBe(false);
  });

  it("resumeSeekSec returns mid-track bookmarks only", () => {
    expect(resumeSeekSec({ positionSec: 900, durationSec: 1800, completed: false }, 1800)).toBe(900);
    expect(resumeSeekSec({ positionSec: 3, durationSec: 1800, completed: false }, 1800)).toBeNull();
    expect(resumeSeekSec({ positionSec: 1797, durationSec: 1800, completed: false }, 1800)).toBeNull();
  });
});
