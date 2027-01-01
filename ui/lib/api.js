/** Backend API client (thin wrapper over the injected SongloftPlugin bridge). */

import { buildCastMiotPlaylistBody } from "./castPlan.js";

const bridge = () => (typeof window !== "undefined" ? window.SongloftPlugin : null);

function requireBridge() {
  const b = bridge();
  if (!b) throw new Error("SongloftPlugin 未注入（请在 Songloft 客户端内打开）");
  return b;
}


/**
 * Host login expired / no permission.
 *
 * The host bridge (`common.js`) rejects non-2xx responses with an Error whose
 * message is the body `error`/`message` or the status text. An expired login is
 * answered by the host auth middleware with 401 and「无效的 token」or
 *「缺少认证信息」, so the plugin only sees that text. Other hosts may hand back
 * a failure object instead, so both shapes are recognised here and turned into
 * one clear error whose String() is the message itself (callers toast String(e)).
 */
export const AUTH_EXPIRED_MESSAGE = "登录已失效或没有权限，请重新登录后再试";

const AUTH_TEXT =
  /无效的 token|缺少认证信息|需要 Bearer Token|未授权|unauthorized|invalid token|token (?:is )?expired|expired token|请通过账号登录|登录已失效|HTTP\s*401\b|\bstatus(?: code)?\s*401\b/i;

function authStatusOf(value) {
  if (!value || typeof value !== "object") return null;
  for (const key of ["status", "statusCode", "httpStatus"]) {
    const n = Number(value[key]);
    if (n === 401) return n;
  }
  if (value.response && typeof value.response === "object") {
    const n = Number(value.response.status);
    if (n === 401) return n;
  }
  return null;
}

function authTextOf(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value !== "object") return String(value);
  const parts = [];
  if (value instanceof Error) parts.push(value.message || "");
  for (const key of ["error", "message", "reason", "detail", "statusText"]) {
    if (typeof value[key] === "string") parts.push(value[key]);
  }
  if (value.body && typeof value.body === "object") parts.push(authTextOf(value.body));
  return parts.join(" ");
}

/** True when a thrown error or a returned failure object means the login is gone. */
export function isAuthFailure(value) {
  if (value && typeof value === "object" && value.authExpired === true) return true;
  if (value && typeof value === "object" && value.ok === true) return false;
  if (authStatusOf(value) === 401) return true;
  const text = authTextOf(value);
  // Feed/CDN 403s (「源站拒绝访问」) are not a login problem.
  if (/源站/.test(text)) return false;
  return AUTH_TEXT.test(text);
}

export function authExpiredError(cause) {
  const err = new Error(AUTH_EXPIRED_MESSAGE);
  err.name = "AuthExpiredError";
  err.authExpired = true;
  err.cause = cause;
  err.toString = () => AUTH_EXPIRED_MESSAGE;
  return err;
}

/**
 * Message for a failed write. Auth failures already carry the login hint;
 * anything else keeps the host/plugin text, prefixed so it is clear the
 * operation did not happen.
 */
export function mutationFailureMessage(e, fallback) {
  if (isAuthFailure(e)) return AUTH_EXPIRED_MESSAGE;
  const text = e && typeof e === "object" && typeof e.message === "string" ? e.message : String(e ?? "");
  const clean = text.replace(/^Error:\s*/, "").trim();
  if (!clean) return `${fallback}，没有成功`;
  return `${fallback}：${clean}`;
}

/** A resolved write result that explicitly reports failure. */
export function isFailedResult(result) {
  return !!result && typeof result === "object" && result.ok === false;
}

async function guardAuth(promise) {
  let result;
  try {
    result = await promise;
  } catch (e) {
    if (isAuthFailure(e)) throw authExpiredError(e);
    throw e;
  }
  if (isAuthFailure(result)) throw authExpiredError(result);
  return result;
}

async function get(path) {
  return guardAuth(requireBridge().apiGet(path));
}

async function post(path, body) {
  return guardAuth(requireBridge().apiPost(path, body));
}

async function put(path, body) {
  const b = requireBridge();
  if (typeof b.apiPut === "function") return guardAuth(b.apiPut(path, body));
  if (typeof b.apiRequest === "function") return guardAuth(b.apiRequest("PUT", path, body));
  throw new Error("apiPut 不可用");
}

async function del(path, body) {
  const b = requireBridge();
  if (typeof b.apiDelete === "function") {
    return guardAuth(body != null ? b.apiDelete(path, body) : b.apiDelete(path));
  }
  if (typeof b.apiRequest === "function") return guardAuth(b.apiRequest("DELETE", path, body));
  throw new Error("apiDelete 不可用");
}

const enc = encodeURIComponent;

export const api = {
  status: () => get("/api/status"),
  home: () => get("/api/home"),

  settings: () => get("/api/settings"),
  saveSettings: (body) => post("/api/settings", body),

  listSubscriptions: () => get("/api/subscriptions"),
  searchPodcasts: (term) => get(`/api/subscriptions/search?q=${enc(term)}`),
  previewChannel: (url) => get(`/api/subscriptions/preview?url=${enc(url)}`),
  /** One subscription row (no episodes): cheap enough to use for skip settings. */
  getSubscription: (id) => get(`/api/subscriptions/${enc(id)}`),
  addSubscription: (url) => post("/api/subscriptions", { url }),
  getEpisodes: async (id, opts = {}) => {
    const singlePage = !!(opts && opts.limit != null && opts.follow !== true);
    const episodes = [];
    let offset = opts && opts.offset != null ? Number(opts.offset) : 0;
    let last = null;
    let guard = 0;
    while (guard++ < 1000) {
      const q = new URLSearchParams();
      if (offset) q.set("offset", String(offset));
      if (opts && opts.limit != null) q.set("limit", String(opts.limit));
      if (opts && (opts.order === "asc" || opts.order === "desc")) q.set("order", opts.order);
      const qs = q.toString();
      const r = await get(`/api/subscriptions/${enc(id)}/episodes${qs ? `?${qs}` : ""}`);
      last = r;
      if (!r || !r.ok) return r;
      const batch = Array.isArray(r.episodes) ? r.episodes : [];
      episodes.push(...batch);
      if (singlePage || !r.hasMore) {
        return {
          ...r,
          episodes: singlePage ? batch : episodes,
          total: r.total != null ? r.total : episodes.length,
          offset: singlePage ? r.offset : 0,
          hasMore: singlePage ? !!r.hasMore : false,
          nextOffset: r.nextOffset,
        };
      }
      const next = Number(r.nextOffset);
      if (!Number.isFinite(next) || next <= offset || !batch.length) break;
      offset = next;
    }
    return last
      ? { ...last, episodes, hasMore: false, offset: 0, total: last.total != null ? last.total : episodes.length }
      : last;
  },
  refreshOne: (id) => post(`/api/subscriptions/${enc(id)}/refresh`, {}),
  refreshAll: () => post("/api/refresh", {}),
  deleteSubscription: (id) => del(`/api/subscriptions/${enc(id)}`),
  batchDeleteSubscriptions: (ids) =>
    post("/api/subscriptions/batch-delete", { ids }),
  moveSubscriptionsToGroup: (ids, group) =>
    post("/api/subscriptions/group-move", { ids, group }),
  reorderSubscriptions: (ids) => post("/api/subscriptions/reorder", { ids }),
  /** Channel-level star (separate from episode favourites). */
  starSubscription: (id, starred) =>
    post(`/api/subscriptions/${enc(id)}/star`, { starred }),
  batchStarSubscriptions: (ids, starred) =>
    post("/api/subscriptions/batch-star", { ids, starred }),
  updateSubscriptionUrl: (id, url) => put(`/api/subscriptions/${enc(id)}`, { url }),
  /** Persist skip-intro / skip-outro without refetching the feed. */
  updateSubscriptionSkip: (id, body) => put(`/api/subscriptions/${enc(id)}`, body),
  /** Persist / clear subscription group without refetching the feed. */
  updateSubscriptionGroup: (id, group) => put(`/api/subscriptions/${enc(id)}`, { group }),
  /** Pause or resume automatic / refresh-all updates for one channel. */
  setAutoRefreshPaused: (id, paused) =>
    post(`/api/subscriptions/${enc(id)}/auto-refresh`, { paused }),
  /** Batch pause / resume auto-refresh for selected channels. */
  batchAutoRefreshPaused: (ids, paused) =>
    post("/api/subscriptions/batch-auto-refresh", { ids, paused }),
  /** Set or clear a user-defined display alias without mutating url/id/guid/title. */
  updateSubscriptionCustomTitle: (id, customTitle) =>
    put(`/api/subscriptions/${enc(id)}`, { customTitle }),

  prepare: (body) => post("/api/episodes/prepare", body),

  queue: () => get("/api/queue"),
  queueAdd: (body) => post("/api/queue/add", body),
  /** Optional `{ order, offset, limit }` picks one batch range; omitted keeps the whole show. */
  queueAddShow: (subscriptionId, opts) => {
    const body = { subscriptionId };
    if (opts && typeof opts === "object") {
      if (opts.order === "asc" || opts.order === "desc") body.order = opts.order;
      if (opts.offset != null) body.offset = opts.offset;
      if (opts.limit != null) body.limit = opts.limit;
    }
    return post("/api/queue/add-show", body);
  },
  queueRemove: (songIds) => post("/api/queue/remove", { songIds }),
  queueRemovePlayed: (body = {}) => post("/api/queue/remove-played", body),
  queueMove: (songId, direction) => post("/api/queue/move", { songId, direction }),
  queueReorder: (songIds) => post("/api/queue/reorder", { songIds }),
  queueClear: () => post("/api/queue/clear", {}),
  queueAddIds: (songIds) => post("/api/queue/add-ids", { songIds }),

  favorites: () => get("/api/favorites"),
  exportFavorites: () => get("/api/favorites/export"),
  toggleFavorite: (body) => post("/api/favorites/toggle", body),

  history: () => get("/api/history"),
  recordHistory: (body) => post("/api/history", body),
  removeHistory: (feedUrl, guid) => post("/api/history/remove", { feedUrl, guid }),
  batchDeleteHistory: (items, pruneMappings = true) =>
    post("/api/history/batch-delete", { items, pruneMappings }),
  clearHistory: () => post("/api/history/clear", {}),
  exportListeningLog: (format = "json") =>
    get(`/api/listening-log/export?format=${format === "csv" ? "csv" : "json"}`),
  listeningStats: () => get("/api/listening-stats"),

  saveProgress: (body) => post("/api/progress", body),
  markEpisodeCompleted: (body) => post("/api/progress/mark-completed", body),
  getProgressOne: (feedUrl, guid) =>
    get(`/api/progress/one?feedUrl=${enc(feedUrl)}&guid=${enc(guid)}`),
  getEpisodeComments: ({ feedUrl, guid, link } = {}) => {
    const parts = [];
    if (feedUrl) parts.push(`feedUrl=${enc(feedUrl)}`);
    if (guid) parts.push(`guid=${enc(guid)}`);
    if (link) parts.push(`link=${enc(link)}`);
    return get(`/api/episodes/comments?${parts.join("&")}`);
  },
  /** Drop one-shot prev-promote flag after UI Host.play(previous). */
  ackUiPrevPromote: (songId) => post("/api/ui-prev-promote/ack", { songId }),
  /** UI → plugin storage log (prev-promote / cancel_next diagnostics). */
  clientLog: (message) => post("/api/client-log", { message: String(message || "") }),
  rememberSongMapping: (songId, feedUrl, guid) =>
    post("/api/song-mapping", { songId, feedUrl, guid }),

  log: () => get("/api/log"),

  opmlPreview: (text) => post("/api/opml/preview", { opml: text }),
  opmlImport: (text) => post("/api/opml/import", { opml: text }),
  opmlExport: () => get("/api/opml/export"),
  backupExport: () => get("/api/backup/export"),
  backupImport: (text, confirmed) =>
    post("/api/backup/import", { text, confirmed: confirmed === true }),
  /** Compressed backup: standard base64 of the gzip file bytes. */
  backupImportGzip: (gzipBase64, confirmed) =>
    post("/api/backup/import", { gzipBase64, confirmed: confirmed === true }),

  castMiot: (songId, deviceId) =>
    post("/api/cast/miot", deviceId ? { songId, deviceId } : { songId }),
  /** @param {{ deviceId?: string, songIds?: number[], startIndex?: number, songId?: number }} [opts] */
  castMiotPlaylist: (opts = {}) => post("/api/cast/miot-playlist", buildCastMiotPlaylistBody(opts)),
  castStatus: () => get("/api/cast/status"),
};
