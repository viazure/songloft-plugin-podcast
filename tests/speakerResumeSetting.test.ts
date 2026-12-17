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

describe("speakerResumeFromProgress setting", () => {
  afterEach(() => {
    delete (globalThis as unknown as { songloft?: unknown }).songloft;
  });

  it("defaults on, keeps older installs on, and only an explicit false disables it", async () => {
    installStorage();
    expect((await loadSettings()).speakerResumeFromProgress).toBe(true);

    installStorage({ settings: { removeFinishedFromQueue: false } });
    expect((await loadSettings()).speakerResumeFromProgress).toBe(true);

    await saveSettings({ speakerResumeFromProgress: false });
    expect((await loadSettings()).speakerResumeFromProgress).toBe(false);

    await saveSettings({ speakerResumeFromProgress: true });
    expect((await loadSettings()).speakerResumeFromProgress).toBe(true);
  });

  it("saves only booleans: non-boolean writes leave the current value alone", async () => {
    installStorage();
    await saveSettings({ speakerResumeFromProgress: false });
    const saved = await saveSettings({
      speakerResumeFromProgress: "yes" as unknown as boolean,
    });
    expect(saved.speakerResumeFromProgress).toBe(false);
  });

  it("exposes the field through GET and accepts it through POST /api/settings", async () => {
    installStorage();
    const initial = parse(await handleHTTP(req("GET", "/api/settings")));
    expect(initial.json.speakerResumeFromProgress).toBe(true);

    const off = parse(
      await handleHTTP(req("POST", "/api/settings", { speakerResumeFromProgress: false }))
    );
    expect(off.status).toBe(200);
    expect(off.json.speakerResumeFromProgress).toBe(false);

    const on = parse(
      await handleHTTP(req("POST", "/api/settings", { speakerResumeFromProgress: true }))
    );
    expect(on.json.speakerResumeFromProgress).toBe(true);
  });

  it("documents the switch and the per-entry start rules in the settings page", () => {
    const html = fs.readFileSync(path.join(process.cwd(), "static/index.html"), "utf8");
    expect(html).toContain('id="speakerResumeFromProgress"');
    expect(html).toContain("投放到音箱时从已保存进度接力");
    expect(html).toContain("投放成功后，尝试跳到这一集已保存的进度。");
    expect(html).toContain("关闭后，投放到音箱从这一集开头播放。");
    expect(html).toContain("单集投放从你点的那一集开始");
    expect(html).toContain("有正在播的播客单集时从这一集开始，否则从列表第一集开始");
  });
});
