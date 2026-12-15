import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EPISODE_ACTION_GAP_PX,
  EPISODE_ACTION_MIN_HIT_PX,
  EPISODE_ACTION_ORDER,
  episodeActionsLayout,
  shownoteFootActions,
  SHOWNNOTE_FOOT_CLASS,
} from "../ui/lib/shownoteActions.js";
import { buildQueueIndex, QUEUE_ADD_LABEL, QUEUE_IN_LABEL } from "../ui/lib/queueMembership.js";
import { chaptersForShowNote, renderChaptersHtml } from "../ui/views/show-note.js";

describe("shownoteFootActions", () => {
  it("keeps play / queue / cast / favorite order; favorite stays open to flip in place", () => {
    const actions = shownoteFootActions({ favorited: false });
    expect(actions.map((a) => a.key)).toEqual(EPISODE_ACTION_ORDER);
    expect(actions.map((a) => a.iconName)).toEqual(["play", "listPlus", "speaker", "star"]);
    const play = actions.find((a) => a.key === "play");
    expect(play?.label).toBe("播放");
    expect(play?.shortLabel).toBe("播放");
    expect(play?.ariaLabel).toBe("播放这一集");
    expect(play?.title).toBe("播放这一集");
    expect(play?.close).toBe(true);
    const add = actions.find((a) => a.key === "queue");
    expect(add?.label).toBe(QUEUE_ADD_LABEL);
    expect(add?.shortLabel).toBe("加入列表");
    expect(add?.ariaLabel).toBe(QUEUE_ADD_LABEL);
    expect(add?.title).toBe(QUEUE_ADD_LABEL);
    expect(add?.close).toBe(true);
    expect(add?.ariaDisabled).toBe(false);
    const cast = actions.find((a) => a.key === "cast");
    expect(cast?.close).toBe(true);
    const fav = actions.find((a) => a.key === "favorite");
    expect(fav?.close).toBe(false);
  });

  it("flips queue control to 已在「播客」列表 + listChecks from membership", () => {
    const queueSongs = [
      { id: 7, feedUrl: "https://feed.example/show", guid: "ep-1" },
    ];
    const index = buildQueueIndex(queueSongs);
    const idle = shownoteFootActions(
      { favorited: false, songId: 7, feedUrl: "https://feed.example/show", guid: "ep-1" },
      { queueIndex: index, currentSongId: null, queueSongs }
    ).find((a) => a.key === "queue");
    expect(idle?.label).toBe(QUEUE_IN_LABEL);
    expect(idle?.shortLabel).toBe("已在列表");
    expect(idle?.iconName).toBe("listChecks");
    expect(idle?.ariaPressed).toBe(true);
    expect(idle?.ariaDisabled).toBe(false);
    expect(idle?.inQueue).toBe(true);

    const playing = shownoteFootActions(
      { favorited: false, songId: 7, feedUrl: "https://feed.example/show", guid: "ep-1" },
      { queueIndex: index, currentSongId: 7, queueSongs }
    ).find((a) => a.key === "queue");
    expect(playing?.ariaDisabled).toBe(true);
    expect(playing?.removeBlocked).toBe(true);
    expect(playing?.label).toBe(QUEUE_IN_LABEL);
    expect(playing?.iconName).toBe("listChecks");
  });

  it("uses queue-playback copy when opened from the queue", () => {
    const play = shownoteFootActions({ favorited: false }, { fromWaitlist: true }).find((a) => a.key === "play");
    expect(play?.ariaLabel).toBe("从这一集接着听，并按「播客」列表顺序播完");
    expect(play?.title).toBe("从这一集接着听，并按「播客」列表顺序播完");
    expect(String(play?.ariaLabel)).not.toContain("待听");
    expect(String(play?.ariaLabel)).toContain("接着听");
  });

  it("uses short visible labels and full aria/title, including favorited 已收藏", () => {
    const actions = shownoteFootActions({ favorited: true });
    const fav = actions.find((a) => a.key === "favorite");
    expect(fav?.shortLabel).toBe("已收藏");
    expect(fav?.label).toBe("取消收藏");
    expect(fav?.ariaLabel).toBe("取消收藏");
    expect(fav?.title).toBe("取消收藏");
    expect(fav?.ariaPressed).toBe(true);
    expect(fav?.close).toBe(false);

    const idle = shownoteFootActions({}).find((a) => a.key === "favorite");
    expect(idle?.shortLabel).toBe("收藏");
    expect(idle?.ariaPressed).toBe(false);
    expect(idle?.close).toBe(false);
  });
});

describe("episodeActionsLayout (CSS model, not measured UI)", () => {
  const widths = [320, 360, 390, 480];

  it("keeps >=44x44 cells and 8px gaps at ≤480 and 200% zoom (2×2)", () => {
    for (const width of widths) {
      for (const zoom of [1, 2]) {
        const layout = episodeActionsLayout(width, { zoom });
        expect(layout.gap).toBe(EPISODE_ACTION_GAP_PX);
        expect(layout.cellMinHeight).toBe(EPISODE_ACTION_MIN_HIT_PX);
        expect(layout.rows).toBe(2);
        expect(layout.cols).toBe(2);
        expect(layout.hitAreaOk, `${width}css @${zoom}x cell=${layout.cellWidth}`).toBe(true);
      }
    }
  });

  it("stays a single row of four between 481 and wide desktop", () => {
    const mid = episodeActionsLayout(600, { zoom: 1 });
    expect(mid.rows).toBe(1);
    expect(mid.cols).toBe(4);
    expect(mid.hitAreaOk).toBe(true);

    const layout = episodeActionsLayout(1100, { zoom: 1 });
    expect(layout.rows).toBe(1);
    expect(layout.cols).toBe(4);
    expect(layout.hitAreaOk).toBe(true);
  });
});

describe("shownote chapters panel", () => {
  it("requires at least two chapters before rendering", () => {
    expect(chaptersForShowNote({ chapters: [{ startSec: 0, title: "Only" }] })).toEqual([]);
    expect(
      chaptersForShowNote({
        chapters: [
          { startSec: 0, title: "A" },
          { startSec: 60, title: "B" },
        ],
      })
    ).toHaveLength(2);
    expect(renderChaptersHtml({ chapters: [{ startSec: 0, title: "Only" }] })).toBe("");
    const html = renderChaptersHtml({
      chapters: [
        { startSec: 0, title: "Intro" },
        { startSec: 90, title: "Main" },
      ],
    });
    expect(html).toContain('class="sn-chapters"');
    expect(html).toContain("章节（2）");
    expect(html).toContain('data-sn-chapter="90"');
  });

  it("wires in-body timestamp linkify into ShowNote HTML", () => {
    const src = readFileSync(resolve(process.cwd(), "ui/views/show-note.js"), "utf8");
    expect(src).toMatch(/linkifyShowNoteTimestamps/);
    expect(src).toMatch(/from ["']\.\.\/lib\/showNoteTimestamps\.js["']/);
    expect(src).toMatch(/bindShownoteChapters\(snBody,\s*ep\)/);
  });

  it("only seeks in-place when phase is playing/paused; cancel reopens ShowNote", () => {
    const src = readFileSync(resolve(process.cwd(), "ui/views/show-note.js"), "utf8");
    expect(src).toMatch(/snap\.phase !== "playing" && snap\.phase !== "paused"/);
    expect(src).toMatch(/ok === false\)\s*openShowNote\(ep\)/);
  });
});

describe("shownote CSS contract", () => {
  const css = readFileSync(resolve(process.cwd(), "static/css/app.css"), "utf8");

  it("styles in-body .sn-time seek links", () => {
    expect(css).toMatch(/\.sn-body\s+\.sn-time\s*\{/);
  });

  it("scopes 44x44 / 8px / safe-area / 2x2 wrap to the episode-action foot at 480px", () => {
    expect(css).toContain(`#appModalFoot.${SHOWNNOTE_FOOT_CLASS}`);
    expect(css).toMatch(
      /#appModalFoot\.modal__foot--episode-actions\s*\{[^}]*gap:\s*8px/s
    );
    expect(css).toMatch(
      /#appModalFoot\.modal__foot--episode-actions\s+\.btn\s*\{[^}]*min-height:\s*44px/s
    );
    expect(css).toMatch(
      /#appModalFoot\.modal__foot--episode-actions\s+\.btn\s*\{[^}]*min-width:\s*44px/s
    );
    expect(css).toMatch(
      /#appModalFoot\.modal__foot--episode-actions[^}]*safe-area-inset-bottom/s
    );
    expect(css).toMatch(
      /#appModalFoot\.modal__foot--episode-actions\s+\.btn\s*\{[^}]*white-space:\s*nowrap/s
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*#appModalFoot\.modal__foot--episode-actions\s+\.btn\s*\{[\s\S]*flex:\s*1 0 calc\(50% - 4px\)/
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*#appModalFoot\.modal__foot--episode-actions\s+\.btn-label-full\s*\{[\s\S]*display:\s*none/
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*#appModalFoot\.modal__foot--episode-actions\s+\.btn-label-short\s*\{[\s\S]*display:\s*inline/
    );
    // Global mobile chrome stays on 720; shownote 2×2 must not live only there.
    expect(css).toMatch(/@media\s*\(max-width:\s*720px\)\s*\{/);
    expect(css).not.toMatch(
      /@media\s*\(max-width:\s*720px\)\s*\{[\s\S]*#appModalFoot\.modal__foot--episode-actions\s+\.btn\s*\{[\s\S]*flex:\s*1 0 calc\(50% - 4px\)/
    );
    expect(css).toMatch(/button:focus-visible/);
  });
});
