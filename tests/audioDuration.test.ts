import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  enrichEpisodeDurations,
  parseMp3DurationSeconds,
  probeAudioDurationSec,
} from "../src/audioDuration";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = readFileSync(join(here, "fixtures/agili-xing.mp3.bin"));

describe("parseMp3DurationSeconds", () => {
  it("reads Xing frame count from Agili Hacker Podcast MP3 header", () => {
    const sec = parseMp3DurationSeconds(fixture);
    // 39162 frames * 576 / 24000 ≈ 939.9s
    expect(sec).toBe(940);
  });

  it("returns null for empty / non-mp3 buffers", () => {
    expect(parseMp3DurationSeconds(new Uint8Array())).toBeNull();
    expect(parseMp3DurationSeconds(new TextEncoder().encode("<html>nope</html>"))).toBeNull();
  });
});

describe("probeAudioDurationSec", () => {
  it("parses a Range response body via fetchImpl", async () => {
    const fetchImpl = async () =>
      new Response(fixture, {
        status: 206,
        headers: { "content-type": "audio/mpeg", "content-range": "bytes 0-131071/6158781" },
      });
    const sec = await probeAudioDurationSec("https://hacker-podcast-static.agi.li/ep.mp3", {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(sec).toBe(940);
  });
});

describe("enrichEpisodeDurations", () => {
  it("fills only missing durations and keeps RSS values", async () => {
    const fetchImpl = async () =>
      new Response(fixture, { status: 206, headers: { "content-type": "audio/mpeg" } });
    const out = await enrichEpisodeDurations(
      [
        { title: "has", durationSec: 120, enclosureUrl: "https://cdn.example/a.mp3" },
        { title: "miss", durationSec: null, enclosureUrl: "https://cdn.example/b.mp3" },
      ],
      { fetchImpl: fetchImpl as unknown as typeof fetch, concurrency: 1 }
    );
    expect(out[0].durationSec).toBe(120);
    expect(out[1].durationSec).toBe(940);
  });
});
