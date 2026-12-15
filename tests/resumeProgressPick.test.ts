import { describe, expect, it } from "vitest";
import { pickResumeProgressSource } from "../ui/lib/actions.js";

describe("pickResumeProgressSource", () => {
  it("prefers server latest over higher queue / row bookmarks", () => {
    const server = { positionSec: 120, durationSec: 600, completed: false };
    const queueSong = {
      id: 1,
      progress: { positionSec: 400, durationSec: 600, completed: false },
    };
    const ep = {
      progress: { positionSec: 500, durationSec: 600, completed: false },
    };
    expect(pickResumeProgressSource(ep, queueSong, server)).toBe(server);
  });

  it("falls back to queue then row when server is missing", () => {
    const queueSong = {
      id: 1,
      progress: { positionSec: 90, durationSec: 600, completed: false },
    };
    const ep = {
      progress: { positionSec: 40, durationSec: 600, completed: false },
    };
    expect(pickResumeProgressSource(ep, queueSong, null)).toBe(queueSong.progress);
    expect(pickResumeProgressSource(ep, null, null)).toBe(ep.progress);
    expect(pickResumeProgressSource(null, null, null)).toBeNull();
  });
});
