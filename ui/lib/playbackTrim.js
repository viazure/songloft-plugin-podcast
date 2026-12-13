/**
 * Pure helpers for per-subscription skip-intro / skip-outro.
 * Seek happens only on the UI side; keep this file free of host I/O.
 */

export const MAX_SKIP_SEC = 600;
/** Keep at least this many seconds playable when clamping intro against duration. */
export const MIN_PLAYABLE_SEC = 30;

/**
 * Coerce skip-intro / skip-outro into 0..MAX_SKIP_SEC integers.
 * @param {unknown} value
 * @param {number} [fallback=0]
 * @returns {number}
 */
export function trimSecondsFor(value, fallback = 0) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string" && !String(value).trim()) return fallback;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  const rounded = Math.round(n);
  if (rounded < 0) return 0;
  if (rounded > MAX_SKIP_SEC) return MAX_SKIP_SEC;
  return rounded;
}

/**
 * Decide the seek target when starting an episode.
 *
 * Progress is the SoT: if the user already has a mid-track bookmark, keep it
 * even when it sits inside the configured intro. Only seek to skipIntro when
 * there is no mid-track progress at all.
 *
 * @param {number|null|undefined} resumeSec  null = start from the beginning
 * @param {number|null|undefined} skipIntroSec
 * @param {number|null|undefined} [durationSec]
 * @returns {number|null}
 */
export function applyIntroSkip(resumeSec, skipIntroSec, durationSec) {
  const skip = trimSecondsFor(skipIntroSec, 0);
  if (!(skip > 0)) {
    return resumeSec == null || !Number.isFinite(resumeSec) ? null : Math.max(0, Number(resumeSec));
  }

  let intro = skip;
  const dur =
    typeof durationSec === "number" && Number.isFinite(durationSec) && durationSec > 0
      ? durationSec
      : null;
  if (dur != null) {
    // Leave at least MIN_PLAYABLE_SEC after the intro jump.
    const maxIntro = Math.max(0, Math.floor(dur - MIN_PLAYABLE_SEC));
    intro = Math.min(intro, maxIntro);
  }
  if (!(intro > 0)) {
    return resumeSec == null || !Number.isFinite(resumeSec) ? null : Math.max(0, Number(resumeSec));
  }

  if (resumeSec == null || !Number.isFinite(resumeSec)) return intro;
  const resume = Math.max(0, Number(resumeSec));
  // Trust saved progress — do not pull the playhead back to intro.
  return resume;
}

/**
 * Whether the current position is inside the outro window and we have not
 * already fired for this songId.
 *
 * @param {{
 *   positionSec?: number|null,
 *   durationSec?: number|null,
 *   skipOutroSec?: number|null,
 *   firedSongId?: number|null,
 *   songId?: number|null,
 * }} opts
 * @returns {boolean}
 */
export function shouldSkipOutro(opts = {}) {
  const skip = trimSecondsFor(opts.skipOutroSec, 0);
  if (!(skip > 0)) return false;
  const dur =
    typeof opts.durationSec === "number" && Number.isFinite(opts.durationSec) && opts.durationSec > 0
      ? opts.durationSec
      : null;
  if (dur == null) return false;
  const pos = Number(opts.positionSec);
  if (!Number.isFinite(pos) || pos < 0) return false;

  const songId =
    opts.songId != null && Number.isFinite(Number(opts.songId)) ? Number(opts.songId) : null;
  const fired =
    opts.firedSongId != null && Number.isFinite(Number(opts.firedSongId))
      ? Number(opts.firedSongId)
      : null;
  if (songId != null && fired != null && songId === fired) return false;

  // Mirror intro clamp: leave at least MIN_PLAYABLE_SEC before the outro window,
  // otherwise a large skipOutro on a short episode seeks to the end immediately.
  const maxOutro = Math.max(0, Math.floor(dur - MIN_PLAYABLE_SEC));
  const effective = Math.min(skip, maxOutro);
  if (!(effective > 0)) return false;
  return dur - pos <= effective;
}

/**
 * Target seconds for the outro seek. Slightly before the true end so the host
 * near-end / ended heuristic (~1.5s) can advance the queue.
 * @param {number} durationSec
 * @returns {number}
 */
export function outroSeekSec(durationSec) {
  const dur = Number(durationSec);
  if (!(dur > 0)) return 0;
  return Math.max(0, dur - 0.4);
}
