import { describe, expect, it, vi } from "vitest";
import { planQueueRowPatch, queueListSignature, syncQueueProgressFromMemory } from "../ui/views/queue.js";
import { patch } from "../ui/lib/store.js";
import * as Playback from "../ui/lib/playback.js";

const song = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  title: "t" + id,
  artist: "show",
  coverUrl: "https://img.example/" + id + ".jpg",
  favorited: false,
  pending: false,
  ...over,
});

describe("queueListSignature", () => {
  it("is empty for a missing or blank list", () => {
    expect(queueListSignature([], { selectMode: false })).toBe("empty\t0");
    expect(queueListSignature(null as unknown as [], { selectMode: true })).toBe("empty\t1");
  });

  it("stays stable when only progress / playhead fields change", () => {
    const a = queueListSignature([song(1, { progress: { positionSec: 0 } }), song(2)]);
    const b = queueListSignature([song(1, { progress: { positionSec: 90 } }), song(2)]);
    expect(a).toBe(b);
  });

  it("changes when membership, order, title, favorite, cover or select mode changes", () => {
    const base = queueListSignature([song(1), song(2)], { selectMode: false });
    expect(queueListSignature([song(2), song(1)], { selectMode: false })).not.toBe(base);
    expect(queueListSignature([song(1), song(2), song(3)], { selectMode: false })).not.toBe(base);
    expect(queueListSignature([song(1, { title: "改了" }), song(2)], { selectMode: false })).not.toBe(
      base
    );
    expect(queueListSignature([song(1, { favorited: true }), song(2)], { selectMode: false })).not.toBe(
      base
    );
    expect(
      queueListSignature([song(1, { coverUrl: "https://img.example/x.jpg" }), song(2)], {
        selectMode: false,
      })
    ).not.toBe(base);
    expect(queueListSignature([song(1), song(2)], { selectMode: true })).not.toBe(base);
  });
});

describe("syncQueueProgressFromMemory", () => {
  it("writes memory progress onto non-current DOM rows when signature is stable", () => {
    Playback.setPhase("playing", {
      current: { songId: 2 },
      hostSongId: 2,
      positionSec: 10,
      durationSec: 600,
    });
    patch({
      queueSongs: [
        song(1, {
          duration: 600,
          progress: { positionSec: 180, durationSec: 600, completed: false },
        }),
        song(2, {
          duration: 600,
          progress: { positionSec: 10, durationSec: 600, completed: false },
        }),
      ],
    });

    const row1 = {
      getAttribute: (name: string) =>
        name === "data-song-id" ? "1" : name === "data-duration" ? "600" : null,
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      querySelector: (q: string) => (q === "[data-prog-slot]" ? { innerHTML: "" } : null),
    };
    const row2 = {
      getAttribute: (name: string) =>
        name === "data-song-id" ? "2" : name === "data-duration" ? "600" : null,
      setAttribute: vi.fn(),
      removeAttribute: vi.fn(),
      querySelector: (q: string) => (q === "[data-prog-slot]" ? { innerHTML: "live" } : null),
    };
    const box = {
      querySelectorAll(sel: string) {
        if (sel !== "[data-row]") return [];
        return [row1, row2];
      },
    };

    const songs = [
      song(1, {
        duration: 600,
        progress: { positionSec: 180, durationSec: 600, completed: false },
      }),
      song(2, {
        duration: 600,
        progress: { positionSec: 10, durationSec: 600, completed: false },
      }),
    ];
    syncQueueProgressFromMemory(box as unknown as HTMLElement, songs);

    expect(row1.setAttribute).toHaveBeenCalled();
    // Current playing row must not be overwritten by the memory sync.
    expect(row2.setAttribute).not.toHaveBeenCalled();
  });
});

describe("planQueueRowPatch", () => {
  it("inserts all when the list was empty", () => {
    expect(planQueueRowPatch([], [1, 2]).kind).toBe("insert-all");
    expect(planQueueRowPatch([], [1, 2]).order).toEqual(["1", "2"]);
  });

  it("keeps nodes when id order is unchanged", () => {
    const plan = planQueueRowPatch([1, 2, 3], [1, 2, 3]);
    expect(plan.kind).toBe("keep");
  });

  it("patches by moving / inserting / removing instead of wiping", () => {
    const plan = planQueueRowPatch([1, 2, 3], [4, 1, 3]);
    expect(plan.kind).toBe("patch");
    expect(plan.remove).toEqual(["2"]);
    expect(plan.insert).toEqual(["4"]);
    expect(plan.order).toEqual(["4", "1", "3"]);
  });

  it("treats a cleared list as empty, not a wipe of unknown state", () => {
    expect(planQueueRowPatch([1, 2], []).kind).toBe("empty");
  });
});
