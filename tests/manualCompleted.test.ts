import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetStorageLocksForTests,
  effectiveProgress,
  getProgress,
  isEpisodeCompleted,
  loadHistory,
  markManualCompleted,
  recordHistory,
  touchHistoryProgress,
  upsertProgress,
} from "../src/store";
import { pickPlayedSongIds } from "../src/queueFilters";
import { effectiveProgress as uiEffectiveProgress } from "../ui/lib/format.js";
import * as Playback from "../ui/lib/playback.js";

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

const FEED = "https://ex.com/manual.xml";
const GUID = "manual-1";

describe("manual「已听完」", () => {
  beforeEach(() => installStorage());

  it("mid-track manual mark is completed and keeps the saved position", async () => {
    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 120, durationSec: 600 });
    const { progress } = await markManualCompleted({
      feedUrl: FEED,
      guid: GUID,
      completed: true,
      durationSec: 600,
      title: "Ep",
      showTitle: "Show",
    });
    expect(progress?.manualCompleted).toBe(true);
    expect(progress?.positionSec).toBe(120);

    const stored = await getProgress(FEED, GUID);
    expect(stored?.positionSec).toBe(120);
    const healed = effectiveProgress(stored, 600);
    expect(healed?.completed).toBe(true);
    expect(healed?.positionSec).toBe(120);
  });

  it("ordinary mid-track upserts preserve the manual flag", async () => {
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: true, durationSec: 600 });
    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 240, durationSec: 600 });
    const stored = await getProgress(FEED, GUID);
    expect(stored?.positionSec).toBe(240);
    expect(stored?.manualCompleted).toBe(true);
    expect(effectiveProgress(stored, 600)?.completed).toBe(true);
  });

  it("replaying from the head clears the manual flag", async () => {
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: true, durationSec: 600 });
    await upsertProgress(
      { feedUrl: FEED, guid: GUID, positionSec: 0, durationSec: 600 },
      { mode: "seek" }
    );
    const stored = await getProgress(FEED, GUID);
    expect(stored?.manualCompleted).toBe(false);
    expect(effectiveProgress(stored, 600)?.completed).toBe(false);
  });

  it("explicit cancel keeps the mid-track position and drops the badge", async () => {
    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 120, durationSec: 600 });
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: true, durationSec: 600 });

    const { progress } = await markManualCompleted({
      feedUrl: FEED,
      guid: GUID,
      completed: false,
      durationSec: 600,
    });
    expect(progress?.positionSec).toBe(120);
    expect(progress?.manualCompleted).toBe(false);

    const stored = await getProgress(FEED, GUID);
    expect(stored?.positionSec).toBe(120);
    expect(effectiveProgress(stored, 600)?.completed).toBe(false);
  });

  it("marking a never-played episode adds a completed history row", async () => {
    const { progress } = await markManualCompleted({
      feedUrl: FEED,
      guid: "never-played",
      completed: true,
      durationSec: 600,
      title: "New Episode",
      showTitle: "Show",
    });
    expect(progress?.positionSec).toBe(0);

    const history = await loadHistory();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      guid: "never-played",
      title: "New Episode",
      positionSec: 0,
      completed: true,
      manualCompleted: true,
    });
  });

  it("canceling a manual mark updates an existing history row", async () => {
    await markManualCompleted({
      feedUrl: FEED,
      guid: GUID,
      completed: true,
      durationSec: 600,
      title: "Ep",
      showTitle: "Show",
    });
    await markManualCompleted({
      feedUrl: FEED,
      guid: GUID,
      completed: false,
      durationSec: 600,
    });
    const history = await loadHistory();
    expect(history[0].manualCompleted).toBe(false);
    expect(history[0].completed).toBe(false);
  });

  it("pickPlayedSongIds recognizes a manual-completed queue row", () => {
    const ids = pickPlayedSongIds(
      [
        {
          id: 7,
          duration: 600,
          progress: {
            positionSec: 100,
            durationSec: 600,
            completed: false,
            manualCompleted: true,
          },
        },
      ],
      []
    );
    expect(ids).toEqual([7]);
  });

  it("live playback keeps the manual flag on the current row", () => {
    Playback.setPhase("playing", {
      current: { songId: 7, feedUrl: FEED, guid: GUID, durationSec: 600 },
      hostSongId: 7,
      positionSec: 120,
      durationSec: 600,
    });
    const prog = Playback.liveProgressFor(
      {
        id: 7,
        duration: 600,
        progress: {
          positionSec: 120,
          durationSec: 600,
          completed: true,
          manualCompleted: true,
        },
      },
      Playback.get()
    );
    expect(prog?.manualCompleted).toBe(true);
    expect(effectiveProgress(prog, 600)?.completed).toBe(true);
  });

  it("front-end heal follows the same manual-completed rule", () => {
    const healed = uiEffectiveProgress(
      { positionSec: 120, durationSec: 600, completed: false, manualCompleted: true },
      600
    );
    expect(healed?.completed).toBe(true);
    expect(healed?.positionSec).toBe(120);
    expect(
      uiEffectiveProgress(
        { positionSec: 120, durationSec: 600, completed: false, manualCompleted: false },
        600
      )?.completed
    ).toBe(false);
  });

  it("sticky completed mid-track stays completed without a manual mark", () => {
    expect(effectiveProgress({ positionSec: 120, durationSec: 600, completed: true }, 600)?.completed).toBe(
      true
    );
    expect(isEpisodeCompleted(120, 600, true, false)).toBe(true);
  });
});

describe("explicit「取消已听完」(manualUncompleted)", () => {
  beforeEach(() => installStorage());

  async function seedNaturallyFinished() {
    await upsertProgress({
      feedUrl: FEED,
      guid: GUID,
      positionSec: 600,
      durationSec: 600,
      completed: true,
    });
    await recordHistory({
      feedUrl: FEED,
      guid: GUID,
      title: "Ep",
      showTitle: "Show",
      positionSec: 600,
      durationSec: 600,
      completed: true,
    });
  }

  it("natural finish → cancel keeps position and clears both progress and history", async () => {
    await seedNaturallyFinished();
    const { progress } = await markManualCompleted({
      feedUrl: FEED,
      guid: GUID,
      completed: false,
      durationSec: 600,
    });
    expect(progress?.positionSec).toBe(600);
    expect(progress?.manualUncompleted).toBe(true);
    expect(progress?.manualCompleted).toBe(false);
    expect(progress?.completed).toBe(false);

    const stored = await getProgress(FEED, GUID);
    expect(stored?.positionSec).toBe(600);
    expect(stored?.manualUncompleted).toBe(true);
    expect(effectiveProgress(stored, 600)?.completed).toBe(false);
    expect(isEpisodeCompleted(600, 600, true, false, true)).toBe(false);

    const history = await loadHistory();
    expect(history[0]).toMatchObject({
      positionSec: 600,
      completed: false,
      manualCompleted: false,
      manualUncompleted: true,
    });
  });

  it("ordinary 599/600 updates keep the cancel state, even after reload", async () => {
    await seedNaturallyFinished();
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: false, durationSec: 600 });

    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 599, durationSec: 600 });
    await touchHistoryProgress(FEED, GUID, { positionSec: 599, durationSec: 600 });
    let stored = await getProgress(FEED, GUID);
    expect(stored?.manualUncompleted).toBe(true);
    expect(effectiveProgress(stored, 600)?.completed).toBe(false);

    // Reload through normalization (storage → normalizeProgress/history).
    stored = await getProgress(FEED, GUID);
    expect(stored?.manualUncompleted).toBe(true);
    expect(stored?.completed).toBe(false);
    const history = await loadHistory();
    expect(history[0].manualUncompleted).toBe(true);
    expect(history[0].completed).toBe(false);
  });

  it("re-marking completed restores the completed state", async () => {
    await seedNaturallyFinished();
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: false, durationSec: 600 });
    const { progress } = await markManualCompleted({
      feedUrl: FEED,
      guid: GUID,
      completed: true,
      durationSec: 600,
    });
    expect(progress?.manualCompleted).toBe(true);
    expect(progress?.manualUncompleted).toBe(false);
    expect(progress?.completed).toBe(true);
    const history = await loadHistory();
    expect(history[0].manualUncompleted).toBe(false);
    expect(history[0].completed).toBe(true);
  });

  it("an explicit completed:true natural finish restores completion", async () => {
    await seedNaturallyFinished();
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: false, durationSec: 600 });
    const saved = await upsertProgress({
      feedUrl: FEED,
      guid: GUID,
      positionSec: 600,
      durationSec: 600,
      completed: true,
    });
    expect(saved.manualUncompleted).toBe(false);
    expect(saved.completed).toBe(true);
    expect(effectiveProgress(saved, 600)?.completed).toBe(true);
  });

  it("replay from the tail through the middle back to the tail restores completion", async () => {
    await seedNaturallyFinished();
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: false, durationSec: 600 });

    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 100, durationSec: 600 });
    let stored = await getProgress(FEED, GUID);
    expect(stored?.manualUncompleted).toBe(true);
    expect(effectiveProgress(stored, 600)?.completed).toBe(false);

    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 600, durationSec: 600 });
    stored = await getProgress(FEED, GUID);
    expect(stored?.manualUncompleted).toBe(false);
    expect(effectiveProgress(stored, 600)?.completed).toBe(true);
  });

  it("queue filters and the front-end heal treat a tail-position cancel as not played", () => {
    expect(
      pickPlayedSongIds(
        [
          {
            id: 7,
            duration: 600,
            progress: {
              positionSec: 600,
              durationSec: 600,
              completed: true,
              manualUncompleted: true,
            },
          },
        ],
        []
      )
    ).toEqual([]);
    expect(
      pickPlayedSongIds([{ id: 8, duration: 600, progress: null }], [
        { lastSongId: 8, positionSec: 600, completed: true, manualUncompleted: true },
      ])
    ).toEqual([]);
    expect(
      uiEffectiveProgress(
        { positionSec: 600, durationSec: 600, completed: true, manualUncompleted: true },
        600
      )?.completed
    ).toBe(false);
  });

  it("legacy rows without manualUncompleted behave exactly as before", () => {
    expect(effectiveProgress({ positionSec: 600, durationSec: 600, completed: true }, 600)?.completed).toBe(
      true
    );
    expect(effectiveProgress({ positionSec: 120, durationSec: 600, completed: true }, 600)?.completed).toBe(
      true
    );
    expect(isEpisodeCompleted(600, 600, true, false, undefined)).toBe(true);
  });
});

describe("P2: near-head manual mark is cleared by an ordinary intro write", () => {
  beforeEach(() => installStorage());

  it("3s mark is cleared by a 3.5s forward tick (progress + history)", async () => {
    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 3, durationSec: 600 });
    await recordHistory({
      feedUrl: FEED,
      guid: GUID,
      title: "Ep",
      showTitle: "Show",
      positionSec: 3,
      durationSec: 600,
    });
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: true, durationSec: 600 });

    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 3.5, durationSec: 600 });
    await touchHistoryProgress(FEED, GUID, { positionSec: 3.5, durationSec: 600 });

    const stored = await getProgress(FEED, GUID);
    expect(stored?.manualCompleted).toBe(false);
    expect(stored?.completed).toBe(false);
    expect(stored?.positionSec).toBe(3.5);
    const history = await loadHistory();
    expect(history[0].manualCompleted).toBe(false);
    expect(history[0].completed).toBe(false);
    expect(history[0].positionSec).toBe(3.5);
  });

  it("120s mark clears when the user explicitly seeks back to 1s", async () => {
    await upsertProgress({ feedUrl: FEED, guid: GUID, positionSec: 120, durationSec: 600 });
    await recordHistory({
      feedUrl: FEED,
      guid: GUID,
      title: "Ep",
      showTitle: "Show",
      positionSec: 120,
      durationSec: 600,
    });
    await markManualCompleted({ feedUrl: FEED, guid: GUID, completed: true, durationSec: 600 });

    await upsertProgress(
      { feedUrl: FEED, guid: GUID, positionSec: 1, durationSec: 600 },
      { mode: "seek" }
    );
    await touchHistoryProgress(FEED, GUID, {
      positionSec: 1,
      durationSec: 600,
      mode: "seek",
    });

    const stored = await getProgress(FEED, GUID);
    expect(stored?.manualCompleted).toBe(false);
    expect(stored?.positionSec).toBe(1);
    const history = await loadHistory();
    expect(history[0].manualCompleted).toBe(false);
    expect(history[0].positionSec).toBe(1);
  });
});
