import { beforeEach, describe, expect, it, vi } from "vitest";

const { api } = vi.hoisted(() => ({
  api: {
    markEpisodeCompleted: vi.fn(),
    saveProgress: vi.fn(),
    home: vi.fn(),
    history: vi.fn(),
    favorites: vi.fn(),
    queue: vi.fn(),
  },
}));

vi.mock("../ui/lib/toast.js", () => ({ toast: vi.fn(), clearToast: vi.fn() }));
vi.mock("../ui/lib/modal.js", () => ({
  openModal: vi.fn(),
  closeModal: vi.fn(),
  uiConfirm: vi.fn(async () => true),
  closePopovers: vi.fn(),
}));
vi.mock("../ui/lib/host.js", () => ({
  hasSetQueue: vi.fn(() => true),
  getState: vi.fn(async () => ({ is_playing: false, queue: [] })),
}));
vi.mock("../ui/lib/api.js", () => ({ api }));

import { patch } from "../ui/lib/store.js";
import {
  rememberListProgress,
  reloadHistory,
  reloadRecent,
  toggleEpisodeCompleted,
} from "../ui/lib/actions.js";

const FEED = "https://example.com/feed.xml";
const GUID = "g-click";

const done = { positionSec: 590, durationSec: 600, completed: true, manualCompleted: true, manualUncompleted: false };
const cleared = { positionSec: 2, durationSec: 600, completed: false, manualCompleted: false, manualUncompleted: false };

function installDom() {
  (globalThis as unknown as { document: unknown }).document = {
    querySelectorAll: () => [],
    querySelector: () => null,
  };
}

function sentCompleted() {
  return api.markEpisodeCompleted.mock.calls.map((c) => c[0].completed);
}

describe("「标记已听完 / 取消已听完」点击按最新保存状态判断", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installDom();
    patch({ recent: [], history: [], favorites: [], episodes: [], queueSongs: [] });
  });

  it("绑定闭包里仍是旧的已听完：回到开头清掉后，点击发出「标记」而不是「取消」", async () => {
    const staleBound = { feedUrl: FEED, guid: GUID, title: "t", progress: { ...done }, manualCompleted: true };
    rememberListProgress([{ feedUrl: FEED, guid: GUID, progress: { ...cleared } }]);
    api.markEpisodeCompleted.mockResolvedValue({ ok: true, progress: { ...cleared, completed: true, manualCompleted: true } });

    await toggleEpisodeCompleted(staleBound);

    expect(sentCompleted()).toEqual([true]);
  });

  it("历史行（顶层 completed）闭包旧对象同样按最新状态判断", async () => {
    const staleHistory = {
      feedUrl: FEED,
      guid: "g-hist",
      positionSec: 590,
      durationSec: 600,
      completed: true,
      manualCompleted: true,
      progress: { ...done },
    };
    rememberListProgress([{ feedUrl: FEED, guid: "g-hist", progress: { ...cleared } }]);
    api.markEpisodeCompleted.mockResolvedValue({ ok: true, progress: { ...cleared, completed: true, manualCompleted: true } });

    await toggleEpisodeCompleted(staleHistory);

    expect(sentCompleted()).toEqual([true]);
  });

  it("最新状态是已听完而闭包对象是旧的未听完：点击发出「取消」", async () => {
    const staleBound = { feedUrl: FEED, guid: "g-rev", progress: { ...cleared } };
    rememberListProgress([{ feedUrl: FEED, guid: "g-rev", progress: { ...done } }]);
    api.markEpisodeCompleted.mockResolvedValue({
      ok: true,
      progress: { ...done, completed: false, manualCompleted: false, manualUncompleted: true },
    });

    await toggleEpisodeCompleted(staleBound);

    expect(sentCompleted()).toEqual([false]);
  });

  it("停在中间的已听完仍算已听完：点击发出「取消」", async () => {
    rememberListProgress([
      { feedUrl: FEED, guid: "g-mid", progress: { positionSec: 176, durationSec: 600, completed: true, manualCompleted: true } },
    ]);
    api.markEpisodeCompleted.mockResolvedValue({ ok: true, progress: { positionSec: 176, completed: false } });

    await toggleEpisodeCompleted({ feedUrl: FEED, guid: "g-mid", progress: { ...cleared } });

    expect(sentCompleted()).toEqual([false]);
  });

  it("连续点两次按上一次结果翻转", async () => {
    const ep = { feedUrl: FEED, guid: "g-twice", progress: { ...cleared } };
    rememberListProgress([ep]);
    api.markEpisodeCompleted.mockResolvedValueOnce({ ok: true, progress: { ...cleared, completed: true, manualCompleted: true } });
    api.markEpisodeCompleted.mockResolvedValueOnce({
      ok: true,
      progress: { ...cleared, completed: false, manualCompleted: false, manualUncompleted: true },
    });

    await toggleEpisodeCompleted(ep);
    await toggleEpisodeCompleted(ep);

    expect(sentCompleted()).toEqual([true, false]);
  });

  it("没有记录时沿用传入对象", async () => {
    api.markEpisodeCompleted.mockResolvedValue({ ok: true, progress: { ...done, completed: false, manualUncompleted: true } });
    await toggleEpisodeCompleted({ feedUrl: FEED, guid: "g-unknown", progress: { ...done } });
    expect(sentCompleted()).toEqual([false]);
  });

  it("重新读取历史 / 最近更新后，记录跟随服务端列表", async () => {
    rememberListProgress([{ feedUrl: FEED, guid: "g-reload", progress: { ...done } }]);
    api.history.mockResolvedValue({
      ok: true,
      history: [{ feedUrl: FEED, guid: "g-reload", positionSec: 3, durationSec: 600, completed: false }],
    });
    await reloadHistory();
    api.markEpisodeCompleted.mockResolvedValue({ ok: true, progress: { ...cleared, completed: true, manualCompleted: true } });
    await toggleEpisodeCompleted({ feedUrl: FEED, guid: "g-reload", completed: true, progress: { ...done } });
    expect(sentCompleted()).toEqual([true]);

    api.home.mockResolvedValue({
      ok: true,
      recent: [{ feedUrl: FEED, guid: "g-recent", progress: { ...done } }],
    });
    await reloadRecent();
    api.markEpisodeCompleted.mockClear();
    api.markEpisodeCompleted.mockResolvedValue({ ok: true, progress: { ...done, completed: false, manualUncompleted: true } });
    await toggleEpisodeCompleted({ feedUrl: FEED, guid: "g-recent", progress: { ...cleared } });
    expect(sentCompleted()).toEqual([false]);
  });
});
