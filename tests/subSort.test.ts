import { beforeEach, describe, expect, it } from "vitest";
import {
  applyGroupOrder,
  normalizeSubsSort,
  sortSubscriptions,
  SUB_SORT_ADDED,
  SUB_SORT_CUSTOM,
  SUB_SORT_NAME,
} from "../ui/lib/subSort.js";
import {
  __resetStorageLocksForTests,
  defaultHistoryIndexFields,
  loadSettings,
  loadSubscriptions,
  reorderSubscriptions,
  replaceSubscription,
  saveSettings,
  saveSubscriptions,
  type Subscription,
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

function sub(
  id: string,
  title: string,
  createdAt: number,
  group: string | null = null
): Subscription {
  return {
    id,
    url: `https://feed.example.com/${id}.xml`,
    title,
    author: null,
    description: null,
    coverUrl: null,
    createdAt,
    updatedAt: createdAt,
    lastSuccessAt: null,
    lastError: null,
    lastSkippedNonAudio: 0,
    episodeCount: 0,
    truncated: false,
    ...defaultHistoryIndexFields(),
    skipIntroSec: 0,
    skipOutroSec: 0,
    group,
    starredAt: null,
    episodes: [],
  };
}

describe("subscription display sorting", () => {
  const list = [
    sub("b", "Beta", 20, "科技"),
    sub("a", "Alpha", 10, "商业"),
    sub("c", "第 10 期", 30, "科技"),
    sub("d", "第 2 期", 40, "商业"),
  ];

  it("defaults unknown / missing modes to custom order", () => {
    expect(normalizeSubsSort(undefined)).toBe(SUB_SORT_CUSTOM);
    expect(normalizeSubsSort("weird")).toBe(SUB_SORT_CUSTOM);
    expect(sortSubscriptions(list, "weird").map((s) => s.id)).toEqual(["b", "a", "c", "d"]);
  });

  it("sorts by name with numeric collation and keeps the input untouched", () => {
    const before = list.map((s) => s.id);
    const sorted = sortSubscriptions(list, SUB_SORT_NAME);
    expect(sorted.map((s) => s.id)).toEqual(["d", "c", "a", "b"]);
    expect(list.map((s) => s.id)).toEqual(before);
    expect(sorted).not.toBe(list);
  });

  it("sorts by added time, newest first, with name as tiebreaker", () => {
    const added = [
      sub("x", "Same", 5),
      sub("y", "Same", 5),
      sub("z", "Newest", 9),
      sub("w", "Oldest", 1),
    ];
    expect(sortSubscriptions(added, SUB_SORT_ADDED).map((s) => s.id)).toEqual([
      "z",
      "x",
      "y",
      "w",
    ]);
  });

  it("treats non-array input as an empty list", () => {
    expect(sortSubscriptions(null, SUB_SORT_NAME)).toEqual([]);
    expect(sortSubscriptions(undefined, SUB_SORT_ADDED)).toEqual([]);
  });
});

describe("applyGroupOrder", () => {
  it("writes the dragged group into its original slots and leaves other rows alone", () => {
    const all = ["a", "b", "c", "d", "e", "f"];
    // Visible group is a/c/e; move them to c/e/a.
    expect(applyGroupOrder(all, ["c", "e", "a"])).toEqual(["c", "b", "e", "d", "a", "f"]);
    expect(all).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("keeps ids missing from the requested order in their old slots", () => {
    expect(applyGroupOrder(["a", "b", "c", "d"], ["d", "a"])).toEqual(["d", "b", "c", "a"]);
  });

  it("ignores ids that are not in the full order and keeps unmentioned group ids", () => {
    expect(applyGroupOrder(["a", "b", "c"], ["x", "c"])).toEqual(["a", "b", "c"]);
    expect(applyGroupOrder(["a", "b", "c"], ["c"])).toEqual(["a", "b", "c"]);
  });

  it("handles missing inputs", () => {
    expect(applyGroupOrder([], ["a"])).toEqual([]);
    expect(applyGroupOrder(null, null)).toEqual([]);
    expect(applyGroupOrder(["a"], null)).toEqual(["a"]);
  });
});

describe("store subscription order", () => {
  beforeEach(() => installStorage());

  it("replaceSubscription keeps the old slot and removes a duplicate id", async () => {
    await saveSubscriptions([
      sub("a", "A", 1),
      sub("b", "B", 2),
      sub("c", "C", 3),
    ]);

    const replaced = await replaceSubscription("b", sub("b2", "B2", 22));
    expect(replaced.map((s) => s.id)).toEqual(["a", "b2", "c"]);
    expect(replaced[1].title).toBe("B2");

    // Replacing an id that already exists elsewhere removes the duplicate first.
    const deduped = await replaceSubscription("a", sub("c", "C-new", 33));
    expect(deduped.map((s) => s.id)).toEqual(["c", "b2"]);
    expect(deduped[0].title).toBe("C-new");

    // Unknown oldId falls back to updating by the new id, or appending.
    const updated = await replaceSubscription("missing", sub("b2", "B3", 44));
    expect(updated.map((s) => s.id)).toEqual(["c", "b2"]);
    expect(updated[1].title).toBe("B3");
    const appended = await replaceSubscription("missing", sub("d", "D", 55));
    expect(appended.map((s) => s.id)).toEqual(["c", "b2", "d"]);
  });

  it("reorderSubscriptions moves only the requested ids inside their slots", async () => {
    await saveSubscriptions([
      sub("a", "A", 1),
      sub("b", "B", 2),
      sub("c", "C", 3),
      sub("d", "D", 4),
      sub("e", "E", 5),
    ]);

    const moved = await reorderSubscriptions(["d", "a", "e"]);
    expect(moved.map((s) => s.id)).toEqual(["d", "b", "c", "a", "e"]);

    // Missing ids keep their original relative positions in the remaining slots.
    const partial = await reorderSubscriptions(["e", "d"]);
    expect(partial.map((s) => s.id)).toEqual(["e", "b", "c", "a", "d"]);

    // Unknown / duplicated ids are ignored; an empty request is a no-op.
    expect((await reorderSubscriptions(["nope", "b", "b"])).map((s) => s.id)).toEqual([
      "e",
      "b",
      "c",
      "a",
      "d",
    ]);
    expect((await reorderSubscriptions([])).map((s) => s.id)).toEqual([
      "e",
      "b",
      "c",
      "a",
      "d",
    ]);
  });

  it("reorderSubscriptions persists the new order", async () => {
    await saveSubscriptions([sub("a", "A", 1), sub("b", "B", 2)]);
    await reorderSubscriptions(["b", "a"]);
    expect((await loadSubscriptions()).map((s) => s.id)).toEqual(["b", "a"]);
  });

  it("defaults subsSort to custom and normalizes invalid saved values", async () => {
    expect((await loadSettings()).subsSort).toBe("custom");

    await saveSettings({ subsSort: "name" });
    expect((await loadSettings()).subsSort).toBe("name");

    const bag = installStorage();
    bag["plugin_settings"] = { subsSort: "bogus" };
    expect((await loadSettings()).subsSort).toBe("custom");
  });
});
