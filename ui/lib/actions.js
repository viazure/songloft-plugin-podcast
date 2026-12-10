/**
 * Playback + mutation actions shared by all views.
 *
 * Views never talk to the host player directly: they call these helpers, which
 * keep `PlaybackState` and the data store in sync.
 */

import { api } from "./api.js";
import { resolveSpeakerCastPlan } from "./castPlan.js";
import * as Host from "./host.js";
import * as Playback from "./playback.js";
import { getData, patch } from "./store.js";
import { effectiveProgress, fmtSec, isNearEnd } from "./format.js";
import { resumeSeekSec } from "./resumePosition.js";
import { toast, clearToast } from "./toast.js";
import { openModal, uiConfirm, closeModal } from "./modal.js";
import { escapeHtml } from "./dom.js";
import {
  buildQueueIndex,
  episodeKey,
  isInPodcastQueue as isEpInQueue,
  resolveQueueSongId,
} from "./queueMembership.js";
import {
  appendPendingSong,
  createQueueWriteTracker,
  hasPendingSong,
  pinQueueSongsLocally,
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
  REPLACE_PLAYBACK_MESSAGE,
  REPLACE_PLAYBACK_OK,
  REPLACE_PLAYBACK_TITLE,
  decidePlayAction,
  readHostPlayback,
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
let lastProgressDedupeKey = "";
/** Coalesce overlapping visibility / refreshFromHost resyncs. */
let resyncProgressInFlight = null;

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
 * Persist current position. Default merges with Math.max on the server.
 * Pass `{ seek: true }` after an explicit scrub so rewinds stick.
 * While playing, prefer the extrapolated live clock so sparse host snapshots
 * do not under-report. Duplicate same-second writes within the dedupe window
 * are skipped (visibility resync + foreground timer + onStateChange).
 */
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
  const durationSec =
    (typeof cur.durationSec === "number" && cur.durationSec > 0 ? cur.durationSec : null) ||
    snap.durationSec;
  const completed = snap.phase === "ended";
  const positionSec =
    typeof opts.positionSec === "number" && Number.isFinite(opts.positionSec)
      ? Math.max(0, opts.positionSec)
      : snap.phase === "playing"
        ? Playback.livePositionSec(snap)
        : snap.positionSec;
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
  try {
    // Omit completed:false so max-mode upsert keeps sticky finish marks.
    // completed:true still sent when phase === "ended"; seek clears via seek:true.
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
    await api.saveProgress(body);
    return true;
  } catch (_) {
    /* progress is best-effort */
    return false;
  }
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
      before.phase === "playing" ? Playback.livePositionSec(before) : before.positionSec;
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
      await completePreviousIfNearEnd(prevId, prevCurrent, prevPos, prevDur);
    }
    await flushProgress();
  })();

  try {
    await resyncProgressInFlight;
  } finally {
    resyncProgressInFlight = null;
  }
}

/** Test helper: clear flush dedupe / in-flight coalescing. */
export function __resetProgressFlushForTests() {
  lastProgressFlush = 0;
  lastProgressDedupeKey = "";
  resyncProgressInFlight = null;
}

/** Optimistically mirror a resume position onto the in-memory「播客」row. */
function patchQueueSongProgress(songId, positionSec, durationSec) {
  const id = Number(songId);
  if (!Number.isFinite(id) || !(Number(positionSec) > 0)) return;
  const songs = getData().queueSongs || [];
  let changed = false;
  const next = songs.map((s) => {
    if (!s || Number(s.id) !== id) return s;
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
        positionSec: Number(positionSec),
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

/** Mark a「播客」row completed in local state. Does not change playlist membership. */
function markQueueSongCompleted(songId) {
  const id = Number(songId);
  if (!Number.isFinite(id) || id <= 0) return;
  const songs = getData().queueSongs || [];
  let changed = false;
  const next = songs.map((s) => {
    if (!s || Number(s.id) !== id) return s;
    if (s.progress && s.progress.completed) return s;
    changed = true;
    return {
      ...s,
      progress: {
        ...(s.progress || {}),
        completed: true,
      },
    };
  });
  if (changed) {
    patch({ queueSongs: next });
    notifyQueueViews();
  }
}

/**
 * Host often auto-advances without an `ended` phase. If the previous track was
 * already near its end, mark it completed. Playlist membership is unchanged.
 */
async function completePreviousIfNearEnd(prevId, prevCurrent, prevPos, prevDur) {
  if (prevId == null) return;
  const song = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(prevId));
  if (!song) return;
  const pos = Math.max(
    Number(prevPos) || 0,
    (song.progress && Number(song.progress.positionSec)) || 0
  );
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
      .catch(() => {});
  }
  markQueueSongCompleted(prevId);
}

/** Auto-advance / host next: seek saved mid-progress (playEpisode does its own seek). */
let lastAutoResumeSongId = null;
/** Prevents overlapping auto-resume attempts for the same songId. */
let autoResumeInFlight = null;
const AUTO_RESUME_RETRY = 5;
const AUTO_RESUME_GAP_MS = 400;

/**
 * Seek to a saved bookmark after play has started.
 * @returns {Promise<number|null>} landed resume seconds, or null
 */
async function seekToResumeBookmark(songId, ep, ctx, opts = {}) {
  const resumeSec = await resolveResumeSeekSec(ep, songId, ctx);
  if (resumeSec == null) return null;
  const retries = opts.retries != null ? opts.retries : 1;
  const gapMs = opts.gapMs != null ? opts.gapMs : 0;
  let landed = false;
  for (let i = 0; i < retries; i++) {
    if (opts.requireCurrent !== false && Number(Playback.currentSongId()) !== Number(songId)) {
      return null;
    }
    let seekOk = false;
    try {
      await Host.seek(resumeSec);
      seekOk = true;
    } catch (_) {
      /* retry */
    }
    if (!seekOk && retries === 1) break;
    Playback.holdResumeProgress(songId, resumeSec);
    patchQueueSongProgress(songId, resumeSec, (ctx && ctx.durationSec) || null);
    const snap = Playback.get();
    Playback.setPhase(snap.phase === "playing" ? "playing" : snap.phase || "paused", {
      positionSec: resumeSec,
    });
    if (retries === 1) {
      landed = seekOk;
      break;
    }
    if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
    try {
      const st = await Host.getState();
      const curId = st && st.current_song && st.current_song.id;
      if (curId != null && Number(curId) !== Number(songId)) return null;
      const t = st && typeof st.current_time === "number" ? st.current_time : 0;
      if (t >= resumeSec - 3) {
        landed = true;
        break;
      }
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
  notify(`已从 ${fmtSec(resumeSec)} 继续`, "ok");
  if (ctx && ctx.feedUrl && ctx.guid) {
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
      .catch(() => {});
  }
  return resumeSec;
}

async function maybeResumeAfterTrackChange(songId) {
  if (songId == null) return;
  const snap0 = Playback.get();
  // playEpisode owns seek while a deliberate play request is in flight.
  if (snap0.phase === "play_request" || snap0.phase === "preparing") return;
  if (Number(lastAutoResumeSongId) === Number(songId)) return;
  if (Number(autoResumeInFlight) === Number(songId)) return;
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

export function startProgressTracking() {
  if (!caps.available || !caps.hasPlayer) return () => {};
  let off = null;
  try {
    off = Host.onStateChange((st) => {
      const before = Playback.get();
      const prevId = Playback.currentSongId(before);
      // Prefer the extrapolated clock while playing — host snapshots are sparse and
      // can sit several seconds behind the near-end window (~3s).
      const prevPos =
        before.phase === "playing" ? Playback.livePositionSec(before) : before.positionSec;
      const prevDur = before.durationSec;
      const prevCurrent = before.current ? { ...before.current } : null;

      Playback.applyHostState(st);
      hydrateCurrentIdentityFromLists();
      const snap = Playback.get();
      const nextId = Playback.currentSongId(snap);

      if (prevId != null && nextId != null && Number(prevId) !== Number(nextId)) {
        void completePreviousIfNearEnd(prevId, prevCurrent, prevPos, prevDur);
        void maybeResumeAfterTrackChange(nextId);
      }
      if (snap.phase === "ended") {
        markQueueSongCompleted(Playback.currentSongId(snap));
      }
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
      const pos =
        typeof st.current_time === "number" ? st.current_time : snap.positionSec;
      const completed = snap.phase === "ended";
      const key = progressDedupeKey(cur.feedUrl, cur.guid, pos, completed);
      const now = Date.now();
      // Same as flushProgress: skip only identical keys inside the window.
      // completed:true must still write after a recent position flush.
      if (key === lastProgressDedupeKey && now - lastProgressFlush < PROGRESS_FLUSH_DEDUPE_MS) {
        return;
      }
      lastProgressFlush = now;
      lastProgressDedupeKey = key;
      // Never persist completed from the soft near-end window — wrong/short
      // metadata would sticky-mark「已听完」while lots of audio remained.
      // Omit completed:false (same as flushProgress): this is a max-mode write,
      // and only an explicit seek / explicit replay may clear「已听完」.
      const body = {
        feedUrl: cur.feedUrl,
        guid: cur.guid,
        positionSec: pos,
        durationSec,
        lastSongId: cur.songId || undefined,
        lastPlayedAt: cur.songId ? Date.now() : undefined,
      };
      if (completed) body.completed = true;
      api.saveProgress(body).catch(() => {});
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
    if (typeof document !== "undefined") {
      if (document.visibilityState !== "visible" || document.hidden) return;
    }
    const snap = Playback.get();
    if (snap.phase !== "playing") return;
    void flushProgress();
  }, FOREGROUND_FLUSH_INTERVAL_MS);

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
      notify("读取播放列表失败（需宿主 playlists 权限）", "warn");
      return getData();
    }
    // Missing `songs` is incomplete — not a successful empty playlist.
    if (!Array.isArray(r.songs)) return getData();
    applyHostQueueListing(r);
  } catch (e) {
    if (queueWrites.isPending() || !shouldApplyQueueResponse(token, queueWrites)) {
      return getData();
    }
    notify("读取播放列表失败（需宿主 playlists 权限）", "warn");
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

/** The queue panel registers the pin animation (move-to-front transition). */
let queuePinRunner = null;

/** @param {(phase: "before"|"after", songId: number) => (void|Promise<void>)} fn */
export function setQueuePinRunner(fn) {
  queuePinRunner = typeof fn === "function" ? fn : null;
}

async function runQueuePinPhase(phase, songId) {
  if (typeof queuePinRunner !== "function") return;
  try {
    await queuePinRunner(phase, songId);
  } catch (_) {
    /* animation must not block playback */
  }
}

/** True when the play-front payload actually has the target at row 0. */
export function playFrontTargetIsFirst(result, songId) {
  if (!result || result.ok === false) return false;
  const ids = Array.isArray(result.songIds) ? result.songIds.map(Number) : [];
  return ids.length > 0 && ids[0] === Number(songId);
}

const PLAY_FRONT_FAIL =
  "未能把这一集写到「播客」列表第一位。当前播放顺序未改，稍后可刷新列表核对。";

/**
 * Persist the optimistic pin after playback has been issued.
 * Never apply a server list whose first id is not the target.
 */
async function persistPlayFrontAfterStart({ songId, episode, gen, playlistIdRef }) {
  try {
    const moved = await api.queuePlayFront(songId);
    if (!playFrontTargetIsFirst(moved, songId)) {
      notify(
        moved && moved.error
          ? `${PLAY_FRONT_FAIL}（${String(moved.error)}）`
          : PLAY_FRONT_FAIL,
        "err"
      );
      return;
    }
    if (Number.isFinite(Number(moved.playlistId))) {
      const playlistId = Number(moved.playlistId);
      if (playlistIdRef) playlistIdRef.value = playlistId;
      if (moved.playlistName) {
        const data = getData();
        patch({
          queueMeta: {
            playlistId,
            playlistName: moved.playlistName,
          },
          queueSongs: data.queueSongs,
        });
      }
    }
    // Confirmed first id matches; sync metadata without clobbering the pin.
    applyQueueOrderLocally(
      moved.songIds.map(Number).filter(Number.isFinite),
      episode
    );
    await reloadQueueIfCurrent(gen);
  } catch (e) {
    notify(`${PLAY_FRONT_FAIL}（${String((e && e.message) || e)}）`, "err");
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
  return getData();
}

export async function reloadEpisodes(id) {
  const r = await api.getEpisodes(id);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || "加载剧集失败" };
  const items = (r.episodes || []).map((ep) => ({ ...ep, subscriptionId: id, showTitle: r.title }));
  patch({ episodes: items, activeShowId: id });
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
        },
      })),
    });
  } catch (_) {
    /* keep the previous list */
  }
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
  for (let i = 0; i < 10; i++) {
    try {
      const st = await Host.getState();
      Playback.applyHostState(st);
      const snap = Playback.get();
      if (["playing", "paused", "ended"].includes(snap.phase)) return true;
      if (st && st.current_song && st.current_song.id === songId) {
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
 * Resolve a resume seek target from row progress, queue row, or server progress.
 * Returns null to start from 0 (no/tiny progress, or already finished).
 */
async function resolveResumeSeekSec(ep, songId, ctx) {
  const queueSong = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(songId));
  /** @type {Array<object>} */
  const candidates = [];
  if (ep && ep.progress) candidates.push(ep.progress);
  if (queueSong && queueSong.progress) candidates.push(queueSong.progress);
  if (ctx.feedUrl && ctx.guid && api.getProgressOne) {
    try {
      const r = await api.getProgressOne(ctx.feedUrl, ctx.guid);
      if (r && r.ok && r.progress) candidates.push(r.progress);
    } catch (_) {
      /* best-effort */
    }
  }
  const dur =
    (ctx && ctx.durationSec) ||
    (ep && ep.durationSec) ||
    (queueSong && (queueSong.durationSec != null ? queueSong.durationSec : queueSong.duration)) ||
    null;
  let best = null;
  for (const prog of candidates) {
    const sec = resumeSeekSec(prog, dur || (prog && prog.durationSec) || null);
    if (sec != null && (best == null || sec > best)) best = sec;
  }
  return best;
}

/**
 * Resume decision for one start: `resumeSec` (null = start from 0) plus whether a
 * stored row says「已听完」(healed completed, or position near the end).
 * `known` is false when no progress source could be read, so callers do not
 * mistake "unknown" for "nothing stored".
 */
async function resolveResumePlan(ep, songId, ctx) {
  const queueSong = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(songId));
  const candidates = [];
  if (ep && ep.progress) candidates.push(ep.progress);
  if (queueSong && queueSong.progress) candidates.push(queueSong.progress);
  let serverKnown = false;
  if (ctx && ctx.feedUrl && ctx.guid && api.getProgressOne) {
    try {
      const r = await api.getProgressOne(ctx.feedUrl, ctx.guid);
      serverKnown = true;
      if (r && r.ok && r.progress) candidates.push(r.progress);
    } catch (_) {
      /* best-effort */
    }
  }
  const dur =
    (ctx && ctx.durationSec) ||
    (ep && ep.durationSec) ||
    (queueSong && (queueSong.durationSec != null ? queueSong.durationSec : queueSong.duration)) ||
    null;
  let best = null;
  let finished = false;
  for (const prog of candidates) {
    const d = dur || (prog && prog.durationSec) || null;
    const sec = resumeSeekSec(prog, d);
    if (sec != null && (best == null || sec > best)) best = sec;
    const healed = effectiveProgress(prog, d);
    if (healed && (healed.completed || isNearEnd(healed.positionSec, healed.durationSec))) {
      finished = true;
    }
  }
  return { resumeSec: best, finished, known: candidates.length > 0 || serverKnown };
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
    return { ...s, progress: { ...s.progress, positionSec: 0, completed: false } };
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
 * Mid-track max-mode flushes never clear completed.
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
    await api.saveProgress(body);
  } catch (_) {
    return false;
  }
  patchQueueSongRelisten(songId);
  return true;
}

async function confirmReplacePlayback() {
  return uiConfirm({
    title: REPLACE_PLAYBACK_TITLE,
    message: REPLACE_PLAYBACK_MESSAGE,
    okText: REPLACE_PLAYBACK_OK,
  });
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
 * 「播客」is the playback queue itself: the chosen episode is moved to row 0
 * first, then the host gets `setQueue` with that whole order and startIndex 0.
 * List rows (`{ fromWaitlist: true }`) and rows outside the list behave the
 * same — there is no "only this episode" path and no separate listen-later copy.
 *
 * Cancelling a replacement confirm leaves both the music and the queue order
 * untouched; the move only happens after the user agrees.
 *
 * @param {object} ep
 * @param {{forcePrepare?: boolean, fromWaitlist?: boolean}} [opts]
 */
export async function playEpisode(ep, opts = {}) {
  if (!caps.available || !caps.hasPlayer) {
    notify("宿主播放器不可用", "warn");
    return;
  }
  if (!Host.hasSetQueue()) {
    notify(SET_QUEUE_UNAVAILABLE, "err");
    return;
  }
  if (typeof api.queuePlayFront !== "function") {
    notify("当前插件版本无法调整「播客」列表顺序，请刷新页面后重试", "err");
    return;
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
    if (!songId || opts.forcePrepare) {
      if (!canPrepareEpisode(ep, songId)) {
        notify("缺少订阅信息，无法准备音频", "err");
        return;
      }
      Playback.beginPrepare(ctx);
      const prep = await api.prepare(prepareRequestBody(ep, songId));
      if (!prep.ok) {
        Playback.prepareFailed(prep.error || "准备音频失败");
        notify(prep.error || "准备音频失败", "err");
        return;
      }
      songId = prep.songId;
      ctx.songId = songId;
    }

    const queueSongs = getData().queueSongs || [];
    const queueMeta = getData().queueMeta || null;
    // Target first, then the rest of「播客」in order. Start index is always 0.
    const intendedIds = queueIdsForStart(queueSongs, songId).ids;
    if (!intendedIds.length) {
      notify("没有可播放的内容", "warn");
      return;
    }

    let hostState = null;
    try {
      hostState = await Host.getState();
    } catch (_) {
      hostState = null;
    }
    const decision = decidePlayAction({
      host: readHostPlayback(hostState),
      targetSongId: songId,
      intendedIds,
      podcastPlaylistId: queueMeta ? queueMeta.playlistId : null,
    });

    if (decision.type === "noop-playing") {
      notify("正在播放这一集，且已在「播客」列表第一位，无需重新开始", "ok");
      return;
    }
    if (decision.type === "resume") {
      await Host.play();
      try {
        Playback.applyHostState(await Host.getState());
      } catch (_) {
        /* onStateChange will catch up */
      }
      // Host may sit at ~0 after a restart while the bookmark is mid-track.
      const resumed = await seekToResumeBookmark(songId, ep, ctx);
      if (resumed == null) notify("继续播放当前单集", "ok");
      return;
    }
    if (decision.type === "confirm-replace") {
      // Cancelling must not touch the music or the queue order.
      const ok = await confirmReplacePlayback();
      if (!ok) return;
    }

    const modeOk = await ensureSequentialPlayMode();
    if (modeOk === false) return;

    // Optimistic pin + play first; persist「播客」order in the background after
    // the play request has been issued. Cancelled confirms never reach here.
    let orderIds = decision.ids;
    let playlistId = queueMeta ? queueMeta.playlistId : null;
    const persistGen = beginQueueWrite();

    // Play/pin must not force-open the queue panel: keep whatever open/closed
    // state the user already has (same contract as addToQueue).
    await runQueuePinPhase("before", songId);
    applyQueueOrderLocally(orderIds, { ...ctx, songId, title: ctx.title, showTitle: ctx.showTitle });
    await runQueuePinPhase("after", songId);

    Playback.beginPlayRequest({ ...ctx, songId });
    // Claim auto-resume for this song so onStateChange does not double-seek
    // while playEpisode still owns the resume path.
    lastAutoResumeSongId = songId;
    try {
      await Host.replaceQueueAndPlay(orderIds, 0, {
        sourcePlaylistId: playlistId == null ? undefined : playlistId,
      });
    } catch (e) {
      Playback.playFailed(String((e && e.message) || e));
      notify(
        `播放请求失败：${String((e && e.message) || e)}。列表已在本页提前放到第一位，正在同步到「播客」列表。`,
        "err"
      );
      void persistPlayFrontAfterStart({
        songId,
        episode: { ...ctx, songId },
        gen: persistGen,
        playlistIdRef: { value: playlistId },
      });
      return;
    }
    try {
      await Host.setPlayMode("order");
    } catch (_) {
      /* older hosts may lack setPlayMode */
    }
    notify(`正在按「播客」列表顺序播放「${ctx.title || "当前单集"}」`, "ok");
    void persistPlayFrontAfterStart({
      songId,
      episode: { ...ctx, songId },
      gen: persistGen,
      playlistIdRef: { value: playlistId },
    });

    const ok = await syncPlayStateAfterRequest(songId);
    if (!ok) {
      Playback.playFailed("播放未确认成功（宿主未回报该曲状态）");
      notify("播放未确认成功。请确认在 Songloft 客户端内打开。", "err");
      return;
    }

    // Resume from saved progress so the list bookmark is actually useful.
    const resumeSec = await seekToResumeBookmark(songId, ep, ctx, { warnOnFail: true });

    if (ctx.feedUrl && ctx.guid) {
      rememberMapping(songId, ctx.feedUrl, ctx.guid);
      if (resumeSec == null) {
        // Explicit play from the plugin that starts from the beginning. If the
        // episode was「已听完」, this is a replay: clear completed and rewind the
        // ledger to 0 (P2). Otherwise just touch lastSongId / lastPlayedAt.
        const plan = await resolveResumePlan(ep, songId, ctx);
        const cleared =
          plan.resumeSec == null && plan.finished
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
  } catch (e) {
    Playback.playFailed(String((e && e.message) || e));
    notify(String((e && e.message) || e), "err");
  }
}

/** Pause if the current song is playing, otherwise resume / start it. */
export async function togglePlayPause() {
  const snap = Playback.get();
  const cur = snap.current;
  try {
    if (snap.phase === "playing") {
      await Host.pause();
      try {
        Playback.applyHostState(await Host.getState());
      } catch (_) {
        /* onStateChange will catch up */
      }
      await flushProgress();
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
  if (btn) btn.setAttribute("aria-pressed", pressed);

  const key = episodeKey(feedUrl, guid);
  if (!key) return;

  document.querySelectorAll("[data-row]").forEach((row) => {
    if (episodeKey(row.getAttribute("data-feed"), row.getAttribute("data-guid")) !== key) return;
    const fav = row.querySelector('[data-act="fav"]');
    if (fav) fav.setAttribute("aria-pressed", pressed);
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
      `<p>投放通过「智能音箱」插件（entryPath <code>miot</code>）让小爱音箱播放「播客」歌单。</p>` +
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
    // 「播客」queue: the server moves this episode to row 0 and starts there.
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
    });
  } catch (e) {
    notify(String((e && e.message) || e), "err");
  }
}

/**
 * Play「播客」on the speaker, starting at the chosen episode.
 *
 * The server moves that episode to the front of the persistent「播客」playlist
 * (identified only by the id this plugin saved) and asks MIoT to play it in
 * order from index 0. No separate snapshot table is created or refilled, and a
 * failure or concurrency never produces a spare one.
 *
 * The order change happens before the play request, so it can stand even when
 * casting fails; the copy says so instead of promising otherwise.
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
  const songId =
    Number.isFinite(Number(opts.songId)) && Number(opts.songId) > 0
      ? Number(opts.songId)
      : songIds[0];
  // Empty「播客」after finishing the queue is normal. A cast that names the
  // episode must still seed position 1 instead of asking the user to pre-fill.
  if (!songIds.length && Number.isFinite(songId) && songId > 0) {
    songIds = [songId];
  }
  if (!songIds.length) {
    notify("「播客」列表为空，请先选择一集再投放", "warn");
    return;
  }
  try {
    notify("正在把这一集移到「播客」第一位并投放…", "muted");
    const r = await api.castMiotPlaylist({
      deviceId: opts.deviceId,
      songIds,
      songId,
    });
    if (r && r.ok) {
      notify(
        `已投放到${r.deviceName ? `「${r.deviceName}」` : "小爱音箱"}：从这一集按「播客」列表顺序播放`,
        "ok"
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
    // Failure copy must be honest: the list may already be reordered.
    const orderNote = r && r.orderChanged === false
      ? "「播客」列表顺序未改变。"
      : "「播客」列表顺序会在播放请求之前调整，可能已经改成从这一集开始。";
    notify(`${(r && r.error) || "投放失败"} ${orderNote}`.trim(), "err");
    if (r && r.orderChanged !== false) reloadQueue().catch(() => {});
  } catch (e) {
    notify(
      `投放失败：${String((e && e.message) || e)}。「播客」列表顺序可能在请求前已调整。`,
      "err"
    );
    reloadQueue().catch(() => {});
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
 * Reflect the server's new「播客」order locally, without a full re-read.
 *
 * Only rows already known locally are reordered: an episode that was inserted
 * by the move is not in `queueSongs` yet, and inventing a row without its
 * episode data would make the panel show a broken item. The periodic sync (or
 * opening the panel) fills that in.
 */
function applyQueueOrderLocally(ids, episode) {
  const data = getData();
  const songs = data.queueSongs || [];
  const next = pinQueueSongsLocally(songs, ids, episode);
  patch({ queueSongs: next, queueMeta: data.queueMeta });
  repaintQueueButtonsNow();
  notifyQueueViews();
  return next;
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
 * @param {{ quiet?: boolean, message?: string }} [opts]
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
    notify(opts.message || `已从播放列表移除 ${removedCount} 首`, "ok");
  }

  try {
    const r = await api.queueRemove(ids);
    if (!r || !r.ok) {
      rollbackQueue(before, gen);
      notify((r && r.error) || "移除失败，已恢复列表", "err");
      return r || { ok: false, error: "移除失败" };
    }
    await reloadQueueIfCurrent(gen);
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
    message: `将清空「播客」列表中的 ${data.queueSongs.length} 首，不会删除远程音频文件，也不会删除这张歌单。`,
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
    notify(`已清空 ${r.removed} 首`, "ok");
    repaintQueueButtonsNow();
    notifyQueueViews();
    await reloadQueueIfCurrent(gen);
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
  // Keep the current mid-progress row even if storage still has sticky completed.
  const excludeSongIds =
    playingId != null && !drop.has(playingId) ? [playingId] : [];
  patch({
    queueSongs: before.queueSongs.filter((s) => !drop.has(s.id)),
    queueMeta: before.queueMeta,
  });
  repaintQueueButtonsNow();
  notifyQueueViews();
  notify(`已移除 ${drop.size} 首已听完的节目`, "ok");

  try {
    const r = await api.queueRemovePlayed({ excludeSongIds });
    if (!r || !r.ok) {
      rollbackQueue(before, gen);
      notify((r && r.error) || "移除已听完失败，已恢复列表", "err");
      return;
    }
    await reloadQueueIfCurrent(gen);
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
    const { ids } = queueIdsForStart(getData().queueSongs, null);
    if (!ids.length) {
      notify("「播客」列表里还没有可播放的单集", "warn");
      return;
    }
    const meta = getData().queueMeta;
    await Host.replaceQueueAndPlay(ids, 0, {
      sourcePlaylistId: meta ? meta.playlistId : undefined,
    });
    try {
      await Host.setPlayMode("order");
    } catch (_) {
      /* older hosts may lack setPlayMode */
    }
    const first =
      (getData().queueSongs || []).find((s) => episodeSongId(s) === ids[0]) || getData().queueSongs[0];
    notify(`正在播放「${(first && first.title) || "当前单集"}」`, "ok");
  } catch (e) {
    notify(String(e), "err");
  }
}

export async function reorderQueue(songIds) {
  const ids = (Array.isArray(songIds) ? songIds : []).map(Number).filter(Number.isFinite);
  if (!ids.length) return;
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
      notify((r && r.error) || "排序失败，已恢复列表", "err");
      return;
    }
    await reloadQueueIfCurrent(gen);
  } catch (e) {
    rollbackQueue(before, gen);
    notify("排序失败，已恢复列表", "err");
  } finally {
    queueWrites.end();
  }
}

export { episodePayload, notify };
