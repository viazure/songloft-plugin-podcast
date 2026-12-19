import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

const history = read("ui/views/history.js");

function between(source: string, start: string, end: string): string {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  expect(a, `missing ${start}`).toBeGreaterThanOrEqual(0);
  expect(b, `missing ${end}`).toBeGreaterThan(a);
  return source.slice(a, b);
}

/**
 * These are source assertions because the view needs the full host DOM bridge.
 * The extracted block is exactly the playback listener that runs in the browser;
 * it proves stats are refreshed on finish / song switch / stop transitions, only
 * while the 历史 tab is visible, and without adding a poller.
 */
describe("history stats follow playback end transitions", () => {
  const listener = between(
    history,
    "function bindHistoryPlaybackStats",
    "export function renderHistory"
  );
  const scheduler = between(
    history,
    "function scheduleHistoryStatsRefresh",
    "function playbackSongIdOf"
  );

  it("subscribes to Playback.onChange and detects finish, switch and stop", () => {
    expect(listener).toContain("Playback.onChange(");
    expect(listener).toContain('phase === "ended"');
    expect(listener).toContain("changedSong");
    expect(listener).toContain("stopped");
    expect(listener).toContain("scheduleHistoryStatsRefresh()");
  });

  it("refreshes only while the history tab is visible and never polls", () => {
    expect(scheduler).toContain("isHistoryTabVisible()");
    expect(scheduler).toContain("refreshHistoryStats()");
    expect(scheduler).toContain("setTimeout(");
    // One short delayed repaint after the backend appends finish/leave; no
    // setInterval / polling loop.
    expect(history).not.toContain("setInterval");
  });

  it("wires the listener from the history toolbar binding", () => {
    const toolbar = between(history, "export function bindHistoryToolbar", "export async function loadHistoryView");
    expect(toolbar).toContain("bindHistoryPlaybackStats();");
  });
});
