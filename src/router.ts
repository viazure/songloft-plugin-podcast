import { createRouter, jsonResponse } from "@songloft/plugin-sdk";
import type { HTTPRequest, HTTPResponse } from "@songloft/plugin-sdk";
import {
  addSubscription,
  deleteSubscription,
  deleteSubscriptions,
  startManualRefreshOne,
  acceptManualRefreshAll,
  getRefreshJobSnapshot,
  updateSubscriptionUrl,
  updateSubscriptionSkip,
  updateSubscriptionGroup,
  updateSubscriptionGroups,
  reorderSubscriptions,
} from "./refresh";
import { pageEpisodes, parseStaleHistoryIndex, uniqueEpisodes } from "./episodeIndex";
import { previewChannel, previewEpisodesPublic } from "./preview";
import { fetchXiaoyuzhouEpisodeComments } from "./xiaoyuzhouComments";
import { runOpmlImport, runOpmlPreview } from "./opmlImport";
import {
  appendLog,
  episodeIdentityKey,
  findEpisodeMetaByFeed,
  loadEpisodesForChannelIds,
  getProgress,
  getSubscription,
  loadAllProgress,
  loadFavorites,
  loadHistory,
  loadLog,
  loadSettings,
  loadSubscriptions,
  loadSubscriptionsWithEpisodes,
  loadSubscriptionsDeduped,
  markManualCompleted,
  MAX_AUTO_WINDOW,
  MAX_HISTORY_INDEX,
  publicEpisode,
  publicSubscription,
  recordHistory,
  removeHistoryEntry,
  removeHistoryEntries,
  clearHistory,
  rememberSongMapping,
  saveRefreshSchedule,
  saveSettings,
  setSubscriptionAutoRefreshPaused,
  setSubscriptionsAutoRefreshPaused,
  setSubscriptionStar,
  setSubscriptionsStar,
  updateSubscriptionCustomTitle,
  toggleFavorite,
  touchHistoryProgress,
  upsertProgress,
  effectiveProgress,
  type EpisodeSummary,
} from "./store";
import { resolveEpisodeIdentity } from "./episodeIdentity";
import {
  aggregateListeningStats,
  buildListeningLogExport,
  hasActiveListeningSession,
  loadListeningLog,
  recordListeningProgress,
  recordListeningStart,
} from "./listeningLog";
import {
  ackUiPrevPromoteNeed,
  getPlayEventDiag,
  isPlayEventsSubscribed,
  peekUiPrevPromoteNeed,
} from "./playEvents";
import {
  getQueueMembersRev,
  getQueueSignature,
  isPlaylistSongsChangeSubscribed,
} from "./playlistSongsChange";
import { dedupeRecentRows, selectRecentRows } from "./recentSelect";
import { refreshScheduler, normalizeIntervalHours } from "./schedule";
import { prepareEpisode, prepareEpisodes } from "./prepare";
import {
  appendToPodcastQueue,
  clearPodcastQueue,
  listPodcastQueue,
  moveInPodcastQueue,
  removeFromPodcastQueue,
  reorderPodcastQueue,
} from "./podcastQueue";
import { pickPlayedSongIds } from "./queueFilters";
import { buildOpml, opmlExportFilename } from "./opmlExport";
import { isPodcastSong, listMiotDevices } from "./castMiot";
import { buildHostCastRuntime } from "./castRuntime";
import {
  cleanupConfirmedCastPlaylists,
  executeCastToSpeaker,
  listCastCleanupCandidates,
} from "./castSlots";
import { normalizeFeedUrl } from "./hash";
import { searchApplePodcasts } from "./podcastSearch";
import { musicUrlHandler } from "./musicUrl";
import { subscriptionSourceUrl } from "./xiaoyuzhou";
import { exportBackup, importBackup, readBackupImportText } from "./backup";
import { base64ToBytes, bytesToBase64, gunzipToText, gzipText } from "./backupGzip";

const router = createRouter();

/** Host on-demand playback / download URL resolve (required for plugin-sourced remote songs). */
router.post("/api/music/url", musicUrlHandler);

/**
 * Decode a request body into a plain object.
 *
 * The host may hand the body over as a plain object, a JSON string, or raw
 * bytes (Uint8Array / ArrayBuffer) depending on the bridge and platform. A byte
 * body used to fall through to `{}`, so a PUT that only carried
 * `skipIntroSec/skipOutroSec` looked like an empty URL change and the route
 * answered「需要 RSS URL」.
 */
function readJson(req: HTTPRequest): Record<string, unknown> {
  const body = req.body as unknown;
  if (body == null) return {};
  if (typeof body === "string") {
    const text = body.trim();
    if (!text) return {};
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (body instanceof Uint8Array) return decodeJsonBytes(body);
  if (body instanceof ArrayBuffer) return decodeJsonBytes(new Uint8Array(body));
  if (typeof body === "object") {
    const rec = body as Record<string, unknown>;
    // Byte-like containers: real Array, typed array, or {0:..,length:n}.
    if (Array.isArray(rec)) {
      if (!rec.length) return {};
      if (typeof rec[0] === "number") return decodeJsonBytes(Uint8Array.from(rec as number[]));
      return {};
    }
    const maybe = rec as unknown as { 0?: unknown; length?: unknown };
    if (typeof maybe.length === "number" && !("url" in rec)) {
      if (!maybe.length) return {};
      if (typeof maybe[0] === "number") {
        return decodeJsonBytes(body as unknown as Uint8Array);
      }
    }
    return rec;
  }
  return {};
}

function decodeJsonBytes(bytes: Uint8Array): Record<string, unknown> {
  if (!bytes || !bytes.length) return {};
  try {
    let text = "";
    for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
    // Payloads may be UTF-8; decode properly instead of mangling CJK titles.
    try {
      text = new TextDecoder("utf-8").decode(bytes);
    } catch {
      /* fall back to the byte string above */
    }
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function readOpmlText(body: Record<string, unknown>): string {
  if (typeof body.opml === "string") return body.opml;
  if (typeof body.text === "string") return body.text;
  if (typeof body.xml === "string") return body.xml;
  return "";
}

/** Best-effort title for the episode a cast actually started on. */
async function castStartTitle(songId?: number): Promise<string> {
  const id = Number(songId);
  if (!Number.isFinite(id) || id <= 0) return "";
  try {
    const songs = (globalThis as unknown as { songloft?: { songs?: { getById?: (id: number) => Promise<unknown> } } })
      .songloft?.songs;
    if (!songs || typeof songs.getById !== "function") return "";
    const song = (await songs.getById(id)) as { title?: unknown } | null;
    return typeof song?.title === "string" ? song.title : "";
  } catch {
    return "";
  }
}

function findProgress(
  progressList: Awaited<ReturnType<typeof loadAllProgress>>,
  feedUrl: string,
  guid: string
) {
  const norm = normalizeFeedUrl(feedUrl);
  return (
    progressList.find(
      (p) => p.guid === guid && (p.feedUrl === feedUrl || normalizeFeedUrl(p.feedUrl) === norm)
    ) || null
  );
}

function favoriteKey(feedUrl: string, guid: string): string {
  return `${normalizeFeedUrl(feedUrl)}::${guid}`;
}

async function recentEpisodes(limit: number) {
  const subs = await loadSubscriptionsWithEpisodes();
  const progressList = await loadAllProgress();
  const favorites = await loadFavorites();
  const favKeys = new Set(favorites.map((f) => favoriteKey(f.feedUrl, f.guid)));

  // Collapse in-feed clones first, then over-fetch and drop twin subscriptions
  // (http/https / mirror URLs) so the visible page still has up to `limit` unique episodes.
  const sources = subs.map((s) => ({ ...s, episodes: uniqueEpisodes(s.episodes) }));
  const pooled = selectRecentRows(sources, Math.max(limit * 2, limit), (ep, sub) => ep.pubDateMs ?? sub.updatedAt);
  const rows = dedupeRecentRows(pooled).slice(0, limit);

  // Progress reads are keyed by feedUrl+guid; index them once instead of
  // scanning the progress list per row.
  const progressByKey = buildProgressIndex(progressList);
  const out = [];
  for (const r of rows) {
    const id = episodeIdentityKey(r.feedUrl, r.episode.guid, r.episode.enclosureUrl);
    const prog = lookupProgressIndex(progressByKey, r.feedUrl, id.guid);
    let episode = r.episode;
    // RSS often omits duration; host song duration heals list badges (0.5.1:
    // prefer the real file length once the song exists — even before progress).
    if (
      !(typeof episode.durationSec === "number" && episode.durationSec > 0) &&
      episode.songId != null
    ) {
      try {
        const song = await songloft.songs.getById(Number(episode.songId));
        const dur =
          song && typeof (song as { duration?: number }).duration === "number"
            ? (song as { duration: number }).duration
            : 0;
        if (dur > 0) episode = { ...episode, durationSec: dur };
      } catch {
        /* ignore */
      }
    }
    const pub = publicEpisode(r.feedUrl, episode, prog);
    // Display healing is read-only. Opening another endpoint must never change
    // the shared bookmark, duration or completed flag; those fields persist
    // only through an explicit progress write.
    out.push({
      subscriptionId: r.subscriptionId,
      showTitle: r.showTitle,
      favorited: favKeys.has(favoriteKey(r.feedUrl, id.guid)),
      ...pub,
    });
  }
  return out;
}

/**
 * Progress rows indexed by `normalizedFeed::guid`, mirroring `findProgress`
 * (which accepted either the raw or the normalized feed url).
 */
function buildProgressIndex<T extends { feedUrl: string; guid: string }>(progressList: T[]) {
  const byKey = new Map<string, T>();
  for (const p of progressList) {
    byKey.set(`${normalizeFeedUrl(p.feedUrl)}::${p.guid}`, p);
  }
  return byKey;
}

function lookupProgressIndex<T extends { feedUrl: string; guid: string }>(
  index: Map<string, T>,
  feedUrl: string,
  guid: string
): T | null {
  return index.get(`${normalizeFeedUrl(feedUrl)}::${guid}`) || null;
}

function parseSongSourceData(raw: unknown): Record<string, unknown> | null {
  if (raw == null) return null;
  if (typeof raw === "object") return raw as Record<string, unknown>;
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Persist songId→{feedUrl,guid} after prepare / queue so play events can resolve the SoT key. */
async function rememberPreparedMapping(
  songId: number | null | undefined,
  feedUrl: string,
  guid: string | null | undefined
): Promise<void> {
  if (songId == null || !Number.isFinite(songId) || !feedUrl || !guid) return;
  await rememberSongMapping(songId, feedUrl, String(guid)).catch(() => {});
}

router.get("/api/status", async () => {
  // Cheap wake path: if the plugin was unloaded past nextDueAt, start catch-up
  // without blocking this status response.
  refreshScheduler.catchUpIfOverdue();
  const subs = await loadSubscriptions();
  const schedule = refreshScheduler.getState();
  const settings = await loadSettings();
  const refresh = getRefreshJobSnapshot();
  const titleById = new Map(subs.map((s) => [s.id, s.title]));
  return jsonResponse({
    ok: true,
    /** Manifest version — distinguish stale hot-reload from unfixed bugs. */
    version: "1.0.0",
    subscriptionCount: subs.length,
    maxEpisodes: settings.maxEpisodes,
    podcastPlaylistId: settings.podcastPlaylistId,
    podcastPlaylistName: settings.podcastPlaylistName,
    /** True while any refresh / mutation job is active (compat + coarse UI). */
    refreshBusy: refresh.busy,
    /** True while a full refresh pass (or its start arm) is running. */
    refreshFull: refresh.full,
    /** Subscription ids with an in-flight one-shot or still pending in a full pass. */
    refreshOneIds: refresh.oneIds,
    /** Channels whose RSS fetch is running right now (MoonFM-style per-show progress). */
    refreshActive: refresh.activeIds.map((id) => ({
      id,
      title: titleById.get(id) || id,
    })),
    refreshCompletedCount: refresh.completedCount,
    refreshTotalCount: refresh.totalCount,
    /** True when onInit successfully subscribed to songloft.events.onPlayEvent. */
    playEventsActive: isPlayEventsSubscribed(),
    /**
     * Recent onPlayEvent decisions (skip / same-song restart / prev promote).
     * Used to tell host mid-track「上一曲」restart from plugin compensation.
     */
    playEventDiag: getPlayEventDiag(),
    /**
     * Backend saw skip→same-play but could not player.play(prev). Plugin UI
     * should promote; scrub-to-0 never sets this.
     */
    uiPrevPromoteNeed: peekUiPrevPromoteNeed(),
    /** True when onInit subscribed to onPlaylistSongsChange (host ≥ 2.13.10). */
    playlistSongsChangeActive: isPlaylistSongsChangeSubscribed(),
    /** Bumped when elsewhere add/remove hits the current「播客」playlist. */
    queueMembersRev: getQueueMembersRev(),
    /** Last successful list cache (ordered ids); null if never listed. Not a live host read. */
    queueSignature: getQueueSignature(),
    playPathNote:
      "songs.create(sourceData) → 宿主调 /api/music/url → player.play(songId)；固定歌单「播客」= 播放列表",
    schedule: {
      enabled: !!schedule.enabled,
      intervalHours: schedule.intervalHours,
      lastSuccessAt: schedule.lastSuccessAt,
      nextDueAt: schedule.nextDueAt,
    },
  });
});

/** UI consumed uiPrevPromoteNeed via Host.play(previous) — drop the one-shot flag. */
router.post("/api/ui-prev-promote/ack", async (req) => {
  const body = readJson(req);
  const songId = typeof body.songId === "number" ? body.songId : Number(body.songId);
  if (!Number.isFinite(songId) || songId <= 0) {
    return jsonResponse({ ok: false, error: "需要 songId" }, 400);
  }
  const cleared = ackUiPrevPromoteNeed(songId);
  return jsonResponse({ ok: true, cleared });
});

/** Short UI diagnostic lines (prev-promote / cancel_next) into plugin storage log. */
router.post("/api/client-log", async (req) => {
  const body = readJson(req);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return jsonResponse({ ok: false, error: "需要 message" }, 400);
  await appendLog("info", `[ui] ${message.slice(0, 400)}`);
  return jsonResponse({ ok: true });
});

router.get("/api/home", async () => {
  const settings = await loadSettings();
  const recent = await recentEpisodes(40);
  const progress = await loadAllProgress();
  const inProgress = progress
    .filter((p) => !p.completed && p.positionSec > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 10);
  let queue: { playlistId: number; playlistName: string; songCount: number } | null = null;
  try {
    const q = await listPodcastQueue(songloft.playlists);
    queue = {
      playlistId: q.playlistId,
      playlistName: q.playlistName,
      songCount: q.songs.length,
    };
  } catch {
    queue = {
      playlistId: settings.podcastPlaylistId ?? -1,
      playlistName: settings.podcastPlaylistName,
      songCount: -1,
    };
  }
  return jsonResponse({
    ok: true,
    queue,
    recent,
    resumeCandidates: inProgress,
  });
});

router.get("/api/settings", async () => {
  const settings = await loadSettings();
  const schedule = refreshScheduler.getState();
  return jsonResponse({
    ok: true,
    maxEpisodes: settings.maxEpisodes,
    maxEpisodesLimit: MAX_AUTO_WINDOW,
    podcastPlaylistId: settings.podcastPlaylistId,
    podcastPlaylistName: settings.podcastPlaylistName,
    castAction: settings.castAction,
    /** Remove an episode from the host「播客」playlist once it finishes. */
    removeFinishedFromQueue: settings.removeFinishedFromQueue,
    /** Best-effort seek the cast start episode to its saved progress. */
    speakerResumeFromProgress: settings.speakerResumeFromProgress,
    subsLayout: settings.subsLayout,
    subsSort: settings.subsSort,
    listCardBorders: settings.listCardBorders,
    showChapters: settings.showChapters,
    showBadges: settings.showBadges,
    scheduleEnabled: !!schedule.enabled,
    scheduleIntervalHours: schedule.intervalHours,
    scheduleLastSuccessAt: schedule.lastSuccessAt,
    scheduleNextDueAt: schedule.nextDueAt,
    /**
     * With a successful onPlayEvent subscribe (no `events` permission required),
     * host-bar / other-entry plays are also written to play_history. Without it,
     * only the plugin page records history — the UI must not pretend every
     * source is covered.
     */
    playEventsActive: isPlayEventsSubscribed(),
  });
});

router.post("/api/settings", async (req) => {
  const body = readJson(req);
  const patch: {
    maxEpisodes?: number;
    castAction?: string;
    removeFinishedFromQueue?: boolean;
    speakerResumeFromProgress?: boolean;
    subsLayout?: "compact" | "large";
    subsSort?: "custom" | "name" | "added" | "frequent";
    listCardBorders?: boolean;
    showChapters?: boolean;
    showBadges?: boolean;
    /** Legacy name kept for an already-open page during the rename. */
    listDividers?: boolean;
  } = {};
  if (typeof body.maxEpisodes === "number" || typeof body.maxEpisodes === "string") {
    const n = Number(body.maxEpisodes);
    if (Number.isFinite(n)) patch.maxEpisodes = n;
  }
  if (typeof body.castAction === "string" && body.castAction.trim()) {
    patch.castAction = body.castAction.trim();
  }
  if (typeof body.removeFinishedFromQueue === "boolean") {
    patch.removeFinishedFromQueue = body.removeFinishedFromQueue;
  }
  if (typeof body.speakerResumeFromProgress === "boolean") {
    patch.speakerResumeFromProgress = body.speakerResumeFromProgress;
  }
  if (body.subsLayout === "compact" || body.subsLayout === "large") {
    patch.subsLayout = body.subsLayout;
  }
  if (
    body.subsSort === "custom" ||
    body.subsSort === "name" ||
    body.subsSort === "added" ||
    body.subsSort === "frequent"
  ) {
    patch.subsSort = body.subsSort;
  }
  if (typeof body.listCardBorders === "boolean") {
    patch.listCardBorders = body.listCardBorders;
  } else if (typeof body.listDividers === "boolean") {
    patch.listCardBorders = body.listDividers;
  }
  if (typeof body.showChapters === "boolean") {
    patch.showChapters = body.showChapters;
  }
  if (typeof body.showBadges === "boolean") {
    patch.showBadges = body.showBadges;
  }
  const settings = Object.keys(patch).length ? await saveSettings(patch) : await loadSettings();

  const schedulePatch: { enabled?: boolean; intervalHours?: number } = {};
  if (typeof body.scheduleEnabled === "boolean") schedulePatch.enabled = body.scheduleEnabled;
  if (
    typeof body.scheduleIntervalHours === "number" ||
    typeof body.scheduleIntervalHours === "string"
  ) {
    schedulePatch.intervalHours = normalizeIntervalHours(body.scheduleIntervalHours);
  }
  let schedule = refreshScheduler.getState();
  if (schedulePatch.enabled !== undefined || schedulePatch.intervalHours !== undefined) {
    schedule = await refreshScheduler.applyState(schedulePatch, { rearm: true, persist: false });
    await saveRefreshSchedule(schedule);
  }
  await appendLog("info", "settings saved");
  return jsonResponse({
    ok: true,
    maxEpisodes: settings.maxEpisodes,
    maxEpisodesLimit: MAX_AUTO_WINDOW,
    podcastPlaylistId: settings.podcastPlaylistId,
    podcastPlaylistName: settings.podcastPlaylistName,
    castAction: settings.castAction,
    removeFinishedFromQueue: settings.removeFinishedFromQueue,
    /** Best-effort seek the cast start episode to its saved progress. */
    speakerResumeFromProgress: settings.speakerResumeFromProgress,
    subsLayout: settings.subsLayout,
    subsSort: settings.subsSort,
    listCardBorders: settings.listCardBorders,
    showChapters: settings.showChapters,
    showBadges: settings.showBadges,
    scheduleEnabled: !!schedule.enabled,
    scheduleIntervalHours: schedule.intervalHours,
    scheduleLastSuccessAt: schedule.lastSuccessAt,
    scheduleNextDueAt: schedule.nextDueAt,
    playEventsActive: isPlayEventsSubscribed(),
  });
});

/** Starts in the「常听」window for one subscription, keyed like the frequent flag. */
function recentStartCountOf(counts: Record<string, number>, url: string): number {
  const key = normalizeFeedUrl(url) || url;
  const n = counts ? counts[key] : 0;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
}

router.get("/api/subscriptions", async () => {
  const list = await loadSubscriptionsDeduped();
  const stats = aggregateListeningStats(await loadListeningLog());
  const frequent = new Set(stats.frequentFeedUrls);
  return jsonResponse({
    ok: true,
    // Top-level list plus a per-row flag so the subscription page can show a
    //「常听」badge without a second request.
    frequentFeedUrls: stats.frequentFeedUrls,
    subscriptions: await Promise.all(
      list.map(async (sub) => ({
        ...publicSubscription(sub),
        channelUrl: await subscriptionSourceUrl(sub.url),
        frequent: frequent.has(normalizeFeedUrl(sub.url) || sub.url),
        recentStartCount: recentStartCountOf(stats.recentStartCounts, sub.url),
      }))
    ),
  });
});

router.post("/api/subscriptions", async (req) => {
  const body = readJson(req);
  const url = typeof body.url === "string" ? body.url : "";
  if (!url.trim()) return jsonResponse({ ok: false, error: "需要 RSS URL" }, 400);
  const result = await addSubscription(url, {});
  if (!result.ok) {
    return jsonResponse(
      {
        ok: false,
        error: result.reason,
        already: !!(result as { already?: boolean }).already,
        skipped: !result.ok && result.skipped,
      },
      result.reason === "skipped_busy" ? 409 : 400
    );
  }
  return jsonResponse({
    ok: true,
    already: !!(result as { already?: boolean }).already,
    subscription: publicSubscription(result.subscription),
    skippedNonAudio: result.skippedNonAudio,
    truncated: result.truncated,
  });
});

/** Unsubscribed channel preview. Does not write the subscription list. */
router.get("/api/subscriptions/preview", async (req) => {
  const rawQuery = String((req && req.query) || "");
  const query = new URLSearchParams(rawQuery.startsWith("?") ? rawQuery.slice(1) : rawQuery);
  const url = query.get("url") || "";
  if (!url.trim()) return jsonResponse({ ok: false, error: "需要频道 URL" }, 400);
  const result = await previewChannel(url);
  if (!result.ok) return jsonResponse({ ok: false, error: result.reason }, 400);
  const episodes = await previewEpisodesPublic(result.channel);
  return jsonResponse({
    ok: true,
    url: result.channel.url,
    title: result.channel.title,
    author: result.channel.author,
    description: result.channel.description,
    coverUrl: result.channel.coverUrl,
    subscribed: result.channel.subscribed,
    subscriptionId: result.channel.subscriptionId,
    total: episodes.length,
    episodes,
  });
});

/** Apple Podcasts public search. Must be registered before `:id`. */
router.get("/api/subscriptions/search", async (req) => {
  const rawQuery = String((req && req.query) || "");
  const query = new URLSearchParams(rawQuery.startsWith("?") ? rawQuery.slice(1) : rawQuery);
  const term = query.get("q") || "";
  const result = await searchApplePodcasts(term);
  if (!result.ok) {
    return jsonResponse(
      { ok: false, error: result.error, rateLimited: !!result.rateLimited },
      result.rateLimited ? 429 : 502
    );
  }
  const subs = await loadSubscriptionsDeduped();
  const byFeed = new Map<string, { id: string; title: string }>();
  for (const sub of subs) {
    byFeed.set(normalizeFeedUrl(sub.url) || sub.url, { id: sub.id, title: sub.title });
  }
  return jsonResponse({
    ok: true,
    results: result.results.map((item) => {
      const hit = byFeed.get(normalizeFeedUrl(item.feedUrl) || item.feedUrl);
      return {
        ...item,
        subscribed: !!hit,
        subscriptionId: hit ? hit.id : null,
        subscriptionTitle: hit ? hit.title : null,
      };
    }),
  });
});

router.get("/api/subscriptions/:id", async (_req, params) => {
  const id = params.id || "";
  const sub = await getSubscription(id);
  if (!sub) return jsonResponse({ ok: false, error: "订阅不存在" }, 404);
  return jsonResponse({ ok: true, subscription: publicSubscription(sub) });
});

router.get("/api/subscriptions/:id/episodes", async (req, params) => {
  // Read-only: never nest fetchRss here (host serializes plugin HTTP).
  // Channel description is filled by refresh / index write paths.
  const id = params.id || "";
  const sub = await getSubscription(id);
  if (!sub) return jsonResponse({ ok: false, error: "订阅不存在" }, 404);
  const progressList = await loadAllProgress();
  const favorites = await loadFavorites();
  const favKeys = new Set(favorites.map((f) => favoriteKey(f.feedUrl, f.guid)));
  // Collapse legacy alias rows so channel sheets do not paint the same episode twice.
  const all = uniqueEpisodes(sub.episodes).map((ep) => {
    const identity = episodeIdentityKey(sub.url, ep.guid, ep.enclosureUrl);
    const prog = findProgress(progressList, sub.url, identity.guid);
    return {
      subscriptionId: sub.id,
      showTitle: sub.title,
      favorited: favKeys.has(favoriteKey(sub.url, identity.guid)),
      ...publicEpisode(sub.url, ep, prog),
    };
  });
  const rawQuery = String((req && req.query) || "");
  const query = new URLSearchParams(rawQuery.startsWith("?") ? rawQuery.slice(1) : rawQuery);
  const offset = Number(query.get("offset") || 0);
  const hasLimit = query.has("limit") && query.get("limit") !== "";
  // Newest first unless the channel asks for oldest first. Never mutate `all`.
  const order: "desc" | "asc" = query.get("order") === "asc" ? "asc" : "desc";
  const ordered = order === "asc" ? all.slice().reverse() : all;
  const paged = pageEpisodes(ordered, offset, hasLimit ? Number(query.get("limit")) : undefined);
  const stale = parseStaleHistoryIndex(sub.historyIndexStatus, sub.historyIndexAt);
  return jsonResponse({
    ok: true,
    id: sub.id,
    title: sub.title,
    author: sub.author,
    description: sub.description || null,
    url: sub.url,
    channelUrl: await subscriptionSourceUrl(sub.url),
    lastSuccessAt: sub.lastSuccessAt,
    lastError: sub.lastError || null,
    coverUrl: sub.coverUrl,
    truncated: sub.truncated,
    historyIndexed: !!sub.historyIndexed,
    historyIndexStatus: stale.status,
    historyIndexError: stale.status === "error" && stale.error ? stale.error : sub.historyIndexError,
    historyIndexAt: sub.historyIndexAt,
    feedEpisodeCount: sub.feedEpisodeCount || 0,
    capped: !!sub.historyIndexCapped,
    earliestConfirmed: !!sub.historyEarliestConfirmed,
    historyIndexLimit: MAX_HISTORY_INDEX,
    cap: MAX_HISTORY_INDEX,
    skipIntroSec: sub.skipIntroSec || 0,
    skipOutroSec: sub.skipOutroSec || 0,
    autoRefreshPaused: Boolean(sub.autoRefreshPaused),
    customTitle: sub.customTitle || null,
    total: paged.total,
    offset: paged.offset,
    limit: paged.limit,
    hasMore: paged.hasMore,
    nextOffset: paged.nextOffset,
    order,
    episodes: paged.items,
  });
});

router.put("/api/subscriptions/:id", async (req, params) => {
  const id = params.id || "";
  const body = readJson(req);
  const url = typeof body.url === "string" ? body.url.trim() : "";
  const hasSkipIntro = body.skipIntroSec !== undefined;
  const hasSkipOutro = body.skipOutroSec !== undefined;
  const hasGroup = Object.prototype.hasOwnProperty.call(body, "group");
  const hasAutoRefreshPaused = Object.prototype.hasOwnProperty.call(body, "autoRefreshPaused");
  const hasCustomTitle = Object.prototype.hasOwnProperty.call(body, "customTitle");
  const metaOnly = !url && (hasSkipIntro || hasSkipOutro || hasGroup || hasAutoRefreshPaused || hasCustomTitle);

  if (metaOnly) {
    let subscription = null as ReturnType<typeof publicSubscription> | null;
    if (hasSkipIntro || hasSkipOutro) {
      const result = await updateSubscriptionSkip(id, {
        skipIntroSec: hasSkipIntro ? Number(body.skipIntroSec) : undefined,
        skipOutroSec: hasSkipOutro ? Number(body.skipOutroSec) : undefined,
      });
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.reason }, 404);
      }
      subscription = publicSubscription(result.subscription);
    }
    if (hasGroup) {
      const groupRaw =
        body.group == null || body.group === ""
          ? null
          : typeof body.group === "string"
            ? body.group
            : String(body.group);
      const result = await updateSubscriptionGroup(id, groupRaw);
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.reason }, 404);
      }
      subscription = publicSubscription(result.subscription);
    }
    if (hasAutoRefreshPaused) {
      const result = await setSubscriptionAutoRefreshPaused(id, body.autoRefreshPaused === true);
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.reason }, 404);
      }
      subscription = publicSubscription(result.subscription);
    }
    if (hasCustomTitle) {
      const titleRaw =
        body.customTitle == null || body.customTitle === ""
          ? null
          : typeof body.customTitle === "string"
            ? body.customTitle
            : String(body.customTitle);
      const result = await updateSubscriptionCustomTitle(id, titleRaw);
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.reason }, 404);
      }
      subscription = publicSubscription(result.subscription);
    }
    return jsonResponse({
      ok: true,
      subscription,
    });
  }

  if (!url) return jsonResponse({ ok: false, error: "需要 RSS URL" }, 400);
  const result = await updateSubscriptionUrl(id, url, {});
  if (!result.ok) {
    return jsonResponse(
      {
        ok: false,
        error: result.reason,
        skipped: result.skipped,
        subscription: result.subscription ? publicSubscription(result.subscription) : undefined,
      },
      result.reason === "skipped_busy" ? 409 : 400
    );
  }
  // Optional skip fields may accompany a URL change in the same PUT.
  // Prefer the refreshed subscription id (URL rewrite may remint the feed id).
  if (result.subscription && (hasSkipIntro || hasSkipOutro)) {
    const skipId = result.subscription.id || id;
    const skipResult = await updateSubscriptionSkip(skipId, {
      skipIntroSec: hasSkipIntro ? Number(body.skipIntroSec) : undefined,
      skipOutroSec: hasSkipOutro ? Number(body.skipOutroSec) : undefined,
    });
    if (skipResult.ok) {
      return jsonResponse({
        ok: true,
        subscription: publicSubscription(skipResult.subscription),
      });
    }
  }
  return jsonResponse({
    ok: true,
    subscription: publicSubscription(result.subscription),
  });
});

router.delete("/api/subscriptions/:id", async (_req, params) => {
  const id = params.id || "";
  const result = await deleteSubscription(id);
  if (!result.ok) {
    return jsonResponse(
      { ok: false, error: result.reason, skipped: result.skipped },
      result.skipped ? 409 : 404
    );
  }
  return jsonResponse({
    ok: true,
    tip: result.tip,
    removed: result.removed ? publicSubscription(result.removed) : null,
  });
});


router.post("/api/subscriptions/batch-delete", async (req) => {
  const body = readJson(req);
  const raw = Array.isArray(body.ids) ? body.ids : [];
  const ids = raw.map((x) => String(x ?? "").trim()).filter(Boolean);
  if (!ids.length) return jsonResponse({ ok: false, error: "需要 ids" }, 400);
  const result = await deleteSubscriptions(ids);
  if (result.skipped) {
    return jsonResponse({ ok: false, skipped: true, error: "skipped_busy" }, 409);
  }
  if (!result.ok) {
    return jsonResponse({ ok: false, error: result.reason || "删除失败" }, 404);
  }
  return jsonResponse({
    ok: true,
    removedCount: result.removedCount || (result.removed ? result.removed.length : 0),
    removed: (result.removed || []).map(publicSubscription),
    tip: result.tip,
  });
});
router.post("/api/subscriptions/reorder", async (req) => {
  const body = readJson(req);
  const raw = Array.isArray(body.ids) ? body.ids : [];
  const ids = raw.map((x) => String(x ?? "").trim()).filter(Boolean);
  if (!ids.length) return jsonResponse({ ok: false, error: "需要 ids" }, 400);
  const result = await reorderSubscriptions(ids);
  if (!result.ok) {
    return jsonResponse({ ok: false, error: result.reason || "顺序保存失败" }, 400);
  }
  // Match GET /api/subscriptions: the reordered rows keep their「常听」flag so
  // the client can replace the whole list after a drag without losing badges.
  const stats = aggregateListeningStats(await loadListeningLog());
  const frequent = new Set(stats.frequentFeedUrls);
  return jsonResponse({
    ok: true,
    subscriptions: result.subscriptions.map((sub) => ({
      ...publicSubscription(sub),
      frequent: frequent.has(normalizeFeedUrl(sub.url) || sub.url),
      recentStartCount: recentStartCountOf(stats.recentStartCounts, sub.url),
    })),
  });
});

router.post("/api/subscriptions/group-move", async (req) => {
  const body = readJson(req);
  const raw = Array.isArray(body.ids) ? body.ids : [];
  const ids = raw.map((x) => String(x ?? "").trim()).filter(Boolean);
  if (!ids.length) return jsonResponse({ ok: false, error: "需要 ids" }, 400);
  const groupRaw =
    body.group == null || body.group === ""
      ? null
      : typeof body.group === "string"
        ? body.group
        : String(body.group);
  const result = await updateSubscriptionGroups(ids, groupRaw);
  if (!result.ok) {
    return jsonResponse({ ok: false, error: result.reason || "分组保存失败" }, 400);
  }
  return jsonResponse({
    ok: true,
    updatedCount: result.updated,
    group: result.group,
  });
});
router.post("/api/subscriptions/:id/star", async (req, params) => {
  const id = params.id || "";
  const body = readJson(req);
  const starred = body.starred === true;
  const result = await setSubscriptionStar(id, starred);
  if (!result.ok) return jsonResponse({ ok: false, error: result.reason }, 404);
  return jsonResponse({ ok: true, subscription: publicSubscription(result.subscription) });
});
router.post("/api/subscriptions/batch-star", async (req) => {
  const body = readJson(req);
  const raw = Array.isArray(body.ids) ? body.ids : [];
  const ids = raw.map((x) => String(x ?? "").trim()).filter(Boolean);
  if (!ids.length) return jsonResponse({ ok: false, error: "需要 ids" }, 400);
  const result = await setSubscriptionsStar(ids, body.starred === true);
  if (!result.ok) return jsonResponse({ ok: false, error: result.reason }, 400);
  return jsonResponse({ ok: true, updatedCount: result.updated, starred: body.starred === true });
});
router.post("/api/subscriptions/:id/auto-refresh", async (req, params) => {
  const id = params.id || "";
  const body = readJson(req);
  const paused = body.paused === true;
  const result = await setSubscriptionAutoRefreshPaused(id, paused);
  if (!result.ok) return jsonResponse({ ok: false, error: result.reason }, 404);
  return jsonResponse({ ok: true, subscription: publicSubscription(result.subscription) });
});
router.post("/api/subscriptions/batch-auto-refresh", async (req) => {
  const body = readJson(req);
  const raw = Array.isArray(body.ids) ? body.ids : [];
  const ids = raw.map((x) => String(x ?? "").trim()).filter(Boolean);
  if (!ids.length) return jsonResponse({ ok: false, error: "需要 ids" }, 400);
  const result = await setSubscriptionsAutoRefreshPaused(ids, body.paused === true);
  if (!result.ok) return jsonResponse({ ok: false, error: result.reason }, 400);
  return jsonResponse({ ok: true, updatedCount: result.updated, paused: body.paused === true });
});
router.post("/api/subscriptions/:id/refresh", async (_req, params) => {
  // Return immediately so progress / history / episodes GETs are not stuck behind a
  // long RSS pass when the host serializes plugin HTTP. Clients poll refreshBusy.
  // Failures land on subscription.lastError; duplicate accepts join (joined: true).
  const id = params.id || "";
  const run = await startManualRefreshOne(id);
  if (!run.ok) {
    return jsonResponse({ ok: false, error: "订阅不存在" }, 404);
  }
  return jsonResponse({
    ok: true,
    started: true,
    joined: !!run.joined,
  });
});

router.post("/api/refresh", async () => {
  // Return immediately so history/queue GETs are not stuck behind a long RSS pass
  // when the host serializes plugin HTTP. Clients poll refreshBusy on /api/status.
  // Duplicate accepts join the in-flight full job (joined) instead of 409.
  const run = await acceptManualRefreshAll();
  return jsonResponse({
    ok: true,
    started: true,
    joined: !!run.joined,
    ...(run.skippedPaused !== undefined ? { skippedPaused: run.skippedPaused } : {}),
  });
});

/** On-demand Xiaoyuzhou public episode hot comments (decoupled from refresh/playback). */
router.get("/api/episodes/comments", async (req) => {
  const rawQuery = String((req && req.query) || "");
  const query = new URLSearchParams(rawQuery.startsWith("?") ? rawQuery.slice(1) : rawQuery);
  const result = await fetchXiaoyuzhouEpisodeComments({
    feedUrl: query.get("feedUrl") || "",
    guid: query.get("guid") || "",
    link: query.get("link") || "",
  });
  return jsonResponse(result);
});

router.post("/api/episodes/prepare", async (req) => {
  const body = readJson(req);
  const subscriptionId = typeof body.subscriptionId === "string" ? body.subscriptionId : "";
  const feedUrl = typeof body.feedUrl === "string" ? body.feedUrl : "";
  if (!subscriptionId && !feedUrl) return jsonResponse({ ok: false, error: "需要 subscriptionId 或 feedUrl" }, 400);
  const result = await prepareEpisode(
    {
      subscriptionId,
      feedUrl: feedUrl || undefined,
      guid: typeof body.guid === "string" ? body.guid : undefined,
      dedupKey: typeof body.dedupKey === "string" ? body.dedupKey : undefined,
      enclosureUrl: typeof body.enclosureUrl === "string" ? body.enclosureUrl : undefined,
    },
    songloft.songs
  );
  if (!result.ok) {
    return jsonResponse(
      { ok: false, error: result.reason, code: result.code },
      result.code === "not_found" ? 404 : 400
    );
  }
  const epPublic = publicEpisode(result.subscription.url, result.episode);
  await rememberPreparedMapping(result.songId, result.subscription.url, epPublic.guid);
  return jsonResponse({
    ok: true,
    songId: result.songId,
    created: result.created,
    episode: epPublic,
  });
});

function readQueueAddItem(raw: unknown): {
  subscriptionId: string;
  guid?: string;
  dedupKey?: string;
  enclosureUrl?: string;
  feedUrl?: string;
  songId?: number;
} | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const subscriptionId = typeof o.subscriptionId === "string" ? o.subscriptionId : "";
  const guid = typeof o.guid === "string" ? o.guid : undefined;
  const dedupKey = typeof o.dedupKey === "string" ? o.dedupKey : undefined;
  const enclosureUrl = typeof o.enclosureUrl === "string" ? o.enclosureUrl : undefined;
  const feedUrl = typeof o.feedUrl === "string" ? o.feedUrl : undefined;
  const songIdRaw = typeof o.songId === "number" ? o.songId : Number(o.songId);
  const songId = Number.isFinite(songIdRaw) && songIdRaw > 0 ? songIdRaw : undefined;
  if (!subscriptionId && !feedUrl && songId == null && !guid && !dedupKey) return null;
  return { subscriptionId, guid, dedupKey, enclosureUrl, feedUrl, songId };
}

function firstPrepareFailure(results: Array<{ ok: boolean; reason?: string }>): string {
  const fail = results.find((r) => !r.ok);
  const reason = fail && typeof fail.reason === "string" ? fail.reason.trim() : "";
  return reason || "准备音频失败";
}

router.post("/api/queue/add", async (req) => {
  const body = readJson(req);
  const fromItems = Array.isArray(body.items)
    ? body.items.map(readQueueAddItem).filter((x): x is NonNullable<typeof x> => !!x)
    : [];
  const single = readQueueAddItem(body);
  const list = fromItems.length ? fromItems : single ? [single] : [];
  if (!list.length) return jsonResponse({ ok: false, error: "需要 items 或 subscriptionId" }, 400);

  const prepared = await prepareEpisodes(list, songloft.songs);
  if (!prepared.songIds.length) {
    return jsonResponse(
      { ok: false, error: firstPrepareFailure(prepared.results), results: prepared.results },
      400
    );
  }
  for (const r of prepared.results) {
    if (!r.ok) continue;
    const guid = episodeIdentityKey(r.subscription.url, r.episode.guid, r.episode.enclosureUrl).guid;
    await rememberPreparedMapping(r.songId, r.subscription.url, guid);
  }
  try {
    const q = await appendToPodcastQueue(songloft.playlists, prepared.songIds);
    return jsonResponse({
      ok: true,
      playlistId: q.playlistId,
      playlistName: q.playlistName,
      added: q.added,
      skipped: q.skipped,
      songIds: prepared.songIds,
      prepareFailures: prepared.results.filter((r) => !r.ok).length,
    });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "加入播放列表失败") }, 500);
  }
});

router.post("/api/queue/add-show", async (req) => {
  const body = readJson(req);
  const subscriptionId = typeof body.subscriptionId === "string" ? body.subscriptionId : "";
  if (!subscriptionId) return jsonResponse({ ok: false, error: "需要 subscriptionId" }, 400);
  const sub = await getSubscription(subscriptionId);
  if (!sub) return jsonResponse({ ok: false, error: "订阅不存在" }, 404);
  // Same de-duplicated order as GET /episodes, so a batch range matches the list.
  const order: "desc" | "asc" = body.order === "asc" ? "asc" : "desc";
  const unique = uniqueEpisodes(sub.episodes);
  const ordered = order === "asc" ? unique.slice().reverse() : unique;
  const hasOffset = body.offset !== undefined && body.offset !== null && body.offset !== "";
  const hasLimit = body.limit !== undefined && body.limit !== null && body.limit !== "";
  const sliced =
    hasOffset || hasLimit
      ? pageEpisodes(
          ordered,
          hasOffset ? Number(body.offset) : 0,
          hasLimit ? Number(body.limit) : undefined
        ).items
      : ordered;
  if (!sliced.length) {
    return jsonResponse({ ok: true, added: 0, skipped: 0, songIds: [], prepareFailures: 0 });
  }
  const items = sliced.map((ep) => ({
    subscriptionId,
    dedupKey: ep.dedupKey,
    guid: episodeIdentityKey(sub.url, ep.guid, ep.enclosureUrl).guid,
  }));
  const prepared = await prepareEpisodes(items, songloft.songs);
  if (!prepared.songIds.length) {
    return jsonResponse({ ok: false, error: "准备音频失败", results: prepared.results }, 400);
  }
  for (const r of prepared.results) {
    if (!r.ok) continue;
    const guid = episodeIdentityKey(r.subscription.url, r.episode.guid, r.episode.enclosureUrl).guid;
    await rememberPreparedMapping(r.songId, r.subscription.url, guid);
  }
  try {
    const q = await appendToPodcastQueue(songloft.playlists, prepared.songIds);
    return jsonResponse({
      ok: true,
      playlistId: q.playlistId,
      playlistName: q.playlistName,
      added: q.added,
      skipped: q.skipped,
      songIds: prepared.songIds,
      prepareFailures: prepared.results.filter((r) => !r.ok).length,
    });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "加入播放列表失败") }, 500);
  }
});

function pickAbsoluteCover(
  candidates: Array<string | null | undefined>
): string | null {
  for (const c of candidates) {
    const u = typeof c === "string" ? c.trim() : "";
    if (!u) continue;
    if (/^https?:\/\//i.test(u)) return u;
  }
  return null;
}

async function buildQueueListing() {
  const q = await listPodcastQueue(songloft.playlists);
  const progressList = await loadAllProgress();
  const favorites = await loadFavorites();
  const favKeys = new Set(favorites.map((f) => favoriteKey(f.feedUrl, f.guid)));
  const subs = await loadSubscriptionsWithEpisodes();
  const songs = [];
  for (const s of q.songs) {
    let feedUrl = "";
    let guid = "";
    let showNote: string | null = null;
    let subscriptionId = "";
    let coverFromSource: string | null = null;
    let epCover: string | null = null;
    let subCover: string | null = null;
    let durationSec: number | null =
      typeof s.duration === "number" && s.duration > 0 ? s.duration : null;

    try {
      const full = await songloft.songs.getById(s.id);
      const sd = parseSongSourceData(full && (full as { source_data?: string }).source_data);
      if (sd) {
        feedUrl = typeof sd.feedUrl === "string" ? sd.feedUrl : "";
        guid = typeof sd.guid === "string" ? sd.guid : "";
        subscriptionId = typeof sd.feedId === "string" ? sd.feedId : "";
        if (typeof sd.coverUrl === "string" && sd.coverUrl.trim()) coverFromSource = sd.coverUrl.trim();
        if (typeof sd.showNote === "string" && sd.showNote.trim()) showNote = sd.showNote;
      }
    } catch {
      /* ignore */
    }

    // Prefer matching by songId across all subscriptions (robust if source_data incomplete).
    let matchedEp: EpisodeSummary | null = null;
    let matchedSub = subscriptionId ? subs.find((x) => x.id === subscriptionId) || null : null;
    if (!matchedSub && feedUrl) {
      matchedSub = subs.find((x) => normalizeFeedUrl(x.url) === normalizeFeedUrl(feedUrl)) || null;
    }
    if (matchedSub) {
      matchedEp =
        matchedSub.episodes.find((e) => e.songId === s.id) ||
        (guid
          ? matchedSub.episodes.find((e) => {
              const id = episodeIdentityKey(matchedSub!.url, e.guid, e.enclosureUrl);
              return id.guid === guid || e.guid === guid || e.enclosureUrl === guid;
            }) || null
          : null);
    }
    if (!matchedEp) {
      for (const sub of subs) {
        const hit = sub.episodes.find((e) => e.songId === s.id);
        if (hit) {
          matchedSub = sub;
          matchedEp = hit;
          break;
        }
      }
    }
    if (matchedSub) {
      subscriptionId = matchedSub.id;
      feedUrl = feedUrl || matchedSub.url;
      subCover = matchedSub.coverUrl;
    }
    if (matchedEp) {
      guid = guid || episodeIdentityKey(matchedSub!.url, matchedEp.guid, matchedEp.enclosureUrl).guid;
      if (matchedEp.description) showNote = matchedEp.description;
      epCover = matchedEp.coverUrl;
      if (matchedEp.durationSec != null && matchedEp.durationSec > 0) {
        durationSec = matchedEp.durationSec;
      }
    }

    const coverUrl = pickAbsoluteCover([epCover, coverFromSource, subCover, s.cover_url]);

    const songDuration = durationSec ?? (typeof s.duration === "number" && s.duration > 0 ? s.duration : null);
    const prog = feedUrl && guid ? findProgress(progressList, feedUrl, guid) : null;
    const healed = effectiveProgress(prog, songDuration);
    // Read-only heal for this listing; never rewrite shared progress here.
    const chapters =
      matchedEp && Array.isArray(matchedEp.chapters) && matchedEp.chapters.length
        ? matchedEp.chapters
        : undefined;
    songs.push({
      id: s.id,
      title: s.title,
      artist: s.artist,
      album: s.album,
      duration: songDuration ?? s.duration,
      cover_url: coverUrl || "",
      coverUrl: coverUrl,
      feedUrl: feedUrl || null,
      guid: guid || null,
      subscriptionId: subscriptionId || null,
      showNote,
      hasShowNote: !!(
        showNote &&
        (showNote.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || /<img\b/i.test(showNote))
      ),
      ...(chapters ? { chapters } : {}),
      favorited: feedUrl && guid ? favKeys.has(favoriteKey(feedUrl, guid)) : false,
      progress: healed
        ? {
            positionSec: healed.positionSec,
            durationSec: healed.durationSec,
            completed: healed.completed,
            manualCompleted: healed.manualCompleted === true,
            manualUncompleted: healed.manualUncompleted === true,
          }
        : null,
    });
  }
  return { playlistId: q.playlistId, playlistName: q.playlistName, songs };
}

router.get("/api/queue", async () => {
  try {
    const listing = await buildQueueListing();
    return jsonResponse({ ok: true, ...listing });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "读取播放列表失败") }, 500);
  }
});

router.post("/api/queue/remove", async (req) => {
  const body = readJson(req);
  const songIds = Array.isArray(body.songIds)
    ? body.songIds.map((x) => Number(x)).filter((n) => Number.isFinite(n))
    : typeof body.songId === "number" || typeof body.songId === "string"
      ? [Number(body.songId)].filter((n) => Number.isFinite(n))
      : [];
  if (!songIds.length) return jsonResponse({ ok: false, error: "需要 songIds" }, 400);
  try {
    const q = await removeFromPodcastQueue(songloft.playlists, songIds);
    return jsonResponse({
      ok: true,
      playlistId: q.playlistId,
      playlistName: q.playlistName,
      removed: q.removed,
    });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "移除失败") }, 500);
  }
});

router.post("/api/queue/move", async (req) => {
  const body = readJson(req);
  const songId = Number(body.songId);
  const direction = body.direction === "up" || body.direction === -1 ? -1 : 1;
  if (!Number.isFinite(songId)) return jsonResponse({ ok: false, error: "需要 songId" }, 400);
  try {
    const q = await moveInPodcastQueue(songloft.playlists, songId, direction as -1 | 1);
    return jsonResponse({
      ok: true,
      playlistId: q.playlistId,
      playlistName: q.playlistName,
      songIds: q.songIds,
      moved: q.moved,
    });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "重排失败") }, 500);
  }
});

/**
 * Prepare「播客」for a play.
 *
 * Retired: playing no longer rewrites the saved order, so there is nothing to
 * prepare server-side. Kept as an explicit 410 so an old cached UI fails loudly
 * instead of silently reordering the user's list.
 */
router.post("/api/queue/play-front", async () => {
  return jsonResponse(
    { ok: false, error: "播放不再调整「播客」列表顺序，请刷新插件页面" },
    410
  );
});

router.post("/api/queue/reorder", async (req) => {
  const body = readJson(req);
  const songIds = Array.isArray(body.songIds)
    ? body.songIds.map((x) => Number(x)).filter((n) => Number.isFinite(n))
    : [];
  if (!songIds.length) return jsonResponse({ ok: false, error: "需要 songIds" }, 400);
  try {
    const q = await reorderPodcastQueue(songloft.playlists, songIds);
    return jsonResponse({
      ok: true,
      playlistId: q.playlistId,
      playlistName: q.playlistName,
      songIds: q.songIds,
    });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "排序失败") }, 500);
  }
});

router.post("/api/queue/clear", async () => {
  try {
    const q = await clearPodcastQueue(songloft.playlists);
    return jsonResponse({
      ok: true,
      playlistId: q.playlistId,
      playlistName: q.playlistName,
      removed: q.removed,
    });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "清空失败") }, 500);
  }
});

/** Remove every song whose episode progress is marked completed. */
router.post("/api/queue/remove-played", async (req) => {
  try {
    const body = readJson(req);
    const excludeSongIds = new Set(
      (Array.isArray(body.excludeSongIds) ? body.excludeSongIds : [])
        .map((x) => Number(x))
        .filter((n) => Number.isFinite(n))
    );
    const listing = await buildQueueListing();
    const playedIds = pickPlayedSongIds(
      listing.songs.map((s) => ({
        id: s.id,
        duration: typeof s.duration === "number" ? s.duration : null,
        progress: s.progress,
      })),
      []
    ).filter((id) => !excludeSongIds.has(id));
    if (!playedIds.length) {
      return jsonResponse({
        ok: true,
        removedIds: [],
        removed: 0,
        remaining: listing.songs.length,
        playlistId: listing.playlistId,
        playlistName: listing.playlistName,
      });
    }
    const removed = await removeFromPodcastQueue(songloft.playlists, playedIds);
    return jsonResponse({
      ok: true,
      removedIds: playedIds,
      removed: removed.removed,
      remaining: Math.max(0, listing.songs.length - removed.removed),
      playlistId: removed.playlistId,
      playlistName: removed.playlistName,
    });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "移除已听完失败") }, 500);
  }
});

/** Append known song ids without re-preparing episodes. */
router.post("/api/queue/add-ids", async (req) => {
  const body = readJson(req);
  const songIds = Array.isArray(body.songIds)
    ? body.songIds.map((x) => Number(x)).filter((n) => Number.isFinite(n))
    : [];
  if (!songIds.length) return jsonResponse({ ok: false, error: "需要 songIds" }, 400);
  // Best-effort: resolve identity so later host play events can write progress.
  for (const id of songIds) {
    await resolveEpisodeIdentity(id, { remember: true }).catch(() => null);
  }
  try {
    const q = await appendToPodcastQueue(songloft.playlists, songIds);
    return jsonResponse({
      ok: true,
      playlistId: q.playlistId,
      playlistName: q.playlistName,
      added: q.added,
      skipped: q.skipped,
      songIds,
    });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "加入失败") }, 500);
  }
});

router.get("/api/favorites", async () => {
  const favorites = await loadFavorites();
  if (favorites.length === 0) return jsonResponse({ ok: true, favorites: [] });
  const progressList = await loadAllProgress();
  const subs = await loadSubscriptions();
  const matched = favorites.map((f) => {
    const sub =
      (f.subscriptionId && subs.find((s) => s.id === f.subscriptionId)) ||
      subs.find((s) => normalizeFeedUrl(s.url) === normalizeFeedUrl(f.feedUrl)) ||
      null;
    return { f, sub };
  });
  const channelIds = [
    ...new Set(matched.map((row) => row.sub?.id).filter((id): id is string => !!id)),
  ];
  const episodesByChannel = await loadEpisodesForChannelIds(channelIds);
  const items = matched.map(({ f, sub }) => {
    const prog = findProgress(progressList, f.feedUrl, f.guid);
    const episodes = sub ? episodesByChannel.get(sub.id) || [] : [];
    const ep =
      (sub &&
        episodes.find((e) => {
          const id = episodeIdentityKey(sub.url, e.guid, e.enclosureUrl);
          return id.guid === f.guid || e.guid === f.guid;
        })) ||
      null;
    const chapters =
      ep && Array.isArray(ep.chapters) && ep.chapters.length ? ep.chapters : undefined;
    return {
      ...f,
      favorited: true,
      showNote: ep?.description || null,
      hasShowNote: !!(ep?.description && ep.description.trim()),
      songId: ep?.songId ?? null,
      guidSource: ep?.guidSource || "rss",
      ...(chapters ? { chapters } : {}),
      progress: prog
        ? {
            positionSec: prog.positionSec,
            durationSec: prog.durationSec,
            completed: prog.completed,
            manualCompleted: prog.manualCompleted === true,
            manualUncompleted: prog.manualUncompleted === true,
          }
        : null,
    };
  });
  return jsonResponse({ ok: true, favorites: items });
});

/** Full favourites export — deliberately independent of list filters. */
router.get("/api/favorites/export", async () => {
  const favorites = await loadFavorites();
  return jsonResponse({
    ok: true,
    count: favorites.length,
    exportedAt: new Date().toISOString(),
    items: favorites,
  });
});

router.post("/api/favorites/toggle", async (req) => {
  const body = readJson(req);
  const feedUrl = typeof body.feedUrl === "string" ? body.feedUrl : "";
  const guid = typeof body.guid === "string" ? body.guid : "";
  if (!feedUrl || !guid) return jsonResponse({ ok: false, error: "需要 feedUrl 与 guid" }, 400);
  const result = await toggleFavorite({
    feedUrl,
    guid,
    title: typeof body.title === "string" ? body.title : undefined,
    showTitle: typeof body.showTitle === "string" ? body.showTitle : undefined,
    coverUrl: typeof body.coverUrl === "string" ? body.coverUrl : null,
    dedupKey: typeof body.dedupKey === "string" ? body.dedupKey : undefined,
    subscriptionId: typeof body.subscriptionId === "string" ? body.subscriptionId : undefined,
    durationSec: typeof body.durationSec === "number" ? body.durationSec : null,
  });
  return jsonResponse({ ok: true, favorited: result.favorited, count: result.favorites.length });
});

router.get("/api/progress", async () => {
  const list = await loadAllProgress();
  return jsonResponse({ ok: true, progress: list });
});

router.post("/api/progress", async (req) => {
  const body = readJson(req);
  const feedUrl = typeof body.feedUrl === "string" ? body.feedUrl : "";
  const guid = typeof body.guid === "string" ? body.guid : "";
  if (!feedUrl || !guid) return jsonResponse({ ok: false, error: "需要 feedUrl 与 guid" }, 400);
  const mode: "latest" | "seek" | "max" =
    body.seek === true || body.mode === "seek"
      ? "seek"
      : body.mode === "max"
        ? "max"
        : "latest";
  const saved = await upsertProgress(
    {
      feedUrl,
      guid,
      positionSec: typeof body.positionSec === "number" ? body.positionSec : undefined,
      durationSec: typeof body.durationSec === "number" ? body.durationSec : undefined,
      completed: typeof body.completed === "boolean" ? body.completed : undefined,
      manualCompleted:
        typeof body.manualCompleted === "boolean" ? body.manualCompleted : undefined,
      manualUncompleted:
        typeof body.manualUncompleted === "boolean" ? body.manualUncompleted : undefined,
      lastSongId: typeof body.lastSongId === "number" ? body.lastSongId : undefined,
      lastPlayedAt: typeof body.lastPlayedAt === "number" ? body.lastPlayedAt : undefined,
    },
    { mode }
  );
  if (typeof body.lastSongId === "number" && Number.isFinite(body.lastSongId)) {
    await rememberPreparedMapping(body.lastSongId, feedUrl, guid);
  }
  // Keep the parallel history row's progress in step (no reorder, no new entry).
  await touchHistoryProgress(feedUrl, guid, {
    positionSec: typeof body.positionSec === "number" ? body.positionSec : undefined,
    durationSec: typeof body.durationSec === "number" ? body.durationSec : undefined,
    completed: typeof body.completed === "boolean" ? body.completed : undefined,
    manualCompleted:
      typeof body.manualCompleted === "boolean" ? body.manualCompleted : undefined,
    manualUncompleted:
      typeof body.manualUncompleted === "boolean" ? body.manualUncompleted : undefined,
    mode,
  }).catch(() => {});
  // Feed the append-only listening ledger from the same progress ticks. This
  // never replaces play_history / progress semantics — it only accumulates the
  // natural forward seconds (seek/drag jumps are filtered in listeningLog).
  if (typeof body.positionSec === "number") {
    try {
      const source = typeof body.source === "string" ? body.source : "plugin";
      let feedTitle = "";
      let episodeTitle = "";
      if (!hasActiveListeningSession(feedUrl, guid)) {
        const meta = await findEpisodeMetaByFeed(feedUrl, guid);
        feedTitle = meta?.showTitle || "";
        episodeTitle = meta?.title || "";
      }
      await recordListeningProgress(
        {
          feedUrl,
          guid,
          feedTitle,
          episodeTitle,
          durationSec: typeof body.durationSec === "number" ? body.durationSec : undefined,
          positionSec: body.positionSec,
          source,
        },
        Date.now(),
        {
          // Do not open a new session from an explicit seek or a completion
          // write; only genuine playback progress may start one.
          startIfMissing:
            body.seek !== true && body.mode !== "seek" && body.completed !== true,
          seek: body.seek === true || body.mode === "seek",
        }
      );
    } catch {
      /* listening stats are best-effort; progress write already succeeded */
    }
  }
  return jsonResponse({ ok: true, progress: saved });
});

/** Explicit「标记已听完」/「取消已听完」 — never moves the saved position. */
router.post("/api/progress/mark-completed", async (req) => {
  const body = readJson(req);
  const feedUrl = typeof body.feedUrl === "string" ? body.feedUrl : "";
  const guid = typeof body.guid === "string" ? body.guid : "";
  if (!feedUrl || !guid) return jsonResponse({ ok: false, error: "需要 feedUrl 与 guid" }, 400);
  if (typeof body.completed !== "boolean") {
    return jsonResponse({ ok: false, error: "需要 completed" }, 400);
  }
  const result = await markManualCompleted({
    feedUrl,
    guid,
    completed: body.completed,
    title: typeof body.title === "string" ? body.title : undefined,
    showTitle: typeof body.showTitle === "string" ? body.showTitle : undefined,
    coverUrl: typeof body.coverUrl === "string" ? body.coverUrl : null,
    durationSec: typeof body.durationSec === "number" ? body.durationSec : null,
    subscriptionId: typeof body.subscriptionId === "string" ? body.subscriptionId : undefined,
    dedupKey: typeof body.dedupKey === "string" ? body.dedupKey : undefined,
  });
  return jsonResponse({
    ok: true,
    progress: result.progress,
    manualCompleted: body.completed === true,
    manualUncompleted: body.completed !== true,
  });
});

router.get("/api/progress/one", async (req) => {
  // Host passes query in req.query (path/url are often query-less). Fall back to
  // url/path so unit tests that embed ?feedUrl=… still work.
  const rawQuery = String((req && (req as { query?: string }).query) || "");
  const fromQuery = new URLSearchParams(
    rawQuery.startsWith("?") ? rawQuery.slice(1) : rawQuery
  );
  const embedded = String((req && (req.url || req.path)) || "");
  const feedUrl =
    fromQuery.get("feedUrl") ||
    decodeURIComponent((/feedUrl=([^&]+)/.exec(embedded) || [])[1] || "") ||
    "";
  const guid =
    fromQuery.get("guid") ||
    decodeURIComponent((/guid=([^&]+)/.exec(embedded) || [])[1] || "") ||
    "";
  if (!feedUrl || !guid) return jsonResponse({ ok: false, error: "需要 feedUrl 与 guid" }, 400);
  const p = await getProgress(feedUrl, guid);
  return jsonResponse({ ok: true, progress: p });
});

/* ------------------------------------------------------------------ */
/* play history                                                        */
/* ------------------------------------------------------------------ */

router.get("/api/history", async () => {
  const list = await loadHistory();
  const favorites = await loadFavorites();
  const favKeys = new Set(favorites.map((f) => favoriteKey(f.feedUrl, f.guid)));
  // Enrich with live favourite state so the list's star button is accurate.
  const items = list.map((h) => ({
    ...h,
    favorited: favKeys.has(favoriteKey(h.feedUrl, h.guid)),
  }));
  return jsonResponse({ ok: true, history: items });
});

router.post("/api/history", async (req) => {
  const body = readJson(req);
  const feedUrl = typeof body.feedUrl === "string" ? body.feedUrl : "";
  const guid = typeof body.guid === "string" ? body.guid : "";
  if (!feedUrl || !guid) return jsonResponse({ ok: false, error: "需要 feedUrl 与 guid" }, 400);
  try {
    const history = await recordHistory({
      feedUrl,
      guid,
      title: typeof body.title === "string" ? body.title : undefined,
      showTitle: typeof body.showTitle === "string" ? body.showTitle : undefined,
      coverUrl: typeof body.coverUrl === "string" ? body.coverUrl : undefined,
      durationSec: typeof body.durationSec === "number" ? body.durationSec : undefined,
      songId: typeof body.songId === "number" ? body.songId : undefined,
      subscriptionId: typeof body.subscriptionId === "string" ? body.subscriptionId : undefined,
      dedupKey: typeof body.dedupKey === "string" ? body.dedupKey : undefined,
      positionSec: typeof body.positionSec === "number" ? body.positionSec : undefined,
    });
    // The UI records history when an episode starts; use that as a fallback
    // start signal when the host play event was missed (older hosts). Repeated
    // rows for the same episode keep the active session, so no duplicate start.
    await recordListeningStart(
      {
        feedUrl,
        guid,
        feedTitle: typeof body.showTitle === "string" ? body.showTitle : "",
        episodeTitle: typeof body.title === "string" ? body.title : "",
        durationSec: typeof body.durationSec === "number" ? body.durationSec : null,
        positionSec: typeof body.positionSec === "number" ? body.positionSec : 0,
        source: "plugin",
      },
      Date.now()
    ).catch(() => undefined);
    return jsonResponse({ ok: true, count: history.length });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "写入历史失败") }, 500);
  }
});

router.post("/api/history/remove", async (req) => {
  const body = readJson(req);
  const feedUrl = typeof body.feedUrl === "string" ? body.feedUrl : "";
  const guid = typeof body.guid === "string" ? body.guid : "";
  if (!feedUrl || !guid) return jsonResponse({ ok: false, error: "需要 feedUrl 与 guid" }, 400);
  const history = await removeHistoryEntry(feedUrl, guid);
  return jsonResponse({ ok: true, count: history.length });
});

router.post("/api/history/batch-delete", async (req) => {
  const body = readJson(req);
  const raw = Array.isArray(body.items) ? body.items : [];
  const items = raw
    .map((x) => {
      if (!x || typeof x !== "object") return null;
      const o = x as Record<string, unknown>;
      const feedUrl = typeof o.feedUrl === "string" ? o.feedUrl : "";
      const guid = typeof o.guid === "string" ? o.guid : "";
      return feedUrl && guid ? { feedUrl, guid } : null;
    })
    .filter((x): x is { feedUrl: string; guid: string } => !!x);
  if (!items.length) return jsonResponse({ ok: false, error: "需要 items[{feedUrl,guid}]" }, 400);
  const pruneMappings = body.pruneMappings !== false;
  const history = await removeHistoryEntries(items, { pruneMappings });
  return jsonResponse({ ok: true, removed: items.length, count: history.length });
});

router.post("/api/history/clear", async () => {
  await clearHistory();
  return jsonResponse({ ok: true });
});

/* ------------------------------------------------------------------ */
/* append-only listening log + stats                                   */
/* ------------------------------------------------------------------ */

/** Export all listening rows (no filters) as JSON (default) or CSV. */
router.get("/api/listening-log/export", async (req) => {
  const rawQuery = String((req && (req as { query?: string }).query) || "");
  const query = new URLSearchParams(rawQuery.startsWith("?") ? rawQuery.slice(1) : rawQuery);
  const format = (query.get("format") || "json").trim().toLowerCase() === "csv" ? "csv" : "json";
  const events = await loadListeningLog();
  return jsonResponse(buildListeningLogExport(events, format));
});

/** Listening time / per-day / per-channel stats and frequent channels. */
router.get("/api/listening-stats", async () => {
  const stats = aggregateListeningStats(await loadListeningLog());
  return jsonResponse({ ok: true, ...stats });
});

/** Explicit songId→episode bridge (P0). Prefer calling on play / queue from the UI. */
router.post("/api/song-mapping", async (req) => {
  const body = readJson(req);
  const songId = typeof body.songId === "number" ? body.songId : Number(body.songId);
  const feedUrl = typeof body.feedUrl === "string" ? body.feedUrl : "";
  const guid = typeof body.guid === "string" ? body.guid : "";
  if (!Number.isFinite(songId) || songId <= 0 || !feedUrl || !guid) {
    return jsonResponse({ ok: false, error: "需要 songId、feedUrl、guid" }, 400);
  }
  const ref = await rememberSongMapping(songId, feedUrl, guid);
  return jsonResponse({ ok: true, mapping: ref });
});

router.get("/api/songs/:id/identity", async (_req, params) => {
  const songId = Number(params.id);
  if (!Number.isFinite(songId) || songId <= 0) {
    return jsonResponse({ ok: false, error: "无效 songId" }, 400);
  }
  const id = await resolveEpisodeIdentity(songId, { remember: true });
  if (!id) return jsonResponse({ ok: true, identity: null });
  return jsonResponse({
    ok: true,
    identity: { feedUrl: id.feedUrl, guid: id.guid, source: id.source },
  });
});

router.post("/api/opml/preview", async (req) => {
  const body = readJson(req);
  const text = readOpmlText(body);
  if (!text.trim()) return jsonResponse({ ok: false, error: "需要 OPML 文本" }, 400);
  const result = await runOpmlPreview(text);
  if (!result.ok) return jsonResponse({ ok: false, error: result.reason }, 400);
  return jsonResponse({
    ok: true,
    documentTitle: result.preview.documentTitle,
    summary: result.preview.summary,
    items: result.preview.items,
    fileWarnings: result.preview.fileWarnings,
    stats: result.parseStats.ok ? result.parseStats.stats : undefined,
  });
});

router.post("/api/opml/import", async (req) => {
  const body = readJson(req);
  const text = readOpmlText(body);
  if (!text.trim()) return jsonResponse({ ok: false, error: "需要 OPML 文本" }, 400);
  const result = await runOpmlImport(text);
  if (result.skipped) {
    return jsonResponse({ ok: false, skipped: true, error: "skipped_busy" }, 409);
  }
  if (!result.ok) {
    return jsonResponse({ ok: false, error: result.reason || "导入失败" }, 400);
  }
  return jsonResponse({
    ok: true,
    added: result.added,
    documentTitle: result.documentTitle,
    summary: result.preview?.summary,
    results: result.results,
    tip: result.added
      ? `已新增 ${result.added} 条订阅（未自动刷新，可点「刷新全部」）`
      : "没有新增（均为重复或无效）",
  });
});

router.get("/api/log", async () => {
  const log = await loadLog();
  return jsonResponse({ ok: true, log });
});

/** Full plugin backup: subscriptions, episodes, progress, history, favourites, settings. */
router.get("/api/backup/export", async () => {
  const result = await exportBackup();
  if (!result.ok) return jsonResponse({ ok: false, error: result.error }, 400);
  // The document is unchanged; it is only wrapped in gzip. The host bridge
  // reads plugin responses as text and parses JSON, so the gzip bytes travel
  // as base64 and the UI turns them back into bytes before downloading.
  const packed = gzipText(result.content);
  if (!packed.ok) return jsonResponse({ ok: false, error: packed.error }, 400);
  return jsonResponse({
    ok: true,
    filename: result.filename,
    exportedAt: result.exportedAt,
    encoding: "gzip-base64",
    contentBase64: bytesToBase64(packed.bytes),
  });
});

/**
 * Restore from a full backup. Validation happens before any write.
 * `confirmed === true` is required because import overwrites current data.
 */
router.post("/api/backup/import", async (req) => {
  const body = readJson(req);
  let text = "";
  if (typeof body.gzipBase64 === "string") {
    // Compressed backup: decode and inflate before the usual validation.
    // Any damage is rejected here, before importBackup can write anything.
    const packed = base64ToBytes(body.gzipBase64);
    if (!packed) return jsonResponse({ ok: false, error: "压缩备份数据无法解码，已拒绝导入" }, 400);
    const unpacked = gunzipToText(packed);
    if (!unpacked.ok) return jsonResponse({ ok: false, error: unpacked.error }, 400);
    text = unpacked.text;
  } else {
    text = readBackupImportText(body);
  }
  if (!text.trim()) return jsonResponse({ ok: false, error: "需要备份文本" }, 400);
  const confirmed = body.confirmed === true;
  const result = await importBackup(text, confirmed);
  if (!result.ok) {
    return jsonResponse(
      {
        ok: false,
        error: result.error,
        needsConfirm: result.needsConfirm === true,
        validated: result.validated === true,
      },
      result.needsConfirm ? 200 : 400
    );
  }
  return jsonResponse({
    ok: true,
    imported: true,
    subscriptionCount: result.subscriptionCount,
    preImportSaved: result.preImportSaved,
    tip: "备份已导入",
  });
});

/** Export subscriptions as OPML 2.0 (flat outline list). */
router.get("/api/opml/export", async () => {
  const subs = await loadSubscriptions();
  const opml = buildOpml(subs);
  return jsonResponse({
    ok: true,
    count: subs.length,
    filename: opmlExportFilename(),
    opml,
  });
});

/**
 * Hand one episode to the MIoT speaker.
 *
 * Only songs created by this plugin are accepted so the button can never push an
 * unrelated library track to a speaker. That same persistent「播客」playlist is
 * played on the speaker, starting at the episode's own row; the saved order is
 * not changed, and an episode missing from the list is appended to the end.
 */
router.post("/api/cast/miot", async (req) => {
  const body = readJson(req);
  const songId = Number(body.songId);
  if (!Number.isFinite(songId) || songId <= 0) {
    return jsonResponse({ ok: false, reason: "cast_failed", error: "需要 songId" }, 400);
  }

  type SongRow = { id?: number; source_data?: unknown; title?: string; artist?: string };
  let song: SongRow | null = null;
  try {
    song = ((await songloft.songs.getById(songId)) as unknown as SongRow) || null;
  } catch (e) {
    return jsonResponse(
      { ok: false, reason: "cast_failed", error: String(e ?? "读取歌曲失败") },
      404
    );
  }
  if (!song) {
    return jsonResponse({ ok: false, reason: "cast_failed", error: "歌曲不存在" }, 404);
  }
  if (!isPodcastSong(song)) {
    return jsonResponse(
      { ok: false, reason: "not_podcast_song", error: "只有播客单集可以投放到音箱" },
      400
    );
  }

  const result = await executeCastToSpeaker(buildHostCastRuntime(), {
    songIds: [songId],
    kind: "one",
    deviceId: typeof body.deviceId === "string" ? body.deviceId : undefined,
    startIndex: 0,
    songId,
    playMode: "order",
  });
  if (!result.ok) {
    const soft =
      result.reason === "miot_unavailable" ||
      result.reason === "miot_no_device" ||
      result.reason === "miot_device_offline";
    return jsonResponse(
      {
        ok: false,
        reason: result.reason,
        error: result.error,
        warning: result.warning,
        playIssued: result.playIssued,
        uncertain: result.uncertain,
        playlistId: result.playlistId,
        playlistName: result.playlistName,
        deviceId: result.deviceId,
        deviceName: result.deviceName,
        online: result.online,
      },
      soft ? 424 : 502
    );
  }
  await appendLog(
    "info",
    `cast to miot ok songId=${songId} playlist=${result.playlistId} device=${result.deviceId} generation=${result.generation}`
  );
  return jsonResponse({
    ok: true,
    songId,
    title: song.title || "",
    startSongId: result.startSongId,
    startTitle: song.title || (await castStartTitle(result.startSongId)),
    relay: result.relay,
    playlistId: result.playlistId,
    playlistName: result.playlistName,
    deviceId: result.deviceId,
    deviceName: result.deviceName,
    warning: result.warning,
  });
});

/**
 * Play the persistent「播客」queue on the speaker, starting at the chosen
 * episode's own row. The saved order is never rewritten; a missing episode is
 * appended. Never creates or refills a separate cast table.
 */
router.post("/api/cast/miot-playlist", async (req) => {
  const body = readJson(req);
  try {
    const q = await listPodcastQueue(songloft.playlists);
    const queueIds = (q.songs || [])
      .map((s) => Number(s && s.id))
      .filter((id) => Number.isFinite(id) && id > 0);
    const requested = Array.isArray(body.songIds)
      ? body.songIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)
      : queueIds;
    if (!requested.length) {
      return jsonResponse({ ok: false, reason: "cast_failed", error: "「播客」列表为空" }, 400);
    }
    const songId = Number(body.songId);
    const result = await executeCastToSpeaker(buildHostCastRuntime(), {
      songIds: requested,
      kind: "list",
      deviceId: typeof body.deviceId === "string" ? body.deviceId : undefined,
      startIndex: 0,
      songId: Number.isFinite(songId) && songId > 0 ? songId : undefined,
      playMode: "order",
    });
    if (!result.ok) {
      const soft =
        result.reason === "miot_unavailable" ||
        result.reason === "miot_no_device" ||
        result.reason === "miot_device_offline";
      return jsonResponse(
        {
          ok: false,
          reason: result.reason,
          error: result.error,
          warning: result.warning,
          playIssued: result.playIssued,
          uncertain: result.uncertain,
          playlistId: result.playlistId,
          playlistName: result.playlistName,
          deviceId: result.deviceId,
          deviceName: result.deviceName,
          online: result.online,
          orderChanged: result.orderChanged,
          added: result.added,
        },
        soft ? 424 : 502
      );
    }
    await appendLog(
      "info",
      `cast playlist to miot ok playlist=${result.playlistId} count=${result.count} device=${result.deviceId} generation=${result.generation}`
    );
    const startTitle = await castStartTitle(result.startSongId);
    return jsonResponse({
      ok: true,
      playlistId: result.playlistId,
      playlistName: result.playlistName,
      count: result.count,
      orderChanged: result.orderChanged,
      added: result.added,
      startSongId: result.startSongId,
      startTitle,
      relay: result.relay,
      deviceId: result.deviceId,
      deviceName: result.deviceName,
      warning: result.warning,
    });
  } catch (e) {
    return jsonResponse({ ok: false, reason: "cast_failed", error: String(e ?? "投放失败") }, 500);
  }
});

/** Probe whether the MIoT plugin exposes any speaker device. */
router.get("/api/cast/status", async () => {
  const devices = await listMiotDevices();
  return jsonResponse({
    ok: true,
    available: devices.some((d) => d.online),
    deviceCount: devices.length,
    devices,
  });
});

/** List leftover and historical prefix-named cast tables for manual cleanup. */
router.get("/api/cast/snapshots", async () => {
  try {
    const listed = await listCastCleanupCandidates(buildHostCastRuntime());
    return jsonResponse({ ok: true, ...listed });
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "读取投放表失败") }, 500);
  }
});

/**
 * User-initiated cleanup. Requires confirmed=true and explicit playlist ids.
 * Never deletes the waitlist. Visible speaker references are skipped.
 */
router.post("/api/cast/snapshots/cleanup", async (req) => {
  const body = readJson(req);
  const playlistIds = Array.isArray(body.playlistIds)
    ? body.playlistIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)
    : [];
  if (!playlistIds.length) {
    return jsonResponse({ ok: false, error: "请选择要清理的投放表" }, 400);
  }
  try {
    const result = await cleanupConfirmedCastPlaylists(
      buildHostCastRuntime(),
      playlistIds,
      body.confirmed === true
    );
    return jsonResponse(result, result.ok ? 200 : 400);
  } catch (e) {
    return jsonResponse({ ok: false, error: String(e ?? "清理失败") }, 500);
  }
});

export async function handleHTTP(req: HTTPRequest): Promise<HTTPResponse> {
  return await router.handle(req);
}
