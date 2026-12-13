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

/**
 * Host `onStateChange` often only fires on play/pause/seek — not every second.
 * Anchor wall-clock to the last trusted host position so the UI can tick locally
 * while `phase === "playing"`.
 */
let clock = { wallMs: 0, positionSec: 0, running: false };

function syncClock(positionSec, running) {
  clock = {
    wallMs: Date.now(),
    positionSec: Math.max(0, Number(positionSec) || 0),
    running: !!running,
  };
}

/** Position for UI: host snapshot, plus elapsed time while playing. */
export function livePositionSec(snap) {
  const s = snap || get();
  const base =
    typeof s.positionSec === "number" && Number.isFinite(s.positionSec) ? s.positionSec : 0;
  if (!(s.phase === "playing" && clock.running)) return base;
  const elapsed = (Date.now() - clock.wallMs) / 1000;
  let next = clock.positionSec + Math.max(0, elapsed);
  const dur = typeof s.durationSec === "number" && s.durationSec > 0 ? s.durationSec : null;
  if (dur != null) next = Math.min(next, dur);
  return next;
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
  const phaseChanged = Object.prototype.hasOwnProperty.call(patch, "phase");
  const posChanged = Object.prototype.hasOwnProperty.call(patch, "positionSec");
  // If we are pausing/ending without a fresh host time, freeze at the extrapolated
  // live position so the bar does not jump backwards to a stale snapshot.
  if (phaseChanged && !posChanged && state.phase === "playing" && patch.phase !== "playing") {
    patch = { ...patch, positionSec: livePositionSec() };
  }
  Object.assign(state, patch);
  if (phaseChanged || posChanged) {
    syncClock(state.positionSec, state.phase === "playing");
  }
  emit();
}

export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function get() {
  return { ...state, current: state.current ? { ...state.current } : null };
}

export function beginPrepare(episode) {
  set({ phase: "preparing", current: episode, error: null, hostHint: null });
}

export function prepareFailed(message) {
  set({
    phase: "prepare_error",
    error: message || "准备音频失败",
    current: state.current ? { ...state.current, songId: null } : null,
  });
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
  set({
    phase: "play_request",
    current: episodeWithSongId,
    error: null,
    positionSec: 0,
    durationSec: dur,
    hostSongId: episodeWithSongId && episodeWithSongId.songId != null ? episodeWithSongId.songId : null,
  });
}

export function playFailed(message) {
  set({ phase: "play_error", error: message || "播放失败" });
}

export function setProgressCapable(v) {
  set({ progressCapable: !!v });
}

export function setPhase(phase, patch) {
  set({ phase, ...(patch || {}) });
}

/** Merge fields into `current` without changing phase (identity hydrate after host song change). */
export function patchCurrent(fields) {
  if (!state.current || !fields) return;
  set({ current: { ...state.current, ...fields } });
}

export function markAudioFocusPause() {
  if (state.phase === "playing") set({ phase: "paused", hostHint: "音频焦点暂停（非故障）" });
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

  const playing = !!hostState.is_playing;
  const cur = hostState.current_song;
  const hostSongId = cur && typeof cur.id === "number" ? cur.id : null;
  const t = typeof hostState.current_time === "number" ? hostState.current_time : state.positionSec;
  const d =
    typeof hostState.duration === "number" && hostState.duration > 0
      ? hostState.duration
      : state.durationSec;

  const matched = !!(
    state.current &&
    state.current.songId != null &&
    hostSongId != null &&
    hostSongId === state.current.songId
  );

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
    }
  }

  if (state.phase === "play_request" || state.phase === "preparing") {
    const wantId =
      state.current && state.current.songId != null ? Number(state.current.songId) : null;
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
      });
    } else if (state.phase === "playing") {
      set({ phase: "paused", current: nextCurrent, hostSongId, positionSec: t, durationSec: d });
    } else if (matched || hostSongId != null) {
      set({
        phase: state.phase === "ended" ? "ended" : "paused",
        current: nextCurrent,
        hostSongId,
        positionSec: t,
        durationSec: d,
      });
    } else {
      set({ hostSongId, positionSec: t, durationSec: d });
    }
  } else {
    set({ hostSongId, current: nextCurrent || state.current });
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
    set({ phase: "ended", current: nextCurrent, hostSongId, positionSec: d, durationSec: d });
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
    // Replaying after a previous finish: only treat as completed when the live
    // position really is at the tail (same near-end SoT as the server).
    const atTail = ended || isNearEnd(pos, dur);
    prog = {
      positionSec: ended && dur > 0 ? dur : pos,
      durationSec: dur,
      completed: atTail,
    };
  }
  return prog;
}
