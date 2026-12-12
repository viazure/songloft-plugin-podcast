import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { api, toast, store } = vi.hoisted(() => {
  const api = { updateSubscriptionSkip: vi.fn() };
  const toast = vi.fn();
  const store = { subs: [] as Array<Record<string, unknown>> };
  return { api, toast, store };
});

vi.mock("../ui/lib/api.js", () => ({ api }));
vi.mock("../ui/lib/toast.js", () => ({ toast, clearToast: vi.fn(), setToastMount: vi.fn() }));
vi.mock("../ui/lib/store.js", () => ({
  getData: () => ({ subs: store.subs }),
  patch: vi.fn((p: Record<string, unknown>) => {
    if (Array.isArray(p.subs)) store.subs = p.subs as Array<Record<string, unknown>>;
  }),
}));
vi.mock("../ui/lib/modal.js", () => ({ openModal: vi.fn(), closeModal: vi.fn() }));

import {
  formatClockInput,
  normalizeSkipPair,
  parseClockInput,
  saveSkipPair,
  skipSummary,
} from "../ui/lib/skipEditor.js";
import { patch } from "../ui/lib/store.js";

describe("parseClockInput", () => {
  it("accepts plain seconds", () => {
    expect(parseClockInput("90")).toBe(90);
    expect(parseClockInput(" 0 ")).toBe(0);
    expect(parseClockInput("")).toBe(0);
    expect(parseClockInput(null)).toBe(0);
  });

  it("accepts clock form", () => {
    expect(parseClockInput("1:30")).toBe(90);
    expect(parseClockInput("0:01:30")).toBe(90);
    expect(parseClockInput("1:02:03")).toBe(3723);
    expect(parseClockInput("1:")).toBe(60);
  });

  it("rejects junk instead of silently storing 0", () => {
    expect(parseClockInput("abc")).toBeNull();
    expect(parseClockInput("1:aa")).toBeNull();
    expect(parseClockInput("1:2:3:4")).toBeNull();
    expect(parseClockInput("-5")).toBeNull();
  });
});

describe("formatClockInput / skipSummary", () => {
  it("renders mm:ss and h:mm:ss, and blank for off", () => {
    expect(formatClockInput(0)).toBe("");
    expect(formatClockInput(90)).toBe("1:30");
    expect(formatClockInput(3723)).toBe("1:02:03");
  });

  it("summarises the configured skips", () => {
    expect(skipSummary(0, 0)).toBe("未设置");
    expect(skipSummary(30, 0)).toBe("片头 0:30");
    expect(skipSummary(0, 60)).toBe("片尾 1:00");
    expect(skipSummary(30, 90)).toBe("片头 0:30 · 片尾 1:30");
  });
});

describe("normalizeSkipPair", () => {
  it("clamps into the server range", () => {
    expect(normalizeSkipPair("1:30", "0:45")).toEqual({ intro: 90, outro: 45 });
    expect(normalizeSkipPair("9999", "-1")).toEqual({ intro: 600, outro: 0 });
    expect(normalizeSkipPair("", "")).toEqual({ intro: 0, outro: 0 });
  });
});

describe("saveSkipPair", () => {
  beforeEach(() => {
    api.updateSubscriptionSkip.mockReset();
    toast.mockReset();
    store.subs = [{ id: "sub-1", skipIntroSec: 0, skipOutroSec: 0 }];
    (patch as ReturnType<typeof vi.fn>).mockClear();
  });

  afterEach(() => {
    store.subs = [];
  });

  it("persists the pair and updates the local subs list", async () => {
    api.updateSubscriptionSkip.mockResolvedValue({
      ok: true,
      subscription: { skipIntroSec: 90, skipOutroSec: 30 },
    });

    const saved = await saveSkipPair("sub-1", "1:30", "0:30");

    expect(api.updateSubscriptionSkip).toHaveBeenCalledWith("sub-1", {
      skipIntroSec: 90,
      skipOutroSec: 30,
    });
    expect(saved).toEqual({ intro: 90, outro: 30 });
    expect(store.subs[0]).toMatchObject({ id: "sub-1", skipIntroSec: 90, skipOutroSec: 30 });
  });

  it("uses the server's clamped values when it returns them", async () => {
    api.updateSubscriptionSkip.mockResolvedValue({
      ok: true,
      subscription: { skipIntroSec: 600, skipOutroSec: 0 },
    });

    const saved = await saveSkipPair("sub-1", "9999", "0");
    expect(saved).toEqual({ intro: 600, outro: 0 });
    expect(store.subs[0]).toMatchObject({ skipIntroSec: 600, skipOutroSec: 0 });
  });

  it("throws and leaves the local list alone when the server refuses", async () => {
    api.updateSubscriptionSkip.mockResolvedValue({ ok: false, error: "boom" });

    await expect(saveSkipPair("sub-1", "60", "0")).rejects.toThrow("boom");
    expect(store.subs[0]).toMatchObject({ skipIntroSec: 0, skipOutroSec: 0 });
  });
});
