import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("static/songloft-ui.json", () => {
  it("opts into the host player bar (Songloft ≥ 2.26)", () => {
    const raw = readFileSync(
      resolve(process.cwd(), "static/songloft-ui.json"),
      "utf8",
    );
    const json = JSON.parse(raw);
    expect(json).toEqual({ ui: { playerBar: "host" } });
  });
});
