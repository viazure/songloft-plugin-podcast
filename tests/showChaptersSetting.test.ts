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

describe("showChapters setting", () => {
  afterEach(() => {
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("defaults on for older installs and round-trips through the store", async () => {
    installStorage();
    expect((await loadSettings()).showChapters).toBe(true);
    installStorage({ settings: {} });
    expect((await loadSettings()).showChapters).toBe(true);

    await saveSettings({ showChapters: false });
    expect((await loadSettings()).showChapters).toBe(false);
    expect((await saveSettings({ maxEpisodes: 12 })).showChapters).toBe(false);
  });

  it("exposes the boolean through /api/settings", async () => {
    installStorage();
    const saved = parse(await handleHTTP(req("POST", "/api/settings", { showChapters: false })));
    expect(saved.status).toBe(200);
    expect(saved.json.ok).toBe(true);
    expect(saved.json.showChapters).toBe(false);

    const loaded = parse(await handleHTTP(req("GET", "/api/settings")));
    expect(loaded.json.showChapters).toBe(false);
  });

  it("wires a chapters-only display switch and reads it before rendering", () => {
    const html = fs.readFileSync(path.join(process.cwd(), "static/index.html"), "utf8");
    const settings = fs.readFileSync(path.join(process.cwd(), "ui/views/settings.js"), "utf8");
    const shownote = fs.readFileSync(path.join(process.cwd(), "ui/views/show-note.js"), "utf8");
    const start = html.indexOf('for="showChapters"');
    const block = start >= 0 ? html.slice(start, start + 520) : "";

    expect(block).toContain('id="showChapters"');
    expect(block).toContain("显示章节列表");
    expect(block).not.toContain("时间轴");
    expect(block).not.toContain("跳转");
    expect(settings).toContain("saveSettings({ showChapters: next })");
    expect(shownote).toMatch(/showChapters\s*===\s*false/);
  });
});
