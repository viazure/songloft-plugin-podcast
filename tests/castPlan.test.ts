import { describe, expect, it } from "vitest";
import {
  buildCastMiotPlaylistBody,
  castOutcomeMessage,
  castRelayNeedsWarning,
  queueIdsWithFront,
  queueSongIds,
  resolveCastAllStart,
  resolveSpeakerCastPlan,
} from "../ui/lib/castPlan.js";

const QUEUE = [
  { id: 11, title: "A" },
  { id: 22, title: "B" },
  { id: 33, title: "C" },
  { id: 44, title: "D" },
];

describe("resolveSpeakerCastPlan", () => {
  it("keeps the saved「播客」order and targets the cast episode", () => {
    const plan = resolveSpeakerCastPlan({ songId: 33, queueSongs: QUEUE });
    expect(plan).toEqual({
      kind: "queue",
      songId: 33,
      songIds: [11, 22, 33, 44],
    });
  });

  it("keeps the whole-list button at the first episode", () => {
    const ids = queueSongIds(QUEUE);
    const body = buildCastMiotPlaylistBody({
      songIds: queueIdsWithFront(QUEUE, ids[0]),
      songId: ids[0],
    });
    expect(body).toEqual({ songIds: [11, 22, 33, 44], songId: 11 });
  });

  it("appends an episode that is not in the queue instead of prepending it", () => {
    expect(resolveSpeakerCastPlan({ songId: 99, queueSongs: QUEUE })).toEqual({
      kind: "queue",
      songId: 99,
      songIds: [11, 22, 33, 44, 99],
    });
  });

  it("settings test casts target the same persistent queue, one episode at a time", () => {
    expect(
      resolveSpeakerCastPlan({ songId: 33, queueSongs: QUEUE, forceSingle: true })
    ).toEqual({ kind: "one", songId: 33, songIds: [33] });
  });

  it("ignores invalid ids", () => {
    expect(resolveSpeakerCastPlan({ songId: 0, queueSongs: QUEUE })).toBeNull();
    expect(resolveSpeakerCastPlan({ songId: 22, queueSongs: null })).toEqual({
      kind: "queue",
      songId: 22,
      songIds: [22],
    });
  });
});

describe("buildCastMiotPlaylistBody", () => {
  it("sends songIds, startIndex and songId for an explicit anchor", () => {
    const body = buildCastMiotPlaylistBody({
      songIds: [11, 22, 33, 44],
      startIndex: 2,
      songId: 33,
      deviceId: "dev1",
    });
    expect(body).toEqual({
      songIds: [11, 22, 33, 44],
      startIndex: 2,
      songId: 33,
      deviceId: "dev1",
    });
  });

  it("omits startIndex when the caller relies on the saved-order anchor", () => {
    const body = buildCastMiotPlaylistBody({ songIds: [11, 22], songId: 22 });
    expect(body).toEqual({ songIds: [11, 22], songId: 22 });
  });
});

const PODCAST_QUEUE = [
  { id: 11, title: "第一集", feedUrl: "https://a/feed", guid: "g11" },
  { id: 22, title: "第二集", feedUrl: "https://a/feed", guid: "g22" },
  { id: 33, title: "第三集", feedUrl: "https://a/feed", guid: "g33" },
];

describe("resolveCastAllStart (whole-list cast)", () => {
  it("starts on the podcast episode currently playing, not the first row", () => {
    const start = resolveCastAllStart({
      queueSongs: PODCAST_QUEUE,
      currentSongId: 22,
      currentEpisode: PODCAST_QUEUE[1],
      phase: "playing",
    });
    expect(start).toEqual({
      songId: 22,
      songIds: [11, 22, 33],
      startIndex: 1,
      startTitle: "第二集",
    });
  });

  it("still starts on the paused episode's row", () => {
    const start = resolveCastAllStart({
      queueSongs: PODCAST_QUEUE,
      currentSongId: 33,
      currentEpisode: PODCAST_QUEUE[2],
      phase: "paused",
    });
    expect(start?.songId).toBe(33);
    expect(start?.songIds).toEqual([11, 22, 33]);
    expect(start?.startIndex).toBe(2);
  });

  it("falls back to the first row when the current song is not a podcast episode", () => {
    const start = resolveCastAllStart({
      queueSongs: PODCAST_QUEUE,
      currentSongId: 99,
      currentEpisode: { songId: 99, title: "一首歌" },
      phase: "playing",
    });
    expect(start).toEqual({
      songId: 11,
      songIds: [11, 22, 33],
      startIndex: 0,
      startTitle: "第一集",
    });
  });

  it("falls back to the first row when nothing is playing", () => {
    const start = resolveCastAllStart({
      queueSongs: PODCAST_QUEUE,
      currentSongId: null,
      currentEpisode: null,
      phase: "idle",
    });
    expect(start?.songId).toBe(11);
    expect(start?.startIndex).toBe(0);
  });

  it("appends a playing episode that is missing from the list instead of moving it first", () => {
    const start = resolveCastAllStart({
      queueSongs: PODCAST_QUEUE,
      currentSongId: 44,
      currentEpisode: { songId: 44, feedUrl: "https://b/feed", guid: "g44", title: "列表外一集" },
      phase: "playing",
    });
    expect(start).toEqual({
      songId: 44,
      songIds: [11, 22, 33, 44],
      startIndex: 3,
      startTitle: "列表外一集",
    });
    expect(start?.songIds[0]).toBe(11);
  });

  it("recognises a queue member as podcast even without metadata on the current snapshot", () => {
    const start = resolveCastAllStart({
      queueSongs: PODCAST_QUEUE,
      currentSongId: 22,
      currentEpisode: { songId: 22, title: "第二集" },
      phase: "playing",
    });
    expect(start?.songId).toBe(22);
  });

  it("returns null when there is no queue and no current podcast episode", () => {
    expect(resolveCastAllStart({ queueSongs: [], currentSongId: null, phase: "idle" })).toBeNull();
  });
});

describe("castOutcomeMessage", () => {
  it("names the actual start episode on a plain success", () => {
    expect(castOutcomeMessage({ startTitle: "第二集" })).toBe("已投放，从《第二集》开始。");
  });

  it("only says a seek will be attempted, never that it succeeded", () => {
    const text = castOutcomeMessage({ startTitle: "第二集", relay: { outcome: "seek_requested" } });
    expect(text).toContain("将尝试从已保存进度继续");
    expect(text).not.toMatch(/已接力|已同步|已确认|已从.*开始播放/);
  });

  it("uses honest failure copy for refused, unconfirmed and uncertain relays", () => {
    expect(
      castOutcomeMessage({ relay: { outcome: "seek_refused", error: "not cached" } })
    ).toBe("已投放到音箱，但从上次进度接力失败（not cached），音箱从开头播放。");
    expect(castOutcomeMessage({ relay: { outcome: "target_unconfirmed" } })).toBe(
      "已投放到音箱，未能确认当前播放，未接力，可能从开头播放。"
    );
    expect(castOutcomeMessage({ relay: { outcome: "seek_uncertain" } })).toBe(
      "已投放到音箱，接力结果不明确，请听一下是否从上次位置开始。"
    );
  });

  it("marks only relay problems as warnings", () => {
    expect(castRelayNeedsWarning({ outcome: "seek_refused" })).toBe(true);
    expect(castRelayNeedsWarning({ outcome: "seek_requested" })).toBe(false);
    expect(castRelayNeedsWarning(undefined)).toBe(false);
  });
});
