/**
 * Host playlist membership changes via songloft.events.onPlaylistSongsChange (#563).
 *
 * Requires playlists.read (already declared). Does **not** need an `events`
 * permission. Host ≥ 2.13.10; older hosts simply lack the method and we no-op.
 *
 * Scope: add/remove of members through the playlist service. Pure reorder of
 * the same membership does not emit. Speaker in-memory queues are out of
 * scope — this only refreshes the plugin's「播客」queue/membership snapshot.
 *
 * QuickJS events do not push into the plugin WebView. We bump a cheap revision
 * that /api/status exposes. queueSignature is the last successful list cache,
 * not a live read — do **not** call playlists.getSongs from /api/status.
 * RSS schedule is never touched.
 */

import { loadSettings } from "./store";

export type PlaylistSongsChangeEvent = {
  playlistId?: number;
  songId?: number;
  type?: string;
  timestamp?: number;
  song?: { id?: number; title?: string; artist?: string } | null;
};

let subscribed = false;
let membersRev = 0;
/** Last successfully listed「播客」ids. Null = unknown (do not treat as empty). */
let lastQueueSignature: string | null = null;

export function getQueueMembersRev(): number {
  return membersRev;
}

export function bumpQueueMembersRev(): void {
  membersRev += 1;
}

function songIdSignature(ids: Array<number | { id?: number } | null | undefined> | null | undefined): string {
  return (Array.isArray(ids) ? ids : [])
    .map((s) => (typeof s === "number" ? s : Number(s && s.id)))
    .filter((n) => Number.isFinite(n) && n > 0)
    .join(",");
}

/** Remember ids from a successful list/mutation. Empty string is a real empty playlist. */
export function notePodcastQueueIds(ids: Array<number | { id?: number } | null | undefined>): void {
  lastQueueSignature = songIdSignature(ids);
}

/**
 * Last known host「播客」ids from a successful list. Null = never listed this process.
 */
export function getQueueSignature(): string | null {
  return lastQueueSignature;
}

export function isPlaylistSongsChangeSubscribed(): boolean {
  return subscribed;
}

function playlistIdOf(event: PlaylistSongsChangeEvent | null | undefined): number | null {
  const n = Number(event && event.playlistId);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * If the change targets the current「播客」playlist, bump the membership
 * revision so the open page can reload queue/buttons. Never recasts, never
 * arms RSS refresh.
 */
export async function handlePlaylistSongsChange(
  event: PlaylistSongsChangeEvent | null | undefined
): Promise<void> {
  try {
    const playlistId = playlistIdOf(event);
    if (playlistId == null) return;
    const settings = await loadSettings();
    const want = settings.podcastPlaylistId;
    if (want == null || Number(want) !== playlistId) return;
    membersRev += 1;
    songloft.log.info(
      `[podcast] podcast playlist members changed playlistId=${playlistId} type=${
        typeof event?.type === "string" ? event.type : "?"
      } songId=${event?.songId ?? event?.song?.id ?? "?"} rev=${membersRev}`
    );
  } catch (e) {
    songloft.log.warn(`[podcast] playlistSongsChange handler failed: ${String(e ?? "")}`);
  }
}

type EventsApi = {
  onPlaylistSongsChange?: (
    handler: (e: PlaylistSongsChangeEvent) => void | Promise<void>
  ) => unknown | Promise<unknown>;
  offPlaylistSongsChange?: () => unknown | Promise<unknown>;
};

function eventsApi(): EventsApi | null {
  const events = (songloft as { events?: EventsApi }).events;
  return events && typeof events === "object" ? events : null;
}

/** Subscribe once from onInit. Safe to call repeatedly. */
export async function subscribePlaylistSongsChange(): Promise<boolean> {
  if (subscribed) return true;
  const events = eventsApi();
  if (!events || typeof events.onPlaylistSongsChange !== "function") {
    songloft.log.info(
      "[podcast] onPlaylistSongsChange unavailable (host < 2.13.10); queue membership follows open-page / foreground poll"
    );
    return false;
  }
  try {
    await events.onPlaylistSongsChange((ev) => {
      void handlePlaylistSongsChange(ev);
    });
    subscribed = true;
    songloft.log.info("[podcast] subscribed to songloft.events.onPlaylistSongsChange");
    return true;
  } catch (e) {
    songloft.log.warn(
      `[podcast] onPlaylistSongsChange subscribe failed: ${String(e ?? "")}`
    );
    return false;
  }
}

export async function unsubscribePlaylistSongsChange(): Promise<void> {
  const events = eventsApi();
  if (events && typeof events.offPlaylistSongsChange === "function") {
    try {
      await events.offPlaylistSongsChange();
    } catch {
      /* ignore */
    }
  }
  subscribed = false;
}

/** Test helper: clear rev / subscribe flag between cases. */
export function __resetPlaylistSongsChangeForTests(): void {
  subscribed = false;
  membersRev = 0;
  lastQueueSignature = null;
}
