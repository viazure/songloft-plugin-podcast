import { describe, expect, it, vi } from "vitest";

vi.mock("../ui/lib/modal.js", () => ({
  openModal: vi.fn(),
  closeModal: vi.fn(),
  uiConfirm: vi.fn(async () => true),
  closePopovers: vi.fn(),
  togglePopover: vi.fn(),
}));

import { pruneQueueSelection } from "../ui/views/queue.js";
import * as fs from "node:fs";
import * as path from "node:path";

describe("queue selection pruning", () => {
  it("drops checked ids that left the list or became pending", () => {
    const selected = new Set([1, 2, 3, 4]);
    pruneQueueSelection(
      [
        { id: 1 },
        { id: 3, pending: true },
        { id: 4 },
      ],
      selected
    );
    expect(Array.from(selected).sort()).toEqual([1, 4]);
  });

  it("clears the selection when the list becomes empty", () => {
    const selected = new Set([1, 2]);
    pruneQueueSelection([], selected);
    expect(selected.size).toBe(0);
  });

  it("prunes before updating the delete button in select mode", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "ui/views/queue.js"), "utf8");
    const sync = src.slice(src.indexOf("function syncSelectUi()"), src.indexOf("function toggleSelectAll()"));
    expect(sync).toContain("pruneQueueSelection(getData().queueSongs || [], selectState.ids)");
    expect(sync.indexOf("pruneQueueSelection")).toBeLessThan(sync.indexOf("del.disabled"));
  });
});
