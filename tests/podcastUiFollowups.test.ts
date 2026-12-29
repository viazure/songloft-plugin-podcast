import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const html = read("static/index.html");
const css = read("static/css/app.css");
const subs = read("ui/views/subs.js");
const history = read("ui/views/history.js");

function between(source: string, start: string, end: string): string {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  expect(a, `missing ${start}`).toBeGreaterThanOrEqual(0);
  expect(b, `missing ${end}`).toBeGreaterThan(a);
  return source.slice(a, b);
}

describe("subscription sort handles", () => {
  it("does not render a drag handle until sortable mode is entered", () => {
    expect(subs).toContain("let subsSorting = false;");
    const lead = between(subs, "const lead = selectState.mode", "const author =");
    expect(lead).toContain('subsSort === "custom"');
    expect(lead).toContain("&& subsSorting");
  });

  it("only binds drag while sortable and exits on multi-select", () => {
    const binder = between(subs, "function bindSubDrag(box, list) {", "bindSubDragHandle({");
    expect(binder).toContain("!subsSorting");
    const selectMode = between(subs, "function setSubsSelectMode(on) {", "function subCoverHtml");
    expect(selectMode).toContain("subsSorting = false;");
  });

  it("opens the sort menu from the icon instead of exiting sort mode on a second click", () => {
    const toolbar = between(subs, 'sortBtn.addEventListener("click"', "const selectBtn = $(\"btnSubsSelect\");");
    const iconHandler = between(
      toolbar,
      'sortBtn.addEventListener("click"',
      'const menu = $("subsSortMenu");'
    );
    // No「second click exits sort mode」early return: the icon always opens the
    // menu, and in sortable mode it keeps sort mode on while toggling the menu.
    expect(iconHandler).not.toMatch(/if \(canSortSubsNow\(\) && subsSorting\)/);
    expect(iconHandler).not.toContain("setSubsSorting(false)");
    expect(iconHandler).toContain("togglePopover(sortWrap)");
    expect(iconHandler.indexOf("togglePopover(sortWrap)")).toBeGreaterThan(
      iconHandler.indexOf("setSubsSorting(true)")
    );

    expect(toolbar).toContain("setSubsSorting(true)");
    expect(toolbar).toContain("data-sort-done");
    expect(toolbar).toContain("saveSettings({ subsSort: next })");
    // Choosing an automatic sort leaves sortable mode.
    expect(toolbar).toContain("subsSorting = next === SUB_SORT_CUSTOM && canSortSubsNow()");

    // 「完成排序」remains the explicit exit from sortable mode.
    const menuHandler = toolbar.slice(toolbar.indexOf('menu.addEventListener("click"'));
    const doneBranch = between(menuHandler, "target.closest(\"[data-sort-done]\")", "return;");
    expect(doneBranch).toContain("setSubsSorting(false)");
  });

  it("leaves sortable mode when switching to the large layout", () => {
    expect(subs).toContain("if (subsLayout !== \"compact\") subsSorting = false;");
  });
});

describe("add-subscription podcast search layout", () => {
  it("does not let the search wrapper grow over the result list", () => {
    const searchRule = between(css, ".podcast-search .search {", "}");
    expect(searchRule).toContain("flex: 0 0 auto;");
    expect(searchRule).not.toContain("flex: 1 1 100%;");
  });

  it("keeps result rows full height and the results viewport unshrinkable", () => {
    const resultsRule = between(css, ".podcast-search__results {", "}");
    expect(resultsRule).toContain("flex: 0 0 auto;");
    expect(resultsRule).toContain("max-height: min(320px, 46vh);");
    const rowRule = between(css, ".podcast-search__row {", "}");
    expect(rowRule).toContain("min-height: 56px;");
    expect(rowRule).toContain("flex: 0 0 auto;");
    // If the host caps the card, scroll the card rather than squash a row.
    expect(css).toMatch(/#addSubCard\s*\{[^}]*overflow-y:\s*auto/);
  });

  it("hides Chromium's native search clear so only our one × remains", () => {
    expect(html).toContain('id="podcastSearchClear"');
    expect(css).toContain('::-webkit-search-cancel-button');
    expect(css).toContain("appearance: none;");
  });
});

describe("history stats dialog", () => {
  it("renders stats from the existing API into a dialog body", () => {
    expect(history).toContain("function historyStatsHtml(stats)");
    // Open state comes from the real dialog, not a boolean that can desync when
    // another openModal replaces the stats dialog.
    expect(history).not.toContain("statsModalOpen");
    const visible = between(history, "function isHistoryStatsVisible()", "export function openHistoryStats");
    expect(visible).toContain('document.getElementById("appModal")');
    expect(visible).toContain("dialog.open");
    expect(visible).toContain('dialog.querySelector("#historyStats")');
    const opener = between(history, "export function openHistoryStats() {", "export async function refreshHistoryStats");
    expect(opener).toContain("if (isHistoryStatsVisible()) return;");
    expect(opener).toContain("openModal({");
    expect(opener).toContain('id="historyStats"');
    expect(opener).toContain("refreshHistoryStats(true)");
    const refresh = between(history, "export async function refreshHistoryStats", "/** True when the 历史 tab");
    expect(refresh).toContain("!force && !isHistoryStatsVisible()");
    expect(history).toContain("api.listeningStats()");
    expect(history).toContain("按天汇总");
    expect(history).toContain("频道排行");
  });

  it("keeps the stats button and export button as identical icon buttons", () => {
    const toolbar = between(html, 'id="btnHistorySelect"', 'id="historyExportMenu"');
    const statsAt = toolbar.indexOf('id="btnHistoryStats"');
    const statsButton = toolbar.slice(
      toolbar.lastIndexOf("<button", statsAt),
      toolbar.indexOf("</button>", statsAt) + "</button>".length
    );
    expect(statsButton).toContain('class="icon-btn"');
    expect(statsButton).toContain('data-icon="barChart"');
    expect(statsButton).toContain('data-size="16"');
    expect(toolbar.indexOf('id="btnHistoryStats"')).toBeLessThan(
      toolbar.indexOf('id="btnHistoryExport"')
    );
  });
});
