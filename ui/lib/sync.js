/**
 * Cross-window / cross-device list refresh.
 *
 * Progress, the queue and favorites all live in host-side plugin storage
 * (`data/jsplugins_data/<plugin>/data/*`), so every page opened against the same
 * host already reads one shared dataset. What was missing is a *refresh
 * trigger*: a page left open never re-read it, so two windows looked out of sync.
 *
 * Two cheap triggers are wired here:
 *   - returning to the page (visibility / window focus) re-reads everything;
 *   - a slow poll while visible keeps a long-open page current.
 *
 * A third, cheaper poll watches /api/status.queueMembersRev (add/remove
 * events). It does **not** treat queueSignature as a live host read — that
 * field is only the last successful list cache. Host reorder has no event and
 * is not auto-written into「播客」(SoT); users adopt it explicitly from the
 * queue menu. Persisted order is refreshed on the ~20s full reread and on
 * return-to-foreground.
 *
 * Refreshes are skipped while the user is mid-interaction (open dialog,
 * popover, focused input, row drag) so the list never shifts under them.
 */

import { api } from "./api.js";

const DEFAULT_INTERVAL_MS = 20000;
const MIN_GAP_MS = 3000;
/** Cheap status poll so elsewhere playlist membership shows up faster than 20s. */
export const QUEUE_MEMBERS_POLL_MS = 2500;

function hasOpenOverlay() {
  if (document.querySelector("#appModal[open]")) return true;
  if (document.querySelector(".more-wrap.open, .more-wrap.is-open")) return true;
  return false;
}

function isTyping() {
  const el = document.activeElement;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable === true
  );
}

function isDragging() {
  return !!document.querySelector(".q-row.dragging");
}

/**
 * Start periodic refresh.
 *
 * @param {() => Promise<void>} refresh  re-reads data and repaints views
 * @param {{intervalMs?: number}} [options]
 * @returns {() => void} stop function
 */
export function startDataSync(refresh, options = {}) {
  const intervalMs =
    typeof options.intervalMs === "number" && options.intervalMs > 0
      ? options.intervalMs
      : DEFAULT_INTERVAL_MS;

  let lastAt = 0;
  let running = false;
  let stopped = false;

  async function run(bypassGap) {
    if (stopped || running) return;
    if (document.visibilityState !== "visible") return;
    if (hasOpenOverlay() || isTyping() || isDragging()) return;

    const now = Date.now();
    if (!bypassGap && now - lastAt < MIN_GAP_MS) return;
    lastAt = now;

    running = true;
    try {
      await refresh();
    } catch (_) {
      // Keep whatever is on screen; the next tick retries.
    } finally {
      running = false;
    }
  }

  const onVisibility = () => {
    if (document.visibilityState === "visible") run(true);
  };
  const onFocus = () => run(true);

  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("focus", onFocus);
  const timer = setInterval(() => run(false), intervalMs);

  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("focus", onFocus);
    clearInterval(timer);
  };
}

export function localQueueSignature(songs) {
  return (Array.isArray(songs) ? songs : [])
    .map((s) => Number(s && (s.id != null ? s.id : s.songId)))
    .filter((n) => Number.isFinite(n) && n > 0)
    .join(",");
}

/**
 * Poll membership revision while visible. Reload only after an add/remove
 * bump — never because cached queueSignature disagrees with this page.
 *
 * @param {() => Promise<unknown>} reloadQueue
 * @param {{ intervalMs?: number, readSnapshot?: () => Promise<{ rev: number | null }> }} [options]
 * @returns {() => void}
 */
export function startQueueMembersSync(reloadQueue, options = {}) {
  const intervalMs =
    typeof options.intervalMs === "number" && options.intervalMs > 0
      ? options.intervalMs
      : QUEUE_MEMBERS_POLL_MS;
  const readSnapshot =
    typeof options.readSnapshot === "function"
      ? options.readSnapshot
      : async () => {
          const status = await api.status();
          const rev = status && status.queueMembersRev;
          return {
            rev: typeof rev === "number" && Number.isFinite(rev) ? rev : null,
          };
        };

  let lastRev = null;
  let running = false;
  let stopped = false;

  async function tick() {
    if (stopped || running) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    if (isTyping() || isDragging()) return;
    // Queue sheet itself is not an overlay: that is when the list must stay live.
    if (hasOpenOverlay()) return;

    running = true;
    try {
      const snap = await readSnapshot();
      const rev = snap && snap.rev != null ? snap.rev : null;
      const revBump = rev != null && lastRev != null && rev !== lastRev;
      lastRev = rev != null ? rev : lastRev;
      if (revBump) await reloadQueue();
    } catch (_) {
      /* next tick retries */
    } finally {
      running = false;
    }
  }

  const onVisibility = () => {
    if (document.visibilityState === "visible") tick();
  };
  document.addEventListener("visibilitychange", onVisibility);
  const timer = setInterval(() => tick(), intervalMs);
  tick();

  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", onVisibility);
    clearInterval(timer);
  };
}
