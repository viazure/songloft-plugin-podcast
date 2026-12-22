import { describe, expect, it } from "vitest";
import {
  UNGROUPED_FILTER,
  collectGroupNames,
  countUngrouped,
  filterSubsByGroup,
  groupFilterChipsHtml,
} from "../ui/lib/subGroups.js";
import { normalizeGroupName, normalizeSubsLayout } from "../src/store";

describe("normalizeGroupName / normalizeSubsLayout", () => {
  it("trims and caps group names", () => {
    expect(normalizeGroupName("  科技  ")).toBe("科技");
    expect(normalizeGroupName("")).toBeNull();
    expect(normalizeGroupName("   ")).toBeNull();
    expect(normalizeGroupName("a".repeat(50))?.length).toBe(40);
  });

  it("normalizes layout", () => {
    expect(normalizeSubsLayout("large")).toBe("large");
    expect(normalizeSubsLayout("compact")).toBe("compact");
    expect(normalizeSubsLayout("nope", "large")).toBe("large");
  });
});

describe("filterSubsByGroup", () => {
  const subs = [
    { id: "1", title: "A", group: "科技" },
    { id: "2", title: "B", group: null },
    { id: "3", title: "C", group: "闲谈" },
    { id: "4", title: "D", group: "  " },
  ];

  it("lists unique sorted groups", () => {
    expect(collectGroupNames(subs)).toEqual(["科技", "闲谈"]);
  });

  it("filters all / ungrouped / named", () => {
    expect(filterSubsByGroup(subs, "").map((s) => s.id)).toEqual(["1", "2", "3", "4"]);
    expect(filterSubsByGroup(subs, UNGROUPED_FILTER).map((s) => s.id)).toEqual(["2", "4"]);
    expect(filterSubsByGroup(subs, "科技").map((s) => s.id)).toEqual(["1"]);
    expect(countUngrouped(subs)).toBe(2);
  });

  it("renders chips when groups exist, without an ungrouped entry", () => {
    const html = groupFilterChipsHtml(subs, "科技", (s) => s);
    expect(html).toContain("data-group-filter=\"\"");
    expect(html).not.toContain(`data-group-filter="${UNGROUPED_FILTER}"`);
    expect(html).not.toContain("未分组");
    expect(html).toContain('data-group-filter="科技"');
    expect(html).toContain('aria-pressed="true"');
  });

  it("hides the whole chip row when no named group exists", () => {
    const html = groupFilterChipsHtml(
      [{ id: "1", group: null }, { id: "2", group: "  " }],
      "",
      (s) => s
    );
    expect(html).toBe("");
  });

  it("keeps all chips visible for one group without a manage button", () => {
    const html = groupFilterChipsHtml(
      [{ id: "1", group: "商业" }, { id: "2", group: null }],
      "商业",
      (s) => s
    );
    expect(html).not.toContain("<details");
    expect(html).toContain('data-group-filter="商业"');
    expect(html).toContain("sub-group-chip");
    expect(html).not.toContain("data-group-manage");
    expect(html).not.toContain("管理分组");
  });

  it("lists every group directly when there are many groups", () => {
    const html = groupFilterChipsHtml(
      [
        { id: "1", group: "甲" },
        { id: "2", group: "乙" },
        { id: "3", group: "丙" },
        { id: "4", group: "丁" },
        { id: "5", group: null },
      ],
      "丙",
      (s) => s
    );
    expect(html).not.toContain("<details");
    expect(html).not.toContain("更多分组");
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('data-group-filter=""');
    expect(html).not.toContain(`data-group-filter="${UNGROUPED_FILTER}"`);
    expect(html).not.toContain("未分组");
    for (const g of ["甲", "乙", "丙", "丁"]) {
      expect(html).toContain(`data-group-filter="${g}"`);
    }
    // The decorative right-edge scroll hint is part of the row.
    expect(html).toContain("sub-group-chips__more");
    expect(html).toContain('aria-hidden="true"');
    expect(html).toMatch(/<svg[\s\S]*<path d="m9 18 6-6-6-6"/);
  });
});
