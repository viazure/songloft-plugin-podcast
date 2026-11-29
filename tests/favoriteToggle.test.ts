import { beforeEach, describe, expect, it, vi } from "vitest";

const { api, toast } = vi.hoisted(() => ({
  api: {
    toggleFavorite: vi.fn(),
    favorites: vi.fn(),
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
import { toggleFavorite } from "../ui/lib/actions.js";

const EP = {
  title: "一期节目",
  subscriptionId: "s1",
  guid: "g-1",
  feedUrl: "https://example.com/feed.xml",
  coverUrl: null as string | null,
  favorited: true,
};

type AttrMap = Record<string, string>;

function fakeEl(attrs: AttrMap = {}, children: ReturnType<typeof fakeEl>[] = []) {
  const map: AttrMap = { ...attrs };
  return {
    attributes: map,
    children,
    getAttribute(name: string) {
      return map[name] ?? null;
    },
    setAttribute(name: string, value: string) {
      map[name] = value;
    },
    querySelector(sel: string) {
      if (sel === '[data-act="fav"]') {
        return children.find((c) => c.getAttribute("data-act") === "fav") || null;
      }
      return null;
    },
  };
}

function installDom(rowFav: ReturnType<typeof fakeEl>, footFav: ReturnType<typeof fakeEl> | null) {
  const row = fakeEl(
    { "data-row": "", "data-feed": EP.feedUrl, "data-guid": EP.guid },
    [rowFav]
  );
  const g = globalThis as unknown as {
    document: {
      querySelectorAll: (sel: string) => unknown[];
      querySelector: (sel: string) => unknown;
    };
  };
  g.document = {
    querySelectorAll(sel: string) {
      if (sel === "[data-row]") return [row];
      return [];
    },
    querySelector(sel: string) {
      if (sel === "#appModalFoot [data-shownote-fav]") return footFav;
      if (sel === '[data-act="fav"]') return rowFav;
      return null;
    },
  };
  return { rowFav, footFav };
}

describe("toggleFavorite UI sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    patch({
      recent: [{ ...EP }],
      history: [{ ...EP, favorited: true }],
      episodes: [{ ...EP }],
      queueSongs: [{ id: 9, ...EP }],
      favorites: [{ ...EP, favorited: true }],
    });
  });

  it("unfavourite clears store flags, drops the favorites row, and every matching star", async () => {
    const rowFav = fakeEl({ "data-act": "fav", "aria-pressed": "true" });
    const footFav = fakeEl({ "data-shownote-fav": "1", "aria-pressed": "true" });
    installDom(rowFav, footFav);

    api.toggleFavorite.mockResolvedValue({ ok: true, favorited: false, count: 0 });
    api.favorites.mockResolvedValue({ ok: true, favorites: [] });

    const r = await toggleFavorite({ ...EP }, rowFav as unknown as HTMLElement);

    expect(r).toEqual({ ok: true, favorited: false });
    expect(rowFav.getAttribute("aria-pressed")).toBe("false");
    expect(footFav.getAttribute("aria-pressed")).toBe("false");

    const data = getData();
    expect(data.recent[0].favorited).toBe(false);
    expect(data.history[0].favorited).toBe(false);
    expect(data.episodes[0].favorited).toBe(false);
    expect(data.queueSongs[0].favorited).toBe(false);
    expect(data.favorites).toEqual([]);
    expect(String(toast.mock.calls[0][0] || "")).toMatch(/已取消收藏/);
  });

  it("favourite paints stars back on", async () => {
    patch({
      recent: [{ ...EP, favorited: false }],
      history: [],
      episodes: [],
      queueSongs: [],
      favorites: [],
    });
    const rowFav = fakeEl({ "data-act": "fav", "aria-pressed": "false" });
    installDom(rowFav, null);

    api.toggleFavorite.mockResolvedValue({ ok: true, favorited: true, count: 1 });
    api.favorites.mockResolvedValue({
      ok: true,
      favorites: [{ ...EP, favorited: true }],
    });

    const r = await toggleFavorite({ ...EP, favorited: false }, rowFav as unknown as HTMLElement);
    expect(r).toEqual({ ok: true, favorited: true });
    expect(rowFav.getAttribute("aria-pressed")).toBe("true");
    expect(getData().recent[0].favorited).toBe(true);
  });
});
