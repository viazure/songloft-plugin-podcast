import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

describe("settings grouping and switch focus styling", () => {
  const html = fs.readFileSync(path.join(process.cwd(), "static/index.html"), "utf8");
  const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");
  const settings = fs.readFileSync(path.join(process.cwd(), "ui/views/settings.js"), "utf8");
  const subs = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");

  it("keeps subscription layout only in the subscription toolbar", () => {
    expect(html).toContain("<h2>显示</h2>");
    expect(html).not.toContain('id="subsLayoutLarge"');
    expect(html).not.toContain("订阅大图布局");
    const display = html.slice(html.indexOf('id="settingsDisplay"'), html.indexOf("智能音箱"));
    expect(display).toContain('id="listCardBorders"');
    expect(display).toContain('id="showChapters"');
    expect(display).not.toContain("subsLayout");
    expect(settings).not.toContain("subsLayoutLarge");
    expect(settings).not.toContain("saveSettings({ subsLayout");
    expect(settings).toContain("applySubsLayoutSetting(r.subsLayout)");
    expect(subs).toContain("api.saveSettings({ subsLayout: next })");
    expect(subs).toMatch(/patch\(\{ settings: \{ \.\.\.\(getData\(\)\.settings \|\| \{\}\), subsLayout \} \}\)/);
  });

  it("keeps list behavior separate from appearance", () => {
    expect(html).toContain("<h2>「播客」列表行为</h2>");
    expect(html).toContain('for="removeFinishedFromQueue"');
  });

  it("softens the switch focus ring instead of removing keyboard focus", () => {
    const rule = /^\.switch:focus-visible\s*\{([^}]*)\}/m.exec(css)?.[1] || "";
    expect(rule).toMatch(
      /outline:\s*2px solid color-mix\(in srgb, var\(--brand\) 50%, transparent\)/
    );
    expect(rule).toMatch(/outline-offset:\s*2px/);
    expect(rule).not.toMatch(/outline:\s*none/);
  });
});
