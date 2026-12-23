import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetStorageLocksForTests,
  effectiveProgress,
  getProgress,
  loadHistory,
  markManualCompleted,
  recordHistory,
  touchHistoryProgress,
  upsertProgress,
} from "../src/store";

type Bag = Record<string, unknown>;

function installStorage() {
  __resetStorageLocksForTests();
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

const FEED = "https://ex.com/completed-reset.xml";
const GUID = "ep-1";
const DURATION = 600;

async function seedNaturalFinish() {
  await upsertProgress({
    feedUrl: FEED,
    guid: GUID,
    positionSec: DURATION,
    durationSec: DURATION,
    completed: true,
  });
  await recordHistory({
    feedUrl: FEED,
    guid: GUID,
    title: "Ep",
    showTitle: "Show",
    positionSec: DURATION,
    durationSec: DURATION,
    completed: true,
  });
}

async function readBoth() {
  const progress = await getProgress(FEED, GUID);
  const history = (await loadHistory()).find(
    (h) => h.feedUrl === FEED && h.guid === GUID
  );
  return { progress, history };
}

describe("已听完只在回到片头时清除", () => {
  beforeEach(() => installStorage());

  it("natural finish: a mid-track progress write keeps completed in progress and history", async () => {
    await seedNaturalFinish();

    await upsertProgress({
      feedUrl: FEED,
      guid: GUID,
      positionSec: 240,
      durationSec: DURATION,
    });
    await touchHistoryProgress(FEED, GUID, {
      positionSec: 240,
      durationSec: DURATION,
    });

    const { progress, history } = await readBoth();
    expect(progress?.positionSec).toBe(240);
    expect(progress?.completed).toBe(true);
    expect(progress?.manualCompleted).toBe(false);
    expect(effectiveProgress(progress, DURATION)?.completed).toBe(true);
    expect(history?.positionSec).toBe(240);
    expect(history?.completed).toBe(true);
  });

  it("natural finish: returning to the intro (<= 5s) clears completed in progress and history", async () => {
    await seedNaturalFinish();

    await upsertProgress({
      feedUrl: FEED,
      guid: GUID,
      positionSec: 5,
      durationSec: DURATION,
    });
    await touchHistoryProgress(FEED, GUID, {
      positionSec: 5,
      durationSec: DURATION,
    });

    const { progress, history } = await readBoth();
    expect(progress?.positionSec).toBe(5);
    expect(progress?.completed).toBe(false);
    expect(effectiveProgress(progress, DURATION)?.completed).toBe(false);
    expect(history?.completed).toBe(false);
  });

  it("manual mark: mid-track writes keep completed until the playhead reaches the intro", async () => {
    await markManualCompleted({
      feedUrl: FEED,
      guid: GUID,
      completed: true,
      durationSec: DURATION,
      title: "Ep",
      showTitle: "Show",
    });
    await upsertProgress({
      feedUrl: FEED,
      guid: GUID,
      positionSec: 120,
      durationSec: DURATION,
    });

    await upsertProgress({
      feedUrl: FEED,
      guid: GUID,
      positionSec: 240,
      durationSec: DURATION,
    });
    await touchHistoryProgress(FEED, GUID, {
      positionSec: 240,
      durationSec: DURATION,
    });

    let { progress, history } = await readBoth();
    expect(progress?.manualCompleted).toBe(true);
    expect(progress?.completed).toBe(true);
    expect(history?.manualCompleted).toBe(true);
    expect(history?.completed).toBe(true);

    await upsertProgress(
      { feedUrl: FEED, guid: GUID, positionSec: 1, durationSec: DURATION },
      { mode: "seek" }
    );
    await touchHistoryProgress(FEED, GUID, {
      positionSec: 1,
      durationSec: DURATION,
      mode: "seek",
    });

    ({ progress, history } = await readBoth());
    expect(progress?.positionSec).toBe(1);
    expect(progress?.manualCompleted).toBe(false);
    expect(progress?.completed).toBe(false);
    expect(history?.manualCompleted).toBe(false);
    expect(history?.completed).toBe(false);
  });

  it("explicit cancel still drops completed at any position", async () => {
    await seedNaturalFinish();

    await markManualCompleted({
      feedUrl: FEED,
      guid: GUID,
      completed: false,
      durationSec: DURATION,
    });

    const { progress, history } = await readBoth();
    expect(progress?.positionSec).toBe(DURATION);
    expect(progress?.completed).toBe(false);
    expect(progress?.manualUncompleted).toBe(true);
    expect(history?.completed).toBe(false);
    expect(history?.manualUncompleted).toBe(true);
  });

  it("plugin restart clears completed and rewinds to zero", async () => {
    await seedNaturalFinish();

    // Same write shape as the UI「重听」path: seek + position 0 + completed:false.
    await upsertProgress(
      { feedUrl: FEED, guid: GUID, positionSec: 0, durationSec: DURATION, completed: false },
      { mode: "seek" }
    );
    await touchHistoryProgress(FEED, GUID, {
      positionSec: 0,
      durationSec: DURATION,
      completed: false,
      mode: "seek",
    });

    const { progress, history } = await readBoth();
    expect(progress?.positionSec).toBe(0);
    expect(progress?.completed).toBe(false);
    expect(history?.positionSec).toBe(0);
    expect(history?.completed).toBe(false);
  });

  it("host play/pause (metadata-only + tail position) does not clear completed", async () => {
    await seedNaturalFinish();

    // Host play event: only lastSongId / lastPlayedAt, no position.
    await upsertProgress({
      feedUrl: FEED,
      guid: GUID,
      lastSongId: 7,
      lastPlayedAt: 1000,
    });
    // Host pause/resume at the tail: an ordinary latest position write.
    await upsertProgress({
      feedUrl: FEED,
      guid: GUID,
      positionSec: 599,
      durationSec: DURATION,
      lastSongId: 7,
      lastPlayedAt: 2000,
    });
    await touchHistoryProgress(FEED, GUID, {
      positionSec: 599,
      durationSec: DURATION,
    });

    const { progress, history } = await readBoth();
    expect(progress?.positionSec).toBe(599);
    expect(progress?.completed).toBe(true);
    expect(history?.completed).toBe(true);
  });
});

describe("已听完且已存位置已在开头时，再保存开头附近进度应清除", () => {
  beforeEach(() => installStorage());

  async function seedFinishedThenResetToZero() {
    await seedNaturalFinish();
    // Position rewritten to 0 while the finish flag stayed (completed:true write).
    await upsertProgress({
      feedUrl: FEED,
      guid: GUID,
      positionSec: 0,
      durationSec: DURATION,
      completed: true,
    });
    await touchHistoryProgress(FEED, GUID, {
      positionSec: 0,
      durationSec: DURATION,
      completed: true,
    });
    const { progress, history } = await readBoth();
    expect(progress?.positionSec).toBe(0);
    expect(progress?.completed).toBe(true);
    expect(history?.positionSec).toBe(0);
    expect(history?.completed).toBe(true);
  }

  it("ordinary intro write clears completed in progress and history", async () => {
    await seedFinishedThenResetToZero();

    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 0, durationSec: DURATION });
    await touchHistoryProgress(FEED, GUID, { positionSec: 0, durationSec: DURATION });

    const { progress, history } = await readBoth();
    expect(progress?.completed).toBe(false);
    expect(effectiveProgress(progress, DURATION)?.completed).toBe(false);
    expect(history?.completed).toBe(false);
  });

  it("ordinary write a few seconds in (<= 5s) also clears", async () => {
    await seedFinishedThenResetToZero();

    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 3, durationSec: DURATION });
    await touchHistoryProgress(FEED, GUID, { positionSec: 3, durationSec: DURATION });

    const { progress, history } = await readBoth();
    expect(progress?.completed).toBe(false);
    expect(history?.completed).toBe(false);
  });

  it("mid-track write still keeps completed", async () => {
    await seedFinishedThenResetToZero();

    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 240, durationSec: DURATION });
    await touchHistoryProgress(FEED, GUID, { positionSec: 240, durationSec: DURATION });

    const { progress, history } = await readBoth();
    expect(progress?.positionSec).toBe(240);
    expect(progress?.completed).toBe(true);
    expect(history?.completed).toBe(true);
  });

  it("metadata-only write does not clear completed", async () => {
    await seedFinishedThenResetToZero();

    await upsertProgress({ feedUrl: FEED, guid: GUID, lastSongId: 9, lastPlayedAt: 5 });
    await touchHistoryProgress(FEED, GUID, { durationSec: DURATION });

    const { progress, history } = await readBoth();
    expect(progress?.completed).toBe(true);
    expect(history?.completed).toBe(true);
  });

  it("recordHistory with an intro position clears a completed row stored at 0", async () => {
    await seedFinishedThenResetToZero();

    await recordHistory({
      feedUrl: FEED,
      guid: GUID,
      positionSec: 1,
      durationSec: DURATION,
    });

    const { history } = await readBoth();
    expect(history?.completed).toBe(false);
  });

  it("manual mark made at the intro is cleared by a forward intro tick too", async () => {
    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 2, durationSec: DURATION });
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: true, durationSec: DURATION });
    let progress = await getProgress(FEED, GUID);
    expect(progress?.manualCompleted).toBe(true);

    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 2.5, durationSec: DURATION });
    progress = await getProgress(FEED, GUID);
    expect(progress?.manualCompleted).toBe(false);
    expect(progress?.completed).toBe(false);
  });

  it("manual mark made at the intro stays until a position is written (metadata-only keeps it)", async () => {
    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 2, durationSec: DURATION });
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: true, durationSec: DURATION });

    await upsertProgress({ feedUrl: FEED, guid: GUID, lastSongId: 3, lastPlayedAt: 9 });
    const progress = await getProgress(FEED, GUID);
    expect(progress?.manualCompleted).toBe(true);
    expect(progress?.completed).toBe(true);
  });

  it("manual mark: once past the intro, continuing to play keeps it; returning to the intro clears it", async () => {
    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 2, durationSec: DURATION });
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: true, durationSec: DURATION });

    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 60, durationSec: DURATION });
    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 176, durationSec: DURATION });
    let progress = await getProgress(FEED, GUID);
    expect(progress?.positionSec).toBe(176);
    expect(progress?.manualCompleted).toBe(true);

    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 1, durationSec: DURATION });
    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 11, durationSec: DURATION });
    progress = await getProgress(FEED, GUID);
    expect(progress?.positionSec).toBe(11);
    expect(progress?.manualCompleted).toBe(false);
    expect(progress?.completed).toBe(false);
  });
});
