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

  it("adds an icon-only manage button at the chip row end and a multi-select move action", () => {
    expect(subsSrc).toContain('manageIconHtml: icon("folder", 16)');
    expect(groupsSrc).toContain('data-group-manage title="管理分组" aria-label="管理分组"');
    expect(html).toContain('id="btnSubsMoveGroup"');
    expect(html).toContain(">移到分组</button>");
    expect(css).toMatch(/\.sub-group-manage\s*\{[^}]*width:\s*var\(--action-size\);[^}]*height:\s*var\(--action-size\);[^}]*border:\s*0;/s);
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
