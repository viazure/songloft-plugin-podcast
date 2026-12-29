/**
 * ShowNote footer action descriptors and a CSS-layout model for the 3.3 ladder.
 *
 * Visible short labels are for narrow widths only; aria-label / title always
 * carry the full name. Click handlers stay in the view so close:true semantics
 * are not redefined here.
 */

import {
  QUEUE_ADD_ICON,
  QUEUE_ADD_LABEL,
  QUEUE_IN_ICON,
  QUEUE_IN_LABEL,
  queueButtonState,
} from "./queueMembership.js";

export const SHOWNNOTE_FOOT_CLASS = "modal__foot--episode-actions";
export const EPISODE_ACTION_MIN_HIT_PX = 44;
export const EPISODE_ACTION_GAP_PX = 8;
export const EPISODE_ACTION_FOOT_PAD_X_PX = 32;
/** Shownote foot 2×2 wrap; keep other mobile chrome on the 720px sheet breakpoint. */
export const EPISODE_ACTION_WRAP_MAX_WIDTH_PX = 480;
export const EPISODE_ACTION_ORDER = ["play", "queue", "cast", "favorite"];

export { QUEUE_ADD_LABEL, QUEUE_IN_LABEL };
export const QUEUE_ADD_SHORT_LABEL = "加入列表";
export const QUEUE_IN_SHORT_LABEL = "已在列表";
export const PLAY_THROUGH_HINT = "从这一集接着听，并按「播客」列表顺序播完";

/**
 * @param {{ favorited?: boolean, songId?: number | null, feedUrl?: string, guid?: string } | null | undefined} ep
 * @param {{
 *   fromWaitlist?: boolean,
 *   queueIndex?: { ids: Set<number>, keys: Set<string> } | null,
 *   currentSongId?: number | null,
 *   queueSongs?: Array<object>,
 * }} [opts]
 */
export function shownoteFootActions(ep, opts = {}) {
  const favorited = !!(ep && ep.favorited);
  const playHint = opts.fromWaitlist ? PLAY_THROUGH_HINT : "播放这一集";
  const queueState = opts.queueIndex
    ? queueButtonState(ep, opts.queueIndex, {
        currentSongId: opts.currentSongId,
        queueSongs: opts.queueSongs,
      })
    : {
        inQueue: false,
        removeBlocked: false,
        label: QUEUE_ADD_LABEL,
        iconName: QUEUE_ADD_ICON,
        ariaPressed: false,
        ariaDisabled: false,
      };
  const queueShort = queueState.inQueue ? QUEUE_IN_SHORT_LABEL : QUEUE_ADD_SHORT_LABEL;
  return [
    {
      key: "play",
      label: "播放",
      shortLabel: "播放",
      ariaLabel: playHint,
      title: playHint,
      kind: "primary",
      iconName: "play",
      close: true,
    },
    {
      key: "queue",
      label: queueState.label,
      shortLabel: queueShort,
      ariaLabel: queueState.label,
      title: queueState.label,
      kind: "tonal",
      iconName: queueState.inQueue ? QUEUE_IN_ICON : QUEUE_ADD_ICON,
      ariaPressed: queueState.ariaPressed,
      ariaDisabled: queueState.ariaDisabled,
      inQueue: queueState.inQueue,
      removeBlocked: queueState.removeBlocked,
      close: true,
    },
    {
      key: "cast",
      label: "投放到音箱",
      shortLabel: "投放",
      ariaLabel: "投放到音箱",
      title: "投放到音箱",
      kind: "ghost",
      iconName: "speaker",
      close: true,
    },
    {
      key: "favorite",
      label: favorited ? "取消收藏" : "收藏",
      shortLabel: favorited ? "取消收藏" : "收藏",
      ariaLabel: favorited ? "取消收藏" : "收藏",
      title: favorited ? "取消收藏" : "收藏",
      ariaPressed: favorited,
      kind: "ghost",
      iconName: "star",
      // Stay open so the foot can flip 收藏 ↔ 取消收藏 in place (like queue).
      close: false,
    },
  ];
}

/**
 * Model of the CSS rules (not a measured layout). Zoom is treated as shrinking
 * the layout viewport, which is how desktop page-zoom typically behaves.
 *
 * @param {number} viewportCssPx
 * @param {{ zoom?: number }} [opts]
 */
export function episodeActionsLayout(viewportCssPx, opts = {}) {
  const zoom = opts.zoom && opts.zoom > 0 ? opts.zoom : 1;
  const layoutVw = viewportCssPx / zoom;
  const modalWidth = layoutVw <= 720 ? layoutVw : Math.min(760, layoutVw - 24);
  const inner = Math.max(0, modalWidth - EPISODE_ACTION_FOOT_PAD_X_PX);
  const wrap = layoutVw <= EPISODE_ACTION_WRAP_MAX_WIDTH_PX;
  const cols = wrap ? 2 : 4;
  const gaps = (cols - 1) * EPISODE_ACTION_GAP_PX;
  const cellWidth = cols > 0 ? (inner - gaps) / cols : 0;
  return {
    layoutVw,
    modalWidth,
    inner,
    rows: wrap ? 2 : 1,
    cols,
    gap: EPISODE_ACTION_GAP_PX,
    cellMinHeight: EPISODE_ACTION_MIN_HIT_PX,
    hitAreaOk: cellWidth >= EPISODE_ACTION_MIN_HIT_PX,
  };
}
