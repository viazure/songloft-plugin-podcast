import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { api, toast } = vi.hoisted(() => ({
  api: {
    queueAdd: vi.fn(),
    queueRemove: vi.fn(),
    queue: vi.fn(),
  },
  toast: vi.fn(),
}));

vi.mock("../ui/lib/toast.js", () => ({ toast, clearToast: vi.fn() }));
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

import { getData, patch } from "../ui/lib/store.js";
import * as Playback from "../ui/lib/playback.js";
import {
  removeFromPodcastQueue,
  setCapabilities,
  toggleQueueMembership,
} from "../ui/lib/actions.js";

const EP = {
  title: "一期节目",
  subscriptionId: "s1",
  guid: "g-1",
  feedUrl: "https://example.com/feed.xml",
  dedupKey: "d",
  songId: 101,
};

describe("toggleQueueMembership / removeFromPodcastQueue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setCapabilities({ available: true, hasPlayer: true });
    Playback.setPhase("idle", { hostSongId: null, current: null, positionSec: 0, durationSec: null });
    patch({
      queueSongs: [{ id: 101, title: "一期节目", feedUrl: EP.feedUrl, guid: EP.guid }],
      queueMeta: { playlistId: 2934, playlistName: "播客" },
      queueOpen: false,
    });
  });

  it("removes an already-in episode that is not current", async () => {
    api.queueRemove.mockResolvedValue({ ok: true, removed: 1 });
    api.queue.mockResolvedValue({
      ok: true,
      playlistId: 2934,
      playlistName: "播客",
      songs: [],
    });

    const r = await toggleQueueMembership(EP);
    expect(r.ok).toBe(true);
    expect(r.removed).toBe(true);
    expect(api.queueRemove).toHaveBeenCalledWith([101]);
    const msg = String(toast.mock.calls[0][0] || "");
    expect(msg).toMatch(/移出「播客」列表/);
    expect(msg).toMatch(/一期节目/);
    expect(getData().queueSongs).toEqual([]);
  });

  it("resolves song id from feedUrl+guid when the row has none", async () => {
    api.queueRemove.mockResolvedValue({ ok: true, removed: 1 });
    api.queue.mockResolvedValue({ ok: true, playlistId: 2934, playlistName: "播客", songs: [] });

    const r = await removeFromPodcastQueue({
      title: "一期节目",
      feedUrl: "https://Example.com/feed.xml/",
      guid: "g-1",
      songId: null,
    });
    expect(r.ok).toBe(true);
    expect(api.queueRemove).toHaveBeenCalledWith([101]);
  });

  it("refuses to remove the host's current song and toasts", async () => {
    Playback.applyHostState({
      is_playing: false,
      current_song: { id: 101, title: "一期节目" },
      current_time: 12,
      duration: 100,
      source_playlist_id: 2934,
    });
    expect(Playback.currentSongId()).toBe(101);

    const r = await removeFromPodcastQueue(EP);
    expect(r.ok).toBe(false);
    expect(r.blocked).toBe(true);
    expect(api.queueRemove).not.toHaveBeenCalled();
    expect(String(toast.mock.calls[0][0] || "")).toMatch(/正在播放.*不能移出/);
    expect(getData().queueSongs).toHaveLength(1);
  });

  it("adds when the episode is not in the queue", async () => {
    patch({ queueSongs: [], queueMeta: { playlistId: 2934, playlistName: "播客" } });
    api.queueAdd.mockResolvedValue({
      ok: true,
      added: 1,
      skipped: 0,
      playlistName: "播客",
      playlistId: 2934,
    });
    api.queue.mockResolvedValue({
      ok: true,
      playlistId: 2934,
      playlistName: "播客",
      songs: [{ id: 101, title: "一期节目", feedUrl: EP.feedUrl, guid: EP.guid }],
    });

    const r = await toggleQueueMembership({ ...EP, songId: null });
    expect(r.ok).toBe(true);
    expect(r.added).toBe(true);
    expect(api.queueAdd).toHaveBeenCalled();
    expect(api.queueRemove).not.toHaveBeenCalled();
  });
});

describe("single queue entry per surface (source contract)", () => {
  it("keeps queue out of recent / favorites / history 更多 menus", () => {
    const recent = readFileSync(resolve(process.cwd(), "ui/views/recent.js"), "utf8");
    const fav = readFileSync(resolve(process.cwd(), "ui/views/favorites.js"), "utf8");
    const history = readFileSync(resolve(process.cwd(), "ui/views/history.js"), "utf8");

    expect(recent).not.toMatch(/key:\s*"queue"/);
    expect(fav).not.toMatch(/key:\s*"queue"/);
    expect(history).not.toMatch(/key:\s*"queue"/);

    // Inline icon remains the sole add entry on those lists.
    expect(recent).toMatch(/act:\s*"queue"/);
    expect(fav).toMatch(/act:\s*"queue"/);
    expect(history).toMatch(/act:\s*"queue"/);
  });

  it("history hides the inline queue icon while multi-select is on", () => {
    const history = readFileSync(resolve(process.cwd(), "ui/views/history.js"), "utf8");
    expect(history).toMatch(/actions:\s*selectState\.mode\s*\?/);
  });
});
