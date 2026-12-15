/** Display preferences that only change CSS — never progress/playback data. */

export const LIST_CARD_BORDERS_CLASS = "list-card-borders";

/** Missing/legacy settings stay default-off; only an explicit true enables it. */
export function normalizeListCardBorders(raw) {
  return raw === true;
}

export function applyListCardBordersSetting(raw) {
  const on = normalizeListCardBorders(raw);
  try {
    const root = typeof document !== "undefined" ? document.documentElement : null;
    if (root && root.classList) {
      root.classList.toggle(LIST_CARD_BORDERS_CLASS, on);
    }
  } catch (_) {
    /* DOM may not be ready in a headless/test shell */
  }
  return on;
}
