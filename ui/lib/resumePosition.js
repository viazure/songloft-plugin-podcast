/**
 * Where to seek when starting an episode that already has saved progress.
 * Keep in sync with `src/progressMath.ts` `resumeSeekSec`.
 */

import { effectiveProgress, isNearEnd } from "./format.js";

/** Ignore tiny progress so a 2s scrub does not force a resume. */
export const RESUME_MIN_SEC = 5;

/**
 * @param {{ positionSec?: number, durationSec?: number|null, completed?: boolean }|null|undefined} prog
 * @param {number|null|undefined} durationSec
 * @returns {number|null} seconds to seek, or null to start from the beginning
 */
export function resumeSeekSec(prog, durationSec) {
  const healed = effectiveProgress(prog, durationSec);
  if (!healed) return null;
  if (healed.completed) return null;
  if (isNearEnd(healed.positionSec, healed.durationSec)) return null;
  if (!(healed.positionSec >= RESUME_MIN_SEC)) return null;
  return healed.positionSec;
}
