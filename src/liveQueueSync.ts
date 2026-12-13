/**
 * Live-queue projection for an active podcast session.
 *
 * Authority model:
 * - Source of truth = persisted「播客」playlist order.
 * - Live host queue = playback projection. Outbound sync (add / silent
 *   reshape) keeps it aligned while a podcast session is running.
 * - Host-side reorder is session-local by default. Adopting it back into
 *   「播客」is an explicit UI action (`planAdoptHostOrder` on the client),
 *   never an automatic write — the host queue is shared across Songloft and
 *   has no reliable reorder event.
 *
 * `playlists.addSongs` / remove / reorder only touch storage. The player keeps
 * the last `setQueue` snapshot, so without mirroring, playback stops at the
 * old tail (or keeps deleted/reordered rows).
 */

export type HostPlaybackSnapshot = {
  available: boolean;
  currentId: number | null;
  currentTime: number | null;
  isPlaying: boolean | null;
  queue: number[];
  sourcePlaylistId: number | null;
};

type HostStateLike = {
  current_song?: { id?: number } | null;
  currentSong?: { id?: number } | null;
  current_time?: number;
  currentTime?: number;
  is_playing?: boolean;
  isPlaying?: boolean;
  queue?: unknown;
  songs?: unknown;
  song_ids?: unknown;
  songIds?: unknown;
  source_playlist_id?: number;
  sourcePlaylistId?: number;
};

function pickNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      const n = Number(value);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function pickBoolean(...values: unknown[]): boolean | null {
  for (const value of values) {
    if (typeof value === "boolean") return value;
  }
  return null;
}

function extractQueueIds(state: HostStateLike | null | undefined): number[] {
  if (!state) return [];
  const raw =
    state.queue ||
    state.songs ||
    state.song_ids ||
    state.songIds;
  if (!Array.isArray(raw)) return [];
  const ids: number[] = [];
  for (const item of raw) {
    if (typeof item === "number" && Number.isFinite(item)) {
      ids.push(item);
      continue;
    }
    if (item && typeof item === "object") {
      const row = item as { id?: unknown; songId?: unknown };
      const n = Number(row.id != null ? row.id : row.songId);
      if (Number.isFinite(n)) ids.push(n);
    }
  }
  return ids;
}

/** Normalize getState() into the fields live-queue mirroring needs. */
export function readHostPlaybackSnapshot(
  state: HostStateLike | null | undefined
): HostPlaybackSnapshot {
  if (!state || typeof state !== "object") {
    return {
      available: false,
      currentId: null,
      currentTime: null,
      isPlaying: null,
      queue: [],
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
    sourcePlaylistId: pickNumber(state.source_playlist_id, state.sourcePlaylistId),
  };
}

export function uniqueSongIds(ids: unknown): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const raw of Array.isArray(ids) ? ids : []) {
    const id = Number(raw);
    if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function sameSourcePlaylist(
  host: HostPlaybackSnapshot | null | undefined,
  podcastPlaylistId: number | null | undefined
): boolean {
  if (!host || !host.available) return false;
  const want = Number(podcastPlaylistId);
  if (!Number.isFinite(want) || want <= 0) return false;
  return host.sourcePlaylistId != null && Number(host.sourcePlaylistId) === want;
}

function isPodcastSession(
  host: HostPlaybackSnapshot | null | undefined,
  podcastPlaylistId: number | null | undefined,
  podcastMemberIds: number[]
): boolean {
  if (!host || !host.available) return false;
  if (sameSourcePlaylist(host, podcastPlaylistId)) return true;
  // Known foreign sourcePlaylistId: never hijack that session just because the
  // current song also happens to be a「播客」member.
  if (host.sourcePlaylistId != null && Number(host.sourcePlaylistId) > 0) {
    return false;
  }
  const members = new Set(uniqueSongIds(podcastMemberIds));
  return host.currentId != null && members.has(Number(host.currentId));
}

/**
 * Newly persisted members that should also be appended to the live queue.
 */
export function idsToAppendToLiveQueue(input: {
  host?: HostPlaybackSnapshot | null;
  podcastPlaylistId?: number | null;
  addedSongIds?: number[];
  podcastMemberIds?: number[];
} = {}): number[] {
  const host = input.host;
  if (!host || !host.available) return [];
  const added = uniqueSongIds(input.addedSongIds);
  if (!added.length) return [];
  const live = new Set(uniqueSongIds(host.queue));
  const pending = added.filter((id) => !live.has(id));
  if (!pending.length) return [];
  if (!isPodcastSession(host, input.podcastPlaylistId, input.podcastMemberIds || [])) {
    return [];
  }
  if (host.currentId == null && live.size === 0) return [];
  return pending;
}

function startIndexAfterDroppingCurrent(
  liveIds: unknown,
  nextIds: number[],
  currentId: number
): number {
  const ids = uniqueSongIds(nextIds);
  if (!ids.length) return 0;
  const live = uniqueSongIds(liveIds);
  const at = live.indexOf(Number(currentId));
  if (at >= 0) {
    for (let i = at + 1; i < live.length; i++) {
      const j = ids.indexOf(live[i]);
      if (j >= 0) return j;
    }
  }
  return 0;
}

/**
 * Rebuild plan for remove / reorder / clear while keeping the current track
 * when it still belongs to the next list. Returns null when we must not touch
 * the live queue (different source, or current song would disappear).
 *
 * `dropCurrentIfMissing`: reshape anyway when the finished current was removed
 * from the saved list (auto-remove-after-finish), pinning to the next survivor.
 */
export function planRebuildLiveQueue(input: {
  host?: HostPlaybackSnapshot | null;
  podcastPlaylistId?: number | null;
  nextIds?: number[];
  podcastMemberIds?: number[];
  dropCurrentIfMissing?: boolean;
} = {}): { ids: number[]; startIndex: number; resumeSec: number | null } | null {
  const host = input.host;
  if (!host || !host.available) return null;
  if (!isPodcastSession(host, input.podcastPlaylistId, input.podcastMemberIds || [])) {
    return null;
  }
  const ids = uniqueSongIds(input.nextIds);
  if (!ids.length) {
    // Empty list while a podcast session is live: still rebuild to empty so
    // the host bar does not keep playing removed rows.
    return { ids: [], startIndex: 0, resumeSec: null };
  }
  const currentId = host.currentId;
  if (currentId == null) {
    return { ids, startIndex: 0, resumeSec: null };
  }
  const startIndex = ids.indexOf(Number(currentId));
  if (startIndex < 0) {
    if (!input.dropCurrentIfMissing) {
      // Current track was removed — do not yank mid-track playback by default.
      return null;
    }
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
 * Patch ops that reshape the live queue without `setQueue` (which always
 * starts playback on the host). Prefer these when the session is paused.
 */
export type LiveQueuePatch =
  | { op: "clear" }
  | { op: "remove"; index: number }
  | { op: "reorder"; from: number; to: number }
  | { op: "insert"; index: number; id: number };

/** Diff `liveIds` → `desiredIds` as silent host queue mutations. */
export function planLiveQueuePatches(
  liveIds: unknown,
  desiredIds: unknown
): LiveQueuePatch[] {
  const live = uniqueSongIds(liveIds);
  const desired = uniqueSongIds(desiredIds);
  if (live.length === desired.length && live.every((id, i) => id === desired[i])) {
    return [];
  }
  if (!desired.length) {
    return live.length ? [{ op: "clear" }] : [];
  }
  const working = live.slice();
  const ops: LiveQueuePatch[] = [];
  const desiredSet = new Set(desired);
  for (let i = working.length - 1; i >= 0; i--) {
    if (!desiredSet.has(working[i])) {
      ops.push({ op: "remove", index: i });
      working.splice(i, 1);
    }
  }
  for (let i = 0; i < desired.length; i++) {
    const want = desired[i];
    if (working[i] === want) continue;
    const j = working.indexOf(want);
    if (j < 0) {
      ops.push({ op: "insert", index: i, id: want });
      working.splice(i, 0, want);
    } else if (j !== i) {
      ops.push({ op: "reorder", from: j, to: i });
      const [item] = working.splice(j, 1);
      working.splice(i, 0, item);
    }
  }
  return ops;
}

type HostPlayer = {
  getState?: () => Promise<HostStateLike> | HostStateLike;
  addToQueue?: (songIds: number[]) => Promise<unknown> | unknown;
  setQueue?: (
    songIds: number[],
    opts?: { startIndex?: number; sourcePlaylistId?: number; play?: boolean }
  ) => Promise<unknown> | unknown;
  seek?: (seconds: number) => Promise<unknown> | unknown;
  pause?: () => Promise<unknown> | unknown;
  clearQueue?: () => Promise<unknown> | unknown;
  removeFromQueue?: (index: number) => Promise<unknown> | unknown;
  reorderQueue?: (from: number, to: number) => Promise<unknown> | unknown;
  insertToQueue?: (index: number, id: number) => Promise<unknown> | unknown;
};

function canApplyLiveQueuePatches(player: HostPlayer, patches: LiveQueuePatch[]): boolean {
  if (!patches.length) return true;
  for (const p of patches) {
    if (p.op === "clear") {
      if (typeof player.clearQueue !== "function" && typeof player.removeFromQueue !== "function") {
        return false;
      }
    } else if (p.op === "remove") {
      if (typeof player.removeFromQueue !== "function") return false;
    } else if (p.op === "reorder") {
      if (typeof player.reorderQueue !== "function") return false;
    } else if (p.op === "insert") {
      if (typeof player.insertToQueue !== "function") return false;
    }
  }
  return true;
}

async function applyLiveQueuePatches(
  player: HostPlayer,
  patches: LiveQueuePatch[],
  liveLen: number
): Promise<void> {
  for (const p of patches) {
    if (p.op === "clear") {
      if (typeof player.clearQueue === "function") {
        await player.clearQueue();
      } else if (typeof player.removeFromQueue === "function") {
        for (let i = liveLen - 1; i >= 0; i--) {
          await player.removeFromQueue(i);
        }
      }
      continue;
    }
    if (p.op === "remove") {
      await player.removeFromQueue!(p.index);
      continue;
    }
    if (p.op === "reorder") {
      await player.reorderQueue!(p.from, p.to);
      continue;
    }
    if (p.op === "insert") {
      await player.insertToQueue!(p.index, p.id);
    }
  }
}

function hostPlayer(): HostPlayer | null {
  const p = (songloft as { player?: HostPlayer }).player;
  return p || null;
}

async function readLiveHost(): Promise<HostPlaybackSnapshot> {
  const player = hostPlayer();
  if (!player || typeof player.getState !== "function") {
    return readHostPlaybackSnapshot(null);
  }
  try {
    const st = await player.getState();
    return readHostPlaybackSnapshot(st);
  } catch {
    return readHostPlaybackSnapshot(null);
  }
}

/** Best-effort: append onto the live queue when a podcast session is active. */
export async function mirrorAppendToLiveQueue(opts: {
  playlistId: number;
  addedSongIds: number[];
  memberIds?: number[];
}): Promise<{ mirrored: number }> {
  const player = hostPlayer();
  if (!player || typeof player.addToQueue !== "function") return { mirrored: 0 };
  const host = await readLiveHost();
  const pending = idsToAppendToLiveQueue({
    host,
    podcastPlaylistId: opts.playlistId,
    addedSongIds: opts.addedSongIds,
    podcastMemberIds: opts.memberIds || uniqueSongIds([...host.queue, ...opts.addedSongIds]),
  });
  if (!pending.length) return { mirrored: 0 };
  try {
    await player.addToQueue(pending);
    return { mirrored: pending.length };
  } catch (e) {
    songloft.log.warn(`[podcast] live addToQueue failed: ${String(e ?? "")}`);
    return { mirrored: 0 };
  }
}

/**
 * Best-effort: rebuild the live queue after remove / reorder / clear.
 *
 * Prefer silent mutate APIs (`reorderQueue` / `removeFromQueue` /
 * `insertToQueue` / `clearQueue`) — host `setQueue` always starts playback, so
 * using it while paused causes an audible flash. When paused and silent APIs
 * are missing, skip rather than setQueue. Seek restore is only needed after
 * setQueue (silent ops keep the current track/position).
 */
export async function rebuildLiveQueueFromPodcast(opts: {
  playlistId: number;
  nextIds: number[];
  memberIds?: number[];
}): Promise<{ rebuilt: boolean }> {
  const player = hostPlayer();
  if (!player) return { rebuilt: false };
  const host = await readLiveHost();
  const plan = planRebuildLiveQueue({
    host,
    podcastPlaylistId: opts.playlistId,
    nextIds: opts.nextIds,
    podcastMemberIds: opts.memberIds || opts.nextIds,
  });
  if (!plan) return { rebuilt: false };

  const patches = planLiveQueuePatches(host.queue, plan.ids);
  if (!patches.length) return { rebuilt: true };

  if (canApplyLiveQueuePatches(player, patches)) {
    try {
      await applyLiveQueuePatches(player, patches, host.queue.length);
      return { rebuilt: true };
    } catch (e) {
      songloft.log.warn(`[podcast] live silent queue sync failed: ${String(e ?? "")}`);
      // Fall through to setQueue only when already playing.
    }
  }

  const wasPaused = host.isPlaying === false;
  // Host setQueue always auto-plays; never use it to "sync while paused".
  if (wasPaused) return { rebuilt: false };
  if (typeof player.setQueue !== "function") return { rebuilt: false };

  try {
    await player.setQueue(plan.ids, {
      startIndex: plan.startIndex,
      sourcePlaylistId: opts.playlistId,
    });
    if (
      plan.resumeSec != null &&
      typeof player.seek === "function" &&
      plan.ids.length > 0
    ) {
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, i === 0 ? 400 : 350));
        try {
          await player.seek(plan.resumeSec);
          if (typeof player.getState === "function") {
            const st = await player.getState();
            const t =
              st && typeof st.current_time === "number"
                ? st.current_time
                : st && typeof st.currentTime === "number"
                  ? st.currentTime
                  : 0;
            if (t >= plan.resumeSec - 3) break;
          } else {
            break;
          }
        } catch {
          /* retry */
        }
      }
    }
    return { rebuilt: true };
  } catch (e) {
    songloft.log.warn(`[podcast] live setQueue rebuild failed: ${String(e ?? "")}`);
    return { rebuilt: false };
  }
}
