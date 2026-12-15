/**
 * Pure helpers for playing an episode from the real「播客」queue.
 *
 * 「播客」is the playback queue itself, but its saved order belongs to the user:
 * starting an episode plays the list from that episode's row and leaves the
 * order alone. Side effects (host calls, toasts, confirms) stay in actions.js.
 */

export const PLAY_THROUGH_LABEL = "从这一集接着听，并按「播客」列表顺序播完";
export const PLAY_ONE_LABEL = "播放这一集";
export const SET_QUEUE_UNAVAILABLE =
  "宿主不支持整表播放。请在 Songloft 客户端内打开本插件，或升级宿主后再试。";
export const PLAY_FROM_START_TITLE = "从列表开头播放";
export const PLAY_FROM_START_MESSAGE =
  "会用「播客」列表替换当前正在播放的内容，并从第一集的开头播放（该集若有收听进度也会从头开始，不续播）。列表顺序不变，按顺序播到末尾后停止，不循环。";
export const PLAY_FROM_START_OK = "开始播放";
export const SINGLE_MODE_TITLE = "改为顺序播放？";
export const SINGLE_MODE_MESSAGE =
  "当前不是顺序播放。改为顺序播放后，会按「播客」列表播到末尾再停止，不循环。";
export const SINGLE_MODE_OK = "改为顺序播放";

/**
 * Playing never rewrites the saved order. Only a missing episode is appended
 * (that is a membership write, not a reorder), so every user-visible message
 * about playing/casting can promise that the existing order stays as it is.
 */

/** Prefer songId, then the host playlist row's `id`. */
export function episodeSongId(ep) {
  if (!ep) return null;
  const raw = ep.songId != null && ep.songId !== "" ? ep.songId : ep.id;
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function playButtonLabel({ isCurrent, phase, pending, fromWaitlist, buffering } = {}) {
  if (pending) return "正在加入…";
  if (isCurrent && buffering) return "正在缓冲…";
  if (isCurrent && phase === "playing") return "暂停";
  if (isCurrent) return "继续";
  return fromWaitlist ? PLAY_THROUGH_LABEL : PLAY_ONE_LABEL;
}

/** Prepared, non-pending song ids in list order. Does not truncate. */
export function readyQueueSongIds(songs) {
  const ids = [];
  for (const song of Array.isArray(songs) ? songs : []) {
    if (!song || song.pending) continue;
    const id = episodeSongId(song);
    if (id != null) ids.push(id);
  }
  return ids;
}

/**
 * Full ready-id list for setQueue in saved order, plus the index playback
 * should start from. The persisted「播客」order is never rewritten by playing:
 * a target already in the list starts where it sits, and a missing target is
 * appended (never prepended).
 */
export function queueIdsForStart(songs, targetId) {
  const ids = readyQueueSongIds(songs);
  const tid = targetId == null || targetId === "" ? null : Number(targetId);
  if (tid == null || !Number.isFinite(tid)) {
    return { ids, startIndex: 0 };
  }
  const at = ids.indexOf(tid);
  if (at >= 0) return { ids, startIndex: at };
  return { ids: [...ids, tid], startIndex: ids.length };
}

export function isSinglePlayMode(mode) {
  return mode === "single" || mode === "singlePlay";
}

export function readPlayMode(state) {
  if (!state) return null;
  const mode = state.play_mode != null ? state.play_mode : state.playMode;
  return mode == null || mode === "" ? null : String(mode);
}

function extractQueueIds(state) {
  if (!state) return null;
  const raw =
    state.queue ||
    state.songs ||
    state.song_ids ||
    state.songIds ||
    (state.playlist && (state.playlist.songs || state.playlist.song_ids));
  if (!Array.isArray(raw)) return null;
  const ids = [];
  for (const item of raw) {
    if (typeof item === "number" && Number.isFinite(item)) {
      ids.push(item);
      continue;
    }
    if (item && (item.id != null || item.songId != null)) {
      const n = Number(item.id != null ? item.id : item.songId);
      if (Number.isFinite(n)) ids.push(n);
    }
  }
  return ids;
}

/**
 * True only when the host queue is visibly the same song ids in the same order.
 * If the host state does not expose the queue, return false so the caller
 * re-applies setQueue instead of guessing.
 */
export function hostQueueMatches(state, ids) {
  const want = (Array.isArray(ids) ? ids : []).map(Number);
  if (!want.length) return false;
  const queueIds = extractQueueIds(state);
  if (!queueIds || queueIds.length !== want.length) return false;
  return queueIds.every((id, i) => id === want[i]);
}
