import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { api, openModal } = vi.hoisted(() => ({
  api: {
    getProgressOne: vi.fn(),
    getEpisodes: vi.fn(),
  },
  openModal: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("../ui/lib/api.js", () => ({ api }));
vi.mock("../ui/lib/modal.js", () => ({
  openModal,
  closeModal: vi.fn(),
  uiConfirm: vi.fn(async () => true),
  closePopovers: vi.fn(),
}));
vi.mock("../ui/lib/toast.js", () => ({ toast: vi.fn(), clearToast: vi.fn() }));
vi.mock("../ui/lib/host.js", () => ({
  hasSetQueue: vi.fn(() => true),
  getState: vi.fn(async () => ({ is_playing: false, queue: [] })),
}));
vi.mock("../ui/lib/actions.js", () => ({
  episodePayload: (ep: unknown) => ep,
  playEpisode: vi.fn(),
  toggleQueueMembership: vi.fn(),
  toggleFavorite: vi.fn(),
  onQueueChange: vi.fn(() => () => {}),
  castToSpeaker: vi.fn(),
}));
vi.mock("../ui/views/channel-dialog.js", () => ({
  openChannelDialog: vi.fn(() => Promise.resolve()),
}));

function installDomStub() {
  const g = globalThis as unknown as {
    document?: {
      createElement: (tag: string) => Record<string, unknown>;
      querySelector?: () => null;
    };
  };
  g.document = {
    createElement: (tag: string) => {
      const el: Record<string, unknown> = {
        tagName: tag.toUpperCase(),
        className: "",
        innerHTML: "",
        style: {},
        children: [] as unknown[],
        querySelector: () => null,
        querySelectorAll: () => [],
        appendChild: (c: unknown) => {
          (el.children as unknown[]).push(c);
          return c;
        },
      };
      return el;
    },
    querySelector: () => null,
  };
}

import { metaLineHtml, openShowNote, resolveEpisodeDurationSec } from "../ui/views/show-note.js";
import { patch } from "../ui/lib/store.js";

describe("resolveEpisodeDurationSec", () => {
  it("prefers top-level then progress.durationSec", () => {
    expect(resolveEpisodeDurationSec({ durationSec: 12 })).toBe(12);
    expect(resolveEpisodeDurationSec({ progress: { durationSec: 34 } })).toBe(34);
    expect(resolveEpisodeDurationSec({ duration: 56 })).toBe(56);
    expect(resolveEpisodeDurationSec({})).toBeNull();
  });
});

describe("openShowNote paint-first", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installDomStub();
    patch({ queueSongs: [], queueMeta: null });
    api.getProgressOne.mockResolvedValue({
      ok: true,
      progress: { durationSec: 99 },
    });
  });

  it("opens the modal before any progress HTTP when duration is missing", async () => {
    let resolveProgress!: (v: unknown) => void;
    api.getProgressOne.mockImplementation(
      () =>
        new Promise((r) => {
          resolveProgress = r;
        })
    );

    openShowNote({
      title: "Ep",
      feedUrl: "https://feed.example/show",
      guid: "g-1",
      showNote: "hello",
    });

    expect(openModal).toHaveBeenCalledTimes(1);
    expect(api.getProgressOne).toHaveBeenCalledTimes(1);

    resolveProgress({ ok: true, progress: { durationSec: 42 } });
    await Promise.resolve();
    await Promise.resolve();
  });

  it("does not call getProgressOne when the row already has progress.durationSec", () => {
    openShowNote({
      title: "Ep",
      feedUrl: "https://feed.example/show",
      guid: "g-1",
      showNote: "hello",
      progress: { durationSec: 120, positionSec: 0, completed: false },
    });
    expect(openModal).toHaveBeenCalledTimes(1);
    expect(api.getProgressOne).not.toHaveBeenCalled();
  });
});

describe("openShowNote source contract", () => {
  it("keeps getProgressOne only in the post-paint enrich helper", () => {
    const src = readFileSync(resolve(process.cwd(), "ui/views/show-note.js"), "utf8");
    expect(src).toMatch(/resolveEpisodeDurationSec/);
    expect(src).toMatch(/async function enrichShownoteDuration/);
    expect(src).toMatch(/async function enrichShownoteBody/);
    const enrichIdx = src.indexOf("async function enrichShownoteDuration");
    const bodyEnrichIdx = src.indexOf("async function enrichShownoteBody");
    const openIdx = src.indexOf("export function openShowNote");
    const progressIdx = src.indexOf("getProgressOne");
    expect(enrichIdx).toBeGreaterThan(-1);
    expect(bodyEnrichIdx).toBeGreaterThan(-1);
    expect(openIdx).toBeGreaterThan(-1);
    // Progress HTTP lives inside enrich, which is defined before openShowNote.
    expect(progressIdx).toBeGreaterThan(enrichIdx);
    expect(progressIdx).toBeLessThan(openIdx);
    // openShowNote must call openModal before kicking enrich.
    const openBody = src.slice(openIdx);
    expect(openBody.indexOf("openModal(")).toBeLessThan(openBody.indexOf("enrichShownoteDuration"));
    expect(openBody.indexOf("openModal(")).toBeLessThan(openBody.indexOf("enrichShownoteBody"));
  });

  it("does not embed skip-intro settings in ShowNote (channel dialog owns them)", () => {
    const src = readFileSync(resolve(process.cwd(), "ui/views/show-note.js"), "utf8");
    expect(src).not.toMatch(/sn-skip/);
    expect(src).not.toMatch(/renderShownoteSkipBlock/);
    expect(src).not.toMatch(/skipEditor/);
  });
});

describe("metaLineHtml channel link", () => {
  it("renders the show title as a tappable channel control when subscriptionId is known", () => {
    const html = metaLineHtml({
      title: "Ep",
      showTitle: "机核游戏频道",
      subscriptionId: "sub-1",
      pubDateMs: Date.parse("2026-11-19T14:18:00"),
      durationSec: 4631,
    });
    expect(html).toContain('data-sn-channel="sub-1"');
    expect(html).toContain("机核游戏频道");
    expect(html).toContain("channel-link");
  });
});

describe("openShowNote recovers slimmed bodies", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installDomStub();
    patch({ queueSongs: [], queueMeta: null, recent: [], episodes: [], favorites: [], history: [] });
    api.getProgressOne.mockResolvedValue({ ok: true, progress: null });
    api.getEpisodes.mockResolvedValue({ ok: true, episodes: [] });
  });

  it("hydrates showNote from the live recent list before paint", () => {
    patch({
      recent: [
        {
          title: "Ep",
          feedUrl: "https://feed.example/show",
          guid: "g-1",
          showNote: "<p>full note</p>",
          hasShowNote: true,
        },
      ],
    });
    const slim = {
      title: "Ep",
      feedUrl: "https://feed.example/show",
      guid: "g-1",
      hasShowNote: true,
    };
    openShowNote(slim);
    expect(openModal).toHaveBeenCalledTimes(1);
    expect(slim.showNote).toBe("<p>full note</p>");
    expect(api.getEpisodes).not.toHaveBeenCalled();
  });
});
