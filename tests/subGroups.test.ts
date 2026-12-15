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

  it("renders chips when groups exist", () => {
    const html = groupFilterChipsHtml(subs, "科技", (s) => s);
    expect(html).toContain("data-group-filter=\"\"");
    expect(html).toContain(`data-group-filter="${UNGROUPED_FILTER}"`);
    expect(html).toContain('data-group-filter="科技"');
    expect(html).toContain('aria-pressed="true"');
  });
});
