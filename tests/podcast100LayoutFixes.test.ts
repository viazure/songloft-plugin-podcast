import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), "utf8").replace(/\r\n?/g, "\n");

const subs = read("ui/views/subs.js");
const history = read("ui/views/history.js");

function between(source: string, start: string, end: string): string {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  expect(a, `missing ${start}`).toBeGreaterThanOrEqual(0);
  expect(b, `missing ${end}`).toBeGreaterThan(a);
  return source.slice(a, b);
}

describe("subs sort menu in large layout", () => {
  it("does not block custom order because of the large layout", () => {
    const sortMenu = between(
      subs,
      'menu.addEventListener("click", async (ev) => {',
      'const selectBtn = $("btnSubsSelect");'
    );
    expect(sortMenu).not.toContain('subsLayout === "large" && next === SUB_SORT_CUSTOM');
    expect(sortMenu).not.toContain("请切换到列表布局调整顺序");
    // Choosing custom still saves the setting and never changes the layout.
    expect(sortMenu).toContain("saveSettings({ subsSort: next })");
    expect(sortMenu).not.toMatch(/subsLayout\s*=/);
  });

  it("only warns on a drag attempt inside large custom order", () => {
    const hint = between(subs, "function bindLargeCustomDragHint", "function bindSubDrag");
    expect(subs).toContain("bindLargeCustomDragHint(box)");
    expect(hint).toContain('subsLayout !== "large"');
    expect(hint).toContain("subsSort !== SUB_SORT_CUSTOM");
    expect(hint).toContain("请切换到列表布局调整顺序");
    expect(hint).not.toContain("saveSettings");
    expect(hint).not.toContain("reorderSubscriptions");
    expect(hint).not.toMatch(/subsLayout\s*=/);
  });
});

describe("history channel ranking", () => {
  it("renders every channel returned by the backend, in backend order", () => {
    const channelBlock = between(history, "const channelHtml = byChannel", "return (");
    expect(channelBlock).not.toContain(".slice(0, 5)");
    expect(channelBlock).toContain("byChannel\n    .map");
  });
});
