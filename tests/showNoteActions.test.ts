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
import {
  CHAPTERS_AUTO_OPEN_MAX,
  chapterEntriesForShowNote,
  chapterPlaybackState,
  chaptersForShowNote,
  currentChapterIndex,
  formatChapterMinutes,
  renderChaptersHtml,
} from "../ui/views/show-note.js";
import { getData, patch } from "../ui/lib/store.js";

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

  it("uses short visible labels and full aria/title, including favorited 取消收藏", () => {
    const actions = shownoteFootActions({ favorited: true });
    const fav = actions.find((a) => a.key === "favorite");
    expect(fav?.shortLabel).toBe("取消收藏");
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

  it("hides only the chapters panel when the display setting is off", () => {
    const ep = {
      chapters: [
        { startSec: 0, title: "Intro" },
        { startSec: 90, title: "Main" },
      ],
    };
    const original = getData().settings;
    try {
      patch({ settings: { ...(original || {}), showChapters: false } });
      expect(renderChaptersHtml(ep)).toBe("");
      patch({ settings: { ...(original || {}), showChapters: true } });
      expect(renderChaptersHtml(ep)).toContain('class="sn-chapters"');
    } finally {
      patch({ settings: original });
    }
  });

  it("renders start time / title / duration rows without delete controls and auto-opens short lists", () => {
    const ep = {
      durationSec: 300,
      chapters: [
        { startSec: 0, title: "Intro" },
        { startSec: 90, title: "Main" },
        { startSec: 150, title: "Outro" },
      ],
    };
    const rows = chapterEntriesForShowNote(ep);
    expect(rows.map((r) => r.durationSec)).toEqual([90, 60, 150]);

    const html = renderChaptersHtml(ep);
    expect(html).toContain('class="sn-chapters" open');
    expect(html).toContain('class="sn-chapters__time">0:00</span>');
    expect(html).toContain('class="sn-chapters__duration" data-chapter-duration>2 分钟</span>');
    expect(html).toContain('class="sn-chapters__duration" data-chapter-duration>1 分钟</span>');
    expect(html).toContain('class="sn-chapters__duration" data-chapter-duration>3 分钟</span>');
    expect(html).not.toContain("sn-chapters__index");
    expect(html).not.toContain("sn-chapters__ordinal");
    expect(html).not.toContain("trash");
    expect(html).not.toContain("删除");

    const many = {
      durationSec: 1000,
      chapters: Array.from({ length: CHAPTERS_AUTO_OPEN_MAX + 1 }, (_, i) => ({
        startSec: i * 60,
        title: `Chapter ${i + 1}`,
      })),
    };
    expect(renderChaptersHtml(many)).not.toMatch(/class="sn-chapters" open/);
  });

  it("formats non-current durations as minutes, with a sub-minute label and blank unknown", () => {
    expect(formatChapterMinutes(46)).toBe("不到 1 分钟");
    expect(formatChapterMinutes(59)).toBe("不到 1 分钟");
    expect(formatChapterMinutes(60)).toBe("1 分钟");
    expect(formatChapterMinutes(706)).toBe("12 分钟");
    expect(formatChapterMinutes(null)).toBe("");
    expect(formatChapterMinutes(0)).toBe("");
    // Current chapter still renders -mm:ss through paintShownoteChaptersState.
    const src = readFileSync(resolve(process.cwd(), "ui/views/show-note.js"), "utf8");
    expect(src).toMatch(/text = `-\$\{fmtSec\(state\.remainingSec\)\}`/);
  });

  it("computes the current chapter and its remaining time for the live highlight", () => {
    const ep = {
      durationSec: 300,
      chapters: [
        { startSec: 0, title: "Intro" },
        { startSec: 90, title: "Main" },
        { startSec: 150, title: "Outro" },
      ],
    };
    const rows = chapterEntriesForShowNote(ep);
    expect(currentChapterIndex(rows, 89)).toBe(0);
    expect(currentChapterIndex(rows, 100)).toBe(1);
    expect(chapterPlaybackState(ep, 100, true)).toMatchObject({
      currentIndex: 1,
      remainingSec: 50,
    });
    expect(chapterPlaybackState(ep, 299, true).remainingSec).toBe(1);
    expect(chapterPlaybackState(ep, 100, false).currentIndex).toBe(-1);
  });

  it("binds playback changes to the current chapter highlight and remaining countdown", () => {
    const src = readFileSync(resolve(process.cwd(), "ui/views/show-note.js"), "utf8");
    expect(src).toMatch(/item\.classList\.toggle\("is-current", isCurrent\)/);
    expect(src).toMatch(/paintShownoteChaptersState\(body, ep\)/);
    expect(src).toMatch(/text = `-\$\{fmtSec\(state\.remainingSec\)\}`/);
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

  it("keeps chapters unsquashed, shows all rows, and never nests a scrollbar", () => {
    const panel = /^\.sn-chapters\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(panel).toMatch(/flex:\s*0 0 auto/);
    expect(panel).toMatch(/background:\s*transparent/);
    expect(panel).not.toMatch(/surface-2/);
    expect(panel).toMatch(/overflow:\s*visible/);
    expect(panel).toMatch(/border:\s*0/);
    const list = /^\.sn-chapters__list\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(list).not.toMatch(/max-height/);
    expect(list).not.toMatch(/overflow/);
    expect(list).not.toMatch(/overscroll-behavior/);
    expect(list).not.toMatch(/border/);
  });

  it("uses a pale current-row background, purple only for current time/remaining, and one faint separator", () => {
    expect(css).toMatch(
      /\.sn-chapters__item:nth-child\(odd\),\s*\.sn-chapters__item:nth-child\(even\)\s*\{\s*background:\s*transparent;/
    );
    const current = /^\.sn-chapters__item\.is-current\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(current).toMatch(/background:\s*color-mix\(in srgb, var\(--brand\) 10%, transparent\)/);
    expect(current).not.toMatch(/(^|;)\s*color:|font-weight/);
    expect(css).toMatch(
      /\.sn-chapters__item\.is-current \.sn-chapters__time,\s*\.sn-chapters__item\.is-current \.sn-chapters__duration\s*\{\s*color:\s*var\(--brand-strong\);/
    );
    expect(css).not.toMatch(/\.sn-chapters__item\.is-current \.sn-chapters__title/);
    const time = /^\.sn-chapters__time\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(time).toMatch(/color:\s*var\(--muted-soft\)/);
    const item = /^\.sn-chapters__item\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(item).toMatch(/grid-template-columns:\s*54px minmax\(0, 1fr\) auto/);
    expect(item).toMatch(/border-radius:\s*0/);
    expect(item).toMatch(/border-bottom:\s*1px solid color-mix\(in srgb, var\(--border\) 30%, transparent\)/);
  });

  it("leaves the duration cell blank when the last chapter has no calculable length", () => {
    const html = renderChaptersHtml({
      chapters: [
        { startSec: 0, title: "Intro" },
        { startSec: 90, title: "Main" },
        { startSec: 150, title: "Outro" },
      ],
    });
    expect(html).toContain('class="sn-chapters__duration" data-chapter-duration></span>');
    expect(html).not.toContain('data-chapter-duration>—</span>');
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
