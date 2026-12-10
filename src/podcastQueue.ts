/**
 * Fixed host playlist「播客」= the one real playback queue.
 *
 * The whole ordered playlist *is* what plays: pressing play (or casting to a
 * speaker) moves the chosen episode to position 0 and then plays from there.
 * It is not a listen-later plan that gets copied somewhere else.
 * type=normal (remote songs). Not per-subscription playlists.
 */

import {
  DEFAULT_PODCAST_PLAYLIST_NAME,
  appendLog,
  loadSettings,
  saveSettings,
} from "./store";
import { bumpQueueMembersRev, notePodcastQueueIds } from "./playlistSongsChange";

export const ADD_CHUNK = 200;

export type PlaylistsApi = {
  list(): Promise<Playlist[]>;
  create(input: { name: string; type?: "normal" | "radio"; description?: string }): Promise<Playlist>;
  getSongs(
    playlistId: number,
    options?: { limit?: number; offset?: number }
  ): Promise<Song[]>;
  addSongs(playlistId: number, songIds: number[]): Promise<{ added: number; skipped: number }>;
  removeSongs(playlistId: number, songIds: number[]): Promise<void>;
  /** Full ordered id list; length must match playlist size (host contract). */
  reorder(playlistId: number, songIds: number[]): Promise<void>;
};

export type QueueHandle = {
  playlistId: number;
  playlistName: string;
  created: boolean;
};

function playlistRow(p: Playlist): { id: number; name: string } {
  return { id: p.id, name: p.name };
}

function songIdList(songs: Array<{ id?: number } | null | undefined> | null | undefined): number[] {
  return (songs || [])
    .map((s) => Number(s && s.id))
    .filter((n) => Number.isFinite(n));
}

/** Host log + plugin log; must never fail the queue mutation. */
async function logPlayFront(songId: number, moved: boolean, first: number | undefined): Promise<void> {
  const firstLabel = Number.isFinite(Number(first)) ? String(first) : "none";
  const line = `play-front songId=${songId} moved=${moved} first=${firstLabel}`;
  try {
    console.log(`[podcast] ${line}`);
  } catch {
    /* ignore */
  }
  try {
    await appendLog("info", line);
  } catch {
    /* logging must not fail the move */
  }
}

/**
 * Ensure the fixed podcast playlist exists; persist id/name in settings.
 * If preferred name is taken by another playlist, use "播客 (插件)" then numbered suffixes.
 */
export async function ensurePodcastPlaylist(api: PlaylistsApi): Promise<QueueHandle> {
  const settings = await loadSettings();
  const preferred = settings.podcastPlaylistName || DEFAULT_PODCAST_PLAYLIST_NAME;

  if (settings.podcastPlaylistId != null) {
    const all = await api.list();
    const hit = (all || []).find((p) => p && p.id === settings.podcastPlaylistId);
    if (hit) {
      return { playlistId: hit.id, playlistName: hit.name, created: false };
    }
    // Saved id is gone. Never adopt another playlist just because the name matches.
  }

  const all = await api.list();
  const name = allocateUniqueName(
    preferred,
    (all || []).map((p) => p.name)
  );
  const created = await api.create({
    name,
    type: "normal",
    description: "Songloft 播客插件播放队列（「播客」就是实际播放队列）",
  });
  await saveSettings({
    podcastPlaylistId: created.id,
    podcastPlaylistName: created.name,
  });
  return { playlistId: created.id, playlistName: created.name, created: true };
}

export function allocateUniqueName(preferred: string, existingNames: string[]): string {
  const base = (preferred || DEFAULT_PODCAST_PLAYLIST_NAME).trim() || DEFAULT_PODCAST_PLAYLIST_NAME;
  const has = (n: string) => existingNames.some((x) => x === n);
  if (!has(base)) return base;
  const alt = `${base} (插件)`;
  if (!has(alt)) return alt;
  for (let i = 2; i < 100; i++) {
    const cand = `${base} (插件${i})`;
    if (!has(cand)) return cand;
  }
  return `${base} (插件${Date.now() % 10000})`;
}

async function addInChunks(
  api: PlaylistsApi,
  playlistId: number,
  songIds: number[]
): Promise<{ added: number; skipped: number }> {
  let added = 0;
  let skipped = 0;
  for (let i = 0; i < songIds.length; i += ADD_CHUNK) {
    const r = await api.addSongs(playlistId, songIds.slice(i, i + ADD_CHUNK));
    added += r.added || 0;
    skipped += r.skipped || 0;
  }
  return { added, skipped };
}

/** Append song ids to the fixed queue (host dedupes). Does not play. */
export async function appendToPodcastQueue(
  api: PlaylistsApi,
  songIds: number[]
): Promise<{ playlistId: number; playlistName: string; added: number; skipped: number }> {
  const unique = [...new Set(songIds.filter((id) => typeof id === "number" && Number.isFinite(id)))];
  const handle = await ensurePodcastPlaylist(api);
  if (!unique.length) {
    return { playlistId: handle.playlistId, playlistName: handle.playlistName, added: 0, skipped: 0 };
  }
  const r = await addInChunks(api, handle.playlistId, unique);
  bumpQueueMembersRev();
  return {
    playlistId: handle.playlistId,
    playlistName: handle.playlistName,
    added: r.added,
    skipped: r.skipped,
  };
}

export async function removeFromPodcastQueue(
  api: PlaylistsApi,
  songIds: number[]
): Promise<{ playlistId: number; playlistName: string; removed: number }> {
  const handle = await ensurePodcastPlaylist(api);
  const unique = [...new Set(songIds.filter((id) => typeof id === "number" && Number.isFinite(id)))];
  if (!unique.length) {
    return { playlistId: handle.playlistId, playlistName: handle.playlistName, removed: 0 };
  }
  // One call for the whole set: the host takes an id array, and chunking turned a
  // 29-track clear into 29 round trips (which is why clearing felt slow).
  await api.removeSongs(handle.playlistId, unique);
  bumpQueueMembersRev();
  return {
    playlistId: handle.playlistId,
    playlistName: handle.playlistName,
    removed: unique.length,
  };
}

/** Clear all songs from the fixed podcast playlist (keeps the playlist itself). */
export async function clearPodcastQueue(
  api: PlaylistsApi
): Promise<{ playlistId: number; playlistName: string; removed: number }> {
  const listed = await listPodcastQueue(api);
  const ids = listed.songs.map((s) => s.id).filter((id) => typeof id === "number");
  if (!ids.length) {
    return { playlistId: listed.playlistId, playlistName: listed.playlistName, removed: 0 };
  }
  return removeFromPodcastQueue(api, ids);
}

export async function listPodcastQueue(
  api: PlaylistsApi
): Promise<{ playlistId: number; playlistName: string; songs: Song[] }> {
  const handle = await ensurePodcastPlaylist(api);
  const songs = await api.getSongs(handle.playlistId);
  const list = songs || [];
  notePodcastQueueIds(list);
  return {
    playlistId: handle.playlistId,
    playlistName: handle.playlistName,
    songs: list,
  };
}

/**
 * Move one song up (-1) or down (+1) in the fixed queue via full reorder.
 */
export async function moveInPodcastQueue(
  api: PlaylistsApi,
  songId: number,
  direction: -1 | 1
): Promise<{ playlistId: number; playlistName: string; songIds: number[]; moved: boolean }> {
  const listed = await listPodcastQueue(api);
  const ids = listed.songs.map((s) => s.id);
  const idx = ids.indexOf(songId);
  if (idx < 0) {
    return {
      playlistId: listed.playlistId,
      playlistName: listed.playlistName,
      songIds: ids,
      moved: false,
    };
  }
  const j = idx + direction;
  if (j < 0 || j >= ids.length) {
    return {
      playlistId: listed.playlistId,
      playlistName: listed.playlistName,
      songIds: ids,
      moved: false,
    };
  }
  const next = ids.slice();
  const tmp = next[idx];
  next[idx] = next[j];
  next[j] = tmp;
  await api.reorder(listed.playlistId, next);
  bumpQueueMembersRev();
  notePodcastQueueIds(next);
  return {
    playlistId: listed.playlistId,
    playlistName: listed.playlistName,
    songIds: next,
    moved: true,
  };
}

/**
 * Move one song to the front of the fixed queue — the state a play/cast needs
 * before it starts, because「播客」is the real playback queue.
 *
 * Already first → no reorder call (avoid churn). In the list → reorder. Not in
 * the list → add it, then reorder it to index 0. `appendToPodcastQueue` keeps
 * appending at the end; only play/cast moves a row to the front.
 */
export async function moveToFrontInPodcastQueue(
  api: PlaylistsApi,
  songId: number
): Promise<{
  playlistId: number;
  playlistName: string;
  songIds: number[];
  moved: boolean;
  added: number;
}> {
  const handle = await ensurePodcastPlaylist(api);
  const id = Number(songId);
  const listed = await api.getSongs(handle.playlistId);
  const current = songIdList(listed);
  const base = {
    playlistId: handle.playlistId,
    playlistName: handle.playlistName,
  };

  if (!Number.isFinite(id) || id <= 0) {
    await logPlayFront(id, false, current[0]);
    return { ...base, songIds: current, moved: false, added: 0 };
  }
  if (current[0] === id) {
    await logPlayFront(id, false, current[0]);
    return { ...base, songIds: current, moved: false, added: 0 };
  }

  let ids = current;
  let added = 0;
  if (!current.includes(id)) {
    const r = await api.addSongs(handle.playlistId, [id]);
    added = r && typeof r.added === "number" ? r.added : 0;
    // Re-read so the order is the host's truth (it may dedupe or append elsewhere).
    ids = songIdList(await api.getSongs(handle.playlistId));
    if (!ids.includes(id)) {
      // Host refused the row: report the unchanged order instead of a fake move.
      await logPlayFront(id, false, ids[0]);
      return { ...base, songIds: ids, moved: false, added };
    }
  }

  const next = [id, ...ids.filter((x) => x !== id)];
  await api.reorder(handle.playlistId, next);
  // Confirm the host write; do not return the intended list if it did not stick.
  const songIds = songIdList(await api.getSongs(handle.playlistId));
  const moved = songIds[0] === id;
  await logPlayFront(id, moved, songIds[0]);
  if (moved || added) bumpQueueMembersRev();
  notePodcastQueueIds(songIds);
  return { ...base, songIds, moved, added };
}

/** Replace full order of the fixed podcast playlist. */
export async function reorderPodcastQueue(
  api: PlaylistsApi,
  songIds: number[]
): Promise<{ playlistId: number; playlistName: string; songIds: number[] }> {
  const listed = await listPodcastQueue(api);
  const current = listed.songs.map((s) => s.id);
  const next = songIds
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && current.includes(id));
  // Keep any missing ids at the end to avoid accidental drops.
  for (const id of current) {
    if (!next.includes(id)) next.push(id);
  }
  if (next.length !== current.length) {
    throw new Error("排序列表与播放列表长度不一致");
  }
  await api.reorder(listed.playlistId, next);
  bumpQueueMembersRev();
  notePodcastQueueIds(next);
  return {
    playlistId: listed.playlistId,
    playlistName: listed.playlistName,
    songIds: next,
  };
}

export function summarizePlaylist(p: Playlist): { id: number; name: string } {
  return playlistRow(p);
}
