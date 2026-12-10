import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetPlaylistSongsChangeForTests,
  getQueueMembersRev,
  getQueueSignature,
  notePodcastQueueIds,
  handlePlaylistSongsChange,
  isPlaylistSongsChangeSubscribed,
  subscribePlaylistSongsChange,
  unsubscribePlaylistSongsChange,
} from "../src/playlistSongsChange";
import { saveSettings } from "../src/store";

type Bag = Record<string, unknown>;

function installStorage() {
  __resetPlaylistSongsChangeForTests();
  const bag: Bag = {};
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return bag[key];
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
    },
    log: { info() {}, warn() {}, error() {} },
  };
  return bag;
}

describe("playlistSongsChange", () => {
  beforeEach(() => {
    installStorage();
  });

  afterEach(() => {
    __resetPlaylistSongsChangeForTests();
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("bumps rev only when the event targets the current「播客」playlist", async () => {
    await saveSettings({ podcastPlaylistId: 42 });
    expect(getQueueMembersRev()).toBe(0);

    await handlePlaylistSongsChange({ playlistId: 42, type: "add", songId: 9 });
    expect(getQueueMembersRev()).toBe(1);

    await handlePlaylistSongsChange({ playlistId: 7, type: "remove", songId: 9 });
    expect(getQueueMembersRev()).toBe(1);

    await handlePlaylistSongsChange({ playlistId: 42, type: "remove", songId: 9 });
    expect(getQueueMembersRev()).toBe(2);
  });

  it("ignores missing playlist id and unset podcastPlaylistId", async () => {
    await handlePlaylistSongsChange({ playlistId: 42, type: "add", songId: 1 });
    expect(getQueueMembersRev()).toBe(0);

    await saveSettings({ podcastPlaylistId: 42 });
    await handlePlaylistSongsChange({ type: "add", songId: 1 } as { type: string; songId: number });
    expect(getQueueMembersRev()).toBe(0);
  });

  it("does not subscribe when the host lacks onPlaylistSongsChange", async () => {
    const ok = await subscribePlaylistSongsChange();
    expect(ok).toBe(false);
    expect(isPlaylistSongsChangeSubscribed()).toBe(false);
  });

  it("subscribes once and offPlaylistSongsChange on unsubscribe", async () => {
    const onPlaylistSongsChange = vi.fn(async (handler: (e: unknown) => void) => {
      (globalThis as unknown as { __handler?: (e: unknown) => void }).__handler = handler;
    });
    const offPlaylistSongsChange = vi.fn(async () => {});
    (globalThis as unknown as { songloft: { events: unknown } }).songloft.events = {
      onPlaylistSongsChange,
      offPlaylistSongsChange,
    };

    expect(await subscribePlaylistSongsChange()).toBe(true);
    expect(await subscribePlaylistSongsChange()).toBe(true);
    expect(onPlaylistSongsChange).toHaveBeenCalledTimes(1);
    expect(isPlaylistSongsChangeSubscribed()).toBe(true);

    await unsubscribePlaylistSongsChange();
    expect(offPlaylistSongsChange).toHaveBeenCalledTimes(1);
    expect(isPlaylistSongsChangeSubscribed()).toBe(false);
  });

  it("remembers listed song ids without calling getSongs from status", async () => {
    expect(getQueueSignature()).toBeNull();
    notePodcastQueueIds([{ id: 9 }, { id: 8 }]);
    expect(getQueueSignature()).toBe("9,8");
    notePodcastQueueIds([]);
    expect(getQueueSignature()).toBe("");
  });
});
