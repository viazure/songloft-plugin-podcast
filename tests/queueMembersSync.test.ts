import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { api } = vi.hoisted(() => ({
  api: { status: vi.fn() },
}));

vi.mock("../ui/lib/api.js", () => ({ api }));

import { startQueueMembersSync } from "../ui/lib/sync.js";
import { patch } from "../ui/lib/store.js";

function setVisibility(state: "visible" | "hidden") {
  const doc = globalThis as typeof globalThis & {
    document: Document & { hidden: boolean; visibilityState: string };
  };
  Object.defineProperty(doc.document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  Object.defineProperty(doc.document, "hidden", {
    configurable: true,
    get: () => state === "hidden",
  });
}

describe("startQueueMembersSync", () => {
  let stop: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    api.status.mockReset();
    const g = globalThis as typeof globalThis & { document?: Document };
    const listeners = new Map<string, Set<EventListener>>();
    g.document = {
      visibilityState: "visible",
      hidden: false,
      addEventListener(type: string, fn: EventListener) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: EventListener) {
        listeners.get(type)?.delete(fn);
      },
      querySelector: () => null,
      querySelectorAll: () => [],
    } as unknown as Document;
    setVisibility("visible");
    patch({ queueSongs: [] });
  });

  afterEach(() => {
    if (stop) stop();
    stop = null;
    vi.useRealTimers();
  });

  it("baselines the first rev then reloads queue only after a bump", async () => {
    const revs = [3, 3, 4];
    api.status.mockImplementation(async () => ({
      ok: true,
      queueMembersRev: revs.shift() ?? 4,
    }));
    const reloadQueue = vi.fn(async () => {});

    stop = startQueueMembersSync(reloadQueue, { intervalMs: 100 });
    await Promise.resolve();
    expect(reloadQueue).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);
    await Promise.resolve();
    expect(reloadQueue).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);
    await Promise.resolve();
    expect(reloadQueue).toHaveBeenCalledTimes(1);
  });

  it("does not treat an unknown signature as an empty playlist", async () => {
    patch({ queueSongs: [{ id: 1 }, { id: 2 }] });
    api.status.mockResolvedValue({
      ok: true,
      queueMembersRev: 0,
      queueSignature: null,
    });
    const reloadQueue = vi.fn(async () => {});
    stop = startQueueMembersSync(reloadQueue, { intervalMs: 100 });
    await Promise.resolve();
    await Promise.resolve();
    expect(reloadQueue).not.toHaveBeenCalled();
  });

  it("does not treat a cached queueSignature mismatch as a live host read", async () => {
    patch({ queueSongs: [{ id: 1 }, { id: 2 }] });
    api.status.mockResolvedValue({
      ok: true,
      queueMembersRev: 0,
      queueSignature: "9,8",
    });
    const reloadQueue = vi.fn(async () => {});
    stop = startQueueMembersSync(reloadQueue, { intervalMs: 100 });
    await vi.advanceTimersByTimeAsync(250);
    expect(reloadQueue).not.toHaveBeenCalled();
  });

  it("does not poll while hidden", async () => {
    setVisibility("hidden");
    api.status.mockResolvedValue({ ok: true, queueMembersRev: 1 });
    const reloadQueue = vi.fn(async () => {});
    stop = startQueueMembersSync(reloadQueue, { intervalMs: 100 });
    await vi.advanceTimersByTimeAsync(250);
    expect(api.status).not.toHaveBeenCalled();
    expect(reloadQueue).not.toHaveBeenCalled();
  });
});
