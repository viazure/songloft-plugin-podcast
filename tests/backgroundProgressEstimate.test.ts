import { describe, expect, it } from "vitest";
import {
  estimatedPlayingPositionSec,
  BACKGROUND_ESTIMATE_SLACK_SEC,
} from "../ui/lib/playback.js";

describe("background leave position estimate", () => {
  const observedAt = 1_000_000;

  it("adds elapsed playing time when the last host sample is stale", () => {
    const pos = estimatedPlayingPositionSec(
      {
        phase: "playing",
        positionSec: 3709.412,
        durationSec: 3971,
        buffering: false,
        positionObservedAt: observedAt,
      },
      observedAt + 262_000
    );
    expect(pos).toBeGreaterThan(3971 - 3);
    expect(pos).toBeLessThanOrEqual(3971);
  });

  it("does not invent progress after a pause-sized gap", () => {
    const pos = estimatedPlayingPositionSec(
      {
        phase: "playing",
        positionSec: 3709.412,
        durationSec: 3971,
        buffering: false,
        positionObservedAt: observedAt,
      },
      observedAt + (262 + BACKGROUND_ESTIMATE_SLACK_SEC + 30) * 1000
    );
    expect(pos).toBe(3709.412);
  });

  it("does not extrapolate while paused or buffering", () => {
    const base = {
      positionSec: 100,
      durationSec: 400,
      positionObservedAt: observedAt,
    };
    expect(
      estimatedPlayingPositionSec({ ...base, phase: "paused", buffering: false }, observedAt + 60_000)
    ).toBe(100);
    expect(
      estimatedPlayingPositionSec({ ...base, phase: "playing", buffering: true }, observedAt + 60_000)
    ).toBe(100);
  });
});
