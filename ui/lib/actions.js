/**
 * Playback + mutation actions shared by all views.
 *
 * Views never talk to the host player directly: they call these helpers, which
 * keep `PlaybackState` and the data store in sync.
 */

import { api } from "./api.js";
import {
  castOutcomeMessage,
  castRelayNeedsWarning,
  resolveCastAllStart,
  resolveSpeakerCastPlan,
} from "./castPlan.js";
import * as Host from "./host.js";
import * as Playback from "./playback.js";
import { getData, patch } from "./store.js";
import { effectiveProgress, fmtSec, isNearEnd } from "./format.js";
import {
  episodeIsCompleted,
  paintCompletionMenuOnRow,
  progressBadgeHtml,
  progressBadgeOptsForRow,
} from "./rows.js";
import { resumeSeekSec } from "./resumePosition.js";
import {
  applyIntroSkip,
  outroSeekSec,
  shouldSkipOutro,
} from "./playbackTrim.js";
import { toast, clearToast } from "./toast.js";
import { openModal, uiConfirm, closeModal } from "./modal.js";
import { escapeHtml } from "./dom.js";
import {
  buildQueueIndex,
  episodeKey,
  isInPodcastQueue as isEpInQueue,
  resolveQueueSongId,
} from "./queueMembership.js";
import { peekSkipSettings, resolveSkipSettings } from "./skipSettings.js";
import {
  appendPendingSong,
  createQueueWriteTracker,
  hasPendingSong,
  playedSongs,
  reorderSongs,
  rollbackPlan,
  shouldApplyQueueResponse,
  snapshotQueue,
  withoutSongs,
} from "./queueOptimistic.js";
import {
  SET_QUEUE_UNAVAILABLE,
  SINGLE_MODE_MESSAGE,
  SINGLE_MODE_OK,
  SINGLE_MODE_TITLE,
  PLAY_FROM_START_MESSAGE,
  PLAY_FROM_START_OK,
  PLAY_FROM_START_TITLE,
  episodeSongId,
  isSinglePlayMode,
  queueIdsForStart,
  readPlayMode,
} from "./playThrough.js";
import {
  decidePlayAction,
  idsToAppendToLiveQueue,
  planAdoptHostOrder,
  planLiveQueuePatches,
  planRebuildLiveQueue,
  readHostPlayback,
  replacePlaybackCopy,
} from "./playSession.js";

/**
 * Every user-visible mutation reports back through `notify`, so playback and
 * queue changes are never silent. Only duplicated identical messages within a
 * very short window are collapsed.
 */
const recentToasts = new Map();
const TOAST_DEDUPE_MS = 1200;

let caps = { available: false, hasPlayer: false };
let lastProgressFlush = 0;
/** Same position/key within this window is not written again (visibility + timer + stateChange). */
const PROGRESS_FLUSH_DEDUPE_MS = 4000;
/** Foreground-only periodic flush while playing (Architect: 5–10s). */
export const FOREGROUND_FLUSH_INTERVAL_MS = 8000;
/** Refresh the host playhead while the plugin page is visible; UI never extrapolates buffering. */
export const HOST_SYNC_INTERVAL_MS = 1000;
let lastProgressDedupeKey = "";
/** Coalesce overlapping visibility / refreshFromHost resyncs. */
let resyncProgressInFlight = null;
/** One host play/switch request at a time; repeated taps must not race setQueue/seek. */
let playEpisodeInFlight = null;

export function setCapabilities(next) {
  caps = next;
}

export function getCapabilities() {
  return caps;
}

/** Trim long episode titles so a toast stays one short line. */
function shortTitle(title, max = 18) {
  const t = String(title || "").trim();
  if (!t) return "该单集";
  return t.length > max ? t.slice(0, max) + "…" : t;
}

function notify(text, kind) {
  const msg = String(text == null ? "" : text).trim();
  if (!msg) return;
  const now = Date.now();
  const lastAt = recentToasts.get(msg) || 0;
  if (now - lastAt < TOAST_DEDUPE_MS) return;
  recentToasts.set(msg, now);
  if (recentToasts.size > 40) {
    for (const [key, at] of recentToasts) {
      if (now - at > TOAST_DEDUPE_MS * 4) recentToasts.delete(key);
    }
  }
  toast(msg, kind);
}

/* ------------------------------------------------------------------ */
/* progress                                                            */
/* ------------------------------------------------------------------ */

function progressDedupeKey(feedUrl, guid, positionSec, completed) {
  return (
    String(feedUrl || "") +
    "\n" +
    String(guid || "") +
    "\n" +
    String(Math.floor(Number(positionSec) || 0)) +
    "\n" +
    (completed ? "1" : "0")
  );
}

/**
 * Persist current position. Server default is latest, so a trusted replay point
 * replaces an older completed/high bookmark. Pass `{ seek: true }` for explicit
 * jumps (bypassing the client near-zero guard).
 * While playing, prefer the extrapolated live clock so sparse host snapshots
 * do not under-report. Duplicate same-second writes within the dedupe window
 * are skipped (visibility resync + foreground timer + onStateChange).
 *
 * Opportunistic flushes (timer / visibility / plain flush) only write while
 * this client is actively playing or ended. Paused/idle must not push this
 * endpoint's host clock into shared plugin storage — another device may hold
 * a newer bookmark (multi-client overwrite).
 */
/**
 * True when any loaded list still shows this episode as「已听完」.
 * Used only to decide whether a near-zero playhead may be saved so the server
 * can clear「已听完」when the user is back at the intro.
 */
function currentEpisodeMarkedCompleted(cur) {
  if (!cur || !cur.feedUrl || !cur.guid) return false;
  const data = getData();
  const pools = [data.queueSongs, data.recent, data.favorites, data.history];
  for (const list of pools) {
    for (const item of list || []) {
      if (!item) continue;
      if (String(item.feedUrl || "") !== String(cur.feedUrl)) continue;
      if (String(item.guid || "") !== String(cur.guid)) continue;
      const p = item.progress && typeof item.progress === "object" ? item.progress : item;
      if (p.manualUncompleted === true || item.manualUncompleted === true) continue;
      if (
        p.completed === true ||
        p.manualCompleted === true ||
        item.completed === true ||
        item.manualCompleted === true
      ) {
        return true;
      }
    }
  }
  return false;
}

export async function flushProgress(opts = {}) {
  const snap = Playback.get();
  const cur = snap.current;
  if (!cur || !cur.feedUrl || !cur.guid) return false;
  // Refuse to persist when UI current and host song disagree — that race wrote
  // the newly selected track's clock into the previous episode's progress key.
  const hostId = snap.hostSongId;
  if (
    cur.songId != null &&
    hostId != null &&
    Number(cur.songId) !== Number(hostId)
  ) {
    return false;
  }
  notePlayingAfterManualUncomplete(snap);
  const ended = snap.phase === "ended";
  const completed =
    ended && !keepManualUncompletedOnEnded(cur.songId, cur.feedUrl, cur.guid);
  const allowPausedWrite = opts.force === true || opts.seek === true;
  if (
    !allowPausedWrite &&
    !completed &&
    snap.phase !== "playing"
  ) {
    return false;
  }
  const durationSec =
    (typeof cur.durationSec === "number" && cur.durationSec > 0 ? cur.durationSec : null) ||
    snap.durationSec;
  const positionSec =
    typeof opts.positionSec === "number" && Number.isFinite(opts.positionSec)
      ? Math.max(0, opts.positionSec)
      : snap.phase === "playing"
        ? Playback.livePositionSec(snap)
        : snap.positionSec;
  // Track-start / next-song host samples sit near 0 — do not persist as「最新」
  // (would wipe mid-track bookmarks). Explicit seek/replay may write ~0.
  // A「已听完」episode sitting at the intro still needs this near-zero point
  // saved; otherwise returning to the start is never written and the menu keeps
  // offering「取消已听完」. Unfinished episodes keep the guard so intro noise
  // cannot wipe a mid-track bookmark.
  if (
    opts.seek !== true &&
    !completed &&
    !(Number(positionSec) >= HOST_PREV_RESTART_TO_SEC) &&
    !currentEpisodeMarkedCompleted(cur)
  ) {
    return false;
  }
  const key = progressDedupeKey(cur.feedUrl, cur.guid, positionSec, completed);
  const now = Date.now();
  if (
    opts.force !== true &&
    opts.seek !== true &&
    key === lastProgressDedupeKey &&
    now - lastProgressFlush < PROGRESS_FLUSH_DEDUPE_MS
  ) {
    return false;
  }
  lastProgressFlush = now;
  lastProgressDedupeKey = key;
  if (opts.seek === true) {
    if (cur.songId != null && positionSec < HOST_PREV_RESTART_TO_SEC) {
      progressHighWater.delete(Number(cur.songId));
    }
  } else {
    noteProgressHighWater(cur.songId, positionSec);
    patchQueueSongProgress(cur.songId, positionSec, durationSec);
  }
  try {
    // Ordinary flushes omit completed and let latest derive it from position;
    // completed:true is still sent when phase === "ended".
    const body = {
      feedUrl: cur.feedUrl,
      guid: cur.guid,
      positionSec,
      durationSec,
      lastSongId: cur.songId || undefined,
      lastPlayedAt: cur.songId ? Date.now() : undefined,
      seek: opts.seek === true,
    };
    if (completed) body.completed = true;
    else if (opts.seek === true) body.completed = false;
    adoptSavedProgress(cur.feedUrl, cur.guid, await api.saveProgress(body));
    return true;
  } catch (_) {
    /* progress is best-effort */
    return false;
  }
}

/**
 * Pause on this endpoint and persist the point the user actually heard.
 *
 * Snapshot the live clock BEFORE Host.pause(): onStateChange can flip Playback
 * to paused with a stale/lower host clock before this helper resumes. Without
 * force, the normal paused guard would then skip the write altogether.
 */
export async function pauseAndPersistProgress() {
  const snap = Playback.get();
  if (snap.phase !== "playing") return false;
  const playedPos = Playback.livePositionSec(snap);
  await Host.pause();
  try {
    Playback.applyHostState(await Host.getState());
  } catch (_) {
    /* onStateChange already carries the paused clock when getState is absent */
  }
  return flushProgress({ positionSec: playedPos, force: true });
}

/**
 * Re-read host getState on return-to-foreground and persist only the current
 * track. If the host already advanced, the previous episode is completed only
 * via the existing near-end rule — never "track change ⇒ listened".
 */
export async function resyncProgressFromHost() {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    return;
  }
  if (!caps.available || !caps.hasPlayer) return;
  if (resyncProgressInFlight) return resyncProgressInFlight;

  resyncProgressInFlight = (async () => {
    const before = Playback.get();
    const prevId = Playback.currentSongId(before);
    const prevPos =
      before.phase === "playing" ? Playback.estimatedPlayingPositionSec(before) : before.positionSec;
    const prevDur = before.durationSec;
    const prevCurrent = before.current ? { ...before.current } : null;

    let st;
    try {
      st = await Host.getState();
    } catch (_) {
      return;
    }
    if (!st) return;

    Playback.applyHostState(st);
    hydrateCurrentIdentityFromLists();

    const snap = Playback.get();
    const nextId = Playback.currentSongId(snap);
    if (prevId != null && nextId != null && Number(prevId) !== Number(nextId)) {
      await flushLeavingTrackProgress(prevId, prevCurrent, prevPos, prevDur);
      await completePreviousIfNearEnd(prevId, prevCurrent, prevPos, prevDur);
    }
    // Only persist while this client is playing — paused open on another
    // endpoint must not overwrite shared storage with a stale host clock.
    if (snap.phase === "playing" || snap.phase === "ended") {
      await flushProgress();
    }
  })();

  try {
    await resyncProgressInFlight;
  } finally {
    resyncProgressInFlight = null;
  }
}

/** Test helper: clear flush dedupe / in-flight coalescing / auto-resume latches. */
export function __resetProgressFlushForTests() {
  lastProgressFlush = 0;
  lastProgressDedupeKey = "";
  resyncProgressInFlight = null;
  playEpisodeInFlight = null;
  lastAutoResumeSongId = null;
  autoResumeInFlight = null;
  playEpisodeResumeGuard = null;
  hostPrevPromoteFromId = null;
  hostPrevPromoteToId = null;
  hostPrevPromoteAt = 0;
  hostPrevRestartLeavePos = null;
  if (scrubToStartTimer) {
    clearTimeout(scrubToStartTimer);
    scrubToStartTimer = null;
  }
  clearPendingPrevPromote();
  hostPosTrail = [];
  progressHighWater.clear();
  uiPrevPromoteDiag.length = 0;
}

/** Per-song high-water while the plugin page is open (survives stale host snaps). */
const progressHighWater = new Map();

function noteProgressHighWater(songId, positionSec) {
  const id = Number(songId);
  const pos = Number(positionSec);
  if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(pos) || !(pos > 0)) return;
  const prev = progressHighWater.get(id) || 0;
  if (pos > prev) progressHighWater.set(id, pos);
}

function progressHighWaterSec(songId) {
  const id = Number(songId);
  if (!Number.isFinite(id)) return 0;
  return progressHighWater.get(id) || 0;
}

/** Optimistically mirror playhead onto the in-memory「播客」row (latest position). */
function patchQueueSongProgress(songId, positionSec, durationSec) {
  const id = Number(songId);
  const pos = Number(positionSec);
  if (!Number.isFinite(id) || !Number.isFinite(pos) || pos < 0) return;
  if (pos > 0) noteProgressHighWater(id, pos);
  const songs = getData().queueSongs || [];
  let changed = false;
  const next = songs.map((s) => {
    if (!s || Number(s.id) !== id) return s;
    const prevPos = (s.progress && Number(s.progress.positionSec)) || 0;
    if (Math.abs(prevPos - pos) < 0.01 && s.progress && s.progress.positionSec != null) {
      return s;
    }
    changed = true;
    const dur =
      (typeof durationSec === "number" && durationSec > 0 ? durationSec : null) ||
      (s.progress && s.progress.durationSec) ||
      s.duration ||
      null;
    return {
      ...s,
      progress: {
        ...(s.progress || {}),
        positionSec: pos,
        durationSec: dur,
        completed: false,
      },
    };
  });
  if (changed) {
    patch({ queueSongs: next });
    notifyQueueViews();
  }
}

function rememberMapping(songId, feedUrl, guid) {
  if (!songId || !feedUrl || !guid) return;
  api.rememberSongMapping(songId, feedUrl, guid).catch(() => {});
}

/** After host songId changes, refill feedUrl/guid/duration from known lists. */
function hydrateCurrentIdentityFromLists() {
  const snap = Playback.get();
  const cur = snap.current;
  if (!cur || cur.songId == null) return;
  const id = Number(cur.songId);
  if (!Number.isFinite(id)) return;
  // Always re-resolve from lists when identity is incomplete. Do not early-return
  // on duration alone — a stale feedUrl/guid must never stick to a new songId.
  if (cur.feedUrl && cur.guid) {
    if (cur.durationSec != null) return;
  }
  const data = getData();
  const pools = [data.queueSongs, data.recent, data.favorites, data.history];
  for (const list of pools) {
    for (const item of list || []) {
      if (!item) continue;
      const sid = item.id != null ? item.id : item.songId;
      if (Number(sid) !== id) continue;
      const fields = {};
      if (item.feedUrl) fields.feedUrl = item.feedUrl;
      if (item.guid) fields.guid = item.guid;
      const dur = item.durationSec != null ? item.durationSec : item.duration;
      if (typeof dur === "number" && dur > 0) fields.durationSec = dur;
      if (item.subscriptionId) fields.subscriptionId = item.subscriptionId;
      if (item.coverUrl) fields.coverUrl = item.coverUrl;
      if (Object.keys(fields).length) Playback.patchCurrent(fields);
      return;
    }
  }
}

/**
 * Should a finished episode leave the「播客」playlist on its own?
 *
 * Opt-out (default on) because the host never drops finished tracks itself, so
 * without it the list grows forever.
 *
 * Only answers true when the settings actually loaded. `settings` is null until
 * the first successful read, and treating that as "on" would override a user who
 * turned removal off while the page was starting up. The server always re-checks
 * its own stored value, so the fallback here is simply "let the server decide".
 */
function shouldAutoRemoveFinished() {
  const settings = getData().settings;
  if (!settings) return false;
  return settings.removeFinishedFromQueue !== false;
}

/**
 * Drop one finished episode from the fixed「播客」playlist.
 *
 * Never touches the track the host is still pointing at while it plays — that
 * would pull the row out from under an active session. Failures stay silent:
 * the episode is already marked finished, so「移除已听完」can finish the job.
 */
async function autoRemoveFinished(songId) {
  if (!shouldAutoRemoveFinished()) return;
  const id = Number(songId);
  if (!Number.isFinite(id) || id <= 0) return;
  const snap = Playback.get();
  // Still actively playing this id — wait for ended / track-change cleanup.
  if (snap.phase === "playing" && Number(Playback.currentSongId(snap)) === id) return;
  const queued = (getData().queueSongs || []).find((s) => Number(s && s.id) === id);
  if (!queued) return;
  if (keepManualUncompletedOnEnded(id, queued.feedUrl, queued.guid)) return;
  // dropCurrentIfMissing: finished row is often still host current_song; without
  // this flag live-queue rebuild refuses to touch it and the bar keeps the row.
  await removeSongs([id], { quiet: true, dropCurrentIfMissing: true }).catch(() => {});
}


/**
 * Songs that started playing after an explicit「取消已听完」.
 * While the player is still on the ended state from before that cancel,
 * later ended writes must not mark the episode finished again.
 * A replay (phase playing) clears this hold, so the next real finish can.
 */
const playedSinceManualUncomplete = new Set();

function itemManualUncompleted(item) {
  if (!item) return false;
  if (item.manualUncompleted === true) return true;
  return !!(item.progress && item.progress.manualUncompleted === true);
}

function storedManualUncompleted(songId, feedUrl, guid) {
  const data = getData();
  const id = Number(songId);
  const key = episodeKey(feedUrl, guid);
  const lists = [data.queueSongs, data.history, data.recent, data.episodes, data.favorites];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item) continue;
      const sameSong =
        Number.isFinite(id) &&
        id > 0 &&
        ((item.id != null && Number(item.id) === id) ||
          (item.songId != null && Number(item.songId) === id));
      const sameEp = !!key && episodeKey(item.feedUrl, item.guid) === key;
      if (!sameSong && !sameEp) continue;
      if (itemManualUncompleted(item)) return true;
    }
  }
  return false;
}

function notePlayingAfterManualUncomplete(snap) {
  if (!snap || snap.phase !== "playing") return;
  const id = Playback.currentSongId(snap);
  if (id == null) return;
  const cur = snap.current || {};
  if (storedManualUncompleted(id, cur.feedUrl, cur.guid)) {
    playedSinceManualUncomplete.add(Number(id));
  }
}

function keepManualUncompletedOnEnded(songId, feedUrl, guid) {
  if (!storedManualUncompleted(songId, feedUrl, guid)) return false;
  const id = Number(songId);
  if (Number.isFinite(id) && playedSinceManualUncomplete.has(id)) return false;
  return true;
}

function forgetPlayedSinceManualUncomplete(songId) {
  const id = Number(songId);
  if (Number.isFinite(id)) playedSinceManualUncomplete.delete(id);
}

/** Mark a「播客」row completed in local state. */
function markQueueSongCompleted(songId) {
  const id = Number(songId);
  if (!Number.isFinite(id) || id <= 0) return;
  const songs = getData().queueSongs || [];
  let changed = false;
  const next = songs.map((s) => {
    if (!s || Number(s.id) !== id) return s;
    if (s.progress && s.progress.manualUncompleted === true && !playedSinceManualUncomplete.has(id)) return s;
    if (s.progress && s.progress.completed) return s;
    changed = true;
    return {
      ...s,
      progress: {
        ...(s.progress || {}),
        completed: true,
        manualUncompleted: false,
      },
    };
  });
  if (changed) {
    patch({ queueSongs: next });
    notifyQueueViews();
  }
}

/**
 * Persist mid-track progress when leaving a song (next/prev/auto-advance).
 * Host「上一曲」first restarts at 0 — without this, the just-heard position is
 * never written and a later resume jumps back to the older bookmark.
 * @returns {Promise<boolean>}
 */
export async function flushLeavingTrackProgress(prevId, prevCurrent, prevPos, prevDur) {
  if (prevId == null) return false;
  let pos = Number(prevPos);
  // Host prev-restart reports ~0 on leave — use the latched mid-track sample.
  // A bare near-0 leave without a latch must not write (would look like rewind).
  if (!Number.isFinite(pos) || pos < HOST_PREV_RESTART_TO_SEC) {
    if (
      hostPrevRestartLeavePos &&
      Number(hostPrevRestartLeavePos.songId) === Number(prevId)
    ) {
      pos = Number(hostPrevRestartLeavePos.pos);
    } else {
      return false;
    }
  }
  if (!Number.isFinite(pos) || !(pos > 0)) return false;

  const song = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(prevId));
  // Latest semantics: the position where playback actually left is authoritative.
  // Never floor it with an old queue-row bookmark or session high-water — those
  // may be completed/stale or predate an explicit rewind. The near-zero latch
  // above is only a fallback when the host reports a restart at 0.
  if (!Number.isFinite(pos) || !(pos > 0)) return false;

  const feedUrl = (prevCurrent && prevCurrent.feedUrl) || (song && song.feedUrl) || "";
  const guid = (prevCurrent && prevCurrent.guid) || (song && song.guid) || "";
  if (!feedUrl || !guid) return false;

  const epDur =
    (prevCurrent && typeof prevCurrent.durationSec === "number" && prevCurrent.durationSec > 0
      ? prevCurrent.durationSec
      : null) ||
    (typeof prevDur === "number" && prevDur > 0 ? prevDur : null) ||
    (song && typeof song.durationSec === "number" && song.durationSec > 0 ? song.durationSec : null) ||
    (song && typeof song.duration === "number" && song.duration > 0 ? song.duration : null) ||
    (song && song.progress && song.progress.durationSec) ||
    null;

  // Patch memory first so maybeResume on another track cannot race past us,
  // then await the server write (latest position — never seek:true here).
  patchQueueSongProgress(prevId, pos, epDur);
  try {
    adoptSavedProgress(
      feedUrl,
      guid,
      await api.saveProgress({
        feedUrl,
        guid,
        positionSec: pos,
        durationSec: epDur || undefined,
        lastSongId: prevId,
        lastPlayedAt: Date.now(),
      })
    );
  } catch (_) {
    /* best-effort */
  }
  if (
    hostPrevRestartLeavePos &&
    Number(hostPrevRestartLeavePos.songId) === Number(prevId)
  ) {
    hostPrevRestartLeavePos = null;
  }
  return true;
}

/**
 * Capture the leaving episode before ANY play request mutates Playback.current.
 * beginPrepare() overwrites current as well as beginPlayRequest(), so a flush
 * placed only after prepare loses A (or writes A's clock under B's bookmark).
 */
async function flushCurrentTrackBeforeSwitch(targetSongId) {
  const leaving = Playback.get();
  const leaveId = Playback.currentSongId(leaving);
  if (leaveId == null) return false;
  if (targetSongId != null && Number(leaveId) === Number(targetSongId)) return false;
  const cur = leaving.current;
  if (!cur || !cur.feedUrl || !cur.guid) return false;
  const leavePos =
    leaving.phase === "playing" ? Playback.livePositionSec(leaving) : leaving.positionSec;
  return flushLeavingTrackProgress(leaveId, cur, leavePos, leaving.durationSec);
}

/**
 * Host often auto-advances without an `ended` phase. If the previous track was
 * already near its end, mark it completed. Playlist membership is unchanged.
 */
async function completePreviousIfNearEnd(prevId, prevCurrent, prevPos, prevDur) {
  if (prevId == null) return;
  const song = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(prevId));
  if (!song) return;
  const latched =
    hostPrevRestartLeavePos && Number(hostPrevRestartLeavePos.songId) === Number(prevId)
      ? Number(hostPrevRestartLeavePos.pos)
      : 0;
  const pos = Math.max(Number(prevPos) || 0, latched || 0);
  const epDur =
    (typeof song.duration === "number" && song.duration > 0 ? song.duration : null) ||
    (typeof song.durationSec === "number" && song.durationSec > 0 ? song.durationSec : null);
  // Prefer host prevDur when it is the real (often shorter) file length.
  const healed = effectiveProgress(
    {
      ...(song.progress || {}),
      positionSec: pos,
      durationSec:
        (typeof prevDur === "number" && prevDur > 0 ? prevDur : null) ||
        (song.progress && song.progress.durationSec) ||
        null,
    },
    epDur
  );
  const dur = healed && healed.durationSec != null ? healed.durationSec : epDur || prevDur;
  // Only mark completed when position is actually near the end — never sticky-only.
  if (!isNearEnd(pos, dur)) return;

  const feedUrl = (prevCurrent && prevCurrent.feedUrl) || song.feedUrl;
  const guid = (prevCurrent && prevCurrent.guid) || song.guid;
  if (keepManualUncompletedOnEnded(prevId, feedUrl, guid)) return;
  if (feedUrl && guid) {
    api
      .saveProgress({
        feedUrl,
        guid,
        positionSec: dur && dur > 0 ? dur : pos,
        durationSec: dur,
        completed: true,
        lastSongId: prevId,
        lastPlayedAt: Date.now(),
      })
      .then((r) => adoptSavedProgress(feedUrl, guid, r))
      .catch(() => {});
  }
  markQueueSongCompleted(prevId);
  void autoRemoveFinished(prevId);
}

/** Auto-advance / host next: seek saved mid-progress (playEpisode does its own seek). */
let lastAutoResumeSongId = null;
/** Prevents overlapping auto-resume attempts for the same songId. */
let autoResumeInFlight = null;
/**
 * While playEpisode is mid flight (setQueue → seek), block track-change auto-resume
 * for the same song without claiming lastAutoResumeSongId (that claim used to
 * survive a failed first seek and block the fallback path).
 */
let playEpisodeResumeGuard = null;
const AUTO_RESUME_RETRY = 5;
const AUTO_RESUME_GAP_MS = 400;
/** A resumed same-track player already within this slack of the bookmark needs no seek. */
const RESUME_SEEK_SKIP_SLACK_SEC = 3;
/** Outro-skip latch: do not re-fire seek-to-tail for the same songId. */
let skipOutroFiredFor = null;
/**
 * Host mid-track「上一曲」restarts the same song (music near-start rule).
 *
 * Promote to previous ONLY when backend sets uiPrevPromoteNeed (skip→same-play).
 * Empirically (0.7.5–0.7.6 logs): blind mid→0 promote — immediate or delayed —
 * steals「下一首」because the host often emits same-song ~0 before next lands,
 * and cancel_next did not fire (queue/order/timing). Progress on mid→0 is kept.
 *
 * After a real promote A@~0 → previous(A), bounce-hold re-asserts play(previous)
 * if the host snaps back to A.
 */
const HOST_PREV_RESTART_FROM_SEC = 8;
const HOST_PREV_RESTART_TO_SEC = 2.5;
const HOST_PREV_PROMOTE_HOLD_MS = 5000;
const HOST_POS_TRAIL_MS = 1500;
const UI_PREV_PROMOTE_DIAG_MAX = 24;
let hostPrevPromoteFromId = null;
let hostPrevPromoteToId = null;
let hostPrevPromoteAt = 0;
/** Mid-track position latched when playhead jumps mid→~0 (prev restart or scrub). */
let hostPrevRestartLeavePos = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let scrubToStartTimer = null;
/** @type {{ songId: number, st: object, leavePos: number, timer: ReturnType<typeof setTimeout> } | null} */
let pendingPrevPromote = null;
/** @type {{ at: number, songId: number, note: string, detail?: Record<string, unknown> }[]} */
const uiPrevPromoteDiag = [];
/** @type {{ id: number, pos: number, t: number }[]} */
let hostPosTrail = [];

function pushUiPrevPromoteDiag(songId, note, detail) {
  const id = Number(songId);
  const entry = {
    at: Date.now(),
    songId: Number.isFinite(id) ? id : 0,
    note: String(note || ""),
    detail: detail && typeof detail === "object" ? detail : undefined,
  };
  uiPrevPromoteDiag.push(entry);
  while (uiPrevPromoteDiag.length > UI_PREV_PROMOTE_DIAG_MAX) uiPrevPromoteDiag.shift();
  if (api.clientLog) {
    const extra = entry.detail ? ` ${JSON.stringify(entry.detail)}` : "";
    api.clientLog(`prevPromote ${entry.note} songId=${entry.songId}${extra}`).catch(() => {});
  }
}

/** Recent UI prev-promote decisions (tests + debugging). */
export function getUiPrevPromoteDiag() {
  return uiPrevPromoteDiag.slice();
}

function clearPendingPrevPromote(reason, songId) {
  if (!pendingPrevPromote) return false;
  const id = pendingPrevPromote.songId;
  clearTimeout(pendingPrevPromote.timer);
  pendingPrevPromote = null;
  if (reason) pushUiPrevPromoteDiag(songId != null ? songId : id, reason);
  return true;
}

/** @param {unknown} st */
export function queueIdsFromHostState(st) {
  if (!st || typeof st !== "object") return [];
  const raw = st.queue || st.songs || st.song_ids || st.songIds;
  if (!Array.isArray(raw)) return [];
  const ids = [];
  for (const item of raw) {
    if (typeof item === "number" && Number.isFinite(item) && item > 0) {
      ids.push(item);
      continue;
    }
    if (item && typeof item === "object") {
      const n = Number(item.id != null ? item.id : item.songId);
      if (Number.isFinite(n) && n > 0) ids.push(n);
    }
  }
  return ids;
}

/** @param {number[]} queue @param {number} currentId */
export function previousSongIdInQueue(queue, currentId) {
  const ids = Array.isArray(queue) ? queue : [];
  const cur = Number(currentId);
  if (!Number.isFinite(cur) || cur <= 0) return null;
  let idx = -1;
  for (let i = 0; i < ids.length; i++) {
    if (Number(ids[i]) === cur) idx = i;
  }
  if (idx <= 0) return null;
  const prev = Number(ids[idx - 1]);
  return Number.isFinite(prev) && prev > 0 ? prev : null;
}

/** @param {number[]} queue @param {number} currentId */
export function nextSongIdInQueue(queue, currentId) {
  const ids = Array.isArray(queue) ? queue : [];
  const cur = Number(currentId);
  if (!Number.isFinite(cur) || cur <= 0) return null;
  let idx = -1;
  for (let i = 0; i < ids.length; i++) {
    if (Number(ids[i]) === cur) idx = i;
  }
  if (idx < 0 || idx >= ids.length - 1) return null;
  const next = Number(ids[idx + 1]);
  return Number.isFinite(next) && next > 0 ? next : null;
}

function hostPrevPromoteActive(now = Date.now()) {
  return (
    hostPrevPromoteFromId != null &&
    hostPrevPromoteToId != null &&
    now - hostPrevPromoteAt >= 0 &&
    now - hostPrevPromoteAt < HOST_PREV_PROMOTE_HOLD_MS
  );
}

/**
 * True when a track change looks like landing on the previous item after a
 * near-0 restart (backend promote or host already moved) — arm bounce-hold.
 */
export function shouldArmHostPrevBounceHold({ fromId, toId, fromPos, queue } = {}) {
  if (fromId == null || toId == null) return false;
  if (Number(fromId) === Number(toId)) return false;
  if (!(Number(fromPos) < HOST_PREV_RESTART_TO_SEC)) return false;
  const pred = previousSongIdInQueue(queue, fromId);
  return pred != null && Number(pred) === Number(toId);
}

/** Record a host playhead sample for scrub-vs-prev detection. */
export function pushHostPosTrail(songId, pos, now = Date.now()) {
  const id = Number(songId);
  const p = Number(pos);
  if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(p) || p < 0) return;
  // Forward motion is normal playback — drop same-song history so a later
  // mid→0 jump is not mistaken for a multi-step scrub.
  const lastSame = [...hostPosTrail].reverse().find((s) => s.id === id);
  if (lastSame && p > lastSame.pos + 1.5) {
    hostPosTrail = hostPosTrail.filter((s) => s.id !== id);
  }
  hostPosTrail.push({ id, pos: p, t: now });
  while (
    hostPosTrail.length > 16 ||
    (hostPosTrail[0] && now - hostPosTrail[0].t > HOST_POS_TRAIL_MS)
  ) {
    hostPosTrail.shift();
  }
}

/**
 * True when recent same-song samples form a descending chain ending near 0
 * (seek-bar scrub). A host「上一曲」restart is typically a 2-point mid→0 jump.
 */
export function hostPosTrailSuggestsScrub(songId, _fromPos, toPos, now = Date.now()) {
  const id = Number(songId);
  const to = Number(toPos);
  if (!Number.isFinite(id) || !Number.isFinite(to)) return false;
  if (!(to < HOST_PREV_RESTART_TO_SEC)) return false;
  const samples = hostPosTrail.filter((s) => s.id === id && now - s.t <= HOST_POS_TRAIL_MS);
  // Single jump mid→0 usually leaves 2 points after forward-clear; scrubs leave more.
  if (samples.length < 3) return false;
  let maxPos = 0;
  let descents = 0;
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].pos > maxPos) maxPos = samples[i].pos;
    if (i > 0 && samples[i].pos < samples[i - 1].pos - 1) descents += 1;
  }
  return maxPos >= HOST_PREV_RESTART_FROM_SEC && descents >= 2;
}

function armHostPrevBounceHold(fromId, toId) {
  hostPrevPromoteFromId = Number(fromId);
  hostPrevPromoteToId = Number(toId);
  hostPrevPromoteAt = Date.now();
  if (Number(lastAutoResumeSongId) === Number(fromId)) lastAutoResumeSongId = null;
}

function clearHostPrevBounceHold() {
  hostPrevPromoteFromId = null;
  hostPrevPromoteToId = null;
  hostPrevPromoteAt = 0;
}

function resolveQueueIds(st) {
  let queue = queueIdsFromHostState(st);
  if (!queue.length) {
    queue = (getData().queueSongs || [])
      .map((s) => Number(s && s.id))
      .filter((n) => Number.isFinite(n) && n > 0);
  }
  return queue;
}

/** Resolve previous id and Host.play it; ack backend one-shot flag when present. */
export async function promoteHostPrevFromRestart(songId, st, reason = "promote") {
  const id = Number(songId);
  if (!Number.isFinite(id) || id <= 0) return false;
  if (playEpisodeResumeGuard != null) return false;
  if (hostPrevPromoteActive() && Number(hostPrevPromoteFromId) === id) return false;
  const queue = resolveQueueIds(st);
  const prev = previousSongIdInQueue(queue, id);
  if (prev == null || Number(prev) === id) {
    pushUiPrevPromoteDiag(id, "no_previous", { reason });
    return false;
  }
  clearPendingPrevPromote();
  armHostPrevBounceHold(id, prev);
  try {
    await Host.play(prev);
  } catch (_) {
    pushUiPrevPromoteDiag(id, "play_threw", { reason, prevId: prev });
    return false;
  }
  pushUiPrevPromoteDiag(id, reason, { prevId: prev });
  if (api.ackUiPrevPromote) {
    api.ackUiPrevPromote(id).catch(() => {});
  }
  return true;
}

async function peekUiPrevPromoteNeedFor(songId) {
  try {
    const s = await api.status();
    const need = s && s.uiPrevPromoteNeed ? s.uiPrevPromoteNeed : null;
    if (need && Number(need.songId) === Number(songId)) return need;
  } catch (_) {
    /* ignore */
  }
  return null;
}

/**
 * Track change A→B: drop any pending mid→0 promote for A (next or prev won),
 * and clear bounce-hold when landing on next(A) so we do not yank next back.
 */
export function onHostTrackChangeForPrevPromote(fromId, toId, st) {
  if (fromId == null || toId == null) return;
  if (Number(fromId) === Number(toId)) return;
  if (pendingPrevPromote && Number(pendingPrevPromote.songId) === Number(fromId)) {
    const queue = resolveQueueIds(st);
    const succ = nextSongIdInQueue(queue, fromId);
    const note =
      succ != null && Number(succ) === Number(toId) ? "cancel_next" : "cancel_track_change";
    clearPendingPrevPromote(note, fromId);
  }
  const queue = resolveQueueIds(st);
  const succ = nextSongIdInQueue(queue, fromId);
  if (succ != null && Number(succ) === Number(toId)) {
    if (
      hostPrevPromoteActive() &&
      Number(hostPrevPromoteFromId) === Number(fromId)
    ) {
      clearHostPrevBounceHold();
      pushUiPrevPromoteDiag(fromId, "clear_hold_on_next", { toId });
    }
  }
}

/**
 * Playhead jumped mid→~0: persist mid progress. Promote ONLY on backend
 * uiPrevPromoteNeed. Blind delayed promote stole「下一首」in production logs
 * (ack without cancel_next). Scrub trails may seek-write 0.
 */
function noteSameSongSeekToStart(songId, prevPos, nextPos, st) {
  if (songId == null) return;
  const leavePos = Math.max(
    Number(prevPos) || 0,
    progressHighWaterSec(songId)
  );
  if (!(leavePos >= HOST_PREV_RESTART_FROM_SEC)) return;
  if (!(Number(nextPos) < HOST_PREV_RESTART_TO_SEC)) return;
  hostPrevRestartLeavePos = { songId: Number(songId), pos: leavePos };
  void flushProgress({ positionSec: leavePos, force: true });
  patchQueueSongProgress(songId, leavePos, Playback.get().durationSec);

  const id = Number(songId);
  const scrubLike = hostPosTrailSuggestsScrub(id, leavePos, nextPos);
  pushUiPrevPromoteDiag(id, "mid_to_start", {
    leavePos,
    nextPos: Number(nextPos),
    scrubLike,
  });

  // Never arm blind delayed promote — only backend need.
  clearPendingPrevPromote();
  void (async () => {
    if (await peekUiPrevPromoteNeedFor(id)) {
      await promoteHostPrevFromRestart(id, st, "need");
      return;
    }
    pushUiPrevPromoteDiag(id, "no_need_skip_promote", { scrubLike });
    if (!scrubLike) return;
    if (scrubToStartTimer) clearTimeout(scrubToStartTimer);
    scrubToStartTimer = setTimeout(() => {
      scrubToStartTimer = null;
      const snap = Playback.get();
      if (Number(Playback.currentSongId(snap)) !== id) return;
      const live =
        snap.phase === "playing" ? Playback.livePositionSec(snap) : snap.positionSec;
      if (!(Number(live) < HOST_PREV_RESTART_TO_SEC)) return;
      void flushProgress({ positionSec: 0, seek: true, force: true });
      if (
        hostPrevRestartLeavePos &&
        Number(hostPrevRestartLeavePos.songId) === id
      ) {
        hostPrevRestartLeavePos = null;
      }
    }, 450);
  })();
}

/**
 * While a prev-promotion is held, re-assert play(previous) if the host snaps
 * back to the restarted song (seen in logs: 13472 → 13471 → 13472 within ~4s).
 */
async function maybeHoldHostPrevPromotion(currentId) {
  if (!hostPrevPromoteActive() || currentId == null) return false;
  if (Number(currentId) !== Number(hostPrevPromoteFromId)) return false;
  try {
    await Host.play(hostPrevPromoteToId);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Seek to an explicit second (chapter jump / startAtSec). Shares the resume
 * hold / progress write path with bookmark seeks.
 * @returns {Promise<number|null>}
 */
async function seekToExplicitSec(songId, sec, ctx, opts = {}) {
  const target = Number(sec);
  if (!Number.isFinite(target) || target < 0) return null;
  const resumeSec = target;
  const retries = opts.retries != null ? opts.retries : 1;
  const gapMs = opts.gapMs != null ? opts.gapMs : 0;
  let landed = false;
  let didSeek = false;
  for (let i = 0; i < retries; i++) {
    if (opts.requireCurrent !== false && Number(Playback.currentSongId()) !== Number(songId)) {
      if (retries === 1) return null;
      if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
      try {
        Playback.applyHostState(await Host.getState());
      } catch (_) {
        /* retry */
      }
      continue;
    }
    if (!didSeek) {
      let seekOk = false;
      try {
        await Host.seek(resumeSec);
        seekOk = true;
      } catch (_) {
        /* retry later */
      }
      if (!seekOk) {
        if (retries === 1) break;
        if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
        continue;
      }
      didSeek = true;
      Playback.holdResumeProgress(songId, resumeSec);
      patchQueueSongProgress(songId, resumeSec, (ctx && ctx.durationSec) || null);
      const snap = Playback.get();
      Playback.setPhase(snap.phase === "playing" ? "playing" : snap.phase || "paused", {
        positionSec: resumeSec,
      });
      if (retries === 1) {
        landed = true;
        break;
      }
    }
    if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
    try {
      const st = await Host.getState();
      const curId = st && st.current_song && st.current_song.id;
      if (curId != null && Number(curId) !== Number(songId)) continue;
      const t = st && typeof st.current_time === "number" ? st.current_time : 0;
      if (t >= resumeSec - 3) {
        landed = true;
        break;
      }
      if (didSeek && t < 5) didSeek = false;
      else if (didSeek && i === retries - 1) landed = true;
    } catch (_) {
      /* retry */
    }
  }
  if (!landed) {
    if (opts.warnOnFail) notify(`已开始播放，但跳转到进度失败`, "warn");
    return null;
  }
  lastAutoResumeSongId = songId;
  if (ctx && ctx.feedUrl && ctx.guid) {
    // Explicit chapter jump uses seek so an older completed mark can clear.
    api
      .saveProgress({
        feedUrl: ctx.feedUrl,
        guid: ctx.guid,
        positionSec: resumeSec,
        durationSec: ctx.durationSec || undefined,
        completed: false,
        lastSongId: songId,
        lastPlayedAt: Date.now(),
        seek: true,
      })
        .then((r) => adoptSavedProgress(ctx.feedUrl, ctx.guid, r))
      .catch(() => {});
  }
  return resumeSec;
}

/**
 * Explicit jump on the episode currently pointed at by the host (chapter /
 * timestamp click). This is a user seek, not automatic playback accounting, so
 * it writes mode=seek even while paused and may deliberately move backwards.
 */
export async function seekCurrentEpisodeTo(sec, ctx = {}) {
  const snap = Playback.get();
  const songId = Playback.currentSongId(snap);
  if (songId == null) return null;
  const cur = snap.current || {};
  return seekToExplicitSec(
    songId,
    sec,
    {
      feedUrl: ctx.feedUrl || cur.feedUrl || "",
      guid: ctx.guid || cur.guid || "",
      durationSec: ctx.durationSec || cur.durationSec || snap.durationSec || null,
    },
    { warnOnFail: true }
  );
}

/**
 * Seek to a saved bookmark after play has started.
 * @returns {Promise<number|null>} landed resume seconds, or null
 */
async function seekToResumeBookmark(songId, ep, ctx, opts = {}) {
  const plan = opts.plan || (await resolveResumeSeekDetail(ep, songId, ctx));
  const resumeSec = plan.sec;
  if (resumeSec == null) return null;
  const retries = opts.retries != null ? opts.retries : 1;
  const gapMs = opts.gapMs != null ? opts.gapMs : 0;
  let landed = false;
  /** After one successful Host.seek, only poll — re-seeking causes a double jump. */
  let didSeek = false;
  for (let i = 0; i < retries; i++) {
    if (opts.requireCurrent !== false && Number(Playback.currentSongId()) !== Number(songId)) {
      // Host may still be switching tracks — wait and retry instead of giving up.
      if (retries === 1) return null;
      if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
      try {
        Playback.applyHostState(await Host.getState());
      } catch (_) {
        /* retry */
      }
      continue;
    }
    if (!didSeek) {
      let seekOk = false;
      try {
        await Host.seek(resumeSec);
        seekOk = true;
      } catch (_) {
        /* retry later */
      }
      if (!seekOk) {
        if (retries === 1) break;
        if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
        continue;
      }
      didSeek = true;
      Playback.holdResumeProgress(songId, resumeSec);
      patchQueueSongProgress(songId, resumeSec, (ctx && ctx.durationSec) || null);
      const snap = Playback.get();
      Playback.setPhase(snap.phase === "playing" ? "playing" : snap.phase || "paused", {
        positionSec: resumeSec,
      });
      if (retries === 1) {
        landed = true;
        break;
      }
    }
    if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
    try {
      const st = await Host.getState();
      const curId = st && st.current_song && st.current_song.id;
      if (curId != null && Number(curId) !== Number(songId)) {
        // Wrong track still — keep retrying until exhausted.
        continue;
      }
      const t = st && typeof st.current_time === "number" ? st.current_time : 0;
      if (t >= resumeSec - 3) {
        landed = true;
        break;
      }
      // Host ignored the seek (still near 0) — allow exactly one more seek.
      if (didSeek && t < 5) didSeek = false;
      else if (didSeek && i === retries - 1) landed = true;
    } catch (_) {
      /* retry */
    }
  }
  if (!landed) {
    if (opts.warnOnFail) {
      notify(`已开始播放，但跳转到进度失败`, "warn");
    }
    return null;
  }
  lastAutoResumeSongId = songId;
  // Skip-intro is not a resume — don't say「继续」.
  notify(
    plan.kind === "intro"
      ? `已跳过片头，从 ${fmtSec(resumeSec)} 开始`
      : `已从 ${fmtSec(resumeSec)} 继续`,
    "ok"
  );
  if (ctx && ctx.feedUrl && ctx.guid) {
    // Confirm landed bookmark only — not seek:true (that clears「已听完」).
    api
      .saveProgress({
        feedUrl: ctx.feedUrl,
        guid: ctx.guid,
        positionSec: resumeSec,
        durationSec: ctx.durationSec || undefined,
        lastSongId: songId,
        lastPlayedAt: Date.now(),
      })
        .then((r) => adoptSavedProgress(ctx.feedUrl, ctx.guid, r))
      .catch(() => {});
  }
  return resumeSec;
}

async function maybeResumeAfterTrackChange(songId) {
  if (songId == null) return;
  const snap0 = Playback.get();
  // playEpisode owns seek while a deliberate play request is in flight.
  // Guard is set for the *requested* id — also block resumes of the leftover
  // previous track that host still reports before setQueue settles.
  if (snap0.phase === "play_request" || snap0.phase === "preparing") return;
  if (playEpisodeResumeGuard != null) return;
  if (Number(lastAutoResumeSongId) === Number(songId)) return;
  if (Number(autoResumeInFlight) === Number(songId)) return;
  // Host is still finishing a mid-track prev restart of this song — do not
  // seek-intro / resume it while we are promoting to the previous episode.
  if (hostPrevPromoteActive() && Number(hostPrevPromoteFromId) === Number(songId)) return;
  autoResumeInFlight = songId;

  try {
    // Host often ignores seek until the new track has buffered — wait, then retry.
    await new Promise((r) => setTimeout(r, 500));
    if (Number(Playback.currentSongId()) !== Number(songId)) return;

    hydrateCurrentIdentityFromLists();
    const cur = Playback.get().current || {};
    const queueSong = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(songId));
    const ctx = {
      feedUrl: cur.feedUrl,
      guid: cur.guid,
      durationSec: cur.durationSec,
    };
    const plan = await resolveResumePlan({ progress: null, durationSec: cur.durationSec }, songId, ctx);
    const resumeSec = plan.resumeSec;
    if (resumeSec == null) {
      // Only claim "done" when we had enough identity to decide there is no bookmark.
      if ((cur.feedUrl && cur.guid) || (queueSong && queueSong.progress)) {
        lastAutoResumeSongId = songId;
      }
      //「播客」queue auto-advanced onto an episode already「已听完」: it starts from
      // 0, so this is a replay — clear completed (P2). playEpisode claims
      // lastAutoResumeSongId before it plays, so its own start never lands here.
      if (plan.finished && ctx.feedUrl && ctx.guid) {
        await clearCompletedForRelisten(songId, ctx.feedUrl, ctx.guid, ctx.durationSec);
      }
      return;
    }

    const landed = await seekToResumeBookmark(songId, { progress: null }, ctx, {
      retries: AUTO_RESUME_RETRY,
      gapMs: AUTO_RESUME_GAP_MS,
    });
    // Seek failed after retries — leave unclaimed so a later state change can retry.
    if (landed == null && Number(lastAutoResumeSongId) === Number(songId)) {
      /* seekToResumeBookmark only claims on success */
    }
  } finally {
    if (Number(autoResumeInFlight) === Number(songId)) autoResumeInFlight = null;
  }
}

/**
 * Progress body written when outro-skip fires.
 * Intentionally omits `seek: true` — that flag clears completed on the server.
 */
export function skipOutroProgressBody({ feedUrl, guid, durationSec, songId }) {
  return {
    feedUrl,
    guid,
    positionSec: durationSec,
    durationSec,
    completed: true,
    lastSongId: songId,
    lastPlayedAt: Date.now(),
  };
}

/** Test-only: clear the outro-skip latch. */
export function __resetSkipOutroForTests() {
  skipOutroFiredFor = null;
}

/**
 * If the live position is inside the configured outro window, seek to the
 * tail and mark completed. Must NOT use flushProgress({ seek: true }) — that
 * path clears completed. Latch by songId so the 8s tick cannot re-fire.
 */
async function maybeFireSkipOutro() {
  const snap = Playback.get();
  if (snap.phase !== "playing" && snap.phase !== "paused") return;
  const cur = snap.current;
  if (!cur || !cur.feedUrl || !cur.guid) return;
  const songId = Playback.currentSongId(snap);
  if (songId == null) return;
  if (
    cur.songId != null &&
    snap.hostSongId != null &&
    Number(cur.songId) !== Number(snap.hostSongId)
  ) {
    return;
  }

  // Clear the latch when the track changes, or when the playhead rewound
  // outside the outro window (user scrubbed back).
  if (skipOutroFiredFor != null && Number(skipOutroFiredFor) !== Number(songId)) {
    skipOutroFiredFor = null;
  }

  const { skipOutroSec } = peekSkipSettingsFor(cur, cur);
  if (!(skipOutroSec > 0)) return;

  const durationSec =
    (typeof cur.durationSec === "number" && cur.durationSec > 0 ? cur.durationSec : null) ||
    (typeof snap.durationSec === "number" && snap.durationSec > 0 ? snap.durationSec : null);
  if (!(durationSec > 0)) return;

  const pos = snap.phase === "playing" ? Playback.livePositionSec(snap) : snap.positionSec;
  if (
    skipOutroFiredFor != null &&
    Number(skipOutroFiredFor) === Number(songId) &&
    durationSec - Number(pos) > skipOutroSec
  ) {
    // User scrubbed back out of the outro — allow a later re-fire.
    skipOutroFiredFor = null;
  }

  if (
    !shouldSkipOutro({
      positionSec: pos,
      durationSec,
      skipOutroSec,
      firedSongId: skipOutroFiredFor,
      songId,
    })
  ) {
    return;
  }

  skipOutroFiredFor = Number(songId);
  const target = outroSeekSec(durationSec);
  try {
    await Host.seek(target);
  } catch (_) {
    /* host may refuse; still mark completed below */
  }
  Playback.holdResumeProgress(songId, durationSec);
  Playback.setPhase("ended", { positionSec: durationSec, durationSec });
  markQueueSongCompleted(songId);
  // Explicit completed:true — do not pass seek:true (that path clears completed).
  api
    .saveProgress(
      skipOutroProgressBody({
        feedUrl: cur.feedUrl,
        guid: cur.guid,
        durationSec,
        songId,
      })
    )
    .then((r) => adoptSavedProgress(cur.feedUrl, cur.guid, r))
    .catch(() => {});
}

export function startProgressTracking() {
  if (!caps.available || !caps.hasPlayer) return () => {};
  let off = null;
  try {
    off = Host.onStateChange((st) => {
      const before = Playback.get();
      const prevId = Playback.currentSongId(before);
      // Prefer the extrapolated clock — host snapshots are sparse and often lag.
      // Also keep a high-water mark so a stale pause snap cannot shrink leave-flush.
      const liveBefore = Playback.estimatedPlayingPositionSec(before);
      const actualPrevPos = Math.max(liveBefore || 0, before.positionSec || 0);
      const prevPos = Math.max(
        actualPrevPos,
        progressHighWaterSec(prevId)
      );
      noteProgressHighWater(prevId, prevPos);
      const prevDur = before.durationSec;
      const prevCurrent = before.current ? { ...before.current } : null;

      Playback.applyHostState(st);
      hydrateCurrentIdentityFromLists();
      const snap = Playback.get();
      notePlayingAfterManualUncomplete(snap);
      const nextId = Playback.currentSongId(snap);
      const rawNextPos =
        typeof st.current_time === "number"
          ? st.current_time
          : typeof st.currentTime === "number"
            ? st.currentTime
            : snap.positionSec;
      // When applyHostState rejected a stale track-swap clock, keep the
      // stale raw number out of scrub detection and progress writes.
      const nextPos = snap.hostClockTrusted ? Number(rawNextPos) : snap.positionSec;

      // Scrub detection must follow host-reported times, not extrapolated live
      // (re-pushing live high-water after a lower host tick looks like "forward"
      // and clears the descending trail).
      const hostTrailPrev =
        before.phase === "playing" ? before.positionSec : prevPos;
      if (prevId != null && Number.isFinite(Number(hostTrailPrev))) {
        pushHostPosTrail(prevId, hostTrailPrev);
      }
      if (nextId != null && Number.isFinite(nextPos)) {
        pushHostPosTrail(nextId, nextPos);
      }

      // Same song mid→~0: save mid progress; promote previous on non-scrub jumps.
      if (prevId != null && nextId != null && Number(prevId) === Number(nextId)) {
        noteSameSongSeekToStart(nextId, prevPos, nextPos, st);
      }
      if (prevId != null && nextId != null && Number(prevId) !== Number(nextId)) {
        // Cancel delayed prev-promote when this is host「下一首」(A→next(A)).
        onHostTrackChangeForPrevPromote(prevId, nextId, st);
        let queue = resolveQueueIds(st);
        if (
          shouldArmHostPrevBounceHold({
            fromId: prevId,
            toId: nextId,
            fromPos: prevPos,
            queue,
          })
        ) {
          armHostPrevBounceHold(prevId, nextId);
        }
        skipOutroFiredFor = null;
        const leaveId = prevId;
        const leaveCurrent = prevCurrent;
        const leavePos = actualPrevPos;
        const leaveDur = prevDur;
        const resumeId = nextId;
        void (async () => {
          await flushLeavingTrackProgress(leaveId, leaveCurrent, leavePos, leaveDur);
          await completePreviousIfNearEnd(leaveId, leaveCurrent, leavePos, leaveDur);
          void maybeResumeAfterTrackChange(resumeId);
        })();
      }
      // Host may finish its restart after we already switched — hold previous.
      if (nextId != null) void maybeHoldHostPrevPromotion(nextId);
      if (snap.phase === "ended") {
        const endedId = Playback.currentSongId(snap);
        const endedCur = snap.current || {};
        if (!keepManualUncompletedOnEnded(endedId, endedCur.feedUrl, endedCur.guid)) {
          markQueueSongCompleted(endedId);
          // Host paused at the true tail: nothing else will fire, so clean up here.
          void autoRemoveFinished(endedId);
        }
      }
      void maybeFireSkipOutro();
      const cur = snap.current;
      if (!cur || !cur.feedUrl || !cur.guid) return;
      if (
        cur.songId != null &&
        snap.hostSongId != null &&
        Number(cur.songId) !== Number(snap.hostSongId)
      ) {
        return;
      }
      // Prefer known episode duration over host duration (host can already be on the next track).
      const durationSec =
        (typeof cur.durationSec === "number" && cur.durationSec > 0 ? cur.durationSec : null) ||
        (typeof st.duration === "number" && st.duration > 0 ? st.duration : null) ||
        snap.durationSec;
      // Write the accepted/local live point, never a raw host clock that
      // applyHostState rejected during a track swap. Floors to whole seconds in
      // progressDedupeKey so sparse duplicate ticks still coalesce.
      const pos =
        snap.phase === "playing" ? Playback.livePositionSec(snap) : snap.positionSec;
      const completed =
        snap.phase === "ended" &&
        !keepManualUncompletedOnEnded(cur.songId, cur.feedUrl, cur.guid);
      // Playing / ended only — paused host ticks on a second client would push
      // an older playhead into shared plugin storage as「最新」.
      if (!completed && snap.phase !== "playing") {
        return;
      }
      // Next/prev leaves the new track at ~0 — do not write that as latest
      // (wipes prior bookmark). Same guard as flushProgress.
      if (!completed && !(Number(pos) >= HOST_PREV_RESTART_TO_SEC)) {
        return;
      }
      const key = progressDedupeKey(cur.feedUrl, cur.guid, pos, completed);
      const now = Date.now();
      // Same as flushProgress: skip only identical keys inside the window.
      // completed:true must still write after a recent position flush.
      if (key === lastProgressDedupeKey && now - lastProgressFlush < PROGRESS_FLUSH_DEDUPE_MS) {
        return;
      }
      lastProgressFlush = now;
      lastProgressDedupeKey = key;
      // completed:true only for a genuinely ended phase. Normal latest flushes
      // omit it so the server derives completion from the new position.
      const body = {
        feedUrl: cur.feedUrl,
        guid: cur.guid,
        positionSec: pos,
        durationSec,
        lastSongId: cur.songId || undefined,
        lastPlayedAt: cur.songId ? Date.now() : undefined,
      };
      if (completed) body.completed = true;
      noteProgressHighWater(cur.songId, pos);
      patchQueueSongProgress(cur.songId, pos, durationSec);
      api
        .saveProgress(body)
        .then((r) => adoptSavedProgress(body.feedUrl, body.guid, r))
        .catch(() => {});
    });
  } catch (e) {
    notify("无法订阅播放状态：" + e, "warn");
  }

  const onVisibility = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      void resyncProgressFromHost();
    }
  };
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", onVisibility);
  }

  const flushTimer = setInterval(() => {
    const hidden =
      typeof document !== "undefined" &&
      (document.visibilityState === "hidden" || document.hidden);
    const snap = Playback.get();
    if (snap.phase !== "playing") return;
    void flushProgress();
    // Skip-outro seeks the player. Keep that on the foreground page only.
    if (!hidden) void maybeFireSkipOutro();
  }, FOREGROUND_FLUSH_INTERVAL_MS);

  // onStateChange can be sparse (some hosts only emit play/pause/seek). Read
  // the actual host position periodically so the list follows playback without
  // guessing with a wall clock. Only apply a snapshot for the same track;
  // track changes remain owned by onStateChange / resync paths.
  let hostPollInFlight = false;
  const hostSyncTimer = setInterval(() => {
    // The plugin page can stay loaded in the background while audio continues.
    // Keep reading the host clock there so progress does not freeze at the
    // position saved just before the page was hidden.
    if (!caps.available || !caps.hasPlayer || hostPollInFlight) return;
    const before = Playback.get();
    if (before.phase === "play_request" || before.phase === "preparing") return;
    const beforeId = Playback.currentSongId(before);
    if (beforeId == null) return;
    hostPollInFlight = true;
    void (async () => {
      try {
        const st = await Host.getState();
        if (!st) return;
        const cur = st.current_song != null ? st.current_song : st.currentSong;
        const hostId = cur && typeof cur.id === "number" ? cur.id : null;
        if (hostId == null || Number(hostId) !== Number(beforeId)) return;
        if (Number(Playback.currentSongId()) !== Number(beforeId)) return;
        Playback.applyHostState(st);
        hydrateCurrentIdentityFromLists();
      } catch (_) {
        /* host may be busy; next tick retries */
      } finally {
        hostPollInFlight = false;
      }
    })();
  }, HOST_SYNC_INTERVAL_MS);

  return () => {
    try {
      if (off) off();
    } catch (_) {
      /* ignore */
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
    clearInterval(flushTimer);
    clearInterval(hostSyncTimer);
  };
}

/* ------------------------------------------------------------------ */
/* reload helpers                                                      */
/* ------------------------------------------------------------------ */

/** Host GET /api/queue is complete only when ok and `songs` is an array (empty included). */
function isCompleteQueueListing(r) {
  return !!(r && r.ok === true && Array.isArray(r.songs));
}

/**
 * Apply a successful, complete host listing locally. Order and membership come
 * from the host; this never sends add/remove. Failed or incomplete reads must
 * not call this — keep the last good list.
 */
function applyHostQueueListing(r) {
  if (!isCompleteQueueListing(r)) return false;
  patch({
    queueSongs: r.songs,
    queueMeta: { playlistId: r.playlistId, playlistName: r.playlistName },
  });
  rememberListProgress(r.songs);
  repaintQueueButtonsNow();
  notifyQueueViews();
  return true;
}

export async function reloadQueue() {
  if (queueWrites.isPending()) return getData();
  const token = queueWrites.current();
  try {
    const r = await api.queue();
    if (queueWrites.isPending() || !shouldApplyQueueResponse(token, queueWrites)) {
      return getData();
    }
    if (!r || r.ok === false) {
      notify("读取「播客」列表失败（需宿主 playlists 权限）", "warn");
      return getData();
    }
    // Missing `songs` is incomplete — not a successful empty playlist.
    if (!Array.isArray(r.songs)) return getData();
    applyHostQueueListing(r);
  } catch (e) {
    if (queueWrites.isPending() || !shouldApplyQueueResponse(token, queueWrites)) {
      return getData();
    }
    notify("读取「播客」列表失败（需宿主 playlists 权限）", "warn");
  }
  return getData();
}

/**
 * Views that render「加入「播客」列表」buttons register here so the button state can
 * follow the queue without a full re-render (and therefore without the list
 * jumping under the user). Returns a disposer.
 *
 * Callbacks receive `(index, { currentSongId, queueSongs })` so already-in
 * controls can flip aria-disabled when the host's current song changes.
 */
const queueRepainters = new Set();
const queueViewListeners = new Set();

export function onQueueChange(fn) {
  if (typeof fn !== "function") return () => {};
  queueRepainters.add(fn);
  return () => queueRepainters.delete(fn);
}

/** Public entry for playback-driven membership repaints (current-song lock). */
export function refreshQueueMembershipButtons() {
  repaintQueueButtonsNow();
}

/** The queue panel registers here so mutations can re-render the list immediately. */
export function onQueueViewChange(fn) {
  if (typeof fn !== "function") return () => {};
  queueViewListeners.add(fn);
  return () => queueViewListeners.delete(fn);
}

function notifyQueueViews() {
  for (const fn of queueViewListeners) {
    try {
      fn();
    } catch (_) {
      /* ignore */
    }
  }
}

const queueRevealers = new Set();

/** The queue panel may register here; play/add must not call it (keep open/closed). */
export function onEnsureQueueVisible(fn) {
  if (typeof fn !== "function") return () => {};
  queueRevealers.add(fn);
  return () => queueRevealers.delete(fn);
}

function ensureQueueVisible() {
  for (const fn of queueRevealers) {
    try {
      fn();
    } catch (_) {
      /* ignore */
    }
  }
}

/**
 * The queue panel may register a small post-play hook (e.g. flash the row).
 * Playing no longer moves rows, so there is nothing to animate to the front.
 */
let queueAfterPlayRunner = null;

/** @param {(songId: number) => (void|Promise<void>)} fn */
export function setQueueAfterPlayRunner(fn) {
  queueAfterPlayRunner = typeof fn === "function" ? fn : null;
}

async function runQueueAfterPlay(songId) {
  if (typeof queueAfterPlayRunner !== "function") return;
  try {
    await queueAfterPlayRunner(songId);
  } catch (_) {
    /* UI feedback must not block playback */
  }
}

/**
 * After「播客」playlist membership grows, also append onto the host's live
 * play queue when that queue is already a podcast session. Otherwise the
 * player keeps the old setQueue snapshot and stops before the new tail.
 *
 * Best-effort: never fails the membership write if the host rejects append.
 *
 * @param {number[]} songIds
 * @returns {Promise<{ mirrored: number }>}
 */
export async function mirrorPodcastAddsToHostQueue(songIds) {
  const ids = (Array.isArray(songIds) ? songIds : [])
    .map(Number)
    .filter((id) => Number.isFinite(id) && id > 0);
  if (!ids.length || !caps.available || !caps.hasPlayer) return { mirrored: 0 };

  let hostState = null;
  try {
    hostState = await Host.getState();
  } catch (_) {
    return { mirrored: 0 };
  }
  const host = readHostPlayback(hostState);
  const data = getData();
  const pending = idsToAppendToLiveQueue({
    host,
    podcastPlaylistId: data.queueMeta && data.queueMeta.playlistId,
    addedSongIds: ids,
    podcastMemberIds: (data.queueSongs || [])
      .map((s) => (s && s.id != null ? Number(s.id) : NaN))
      .filter((id) => Number.isFinite(id)),
  });
  if (!pending.length) return { mirrored: 0 };
  try {
    await Host.addToHostQueue(pending);
    return { mirrored: pending.length };
  } catch (_) {
    return { mirrored: 0 };
  }
}

/**
 * After remove / reorder / clear, rebuild the live host queue from the saved
 * 「播客」list when a podcast session is active. Restores mid-track position.
 *
 * @param {{ dropCurrentIfMissing?: boolean }} [opts]
 * @returns {Promise<{ rebuilt: boolean }>}
 */
export async function rebuildHostQueueFromPodcastList(opts = {}) {
  if (
    !caps.available ||
    !caps.hasPlayer ||
    (!Host.hasSetQueue() && !Host.hasSilentQueueMutators())
  ) {
    return { rebuilt: false };
  }
  const data = getData();
  const playlistId = data.queueMeta && data.queueMeta.playlistId;
  const nextIds = (data.queueSongs || [])
    .map((s) => (s && s.id != null ? Number(s.id) : NaN))
    .filter((id) => Number.isFinite(id) && id > 0);

  let hostState = null;
  try {
    hostState = await Host.getState();
  } catch (_) {
    return { rebuilt: false };
  }
  const host = readHostPlayback(hostState);
  // Keep the (possibly just-removed) current id in the session membership check
  // so dropping a finished current does not look like a foreign playlist.
  const memberIds =
    host.currentId != null ? [...nextIds, Number(host.currentId)] : nextIds;
  const plan = planRebuildLiveQueue({
    host,
    podcastPlaylistId: playlistId,
    nextIds,
    podcastMemberIds: memberIds,
    dropCurrentIfMissing: opts.dropCurrentIfMissing === true,
  });
  if (!plan) return { rebuilt: false };

  // Prefer silent mutators: host setQueue always auto-plays (no play:false).
  const patches = planLiveQueuePatches(host.queue, plan.ids);
  if (!patches.length) return { rebuilt: true };
  if (Host.canApplyLiveQueuePatches(patches)) {
    try {
      const ok = await Host.applyLiveQueuePatches(patches, host.queue.length);
      if (ok) return { rebuilt: true };
    } catch (_) {
      /* fall through */
    }
  }

  const wasPaused = host.isPlaying === false;
  // Prefer not to setQueue while paused (audible flash). Exception: we just
  // dropped a finished current from the saved list — silent mutators were
  // unavailable, so setQueue is the only way to clear the stale host row.
  const mustDropFinishedCurrent =
    opts.dropCurrentIfMissing === true &&
    host.currentId != null &&
    !plan.ids.includes(Number(host.currentId));
  if ((wasPaused && !mustDropFinishedCurrent) || !Host.hasSetQueue()) {
    return { rebuilt: false };
  }

  try {
    await Host.replaceQueueAndPlay(plan.ids, plan.startIndex, {
      sourcePlaylistId: playlistId == null ? undefined : playlistId,
    });
    if (plan.resumeSec != null && plan.ids.length) {
      for (let i = 0; i < 4; i += 1) {
        await new Promise((r) => setTimeout(r, i === 0 ? 400 : 350));
        try {
          await Host.seek(plan.resumeSec);
          const st = await Host.getState();
          const t =
            st && typeof st.current_time === "number"
              ? st.current_time
              : st && typeof st.currentTime === "number"
                ? st.currentTime
                : 0;
          if (t >= plan.resumeSec - 3) break;
        } catch (_) {
          /* retry */
        }
      }
    }
    return { rebuilt: true };
  } catch (_) {
    return { rebuilt: false };
  }
}

/**
 * Append an episode that was not in「播客」yet, without touching the saved
 * order of the rows already there. This is a membership write, not a reorder.
 */
async function ensureQueueMembershipAfterStart(songId) {
  const gen = beginQueueWrite();
  try {
    const r = await api.queueAddIds([Number(songId)]);
    if (r && r.ok === false) {
      notify(`这一集未能加入「播客」列表：${r.error || "宿主拒绝"}`, "warn");
      return;
    }
    await reloadQueueIfCurrent(gen);
    const mirrorIds =
      Array.isArray(r && r.songIds) && r.songIds.length
        ? r.songIds
        : [Number(songId)];
    void mirrorPodcastAddsToHostQueue(mirrorIds);
  } catch (e) {
    notify(`这一集未能加入「播客」列表：${String((e && e.message) || e)}`, "warn");
  } finally {
    queueWrites.end();
  }
}

/**
 * Soft-reload lists often keep the same row DOM (signature skip). Click
 * handlers still close over the previous episode objects, so merge server
 * fields (esp. showNote) into those identities instead of replacing them.
 *
 * @param {Array<object>} prev
 * @param {Array<object>} next
 */
export function mergeListPreservingIdentity(prev, next) {
  const prevList = Array.isArray(prev) ? prev : [];
  const nextList = Array.isArray(next) ? next : [];
  const byKey = new Map();
  for (const item of prevList) {
    if (!item) continue;
    const k = episodeKey(item.feedUrl, item.guid);
    if (k) byKey.set(k, item);
  }
  return nextList.map((item) => {
    if (!item) return item;
    const k = episodeKey(item.feedUrl, item.guid);
    const old = k ? byKey.get(k) : null;
    if (old) {
      Object.assign(old, item);
      return old;
    }
    return item;
  });
}

export async function reloadRecent() {
  const home = await api.home();
  if (!home || !home.ok) return getData();
  const prev = getData().recent || [];
  patch({ recent: mergeListPreservingIdentity(prev, home.recent || []) });
  rememberListProgress(getData().recent);
  return getData();
}

export async function reloadSubs() {
  const r = await api.listSubscriptions();
  if (r && r.ok) patch({ subs: r.subscriptions || [] });
  return getData();
}

export async function reloadFavorites() {
  try {
    const r = await api.favorites();
    if (!r || !r.ok) return getData();
    patch({
      favorites: (r.favorites || []).map((f) => ({
        ...f,
        showTitle: f.showTitle || "",
        hasShowNote: !!f.hasShowNote,
        showNote: f.showNote || null,
        favorited: true,
      })),
    });
  } catch (_) {
    /* leave the previous list in place */
  }
  rememberListProgress(getData().favorites);
  return getData();
}

export async function reloadEpisodes(id) {
  const r = await api.getEpisodes(id);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || "加载剧集失败" };
  const items = (r.episodes || []).map((ep) => ({ ...ep, subscriptionId: id, showTitle: r.title }));
  patch({ episodes: items, activeShowId: id });
  rememberListProgress(items);
  return { ok: true, title: r.title || id, items };
}

export async function reloadHistory() {
  try {
    const r = await api.history();
    if (!r || !r.ok) return getData();
    patch({
      history: (r.history || []).map((h) => ({
        ...h,
        // History rows carry the same shape the row renderer expects.
        songId: h.songId,
        durationSec: h.durationSec,
        progress: {
          positionSec: h.positionSec || 0,
          durationSec: h.durationSec || null,
          completed: !!h.completed,
          manualCompleted: h.manualCompleted === true,
          manualUncompleted: h.manualUncompleted === true,
        },
      })),
    });
  } catch (_) {
    /* keep the previous list */
  }
  rememberListProgress(getData().history);
  return getData();
}

/** Registered by the history view so playback can repaint it. */
let onHistoryChange = null;
export function setHistoryChangeHandler(fn) {
  onHistoryChange = fn;
}

export async function clearPlayHistory() {
  const ok = await uiConfirm({
    title: "清空收听历史",
    message: "将删除全部历史记录。播放进度与收藏不会受影响。",
    okText: "清空",
    danger: true,
  });
  if (!ok) return false;
  try {
    await api.clearHistory();
    patch({ history: [] });
    notify("已清空收听历史", "ok");
    return true;
  } catch (e) {
    notify(String(e), "err");
    return false;
  }
}

export async function removeHistoryItem(entry) {
  try {
    await api.removeHistory(entry.feedUrl, entry.guid);
    patch({
      history: (getData().history || []).filter(
        (h) => !(h.feedUrl === entry.feedUrl && h.guid === entry.guid)
      ),
    });
    return true;
  } catch (e) {
    notify(String(e), "err");
    return false;
  }
}

export async function batchDeleteHistoryItems(entries) {
  const items = (entries || [])
    .map((e) => ({ feedUrl: e.feedUrl, guid: e.guid }))
    .filter((e) => e.feedUrl && e.guid);
  if (!items.length) return false;
  const ok = await uiConfirm({
    title: "删除所选历史",
    message: `将从收听历史删除 ${items.length} 条记录。播放进度不受影响。`,
    okText: "删除",
    danger: true,
  });
  if (!ok) return false;
  try {
    await api.batchDeleteHistory(items, true);
    const drop = new Set(items.map((i) => `${i.feedUrl}::${i.guid}`));
    patch({
      history: (getData().history || []).filter((h) => !drop.has(`${h.feedUrl}::${h.guid}`)),
    });
    notify(`已删除 ${items.length} 条历史`, "ok");
    return true;
  } catch (e) {
    notify(String(e), "err");
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* play / queue / favorite                                             */
/* ------------------------------------------------------------------ */

function episodePayload(ep) {
  return {
    subscriptionId: ep.subscriptionId,
    feedUrl: ep.feedUrl,
    guid: ep.guid,
    dedupKey: ep.dedupKey,
    enclosureUrl: ep.enclosureUrl,
    title: ep.title,
    showTitle: ep.showTitle || "",
    durationSec: ep.durationSec,
    guidSource: ep.guidSource,
    songId: ep.songId,
    coverUrl: ep.coverUrl || null,
    // Keep row/shownote progress so resume seek matches the progress badge.
    progress: ep.progress || null,
  };
}

/** Fields prepareEpisode needs to reuse a host song or find a rolled-off RSS window. */
function prepareRequestBody(ep, songId) {
  const id = songId != null ? Number(songId) : episodeSongId(ep);
  return {
    subscriptionId: ep.subscriptionId || undefined,
    guid: ep.guid,
    dedupKey: ep.dedupKey,
    enclosureUrl: ep.enclosureUrl,
    feedUrl: ep.feedUrl,
    songId: Number.isFinite(id) && id > 0 ? id : undefined,
  };
}

function canPrepareEpisode(ep, songId) {
  const id = songId != null ? Number(songId) : episodeSongId(ep);
  return !!(ep && (ep.subscriptionId || ep.feedUrl || (Number.isFinite(id) && id > 0)));
}

async function syncPlayStateAfterRequest(songId) {
  const want = Number(songId);
  for (let i = 0; i < 10; i++) {
    try {
      const st = await Host.getState();
      Playback.applyHostState(st);
      const curId = st && st.current_song && st.current_song.id;
      // Must be the requested track — a leftover "playing" phase from the
      // previous song used to make us seek too early (and miss the bookmark).
      if (curId != null && Number(curId) === want) {
        const snap = Playback.get();
        if (["playing", "paused", "ended"].includes(snap.phase)) return true;
        Playback.setPhase(st.is_playing ? "playing" : "paused", {
          error: null,
          positionSec: typeof st.current_time === "number" ? st.current_time : 0,
          durationSec: typeof st.duration === "number" && st.duration > 0 ? st.duration : null,
          hostHint: st.is_playing ? null : "已选中当前集，等待出声…",
        });
        return true;
      }
    } catch (_) {
      /* keep polling */
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

/**
 * Skip settings for playback.
 *
 * `resolveSkipSettings` asks the server when the in-memory subscription list
 * cannot answer, so a failed/pending `reloadSubs` no longer silently disables
 * skip-intro. The sync variant is for the per-tick outro check, which must not
 * do network I/O every few seconds.
 */
async function skipSettingsFor(ep, ctx) {
  const pair = await resolveSkipSettings(ep, ctx);
  return { skipIntroSec: pair.intro, skipOutroSec: pair.outro };
}

function peekSkipSettingsFor(ep, ctx) {
  const pair = peekSkipSettings(ep, ctx);
  return { skipIntroSec: pair.intro, skipOutroSec: pair.outro };
}

/**
 * Pick one progress blob for resume. Prefer persisted server latest, then the
 * in-memory「播客」row, then the clicked row — never Math.max across sources
 * (that sought the highest stale/poisoned bookmark and felt「完全偏了」).
 * @returns {object|null}
 */
export function pickResumeProgressSource(ep, queueSong, serverProgress) {
  if (serverProgress) return serverProgress;
  if (queueSong && queueSong.progress) return queueSong.progress;
  if (ep && ep.progress) return ep.progress;
  return null;
}

/**
 * Resolve a resume seek target from row progress, queue row, or server progress.
 * `sec` null = start from 0 (no/tiny progress, or already finished).
 * `kind`: bookmark mid-progress, intro skip, or none.
 * Applies per-subscription skip-intro when there is no mid-track bookmark.
 * @returns {Promise<{ sec: number|null, kind: "bookmark"|"intro"|null }>}
 */
async function resolveResumeSeekDetail(ep, songId, ctx) {
  const queueSong = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(songId));
  let serverProgress = null;
  if (ctx.feedUrl && ctx.guid && api.getProgressOne) {
    try {
      const r = await api.getProgressOne(ctx.feedUrl, ctx.guid);
      if (r && r.ok && r.progress) serverProgress = r.progress;
    } catch (_) {
      /* best-effort */
    }
  }
  const prog = pickResumeProgressSource(ep, queueSong, serverProgress);
  const dur =
    (ctx && ctx.durationSec) ||
    (ep && ep.durationSec) ||
    (queueSong && (queueSong.durationSec != null ? queueSong.durationSec : queueSong.duration)) ||
    null;
  const best = prog ? resumeSeekSec(prog, dur || (prog && prog.durationSec) || null) : null;
  const { skipIntroSec } = await skipSettingsFor(ep, ctx);
  const sec = applyIntroSkip(best, skipIntroSec, dur);
  if (sec == null) return { sec: null, kind: null };
  if (best != null) return { sec, kind: "bookmark" };
  return { sec, kind: "intro" };
}

/** @returns {Promise<number|null>} */
async function resolveResumeSeekSec(ep, songId, ctx) {
  const detail = await resolveResumeSeekDetail(ep, songId, ctx);
  return detail.sec;
}

/**
 * Resume decision for one start: `resumeSec` (null = start from 0) plus whether a
 * stored row says「已听完」(healed completed, or position near the end).
 * `known` is false when no progress source could be read, so callers do not
 * mistake "unknown" for "nothing stored".
 */
async function resolveResumePlan(ep, songId, ctx) {
  const queueSong = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(songId));
  let serverKnown = false;
  let serverProgress = null;
  if (ctx && ctx.feedUrl && ctx.guid && api.getProgressOne) {
    try {
      const r = await api.getProgressOne(ctx.feedUrl, ctx.guid);
      serverKnown = true;
      if (r && r.ok && r.progress) serverProgress = r.progress;
    } catch (_) {
      /* best-effort */
    }
  }
  const prog = pickResumeProgressSource(ep, queueSong, serverProgress);
  const dur =
    (ctx && ctx.durationSec) ||
    (ep && ep.durationSec) ||
    (queueSong && (queueSong.durationSec != null ? queueSong.durationSec : queueSong.duration)) ||
    null;
  const d = dur || (prog && prog.durationSec) || null;
  const best = prog ? resumeSeekSec(prog, d) : null;
  const healed = prog ? effectiveProgress(prog, d) : null;
  // effectiveProgress already folds near-end (and the explicit-cancel state)
  // into `completed`; do not re-add a raw isNearEnd check that would undo it.
  const finished = !!(healed && healed.completed);
  const { skipIntroSec } = await skipSettingsFor(ep, ctx);
  return {
    resumeSec: applyIntroSkip(best, skipIntroSec, dur),
    finished,
    known: !!prog || serverKnown,
  };
}

/** Optimistic: mirror "replay from 0, not completed" onto the in-memory「播客」row. */
function patchQueueSongRelisten(songId) {
  const id = Number(songId);
  if (!Number.isFinite(id)) return;
  const songs = getData().queueSongs || [];
  let changed = false;
  const next = songs.map((s) => {
    if (!s || Number(s.id) !== id || !s.progress) return s;
    changed = true;
    return {
      ...s,
      progress: {
        ...s.progress,
        positionSec: 0,
        completed: false,
        manualCompleted: false,
        manualUncompleted: false,
      },
    };
  });
  if (changed) {
    patch({ queueSongs: next });
    notifyQueueViews();
  }
}

/**
 * P2 (川川 2026-12-08): replaying a finished episode clears「已听完」; afterwards the
 * ledger follows this replay's position.
 *
 * Triggers: an explicit play from the plugin, or the「播客」queue auto-advancing
 * onto a finished episode (seen by the plugin page), when that start begins from
 * the beginning because there is no resume bookmark. Sent as mode=seek with
 * positionSec 0 + completed:false, so progress and the history row both rewind.
 * Mid-track latest flushes never clear completed.
 */
async function clearCompletedForRelisten(songId, feedUrl, guid, durationSec) {
  if (!feedUrl || !guid) return false;
  const body = {
    feedUrl,
    guid,
    positionSec: 0,
    completed: false,
    seek: true,
    lastSongId: songId || undefined,
    lastPlayedAt: Date.now(),
  };
  if (typeof durationSec === "number" && durationSec > 0) body.durationSec = durationSec;
  try {
    adoptSavedProgress(body.feedUrl, body.guid, await api.saveProgress(body));
  } catch (_) {
    return false;
  }
  patchQueueSongRelisten(songId);
  return true;
}

async function confirmReplacePlayback(targetTitle, currentTitle) {
  const copy = replacePlaybackCopy({ targetTitle, currentTitle });
  return uiConfirm({
    title: copy.title,
    message: copy.message,
    okText: copy.okText,
  });
}

/** Title of whatever the host is actually playing (not plugin prepare state). */
function hostPlayingTitle(hostState) {
  if (!hostState || typeof hostState !== "object") return "";
  const song = hostState.current_song != null ? hostState.current_song : hostState.currentSong;
  if (!song || typeof song !== "object") return "";
  return String(song.title || song.name || "").trim();
}

/**
 * If the host is in single-track mode, ask to switch to sequential `order`
 * (play through the list, then stop; not loop / autoAdvance). Returns false
 * when the user declines, so the caller can abort instead of silently playing
 * one episode.
 * @returns {Promise<boolean>}
 */
export async function ensureSequentialPlayMode() {
  let st;
  try {
    st = await Host.getState();
  } catch {
    return true;
  }
  if (!isSinglePlayMode(readPlayMode(st))) return true;
  const ok = await uiConfirm({
    title: SINGLE_MODE_TITLE,
    message: SINGLE_MODE_MESSAGE,
    okText: SINGLE_MODE_OK,
  });
  if (!ok) return false;
  try {
    await Host.setPlayMode("order");
  } catch (e) {
    notify(String((e && e.message) || e), "err");
  }
  return true;
}

/**
 * Play an episode from the real「播客」queue.
 *
 * 「播客」is the playback queue itself, but its saved order is the user's. The
 * chosen episode starts where it already sits in that order (or is appended if
 * absent); playing never rewrites the list.
 *
 * List rows (`{ fromWaitlist: true }`) and rows outside the list behave the
 * same — there is no "only this episode" path and no separate listen-later copy.
 *
 * Confirm-replace / single-mode prompts run *before* `beginPrepare`, so cancelling
 * never leaves Playback stuck in `preparing` (which made chapter jumps skip the
 * dialog on the next try and only call Host.seek).
 *
 * @param {object} ep
 * @param {{forcePrepare?: boolean, fromWaitlist?: boolean, startAtSec?: number}} [opts]
 * @returns {Promise<boolean>} true when play/resume/noop finished; false on cancel/error
 */
async function playEpisodeInternal(ep, opts = {}) {
  if (!caps.available || !caps.hasPlayer) {
    notify("宿主播放器不可用", "warn");
    return false;
  }
  if (!Host.hasSetQueue()) {
    notify(SET_QUEUE_UNAVAILABLE, "err");
    return false;
  }

  let songId = episodeSongId(ep);
  const ctx = {
    subscriptionId: ep.subscriptionId || "",
    feedUrl: ep.feedUrl || "",
    guid: ep.guid || "",
    title: ep.title || "",
    showTitle: ep.showTitle || "",
    songId: songId || null,
    durationSec: ep.durationSec || null,
    guidSource: ep.guidSource || "rss",
    coverUrl: ep.coverUrl || null,
  };

  try {
    let hostState = null;
    try {
      hostState = await Host.getState();
    } catch (_) {
      hostState = null;
    }

    const queueSongs = getData().queueSongs || [];
    const queueMeta = getData().queueMeta || null;
    // Saved order stays as-is: start at the target's own row (may append after prepare).
    let plan = queueIdsForStart(queueSongs, songId);
    let decision = decidePlayAction({
      host: readHostPlayback(hostState),
      targetSongId: songId,
      intendedIds: plan.ids,
      podcastPlaylistId: queueMeta ? queueMeta.playlistId : null,
    });

    if (decision.type === "noop-playing") {
      notify("正在播放这一集，无需重新开始", "ok");
      return true;
    }
    if (decision.type === "resume") {
      await Host.play();
      let afterState = null;
      try {
        afterState = await Host.getState();
        Playback.applyHostState(afterState);
      } catch (_) {
        /* onStateChange will catch up */
      }
      // Pausing then resuming normally continues at the same host playhead.
      // Only seek when the host actually reset/diverged from the bookmark.
      const plan = await resolveResumeSeekDetail(ep, songId, ctx);
      if (plan.sec == null) {
        notify("继续播放当前单集", "ok");
        return true;
      }
      const snap = Playback.get();
      const afterPos =
        snap.phase === "playing" ? Playback.livePositionSec(snap) : snap.positionSec;
      if (
        afterState &&
        snap.hostSongId != null &&
        Number(snap.hostSongId) === Number(songId) &&
        Number.isFinite(Number(afterPos)) &&
        Math.abs(Number(afterPos) - plan.sec) <= RESUME_SEEK_SKIP_SLACK_SEC
      ) {
        notify("继续播放当前单集", "ok");
        return true;
      }
      const resumed = await seekToResumeBookmark(songId, ep, ctx, {
        plan,
        retries: AUTO_RESUME_RETRY,
        gapMs: AUTO_RESUME_GAP_MS,
      });
      if (resumed == null) notify("继续播放当前单集", "ok");
      return true;
    }
    if (decision.type === "confirm-replace") {
      // Ask before prepare so cancel does not claim this episode as current.
      const ok = await confirmReplacePlayback(ctx.title, hostPlayingTitle(hostState));
      if (!ok) return false;
    }

    const modeOk = await ensureSequentialPlayMode();
    if (modeOk === false) return false;

    // The leaving episode must be saved BEFORE beginPrepare/beginPlayRequest
    // replaces Playback.current. Placing this only before beginPlayRequest
    // loses the old identity whenever the target first needs api.prepare().
    await flushCurrentTrackBeforeSwitch(songId);

    if (!songId || opts.forcePrepare) {
      if (!canPrepareEpisode(ep, songId)) {
        notify("缺少订阅信息，无法准备音频", "err");
        return false;
      }
      Playback.beginPrepare(ctx);
      const prep = await api.prepare(prepareRequestBody(ep, songId));
      if (!prep.ok) {
        Playback.prepareFailed(prep.error || "准备音频失败");
        notify(prep.error || "准备音频失败", "err");
        return false;
      }
      songId = prep.songId;
      ctx.songId = songId;
      plan = queueIdsForStart(getData().queueSongs || queueSongs, songId);
      decision = { ...decision, ids: plan.ids, startIndex: plan.startIndex };
    }

    if (!decision.ids.length) {
      notify("没有可播放的内容", "warn");
      return false;
    }

    // The saved order is never rewritten here: play from the target's row.
    const orderIds = decision.ids;
    const startIndex = decision.startIndex;
    const playlistId = queueMeta ? queueMeta.playlistId : null;
    const wasMember = queueSongs.some((s) => episodeSongId(s) === Number(songId));

    // Play must not force-open the queue panel: keep whatever open/closed
    // state the user already has (same contract as addToQueue).
    Playback.beginPlayRequest({ ...ctx, songId });
    // Guard track-change auto-resume without claiming lastAutoResumeSongId yet —
    // only a successful seek should claim, so a failed first seek can still fall back.
    playEpisodeResumeGuard = songId;
    try {
      await Host.replaceQueueAndPlay(orderIds, startIndex, {
        sourcePlaylistId: playlistId == null ? undefined : playlistId,
      });
    } catch (e) {
      playEpisodeResumeGuard = null;
      Playback.playFailed(String((e && e.message) || e));
      notify(`播放请求失败：${String((e && e.message) || e)}。列表顺序未改。`, "err");
      return false;
    }
    try {
      await Host.setPlayMode("order");
    } catch (_) {
      /* older hosts may set setPlayMode */
    }
    notify(`正在播放「${ctx.title || "当前单集"}」，按「播客」列表顺序往下播`, "ok");
    void runQueueAfterPlay(songId);
    if (!wasMember) void ensureQueueMembershipAfterStart(songId);

    const ok = await syncPlayStateAfterRequest(songId);
    if (!ok) {
      playEpisodeResumeGuard = null;
      Playback.playFailed("播放未确认成功（宿主未回报该曲状态）");
      notify("播放未确认成功。请确认在 Songloft 客户端内打开。", "err");
      return false;
    }

    // Explicit chapter / startAtSec wins over progress + skip-intro.
    const startAt =
      opts.startAtSec != null && Number.isFinite(Number(opts.startAtSec))
        ? Math.max(0, Number(opts.startAtSec))
        : null;
    let resumeSec = null;
    try {
      if (startAt != null) {
        resumeSec = await seekToExplicitSec(songId, startAt, ctx, {
          retries: AUTO_RESUME_RETRY,
          gapMs: AUTO_RESUME_GAP_MS,
          warnOnFail: true,
        });
      } else {
        // Resume from saved progress (or skip-intro) so the list bookmark is useful.
        // setQueue just replaced the host queue; the host often ignores seek until
        // the new track has buffered, so verify and retry instead of seeking once.
        resumeSec = await seekToResumeBookmark(songId, ep, ctx, {
          retries: AUTO_RESUME_RETRY,
          gapMs: AUTO_RESUME_GAP_MS,
          warnOnFail: true,
        });
      }
    } finally {
      if (Number(playEpisodeResumeGuard) === Number(songId)) playEpisodeResumeGuard = null;
    }
    // First seek missed (host not ready) — allow track-change path to retry.
    if (resumeSec == null && startAt == null) {
      void maybeResumeAfterTrackChange(songId);
    }

    if (ctx.feedUrl && ctx.guid) {
      rememberMapping(songId, ctx.feedUrl, ctx.guid);
      if (resumeSec == null && startAt == null) {
        // Explicit play from the plugin that starts from the beginning. If the
        // episode was「已听完」, this is a replay: clear completed and rewind the
        // ledger to 0 (P2). Otherwise just touch lastSongId / lastPlayedAt.
        const resumePlan = await resolveResumePlan(ep, songId, ctx);
        const cleared =
          resumePlan.resumeSec == null && resumePlan.finished
            ? await clearCompletedForRelisten(songId, ctx.feedUrl, ctx.guid, ctx.durationSec)
            : false;
        if (!cleared) {
          api
            .saveProgress({
              feedUrl: ctx.feedUrl,
              guid: ctx.guid,
              lastSongId: songId,
              lastPlayedAt: Date.now(),
            })
              .then((r) => adoptSavedProgress(ctx.feedUrl, ctx.guid, r))
            .catch(() => {});
        }
      }
      // Recorded after the progress write so a stale history row is not re-saved.
      api
        .recordHistory({
          feedUrl: ctx.feedUrl,
          guid: ctx.guid,
          title: ctx.title,
          showTitle: ctx.showTitle,
          coverUrl: ctx.coverUrl,
          durationSec: ctx.durationSec || null,
          songId,
          subscriptionId: ctx.subscriptionId,
          dedupKey: ep.dedupKey || "",
        })
        .then(() => {
          if (document.querySelector("#tab-history:not(.hidden)")) {
            reloadHistory().then(() => {
              if (typeof onHistoryChange === "function") onHistoryChange();
            });
          }
        })
        .catch(() => {});
    }
    return true;
  } catch (e) {
    Playback.playFailed(String((e && e.message) || e));
    notify(String((e && e.message) || e), "err");
    return false;
  }
}

/**
 * Public play/switch entry with an in-flight single-flight lock. A duplicate
 * tap while a host request is still resolving is ignored instead of issuing a
 * second replaceQueueAndPlay / seek. The lock clears however the request exits.
 */
export async function playEpisode(ep, opts = {}) {
  if (playEpisodeInFlight) return false;
  const run = playEpisodeInternal(ep, opts);
  playEpisodeInFlight = run;
  try {
    return await run;
  } finally {
    if (playEpisodeInFlight === run) playEpisodeInFlight = null;
  }
}

/** Pause if the current song is playing, otherwise resume / start it. */
export async function togglePlayPause() {
  const snap = Playback.get();
  if (snap.buffering) return;
  const cur = snap.current;
  try {
    if (snap.phase === "playing") {
      // Explicit user pause on THIS client — persist even though phase is now
      // paused, using the live position captured before the host pause.
      await pauseAndPersistProgress();
      return;
    }
    if (cur && cur.songId) {
      await playEpisode({ ...cur, songId: cur.songId }, { fromWaitlist: true });
      return;
    }
    const first = getData().queueSongs[0];
    if (!first) {
      notify("没有可播放的内容", "warn");
      return;
    }
    await playEpisode({
      title: first.title,
      songId: first.id,
      showTitle: first.album || "",
      feedUrl: first.feedUrl || "",
      guid: first.guid || "",
      subscriptionId: first.subscriptionId || "",
      coverUrl: first.coverUrl || first.cover_url || null,
      durationSec: first.duration || null,
    });
  } catch (e) {
    notify(String(e), "err");
  }
}

/**
 * Skip forward / back in the host queue.
 *
 * Delegates to the host player (`next` / `prev`) instead of re-deriving the
 * order here: the host owns the live queue and already knows what "next" means
 * while an episode is auto-advancing. Progress for the track being left is
 * flushed first so a manual skip cannot lose the last few seconds.
 */
export async function addToQueue(ep, btn, opts = {}) {
  const quiet = !!opts.quiet;
  const data = getData();
  const index = buildQueueIndex(data.queueSongs);
  if (isEpInQueue(ep, index)) {
    if (!quiet) notify(`《${shortTitle(ep.title)}》已经在「播客」列表里`, "warn");
    return { ok: true, already: true };
  }
  if (hasPendingSong(data.queueSongs, ep)) {
    if (!quiet) {
      notify(`正在加入《${shortTitle(ep.title)}》…`, "muted");
    }
    return { ok: false, pending: true };
  }
  if (btn) {
    btn.setAttribute("aria-busy", "true");
    btn.disabled = true;
  }
  const gen = beginQueueWrite();
  const before = snapshotQueue(data);
  patch({
    queueSongs: appendPendingSong(before.queueSongs, ep),
    queueMeta: before.queueMeta,
  });
  notifyQueueViews();
  // Stay on the caller's view; success toast is enough. Play/cast still opens the panel.
  try {
    const songId = episodeSongId(ep);
    const r = await api.queueAdd({
      subscriptionId: ep.subscriptionId || "",
      guid: ep.guid,
      dedupKey: ep.dedupKey,
      enclosureUrl: ep.enclosureUrl,
      feedUrl: ep.feedUrl,
      songId: songId || undefined,
    });
    if (!r.ok) {
      rollbackQueue(before, gen);
      notify(r.error || "加入「播客」列表失败（准备音频）", "err");
      return { ok: false };
    }
    if (!quiet) {
      const bits = [];
      if (r.added > 0) bits.push(`已将《${shortTitle(ep.title)}》加入「播客」列表末尾`);
      else if (r.skipped > 0) bits.push(`《${shortTitle(ep.title)}》已经在「播客」列表里`);
      else bits.push("未能加入「播客」列表");
      notify(bits.join(""), r.added > 0 ? "ok" : "warn");
    }
    await reloadQueueIfCurrent(gen);
    // Persist alone is not enough: keep the live host queue growing too.
    if ((r.added || 0) > 0) {
      const mirrorIds =
        Array.isArray(r.songIds) && r.songIds.length
          ? r.songIds
          : episodeSongId(ep)
            ? [episodeSongId(ep)]
            : [];
      void mirrorPodcastAddsToHostQueue(mirrorIds);
    }
    return { ok: true, already: (r.skipped || 0) > 0, added: (r.added || 0) > 0 };
  } catch (e) {
    rollbackQueue(before, gen);
    notify(String((e && e.message) || e), "err");
    return { ok: false };
  } finally {
    queueWrites.end();
    if (btn) {
      btn.removeAttribute("aria-busy");
      btn.disabled = false;
    }
  }
}

/**
 * Remove one episode from「播客」. Resolves song id via feedUrl+guid when the
 * row has none yet. Blocks when the host is pointing at this song (incl. paused).
 */
export async function removeFromPodcastQueue(ep, btn, opts = {}) {
  const quiet = !!opts.quiet;
  const data = getData();
  const songId = resolveQueueSongId(ep, data.queueSongs);
  if (songId == null) {
    if (!quiet) notify("找不到列表中的这一集", "warn");
    return { ok: false, missing: true };
  }
  const playingId = Playback.currentSongId();
  if (playingId != null && Number(playingId) === Number(songId)) {
    if (!quiet) {
      notify(`《${shortTitle(ep.title)}》正在播放，不能移出「播客」列表`, "warn");
    }
    return { ok: false, blocked: true };
  }
  if (btn) {
    btn.setAttribute("aria-busy", "true");
    btn.disabled = true;
  }
  try {
    const r = await removeSongs([songId], {
      quiet,
      message: `已将《${shortTitle(ep.title)}》移出「播客」列表`,
    });
    return { ...r, removed: !!(r && r.ok) };
  } finally {
    if (btn) {
      btn.removeAttribute("aria-busy");
      btn.disabled = false;
    }
  }
}

/** Add when absent; remove when present (unless currently playing). */
export async function toggleQueueMembership(ep, btn, opts = {}) {
  const data = getData();
  const index = buildQueueIndex(data.queueSongs);
  if (isEpInQueue(ep, index)) {
    return removeFromPodcastQueue(ep, btn, opts);
  }
  return addToQueue(ep, btn, opts);
}

/**
 * Keep every in-memory episode list's `favorited` flag in step with a toggle,
 * so a later re-render cannot resurrect a stale star.
 */
function syncFavoritedInStore(feedUrl, guid, favorited) {
  const key = episodeKey(feedUrl, guid);
  if (!key) return;
  const data = getData();
  /** @type {Record<string, unknown>} */
  const next = {};
  for (const name of ["recent", "history", "episodes", "queueSongs"]) {
    const list = data[name];
    if (!Array.isArray(list) || !list.length) continue;
    let changed = false;
    const mapped = list.map((item) => {
      if (!item || episodeKey(item.feedUrl, item.guid) !== key) return item;
      if (!!item.favorited === !!favorited) return item;
      changed = true;
      return { ...item, favorited: !!favorited };
    });
    if (changed) next[name] = mapped;
  }
  // Drop from the favorites tab immediately so a concurrent soft-reload
  // snapshot cannot resurrect the row after「已取消收藏」.
  const favs = data.favorites;
  if (Array.isArray(favs)) {
    if (!favorited) {
      const filtered = favs.filter((item) => !item || episodeKey(item.feedUrl, item.guid) !== key);
      if (filtered.length !== favs.length) next.favorites = filtered;
    } else if (!favs.some((item) => item && episodeKey(item.feedUrl, item.guid) === key)) {
      // reloadFavorites will fill details; keep a placeholder so the tab is not empty-flashed.
      next.favorites = [{ feedUrl, guid, favorited: true }, ...favs];
    }
  }
  if (Object.keys(next).length) patch(next);
}

/** Paint every matching star / shownote favourite control. */
function paintFavoriteButtons(feedUrl, guid, favorited, btn) {
  const pressed = favorited ? "true" : "false";
  const paintRowFavorite = (el) => {
    el.setAttribute("aria-pressed", pressed);
    el.setAttribute("title", favorited ? "取消收藏" : "收藏");
  };
  if (btn) {
    if (btn.getAttribute("data-act") === "fav") paintRowFavorite(btn);
    else btn.setAttribute("aria-pressed", pressed);
  }

  const key = episodeKey(feedUrl, guid);
  if (!key) return;

  document.querySelectorAll("[data-row]").forEach((row) => {
    if (episodeKey(row.getAttribute("data-feed"), row.getAttribute("data-guid")) !== key) return;
    const fav = row.querySelector('[data-act="fav"]');
    if (fav) paintRowFavorite(fav);
  });

  const footFav = document.querySelector("#appModalFoot [data-shownote-fav]");
  if (footFav) footFav.setAttribute("aria-pressed", pressed);
}

export async function toggleFavorite(ep, btn) {
  if (!ep.feedUrl || !ep.guid) {
    notify("缺少剧集身份，无法收藏", "warn");
    return { ok: false, missing: true };
  }
  try {
    const r = await api.toggleFavorite({
      feedUrl: ep.feedUrl,
      guid: ep.guid,
      title: ep.title,
      showTitle: ep.showTitle || "",
      coverUrl: ep.coverUrl || null,
      dedupKey: ep.dedupKey || "",
      subscriptionId: ep.subscriptionId || "",
      durationSec: ep.durationSec ?? null,
    });
    if (!r.ok) {
      notify(r.error || "收藏失败", "err");
      return { ok: false, error: r.error };
    }
    const favorited = !!r.favorited;
    ep.favorited = favorited;
    syncFavoritedInStore(ep.feedUrl, ep.guid, favorited);
    paintFavoriteButtons(ep.feedUrl, ep.guid, favorited, btn);
    notify(favorited ? "已收藏" : "已取消收藏", "ok");
    await reloadFavorites();
    return { ok: true, favorited };
  } catch (e) {
    notify(String(e), "err");
    return { ok: false, error: String(e) };
  }
}

/**
 * Keep every in-memory list's progress in step after a manual「已听完」toggle.
 * Never moves the saved position — only the completion flags change.
 */
function syncEpisodeCompletionInStore(feedUrl, guid, progress) {
  const key = episodeKey(feedUrl, guid);
  if (!key) return;
  if (progress) rememberSavedProgress(feedUrl, guid, progress);
  const data = getData();
  const next = {};
  for (const name of ["recent", "history", "episodes", "favorites", "queueSongs"]) {
    const list = data[name];
    if (!Array.isArray(list) || !list.length) continue;
    let changed = false;
    const mapped = list.map((item) => {
      if (!item || episodeKey(item.feedUrl, item.guid) !== key) return item;
      changed = true;
      const out = { ...item };
      if (progress) {
        out.progress = { ...progress };
        out.manualCompleted = progress.manualCompleted === true;
        out.manualUncompleted = progress.manualUncompleted === true;
        // History rows keep the same fields at the top level.
        if (typeof item.completed === "boolean") {
          out.positionSec = progress.positionSec;
          out.durationSec = progress.durationSec;
          out.completed = progress.completed === true;
        }
      } else {
        out.manualCompleted = false;
        out.manualUncompleted = false;
        if (item.progress) {
          out.progress = { ...item.progress, manualCompleted: false, completed: false };
        }
        if (typeof item.completed === "boolean") out.completed = false;
      }
      return out;
    });
    if (changed) next[name] = mapped;
  }
  if (Object.keys(next).length) patch(next);
}

/** Repaint this episode's badge +「更多」label in place (no list rebuild). */
function paintEpisodeCompletionRows(feedUrl, guid, progress, completed) {
  const key = episodeKey(feedUrl, guid);
  if (!key) return;
  document.querySelectorAll("[data-row]").forEach((row) => {
    if (episodeKey(row.getAttribute("data-feed"), row.getAttribute("data-guid")) !== key) return;
    const dur = Number(row.getAttribute("data-duration")) || null;
    const slot = row.querySelector("[data-prog-slot]");
    if (slot) {
      slot.innerHTML = progressBadgeHtml(progress, dur, progressBadgeOptsForRow(row));
    }
    if (progress) {
      try {
        row.setAttribute("data-progress", JSON.stringify(progress));
      } catch (_) {
        /* ignore */
      }
    }
    paintCompletionMenuOnRow(row, completed);
  });
}

/**
 * Last progress the server reported for each episode (feed+guid), from progress
 * writes, manual「已听完」toggles and list reads. Row click handlers close over
 * the list arrays captured when the rows were bound; signature-stable renders
 * keep those rows, and adoptSavedProgress replaces list items with new objects,
 * so the closed-over object can still say「已听完」after the intro cleared it.
 * The click decision reads this record instead. It is not touched by the live
 * clock written into the playing row's data-progress, nor by the optimistic
 * playhead mirror in queueSongs.
 */
const latestSavedProgress = new Map();

function progressOfListItem(item) {
  if (!item) return null;
  if (item.progress && typeof item.progress === "object") return item.progress;
  if (
    item.positionSec !== undefined ||
    item.completed !== undefined ||
    item.manualCompleted !== undefined
  ) {
    return {
      positionSec: item.positionSec,
      durationSec: item.durationSec,
      completed: item.completed === true,
      manualCompleted: item.manualCompleted === true,
      manualUncompleted: item.manualUncompleted === true,
    };
  }
  return null;
}

function rememberSavedProgress(feedUrl, guid, progress) {
  const key = episodeKey(feedUrl, guid);
  if (!key || !progress || typeof progress !== "object") return;
  latestSavedProgress.set(key, { ...progress });
}

/** Record server-read list progress (later lists win for the same episode). */
export function rememberListProgress(list) {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (!item) continue;
    const prog = progressOfListItem(item);
    if (prog) rememberSavedProgress(item.feedUrl, item.guid, prog);
  }
}

/** The episode as the server last reported it, falling back to the passed object. */
function withLatestSavedProgress(ep) {
  if (!ep) return ep;
  const key = episodeKey(ep.feedUrl, ep.guid);
  const saved = key ? latestSavedProgress.get(key) : null;
  if (!saved) return ep;
  const out = {
    ...ep,
    progress: { ...(ep.progress && typeof ep.progress === "object" ? ep.progress : {}), ...saved },
    manualCompleted: saved.manualCompleted === true,
    manualUncompleted: saved.manualUncompleted === true,
  };
  if (typeof ep.completed === "boolean") {
    out.completed = saved.completed === true;
    if (saved.positionSec !== undefined) out.positionSec = saved.positionSec;
    if (saved.durationSec != null) out.durationSec = saved.durationSec;
  }
  return out;
}

/**
 * Progress writes return the stored row. Mirror it into every in-memory list
 * and repaint the「更多」completion item in place, so a「已听完」cleared by
 * returning to the intro stops showing「取消已听完」without a page refresh.
 * Badges are left to the existing progress painters (live clock on the
 * current row).
 */
function adoptSavedProgress(feedUrl, guid, response) {
  const saved = response && response.ok !== false ? response.progress : null;
  if (!saved || typeof saved !== "object") return;
  const key = episodeKey(feedUrl, guid);
  if (!key) return;
  rememberSavedProgress(feedUrl, guid, saved);
  const data = getData();
  const next = {};
  for (const name of ["recent", "history", "episodes", "favorites", "queueSongs"]) {
    const list = data[name];
    if (!Array.isArray(list) || !list.length) continue;
    let changed = false;
    const mapped = list.map((item) => {
      if (!item || episodeKey(item.feedUrl, item.guid) !== key) return item;
      const prev = item.progress && typeof item.progress === "object" ? item.progress : null;
      const topLevel = typeof item.completed === "boolean";
      const flagsSame =
        (item.manualCompleted === true) === (saved.manualCompleted === true) &&
        (item.manualUncompleted === true) === (saved.manualUncompleted === true);
      const progSame =
        !!prev &&
        prev.positionSec === saved.positionSec &&
        (prev.completed === true) === (saved.completed === true) &&
        (prev.manualCompleted === true) === (saved.manualCompleted === true) &&
        (prev.manualUncompleted === true) === (saved.manualUncompleted === true);
      const topSame =
        !topLevel ||
        (item.completed === (saved.completed === true) && item.positionSec === saved.positionSec);
      if (flagsSame && progSame && topSame) return item;
      changed = true;
      const out = {
        ...item,
        progress: { ...(prev || {}), ...saved },
        manualCompleted: saved.manualCompleted === true,
        manualUncompleted: saved.manualUncompleted === true,
      };
      if (topLevel) {
        out.positionSec = saved.positionSec;
        if (saved.durationSec != null) out.durationSec = saved.durationSec;
        out.completed = saved.completed === true;
      }
      return out;
    });
    if (changed) next[name] = mapped;
  }
  if (Object.keys(next).length) patch(next);
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
  document.querySelectorAll("[data-row]").forEach((row) => {
    if (episodeKey(row.getAttribute("data-feed"), row.getAttribute("data-guid")) !== key) return;
    const dur = Number(row.getAttribute("data-duration")) || saved.durationSec || null;
    try {
      row.setAttribute("data-progress", JSON.stringify(saved));
    } catch (_) {
      /* ignore */
    }
    paintCompletionMenuOnRow(
      row,
      episodeIsCompleted({
        progress: saved,
        durationSec: dur,
        manualCompleted: saved.manualCompleted === true,
        manualUncompleted: saved.manualUncompleted === true,
      })
    );
  });
}

/**
 * 标记已听完 / 取消已听完.
 *
 * Does not start playback, switch tracks, or clear the queue: it only writes the
 * manual completion flag (and history for a never-played episode).
 */
export async function toggleEpisodeCompleted(ep) {
  if (!ep || !ep.feedUrl || !ep.guid) {
    notify("缺少剧集身份，无法标记", "warn");
    return { ok: false, missing: true };
  }
  // Decide from the latest saved state, not from the object captured at bind time.
  const wasCompleted = episodeIsCompleted(withLatestSavedProgress(ep));
  const next = !wasCompleted;
  try {
    const r = await api.markEpisodeCompleted({
      feedUrl: ep.feedUrl,
      guid: ep.guid,
      completed: next,
      title: ep.title,
      showTitle: ep.showTitle || "",
      coverUrl: ep.coverUrl || null,
      durationSec: ep.durationSec != null ? ep.durationSec : ep.duration ?? null,
      subscriptionId: ep.subscriptionId || "",
      dedupKey: ep.dedupKey || "",
    });
    if (!r || !r.ok) {
      notify((r && r.error) || "标记失败", "err");
      return { ok: false, error: r && r.error };
    }
    const saved = r.progress
      ? { ...r.progress }
      : {
          positionSec:
            ep.progress && ep.progress.positionSec != null
              ? ep.progress.positionSec
              : ep.positionSec || 0,
          durationSec: ep.durationSec != null ? ep.durationSec : ep.duration ?? null,
          completed: next,
          manualCompleted: next,
          manualUncompleted: !next,
        };
    const completed = saved.completed === true;
    ep.manualCompleted = saved.manualCompleted === true;
    ep.progress = { ...saved };
    if (typeof ep.completed === "boolean") ep.completed = completed;
    syncEpisodeCompletionInStore(ep.feedUrl, ep.guid, saved);
    if (!next && saved.manualUncompleted === true) {
      const snap = Playback.get();
      const cur = snap.current || {};
      const sameSong =
        (ep.songId != null && cur.songId != null && Number(ep.songId) === Number(cur.songId)) ||
        (ep.id != null && cur.songId != null && Number(ep.id) === Number(cur.songId)) ||
        (!!episodeKey(ep.feedUrl, ep.guid) &&
          episodeKey(ep.feedUrl, ep.guid) === episodeKey(cur.feedUrl, cur.guid));
      if (sameSong) forgetPlayedSinceManualUncomplete(Playback.currentSongId(snap));
    }
    paintEpisodeCompletionRows(ep.feedUrl, ep.guid, saved, completed);
    notify(next ? "已标记为已听完" : "已取消已听完", "ok");
    return { ok: true, completed, manualCompleted: next };
  } catch (e) {
    notify(String(e), "err");
    return { ok: false, error: String(e) };
  }
}

/* ------------------------------------------------------------------ */
/* cast to MIoT speaker                                                */
/* ------------------------------------------------------------------ */

/**
 * Absolute URL of a sibling plugin's page in this host, so the guide can send
 * the user straight there instead of describing the route in prose.
 */
function pluginPageUrl(entryPath) {
  try {
    const { origin } = window.location;
    return `${origin}/api/v1/jsplugin/${encodeURIComponent(entryPath)}/`;
  } catch (_) {
    return null;
  }
}

function castUnavailableDialog(reason, errorText) {
  const offline = reason === "miot_device_offline";
  const noDevice = reason === "miot_no_device";
  const miotUrl = pluginPageUrl("miot");

  let body;
  if (offline) {
    body =
      `<p>${escapeHtml(errorText || "音箱当前离线。")}</p>` +
      `<p>音箱离线时无法接收播放指令。请确认它已通电、连上同一网络，` +
      `然后在小爱 App 或「智能音箱」插件页看到「在线」后再试。</p>`;
  } else if (noDevice) {
    body =
      `<p>「智能音箱」插件里还没读到设备。</p>` +
      `<p>请打开插件页，登录小米账号；设备出现在列表后，点一下选中它。</p>` +
      (errorText ? `<p class="muted">${escapeHtml(errorText)}</p>` : "");
  } else {
    body =
      `<p>投放需要先安装并启用「智能音箱」插件。</p>` +
      `<p class="muted">请先在 Songloft 的插件市场安装，并确认该插件已启用。</p>` +
      (errorText ? `<p class="muted">${escapeHtml(errorText)}</p>` : "");
  }

  return openModal({
    title: offline ? "音箱离线" : noDevice ? "没有可用设备" : "需要「智能音箱」插件",
    body,
    size: "default",
    actions: [
      ...(miotUrl
        ? [
            {
              label: "打开插件页",
              kind: "primary",
              iconName: "speaker",
              close: false,
              onClick: () => {
                const opened = window.open(miotUrl, "_blank", "noopener");
                if (!opened) {
                  notify(`请手动打开：${miotUrl}`, "warn");
                }
                return false;
              },
            },
          ]
        : []),
      {
        label: "去设置",
        kind: "tonal",
        close: false,
        onClick: () => {
          closeModal();
          const btn = document.querySelector('.nav button[data-tab="settings"]');
          if (btn) btn.click();
          return false;
        },
      },
      { label: "知道了", kind: "ghost", close: true },
    ],
  });
}

/**
 * Cast one song to the MIoT speaker.
 * @param {number|null} songId
 * @param {{prepareIfMissing?: object}} [opts]
 */
export async function castToSpeaker(songId, opts = {}) {
  let id = songId;
  try {
    // Always re-prepare when the caller has episode identity. After「播客」
    // empties (last track finished / Lynx remove, optionally from_library),
    // a cached songId may point at a deleted library row; prepare() reuses a
    // live row or creates a fresh one so empty-list cast can seed position 1.
    if (opts.prepareIfMissing) {
      const ep = opts.prepareIfMissing;
      if (!canPrepareEpisode(ep, id)) {
        if (id == null) {
          notify("该集尚未入库，无法投放", "warn");
          return;
        }
      } else {
        const prep = await api.prepare(prepareRequestBody(ep, id));
        if (!prep.ok) {
          notify(prep.error || "准备音频失败", "err");
          return;
        }
        id = prep.songId;
      }
    }
    if (id == null) {
      notify("没有可投放的单集", "warn");
      return;
    }

    // Both the "settings test cast" and a normal cast play the same persistent
    // 「播客」queue: the server starts on this episode's own row without
    // rewriting the saved order.
    const plan = resolveSpeakerCastPlan({
      songId: id,
      forceSingle: opts.forceSingle,
      queueSongs: getData().queueSongs,
    });
    if (!plan) {
      notify("没有可投放的单集", "warn");
      return;
    }
    await castQueueToSpeaker({
      deviceId: opts.deviceId,
      songIds: plan.songIds,
      songId: plan.songId,
      startTitle: (opts.prepareIfMissing && opts.prepareIfMissing.title) || "",
    });
  } catch (e) {
    notify(String((e && e.message) || e), "err");
  }
}

/**
 * Play「播客」on the speaker, starting at the chosen episode.
 *
 * The server reads the persistent「播客」playlist (identified only by the id
 * this plugin saved), starts on that episode's own row and asks MIoT to play
 * in order. No separate snapshot table is created or refilled, and a failure
 * or concurrency never produces a spare one. The saved order is never rewritten.
 */
export async function castQueueToSpeaker(opts = {}) {
  const data = getData();
  let songIds = (
    Array.isArray(opts.songIds) && opts.songIds.length
      ? opts.songIds
      : (data.queueSongs || []).map((s) => s && s.id)
  )
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0);
  const explicitSongId =
    Number.isFinite(Number(opts.songId)) && Number(opts.songId) > 0
      ? Number(opts.songId)
      : null;
  let songId = explicitSongId;
  let startTitle = typeof opts.startTitle === "string" ? opts.startTitle : "";

  // Whole-list「播客」menu cast (no explicit episode): use the podcast episode
  // the host is playing/paused on, otherwise the first row. Never pick a
  //「最近听过」guess and never reorder the saved list.
  if (!explicitSongId) {
    const snap = Playback.get();
    const start = resolveCastAllStart({
      queueSongs: data.queueSongs,
      currentSongId: Playback.currentSongId(snap),
      currentEpisode: snap.current,
      phase: snap.phase,
    });
    if (start) {
      songIds = start.songIds;
      songId = start.songId;
      if (!startTitle) startTitle = start.startTitle;
    }
  }

  // Empty「播客」after finishing the queue is normal. A cast that names the
  // episode must still seed the list instead of asking the user to pre-fill.
  if (!songIds.length && Number.isFinite(songId) && songId > 0) {
    songIds = [songId];
  }
  if (!songIds.length) {
    notify("「播客」列表为空，请先选择一集再投放", "warn");
    return;
  }
  try {
    notify("正在从这一集投放到音箱…", "muted");
    const r = await api.castMiotPlaylist({
      deviceId: opts.deviceId,
      songIds,
      songId,
    });
    if (r && r.ok) {
      notify(
        castOutcomeMessage({
          startTitle: r.startTitle || startTitle,
          relay: r.relay,
          deviceName: r.deviceName,
        }),
        castRelayNeedsWarning(r.relay) ? "warn" : "ok"
      );
      await reloadQueue();
      return;
    }
    if (
      r &&
      (r.reason === "miot_unavailable" ||
        r.reason === "miot_no_device" ||
        r.reason === "miot_device_offline")
    ) {
      clearToast();
      await castUnavailableDialog(r.reason, r.error);
      return;
    }
    // Casting never reorders the saved list. Only a first-time append changes
    // membership, so re-read only when the speaker run added the episode.
    const addedNote = r && r.orderChanged === false && r.added ? "这一集已追加到「播客」列表末尾。" : "";
    notify(`${(r && r.error) || "投放失败"} 「播客」列表顺序未改变。${addedNote}`.trim(), "err");
    if (r && r.added) reloadQueue().catch(() => {});
  } catch (e) {
    notify(
      `投放失败：${String((e && e.message) || e)}。「播客」列表顺序未改变。`,
      "err"
    );
  }
}

/* ------------------------------------------------------------------ */
/* queue mutations                                                     */
/* ------------------------------------------------------------------ */

/**
 * The queue has two racing writers: an optimistic local patch and the
 * `reloadQueue()` that follows it (plus the periodic 20s sync). A generation
 * token makes an older response lose instead of clobbering newer local state.
 * See `queueOptimistic.js` for the model and its tests.
 */
const queueWrites = createQueueWriteTracker();

function beginQueueWrite() {
  return queueWrites.begin();
}

function isStaleQueueWrite(gen) {
  return !queueWrites.isCurrent(gen);
}

/** Index the current queue and let the registered views repaint their buttons. */
function repaintQueueButtonsNow() {
  const data = getData();
  const index = buildQueueIndex(data.queueSongs);
  const opts = {
    currentSongId: Playback.currentSongId(),
    queueSongs: data.queueSongs,
  };
  for (const fn of queueRepainters) {
    try {
      fn(index, opts);
    } catch (_) {
      /* ignore */
    }
  }
}

/** Re-read the queue only if no newer mutation has taken over. */
async function reloadQueueIfCurrent(gen) {
  if (isStaleQueueWrite(gen)) return;
  try {
    const r = await api.queue();
    if (!shouldApplyQueueResponse(gen, queueWrites)) return;
    if (!isCompleteQueueListing(r)) return;
    applyHostQueueListing(r);
  } catch (_) {
    /* keep the optimistic list; the periodic sync will catch up */
  }
}

/**
 * Restore the pre-mutation list unless a newer mutation now owns it.
 * @returns {boolean} true when the rollback was applied
 */
function rollbackQueue(before, gen) {
  const plan = rollbackPlan({ before, token: gen, tracker: queueWrites });
  if (!plan.patch) return false;
  patch(plan.patch);
  repaintQueueButtonsNow();
  notifyQueueViews();
  return true;
}

/**
 * Remove songs from the fixed「播客」playlist.
 *
 * Order matters for perceived speed: patch the list and tell the user first,
 * then call the API, and restore the exact previous array if the call fails.
 *
 * @param {number[]} songIds
 * @param {{ quiet?: boolean, message?: string, dropCurrentIfMissing?: boolean }} [opts]
 * @returns {Promise<{ ok: boolean, error?: string, removed?: number }>}
 */
export async function removeSongs(songIds, opts = {}) {
  const ids = (Array.isArray(songIds) ? songIds : []).map(Number).filter(Number.isFinite);
  if (!ids.length) return { ok: false };
  const gen = beginQueueWrite();
  const before = snapshotQueue(getData());
  const survivors = withoutSongs(before.queueSongs, ids);
  const removedCount = before.queueSongs.length - survivors.length;

  patch({ queueSongs: survivors, queueMeta: before.queueMeta });
  repaintQueueButtonsNow();
  notifyQueueViews();
  if (!opts.quiet) {
    notify(opts.message || `已从「播客」列表移除 ${removedCount} 集`, "ok");
  }

  try {
    const r = await api.queueRemove(ids);
    if (!r || !r.ok) {
      rollbackQueue(before, gen);
      notify((r && r.error) || "移除失败，已恢复列表", "err");
      return r || { ok: false, error: "移除失败" };
    }
    await reloadQueueIfCurrent(gen);
    void rebuildHostQueueFromPodcastList({
      dropCurrentIfMissing: opts.dropCurrentIfMissing === true,
    });
    return r;
  } catch (e) {
    rollbackQueue(before, gen);
    notify("移除失败，已恢复列表", "err");
    return { ok: false, error: String(e) };
  } finally {
    queueWrites.end();
  }
}

export async function clearQueue() {
  const data = getData();
  if (!data.queueSongs.length) {
    notify("「播客」列表已空", "muted");
    return;
  }
  const ok = await uiConfirm({
    title: "清空「播客」列表",
    message: `将清空「播客」列表中的 ${data.queueSongs.length} 集，不会删除音频文件。`,
    okText: "清空",
    danger: true,
  });
  if (!ok) return;
  const gen = beginQueueWrite();
  const before = snapshotQueue(getData());
  try {
    const r = await api.queueClear();
    if (!r.ok) {
      notify(r.error || "清空失败", "err");
      return;
    }
    // Repaint immediately: `reloadQueue` re-reads every song via `songs.getById`,
    // which on a long list made the UI look frozen for a second or two.
    patch({ queueSongs: [], queueMeta: before.queueMeta });
    notify(`已清空 ${r.removed} 集`, "ok");
    repaintQueueButtonsNow();
    notifyQueueViews();
    await reloadQueueIfCurrent(gen);
    void rebuildHostQueueFromPodcastList();
  } catch (e) {
    rollbackQueue(before, gen);
    notify(String(e), "err");
  } finally {
    queueWrites.end();
  }
}

export async function removePlayed() {
  const before = snapshotQueue(getData());
  const snap = Playback.get();
  const playingId = Playback.currentSongId(snap);
  const liveById = {};
  if (playingId != null) {
    const cur = (before.queueSongs || []).find((s) => Number(s && s.id) === playingId);
    if (cur) {
      liveById[playingId] = Playback.liveProgressFor(
        { id: playingId, progress: cur.progress, duration: cur.duration },
        snap
      );
    }
  }
  const played = playedSongs(before.queueSongs, { liveById });
  if (!played.length) {
    notify("没有已听完的节目", "muted");
    return;
  }
  const gen = beginQueueWrite();
  const drop = new Set(played.map((s) => s.id));
  // Keep the current mid-progress row even if storage still has a stale completed flag.
  const excludeSongIds =
    playingId != null && !drop.has(playingId) ? [playingId] : [];
  patch({
    queueSongs: before.queueSongs.filter((s) => !drop.has(s.id)),
    queueMeta: before.queueMeta,
  });
  repaintQueueButtonsNow();
  notifyQueueViews();
  notify(`已移除 ${drop.size} 集已听完的节目`, "ok");

  try {
    const r = await api.queueRemovePlayed({ excludeSongIds });
    if (!r || !r.ok) {
      rollbackQueue(before, gen);
      notify((r && r.error) || "移除已听完失败，已恢复列表", "err");
      return;
    }
    await reloadQueueIfCurrent(gen);
    void rebuildHostQueueFromPodcastList();
  } catch (e) {
    rollbackQueue(before, gen);
    notify("移除已听完失败，已恢复列表", "err");
  } finally {
    queueWrites.end();
  }
}

export async function replaceQueueAndPlay() {
  const data = getData();
  if (!data.queueSongs.length) {
    notify("「播客」列表为空", "warn");
    return;
  }
  if (!Host.hasSetQueue()) {
    notify(SET_QUEUE_UNAVAILABLE, "err");
    return;
  }
  const ok = await uiConfirm({
    title: PLAY_FROM_START_TITLE,
    message: PLAY_FROM_START_MESSAGE,
    okText: PLAY_FROM_START_OK,
  });
  if (!ok) return;
  try {
    const modeOk = await ensureSequentialPlayMode();
    if (modeOk === false) return;
    const plan = queueIdsForStart(getData().queueSongs, null);
    const ids = plan.ids;
    if (!ids.length) {
      notify("「播客」列表里还没有可播放的单集", "warn");
      return;
    }
    const meta = getData().queueMeta;
    const first =
      (getData().queueSongs || []).find((s) => episodeSongId(s) === ids[0]) || getData().queueSongs[0];
    // From list start: no resume seek. Clear any leftover hold so the row tracks
    // live ~0 instead of pinning a prior mid-track bookmark.
    Playback.clearResumeHold(null);
    Playback.beginPlayRequest({
      songId: ids[0],
      title: first && first.title,
      showTitle: (first && (first.album || first.artist)) || undefined,
      feedUrl: first && first.feedUrl,
      guid: first && first.guid,
      durationSec: first && (first.duration || first.durationSec),
      coverUrl: first && (first.coverUrl || first.cover_url),
    });
    await Host.replaceQueueAndPlay(ids, plan.startIndex, {
      sourcePlaylistId: meta ? meta.playlistId : undefined,
    });
    try {
      await Host.setPlayMode("order");
    } catch (_) {
      /* older hosts may lack setPlayMode */
    }
    const synced = await syncPlayStateAfterRequest(ids[0]);
    if (!synced) {
      Playback.playFailed("播放未确认成功（宿主未回报该曲状态）");
      notify("播放未确认成功。请确认在 Songloft 客户端内打开。", "err");
      return;
    }
    notify(`正在播放「${(first && first.title) || "当前单集"}」`, "ok");
  } catch (e) {
    Playback.playFailed(String((e && e.message) || e));
    notify(String(e), "err");
  }
}

/**
 * @param {number[]} songIds
 * @param {{ skipLiveRebuild?: boolean, quiet?: boolean }} [opts]
 */
export async function reorderQueue(songIds, opts = {}) {
  const ids = (Array.isArray(songIds) ? songIds : []).map(Number).filter(Number.isFinite);
  if (!ids.length) return { ok: false };
  const gen = beginQueueWrite();
  const before = snapshotQueue(getData());
  patch({
    queueSongs: reorderSongs(before.queueSongs, ids),
    queueMeta: before.queueMeta,
  });
  notifyQueueViews();
  try {
    const r = await api.queueReorder(ids);
    if (!r || !r.ok) {
      rollbackQueue(before, gen);
      if (!opts.quiet) notify((r && r.error) || "排序失败，已恢复列表", "err");
      return r || { ok: false, error: "排序失败" };
    }
    await reloadQueueIfCurrent(gen);
    // Adopting host order: live queue already matches — skip reshape.
    if (!opts.skipLiveRebuild) void rebuildHostQueueFromPodcastList();
    return r;
  } catch (e) {
    rollbackQueue(before, gen);
    if (!opts.quiet) notify("排序失败，已恢复列表", "err");
    return { ok: false, error: String(e) };
  } finally {
    queueWrites.end();
  }
}

/**
 * Explicit inbound sync: copy the host live order into「播客」when it is a
 * pure reorder of the same members under our source playlist.
 */
export async function adoptHostPlaybackOrder() {
  if (!caps.available || !caps.hasPlayer) {
    notify("宿主播放器不可用", "warn");
    return { ok: false };
  }
  let hostState = null;
  try {
    hostState = await Host.getState();
  } catch (e) {
    notify(String(e), "err");
    return { ok: false };
  }
  const data = getData();
  const playlistId = data.queueMeta && data.queueMeta.playlistId;
  const podcastIds = (data.queueSongs || [])
    .map((s) => (s && s.id != null ? Number(s.id) : NaN))
    .filter((id) => Number.isFinite(id) && id > 0);
  const plan = planAdoptHostOrder({
    host: readHostPlayback(hostState),
    podcastPlaylistId: playlistId,
    podcastIds,
  });
  if (!plan) {
    notify("没有可采用的播放顺序（需正在播「播客」且曲目集合一致）", "muted");
    return { ok: false };
  }
  const r = await reorderQueue(plan.nextIds, { skipLiveRebuild: true, quiet: true });
  if (!r || r.ok === false) {
    notify((r && r.error) || "未能写入正在播的顺序", "err");
    return r || { ok: false };
  }
  notify("已把正在播的顺序写入「播客」列表", "ok");
  return { ok: true };
}

export { episodePayload, notify };
