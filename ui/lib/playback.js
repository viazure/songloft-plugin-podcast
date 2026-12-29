/**
 * Playback UI state machine.
 *
 * `play_request` is not `playing`: the host may accept a song and still report
 * paused/buffering for a moment, so views render from this snapshot instead of
 * guessing from the click.
 */

import { isNearEnd, resolveDurationSec } from "./format.js";

const listeners = new Set();

const state = {
  phase: "idle", // idle | preparing | play_request | playing | paused | prepare_error | play_error | ended
  current: null, // { subscriptionId, feedUrl, guid, title, showTitle, songId, durationSec, guidSource, coverUrl }
  positionSec: 0,
  durationSec: null,
  error: null,
  hostHint: null,
  progressCapable: true,
  hostSongId: null,
  /** Host getState source_playlist_id; locks only plugin「播客」sessions. */
  sourcePlaylistId: null,
  /** False when the host supplied a clock we had to reject (track swap/reset). */
  hostClockTrusted: true,
  /** UI-only loading state: show a spinner until host progress confirms playback. */
  buffering: false,
  /** When positionSec was last written from a host sample or local phase change. */
  positionObservedAt: 0,
};

/**
 * After a resume seek, host often still reports ~0 for a bit. Keep the bookmark
 * visible on the current row until live position catches up (or the hold expires).
 * @type {{ songId: number, sec: number, untilMs: number } | null}
 */
let resumeHold = null;
const RESUME_HOLD_MS = 12000;
const RESUME_HOLD_SLACK_SEC = 2;

/** Remember a resume target so list progress does not flash 0:xx over the bookmark. */
export function holdResumeProgress(songId, sec, holdMs = RESUME_HOLD_MS) {
  const id = Number(songId);
  const target = Number(sec);
  if (!Number.isFinite(id) || !(target > 0)) {
    resumeHold = null;
    return;
  }
  resumeHold = { songId: id, sec: target, untilMs: Date.now() + Math.max(0, holdMs) };
}

export function clearResumeHold(songId) {
  if (songId == null) {
    resumeHold = null;
    return;
  }
  if (resumeHold && Number(resumeHold.songId) === Number(songId)) resumeHold = null;
}

function resumeHoldSecFor(songId, livePos) {
  if (!resumeHold || Number(resumeHold.songId) !== Number(songId)) return null;
  if (Date.now() > resumeHold.untilMs) {
    resumeHold = null;
    return null;
  }
  const live = Number(livePos) || 0;
  // Catch-up after our resume seek landed.
  if (live + RESUME_HOLD_SLACK_SEC >= resumeHold.sec) {
    resumeHold = null;
    return null;
  }
  // Host reports a real mid position far from the hold — user scrubbed the
  // host bar (or seek landed elsewhere). Stop pinning the list to the old bookmark.
  if (live >= 5 && Math.abs(live - resumeHold.sec) > 15) {
    resumeHold = null;
    return null;
  }
  return resumeHold.sec;
}

/** Last host-reported current_time (raw). Used to tell scrub/rewind from stale lag. */
let lastHostTimeRaw = null;
/**
 * The host can swap current_song to the new track before resetting current_time.
 * Until the new track's clock agrees with our own position, reject those raw
 * samples so the previous track's time cannot be written onto this episode.
 */
let unsettledSongId = null;
const CLOCK_SETTLE_SLACK_SEC = 5;
/** While buffering, require host position to advance roughly in real time. */
let bufferingSample = null;
const BUFFERING_PROGRESS_SLACK_SEC = 2;

/**
 * Position for UI and persistence.
 *
 * Deliberately does NOT add wall-clock time here: during buffering the host can
 * report is_playing=true while current_time is frozen, so extrapolation made
 * the list run ahead of the audible playhead. Host state events and the
 * foreground poll in actions.js provide fresh positions; this value is the last
 * accepted host position.
 */
export function livePositionSec(snap) {
  const s = snap || get();
  return typeof s.positionSec === "number" && Number.isFinite(s.positionSec) ? s.positionSec : 0;
}

function emit() {
  const snap = { ...state, current: state.current ? { ...state.current } : null };
  listeners.forEach((fn) => {
    try {
      fn(snap);
    } catch (_) {
      /* view errors must not break the state loop */
    }
  });
}

function set(patch) {
  if (patch && Object.prototype.hasOwnProperty.call(patch, "positionSec")) {
    state.positionObservedAt = Date.now();
  }
  Object.assign(state, patch);
  emit();
}

/**
 * Leave-position estimate for a track that kept playing while this page was
 * hidden and its position polls were frozen or skipped.
 *
 * livePositionSec stays the last accepted host clock. This only adds wall time
 * since that sample, and only while the snapshot is still playing and not
 * buffering. If the gap is longer than the remaining audio plus a small slack,
 * the playhead may have been paused, so the stored position is kept.
 */
export const BACKGROUND_ESTIMATE_SLACK_SEC = 45;

export function estimatedPlayingPositionSec(snap, now = Date.now()) {
  const s = snap || get();
  const pos = livePositionSec(s);
  if (!s || s.phase !== "playing" || s.buffering === true) return pos;
  const at = Number(s.positionObservedAt);
  if (!Number.isFinite(at) || at <= 0) return pos;
  const elapsed = (now - at) / 1000;
  if (!(elapsed > 2)) return pos;
  const dur = typeof s.durationSec === "number" && s.durationSec > 0 ? s.durationSec : null;
  if (dur != null) {
    const remaining = Math.max(0, dur - pos);
    if (elapsed > remaining + BACKGROUND_ESTIMATE_SLACK_SEC) return pos;
    return Math.min(dur, pos + elapsed);
  }
  return pos + elapsed;
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function get() {
  return { ...state, current: state.current ? { ...state.current } : null };
}

export function beginPrepare(episode) {
  unsettledSongId = null;
  lastHostTimeRaw = null;
  bufferingSample = null;
  set({ phase: "preparing", current: episode, error: null, hostHint: null, buffering: true });
}

export function prepareFailed(message) {
  set({
    phase: "prepare_error",
    error: message || "准备音频失败",
    current: state.current ? { ...state.current, songId: null } : null,
    buffering: false,
  });
  bufferingSample = null;
}

export function beginPlayRequest(episodeWithSongId) {
  // Drop the previous track's clock immediately — otherwise a progress flush
  // between click and host switch can write the old position under the new
  // feedUrl/guid (list badge「串台」).
  const dur =
    episodeWithSongId &&
    typeof episodeWithSongId.durationSec === "number" &&
    episodeWithSongId.durationSec > 0
      ? episodeWithSongId.durationSec
      : null;
  clearResumeHold(null);
  lastHostTimeRaw = null;
  unsettledSongId = null;
  bufferingSample = { songId: episodeWithSongId?.songId ?? null, pos: 0, at: Date.now() };
  set({
    phase: "play_request",
    current: episodeWithSongId,
    error: null,
    positionSec: 0,
    durationSec: dur,
    hostSongId: episodeWithSongId && episodeWithSongId.songId != null ? episodeWithSongId.songId : null,
    hostClockTrusted: false,
    buffering: true,
  });
}

export function playFailed(message) {
  bufferingSample = null;
  set({ phase: "play_error", error: message || "播放失败", buffering: false });
}

export function setProgressCapable(v) {
  set({ progressCapable: !!v });
}

export function setPhase(phase, patch) {
  if (phase !== "playing" && phase !== "play_request" && phase !== "preparing") {
    bufferingSample = null;
    set({ phase, buffering: false, ...(patch || {}) });
    return;
  }
  set({ phase, ...(patch || {}) });
}

/** Merge fields into `current` without changing phase (identity hydrate after host song change). */
export function patchCurrent(fields) {
  if (!state.current || !fields) return;
  set({ current: { ...state.current, ...fields } });
}

export function markAudioFocusPause() {
  if (state.phase === "playing") {
    bufferingSample = null;
    set({ phase: "paused", hostHint: "音频焦点暂停（非故障）", buffering: false });
  }
}

/** Host payloads use snake_case or camelCase depending on client/bridge. */
function hostCurrentSong(hostState) {
  if (!hostState || typeof hostState !== "object") return null;
  const cur = hostState.current_song != null ? hostState.current_song : hostState.currentSong;
  return cur && typeof cur === "object" ? cur : null;
}

function hostIsPlaying(hostState) {
  if (!hostState || typeof hostState !== "object") return false;
  if (typeof hostState.is_playing === "boolean") return hostState.is_playing;
  if (typeof hostState.isPlaying === "boolean") return hostState.isPlaying;
  return false;
}

function hostCurrentTimeSec(hostState, fallback) {
  if (!hostState || typeof hostState !== "object") return fallback;
  if (typeof hostState.current_time === "number" && Number.isFinite(hostState.current_time)) {
    return hostState.current_time;
  }
  if (typeof hostState.currentTime === "number" && Number.isFinite(hostState.currentTime)) {
    return hostState.currentTime;
  }
  return fallback;
}

/** Fold a host `getState()` / state-change payload into the snapshot. */
export function applyHostState(hostState) {
  if (!hostState) return;

  {
    const raw =
      hostState.source_playlist_id != null
        ? hostState.source_playlist_id
        : hostState.sourcePlaylistId;
    const n = Number(raw);
    set({ sourcePlaylistId: Number.isFinite(n) && n > 0 ? n : null });
  }

  const playing = hostIsPlaying(hostState);
  const cur = hostCurrentSong(hostState);
  const hostSongId = cur && typeof cur.id === "number" ? cur.id : null;
  const matched = !!(
    state.current &&
    state.current.songId != null &&
    hostSongId != null &&
    hostSongId === state.current.songId
  );

  const prevHostId =
    state.hostSongId != null
      ? Number(state.hostSongId)
      : state.current && state.current.songId != null
        ? Number(state.current.songId)
        : null;
  const songChanged =
    hostSongId != null &&
    prevHostId != null &&
    Number.isFinite(prevHostId) &&
    Number(hostSongId) !== prevHostId;
  const awaitingRequest = state.phase === "play_request" || state.phase === "preparing";
  const wantId =
    state.current && state.current.songId != null ? Number(state.current.songId) : null;
  const staleRequestTrack =
    awaitingRequest && wantId != null && hostSongId != null && Number(hostSongId) !== wantId;

  const d =
    typeof hostState.duration === "number" && hostState.duration > 0
      ? hostState.duration
      : songChanged
        ? null
        : state.durationSec;

  const hostProvidedTime =
    typeof hostState.current_time === "number" || typeof hostState.currentTime === "number";
  // Track change without a fresh current_time must NOT inherit the previous
  // song's positionSec — that made「下一首」列表进度看起来像上一集。
  const tRaw = hostProvidedTime
    ? hostCurrentTimeSec(hostState, 0)
    : songChanged
      ? 0
      : hostCurrentTimeSec(hostState, state.positionSec);

  let t = tRaw;
  let ignoreHostClock = false;
  let acceptHostTime = hostProvidedTime;

  // A marker from an earlier/unknown track must not suppress a legitimate
  // first sample (for example opening the plugin mid-playback).
  if (
    unsettledSongId != null &&
    (prevHostId == null || hostSongId == null || Number(unsettledSongId) !== Number(hostSongId))
  ) {
    unsettledSongId = null;
  }

  const startsNewTrack =
    !staleRequestTrack &&
    hostSongId != null &&
    (songChanged || (awaitingRequest && wantId != null && Number(wantId) === Number(hostSongId)));

  if (startsNewTrack) {
    // The host may already name the new song while current_time still belongs
    // to the previous one. Start at 0 and wait for a consistent sample; own
    // resume/chapter seeks will establish the real position below.
    t = 0;
    unsettledSongId = hostSongId;
    lastHostTimeRaw = null;
    acceptHostTime = false;
  } else if (
    !staleRequestTrack &&
    unsettledSongId != null &&
    hostSongId != null &&
    Number(unsettledSongId) === Number(hostSongId) &&
    hostProvidedTime
  ) {
    const live = livePositionSec();
    if (Number.isFinite(live) && Math.abs(tRaw - live) <= CLOCK_SETTLE_SLACK_SEC) {
      unsettledSongId = null;
    } else {
      ignoreHostClock = true;
      acceptHostTime = false;
      t = Number.isFinite(live) ? live : state.positionSec;
    }
  }

  // Sparse host snapshots lag the live clock — prefer live for stale ticks.
  // But if the host itself rewound (scrub / prev-restart mid→0), accept tRaw.
  // Never prefer live across a song change (clock still belongs to the prior track).
  if (
    !startsNewTrack &&
    !ignoreHostClock &&
    matched &&
    !songChanged &&
    state.phase === "playing" &&
    hostProvidedTime
  ) {
    const live = livePositionSec();
    const hostRewound =
      lastHostTimeRaw != null && Number.isFinite(lastHostTimeRaw) && tRaw < lastHostTimeRaw - 2;
    const hostNearStartFromMid = tRaw < 2.5 && Number.isFinite(live) && live >= 8;
    if (hostRewound || hostNearStartFromMid) {
      t = tRaw;
    } else if (Number.isFinite(live) && live > tRaw + 1) {
      t = live;
    }
  }
  if (acceptHostTime && !startsNewTrack && !ignoreHostClock && hostProvidedTime) {
    lastHostTimeRaw = tRaw;
  }
  const hostClockTrusted = !startsNewTrack && !ignoreHostClock;

  // Buffering is UI-only: a request can be "playing" in the host while the
  // actual clock is still parked. Keep the spinner until host current_time makes
  // real-time progress; a seek jump alone only moves the baseline.
  const sampleNow = Date.now();
  let nextBuffering = state.buffering === true;
  let nextBufferingSample = bufferingSample;
  if (
    nextBufferingSample &&
    (hostSongId == null || Number(nextBufferingSample.songId) !== Number(hostSongId))
  ) {
    nextBufferingSample = null;
  }
  if (startsNewTrack) {
    nextBuffering = true;
    nextBufferingSample = hostSongId != null ? { songId: hostSongId, pos: 0, at: sampleNow } : null;
  } else if (
    nextBuffering &&
    hostSongId != null &&
    hostProvidedTime &&
    !staleRequestTrack &&
    (matched || (awaitingRequest && wantId != null && Number(wantId) === Number(hostSongId)))
  ) {
    if (!nextBufferingSample || Number(nextBufferingSample.songId) !== Number(hostSongId)) {
      nextBufferingSample = { songId: hostSongId, pos: tRaw, at: sampleNow };
    } else {
      const delta = tRaw - nextBufferingSample.pos;
      const elapsed = Math.max(0, (sampleNow - nextBufferingSample.at) / 1000);
      if (delta > 0.05 && delta <= elapsed + BUFFERING_PROGRESS_SLACK_SEC) {
        nextBuffering = false;
        nextBufferingSample = null;
      } else if (Math.abs(delta) > 0.05) {
        // Seek jump (large forward/backward) is not audible playback progress.
        nextBufferingSample = { songId: hostSongId, pos: tRaw, at: sampleNow };
      }
    }
  }
  if (!playing && state.phase !== "play_request" && state.phase !== "preparing") {
    nextBuffering = false;
    nextBufferingSample = null;
  }
  bufferingSample = nextBufferingSample;

  // Keep the UI current in sync when the host reports a song (queue row / host bar).
  // Never spread the previous episode's feedUrl/guid onto a new songId — that made
  // progress flushes write the next track's host duration into the previous episode.
  let nextCurrent = state.current;
  if (cur && hostSongId != null) {
    if (!nextCurrent || nextCurrent.songId !== hostSongId) {
      nextCurrent = {
        songId: hostSongId,
        title: cur.title || "#" + hostSongId,
        showTitle: cur.album || cur.artist || "",
      };
      // New song — do not compare rewinds against the previous track's host time,
      // and drop any resume-hold pin from the prior row.
      lastHostTimeRaw = null;
      clearResumeHold(null);
    }
  }

  if (state.phase === "play_request" || state.phase === "preparing") {
    // setQueue is in flight: host often still reports the *previous* track for
    // a beat. Adopting that song as current would fight the request (resume the
    // old row / fail sync / look like「跳到上一条」). Wait until host matches.
    if (
      wantId != null &&
      Number.isFinite(wantId) &&
      hostSongId != null &&
      Number(hostSongId) !== wantId
    ) {
      set({
        hostSongId,
        hostHint: playing ? "正在切换到所选单集…" : state.hostHint,
        hostClockTrusted: false,
        buffering: nextBuffering,
      });
      return;
    }
    if (playing) {
      set({
        phase: "playing",
        current: matched ? state.current : nextCurrent,
        hostSongId,
        positionSec: t,
        durationSec: d,
        error: null,
        hostHint: null,
        hostClockTrusted,
        buffering: nextBuffering,
      });
      return;
    }
    if (matched || hostSongId === (state.current && state.current.songId)) {
      set({
        phase: playing ? "playing" : "paused",
        current: matched ? state.current : nextCurrent,
        hostSongId,
        positionSec: t,
        durationSec: d,
        error: null,
        hostHint: playing ? null : "已选中当前集，等待出声…",
        hostClockTrusted,
        buffering: nextBuffering,
      });
      return;
    }
  }

  const settledPhases = ["playing", "paused", "play_request", "idle", "ended"];
  if (settledPhases.includes(state.phase)) {
    if (playing) {
      set({
        phase: "playing",
        current: nextCurrent,
        hostSongId,
        positionSec: t,
        durationSec: d,
        hostHint: null,
        hostClockTrusted,
        buffering: nextBuffering,
      });
    } else if (state.phase === "playing") {
      set({
        phase: "paused",
        current: nextCurrent,
        hostSongId,
        positionSec: t,
        durationSec: d,
        hostClockTrusted,
        buffering: nextBuffering,
      });
    } else if (matched || hostSongId != null) {
      set({
        phase: state.phase === "ended" ? "ended" : "paused",
        current: nextCurrent,
        hostSongId,
        positionSec: t,
        durationSec: d,
        hostClockTrusted,
        buffering: nextBuffering,
      });
    } else {
      set({
        hostSongId,
        positionSec: t,
        durationSec: d,
        hostClockTrusted,
        buffering: nextBuffering,
      });
    }
  } else {
    set({
      hostSongId,
      current: nextCurrent || state.current,
      hostClockTrusted,
      buffering: nextBuffering,
    });
  }

  // Ended heuristic: host stops at the true tail without a dedicated event.
  // Keep this tight (≈1.5s) — the ~3s near-end window is for badges /
  //「移除已听完」/ advance-complete, NOT for treating a mid-tail pause as ended.
  if (
    !playing &&
    d != null &&
    d > 0 &&
    t >= d - 1.5 &&
    nextCurrent &&
    hostSongId != null &&
    nextCurrent.songId === hostSongId
  ) {
    set({
      phase: "ended",
      current: nextCurrent,
      hostSongId,
      positionSec: d,
      durationSec: d,
      hostClockTrusted,
      buffering: nextBuffering,
    });
  }
}

/** Song id the host is currently pointing at. */
export function currentSongId(snap) {
  const s = snap || get();
  if (s.hostSongId != null) return s.hostSongId;
  if (s.current && s.current.songId != null) return s.current.songId;
  return null;
}

const PHASE_LABELS = {
  preparing: "准备中",
  play_request: "请求中",
  playing: "正在播放",
  paused: "已暂停",
  prepare_error: "出错",
  play_error: "出错",
  ended: "已听完",
};

export function phaseLabel(phase) {
  return PHASE_LABELS[phase] || "";
}

/**
 * Progress for one list row, overlaying live host position for the current song.
 *
 * Stored `completed` is sticky by design (it drives「移除已听完」), so it must not
 * win while the same episode is actively playing again near the start —
 * otherwise a re-listen shows a checkmark at 5:19/16:09.
 *
 * While an explicit resume seek is in flight, host time often stays near 0 —
 * `holdResumeProgress` keeps the bookmark visible. Do **not** fall back to
 * stored mid-progress for every ~0 host report:「从列表开头播放」also starts at 0
 * and must show live time, not the old bookmark.
 */
export function liveProgressFor(song, snap) {
  const playingId = currentSongId(snap);
  let prog = song && song.progress ? { ...song.progress } : null;
  if (song && playingId != null && Number(song.id) === Number(playingId) && snap) {
    let pos = livePositionSec(snap);
    const epDur =
      (typeof song.duration === "number" && song.duration > 0 ? song.duration : null) ||
      (typeof song.durationSec === "number" && song.durationSec > 0 ? song.durationSec : null) ||
      (snap.current && typeof snap.current.durationSec === "number" && snap.current.durationSec > 0
        ? snap.current.durationSec
        : null);
    const hostDur =
      typeof snap.durationSec === "number" && snap.durationSec > 0 ? snap.durationSec : null;
    const holdSec = resumeHoldSecFor(song.id, pos);
    if (holdSec != null) pos = Math.max(pos, holdSec);
    const dur = resolveDurationSec(
      hostDur != null ? { durationSec: hostDur } : prog,
      epDur,
      pos
    );
    const ended = snap.phase === "ended";
    // An explicit「取消已听完」stays visible even while the player is still
    // sitting on the ended state from before the cancel. A later natural
    // finish clears the stored flag, and then ended shows completed again.
    const manualUncompleted = prog?.manualUncompleted === true;
    // Replaying after a previous finish: only treat as completed when the live
    // position really is at the tail (same near-end SoT as the server).
    const atTail = !manualUncompleted && (ended || isNearEnd(pos, dur));
    prog = {
      positionSec: ended && dur > 0 ? dur : pos,
      durationSec: dur,
      completed: atTail,
      // Keep an explicit user「已听完」mark through ordinary live playback.
      manualCompleted: prog?.manualCompleted === true,
      manualUncompleted,
    };
  }
  return prog;
}
