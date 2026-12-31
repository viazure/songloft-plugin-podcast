/**
 * Append-only listening ledger + listening statistics (podcast 1.0).
 *
 * Deliberately separate from `play_history`:
 * - `play_history` is a deduped, 200-row browsing aid ("what did I listen to").
 * - `listening_log` is an append-only event stream ("start / finish / leave")
 *   used for listening-time stats and the frequent-channel badge.
 *
 * Nothing here ever trims the log. Entries recorded before this version simply
 * do not exist; we do not try to reconstruct them from history or progress.
 */

import { normalizeFeedUrl } from "./hash";
import { withStorageLock, LISTENING_LOG_KEY, LISTENING_SESSIONS_KEY } from "./store";

export type ListeningEventType = "start" | "finish" | "leave";

export interface ListeningEvent {
  id: string;
  /** Unix milliseconds. */
  ts: number;
  event: ListeningEventType;
  feedUrl: string;
  feedTitle: string;
  guid: string;
  episodeTitle: string;
  positionSec: number;
  durationSec: number | null;
  /** Effective listening seconds accumulated in this session (0 for start). */
  listenedSec: number;
  source: string;
}

export interface ListeningInput {
  feedUrl: string;
  guid: string;
  feedTitle?: string | null;
  episodeTitle?: string | null;
  durationSec?: number | null;
  positionSec?: number | null;
  source?: string | null;
}

export interface ListeningSession {
  key: string;
  feedUrl: string;
  guid: string;
  feedTitle: string;
  episodeTitle: string;
  durationSec: number | null;
  source: string;
  startedAt: number;
  lastPositionSec: number;
  lastTickAt: number;
  listenedSec: number;
  /** Restored from persisted state after a reload; first end must not estimate. */
  recoveredFromLog?: boolean;
}

/** A forward jump above this many seconds is only accepted when wall time backs it. */
export const MAX_NATURAL_STEP_SEC = 30;
/** Recent-window length for the "frequent channel" badge. */
export const FREQUENT_WINDOW_MS = 30 * 86400 * 1000;
/** Start count inside the window required to count as frequent. */
export const FREQUENT_MIN_STARTS = 3;
/** Collapse a duplicate finish/leave event delivered twice by the host. */
const DUPLICATE_END_WINDOW_MS = 5000;

let eventSeq = 0;

function nextEventId(ts: number): string {
  eventSeq += 1;
  return `${Math.trunc(ts).toString(36)}-${eventSeq.toString(36)}`;
}

function finiteNumber(raw: unknown, fallback: number): number {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function nonNegative(raw: unknown, fallback = 0): number {
  return Math.max(0, finiteNumber(raw, fallback));
}

function optionalDuration(raw: unknown): number | null {
  if (raw == null) return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function text(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

function normalizeSource(raw: unknown): string {
  return text(raw) || "unknown";
}

function normalizeEventType(raw: unknown): ListeningEventType | null {
  return raw === "start" || raw === "finish" || raw === "leave" ? raw : null;
}

export function listeningSessionKey(feedUrl: string, guid: string): string {
  const feed = normalizeFeedUrl(feedUrl) || String(feedUrl || "").trim();
  const g = String(guid || "").trim();
  return feed && g ? `${feed}::${g}` : "";
}

export function normalizeListeningEvent(raw: unknown): ListeningEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const feedUrl = text(o.feedUrl);
  const guid = text(o.guid);
  const event = normalizeEventType(o.event);
  if (!feedUrl || !guid || !event) return null;
  const ts = finiteNumber(o.ts, 0);
  return {
    id: text(o.id) || nextEventId(ts),
    ts,
    event,
    feedUrl: normalizeFeedUrl(feedUrl) || feedUrl,
    feedTitle: text(o.feedTitle),
    guid,
    episodeTitle: text(o.episodeTitle),
    positionSec: nonNegative(o.positionSec, 0),
    durationSec: optionalDuration(o.durationSec),
    listenedSec: nonNegative(o.listenedSec, 0),
    source: normalizeSource(o.source),
  };
}

function parseStoredLog(raw: unknown): ListeningEvent[] {
  let data = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(data)) return [];
  return data
    .map(normalizeListeningEvent)
    .filter((x): x is ListeningEvent => !!x);
}

async function loadListeningLogUnlocked(): Promise<ListeningEvent[]> {
  try {
    return parseStoredLog(await songloft.storage.get(LISTENING_LOG_KEY));
  } catch {
    return [];
  }
}

async function appendListeningEventUnlocked(event: ListeningEvent): Promise<ListeningEvent> {
  const list = await loadListeningLogUnlocked();
  list.push(event);
  await songloft.storage.set(LISTENING_LOG_KEY, list);
  return event;
}

/**
 * Every append takes the same per-key storage lock. `withStorageLock` is not
 * re-entrant, so callers that already hold it must use the `...Unlocked`
 * variant above instead of this helper.
 */
function appendListeningEventLocked(event: ListeningEvent): Promise<ListeningEvent> {
  return withStorageLock(LISTENING_LOG_KEY, () => appendListeningEventUnlocked(event));
}

/**
 * Append one raw event. Mostly a test/import helper; playback paths use the
 * session helpers below so listenedSec is accumulated consistently.
 */
export async function appendListeningEvent(
  input: Partial<ListeningEvent> & { feedUrl: string; guid: string; event: ListeningEventType }
): Promise<ListeningEvent | null> {
  const event = normalizeListeningEvent({
    ts: Date.now(),
    ...input,
  });
  if (!event) return null;
  return appendListeningEventLocked(event);
}

/** Load every logged event, oldest first (append order is preserved). */
export async function loadListeningLog(): Promise<ListeningEvent[]> {
  return withStorageLock(LISTENING_LOG_KEY, loadListeningLogUnlocked);
}

/* ------------------------------------------------------------------ */
/* persisted session state                                             */
/* ------------------------------------------------------------------ */

/**
 * The append-only ledger deliberately stays progress-free. To survive a plugin
 * reload without losing already-counted listening time, the active session's
 * cumulative listenedSec (plus the position it belongs to) is mirrored into a
 * separate `listening_sessions` blob after every progress sample.
 */
interface SavedListeningSession {
  listenedSec: number;
  positionSec: number;
  updatedAt: number;
}

function parseSavedSessions(raw: unknown): Record<string, SavedListeningSession> {
  let data = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const out: Record<string, SavedListeningSession> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (!key || !value || typeof value !== "object") continue;
    const v = value as Record<string, unknown>;
    out[key] = {
      listenedSec: nonNegative(v.listenedSec, 0),
      positionSec: nonNegative(v.positionSec, 0),
      updatedAt: finiteNumber(v.updatedAt, 0),
    };
  }
  return out;
}

async function loadSavedSessionsUnlocked(): Promise<Record<string, SavedListeningSession>> {
  try {
    return parseSavedSessions(await songloft.storage.get(LISTENING_SESSIONS_KEY));
  } catch {
    return {};
  }
}

/** Read one saved session. Takes only the sessions lock (never the log lock). */
async function readSavedSession(key: string): Promise<SavedListeningSession | null> {
  return withStorageLock(LISTENING_SESSIONS_KEY, async () => {
    const map = await loadSavedSessionsUnlocked();
    return map[key] || null;
  });
}

/**
 * Mirror the current in-memory session into `listening_sessions`.
 *
 * Reads the session again inside the lock: a finish/leave may have deleted it
 * while this write was queued, and a late progress flush must not resurrect a
 * closed session's counter.
 */
async function persistSessionState(key: string): Promise<void> {
  try {
    await withStorageLock(LISTENING_SESSIONS_KEY, async () => {
      const session = sessions.get(key);
      if (!session) return;
      const map = await loadSavedSessionsUnlocked();
      const prev = map[key];
      if (
        prev &&
        prev.listenedSec === session.listenedSec &&
        prev.positionSec === session.lastPositionSec
      ) {
        return;
      }
      map[key] = {
        listenedSec: session.listenedSec,
        positionSec: session.lastPositionSec,
        updatedAt: Date.now(),
      };
      await songloft.storage.set(LISTENING_SESSIONS_KEY, map);
    });
  } catch {
    /* stats state is best-effort; playback must not be blocked */
  }
}

/** Drop a saved session after it ended (or before a brand-new start). */
async function clearSavedSession(key: string): Promise<void> {
  try {
    await withStorageLock(LISTENING_SESSIONS_KEY, async () => {
      const map = await loadSavedSessionsUnlocked();
      if (!(key in map)) return;
      delete map[key];
      await songloft.storage.set(LISTENING_SESSIONS_KEY, map);
    });
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* session tracker                                                     */
/* ------------------------------------------------------------------ */

const sessions = new Map<string, ListeningSession>();
const recentEnds = new Map<string, { event: ListeningEventType; at: number }>();

function sessionFromInput(input: ListeningInput, at: number, key: string): ListeningSession {
  return {
    key,
    feedUrl: normalizeFeedUrl(input.feedUrl) || String(input.feedUrl || "").trim(),
    guid: String(input.guid || "").trim(),
    feedTitle: text(input.feedTitle),
    episodeTitle: text(input.episodeTitle),
    durationSec: optionalDuration(input.durationSec),
    source: normalizeSource(input.source),
    startedAt: at,
    lastPositionSec: nonNegative(input.positionSec, 0),
    lastTickAt: at,
    listenedSec: 0,
  };
}

function applyMeta(session: ListeningSession, input: ListeningInput): void {
  const feedTitle = text(input.feedTitle);
  if (feedTitle) session.feedTitle = feedTitle;
  const episodeTitle = text(input.episodeTitle);
  if (episodeTitle) session.episodeTitle = episodeTitle;
  const duration = optionalDuration(input.durationSec);
  if (duration != null) session.durationSec = duration;
  const source = text(input.source);
  if (source) session.source = normalizeSource(source);
}

/**
 * After a plugin reload the in-memory session map is empty while the ledger
 * still ends with an unmatched `start` row for this episode. Rebuild the
 * session from that row instead of appending a second start. A latest
 * finish/leave row means the previous play really ended, so a new start is
 * correct there.
 *
 * The separately persisted cumulative listenedSec is restored here, so reloads
 * do not reset the counter to 0. `lastTickAt` starts at the recovery time: the
 * reload gap itself must never be turned into listening time.
 *
 * Must be called while holding `LISTENING_LOG_KEY`. Taking the sessions lock
 * from inside is safe because every combined path locks the log first.
 */
async function recoverSessionFromLogUnlocked(
  input: ListeningInput,
  key: string,
  at: number
): Promise<ListeningSession | null> {
  const list = await loadListeningLogUnlocked();
  let latest: ListeningEvent | null = null;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const event = list[i];
    if (listeningSessionKey(event.feedUrl, event.guid) === key) {
      latest = event;
      break;
    }
  }
  if (!latest || latest.event !== "start") return null;
  const saved = await readSavedSession(key);
  const session: ListeningSession = {
    key,
    feedUrl: latest.feedUrl,
    guid: latest.guid,
    feedTitle: latest.feedTitle,
    episodeTitle: latest.episodeTitle,
    durationSec: latest.durationSec,
    source: latest.source,
    startedAt: latest.ts,
    lastPositionSec: saved ? saved.positionSec : latest.positionSec,
    lastTickAt: at,
    listenedSec: saved ? saved.listenedSec : 0,
    recoveredFromLog: true,
  };
  applyMeta(session, input);
  sessions.set(key, session);
  return session;
}

/**
 * Before starting episode B, close any *other* episode whose latest ledger row
 * is still an open `start`. This finds sessions the in-memory map lost during a
 * reload, so switching episodes after a reload still writes the old leave row
 * with its persisted listenedSec.
 *
 * Must be called while holding `LISTENING_LOG_KEY`.
 */
async function closeOpenLedgerSessionsUnlocked(excludeKey: string, at: number): Promise<void> {
  const list = await loadListeningLogUnlocked();
  const latestByKey = new Map<string, ListeningEvent>();
  for (const event of list) {
    const eventKey = listeningSessionKey(event.feedUrl, event.guid);
    if (!eventKey) continue;
    latestByKey.set(eventKey, event);
  }
  for (const [openKey, latest] of latestByKey) {
    if (openKey === excludeKey || latest.event !== "start") continue;
    // An in-memory session is closed by the caller (with live metadata); the
    // ledger branch is only for sessions lost to a reload.
    if (sessions.has(openKey)) continue;
    const saved = await readSavedSession(openKey);
    const row = normalizeListeningEvent({
      id: nextEventId(at),
      ts: at,
      event: "leave",
      feedUrl: latest.feedUrl,
      guid: latest.guid,
      feedTitle: latest.feedTitle,
      episodeTitle: latest.episodeTitle,
      positionSec: saved ? saved.positionSec : latest.positionSec,
      durationSec: latest.durationSec,
      listenedSec: saved ? saved.listenedSec : 0,
      source: latest.source,
    }) as ListeningEvent;
    try {
      await appendListeningEventUnlocked(row);
      await clearSavedSession(openKey);
    } catch {
      /* leave write is best-effort */
    }
  }
}

/**
 * Effective listening seconds for one progress sample.
 *
 * Only forward movement is counted; rewinds contribute 0. A big forward jump
 * (> MAX_NATURAL_STEP_SEC) is treated as a seek/drag unless enough wall time
 * actually elapsed, so skipped content does not inflate listening time.
 */
export function advanceListenedSeconds(
  prevPositionSec: number,
  positionSec: number,
  elapsedMs: number
): number {
  const prev = Number(prevPositionSec);
  const next = Number(positionSec);
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return 0;
  const delta = next - prev;
  if (!(delta > 0)) return 0;
  const elapsedSec = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0) / 1000;
  if (delta > MAX_NATURAL_STEP_SEC && delta > elapsedSec * 3 + 5) return 0;
  return delta;
}

function makeLeaveEvent(session: ListeningSession, at: number): ListeningEvent {
  return normalizeListeningEvent({
    id: nextEventId(at),
    ts: at,
    event: "leave",
    feedUrl: session.feedUrl,
    guid: session.guid,
    feedTitle: session.feedTitle,
    episodeTitle: session.episodeTitle,
    positionSec: session.lastPositionSec,
    durationSec: session.durationSec,
    listenedSec: session.listenedSec,
    source: session.source,
  }) as ListeningEvent;
}

/**
 * Start or continue listening to one episode.
 *
 * Returns the appended `start` event only for a genuinely new session. A
 * pause → resume `play` event for the same episode keeps the active session and
 * returns null, so it does not create a second start row. Switching away from
 * another episode first closes that session with a `leave` row.
 */
export async function recordListeningStart(
  input: ListeningInput,
  at: number = Date.now()
): Promise<ListeningEvent | null> {
  const key = listeningSessionKey(input.feedUrl, input.guid);
  if (!key) return null;

  const existing = sessions.get(key);
  if (existing) {
    applyMeta(existing, input);
    return null;
  }

  // Recovery reads the persisted ledger, so keep the whole check-then-append
  // under the same storage lock. This also stops two concurrent starts for the
  // same episode (after a reload) from each appending a row.
  return withStorageLock(LISTENING_LOG_KEY, async () => {
    const current = sessions.get(key);
    if (current) {
      applyMeta(current, input);
      return null;
    }

    for (const [otherKey, other] of Array.from(sessions.entries())) {
      if (otherKey === key) continue;
      sessions.delete(otherKey);
      await appendListeningEventUnlocked(makeLeaveEvent(other, at)).catch(() => undefined);
      await clearSavedSession(otherKey);
    }

    // After a reload the old episode is no longer in the in-memory map, but its
    // last ledger row may still be an open start. Give it a leave row too.
    await closeOpenLedgerSessionsUnlocked(key, at);

    const recovered = await recoverSessionFromLogUnlocked(input, key, at);
    if (recovered) return null;

    const session = sessionFromInput(input, at, key);
    sessions.set(key, session);
    // A genuine new session must not inherit an old saved counter.
    await clearSavedSession(key);
    const event = normalizeListeningEvent({
      id: nextEventId(at),
      ts: at,
      event: "start",
      feedUrl: session.feedUrl,
      guid: session.guid,
      feedTitle: session.feedTitle,
      episodeTitle: session.episodeTitle,
      positionSec: session.lastPositionSec,
      durationSec: session.durationSec,
      listenedSec: 0,
      source: session.source,
    }) as ListeningEvent;
    try {
      return await appendListeningEventUnlocked(event);
    } catch {
      return null;
    }
  });
}

/**
 * Feed a progress sample into the active session.
 *
 * `opts.startIfMissing` lets the HTTP progress path open a session when the
 * plugin missed the host `play` event (for example older hosts). `opts.seek`
 * resets the baseline without accumulating the jump.
 */
export async function recordListeningProgress(
  input: ListeningInput & { positionSec: number },
  at: number = Date.now(),
  opts?: { startIfMissing?: boolean; seek?: boolean }
): Promise<ListeningSession | null> {
  const key = listeningSessionKey(input.feedUrl, input.guid);
  if (!key) return null;

  let session = sessions.get(key);
  let recovered = false;
  if (!session) {
    // After a reload the persisted ledger may still end with an open start for
    // this episode. Adopt it even when this sample must not open a new session
    // (seek / completion writes), so progress stays on the same session.
    const fromLog = await withStorageLock(LISTENING_LOG_KEY, () =>
      recoverSessionFromLogUnlocked(input, key, at)
    );
    if (fromLog) {
      session = fromLog;
      recovered = true;
    }
  }
  if (!session) {
    if (opts?.startIfMissing === false) return null;
    // A late progress flush from the episode we just finished / left must not
    // open a phantom session. A real replay goes through the play/history path,
    // which calls recordListeningStart directly.
    const ended = recentEnds.get(key);
    if (ended && at - ended.at >= 0 && at - ended.at < 10_000) return null;
    await recordListeningStart({ ...input, positionSec: input.positionSec }, at);
    session = sessions.get(key);
    if (!session) return null;
    // The start row already carries the first known position; do not count the
    // gap between "unknown" and this sample as listening time.
    session.lastPositionSec = nonNegative(input.positionSec, session.lastPositionSec);
    session.lastTickAt = at;
    await persistSessionState(key);
    return session;
  }

  applyMeta(session, input);
  if (recovered) {
    // Never treat the reload gap as listening time; restart the baseline from
    // this first post-reload sample. The restored listenedSec stays intact.
    session.lastPositionSec = nonNegative(input.positionSec, session.lastPositionSec);
    session.lastTickAt = at;
    session.recoveredFromLog = false;
    await persistSessionState(key);
    return session;
  }
  const positionSec = nonNegative(input.positionSec, session.lastPositionSec);
  if (opts?.seek) {
    session.lastPositionSec = positionSec;
    session.lastTickAt = at;
    session.recoveredFromLog = false;
    await persistSessionState(key);
    return session;
  }

  const delta = advanceListenedSeconds(
    session.lastPositionSec,
    positionSec,
    at - session.lastTickAt
  );
  session.listenedSec += delta;
  session.lastPositionSec = positionSec;
  session.lastTickAt = at;
  // Recovery may have happened in an earlier start call; this sample is a real
  // post-reload progress tick, so a later close may count its final advance.
  session.recoveredFromLog = false;
  await persistSessionState(key);
  return session;
}

function shouldSkipDuplicateEnd(key: string, event: ListeningEventType, at: number): boolean {
  const prev = recentEnds.get(key);
  if (prev && prev.event === event && at - prev.at >= 0 && at - prev.at < DUPLICATE_END_WINDOW_MS) {
    return true;
  }
  recentEnds.set(key, { event, at });
  return false;
}

async function closeSession(
  key: string,
  event: ListeningEventType,
  input: ListeningInput,
  at: number
): Promise<ListeningEvent | null> {
  return withStorageLock(LISTENING_LOG_KEY, async () => {
    let session = sessions.get(key);
    // A finish/leave can arrive right after a reload when the in-memory map is
    // empty. Recover the open ledger session (and its persisted listenedSec)
    // before writing the end row, for leave as well as finish.
    let recovered = false;
    if (!session) {
      session = (await recoverSessionFromLogUnlocked(input, key, at)) ?? undefined;
      if (session) recovered = true;
    }

    if (!session) {
      // A finish may be the only event the plugin ever sees (e.g. loaded late).
      // Keep it, with listenedSec left at 0 instead of guessing.
      if (event !== "finish") return null;
      if (shouldSkipDuplicateEnd(key, event, at)) {
        await clearSavedSession(key);
        return null;
      }
      const fallback = sessionFromInput(input, at, key);
      const row = normalizeListeningEvent({
        id: nextEventId(at),
        ts: at,
        event,
        feedUrl: fallback.feedUrl,
        guid: fallback.guid,
        feedTitle: fallback.feedTitle,
        episodeTitle: fallback.episodeTitle,
        positionSec: fallback.lastPositionSec,
        durationSec: fallback.durationSec,
        listenedSec: 0,
        source: fallback.source,
      }) as ListeningEvent;
      try {
        const saved = await appendListeningEventUnlocked(row);
        await clearSavedSession(key);
        return saved;
      } catch {
        return null;
      }
    }

    sessions.delete(key);
    applyMeta(session, input);
    const positionSec =
      input.positionSec == null
        ? session.lastPositionSec
        : nonNegative(input.positionSec, session.lastPositionSec);
    // Count the final natural advance before the session closes. A jump caused
    // by a summary position (finish → full duration) is filtered by the same
    // rule. A freshly recovered session must not estimate anything from the
    // reload gap: only the persisted listenedSec is trusted until a progress
    // sample arrives.
    if (!recovered && !session.recoveredFromLog && positionSec > session.lastPositionSec) {
      session.listenedSec += advanceListenedSeconds(
        session.lastPositionSec,
        positionSec,
        at - session.lastTickAt
      );
    }
    session.lastPositionSec = positionSec;
    session.lastTickAt = at;
    const durationSec =
      optionalDuration(input.durationSec) ?? session.durationSec ?? null;

    if (shouldSkipDuplicateEnd(key, event, at)) {
      await clearSavedSession(key);
      return null;
    }
    const row = normalizeListeningEvent({
      id: nextEventId(at),
      ts: at,
      event,
      feedUrl: session.feedUrl,
      guid: session.guid,
      feedTitle: session.feedTitle,
      episodeTitle: session.episodeTitle,
      positionSec,
      durationSec,
      listenedSec: session.listenedSec,
      source: text(input.source) || session.source,
    }) as ListeningEvent;
    try {
      const saved = await appendListeningEventUnlocked(row);
      // Ended session: drop the separate counter so the next reload cannot
      // restore an old value.
      await clearSavedSession(key);
      return saved;
    } catch {
      return null;
    }
  });
}

/** Natural end / host finish event. */
export async function recordListeningFinish(
  input: ListeningInput,
  at: number = Date.now()
): Promise<ListeningEvent | null> {
  const key = listeningSessionKey(input.feedUrl, input.guid);
  if (!key) return null;
  return closeSession(key, "finish", input, at);
}

/** Episode switch / stop / leaving the current episode. */
export async function recordListeningLeave(
  input: ListeningInput,
  at: number = Date.now()
): Promise<ListeningEvent | null> {
  const key = listeningSessionKey(input.feedUrl, input.guid);
  if (!key) return null;
  return closeSession(key, "leave", input, at);
}

export function hasActiveListeningSession(feedUrl: string, guid: string): boolean {
  return sessions.has(listeningSessionKey(feedUrl, guid));
}

export function getActiveListeningSession(
  feedUrl: string,
  guid: string
): ListeningSession | null {
  return sessions.get(listeningSessionKey(feedUrl, guid)) || null;
}

/** Drop in-memory listening sessions after an external rewrite (backup import). */
export function invalidateListeningSessionMemory(): void {
  sessions.clear();
  recentEnds.clear();
}

/** Test-only: clear in-memory session bookkeeping between cases. */
export function __resetListeningSessionsForTests(): void {
  sessions.clear();
  recentEnds.clear();
  eventSeq = 0;
}

/* ------------------------------------------------------------------ */
/* aggregation                                                         */
/* ------------------------------------------------------------------ */

export interface ListeningDayStats {
  date: string;
  listenedSec: number;
  startCount: number;
  finishCount: number;
}

export interface ListeningChannelStats {
  feedUrl: string;
  feedTitle: string;
  listenedSec: number;
  startCount: number;
  finishCount: number;
}

export interface ListeningStats {
  totalListenedSec: number;
  startCount: number;
  finishCount: number;
  byDay: ListeningDayStats[];
  byChannel: ListeningChannelStats[];
  frequentFeedUrls: string[];
  /**
   * Start count inside FREQUENT_WINDOW_MS per normalized feed URL, including
   * channels below FREQUENT_MIN_STARTS. Used by the「按常听」display sort.
   */
  recentStartCounts: Record<string, number>;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Local calendar date (YYYY-MM-DD), not UTC, so "today" matches the user's day. */
export function localDateKey(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function normalizedEventFeedUrl(event: ListeningEvent): string {
  return normalizeFeedUrl(event.feedUrl) || String(event.feedUrl || "").trim();
}

/**
 * Strictly derive stats from the append-only listening log. Never reads
 * play_history / progress, so deduped history can not distort totals.
 */
export function aggregateListeningStats(
  events: ListeningEvent[],
  now: number = Date.now()
): ListeningStats {
  const list = Array.isArray(events) ? events : [];
  const days = new Map<string, ListeningDayStats>();
  const channels = new Map<string, ListeningChannelStats>();
  const frequentCounts = new Map<string, { count: number; latest: number }>();
  let totalListenedSec = 0;
  let startCount = 0;
  let finishCount = 0;
  const cutoff = now - FREQUENT_WINDOW_MS;

  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const event = normalizeEventType(raw.event);
    if (!event) continue;
    const ts = finiteNumber(raw.ts, 0);
    const listenedSec = nonNegative(raw.listenedSec, 0);
    const feedUrl = normalizedEventFeedUrl(raw);
    if (!feedUrl) continue;
    const feedTitle = text(raw.feedTitle);

    totalListenedSec += listenedSec;
    if (event === "start") startCount += 1;
    if (event === "finish") finishCount += 1;

    const date = localDateKey(ts);
    if (date) {
      const day = days.get(date) || {
        date,
        listenedSec: 0,
        startCount: 0,
        finishCount: 0,
      };
      day.listenedSec += listenedSec;
      if (event === "start") day.startCount += 1;
      if (event === "finish") day.finishCount += 1;
      days.set(date, day);
    }

    const channel = channels.get(feedUrl) || {
      feedUrl,
      feedTitle: "",
      listenedSec: 0,
      startCount: 0,
      finishCount: 0,
    };
    if (feedTitle) channel.feedTitle = feedTitle;
    channel.listenedSec += listenedSec;
    if (event === "start") channel.startCount += 1;
    if (event === "finish") channel.finishCount += 1;
    channels.set(feedUrl, channel);

    if (event === "start" && ts >= cutoff) {
      const cur = frequentCounts.get(feedUrl) || { count: 0, latest: 0 };
      cur.count += 1;
      if (ts > cur.latest) cur.latest = ts;
      frequentCounts.set(feedUrl, cur);
    }
  }

  const byDay = Array.from(days.values()).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const byChannel = Array.from(channels.values()).sort((a, b) => {
    if (b.listenedSec !== a.listenedSec) return b.listenedSec - a.listenedSec;
    if (b.startCount !== a.startCount) return b.startCount - a.startCount;
    return a.feedUrl.localeCompare(b.feedUrl);
  });
  const frequentFeedUrls = Array.from(frequentCounts.entries())
    .filter(([, v]) => v.count >= FREQUENT_MIN_STARTS)
    .sort((a, b) => {
      if (b[1].count !== a[1].count) return b[1].count - a[1].count;
      if (b[1].latest !== a[1].latest) return b[1].latest - a[1].latest;
      return a[0].localeCompare(b[0]);
    })
    .map(([url]) => url);
  const recentStartCounts: Record<string, number> = {};
  for (const [url, v] of frequentCounts.entries()) recentStartCounts[url] = v.count;

  return {
    totalListenedSec,
    startCount,
    finishCount,
    byDay,
    byChannel,
    frequentFeedUrls,
    recentStartCounts,
  };
}

/* ------------------------------------------------------------------ */
/* export                                                              */
/* ------------------------------------------------------------------ */

export const LISTENING_CSV_HEADER = [
  "id",
  "ts",
  "event",
  "feedUrl",
  "feedTitle",
  "guid",
  "episodeTitle",
  "positionSec",
  "durationSec",
  "listenedSec",
  "source",
] as const;

/** UTF-8 BOM so spreadsheet apps detect the encoding instead of guessing ANSI. */
export const LISTENING_CSV_BOM = "\uFEFF";

/**
 * RFC 4180-ish escaping: quote fields containing comma, quote, CR or LF.
 *
 * Text cells that start with a spreadsheet formula marker are prefixed with a
 * single quote so a malicious feed title cannot execute as a formula. Numeric
 * cells (`treatAsText = false`, or actual numbers) are never prefixed — that
 * keeps negative numbers intact.
 */
export function csvEscape(value: unknown, treatAsText = true): string {
  let s = value == null ? "" : String(value);
  if (treatAsText && typeof value !== "number" && /^[=+\-@]/.test(s)) {
    s = `'${s}`;
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function listeningLogToCsv(events: ListeningEvent[]): string {
  const rows = [LISTENING_CSV_HEADER.join(",")];
  for (const raw of Array.isArray(events) ? events : []) {
    if (!raw || typeof raw !== "object") continue;
    rows.push(
      [
        csvEscape(raw.id),
        csvEscape(raw.ts, false),
        csvEscape(raw.event),
        csvEscape(raw.feedUrl),
        csvEscape(raw.feedTitle),
        csvEscape(raw.guid),
        csvEscape(raw.episodeTitle),
        csvEscape(raw.positionSec, false),
        raw.durationSec == null ? "" : csvEscape(raw.durationSec, false),
        csvEscape(raw.listenedSec, false),
        csvEscape(raw.source),
      ].join(",")
    );
  }
  return `${LISTENING_CSV_BOM}${rows.join("\r\n")}`;
}

export type ListeningLogExport =
  | {
      ok: true;
      count: number;
      exportedAt: string;
      items: ListeningEvent[];
    }
  | {
      ok: true;
      count: number;
      exportedAt: string;
      filename: string;
      mimeType: "text/csv;charset=utf-8";
      content: string;
    };

/** Build the JSON / CSV payload returned by GET /api/listening-log/export. */
export function buildListeningLogExport(
  events: ListeningEvent[],
  format: "json" | "csv" = "json",
  now: number = Date.now()
): ListeningLogExport {
  const list = Array.isArray(events) ? events : [];
  const exportedAt = new Date(now).toISOString();
  if (format === "csv") {
    const stamp = localDateKey(now).replace(/-/g, "");
    return {
      ok: true,
      count: list.length,
      exportedAt,
      filename: `podcast-listening-log-${stamp}.csv`,
      mimeType: "text/csv;charset=utf-8",
      content: listeningLogToCsv(list),
    };
  }
  return { ok: true, count: list.length, exportedAt, items: list };
}
