/**
 * Background playback accounting via songloft.events.onPlayEvent (P1).
 *
 * PlayEvent carries only play | finish | skip + song id — no continuous
 * position stream. Mid-track progress still prefers the plugin page when open
 * (Host.onStateChange → /api/progress). onPlayEvent (host ≥ 2.8.2) still
 * records history / marks completed when the user plays from the host queue or
 * bottom bar without the plugin UI open. No `events` permission is required
 * (plugin-toolchain#10).
 *
 * Skip-intro / skip-outro seek needs `songloft.player`. The host does not expose
 * that API to the plugin backend today, so background keep-alive only keeps the
 * ledger; actual seeks run in the plugin UI (`SongloftPlugin.player.seek`).
 * When a player is present (tests / future hosts), outro uses a light getState
 * poll because events have no position ticks.
 */

import type { PlayEvent } from "@songloft/plugin-sdk";
import { resolveEpisodeIdentity } from "./episodeIdentity";
import { usableCoverUrl } from "./coverUrl";
import { readHostPlaybackSnapshot } from "./liveQueueSync";
import { removeFromPodcastQueue } from "./podcastQueue";
import {
  applyIntroSkip,
  outroSeekSec,
  shouldSkipOutro,
  trimSecondsFor,
} from "./playbackTrim";
import { resumeSeekSec } from "./progressMath";
import {
  __resetListeningSessionsForTests,
  recordListeningFinish,
  recordListeningLeave,
  recordListeningStart,
} from "./listeningLog";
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
 * Host「上一曲」mid-track emits skip → play on the *same* songId (music-style
 * restart-from-0). For podcasts we promote that to a normal play(previousId)
 * in the live queue so one press changes episodes like「切歌」.
 */
const RESTART_TO_PREV_MS = 2500;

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
  queue?: unknown;
  songs?: unknown;
  song_ids?: unknown;
  songIds?: unknown;
};

type HostPlayer = {
  seek?: (seconds: number) => unknown | Promise<unknown>;
  getState?: () => Promise<HostPlayerState> | HostPlayerState;
  play?: (songId?: number) => unknown | Promise<unknown>;
};

/**
 * Previous song in the live host queue (order as reported by getState).
 * Exported for tests. `null` when already at the head or current is missing.
 */
export function previousSongIdInQueue(
  queue: number[] | null | undefined,
  currentId: number
): number | null {
  const ids = Array.isArray(queue) ? queue : [];
  const cur = Number(currentId);
  if (!Number.isFinite(cur) || cur <= 0) return null;
  let idx = -1;
  for (let i = 0; i < ids.length; i++) {
    if (Number(ids[i]) === cur) idx = i;
  }
  // Prefer the last match so a duplicated current id still has a predecessor.
  if (idx <= 0) return null;
  const prev = Number(ids[idx - 1]);
  return Number.isFinite(prev) && prev > 0 ? prev : null;
}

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
      // Check current track *before* seek — otherwise a mid-retry「上一曲」can
      // land the intro/bookmark seek on whatever track the host already moved to.
      if (typeof player.getState === "function") {
        const stBefore = await player.getState();
        const curBefore =
          stBefore && (stBefore.current_song != null ? stBefore.current_song : stBefore.currentSong);
        const curIdBefore = curBefore && curBefore.id;
        if (curIdBefore != null && Number(curIdBefore) !== Number(songId)) return;
      }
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
/** songId from the most recent skip event (host prev/next leaving a track). */
let recentSkipSongId: number | null = null;
let recentSkipAt = 0;
/**
 * When host mid-track「上一曲」restarts the same song but the plugin backend
 * cannot `player.play(prev)` (common: player APIs are UI-only), ask the open
 * plugin page to promote. Scrubs never set this — only skip→same-play does.
 */
let uiPrevPromoteSongId: number | null = null;
let uiPrevPromoteAt = 0;
const UI_PREV_PROMOTE_MS = 5000;
let subscribed = false;

let outroTimer: ReturnType<typeof setInterval> | null = null;
let outroWatchSongId: number | null = null;
/** Cached skip-outro seconds for the watched song — avoid reloading subs every poll. */
let outroWatchSkipSec = 0;
/** Bumped on each arm so an in-flight resolve cannot overwrite a newer watch. */
let outroArmGen = 0;
let outroFiredSongId: number | null = null;

/** Recent play-event decisions for /api/status (host vs plugin diagnosis). */
export type PlayEventDiag = {
  at: number;
  type: string;
  songId: number;
  note: string;
  detail?: Record<string, unknown>;
};
const playEventDiag: PlayEventDiag[] = [];
const PLAY_EVENT_DIAG_MAX = 20;

function pushDiag(
  type: string,
  songId: number,
  note: string,
  detail?: Record<string, unknown>
): void {
  playEventDiag.push({ at: Date.now(), type, songId, note, detail });
  while (playEventDiag.length > PLAY_EVENT_DIAG_MAX) playEventDiag.shift();
  const extra = detail ? ` ${JSON.stringify(detail)}` : "";
  songloft.log.info(`[podcast] playDiag ${type} songId=${songId} ${note}${extra}`);
}

/** Test/status helper: recent skip/play/prev-promotion decisions. */
export function getPlayEventDiag(): PlayEventDiag[] {
  return playEventDiag.slice();
}

/** UI should Host.play(previous) for this songId after a failed backend promote. */
export function peekUiPrevPromoteNeed(now = Date.now()): {
  songId: number;
  ageMs: number;
} | null {
  if (uiPrevPromoteSongId == null) return null;
  const ageMs = now - uiPrevPromoteAt;
  if (ageMs < 0 || ageMs > UI_PREV_PROMOTE_MS) return null;
  return { songId: Number(uiPrevPromoteSongId), ageMs };
}

export function clearUiPrevPromoteNeed(songId?: number): void {
  if (
    songId != null &&
    uiPrevPromoteSongId != null &&
    Number(uiPrevPromoteSongId) !== Number(songId)
  ) {
    return;
  }
  uiPrevPromoteSongId = null;
  uiPrevPromoteAt = 0;
}

/** UI ack after Host.play(previous) so a later scrub-to-0 cannot reuse the flag. */
export function ackUiPrevPromoteNeed(songId: number): boolean {
  if (uiPrevPromoteSongId == null) return false;
  if (Number(uiPrevPromoteSongId) !== Number(songId)) return false;
  clearUiPrevPromoteNeed(songId);
  pushDiag("prev-promote", songId, "ui_acked");
  return true;
}

function markUiPrevPromoteNeed(songId: number): void {
  uiPrevPromoteSongId = Number(songId);
  uiPrevPromoteAt = Date.now();
  pushDiag("prev-promote", songId, "needs_ui_play", {
    reason: "backend_player_unavailable_or_no_previous",
  });
}

function probePlayerCaps(): {
  hasPlayer: boolean;
  hasPlay: boolean;
  hasSeek: boolean;
  hasGetState: boolean;
} {
  const player = hostPlayer();
  return {
    hasPlayer: !!player,
    hasPlay: !!(player && typeof player.play === "function"),
    hasSeek: !!(player && typeof player.seek === "function"),
    hasGetState: !!(player && typeof player.getState === "function"),
  };
}

/** True when host just restarted this song via skip→play (「上一曲」mid-track). */
function consumeSameSongRestart(songId: number, at: number): boolean {
  if (recentSkipSongId == null) return false;
  const skipped = Number(recentSkipSongId) === Number(songId);
  const fresh = at - recentSkipAt >= 0 && at - recentSkipAt <= RESTART_TO_PREV_MS;
  recentSkipSongId = null;
  recentSkipAt = 0;
  return skipped && fresh;
}

function isPendingSameSongRestart(songId: number, at: number): boolean {
  return (
    recentSkipSongId != null &&
    Number(recentSkipSongId) === Number(songId) &&
    at - recentSkipAt >= 0 &&
    at - recentSkipAt <= RESTART_TO_PREV_MS
  );
}

/** Resolve previous id from live queue, else persisted「播客」playlist order. */
async function resolvePreviousSongId(currentSongId: number): Promise<{
  prevId: number | null;
  source: "live" | "playlist" | "none";
  queueLen: number;
  reason?: string;
}> {
  const cur = Number(currentSongId);
  const player = hostPlayer();
  if (player && typeof player.getState === "function") {
    try {
      const st = await player.getState();
      const snap = readHostPlaybackSnapshot(st);
      const liveCur =
        snap.currentId != null && Number(snap.currentId) > 0
          ? Number(snap.currentId)
          : cur;
      const fromLive = previousSongIdInQueue(snap.queue, liveCur);
      if (fromLive != null && Number(fromLive) !== liveCur) {
        return { prevId: fromLive, source: "live", queueLen: snap.queue.length };
      }
      if (snap.queue.length > 0) {
        return {
          prevId: null,
          source: "live",
          queueLen: snap.queue.length,
          reason: "at_live_head_or_missing",
        };
      }
    } catch (e) {
      return {
        prevId: null,
        source: "none",
        queueLen: 0,
        reason: `getState:${String(e ?? "")}`,
      };
    }
  }
  try {
    const settings = await loadSettings();
    const plId = settings.podcastPlaylistId;
    if (plId == null || !(plId > 0)) {
      return { prevId: null, source: "none", queueLen: 0, reason: "no_playlist_id" };
    }
    const rows = await songloft.playlists.getSongs(plId);
    const ids: number[] = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      const id = row && (row as { id?: number }).id;
      if (typeof id === "number" && Number.isFinite(id) && id > 0) ids.push(id);
    }
    const fromPl = previousSongIdInQueue(ids, cur);
    if (fromPl != null && Number(fromPl) !== cur) {
      return { prevId: fromPl, source: "playlist", queueLen: ids.length };
    }
    return {
      prevId: null,
      source: "playlist",
      queueLen: ids.length,
      reason: "at_playlist_head_or_missing",
    };
  } catch (e) {
    return {
      prevId: null,
      source: "none",
      queueLen: 0,
      reason: `playlist:${String(e ?? "")}`,
    };
  }
}

/**
 * Host mid-track「上一曲」restarted this song — play the previous queue item
 * instead (standard track change). Returns true when play(prev) was issued.
 */
async function playPreviousInLiveQueue(currentSongId: number): Promise<boolean> {
  const caps = probePlayerCaps();
  if (!caps.hasPlay) {
    pushDiag("prev-promote", currentSongId, "no_player_play", caps);
    return false;
  }
  const player = hostPlayer();
  if (!player || typeof player.play !== "function") return false;

  const resolved = await resolvePreviousSongId(currentSongId);
  if (resolved.prevId == null) {
    pushDiag("prev-promote", currentSongId, "no_previous", resolved);
    return false;
  }
  try {
    await player.play(resolved.prevId);
    pushDiag("prev-promote", currentSongId, "played_previous", {
      prevId: resolved.prevId,
      source: resolved.source,
      queueLen: resolved.queueLen,
    });
    return true;
  } catch (e) {
    pushDiag("prev-promote", currentSongId, "play_threw", {
      prevId: resolved.prevId,
      error: String(e ?? ""),
    });
    return false;
  }
}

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
 *
 * Never removes the track the host is still pointing at (mirrors the UI path) —
 * that would yank the row out from under an active playhead (e.g. skip-outro
 * before finish). Finish later re-attempts removal once the host has moved on.
 */
async function autoRemoveFinishedFromQueue(songId: number): Promise<void> {
  if (!Number.isFinite(songId) || songId <= 0) return;
  try {
    const settings = await loadSettings();
    if (settings.removeFinishedFromQueue === false) return;
    const player = hostPlayer();
    if (player && typeof player.getState === "function") {
      try {
        const st = await player.getState();
        const live = readStatePosition(st);
        if (live.songId != null && Number(live.songId) === Number(songId)) {
          songloft.log.info(
            `[podcast] auto-remove skipped songId=${songId} (still current)`
          );
          return;
        }
      } catch {
        /* if state is unavailable, fall through and try remove */
      }
    }
    await removeFromPodcastQueue(songloft.playlists, [songId]);
    songloft.log.info(`[podcast] auto-removed finished songId=${songId} from「播客」`);
  } catch (e) {
    songloft.log.warn(
      `[podcast] auto-remove songId=${songId} failed: ${String(e ?? "")}`
    );
  }
}

/**
 * Current playback record, persisted so a plugin reload (hot update) does not
 * lose which episode was playing and when that listening segment first started.
 *
 * - songId: episode the host last reported as playing.
 * - startedAt: event time of the first play of this listening segment. A
 *   pause → resume play of the same episode keeps it. Deliberately separate
 *   from progress.lastPlayedAt, which later progress writes move forward.
 * - skipped: the host reported skip for this episode; never complete from it.
 *
 * Not derived from per-episode progress.lastSongId, and never rebuilt by
 * scanning the listening log on startup.
 */
const CURRENT_PLAYBACK_KEY = "podcast_current_playback";

type CurrentPlaybackRecord = {
  songId: number;
  startedAt: number;
  skipped: boolean;
};

let currentPlayback: CurrentPlaybackRecord | null = null;
let currentPlaybackLoaded = false;

function parseCurrentPlayback(raw: unknown): CurrentPlaybackRecord | null {
  let data = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const o = data as Record<string, unknown>;
  const songId = Number(o.songId);
  const startedAt = Number(o.startedAt);
  if (!Number.isFinite(songId) || songId <= 0) return null;
  if (!Number.isFinite(startedAt) || startedAt <= 0) return null;
  return { songId, startedAt, skipped: o.skipped === true };
}

async function loadCurrentPlayback(): Promise<CurrentPlaybackRecord | null> {
  if (currentPlaybackLoaded) return currentPlayback;
  try {
    currentPlayback = parseCurrentPlayback(await songloft.storage.get(CURRENT_PLAYBACK_KEY));
  } catch {
    currentPlayback = null;
  }
  currentPlaybackLoaded = true;
  return currentPlayback;
}

async function saveCurrentPlayback(rec: CurrentPlaybackRecord): Promise<void> {
  currentPlayback = rec;
  currentPlaybackLoaded = true;
  try {
    await songloft.storage.set(CURRENT_PLAYBACK_KEY, rec);
  } catch {
    /* best-effort; playback must not be blocked */
  }
}

/** Remember the episode that just started. Same-segment resume keeps startedAt. */
async function notePlaybackStarted(songId: number, at: number): Promise<void> {
  const rec = await loadCurrentPlayback();
  if (rec && rec.songId === songId && !rec.skipped) return;
  await saveCurrentPlayback({ songId, startedAt: at, skipped: false });
}

async function notePlaybackSkipped(songId: number): Promise<void> {
  const rec = await loadCurrentPlayback();
  if (!rec || rec.songId !== songId || rec.skipped) return;
  await saveCurrentPlayback({ ...rec, skipped: true });
}

/** When the host advances to the next track, mark the previous completed if near end. */
async function completePreviousIfNearEnd(
  prevSongId: number,
  wall?: { startedAt: number | null; nextPlayAt: number; skipped: boolean }
): Promise<void> {
  if (wall?.skipped) return;
  const prev = await resolveEpisodeIdentity(prevSongId, { remember: true });
  if (!prev) return;
  const prog = await getProgress(prev.feedUrl, prev.guid);
  let pos = prog ? prog.positionSec : 0;
  // Prefer episode/song duration — progress.durationSec may be poisoned by the next track.
  // If position already passed a too-short episode duration, keep the longer value.
  const dur = resolveDurationSec(prog?.durationSec, prev.durationSec, pos);
  if (!(pos > 0)) {
    // No saved position: the plugin page was closed / backgrounded, so the only
    // evidence is wall time between this segment's first play and the next
    // episode's play. Use this episode's own duration, and the two event times.
    if (prog?.manualUncompleted === true) return;
    const own =
      typeof prev.durationSec === "number" && prev.durationSec > 0 ? prev.durationSec : null;
    if (own == null || !wall) return;
    const startedAt = wall.startedAt;
    if (startedAt == null || !(startedAt > 0) || !(wall.nextPlayAt > 0)) return;
    const elapsed = (wall.nextPlayAt - startedAt) / 1000;
    if (!(elapsed > 2 && elapsed + 3 >= own && elapsed <= own + 45)) return;
    await upsertProgress({
      feedUrl: prev.feedUrl,
      guid: prev.guid,
      completed: true,
      positionSec: own,
      durationSec: own,
      lastSongId: prevSongId,
      lastPlayedAt: Date.now(),
    }).catch(() => {});
    await autoRemoveFinishedFromQueue(prevSongId);
    return;
  }
  // The plugin page may have been in the background, so the last saved position
  // can be minutes behind. If the time since that save covers the rest of the
  // episode, treat the previous track as having reached the end. A much longer
  // gap can be a pause, so do not complete from wall time alone in that case.
  if (!isNearEnd(pos, dur) && prog && dur && dur > 0 && pos > 0 && prog.manualUncompleted !== true) {
    const savedAt = Number(prog.updatedAt);
    const elapsed = Number.isFinite(savedAt) && savedAt > 0 ? (Date.now() - savedAt) / 1000 : 0;
    const remaining = Math.max(0, dur - pos);
    if (elapsed > 2 && elapsed + 3 >= remaining && elapsed <= remaining + 45) {
      pos = Math.min(dur, pos + elapsed);
    }
  }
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
  outroWatchSkipSec = 0;
}

/**
 * Arm skip-outro polling only when the host exposes player getState+seek and
 * this subscription actually has an outro trim. Resolves skip settings once
 * up front so the 2s tick does not reload every subscription.
 */
async function startOutroWatch(songId: number): Promise<void> {
  stopOutroWatch();
  if (outroFiredSongId != null && Number(outroFiredSongId) !== Number(songId)) {
    outroFiredSongId = null;
  }
  const player = hostPlayer();
  if (
    !player ||
    typeof player.getState !== "function" ||
    typeof player.seek !== "function"
  ) {
    // No backend player → no seek; keep-alive ledger only (see file header).
    return;
  }
  const gen = ++outroArmGen;
  try {
    const id = await resolveEpisodeIdentity(songId, { remember: true });
    if (!id || gen !== outroArmGen) return;
    const skip = await resolveSkipPairForFeed(id.feedUrl, id.subscriptionId);
    if (!(skip.outro > 0) || gen !== outroArmGen) return;
    const still = hostPlayer();
    if (
      !still ||
      typeof still.getState !== "function" ||
      typeof still.seek !== "function"
    ) {
      return;
    }
    outroWatchSongId = songId;
    outroWatchSkipSec = skip.outro;
    outroTimer = setInterval(() => {
      void pollOutroWatch().catch((e) => {
        songloft.log.warn(`[podcast] outro poll: ${String(e ?? "")}`);
      });
    }, OUTRO_POLL_MS);
  } catch (e) {
    songloft.log.warn(`[podcast] startOutroWatch: ${String(e ?? "")}`);
  }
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
  const skipOutroSec = outroWatchSkipSec;
  if (songId == null || !(skipOutroSec > 0)) return false;
  const player = hostPlayer();
  if (!player || typeof player.getState !== "function") return false;
  if (typeof player.seek !== "function") {
    stopOutroWatch();
    return false;
  }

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

  // Progress only after we know this feed has an outro trim (cached at arm time).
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
      skipOutroSec,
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
      durationSec - positionSec > skipOutroSec
    ) {
      outroFiredSongId = null;
    }
    return false;
  }

  outroFiredSongId = Number(songId);
  const target = outroSeekSec(durationSec as number);
  try {
    await player.seek(target);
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

  // Still current after seek-to-tail — leave on the list; finish will remove.
  await autoRemoveFinishedFromQueue(songId);
  stopOutroWatch();
  return true;
}

/** Best-effort listening-log start when only the songId is known. */
async function logListeningStartForSong(
  songId: number,
  source: string,
  at: number
): Promise<void> {
  try {
    const id = await resolveEpisodeIdentity(songId, { remember: true });
    if (!id) return;
    await recordListeningStart(
      {
        feedUrl: id.feedUrl,
        guid: id.guid,
        feedTitle: id.showTitle,
        episodeTitle: id.title,
        durationSec: id.durationSec ?? null,
        source,
      },
      at
    );
  } catch {
    /* listening ledger is best-effort; playback must not be blocked */
  }
}

async function applyPlay(songId: number, at: number, source = "unknown"): Promise<void> {
  const prevId = lastSongId;

  // Host「上一曲」mid-track: skip → play same songId. Promote before identity /
  // history work so a missing mapping cannot swallow the one-press prev path.
  const sameSongRestart = consumeSameSongRestart(songId, at);
  if (sameSongRestart) {
    pushDiag("play", songId, "same_song_restart_after_skip", { at });
    lastSongId = songId;
    // This replay starts the same episode over from 0: a new listening segment.
    await saveCurrentPlayback({ songId, startedAt: at, skipped: false });
    const moved = await playPreviousInLiveQueue(songId);
    if (moved) {
      clearUiPrevPromoteNeed(songId);
      // play(prev) will emit its own play event → resume/intro for that episode.
      return;
    }
    // Backend often has no player — hand off to the open plugin page.
    markUiPrevPromoteNeed(songId);
    pushDiag("play", songId, "restart_left_at_zero");
    // The preceding skip closed the old session; this replay is a new start.
    await logListeningStartForSong(songId, source, at);
    await startOutroWatch(songId);
    return;
  }

  const id = await resolveEpisodeIdentity(songId, { remember: true });
  if (!id) {
    songloft.log.info(`[podcast] play event songId=${songId}: no feedUrl+guid — skip write`);
    lastSongId = songId;
    return;
  }

  await rememberSongMapping(songId, id.feedUrl, id.guid).catch(() => {});

  // Append-only listening ledger: a new episode opens a session; a pause →
  // resume play for the same episode keeps the existing session (no second
  // start row). Switching episodes closes the previous session with `leave`.
  await recordListeningStart(
    {
      feedUrl: id.feedUrl,
      guid: id.guid,
      feedTitle: id.showTitle,
      episodeTitle: id.title,
      durationSec: id.durationSec ?? null,
      source,
    },
    at
  ).catch(() => undefined);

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

  const playback = await loadCurrentPlayback();
  if (prevId != null && prevId !== songId) {
    const seg = playback && playback.songId === prevId ? playback : null;
    await completePreviousIfNearEnd(prevId, {
      startedAt: seg ? seg.startedAt : null,
      nextPlayAt: at,
      skipped: seg ? seg.skipped : false,
    }).catch(() => {});
  } else if (
    prevId == null &&
    playback &&
    playback.songId !== songId &&
    !playback.skipped
  ) {
    // Memory previous is empty after a plugin reload. The persisted current
    // playback record is the episode that was playing; judge only that one.
    await completePreviousIfNearEnd(playback.songId, {
      startedAt: playback.startedAt,
      nextPlayAt: at,
      skipped: false,
    }).catch(() => {});
  }

  lastSongId = songId;
  await notePlaybackStarted(songId, at);

  // New track (or first play this session): restore bookmark / skip-intro.
  // Same-song pause/play keeps prevId === songId and must not jump back.
  if (prevId == null || prevId !== songId) {
    void resumePlaybackPosition(songId).catch((e) => {
      songloft.log.warn(`[podcast] resumePlaybackPosition: ${String(e ?? "")}`);
    });
    await startOutroWatch(songId);
  } else if (outroWatchSongId !== songId) {
    await startOutroWatch(songId);
  }
}

async function applyFinish(songId: number, event: PlayEvent, at = Date.now()): Promise<void> {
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

  const id = await resolveEpisodeIdentity(songId, { remember: true });
  if (!id) {
    songloft.log.info(`[podcast] finish event songId=${songId}: no feedUrl+guid — skip write`);
    return;
  }

  // Append-only listening ledger: finish is recorded even when the ledger write
  // switch is off (that switch is about progress/history, not stats).
  await recordListeningFinish(
    {
      feedUrl: id.feedUrl,
      guid: id.guid,
      feedTitle: id.showTitle,
      episodeTitle: id.title,
      durationSec: id.durationSec ?? null,
      positionSec: id.durationSec != null && id.durationSec > 0 ? id.durationSec : null,
      source,
    },
    at
  ).catch(() => undefined);

  if (!ledgerOn) return;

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

async function applySkip(songId: number, at: number, source = "unknown"): Promise<void> {
  // Skip = leaving this track early. Do not invent a position (events have none).
  // Do not mark completed from skip alone — near-end completion stays on
  // foreground / already-stored progress paths.
  if (outroWatchSongId != null && Number(outroWatchSongId) === Number(songId)) {
    stopOutroWatch();
  }
  // Use the event timestamp (same clock as play) so tests and delayed hosts
  // still recognize skip→same-play as a mid-track「上一曲」restart.
  recentSkipSongId = songId;
  recentSkipAt = at;
  await notePlaybackSkipped(songId);
  pushDiag("skip", songId, "host_skip", { at });

  // Snapshot playhead before host prev-restart settles at 0 (best-effort).
  let leavePos: number | null = null;
  const player = hostPlayer();
  if (player && typeof player.getState === "function") {
    try {
      const st = await player.getState();
      const snap = readHostPlaybackSnapshot(st);
      if (
        snap.currentId != null &&
        Number(snap.currentId) === Number(songId) &&
        snap.currentTime != null &&
        Number(snap.currentTime) >= 3
      ) {
        leavePos = Number(snap.currentTime);
      }
    } catch {
      /* ignore */
    }
  }

  const id = await resolveEpisodeIdentity(songId, { remember: true });
  if (!id) return;
  // Leaving the current episode (switch / stop / host skip) closes the session.
  await recordListeningLeave(
    {
      feedUrl: id.feedUrl,
      guid: id.guid,
      feedTitle: id.showTitle,
      episodeTitle: id.title,
      durationSec: id.durationSec ?? null,
      positionSec: leavePos,
      source,
    },
    at
  ).catch(() => undefined);
  if (leavePos != null) {
    await upsertProgress({
      feedUrl: id.feedUrl,
      guid: id.guid,
      positionSec: leavePos,
      durationSec: id.durationSec ?? undefined,
      lastSongId: songId,
      lastPlayedAt: at,
    }).catch(() => {});
    pushDiag("skip", songId, "leave_pos_saved", { leavePos, at });
  }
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
    // skip→same play (host mid-track prev) must not be eaten by play:dedupe from
    // the episode we just started — otherwise we never promote to previous.
    const pendingRestart = type === "play" && isPendingSameSongRestart(songId as number, now);
    if (!pendingRestart && dedupe(key, now)) {
      pushDiag(type, songId as number, "deduped", { at: now });
      return;
    }
    if (pendingRestart) recent.set(key, now);

    const source = typeof event.source === "string" ? event.source : "unknown";
    if (type === "play") await applyPlay(songId as number, now, source);
    else if (type === "finish") await applyFinish(songId as number, event, now);
    else if (type === "skip") await applySkip(songId as number, now, source);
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
  const caps = probePlayerCaps();
  songloft.log.info(
    `[podcast] subscribed to songloft.events.onPlayEvent; finishLedger=${
      isFinishLedgerWriteEnabled() ? "on" : "off(probe)"
    }; skipTrim=on; player={has:${caps.hasPlayer},play:${caps.hasPlay},seek:${caps.hasSeek},getState:${caps.hasGetState}}`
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
  recentSkipSongId = null;
  recentSkipAt = 0;
  uiPrevPromoteSongId = null;
  uiPrevPromoteAt = 0;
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
  currentPlayback = null;
  currentPlaybackLoaded = false;
  recentSkipSongId = null;
  recentSkipAt = 0;
  uiPrevPromoteSongId = null;
  uiPrevPromoteAt = 0;
  subscribed = false;
  finishLedgerWriteOverride = null;
  stopOutroWatch();
  outroArmGen++;
  outroFiredSongId = null;
  playEventDiag.length = 0;
  __resetListeningSessionsForTests();
}
