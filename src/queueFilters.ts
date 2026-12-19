/**
 * Queue list filters — pure, host-free helpers.
 *
 * The podcast queue lives in the host playlist, while play progress lives in
 * plugin storage. This module joins the two so callers stay declarative.
 */

import { effectiveProgress } from "./progressMath";

export type QueueSongLite = {
  id: number;
  /** Episode / host song duration — used to heal poisoned progress.durationSec. */
  duration?: number | null;
  progress?: {
    completed?: boolean;
    manualCompleted?: boolean;
    manualUncompleted?: boolean;
    positionSec?: number;
    durationSec?: number | null;
  } | null;
};

export type ProgressLite = {
  lastSongId?: number | null;
  completed?: boolean;
  manualCompleted?: boolean;
  manualUncompleted?: boolean;
  positionSec?: number;
  durationSec?: number | null;
};

/**
 * Song ids considered "already played".
 *
 * A song counts as played when healed progress is completed / near-end, or any
 * progress entry points at it via `lastSongId` and is completed.
 */
export function pickPlayedSongIds(
  songs: QueueSongLite[],
  progressList: ProgressLite[] = []
): number[] {
  const completedSongIds = new Set<number>();
  for (const p of progressList) {
    if (!p || p.completed !== true || p.manualUncompleted === true) continue;
    const id = p.lastSongId;
    if (typeof id === "number" && Number.isFinite(id)) completedSongIds.add(id);
  }

  const out: number[] = [];
  const seen = new Set<number>();
  for (const s of songs || []) {
    if (!s || typeof s.id !== "number" || seen.has(s.id)) continue;
    seen.add(s.id);
    const healed = effectiveProgress(s.progress, s.duration ?? null);
    if (healed && healed.completed) out.push(s.id);
    else if (completedSongIds.has(s.id)) out.push(s.id);
  }
  return out;
}
