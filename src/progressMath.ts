/**
 * Pure progress helpers shared by storage, queue filters, and API shaping.
 * Keep host/storage I/O out of this file.
 */

/**
 * Absolute near-end slack only (no %-of-duration rule).
 * List/player now tick about every 0.5s, so keep this tight (~3s):
 * hosts that stop a couple seconds early still match; remaining >3s must not
 * look「已听完」. True `ended` / finish events stay even tighter (~1.5s).
 */
export const COMPLETED_NEAR_END_SEC = 3;
/** Near-end window is at most this fraction of duration (protects short trailers). */
export const COMPLETED_NEAR_END_FRAC = 0.02;
/** @deprecated Kept for re-exports; no longer used in isNearEnd. */
export const COMPLETED_NEAR_END_RATIO = 1;

export function nearEndWindowSec(durationSec: number): number {
  const dur = Number(durationSec) || 0;
  if (!(dur > 0)) return 0;
  return Math.min(COMPLETED_NEAR_END_SEC, Math.max(2, dur * COMPLETED_NEAR_END_FRAC));
}

export function isNearEnd(
  positionSec: number | null | undefined,
  durationSec: number | null | undefined
): boolean {
  const pos = Number(positionSec) || 0;
  const dur = typeof durationSec === "number" && Number.isFinite(durationSec) ? durationSec : 0;
  if (!(dur > 0) || !(pos > 0)) return false;
  return pos >= dur - nearEndWindowSec(dur);
}

/** Ignore tiny progress so a brief scrub does not force a resume. */
export const RESUME_MIN_SEC = 5;

/**
 * Seconds to seek when starting an episode that already has mid-track progress.
 * `null` = start from the beginning (none / tiny / already finished).
 */
export function resumeSeekSec(
  prog:
    | { positionSec?: number; durationSec?: number | null; completed?: boolean }
    | null
    | undefined,
  durationSec?: number | null
): number | null {
  const healed = effectiveProgress(prog, durationSec);
  if (!healed) return null;
  if (healed.completed) return null;
  if (isNearEnd(healed.positionSec, healed.durationSec)) return null;
  if (!(healed.positionSec >= RESUME_MIN_SEC)) return null;
  return healed.positionSec;
}

/**
 * Completed for badges / remove-played.
 * Sticky `completed` must not win when live position is clearly mid-track —
 * that caused「已听完」while many minutes remained (bad/short metadata).
 */
export function isEpisodeCompleted(
  positionSec: number,
  durationSec: number | null | undefined,
  completedFlag?: boolean,
  manualCompleted?: boolean,
  manualUncompleted?: boolean
): boolean {
  // Explicit cancel wins over every position / sticky-completed heuristic.
  if (manualUncompleted === true) return false;
  // Explicit user mark wins over mid-track position heuristics.
  if (manualCompleted === true) return true;
  if (isNearEnd(positionSec, durationSec)) return true;
  if (completedFlag !== true) return false;
  const pos = Number(positionSec) || 0;
  const dur = typeof durationSec === "number" && Number.isFinite(durationSec) ? durationSec : 0;
  // No trustworthy mid-track position → honour sticky flag.
  if (!(dur > 0) || !(pos > 0)) return true;
  // Position contradicts "done" → treat as not completed for UI / filters.
  return false;
}

/**
 * Pick a duration for progress UI.
 *
 * - Longer progress/host vs shorter episode: usually next-track poison →
 *   prefer episode *only when position still fits the short length*.
 * - If position already passed the short episode length, RSS/song metadata is
 *   too short — keep the longer progress/host duration.
 * - Shorter progress/host vs longer episode: actual file is often a bit shorter
 *   than iTunes/RSS duration — prefer the shorter length so UI does not show
 *   「还剩 30 秒」while the host has already ended and advanced.
 */
export function resolveDurationSec(
  progressDurationSec: number | null | undefined,
  episodeDurationSec: number | null | undefined,
  positionSec?: number | null
): number | null {
  const ep =
    typeof episodeDurationSec === "number" && episodeDurationSec > 0 ? episodeDurationSec : null;
  const prog =
    typeof progressDurationSec === "number" && progressDurationSec > 0 ? progressDurationSec : null;
  const pos = Number(positionSec) || 0;
  if (ep != null && prog != null && prog > ep * 1.25) {
    if (pos > 0 && pos > ep + nearEndWindowSec(ep)) return prog;
    return ep;
  }
  if (ep != null && prog != null && pos > ep + nearEndWindowSec(ep) && prog > ep) return prog;
  // File shorter than RSS (common): trust host/progress when close to declared
  // length, or when position already sits at that shorter tail.
  if (ep != null && prog != null && prog < ep) {
    if (prog >= ep * 0.9) return prog;
    if (pos > 0 && isNearEnd(pos, prog) && prog >= ep * 0.5) return prog;
  }
  return ep || prog || null;
}

export type ProgressLike = {
  positionSec?: number;
  durationSec?: number | null;
  completed?: boolean;
  /** User marked this episode finished without reaching the tail. */
  manualCompleted?: boolean;
  /** User explicitly canceled「已听完」; wins over near-end / sticky completed. */
  manualUncompleted?: boolean;
  lastPlayedAt?: number | null;
  updatedAt?: number;
};

/** Heal duration + recompute completed for display /「移除已听完」. */
export function effectiveProgress<T extends ProgressLike>(
  prog: T | null | undefined,
  episodeDurationSec?: number | null
): (T & { positionSec: number; durationSec: number | null; completed: boolean }) | null {
  if (!prog) return null;
  const positionSec = Number(prog.positionSec) || 0;
  const durationSec = resolveDurationSec(prog.durationSec, episodeDurationSec, positionSec);
  const completed = isEpisodeCompleted(
    positionSec,
    durationSec,
    prog.completed === true,
    prog.manualCompleted === true,
    prog.manualUncompleted === true
  );
  return {
    ...prog,
    positionSec,
    durationSec,
    completed,
  };
}
