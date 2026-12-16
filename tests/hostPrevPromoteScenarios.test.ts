/**
 * Contract tests: without uiPrevPromoteNeed, mid→0 must never Host.play(prev)
 * (0.7.5–0.7.6 stole「下一首」). With need, promote once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { host, api } = vi.hoisted(() => {
  const host = {
    hasSetQueue: vi.fn(() => true),
    getState: vi.fn(async () => ({ is_playing: false, queue: [10, 20, 30] })),
    onStateChange: vi.fn(() => () => {}),
    play: vi.fn(async () => {}),
    pause: vi.fn(async () => {}),
    replaceQueueAndPlay: vi.fn(async () => {}),
    setPlayMode: vi.fn(async () => {}),
    seek: vi.fn(async () => {}),
  };
  const api = {
    saveProgress: vi.fn(async () => ({ ok: true })),
    rememberSongMapping: vi.fn(async () => ({ ok: true })),
    queueRemove: vi.fn(async () => ({ ok: true })),
    queue: vi.fn(async () => ({ ok: true, songs: [], meta: null })),
    status: vi.fn(async () => ({ ok: true, uiPrevPromoteNeed: null })),
    ackUiPrevPromote: vi.fn(async () => ({ ok: true, cleared: true })),
    clientLog: vi.fn(async () => ({ ok: true })),
  };
  return { host, api };
});

vi.mock("../ui/lib/toast.js", () => ({ toast: vi.fn(), clearToast: vi.fn() }));
vi.mock("../ui/lib/modal.js", () => ({
  openModal: vi.fn(),
  closeModal: vi.fn(),
  uiConfirm: vi.fn(async () => true),
  closePopovers: vi.fn(),
}));
vi.mock("../ui/lib/host.js", () => host);
vi.mock("../ui/lib/api.js", () => ({ api }));

import * as Playback from "../ui/lib/playback.js";
import { patch } from "../ui/lib/store.js";
import {
  __resetProgressFlushForTests,
  getUiPrevPromoteDiag,
  nextSongIdInQueue,
  setCapabilities,
  startProgressTracking,
} from "../ui/lib/actions.js";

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

describe("nextSongIdInQueue", () => {
  it("picks the successor", () => {
    expect(nextSongIdInQueue([10, 20, 30], 20)).toBe(30);
    expect(nextSongIdInQueue([10, 20, 30], 30)).toBeNull();
  });
});

describe("host next vs prev promote scenarios", () => {
  let stopTracking: (() => void) | null = null;
  let stateListener: ((st: Record<string, unknown>) => void) | null = null;

  beforeEach(() => {
    const g = globalThis as typeof globalThis & { document?: Document };
    if (!g.document || typeof g.document.addEventListener !== "function") {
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
        dispatchEvent(ev: Event) {
          for (const fn of listeners.get(ev.type) || []) fn(ev);
          return true;
        },
        querySelector: () => null,
      } as unknown as Document;
    }
    setVisibility("visible");
    vi.clearAllMocks();
    vi.useFakeTimers();
    __resetProgressFlushForTests();
    setCapabilities({ available: true, hasPlayer: true });
    patch({
      queueSongs: [
        { id: 10, title: "A", feedUrl: "https://ex/a", guid: "a", durationSec: 600 },
        { id: 20, title: "B", feedUrl: "https://ex/b", guid: "b", durationSec: 600 },
        { id: 30, title: "C", feedUrl: "https://ex/c", guid: "c", durationSec: 600 },
      ],
    });
    api.status.mockResolvedValue({ ok: true, uiPrevPromoteNeed: null });
    host.onStateChange.mockImplementation((fn: (st: Record<string, unknown>) => void) => {
      stateListener = fn;
      return () => {
        stateListener = null;
      };
    });
    stopTracking = startProgressTracking();
    Playback.setPhase("playing", {
      current: {
        songId: 20,
        feedUrl: "https://ex/b",
        guid: "b",
        title: "B",
        durationSec: 600,
      },
      positionSec: 120,
      durationSec: 600,
      hostSongId: 20,
    });
  });

  afterEach(() => {
    if (stopTracking) stopTracking();
    stopTracking = null;
    stateListener = null;
    vi.useRealTimers();
    __resetProgressFlushForTests();
  });

  function emit(st: Record<string, unknown>) {
    if (!stateListener) throw new Error("no state listener");
    stateListener(st);
  }

  it("mid→0 without need never Host.play(prev) even after delay (protects next)", async () => {
    emit({
      is_playing: true,
      current_time: 0.2,
      duration: 600,
      current_song: { id: 20, title: "B" },
      queue: [10, 20, 30],
    });
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(800);
    expect(host.play).not.toHaveBeenCalled();
    expect(api.ackUiPrevPromote).not.toHaveBeenCalled();
    const notes = getUiPrevPromoteDiag().map((d) => d.note);
    expect(notes).toContain("no_need_skip_promote");
  });

  it("host next mid→0 frame then A→next never Host.play(prev)", async () => {
    emit({
      is_playing: true,
      current_time: 0.2,
      duration: 600,
      current_song: { id: 20, title: "B" },
      queue: [10, 20, 30],
    });
    await vi.advanceTimersByTimeAsync(50);
    emit({
      is_playing: true,
      current_time: 1,
      duration: 600,
      current_song: { id: 30, title: "C" },
      queue: [10, 20, 30],
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(host.play).not.toHaveBeenCalled();
  });

  it("uiPrevPromoteNeed promotes once", async () => {
    api.status.mockResolvedValue({
      ok: true,
      uiPrevPromoteNeed: { songId: 20, ageMs: 10 },
    });
    emit({
      is_playing: true,
      current_time: 0,
      duration: 600,
      current_song: { id: 20, title: "B" },
      queue: [10, 20, 30],
    });
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(20);
    expect(host.play).toHaveBeenCalledWith(10);
    expect(api.ackUiPrevPromote).toHaveBeenCalledWith(20);
    const notes = getUiPrevPromoteDiag().map((d) => d.note);
    expect(notes).toContain("need");
  });

  it("scrub chain does not Host.play(prev)", async () => {
    emit({
      is_playing: true,
      current_time: 80,
      duration: 600,
      current_song: { id: 20, title: "B" },
      queue: [10, 20, 30],
    });
    emit({
      is_playing: true,
      current_time: 40,
      duration: 600,
      current_song: { id: 20, title: "B" },
      queue: [10, 20, 30],
    });
    emit({
      is_playing: true,
      current_time: 0.2,
      duration: 600,
      current_song: { id: 20, title: "B" },
      queue: [10, 20, 30],
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(host.play).not.toHaveBeenCalled();
  });
});
