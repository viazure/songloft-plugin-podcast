import { describe, expect, it } from "vitest";
import {
  PLAY_FROM_START_MESSAGE,
  PLAY_ONE_LABEL,
  PLAY_THROUGH_LABEL,
  SINGLE_MODE_MESSAGE,
  episodeSongId,
  hostQueueMatches,
  isSinglePlayMode,
  playButtonLabel,
  queueIdsForStart,
  readPlayMode,
  readyQueueSongIds,
} from "../ui/lib/playThrough.js";
import { REPLACE_PLAYBACK_MESSAGE, replacePlaybackCopy } from "../ui/lib/playSession.js";

describe("episodeSongId", () => {
  it("prefers songId over playlist row id", () => {
    expect(episodeSongId({ songId: 7, id: 1 })).toBe(7);
    expect(episodeSongId({ id: 3 })).toBe(3);
    expect(episodeSongId({ songId: "9" })).toBe(9);
    expect(episodeSongId({})).toBeNull();
  });
});

describe("playButtonLabel", () => {
  it("keeps pause / resume for the current episode and distinguishes queue vs one-shot play", () => {
    expect(playButtonLabel({ pending: true })).toBe("正在加入…");
    expect(playButtonLabel({ isCurrent: true, phase: "playing", buffering: true })).toBe(
      "正在缓冲…"
    );
    expect(playButtonLabel({ isCurrent: true, phase: "playing" })).toBe("暂停");
    expect(playButtonLabel({ isCurrent: true, phase: "paused" })).toBe("继续");
    expect(playButtonLabel({ isCurrent: false, phase: "idle" })).toBe(PLAY_ONE_LABEL);
    expect(playButtonLabel({ isCurrent: false, fromWaitlist: true })).toBe(PLAY_THROUGH_LABEL);
  });

  it("does not describe「播客」as a separate listen-later plan", () => {
    expect(PLAY_THROUGH_LABEL).not.toContain("待听");
    expect(PLAY_THROUGH_LABEL).toContain("「播客」");
    expect(PLAY_FROM_START_MESSAGE).not.toContain("待听");
    expect(SINGLE_MODE_MESSAGE).not.toContain("待听");
  });

  it("says resume-from-progress, not restart-from-zero", () => {
    expect(PLAY_THROUGH_LABEL).toContain("接着听");
    expect(PLAY_THROUGH_LABEL).not.toMatch(/从这一集开始/);
  });
});

describe("queueIdsForStart", () => {
  const songs = [
    { id: 1, title: "a" },
    { id: 2, title: "b", pending: true },
    { id: 3, title: "c" },
    { id: 4, title: "d" },
  ];

  it("keeps the saved order and starts at the target's own row", () => {
    expect(readyQueueSongIds(songs)).toEqual([1, 3, 4]);
    expect(queueIdsForStart(songs, 3)).toEqual({ ids: [1, 3, 4], startIndex: 1 });
    expect(queueIdsForStart(songs, 4)).toEqual({ ids: [1, 3, 4], startIndex: 2 });
    expect(queueIdsForStart(songs, 1)).toEqual({ ids: [1, 3, 4], startIndex: 0 });
  });

  it("appends a missing target instead of prepending it", () => {
    expect(queueIdsForStart(songs, 99)).toEqual({ ids: [1, 3, 4, 99], startIndex: 3 });
  });

  it("starts at 0 when no target is given", () => {
    expect(queueIdsForStart(songs, null)).toEqual({ ids: [1, 3, 4], startIndex: 0 });
  });
});

describe("play mode and host queue match", () => {
  it("treats single / singlePlay as single-track modes", () => {
    expect(isSinglePlayMode("order")).toBe(false);
    expect(isSinglePlayMode("loop")).toBe(false);
    expect(isSinglePlayMode("random")).toBe(false);
    expect(isSinglePlayMode("single")).toBe(true);
    expect(isSinglePlayMode("singlePlay")).toBe(true);
    expect(readPlayMode({ play_mode: "single" })).toBe("single");
    expect(readPlayMode({ playMode: "order" })).toBe("order");
  });

  it("matches only when the host queue ids are the same list in the same order", () => {
    const ids = [1, 3, 4];
    expect(hostQueueMatches({ queue: [1, 3, 4] }, ids)).toBe(true);
    expect(hostQueueMatches({ song_ids: [1, 3, 4] }, ids)).toBe(true);
    expect(hostQueueMatches({ queue: [{ id: 1 }, { songId: 3 }, { id: 4 }] }, ids)).toBe(true);
    expect(hostQueueMatches({ queue: [3, 4] }, ids)).toBe(false);
    expect(hostQueueMatches({ queue: [1, 4, 3] }, ids)).toBe(false);
    expect(hostQueueMatches({ play_mode: "order", current_song: { id: 3 } }, ids)).toBe(false);
  });
});

describe("honest copy about the order", () => {
  it("promises the saved list order is left alone", () => {
    expect(REPLACE_PLAYBACK_MESSAGE).toContain("「播客」列表顺序保持不变");
    expect(REPLACE_PLAYBACK_MESSAGE).toContain("取消");
    expect(REPLACE_PLAYBACK_MESSAGE).not.toContain("待听");
    expect(PLAY_FROM_START_MESSAGE).toContain("列表顺序不变");
    expect(PLAY_FROM_START_MESSAGE).toMatch(/不续播|从头开始/);
  });

  it("names both episodes so the user knows what will be interrupted", () => {
    const copy = replacePlaybackCopy({
      targetTitle: "S2E7 内容创作者的困境",
      currentTitle: "写给「麻枝 准」的悼词",
    });
    expect(copy.title).toBe("要切换播放吗？");
    expect(copy.okText).toBe("播放这一集");
    expect(copy.message).toContain("现在正在播放「写给「麻枝 准」的悼词」");
    expect(copy.message).toContain("从「S2E7 内容创作者的困境」开始播放");
    expect(copy.message).toContain("「播客」列表顺序保持不变");
    expect(copy.message).not.toContain("或无法确认");
  });

  it("still reads correctly when the current episode is unknown", () => {
    const copy = replacePlaybackCopy({ targetTitle: "第 3 集" });
    expect(copy.message).toContain("现在播放的内容不是这一集");
    expect(copy.message).toContain("从「第 3 集」开始播放");
  });

  it("truncates very long titles instead of blowing up the dialog", () => {
    const long = "很长的标题".repeat(20);
    const copy = replacePlaybackCopy({ targetTitle: long, currentTitle: long });
    expect(copy.message).toContain("…");
    expect(copy.message.length).toBeLessThan(200);
  });
});
