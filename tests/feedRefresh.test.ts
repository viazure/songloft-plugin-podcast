import { afterEach, describe, expect, it, vi } from "vitest";
import {
  REFRESH_BUSY_TOAST,
  __resetFeedRefreshForTests,
  applyRefreshButtonBusy,
  awaitRefreshAccept,
  humanizeRefreshFailure,
  isChannelRefreshBusy,
  isFeedRefreshing,
  isFullRefreshBusy,
  isSkippedBusy,
  onFeedRefreshState,
  runFeedRefresh,
  runFeedRefreshOne,
  formatRefreshHint,
  waitUntilFullRefreshIdle,
  waitUntilSubscriptionRefreshIdle,
} from "../ui/lib/feedRefresh.js";

afterEach(() => {
  __resetFeedRefreshForTests();
});

describe("runFeedRefresh", () => {
  it("returns noop when a full refresh is already in flight instead of starting another", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const refreshAll = vi.fn(async () => {
      await gate;
      return { ok: true, started: true };
    });
    const p1 = runFeedRefresh({ refreshAll });
    const p2 = runFeedRefresh({ refreshAll });
    expect(isFullRefreshBusy()).toBe(true);
    expect(refreshAll).toHaveBeenCalledTimes(1);
    await expect(p2).resolves.toEqual({ noop: true });
    release();
    await p1;
    expect(isFullRefreshBusy()).toBe(false);
  });

  it("clears busy after refreshAll throws a real error", async () => {
    const states: boolean[] = [];
    const stop = onFeedRefreshState((busy) => states.push(busy));
    await expect(
      runFeedRefresh({
        refreshAll: async () => {
          throw new Error("network down");
        },
      })
    ).rejects.toThrow(/network down/);
    stop();
    expect(isFeedRefreshing()).toBe(false);
    expect(states).toContain(true);
    expect(states[states.length - 1]).toBe(false);
  });

  it("maps skipped_busy throws into a skipped result instead of rejecting", async () => {
    const result = await runFeedRefresh({
      refreshAll: async () => {
        throw new Error("skipped_busy");
      },
    });
    expect(result).toMatchObject({ ok: false, skipped: true });
    expect(isSkippedBusy(result)).toBe(true);
    expect(humanizeRefreshFailure(result)).toBe(REFRESH_BUSY_TOAST);
    expect(humanizeRefreshFailure(result)).not.toMatch(/skipped_busy/);
  });

  it("waits for refreshFull to clear when the accept path returns started", async () => {
    let full = true;
    const api = {
      status: vi.fn(async () => {
        const snapshot = { refreshBusy: full, refreshFull: full, refreshOneIds: [] as string[] };
        full = false;
        return snapshot;
      }),
    };
    const after = vi.fn(async () => undefined);
    await runFeedRefresh({
      refreshAll: async () => ({ ok: true, started: true }),
      afterRefresh: async (r) => {
        const wait = await waitUntilFullRefreshIdle(api, { pollMs: 1, timeoutMs: 1000 });
        expect(wait.timedOut).toBe(false);
        await after(r);
      },
    });
    expect(after).toHaveBeenCalledTimes(1);
    expect(api.status.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it("allows a channel refresh while a full refresh is in flight", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const p1 = runFeedRefresh({
      refreshAll: async () => {
        await gate;
        return { ok: true, started: true };
      },
    });
    const one = await runFeedRefreshOne({
      subscriptionId: "sub-a",
      refreshOne: async () => ({ ok: true, started: true }),
    });
    expect(one).not.toEqual({ noop: true });
    expect(isFullRefreshBusy()).toBe(true);
    expect(isChannelRefreshBusy("sub-a")).toBe(false); // finished immediately
    release();
    await p1;
  });

  it("coalesces the same channel id but not different channels", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const refreshOne = vi.fn(async () => {
      await gate;
      return { ok: true, started: true };
    });
    const p1 = runFeedRefreshOne({ subscriptionId: "a", refreshOne });
    const dup = await runFeedRefreshOne({ subscriptionId: "a", refreshOne });
    expect(dup).toEqual({ noop: true });
    expect(refreshOne).toHaveBeenCalledTimes(1);

    const other = vi.fn(async () => ({ ok: true, started: true }));
    const p2 = runFeedRefreshOne({ subscriptionId: "b", refreshOne: other });
    expect(other).toHaveBeenCalledTimes(1);
    release();
    await p1;
    await p2;
  });

  it("awaits refreshOneIds for a one-channel accept", async () => {
    let ids = ["sub-a"];
    const api = {
      status: vi.fn(async () => {
        const snapshot = { refreshBusy: ids.length > 0, refreshFull: false, refreshOneIds: ids.slice() };
        ids = [];
        return snapshot;
      }),
    };
    const after = vi.fn(async () => undefined);
    await runFeedRefreshOne({
      subscriptionId: "sub-a",
      refreshOne: async () => ({ ok: true, started: true }),
      afterRefresh: async (r) => {
        const wait = await awaitRefreshAccept(r, api, {
          subscriptionId: "sub-a",
          pollMs: 1,
          timeoutMs: 1000,
        });
        expect(wait.timedOut).toBe(false);
        expect(wait.started).toBe(true);
        await after(r);
      },
    });
    expect(after).toHaveBeenCalledTimes(1);
    expect(api.status.mock.calls.length).toBeGreaterThanOrEqual(1);
  });
});

describe("awaitRefreshAccept scopes", () => {
  it("full wait ignores unrelated oneIds; one wait ignores refreshFull", async () => {
    let n = 0;
    const api = {
      status: vi.fn(async () => {
        n += 1;
        if (n === 1) {
          return { refreshBusy: true, refreshFull: true, refreshOneIds: ["other"] };
        }
        return { refreshBusy: true, refreshFull: false, refreshOneIds: ["other"] };
      }),
    };
    const full = await awaitRefreshAccept({ ok: true, started: true }, api, {
      pollMs: 1,
      timeoutMs: 1000,
    });
    expect(full).toMatchObject({ timedOut: false, started: true });
    expect(n).toBe(2);

    n = 0;
    const api2 = {
      status: vi.fn(async () => {
        n += 1;
        if (n === 1) {
          return { refreshBusy: true, refreshFull: true, refreshOneIds: ["mine"] };
        }
        return { refreshBusy: true, refreshFull: true, refreshOneIds: [] };
      }),
    };
    const one = await awaitRefreshAccept({ ok: true, started: true }, api2, {
      subscriptionId: "mine",
      pollMs: 1,
      timeoutMs: 1000,
    });
    expect(one).toMatchObject({ timedOut: false, started: true });
    expect(await waitUntilSubscriptionRefreshIdle(api2, "mine", { pollMs: 1, timeoutMs: 100 })).toMatchObject({
      timedOut: false,
    });
  });
});

describe("applyRefreshButtonBusy", () => {
  it("swaps the icon for a .q-spinner while busy without disabling the control", () => {
    const idleHtml =
      '<span data-icon="rotateCcw" data-size="16" class="ico" style="width:16px;height:16px"></span>';
    const classes = new Set<string>();
    const attrs = new Map<string, string>();
    const dataset: Record<string, string> = {};
    const btn = {
      disabled: false,
      innerHTML: idleHtml,
      dataset,
      classList: {
        add: (name: string) => {
          classes.add(name);
        },
        remove: (name: string) => {
          classes.delete(name);
        },
        contains: (name: string) => classes.has(name),
      },
      setAttribute: (name: string, value: string) => {
        attrs.set(name, value);
      },
      removeAttribute: (name: string) => {
        attrs.delete(name);
      },
      getAttribute: (name: string) => (attrs.has(name) ? attrs.get(name)! : null),
      hasAttribute: (name: string) => attrs.has(name),
      querySelector: (sel: string) => {
        if (sel.includes("q-spinner")) {
          return String(btn.innerHTML).includes("q-spinner") ? {} : null;
        }
        if (sel.includes("data-size") || sel.includes(".ico") || sel.includes("data-icon")) {
          if (!String(btn.innerHTML).includes("rotateCcw") && !String(btn.innerHTML).includes("data-size")) {
            return null;
          }
          return {
            getAttribute: (name: string) => {
              if (name === "data-size") return "16";
              if (name === "style") return "width:16px;height:16px";
              return null;
            },
          };
        }
        return null;
      },
    };
    applyRefreshButtonBusy(btn as unknown as HTMLElement, true);
    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect(btn.classList.contains("is-refreshing")).toBe(true);
    expect(String(btn.innerHTML)).toMatch(/q-spinner/);
    applyRefreshButtonBusy(btn as unknown as HTMLElement, false);
    expect(btn.disabled).toBe(false);
    expect(btn.hasAttribute("aria-busy")).toBe(false);
    expect(String(btn.innerHTML)).toMatch(/rotateCcw/);
  });
});

describe("formatRefreshHint", () => {
  it("names the show currently being fetched", () => {
    expect(
      formatRefreshHint({
        refreshActive: [{ title: "Hacker News 每日播报" }],
        refreshCompletedCount: 0,
        refreshTotalCount: 12,
      })
    ).toBe("正在获取「Hacker News 每日播报」更新（1/12）");
  });
});

describe("waitUntilFullRefreshIdle onStatus", () => {
  it("notifies each poll so the recent list can paint incrementally", async () => {
    let n = 0;
    const api = {
      status: vi.fn(async () => {
        n += 1;
        return {
          refreshBusy: n < 2,
          refreshFull: n < 2,
          refreshOneIds: n < 2 ? ["a"] : [],
          refreshActive: n < 2 ? [{ id: "a", title: "Show A" }] : [],
          refreshCompletedCount: n < 2 ? 0 : 1,
          refreshTotalCount: 1,
        };
      }),
    };
    const onStatus = vi.fn();
    const wait = await waitUntilFullRefreshIdle(api, { pollMs: 1, timeoutMs: 1000, onStatus });
    expect(wait.timedOut).toBe(false);
    expect(onStatus).toHaveBeenCalled();
  });
});

describe("skipped_busy copy", () => {
  it("never exposes the raw reason code in humanized text", () => {
    expect(isSkippedBusy(new Error("skipped_busy"))).toBe(true);
    expect(isSkippedBusy({ ok: false, skipped: true, error: "skipped_busy" })).toBe(true);
    expect(humanizeRefreshFailure(new Error("Error: skipped_busy"))).toBe(REFRESH_BUSY_TOAST);
    expect(humanizeRefreshFailure(new Error("skipped_busy"))).not.toMatch(/skipped_busy/);
    expect(REFRESH_BUSY_TOAST).toBe("正在刷新，请稍候。");
    expect(REFRESH_BUSY_TOAST).not.toMatch(/忙碌中/);
  });
});
