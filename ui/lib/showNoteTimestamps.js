/**
 * Turn clock-like tokens in sanitized ShowNote HTML into seek buttons.
 * Only rewrites text nodes (never inside tags / attributes).
 */

/** `H:MM:SS` / `M:SS` / `MM:SS` → seconds, or null. */
export function parseShowNoteClock(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const parts = s.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 3) {
    if (parts[1] >= 60 || parts[2] >= 60) return null;
    return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  if (parts.length === 2) {
    if (parts[1] >= 60) return null;
    // Reject bare hour-like "12:30" when first part looks like a 24h clock and
    // there is no third segment — still allow podcast chapters (often MM:SS
    // with minutes ≥ 60 encoded as H:MM via three parts only).
    return Math.round(parts[0] * 60 + parts[1]);
  }
  return null;
}

const CLOCK_RE = /\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g;

/**
 * Wrap clock tokens in `<button class="sn-time" data-sn-chapter="…">`.
 * Input must already be sanitized HTML.
 */
export function linkifyShowNoteTimestamps(html) {
  const input = String(html || "");
  if (!input) return "";
  // Process text segments only (between tags).
  return input.replace(/(^|>)([^<]+)/g, (full, prefix, text) => {
    CLOCK_RE.lastIndex = 0;
    const linked = text.replace(CLOCK_RE, (token) => {
      const sec = parseShowNoteClock(token);
      if (sec == null) return token;
      return (
        `<button type="button" class="sn-time" data-sn-chapter="${sec}">` +
        `${token}` +
        `</button>`
      );
    });
    return prefix + linked;
  });
}
