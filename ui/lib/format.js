/** Pure formatting helpers (no DOM, no side effects). */

/** Seconds → `m:ss` / `h:mm:ss`. */
export function fmtSec(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n < 0) return "0:00";
  const total = Math.floor(n);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v) => String(v).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Epoch millis → `2026/11/9 18:20` (or `—`). */
export function fmtTime(ms) {
  if (ms == null || !Number.isFinite(Number(ms))) return "—";
  const d = new Date(Number(ms));
  if (!Number.isFinite(d.getTime())) return "—";
  const pad = (v) => String(v).padStart(2, "0");
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

/** Day / month parts for the「最近更新」date rail (Moon FM–style `13 / 12 月`). */
export function dateGroupParts(ms) {
  if (!ms || !Number.isFinite(ms) || ms < 86400000) return null;
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return null;
  return { day: d.getDate(), month: d.getMonth() + 1 };
}

/** Date bucket key + plain label used by the「最近更新」list. */
export function dateGroupKey(ms) {
  const parts = dateGroupParts(ms);
  if (!parts) return "未知日期";
  return `${parts.day} / ${parts.month} 月`;
}

/** Only absolute (or data:) cover urls are usable inside the plugin webview. */
export function absoluteCoverUrl(url) {
  const u = typeof url === "string" ? url.trim() : "";
  if (!u) return "";
  if (u.startsWith("//")) return `https:${u}`;
  if (/^https?:\/\//i.test(u) || u.startsWith("data:")) return u;
  return "";
}

/** Match server near-end SoT — absolute window only (no %-of-duration). */
export const COMPLETED_NEAR_END_SEC = 3;
export const COMPLETED_NEAR_END_FRAC = 0.02;
/** @deprecated Kept for callers; unused by isNearEnd. */
export const COMPLETED_NEAR_END_RATIO = 1;

export function nearEndWindowSec(durationSec) {
  const dur = Number(durationSec) || 0;
  if (!(dur > 0)) return 0;
  return Math.min(COMPLETED_NEAR_END_SEC, Math.max(2, dur * COMPLETED_NEAR_END_FRAC));
}

/** True when position is within the near-end window of duration. */
export function isNearEnd(positionSec, durationSec) {
  const pos = Number(positionSec) || 0;
  const dur = typeof durationSec === "number" && durationSec > 0 ? durationSec : 0;
  if (!(dur > 0) || !(pos > 0)) return false;
  return pos >= dur - nearEndWindowSec(dur);
}

/**
 * Prefer episode/RSS/song duration over poisoned longer progress duration,
 * but if position already passed the short episode length, keep the longer one
 * (RSS metadata was too short — do not mark「已听完」hours early).
 * When host/progress is slightly shorter than RSS, prefer the shorter length so
 * remaining time matches the real file (hosts advance when the file ends).
 */
export function resolveDurationSec(prog, durationSec, positionSec) {
  const fromEp = typeof durationSec === "number" && durationSec > 0 ? durationSec : null;
  const fromProg =
    prog && typeof prog.durationSec === "number" && prog.durationSec > 0 ? prog.durationSec : null;
  const pos =
    typeof positionSec === "number"
      ? positionSec
      : prog && typeof prog.positionSec === "number"
        ? prog.positionSec
        : 0;
  if (fromEp != null && fromProg != null && fromProg > fromEp * 1.25) {
    if (pos > 0 && pos > fromEp + nearEndWindowSec(fromEp)) return fromProg;
    return fromEp;
  }
  if (fromEp != null && fromProg != null && pos > fromEp + nearEndWindowSec(fromEp) && fromProg > fromEp) {
    return fromProg;
  }
  if (fromEp != null && fromProg != null && fromProg < fromEp) {
    if (fromProg >= fromEp * 0.9) return fromProg;
    if (pos > 0 && isNearEnd(pos, fromProg) && fromProg >= fromEp * 0.5) return fromProg;
  }
  return fromEp || fromProg || null;
}

/** Heal duration + recompute completed for badges /「移除已听完」. */
export function effectiveProgress(prog, durationSec) {
  if (!prog) return null;
  const positionSec = typeof prog.positionSec === "number" ? prog.positionSec : 0;
  const dur = resolveDurationSec(prog, durationSec, positionSec);
  // Explicit user「已听完」mark wins even when position is still mid-track.
  // A stored completed flag is sticky until the writers clear it at the intro.
  const completed =
    prog.manualUncompleted === true
      ? false
      : prog.manualCompleted === true
        ? true
        : isNearEnd(positionSec, dur)
          ? true
          : prog.completed === true;
  return { ...prog, positionSec, durationSec: dur, completed };
}

/** 0..1 progress ratio for a progress payload. */
export function progressRatio(prog, durationSec) {
  if (!prog) return 0;
  const healed = effectiveProgress(prog, durationSec);
  if (!healed) return 0;
  if (healed.completed) return 1;
  const dur = healed.durationSec;
  const pos = healed.positionSec;
  if (!dur || dur <= 0 || pos <= 0) return 0;
  return Math.max(0, Math.min(1, pos / dur));
}

/** Stable colour for placeholder cover letters. */
export function colorFromString(input) {
  const s = String(input || "");
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) % 360;
  return `hsl(${hash} 52% 45%)`;
}

/** Case-insensitive substring match used by the search boxes. */
export function matchesQuery(haystack, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  return String(haystack || "").toLowerCase().includes(q);
}
