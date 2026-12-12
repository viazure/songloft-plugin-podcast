/**
 * Feed refresh orchestration.
 *
 * Architecture:
 * - Full refresh and per-channel refresh are independent client gates.
 * - After accept (`{ started: true }`), wait only for the matching server scope:
 *   full → `refreshFull`; one → id leaves `refreshOneIds`.
 * - Same subscription id is coalesced; full and another channel may overlap.
 */

let fullInFlight = null;
/** @type {Map<string, Promise<any>>} */
const oneInFlight = new Map();
let remoteFull = false;
/** @type {Set<string>} */
const remoteOneIds = new Set();
const listeners = new Set();

export const REFRESH_BUSY_TOAST = "正在刷新，请稍候。";
export const REFRESH_STILL_RUNNING_TOAST = "刷新仍在进行，稍后下拉查看。";
export const REFRESH_HINT_TEXT = "正在刷新…";
export const REFRESH_MENU_BUSY_LABEL = "正在刷新…";
export const REFRESH_MENU_IDLE_LABEL = "刷新";

let lastHint = REFRESH_HINT_TEXT;

/**
 * Per-show copy for the recent-tab hint (MoonFM: you see which feed is fetching).
 * @param {{ refreshActive?: Array<{ title?: string }>, refreshCompletedCount?: number, refreshTotalCount?: number } | null | undefined} status
 */
export function formatRefreshHint(status) {
  const active = Array.isArray(status && status.refreshActive) ? status.refreshActive : [];
  const names = active
    .map((row) => String((row && row.title) || "").trim())
    .filter(Boolean);
  const done = Number(status && status.refreshCompletedCount) || 0;
  const total = Number(status && status.refreshTotalCount) || 0;
  const progress = total > 1 ? `（${Math.min(done + Math.max(names.length, 1), total)}/${total}）` : "";
  if (names.length === 1) return `正在获取「${names[0]}」更新${progress}`;
  if (names.length > 1) {
    const shown = names
      .slice(0, 2)
      .map((n) => `「${n}」`)
      .join("");
    return `正在获取${shown}更新${progress}`;
  }
  return REFRESH_HINT_TEXT;
}

export function isFullRefreshBusy() {
  return !!(fullInFlight || remoteFull);
}

export function isChannelRefreshBusy(subscriptionId) {
  const id = String(subscriptionId || "");
  if (!id) return false;
  return oneInFlight.has(id) || remoteOneIds.has(id);
}

/** Any full or channel refresh (toolbar / coarse busy). */
export function isFeedRefreshing() {
  return isFullRefreshBusy() || oneInFlight.size > 0 || remoteOneIds.size > 0;
}

/** @param {(busy: boolean) => void} fn */
export function onFeedRefreshState(fn) {
  if (typeof fn !== "function") return () => {};
  listeners.add(fn);
  try {
    fn(isFeedRefreshing());
  } catch (_) {
    /* ignore */
  }
  return () => listeners.delete(fn);
}

function emit() {
  const busy = isFeedRefreshing();
  for (const fn of listeners) {
    try {
      fn(busy);
    } catch (_) {
      /* ignore */
    }
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readStatusFlags(status) {
  if (!status) return { full: false, oneIds: [], coarse: false, hasFullField: false, hasOneField: false };
  const coarse = !!status.refreshBusy;
  const hasFullField = Object.prototype.hasOwnProperty.call(status, "refreshFull");
  const hasOneField = Object.prototype.hasOwnProperty.call(status, "refreshOneIds");
  const full = hasFullField ? !!status.refreshFull : coarse;
  const oneIds =
    hasOneField && Array.isArray(status.refreshOneIds)
      ? status.refreshOneIds.map((x) => String(x)).filter(Boolean)
      : [];
  return { full, oneIds, coarse, hasFullField, hasOneField };
}

function syncRemoteFromStatus(status) {
  const flags = readStatusFlags(status);
  let changed = false;
  if (flags.full !== remoteFull) {
    remoteFull = flags.full;
    changed = true;
  }
  const next = new Set(flags.oneIds);
  if (next.size !== remoteOneIds.size || [...next].some((id) => !remoteOneIds.has(id))) {
    remoteOneIds.clear();
    for (const id of next) remoteOneIds.add(id);
    changed = true;
  }
  const idle = !flags.full && !flags.coarse && flags.oneIds.length === 0;
  const nextHint = idle ? REFRESH_HINT_TEXT : formatRefreshHint(status);
  if (nextHint !== lastHint) {
    lastHint = nextHint;
    changed = true;
  }
  if (changed) emit();
  return flags;
}

export function isSkippedBusy(errOrResult) {
  if (errOrResult == null) return false;
  if (typeof errOrResult === "string") return /skipped_busy/i.test(errOrResult);
  if (typeof errOrResult !== "object") return /skipped_busy/i.test(String(errOrResult));
  if (errOrResult.skipped === true) return true;
  if (errOrResult.error === "skipped_busy" || errOrResult.reason === "skipped_busy") return true;
  const msg = String(errOrResult.message || errOrResult.error || errOrResult.reason || "");
  return /skipped_busy/i.test(msg);
}

/** Never surface raw reason codes like skipped_busy. */
export function humanizeRefreshFailure(errOrResult, fallback = "刷新失败") {
  if (isSkippedBusy(errOrResult)) return REFRESH_BUSY_TOAST;
  if (errOrResult == null) return fallback;
  if (typeof errOrResult === "string") {
    const s = errOrResult.replace(/^Error:\s*/i, "").trim();
    if (!s || /skipped_busy/i.test(s)) return fallback;
    return s;
  }
  const raw = String(
    errOrResult.message || errOrResult.error || errOrResult.reason || ""
  ).replace(/^Error:\s*/i, "").trim();
  if (!raw || /skipped_busy/i.test(raw)) return fallback;
  return raw;
}

export function wrapRefreshCall(promiseFactory) {
  return (async () => {
    try {
      return await promiseFactory();
    } catch (e) {
      if (isSkippedBusy(e)) return { ok: false, skipped: true, error: "skipped_busy" };
      throw e;
    }
  })();
}

/**
 * Wait until a full refresh pass is no longer running (`refreshFull`).
 * Does not wait for unrelated per-channel jobs.
 */
export async function waitUntilFullRefreshIdle(api, opts = {}) {
  const pollMs = typeof opts.pollMs === "number" && opts.pollMs > 0 ? opts.pollMs : 350;
  const timeoutMs =
    typeof opts.timeoutMs === "number" && opts.timeoutMs > 0 ? opts.timeoutMs : 180000;
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    let status = null;
    try {
      status = await api.status();
    } catch (_) {
      status = null;
    }
    const flags = syncRemoteFromStatus(status);
    if (typeof opts.onStatus === "function") {
      try {
        await opts.onStatus(status);
      } catch (_) {
        /* keep polling */
      }
    }
    if (!flags.full) return { timedOut: false };
    await delay(pollMs);
  }
  if (remoteFull) {
    remoteFull = false;
    emit();
  }
  return { timedOut: true };
}

/**
 * Wait until `subscriptionId` leaves `refreshOneIds` (and local/remote one tracking).
 */
export async function waitUntilSubscriptionRefreshIdle(api, subscriptionId, opts = {}) {
  const id = String(subscriptionId || "");
  const pollMs = typeof opts.pollMs === "number" && opts.pollMs > 0 ? opts.pollMs : 350;
  const timeoutMs =
    typeof opts.timeoutMs === "number" && opts.timeoutMs > 0 ? opts.timeoutMs : 180000;
  if (!id) return { timedOut: false };
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    let status = null;
    try {
      status = await api.status();
    } catch (_) {
      status = null;
    }
    const flags = syncRemoteFromStatus(status);
    if (flags.hasOneField) {
      if (!flags.oneIds.includes(id)) return { timedOut: false };
    } else if (!flags.coarse) {
      // Legacy hosts without refreshOneIds: fall back to coarse idle.
      return { timedOut: false };
    }
    await delay(pollMs);
  }
  if (remoteOneIds.has(id)) {
    remoteOneIds.delete(id);
    emit();
  }
  return { timedOut: true };
}

/**
 * @deprecated Prefer waitUntilFullRefreshIdle / waitUntilSubscriptionRefreshIdle.
 * Kept for callers that still mean "any refresh busy".
 */
export async function waitUntilFeedRefreshIdle(api, opts = {}) {
  const pollMs = typeof opts.pollMs === "number" && opts.pollMs > 0 ? opts.pollMs : 350;
  const timeoutMs =
    typeof opts.timeoutMs === "number" && opts.timeoutMs > 0 ? opts.timeoutMs : 180000;
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    let status = null;
    try {
      status = await api.status();
    } catch (_) {
      status = null;
    }
    syncRemoteFromStatus(status);
    if (!(status && status.refreshBusy === true)) return { timedOut: false };
    await delay(pollMs);
  }
  remoteFull = false;
  remoteOneIds.clear();
  emit();
  return { timedOut: true };
}

/** Adopt server-side coarse busy into the shared UI spinner until idle. */
export async function trackRemoteRefreshBusy(api, opts = {}) {
  remoteFull = true;
  emit();
  try {
    return await waitUntilFeedRefreshIdle(api, opts);
  } finally {
    remoteFull = false;
    remoteOneIds.clear();
    emit();
  }
}

/**
 * After accept-style refresh: wait only for the relevant scope.
 *
 * @param {any} result
 * @param {{ status: () => Promise<any> }} api
 * @param {{ pollMs?: number, timeoutMs?: number, subscriptionId?: string }} [opts]
 */
export async function awaitRefreshAccept(result, api, opts = {}) {
  if (!result || result.noop) return { timedOut: false };
  const subscriptionId = opts.subscriptionId != null ? String(opts.subscriptionId) : "";
  if (!result.ok && (result.skipped || isSkippedBusy(result))) {
    if (subscriptionId) {
      const wait = await waitUntilSubscriptionRefreshIdle(api, subscriptionId, opts);
      return { timedOut: !!wait.timedOut, skipped: true };
    }
    const wait = await waitUntilFullRefreshIdle(api, opts);
    return { timedOut: !!wait.timedOut, skipped: true };
  }
  if (result.started) {
    if (subscriptionId) {
      const wait = await waitUntilSubscriptionRefreshIdle(api, subscriptionId, opts);
      return { timedOut: !!wait.timedOut, started: true };
    }
    const wait = await waitUntilFullRefreshIdle(api, opts);
    return { timedOut: !!wait.timedOut, started: true };
  }
  return { timedOut: false };
}

/**
 * @param {{
 *   refreshAll: () => Promise<any>,
 *   afterRefresh?: (result: any) => Promise<void>|void,
 * }} deps
 */
export function runFeedRefresh(deps) {
  // Only coalesce with another full refresh — channel jobs may run in parallel.
  if (fullInFlight) return Promise.resolve({ noop: true });
  const refreshAll = deps && deps.refreshAll;
  const afterRefresh = deps && deps.afterRefresh;
  if (typeof refreshAll !== "function") {
    return Promise.reject(new Error("refreshAll required"));
  }

  let settle;
  const gate = new Promise((resolve, reject) => {
    settle = { resolve, reject };
  });
  fullInFlight = gate;
  emit();
  (async () => {
    try {
      const result = await wrapRefreshCall(refreshAll);
      if (typeof afterRefresh === "function") {
        await afterRefresh(result);
      }
      settle.resolve(result);
    } catch (e) {
      settle.reject(e);
    } finally {
      fullInFlight = null;
      emit();
    }
  })();
  return gate;
}

/**
 * Single-subscription refresh. Independent of full refresh; coalesces per id.
 * @param {{
 *   subscriptionId: string,
 *   refreshOne: () => Promise<any>,
 *   afterRefresh?: (result: any) => Promise<void>|void,
 * }} deps
 */
export function runFeedRefreshOne(deps) {
  const subscriptionId = String((deps && deps.subscriptionId) || "");
  if (!subscriptionId) {
    return Promise.reject(new Error("subscriptionId required"));
  }
  if (oneInFlight.has(subscriptionId)) return Promise.resolve({ noop: true });
  const refreshOne = deps && deps.refreshOne;
  const afterRefresh = deps && deps.afterRefresh;
  if (typeof refreshOne !== "function") {
    return Promise.reject(new Error("refreshOne required"));
  }

  let settle;
  const gate = new Promise((resolve, reject) => {
    settle = { resolve, reject };
  });
  oneInFlight.set(subscriptionId, gate);
  emit();
  (async () => {
    try {
      const result = await wrapRefreshCall(refreshOne);
      if (typeof afterRefresh === "function") {
        await afterRefresh(result);
      }
      settle.resolve(result);
    } catch (e) {
      settle.reject(e);
    } finally {
      oneInFlight.delete(subscriptionId);
      emit();
    }
  })();
  return gate;
}

function readRefreshIconSize(btn) {
  const slot = btn.querySelector && btn.querySelector("[data-size], .ico, .q-spinner");
  if (slot) {
    const raw =
      (typeof slot.getAttribute === "function" && slot.getAttribute("data-size")) ||
      (typeof slot.getAttribute === "function" && slot.getAttribute("style")) ||
      "";
    const fromData = Number(raw);
    if (Number.isFinite(fromData) && fromData > 0) return fromData;
    const m = /width:\s*(\d+)/.exec(String(raw));
    if (m) return Number(m[1]) || 16;
  }
  return 16;
}

/**
 * Busy = circular .q-spinner. Idle = restore previous icon markup.
 * Does not disable the control — extra clicks are silent no-ops in handlers.
 * @param {HTMLElement|null|undefined} btn
 */
export function applyRefreshButtonBusy(btn, busy) {
  if (!btn) return;
  if (busy) {
    btn.setAttribute("aria-busy", "true");
    if (btn.classList.contains("is-refreshing") && btn.querySelector && btn.querySelector(".q-spinner")) {
      return;
    }
    btn.classList.add("is-refreshing");
    if (btn.dataset && btn.dataset.refreshIdleHtml == null) {
      btn.dataset.refreshIdleHtml = btn.innerHTML || "";
    }
    const size = readRefreshIconSize(btn);
    const spinner =
      `<span class="q-spinner" style="width:${size}px;height:${size}px" aria-hidden="true"></span>`;
    const label = btn.querySelector && btn.querySelector("[data-refresh-label]");
    const iconSlot =
      (btn.querySelector && (btn.querySelector("[data-icon]") || btn.querySelector(".ico"))) || null;
    if (label && iconSlot) {
      iconSlot.outerHTML = spinner;
    } else if (label) {
      btn.insertAdjacentHTML("afterbegin", spinner);
    } else {
      btn.innerHTML = spinner;
    }
  } else {
    btn.removeAttribute("aria-busy");
    btn.classList.remove("is-refreshing");
    if (btn.dataset && btn.dataset.refreshIdleHtml != null) {
      btn.innerHTML = btn.dataset.refreshIdleHtml;
      delete btn.dataset.refreshIdleHtml;
    }
  }
}

/**
 * Update subscription-menu refresh rows.
 * When `busyIds` is a Set/array, only those subscription rows show busy;
 * when `busy` boolean is passed (legacy), all rows share one state.
 */
export function applyRefreshMenuBusy(root, busyOrIds) {
  const scope = root && root.querySelectorAll ? root : typeof document !== "undefined" ? document : null;
  if (!scope || !scope.querySelectorAll) return;
  const perId =
    busyOrIds && typeof busyOrIds === "object" && typeof busyOrIds !== "boolean"
      ? new Set(
          (Array.isArray(busyOrIds) ? busyOrIds : Array.from(busyOrIds || [])).map((x) => String(x))
        )
      : null;
  const allBusy = perId ? null : !!busyOrIds;
  scope.querySelectorAll('[data-more-act="refresh"]').forEach((el) => {
    const sid = el.getAttribute("data-sub-id") || el.getAttribute("data-subscription-id") || "";
    const busy = perId ? perId.has(String(sid)) : allBusy;
    const text = busy ? REFRESH_MENU_BUSY_LABEL : REFRESH_MENU_IDLE_LABEL;
    el.setAttribute("aria-busy", busy ? "true" : "false");
    el.setAttribute("title", text);
    if (busy) el.classList.add("is-refreshing");
    else el.classList.remove("is-refreshing");
    const label = el.querySelector("[data-refresh-label]") || el.querySelector("span:last-child");
    if (label) label.textContent = text;
    else if (!el.querySelector(".ico") && !el.querySelector("[data-icon]")) {
      el.textContent = text;
    }
  });
}

/**
 * Dual-state refresh hint: busy progress, or idle "上次刷新 …".
 * Hidden only when both the busy and idle texts are empty.
 */
export function applyRefreshHint(el, busy, text, idleText) {
  if (!el) return;
  if (busy) {
    el.hidden = false;
    el.textContent = text || lastHint || REFRESH_HINT_TEXT;
    return;
  }
  const idle = idleText != null ? String(idleText) : "";
  if (idle) {
    el.hidden = false;
    el.textContent = idle;
    return;
  }
  el.hidden = true;
  el.textContent = "";
}

/** Test-only. */
export function __resetFeedRefreshForTests() {
  fullInFlight = null;
  oneInFlight.clear();
  remoteFull = false;
  remoteOneIds.clear();
  lastHint = REFRESH_HINT_TEXT;
  listeners.clear();
}
