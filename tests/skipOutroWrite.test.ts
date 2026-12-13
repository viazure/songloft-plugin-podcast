import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { skipOutroProgressBody } from "../ui/lib/actions.js";

describe("skipOutroProgressBody", () => {
  it("marks completed without seek:true (seek path would clear completed)", () => {
    const body = skipOutroProgressBody({
      feedUrl: "https://feed.example.com/show",
      guid: "ep-1",
      durationSec: 1000,
      songId: 42,
    });
    expect(body.completed).toBe(true);
    expect(body.positionSec).toBe(1000);
    expect(body.durationSec).toBe(1000);
    expect(body.lastSongId).toBe(42);
    expect(body).not.toHaveProperty("seek");
  });
});

describe("outro-skip wiring in actions.js", () => {
  const actions = fs.readFileSync(path.join(process.cwd(), "ui/lib/actions.js"), "utf8");

  it("calls maybeFireSkipOutro from both state-change and the flush timer", () => {
    expect(actions).toMatch(/void maybeFireSkipOutro\(\)/);
    expect(actions).toMatch(/skipOutroProgressBody/);
    expect(actions).toMatch(/shouldSkipOutro/);
    expect(actions).toMatch(/outroSeekSec/);
    // Must not route outro completion through the seek:true flush path.
    expect(actions).toMatch(/Explicit completed:true — do not pass seek:true/);
  });
});
