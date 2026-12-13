import { describe, expect, it } from "vitest";
import {
  previousSongIdInQueue,
  queueIdsFromHostState,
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
