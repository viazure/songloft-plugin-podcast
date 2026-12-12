/**
 * Background playback accounting via songloft.events.onPlayEvent (P1).
 *
 * PlayEvent carries only play | finish | skip + song id — no continuous
 * position stream. Mid-track progress still prefers the plugin page when open
 * (Host.onStateChange → /api/progress). onPlayEvent (host ≥ 2.8.2) still
 * records history / marks completed / applies skip-intro + skip-outro when the
 * user plays from the host queue or bottom bar without the plugin UI open.
 * No `events` permission is required (plugin-toolchain#10).
 *
 * Skip-outro uses a light getState poll because events have no position ticks.
 */

import type { PlayEvent } from "@songloft/plugin-sdk";
import { resolveEpisodeIdentity } from "./episodeIdentity";
import { usableCoverUrl } from "./coverUrl";
import { removeFromPodcastQueue } from "./podcastQueue";
import {
  applyIntroSkip,
  outroSeekSec,
  shouldSkipOutro,
  trimSecondsFor,
} from "./playbackTrim";
import { resumeSeekSec } from "./progressMath";
import {
  findByUrl,
  getProgress,
  isNearEnd,
  loadSettings,
  loadSubscriptions,
  recordHistory,
  rememberSongMapping,
  resolveDurationSec,
  touchHistoryProgress,
  upsertProgress,
} from "./store";

const DEDUPE_MS = 2500;
const RESUME_RETRY = 5;
const RESUME_GAP_MS = 400;
const OUTRO_POLL_MS = 2000;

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

type HostPlayerState = {
  current_time?: number;
  currentTime?: number;
  current_song?: { id?: number; duration?: number; durationSec?: number } | null;
  currentSong?: { id?: number; duration?: number; durationSec?: number } | null;
  duration?: number;
};

type HostPlayer = {
  seek?: (seconds: number) => unknown | Promise<unknown>;
  getState?: () => Promise<HostPlayerState> | HostPlayerState;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hostPlayer(): HostPlayer | null {
  const p = (songloft as { player?: HostPlayer }).player;
  return p || null;
}

/** Resolve per-subscription skip intro/outro for an episode identity. */
export async function resolveSkipPairForFeed(
  feedUrl: string,
  subscriptionId?: string | null
): Promise<{ intro: number; outro: number }> {
  try {
    const list = await loadSubscriptions();
    if (subscriptionId) {
      const byId = list.find((s) => s && s.id === subscriptionId);
      if (byId) {
        return {
          intro: trimSecondsFor(byId.skipIntroSec, 0),
          outro: trimSecondsFor(byId.skipOutroSec, 0),
        };
      }
    }
    const byUrl = findByUrl(list, feedUrl);
    if (byUrl) {
      return {
        intro: trimSecondsFor(byUrl.skipIntroSec, 0),
        outro: trimSecondsFor(byUrl.skipOutroSec, 0),
      };
    }
  } catch {
    /* storage may be unavailable in tests */
  }
  return { intro: 0, outro: 0 };
}

/**
 * Pure: bookmark + skip-intro → seek target. Exported for tests.
 * `null` means leave the playhead alone.
 */
export function computePlaySeekTarget(
  prog: { positionSec?: number; durationSec?: number | null; completed?: boolean } | null | undefined,
  durationSec: number | null | undefined,
  skipIntroSec: number
): number | null {
  const resume = resumeSeekSec(prog, durationSec);
  return applyIntroSkip(resume, skipIntroSec, durationSec);
}

/**
 * After host auto-advance / bar play, seek saved mid-progress or skip-intro.
 * Retries because seek often no-ops until the new track has actually loaded.
 */
async function resumePlaybackPosition(songId: number): Promise<void> {
  const player = hostPlayer();
  if (!player || typeof player.seek !== "function") return;

  const id = await resolveEpisodeIdentity(songId, { remember: true });
  if (!id) return;
  const prog = await getProgress(id.feedUrl, id.guid);
  const durationSec = id.durationSec ?? prog?.durationSec ?? null;
  const skip = await resolveSkipPairForFeed(id.feedUrl, id.subscriptionId);
  const target = computePlaySeekTarget(prog, durationSec, skip.intro);
  if (target == null) return;

  for (let i = 0; i < RESUME_RETRY; i++) {
    await sleep(i === 0 ? 500 : RESUME_GAP_MS);
    try {
      await player.seek(target);
      if (typeof player.getState !== "function") return;
      const st = await player.getState();
      const cur = st && (st.current_song != null ? st.current_song : st.currentSong);
      const curId = cur && cur.id;
      if (curId != null && Number(curId) !== Number(songId)) return;
      const t =
        st && typeof st.current_time === "number"
          ? st.current_time
          : st && typeof st.currentTime === "number"
            ? st.currentTime
            : 0;
      if (t >= target - 3) {
        songloft.log.info(
          `[podcast] resumed songId=${songId} @ ${Math.round(target)}s` +
            (skip.intro > 0 && (resumeSeekSec(prog, durationSec) == null) ? " (skip-intro)" : "")
        );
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

let outroTimer: ReturnType<typeof setInterval> | null = null;
let outroWatchSongId: number | null = null;
let outroFiredSongId: number | null = null;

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
 * Trusted finishes may auto-complete (completed + full duration). Playlist
 * membership is left alone —「移除已听完」is the only cleanup path.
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

/**
 * Drop a finished episode from the host「播客」playlist, when the user kept the
 * setting on.
 *
 * Opt-out rather than always-on: the host never removes finished tracks by
 * itself, so without this the playlist grows forever. But it *is* a write to a
 * host playlist, so it stays behind a switch — turning it off leaves removal to
 * 「移除已听完」. Failures are logged, never surfaced: bookkeeping must not
 * interrupt playback.
 */
async function autoRemoveFinishedFromQueue(songId: number): Promise<void> {
  if (!Number.isFinite(songId) || songId <= 0) return;
  try {
    const settings = await loadSettings();
    if (settings.removeFinishedFromQueue === false) return;
    await removeFromPodcastQueue(songloft.playlists, [songId]);
    songloft.log.info(`[podcast] auto-removed finished songId=${songId} from「播客」`);
  } catch (e) {
    songloft.log.warn(
      `[podcast] auto-remove songId=${songId} failed: ${String(e ?? "")}`
    );
  }
}

/** When the host advances to the next track, mark the previous completed if near end. */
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

  await autoRemoveFinishedFromQueue(prevSongId);
}

function stopOutroWatch(): void {
  if (outroTimer != null) {
    clearInterval(outroTimer);
    outroTimer = null;
  }
  outroWatchSongId = null;
}

function startOutroWatch(songId: number): void {
  stopOutroWatch();
  outroWatchSongId = songId;
  if (outroFiredSongId != null && Number(outroFiredSongId) !== Number(songId)) {
    outroFiredSongId = null;
  }
  outroTimer = setInterval(() => {
    void pollOutroWatch().catch((e) => {
      songloft.log.warn(`[podcast] outro poll: ${String(e ?? "")}`);
    });
  }, OUTRO_POLL_MS);
}

function readStatePosition(st: HostPlayerState | null | undefined): {
  songId: number | null;
  positionSec: number | null;
  durationSec: number | null;
} {
  if (!st) return { songId: null, positionSec: null, durationSec: null };
  const cur = st.current_song != null ? st.current_song : st.currentSong;
  const songId = cur && cur.id != null ? Number(cur.id) : null;
  const positionSec =
    typeof st.current_time === "number"
      ? st.current_time
      : typeof st.currentTime === "number"
        ? st.currentTime
        : null;
  const fromSong =
    cur && typeof cur.duration === "number"
      ? cur.duration
      : cur && typeof cur.durationSec === "number"
        ? cur.durationSec
        : null;
  const durationSec =
    typeof st.duration === "number" && st.duration > 0
      ? st.duration
      : fromSong != null && fromSong > 0
        ? fromSong
        : null;
  return {
    songId: Number.isFinite(songId as number) ? (songId as number) : null,
    positionSec,
    durationSec,
  };
}

/** One outro-poll tick. Exported for tests. */
export async function pollOutroWatch(): Promise<boolean> {
  const songId = outroWatchSongId;
  if (songId == null) return false;
  const player = hostPlayer();
  if (!player || typeof player.getState !== "function") return false;

  let st: HostPlayerState | null = null;
  try {
    st = await player.getState();
  } catch {
    return false;
  }
  const live = readStatePosition(st);
  if (live.songId != null && Number(live.songId) !== Number(songId)) {
    stopOutroWatch();
    return false;
  }

  const id = await resolveEpisodeIdentity(songId, { remember: true });
  if (!id) return false;
  const skip = await resolveSkipPairForFeed(id.feedUrl, id.subscriptionId);
  if (!(skip.outro > 0)) return false;

  const prog = await getProgress(id.feedUrl, id.guid);
  const durationSec = resolveDurationSec(
    live.durationSec ?? prog?.durationSec,
    id.durationSec,
    live.positionSec
  );
  const positionSec = live.positionSec;

  if (
    !shouldSkipOutro({
      positionSec,
      durationSec,
      skipOutroSec: skip.outro,
      firedSongId: outroFiredSongId,
      songId,
    })
  ) {
    // Allow re-fire if the user scrubbed back out of the outro window.
    if (
      outroFiredSongId != null &&
      Number(outroFiredSongId) === Number(songId) &&
      durationSec != null &&
      durationSec > 0 &&
      positionSec != null &&
      durationSec - positionSec > skip.outro
    ) {
      outroFiredSongId = null;
    }
    return false;
  }

  outroFiredSongId = Number(songId);
  const target = outroSeekSec(durationSec as number);
  try {
    if (typeof player.seek === "function") await player.seek(target);
  } catch (e) {
    songloft.log.warn(`[podcast] outro seek songId=${songId}: ${String(e ?? "")}`);
  }

  await upsertProgress({
    feedUrl: id.feedUrl,
    guid: id.guid,
    completed: true,
    positionSec: durationSec && durationSec > 0 ? durationSec : undefined,
    durationSec: durationSec ?? undefined,
    lastSongId: songId,
    lastPlayedAt: Date.now(),
  }).catch(() => {});

  await touchHistoryProgress(id.feedUrl, id.guid, {
    completed: true,
    positionSec: durationSec && durationSec > 0 ? durationSec : undefined,
    durationSec: durationSec ?? undefined,
  }).catch(() => {});

  songloft.log.info(
    `[podcast] skip-outro songId=${songId} @ ${Math.round(Number(positionSec) || 0)}s → ${Math.round(target)}s`
  );

  // Host should emit finish soon; still auto-remove if configured.
  await autoRemoveFinishedFromQueue(songId);
  stopOutroWatch();
  return true;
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

  // New track (or first play this session): restore bookmark / skip-intro.
  // Same-song pause/play keeps prevId === songId and must not jump back.
  if (prevId == null || prevId !== songId) {
    void resumePlaybackPosition(songId).catch((e) => {
      songloft.log.warn(`[podcast] resumePlaybackPosition: ${String(e ?? "")}`);
    });
    startOutroWatch(songId);
  } else if (outroWatchSongId !== songId) {
    startOutroWatch(songId);
  }
}

async function applyFinish(songId: number, event: PlayEvent): Promise<void> {
  if (outroWatchSongId != null && Number(outroWatchSongId) === Number(songId)) {
    stopOutroWatch();
  }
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

  // Remove only after progress/history are safely written: if the host write
  // fails we still keep the「已听完」record, so「移除已听完」can clean up later.
  await autoRemoveFinishedFromQueue(songId);
}

async function applySkip(songId: number): Promise<void> {
  // Skip = leaving this track early. Do not invent a position (events have none).
  // Do not mark completed from skip alone — near-end completion stays on
  // foreground / already-stored progress paths.
  if (outroWatchSongId != null && Number(outroWatchSongId) === Number(songId)) {
    stopOutroWatch();
  }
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
      "[podcast] songloft.events unavailable — history/progress only from plugin page (host too old or events API missing)"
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
    }; skipTrim=on`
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
  stopOutroWatch();
  outroFiredSongId = null;
}

export function isPlayEventsSubscribed(): boolean {
  return subscribed;
}

/** Test helper: clear dedupe / last-song / outro-watch state between cases. */
export function __resetPlayEventStateForTests(): void {
  recent.clear();
  lastSongId = null;
  subscribed = false;
  finishLedgerWriteOverride = null;
  stopOutroWatch();
  outroFiredSongId = null;
}
