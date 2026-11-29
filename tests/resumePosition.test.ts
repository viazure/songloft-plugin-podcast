import { describe, expect, it } from "vitest";
import { resumeSeekSec } from "../ui/lib/resumePosition.js";

describe("resumeSeekSec", () => {
  it("returns saved mid-track position", () => {
    expect(
      resumeSeekSec({ positionSec: 900, durationSec: 1800, completed: false }, 1800)
    ).toBe(900);
  });

  it("starts over when progress is tiny", () => {
    expect(resumeSeekSec({ positionSec: 3, durationSec: 1800, completed: false }, 1800)).toBeNull();
  });

  it("starts over when already finished / near end", () => {
    expect(
      resumeSeekSec({ positionSec: 1798, durationSec: 1800, completed: false }, 1800)
    ).toBeNull();
    expect(
      resumeSeekSec({ positionSec: 1800, durationSec: 1800, completed: true }, 1800)
    ).toBeNull();
  });
});
