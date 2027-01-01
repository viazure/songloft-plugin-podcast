/**
 * Modal + confirm + popover primitives.
 *
 * Every dialog in the plugin goes through here so the visuals, button classes
 * and keyboard behaviour stay identical (native `confirm()` / `alert()` are
 * never used).
 */

import { escapeHtml } from "./dom.js";
import { icon } from "./icons.js";
import { setToastMount } from "./toast.js";

let modalRoot = null;
let modalResolve = null;
let modalOnClose = null;

function ensureModalRoot() {
  if (modalRoot && modalRoot.isConnected) return modalRoot;
  const dialog = document.createElement("dialog");
  dialog.id = "appModal";
  dialog.className = "modal";
  dialog.innerHTML =
    '<div class="modal__panel">' +
    '<div class="modal__head"><div class="modal__title" id="appModalTitle"></div>' +
    '<button type="button" class="icon-btn" id="appModalClose" aria-label="关闭"></button></div>' +
    '<div class="modal__body" id="appModalBody"></div>' +
    '<div class="modal__foot" id="appModalFoot"></div>' +
    "</div>";
  document.body.appendChild(dialog);
  dialog.querySelector("#appModalClose").innerHTML = icon("x", 16);
  dialog.querySelector("#appModalClose").addEventListener("click", () => closeModal());
  dialog.addEventListener("cancel", (ev) => {
    ev.preventDefault();
    closeModal();
  });
  dialog.addEventListener("click", (ev) => {
    if (ev.target === dialog) closeModal();
  });
  modalRoot = dialog;
  return dialog;
}

/**
 * Episode detail (ShowNote) borrows the shared head: it hides `.modal__head`
 * and moves the shared × into its own `.sn-head`. Every close and every new
 * open puts the shared dialog back to its normal head first, so channel and
 * other dialogs never inherit the episode layout.
 */
function restoreSharedHead(dialog) {
  if (!dialog) return;
  const head = dialog.querySelector(".modal__head");
  const closeBtn = dialog.querySelector("#appModalClose");
  if (head && closeBtn && closeBtn.parentElement !== head) head.appendChild(closeBtn);
  if (head && head.classList) head.classList.remove("modal__head--hidden");
  if (dialog.classList) dialog.classList.remove("modal--content-head");
  if (dialog.classList) dialog.classList.remove("modal--channel-close");
  if (dialog.classList) dialog.classList.remove("modal--channel-nav");
  if (typeof dialog.removeAttribute === "function") dialog.removeAttribute("aria-labelledby");
}

function applyChannelHeroClose(dialog, opts) {
  if (!opts || !opts.closeInHero) return;
  const head = dialog.querySelector(".modal__head");
  const closeBtn = dialog.querySelector("#appModalClose");
  const bodyEl = dialog.querySelector("#appModalBody");
  const target = bodyEl && bodyEl.querySelector ? bodyEl.querySelector(".channel-dialog__hero") : null;
  if (!head || !closeBtn || !target) return;
  head.classList.add("modal__head--hidden");
  dialog.classList.add("modal--channel-close");
  target.appendChild(closeBtn);
}

function applyContentHead(dialog, opts) {
  if (!opts || !opts.contentHead) return;
  const head = dialog.querySelector(".modal__head");
  const closeBtn = dialog.querySelector("#appModalClose");
  const bodyEl = dialog.querySelector("#appModalBody");
  const target = bodyEl && bodyEl.querySelector ? bodyEl.querySelector(".sn-head") : null;
  if (!head || !closeBtn || !target) return;
  head.classList.add("modal__head--hidden");
  dialog.classList.add("modal--content-head");
  target.appendChild(closeBtn);
  const labelId = opts.labelledBy || (target.querySelector(".sn-title") || {}).id;
  if (labelId) dialog.setAttribute("aria-labelledby", labelId);
}

export function closeModal(result) {
  const dialog = modalRoot;
  if (!dialog) return;
  // Leave top layer first conceptually: park toast back on body before/while closing.
  setToastMount(null);
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  else dialog.removeAttribute("open");
  dialog.classList.remove("modal--wide", "modal--sheet", "modal--compact");
  const foot = dialog.querySelector("#appModalFoot");
  if (foot) {
    foot.className = "modal__foot";
    foot.style.display = "";
  }
  const head = dialog.querySelector(".modal__head");
  if (head) head.classList.remove("modal__head--nav");
  restoreSharedHead(dialog);
  const done = modalResolve;
  const onClose = modalOnClose;
  modalResolve = null;
  modalOnClose = null;
  if (typeof onClose === "function") onClose(result);
  if (done) done(result);
}

/**
 * Open a modal.
 *
 * @param {object} opts
 * @param {string} [opts.title]
 * @param {string|Node} [opts.body]   HTML string or DOM node
 * @param {Array<{label:string, shortLabel?:string, ariaLabel?:string, title?:string, ariaPressed?:boolean, kind?:string, iconName?:string, value?:any, onClick?:Function, close?:boolean}>} [opts.actions]
 * @param {"default"|"wide"|"sheet"|"compact"} [opts.size]
 * @param {boolean} [opts.dismissible]
 * @param {string} [opts.footClass]  extra class on #appModalFoot (e.g. episode actions)
 * @param {string} [opts.closeIcon]  icon name for the head dismiss control (default "x")
 * @param {string} [opts.closeLabel] aria/title for the head dismiss control
 * @param {boolean} [opts.closeLeading] place dismiss before the title as back nav
 *   (left). Default dismiss (×) stays top-right for standard dialog close.
 * @param {Function} [opts.onClose] called from closeModal after the dialog hides
 * @param {boolean} [opts.contentHead] hide the shared head and move × into the
 *   body's `.sn-head` (episode detail only). Reset on close / next open.
 * @param {string} [opts.labelledBy] id used for the dialog's aria-labelledby
 *   when contentHead is set (defaults to the `.sn-title` id).
 * @returns {Promise<any>} resolves with the clicked action value (or undefined)
 */
export function openModal(opts = {}) {
  const dialog = ensureModalRoot();
  const wasOpen =
    dialog.open === true ||
    (typeof dialog.hasAttribute === "function" && dialog.hasAttribute("open"));
  if (wasOpen) {
    // Replacing a live dialog skips closeModal, so the previous caller's
    // onClose would never run and any external "is open" flag would stay stuck.
    // Settle the old state first; a throwing old cleanup must not block this one.
    const previousOnClose = modalOnClose;
    const previousResolve = modalResolve;
    modalOnClose = null;
    modalResolve = null;
    if (typeof previousOnClose === "function") {
      try {
        previousOnClose(undefined);
      } catch (_) {
        /* ignore: the replacement dialog still needs to open */
      }
    }
    if (typeof previousResolve === "function") {
      try {
        previousResolve(undefined);
      } catch (_) {
        /* ignore a bad old resolver */
      }
    }
  }
  // A replacement (or a reopen) starts from the normal shared head.
  restoreSharedHead(dialog);
  const headEl = dialog.querySelector(".modal__head");
  const titleEl = dialog.querySelector("#appModalTitle");
  const closeBtn = dialog.querySelector("#appModalClose");
  const bodyEl = dialog.querySelector("#appModalBody");
  const footEl = dialog.querySelector("#appModalFoot");

  dialog.classList.toggle("modal--wide", opts.size === "wide");
  dialog.classList.toggle("modal--sheet", opts.size === "sheet");
  dialog.classList.toggle("modal--compact", opts.size === "compact");

  modalOnClose = typeof opts.onClose === "function" ? opts.onClose : null;

  const closeLabel = opts.closeLabel || "关闭";
  const closeIcon = opts.closeIcon || "x";
  closeBtn.innerHTML = icon(closeIcon, 16);
  closeBtn.setAttribute("aria-label", closeLabel);
  closeBtn.title = closeLabel;
  if (opts.closeLeading) {
    headEl.classList.add("modal__head--nav");
    if (closeBtn.nextElementSibling !== titleEl) headEl.insertBefore(closeBtn, titleEl);
  } else {
    headEl.classList.remove("modal__head--nav");
    if (titleEl.nextElementSibling !== closeBtn) headEl.appendChild(closeBtn);
  }

  titleEl.innerHTML = opts.title ? escapeHtml(opts.title) : "";
  titleEl.style.display = opts.title ? "" : "none";

  bodyEl.innerHTML = "";
  if (opts.body instanceof Node) bodyEl.appendChild(opts.body);
  else if (typeof opts.body === "string") bodyEl.innerHTML = opts.body;

  footEl.className = "modal__foot" + (opts.footClass ? ` ${opts.footClass}` : "");
  footEl.innerHTML = "";
  const actions = Array.isArray(opts.actions)
    ? opts.actions
    : [{ label: "关闭", value: undefined, close: true }];
  footEl.style.display = actions.length ? "" : "none";
  for (const action of actions) {
    const btn = document.createElement("button");
    btn.type = "button";
    const kind = action.kind || "ghost";
    btn.className =
      kind === "primary"
        ? "btn btn--primary"
        : kind === "danger"
          ? "btn btn--danger"
          : kind === "tonal"
            ? "btn btn--tonal"
            : "btn btn--ghost";
    const fullName = action.ariaLabel || action.label;
    btn.setAttribute("aria-label", fullName);
    btn.title = action.title || fullName;
    if (action.ariaPressed != null) {
      btn.setAttribute("aria-pressed", action.ariaPressed ? "true" : "false");
    }
    if (action.ariaDisabled != null) {
      btn.setAttribute("aria-disabled", action.ariaDisabled ? "true" : "false");
    }
    if (action.dataset && typeof action.dataset === "object") {
      for (const [k, v] of Object.entries(action.dataset)) {
        if (v == null || v === "") continue;
        btn.setAttribute(`data-${k}`, String(v));
      }
    }
    if (typeof action.attrs === "string" && action.attrs.trim()) {
      // Trusted internal attrs (queue markers); not user HTML.
      const tmp = document.createElement("div");
      tmp.innerHTML = `<button ${action.attrs}></button>`;
      const probe = tmp.firstElementChild;
      if (probe) {
        for (const attr of probe.attributes) {
          if (attr.name === "type") continue;
          btn.setAttribute(attr.name, attr.value);
        }
      }
    }
    if (action.inQueue) btn.classList.add("is-in-queue");
    const iconHtml = action.iconName ? icon(action.iconName, 14) : "";
    if (action.shortLabel) {
      btn.innerHTML =
        iconHtml +
        `<span class="btn-label-full">${escapeHtml(action.label)}</span>` +
        `<span class="btn-label-short">${escapeHtml(action.shortLabel)}</span>`;
    } else {
      btn.innerHTML = iconHtml + `<span>${escapeHtml(action.label)}</span>`;
    }
    btn.addEventListener("click", async () => {
      if (action.onClick) {
        const keepOpen = await action.onClick(btn);
        if (keepOpen === true) return;
      }
      // Live attribute wins over the snapshot taken when the foot was built.
      if (btn.getAttribute("aria-disabled") === "true") return;
      const shouldClose = action.close !== false;
      if (shouldClose) closeModal(action.value);
    });
    footEl.appendChild(btn);
  }

  if (opts.dismissible === false) {
    dialog.querySelector("#appModalClose").style.display = "none";
    dialog.dataset.persistent = "1";
  } else {
    dialog.querySelector("#appModalClose").style.display = "";
    delete dialog.dataset.persistent;
  }

  applyContentHead(dialog, opts);
  applyChannelHeroClose(dialog, opts);

  const promise = new Promise((resolve) => {
    modalResolve = resolve;
  });

  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "open");
  // Native dialog top layer hides body-level toast; mount into #appModal instead.
  setToastMount(dialog);

  return promise;
}

/**
 * Yes/No confirmation dialog.
 * @returns {Promise<boolean>}
 */
export async function uiConfirm(opts = {}) {
  const result = await openModal({
    title: opts.title || "请确认",
    body: `<p>${escapeHtml(opts.message || "")}</p>`,
    size: opts.size,
    actions: [
      {
        label: opts.cancelText || "取消",
        kind: "ghost",
        value: false,
        close: true,
      },
      {
        label: opts.okText || "确定",
        kind: opts.danger ? "danger" : "primary",
        value: true,
        close: true,
      },
    ],
    dismissible: true,
  });
  return result === true;
}

/* ------------------------------------------------------------------ */
/* Popover menus (the small「更多」dropdowns)                          */
/* ------------------------------------------------------------------ */

let openPopover = null;

/** Drop the inline fixed coordinates written by positionPopover. */
function clearMenuPosition(wrap) {
  const menu = wrap && typeof wrap.querySelector === "function" ? wrap.querySelector(".more-menu") : null;
  if (!menu || !menu.style) return;
  menu.style.top = "";
  menu.style.left = "";
  menu.style.right = "";
  menu.style.bottom = "";
  menu.style.maxHeight = "";
  menu.style.overflowY = "";
}

/** Close any open popover. */
export function closePopovers(except) {
  document.querySelectorAll(".more-wrap.open, .more-wrap.is-open").forEach((wrap) => {
    if (except && wrap === except) return;
    wrap.classList.remove("open");
    wrap.classList.remove("is-open");
    clearMenuPosition(wrap);
  });
  openPopover = null;
}

/** Toggle a `.more-wrap` popover, flipping it to stay inside the viewport. */
export function togglePopover(wrap) {
  if (!wrap) return;
  const wasOpen = wrap.classList.contains("open");
  closePopovers(wrap);
  if (wasOpen) {
    wrap.classList.remove("open");
    clearMenuPosition(wrap);
    openPopover = null;
    return;
  }
  wrap.classList.add("open");
  openPopover = wrap;
  positionPopover(wrap);
}

function isClippingOverflow(value) {
  return value === "auto" || value === "hidden" || value === "scroll" || value === "overlay" || value === "clip";
}

/** Nearest ancestor whose overflow clips descendants, typically `.scroll-body`. */
function nearestClippingAncestor(el) {
  let node = el && el.parentElement;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = typeof window.getComputedStyle === "function" ? window.getComputedStyle(node) : null;
    if (
      style &&
      (isClippingOverflow(style.overflow) ||
        isClippingOverflow(style.overflowX) ||
        isClippingOverflow(style.overflowY))
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

/** Intersection of the viewport and the nearest clipping ancestor, if any. */
function clipBounds(wrap) {
  const view = { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
  const clip = nearestClippingAncestor(wrap);
  if (!clip || typeof clip.getBoundingClientRect !== "function") return view;
  const r = clip.getBoundingClientRect();
  return {
    left: Math.max(view.left, r.left),
    right: Math.min(view.right, r.right),
    top: Math.max(view.top, r.top),
    bottom: Math.min(view.bottom, r.bottom),
  };
}

/**
 * Keep the menu inside the intersection of the viewport and the nearest
 * clipping ancestor (typically `.scroll-body` / a section scroller).
 *
 * The episode rows are short cards, so a menu opening downward at the bottom of
 * the list used to be clipped by the scroll container (reported as "操作区显示
 * 不完整"). Flip it up when the space below the trigger, measured against that
 * intersection, is smaller than the menu (leaving a 12px gutter) and the space
 * above is at least as large as the space below. In a one-row / short clipping
 * container neither side may fit the full menu height, so we still prefer the
 * side with more room (upward on ties) instead of always opening downward.
 *
 * Horizontally the menu is right-aligned with the 「…」 trigger. If opening
 * to the left would cross the viewport or a clipping ancestor's left edge,
 * flip it to --start. When both sides overflow, pick the side with more room.
 */
/**
 * Nearest ancestor that becomes the containing block for `position: fixed`
 * descendants (transform / perspective / filter / backdrop-filter / contain /
 * will-change). The mobile bottom-sheet `.queue-sheet` uses a transform, so a
 * fixed menu inside it is laid out from the sheet's padding box, not the
 * viewport.
 */
function createsFixedContainingBlock(style) {
  if (!style) return false;
  const set = (v) => v != null && v !== "" && v !== "none";
  if (set(style.transform) || set(style.perspective) || set(style.filter)) return true;
  if (set(style.backdropFilter) || set(style.webkitBackdropFilter)) return true;
  if (set(style.translate) || set(style.rotate) || set(style.scale)) return true;
  if (/\b(paint|layout|strict|content)\b/.test(String(style.contain || ""))) return true;
  if (/\b(transform|perspective|filter|backdrop-filter)\b/.test(String(style.willChange || ""))) return true;
  return false;
}

function fixedContainingOrigin(el) {
  let node = el && el.parentElement;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = typeof window.getComputedStyle === "function" ? window.getComputedStyle(node) : null;
    if (createsFixedContainingBlock(style) && typeof node.getBoundingClientRect === "function") {
      const r = node.getBoundingClientRect();
      // Fixed containing block = padding edge.
      return { left: r.left + (Number(node.clientLeft) || 0), top: r.top + (Number(node.clientTop) || 0) };
    }
    node = node.parentElement;
  }
  return { left: 0, top: 0 };
}

function positionPopover(wrap) {
  const menu = wrap.querySelector(".more-menu");
  if (!menu) return;
  menu.classList.remove("more-menu--up");
  menu.classList.remove("more-menu--start");
  const rect = wrap.getBoundingClientRect();
  const menuHeight = menu.offsetHeight || 160;
  const clip = clipBounds(wrap);
  const spaceBelow = clip.bottom - rect.bottom;
  const spaceAbove = rect.top - clip.top;
  const need = menuHeight + 12;
  if (spaceBelow < need && spaceAbove >= spaceBelow) {
    menu.classList.add("more-menu--up");
  }
  const menuWidth = menu.offsetWidth || 148;
  const overflowsLeft = rect.right - menuWidth < clip.left + 12;
  const overflowsRight = rect.left + menuWidth > clip.right - 12;
  if (overflowsLeft && overflowsRight) {
    const spaceLeft = rect.right - clip.left;
    const spaceRight = clip.right - rect.left;
    if (spaceRight > spaceLeft) menu.classList.add("more-menu--start");
  } else if (overflowsLeft) {
    menu.classList.add("more-menu--start");
  }

  // Fixed coordinates: viewport position of the trigger, minus the origin of
  // the nearest fixed containing block (0,0 when the viewport is the block).
  // The fixed menu is not clipped by .scroll-body, but it is clipped by the
  // viewport. On the mobile「播客」sheet the sheet bottom sits on the viewport
  // bottom, so a downward menu can lose its last item even when the list-based
  // check above decided there was more room below than above. If the chosen
  // side crosses the viewport and the other side fits, use the other side.
  const viewTop = 0;
  const viewBottom = window.innerHeight;
  const gutter = 0;
  let up = menu.classList.contains("more-menu--up");
  const downTop = rect.bottom + 6;
  const upTop = rect.top - 6 - menuHeight;
  if (!up && downTop + menuHeight > viewBottom - gutter && upTop >= viewTop + gutter) {
    up = true;
    menu.classList.add("more-menu--up");
  } else if (up && upTop < viewTop + gutter && downTop + menuHeight <= viewBottom - gutter) {
    up = false;
    menu.classList.remove("more-menu--up");
  }
  let top = up ? upTop : downTop;
  let maxHeight = 0;
  if (menuHeight > viewBottom - viewTop - gutter * 2) {
    // Taller than the viewport: keep the top edge visible and scroll inside.
    top = viewTop + gutter;
    maxHeight = Math.max(0, viewBottom - viewTop - gutter * 2);
  } else {
    if (top + menuHeight > viewBottom - gutter) top = viewBottom - gutter - menuHeight;
    if (top < viewTop + gutter) top = viewTop + gutter;
  }
  const start = menu.classList.contains("more-menu--start");
  const left = start ? rect.left : rect.right - menuWidth;
  if (menu.style) {
    const origin = fixedContainingOrigin(menu);
    menu.style.right = "auto";
    menu.style.bottom = "auto";
    menu.style.maxHeight = maxHeight ? `${Math.round(maxHeight)}px` : "";
    menu.style.overflowY = maxHeight ? "auto" : "";
    menu.style.top = `${Math.round(top - origin.top)}px`;
    menu.style.left = `${Math.round(left - origin.left)}px`;
  }
}

/** Wire global dismissal once. */
export function bindPopoverDismiss() {
  document.addEventListener("click", (ev) => {
    if (!(ev.target instanceof Element)) return;
    if (ev.target.closest(".more-wrap") || ev.target.closest("#appModal")) return;
    closePopovers();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closePopovers();
  });
}
