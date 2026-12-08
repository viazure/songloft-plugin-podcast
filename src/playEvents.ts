/**
 * Background playback accounting via songloft.events.onPlayEvent (P1).
 *
 * PlayEvent carries only play | finish | skip + song id — no continuous
 * position stream. Mid-track position still comes from the plugin page
 * (Host.onStateChange → /api/progress). With the `events` permission we can
 * still record history / mark completed when the user plays from the host
 * queue or bottom bar without the plugin UI open.
 *
 * Without `events`, only in-page play/queue paths write history (see settings).
 *
 * Finish → ledger write uses `FINISH_LEDGER_WRITE` (default on) plus a
 * source blacklist (`landing_failed` / empty). Mid-track seconds still rely
 * on foreground flush / return-to-foreground getState.
 */

import type { PlayEvent } from "@songloft/plugin-sdk";
import { resolveEpisodeIdentity } from "./episodeIdentity";
import { usableCoverUrl } from "./coverUrl";
import { removeFromPodcastQueue } from "./podcastQueue";
import { resumeSeekSec } from "./progressMath";
import {
  getProgress,
  isNearEnd,
  recordHistory,
  rememberSongMapping,
  resolveDurationSec,
  touchHistoryProgress,
  upsertProgress,
} from "./store";

const DEDUPE_MS = 2500;
const RESUME_RETRY = 5;
const RESUME_GAP_MS = 400;

/**
 * Finish → ledger write for trusted sources (incl. miot speaker Timer ends).
 * Keep the override hook for tests/probes; default on so speaker natural-end
 * marks completed again (HEAD behavior for non-blacklist finishes).
 */
export const FINISH_LEDGER_WRITE = true;

let finishLedgerWriteOverride: boolean | null = null;

export function isFinishLedgerWriteEnabled(): boolean {
  return finishLedgerWriteOverride == null
    ? FINISH_LEDGER_WRITE
    : finishLedgerWriteOverride;
}

/** Test helper / probe flip without rebuild. */
export function __setFinishLedgerWriteForTests(on: boolean | null): void {
  finishLedgerWriteOverride = on;
}

type HostPlayer = {
  seek?: (seconds: number) => unknown | Promise<unknown>;
  getState?: () =>
    | Promise<{ current_time?: number; current_song?: { id?: number } | null }>
    | { current_time?: number; current_song?: { id?: number } | null };
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hostPlayer(): HostPlayer | null {
  const p = (songloft as { player?: HostPlayer }).player;
  return p && typeof p.seek === "function" ? p : null;
}

/**
 * After host auto-advance / bar play, seek saved mid-progress.
 * Retries because seek often no-ops until the new track has actually loaded.
 */
async function resumePlaybackPosition(songId: number): Promise<void> {
  const player = hostPlayer();
  if (!player || typeof player.seek !== "function") return;

  const id = await resolveEpisodeIdentity(songId, { remember: true });
  if (!id) return;
  const prog = await getProgress(id.feedUrl, id.guid);
  const target = resumeSeekSec(prog, id.durationSec ?? prog?.durationSec ?? null);
  if (target == null) return;

  for (let i = 0; i < RESUME_RETRY; i++) {
    await sleep(i === 0 ? 500 : RESUME_GAP_MS);
    try {
      await player.seek(target);
      if (typeof player.getState !== "function") return;
      const st = await player.getState();
      const curId = st && st.current_song && st.current_song.id;
      if (curId != null && Number(curId) !== Number(songId)) return;
      const t = st && typeof st.current_time === "number" ? st.current_time : 0;
      if (t >= target - 3) {
        songloft.log.info(`[podcast] resumed songId=${songId} @ ${Math.round(target)}s`);
        return;
      }
    } catch (e) {
      songloft.log.warn(`[podcast] resume seek songId=${songId}: ${String(e ?? "")}`);
    }
  }
}

type DedupeKey = string;
const recent = new Map<DedupeKey, number>();

let lastSongId: number | null = null;
let subscribed = false;

function dedupe(key: DedupeKey, now: number): boolean {
  // Missing key must not fall back to 0 — host/test timestamps near epoch
  // (e.g. 1000) would otherwise be treated as duplicates of a fake "t=0".
  const prev = recent.get(key);
  if (prev !== undefined && now - prev < DEDUPE_MS) return true;
  recent.set(key, now);
  if (recent.size > 80) {
    for (const [k, at] of recent) {
      if (now - at > DEDUPE_MS * 4) recent.delete(k);
    }
  }
  return false;
}

/**
 * Trusted finishes may auto-complete (completed + full duration + drop from「播客」).
 * Allow miot (speaker natural end) and official-client sources.
 * Reject empty source and landing_failed / other pseudo-finish labels — never
 * blanket-reject source=miot.
 */
export function isTrustedFinishSource(source: unknown): boolean {
  if (typeof source !== "string") return false;
  const s = source.trim().toLowerCase();
  if (!s) return false;
  if (s.includes("landing_failed")) return false;
  return true;
}

/** When the host advances to the next track, complete+drop the previous if near end. */
async function completePreviousIfNearEnd(prevSongId: number): Promise<void> {
  const prev = await resolveEpisodeIdentity(prevSongId, { remember: true });
  if (!prev) return;
  const prog = await getProgress(prev.feedUrl, prev.guid);
  const pos = prog ? prog.positionSec : 0;
  // Prefer episode/song duration — progress.durationSec may be poisoned by the next track.
  // If position already passed a too-short episode duration, keep the longer value.
  const dur = resolveDurationSec(prog?.durationSec, prev.durationSec, pos);
  // Position must actually be near the end — sticky completed alone is not enough.
  if (!isNearEnd(pos, dur)) return;

  await upsertProgress({
    feedUrl: prev.feedUrl,
    guid: prev.guid,
    completed: true,
    positionSec: dur && dur > 0 ? dur : pos,
    durationSec: dur ?? undefined,
    lastSongId: prevSongId,
    lastPlayedAt: Date.now(),
  }).catch(() => {});

  try {
    await removeFromPodcastQueue(songloft.playlists, [prevSongId]);
  } catch (e) {
    songloft.log.warn(
      `[podcast] advance auto-remove songId=${prevSongId} failed: ${String(e ?? "")}`
    );
  }
}

async function applyPlay(songId: number, at: number): Promise<void> {
  const prevId = lastSongId;
  const id = await resolveEpisodeIdentity(songId, { remember: true });
  if (!id) {
    songloft.log.info(`[podcast] play event songId=${songId}: no feedUrl+guid — skip write`);
    return;
  }

  await rememberSongMapping(songId, id.feedUrl, id.guid).catch(() => {});

  // Track change: previous song already has a history row from its play event;
  // ensure the new song is recorded (deduped by feedUrl+guid inside recordHistory).
  // Do not invent mid-track position from play events (none in the payload).
  await recordHistory({
    feedUrl: id.feedUrl,
    guid: id.guid,
    title: id.title,
    showTitle: id.showTitle,
    coverUrl: usableCoverUrl(id.coverUrl),
    durationSec: id.durationSec ?? null,
    songId,
    subscriptionId: id.subscriptionId,
    dedupKey: id.dedupKey,
    playedAt: at,
  });

  await upsertProgress({
    feedUrl: id.feedUrl,
    guid: id.guid,
    lastSongId: songId,
    lastPlayedAt: at,
    durationSec: id.durationSec ?? undefined,
  }).catch(() => {});

  if (prevId != null && prevId !== songId) {
    await completePreviousIfNearEnd(prevId).catch(() => {});
  }

  lastSongId = songId;

  // New track (or first play this session): restore bookmark. Same-song pause/play
  // keeps prevId === songId and must not jump back to an old bookmark.
  if (prevId == null || prevId !== songId) {
    void resumePlaybackPosition(songId).catch((e) => {
      songloft.log.warn(`[podcast] resumePlaybackPosition: ${String(e ?? "")}`);
    });
  }
}

async function applyFinish(songId: number, event: PlayEvent): Promise<void> {
  const source = typeof event.source === "string" ? event.source : "";
  const trusted = isTrustedFinishSource(source);
  const ledgerOn = isFinishLedgerWriteEnabled();
  songloft.log.info(
    `[podcast] finish probe songId=${songId} source=${source || "(empty)"} ` +
      `trusted=${trusted ? "yes" : "no"} ledger=${ledgerOn ? "write" : "log-only"}`
  );

  if (!trusted) return;
  if (!ledgerOn) return;

  const id = await resolveEpisodeIdentity(songId, { remember: true });
  if (!id) {
    songloft.log.info(`[podcast] finish event songId=${songId}: no feedUrl+guid — skip write`);
    return;
  }

  const durationSec = id.durationSec ?? null;
  // Idempotent: re-finish keeps completed + full duration.
  await upsertProgress({
    feedUrl: id.feedUrl,
    guid: id.guid,
    completed: true,
    positionSec: durationSec && durationSec > 0 ? durationSec : undefined,
    durationSec: durationSec ?? undefined,
    lastSongId: songId,
    lastPlayedAt: Date.now(),
  });

  await touchHistoryProgress(id.feedUrl, id.guid, {
    completed: true,
    positionSec: durationSec && durationSec > 0 ? durationSec : undefined,
    durationSec: durationSec ?? undefined,
  }).catch(() => {});

  // Keep a history row even if the user never opened the plugin page.
  await recordHistory({
    feedUrl: id.feedUrl,
    guid: id.guid,
    title: id.title,
    showTitle: id.showTitle,
    coverUrl: usableCoverUrl(id.coverUrl),
    durationSec,
    songId,
    subscriptionId: id.subscriptionId,
    dedupKey: id.dedupKey,
    completed: true,
    positionSec: durationSec && durationSec > 0 ? durationSec : undefined,
  }).catch(() => {});

  // Auto-drop from「播客」so users need not tap「移除已听完」after each episode.
  try {
    await removeFromPodcastQueue(songloft.playlists, [songId]);
  } catch (e) {
    songloft.log.warn(
      `[podcast] finish auto-remove songId=${songId} failed: ${String(e ?? "")}`
    );
  }
}

async function applySkip(songId: number): Promise<void> {
  // Skip = leaving this track early. Do not invent a position (events have none).
  // Do not mark completed from skip alone — near-end completion stays on
  // foreground / already-stored progress paths.
  const id = await resolveEpisodeIdentity(songId, { remember: true });
  if (!id) return;
  await recordHistory({
    feedUrl: id.feedUrl,
    guid: id.guid,
    title: id.title,
    showTitle: id.showTitle,
    coverUrl: usableCoverUrl(id.coverUrl),
    durationSec: id.durationSec ?? null,
    songId,
    subscriptionId: id.subscriptionId,
    dedupKey: id.dedupKey,
  }).catch(() => {});
  if (lastSongId === songId) lastSongId = null;
}

export async function handlePlayEvent(event: PlayEvent): Promise<void> {
  try {
    const songId = event?.song?.id;
    if (!Number.isFinite(songId) || (songId as number) <= 0) return;
    const type = event.type;
    // Refuse missing / unknown types (do not treat pseudo-finish as finish).
    if (type !== "play" && type !== "finish" && type !== "skip") return;
    const now = typeof event.timestamp === "number" ? event.timestamp : Date.now();
    const key = `${type}:${songId}`;
    if (dedupe(key, now)) return;

    if (type === "play") await applyPlay(songId as number, now);
    else if (type === "finish") await applyFinish(songId as number, event);
    else if (type === "skip") await applySkip(songId as number);
  } catch (e) {
    songloft.log.warn(`[podcast] play event handler failed: ${String(e ?? "")}`);
  }
}

/** Subscribe once from onInit. Safe to call repeatedly. */
export function subscribePlayEvents(): boolean {
  if (subscribed) return true;
  const events = (songloft as { events?: { onPlayEvent?: (h: (e: PlayEvent) => void | Promise<void>) => void } })
    .events;
  if (!events || typeof events.onPlayEvent !== "function") {
    songloft.log.info(
      "[podcast] songloft.events unavailable — history/progress only from plugin page (no events permission or host too old)"
    );
    return false;
  }
  events.onPlayEvent((ev) => {
    void handlePlayEvent(ev);
  });
  subscribed = true;
  songloft.log.info(
    `[podcast] subscribed to songloft.events.onPlayEvent; finishLedger=${
      isFinishLedgerWriteEnabled() ? "on" : "off(probe)"
    }`
  );
  return true;
}

export function unsubscribePlayEvents(): void {
  const events = (songloft as { events?: { offPlayEvent?: () => void } }).events;
  if (events && typeof events.offPlayEvent === "function") {
    try {
      events.offPlayEvent();
    } catch {
      /* ignore */
    }
  }
  subscribed = false;
  lastSongId = null;
}

export function isPlayEventsSubscribed(): boolean {
  return subscribed;
}

/** Test helper: clear dedupe / last-song state between cases. */
export function __resetPlayEventStateForTests(): void {
  recent.clear();
  lastSongId = null;
  subscribed = false;
  finishLedgerWriteOverride = null;
}
