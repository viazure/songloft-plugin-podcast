import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

describe("subscription group management UI wiring", () => {
  const html = fs.readFileSync(path.join(process.cwd(), "static/index.html"), "utf8");
  const subsSrc = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
  const groupsSrc = fs.readFileSync(path.join(process.cwd(), "ui/lib/subGroups.js"), "utf8");
  const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");
  const managerStart = subsSrc.indexOf("async function openManageGroupsSheet");
  const managerEnd = subsSrc.indexOf("async function openMoveSelectedToGroupModal", managerStart);
  const manager =
    managerStart >= 0 && managerEnd > managerStart ? subsSrc.slice(managerStart, managerEnd) : "";

  it("moves the icon-only manage button into the 所有订阅 bar in the plain icon style", () => {
    expect(groupsSrc).not.toContain("data-group-manage");
    expect(groupsSrc).not.toContain("manageIconHtml");
    expect(subsSrc).not.toContain("data-group-manage");
    const barStart = html.indexOf('id="subsAllBar"');
    const barEnd = html.indexOf('id="subsGroupChips"');
    const bar = html.slice(barStart, barEnd);
    expect(bar).toContain('id="btnSubsManageGroups"');
    expect(bar).toContain('data-icon="folder"');
    expect(bar).toContain('class="icon-btn icon-btn--plain"');
    expect(bar).toContain('data-size="16"');
    expect(bar.indexOf('id="btnSubsManageGroups"')).toBeLessThan(bar.indexOf('id="btnSubsSort"'));
    expect(subsSrc).toContain('$("btnSubsManageGroups")');
    expect(subsSrc).toContain("openManageGroupsSheet");
    expect(html).toContain('id="btnSubsMoveGroup"');
    expect(html).toContain(">移到分组</button>");
  });

  it("only shows the folder when named groups exist, bound once", () => {
    const paint = subsSrc.slice(
      subsSrc.indexOf("function paintAllSubsTitle"),
      subsSrc.indexOf("function paintStarStrip")
    );
    expect(paint).toContain('$("btnSubsManageGroups")');
    expect(paint).toContain("collectGroupNames(all).length === 0");
    // The static button gets exactly one listener in bindSubsToolbar.
    const bind = subsSrc.slice(subsSrc.indexOf("export function bindSubsToolbar"));
    expect(bind).toContain('$("btnSubsManageGroups")');
    expect(bind.match(/btnSubsManageGroups/g)?.length).toBe(1);
    expect(subsSrc).not.toContain("AbortController");
  });

  it("never offers an ungrouped chip and resets a stale ungrouped filter to 全部", () => {
    expect(groupsSrc).not.toContain('chip(UNGROUPED_FILTER, "未分组")');
    const paint = subsSrc.slice(
      subsSrc.indexOf("function paintSubsGroupChips"),
      subsSrc.indexOf("async function openSetGroupModal")
    );
    expect(paint).toMatch(
      /if \(subGroupFilter === UNGROUPED_FILTER\) \{\s*subGroupFilter = "";\s*\}/
    );
  });

  it("keeps the 所有订阅 bar slim with scoped button heights", () => {
    const rule = css.match(
      /\.subs-all-bar__actions > \.icon-btn,\s*\.subs-all-bar__actions \.more-wrap > \.icon-btn\s*\{([^}]*)\}/
    )?.[1] || "";
    expect(rule).toContain("height: 24px");
    // Global icon buttons and the queue/list action size stay untouched.
    expect(css).toMatch(/\.icon-btn \{[^}]*width: var\(--action-size\);\s*height: var\(--action-size\);/);
    expect(css).toMatch(/--action-size:\s*32px;/);
  });

  it("styles group filters as compact 24px rounded badges, leaving generic chips alone", () => {
    const badgeRule =
      css.match(
        /\.sub-group-chips > \.sub-group-chip,\s*\.chip-btn\.sub-group-overflow__toggle\s*\{([^}]*)\}/
      )?.[1] || "";
    expect(badgeRule).toContain("height: 24px");
    expect(badgeRule).toContain("padding: 0 8px");
    expect(badgeRule).toContain("border: 0");
    expect(badgeRule).toContain("border-radius: var(--radius-sm)");
    expect(badgeRule).toContain("background: var(--surface-2)");
    expect(badgeRule).toContain("color: var(--muted-soft)");
    expect(badgeRule).toContain("font-size: 0.72rem");
    expect(badgeRule).toContain("font-weight: 400");
    const selected = css.match(
      /\.sub-group-chips > \.sub-group-chip\.is-on\s*\{([^}]*)\}/
    )?.[1] || "";
    expect(selected).toContain("background: color-mix");
    expect(selected).toMatch(/color:\s*#2f80ed/);
    // Dark theme gets a brighter blue ink for the selected badge.
    expect(css).toMatch(
      /html\[data-theme="dark"\] \.sub-group-chips > \.sub-group-chip\.is-on[\s\S]{0,200}color:\s*#8ab8ff/
    );
    // Expanded menu items keep their 32px tap target.
    expect(css).toMatch(
      /\.sub-group-overflow__menu \.chip-btn\s*\{[^}]*height:\s*32px/s
    );
    // Generic chip-btn stays 34px — dialog/forms/skip editor must not shrink.
    const generic = css.match(/(?:^|\n)\.chip-btn\s*\{([^}]*)\}/)?.[1] || "";
    expect(generic).toContain("height: 34px");
    // The old chip-row manage button rule is gone (manager sheet rules remain).
    expect(css).not.toMatch(/\.sub-group-manage\s*\{/);
  });

  it("opens a bottom sheet with rename/delete rows and no create action", () => {
    expect(manager).toContain('title: "管理分组"');
    expect(manager).toContain('size: "wide"');
    expect(manager).toContain("个频道");
    expect(manager).toContain("重命名");
    expect(manager).toContain("删除");
    expect(manager).toContain("data-group-rename");
    expect(manager).toContain("data-group-delete");
    expect(manager).not.toContain("新建");
    expect(subsSrc).toContain("订阅不会被取消");
  });

  it("uses the batch move API for rename, delete and multi-select move", () => {
    expect(subsSrc).toContain("api.moveSubscriptionsToGroup(ids, name)");
    expect(subsSrc).toContain("api.moveSubscriptionsToGroup(ids, null)");
    expect(subsSrc).toContain("api.moveSubscriptionsToGroup(ids, name || null)");
    expect(subsSrc).toContain("openMoveSelectedToGroupModal");
  });
});
