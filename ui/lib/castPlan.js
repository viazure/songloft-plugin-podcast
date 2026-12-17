/**
 * Speaker-cast helpers.
 *
 * 「播客」is the real playback queue, so a cast is never a separate snapshot
 * table: the server reads that same playlist, starts on the chosen episode's
 * own row and never rewrites the saved order. The UI only needs the target
 * episode and the current list order for the request body.
 */

export function queueSongIds(queueSongs) {
  return (Array.isArray(queueSongs) ? queueSongs : [])
    .map((s) => Number(s && (s.id != null ? s.id : s.songId)))
    .filter((id) => Number.isFinite(id) && id > 0);
}

/**
 * The saved「播客」order, untouched. A cast starts on the target's own row, so
 * nothing is moved to the front and a missing episode is left for the server
 * to append.
 */
export function queueIdsWithFront(queueSongs, songId) {
  const ids = queueSongIds(queueSongs);
  const tid = Number(songId);
  if (!Number.isFinite(tid) || tid <= 0) return ids;
  if (ids.includes(tid)) return ids;
  return [...ids, tid];
}

/**
 * @param {{
 *   songId?: number,
 *   forceSingle?: boolean,
 *   queueSongs?: Array<{id?: number, songId?: number}>,
 * }} [input]
 * @returns {{ kind: "one" | "queue", songId: number, songIds: number[] } | null}
 */
export function resolveSpeakerCastPlan({ songId, forceSingle, queueSongs } = {}) {
  const id = Number(songId);
  if (!Number.isFinite(id) || id <= 0) return null;
  if (forceSingle) return { kind: "one", songId: id, songIds: [id] };
  return { kind: "queue", songId: id, songIds: queueIdsWithFront(queueSongs, id) };
}

/** An episode object that belongs to this podcast plugin (has feed identity). */
function isPodcastEpisode(ep) {
  return !!(ep && (ep.feedUrl || ep.guid));
}

/**
 * Pick where the whole-list「投放到音箱」cast starts.
 *
 * - A podcast episode currently playing (or paused on its row) is the start,
 *   even when it is not the first row. A missing one is appended, never moved
 *   to the front.
 * - Otherwise (no current episode, or the current song is not a podcast single)
 *   the cast starts at the first row of the saved list; it never opens a chooser
 *   and never guesses from「最近听过」.
 *
 * @param {{
 *   queueSongs?: Array<object>,
 *   currentSongId?: number|null,
 *   currentEpisode?: object|null,
 *   phase?: string,
 * }} [input]
 * @returns {{ songId: number, songIds: number[], startIndex: number, startTitle: string } | null}
 */
export function resolveCastAllStart({ queueSongs, currentSongId, currentEpisode, phase } = {}) {
  const songs = Array.isArray(queueSongs) ? queueSongs : [];
  const ids = queueSongIds(songs);
  const currentId = Number(currentSongId);
  const activePhase =
    phase === "playing" ||
    phase === "paused" ||
    phase === "play_request" ||
    phase === "preparing";
  const queueMatch =
    Number.isFinite(currentId) && currentId > 0
      ? songs.find((s) => Number(s && s.id) === currentId) || null
      : null;
  const hasCurrentPodcast =
    activePhase &&
    Number.isFinite(currentId) &&
    currentId > 0 &&
    (isPodcastEpisode(currentEpisode) || !!queueMatch);

  if (hasCurrentPodcast) {
    const startTitle =
      (currentEpisode && currentEpisode.title) || (queueMatch && queueMatch.title) || "";
    const at = ids.indexOf(currentId);
    if (at >= 0) {
      return { songId: currentId, songIds: ids, startIndex: at, startTitle };
    }
    return {
      songId: currentId,
      songIds: [...ids, currentId],
      startIndex: ids.length,
      startTitle,
    };
  }

  if (!ids.length) return null;
  const first = ids[0];
  const firstSong = songs.find((s) => Number(s && s.id) === first) || null;
  return {
    songId: first,
    songIds: ids,
    startIndex: 0,
    startTitle: (firstSong && firstSong.title) || "",
  };
}

/**
 * Honest success/failure copy for a completed cast, including the episode it
 * actually started on and, when applicable, the best-effort relay outcome.
 * A sent seek is never described as「已接力」— only as「将尝试」.
 */
export function castOutcomeMessage({ startTitle, relay, deviceName } = {}) {
  const title = String(startTitle || "").trim();
  const from = title ? `《${title}》` : "这一集";
  const outcome = relay && relay.outcome;
  if (outcome === "seek_refused") {
    const reason = String((relay && relay.error) || "音箱拒绝跳转").trim();
    return `已投放到音箱，但从上次进度接力失败（${reason}），音箱从开头播放。`;
  }
  if (outcome === "too_late") {
    return "已投放到音箱，但从上次进度接力失败（目标位置太接近结尾），音箱从开头播放。";
  }
  if (outcome === "target_unconfirmed") {
    return "已投放到音箱，未能确认当前播放，未接力，可能从开头播放。";
  }
  if (outcome === "seek_uncertain") {
    return "已投放到音箱，接力结果不明确，请听一下是否从上次位置开始。";
  }
  const where = deviceName ? `已投放到「${deviceName}」` : "已投放";
  let msg = `${where}，从${from}开始`;
  if (outcome === "seek_requested") msg += "，将尝试从已保存进度继续";
  return `${msg}。`;
}

/** True when the message reports a relay problem worth a warning toast. */
export function castRelayNeedsWarning(relay) {
  const outcome = relay && relay.outcome;
  return (
    outcome === "seek_refused" ||
    outcome === "too_late" ||
    outcome === "target_unconfirmed" ||
    outcome === "seek_uncertain"
  );
}

/**
 * Body for POST /api/cast/miot-playlist.
 * The server derives the start row from the saved playlist order, so
 * startIndex is only sent when a caller explicitly asks for a different anchor.
 */
export function buildCastMiotPlaylistBody({ deviceId, songIds, startIndex, songId } = {}) {
  const body = {};
  if (Array.isArray(songIds) && songIds.length) {
    body.songIds = songIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
  }
  if (startIndex != null && startIndex !== "") {
    const idx = Number(startIndex);
    if (Number.isFinite(idx) && idx >= 0) body.startIndex = idx;
  }
  const sid = Number(songId);
  if (Number.isFinite(sid) && sid > 0) body.songId = sid;
  if (typeof deviceId === "string" && deviceId.trim()) body.deviceId = deviceId;
  return body;
}
