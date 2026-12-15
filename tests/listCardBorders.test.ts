import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { HTTPRequest } from "@songloft/plugin-sdk";
import { handleHTTP } from "../src/router";
import { loadSettings, saveSettings } from "../src/store";
import {
  LIST_CARD_BORDERS_CLASS,
  applyListCardBordersSetting,
  normalizeListCardBorders,
} from "../ui/lib/displaySettings.js";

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

function req(method: string, path: string, body: Record<string, unknown> = {}): HTTPRequest {
  return {
    method,
    path,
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

describe("listCardBorders setting", () => {
  afterEach(() => {
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("defaults off and round-trips through the settings store", async () => {
    installStorage();
    expect((await loadSettings()).listCardBorders).toBe(false);

    await saveSettings({ listCardBorders: true });
    expect((await loadSettings()).listCardBorders).toBe(true);
    expect((await saveSettings({ maxEpisodes: 12 })).listCardBorders).toBe(true);

    await saveSettings({ listCardBorders: false });
    expect((await loadSettings()).listCardBorders).toBe(false);
  });

  it("keeps older settings default-off and migrates the short-lived listDividers name", async () => {
    installStorage({ settings: { removeFinishedFromQueue: false } });
    expect((await loadSettings()).listCardBorders).toBe(false);

    const bag = installStorage({ settings: { listDividers: true } });
    expect((await loadSettings()).listCardBorders).toBe(true);
    await saveSettings({ maxEpisodes: 12 });
    const saved = bag.settings as Record<string, unknown>;
    expect(saved.listCardBorders).toBe(true);
    expect(saved.listDividers).toBeUndefined();
  });

  it("exposes the boolean through /api/settings and accepts the legacy write name", async () => {
    installStorage();
    const saved = parse(
      await handleHTTP(req("POST", "/api/settings", { listCardBorders: true }))
    );
    expect(saved.status).toBe(200);
    expect(saved.json.ok).toBe(true);
    expect(saved.json.listCardBorders).toBe(true);

    const loaded = parse(await handleHTTP(req("GET", "/api/settings")));
    expect(loaded.json.listCardBorders).toBe(true);

    const legacy = parse(
      await handleHTTP(req("POST", "/api/settings", { listDividers: false }))
    );
    expect(legacy.json.listCardBorders).toBe(false);

    const ignored = parse(
      await handleHTTP(req("POST", "/api/settings", { listCardBorders: "yes" }))
    );
    expect(ignored.json.listCardBorders).toBe(false);
  });

  it("toggles the document class only for an explicit true", () => {
    const classes = new Set<string>();
    const previous = (globalThis as unknown as { document?: unknown }).document;
    (globalThis as unknown as { document?: unknown }).document = {
      documentElement: {
        classList: {
          toggle(name: string, force?: boolean) {
            if (force) classes.add(name);
            else classes.delete(name);
          },
        },
      },
    };
    try {
      expect(normalizeListCardBorders(undefined)).toBe(false);
      expect(applyListCardBordersSetting(undefined)).toBe(false);
      expect(classes.has(LIST_CARD_BORDERS_CLASS)).toBe(false);

      expect(applyListCardBordersSetting(true)).toBe(true);
      expect(classes.has(LIST_CARD_BORDERS_CLASS)).toBe(true);

      expect(applyListCardBordersSetting("yes")).toBe(false);
      expect(classes.has(LIST_CARD_BORDERS_CLASS)).toBe(false);
    } finally {
      if (previous === undefined) {
        delete (globalThis as unknown as { document?: unknown }).document;
      } else {
        (globalThis as unknown as { document?: unknown }).document = previous;
      }
    }
  });

  it("wires the display switch and per-card border CSS without a list frame or dividers", () => {
    const html = fs.readFileSync(path.join(process.cwd(), "static/index.html"), "utf8");
    const settings = fs.readFileSync(path.join(process.cwd(), "ui/views/settings.js"), "utf8");
    const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");

    expect(html).toContain("<h2>显示</h2>");
    expect(html).toContain('id="listCardBorders"');
    expect(html).toContain("卡片边框");
    expect(html).not.toContain('id="listDividers"');
    expect(settings).toContain("applyListCardBordersSetting");
    expect(settings).toContain("saveSettings({ listCardBorders: next })");

    const cardRule =
      /html\.list-card-borders \.ep-row,[\s\S]*?\{([^}]*)\}/.exec(css)?.[1] || "";
    expect(cardRule).toMatch(
      /border:\s*1px solid color-mix\(in srgb, var\(--border\) 55%, transparent\)/
    );
    expect(css).not.toContain("html.list-dividers");
    expect(css).not.toContain(".ep-list:has(.ep-row)");
    expect(css).not.toContain(".ep-row + .ep-row::before");
  });
});

