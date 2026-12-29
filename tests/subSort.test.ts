import { beforeEach, describe, expect, it } from "vitest";
import {
  applyGroupOrder,
  normalizeSubsSort,
  sortSubscriptions,
  SUB_SORT_ADDED,
  SUB_SORT_CUSTOM,
  SUB_SORT_FREQUENT,
  SUB_SORT_NAME,
  SUB_SORT_OPTIONS,
} from "../ui/lib/subSort.js";
import { filterSubsByGroup, starredSubs } from "../ui/lib/subGroups.js";
import { handleHTTP } from "../src/router";
import type { HTTPRequest } from "@songloft/plugin-sdk";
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

  it("sorts by display alias and falls back to the source title or URL", () => {
    const list = [
      { ...sub("a", "A原名", 1), customTitle: "Z别名" },
      { ...sub("b", "B原名", 2), customTitle: null },
      { ...sub("c", "C原名", 3), customTitle: "A别名" },
      { ...sub("d", "D原名", 4), customTitle: "" },
      { ...sub("e", "", 5), url: "E地址", customTitle: null },
    ];
    const sorted = sortSubscriptions(list, SUB_SORT_NAME);
    expect(sorted.map((s) => s.id)).toEqual(["c", "b", "d", "e", "a"]);
    expect(list[0].title).toBe("A原名");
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

  it("offers「按常听」and keeps the frequent mode through normalization", () => {
    expect(SUB_SORT_OPTIONS.map((o) => o.label)).toEqual([
      "自定义顺序",
      "按添加时间",
      "按名称",
      "按常听",
    ]);
    expect(normalizeSubsSort(SUB_SORT_FREQUENT)).toBe("frequent");
  });

  it("sorts by recent start count, most first, and keeps custom order on ties", () => {
    const rows = [
      { id: "b", recentStartCount: 1 },
      { id: "a", recentStartCount: 5 },
      { id: "c", recentStartCount: 1 },
      { id: "d" },
      { id: "e", recentStartCount: 5 },
      { id: "f", recentStartCount: 0 },
    ];
    const before = rows.map((r) => r.id);
    const sorted = sortSubscriptions(rows, SUB_SORT_FREQUENT);
    expect(sorted.map((r) => r.id)).toEqual(["a", "e", "b", "c", "d", "f"]);
    expect(rows.map((r) => r.id)).toEqual(before);
    // Switching back to custom shows the saved order again.
    expect(sortSubscriptions(rows, SUB_SORT_CUSTOM).map((r) => r.id)).toEqual(before);
  });

  it("applies the frequent sort inside a group filter", () => {
    const rows = [
      { id: "b", group: "科技", recentStartCount: 1 },
      { id: "a", group: "商业", recentStartCount: 9 },
      { id: "c", group: "科技", recentStartCount: 4 },
      { id: "d", group: "科技", recentStartCount: 1 },
    ];
    const grouped = sortSubscriptions(filterSubsByGroup(rows, "科技"), SUB_SORT_FREQUENT);
    expect(grouped.map((r) => r.id)).toEqual(["c", "b", "d"]);
  });

  it("leaves the starred rail ordered by star time regardless of start counts", () => {
    const rows = [
      { id: "a", starredAt: 10, recentStartCount: 1 },
      { id: "b", starredAt: 30, recentStartCount: 0 },
      { id: "c", starredAt: 20, recentStartCount: 7 },
    ];
    sortSubscriptions(rows, SUB_SORT_FREQUENT);
    expect(starredSubs(rows).map((r) => r.id)).toEqual(["b", "c", "a"]);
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

function settingsReq(method: string, body?: unknown): HTTPRequest {
  return {
    method,
    path: "/api/settings",
    headers: {},
    body: body === undefined ? undefined : JSON.stringify(body),
    query: "",
  } as HTTPRequest;
}

function parseJson(res: { body?: string | Uint8Array }) {
  const raw = res.body;
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return JSON.parse(text || "{}");
}

describe("frequent sort setting", () => {
  beforeEach(() => installStorage());

  it("saves subsSort=frequent through POST /api/settings and reads it back", async () => {
    const saved = parseJson(await handleHTTP(settingsReq("POST", { subsSort: "frequent" })));
    expect(saved.subsSort).toBe("frequent");
    const loaded = parseJson(await handleHTTP(settingsReq("GET")));
    expect(loaded.subsSort).toBe("frequent");
    expect((await loadSettings()).subsSort).toBe("frequent");

    // Back to custom keeps working.
    const back = parseJson(await handleHTTP(settingsReq("POST", { subsSort: "custom" })));
    expect(back.subsSort).toBe("custom");
  });

  it("loads a stored frequent sort instead of falling back to custom", async () => {
    const bag = installStorage();
    bag["settings"] = { subsSort: "frequent" };
    expect((await loadSettings()).subsSort).toBe("frequent");
  });
});
