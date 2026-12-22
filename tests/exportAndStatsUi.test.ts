import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const html = read("static/index.html");
const css = read("static/css/app.css");
const api = read("ui/lib/api.js");
const favorites = read("ui/views/favorites.js");
const history = read("ui/views/history.js");
const subs = read("ui/views/subs.js");
const exportHelper = read("ui/lib/exportDownload.js");

function between(source: string, start: string, end: string): string {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  expect(a, `missing ${start}`).toBeGreaterThanOrEqual(0);
  expect(b, `missing ${end}`).toBeGreaterThan(a);
  return source.slice(a, b);
}

describe("export buttons", () => {
  it("has a 32px download icon button beside the favourites search", () => {
    const favoritesBlock = between(html, 'id="tab-favorites"', 'id="tab-subs"');
    const searchAt = favoritesBlock.indexOf('id="favSearch"');
    const exportAt = favoritesBlock.indexOf('id="btnFavoritesExport"');
    expect(searchAt).toBeGreaterThanOrEqual(0);
    expect(exportAt).toBeGreaterThan(searchAt);
    const button = favoritesBlock.slice(
      favoritesBlock.lastIndexOf("<button", exportAt),
      favoritesBlock.indexOf("</button>", exportAt) + "</button>".length
    );
    expect(button).toContain('class="icon-btn"');
    expect(button).toContain('data-icon="download"');
    expect(button).toContain('title="导出全部收藏"');
  });

  it("puts the history export button between multi-select and clear, clear rightmost", () => {
    const selectAt = html.indexOf('id="btnHistorySelect"');
    const exportAt = html.indexOf('id="btnHistoryExport"');
    const clearAt = html.indexOf('id="btnClearHistory"');
    expect(selectAt).toBeGreaterThanOrEqual(0);
    expect(exportAt).toBeGreaterThan(selectAt);
    expect(clearAt).toBeGreaterThan(exportAt);

    const button = html.slice(
      html.lastIndexOf("<button", exportAt),
      html.indexOf("</button>", exportAt) + "</button>".length
    );
    expect(button).toContain('class="icon-btn"');
    expect(button).toContain('data-icon="download"');

    // Both formats live in a lightweight .more-menu.
    const menu = between(html, 'id="historyExportMenu"', "</div>");
    expect(menu).toContain("导出收听流水 JSON");
    expect(menu).toContain("导出收听流水 CSV");
  });

  it("keeps the existing five nav tabs (no new top-level page)", () => {
    const tabs = Array.from(html.matchAll(/data-tab="([^"]+)"/g)).map((m) => m[1]);
    expect(tabs).toEqual(["recent", "favorites", "history", "subs", "settings"]);
    // Stats live in a dialog, not under the search/filter row.
    expect(html).not.toContain('id="historyStats"');
    expect(html).toContain('id="btnHistoryStats"');
  });

  it("puts a same-size stats icon button in the history toolbar", () => {
    const statsAt = html.indexOf('id="btnHistoryStats"');
    expect(statsAt).toBeGreaterThanOrEqual(0);
    const button = html.slice(
      html.lastIndexOf("<button", statsAt),
      html.indexOf("</button>", statsAt) + "</button>".length
    );
    expect(button).toContain('class="icon-btn"');
    expect(button).toContain('data-icon="barChart"');
    expect(button).toContain('data-size="16"');

    // The modal body is built from the same GET /api/listening-stats data.
    expect(history).toContain('id="historyStats"');
    expect(history).toContain("openModal({");
    expect(history).toContain("api.listeningStats()");
  });

  it("wires the API and reuses one download/copy fallback", () => {
    expect(api).toContain("exportFavorites:");
    expect(api).toContain("/api/favorites/export");
    expect(api).toContain("exportListeningLog:");
    expect(api).toContain("/api/listening-log/export");
    expect(api).toContain("listeningStats:");
    expect(api).toContain("/api/listening-stats");

    expect(favorites).toContain("downloadOrCopyExport");
    expect(history).toContain("downloadOrCopyExport");
    expect(exportHelper).toContain("openModal({");
    expect(exportHelper).toContain('size: "wide"');
    expect(exportHelper).toContain('readonly style="min-height:220px"');
  });

  it("uses the required toast copy", () => {
    const frontend = [html, favorites, history, exportHelper].join("\n");
    expect(frontend).toContain("已导出全部收藏");
    expect(frontend).toContain("已导出收听流水");
    expect(frontend).toContain("还没有可导出的收藏");
    expect(frontend).toContain("还没有可导出的收听流水");
    expect(frontend).toContain("导出失败");
  });
});

describe("frequent channel badge", () => {
  it("renders the list label and large-cover badge from sub.frequent", () => {
    expect(subs).toContain("s.frequent === true");
    expect(subs).toContain("sub-card__frequent");
    expect(subs).toContain("sub-card__frequent-badge");
    expect(css).toContain(".sub-card__frequent {");
    expect(css).toContain(".sub-card__frequent-badge");
  });

  it("uses the 20px badge and a 4px gap beside the star badge", () => {
    const largeRule = between(css, ".sub-grid.is-large .sub-card__frequent-badge {", "}");
    expect(largeRule).toContain("height: 20px");
    const besideStar = between(
      css,
      ".sub-grid.is-large .sub-card__star-badge + .sub-card__frequent-badge {",
      "}"
    );
    expect(besideStar).toContain("4px");
  });

  it("keeps the star rail cover-only and does not add a manual marker", () => {
    const strip = between(subs, "function paintStarStrip", "export function renderSubs");
    expect(strip).not.toContain("frequent");
    expect(subs).not.toContain("标为常听");
  });
});

describe("frontend guardrails", () => {
  it("does not introduce AbortController or copied-product wording", () => {
    const changed = [api, favorites, history, subs, exportHelper, html, css].join("\n");
    expect(changed).not.toContain("AbortController");
    expect(changed).not.toContain("学小宇宙");
  });
});
