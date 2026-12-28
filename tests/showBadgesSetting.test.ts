import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { HTTPRequest } from "@songloft/plugin-sdk";
import { handleHTTP } from "../src/router";
import { loadSettings, saveSettings } from "../src/store";

type Bag = Record<string, unknown>;

function installStorage(initial: Bag = {}) {
  const bag: Bag = { ...initial };
  (globalThis as unknown as { songloft: unknown }).songloft = {
    storage: {
      async get(key: string) {
        return bag[key];
      },
      async set(key: string, value: unknown) {
        bag[key] = value;
      },
    },
    log: { info() {}, warn() {}, error() {} },
  };
  return bag;
}

function req(method: string, pathName: string, body: Record<string, unknown> = {}): HTTPRequest {
  return {
    method,
    path: pathName,
    headers: {},
    body: body as unknown as HTTPRequest["body"],
    query: "",
  };
}

function parse(res: { body?: string | Uint8Array; statusCode?: number }) {
  const raw = res.body;
  const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
  return { status: res.statusCode, json: JSON.parse(text || "{}") };
}

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

describe("showBadges setting", () => {
  afterEach(() => {
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("defaults on for older installs and round-trips through the store", async () => {
    installStorage();
    expect((await loadSettings()).showBadges).toBe(true);
    installStorage({ settings: {} });
    expect((await loadSettings()).showBadges).toBe(true);

    await saveSettings({ showBadges: false });
    expect((await loadSettings()).showBadges).toBe(false);
    // Saving an unrelated setting keeps the hidden choice.
    expect((await saveSettings({ maxEpisodes: 12 })).showBadges).toBe(false);
    expect((await saveSettings({ showBadges: true })).showBadges).toBe(true);
  });

  it("exposes the boolean through /api/settings without touching other switches", async () => {
    installStorage();
    const initial = parse(await handleHTTP(req("GET", "/api/settings")));
    expect(initial.json.showBadges).toBe(true);

    const saved = parse(await handleHTTP(req("POST", "/api/settings", { showBadges: false })));
    expect(saved.status).toBe(200);
    expect(saved.json.ok).toBe(true);
    expect(saved.json.showBadges).toBe(false);
    expect(saved.json.showChapters).toBe(true);

    const loaded = parse(await handleHTTP(req("GET", "/api/settings")));
    expect(loaded.json.showBadges).toBe(false);

    const other = parse(await handleHTTP(req("POST", "/api/settings", { showChapters: false })));
    expect(other.json.showBadges).toBe(false);
  });

  it("adds a default-on switch in the display settings card", () => {
    const html = read("static/index.html");
    const display = html.slice(html.indexOf('id="settingsDisplay"'), html.indexOf("智能音箱"));
    const start = display.indexOf('for="showBadges"');
    expect(start).toBeGreaterThan(-1);
    const block = display.slice(start, start + 520);
    expect(block).toContain('id="showBadges" class="switch" type="checkbox" role="switch" aria-checked="true" checked');
    expect(block).toContain("显示徽章");
    expect(block).toContain("星标");
    expect(block).toContain("常听");

    const settings = read("ui/views/settings.js");
    expect(settings).toContain("saveSettings({ showBadges: next })");
    expect(settings).toContain("r.showBadges !== false");
    expect(settings).toContain("renderSubs()");
  });

  it("hides only the subscription star and 「常听」 marks when switched off", () => {
    const subs = read("ui/views/subs.js");
    expect(subs).toContain("settings.showBadges !== false");
    expect(subs).toMatch(/const starBadge = badgesOn && isStarred/);
    expect(subs).toMatch(/const frequentBadge = badgesOn && isFrequent/);
    expect(subs).toMatch(/const frequentLabel = badgesOn && isFrequent/);
    expect(subs).toMatch(/const starLabel = badgesOn && isStarred/);
    // Star actions and the starred rail are not gated by the badge switch.
    expect(subs).toContain('label: typeof s.starredAt === "number" && s.starredAt > 0 ? "取消星标" : "星标"');
    const strip = subs.slice(subs.indexOf("function paintStarStrip"), subs.indexOf("function showSubscriptionBadges"));
    expect(strip).not.toContain("showBadges");
    expect(strip).not.toContain("badgesOn");

    // Episode progress / 「已听完」 / 「正在播放」 and the speaker 「上次使用」 mark stay untouched.
    expect(read("ui/lib/rows.js")).not.toContain("showBadges");
    expect(read("ui/views/settings.js").includes("上次使用")).toBe(true);
    const settingsView = read("ui/views/settings.js");
    const lastUsed = settingsView.indexOf("上次使用");
    expect(settingsView.slice(Math.max(0, lastUsed - 200), lastUsed)).not.toContain("showBadges");
  });
});
