/**
 * Probe podcast audio duration from the file itself (no ffmpeg).
 *
 * Many feeds (e.g. Agili 的 Hacker Podcast) omit itunes:duration. For MP3 we
 * Range-fetch the header and read Xing/Info frame counts — same signal players
 * use — so list badges can show a real length before the host ever plays it.
 */

import { fetchWithDeadline, isTimeoutError } from "./httpDeadline";
import { PODCAST_UA } from "./musicUrl";

export const AUDIO_DURATION_PROBE_TIMEOUT_MS = 8000;
/** Bytes requested for Xing/Info; covers large ID3 tags. */
export const AUDIO_DURATION_PROBE_BYTES = 256 * 1024;

const BITRATE_MPEG1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATE_MPEG2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SR_MPEG1 = [44100, 48000, 32000];
const SR_MPEG2 = [22050, 24000, 16000];
const SR_MPEG25 = [11025, 12000, 8000];

function samplesPerFrame(mpegVersion: number, layer: number): number | null {
  // layer: 1=III, 2=II, 3=I (MPEG header encoding)
  if (layer !== 1) return null; // only Layer III for now
  if (mpegVersion === 3) return 1152; // MPEG1
  if (mpegVersion === 2 || mpegVersion === 0) return 576; // MPEG2 / 2.5
  return null;
}

function sampleRateOf(mpegVersion: number, srIndex: number): number | null {
  if (srIndex > 2) return null;
  if (mpegVersion === 3) return SR_MPEG1[srIndex];
  if (mpegVersion === 2) return SR_MPEG2[srIndex];
  if (mpegVersion === 0) return SR_MPEG25[srIndex];
  return null;
}

function bitrateKbps(mpegVersion: number, layer: number, brIndex: number): number | null {
  if (brIndex <= 0 || brIndex >= 15) return null;
  if (layer !== 1) return null;
  if (mpegVersion === 3) return BITRATE_MPEG1_L3[brIndex];
  if (mpegVersion === 2 || mpegVersion === 0) return BITRATE_MPEG2_L3[brIndex];
  return null;
}

function skipId3(buf: Uint8Array): number {
  if (buf.length < 10) return 0;
  if (buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) return 0; // "ID3"
  const size =
    ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
  return Math.min(buf.length, 10 + size);
}

function findMpegFrame(buf: Uint8Array, from: number): number {
  for (let i = Math.max(0, from); i + 4 <= buf.length; i++) {
    if (buf[i] !== 0xff) continue;
    if ((buf[i + 1] & 0xe0) !== 0xe0) continue;
    const b1 = buf[i + 1];
    const version = (b1 >> 3) & 0x3;
    const layer = (b1 >> 1) & 0x3;
    if (version === 1 || layer === 0) continue; // reserved
    const b2 = buf[i + 2];
    const brIndex = (b2 >> 4) & 0xf;
    const srIndex = (b2 >> 2) & 0x3;
    if (brIndex === 0xf || srIndex === 0x3) continue;
    return i;
  }
  return -1;
}

function readU32(buf: Uint8Array, at: number): number | null {
  if (at + 4 > buf.length) return null;
  return ((buf[at] << 24) | (buf[at + 1] << 16) | (buf[at + 2] << 8) | buf[at + 3]) >>> 0;
}

function findTag(buf: Uint8Array, start: number, end: number, tag: string): number {
  const t0 = tag.charCodeAt(0);
  const t1 = tag.charCodeAt(1);
  const t2 = tag.charCodeAt(2);
  const t3 = tag.charCodeAt(3);
  const last = Math.min(buf.length, end) - 4;
  for (let i = start; i <= last; i++) {
    if (buf[i] === t0 && buf[i + 1] === t1 && buf[i + 2] === t2 && buf[i + 3] === t3) return i;
  }
  return -1;
}

/**
 * Parse duration (seconds) from an MP3 buffer that includes the first frame +
 * Xing/Info (or enough frames to refuse). Returns null when unknown.
 */
export function parseMp3DurationSeconds(buf: Uint8Array | ArrayBuffer): number | null {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (!bytes.length) return null;
  const afterId3 = skipId3(bytes);
  const frameAt = findMpegFrame(bytes, afterId3);
  if (frameAt < 0 || frameAt + 4 > bytes.length) return null;

  const b1 = bytes[frameAt + 1];
  const b2 = bytes[frameAt + 2];
  const mpegVersion = (b1 >> 3) & 0x3;
  const layer = (b1 >> 1) & 0x3;
  const brIndex = (b2 >> 4) & 0xf;
  const srIndex = (b2 >> 2) & 0x3;
  const sr = sampleRateOf(mpegVersion, srIndex);
  const spf = samplesPerFrame(mpegVersion, layer);
  if (!sr || !spf) return null;

  // Xing/Info usually sits early in the first frame side-info region.
  const searchEnd = Math.min(bytes.length, frameAt + 512);
  let tagAt = findTag(bytes, frameAt, searchEnd, "Xing");
  if (tagAt < 0) tagAt = findTag(bytes, frameAt, searchEnd, "Info");
  if (tagAt >= 0) {
    const flags = readU32(bytes, tagAt + 4);
    if (flags == null) return null;
    let pos = tagAt + 8;
    let frames: number | null = null;
    let fileBytes: number | null = null;
    if (flags & 0x1) {
      frames = readU32(bytes, pos);
      pos += 4;
    }
    if (flags & 0x2) {
      fileBytes = readU32(bytes, pos);
      pos += 4;
    }
    if (frames != null && frames > 0) {
      const sec = Math.round((frames * spf) / sr);
      return sec > 0 ? sec : null;
    }
    if (fileBytes != null && fileBytes > 0) {
      const kbps = bitrateKbps(mpegVersion, layer, brIndex);
      if (kbps) {
        const sec = Math.round((fileBytes * 8) / (kbps * 1000));
        return sec > 0 ? sec : null;
      }
    }
  }

  // VBRI (Fraunhofer) — rarer, but cheap to check.
  const vbriAt = findTag(bytes, frameAt, searchEnd, "VBRI");
  if (vbriAt >= 0) {
    const frames = readU32(bytes, vbriAt + 14);
    if (frames != null && frames > 0) {
      const sec = Math.round((frames * spf) / sr);
      return sec > 0 ? sec : null;
    }
  }

  return null;
}

export type ProbeAudioDurationOptions = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  bytes?: number;
  delay?: (ms: number) => Promise<void>;
  /** Optional User-Agent / Referer for picky CDNs. */
  headers?: Record<string, string>;
};

/**
 * Range-fetch the start of an enclosure and parse MP3 duration.
 * Non-MP3 / missing Xing → null (caller keeps empty badge).
 */
export async function probeAudioDurationSec(
  url: string,
  options: ProbeAudioDurationOptions = {}
): Promise<number | null> {
  const trimmed = String(url || "").trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : AUDIO_DURATION_PROBE_TIMEOUT_MS;
  const bytes =
    typeof options.bytes === "number" && options.bytes > 0
      ? options.bytes
      : AUDIO_DURATION_PROBE_BYTES;

  const headers: Record<string, string> = {
    "User-Agent": PODCAST_UA,
    Accept: "*/*",
    Range: `bytes=0-${bytes - 1}`,
    ...(options.headers || {}),
  };
  try {
    const u = new URL(trimmed);
    if (!headers.Referer) headers.Referer = `${u.protocol}//${u.host}/`;
  } catch {
    /* ignore */
  }

  try {
    const res = await fetchWithDeadline(
      trimmed,
      { method: "GET", headers },
      { timeoutMs, fetchImpl: options.fetchImpl || fetch, delay: options.delay }
    );
    if (!(res.ok || res.status === 206)) return null;
    const ctype = String(res.headers.get("content-type") || "").toLowerCase();
    // Some CDNs omit type; still try parse. Skip obvious non-audio.
    if (ctype && /^(text\/|application\/json|application\/xml|image\/)/.test(ctype)) return null;
    const ab = await res.arrayBuffer();
    return parseMp3DurationSeconds(ab);
  } catch (e) {
    if (isTimeoutError(e)) return null;
    return null;
  }
}

export type DurationEnrichItem = {
  durationSec?: number | null;
  enclosureUrl?: string | null;
};

/**
 * Fill missing durationSec from audio probes. Preserves order; failed probes stay null.
 */
export async function enrichEpisodeDurations<T extends DurationEnrichItem>(
  episodes: T[],
  options: ProbeAudioDurationOptions & {
    limit?: number;
    concurrency?: number;
  } = {}
): Promise<T[]> {
  const list = Array.isArray(episodes) ? episodes : [];
  if (!list.length) return list;
  const limit =
    typeof options.limit === "number" && options.limit >= 0 ? Math.floor(options.limit) : list.length;
  const concurrency = Math.max(
    1,
    Math.min(4, typeof options.concurrency === "number" ? Math.floor(options.concurrency) : 2)
  );

  const targets: number[] = [];
  for (let i = 0; i < list.length && targets.length < limit; i++) {
    const ep = list[i];
    const dur = ep && typeof ep.durationSec === "number" ? ep.durationSec : null;
    const url = ep && typeof ep.enclosureUrl === "string" ? ep.enclosureUrl.trim() : "";
    if (!(dur != null && dur > 0) && url) targets.push(i);
  }
  if (!targets.length) return list;

  const out = list.slice();
  let cursor = 0;
  async function worker() {
    while (cursor < targets.length) {
      const idx = targets[cursor++];
      const ep = out[idx];
      const url = String(ep.enclosureUrl || "").trim();
      const sec = await probeAudioDurationSec(url, options);
      if (sec != null && sec > 0) {
        out[idx] = { ...ep, durationSec: sec };
      }
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, targets.length) }, () => worker());
  await Promise.all(workers);
  return out;
}
