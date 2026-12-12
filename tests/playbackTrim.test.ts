import { describe, expect, it } from "vitest";
import {
  applyIntroSkip,
  MAX_SKIP_SEC,
  MIN_PLAYABLE_SEC,
  outroSeekSec,
  shouldSkipOutro,
  trimSecondsFor,
} from "../ui/lib/playbackTrim.js";

describe("trimSecondsFor", () => {
  it("clamps to 0..MAX_SKIP_SEC integers", () => {
    expect(trimSecondsFor(-3)).toBe(0);
    expect(trimSecondsFor(12.6)).toBe(13);
    expect(trimSecondsFor(MAX_SKIP_SEC + 10)).toBe(MAX_SKIP_SEC);
    expect(trimSecondsFor("")).toBe(0);
    expect(trimSecondsFor("40")).toBe(40);
  });
});

describe("applyIntroSkip", () => {
  it("seeks to intro only when there is no mid-track progress", () => {
    expect(applyIntroSkip(null, 90)).toBe(90);
    expect(applyIntroSkip(undefined, 90)).toBe(90);
  });

  it("trusts saved progress even when it sits inside the intro", () => {
    expect(applyIntroSkip(30, 90)).toBe(30);
    expect(applyIntroSkip(120, 90)).toBe(120);
  });

  it("leaves progress alone when skip is off", () => {
    expect(applyIntroSkip(null, 0)).toBeNull();
    expect(applyIntroSkip(40, 0)).toBe(40);
  });

  it("clamps intro so short episodes keep MIN_PLAYABLE_SEC", () => {
    // 50s episode with 40s intro → max intro = 20
    expect(applyIntroSkip(null, 40, 50)).toBe(50 - MIN_PLAYABLE_SEC);
    // tiny episode shorter than MIN_PLAYABLE_SEC → no intro jump
    expect(applyIntroSkip(null, 40, 20)).toBeNull();
  });
});

describe("shouldSkipOutro", () => {
  it("fires when remaining time is inside the outro window", () => {
    expect(
      shouldSkipOutro({
        positionSec: 950,
        durationSec: 1000,
        skipOutroSec: 60,
        songId: 1,
        firedSongId: null,
      })
    ).toBe(true);
    expect(
      shouldSkipOutro({
        positionSec: 940,
        durationSec: 1000,
        skipOutroSec: 60,
        songId: 1,
      })
    ).toBe(true);
  });

  it("does not fire when remaining time is outside the window", () => {
    expect(
      shouldSkipOutro({
        positionSec: 900,
        durationSec: 1000,
        skipOutroSec: 60,
        songId: 1,
      })
    ).toBe(false);
  });

  it("latches per songId and clears for a different song", () => {
    expect(
      shouldSkipOutro({
        positionSec: 990,
        durationSec: 1000,
        skipOutroSec: 30,
        songId: 7,
        firedSongId: 7,
      })
    ).toBe(false);
    expect(
      shouldSkipOutro({
        positionSec: 990,
        durationSec: 1000,
        skipOutroSec: 30,
        songId: 8,
        firedSongId: 7,
      })
    ).toBe(true);
  });

  it("refuses without duration or with skip off", () => {
    expect(
      shouldSkipOutro({ positionSec: 10, durationSec: null, skipOutroSec: 30, songId: 1 })
    ).toBe(false);
    expect(
      shouldSkipOutro({ positionSec: 990, durationSec: 1000, skipOutroSec: 0, songId: 1 })
    ).toBe(false);
  });

  it("clamps a huge outro so short episodes are not finished at t=0", () => {
    // 120s episode, 600s outro → effective window = last 90s (from t=30).
    expect(
      shouldSkipOutro({
        positionSec: 0,
        durationSec: 120,
        skipOutroSec: 600,
        songId: 1,
      })
    ).toBe(false);
    expect(
      shouldSkipOutro({
        positionSec: 30,
        durationSec: 120,
        skipOutroSec: 600,
        songId: 1,
      })
    ).toBe(true);
  });
});

describe("outroSeekSec", () => {
  it("lands 0.4s before the true end", () => {
    expect(outroSeekSec(100)).toBeCloseTo(99.6, 5);
    expect(outroSeekSec(0)).toBe(0);
  });
});
