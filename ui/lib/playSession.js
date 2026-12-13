/**
 * Decide how to start client playback from the host's authoritative getState.
 *
 * Authority: persisted「播客」order is the source of truth. The host live queue
 * is a playback projection we mirror outbound (add / silent reshape). Host
 * reorder stays session-local unless the user explicitly adopts it
 * (`planAdoptHostOrder`). Automatic host→podcast write-back is rejected:
 * the host queue is shared, and reorder has no dedicated event.
 *
 * 「播客」keeps its saved order: a play starts from the target's own row
 * (startIndex), never by rewriting the list. Session identity comes only from
 * current_song.id, current_time, is_playing, queue, current_index, and
 * source_playlist_id (snake_case, with camelCase fallbacks). Matching intended
 * ids, a local songId, or a generation is not enough to treat the host session
 * as ours.
 */

function pickNumber(...values) {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      const n = Number(value);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function pickBoolean(...values) {
  for (const value of values) {
    if (typeof value === "boolean") return value;
  }
  return null;
}

function extractQueueIds(state) {
  if (!state) return [];
  const raw =
    state.queue ||
    state.songs ||
    state.song_ids ||
    state.songIds ||
    (state.playlist && (state.playlist.songs || state.playlist.song_ids));
  if (!Array.isArray(raw)) return [];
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
 * @param {object|null|undefined} state
 * @returns {{
 *   available: boolean,
 *   currentId: number|null,
 *   currentTime: number|null,
 *   isPlaying: boolean|null,
 *   queue: number[],
 *   currentIndex: number|null,
 *   sourcePlaylistId: number|null,
 * }}
 */
export function readHostPlayback(state) {
  if (!state || typeof state !== "object") {
    return {
      available: false,
      currentId: null,
      currentTime: null,
      isPlaying: null,
      queue: [],
      currentIndex: null,
      sourcePlaylistId: null,
    };
  }
  const song = state.current_song != null ? state.current_song : state.currentSong;
  const currentId = song && song.id != null ? pickNumber(song.id) : null;
  return {
    available: true,
    currentId,
    currentTime: pickNumber(state.current_time, state.currentTime),
    isPlaying: pickBoolean(state.is_playing, state.isPlaying),
    queue: extractQueueIds(state),
    currentIndex: pickNumber(state.current_index, state.currentIndex),
    sourcePlaylistId: pickNumber(state.source_playlist_id, state.sourcePlaylistId),
  };
}

export const REPLACE_PLAYBACK_TITLE = "要切换播放吗？";
export const REPLACE_PLAYBACK_MESSAGE =
  "现在播放的内容不是这一集。确定后会从这一集开始播放，「播客」列表顺序保持不变；取消则继续听现在的。";
export const REPLACE_PLAYBACK_OK = "播放这一集";

/**
 * Confirm copy for a play that replaces what is currently playing.
 *
 * Naming both episodes removes the old vague「正在播放其他内容，或无法确认」
 * wording: the user already knows what they tapped, so the only useful new
 * information is what they are about to interrupt and whether the saved order
 * changes (it never does).
 *
 * @param {{ targetTitle?: string, currentTitle?: string, reason?: string }} input
 * @returns {{ title: string, message: string, okText: string }}
 */
export function replacePlaybackCopy({ targetTitle, currentTitle } = {}) {
  const target = shorten(targetTitle);
  const current = shorten(currentTitle);
  const bits = [];
  if (current) bits.push(`现在正在播放「${current}」。`);
  else bits.push("现在播放的内容不是这一集。");
  bits.push(
    target
      ? `确定后会从「${target}」开始播放，「播客」列表顺序保持不变；取消则继续听现在的。`
      : "确定后会从这一集开始播放，「播客」列表顺序保持不变；取消则继续听现在的。"
  );
  return {
    title: REPLACE_PLAYBACK_TITLE,
    message: bits.join(""),
    okText: REPLACE_PLAYBACK_OK,
  };
}

function shorten(title, max = 24) {
  const t = String(title || "").trim();
  if (!t) return "";
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function normalizeIds(ids) {
  return (Array.isArray(ids) ? ids : [])
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0);
}

/** Start from the target's own row in the saved order; append only if absent. */
function startPlan(intendedIds, targetSongId) {
  const ids = normalizeIds(intendedIds);
  const tid = Number(targetSongId);
  if (!Number.isFinite(tid) || tid <= 0) return { ids, startIndex: 0 };
  const at = ids.indexOf(tid);
  if (at >= 0) return { ids, startIndex: at };
  return { ids: [...ids, tid], startIndex: ids.length };
}

/** The host is already current on `targetSongId` (any row). */
function isCurrentEpisode(host, targetSongId) {
  if (!host || !host.available || host.currentId == null) return false;
  return Number(host.currentId) === Number(targetSongId);
}

function isIdle(host) {
  if (!host || !host.available) return false;
  return (
    host.currentId == null &&
    (!host.queue || host.queue.length === 0) &&
    host.isPlaying !== true
  );
}

/** The host says it is playing from our own「播客」playlist id. */
function sameSourcePlaylist(host, podcastPlaylistId) {
  if (!host || !host.available) return false;
  const want = Number(podcastPlaylistId);
  if (!Number.isFinite(want) || want <= 0) return false;
  return host.sourcePlaylistId != null && Number(host.sourcePlaylistId) === want;
}

function uniqueSongIds(ids) {
  const out = [];
  const seen = new Set();
  for (const raw of ids || []) {
    const id = Number(raw);
    if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Which newly-saved「播客」members should also be appended onto the host's
 * *live* play queue.
 *
 * `playlists.addSongs` only updates the persisted playlist. The host player
 * keeps its own in-memory queue from the last `setQueue`, so appending while
 * a podcast session is already running must also call `player.addToQueue`,
 * otherwise playback stops at the old end even though the saved list grew.
 *
 * @param {{
 *   host: ReturnType<typeof readHostPlayback>|null,
 *   podcastPlaylistId?: number|null,
 *   addedSongIds?: number[],
 *   podcastMemberIds?: number[],
 * }} input
 * @returns {number[]}
 */
export function idsToAppendToLiveQueue({
  host,
  podcastPlaylistId,
  addedSongIds,
  podcastMemberIds,
} = {}) {
  if (!host || !host.available) return [];
  const added = uniqueSongIds(addedSongIds);
  if (!added.length) return [];
  const live = new Set(uniqueSongIds(host.queue));
  const pending = added.filter((id) => !live.has(id));
  if (!pending.length) return [];

  if (!isPodcastSession(host, podcastPlaylistId, podcastMemberIds || [])) return [];
  // Idle host: next playEpisode will setQueue the full list; nothing to mirror.
  if (host.currentId == null && live.size === 0) return [];
  return pending;
}

function isPodcastSession(host, podcastPlaylistId, podcastMemberIds) {
  if (!host || !host.available) return false;
  if (sameSourcePlaylist(host, podcastPlaylistId)) return true;
  // Known foreign source: do not hijack just because currentId is a member.
  if (host.sourcePlaylistId != null && Number(host.sourcePlaylistId) > 0) {
    return false;
  }
  const members = new Set(uniqueSongIds(podcastMemberIds));
  return host.currentId != null && members.has(Number(host.currentId));
}

/**
 * After the current live id was dropped from `nextIds`, pick a start index in
 * the remaining list: prefer the next survivor in the prior live order, else 0.
 * @param {number[]} liveIds
 * @param {number[]} nextIds
 * @param {number} currentId
 */
function startIndexAfterDroppingCurrent(liveIds, nextIds, currentId) {
  const ids = uniqueSongIds(nextIds);
  if (!ids.length) return 0;
  const live = uniqueSongIds(liveIds);
  const at = live.indexOf(Number(currentId));
  if (at >= 0) {
    for (let i = at + 1; i < live.length; i += 1) {
      const j = ids.indexOf(live[i]);
      if (j >= 0) return j;
    }
  }
  return 0;
}

/**
 * Rebuild plan after remove / reorder / clear. Keeps the current track when it
 * still belongs to `nextIds`; returns null when we must not touch live queue.
 *
 * `dropCurrentIfMissing`: when the host current id was removed from the saved
 * list (e.g. auto-remove after finish), still reshape the live queue and pin
 * playback to the next survivor instead of leaving a stale finished row.
 *
 * @param {{
 *   host: ReturnType<typeof readHostPlayback>|null,
 *   podcastPlaylistId?: number|null,
 *   nextIds?: number[],
 *   podcastMemberIds?: number[],
 *   dropCurrentIfMissing?: boolean,
 * }} input
 * @returns {{ ids: number[], startIndex: number, resumeSec: number|null } | null}
 */
export function planRebuildLiveQueue({
  host,
  podcastPlaylistId,
  nextIds,
  podcastMemberIds,
  dropCurrentIfMissing = false,
} = {}) {
  if (!host || !host.available) return null;
  // Session check may run after the finished current was already dropped from
  // nextIds — still treat as our session when source matches, or when the
  // (possibly removed) current id is offered in podcastMemberIds.
  if (!isPodcastSession(host, podcastPlaylistId, podcastMemberIds || [])) return null;
  const ids = uniqueSongIds(nextIds);
  if (!ids.length) return { ids: [], startIndex: 0, resumeSec: null };
  const currentId = host.currentId;
  if (currentId == null) return { ids, startIndex: 0, resumeSec: null };
  const startIndex = ids.indexOf(Number(currentId));
  if (startIndex < 0) {
    if (!dropCurrentIfMissing) return null;
    // Do not yank a mid-track play the user is still listening to.
    if (host.isPlaying === true) return null;
    return {
      ids,
      startIndex: startIndexAfterDroppingCurrent(host.queue, ids, currentId),
      resumeSec: null,
    };
  }
  const resumeSec =
    host.currentTime != null && Number.isFinite(host.currentTime) && host.currentTime > 2
      ? host.currentTime
      : null;
  return { ids, startIndex, resumeSec };
}

/**
 * Silent live-queue mutations (no setQueue / no autoplay).
 * @typedef {{ op: "clear" } | { op: "remove", index: number } | { op: "reorder", from: number, to: number } | { op: "insert", index: number, id: number }} LiveQueuePatch
 */

/**
 * When the host live queue is a pure reorder of the saved「播客」members
 * (same set, different order) under our source playlist, return that order so
 * the UI can adopt it. Otherwise null — membership changes are not inferred.
 *
 * @param {{
 *   host: ReturnType<typeof readHostPlayback>|null,
 *   podcastPlaylistId?: number|null,
 *   podcastIds?: number[],
 * }} input
 * @returns {{ nextIds: number[] } | null}
 */
export function planAdoptHostOrder({ host, podcastPlaylistId, podcastIds } = {}) {
  if (!host || !host.available) return null;
  if (!sameSourcePlaylist(host, podcastPlaylistId)) return null;
  const saved = uniqueSongIds(podcastIds);
  const live = uniqueSongIds(host.queue);
  if (!saved.length || !live.length || saved.length !== live.length) return null;
  const savedSet = new Set(saved);
  if (live.some((id) => !savedSet.has(id))) return null;
  if (saved.every((id, i) => id === live[i])) return null;
  return { nextIds: live };
}

/**
 * Diff host live ids → desired podcast ids without restarting playback.
 * @param {number[]} liveIds
 * @param {number[]} desiredIds
 * @returns {LiveQueuePatch[]}
 */
export function planLiveQueuePatches(liveIds, desiredIds) {
  const live = uniqueSongIds(liveIds);
  const desired = uniqueSongIds(desiredIds);
  if (live.length === desired.length && live.every((id, i) => id === desired[i])) {
    return [];
  }
  if (!desired.length) {
    return live.length ? [{ op: "clear" }] : [];
  }
  const working = live.slice();
  const ops = [];
  const desiredSet = new Set(desired);
  for (let i = working.length - 1; i >= 0; i -= 1) {
    if (!desiredSet.has(working[i])) {
      ops.push({ op: "remove", index: i });
      working.splice(i, 1);
    }
  }
  for (let i = 0; i < desired.length; i += 1) {
    const want = desired[i];
    if (working[i] === want) continue;
    const j = working.indexOf(want);
    if (j < 0) {
      ops.push({ op: "insert", index: i, id: want });
      working.splice(i, 0, want);
    } else if (j !== i) {
      ops.push({ op: "reorder", from: j, to: i });
      const item = working.splice(j, 1)[0];
      working.splice(i, 0, item);
    }
  }
  return ops;
}

/**
 * @param {{
 *   host: ReturnType<typeof readHostPlayback>|null,
 *   targetSongId: number,
 *   intendedIds: number[],
 *   podcastPlaylistId?: number|null,
 * }} input
 * @returns {{
 *   type: "noop-playing"|"resume"|"set-queue"|"confirm-replace",
 *   ids: number[],
 *   startIndex: number,
 *   playMode: "order",
 *   reason?: string,
 * }}
 */
export function decidePlayAction({ host, targetSongId, intendedIds, podcastPlaylistId } = {}) {
  const plan = startPlan(intendedIds, targetSongId);
  const base = { ...plan, playMode: "order" };

  if (!host || !host.available) {
    return { type: "confirm-replace", ...base, reason: "unknown" };
  }
  if (isIdle(host)) {
    return { type: "set-queue", ...base };
  }
  if (isCurrentEpisode(host, targetSongId)) {
    if (host.isPlaying === true) return { type: "noop-playing", ...base };
    if (host.isPlaying === false) return { type: "resume", ...base };
    return { type: "confirm-replace", ...base, reason: "unknown-playing-state" };
  }
  // Already in a「播客」session: jump to another episode without asking.
  // Prefer sourcePlaylistId; hosts often omit it, so fall back to "current
  // track is already a member of the saved「播客」order".
  if (host.currentId != null && isPodcastPlaySession(host, podcastPlaylistId, intendedIds)) {
    return { type: "set-queue", ...base };
  }
  return {
    type: "confirm-replace",
    ...base,
    reason: host.currentId != null ? "different-source" : "unknown",
  };
}

/**
 * True when the host is already playing from our「播客」list (tagged source, or
 * untagged but current song sits in the intended podcast order).
 */
function isPodcastPlaySession(host, podcastPlaylistId, intendedIds) {
  if (!host || !host.available || host.currentId == null) return false;
  if (sameSourcePlaylist(host, podcastPlaylistId)) return true;
  // Explicit foreign playlist → not our session.
  if (host.sourcePlaylistId != null && Number(host.sourcePlaylistId) > 0) {
    return false;
  }
  const members = uniqueSongIds(intendedIds);
  return members.includes(Number(host.currentId));
}
