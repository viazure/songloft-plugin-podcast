import { beforeEach, describe, expect, it, vi } from "vitest";

const { api } = vi.hoisted(() => ({
  api: {
    home: vi.fn(),
  },
}));

vi.mock("../ui/lib/api.js", () => ({ api }));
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

import { getData, patch } from "../ui/lib/store.js";
import { mergeListPreservingIdentity, reloadRecent } from "../ui/lib/actions.js";

describe("mergeListPreservingIdentity", () => {
  it("assigns into previous object identities so row closures see showNote", () => {
    const old = {
      feedUrl: "https://feed.example/show",
      guid: "g-1",
      title: "Ep",
      hasShowNote: true,
    };
    const next = [
      {
        feedUrl: "https://feed.example/show",
        guid: "g-1",
        title: "Ep",
        showNote: "<p>hello</p>",
        hasShowNote: true,
      },
    ];
    const merged = mergeListPreservingIdentity([old], next);
    expect(merged[0]).toBe(old);
    expect(old.showNote).toBe("<p>hello</p>");
  });
});

describe("reloadRecent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    patch({ recent: [] });
  });

  it("keeps prior row objects when soft-reloading showNote bodies", async () => {
    const slim = {
      feedUrl: "https://feed.example/show",
      guid: "g-1",
      title: "Ep",
      hasShowNote: true,
    };
    patch({ recent: [slim] });
    api.home.mockResolvedValue({
      ok: true,
      recent: [
        {
          feedUrl: "https://feed.example/show",
          guid: "g-1",
          title: "Ep",
          showNote: "<p>from home</p>",
          hasShowNote: true,
        },
      ],
    });

    await reloadRecent();
    expect(getData().recent[0]).toBe(slim);
    expect(slim.showNote).toBe("<p>from home</p>");
  });
});
