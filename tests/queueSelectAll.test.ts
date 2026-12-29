import { describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

vi.mock("../ui/lib/modal.js", () => ({
  openModal: vi.fn(),
  closeModal: vi.fn(),
  uiConfirm: vi.fn(async () => true),
  closePopovers: vi.fn(),
  togglePopover: vi.fn(),
}));

import { queueSelectAllState, selectableQueueIds } from "../ui/views/queue.js";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("queue select all", () => {
  const songs = [
    { id: 1, title: "a" },
    { id: "pending:x", pending: true, title: "b" },
    { id: 3, title: "c" },
  ];

  it("only counts rows that show a checkbox (pending rows are excluded)", () => {
    expect(selectableQueueIds(songs)).toEqual([1, 3]);
    expect(selectableQueueIds([])).toEqual([]);
  });

  it("shows 全选 until every selectable row is selected, then 取消全选", () => {
    expect(queueSelectAllState(songs, new Set())).toEqual({ disabled: false, allSelected: false, label: "全选" });
    expect(queueSelectAllState(songs, new Set([1]))).toMatchObject({ allSelected: false, label: "全选" });
    expect(queueSelectAllState(songs, new Set([1, 3]))).toEqual({
      disabled: false,
      allSelected: true,
      label: "取消全选",
    });
  });

  it("disables the button when nothing can be selected", () => {
    expect(queueSelectAllState([], new Set()).disabled).toBe(true);
    expect(queueSelectAllState([{ id: "pending:y", pending: true }], new Set()).disabled).toBe(true);
  });

  it("puts a ghost small 全选 button first in the queue select bar", () => {
    const html = read("static/index.html");
    const bar = html.slice(html.indexOf('id="queueSelectBar"'), html.indexOf('id="queueList"'));
    expect(bar).toContain('class="btn btn--ghost btn--sm" id="btnQueueSelectAll" disabled>全选</button>');
    expect(bar.indexOf("btnQueueSelectAll")).toBeLessThan(bar.indexOf("btnQueueDeleteSelected"));
    expect(bar.indexOf("btnQueueDeleteSelected")).toBeLessThan(bar.indexOf("btnQueueSelectCancel"));
    const src = read("ui/views/queue.js");
    expect(src).toContain('selectAll.addEventListener("click", () => toggleSelectAll())');
  });
});

describe("channel order icons (plan A)", () => {
  it("uses the left-lines + right-hook pair only on the channel order button", () => {
    const icons = read("ui/lib/icons.js");
    expect(icons).toContain('<path d="M3 6h10"></path><path d="M3 12h10"></path><path d="M3 18h10"></path><path d="M17 5v14l3.5-3.5"></path>');
    expect(icons).toContain('<path d="M3 6h10"></path><path d="M3 12h10"></path><path d="M3 18h10"></path><path d="M17 19V5l3.5 3.5"></path>');
    expect(icons).toMatch(/sortDesc:/);
    expect(icons).toMatch(/sortAsc:/);
    const dialog = read("ui/views/channel-dialog.js");
    expect(dialog).toContain('data-icon="sortDesc"');
    expect(dialog).toContain('asc ? "sortAsc" : "sortDesc"');
    expect(dialog).not.toContain("arrowDownWideNarrow");
    expect(dialog).not.toContain("arrowUpNarrowWide");
  });
});
