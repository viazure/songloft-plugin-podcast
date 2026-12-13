/* Generated from ui/ by scripts/build-ui.mjs — do not edit. */
"use strict";
(() => {
  // ui/lib/dom.js
  var $ = (id) => document.getElementById(id);
  function escapeHtml(value) {
    return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function setHidden(el2, hidden) {
    if (!el2) return;
    if (hidden) el2.setAttribute("hidden", "");
    else el2.removeAttribute("hidden");
    el2.classList.toggle("hidden", !!hidden);
  }

  // ui/lib/icons.js
  var ICONS = {
    play: '<polygon points="6 3 20 12 6 21 6 3"></polygon>',
    pause: '<rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect>',
    square: '<rect x="5" y="5" width="14" height="14" rx="1"></rect>',
    listPlus: '<path d="M11 12H3"></path><path d="M16 6H3"></path><path d="M16 18H3"></path><path d="M18 9v6"></path><path d="M21 12h-6"></path>',
    listMusic: '<path d="M21 15V6"></path><path d="M18.5 18a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"></path><path d="M12 12H3"></path><path d="M16 6H3"></path><path d="M12 18H3"></path>',
    fileText: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" x2="8" y1="13" y2="13"></line><line x1="16" x2="8" y1="17" y2="17"></line><line x1="10" x2="8" y1="9" y2="9"></line>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>',
    checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline>',
    x: '<path d="M18 6 6 18"></path><path d="m6 6 12 12"></path>',
    arrowLeft: '<path d="m12 19-7-7 7-7"></path><path d="M19 12H5"></path>',
    moreHorizontal: '<circle cx="12" cy="12" r="1"></circle><circle cx="19" cy="12" r="1"></circle><circle cx="5" cy="12" r="1"></circle>',
    moreVertical: '<circle cx="12" cy="12" r="1"></circle><circle cx="12" cy="5" r="1"></circle><circle cx="12" cy="19" r="1"></circle>',
    rotateCcw: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path>',
    clock: '<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>',
    rss: '<path d="M4 11a9 9 0 0 1 9 9"></path><path d="M4 4a16 16 0 0 1 16 16"></path><circle cx="5" cy="19" r="1"></circle>',
    settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path><circle cx="12" cy="12" r="3"></circle>',
    listChecks: '<path d="m3 17 2 2 4-4"></path><path d="m3 7 2 2 4-4"></path><path d="M13 6h8"></path><path d="M13 12h8"></path><path d="M13 18h8"></path>',
    trash: '<path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>',
    gripVertical: '<circle cx="9" cy="12" r="1"></circle><circle cx="9" cy="5" r="1"></circle><circle cx="9" cy="19" r="1"></circle><circle cx="15" cy="12" r="1"></circle><circle cx="15" cy="5" r="1"></circle><circle cx="15" cy="19" r="1"></circle>',
    search: '<circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path>',
    arrowUp: '<path d="m5 12 7-7 7 7"></path><path d="M12 19V5"></path>',
    speaker: '<rect width="16" height="20" x="4" y="2" rx="2"></rect><path d="M12 6h.01"></path><circle cx="12" cy="14" r="4"></circle><path d="M12 14h.01"></path>',
    podcast: '<path d="M4.9 19.1a10 10 0 1 1 14.2 0"></path><path d="M7.8 16.2a6 6 0 1 1 8.4 0"></path><circle cx="12" cy="12" r="2"></circle><path d="M12 14v7"></path>',
    chevronDown: '<path d="m6 9 6 6 6-6"></path>',
    messageSquare: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>',
    github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"></path><path d="M9 18c-4.51 2-5-2-7-2"></path>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" x2="12" y1="3" y2="15"></line>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" x2="12" y1="15" y2="3"></line>',
    panelRight: '<rect width="18" height="18" x="3" y="3" rx="2"></rect><path d="M15 3v18"></path>',
    panelRightClose: '<rect width="18" height="18" x="3" y="3" rx="2"></rect><path d="M15 3v18"></path><path d="m8 9 3 3-3 3"></path>',
    history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path><polyline points="12 7 12 12 15 14"></polyline>',
    slidersHorizontal: '<line x1="21" x2="14" y1="4" y2="4"></line><line x1="10" x2="3" y1="4" y2="4"></line><line x1="21" x2="12" y1="12" y2="12"></line><line x1="8" x2="3" y1="12" y2="12"></line><line x1="21" x2="16" y1="20" y2="20"></line><line x1="12" x2="3" y1="20" y2="20"></line><line x1="14" x2="14" y1="2" y2="6"></line><line x1="8" x2="8" y1="10" y2="14"></line><line x1="16" x2="16" y1="18" y2="22"></line>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path>',
    sparkles: '<path d="m12 3 1.9 4.6L18.5 9.5 13.9 11.4 12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3Z"></path><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"></path>',
    maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3"></path><path d="M21 8V5a2 2 0 0 0-2-2h-3"></path><path d="M3 16v3a2 2 0 0 0 2 2h3"></path><path d="M16 21h3a2 2 0 0 0 2-2v-3"></path>'
  };
  function icon(name, size) {
    const body = ICONS[name];
    if (!body) return "";
    const s = size || 18;
    return `<span class="ico" style="width:${s}px;height:${s}px" aria-hidden="true"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg></span>`;
  }
  function setButtonIcon(btn, name, size) {
    if (!btn) return;
    btn.innerHTML = icon(name, size || 18);
  }
  function replaceIcon(el2, name, size) {
    if (!el2 || typeof el2.querySelector !== "function") return false;
    if (!ICONS[name]) return false;
    const ico = el2.querySelector(".ico");
    if (!ico) return false;
    let s = size;
    if (s == null) {
      const raw = typeof ico.getAttribute === "function" && ico.getAttribute("style") || "";
      const m = /width:\s*(\d+)/.exec(String(raw));
      s = m ? Number(m[1]) : 18;
    }
    ico.outerHTML = icon(name, s);
    return true;
  }
  function hydrateIconSlots(root) {
    const scope = root || document;
    scope.querySelectorAll("[data-icon]").forEach((el2) => {
      const name = el2.getAttribute("data-icon");
      const size = Number(el2.getAttribute("data-size")) || 16;
      el2.insertAdjacentHTML("afterbegin", icon(name, size));
    });
  }

  // ui/lib/toast.js
  var timer = null;
  var el = null;
  var mountParent = null;
  function resolveMount() {
    if (mountParent && mountParent.isConnected) return mountParent;
    return document.body;
  }
  function ensure() {
    const host = resolveMount();
    if (el && el.isConnected) {
      if (el.parentElement !== host) host.appendChild(el);
      return el;
    }
    el = document.createElement("div");
    el.id = "toast";
    el.className = "toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    host.appendChild(el);
    return el;
  }
  function setToastMount(parent) {
    mountParent = parent && typeof parent.appendChild === "function" && parent.isConnected ? parent : null;
    if (!el) return;
    const host = resolveMount();
    if (el.isConnected) {
      if (el.parentElement !== host) host.appendChild(el);
    } else if (el.classList.contains("show")) {
      host.appendChild(el);
    }
  }
  var SILENT = /^(继续播放|已开始播放|已继续收听|继续收听|正在加载剧集…)$/;
  function toast(text, kind) {
    const node = ensure();
    const msg = String(text ?? "");
    if (!msg.trim()) {
      node.classList.remove("show");
      return;
    }
    const brief = SILENT.test(msg.trim());
    node.className = `toast show ${kind || "muted"}${brief ? " toast--brief" : ""}`;
    node.textContent = msg;
    if (timer) clearTimeout(timer);
    timer = setTimeout(
      () => {
        node.classList.remove("show");
      },
      kind === "err" ? 4600 : brief ? 1600 : 2800
    );
  }
  function clearToast() {
    if (el) el.classList.remove("show");
    if (timer) clearTimeout(timer);
  }

  // ui/lib/modal.js
  var modalRoot = null;
  var modalResolve = null;
  var modalOnClose = null;
  function ensureModalRoot() {
    if (modalRoot && modalRoot.isConnected) return modalRoot;
    const dialog = document.createElement("dialog");
    dialog.id = "appModal";
    dialog.className = "modal";
    dialog.innerHTML = '<div class="modal__panel"><div class="modal__head"><div class="modal__title" id="appModalTitle"></div><button type="button" class="icon-btn" id="appModalClose" aria-label="\u5173\u95ED"></button></div><div class="modal__body" id="appModalBody"></div><div class="modal__foot" id="appModalFoot"></div></div>';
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
  function closeModal(result) {
    const dialog = modalRoot;
    if (!dialog) return;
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
    const done = modalResolve;
    const onClose = modalOnClose;
    modalResolve = null;
    modalOnClose = null;
    if (typeof onClose === "function") onClose(result);
    if (done) done(result);
  }
  function openModal(opts = {}) {
    const dialog = ensureModalRoot();
    const headEl = dialog.querySelector(".modal__head");
    const titleEl = dialog.querySelector("#appModalTitle");
    const closeBtn = dialog.querySelector("#appModalClose");
    const bodyEl = dialog.querySelector("#appModalBody");
    const footEl = dialog.querySelector("#appModalFoot");
    dialog.classList.toggle("modal--wide", opts.size === "wide");
    dialog.classList.toggle("modal--sheet", opts.size === "sheet");
    dialog.classList.toggle("modal--compact", opts.size === "compact");
    modalOnClose = typeof opts.onClose === "function" ? opts.onClose : null;
    const closeLabel = opts.closeLabel || "\u5173\u95ED";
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
    const actions = Array.isArray(opts.actions) ? opts.actions : [{ label: "\u5173\u95ED", value: void 0, close: true }];
    footEl.style.display = actions.length ? "" : "none";
    for (const action of actions) {
      const btn = document.createElement("button");
      btn.type = "button";
      const kind = action.kind || "ghost";
      btn.className = kind === "primary" ? "btn btn--primary" : kind === "danger" ? "btn btn--danger" : kind === "tonal" ? "btn btn--tonal" : "btn btn--ghost";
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
      const iconHtml = action.iconName ? icon(action.iconName, 15) : "";
      if (action.shortLabel) {
        btn.innerHTML = iconHtml + `<span class="btn-label-full">${escapeHtml(action.label)}</span><span class="btn-label-short">${escapeHtml(action.shortLabel)}</span>`;
      } else {
        btn.innerHTML = iconHtml + `<span>${escapeHtml(action.label)}</span>`;
      }
      btn.addEventListener("click", async () => {
        if (action.onClick) {
          const keepOpen = await action.onClick(btn);
          if (keepOpen === true) return;
        }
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
    const promise = new Promise((resolve) => {
      modalResolve = resolve;
    });
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "open");
    setToastMount(dialog);
    return promise;
  }
  async function uiConfirm(opts = {}) {
    const result = await openModal({
      title: opts.title || "\u8BF7\u786E\u8BA4",
      body: `<p>${escapeHtml(opts.message || "")}</p>`,
      size: opts.size,
      actions: [
        {
          label: opts.cancelText || "\u53D6\u6D88",
          kind: "ghost",
          value: false,
          close: true
        },
        {
          label: opts.okText || "\u786E\u5B9A",
          kind: opts.danger ? "danger" : "primary",
          value: true,
          close: true
        }
      ],
      dismissible: true
    });
    return result === true;
  }
  var openPopover = null;
  function clearMenuPosition(wrap) {
    const menu = wrap && typeof wrap.querySelector === "function" ? wrap.querySelector(".more-menu") : null;
    if (!menu || !menu.style) return;
    menu.style.top = "";
    menu.style.left = "";
    menu.style.right = "";
    menu.style.bottom = "";
  }
  function closePopovers(except) {
    document.querySelectorAll(".more-wrap.open, .more-wrap.is-open").forEach((wrap) => {
      if (except && wrap === except) return;
      wrap.classList.remove("open");
      wrap.classList.remove("is-open");
      clearMenuPosition(wrap);
    });
    openPopover = null;
  }
  function togglePopover(wrap) {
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
  function nearestClippingAncestor(el2) {
    let node = el2 && el2.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      const style = typeof window.getComputedStyle === "function" ? window.getComputedStyle(node) : null;
      if (style && (isClippingOverflow(style.overflow) || isClippingOverflow(style.overflowX) || isClippingOverflow(style.overflowY))) {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }
  function clipBounds(wrap) {
    const view = { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
    const clip = nearestClippingAncestor(wrap);
    if (!clip || typeof clip.getBoundingClientRect !== "function") return view;
    const r = clip.getBoundingClientRect();
    return {
      left: Math.max(view.left, r.left),
      right: Math.min(view.right, r.right),
      top: Math.max(view.top, r.top),
      bottom: Math.min(view.bottom, r.bottom)
    };
  }
  function createsFixedContainingBlock(style) {
    if (!style) return false;
    const set2 = (v) => v != null && v !== "" && v !== "none";
    if (set2(style.transform) || set2(style.perspective) || set2(style.filter)) return true;
    if (set2(style.backdropFilter) || set2(style.webkitBackdropFilter)) return true;
    if (set2(style.translate) || set2(style.rotate) || set2(style.scale)) return true;
    if (/\b(paint|layout|strict|content)\b/.test(String(style.contain || ""))) return true;
    if (/\b(transform|perspective|filter|backdrop-filter)\b/.test(String(style.willChange || ""))) return true;
    return false;
  }
  function fixedContainingOrigin(el2) {
    let node = el2 && el2.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      const style = typeof window.getComputedStyle === "function" ? window.getComputedStyle(node) : null;
      if (createsFixedContainingBlock(style) && typeof node.getBoundingClientRect === "function") {
        const r = node.getBoundingClientRect();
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
    const up = menu.classList.contains("more-menu--up");
    const start = menu.classList.contains("more-menu--start");
    const top = up ? rect.top - 6 - menuHeight : rect.bottom + 6;
    const left = start ? rect.left : rect.right - menuWidth;
    if (menu.style) {
      const origin = fixedContainingOrigin(menu);
      menu.style.right = "auto";
      menu.style.bottom = "auto";
      menu.style.top = `${Math.round(top - origin.top)}px`;
      menu.style.left = `${Math.round(left - origin.left)}px`;
    }
  }
  function bindPopoverDismiss() {
    document.addEventListener("click", (ev) => {
      if (!(ev.target instanceof Element)) return;
      if (ev.target.closest(".more-wrap") || ev.target.closest("#appModal")) return;
      closePopovers();
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") closePopovers();
    });
  }

  // ui/lib/host.js
  function pluginRoot() {
    return typeof window !== "undefined" ? window.SongloftPlugin : null;
  }
  function isClient() {
    try {
      const h = pluginRoot() && window.SongloftPlugin.host;
      return !!(h && typeof h.isAvailable === "function" && h.isAvailable());
    } catch {
      return false;
    }
  }
  async function getCapabilities() {
    const root = pluginRoot();
    if (!isClient()) {
      return { available: false, hasPlayer: false, version: null, platform: null, capabilities: [] };
    }
    const playerOk = !!(root && root.player && typeof root.player.play === "function");
    try {
      const info = await root.host.getInfo();
      const caps2 = info && info.capabilities || [];
      return {
        available: true,
        hasPlayer: caps2.includes("player") || playerOk,
        version: info.version || null,
        platform: info.platform || null,
        capabilities: caps2
      };
    } catch {
      return { available: true, hasPlayer: playerOk, version: null, platform: null, capabilities: [] };
    }
  }
  function requirePlayer() {
    const root = pluginRoot();
    if (!isClient() || !root || !root.player || typeof root.player.play !== "function") {
      throw new Error("\u5BBF\u4E3B\u64AD\u653E\u5668\u4E0D\u53EF\u7528\uFF08\u8BF7\u5728 Songloft \u5BA2\u6237\u7AEF\u5185\u6253\u5F00\u672C\u63D2\u4EF6\uFF09");
    }
    return root.player;
  }
  function hasSetQueue() {
    try {
      return typeof requirePlayer().setQueue === "function";
    } catch {
      return false;
    }
  }
  function requireSetQueue() {
    const player = requirePlayer();
    if (typeof player.setQueue !== "function") {
      throw new Error("\u5BBF\u4E3B\u4E0D\u652F\u6301\u6574\u8868\u64AD\u653E\uFF08\u8BF7\u5728 Songloft \u5BA2\u6237\u7AEF\u5185\u6253\u5F00\u672C\u63D2\u4EF6\uFF0C\u6216\u5347\u7EA7\u5BBF\u4E3B\uFF09");
    }
    return player;
  }
  async function play(songId) {
    const player = requirePlayer();
    if (songId == null) return player.play();
    return player.play(Number(songId));
  }
  async function pause() {
    return requirePlayer().pause();
  }
  async function getState() {
    return requirePlayer().getState();
  }
  function onStateChange(cb) {
    return requirePlayer().onStateChange(cb);
  }
  async function seek(seconds) {
    return requirePlayer().seek(Number(seconds));
  }
  async function replaceQueueAndPlay(songIds, startIndex, opts = {}) {
    const player = requireSetQueue();
    const options = { startIndex: startIndex == null ? 0 : Number(startIndex) };
    const sourceId = opts && opts.sourcePlaylistId;
    if (sourceId != null && sourceId !== "" && Number.isFinite(Number(sourceId))) {
      options.sourcePlaylistId = Number(sourceId);
    }
    if (opts && opts.play === false) options.play = false;
    return player.setQueue(songIds.map(Number), options);
  }
  async function addToHostQueue(songIds) {
    return requirePlayer().addToQueue(songIds.map(Number));
  }
  function hasSilentQueueMutators() {
    try {
      const player = requirePlayer();
      return typeof player.reorderQueue === "function" || typeof player.removeFromQueue === "function" || typeof player.insertToQueue === "function" || typeof player.clearQueue === "function";
    } catch {
      return false;
    }
  }
  function canApplyLiveQueuePatches(patches) {
    const list = Array.isArray(patches) ? patches : [];
    if (!list.length) return true;
    let player;
    try {
      player = requirePlayer();
    } catch {
      return false;
    }
    for (const p of list) {
      if (!p || !p.op) continue;
      if (p.op === "clear") {
        if (typeof player.clearQueue !== "function" && typeof player.removeFromQueue !== "function") {
          return false;
        }
      } else if (p.op === "remove") {
        if (typeof player.removeFromQueue !== "function") return false;
      } else if (p.op === "reorder") {
        if (typeof player.reorderQueue !== "function") return false;
      } else if (p.op === "insert") {
        if (typeof player.insertToQueue !== "function") return false;
      }
    }
    return true;
  }
  async function applyLiveQueuePatches(patches, liveLen = 0) {
    const list = Array.isArray(patches) ? patches : [];
    if (!list.length) return true;
    if (!canApplyLiveQueuePatches(list)) return false;
    const player = requirePlayer();
    for (const p of list) {
      if (!p || !p.op) continue;
      if (p.op === "clear") {
        if (typeof player.clearQueue === "function") {
          await player.clearQueue();
        } else if (typeof player.removeFromQueue === "function") {
          for (let i = Number(liveLen) - 1; i >= 0; i -= 1) {
            await player.removeFromQueue(i);
          }
        }
        continue;
      }
      if (p.op === "remove") {
        await player.removeFromQueue(Number(p.index));
        continue;
      }
      if (p.op === "reorder") {
        await player.reorderQueue(Number(p.from), Number(p.to));
        continue;
      }
      if (p.op === "insert") {
        await player.insertToQueue(Number(p.index), Number(p.id));
      }
    }
    return true;
  }
  async function setPlayMode(mode) {
    const player = requirePlayer();
    if (typeof player.setPlayMode !== "function") {
      throw new Error("\u5BBF\u4E3B\u4E0D\u652F\u6301\u5207\u6362\u64AD\u653E\u6A21\u5F0F");
    }
    return player.setPlayMode(mode);
  }

  // ui/lib/format.js
  function fmtSec(sec) {
    const n = Number(sec);
    if (!Number.isFinite(n) || n < 0) return "0:00";
    const total = Math.floor(n);
    const h = Math.floor(total / 3600);
    const m = Math.floor(total % 3600 / 60);
    const s = total % 60;
    const pad = (v) => String(v).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }
  function fmtTime(ms) {
    if (ms == null || !Number.isFinite(Number(ms))) return "\u2014";
    const d = new Date(Number(ms));
    if (!Number.isFinite(d.getTime())) return "\u2014";
    const pad = (v) => String(v).padStart(2, "0");
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(
      d.getMinutes()
    )}`;
  }
  function dateGroupKey(ms) {
    if (!ms || !Number.isFinite(ms) || ms < 864e5) return "\u672A\u77E5\u65E5\u671F";
    const d = new Date(ms);
    if (!Number.isFinite(d.getTime())) return "\u672A\u77E5\u65E5\u671F";
    return `${d.getMonth() + 1}\u6708 ${d.getDate()}\u65E5`;
  }
  function absoluteCoverUrl(url) {
    const u = typeof url === "string" ? url.trim() : "";
    if (!u) return "";
    if (u.startsWith("//")) return `https:${u}`;
    if (/^https?:\/\//i.test(u) || u.startsWith("data:")) return u;
    return "";
  }
  var COMPLETED_NEAR_END_SEC = 3;
  var COMPLETED_NEAR_END_FRAC = 0.02;
  function nearEndWindowSec(durationSec) {
    const dur = Number(durationSec) || 0;
    if (!(dur > 0)) return 0;
    return Math.min(COMPLETED_NEAR_END_SEC, Math.max(2, dur * COMPLETED_NEAR_END_FRAC));
  }
  function isNearEnd(positionSec, durationSec) {
    const pos = Number(positionSec) || 0;
    const dur = typeof durationSec === "number" && durationSec > 0 ? durationSec : 0;
    if (!(dur > 0) || !(pos > 0)) return false;
    return pos >= dur - nearEndWindowSec(dur);
  }
  function resolveDurationSec(prog, durationSec, positionSec) {
    const fromEp = typeof durationSec === "number" && durationSec > 0 ? durationSec : null;
    const fromProg = prog && typeof prog.durationSec === "number" && prog.durationSec > 0 ? prog.durationSec : null;
    const pos = typeof positionSec === "number" ? positionSec : prog && typeof prog.positionSec === "number" ? prog.positionSec : 0;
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
  function effectiveProgress(prog, durationSec) {
    if (!prog) return null;
    const positionSec = typeof prog.positionSec === "number" ? prog.positionSec : 0;
    const dur = resolveDurationSec(prog, durationSec, positionSec);
    const completed = isNearEnd(positionSec, dur) ? true : prog.completed === true && (!(dur > 0) || !(positionSec > 0)) ? true : false;
    return { ...prog, positionSec, durationSec: dur, completed };
  }
  function progressRatio(prog, durationSec) {
    if (!prog) return 0;
    const healed = effectiveProgress(prog, durationSec);
    if (!healed) return 0;
    if (healed.completed) return 1;
    const dur = healed.durationSec;
    const pos = healed.positionSec;
    if (!dur || dur <= 0 || pos <= 0) return 0;
    return Math.max(0, Math.min(1, pos / dur));
  }
  function colorFromString(input) {
    const s = String(input || "");
    let hash = 0;
    for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) % 360;
    return `hsl(${hash} 52% 45%)`;
  }
  function matchesQuery(haystack, query3) {
    const q = String(query3 || "").trim().toLowerCase();
    if (!q) return true;
    return String(haystack || "").toLowerCase().includes(q);
  }

  // ui/lib/playback.js
  var listeners = /* @__PURE__ */ new Set();
  var state = {
    phase: "idle",
    // idle | preparing | play_request | playing | paused | prepare_error | play_error | ended
    current: null,
    // { subscriptionId, feedUrl, guid, title, showTitle, songId, durationSec, guidSource, coverUrl }
    positionSec: 0,
    durationSec: null,
    error: null,
    hostHint: null,
    progressCapable: true,
    hostSongId: null,
    /** Host getState source_playlist_id; locks only plugin「播客」sessions. */
    sourcePlaylistId: null
  };
  var resumeHold = null;
  var RESUME_HOLD_MS = 12e3;
  var RESUME_HOLD_SLACK_SEC = 2;
  function holdResumeProgress(songId, sec, holdMs = RESUME_HOLD_MS) {
    const id = Number(songId);
    const target = Number(sec);
    if (!Number.isFinite(id) || !(target > 0)) {
      resumeHold = null;
      return;
    }
    resumeHold = { songId: id, sec: target, untilMs: Date.now() + Math.max(0, holdMs) };
  }
  function clearResumeHold(songId) {
    if (songId == null) {
      resumeHold = null;
      return;
    }
    if (resumeHold && Number(resumeHold.songId) === Number(songId)) resumeHold = null;
  }
  function resumeHoldSecFor(songId, livePos) {
    if (!resumeHold || Number(resumeHold.songId) !== Number(songId)) return null;
    if (Date.now() > resumeHold.untilMs) {
      resumeHold = null;
      return null;
    }
    const live = Number(livePos) || 0;
    if (live + RESUME_HOLD_SLACK_SEC >= resumeHold.sec) {
      resumeHold = null;
      return null;
    }
    if (live >= 5 && Math.abs(live - resumeHold.sec) > 15) {
      resumeHold = null;
      return null;
    }
    return resumeHold.sec;
  }
  var clock = { wallMs: 0, positionSec: 0, running: false };
  function syncClock(positionSec, running) {
    clock = {
      wallMs: Date.now(),
      positionSec: Math.max(0, Number(positionSec) || 0),
      running: !!running
    };
  }
  function livePositionSec(snap) {
    const s = snap || get();
    const base = typeof s.positionSec === "number" && Number.isFinite(s.positionSec) ? s.positionSec : 0;
    if (!(s.phase === "playing" && clock.running)) return base;
    const elapsed = (Date.now() - clock.wallMs) / 1e3;
    let next = clock.positionSec + Math.max(0, elapsed);
    const dur = typeof s.durationSec === "number" && s.durationSec > 0 ? s.durationSec : null;
    if (dur != null) next = Math.min(next, dur);
    return next;
  }
  function emit() {
    const snap = { ...state, current: state.current ? { ...state.current } : null };
    listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch (_) {
      }
    });
  }
  function set(patch2) {
    const phaseChanged = Object.prototype.hasOwnProperty.call(patch2, "phase");
    const posChanged = Object.prototype.hasOwnProperty.call(patch2, "positionSec");
    if (phaseChanged && !posChanged && state.phase === "playing" && patch2.phase !== "playing") {
      patch2 = { ...patch2, positionSec: livePositionSec() };
    }
    Object.assign(state, patch2);
    if (phaseChanged || posChanged) {
      syncClock(state.positionSec, state.phase === "playing");
    }
    emit();
  }
  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }
  function get() {
    return { ...state, current: state.current ? { ...state.current } : null };
  }
  function beginPrepare(episode) {
    set({ phase: "preparing", current: episode, error: null, hostHint: null });
  }
  function prepareFailed(message) {
    set({
      phase: "prepare_error",
      error: message || "\u51C6\u5907\u97F3\u9891\u5931\u8D25",
      current: state.current ? { ...state.current, songId: null } : null
    });
  }
  function beginPlayRequest(episodeWithSongId) {
    const dur = episodeWithSongId && typeof episodeWithSongId.durationSec === "number" && episodeWithSongId.durationSec > 0 ? episodeWithSongId.durationSec : null;
    clearResumeHold(null);
    set({
      phase: "play_request",
      current: episodeWithSongId,
      error: null,
      positionSec: 0,
      durationSec: dur,
      hostSongId: episodeWithSongId && episodeWithSongId.songId != null ? episodeWithSongId.songId : null
    });
  }
  function playFailed(message) {
    set({ phase: "play_error", error: message || "\u64AD\u653E\u5931\u8D25" });
  }
  function setProgressCapable(v) {
    set({ progressCapable: !!v });
  }
  function setPhase(phase, patch2) {
    set({ phase, ...patch2 || {} });
  }
  function patchCurrent(fields) {
    if (!state.current || !fields) return;
    set({ current: { ...state.current, ...fields } });
  }
  function applyHostState(hostState) {
    if (!hostState) return;
    {
      const raw = hostState.source_playlist_id != null ? hostState.source_playlist_id : hostState.sourcePlaylistId;
      const n = Number(raw);
      set({ sourcePlaylistId: Number.isFinite(n) && n > 0 ? n : null });
    }
    const playing = !!hostState.is_playing;
    const cur = hostState.current_song;
    const hostSongId = cur && typeof cur.id === "number" ? cur.id : null;
    const t = typeof hostState.current_time === "number" ? hostState.current_time : state.positionSec;
    const d = typeof hostState.duration === "number" && hostState.duration > 0 ? hostState.duration : state.durationSec;
    const matched = !!(state.current && state.current.songId != null && hostSongId != null && hostSongId === state.current.songId);
    let nextCurrent = state.current;
    if (cur && hostSongId != null) {
      if (!nextCurrent || nextCurrent.songId !== hostSongId) {
        nextCurrent = {
          songId: hostSongId,
          title: cur.title || "#" + hostSongId,
          showTitle: cur.album || cur.artist || ""
        };
      }
    }
    if (state.phase === "play_request" || state.phase === "preparing") {
      const wantId = state.current && state.current.songId != null ? Number(state.current.songId) : null;
      if (wantId != null && Number.isFinite(wantId) && hostSongId != null && Number(hostSongId) !== wantId) {
        set({
          hostSongId,
          hostHint: playing ? "\u6B63\u5728\u5207\u6362\u5230\u6240\u9009\u5355\u96C6\u2026" : state.hostHint
        });
        return;
      }
      if (playing) {
        set({
          phase: "playing",
          current: matched ? state.current : nextCurrent,
          hostSongId,
          positionSec: t,
          durationSec: d,
          error: null,
          hostHint: null
        });
        return;
      }
      if (matched || hostSongId === (state.current && state.current.songId)) {
        set({
          phase: playing ? "playing" : "paused",
          current: matched ? state.current : nextCurrent,
          hostSongId,
          positionSec: t,
          durationSec: d,
          error: null,
          hostHint: playing ? null : "\u5DF2\u9009\u4E2D\u5F53\u524D\u96C6\uFF0C\u7B49\u5F85\u51FA\u58F0\u2026"
        });
        return;
      }
    }
    const settledPhases = ["playing", "paused", "play_request", "idle", "ended"];
    if (settledPhases.includes(state.phase)) {
      if (playing) {
        set({
          phase: "playing",
          current: nextCurrent,
          hostSongId,
          positionSec: t,
          durationSec: d,
          hostHint: null
        });
      } else if (state.phase === "playing") {
        set({ phase: "paused", current: nextCurrent, hostSongId, positionSec: t, durationSec: d });
      } else if (matched || hostSongId != null) {
        set({
          phase: state.phase === "ended" ? "ended" : "paused",
          current: nextCurrent,
          hostSongId,
          positionSec: t,
          durationSec: d
        });
      } else {
        set({ hostSongId, positionSec: t, durationSec: d });
      }
    } else {
      set({ hostSongId, current: nextCurrent || state.current });
    }
    if (!playing && d != null && d > 0 && t >= d - 1.5 && nextCurrent && hostSongId != null && nextCurrent.songId === hostSongId) {
      set({ phase: "ended", current: nextCurrent, hostSongId, positionSec: d, durationSec: d });
    }
  }
  function currentSongId(snap) {
    const s = snap || get();
    if (s.hostSongId != null) return s.hostSongId;
    if (s.current && s.current.songId != null) return s.current.songId;
    return null;
  }
  var PHASE_LABELS = {
    preparing: "\u51C6\u5907\u4E2D",
    play_request: "\u8BF7\u6C42\u4E2D",
    playing: "\u6B63\u5728\u64AD\u653E",
    paused: "\u5DF2\u6682\u505C",
    prepare_error: "\u51FA\u9519",
    play_error: "\u51FA\u9519",
    ended: "\u5DF2\u542C\u5B8C"
  };
  function phaseLabel(phase) {
    return PHASE_LABELS[phase] || "";
  }
  function liveProgressFor(song, snap) {
    const playingId = currentSongId(snap);
    let prog = song && song.progress ? { ...song.progress } : null;
    if (song && playingId != null && Number(song.id) === Number(playingId) && snap) {
      let pos = livePositionSec(snap);
      const epDur = (typeof song.duration === "number" && song.duration > 0 ? song.duration : null) || (typeof song.durationSec === "number" && song.durationSec > 0 ? song.durationSec : null) || (snap.current && typeof snap.current.durationSec === "number" && snap.current.durationSec > 0 ? snap.current.durationSec : null);
      const hostDur = typeof snap.durationSec === "number" && snap.durationSec > 0 ? snap.durationSec : null;
      const holdSec = resumeHoldSecFor(song.id, pos);
      if (holdSec != null) pos = Math.max(pos, holdSec);
      const dur = resolveDurationSec(
        hostDur != null ? { durationSec: hostDur } : prog,
        epDur,
        pos
      );
      const ended = snap.phase === "ended";
      const atTail = ended || isNearEnd(pos, dur);
      prog = {
        positionSec: ended && dur > 0 ? dur : pos,
        durationSec: dur,
        completed: atTail
      };
    }
    return prog;
  }

  // ui/lib/back-to-top.js
  var THRESHOLD = 480;
  var activeScroller = null;
  function scrollers() {
    return [window, ...Array.from(document.querySelectorAll(".scroll-body"))];
  }
  function scrollTopOf(target) {
    if (target === window) {
      return window.scrollY || document.documentElement.scrollTop || 0;
    }
    return target.scrollTop || 0;
  }
  function syncButton() {
    const btn = $("btnBackToTop");
    if (!btn) return;
    const target = activeScroller || window;
    btn.classList.toggle("show", scrollTopOf(target) > THRESHOLD);
  }
  function bindBackToTop() {
    const btn = $("btnBackToTop");
    if (!btn) {
      return;
    }
    if (!btn.querySelector(".ico")) btn.innerHTML = icon("arrowUp", 18);
    for (const target of scrollers()) {
      target.addEventListener(
        "scroll",
        () => {
          activeScroller = target;
          syncButton();
        },
        { passive: true }
      );
    }
    window.addEventListener("resize", syncButton, { passive: true });
    btn.addEventListener("click", () => {
      const target = activeScroller || window;
      try {
        if (target === window) window.scrollTo({ top: 0, behavior: "smooth" });
        else target.scrollTo({ top: 0, behavior: "smooth" });
      } catch (_) {
        if (target === window) window.scrollTo(0, 0);
        else target.scrollTop = 0;
      }
      btn.classList.remove("show");
    });
    syncButton();
  }
  function refreshBackToTopTargets() {
    for (const target of scrollers()) {
      if (target === window) continue;
      if (target.dataset.fabBound === "1") continue;
      target.dataset.fabBound = "1";
      target.addEventListener(
        "scroll",
        () => {
          activeScroller = target;
          syncButton();
        },
        { passive: true }
      );
    }
    syncButton();
  }

  // ui/lib/castPlan.js
  function queueSongIds(queueSongs) {
    return (Array.isArray(queueSongs) ? queueSongs : []).map((s) => Number(s && (s.id != null ? s.id : s.songId))).filter((id) => Number.isFinite(id) && id > 0);
  }
  function queueIdsWithFront(queueSongs, songId) {
    const ids = queueSongIds(queueSongs);
    const tid = Number(songId);
    if (!Number.isFinite(tid) || tid <= 0) return ids;
    if (ids.includes(tid)) return ids;
    return [...ids, tid];
  }
  function resolveSpeakerCastPlan({ songId, forceSingle, queueSongs } = {}) {
    const id = Number(songId);
    if (!Number.isFinite(id) || id <= 0) return null;
    if (forceSingle) return { kind: "one", songId: id, songIds: [id] };
    return { kind: "queue", songId: id, songIds: queueIdsWithFront(queueSongs, id) };
  }
  function buildCastMiotPlaylistBody({ deviceId, songIds, startIndex, songId } = {}) {
    const body = {};
    if (Array.isArray(songIds) && songIds.length) {
      body.songIds = songIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
    }
    if (startIndex != null && startIndex !== "") {
      const idx = Number(startIndex);
      if (Number.isFinite(idx) && idx >= 0) body.startIndex = idx;
    }
    const sid = Number(songId);
    if (Number.isFinite(sid) && sid > 0) body.songId = sid;
    if (typeof deviceId === "string" && deviceId.trim()) body.deviceId = deviceId;
    return body;
  }

  // ui/lib/api.js
  var bridge = () => typeof window !== "undefined" ? window.SongloftPlugin : null;
  function requireBridge() {
    const b = bridge();
    if (!b) throw new Error("SongloftPlugin \u672A\u6CE8\u5165\uFF08\u8BF7\u5728 Songloft \u5BA2\u6237\u7AEF\u5185\u6253\u5F00\uFF09");
    return b;
  }
  async function get2(path) {
    return requireBridge().apiGet(path);
  }
  async function post(path, body) {
    return requireBridge().apiPost(path, body);
  }
  async function put(path, body) {
    const b = requireBridge();
    if (typeof b.apiPut === "function") return b.apiPut(path, body);
    if (typeof b.apiRequest === "function") return b.apiRequest("PUT", path, body);
    throw new Error("apiPut \u4E0D\u53EF\u7528");
  }
  async function del(path, body) {
    const b = requireBridge();
    if (typeof b.apiDelete === "function") {
      return body != null ? b.apiDelete(path, body) : b.apiDelete(path);
    }
    if (typeof b.apiRequest === "function") return b.apiRequest("DELETE", path, body);
    throw new Error("apiDelete \u4E0D\u53EF\u7528");
  }
  var enc = encodeURIComponent;
  var api = {
    status: () => get2("/api/status"),
    home: () => get2("/api/home"),
    settings: () => get2("/api/settings"),
    saveSettings: (body) => post("/api/settings", body),
    listSubscriptions: () => get2("/api/subscriptions"),
    /** One subscription row (no episodes): cheap enough to use for skip settings. */
    getSubscription: (id) => get2(`/api/subscriptions/${enc(id)}`),
    addSubscription: (url) => post("/api/subscriptions", { url }),
    getEpisodes: async (id, opts = {}) => {
      const singlePage = !!(opts && opts.limit != null && opts.follow !== true);
      const episodes = [];
      let offset = opts && opts.offset != null ? Number(opts.offset) : 0;
      let last = null;
      let guard = 0;
      while (guard++ < 1e3) {
        const q = new URLSearchParams();
        if (offset) q.set("offset", String(offset));
        if (opts && opts.limit != null) q.set("limit", String(opts.limit));
        const qs = q.toString();
        const r = await get2(`/api/subscriptions/${enc(id)}/episodes${qs ? `?${qs}` : ""}`);
        last = r;
        if (!r || !r.ok) return r;
        const batch = Array.isArray(r.episodes) ? r.episodes : [];
        episodes.push(...batch);
        if (singlePage || !r.hasMore) {
          return {
            ...r,
            episodes: singlePage ? batch : episodes,
            total: r.total != null ? r.total : episodes.length,
            offset: singlePage ? r.offset : 0,
            hasMore: singlePage ? !!r.hasMore : false,
            nextOffset: r.nextOffset
          };
        }
        const next = Number(r.nextOffset);
        if (!Number.isFinite(next) || next <= offset || !batch.length) break;
        offset = next;
      }
      return last ? { ...last, episodes, hasMore: false, offset: 0, total: last.total != null ? last.total : episodes.length } : last;
    },
    refreshOne: (id) => post(`/api/subscriptions/${enc(id)}/refresh`, {}),
    indexHistory: (id) => post(`/api/subscriptions/${enc(id)}/index-history`, {}),
    refreshAll: () => post("/api/refresh", {}),
    deleteSubscription: (id) => del(`/api/subscriptions/${enc(id)}`),
    batchDeleteSubscriptions: (ids) => post("/api/subscriptions/batch-delete", { ids }),
    updateSubscriptionUrl: (id, url) => put(`/api/subscriptions/${enc(id)}`, { url }),
    /** Persist skip-intro / skip-outro without refetching the feed. */
    updateSubscriptionSkip: (id, body) => put(`/api/subscriptions/${enc(id)}`, body),
    prepare: (body) => post("/api/episodes/prepare", body),
    queue: () => get2("/api/queue"),
    queueAdd: (body) => post("/api/queue/add", body),
    queueAddShow: (subscriptionId) => post("/api/queue/add-show", { subscriptionId }),
    queueRemove: (songIds) => post("/api/queue/remove", { songIds }),
    queueRemovePlayed: (body = {}) => post("/api/queue/remove-played", body),
    queueMove: (songId, direction) => post("/api/queue/move", { songId, direction }),
    queueReorder: (songIds) => post("/api/queue/reorder", { songIds }),
    queueClear: () => post("/api/queue/clear", {}),
    queueAddIds: (songIds) => post("/api/queue/add-ids", { songIds }),
    favorites: () => get2("/api/favorites"),
    toggleFavorite: (body) => post("/api/favorites/toggle", body),
    history: () => get2("/api/history"),
    recordHistory: (body) => post("/api/history", body),
    removeHistory: (feedUrl, guid) => post("/api/history/remove", { feedUrl, guid }),
    batchDeleteHistory: (items, pruneMappings = true) => post("/api/history/batch-delete", { items, pruneMappings }),
    clearHistory: () => post("/api/history/clear", {}),
    saveProgress: (body) => post("/api/progress", body),
    getProgressOne: (feedUrl, guid) => get2(`/api/progress/one?feedUrl=${enc(feedUrl)}&guid=${enc(guid)}`),
    rememberSongMapping: (songId, feedUrl, guid) => post("/api/song-mapping", { songId, feedUrl, guid }),
    log: () => get2("/api/log"),
    opmlPreview: (text) => post("/api/opml/preview", { opml: text }),
    opmlImport: (text) => post("/api/opml/import", { opml: text }),
    opmlExport: () => get2("/api/opml/export"),
    castMiot: (songId, deviceId) => post("/api/cast/miot", deviceId ? { songId, deviceId } : { songId }),
    /** @param {{ deviceId?: string, songIds?: number[], startIndex?: number, songId?: number }} [opts] */
    castMiotPlaylist: (opts = {}) => post("/api/cast/miot-playlist", buildCastMiotPlaylistBody(opts)),
    castStatus: () => get2("/api/cast/status")
  };

  // ui/lib/sync.js
  var DEFAULT_INTERVAL_MS = 2e4;
  var MIN_GAP_MS = 3e3;
  var QUEUE_MEMBERS_POLL_MS = 2500;
  function hasOpenOverlay() {
    if (document.querySelector("#appModal[open]")) return true;
    if (document.querySelector(".more-wrap.open, .more-wrap.is-open")) return true;
    return false;
  }
  function isTyping() {
    const el2 = document.activeElement;
    if (!el2) return false;
    return el2.tagName === "INPUT" || el2.tagName === "TEXTAREA" || el2.tagName === "SELECT" || el2.isContentEditable === true;
  }
  function isDragging() {
    return !!document.querySelector(".q-row.dragging");
  }
  function startDataSync(refresh, options = {}) {
    const intervalMs = typeof options.intervalMs === "number" && options.intervalMs > 0 ? options.intervalMs : DEFAULT_INTERVAL_MS;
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
    const timer2 = setInterval(() => run(false), intervalMs);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      clearInterval(timer2);
    };
  }
  function startQueueMembersSync(reloadQueue2, options = {}) {
    const intervalMs = typeof options.intervalMs === "number" && options.intervalMs > 0 ? options.intervalMs : QUEUE_MEMBERS_POLL_MS;
    const readSnapshot = typeof options.readSnapshot === "function" ? options.readSnapshot : async () => {
      const status = await api.status();
      const rev = status && status.queueMembersRev;
      return {
        rev: typeof rev === "number" && Number.isFinite(rev) ? rev : null
      };
    };
    let lastRev = null;
    let running = false;
    let stopped = false;
    async function tick() {
      if (stopped || running) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (isTyping() || isDragging()) return;
      if (hasOpenOverlay()) return;
      running = true;
      try {
        const snap = await readSnapshot();
        const rev = snap && snap.rev != null ? snap.rev : null;
        const revBump = rev != null && lastRev != null && rev !== lastRev;
        lastRev = rev != null ? rev : lastRev;
        if (revBump) await reloadQueue2();
      } catch (_) {
      } finally {
        running = false;
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const timer2 = setInterval(() => tick(), intervalMs);
    tick();
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(timer2);
    };
  }

  // ui/lib/store.js
  var listeners2 = /* @__PURE__ */ new Set();
  var data = {
    queueSongs: [],
    queueMeta: null,
    recent: [],
    subs: [],
    favorites: [],
    episodes: [],
    activeShowId: null,
    settings: null,
    history: [],
    queueOpen: false
  };
  function getData() {
    return data;
  }
  function patch(next) {
    Object.assign(data, next);
    listeners2.forEach((fn) => {
      try {
        fn(data);
      } catch (_) {
      }
    });
  }

  // ui/lib/resumePosition.js
  var RESUME_MIN_SEC = 5;
  function resumeSeekSec(prog, durationSec) {
    const healed = effectiveProgress(prog, durationSec);
    if (!healed) return null;
    if (healed.completed) return null;
    if (isNearEnd(healed.positionSec, healed.durationSec)) return null;
    if (!(healed.positionSec >= RESUME_MIN_SEC)) return null;
    return healed.positionSec;
  }

  // ui/lib/playbackTrim.js
  var MAX_SKIP_SEC = 600;
  var MIN_PLAYABLE_SEC = 30;
  function trimSecondsFor(value, fallback = 0) {
    if (value === null || value === void 0) return fallback;
    if (typeof value === "string" && !String(value).trim()) return fallback;
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return fallback;
    const rounded = Math.round(n);
    if (rounded < 0) return 0;
    if (rounded > MAX_SKIP_SEC) return MAX_SKIP_SEC;
    return rounded;
  }
  function applyIntroSkip(resumeSec, skipIntroSec, durationSec) {
    const skip = trimSecondsFor(skipIntroSec, 0);
    if (!(skip > 0)) {
      return resumeSec == null || !Number.isFinite(resumeSec) ? null : Math.max(0, Number(resumeSec));
    }
    let intro = skip;
    const dur = typeof durationSec === "number" && Number.isFinite(durationSec) && durationSec > 0 ? durationSec : null;
    if (dur != null) {
      const maxIntro = Math.max(0, Math.floor(dur - MIN_PLAYABLE_SEC));
      intro = Math.min(intro, maxIntro);
    }
    if (!(intro > 0)) {
      return resumeSec == null || !Number.isFinite(resumeSec) ? null : Math.max(0, Number(resumeSec));
    }
    if (resumeSec == null || !Number.isFinite(resumeSec)) return intro;
    const resume = Math.max(0, Number(resumeSec));
    return resume;
  }
  function shouldSkipOutro(opts = {}) {
    const skip = trimSecondsFor(opts.skipOutroSec, 0);
    if (!(skip > 0)) return false;
    const dur = typeof opts.durationSec === "number" && Number.isFinite(opts.durationSec) && opts.durationSec > 0 ? opts.durationSec : null;
    if (dur == null) return false;
    const pos = Number(opts.positionSec);
    if (!Number.isFinite(pos) || pos < 0) return false;
    const songId = opts.songId != null && Number.isFinite(Number(opts.songId)) ? Number(opts.songId) : null;
    const fired = opts.firedSongId != null && Number.isFinite(Number(opts.firedSongId)) ? Number(opts.firedSongId) : null;
    if (songId != null && fired != null && songId === fired) return false;
    const maxOutro = Math.max(0, Math.floor(dur - MIN_PLAYABLE_SEC));
    const effective = Math.min(skip, maxOutro);
    if (!(effective > 0)) return false;
    return dur - pos <= effective;
  }
  function outroSeekSec(durationSec) {
    const dur = Number(durationSec);
    if (!(dur > 0)) return 0;
    return Math.max(0, dur - 0.4);
  }

  // ui/lib/queueMembership.js
  function normalizeFeedKey(url) {
    return String(url || "").trim().replace(/\/+$/, "").toLowerCase();
  }
  function episodeKey(feedUrl, guid) {
    const feed = normalizeFeedKey(feedUrl);
    const g = String(guid || "").trim();
    if (!feed || !g) return "";
    return `${feed}::${g}`;
  }
  function buildQueueIndex(queueSongs) {
    const ids = /* @__PURE__ */ new Set();
    const keys = /* @__PURE__ */ new Set();
    for (const song of Array.isArray(queueSongs) ? queueSongs : []) {
      if (!song || song.pending) continue;
      const id = Number(song.id);
      if (Number.isFinite(id)) ids.add(id);
      const key = episodeKey(song.feedUrl, song.guid);
      if (key) keys.add(key);
    }
    return { ids, keys };
  }
  function isInPodcastQueue(ep, index) {
    if (!ep || !index) return false;
    const rawId = ep.songId;
    const songId = rawId == null || rawId === "" ? null : Number(rawId);
    if (songId != null && Number.isFinite(songId) && index.ids.has(songId)) return true;
    const key = episodeKey(ep.feedUrl, ep.guid);
    return !!key && index.keys.has(key);
  }
  function resolveQueueSongId(ep, queueSongs) {
    if (!ep) return null;
    const rawId = ep.songId;
    if (rawId != null && rawId !== "") {
      const id = Number(rawId);
      if (Number.isFinite(id)) return id;
    }
    const key = episodeKey(ep.feedUrl, ep.guid);
    if (!key) return null;
    for (const song of Array.isArray(queueSongs) ? queueSongs : []) {
      if (!song || song.pending) continue;
      if (episodeKey(song.feedUrl, song.guid) !== key) continue;
      const id = Number(song.id);
      if (Number.isFinite(id)) return id;
    }
    return null;
  }
  function isCurrentQueueEpisode(ep, currentSongId2, queueSongs) {
    if (currentSongId2 == null || currentSongId2 === "") return false;
    const playingId = Number(currentSongId2);
    if (!Number.isFinite(playingId)) return false;
    const resolved = resolveQueueSongId(ep, queueSongs);
    return resolved != null && resolved === playingId;
  }
  var QUEUE_ADD_LABEL = "\u52A0\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868";
  var QUEUE_IN_LABEL = "\u5DF2\u5728\u300C\u64AD\u5BA2\u300D\u5217\u8868";
  var QUEUE_ADD_ICON = "listPlus";
  var QUEUE_IN_ICON = "listChecks";
  function queueButtonState(ep, index, opts = {}) {
    const inQueue = isInPodcastQueue(ep, index);
    const removeBlocked = inQueue && isCurrentQueueEpisode(ep, opts.currentSongId, opts.queueSongs);
    return {
      inQueue,
      removeBlocked,
      label: inQueue ? QUEUE_IN_LABEL : QUEUE_ADD_LABEL,
      iconName: inQueue ? QUEUE_IN_ICON : QUEUE_ADD_ICON,
      ariaPressed: inQueue,
      ariaDisabled: removeBlocked
    };
  }
  function escapeAttr(value) {
    return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function queueButtonAttrs(ep, index, opts = {}) {
    return queueMarkers(ep, index, opts);
  }
  function queueMarkers(ep, index, opts = {}) {
    const state3 = queueButtonState(ep, index, opts);
    const rawId = ep && ep.songId;
    const songId = rawId == null || rawId === "" ? NaN : Number(rawId);
    const key = episodeKey(ep && ep.feedUrl, ep && ep.guid);
    const bits = [
      `aria-pressed="${state3.ariaPressed ? "true" : "false"}"`,
      `aria-disabled="${state3.ariaDisabled ? "true" : "false"}"`,
      `title="${state3.label}"`
    ];
    if (Number.isFinite(songId)) bits.push(`data-queue-song="${songId}"`);
    if (key) bits.push(`data-queue-key="${escapeAttr(key)}"`);
    if (state3.inQueue) bits.push('data-in-queue="1"');
    return bits.join(" ");
  }
  function repaintQueueButtons(root, index, opts = {}) {
    if (!root || typeof root.querySelectorAll !== "function" || !index) return 0;
    const playingId = opts.currentSongId == null || opts.currentSongId === "" ? null : Number(opts.currentSongId);
    const queueSongs = opts.queueSongs;
    let updated = 0;
    root.querySelectorAll("[data-queue-song], [data-queue-key]").forEach((btn) => {
      const songAttr = btn.getAttribute("data-queue-song");
      const keyAttr = btn.getAttribute("data-queue-key") || "";
      const songId = songAttr != null && songAttr !== "" ? Number(songAttr) : null;
      const inQueue = songId != null && Number.isFinite(songId) && index.ids.has(songId) || !!keyAttr && index.keys.has(keyAttr);
      const epStub = {
        songId: Number.isFinite(songId) ? songId : null,
        feedUrl: keyAttr.includes("::") ? keyAttr.split("::")[0] : "",
        guid: keyAttr.includes("::") ? keyAttr.slice(keyAttr.indexOf("::") + 2) : ""
      };
      let removeBlocked = false;
      if (inQueue && playingId != null && Number.isFinite(playingId)) {
        if (songId != null && Number.isFinite(songId) && songId === playingId) {
          removeBlocked = true;
        } else if (queueSongs) {
          removeBlocked = isCurrentQueueEpisode(epStub, playingId, queueSongs);
        } else if (keyAttr) {
          removeBlocked = false;
        }
      }
      const label = inQueue ? QUEUE_IN_LABEL : QUEUE_ADD_LABEL;
      const iconName = inQueue ? QUEUE_IN_ICON : QUEUE_ADD_ICON;
      btn.setAttribute("aria-pressed", inQueue ? "true" : "false");
      btn.setAttribute("aria-disabled", removeBlocked ? "true" : "false");
      if (inQueue) btn.setAttribute("data-in-queue", "1");
      else btn.removeAttribute("data-in-queue");
      btn.setAttribute("title", label);
      btn.classList.toggle("is-in-queue", inQueue);
      replaceIcon(btn, iconName);
      const span = btn.querySelector("span:not(.ico)");
      if (span) span.textContent = label;
      const full = btn.querySelector(".btn-label-full");
      const short = btn.querySelector(".btn-label-short");
      if (full) full.textContent = label;
      if (short) short.textContent = inQueue ? "\u5DF2\u5728\u5217\u8868" : "\u52A0\u5165\u5217\u8868";
      if (full || short) {
        btn.setAttribute("aria-label", label);
      }
      updated += 1;
    });
    return updated;
  }

  // ui/lib/skipSettings.js
  var CACHE_TTL_MS = 5 * 60 * 1e3;
  var byId = /* @__PURE__ */ new Map();
  var byFeed = /* @__PURE__ */ new Map();
  function primeSkipCache(subscriptionId, intro, outro, now = Date.now()) {
    writeCache(
      { id: subscriptionId, feed: "" },
      trimSecondsFor(intro, 0),
      trimSecondsFor(outro, 0),
      now
    );
  }
  function readEntry(entry, now) {
    if (!entry) return null;
    if (now - entry.at > CACHE_TTL_MS) return null;
    return { intro: entry.intro, outro: entry.outro };
  }
  function readCache(subscriptionId, feedKey, now) {
    const id = String(subscriptionId || "");
    if (id) {
      const hit = readEntry(byId.get(id), now);
      if (hit) return hit;
    }
    if (feedKey) {
      const hit = readEntry(byFeed.get(feedKey), now);
      if (hit) return hit;
    }
    return null;
  }
  function writeCache({ id, feed }, intro, outro, now) {
    const key = String(id || "");
    const entry = { intro, outro, at: now, feed: feed || "" };
    if (key) byId.set(key, entry);
    if (feed) byFeed.set(feed, entry);
  }
  function findLocalSub(ep, ctx, subs) {
    const list = Array.isArray(subs) ? subs : [];
    if (!list.length) return null;
    const subId = ep && ep.subscriptionId || ctx && ctx.subscriptionId || "";
    if (subId) {
      const hit = list.find((s) => s && String(s.id) === String(subId));
      if (hit) return hit;
    }
    const feed = normalizeFeedKey(ctx && ctx.feedUrl || ep && ep.feedUrl || "");
    if (!feed) return null;
    return list.find((s) => s && normalizeFeedKey(s.url) === feed) || null;
  }
  function pairOf(sub) {
    return {
      intro: trimSecondsFor(sub && sub.skipIntroSec, 0),
      outro: trimSecondsFor(sub && sub.skipOutroSec, 0)
    };
  }
  async function fetchPair(subscriptionId, feedUrl) {
    const id = String(subscriptionId || "");
    if (id) {
      try {
        const r = await api.getSubscription(id);
        if (r && r.ok && r.subscription) {
          return {
            ...pairOf(r.subscription),
            id,
            feed: normalizeFeedKey(r.subscription.url) || normalizeFeedKey(feedUrl)
          };
        }
      } catch (_) {
      }
    }
    if (!id && !feedUrl) return null;
    try {
      const r = await api.listSubscriptions();
      if (!r || !r.ok) return null;
      const list = r.subscriptions || [];
      const feed = normalizeFeedKey(feedUrl);
      const hit = (id ? list.find((s) => s && String(s.id) === id) : null) || (feed ? list.find((s) => s && normalizeFeedKey(s.url) === feed) : null);
      if (!hit) return null;
      return {
        ...pairOf(hit),
        id: hit.id,
        feed: normalizeFeedKey(hit.url) || feed
      };
    } catch (_) {
      return null;
    }
  }
  async function resolveSkipSettings(ep, ctx) {
    const now = Date.now();
    const local = findLocalSub(ep, ctx, getData().subs || []);
    if (local) {
      const pair = pairOf(local);
      writeCache({ id: local.id, feed: normalizeFeedKey(local.url) }, pair.intro, pair.outro, now);
      return pair;
    }
    const subId = ep && ep.subscriptionId || ctx && ctx.subscriptionId || "";
    const feedKey = normalizeFeedKey(ctx && ctx.feedUrl || ep && ep.feedUrl || "");
    const cached = readCache(subId, feedKey, now);
    if (cached) return cached;
    const fetched = await fetchPair(subId, feedKey);
    if (fetched) {
      writeCache(fetched, fetched.intro, fetched.outro, now);
      return { intro: fetched.intro, outro: fetched.outro };
    }
    return { intro: 0, outro: 0 };
  }
  function peekSkipSettings(ep, ctx) {
    const local = findLocalSub(ep, ctx, getData().subs || []);
    if (local) return pairOf(local);
    const subId = ep && ep.subscriptionId || ctx && ctx.subscriptionId || "";
    const feedKey = normalizeFeedKey(ctx && ctx.feedUrl || ep && ep.feedUrl || "");
    return readCache(subId, feedKey, Date.now()) || { intro: 0, outro: 0 };
  }

  // ui/lib/queueOptimistic.js
  function createQueueWriteTracker() {
    let gen = 0;
    let pending = 0;
    return {
      /** Take ownership of the queue for a new mutation. */
      begin() {
        gen += 1;
        pending += 1;
        return gen;
      },
      /** Mark a mutation finished. Safe if already idle. */
      end() {
        if (pending > 0) pending -= 1;
      },
      /** True while at least one mutation has begun and not yet ended. */
      isPending() {
        return pending > 0;
      },
      /** True when `token` is still the newest mutation. */
      isCurrent(token) {
        return token === gen;
      },
      current() {
        return gen;
      }
    };
  }
  function snapshotQueue(data2) {
    const songs = data2 && Array.isArray(data2.queueSongs) ? data2.queueSongs : [];
    return { queueSongs: songs.slice(), queueMeta: data2 && data2.queueMeta || null };
  }
  function withoutSongs(songs, songIds) {
    const drop = new Set((songIds || []).map(Number).filter(Number.isFinite));
    return (Array.isArray(songs) ? songs : []).filter((s) => !drop.has(Number(s && s.id)));
  }
  function playedSongs(songs, opts = {}) {
    const liveById = opts.liveById || null;
    return (Array.isArray(songs) ? songs : []).filter((s) => {
      if (!s || typeof s.id !== "number") return false;
      const prog = liveById && Object.prototype.hasOwnProperty.call(liveById, s.id) ? liveById[s.id] : s.progress;
      const epDur = s.duration != null ? s.duration : s.durationSec;
      const healed = effectiveProgress(prog, epDur);
      return !!(healed && healed.completed);
    });
  }
  function rollbackPlan(input) {
    const { before, token, tracker } = input || {};
    if (!tracker || !tracker.isCurrent(token)) return { patch: null, discarded: true };
    return {
      patch: { queueSongs: before && before.queueSongs || [], queueMeta: before && before.queueMeta || null },
      discarded: false
    };
  }
  function shouldApplyQueueResponse(token, tracker) {
    return !!tracker && tracker.isCurrent(token);
  }
  function reorderSongs(songs, orderedIds) {
    const list = Array.isArray(songs) ? songs : [];
    const byId2 = /* @__PURE__ */ new Map();
    for (const song of list) {
      const id = Number(song && song.id);
      if (Number.isFinite(id) && !byId2.has(id)) byId2.set(id, song);
    }
    const next = [];
    const seen = /* @__PURE__ */ new Set();
    for (const raw of Array.isArray(orderedIds) ? orderedIds : []) {
      const id = Number(raw);
      if (!Number.isFinite(id) || seen.has(id)) continue;
      const song = byId2.get(id);
      if (!song) continue;
      next.push(song);
      seen.add(id);
    }
    for (const song of list) {
      const id = Number(song && song.id);
      if (!seen.has(id)) {
        next.push(song);
        if (Number.isFinite(id)) seen.add(id);
      }
    }
    return next;
  }
  function episodeIdentity(ep) {
    const feed = String(ep && ep.feedUrl || "").trim().replace(/\/+$/, "").toLowerCase();
    const guid = String(ep && ep.guid || "").trim();
    if (feed && guid) return `${feed}::${guid}`;
    return String(ep && ep.dedupKey || "").trim();
  }
  function pendingSongId(ep) {
    const key = episodeIdentity(ep) || String(ep && ep.title || "episode");
    return `pending:${key}`;
  }
  function isPendingQueueSong(song) {
    return !!(song && song.pending);
  }
  function sameEpisode(song, ep) {
    if (!song || !ep) return false;
    if (song.id && song.id === pendingSongId(ep)) return true;
    const a = episodeIdentity(song);
    const b = episodeIdentity(ep);
    return !!a && a === b;
  }
  function hasPendingSong(songs, ep) {
    return (Array.isArray(songs) ? songs : []).some(
      (song) => isPendingQueueSong(song) && sameEpisode(song, ep)
    );
  }
  function appendPendingSong(songs, ep) {
    const list = Array.isArray(songs) ? songs.slice() : [];
    if (!ep) return list;
    if (list.some((song) => sameEpisode(song, ep))) return list;
    list.push({
      id: pendingSongId(ep),
      pending: true,
      title: ep.title || "",
      artist: ep.showTitle || "",
      album: ep.showTitle || "",
      coverUrl: ep.coverUrl || null,
      feedUrl: ep.feedUrl || "",
      guid: ep.guid || "",
      duration: ep.durationSec ?? null,
      favorited: !!ep.favorited
    });
    return list;
  }

  // ui/lib/playThrough.js
  var PLAY_THROUGH_LABEL = "\u4ECE\u8FD9\u4E00\u96C6\u63A5\u7740\u542C\uFF0C\u5E76\u6309\u300C\u64AD\u5BA2\u300D\u5217\u8868\u987A\u5E8F\u64AD\u5B8C";
  var PLAY_ONE_LABEL = "\u64AD\u653E\u8FD9\u4E00\u96C6";
  var SET_QUEUE_UNAVAILABLE = "\u5BBF\u4E3B\u4E0D\u652F\u6301\u6574\u8868\u64AD\u653E\u3002\u8BF7\u5728 Songloft \u5BA2\u6237\u7AEF\u5185\u6253\u5F00\u672C\u63D2\u4EF6\uFF0C\u6216\u5347\u7EA7\u5BBF\u4E3B\u540E\u518D\u8BD5\u3002";
  var PLAY_FROM_START_TITLE = "\u4ECE\u5217\u8868\u5F00\u5934\u64AD\u653E";
  var PLAY_FROM_START_MESSAGE = "\u4F1A\u7528\u300C\u64AD\u5BA2\u300D\u5217\u8868\u66FF\u6362\u5F53\u524D\u6B63\u5728\u64AD\u653E\u7684\u5185\u5BB9\uFF0C\u5E76\u4ECE\u7B2C\u4E00\u96C6\u7684\u5F00\u5934\u64AD\u653E\uFF08\u8BE5\u96C6\u82E5\u6709\u6536\u542C\u8FDB\u5EA6\u4E5F\u4F1A\u4ECE\u5934\u5F00\u59CB\uFF0C\u4E0D\u7EED\u64AD\uFF09\u3002\u5217\u8868\u987A\u5E8F\u4E0D\u53D8\uFF0C\u6309\u987A\u5E8F\u64AD\u5230\u672B\u5C3E\u540E\u505C\u6B62\uFF0C\u4E0D\u5FAA\u73AF\u3002";
  var PLAY_FROM_START_OK = "\u5F00\u59CB\u64AD\u653E";
  var SINGLE_MODE_TITLE = "\u6539\u4E3A\u987A\u5E8F\u64AD\u653E\uFF1F";
  var SINGLE_MODE_MESSAGE = "\u5F53\u524D\u4E0D\u662F\u987A\u5E8F\u64AD\u653E\u3002\u6539\u4E3A\u987A\u5E8F\u64AD\u653E\u540E\uFF0C\u4F1A\u6309\u300C\u64AD\u5BA2\u300D\u5217\u8868\u64AD\u5230\u672B\u5C3E\u518D\u505C\u6B62\uFF0C\u4E0D\u5FAA\u73AF\u3002";
  var SINGLE_MODE_OK = "\u6539\u4E3A\u987A\u5E8F\u64AD\u653E";
  function episodeSongId(ep) {
    if (!ep) return null;
    const raw = ep.songId != null && ep.songId !== "" ? ep.songId : ep.id;
    if (raw == null || raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  function playButtonLabel({ isCurrent, phase, pending, fromWaitlist } = {}) {
    if (pending) return "\u6B63\u5728\u52A0\u5165\u2026";
    if (isCurrent && phase === "playing") return "\u6682\u505C";
    if (isCurrent) return "\u7EE7\u7EED";
    return fromWaitlist ? PLAY_THROUGH_LABEL : PLAY_ONE_LABEL;
  }
  function readyQueueSongIds(songs) {
    const ids = [];
    for (const song of Array.isArray(songs) ? songs : []) {
      if (!song || song.pending) continue;
      const id = episodeSongId(song);
      if (id != null) ids.push(id);
    }
    return ids;
  }
  function queueIdsForStart(songs, targetId) {
    const ids = readyQueueSongIds(songs);
    const tid = targetId == null || targetId === "" ? null : Number(targetId);
    if (tid == null || !Number.isFinite(tid)) {
      return { ids, startIndex: 0 };
    }
    const at = ids.indexOf(tid);
    if (at >= 0) return { ids, startIndex: at };
    return { ids: [...ids, tid], startIndex: ids.length };
  }
  function isSinglePlayMode(mode) {
    return mode === "single" || mode === "singlePlay";
  }
  function readPlayMode(state3) {
    if (!state3) return null;
    const mode = state3.play_mode != null ? state3.play_mode : state3.playMode;
    return mode == null || mode === "" ? null : String(mode);
  }

  // ui/lib/playSession.js
  function pickNumber(...values) {
    for (const value of values) {
      if (typeof value === "number" && Number.isFinite(value)) return value;
      if (typeof value === "string" && value.trim() !== "") {
        const n = Number(value);
        if (Number.isFinite(n)) return n;
      }
    }
    return null;
  }
  function pickBoolean(...values) {
    for (const value of values) {
      if (typeof value === "boolean") return value;
    }
    return null;
  }
  function extractQueueIds(state3) {
    if (!state3) return [];
    const raw = state3.queue || state3.songs || state3.song_ids || state3.songIds || state3.playlist && (state3.playlist.songs || state3.playlist.song_ids);
    if (!Array.isArray(raw)) return [];
    const ids = [];
    for (const item of raw) {
      if (typeof item === "number" && Number.isFinite(item)) {
        ids.push(item);
        continue;
      }
      if (item && (item.id != null || item.songId != null)) {
        const n = Number(item.id != null ? item.id : item.songId);
        if (Number.isFinite(n)) ids.push(n);
      }
    }
    return ids;
  }
  function readHostPlayback(state3) {
    if (!state3 || typeof state3 !== "object") {
      return {
        available: false,
        currentId: null,
        currentTime: null,
        isPlaying: null,
        queue: [],
        currentIndex: null,
        sourcePlaylistId: null
      };
    }
    const song = state3.current_song != null ? state3.current_song : state3.currentSong;
    const currentId = song && song.id != null ? pickNumber(song.id) : null;
    return {
      available: true,
      currentId,
      currentTime: pickNumber(state3.current_time, state3.currentTime),
      isPlaying: pickBoolean(state3.is_playing, state3.isPlaying),
      queue: extractQueueIds(state3),
      currentIndex: pickNumber(state3.current_index, state3.currentIndex),
      sourcePlaylistId: pickNumber(state3.source_playlist_id, state3.sourcePlaylistId)
    };
  }
  var REPLACE_PLAYBACK_TITLE = "\u8981\u5207\u6362\u64AD\u653E\u5417\uFF1F";
  var REPLACE_PLAYBACK_OK = "\u64AD\u653E\u8FD9\u4E00\u96C6";
  function replacePlaybackCopy({ targetTitle, currentTitle } = {}) {
    const target = shorten(targetTitle);
    const current = shorten(currentTitle);
    const bits = [];
    if (current) bits.push(`\u73B0\u5728\u6B63\u5728\u64AD\u653E\u300C${current}\u300D\u3002`);
    else bits.push("\u73B0\u5728\u64AD\u653E\u7684\u5185\u5BB9\u4E0D\u662F\u8FD9\u4E00\u96C6\u3002");
    bits.push(
      target ? `\u786E\u5B9A\u540E\u4F1A\u4ECE\u300C${target}\u300D\u5F00\u59CB\u64AD\u653E\uFF0C\u300C\u64AD\u5BA2\u300D\u5217\u8868\u987A\u5E8F\u4FDD\u6301\u4E0D\u53D8\uFF1B\u53D6\u6D88\u5219\u7EE7\u7EED\u542C\u73B0\u5728\u7684\u3002` : "\u786E\u5B9A\u540E\u4F1A\u4ECE\u8FD9\u4E00\u96C6\u5F00\u59CB\u64AD\u653E\uFF0C\u300C\u64AD\u5BA2\u300D\u5217\u8868\u987A\u5E8F\u4FDD\u6301\u4E0D\u53D8\uFF1B\u53D6\u6D88\u5219\u7EE7\u7EED\u542C\u73B0\u5728\u7684\u3002"
    );
    return {
      title: REPLACE_PLAYBACK_TITLE,
      message: bits.join(""),
      okText: REPLACE_PLAYBACK_OK
    };
  }
  function shorten(title, max = 24) {
    const t = String(title || "").trim();
    if (!t) return "";
    return t.length > max ? `${t.slice(0, max)}\u2026` : t;
  }
  function normalizeIds(ids) {
    return (Array.isArray(ids) ? ids : []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
  }
  function startPlan(intendedIds, targetSongId) {
    const ids = normalizeIds(intendedIds);
    const tid = Number(targetSongId);
    if (!Number.isFinite(tid) || tid <= 0) return { ids, startIndex: 0 };
    const at = ids.indexOf(tid);
    if (at >= 0) return { ids, startIndex: at };
    return { ids: [...ids, tid], startIndex: ids.length };
  }
  function isCurrentEpisode(host, targetSongId) {
    if (!host || !host.available || host.currentId == null) return false;
    return Number(host.currentId) === Number(targetSongId);
  }
  function isIdle(host) {
    if (!host || !host.available) return false;
    return host.currentId == null && (!host.queue || host.queue.length === 0) && host.isPlaying !== true;
  }
  function sameSourcePlaylist(host, podcastPlaylistId) {
    if (!host || !host.available) return false;
    const want = Number(podcastPlaylistId);
    if (!Number.isFinite(want) || want <= 0) return false;
    return host.sourcePlaylistId != null && Number(host.sourcePlaylistId) === want;
  }
  function uniqueSongIds(ids) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const raw of ids || []) {
      const id = Number(raw);
      if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  }
  function idsToAppendToLiveQueue({
    host,
    podcastPlaylistId,
    addedSongIds,
    podcastMemberIds
  } = {}) {
    if (!host || !host.available) return [];
    const added = uniqueSongIds(addedSongIds);
    if (!added.length) return [];
    const live = new Set(uniqueSongIds(host.queue));
    const pending = added.filter((id) => !live.has(id));
    if (!pending.length) return [];
    if (!isPodcastSession(host, podcastPlaylistId, podcastMemberIds || [])) return [];
    if (host.currentId == null && live.size === 0) return [];
    return pending;
  }
  function isPodcastSession(host, podcastPlaylistId, podcastMemberIds) {
    if (!host || !host.available) return false;
    if (sameSourcePlaylist(host, podcastPlaylistId)) return true;
    if (host.sourcePlaylistId != null && Number(host.sourcePlaylistId) > 0) {
      return false;
    }
    const members = new Set(uniqueSongIds(podcastMemberIds));
    return host.currentId != null && members.has(Number(host.currentId));
  }
  function startIndexAfterDroppingCurrent(liveIds, nextIds, currentId) {
    const ids = uniqueSongIds(nextIds);
    if (!ids.length) return 0;
    const live = uniqueSongIds(liveIds);
    const at = live.indexOf(Number(currentId));
    if (at >= 0) {
      for (let i = at + 1; i < live.length; i += 1) {
        const j = ids.indexOf(live[i]);
        if (j >= 0) return j;
      }
    }
    return 0;
  }
  function planRebuildLiveQueue({
    host,
    podcastPlaylistId,
    nextIds,
    podcastMemberIds,
    dropCurrentIfMissing = false
  } = {}) {
    if (!host || !host.available) return null;
    if (!isPodcastSession(host, podcastPlaylistId, podcastMemberIds || [])) return null;
    const ids = uniqueSongIds(nextIds);
    if (!ids.length) return { ids: [], startIndex: 0, resumeSec: null };
    const currentId = host.currentId;
    if (currentId == null) return { ids, startIndex: 0, resumeSec: null };
    const startIndex = ids.indexOf(Number(currentId));
    if (startIndex < 0) {
      if (!dropCurrentIfMissing) return null;
      if (host.isPlaying === true) return null;
      return {
        ids,
        startIndex: startIndexAfterDroppingCurrent(host.queue, ids, currentId),
        resumeSec: null
      };
    }
    const resumeSec = host.currentTime != null && Number.isFinite(host.currentTime) && host.currentTime > 2 ? host.currentTime : null;
    return { ids, startIndex, resumeSec };
  }
  function planAdoptHostOrder({ host, podcastPlaylistId, podcastIds } = {}) {
    if (!host || !host.available) return null;
    if (!sameSourcePlaylist(host, podcastPlaylistId)) return null;
    const saved = uniqueSongIds(podcastIds);
    const live = uniqueSongIds(host.queue);
    if (!saved.length || !live.length || saved.length !== live.length) return null;
    const savedSet = new Set(saved);
    if (live.some((id) => !savedSet.has(id))) return null;
    if (saved.every((id, i) => id === live[i])) return null;
    return { nextIds: live };
  }
  function planLiveQueuePatches(liveIds, desiredIds) {
    const live = uniqueSongIds(liveIds);
    const desired = uniqueSongIds(desiredIds);
    if (live.length === desired.length && live.every((id, i) => id === desired[i])) {
      return [];
    }
    if (!desired.length) {
      return live.length ? [{ op: "clear" }] : [];
    }
    const working = live.slice();
    const ops = [];
    const desiredSet = new Set(desired);
    for (let i = working.length - 1; i >= 0; i -= 1) {
      if (!desiredSet.has(working[i])) {
        ops.push({ op: "remove", index: i });
        working.splice(i, 1);
      }
    }
    for (let i = 0; i < desired.length; i += 1) {
      const want = desired[i];
      if (working[i] === want) continue;
      const j = working.indexOf(want);
      if (j < 0) {
        ops.push({ op: "insert", index: i, id: want });
        working.splice(i, 0, want);
      } else if (j !== i) {
        ops.push({ op: "reorder", from: j, to: i });
        const item = working.splice(j, 1)[0];
        working.splice(i, 0, item);
      }
    }
    return ops;
  }
  function decidePlayAction({ host, targetSongId, intendedIds, podcastPlaylistId } = {}) {
    const plan = startPlan(intendedIds, targetSongId);
    const base = { ...plan, playMode: "order" };
    if (!host || !host.available) {
      return { type: "confirm-replace", ...base, reason: "unknown" };
    }
    if (isIdle(host)) {
      return { type: "set-queue", ...base };
    }
    if (isCurrentEpisode(host, targetSongId)) {
      if (host.isPlaying === true) return { type: "noop-playing", ...base };
      if (host.isPlaying === false) return { type: "resume", ...base };
      return { type: "confirm-replace", ...base, reason: "unknown-playing-state" };
    }
    if (host.currentId != null && isPodcastPlaySession(host, podcastPlaylistId, intendedIds)) {
      return { type: "set-queue", ...base };
    }
    return {
      type: "confirm-replace",
      ...base,
      reason: host.currentId != null ? "different-source" : "unknown"
    };
  }
  function isPodcastPlaySession(host, podcastPlaylistId, intendedIds) {
    if (!host || !host.available || host.currentId == null) return false;
    if (sameSourcePlaylist(host, podcastPlaylistId)) return true;
    if (host.sourcePlaylistId != null && Number(host.sourcePlaylistId) > 0) {
      return false;
    }
    const members = uniqueSongIds(intendedIds);
    return members.includes(Number(host.currentId));
  }

  // ui/lib/actions.js
  var recentToasts = /* @__PURE__ */ new Map();
  var TOAST_DEDUPE_MS = 1200;
  var caps = { available: false, hasPlayer: false };
  var lastProgressFlush = 0;
  var PROGRESS_FLUSH_DEDUPE_MS = 4e3;
  var FOREGROUND_FLUSH_INTERVAL_MS = 8e3;
  var lastProgressDedupeKey = "";
  var resyncProgressInFlight = null;
  function setCapabilities(next) {
    caps = next;
  }
  function shortTitle(title, max = 18) {
    const t = String(title || "").trim();
    if (!t) return "\u8BE5\u5355\u96C6";
    return t.length > max ? t.slice(0, max) + "\u2026" : t;
  }
  function notify(text, kind) {
    const msg = String(text == null ? "" : text).trim();
    if (!msg) return;
    const now = Date.now();
    const lastAt = recentToasts.get(msg) || 0;
    if (now - lastAt < TOAST_DEDUPE_MS) return;
    recentToasts.set(msg, now);
    if (recentToasts.size > 40) {
      for (const [key, at] of recentToasts) {
        if (now - at > TOAST_DEDUPE_MS * 4) recentToasts.delete(key);
      }
    }
    toast(msg, kind);
  }
  function progressDedupeKey(feedUrl, guid, positionSec, completed) {
    return String(feedUrl || "") + "\n" + String(guid || "") + "\n" + String(Math.floor(Number(positionSec) || 0)) + "\n" + (completed ? "1" : "0");
  }
  async function flushProgress(opts = {}) {
    const snap = get();
    const cur = snap.current;
    if (!cur || !cur.feedUrl || !cur.guid) return false;
    const hostId = snap.hostSongId;
    if (cur.songId != null && hostId != null && Number(cur.songId) !== Number(hostId)) {
      return false;
    }
    const durationSec = (typeof cur.durationSec === "number" && cur.durationSec > 0 ? cur.durationSec : null) || snap.durationSec;
    const completed = snap.phase === "ended";
    const positionSec = typeof opts.positionSec === "number" && Number.isFinite(opts.positionSec) ? Math.max(0, opts.positionSec) : snap.phase === "playing" ? livePositionSec(snap) : snap.positionSec;
    const key = progressDedupeKey(cur.feedUrl, cur.guid, positionSec, completed);
    const now = Date.now();
    if (opts.force !== true && opts.seek !== true && key === lastProgressDedupeKey && now - lastProgressFlush < PROGRESS_FLUSH_DEDUPE_MS) {
      return false;
    }
    lastProgressFlush = now;
    lastProgressDedupeKey = key;
    try {
      const body = {
        feedUrl: cur.feedUrl,
        guid: cur.guid,
        positionSec,
        durationSec,
        lastSongId: cur.songId || void 0,
        lastPlayedAt: cur.songId ? Date.now() : void 0,
        seek: opts.seek === true
      };
      if (completed) body.completed = true;
      else if (opts.seek === true) body.completed = false;
      await api.saveProgress(body);
      return true;
    } catch (_) {
      return false;
    }
  }
  async function resyncProgressFromHost() {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return;
    }
    if (!caps.available || !caps.hasPlayer) return;
    if (resyncProgressInFlight) return resyncProgressInFlight;
    resyncProgressInFlight = (async () => {
      const before = get();
      const prevId = currentSongId(before);
      const prevPos = before.phase === "playing" ? livePositionSec(before) : before.positionSec;
      const prevDur = before.durationSec;
      const prevCurrent = before.current ? { ...before.current } : null;
      let st;
      try {
        st = await getState();
      } catch (_) {
        return;
      }
      if (!st) return;
      applyHostState(st);
      hydrateCurrentIdentityFromLists();
      const snap = get();
      const nextId = currentSongId(snap);
      if (prevId != null && nextId != null && Number(prevId) !== Number(nextId)) {
        await completePreviousIfNearEnd(prevId, prevCurrent, prevPos, prevDur);
      }
      await flushProgress();
    })();
    try {
      await resyncProgressInFlight;
    } finally {
      resyncProgressInFlight = null;
    }
  }
  function patchQueueSongProgress(songId, positionSec, durationSec) {
    const id = Number(songId);
    if (!Number.isFinite(id) || !(Number(positionSec) > 0)) return;
    const songs = getData().queueSongs || [];
    let changed = false;
    const next = songs.map((s) => {
      if (!s || Number(s.id) !== id) return s;
      changed = true;
      const dur = (typeof durationSec === "number" && durationSec > 0 ? durationSec : null) || s.progress && s.progress.durationSec || s.duration || null;
      return {
        ...s,
        progress: {
          ...s.progress || {},
          positionSec: Number(positionSec),
          durationSec: dur,
          completed: false
        }
      };
    });
    if (changed) {
      patch({ queueSongs: next });
      notifyQueueViews();
    }
  }
  function rememberMapping(songId, feedUrl, guid) {
    if (!songId || !feedUrl || !guid) return;
    api.rememberSongMapping(songId, feedUrl, guid).catch(() => {
    });
  }
  function hydrateCurrentIdentityFromLists() {
    const snap = get();
    const cur = snap.current;
    if (!cur || cur.songId == null) return;
    const id = Number(cur.songId);
    if (!Number.isFinite(id)) return;
    if (cur.feedUrl && cur.guid) {
      if (cur.durationSec != null) return;
    }
    const data2 = getData();
    const pools = [data2.queueSongs, data2.recent, data2.favorites, data2.history];
    for (const list of pools) {
      for (const item of list || []) {
        if (!item) continue;
        const sid = item.id != null ? item.id : item.songId;
        if (Number(sid) !== id) continue;
        const fields = {};
        if (item.feedUrl) fields.feedUrl = item.feedUrl;
        if (item.guid) fields.guid = item.guid;
        const dur = item.durationSec != null ? item.durationSec : item.duration;
        if (typeof dur === "number" && dur > 0) fields.durationSec = dur;
        if (item.subscriptionId) fields.subscriptionId = item.subscriptionId;
        if (item.coverUrl) fields.coverUrl = item.coverUrl;
        if (Object.keys(fields).length) patchCurrent(fields);
        return;
      }
    }
  }
  function shouldAutoRemoveFinished() {
    const settings = getData().settings;
    if (!settings) return false;
    return settings.removeFinishedFromQueue !== false;
  }
  async function autoRemoveFinished(songId) {
    if (!shouldAutoRemoveFinished()) return;
    const id = Number(songId);
    if (!Number.isFinite(id) || id <= 0) return;
    const snap = get();
    if (snap.phase === "playing" && Number(currentSongId(snap)) === id) return;
    const inQueue = (getData().queueSongs || []).some((s) => Number(s && s.id) === id);
    if (!inQueue) return;
    await removeSongs([id], { quiet: true, dropCurrentIfMissing: true }).catch(() => {
    });
  }
  function markQueueSongCompleted(songId) {
    const id = Number(songId);
    if (!Number.isFinite(id) || id <= 0) return;
    const songs = getData().queueSongs || [];
    let changed = false;
    const next = songs.map((s) => {
      if (!s || Number(s.id) !== id) return s;
      if (s.progress && s.progress.completed) return s;
      changed = true;
      return {
        ...s,
        progress: {
          ...s.progress || {},
          completed: true
        }
      };
    });
    if (changed) {
      patch({ queueSongs: next });
      notifyQueueViews();
    }
  }
  async function completePreviousIfNearEnd(prevId, prevCurrent, prevPos, prevDur) {
    if (prevId == null) return;
    const song = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(prevId));
    if (!song) return;
    const pos = Math.max(
      Number(prevPos) || 0,
      song.progress && Number(song.progress.positionSec) || 0
    );
    const epDur = (typeof song.duration === "number" && song.duration > 0 ? song.duration : null) || (typeof song.durationSec === "number" && song.durationSec > 0 ? song.durationSec : null);
    const healed = effectiveProgress(
      {
        ...song.progress || {},
        positionSec: pos,
        durationSec: (typeof prevDur === "number" && prevDur > 0 ? prevDur : null) || song.progress && song.progress.durationSec || null
      },
      epDur
    );
    const dur = healed && healed.durationSec != null ? healed.durationSec : epDur || prevDur;
    if (!isNearEnd(pos, dur)) return;
    const feedUrl = prevCurrent && prevCurrent.feedUrl || song.feedUrl;
    const guid = prevCurrent && prevCurrent.guid || song.guid;
    if (feedUrl && guid) {
      api.saveProgress({
        feedUrl,
        guid,
        positionSec: dur && dur > 0 ? dur : pos,
        durationSec: dur,
        completed: true,
        lastSongId: prevId,
        lastPlayedAt: Date.now()
      }).catch(() => {
      });
    }
    markQueueSongCompleted(prevId);
    void autoRemoveFinished(prevId);
  }
  var lastAutoResumeSongId = null;
  var autoResumeInFlight = null;
  var playEpisodeResumeGuard = null;
  var AUTO_RESUME_RETRY = 5;
  var AUTO_RESUME_GAP_MS = 400;
  var skipOutroFiredFor = null;
  var HOST_PREV_RESTART_FROM_SEC = 8;
  var HOST_PREV_RESTART_TO_SEC = 2.5;
  var HOST_PREV_PROMOTE_HOLD_MS = 5e3;
  var hostPrevPromoteFromId = null;
  var hostPrevPromoteToId = null;
  var hostPrevPromoteAt = 0;
  function queueIdsFromHostState(st) {
    if (!st || typeof st !== "object") return [];
    const raw = st.queue || st.songs || st.song_ids || st.songIds;
    if (!Array.isArray(raw)) return [];
    const ids = [];
    for (const item of raw) {
      if (typeof item === "number" && Number.isFinite(item) && item > 0) {
        ids.push(item);
        continue;
      }
      if (item && typeof item === "object") {
        const n = Number(item.id != null ? item.id : item.songId);
        if (Number.isFinite(n) && n > 0) ids.push(n);
      }
    }
    return ids;
  }
  function previousSongIdInQueue(queue, currentId) {
    const ids = Array.isArray(queue) ? queue : [];
    const cur = Number(currentId);
    if (!Number.isFinite(cur) || cur <= 0) return null;
    let idx = -1;
    for (let i = 0; i < ids.length; i++) {
      if (Number(ids[i]) === cur) idx = i;
    }
    if (idx <= 0) return null;
    const prev = Number(ids[idx - 1]);
    return Number.isFinite(prev) && prev > 0 ? prev : null;
  }
  function hostPrevPromoteActive(now = Date.now()) {
    return hostPrevPromoteFromId != null && hostPrevPromoteToId != null && now - hostPrevPromoteAt >= 0 && now - hostPrevPromoteAt < HOST_PREV_PROMOTE_HOLD_MS;
  }
  async function maybePromoteHostPrevRestart(songId, prevPos, nextPos, st) {
    if (songId == null) return false;
    if (playEpisodeResumeGuard != null) return false;
    if (!(Number(prevPos) >= HOST_PREV_RESTART_FROM_SEC)) return false;
    if (!(Number(nextPos) < HOST_PREV_RESTART_TO_SEC)) return false;
    const now = Date.now();
    if (hostPrevPromoteActive(now) && Number(hostPrevPromoteFromId) === Number(songId)) {
      return false;
    }
    let prev = previousSongIdInQueue(queueIdsFromHostState(st), songId);
    if (prev == null) {
      const fromStore = (getData().queueSongs || []).map((s) => Number(s && s.id)).filter((id) => Number.isFinite(id) && id > 0);
      prev = previousSongIdInQueue(fromStore, songId);
    }
    if (prev == null || Number(prev) === Number(songId)) return false;
    hostPrevPromoteFromId = Number(songId);
    hostPrevPromoteToId = Number(prev);
    hostPrevPromoteAt = now;
    if (Number(lastAutoResumeSongId) === Number(songId)) lastAutoResumeSongId = null;
    try {
      await play(prev);
      return true;
    } catch (_) {
      return false;
    }
  }
  async function maybeHoldHostPrevPromotion(currentId) {
    if (!hostPrevPromoteActive() || currentId == null) return false;
    if (Number(currentId) !== Number(hostPrevPromoteFromId)) return false;
    try {
      await play(hostPrevPromoteToId);
      return true;
    } catch (_) {
      return false;
    }
  }
  async function seekToExplicitSec(songId, sec, ctx, opts = {}) {
    const target = Number(sec);
    if (!Number.isFinite(target) || target < 0) return null;
    const resumeSec = target;
    const retries = opts.retries != null ? opts.retries : 1;
    const gapMs = opts.gapMs != null ? opts.gapMs : 0;
    let landed = false;
    let didSeek = false;
    for (let i = 0; i < retries; i++) {
      if (opts.requireCurrent !== false && Number(currentSongId()) !== Number(songId)) {
        if (retries === 1) return null;
        if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
        try {
          applyHostState(await getState());
        } catch (_) {
        }
        continue;
      }
      if (!didSeek) {
        let seekOk = false;
        try {
          await seek(resumeSec);
          seekOk = true;
        } catch (_) {
        }
        if (!seekOk) {
          if (retries === 1) break;
          if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
          continue;
        }
        didSeek = true;
        holdResumeProgress(songId, resumeSec);
        patchQueueSongProgress(songId, resumeSec, ctx && ctx.durationSec || null);
        const snap = get();
        setPhase(snap.phase === "playing" ? "playing" : snap.phase || "paused", {
          positionSec: resumeSec
        });
        if (retries === 1) {
          landed = true;
          break;
        }
      }
      if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
      try {
        const st = await getState();
        const curId = st && st.current_song && st.current_song.id;
        if (curId != null && Number(curId) !== Number(songId)) continue;
        const t = st && typeof st.current_time === "number" ? st.current_time : 0;
        if (t >= resumeSec - 3) {
          landed = true;
          break;
        }
        if (didSeek && t < 5) didSeek = false;
        else if (didSeek && i === retries - 1) landed = true;
      } catch (_) {
      }
    }
    if (!landed) {
      if (opts.warnOnFail) notify(`\u5DF2\u5F00\u59CB\u64AD\u653E\uFF0C\u4F46\u8DF3\u8F6C\u5230\u8FDB\u5EA6\u5931\u8D25`, "warn");
      return null;
    }
    lastAutoResumeSongId = songId;
    if (ctx && ctx.feedUrl && ctx.guid) {
      api.saveProgress({
        feedUrl: ctx.feedUrl,
        guid: ctx.guid,
        positionSec: resumeSec,
        durationSec: ctx.durationSec || void 0,
        completed: false,
        lastSongId: songId,
        lastPlayedAt: Date.now(),
        seek: true
      }).catch(() => {
      });
    }
    return resumeSec;
  }
  async function seekToResumeBookmark(songId, ep, ctx, opts = {}) {
    const plan = await resolveResumeSeekDetail(ep, songId, ctx);
    const resumeSec = plan.sec;
    if (resumeSec == null) return null;
    const retries = opts.retries != null ? opts.retries : 1;
    const gapMs = opts.gapMs != null ? opts.gapMs : 0;
    let landed = false;
    let didSeek = false;
    for (let i = 0; i < retries; i++) {
      if (opts.requireCurrent !== false && Number(currentSongId()) !== Number(songId)) {
        if (retries === 1) return null;
        if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
        try {
          applyHostState(await getState());
        } catch (_) {
        }
        continue;
      }
      if (!didSeek) {
        let seekOk = false;
        try {
          await seek(resumeSec);
          seekOk = true;
        } catch (_) {
        }
        if (!seekOk) {
          if (retries === 1) break;
          if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
          continue;
        }
        didSeek = true;
        holdResumeProgress(songId, resumeSec);
        patchQueueSongProgress(songId, resumeSec, ctx && ctx.durationSec || null);
        const snap = get();
        setPhase(snap.phase === "playing" ? "playing" : snap.phase || "paused", {
          positionSec: resumeSec
        });
        if (retries === 1) {
          landed = true;
          break;
        }
      }
      if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
      try {
        const st = await getState();
        const curId = st && st.current_song && st.current_song.id;
        if (curId != null && Number(curId) !== Number(songId)) {
          continue;
        }
        const t = st && typeof st.current_time === "number" ? st.current_time : 0;
        if (t >= resumeSec - 3) {
          landed = true;
          break;
        }
        if (didSeek && t < 5) didSeek = false;
        else if (didSeek && i === retries - 1) landed = true;
      } catch (_) {
      }
    }
    if (!landed) {
      if (opts.warnOnFail) {
        notify(`\u5DF2\u5F00\u59CB\u64AD\u653E\uFF0C\u4F46\u8DF3\u8F6C\u5230\u8FDB\u5EA6\u5931\u8D25`, "warn");
      }
      return null;
    }
    lastAutoResumeSongId = songId;
    notify(
      plan.kind === "intro" ? `\u5DF2\u8DF3\u8FC7\u7247\u5934\uFF0C\u4ECE ${fmtSec(resumeSec)} \u5F00\u59CB` : `\u5DF2\u4ECE ${fmtSec(resumeSec)} \u7EE7\u7EED`,
      "ok"
    );
    if (ctx && ctx.feedUrl && ctx.guid) {
      api.saveProgress({
        feedUrl: ctx.feedUrl,
        guid: ctx.guid,
        positionSec: resumeSec,
        durationSec: ctx.durationSec || void 0,
        completed: false,
        lastSongId: songId,
        lastPlayedAt: Date.now(),
        seek: true
      }).catch(() => {
      });
    }
    return resumeSec;
  }
  async function maybeResumeAfterTrackChange(songId) {
    if (songId == null) return;
    const snap0 = get();
    if (snap0.phase === "play_request" || snap0.phase === "preparing") return;
    if (playEpisodeResumeGuard != null) return;
    if (Number(lastAutoResumeSongId) === Number(songId)) return;
    if (Number(autoResumeInFlight) === Number(songId)) return;
    if (hostPrevPromoteActive() && Number(hostPrevPromoteFromId) === Number(songId)) return;
    autoResumeInFlight = songId;
    try {
      await new Promise((r) => setTimeout(r, 500));
      if (Number(currentSongId()) !== Number(songId)) return;
      hydrateCurrentIdentityFromLists();
      const cur = get().current || {};
      const queueSong = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(songId));
      const ctx = {
        feedUrl: cur.feedUrl,
        guid: cur.guid,
        durationSec: cur.durationSec
      };
      const plan = await resolveResumePlan({ progress: null, durationSec: cur.durationSec }, songId, ctx);
      const resumeSec = plan.resumeSec;
      if (resumeSec == null) {
        if (cur.feedUrl && cur.guid || queueSong && queueSong.progress) {
          lastAutoResumeSongId = songId;
        }
        if (plan.finished && ctx.feedUrl && ctx.guid) {
          await clearCompletedForRelisten(songId, ctx.feedUrl, ctx.guid, ctx.durationSec);
        }
        return;
      }
      const landed = await seekToResumeBookmark(songId, { progress: null }, ctx, {
        retries: AUTO_RESUME_RETRY,
        gapMs: AUTO_RESUME_GAP_MS
      });
      if (landed == null && Number(lastAutoResumeSongId) === Number(songId)) {
      }
    } finally {
      if (Number(autoResumeInFlight) === Number(songId)) autoResumeInFlight = null;
    }
  }
  function skipOutroProgressBody({ feedUrl, guid, durationSec, songId }) {
    return {
      feedUrl,
      guid,
      positionSec: durationSec,
      durationSec,
      completed: true,
      lastSongId: songId,
      lastPlayedAt: Date.now()
    };
  }
  async function maybeFireSkipOutro() {
    const snap = get();
    if (snap.phase !== "playing" && snap.phase !== "paused") return;
    const cur = snap.current;
    if (!cur || !cur.feedUrl || !cur.guid) return;
    const songId = currentSongId(snap);
    if (songId == null) return;
    if (cur.songId != null && snap.hostSongId != null && Number(cur.songId) !== Number(snap.hostSongId)) {
      return;
    }
    if (skipOutroFiredFor != null && Number(skipOutroFiredFor) !== Number(songId)) {
      skipOutroFiredFor = null;
    }
    const { skipOutroSec } = peekSkipSettingsFor(cur, cur);
    if (!(skipOutroSec > 0)) return;
    const durationSec = (typeof cur.durationSec === "number" && cur.durationSec > 0 ? cur.durationSec : null) || (typeof snap.durationSec === "number" && snap.durationSec > 0 ? snap.durationSec : null);
    if (!(durationSec > 0)) return;
    const pos = snap.phase === "playing" ? livePositionSec(snap) : snap.positionSec;
    if (skipOutroFiredFor != null && Number(skipOutroFiredFor) === Number(songId) && durationSec - Number(pos) > skipOutroSec) {
      skipOutroFiredFor = null;
    }
    if (!shouldSkipOutro({
      positionSec: pos,
      durationSec,
      skipOutroSec,
      firedSongId: skipOutroFiredFor,
      songId
    })) {
      return;
    }
    skipOutroFiredFor = Number(songId);
    const target = outroSeekSec(durationSec);
    try {
      await seek(target);
    } catch (_) {
    }
    holdResumeProgress(songId, durationSec);
    setPhase("ended", { positionSec: durationSec, durationSec });
    markQueueSongCompleted(songId);
    api.saveProgress(skipOutroProgressBody({
      feedUrl: cur.feedUrl,
      guid: cur.guid,
      durationSec,
      songId
    })).catch(() => {
    });
  }
  function startProgressTracking() {
    if (!caps.available || !caps.hasPlayer) return () => {
    };
    let off = null;
    try {
      off = onStateChange((st) => {
        const before = get();
        const prevId = currentSongId(before);
        const prevPos = before.phase === "playing" ? livePositionSec(before) : before.positionSec;
        const prevDur = before.durationSec;
        const prevCurrent = before.current ? { ...before.current } : null;
        applyHostState(st);
        hydrateCurrentIdentityFromLists();
        const snap = get();
        const nextId = currentSongId(snap);
        const nextPos = typeof st.current_time === "number" ? st.current_time : snap.positionSec;
        if (prevId != null && nextId != null && Number(prevId) === Number(nextId)) {
          void maybePromoteHostPrevRestart(nextId, prevPos, nextPos, st);
        }
        if (nextId != null) void maybeHoldHostPrevPromotion(nextId);
        if (prevId != null && nextId != null && Number(prevId) !== Number(nextId)) {
          skipOutroFiredFor = null;
          void completePreviousIfNearEnd(prevId, prevCurrent, prevPos, prevDur);
          void maybeResumeAfterTrackChange(nextId);
        }
        if (snap.phase === "ended") {
          const endedId = currentSongId(snap);
          markQueueSongCompleted(endedId);
          void autoRemoveFinished(endedId);
        }
        void maybeFireSkipOutro();
        const cur = snap.current;
        if (!cur || !cur.feedUrl || !cur.guid) return;
        if (cur.songId != null && snap.hostSongId != null && Number(cur.songId) !== Number(snap.hostSongId)) {
          return;
        }
        const durationSec = (typeof cur.durationSec === "number" && cur.durationSec > 0 ? cur.durationSec : null) || (typeof st.duration === "number" && st.duration > 0 ? st.duration : null) || snap.durationSec;
        const pos = typeof st.current_time === "number" ? st.current_time : snap.positionSec;
        const completed = snap.phase === "ended";
        const key = progressDedupeKey(cur.feedUrl, cur.guid, pos, completed);
        const now = Date.now();
        if (key === lastProgressDedupeKey && now - lastProgressFlush < PROGRESS_FLUSH_DEDUPE_MS) {
          return;
        }
        lastProgressFlush = now;
        lastProgressDedupeKey = key;
        const body = {
          feedUrl: cur.feedUrl,
          guid: cur.guid,
          positionSec: pos,
          durationSec,
          lastSongId: cur.songId || void 0,
          lastPlayedAt: cur.songId ? Date.now() : void 0
        };
        if (completed) body.completed = true;
        api.saveProgress(body).catch(() => {
        });
      });
    } catch (e) {
      notify("\u65E0\u6CD5\u8BA2\u9605\u64AD\u653E\u72B6\u6001\uFF1A" + e, "warn");
    }
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void resyncProgressFromHost();
      }
    };
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    const flushTimer = setInterval(() => {
      if (typeof document !== "undefined") {
        if (document.visibilityState !== "visible" || document.hidden) return;
      }
      const snap = get();
      if (snap.phase !== "playing") return;
      void flushProgress();
      void maybeFireSkipOutro();
    }, FOREGROUND_FLUSH_INTERVAL_MS);
    return () => {
      try {
        if (off) off();
      } catch (_) {
      }
      if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      clearInterval(flushTimer);
    };
  }
  function isCompleteQueueListing(r) {
    return !!(r && r.ok === true && Array.isArray(r.songs));
  }
  function applyHostQueueListing(r) {
    if (!isCompleteQueueListing(r)) return false;
    patch({
      queueSongs: r.songs,
      queueMeta: { playlistId: r.playlistId, playlistName: r.playlistName }
    });
    repaintQueueButtonsNow();
    notifyQueueViews();
    return true;
  }
  async function reloadQueue() {
    if (queueWrites.isPending()) return getData();
    const token = queueWrites.current();
    try {
      const r = await api.queue();
      if (queueWrites.isPending() || !shouldApplyQueueResponse(token, queueWrites)) {
        return getData();
      }
      if (!r || r.ok === false) {
        notify("\u8BFB\u53D6\u64AD\u653E\u5217\u8868\u5931\u8D25\uFF08\u9700\u5BBF\u4E3B playlists \u6743\u9650\uFF09", "warn");
        return getData();
      }
      if (!Array.isArray(r.songs)) return getData();
      applyHostQueueListing(r);
    } catch (e) {
      if (queueWrites.isPending() || !shouldApplyQueueResponse(token, queueWrites)) {
        return getData();
      }
      notify("\u8BFB\u53D6\u64AD\u653E\u5217\u8868\u5931\u8D25\uFF08\u9700\u5BBF\u4E3B playlists \u6743\u9650\uFF09", "warn");
    }
    return getData();
  }
  var queueRepainters = /* @__PURE__ */ new Set();
  var queueViewListeners = /* @__PURE__ */ new Set();
  function onQueueChange(fn) {
    if (typeof fn !== "function") return () => {
    };
    queueRepainters.add(fn);
    return () => queueRepainters.delete(fn);
  }
  function refreshQueueMembershipButtons() {
    repaintQueueButtonsNow();
  }
  function onQueueViewChange(fn) {
    if (typeof fn !== "function") return () => {
    };
    queueViewListeners.add(fn);
    return () => queueViewListeners.delete(fn);
  }
  function notifyQueueViews() {
    for (const fn of queueViewListeners) {
      try {
        fn();
      } catch (_) {
      }
    }
  }
  var queueRevealers = /* @__PURE__ */ new Set();
  function onEnsureQueueVisible(fn) {
    if (typeof fn !== "function") return () => {
    };
    queueRevealers.add(fn);
    return () => queueRevealers.delete(fn);
  }
  var queueAfterPlayRunner = null;
  function setQueueAfterPlayRunner(fn) {
    queueAfterPlayRunner = typeof fn === "function" ? fn : null;
  }
  async function runQueueAfterPlay(songId) {
    if (typeof queueAfterPlayRunner !== "function") return;
    try {
      await queueAfterPlayRunner(songId);
    } catch (_) {
    }
  }
  async function mirrorPodcastAddsToHostQueue(songIds) {
    const ids = (Array.isArray(songIds) ? songIds : []).map(Number).filter((id) => Number.isFinite(id) && id > 0);
    if (!ids.length || !caps.available || !caps.hasPlayer) return { mirrored: 0 };
    let hostState = null;
    try {
      hostState = await getState();
    } catch (_) {
      return { mirrored: 0 };
    }
    const host = readHostPlayback(hostState);
    const data2 = getData();
    const pending = idsToAppendToLiveQueue({
      host,
      podcastPlaylistId: data2.queueMeta && data2.queueMeta.playlistId,
      addedSongIds: ids,
      podcastMemberIds: (data2.queueSongs || []).map((s) => s && s.id != null ? Number(s.id) : NaN).filter((id) => Number.isFinite(id))
    });
    if (!pending.length) return { mirrored: 0 };
    try {
      await addToHostQueue(pending);
      return { mirrored: pending.length };
    } catch (_) {
      return { mirrored: 0 };
    }
  }
  async function rebuildHostQueueFromPodcastList(opts = {}) {
    if (!caps.available || !caps.hasPlayer || !hasSetQueue() && !hasSilentQueueMutators()) {
      return { rebuilt: false };
    }
    const data2 = getData();
    const playlistId = data2.queueMeta && data2.queueMeta.playlistId;
    const nextIds = (data2.queueSongs || []).map((s) => s && s.id != null ? Number(s.id) : NaN).filter((id) => Number.isFinite(id) && id > 0);
    let hostState = null;
    try {
      hostState = await getState();
    } catch (_) {
      return { rebuilt: false };
    }
    const host = readHostPlayback(hostState);
    const memberIds = host.currentId != null ? [...nextIds, Number(host.currentId)] : nextIds;
    const plan = planRebuildLiveQueue({
      host,
      podcastPlaylistId: playlistId,
      nextIds,
      podcastMemberIds: memberIds,
      dropCurrentIfMissing: opts.dropCurrentIfMissing === true
    });
    if (!plan) return { rebuilt: false };
    const patches = planLiveQueuePatches(host.queue, plan.ids);
    if (!patches.length) return { rebuilt: true };
    if (canApplyLiveQueuePatches(patches)) {
      try {
        const ok = await applyLiveQueuePatches(patches, host.queue.length);
        if (ok) return { rebuilt: true };
      } catch (_) {
      }
    }
    const wasPaused = host.isPlaying === false;
    const mustDropFinishedCurrent = opts.dropCurrentIfMissing === true && host.currentId != null && !plan.ids.includes(Number(host.currentId));
    if (wasPaused && !mustDropFinishedCurrent || !hasSetQueue()) {
      return { rebuilt: false };
    }
    try {
      await replaceQueueAndPlay(plan.ids, plan.startIndex, {
        sourcePlaylistId: playlistId == null ? void 0 : playlistId
      });
      if (plan.resumeSec != null && plan.ids.length) {
        for (let i = 0; i < 4; i += 1) {
          await new Promise((r) => setTimeout(r, i === 0 ? 400 : 350));
          try {
            await seek(plan.resumeSec);
            const st = await getState();
            const t = st && typeof st.current_time === "number" ? st.current_time : st && typeof st.currentTime === "number" ? st.currentTime : 0;
            if (t >= plan.resumeSec - 3) break;
          } catch (_) {
          }
        }
      }
      return { rebuilt: true };
    } catch (_) {
      return { rebuilt: false };
    }
  }
  async function ensureQueueMembershipAfterStart(songId) {
    const gen = beginQueueWrite();
    try {
      const r = await api.queueAddIds([Number(songId)]);
      if (r && r.ok === false) {
        notify(`\u8FD9\u4E00\u96C6\u672A\u80FD\u52A0\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868\uFF1A${r.error || "\u5BBF\u4E3B\u62D2\u7EDD"}`, "warn");
        return;
      }
      await reloadQueueIfCurrent(gen);
      const mirrorIds = Array.isArray(r && r.songIds) && r.songIds.length ? r.songIds : [Number(songId)];
      void mirrorPodcastAddsToHostQueue(mirrorIds);
    } catch (e) {
      notify(`\u8FD9\u4E00\u96C6\u672A\u80FD\u52A0\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868\uFF1A${String(e && e.message || e)}`, "warn");
    } finally {
      queueWrites.end();
    }
  }
  function mergeListPreservingIdentity(prev, next) {
    const prevList = Array.isArray(prev) ? prev : [];
    const nextList = Array.isArray(next) ? next : [];
    const byKey = /* @__PURE__ */ new Map();
    for (const item of prevList) {
      if (!item) continue;
      const k = episodeKey(item.feedUrl, item.guid);
      if (k) byKey.set(k, item);
    }
    return nextList.map((item) => {
      if (!item) return item;
      const k = episodeKey(item.feedUrl, item.guid);
      const old = k ? byKey.get(k) : null;
      if (old) {
        Object.assign(old, item);
        return old;
      }
      return item;
    });
  }
  async function reloadRecent() {
    const home = await api.home();
    if (!home || !home.ok) return getData();
    const prev = getData().recent || [];
    patch({ recent: mergeListPreservingIdentity(prev, home.recent || []) });
    return getData();
  }
  async function reloadSubs() {
    const r = await api.listSubscriptions();
    if (r && r.ok) patch({ subs: r.subscriptions || [] });
    return getData();
  }
  async function reloadFavorites() {
    try {
      const r = await api.favorites();
      if (!r || !r.ok) return getData();
      patch({
        favorites: (r.favorites || []).map((f) => ({
          ...f,
          showTitle: f.showTitle || "",
          hasShowNote: !!f.hasShowNote,
          showNote: f.showNote || null,
          favorited: true
        }))
      });
    } catch (_) {
    }
    return getData();
  }
  async function reloadHistory() {
    try {
      const r = await api.history();
      if (!r || !r.ok) return getData();
      patch({
        history: (r.history || []).map((h) => ({
          ...h,
          // History rows carry the same shape the row renderer expects.
          songId: h.songId,
          durationSec: h.durationSec,
          progress: {
            positionSec: h.positionSec || 0,
            durationSec: h.durationSec || null,
            completed: !!h.completed
          }
        }))
      });
    } catch (_) {
    }
    return getData();
  }
  var onHistoryChange = null;
  function setHistoryChangeHandler(fn) {
    onHistoryChange = fn;
  }
  async function clearPlayHistory() {
    const ok = await uiConfirm({
      title: "\u6E05\u7A7A\u6536\u542C\u5386\u53F2",
      message: "\u5C06\u5220\u9664\u5168\u90E8\u5386\u53F2\u8BB0\u5F55\u3002\u64AD\u653E\u8FDB\u5EA6\u4E0E\u6536\u85CF\u4E0D\u4F1A\u53D7\u5F71\u54CD\u3002",
      okText: "\u6E05\u7A7A",
      danger: true
    });
    if (!ok) return false;
    try {
      await api.clearHistory();
      patch({ history: [] });
      notify("\u5DF2\u6E05\u7A7A\u6536\u542C\u5386\u53F2", "ok");
      return true;
    } catch (e) {
      notify(String(e), "err");
      return false;
    }
  }
  async function removeHistoryItem(entry) {
    try {
      await api.removeHistory(entry.feedUrl, entry.guid);
      patch({
        history: (getData().history || []).filter(
          (h) => !(h.feedUrl === entry.feedUrl && h.guid === entry.guid)
        )
      });
      return true;
    } catch (e) {
      notify(String(e), "err");
      return false;
    }
  }
  async function batchDeleteHistoryItems(entries) {
    const items = (entries || []).map((e) => ({ feedUrl: e.feedUrl, guid: e.guid })).filter((e) => e.feedUrl && e.guid);
    if (!items.length) return false;
    const ok = await uiConfirm({
      title: "\u5220\u9664\u6240\u9009\u5386\u53F2",
      message: `\u5C06\u4ECE\u6536\u542C\u5386\u53F2\u5220\u9664 ${items.length} \u6761\u8BB0\u5F55\u3002\u64AD\u653E\u8FDB\u5EA6\u4E0D\u53D7\u5F71\u54CD\u3002`,
      okText: "\u5220\u9664",
      danger: true
    });
    if (!ok) return false;
    try {
      await api.batchDeleteHistory(items, true);
      const drop = new Set(items.map((i) => `${i.feedUrl}::${i.guid}`));
      patch({
        history: (getData().history || []).filter((h) => !drop.has(`${h.feedUrl}::${h.guid}`))
      });
      notify(`\u5DF2\u5220\u9664 ${items.length} \u6761\u5386\u53F2`, "ok");
      return true;
    } catch (e) {
      notify(String(e), "err");
      return false;
    }
  }
  function episodePayload(ep) {
    return {
      subscriptionId: ep.subscriptionId,
      feedUrl: ep.feedUrl,
      guid: ep.guid,
      dedupKey: ep.dedupKey,
      enclosureUrl: ep.enclosureUrl,
      title: ep.title,
      showTitle: ep.showTitle || "",
      durationSec: ep.durationSec,
      guidSource: ep.guidSource,
      songId: ep.songId,
      coverUrl: ep.coverUrl || null,
      // Keep row/shownote progress so resume seek matches the progress badge.
      progress: ep.progress || null
    };
  }
  function prepareRequestBody(ep, songId) {
    const id = songId != null ? Number(songId) : episodeSongId(ep);
    return {
      subscriptionId: ep.subscriptionId || void 0,
      guid: ep.guid,
      dedupKey: ep.dedupKey,
      enclosureUrl: ep.enclosureUrl,
      feedUrl: ep.feedUrl,
      songId: Number.isFinite(id) && id > 0 ? id : void 0
    };
  }
  function canPrepareEpisode(ep, songId) {
    const id = songId != null ? Number(songId) : episodeSongId(ep);
    return !!(ep && (ep.subscriptionId || ep.feedUrl || Number.isFinite(id) && id > 0));
  }
  async function syncPlayStateAfterRequest(songId) {
    const want = Number(songId);
    for (let i = 0; i < 10; i++) {
      try {
        const st = await getState();
        applyHostState(st);
        const curId = st && st.current_song && st.current_song.id;
        if (curId != null && Number(curId) === want) {
          const snap = get();
          if (["playing", "paused", "ended"].includes(snap.phase)) return true;
          setPhase(st.is_playing ? "playing" : "paused", {
            error: null,
            positionSec: typeof st.current_time === "number" ? st.current_time : 0,
            durationSec: typeof st.duration === "number" && st.duration > 0 ? st.duration : null,
            hostHint: st.is_playing ? null : "\u5DF2\u9009\u4E2D\u5F53\u524D\u96C6\uFF0C\u7B49\u5F85\u51FA\u58F0\u2026"
          });
          return true;
        }
      } catch (_) {
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return false;
  }
  async function skipSettingsFor(ep, ctx) {
    const pair = await resolveSkipSettings(ep, ctx);
    return { skipIntroSec: pair.intro, skipOutroSec: pair.outro };
  }
  function peekSkipSettingsFor(ep, ctx) {
    const pair = peekSkipSettings(ep, ctx);
    return { skipIntroSec: pair.intro, skipOutroSec: pair.outro };
  }
  async function resolveResumeSeekDetail(ep, songId, ctx) {
    const queueSong = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(songId));
    const candidates = [];
    if (ep && ep.progress) candidates.push(ep.progress);
    if (queueSong && queueSong.progress) candidates.push(queueSong.progress);
    if (ctx.feedUrl && ctx.guid && api.getProgressOne) {
      try {
        const r = await api.getProgressOne(ctx.feedUrl, ctx.guid);
        if (r && r.ok && r.progress) candidates.push(r.progress);
      } catch (_) {
      }
    }
    const dur = ctx && ctx.durationSec || ep && ep.durationSec || queueSong && (queueSong.durationSec != null ? queueSong.durationSec : queueSong.duration) || null;
    let best = null;
    for (const prog of candidates) {
      const sec2 = resumeSeekSec(prog, dur || prog && prog.durationSec || null);
      if (sec2 != null && (best == null || sec2 > best)) best = sec2;
    }
    const { skipIntroSec } = await skipSettingsFor(ep, ctx);
    const sec = applyIntroSkip(best, skipIntroSec, dur);
    if (sec == null) return { sec: null, kind: null };
    if (best != null) return { sec, kind: "bookmark" };
    return { sec, kind: "intro" };
  }
  async function resolveResumePlan(ep, songId, ctx) {
    const queueSong = (getData().queueSongs || []).find((s) => Number(s && s.id) === Number(songId));
    const candidates = [];
    if (ep && ep.progress) candidates.push(ep.progress);
    if (queueSong && queueSong.progress) candidates.push(queueSong.progress);
    let serverKnown = false;
    if (ctx && ctx.feedUrl && ctx.guid && api.getProgressOne) {
      try {
        const r = await api.getProgressOne(ctx.feedUrl, ctx.guid);
        serverKnown = true;
        if (r && r.ok && r.progress) candidates.push(r.progress);
      } catch (_) {
      }
    }
    const dur = ctx && ctx.durationSec || ep && ep.durationSec || queueSong && (queueSong.durationSec != null ? queueSong.durationSec : queueSong.duration) || null;
    let best = null;
    let finished = false;
    for (const prog of candidates) {
      const d = dur || prog && prog.durationSec || null;
      const sec = resumeSeekSec(prog, d);
      if (sec != null && (best == null || sec > best)) best = sec;
      const healed = effectiveProgress(prog, d);
      if (healed && (healed.completed || isNearEnd(healed.positionSec, healed.durationSec))) {
        finished = true;
      }
    }
    const { skipIntroSec } = await skipSettingsFor(ep, ctx);
    return {
      resumeSec: applyIntroSkip(best, skipIntroSec, dur),
      finished,
      known: candidates.length > 0 || serverKnown
    };
  }
  function patchQueueSongRelisten(songId) {
    const id = Number(songId);
    if (!Number.isFinite(id)) return;
    const songs = getData().queueSongs || [];
    let changed = false;
    const next = songs.map((s) => {
      if (!s || Number(s.id) !== id || !s.progress) return s;
      changed = true;
      return { ...s, progress: { ...s.progress, positionSec: 0, completed: false } };
    });
    if (changed) {
      patch({ queueSongs: next });
      notifyQueueViews();
    }
  }
  async function clearCompletedForRelisten(songId, feedUrl, guid, durationSec) {
    if (!feedUrl || !guid) return false;
    const body = {
      feedUrl,
      guid,
      positionSec: 0,
      completed: false,
      seek: true,
      lastSongId: songId || void 0,
      lastPlayedAt: Date.now()
    };
    if (typeof durationSec === "number" && durationSec > 0) body.durationSec = durationSec;
    try {
      await api.saveProgress(body);
    } catch (_) {
      return false;
    }
    patchQueueSongRelisten(songId);
    return true;
  }
  async function confirmReplacePlayback(targetTitle, currentTitle) {
    const copy = replacePlaybackCopy({ targetTitle, currentTitle });
    return uiConfirm({
      title: copy.title,
      message: copy.message,
      okText: copy.okText
    });
  }
  async function ensureSequentialPlayMode() {
    let st;
    try {
      st = await getState();
    } catch {
      return true;
    }
    if (!isSinglePlayMode(readPlayMode(st))) return true;
    const ok = await uiConfirm({
      title: SINGLE_MODE_TITLE,
      message: SINGLE_MODE_MESSAGE,
      okText: SINGLE_MODE_OK
    });
    if (!ok) return false;
    try {
      await setPlayMode("order");
    } catch (e) {
      notify(String(e && e.message || e), "err");
    }
    return true;
  }
  async function playEpisode(ep, opts = {}) {
    if (!caps.available || !caps.hasPlayer) {
      notify("\u5BBF\u4E3B\u64AD\u653E\u5668\u4E0D\u53EF\u7528", "warn");
      return;
    }
    if (!hasSetQueue()) {
      notify(SET_QUEUE_UNAVAILABLE, "err");
      return;
    }
    let songId = episodeSongId(ep);
    const ctx = {
      subscriptionId: ep.subscriptionId || "",
      feedUrl: ep.feedUrl || "",
      guid: ep.guid || "",
      title: ep.title || "",
      showTitle: ep.showTitle || "",
      songId: songId || null,
      durationSec: ep.durationSec || null,
      guidSource: ep.guidSource || "rss",
      coverUrl: ep.coverUrl || null
    };
    try {
      if (!songId || opts.forcePrepare) {
        if (!canPrepareEpisode(ep, songId)) {
          notify("\u7F3A\u5C11\u8BA2\u9605\u4FE1\u606F\uFF0C\u65E0\u6CD5\u51C6\u5907\u97F3\u9891", "err");
          return;
        }
        beginPrepare(ctx);
        const prep = await api.prepare(prepareRequestBody(ep, songId));
        if (!prep.ok) {
          prepareFailed(prep.error || "\u51C6\u5907\u97F3\u9891\u5931\u8D25");
          notify(prep.error || "\u51C6\u5907\u97F3\u9891\u5931\u8D25", "err");
          return;
        }
        songId = prep.songId;
        ctx.songId = songId;
      }
      const queueSongs = getData().queueSongs || [];
      const queueMeta = getData().queueMeta || null;
      const plan = queueIdsForStart(queueSongs, songId);
      const intendedIds = plan.ids;
      if (!intendedIds.length) {
        notify("\u6CA1\u6709\u53EF\u64AD\u653E\u7684\u5185\u5BB9", "warn");
        return;
      }
      let hostState = null;
      try {
        hostState = await getState();
      } catch (_) {
        hostState = null;
      }
      const decision = decidePlayAction({
        host: readHostPlayback(hostState),
        targetSongId: songId,
        intendedIds,
        podcastPlaylistId: queueMeta ? queueMeta.playlistId : null
      });
      if (decision.type === "noop-playing") {
        notify("\u6B63\u5728\u64AD\u653E\u8FD9\u4E00\u96C6\uFF0C\u65E0\u9700\u91CD\u65B0\u5F00\u59CB", "ok");
        return;
      }
      if (decision.type === "resume") {
        await play();
        try {
          applyHostState(await getState());
        } catch (_) {
        }
        const resumed = await seekToResumeBookmark(songId, ep, ctx, {
          retries: AUTO_RESUME_RETRY,
          gapMs: AUTO_RESUME_GAP_MS
        });
        if (resumed == null) notify("\u7EE7\u7EED\u64AD\u653E\u5F53\u524D\u5355\u96C6", "ok");
        return;
      }
      if (decision.type === "confirm-replace") {
        const playing = get().current || {};
        const ok2 = await confirmReplacePlayback(ctx.title, playing.title);
        if (!ok2) return;
      }
      const modeOk = await ensureSequentialPlayMode();
      if (modeOk === false) return;
      const orderIds = decision.ids;
      const startIndex = decision.startIndex;
      const playlistId = queueMeta ? queueMeta.playlistId : null;
      const wasMember = queueSongs.some((s) => episodeSongId(s) === Number(songId));
      beginPlayRequest({ ...ctx, songId });
      playEpisodeResumeGuard = songId;
      try {
        await replaceQueueAndPlay(orderIds, startIndex, {
          sourcePlaylistId: playlistId == null ? void 0 : playlistId
        });
      } catch (e) {
        playEpisodeResumeGuard = null;
        playFailed(String(e && e.message || e));
        notify(`\u64AD\u653E\u8BF7\u6C42\u5931\u8D25\uFF1A${String(e && e.message || e)}\u3002\u5217\u8868\u987A\u5E8F\u672A\u6539\u3002`, "err");
        return;
      }
      try {
        await setPlayMode("order");
      } catch (_) {
      }
      notify(`\u6B63\u5728\u64AD\u653E\u300C${ctx.title || "\u5F53\u524D\u5355\u96C6"}\u300D\uFF0C\u6309\u300C\u64AD\u5BA2\u300D\u5217\u8868\u987A\u5E8F\u5F80\u4E0B\u64AD`, "ok");
      void runQueueAfterPlay(songId);
      if (!wasMember) void ensureQueueMembershipAfterStart(songId);
      const ok = await syncPlayStateAfterRequest(songId);
      if (!ok) {
        playEpisodeResumeGuard = null;
        playFailed("\u64AD\u653E\u672A\u786E\u8BA4\u6210\u529F\uFF08\u5BBF\u4E3B\u672A\u56DE\u62A5\u8BE5\u66F2\u72B6\u6001\uFF09");
        notify("\u64AD\u653E\u672A\u786E\u8BA4\u6210\u529F\u3002\u8BF7\u786E\u8BA4\u5728 Songloft \u5BA2\u6237\u7AEF\u5185\u6253\u5F00\u3002", "err");
        return;
      }
      const startAt = opts.startAtSec != null && Number.isFinite(Number(opts.startAtSec)) ? Math.max(0, Number(opts.startAtSec)) : null;
      let resumeSec = null;
      try {
        if (startAt != null) {
          resumeSec = await seekToExplicitSec(songId, startAt, ctx, {
            retries: AUTO_RESUME_RETRY,
            gapMs: AUTO_RESUME_GAP_MS,
            warnOnFail: true
          });
        } else {
          resumeSec = await seekToResumeBookmark(songId, ep, ctx, {
            retries: AUTO_RESUME_RETRY,
            gapMs: AUTO_RESUME_GAP_MS,
            warnOnFail: true
          });
        }
      } finally {
        if (Number(playEpisodeResumeGuard) === Number(songId)) playEpisodeResumeGuard = null;
      }
      if (resumeSec == null && startAt == null) {
        void maybeResumeAfterTrackChange(songId);
      }
      if (ctx.feedUrl && ctx.guid) {
        rememberMapping(songId, ctx.feedUrl, ctx.guid);
        if (resumeSec == null && startAt == null) {
          const plan2 = await resolveResumePlan(ep, songId, ctx);
          const cleared = plan2.resumeSec == null && plan2.finished ? await clearCompletedForRelisten(songId, ctx.feedUrl, ctx.guid, ctx.durationSec) : false;
          if (!cleared) {
            api.saveProgress({
              feedUrl: ctx.feedUrl,
              guid: ctx.guid,
              lastSongId: songId,
              lastPlayedAt: Date.now()
            }).catch(() => {
            });
          }
        }
        api.recordHistory({
          feedUrl: ctx.feedUrl,
          guid: ctx.guid,
          title: ctx.title,
          showTitle: ctx.showTitle,
          coverUrl: ctx.coverUrl,
          durationSec: ctx.durationSec || null,
          songId,
          subscriptionId: ctx.subscriptionId,
          dedupKey: ep.dedupKey || ""
        }).then(() => {
          if (document.querySelector("#tab-history:not(.hidden)")) {
            reloadHistory().then(() => {
              if (typeof onHistoryChange === "function") onHistoryChange();
            });
          }
        }).catch(() => {
        });
      }
    } catch (e) {
      playFailed(String(e && e.message || e));
      notify(String(e && e.message || e), "err");
    }
  }
  async function addToQueue(ep, btn, opts = {}) {
    const quiet = !!opts.quiet;
    const data2 = getData();
    const index = buildQueueIndex(data2.queueSongs);
    if (isInPodcastQueue(ep, index)) {
      if (!quiet) notify(`\u300A${shortTitle(ep.title)}\u300B\u5DF2\u7ECF\u5728\u300C\u64AD\u5BA2\u300D\u5217\u8868\u91CC`, "warn");
      return { ok: true, already: true };
    }
    if (hasPendingSong(data2.queueSongs, ep)) {
      if (!quiet) {
        notify(`\u6B63\u5728\u52A0\u5165\u300A${shortTitle(ep.title)}\u300B\u2026`, "muted");
      }
      return { ok: false, pending: true };
    }
    if (btn) {
      btn.setAttribute("aria-busy", "true");
      btn.disabled = true;
    }
    const gen = beginQueueWrite();
    const before = snapshotQueue(data2);
    patch({
      queueSongs: appendPendingSong(before.queueSongs, ep),
      queueMeta: before.queueMeta
    });
    notifyQueueViews();
    try {
      const songId = episodeSongId(ep);
      const r = await api.queueAdd({
        subscriptionId: ep.subscriptionId || "",
        guid: ep.guid,
        dedupKey: ep.dedupKey,
        enclosureUrl: ep.enclosureUrl,
        feedUrl: ep.feedUrl,
        songId: songId || void 0
      });
      if (!r.ok) {
        rollbackQueue(before, gen);
        notify(r.error || "\u52A0\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868\u5931\u8D25\uFF08\u51C6\u5907\u97F3\u9891\uFF09", "err");
        return { ok: false };
      }
      if (!quiet) {
        const bits = [];
        if (r.added > 0) bits.push(`\u5DF2\u5C06\u300A${shortTitle(ep.title)}\u300B\u52A0\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868\u672B\u5C3E`);
        else if (r.skipped > 0) bits.push(`\u300A${shortTitle(ep.title)}\u300B\u5DF2\u7ECF\u5728\u300C\u64AD\u5BA2\u300D\u5217\u8868\u91CC`);
        else bits.push("\u672A\u80FD\u52A0\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868");
        notify(bits.join(""), r.added > 0 ? "ok" : "warn");
      }
      await reloadQueueIfCurrent(gen);
      if ((r.added || 0) > 0) {
        const mirrorIds = Array.isArray(r.songIds) && r.songIds.length ? r.songIds : episodeSongId(ep) ? [episodeSongId(ep)] : [];
        void mirrorPodcastAddsToHostQueue(mirrorIds);
      }
      return { ok: true, already: (r.skipped || 0) > 0, added: (r.added || 0) > 0 };
    } catch (e) {
      rollbackQueue(before, gen);
      notify(String(e && e.message || e), "err");
      return { ok: false };
    } finally {
      queueWrites.end();
      if (btn) {
        btn.removeAttribute("aria-busy");
        btn.disabled = false;
      }
    }
  }
  async function removeFromPodcastQueue(ep, btn, opts = {}) {
    const quiet = !!opts.quiet;
    const data2 = getData();
    const songId = resolveQueueSongId(ep, data2.queueSongs);
    if (songId == null) {
      if (!quiet) notify("\u627E\u4E0D\u5230\u5217\u8868\u4E2D\u7684\u8FD9\u4E00\u96C6", "warn");
      return { ok: false, missing: true };
    }
    const playingId = currentSongId();
    if (playingId != null && Number(playingId) === Number(songId)) {
      if (!quiet) {
        notify(`\u300A${shortTitle(ep.title)}\u300B\u6B63\u5728\u64AD\u653E\uFF0C\u4E0D\u80FD\u79FB\u51FA\u300C\u64AD\u5BA2\u300D\u5217\u8868`, "warn");
      }
      return { ok: false, blocked: true };
    }
    if (btn) {
      btn.setAttribute("aria-busy", "true");
      btn.disabled = true;
    }
    try {
      const r = await removeSongs([songId], {
        quiet,
        message: `\u5DF2\u5C06\u300A${shortTitle(ep.title)}\u300B\u79FB\u51FA\u300C\u64AD\u5BA2\u300D\u5217\u8868`
      });
      return { ...r, removed: !!(r && r.ok) };
    } finally {
      if (btn) {
        btn.removeAttribute("aria-busy");
        btn.disabled = false;
      }
    }
  }
  async function toggleQueueMembership(ep, btn, opts = {}) {
    const data2 = getData();
    const index = buildQueueIndex(data2.queueSongs);
    if (isInPodcastQueue(ep, index)) {
      return removeFromPodcastQueue(ep, btn, opts);
    }
    return addToQueue(ep, btn, opts);
  }
  function syncFavoritedInStore(feedUrl, guid, favorited) {
    const key = episodeKey(feedUrl, guid);
    if (!key) return;
    const data2 = getData();
    const next = {};
    for (const name of ["recent", "history", "episodes", "queueSongs"]) {
      const list = data2[name];
      if (!Array.isArray(list) || !list.length) continue;
      let changed = false;
      const mapped = list.map((item) => {
        if (!item || episodeKey(item.feedUrl, item.guid) !== key) return item;
        if (!!item.favorited === !!favorited) return item;
        changed = true;
        return { ...item, favorited: !!favorited };
      });
      if (changed) next[name] = mapped;
    }
    const favs = data2.favorites;
    if (Array.isArray(favs)) {
      if (!favorited) {
        const filtered3 = favs.filter((item) => !item || episodeKey(item.feedUrl, item.guid) !== key);
        if (filtered3.length !== favs.length) next.favorites = filtered3;
      } else if (!favs.some((item) => item && episodeKey(item.feedUrl, item.guid) === key)) {
        next.favorites = [{ feedUrl, guid, favorited: true }, ...favs];
      }
    }
    if (Object.keys(next).length) patch(next);
  }
  function paintFavoriteButtons(feedUrl, guid, favorited, btn) {
    const pressed = favorited ? "true" : "false";
    if (btn) btn.setAttribute("aria-pressed", pressed);
    const key = episodeKey(feedUrl, guid);
    if (!key) return;
    document.querySelectorAll("[data-row]").forEach((row) => {
      if (episodeKey(row.getAttribute("data-feed"), row.getAttribute("data-guid")) !== key) return;
      const fav = row.querySelector('[data-act="fav"]');
      if (fav) fav.setAttribute("aria-pressed", pressed);
    });
    const footFav = document.querySelector("#appModalFoot [data-shownote-fav]");
    if (footFav) footFav.setAttribute("aria-pressed", pressed);
  }
  async function toggleFavorite(ep, btn) {
    if (!ep.feedUrl || !ep.guid) {
      notify("\u7F3A\u5C11\u5267\u96C6\u8EAB\u4EFD\uFF0C\u65E0\u6CD5\u6536\u85CF", "warn");
      return { ok: false, missing: true };
    }
    try {
      const r = await api.toggleFavorite({
        feedUrl: ep.feedUrl,
        guid: ep.guid,
        title: ep.title,
        showTitle: ep.showTitle || "",
        coverUrl: ep.coverUrl || null,
        dedupKey: ep.dedupKey || "",
        subscriptionId: ep.subscriptionId || "",
        durationSec: ep.durationSec ?? null
      });
      if (!r.ok) {
        notify(r.error || "\u6536\u85CF\u5931\u8D25", "err");
        return { ok: false, error: r.error };
      }
      const favorited = !!r.favorited;
      ep.favorited = favorited;
      syncFavoritedInStore(ep.feedUrl, ep.guid, favorited);
      paintFavoriteButtons(ep.feedUrl, ep.guid, favorited, btn);
      notify(favorited ? "\u5DF2\u6536\u85CF" : "\u5DF2\u53D6\u6D88\u6536\u85CF", "ok");
      await reloadFavorites();
      return { ok: true, favorited };
    } catch (e) {
      notify(String(e), "err");
      return { ok: false, error: String(e) };
    }
  }
  function pluginPageUrl(entryPath) {
    try {
      const { origin } = window.location;
      return `${origin}/api/v1/jsplugin/${encodeURIComponent(entryPath)}/`;
    } catch (_) {
      return null;
    }
  }
  function castUnavailableDialog(reason, errorText) {
    const offline = reason === "miot_device_offline";
    const noDevice = reason === "miot_no_device";
    const miotUrl = pluginPageUrl("miot");
    let body;
    if (offline) {
      body = `<p>${escapeHtml(errorText || "\u97F3\u7BB1\u5F53\u524D\u79BB\u7EBF\u3002")}</p><p>\u97F3\u7BB1\u79BB\u7EBF\u65F6\u65E0\u6CD5\u63A5\u6536\u64AD\u653E\u6307\u4EE4\u3002\u8BF7\u786E\u8BA4\u5B83\u5DF2\u901A\u7535\u3001\u8FDE\u4E0A\u540C\u4E00\u7F51\u7EDC\uFF0C\u7136\u540E\u5728\u5C0F\u7231 App \u6216\u300C\u667A\u80FD\u97F3\u7BB1\u300D\u63D2\u4EF6\u9875\u770B\u5230\u300C\u5728\u7EBF\u300D\u540E\u518D\u8BD5\u3002</p>`;
    } else if (noDevice) {
      body = `<p>\u300C\u667A\u80FD\u97F3\u7BB1\u300D\u63D2\u4EF6\u91CC\u8FD8\u6CA1\u8BFB\u5230\u8BBE\u5907\u3002</p><p>\u8BF7\u6253\u5F00\u63D2\u4EF6\u9875\uFF0C\u767B\u5F55\u5C0F\u7C73\u8D26\u53F7\uFF1B\u8BBE\u5907\u51FA\u73B0\u5728\u5217\u8868\u540E\uFF0C\u70B9\u4E00\u4E0B\u9009\u4E2D\u5B83\u3002</p>` + (errorText ? `<p class="muted">${escapeHtml(errorText)}</p>` : "");
    } else {
      body = `<p>\u6295\u653E\u901A\u8FC7\u300C\u667A\u80FD\u97F3\u7BB1\u300D\u63D2\u4EF6\uFF08entryPath <code>miot</code>\uFF09\u8BA9\u5C0F\u7231\u97F3\u7BB1\u64AD\u653E\u300C\u64AD\u5BA2\u300D\u6B4C\u5355\u3002</p><p class="muted">\u8BF7\u5148\u5728 Songloft \u7684\u63D2\u4EF6\u5E02\u573A\u5B89\u88C5\uFF0C\u5E76\u786E\u8BA4\u8BE5\u63D2\u4EF6\u5DF2\u542F\u7528\u3002</p>` + (errorText ? `<p class="muted">${escapeHtml(errorText)}</p>` : "");
    }
    return openModal({
      title: offline ? "\u97F3\u7BB1\u79BB\u7EBF" : noDevice ? "\u6CA1\u6709\u53EF\u7528\u8BBE\u5907" : "\u9700\u8981\u300C\u667A\u80FD\u97F3\u7BB1\u300D\u63D2\u4EF6",
      body,
      size: "default",
      actions: [
        ...miotUrl ? [
          {
            label: "\u6253\u5F00\u63D2\u4EF6\u9875",
            kind: "primary",
            iconName: "speaker",
            close: false,
            onClick: () => {
              const opened = window.open(miotUrl, "_blank", "noopener");
              if (!opened) {
                notify(`\u8BF7\u624B\u52A8\u6253\u5F00\uFF1A${miotUrl}`, "warn");
              }
              return false;
            }
          }
        ] : [],
        {
          label: "\u53BB\u8BBE\u7F6E",
          kind: "tonal",
          close: false,
          onClick: () => {
            closeModal();
            const btn = document.querySelector('.nav button[data-tab="settings"]');
            if (btn) btn.click();
            return false;
          }
        },
        { label: "\u77E5\u9053\u4E86", kind: "ghost", close: true }
      ]
    });
  }
  async function castToSpeaker(songId, opts = {}) {
    let id = songId;
    try {
      if (opts.prepareIfMissing) {
        const ep = opts.prepareIfMissing;
        if (!canPrepareEpisode(ep, id)) {
          if (id == null) {
            notify("\u8BE5\u96C6\u5C1A\u672A\u5165\u5E93\uFF0C\u65E0\u6CD5\u6295\u653E", "warn");
            return;
          }
        } else {
          const prep = await api.prepare(prepareRequestBody(ep, id));
          if (!prep.ok) {
            notify(prep.error || "\u51C6\u5907\u97F3\u9891\u5931\u8D25", "err");
            return;
          }
          id = prep.songId;
        }
      }
      if (id == null) {
        notify("\u6CA1\u6709\u53EF\u6295\u653E\u7684\u5355\u96C6", "warn");
        return;
      }
      const plan = resolveSpeakerCastPlan({
        songId: id,
        forceSingle: opts.forceSingle,
        queueSongs: getData().queueSongs
      });
      if (!plan) {
        notify("\u6CA1\u6709\u53EF\u6295\u653E\u7684\u5355\u96C6", "warn");
        return;
      }
      await castQueueToSpeaker({
        deviceId: opts.deviceId,
        songIds: plan.songIds,
        songId: plan.songId
      });
    } catch (e) {
      notify(String(e && e.message || e), "err");
    }
  }
  async function castQueueToSpeaker(opts = {}) {
    const data2 = getData();
    let songIds = (Array.isArray(opts.songIds) && opts.songIds.length ? opts.songIds : (data2.queueSongs || []).map((s) => s && s.id)).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
    const songId = Number.isFinite(Number(opts.songId)) && Number(opts.songId) > 0 ? Number(opts.songId) : songIds[0];
    if (!songIds.length && Number.isFinite(songId) && songId > 0) {
      songIds = [songId];
    }
    if (!songIds.length) {
      notify("\u300C\u64AD\u5BA2\u300D\u5217\u8868\u4E3A\u7A7A\uFF0C\u8BF7\u5148\u9009\u62E9\u4E00\u96C6\u518D\u6295\u653E", "warn");
      return;
    }
    try {
      notify("\u6B63\u5728\u4ECE\u8FD9\u4E00\u96C6\u6295\u653E\u5230\u97F3\u7BB1\u2026", "muted");
      const r = await api.castMiotPlaylist({
        deviceId: opts.deviceId,
        songIds,
        songId
      });
      if (r && r.ok) {
        notify(
          `\u5DF2\u6295\u653E\u5230${r.deviceName ? `\u300C${r.deviceName}\u300D` : "\u5C0F\u7231\u97F3\u7BB1"}\uFF1A\u4ECE\u8FD9\u4E00\u96C6\u6309\u300C\u64AD\u5BA2\u300D\u5217\u8868\u987A\u5E8F\u64AD\u653E`,
          "ok"
        );
        await reloadQueue();
        return;
      }
      if (r && (r.reason === "miot_unavailable" || r.reason === "miot_no_device" || r.reason === "miot_device_offline")) {
        clearToast();
        await castUnavailableDialog(r.reason, r.error);
        return;
      }
      const addedNote = r && r.orderChanged === false && r.added ? "\u8FD9\u4E00\u96C6\u5DF2\u8FFD\u52A0\u5230\u300C\u64AD\u5BA2\u300D\u5217\u8868\u672B\u5C3E\u3002" : "";
      notify(`${r && r.error || "\u6295\u653E\u5931\u8D25"} \u300C\u64AD\u5BA2\u300D\u5217\u8868\u987A\u5E8F\u672A\u6539\u53D8\u3002${addedNote}`.trim(), "err");
      if (r && r.added) reloadQueue().catch(() => {
      });
    } catch (e) {
      notify(
        `\u6295\u653E\u5931\u8D25\uFF1A${String(e && e.message || e)}\u3002\u300C\u64AD\u5BA2\u300D\u5217\u8868\u987A\u5E8F\u672A\u6539\u53D8\u3002`,
        "err"
      );
    }
  }
  var queueWrites = createQueueWriteTracker();
  function beginQueueWrite() {
    return queueWrites.begin();
  }
  function isStaleQueueWrite(gen) {
    return !queueWrites.isCurrent(gen);
  }
  function repaintQueueButtonsNow() {
    const data2 = getData();
    const index = buildQueueIndex(data2.queueSongs);
    const opts = {
      currentSongId: currentSongId(),
      queueSongs: data2.queueSongs
    };
    for (const fn of queueRepainters) {
      try {
        fn(index, opts);
      } catch (_) {
      }
    }
  }
  async function reloadQueueIfCurrent(gen) {
    if (isStaleQueueWrite(gen)) return;
    try {
      const r = await api.queue();
      if (!shouldApplyQueueResponse(gen, queueWrites)) return;
      if (!isCompleteQueueListing(r)) return;
      applyHostQueueListing(r);
    } catch (_) {
    }
  }
  function rollbackQueue(before, gen) {
    const plan = rollbackPlan({ before, token: gen, tracker: queueWrites });
    if (!plan.patch) return false;
    patch(plan.patch);
    repaintQueueButtonsNow();
    notifyQueueViews();
    return true;
  }
  async function removeSongs(songIds, opts = {}) {
    const ids = (Array.isArray(songIds) ? songIds : []).map(Number).filter(Number.isFinite);
    if (!ids.length) return { ok: false };
    const gen = beginQueueWrite();
    const before = snapshotQueue(getData());
    const survivors = withoutSongs(before.queueSongs, ids);
    const removedCount = before.queueSongs.length - survivors.length;
    patch({ queueSongs: survivors, queueMeta: before.queueMeta });
    repaintQueueButtonsNow();
    notifyQueueViews();
    if (!opts.quiet) {
      notify(opts.message || `\u5DF2\u4ECE\u64AD\u653E\u5217\u8868\u79FB\u9664 ${removedCount} \u96C6`, "ok");
    }
    try {
      const r = await api.queueRemove(ids);
      if (!r || !r.ok) {
        rollbackQueue(before, gen);
        notify(r && r.error || "\u79FB\u9664\u5931\u8D25\uFF0C\u5DF2\u6062\u590D\u5217\u8868", "err");
        return r || { ok: false, error: "\u79FB\u9664\u5931\u8D25" };
      }
      await reloadQueueIfCurrent(gen);
      void rebuildHostQueueFromPodcastList({
        dropCurrentIfMissing: opts.dropCurrentIfMissing === true
      });
      return r;
    } catch (e) {
      rollbackQueue(before, gen);
      notify("\u79FB\u9664\u5931\u8D25\uFF0C\u5DF2\u6062\u590D\u5217\u8868", "err");
      return { ok: false, error: String(e) };
    } finally {
      queueWrites.end();
    }
  }
  async function clearQueue() {
    const data2 = getData();
    if (!data2.queueSongs.length) {
      notify("\u300C\u64AD\u5BA2\u300D\u5217\u8868\u5DF2\u7A7A", "muted");
      return;
    }
    const ok = await uiConfirm({
      title: "\u6E05\u7A7A\u300C\u64AD\u5BA2\u300D\u5217\u8868",
      message: `\u5C06\u6E05\u7A7A\u300C\u64AD\u5BA2\u300D\u5217\u8868\u4E2D\u7684 ${data2.queueSongs.length} \u9996\uFF0C\u4E0D\u4F1A\u5220\u9664\u8FDC\u7A0B\u97F3\u9891\u6587\u4EF6\uFF0C\u4E5F\u4E0D\u4F1A\u5220\u9664\u8FD9\u5F20\u6B4C\u5355\u3002`,
      okText: "\u6E05\u7A7A",
      danger: true
    });
    if (!ok) return;
    const gen = beginQueueWrite();
    const before = snapshotQueue(getData());
    try {
      const r = await api.queueClear();
      if (!r.ok) {
        notify(r.error || "\u6E05\u7A7A\u5931\u8D25", "err");
        return;
      }
      patch({ queueSongs: [], queueMeta: before.queueMeta });
      notify(`\u5DF2\u6E05\u7A7A ${r.removed} \u96C6`, "ok");
      repaintQueueButtonsNow();
      notifyQueueViews();
      await reloadQueueIfCurrent(gen);
      void rebuildHostQueueFromPodcastList();
    } catch (e) {
      rollbackQueue(before, gen);
      notify(String(e), "err");
    } finally {
      queueWrites.end();
    }
  }
  async function removePlayed() {
    const before = snapshotQueue(getData());
    const snap = get();
    const playingId = currentSongId(snap);
    const liveById = {};
    if (playingId != null) {
      const cur = (before.queueSongs || []).find((s) => Number(s && s.id) === playingId);
      if (cur) {
        liveById[playingId] = liveProgressFor(
          { id: playingId, progress: cur.progress, duration: cur.duration },
          snap
        );
      }
    }
    const played = playedSongs(before.queueSongs, { liveById });
    if (!played.length) {
      notify("\u6CA1\u6709\u5DF2\u542C\u5B8C\u7684\u8282\u76EE", "muted");
      return;
    }
    const gen = beginQueueWrite();
    const drop = new Set(played.map((s) => s.id));
    const excludeSongIds = playingId != null && !drop.has(playingId) ? [playingId] : [];
    patch({
      queueSongs: before.queueSongs.filter((s) => !drop.has(s.id)),
      queueMeta: before.queueMeta
    });
    repaintQueueButtonsNow();
    notifyQueueViews();
    notify(`\u5DF2\u79FB\u9664 ${drop.size} \u96C6\u5DF2\u542C\u5B8C\u7684\u8282\u76EE`, "ok");
    try {
      const r = await api.queueRemovePlayed({ excludeSongIds });
      if (!r || !r.ok) {
        rollbackQueue(before, gen);
        notify(r && r.error || "\u79FB\u9664\u5DF2\u542C\u5B8C\u5931\u8D25\uFF0C\u5DF2\u6062\u590D\u5217\u8868", "err");
        return;
      }
      await reloadQueueIfCurrent(gen);
      void rebuildHostQueueFromPodcastList();
    } catch (e) {
      rollbackQueue(before, gen);
      notify("\u79FB\u9664\u5DF2\u542C\u5B8C\u5931\u8D25\uFF0C\u5DF2\u6062\u590D\u5217\u8868", "err");
    } finally {
      queueWrites.end();
    }
  }
  async function replaceQueueAndPlay2() {
    const data2 = getData();
    if (!data2.queueSongs.length) {
      notify("\u300C\u64AD\u5BA2\u300D\u5217\u8868\u4E3A\u7A7A", "warn");
      return;
    }
    if (!hasSetQueue()) {
      notify(SET_QUEUE_UNAVAILABLE, "err");
      return;
    }
    const ok = await uiConfirm({
      title: PLAY_FROM_START_TITLE,
      message: PLAY_FROM_START_MESSAGE,
      okText: PLAY_FROM_START_OK
    });
    if (!ok) return;
    try {
      const modeOk = await ensureSequentialPlayMode();
      if (modeOk === false) return;
      const plan = queueIdsForStart(getData().queueSongs, null);
      const ids = plan.ids;
      if (!ids.length) {
        notify("\u300C\u64AD\u5BA2\u300D\u5217\u8868\u91CC\u8FD8\u6CA1\u6709\u53EF\u64AD\u653E\u7684\u5355\u96C6", "warn");
        return;
      }
      const meta = getData().queueMeta;
      const first = (getData().queueSongs || []).find((s) => episodeSongId(s) === ids[0]) || getData().queueSongs[0];
      clearResumeHold(null);
      beginPlayRequest({
        songId: ids[0],
        title: first && first.title,
        showTitle: first && (first.album || first.artist) || void 0,
        feedUrl: first && first.feedUrl,
        guid: first && first.guid,
        durationSec: first && (first.duration || first.durationSec),
        coverUrl: first && (first.coverUrl || first.cover_url)
      });
      await replaceQueueAndPlay(ids, plan.startIndex, {
        sourcePlaylistId: meta ? meta.playlistId : void 0
      });
      try {
        await setPlayMode("order");
      } catch (_) {
      }
      const synced = await syncPlayStateAfterRequest(ids[0]);
      if (!synced) {
        playFailed("\u64AD\u653E\u672A\u786E\u8BA4\u6210\u529F\uFF08\u5BBF\u4E3B\u672A\u56DE\u62A5\u8BE5\u66F2\u72B6\u6001\uFF09");
        notify("\u64AD\u653E\u672A\u786E\u8BA4\u6210\u529F\u3002\u8BF7\u786E\u8BA4\u5728 Songloft \u5BA2\u6237\u7AEF\u5185\u6253\u5F00\u3002", "err");
        return;
      }
      notify(`\u6B63\u5728\u64AD\u653E\u300C${first && first.title || "\u5F53\u524D\u5355\u96C6"}\u300D`, "ok");
    } catch (e) {
      playFailed(String(e && e.message || e));
      notify(String(e), "err");
    }
  }
  async function reorderQueue(songIds, opts = {}) {
    const ids = (Array.isArray(songIds) ? songIds : []).map(Number).filter(Number.isFinite);
    if (!ids.length) return { ok: false };
    const gen = beginQueueWrite();
    const before = snapshotQueue(getData());
    patch({
      queueSongs: reorderSongs(before.queueSongs, ids),
      queueMeta: before.queueMeta
    });
    notifyQueueViews();
    try {
      const r = await api.queueReorder(ids);
      if (!r || !r.ok) {
        rollbackQueue(before, gen);
        if (!opts.quiet) notify(r && r.error || "\u6392\u5E8F\u5931\u8D25\uFF0C\u5DF2\u6062\u590D\u5217\u8868", "err");
        return r || { ok: false, error: "\u6392\u5E8F\u5931\u8D25" };
      }
      await reloadQueueIfCurrent(gen);
      if (!opts.skipLiveRebuild) void rebuildHostQueueFromPodcastList();
      return r;
    } catch (e) {
      rollbackQueue(before, gen);
      if (!opts.quiet) notify("\u6392\u5E8F\u5931\u8D25\uFF0C\u5DF2\u6062\u590D\u5217\u8868", "err");
      return { ok: false, error: String(e) };
    } finally {
      queueWrites.end();
    }
  }
  async function adoptHostPlaybackOrder() {
    if (!caps.available || !caps.hasPlayer) {
      notify("\u5BBF\u4E3B\u64AD\u653E\u5668\u4E0D\u53EF\u7528", "warn");
      return { ok: false };
    }
    let hostState = null;
    try {
      hostState = await getState();
    } catch (e) {
      notify(String(e), "err");
      return { ok: false };
    }
    const data2 = getData();
    const playlistId = data2.queueMeta && data2.queueMeta.playlistId;
    const podcastIds = (data2.queueSongs || []).map((s) => s && s.id != null ? Number(s.id) : NaN).filter((id) => Number.isFinite(id) && id > 0);
    const plan = planAdoptHostOrder({
      host: readHostPlayback(hostState),
      podcastPlaylistId: playlistId,
      podcastIds
    });
    if (!plan) {
      notify("\u6CA1\u6709\u53EF\u91C7\u7528\u7684\u64AD\u653E\u987A\u5E8F\uFF08\u9700\u6B63\u5728\u64AD\u300C\u64AD\u5BA2\u300D\u4E14\u66F2\u76EE\u96C6\u5408\u4E00\u81F4\uFF09", "muted");
      return { ok: false };
    }
    const r = await reorderQueue(plan.nextIds, { skipLiveRebuild: true, quiet: true });
    if (!r || r.ok === false) {
      notify(r && r.error || "\u672A\u80FD\u5199\u5165\u6B63\u5728\u64AD\u7684\u987A\u5E8F", "err");
      return r || { ok: false };
    }
    notify("\u5DF2\u628A\u6B63\u5728\u64AD\u7684\u987A\u5E8F\u5199\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868", "ok");
    return { ok: true };
  }

  // ui/lib/skeletonGate.js
  var SKELETON_DELAY_MS = 200;
  function episodeSkeletonHtml(rows = 6) {
    const n = Math.max(1, Math.min(12, Number(rows) || 6));
    let html = "";
    for (let i = 0; i < n; i += 1) {
      html += `<div class="ep-skel" aria-hidden="true"><div class="ep-skel__cover"></div><div class="ep-skel__body"><div class="ep-skel__line"></div><div class="ep-skel__line ep-skel__line--short"></div></div></div>`;
    }
    return html;
  }
  function createSkeletonGate(opts) {
    const delayMs = typeof opts.delayMs === "number" && opts.delayMs >= 0 ? opts.delayMs : SKELETON_DELAY_MS;
    const hasContent = opts.hasContent;
    const show = opts.show;
    const schedule = opts.setTimeout || setTimeout;
    const cancel = opts.clearTimeout || clearTimeout;
    let timer2 = null;
    let shown = false;
    let stopped = false;
    function start() {
      stopped = false;
      shown = false;
      if (typeof hasContent === "function" && hasContent()) return;
      if (timer2 != null) cancel(timer2);
      timer2 = schedule(() => {
        timer2 = null;
        if (stopped) return;
        if (typeof hasContent === "function" && hasContent()) return;
        shown = true;
        if (typeof show === "function") show();
      }, delayMs);
    }
    function stop() {
      stopped = true;
      if (timer2 != null) {
        cancel(timer2);
        timer2 = null;
      }
    }
    return {
      start,
      stop,
      wasShown: () => shown,
      isPending: () => timer2 != null
    };
  }

  // ui/lib/uiCache.js
  var UI_CACHE_KEY = "songloft.podcast.uiCache.v1";
  var FEED_CACHE_TTL_MS = 6 * 60 * 60 * 1e3;
  var UI_CACHE_LIST_CAPS = {
    recent: 80,
    history: 120,
    favorites: 120,
    subs: 200,
    queueSongs: 400
  };
  var LIST_KEYS = ["recent", "history", "favorites", "subs", "queueSongs"];
  var ALLOW_EMPTY_LIST_KEYS = /* @__PURE__ */ new Set(["favorites", "history", "queueSongs"]);
  var EMPTY = () => ({
    version: 1,
    savedAt: 0,
    feedSyncedAt: 0,
    activeTab: "recent",
    queueOpen: false,
    scrolls: {},
    recent: [],
    history: [],
    favorites: [],
    subs: [],
    queueSongs: [],
    queueMeta: null
  });
  function storage() {
    try {
      if (typeof localStorage === "undefined") return null;
      return localStorage;
    } catch (_) {
      return null;
    }
  }
  function slimCacheItem(item) {
    if (!item || typeof item !== "object") return item;
    if (!Object.prototype.hasOwnProperty.call(item, "showNote")) return item;
    const { showNote, ...rest } = item;
    if (showNote == null) return rest;
    return { ...rest, hasShowNote: true };
  }
  function slimCacheList(list, cap) {
    if (!Array.isArray(list)) return [];
    const limit = typeof cap === "number" && cap > 0 ? cap : list.length;
    return list.slice(0, limit).map(slimCacheItem);
  }
  function mergeListsForPersist(partial, previous) {
    const prev = previous && typeof previous === "object" ? previous : {};
    const src = partial && typeof partial === "object" ? partial : {};
    const out = { ...src };
    for (const key of LIST_KEYS) {
      const next = src[key];
      const old = prev[key];
      if (Array.isArray(next) && next.length === 0 && Array.isArray(old) && old.length > 0) {
        if (ALLOW_EMPTY_LIST_KEYS.has(key)) continue;
        out[key] = old;
      }
    }
    if ((src.queueMeta == null || src.queueMeta === void 0) && prev.queueMeta != null) {
      out.queueMeta = prev.queueMeta;
    }
    return out;
  }
  function retainNonEmptyLists(current, previous) {
    const cur = current && typeof current === "object" ? current : {};
    const prev = previous && typeof previous === "object" ? previous : {};
    const patch2 = {};
    let changed = false;
    for (const key of LIST_KEYS) {
      if (ALLOW_EMPTY_LIST_KEYS.has(key)) continue;
      const now = cur[key];
      const old = prev[key];
      if (Array.isArray(now) && now.length === 0 && Array.isArray(old) && old.length > 0) {
        patch2[key] = old;
        changed = true;
      }
    }
    if ((cur.queueMeta == null || cur.queueMeta === void 0) && prev.queueMeta != null && Array.isArray(prev.queueSongs) && prev.queueSongs.length > 0) {
      patch2.queueMeta = prev.queueMeta;
      changed = true;
    }
    return { patch: patch2, changed };
  }
  function hasValidListCache(cache) {
    if (!cache || typeof cache !== "object") return false;
    const lists = [cache.recent, cache.history, cache.favorites, cache.subs, cache.queueSongs];
    return lists.some((list) => Array.isArray(list) && list.length > 0);
  }
  function needsInitialFeedRefresh(cache) {
    return !hasValidListCache(cache);
  }
  function shouldBackgroundFeedRefresh(cache, now = Date.now(), ttlMs = FEED_CACHE_TTL_MS) {
    if (!hasValidListCache(cache)) return false;
    const synced = Number(cache.feedSyncedAt) || 0;
    if (!synced) return true;
    return now - synced >= ttlMs;
  }
  function isScheduleFeedFresh(lastSuccessAt, intervalHours = 6, now = Date.now()) {
    const last = Number(lastSuccessAt);
    if (!Number.isFinite(last) || last <= 0) return false;
    let hours = Number(intervalHours);
    if (!Number.isFinite(hours) || hours <= 0) hours = 6;
    if (hours !== 6 && hours !== 12 && hours !== 24) hours = 6;
    return now - last < hours * 60 * 60 * 1e3;
  }
  function shouldBootFeedRefresh(cache, schedule = null, now = Date.now()) {
    if (schedule && isScheduleFeedFresh(schedule.lastSuccessAt, schedule.intervalHours, now)) {
      return false;
    }
    if (needsInitialFeedRefresh(cache)) return true;
    return shouldBackgroundFeedRefresh(cache, now);
  }
  function loadUiCache(store = storage()) {
    if (!store) return null;
    try {
      const raw = store.getItem(UI_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      return { ...EMPTY(), ...parsed, version: 1 };
    } catch (_) {
      return null;
    }
  }
  function saveUiCache(partial, store = storage(), now = Date.now()) {
    if (!store) return null;
    const prev = loadUiCache(store) || EMPTY();
    const merged = mergeListsForPersist(partial || {}, prev);
    const next = {
      ...prev,
      ...merged,
      version: 1,
      savedAt: now,
      recent: slimCacheList(merged.recent != null ? merged.recent : prev.recent, UI_CACHE_LIST_CAPS.recent),
      history: slimCacheList(merged.history != null ? merged.history : prev.history, UI_CACHE_LIST_CAPS.history),
      favorites: slimCacheList(
        merged.favorites != null ? merged.favorites : prev.favorites,
        UI_CACHE_LIST_CAPS.favorites
      ),
      subs: slimCacheList(merged.subs != null ? merged.subs : prev.subs, UI_CACHE_LIST_CAPS.subs),
      queueSongs: slimCacheList(
        merged.queueSongs != null ? merged.queueSongs : prev.queueSongs,
        UI_CACHE_LIST_CAPS.queueSongs
      )
    };
    try {
      store.setItem(UI_CACHE_KEY, JSON.stringify(next));
      return next;
    } catch (_) {
      try {
        const tight = {
          ...next,
          history: slimCacheList(next.history, 40),
          favorites: slimCacheList(next.favorites, 40),
          queueSongs: slimCacheList(next.queueSongs, 80)
        };
        store.setItem(UI_CACHE_KEY, JSON.stringify(tight));
        return tight;
      } catch (_2) {
        return null;
      }
    }
  }
  function markFeedSynced(at = Date.now(), store = storage()) {
    return saveUiCache({ feedSyncedAt: at }, store, at);
  }
  function cacheFromStoreData(data2, chrome = {}) {
    const d = data2 || {};
    return {
      recent: Array.isArray(d.recent) ? d.recent : [],
      history: Array.isArray(d.history) ? d.history : [],
      favorites: Array.isArray(d.favorites) ? d.favorites : [],
      subs: Array.isArray(d.subs) ? d.subs : [],
      queueSongs: Array.isArray(d.queueSongs) ? d.queueSongs : [],
      queueMeta: d.queueMeta || null,
      activeTab: chrome.activeTab || "recent",
      queueOpen: !!chrome.queueOpen,
      scrolls: chrome.scrolls && typeof chrome.scrolls === "object" ? chrome.scrolls : {}
    };
  }

  // ui/lib/rows.js
  function progressBadgeHtml(prog, durationSec, opts = {}) {
    const showPosition = opts.showPosition === true;
    const healed = effectiveProgress(prog, durationSec);
    const dur = healed ? healed.durationSec : resolveDurationSec(null, durationSec);
    const durText = dur ? fmtSec(dur) : "";
    const pos = healed ? healed.positionSec : 0;
    if (healed && healed.completed) {
      return `<span class="prog-badge done" title="\u5DF2\u542C\u5B8C">` + (durText ? `<span class="t">${escapeHtml(durText)}</span>` : "") + `<span class="prog-check">${icon("checkCircle", 15)}</span></span>`;
    }
    const ratio = progressRatio(prog, durationSec);
    if (ratio > 0 && durText) {
      const pct = Math.max(2, Math.round(ratio * 100));
      const timeLabel = showPosition ? `${fmtSec(pos)} / ${durText}` : durText;
      return `<span class="prog-badge" title="\u8FDB\u5EA6 ${pct}%"><span class="t">${escapeHtml(timeLabel)}</span><span class="bar" style="--p:${pct}"><i></i></span></span>`;
    }
    return durText ? `<span class="prog-badge"><span class="t">${escapeHtml(durText)}</span></span>` : "";
  }
  function progressBadgeOptsForRow(row) {
    if (!row) return {};
    if (row.classList && row.classList.contains("q-row")) return { showPosition: true };
    if (row.hasAttribute && row.hasAttribute("data-from-waitlist")) return { showPosition: true };
    return {};
  }
  function coverHtml(url, title, cls) {
    const klass = cls || "ep-cover";
    const abs = absoluteCoverUrl(url);
    const letterSrc = String(title || "?").trim();
    const letter = letterSrc.charAt(0).toUpperCase() || "?";
    const color = colorFromString(letterSrc === "?" ? "" : letterSrc);
    if (abs) {
      return `<img class="${klass}" src="${escapeHtml(abs)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-cover data-cover-letter="${escapeHtml(letter)}" data-cover-color="${escapeHtml(color)}" />`;
    }
    return `<div class="cover-ph ${klass === "ep-cover" ? "" : klass}" style="background:${color}">${escapeHtml(letter)}</div>`;
  }
  function bindCoverFallbacks(root) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    root.querySelectorAll("img[data-cover]").forEach((img) => {
      if (img.dataset.coverBound === "1") return;
      img.dataset.coverBound = "1";
      const fail = () => {
        if (!img || !img.parentNode) return;
        const letter = img.getAttribute("data-cover-letter") || "?";
        const color = img.getAttribute("data-cover-color") || colorFromString("");
        const ph = (img.ownerDocument || document).createElement("div");
        ph.className = "cover-ph";
        if (img.classList.contains("sub-card__cover")) ph.classList.add("sub-card__cover");
        else if (img.classList.contains("ep-cover")) {
        }
        ph.setAttribute("aria-hidden", "true");
        ph.style.background = color;
        ph.textContent = letter;
        img.replaceWith(ph);
      };
      img.addEventListener("error", fail);
      if (img.complete && !(Number(img.naturalWidth) > 0) && img.currentSrc) fail();
    });
  }
  function rowDataset(ep) {
    const attrs = [];
    if (ep.songId != null && String(ep.songId) !== "") {
      const n = Number(ep.songId);
      const val = Number.isFinite(n) ? String(n) : escapeHtml(String(ep.songId));
      attrs.push(`data-song-id="${val}"`);
    }
    if (ep.feedUrl) attrs.push(`data-feed="${escapeHtml(ep.feedUrl)}"`);
    if (ep.guid) attrs.push(`data-guid="${escapeHtml(ep.guid)}"`);
    const dur = ep.durationSec || ep.progress && ep.progress.durationSec || null;
    if (dur) attrs.push(`data-duration="${Number(dur)}"`);
    if (ep.progress) attrs.push(`data-progress="${escapeHtml(JSON.stringify(ep.progress))}"`);
    return attrs.join(" ");
  }
  function readRowProgress(row) {
    const raw = row.getAttribute("data-progress");
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  function episodeRowHtml(ep, idx, opts = {}) {
    const snap = get();
    const playingId = currentSongId(snap);
    const isCurrent = ep.songId != null && playingId === ep.songId;
    const prog = isCurrent ? liveProgressFor({ id: ep.songId, progress: ep.progress, duration: ep.durationSec }, snap) : ep.progress;
    const label = phaseLabel(snap.phase);
    const dateMs = ep.pubDateMs || (ep.pubDate ? Date.parse(ep.pubDate) : null);
    const showDate = opts.showDate !== false && dateMs && Number.isFinite(dateMs);
    const playIcon = isCurrent && snap.phase === "playing" ? "pause" : "play";
    const lead = opts.leadHtml || "";
    const pending = !!opts.pending;
    const fromWaitlist = !!opts.fromWaitlist;
    const showPosition = opts.showPosition === true || fromWaitlist || /\bq-row\b/.test(String(opts.extraClass || ""));
    const headGrid = lead ? "ep-head q-head" : "ep-head";
    const channelAttr = opts.channelLink ? `data-channel-tap data-idx="${idx}"` : "";
    const titleAttr = `data-title-tap data-idx="${idx}"`;
    const art = opts.coverHtml || coverHtml(ep.coverUrl, ep.title || ep.showTitle);
    const cover = `<button type="button" class="cover-btn" ${titleAttr} title="\u67E5\u770B\u8BE6\u60C5">` + art + `</button>`;
    const showName = ep.showTitle ? opts.channelLink ? `<button type="button" class="channel-link" ${channelAttr}>${escapeHtml(ep.showTitle)}</button>` : `<span>${escapeHtml(ep.showTitle)}</span>` : "";
    const actions = (opts.actions || []).map(
      (a) => `<button type="button" class="icon-btn ${a.cls || ""}" data-act="${a.act}" data-idx="${idx}" title="${escapeHtml(a.title)}" ${a.attrs || ""}>${icon(a.iconName, 17)}</button>`
    ).join("");
    return `<div class="ep-row${isCurrent ? " is-current" : ""}${pending ? " is-pending" : ""}${opts.extraClass ? " " + opts.extraClass : ""}" data-row data-idx="${idx}" ${pending ? 'aria-busy="true" ' : ""}${fromWaitlist ? 'data-from-waitlist="1" ' : ""}${rowDataset(ep)}><div class="${headGrid}">` + lead + cover + `<div><button type="button" class="ep-title--tap" data-title-tap data-idx="${idx}" title="\u67E5\u770B\u8BE6\u60C5">${escapeHtml(ep.title || "\u672A\u547D\u540D")}</button><div class="meta-line">` + showName + (pending ? `<span class="q-pending">\u6B63\u5728\u52A0\u5165\u2026</span>` : `<span data-now-badge ${isCurrent && label ? "" : "hidden"}>${escapeHtml(isCurrent ? label : "")}</span><span data-prog-slot>${progressBadgeHtml(prog, ep.durationSec, { showPosition })}</span>` + (showDate ? `<span class="hide-sm">${escapeHtml(fmtTime(dateMs))}</span>` : "")) + `</div></div></div><div class="actions-row"><button type="button" class="icon-btn icon-btn--play" data-play-btn data-idx="${idx}" title="${playButtonLabel({ isCurrent, phase: snap.phase, pending, fromWaitlist })}" aria-label="${playButtonLabel({ isCurrent, phase: snap.phase, pending, fromWaitlist })}"${pending ? " disabled" : ""}>${pending ? '<span class="q-spinner" aria-hidden="true"></span>' : icon(playIcon, 17)}</button>` + actions + (opts.moreHtml || "") + `</div></div>`;
  }
  function moreMenuHtml(items, wrapKey) {
    const body = items.map((it) => {
      const label = escapeHtml(it.label);
      const cls = it.danger ? "danger-text" : "";
      return `<button type="button" class="${cls}" data-more-act="${escapeHtml(it.key)}" title="${label}" ${it.attrs || ""}>` + (it.iconName ? icon(it.iconName, 15) : "") + `<span>${label}</span></button>`;
    }).join("");
    return `<div class="more-wrap" data-more-wrap="${escapeHtml(String(wrapKey))}"><button type="button" class="icon-btn" data-more-toggle title="\u66F4\u591A">${icon("moreHorizontal", 17)}</button><div class="more-menu">${body}</div></div>`;
  }
  function paintPlayingRowProgress(snap) {
    const current = snap || get();
    if (current.phase !== "playing") return;
    const playingId = currentSongId(current);
    if (playingId == null) return;
    document.querySelectorAll("[data-row]").forEach((row) => {
      const rawId = row.getAttribute("data-song-id");
      const songId = rawId != null ? Number(rawId) : null;
      if (songId == null || songId !== playingId) return;
      const slot = row.querySelector("[data-prog-slot]");
      if (!slot) return;
      const dur = Number(row.getAttribute("data-duration")) || null;
      const base = readRowProgress(row);
      const prog = liveProgressFor({ id: songId, progress: base, duration: dur }, current);
      if (prog || dur) slot.innerHTML = progressBadgeHtml(prog, dur, progressBadgeOptsForRow(row));
    });
  }
  var rowProgressTick = null;
  function ensureRowProgressTick(phase) {
    if (phase === "playing") {
      if (rowProgressTick != null) return;
      rowProgressTick = setInterval(() => {
        const snap = get();
        if (snap.phase !== "playing") {
          clearInterval(rowProgressTick);
          rowProgressTick = null;
          return;
        }
        paintPlayingRowProgress(snap);
      }, 250);
      return;
    }
    if (rowProgressTick != null) {
      clearInterval(rowProgressTick);
      rowProgressTick = null;
    }
  }
  function paintRows(snap) {
    const current = snap || get();
    const playingId = currentSongId(current);
    const label = phaseLabel(current.phase);
    const cur = current.current || {};
    const curFeed = cur.feedUrl ? String(cur.feedUrl) : "";
    const curGuid = cur.guid ? String(cur.guid) : "";
    document.querySelectorAll("[data-row]").forEach((row) => {
      const rawId = row.getAttribute("data-song-id");
      const songId = rawId != null ? Number(rawId) : null;
      const rowFeed = row.getAttribute("data-feed") || "";
      const rowGuid = row.getAttribute("data-guid") || "";
      const idMatch = songId != null && playingId != null && playingId === songId;
      const feedMatch = !!(curFeed && curGuid && rowFeed === curFeed && rowGuid === curGuid);
      const isCurrent = idMatch || !idMatch && feedMatch && (songId == null || playingId == null);
      row.classList.toggle("is-current", !!isCurrent);
      const badge = row.querySelector("[data-now-badge]");
      if (badge) {
        const text = isCurrent ? label : "";
        badge.hidden = !text;
        badge.textContent = text;
      }
      const playBtn = row.querySelector("[data-play-btn]");
      if (playBtn) {
        const iconName = isCurrent && current.phase === "playing" ? "pause" : "play";
        const pending = row.classList.contains("is-pending");
        const fromWaitlist = row.hasAttribute("data-from-waitlist");
        const label2 = playButtonLabel({ isCurrent, phase: current.phase, pending, fromWaitlist });
        if (!pending) playBtn.innerHTML = icon(iconName, 17);
        playBtn.title = label2;
        playBtn.setAttribute("aria-label", label2);
      }
      const slot = row.querySelector("[data-prog-slot]");
      if (!slot) return;
      const dur = Number(row.getAttribute("data-duration")) || null;
      const base = readRowProgress(row);
      const prog = idMatch ? liveProgressFor({ id: songId, progress: base, duration: dur }, current) : base;
      if (prog || dur) slot.innerHTML = progressBadgeHtml(prog, dur, progressBadgeOptsForRow(row));
    });
    ensureRowProgressTick(current.phase);
  }

  // ui/lib/feedRefresh.js
  var fullInFlight = null;
  var oneInFlight = /* @__PURE__ */ new Map();
  var remoteFull = false;
  var remoteOneIds = /* @__PURE__ */ new Set();
  var listeners3 = /* @__PURE__ */ new Set();
  var REFRESH_BUSY_TOAST = "\u6B63\u5728\u5237\u65B0\uFF0C\u8BF7\u7A0D\u5019\u3002";
  var REFRESH_STILL_RUNNING_TOAST = "\u5237\u65B0\u4ECD\u5728\u8FDB\u884C\uFF0C\u7A0D\u540E\u4E0B\u62C9\u67E5\u770B\u3002";
  var REFRESH_HINT_TEXT = "\u6B63\u5728\u5237\u65B0\u2026";
  var REFRESH_MENU_BUSY_LABEL = "\u6B63\u5728\u5237\u65B0\u2026";
  var REFRESH_MENU_IDLE_LABEL = "\u5237\u65B0";
  var lastHint = REFRESH_HINT_TEXT;
  function formatRefreshHint(status) {
    const active = Array.isArray(status && status.refreshActive) ? status.refreshActive : [];
    const names = active.map((row) => String(row && row.title || "").trim()).filter(Boolean);
    const done = Number(status && status.refreshCompletedCount) || 0;
    const total = Number(status && status.refreshTotalCount) || 0;
    const progress = total > 1 ? `\uFF08${Math.min(done + Math.max(names.length, 1), total)}/${total}\uFF09` : "";
    if (names.length === 1) return `\u6B63\u5728\u83B7\u53D6\u300C${names[0]}\u300D\u66F4\u65B0${progress}`;
    if (names.length > 1) {
      const shown = names.slice(0, 2).map((n) => `\u300C${n}\u300D`).join("");
      return `\u6B63\u5728\u83B7\u53D6${shown}\u66F4\u65B0${progress}`;
    }
    return REFRESH_HINT_TEXT;
  }
  function isFullRefreshBusy() {
    return !!(fullInFlight || remoteFull);
  }
  function isChannelRefreshBusy(subscriptionId) {
    const id = String(subscriptionId || "");
    if (!id) return false;
    return oneInFlight.has(id) || remoteOneIds.has(id);
  }
  function isFeedRefreshing() {
    return isFullRefreshBusy() || oneInFlight.size > 0 || remoteOneIds.size > 0;
  }
  function onFeedRefreshState(fn) {
    if (typeof fn !== "function") return () => {
    };
    listeners3.add(fn);
    try {
      fn(isFeedRefreshing());
    } catch (_) {
    }
    return () => listeners3.delete(fn);
  }
  function emit2() {
    const busy = isFeedRefreshing();
    for (const fn of listeners3) {
      try {
        fn(busy);
      } catch (_) {
      }
    }
  }
  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  function readStatusFlags(status) {
    if (!status) return { full: false, oneIds: [], coarse: false, hasFullField: false, hasOneField: false };
    const coarse = !!status.refreshBusy;
    const hasFullField = Object.prototype.hasOwnProperty.call(status, "refreshFull");
    const hasOneField = Object.prototype.hasOwnProperty.call(status, "refreshOneIds");
    const full = hasFullField ? !!status.refreshFull : coarse;
    const oneIds = hasOneField && Array.isArray(status.refreshOneIds) ? status.refreshOneIds.map((x) => String(x)).filter(Boolean) : [];
    return { full, oneIds, coarse, hasFullField, hasOneField };
  }
  function syncRemoteFromStatus(status) {
    const flags = readStatusFlags(status);
    let changed = false;
    if (flags.full !== remoteFull) {
      remoteFull = flags.full;
      changed = true;
    }
    const next = new Set(flags.oneIds);
    if (next.size !== remoteOneIds.size || [...next].some((id) => !remoteOneIds.has(id))) {
      remoteOneIds.clear();
      for (const id of next) remoteOneIds.add(id);
      changed = true;
    }
    const idle = !flags.full && !flags.coarse && flags.oneIds.length === 0;
    const nextHint = idle ? REFRESH_HINT_TEXT : formatRefreshHint(status);
    if (nextHint !== lastHint) {
      lastHint = nextHint;
      changed = true;
    }
    if (changed) emit2();
    return flags;
  }
  function isSkippedBusy(errOrResult) {
    if (errOrResult == null) return false;
    if (typeof errOrResult === "string") return /skipped_busy/i.test(errOrResult);
    if (typeof errOrResult !== "object") return /skipped_busy/i.test(String(errOrResult));
    if (errOrResult.skipped === true) return true;
    if (errOrResult.error === "skipped_busy" || errOrResult.reason === "skipped_busy") return true;
    const msg = String(errOrResult.message || errOrResult.error || errOrResult.reason || "");
    return /skipped_busy/i.test(msg);
  }
  function humanizeRefreshFailure(errOrResult, fallback = "\u5237\u65B0\u5931\u8D25") {
    if (isSkippedBusy(errOrResult)) return REFRESH_BUSY_TOAST;
    if (errOrResult == null) return fallback;
    if (typeof errOrResult === "string") {
      const s = errOrResult.replace(/^Error:\s*/i, "").trim();
      if (!s || /skipped_busy/i.test(s)) return fallback;
      return s;
    }
    const raw = String(
      errOrResult.message || errOrResult.error || errOrResult.reason || ""
    ).replace(/^Error:\s*/i, "").trim();
    if (!raw || /skipped_busy/i.test(raw)) return fallback;
    return raw;
  }
  function wrapRefreshCall(promiseFactory) {
    return (async () => {
      try {
        return await promiseFactory();
      } catch (e) {
        if (isSkippedBusy(e)) return { ok: false, skipped: true, error: "skipped_busy" };
        throw e;
      }
    })();
  }
  async function waitUntilFullRefreshIdle(api2, opts = {}) {
    const pollMs = typeof opts.pollMs === "number" && opts.pollMs > 0 ? opts.pollMs : 350;
    const timeoutMs = typeof opts.timeoutMs === "number" && opts.timeoutMs > 0 ? opts.timeoutMs : 18e4;
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      let status = null;
      try {
        status = await api2.status();
      } catch (_) {
        status = null;
      }
      const flags = syncRemoteFromStatus(status);
      if (typeof opts.onStatus === "function") {
        try {
          await opts.onStatus(status);
        } catch (_) {
        }
      }
      if (!flags.full) return { timedOut: false };
      await delay(pollMs);
    }
    if (remoteFull) {
      remoteFull = false;
      emit2();
    }
    return { timedOut: true };
  }
  async function waitUntilSubscriptionRefreshIdle(api2, subscriptionId, opts = {}) {
    const id = String(subscriptionId || "");
    const pollMs = typeof opts.pollMs === "number" && opts.pollMs > 0 ? opts.pollMs : 350;
    const timeoutMs = typeof opts.timeoutMs === "number" && opts.timeoutMs > 0 ? opts.timeoutMs : 18e4;
    if (!id) return { timedOut: false };
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      let status = null;
      try {
        status = await api2.status();
      } catch (_) {
        status = null;
      }
      const flags = syncRemoteFromStatus(status);
      if (flags.hasOneField) {
        if (!flags.oneIds.includes(id)) return { timedOut: false };
      } else if (!flags.coarse) {
        return { timedOut: false };
      }
      await delay(pollMs);
    }
    if (remoteOneIds.has(id)) {
      remoteOneIds.delete(id);
      emit2();
    }
    return { timedOut: true };
  }
  async function waitUntilFeedRefreshIdle(api2, opts = {}) {
    const pollMs = typeof opts.pollMs === "number" && opts.pollMs > 0 ? opts.pollMs : 350;
    const timeoutMs = typeof opts.timeoutMs === "number" && opts.timeoutMs > 0 ? opts.timeoutMs : 18e4;
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      let status = null;
      try {
        status = await api2.status();
      } catch (_) {
        status = null;
      }
      syncRemoteFromStatus(status);
      if (!(status && status.refreshBusy === true)) return { timedOut: false };
      await delay(pollMs);
    }
    remoteFull = false;
    remoteOneIds.clear();
    emit2();
    return { timedOut: true };
  }
  async function trackRemoteRefreshBusy(api2, opts = {}) {
    remoteFull = true;
    emit2();
    try {
      return await waitUntilFeedRefreshIdle(api2, opts);
    } finally {
      remoteFull = false;
      remoteOneIds.clear();
      emit2();
    }
  }
  async function awaitRefreshAccept(result, api2, opts = {}) {
    if (!result || result.noop) return { timedOut: false };
    const subscriptionId = opts.subscriptionId != null ? String(opts.subscriptionId) : "";
    if (!result.ok && (result.skipped || isSkippedBusy(result))) {
      if (subscriptionId) {
        const wait2 = await waitUntilSubscriptionRefreshIdle(api2, subscriptionId, opts);
        return { timedOut: !!wait2.timedOut, skipped: true };
      }
      const wait = await waitUntilFullRefreshIdle(api2, opts);
      return { timedOut: !!wait.timedOut, skipped: true };
    }
    if (result.started) {
      if (subscriptionId) {
        const wait2 = await waitUntilSubscriptionRefreshIdle(api2, subscriptionId, opts);
        return { timedOut: !!wait2.timedOut, started: true };
      }
      const wait = await waitUntilFullRefreshIdle(api2, opts);
      return { timedOut: !!wait.timedOut, started: true };
    }
    return { timedOut: false };
  }
  function runFeedRefresh(deps) {
    if (fullInFlight) return Promise.resolve({ noop: true });
    const refreshAll = deps && deps.refreshAll;
    const afterRefresh = deps && deps.afterRefresh;
    if (typeof refreshAll !== "function") {
      return Promise.reject(new Error("refreshAll required"));
    }
    let settle;
    const gate = new Promise((resolve, reject) => {
      settle = { resolve, reject };
    });
    fullInFlight = gate;
    emit2();
    (async () => {
      try {
        const result = await wrapRefreshCall(refreshAll);
        if (typeof afterRefresh === "function") {
          await afterRefresh(result);
        }
        settle.resolve(result);
      } catch (e) {
        settle.reject(e);
      } finally {
        fullInFlight = null;
        emit2();
      }
    })();
    return gate;
  }
  function runFeedRefreshOne(deps) {
    const subscriptionId = String(deps && deps.subscriptionId || "");
    if (!subscriptionId) {
      return Promise.reject(new Error("subscriptionId required"));
    }
    if (oneInFlight.has(subscriptionId)) return Promise.resolve({ noop: true });
    const refreshOne = deps && deps.refreshOne;
    const afterRefresh = deps && deps.afterRefresh;
    if (typeof refreshOne !== "function") {
      return Promise.reject(new Error("refreshOne required"));
    }
    let settle;
    const gate = new Promise((resolve, reject) => {
      settle = { resolve, reject };
    });
    oneInFlight.set(subscriptionId, gate);
    emit2();
    (async () => {
      try {
        const result = await wrapRefreshCall(refreshOne);
        if (typeof afterRefresh === "function") {
          await afterRefresh(result);
        }
        settle.resolve(result);
      } catch (e) {
        settle.reject(e);
      } finally {
        oneInFlight.delete(subscriptionId);
        emit2();
      }
    })();
    return gate;
  }
  function readRefreshIconSize(btn) {
    const slot = btn.querySelector && btn.querySelector("[data-size], .ico, .q-spinner");
    if (slot) {
      const raw = typeof slot.getAttribute === "function" && slot.getAttribute("data-size") || typeof slot.getAttribute === "function" && slot.getAttribute("style") || "";
      const fromData = Number(raw);
      if (Number.isFinite(fromData) && fromData > 0) return fromData;
      const m = /width:\s*(\d+)/.exec(String(raw));
      if (m) return Number(m[1]) || 16;
    }
    return 16;
  }
  function applyRefreshButtonBusy(btn, busy) {
    if (!btn) return;
    if (busy) {
      btn.setAttribute("aria-busy", "true");
      if (btn.classList.contains("is-refreshing") && btn.querySelector && btn.querySelector(".q-spinner")) {
        return;
      }
      btn.classList.add("is-refreshing");
      if (btn.dataset && btn.dataset.refreshIdleHtml == null) {
        btn.dataset.refreshIdleHtml = btn.innerHTML || "";
      }
      const size = readRefreshIconSize(btn);
      const spinner = `<span class="q-spinner" style="width:${size}px;height:${size}px" aria-hidden="true"></span>`;
      const label = btn.querySelector && btn.querySelector("[data-refresh-label]");
      const iconSlot = btn.querySelector && (btn.querySelector("[data-icon]") || btn.querySelector(".ico")) || null;
      if (label && iconSlot) {
        iconSlot.outerHTML = spinner;
      } else if (label) {
        btn.insertAdjacentHTML("afterbegin", spinner);
      } else {
        btn.innerHTML = spinner;
      }
    } else {
      btn.removeAttribute("aria-busy");
      btn.classList.remove("is-refreshing");
      if (btn.dataset && btn.dataset.refreshIdleHtml != null) {
        btn.innerHTML = btn.dataset.refreshIdleHtml;
        delete btn.dataset.refreshIdleHtml;
      }
    }
  }
  function applyRefreshMenuBusy(root, busyOrIds) {
    const scope = root && root.querySelectorAll ? root : typeof document !== "undefined" ? document : null;
    if (!scope || !scope.querySelectorAll) return;
    const perId = busyOrIds && typeof busyOrIds === "object" && typeof busyOrIds !== "boolean" ? new Set(
      (Array.isArray(busyOrIds) ? busyOrIds : Array.from(busyOrIds || [])).map((x) => String(x))
    ) : null;
    const allBusy = perId ? null : !!busyOrIds;
    scope.querySelectorAll('[data-more-act="refresh"]').forEach((el2) => {
      const sid = el2.getAttribute("data-sub-id") || el2.getAttribute("data-subscription-id") || "";
      const busy = perId ? perId.has(String(sid)) : allBusy;
      const text = busy ? REFRESH_MENU_BUSY_LABEL : REFRESH_MENU_IDLE_LABEL;
      el2.setAttribute("aria-busy", busy ? "true" : "false");
      el2.setAttribute("title", text);
      if (busy) el2.classList.add("is-refreshing");
      else el2.classList.remove("is-refreshing");
      const label = el2.querySelector("[data-refresh-label]") || el2.querySelector("span:last-child");
      if (label) label.textContent = text;
      else if (!el2.querySelector(".ico") && !el2.querySelector("[data-icon]")) {
        el2.textContent = text;
      }
    });
  }
  function applyRefreshHint(el2, busy, text, idleText) {
    if (!el2) return;
    if (busy) {
      el2.hidden = false;
      el2.textContent = text || lastHint || REFRESH_HINT_TEXT;
      return;
    }
    const idle = idleText != null ? String(idleText) : "";
    if (idle) {
      el2.hidden = false;
      el2.textContent = idle;
      return;
    }
    el2.hidden = true;
    el2.textContent = "";
  }

  // ui/lib/episodePages.js
  var EPISODE_PAGE_SIZE = 20;
  var MAX_EPISODE_PAGE = 100;
  var ADD_ALL_CONFIRM_THRESHOLD = 50;
  var DEFAULT_HISTORY_INDEX_LIMIT = 2e3;
  var HISTORY_INDEX_COMPLETE_TOAST = "\u5DF2\u6309\u6E90\u91CC\u73B0\u6709\u8282\u76EE\u6536\u5F55\uFF0C\u66F4\u65E9\u7684\u65E0\u6CD5\u627E\u56DE\u3002";
  var REFRESH_UP_TO_DATE_TOAST = "\u5DF2\u662F\u6700\u65B0";
  function pageEpisodes(episodes, offset = 0, limit = EPISODE_PAGE_SIZE) {
    const list = Array.isArray(episodes) ? episodes : [];
    const off = Math.max(0, Math.floor(Number(offset) || 0));
    const hasLimit = limit != null && limit !== "" && Number.isFinite(Number(limit));
    const remaining = Math.max(0, list.length - off);
    const lim = hasLimit ? Math.max(1, Math.min(MAX_EPISODE_PAGE, Math.floor(Number(limit) || EPISODE_PAGE_SIZE))) : remaining;
    const items = list.slice(off, off + lim);
    return {
      items,
      offset: off,
      limit: hasLimit ? lim : items.length,
      total: list.length,
      hasMore: off + items.length < list.length,
      nextOffset: off + items.length,
      shown: Math.min(off + items.length, list.length)
    };
  }
  function preservedRenderCount({ previousShown, previousSubId, nextSubId, nextTotal } = {}) {
    if (previousSubId && nextSubId && String(previousSubId) !== String(nextSubId)) return 0;
    const shown = Math.max(0, Math.floor(Number(previousShown) || 0));
    const total = Math.max(0, Math.floor(Number(nextTotal) || 0));
    if (!shown) return 0;
    return Math.min(shown, total);
  }
  function shouldConfirmAddAll(count) {
    return (Number(count) || 0) > ADD_ALL_CONFIRM_THRESHOLD;
  }
  function addAllConfirmCopy(count, cap = DEFAULT_HISTORY_INDEX_LIMIT) {
    const n = Number(count) || 0;
    const limit = Number(cap) || DEFAULT_HISTORY_INDEX_LIMIT;
    return `\u5C06\u628A ${n} \u96C6\u5168\u90E8\u52A0\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868\uFF08\u8FFD\u52A0\u5230\u672B\u5C3E\uFF0C\u4E0D\u4F1A\u6539\u52A8\u6B63\u5728\u64AD\u653E\u7684\u987A\u5E8F\uFF09\u3002\u6570\u91CF\u8F83\u591A\uFF08\u672C\u5730\u6700\u591A\u53EF\u7D22\u5F15 ${limit} \u96C6\uFF09\uFF0C\u786E\u5B9A\u8981\u4E00\u6B21\u52A0\u5165\u6574\u8868\u5417\uFF1F\u53D6\u6D88\u5219\u4E0D\u4F1A\u52A0\u5165\u3002`;
  }
  function episodeLabel(ep) {
    if (!ep) return "";
    const t = typeof ep.title === "string" ? ep.title.trim() : "";
    return t || (typeof ep.pubDate === "string" ? ep.pubDate : "") || "";
  }
  function retainedRangeCopy(range) {
    if (!range || !range.newest || !range.oldest) return "";
    const a = episodeLabel(range.newest);
    const b = episodeLabel(range.oldest);
    if (!a && !b) return "";
    if (a === b) return `\uFF08\u5DF2\u4FDD\u7559\u300A${a}\u300B\uFF09`;
    return `\uFF08\u5DF2\u4FDD\u7559\u4ECE\u300A${a}\u300B\u5230\u300A${b}\u300B\uFF09`;
  }
  function historyIndexCopy(info = {}) {
    const status = info.status || "idle";
    const indexed = Number(info.indexedCount) || 0;
    const feed = Number(info.feedAvailableCount) || 0;
    const cap = Number(info.cap) || DEFAULT_HISTORY_INDEX_LIMIT;
    if (status === "running") {
      return { tone: "busy", text: "\u6B63\u5728\u7D22\u5F15\u8BE5\u9891\u9053\u7684\u5386\u53F2\u8282\u76EE\u2026" };
    }
    if (status === "error") {
      return { tone: "err", text: info.error ? `\u7D22\u5F15\u5931\u8D25\uFF1A${info.error}` : "\u7D22\u5F15\u5931\u8D25\uFF0C\u53EF\u4EE5\u91CD\u8BD5" };
    }
    if (status === "success" && info.capped) {
      if (info.earliestKept === true || info.earliestConfirmed === true) {
        return {
          tone: "ok",
          text: `\u6E90\u4E2D\u5171 ${feed} \u96C6\uFF0C\u672C\u5730\u5B89\u5168\u4E0A\u9650 ${cap}\uFF0C\u5DF2\u4FDD\u7559\u6700\u8FD1 ${Math.max(0, cap - 1)} \u96C6\u548C\u6700\u65E9\u4E00\u96C6\uFF0C\u4E2D\u95F4\u672A\u6536\u5F55`
        };
      }
      return {
        tone: "ok",
        text: `\u6E90\u4E2D\u5171 ${feed} \u96C6\uFF0C\u672C\u5730\u5B89\u5168\u4E0A\u9650 ${cap}\uFF0C\u672A\u80FD\u786E\u8BA4\u7B2C\u4E00\u671F\uFF0C\u5DF2\u4FDD\u7559\u6700\u8FD1 ${indexed} \u96C6${retainedRangeCopy(info.retainedRange)}`
      };
    }
    if (status === "success") {
      return { tone: "ok", text: "" };
    }
    if (info.truncated) {
      return {
        tone: "muted",
        text: `\u5F53\u524D\u4FDD\u7559\u6700\u8FD1 ${indexed} \u96C6\uFF0C\u66F4\u65E9\u7684\u53EF\u70B9\u7D22\u5F15\u5386\u53F2\u3002`
      };
    }
    return { tone: "muted", text: "" };
  }

  // ui/lib/skipEditor.js
  function notify2(text, kind) {
    toast(String(text), kind);
  }
  function parseClockInput(value) {
    const raw = String(value == null ? "" : value).trim();
    if (!raw) return 0;
    const parts = raw.split(":").map((p) => p.trim());
    if (parts.length > 3 || parts.some((p) => p !== "" && !/^\d+$/.test(p))) return null;
    let total = 0;
    for (const part of parts) {
      total = total * 60 + (part === "" ? 0 : Number(part));
    }
    if (!Number.isFinite(total) || total < 0) return null;
    return Math.round(total);
  }
  function formatClockInput(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    if (!total) return "";
    const h = Math.floor(total / 3600);
    const m = Math.floor(total % 3600 / 60);
    const s = total % 60;
    const pad = (v) => String(v).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }
  function normalizeSkipPair(introValue, outroValue) {
    return {
      intro: trimSecondsFor(parseClockInput(introValue), 0),
      outro: trimSecondsFor(parseClockInput(outroValue), 0)
    };
  }
  function skipSummary(introSec, outroSec) {
    const intro = trimSecondsFor(introSec, 0);
    const outro = trimSecondsFor(outroSec, 0);
    const bits = [];
    if (intro > 0) bits.push(`\u7247\u5934 ${formatClockInput(intro)}`);
    if (outro > 0) bits.push(`\u7247\u5C3E ${formatClockInput(outro)}`);
    return bits.length ? bits.join(" \xB7 ") : "\u672A\u8BBE\u7F6E";
  }
  function currentSub(subscriptionId) {
    const id = String(subscriptionId || "");
    if (!id) return null;
    return (getData().subs || []).find((s) => s && String(s.id) === id) || null;
  }
  function normalizeFeed(value) {
    return String(value || "").trim().replace(/\/+$/, "").toLowerCase();
  }
  function resolveSubscriptionIdForEpisode(ep) {
    if (!ep) return "";
    if (ep.subscriptionId) return String(ep.subscriptionId);
    const feed = normalizeFeed(ep.feedUrl);
    if (!feed) return "";
    const hit = (getData().subs || []).find((s) => s && normalizeFeed(s.url) === feed);
    return hit && hit.id ? String(hit.id) : "";
  }
  function applyLocalSkip(subscriptionId, intro, outro) {
    const subs = getData().subs || [];
    if (!subs.length) return;
    patch({
      subs: subs.map(
        (s) => s && String(s.id) === String(subscriptionId) ? { ...s, skipIntroSec: intro, skipOutroSec: outro } : s
      )
    });
  }
  async function saveSkipPair(subscriptionId, introValue, outroValue) {
    const { intro, outro } = normalizeSkipPair(introValue, outroValue);
    const r = await api.updateSubscriptionSkip(subscriptionId, {
      skipIntroSec: intro,
      skipOutroSec: outro
    });
    if (!r || r.ok === false) {
      throw new Error(r && r.error || "\u4FDD\u5B58\u8DF3\u8FC7\u8BBE\u7F6E\u5931\u8D25");
    }
    const savedIntro = trimSecondsFor(
      r.subscription && r.subscription.skipIntroSec != null ? r.subscription.skipIntroSec : intro,
      0
    );
    const savedOutro = trimSecondsFor(
      r.subscription && r.subscription.skipOutroSec != null ? r.subscription.skipOutroSec : outro,
      0
    );
    applyLocalSkip(subscriptionId, savedIntro, savedOutro);
    primeSkipCache(subscriptionId, savedIntro, savedOutro);
    return { intro: savedIntro, outro: savedOutro };
  }
  var FIELD_CLASS = "skip-edit__field";
  var CHIP_CLASS = "chip-btn skip-edit__chip";
  function renderSkipEditor(opts = {}) {
    const intro = trimSecondsFor(opts.skipIntroSec, 0);
    const outro = trimSecondsFor(opts.skipOutroSec, 0);
    const here = Number(opts.positionSec);
    const canUseHere = Number.isFinite(here) && here > 0 && here <= MAX_SKIP_SEC;
    const wrap = document.createElement("div");
    wrap.className = "skip-edit";
    wrap.dataset.subId = String(opts.subscriptionId || "");
    wrap.innerHTML = `<div class="skip-edit__grid"><label class="skip-edit__row"><span>\u7247\u5934</span><input class="${FIELD_CLASS}" data-skip-intro type="text" inputmode="numeric" placeholder="0:00" value="${escapeAttr2(formatClockInput(intro))}" aria-label="\u8DF3\u8FC7\u7247\u5934\u957F\u5EA6" /></label><label class="skip-edit__row"><span>\u7247\u5C3E</span><input class="${FIELD_CLASS}" data-skip-outro type="text" inputmode="numeric" placeholder="0:00" value="${escapeAttr2(formatClockInput(outro))}" aria-label="\u8DF3\u8FC7\u7247\u5C3E\u957F\u5EA6" /></label></div><div class="skip-edit__hints muted">\u53EF\u586B 90 \u6216 1:30\uFF1B\u7559\u7A7A\u8868\u793A\u4E0D\u8DF3\u3002\u6700\u591A ${MAX_SKIP_SEC / 60} \u5206\u949F\u3002</div><div class="skip-edit__actions">` + (canUseHere ? `<button type="button" class="${CHIP_CLASS}" data-skip-here="intro">\u628A\u5F53\u524D\u8FDB\u5EA6\u8BBE\u4E3A\u7247\u5934</button>` : "") + `<button type="button" class="${CHIP_CLASS}" data-skip-clear>\u6E05\u9664</button><button type="button" class="${CHIP_CLASS} chip-btn--primary" data-skip-save>\u4FDD\u5B58</button><span class="skip-edit__status muted" data-skip-status></span></div>`;
    return wrap;
  }
  function escapeAttr2(value) {
    return String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function bindSkipEditor(root, opts = {}) {
    const introEl = root && root.querySelector ? root.querySelector("[data-skip-intro]") : null;
    const outroEl = root && root.querySelector ? root.querySelector("[data-skip-outro]") : null;
    const statusEl = root && root.querySelector ? root.querySelector("[data-skip-status]") : null;
    const saveBtn = root && root.querySelector ? root.querySelector("[data-skip-save]") : null;
    const clearBtn = root && root.querySelector ? root.querySelector("[data-skip-clear]") : null;
    const hereBtn = root && root.querySelector ? root.querySelector("[data-skip-here]") : null;
    let saving = false;
    const setStatus = (text) => {
      if (statusEl) statusEl.textContent = text || "";
    };
    const refresh = (values = {}) => {
      if (!introEl || !outroEl) return;
      const intro = trimSecondsFor(
        values.skipIntroSec != null ? values.skipIntroSec : opts.skipIntroSec,
        0
      );
      const outro = trimSecondsFor(
        values.skipOutroSec != null ? values.skipOutroSec : opts.skipOutroSec,
        0
      );
      if (document.activeElement !== introEl) introEl.value = formatClockInput(intro);
      if (document.activeElement !== outroEl) outroEl.value = formatClockInput(outro);
    };
    const doSave = async () => {
      if (saving) return;
      const parsedIntro = parseClockInput(introEl ? introEl.value : "");
      const parsedOutro = parseClockInput(outroEl ? outroEl.value : "");
      if (parsedIntro == null || parsedOutro == null) {
        setStatus("\u683C\u5F0F\u4E0D\u5BF9\uFF0C\u586B 90 \u6216 1:30");
        notify2("\u8DF3\u8FC7\u5934\u5C3E\u7684\u65F6\u95F4\u683C\u5F0F\u4E0D\u5BF9", "warn");
        return;
      }
      saving = true;
      if (saveBtn) saveBtn.disabled = true;
      setStatus("\u4FDD\u5B58\u4E2D\u2026");
      try {
        const saved = await saveSkipPair(
          root && root.dataset && root.dataset.subId || opts.subscriptionId,
          introEl ? introEl.value : "0",
          outroEl ? outroEl.value : "0"
        );
        refresh({ skipIntroSec: saved.intro, skipOutroSec: saved.outro });
        setStatus("\u5DF2\u4FDD\u5B58");
        notify2("\u5DF2\u4FDD\u5B58\u8DF3\u8FC7\u7247\u5934\u7247\u5C3E", "ok");
        if (typeof opts.onSaved === "function") opts.onSaved(saved);
      } catch (e) {
        setStatus("");
        notify2(String(e && e.message || e || "\u4FDD\u5B58\u5931\u8D25"), "err");
      } finally {
        saving = false;
        if (saveBtn) saveBtn.disabled = false;
      }
    };
    if (saveBtn && saveBtn.dataset.bound !== "1") {
      saveBtn.dataset.bound = "1";
      saveBtn.addEventListener("click", () => void doSave());
    }
    if (clearBtn && clearBtn.dataset.bound !== "1") {
      clearBtn.dataset.bound = "1";
      clearBtn.addEventListener("click", () => {
        if (introEl) introEl.value = "";
        if (outroEl) outroEl.value = "";
        setStatus("");
      });
    }
    if (hereBtn && hereBtn.dataset.bound !== "1") {
      hereBtn.dataset.bound = "1";
      hereBtn.addEventListener("click", () => {
        if (!introEl) return;
        const sec = Math.min(MAX_SKIP_SEC, Math.max(0, Math.round(Number(opts.positionSec) || 0)));
        introEl.value = formatClockInput(sec);
        setStatus("\u5DF2\u586B\u5165\u5F53\u524D\u8FDB\u5EA6");
      });
    }
    return { refresh };
  }
  function openSkipEditorModal(opts = {}) {
    const subId = String(opts.subscriptionId || "");
    if (!subId) {
      notify2("\u627E\u4E0D\u5230\u8FD9\u4E2A\u9891\u9053\uFF0C\u65E0\u6CD5\u8BBE\u7F6E\u8DF3\u8FC7\u5934\u5C3E", "warn");
      return;
    }
    const sub = currentSub(subId);
    const body = renderSkipEditor({
      subscriptionId: subId,
      skipIntroSec: opts.skipIntroSec != null ? opts.skipIntroSec : sub && sub.skipIntroSec,
      skipOutroSec: opts.skipOutroSec != null ? opts.skipOutroSec : sub && sub.skipOutroSec,
      positionSec: opts.positionSec,
      onSaved: (v) => {
        if (typeof opts.onSaved === "function") opts.onSaved(v);
        closeModal();
      }
    });
    openModal({
      title: `\u8DF3\u8FC7\u5934\u5C3E${opts.showTitle ? " \xB7 " + opts.showTitle : ""}`,
      body,
      size: "compact",
      actions: []
    });
    bindSkipEditor(body, {
      subscriptionId: subId,
      skipIntroSec: opts.skipIntroSec != null ? opts.skipIntroSec : sub && sub.skipIntroSec,
      skipOutroSec: opts.skipOutroSec != null ? opts.skipOutroSec : sub && sub.skipOutroSec,
      positionSec: opts.positionSec,
      onSaved: opts.onSaved
    });
  }

  // ui/lib/sanitize.js
  var SHOW_NOTE_ALLOWED_TAGS = [
    "p",
    "br",
    "a",
    "img",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "ul",
    "ol",
    "li",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "blockquote",
    "code",
    "pre",
    "hr",
    "span",
    "div",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td"
  ];
  var ALLOWED = new Set(SHOW_NOTE_ALLOWED_TAGS);
  var VOID_TAGS = /* @__PURE__ */ new Set(["br", "hr", "img"]);
  var DROPPED_WITH_CONTENT = ["script", "style", "iframe", "object", "embed", "template", "svg", "math"];
  function isSafeHttpUrl(value) {
    const raw = String(value == null ? "" : value).trim();
    if (!raw) return false;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:/i.test(raw)) return false;
    if (!/^https?:\/\/[^\s]+/i.test(raw)) return false;
    if (/[\u0000-\u001f\u007f"'<>`\\]/.test(raw)) return false;
    return true;
  }
  function escapeText(value) {
    return String(value).replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function escapeAttr3(value) {
    return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function readAttr(attrs, name) {
    const re = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "gi");
    let out = "";
    let m;
    while ((m = re.exec(attrs)) !== null) {
      out = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] || "";
    }
    return out;
  }
  function stripDangerousBlocks(html) {
    let out = String(html || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1");
    out = out.replace(/<!--[\s\S]*?-->/g, "");
    for (const tag of DROPPED_WITH_CONTENT) {
      const paired = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\s*>`, "gi");
      out = out.replace(paired, "");
      out = out.replace(new RegExp(`</?${tag}\\b[^>]*>`, "gi"), "");
    }
    return out;
  }
  function sanitizeShowNote(raw) {
    const input = stripDangerousBlocks(raw);
    const parts = [];
    const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+(?:[^<>"']|"[^"]*"|'[^']*')*)?)(\/?)>/g;
    let last = 0;
    let m;
    while ((m = tagRe.exec(input)) !== null) {
      if (m.index > last) parts.push({ text: input.slice(last, m.index) });
      parts.push({ closing: m[1] === "/", name: m[2].toLowerCase(), attrs: m[3] || "" });
      last = m.index + m[0].length;
    }
    if (last < input.length) parts.push({ text: input.slice(last) });
    const out = [];
    for (const part of parts) {
      if (part.text !== void 0) {
        out.push(escapeText(part.text));
        continue;
      }
      const { name } = part;
      if (!ALLOWED.has(name)) continue;
      if (part.closing) {
        if (!VOID_TAGS.has(name)) out.push(`</${name}>`);
        continue;
      }
      if (name === "br" || name === "hr") {
        out.push(`<${name} />`);
        continue;
      }
      if (name === "img") {
        const src = readAttr(part.attrs, "src");
        if (!isSafeHttpUrl(src)) continue;
        const alt = readAttr(part.attrs, "alt");
        out.push(`<img src="${escapeAttr3(src.trim())}" alt="${escapeAttr3(alt)}" loading="lazy" />`);
        continue;
      }
      if (name === "a") {
        const href = readAttr(part.attrs, "href");
        if (!isSafeHttpUrl(href)) {
          out.push("<span>");
          continue;
        }
        out.push(
          `<a href="${escapeAttr3(href.trim())}" target="_blank" rel="noopener noreferrer nofollow">`
        );
        continue;
      }
      out.push(`<${name}>`);
    }
    return out.join("").replace(/\s{2,}/g, " ").trim();
  }
  function looksLikeHtml(value) {
    return /<[a-z][^>]*>/i.test(String(value || ""));
  }

  // ui/lib/shownoteActions.js
  var SHOWNNOTE_FOOT_CLASS = "modal__foot--episode-actions";
  var QUEUE_ADD_SHORT_LABEL = "\u52A0\u5165\u5217\u8868";
  var QUEUE_IN_SHORT_LABEL = "\u5DF2\u5728\u5217\u8868";
  var PLAY_THROUGH_HINT = "\u4ECE\u8FD9\u4E00\u96C6\u63A5\u7740\u542C\uFF0C\u5E76\u6309\u300C\u64AD\u5BA2\u300D\u5217\u8868\u987A\u5E8F\u64AD\u5B8C";
  function shownoteFootActions(ep, opts = {}) {
    const favorited = !!(ep && ep.favorited);
    const playHint = opts.fromWaitlist ? PLAY_THROUGH_HINT : "\u64AD\u653E\u8FD9\u4E00\u96C6";
    const queueState = opts.queueIndex ? queueButtonState(ep, opts.queueIndex, {
      currentSongId: opts.currentSongId,
      queueSongs: opts.queueSongs
    }) : {
      inQueue: false,
      removeBlocked: false,
      label: QUEUE_ADD_LABEL,
      iconName: QUEUE_ADD_ICON,
      ariaPressed: false,
      ariaDisabled: false
    };
    const queueShort = queueState.inQueue ? QUEUE_IN_SHORT_LABEL : QUEUE_ADD_SHORT_LABEL;
    return [
      {
        key: "play",
        label: "\u64AD\u653E",
        shortLabel: "\u64AD\u653E",
        ariaLabel: playHint,
        title: playHint,
        kind: "primary",
        iconName: "play",
        close: true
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
        close: true
      },
      {
        key: "cast",
        label: "\u6295\u653E\u5230\u97F3\u7BB1",
        shortLabel: "\u6295\u653E",
        ariaLabel: "\u6295\u653E\u5230\u97F3\u7BB1",
        title: "\u6295\u653E\u5230\u97F3\u7BB1",
        kind: "ghost",
        iconName: "speaker",
        close: true
      },
      {
        key: "favorite",
        label: favorited ? "\u53D6\u6D88\u6536\u85CF" : "\u6536\u85CF",
        shortLabel: favorited ? "\u5DF2\u6536\u85CF" : "\u6536\u85CF",
        ariaLabel: favorited ? "\u53D6\u6D88\u6536\u85CF" : "\u6536\u85CF",
        title: favorited ? "\u53D6\u6D88\u6536\u85CF" : "\u6536\u85CF",
        ariaPressed: favorited,
        kind: "ghost",
        iconName: "star",
        // Stay open so the foot can flip 收藏 ↔ 取消收藏 in place (like queue).
        close: false
      }
    ];
  }

  // ui/lib/clipboard.js
  async function copyText(text) {
    const value = String(text ?? "");
    if (!value) return false;
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch (_) {
      }
    }
    if (typeof document === "undefined" || !document.body) return false;
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.setAttribute("aria-hidden", "true");
    ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;";
    document.body.appendChild(ta);
    try {
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, value.length);
      return !!(document.execCommand && document.execCommand("copy"));
    } catch (_) {
      return false;
    } finally {
      try {
        document.body.removeChild(ta);
      } catch (_) {
      }
    }
  }

  // ui/views/channel-dialog.js
  function emptyChannelState(subId = "") {
    return {
      modal: null,
      subId,
      title: "",
      author: "",
      description: "",
      url: "",
      coverUrl: null,
      lastSuccessAt: null,
      lastError: null,
      aboutExpanded: false,
      skipIntroSec: 0,
      skipOutroSec: 0,
      skipEditorRefresh: null,
      episodes: [],
      rendered: 0,
      busy: false,
      /** True until the first episode payload arrives — avoid flashing「共 0 集」. */
      loading: false,
      done: false,
      total: 0,
      truncated: false,
      historyIndexed: false,
      historyIndexStatus: "idle",
      historyIndexError: null,
      feedEpisodeCount: 0,
      capped: false,
      earliestConfirmed: false,
      historyIndexLimit: DEFAULT_HISTORY_INDEX_LIMIT
    };
  }
  function prefillChannelFromSubs(subId) {
    const sub = (getData().subs || []).find((s) => s && s.id === subId);
    if (!sub) return;
    state2.title = sub.title || "";
    state2.author = sub.author || "";
    state2.description = sub.description || "";
    state2.url = sub.url || "";
    state2.coverUrl = sub.coverUrl || null;
    state2.lastSuccessAt = sub.lastSuccessAt || null;
    state2.lastError = sub.lastError || null;
    const known = typeof sub.episodeCount === "number" && sub.episodeCount >= 0 ? sub.episodeCount : Array.isArray(sub.episodes) ? sub.episodes.length : 0;
    if (known > 0) state2.total = known;
    state2.skipIntroSec = trimSecondsFor(sub.skipIntroSec, 0);
    state2.skipOutroSec = trimSecondsFor(sub.skipOutroSec, 0);
  }
  var state2 = emptyChannelState();
  function resetChannelState() {
    state2 = emptyChannelState();
  }
  function episodeFingerprint(ep) {
    if (!ep) return "";
    return String(ep.guid || ep.enclosureUrl || ep.id || ep.title || "");
  }
  function askAddAllConfirm(body, count, cap = DEFAULT_HISTORY_INDEX_LIMIT) {
    return new Promise((resolve) => {
      const box = body.querySelector("#channelAddAllConfirm");
      const addBtn = body.querySelector("#channelAddAll");
      if (!box) {
        resolve(false);
        return;
      }
      const prevDisabled = addBtn ? addBtn.disabled : false;
      if (addBtn) addBtn.disabled = true;
      box.hidden = false;
      box.innerHTML = `<p>${escapeHtml(addAllConfirmCopy(count, cap))}</p><div class="channel-addall-confirm__actions"><button type="button" class="btn btn--ghost btn--sm" data-addall="no">\u53D6\u6D88</button><button type="button" class="btn btn--primary btn--sm" data-addall="yes">\u786E\u5B9A\u52A0\u5165\u6574\u8868</button></div>`;
      const done = (value) => {
        box.hidden = true;
        box.innerHTML = "";
        if (addBtn) addBtn.disabled = prevDisabled;
        resolve(value);
      };
      box.querySelector('[data-addall="yes"]').addEventListener("click", () => done(true));
      box.querySelector('[data-addall="no"]').addEventListener("click", () => done(false));
    });
  }
  function pagerText() {
    if (!state2.total) return "";
    if (state2.done || state2.rendered >= state2.total) return "";
    return `\u5DF2\u663E\u793A ${state2.rendered} / ${state2.total} \u96C6`;
  }
  function paintIndexStatus(body) {
    const el2 = body.querySelector("#channelIndexStatus");
    const btn = body.querySelector("#channelIndexHistory");
    if (!el2) return;
    const copy = historyIndexCopy({
      status: state2.historyIndexStatus,
      error: state2.historyIndexError,
      indexedCount: state2.total,
      feedAvailableCount: state2.feedEpisodeCount,
      truncated: state2.truncated,
      capped: state2.capped,
      cap: state2.historyIndexLimit || DEFAULT_HISTORY_INDEX_LIMIT,
      earliestConfirmed: state2.earliestConfirmed,
      earliestKept: state2.earliestConfirmed
    });
    el2.hidden = !copy.text;
    el2.className = "channel-index-status muted" + (copy.tone ? " is-" + copy.tone : "");
    el2.textContent = copy.text;
    paintFootVisibility(body);
    if (btn) {
      const running = state2.historyIndexStatus === "running";
      btn.disabled = running;
      btn.setAttribute("aria-busy", running ? "true" : "false");
      const label = btn.querySelector("[data-index-label]");
      if (label) label.textContent = running ? "\u6B63\u5728\u7D22\u5F15\u2026" : state2.historyIndexStatus === "error" ? "\u91CD\u8BD5\u7D22\u5F15\u5386\u53F2" : "\u7D22\u5F15\u5386\u53F2";
    }
  }
  function paintFootVisibility(body) {
    const foot = body.querySelector(".channel-dialog__foot");
    if (!foot) return;
    const visible = Array.from(foot.children).some((el2) => {
      if (el2.hidden) return false;
      if (el2.tagName === "BUTTON") return true;
      return String(el2.textContent || "").trim().length > 0;
    });
    foot.hidden = !visible;
  }
  function paintPager(body) {
    const status = body.querySelector("#epBatchStatus");
    const more = body.querySelector("#channelLoadMore");
    const text = pagerText();
    if (status) {
      status.textContent = text;
      status.hidden = !text;
    }
    if (more) {
      more.hidden = !!state2.done || !state2.total;
      more.disabled = !!state2.busy;
    }
    paintFootVisibility(body);
  }
  function channelCoverHtml() {
    const abs = absoluteCoverUrl(state2.coverUrl);
    if (abs) {
      return `<img class="channel-dialog__cover" src="${escapeHtml(abs)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`;
    }
    const letter = String(state2.title || "?").trim().charAt(0).toUpperCase() || "?";
    return `<div class="channel-dialog__cover cover-ph" style="background:${colorFromString(state2.title || "")}">${escapeHtml(letter)}</div>`;
  }
  function paintHero(body) {
    const cover = body.querySelector("#channelHeroCover");
    const title = body.querySelector("#channelHeroTitle");
    const author = body.querySelector("#channelHeroAuthor");
    const count = body.querySelector("#channelHeroCount");
    const desc = body.querySelector("#channelDesc");
    const moreBtn = body.querySelector("#channelDescMore");
    const extra = body.querySelector("#channelAboutExtra");
    const urlEl = body.querySelector("#channelUrl");
    const lastEl = body.querySelector("#channelLastSuccess");
    if (cover) cover.innerHTML = channelCoverHtml();
    if (title) title.textContent = state2.title || "";
    if (author) {
      const a = String(state2.author || "").trim();
      author.hidden = !a;
      author.textContent = a;
    }
    if (count) {
      if (state2.loading && !state2.total) count.textContent = "\u52A0\u8F7D\u4E2D\u2026";
      else count.textContent = state2.total ? `\u5171 ${state2.total} \u96C6` : "\u5171 0 \u96C6";
    }
    const text = String(state2.description || "").trim();
    const hasDesc = !!text;
    if (desc) {
      desc.hidden = !hasDesc;
      desc.textContent = text;
      desc.classList.toggle("is-expanded", !!state2.aboutExpanded);
    }
    if (moreBtn) {
      moreBtn.hidden = !hasDesc;
      moreBtn.textContent = state2.aboutExpanded ? "\u6536\u8D77" : "\u66F4\u591A";
      moreBtn.setAttribute("aria-expanded", state2.aboutExpanded ? "true" : "false");
    }
    if (extra) {
      extra.hidden = hasDesc ? !state2.aboutExpanded : false;
    }
    if (urlEl) {
      urlEl.textContent = state2.url || "";
      urlEl.title = state2.url || "";
    }
    if (lastEl) {
      if (state2.loading && !state2.lastSuccessAt) lastEl.textContent = "\u52A0\u8F7D\u4E2D\u2026";
      else {
        lastEl.textContent = state2.lastSuccessAt ? `\u4E0A\u6B21\u5237\u65B0\u6210\u529F ${fmtTime(state2.lastSuccessAt)}` : "\u8FD8\u6CA1\u6709\u6210\u529F\u5237\u65B0\u8BB0\u5F55";
      }
    }
    paintSkipEditor(body);
  }
  function paintSkipEditor(body) {
    const box = body.querySelector("#channelSkipPanel");
    const mount = body.querySelector("#channelSkipMount");
    const valueEl = body.querySelector("[data-channel-skip-value]");
    if (!box || !mount) return;
    const updateSummary = (intro, outro) => {
      if (valueEl) valueEl.textContent = skipSummary(intro, outro);
    };
    updateSummary(state2.skipIntroSec, state2.skipOutroSec);
    if (box.dataset.boundReady === "1") {
      if (state2.skipEditorRefresh) {
        state2.skipEditorRefresh({
          skipIntroSec: state2.skipIntroSec,
          skipOutroSec: state2.skipOutroSec
        });
      }
      return;
    }
    box.dataset.boundReady = "1";
    const build = () => {
      if (state2.skipEditorRefresh || mount.childElementCount) return;
      const onSaved = (v) => {
        state2.skipIntroSec = v.intro;
        state2.skipOutroSec = v.outro;
        updateSummary(v.intro, v.outro);
      };
      const editor = renderSkipEditor({
        subscriptionId: state2.subId,
        skipIntroSec: state2.skipIntroSec,
        skipOutroSec: state2.skipOutroSec,
        onSaved
      });
      mount.appendChild(editor);
      const handle = bindSkipEditor(editor, {
        subscriptionId: state2.subId,
        skipIntroSec: state2.skipIntroSec,
        skipOutroSec: state2.skipOutroSec,
        onSaved
      });
      state2.skipEditorRefresh = handle.refresh;
    };
    box.addEventListener("toggle", () => {
      if (box.open) build();
    });
    if (box.open) build();
  }
  function setModalTitle(text) {
    const titleEl = document.getElementById("appModalTitle");
    if (!titleEl) return;
    titleEl.textContent = text || "";
    titleEl.style.display = text ? "" : "none";
  }
  function renderNextBatch(body) {
    const list = body.querySelector("#channelEpList");
    if (!list || state2.done) return;
    const page = pageEpisodes(state2.episodes, state2.rendered, EPISODE_PAGE_SIZE);
    if (!page.items.length) {
      state2.done = true;
      paintPager(body);
      return;
    }
    const startIdx = state2.rendered;
    const qOpts = {
      currentSongId: currentSongId(),
      queueSongs: getData().queueSongs
    };
    const queueIndex = buildQueueIndex(qOpts.queueSongs);
    const html = page.items.map((ep, i) => {
      const idx = startIdx + i;
      const queueState = queueButtonState(ep, queueIndex, qOpts);
      return episodeRowHtml(ep, idx, {
        showDate: true,
        actions: [
          {
            act: "queue",
            iconName: queueState.iconName,
            title: queueState.label,
            cls: queueState.inQueue ? "is-in-queue" : "",
            attrs: queueButtonAttrs(ep, queueIndex, qOpts)
          },
          {
            act: "fav",
            iconName: "star",
            title: "\u6536\u85CF",
            cls: "icon-btn--star",
            attrs: `aria-pressed="${ep.favorited ? "true" : "false"}"`
          }
        ],
        moreHtml: moreMenuHtml(
          [{ key: "cast", label: "\u6295\u653E\u5230\u97F3\u7BB1", iconName: "speaker", attrs: `data-idx="${idx}"` }],
          "ch-" + idx
        )
      });
    }).join("");
    const wrapper = document.createElement("div");
    wrapper.innerHTML = html;
    bindRowInteractions(wrapper, state2.episodes);
    while (wrapper.firstChild) list.appendChild(wrapper.firstChild);
    state2.rendered = page.nextOffset;
    state2.done = !page.hasMore;
    paintPager(body);
  }
  function fillToScroll(body) {
    const list = body.querySelector("#channelEpList");
    if (!list) return;
    let guard = 0;
    while (!state2.done && list.scrollHeight <= list.clientHeight + 8 && guard < 50) {
      const before = state2.rendered;
      renderNextBatch(body);
      guard += 1;
      if (state2.rendered === before) break;
    }
  }
  function applyEpisodePayload(data2, subId) {
    state2.subId = subId;
    state2.title = data2.title || subId;
    state2.author = typeof data2.author === "string" ? data2.author : "";
    state2.description = typeof data2.description === "string" ? data2.description : "";
    state2.url = typeof data2.url === "string" ? data2.url : state2.url || "";
    state2.coverUrl = data2.coverUrl || null;
    state2.lastSuccessAt = typeof data2.lastSuccessAt === "number" && Number.isFinite(data2.lastSuccessAt) ? data2.lastSuccessAt : null;
    state2.lastError = typeof data2.lastError === "string" && data2.lastError ? data2.lastError : null;
    state2.skipIntroSec = trimSecondsFor(
      data2.skipIntroSec != null ? data2.skipIntroSec : (getData().subs || []).find((s) => s && s.id === subId)?.skipIntroSec,
      0
    );
    state2.skipOutroSec = trimSecondsFor(
      data2.skipOutroSec != null ? data2.skipOutroSec : (getData().subs || []).find((s) => s && s.id === subId)?.skipOutroSec,
      0
    );
    state2.episodes = (data2.episodes || []).map((ep) => ({
      ...ep,
      subscriptionId: ep.subscriptionId || subId,
      showTitle: ep.showTitle || state2.title
    }));
    state2.total = Number(data2.total != null ? data2.total : state2.episodes.length) || state2.episodes.length;
    state2.truncated = !!data2.truncated;
    state2.historyIndexed = !!data2.historyIndexed;
    state2.historyIndexStatus = data2.historyIndexStatus || "idle";
    state2.historyIndexError = data2.historyIndexError || null;
    state2.feedEpisodeCount = Number(data2.feedEpisodeCount) || state2.total;
    state2.capped = !!data2.capped;
    state2.earliestConfirmed = !!data2.earliestConfirmed;
    state2.historyIndexLimit = Number(data2.historyIndexLimit || data2.cap) || DEFAULT_HISTORY_INDEX_LIMIT;
  }
  async function loadEpisodes(body, subId, opts = {}) {
    const list = body.querySelector("#channelEpList");
    if (!list) return;
    const preserve = !!opts.preserve && state2.subId === subId && state2.rendered > 0;
    const keepShown = preserve ? preservedRenderCount({
      previousShown: state2.rendered,
      previousSubId: state2.subId,
      nextSubId: subId,
      nextTotal: state2.total
    }) : 0;
    const scrollTop = preserve ? list.scrollTop : 0;
    if (!preserve) {
      state2.rendered = 0;
      state2.done = false;
      list.innerHTML = '<div class="empty">\u52A0\u8F7D\u4E2D\u2026</div>';
    }
    state2.busy = true;
    paintPager(body);
    let data2;
    try {
      data2 = await api.getEpisodes(subId);
    } catch (e) {
      list.innerHTML = `<div class="empty">\u52A0\u8F7D\u5267\u96C6\u5931\u8D25\uFF1A${escapeHtml(String(e))}</div>`;
      state2.loading = false;
      state2.busy = false;
      state2.done = true;
      paintHero(body);
      paintPager(body);
      return;
    }
    if (!data2 || !data2.ok) {
      list.innerHTML = `<div class="empty">${escapeHtml(data2 && data2.error || "\u52A0\u8F7D\u5267\u96C6\u5931\u8D25")}</div>`;
      state2.loading = false;
      state2.busy = false;
      state2.done = true;
      paintHero(body);
      paintPager(body);
      return;
    }
    applyEpisodePayload(data2, subId);
    state2.loading = false;
    setModalTitle(state2.title || "");
    paintHero(body);
    paintIndexStatus(body);
    const target = preserve ? preservedRenderCount({
      previousShown: keepShown || state2.rendered,
      previousSubId: subId,
      nextSubId: subId,
      nextTotal: state2.total
    }) : 0;
    state2.rendered = 0;
    state2.done = false;
    list.innerHTML = "";
    if (!state2.episodes.length) {
      list.innerHTML = '<div class="empty">\u8BE5\u8BA2\u9605\u8FD8\u6CA1\u6709\u5267\u96C6\u7D22\u5F15\u3002\u70B9\u300C\u5237\u65B0\u300D\u6216\u300C\u7D22\u5F15\u5386\u53F2\u300D\u91CD\u65B0\u62C9\u53D6\u3002</div>';
      state2.busy = false;
      state2.done = true;
      paintPager(body);
      return;
    }
    const want = Math.max(EPISODE_PAGE_SIZE, target);
    while (state2.rendered < want && !state2.done) renderNextBatch(body);
    state2.busy = false;
    paintPager(body);
    requestAnimationFrame(() => {
      fillToScroll(body);
      if (preserve) list.scrollTop = scrollTop;
    });
  }
  async function openChannelDialog(subId) {
    if (!subId) return;
    state2 = emptyChannelState(subId);
    state2.busy = true;
    state2.loading = true;
    prefillChannelFromSubs(subId);
    const body = document.createElement("div");
    body.className = "channel-dialog";
    const initialCount = state2.loading && !state2.total ? "\u52A0\u8F7D\u4E2D\u2026" : state2.total ? `\u5171 ${state2.total} \u96C6` : "\u52A0\u8F7D\u4E2D\u2026";
    body.innerHTML = `<div class="channel-dialog__head"><div class="channel-dialog__hero"><div class="channel-dialog__cover-wrap" id="channelHeroCover"></div><div class="channel-dialog__hero-text"><div class="channel-dialog__hero-title" id="channelHeroTitle"></div><div class="channel-dialog__hero-author muted" id="channelHeroAuthor" hidden></div><div class="channel-dialog__hero-count muted" id="channelHeroCount">${escapeHtml(initialCount)}</div></div></div><div class="channel-dialog__about"><div class="channel-dialog__desc" id="channelDesc" hidden></div><button type="button" class="channel-dialog__more" id="channelDescMore" aria-expanded="false" hidden>\u66F4\u591A</button><div class="channel-dialog__about-extra" id="channelAboutExtra" hidden><div class="channel-dialog__url-row"><code class="channel-dialog__url" id="channelUrl"></code><button type="button" class="btn btn--ghost btn--sm" id="channelCopyUrl" title="\u590D\u5236\u6E90\u5730\u5740"><span data-icon="copy" data-size="14"></span><span>\u590D\u5236</span></button></div><div class="channel-dialog__last-success muted" id="channelLastSuccess"></div></div></div><details class="channel-dialog__skip" id="channelSkipPanel"><summary class="channel-dialog__skip-summary"><span>\u8DF3\u8FC7\u7247\u5934\u7247\u5C3E</span><span class="muted channel-dialog__skip-value" data-channel-skip-value></span></summary><p class="muted channel-dialog__skip-hint">\u672C\u673A\u751F\u6548\uFF0C\u4E0D\u5F71\u54CD\u6295\u653E\u97F3\u7BB1\u3002\u6709\u4E2D\u9014\u8FDB\u5EA6\u65F6\u4ECD\u4ECE\u8FDB\u5EA6\u7EED\u64AD\u3002</p><div class="channel-dialog__skip-mount" id="channelSkipMount"></div></details><div class="channel-dialog__actions"><button type="button" class="chip-btn" id="channelRefresh" title="\u5237\u65B0\u8BE5\u9891\u9053\u6700\u8FD1\u8282\u76EE\u7684\u81EA\u52A8\u7D22\u5F15"><span data-icon="rotateCcw" data-size="14"></span><span data-refresh-label>\u5237\u65B0</span></button><button type="button" class="chip-btn" id="channelIndexHistory" title="\u6839\u636E\u8BE5\u9891\u9053\u6E90\u4E2D\u73B0\u6709\u6761\u76EE\u8865\u5EFA\u5386\u53F2\u7D22\u5F15\uFF0C\u4E0D\u4F1A\u627E\u56DE\u6E90\u91CC\u6CA1\u6709\u7684\u8282\u76EE"><span data-icon="history" data-size="14"></span><span data-index-label>\u7D22\u5F15\u5386\u53F2</span></button><button type="button" class="chip-btn" id="channelAddAll" title="\u5C06\u5F53\u524D\u5DF2\u7D22\u5F15\u5267\u96C6\u5168\u90E8\u8FFD\u52A0\u5230\u300C\u64AD\u5BA2\u300D\u5217\u8868\u672B\u5C3E"><span data-icon="listPlus" data-size="14"></span><span>\u5168\u90E8\u52A0\u5165</span></button></div></div><div class="channel-addall-confirm" id="channelAddAllConfirm" hidden></div><div class="ep-list channel-dialog__list" id="channelEpList"></div><div class="channel-dialog__foot" hidden><div class="ep-batch-status muted" id="epBatchStatus" hidden></div><div class="channel-index-status muted" id="channelIndexStatus" hidden></div><button type="button" class="btn btn--ghost btn--sm" id="channelLoadMore" hidden>\u52A0\u8F7D\u66F4\u591A</button></div>`;
    const list = body.querySelector("#channelEpList");
    list.innerHTML = '<div class="empty">\u52A0\u8F7D\u4E2D\u2026</div>';
    hydrateIconSlots(body);
    const channelRefreshBtn = body.querySelector("#channelRefresh");
    const stopRefreshUi = onFeedRefreshState(() => {
      applyRefreshButtonBusy(channelRefreshBtn, isChannelRefreshBusy(subId));
    });
    paintHero(body);
    body.querySelector("#channelDescMore").addEventListener("click", () => {
      state2.aboutExpanded = !state2.aboutExpanded;
      paintHero(body);
    });
    body.querySelector("#channelCopyUrl").addEventListener("click", async () => {
      const ok = await copyText(String(state2.url || ""));
      if (ok) notify("\u5DF2\u590D\u5236\u6E90\u5730\u5740", "ok");
      else notify("\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u9009\u62E9\u5730\u5740\u590D\u5236", "warn");
    });
    const stopQueueUi = onQueueChange((index, opts) => {
      const listEl = body.querySelector("#channelEpList");
      if (!listEl) return;
      repaintQueueButtons(listEl, index, opts);
    });
    openModal({
      title: "",
      body,
      size: "wide",
      actions: [],
      closeIcon: "arrowLeft",
      closeLabel: "\u8FD4\u56DE",
      closeLeading: true,
      onClose: () => {
        try {
          stopRefreshUi();
        } catch (_) {
        }
        try {
          stopQueueUi();
        } catch (_) {
        }
        resetChannelState();
      }
    });
    body.querySelector("#channelAddAll").addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      const count = state2.episodes.length;
      if (!count) {
        notify("\u6CA1\u6709\u53EF\u52A0\u5165\u7684\u5267\u96C6", "warn");
        return;
      }
      if (shouldConfirmAddAll(count)) {
        const accepted = await askAddAllConfirm(body, count, state2.historyIndexLimit || DEFAULT_HISTORY_INDEX_LIMIT);
        if (!accepted) {
          notify("\u5DF2\u53D6\u6D88\uFF0C\u672A\u52A0\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868", "muted");
          return;
        }
      }
      const prevHtml = btn.innerHTML;
      if (btn.dataset.busy === "1") return;
      btn.dataset.busy = "1";
      btn.disabled = true;
      btn.textContent = "\u6B63\u5728\u52A0\u5165\u2026";
      try {
        const r = await api.queueAddShow(subId);
        if (!r || r.ok === false) {
          notify(r && r.error || "\u52A0\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868\u5931\u8D25", "err");
          return;
        }
        const added = Number(r.added) || 0;
        const skipped = Number(r.skipped) || 0;
        if (added > 0) {
          notify(`\u5DF2\u8FFD\u52A0 ${added} \u96C6\u5230\u300C\u64AD\u5BA2\u300D\u5217\u8868\u672B\u5C3E`, "ok");
          await reloadQueue().catch(() => {
          });
          if (Array.isArray(r.songIds) && r.songIds.length) {
            void mirrorPodcastAddsToHostQueue(r.songIds);
          }
        } else if (skipped > 0) {
          notify(`\u8FD9 ${skipped} \u96C6\u5DF2\u7ECF\u5728\u300C\u64AD\u5BA2\u300D\u5217\u8868\u91CC`, "muted");
        } else {
          notify("\u6CA1\u6709\u53EF\u52A0\u5165\u7684\u5267\u96C6", "warn");
        }
      } catch (e) {
        notify(`\u52A0\u5165\u300C\u64AD\u5BA2\u300D\u5217\u8868\u5931\u8D25\uFF1A${String(e && e.message || e)}`, "err");
      } finally {
        btn.dataset.busy = "";
        btn.disabled = false;
        btn.innerHTML = prevHtml;
      }
    });
    channelRefreshBtn.addEventListener("click", async () => {
      if (isChannelRefreshBusy(subId)) return;
      const prevTotal = state2.total;
      const prevTop = episodeFingerprint(state2.episodes[0]);
      try {
        const r = await runFeedRefreshOne({
          subscriptionId: subId,
          refreshOne: () => api.refreshOne(subId),
          afterRefresh: async (result) => {
            if (!result || result.noop) return;
            const wait = await awaitRefreshAccept(result, api, { subscriptionId: subId });
            if (wait.skipped) {
              notify(REFRESH_BUSY_TOAST, "warn");
              return;
            }
            if (wait.timedOut) {
              notify(REFRESH_STILL_RUNNING_TOAST, "warn");
              return;
            }
            await loadEpisodes(body, subId, { preserve: true });
            if (state2.lastError) {
              notify(humanizeRefreshFailure(state2.lastError), "err");
              return;
            }
            if (result.ok || result.started) {
              const unchanged = state2.total === prevTotal && episodeFingerprint(state2.episodes[0]) === prevTop;
              notify(unchanged ? REFRESH_UP_TO_DATE_TOAST : "\u5DF2\u5237\u65B0\u8BE5\u9891\u9053", unchanged ? "muted" : "ok");
            } else {
              notify(humanizeRefreshFailure(result), "err");
            }
          }
        });
        if (r && r.noop) return;
      } catch (e) {
        if (isSkippedBusy(e)) {
          notify(REFRESH_BUSY_TOAST, "warn");
          void trackRemoteRefreshBusy(api);
          return;
        }
        notify(humanizeRefreshFailure(e), "err");
        await loadEpisodes(body, subId, { preserve: true });
      }
    });
    body.querySelector("#channelIndexHistory").addEventListener("click", async () => {
      state2.historyIndexStatus = "running";
      state2.historyIndexError = null;
      paintIndexStatus(body);
      notify("\u6B63\u5728\u7D22\u5F15\u8BE5\u9891\u9053\u7684\u5386\u53F2\u8282\u76EE\u2026", "muted");
      try {
        const r = await api.indexHistory(subId);
        if (r && r.alreadyRunning) {
          state2.historyIndexStatus = "running";
          notify("\u8BE5\u9891\u9053\u6B63\u5728\u7D22\u5F15\uFF0C\u8BF7\u7A0D\u5019", "warn");
          paintIndexStatus(body);
          return;
        }
        if (!r || !r.ok) {
          state2.historyIndexStatus = "error";
          state2.historyIndexError = r && (r.error || r.historyIndexError) || "\u7D22\u5F15\u5931\u8D25";
          paintIndexStatus(body);
          notify(state2.historyIndexError, "err");
          return;
        }
        state2.historyIndexStatus = "success";
        state2.feedEpisodeCount = Number(r.feedAvailableCount) || 0;
        state2.capped = !!r.capped;
        state2.truncated = !!r.truncated;
        state2.earliestConfirmed = !!r.earliestConfirmed;
        state2.historyIndexLimit = Number(r.cap || r.historyIndexLimit) || DEFAULT_HISTORY_INDEX_LIMIT;
        const copy = historyIndexCopy({
          status: "success",
          indexedCount: r.indexedCount,
          feedAvailableCount: r.feedAvailableCount,
          capped: r.capped,
          cap: state2.historyIndexLimit,
          earliestConfirmed: state2.earliestConfirmed,
          earliestKept: state2.earliestConfirmed
        });
        notify(copy.text || HISTORY_INDEX_COMPLETE_TOAST, copy.text ? "ok" : "muted");
        await loadEpisodes(body, subId, { preserve: true });
      } catch (e) {
        state2.historyIndexStatus = "error";
        state2.historyIndexError = String(e);
        paintIndexStatus(body);
        notify(String(e), "err");
      }
    });
    body.querySelector("#channelLoadMore").addEventListener("click", () => {
      if (state2.busy || state2.done) return;
      renderNextBatch(body);
    });
    list.addEventListener(
      "scroll",
      () => {
        if (state2.done || state2.busy) return;
        if (list.scrollTop + list.clientHeight >= list.scrollHeight - 120) {
          renderNextBatch(body);
        }
      },
      { passive: true }
    );
    await loadEpisodes(body, subId);
  }

  // ui/views/show-note.js
  var context = null;
  var unbindQueueRepaint = null;
  var unbindPlayback = null;
  var shownoteGen = 0;
  function disposeShownoteQueueBindings() {
    if (typeof unbindQueueRepaint === "function") {
      unbindQueueRepaint();
      unbindQueueRepaint = null;
    }
    if (typeof unbindPlayback === "function") {
      unbindPlayback();
      unbindPlayback = null;
    }
  }
  function resolveEpisodeDurationSec(ep) {
    if (!ep) return null;
    const top = Number(ep.durationSec);
    if (Number.isFinite(top) && top > 0) return top;
    const fromProg = ep.progress != null ? Number(ep.progress.durationSec) : NaN;
    if (Number.isFinite(fromProg) && fromProg > 0) return fromProg;
    const dur = Number(ep.duration);
    if (Number.isFinite(dur) && dur > 0) return dur;
    return null;
  }
  function noteBodyOf(ep) {
    if (!ep) return "";
    const raw = ep.showNote || ep.description || "";
    return typeof raw === "string" ? raw : "";
  }
  function hydrateEpisodeFromStore(ep) {
    if (!ep) return ep;
    const key = episodeKey(ep.feedUrl, ep.guid);
    if (!key) return ep;
    const data2 = getData();
    for (const list of [data2.recent, data2.episodes, data2.favorites, data2.history, data2.queueSongs]) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!item || episodeKey(item.feedUrl, item.guid) !== key) continue;
        if (!noteBodyOf(ep) && noteBodyOf(item)) {
          ep.showNote = item.showNote || item.description;
          ep.hasShowNote = true;
        }
        if (ep.durationSec == null && item.durationSec != null) ep.durationSec = item.durationSec;
        if ((!Array.isArray(ep.chapters) || ep.chapters.length < 2) && Array.isArray(item.chapters) && item.chapters.length >= 2) {
          ep.chapters = item.chapters;
        }
        if (!ep.subscriptionId && item.subscriptionId) ep.subscriptionId = item.subscriptionId;
        if (!ep.showTitle && (item.showTitle || item.album || item.artist)) {
          ep.showTitle = item.showTitle || item.album || item.artist;
        }
        return ep;
      }
    }
    return ep;
  }
  function renderShowNoteHtml(ep) {
    const note = noteBodyOf(ep);
    if (note.trim() || /<img\b/i.test(note)) {
      return looksLikeHtml(note) ? sanitizeShowNote(note) : `<p>${escapeHtml(note).replace(/\n{2,}/g, "</p><p>").replace(/\n/g, "<br />")}</p>`;
    }
    if (ep && ep.hasShowNote) {
      return `<p class="muted">\u6B63\u5728\u52A0\u8F7D ShowNote\u2026</p>`;
    }
    return `<p class="muted">\u6682\u65E0 ShowNote\u3002\u53EF\u5728\u300C\u8BA2\u9605\u300D\u4E2D\u5237\u65B0\u8BE5\u8282\u76EE\u540E\u518D\u8BD5\u3002</p>`;
  }
  function chaptersForShowNote(ep) {
    const list = ep && Array.isArray(ep.chapters) ? ep.chapters : [];
    const out = [];
    for (const ch of list) {
      if (!ch || typeof ch !== "object") continue;
      const start = Number(ch.startSec);
      if (!Number.isFinite(start) || start < 0) continue;
      const title = typeof ch.title === "string" ? ch.title.trim() : "";
      out.push({ startSec: Math.round(start), title: title || `\u7AE0\u8282 ${Math.round(start)}s` });
    }
    return out.length >= 2 ? out : [];
  }
  function renderChaptersHtml(ep) {
    const chapters = chaptersForShowNote(ep);
    if (!chapters.length) return "";
    const items = chapters.map(
      (ch) => `<button type="button" class="sn-chapters__item" data-sn-chapter="${ch.startSec}"><span class="sn-chapters__time">${escapeHtml(fmtSec(ch.startSec))}</span><span class="sn-chapters__title">${escapeHtml(ch.title)}</span></button>`
    ).join("");
    return `<details class="sn-chapters"><summary class="sn-chapters__summary">\u7AE0\u8282\uFF08${chapters.length}\uFF09</summary><div class="sn-chapters__list">${items}</div></details>`;
  }
  function isPlayingThisEpisode(ep) {
    if (!ep) return false;
    const playingId = currentSongId();
    if (playingId == null) return false;
    const sid = ep.songId != null && ep.songId !== "" ? Number(ep.songId) : null;
    if (sid != null && Number.isFinite(sid) && Number(playingId) === sid) return true;
    const snap = get();
    const cur = snap && snap.current;
    if (!cur) return false;
    return !!(cur.feedUrl && cur.guid && episodeKey(cur.feedUrl, cur.guid) === episodeKey(ep.feedUrl, ep.guid));
  }
  function bindShownoteChapters(root, ep) {
    if (!root || !ep) return;
    root.querySelectorAll("[data-sn-chapter]").forEach((btn) => {
      if (btn.dataset.bound === "1") return;
      btn.dataset.bound = "1";
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const startSec = Number(btn.getAttribute("data-sn-chapter"));
        if (!Number.isFinite(startSec) || startSec < 0) return;
        if (isPlayingThisEpisode(ep)) {
          seek(startSec).catch(() => {
          });
          closeShowNote();
          return;
        }
        closeShowNote();
        void playEpisode(episodePayload(ep), { startAtSec: startSec });
      });
    });
  }
  function paintShownoteBody(root, ep) {
    const snBody = root && root.querySelector ? root.querySelector("#snBody") : null;
    if (!snBody) return;
    snBody.innerHTML = renderShowNoteHtml(ep);
  }
  function resolveShownoteSubscriptionId(ep) {
    if (!ep) return "";
    if (ep.subscriptionId) return String(ep.subscriptionId);
    const feed = normalizeFeedKey(ep.feedUrl);
    if (!feed) return "";
    const hit = (getData().subs || []).find((s) => s && normalizeFeedKey(s.url) === feed);
    return hit && hit.id ? String(hit.id) : "";
  }
  function metaLineHtml(ep) {
    const parts = [];
    const ms = ep.pubDateMs || (ep.pubDate ? Date.parse(ep.pubDate) : null);
    if (ms && Number.isFinite(ms)) parts.push(`<span>${escapeHtml(fmtTime(ms))}</span>`);
    const show = ep.showTitle || ep.album || ep.artist;
    if (show) {
      const subId = resolveShownoteSubscriptionId(ep);
      parts.push(
        subId ? `<button type="button" class="channel-link sn-channel" data-sn-channel="${escapeHtml(
          subId
        )}" title="\u67E5\u770B\u9891\u9053">${escapeHtml(show)}</button>` : `<span>${escapeHtml(show)}</span>`
      );
    }
    const dur = resolveEpisodeDurationSec(ep);
    if (dur) parts.push(`<span>${escapeHtml(fmtSec(dur))}</span>`);
    return parts.join(`<span class="sn-meta-sep" aria-hidden="true"> \xB7 </span>`);
  }
  function paintShownoteMeta(root, ep) {
    const meta = root && root.querySelector ? root.querySelector(".sn-meta") : null;
    if (!meta) return;
    meta.innerHTML = metaLineHtml(ep);
    bindShownoteChannel(meta);
  }
  function bindShownoteChannel(root) {
    if (!root) return;
    root.querySelectorAll("[data-sn-channel]").forEach((btn) => {
      if (btn.dataset.bound === "1") return;
      btn.dataset.bound = "1";
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const id = btn.getAttribute("data-sn-channel");
        if (!id) return;
        closeShowNote();
        void openChannelDialog(id);
      });
    });
  }
  function queueOpts() {
    const data2 = getData();
    return {
      queueIndex: buildQueueIndex(data2.queueSongs),
      currentSongId: currentSongId(),
      queueSongs: data2.queueSongs
    };
  }
  function paintShownoteQueueFoot() {
    const foot = $("appModalFoot");
    if (!foot || !context) return;
    const opts = queueOpts();
    repaintQueueButtons(foot, opts.queueIndex, opts);
  }
  function paintShownoteFavoriteFoot() {
    const foot = $("appModalFoot");
    if (!foot || !context) return;
    const btn = foot.querySelector("[data-shownote-fav]");
    if (!btn) return;
    const favAct = shownoteFootActions(context, queueOpts()).find((a) => a.key === "favorite");
    if (!favAct) return;
    btn.setAttribute("aria-pressed", favAct.ariaPressed ? "true" : "false");
    btn.setAttribute("aria-label", favAct.ariaLabel);
    btn.title = favAct.title || favAct.ariaLabel;
    const full = btn.querySelector(".btn-label-full");
    const short = btn.querySelector(".btn-label-short");
    if (full) full.textContent = favAct.label;
    if (short) short.textContent = favAct.shortLabel;
  }
  async function enrichShownoteDuration(ep, body, gen) {
    if (!ep || !ep.feedUrl || !ep.guid) return;
    if (resolveEpisodeDurationSec(ep)) return;
    try {
      const pr = await api.getProgressOne(ep.feedUrl, ep.guid);
      if (gen !== shownoteGen || context !== ep) return;
      const next = pr && pr.ok && pr.progress ? Number(pr.progress.durationSec) : NaN;
      if (!Number.isFinite(next) || next <= 0) return;
      ep.durationSec = next;
      paintShownoteMeta(body, ep);
    } catch (_) {
    }
  }
  async function enrichShownoteBody(ep, body, gen) {
    if (!ep) return;
    if (noteBodyOf(ep).trim() || /<img\b/i.test(noteBodyOf(ep))) return;
    hydrateEpisodeFromStore(ep);
    if (noteBodyOf(ep).trim() || /<img\b/i.test(noteBodyOf(ep))) {
      if (gen !== shownoteGen || context !== ep) return;
      paintShownoteBody(body, ep);
      return;
    }
    let subId = ep.subscriptionId || "";
    if (!subId && ep.feedUrl) {
      const feed = normalizeFeedKey(ep.feedUrl);
      const match = (getData().subs || []).find((s) => s && normalizeFeedKey(s.url) === feed);
      if (match) subId = match.id;
    }
    if (!subId) {
      if (gen !== shownoteGen || context !== ep) return;
      ep.hasShowNote = false;
      paintShownoteBody(body, ep);
      return;
    }
    try {
      const key = episodeKey(ep.feedUrl, ep.guid);
      let found = null;
      let offset = 0;
      let exhausted = true;
      for (let page = 0; page < 4; page += 1) {
        const r = await api.getEpisodes(subId, { limit: 80, offset });
        if (gen !== shownoteGen || context !== ep) return;
        if (!r || !r.ok) {
          exhausted = true;
          break;
        }
        const batch = Array.isArray(r.episodes) ? r.episodes : [];
        found = batch.find((item) => item && episodeKey(item.feedUrl || ep.feedUrl, item.guid) === key) || null;
        if (found) break;
        if (!r.hasMore) {
          exhausted = true;
          break;
        }
        exhausted = false;
        const next = Number(r.nextOffset);
        if (!Number.isFinite(next) || next <= offset) break;
        offset = next;
      }
      if (found && noteBodyOf(found)) {
        ep.showNote = found.showNote || found.description;
        ep.hasShowNote = true;
        if (found.durationSec != null && ep.durationSec == null) ep.durationSec = found.durationSec;
        paintShownoteBody(body, ep);
      } else {
        if (exhausted || found) ep.hasShowNote = false;
        paintShownoteBody(body, { ...ep, hasShowNote: false });
      }
      paintShownoteMeta(body, ep);
    } catch (_) {
      if (gen !== shownoteGen || context !== ep) return;
      paintShownoteBody(body, { ...ep, hasShowNote: false });
    }
  }
  function openShowNote(ep, opts = {}) {
    if (!ep) return;
    disposeShownoteQueueBindings();
    shownoteGen += 1;
    const gen = shownoteGen;
    hydrateEpisodeFromStore(ep);
    context = ep;
    const fromWaitlist = !!opts.fromWaitlist;
    const known = resolveEpisodeDurationSec(ep);
    if (known != null && (ep.durationSec == null || ep.durationSec === "")) {
      ep.durationSec = known;
    }
    const body = document.createElement("div");
    body.className = "sn-frame";
    const html = `<div class="sn-head"><div class="sn-meta">${metaLineHtml(ep)}</div><div class="sn-title">${escapeHtml(ep.title || "ShowNote")}</div></div>` + renderChaptersHtml(ep) + `<div class="sn-body" id="snBody">` + renderShowNoteHtml(ep) + `</div>`;
    body.innerHTML = html;
    bindShownoteChannel(body);
    bindShownoteChapters(body, ep);
    const membership = queueOpts();
    const [playAct, queueAct, castAct, favAct] = shownoteFootActions(ep, {
      fromWaitlist,
      ...membership
    });
    const queueAttrs = queueButtonAttrs(ep, membership.queueIndex, membership);
    const key = episodeKey(ep.feedUrl, ep.guid);
    openModal({
      title: "",
      body,
      size: "wide",
      footClass: SHOWNNOTE_FOOT_CLASS,
      onClose: () => {
        disposeShownoteQueueBindings();
        context = null;
        shownoteGen += 1;
      },
      actions: [
        {
          ...playAct,
          onClick: () => {
            playEpisode(episodePayload(ep), { fromWaitlist });
          }
        },
        {
          ...queueAct,
          attrs: queueAttrs,
          dataset: {
            "shownote-queue": "1",
            ...key ? { "queue-key": key } : {},
            ...ep.songId != null && ep.songId !== "" ? { "queue-song": String(ep.songId) } : {},
            ...queueAct.inQueue ? { "in-queue": "1" } : {}
          },
          close: true,
          onClick: async (btn) => {
            const r = await toggleQueueMembership(ep, btn);
            paintShownoteQueueFoot();
            if (r && (r.blocked || r.removed || r.missing || r.already)) return true;
            return void 0;
          }
        },
        {
          ...castAct,
          onClick: () => castToSpeaker(ep.songId, { prepareIfMissing: ep })
        },
        {
          ...favAct,
          dataset: { "shownote-fav": "1" },
          onClick: async (btn) => {
            await toggleFavorite(ep, btn);
            paintShownoteFavoriteFoot();
            return true;
          }
        }
      ]
    });
    unbindQueueRepaint = onQueueChange(() => {
      paintShownoteQueueFoot();
    });
    unbindPlayback = onChange(() => {
      paintShownoteQueueFoot();
    });
    const snBody = body.querySelector("#snBody");
    if (snBody) snBody.scrollTop = 0;
    if (!noteBodyOf(ep).trim() && !/<img\b/i.test(noteBodyOf(ep))) {
      void enrichShownoteBody(ep, body, gen);
    }
    if (!resolveEpisodeDurationSec(ep)) {
      void enrichShownoteDuration(ep, body, gen);
    }
  }
  function closeShowNote() {
    disposeShownoteQueueBindings();
    context = null;
    shownoteGen += 1;
    closeModal();
  }

  // ui/views/row-events.js
  async function defaultPlayToggle(ep, row, items, opts = {}) {
    const snap = get();
    const songId = episodeSongId(ep);
    const isCurrent = songId != null && snap.current && snap.current.songId === songId;
    const playOpts = { fromWaitlist: !!opts.fromWaitlist };
    if (isCurrent && snap.phase === "playing") {
      try {
        await pause();
        await flushProgress();
      } catch (e) {
        notify(String(e), "err");
      }
      return;
    }
    if (songId != null) {
      await playEpisode({ ...episodePayload(ep), songId, showTitle: ep.showTitle }, playOpts);
    } else {
      await playEpisode(episodePayload(ep), playOpts);
    }
  }
  function markBound(el2) {
    if (!el2 || el2.dataset.rowEvBound === "1") return false;
    el2.dataset.rowEvBound = "1";
    return true;
  }
  function episodeFromRow(el2, items) {
    const row = el2 && el2.closest ? el2.closest("[data-row]") : null;
    if (!row || !Array.isArray(items)) return { ep: null, idx: -1, row };
    const songId = row.getAttribute("data-song-id");
    const feed = row.getAttribute("data-feed") || "";
    const guid = row.getAttribute("data-guid") || "";
    let idx = -1;
    if (songId) {
      const n = Number(songId);
      idx = items.findIndex((it) => {
        if (!it) return false;
        const id = it.songId != null ? it.songId : it.id;
        if (id == null) return false;
        if (Number.isFinite(n) && Number(id) === n) return true;
        return String(id) === String(songId);
      });
    }
    if (idx < 0 && (feed || guid)) {
      idx = items.findIndex(
        (it) => String(it && it.feedUrl || "") === feed && String(it && it.guid || "") === guid
      );
    }
    if (idx < 0) {
      const fallback = Number(row.getAttribute("data-idx"));
      if (Number.isFinite(fallback) && items[fallback]) idx = fallback;
    }
    return { ep: idx >= 0 ? items[idx] : null, idx, row };
  }
  function bindRowInteractions(box, items, handlers = {}) {
    if (!box) return;
    const playOpts = handlers.playOpts || {};
    const list = Array.isArray(items) ? items : [];
    bindCoverFallbacks(box);
    box.querySelectorAll("[data-title-tap]").forEach((btn) => {
      if (!markBound(btn)) return;
      btn.addEventListener("click", () => {
        const { ep } = episodeFromRow(btn, list);
        if (ep) openShowNote(ep, playOpts);
      });
      btn.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          const { ep } = episodeFromRow(btn, list);
          if (ep) openShowNote(ep, playOpts);
        }
      });
    });
    box.querySelectorAll("[data-channel-tap]").forEach((btn) => {
      if (!markBound(btn)) return;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const { ep, idx } = episodeFromRow(btn, list);
        if (!ep) return;
        if (handlers.channel) return handlers.channel(ep, idx, btn);
        if (ep.subscriptionId) openChannelDialog(ep.subscriptionId);
      });
    });
    box.querySelectorAll("[data-play-btn]").forEach((btn) => {
      if (!markBound(btn)) return;
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const { ep, idx, row } = episodeFromRow(btn, list);
        if (!ep) return;
        if (handlers.play) return handlers.play(ep, idx, btn);
        await defaultPlayToggle(ep, row, list, playOpts);
      });
    });
    box.querySelectorAll("[data-act]").forEach((btn) => {
      if (!markBound(btn)) return;
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        closePopovers();
        const act = btn.getAttribute("data-act");
        const { ep, idx } = episodeFromRow(btn, list);
        if (handlers[act]) return handlers[act](ep, idx, btn);
        if (!ep) return;
        if (act === "queue") await toggleQueueMembership(ep, btn);
        else if (act === "fav") await toggleFavorite(ep, btn);
      });
    });
    box.querySelectorAll("[data-more-toggle]").forEach((btn) => {
      if (!markBound(btn)) return;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        togglePopover(btn.closest(".more-wrap"));
      });
    });
    box.querySelectorAll("[data-more-act]").forEach((btn) => {
      if (!markBound(btn)) return;
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        closePopovers();
        const act = btn.getAttribute("data-more-act");
        const { ep, idx } = episodeFromRow(btn, list);
        if (handlers[act]) return handlers[act](ep, idx, btn);
        if (!ep) return;
        if (act === "queue") await toggleQueueMembership(ep, btn);
        else if (act === "cast") await castToSpeaker(ep.songId, { prepareIfMissing: ep });
        else if (act === "fav") await toggleFavorite(ep, null);
        else if (act === "skip") {
          const subId = resolveSubscriptionIdForEpisode(ep);
          if (!subId) {
            notify("\u8FD9\u4E00\u96C6\u627E\u4E0D\u5230\u6240\u5C5E\u9891\u9053\uFF0C\u65E0\u6CD5\u8BBE\u7F6E\u8DF3\u8FC7\u5934\u5C3E", "warn");
            return;
          }
          const sub = (getData().subs || []).find((s) => s && String(s.id) === subId) || null;
          const progressPos = ep.progress && ep.progress.positionSec != null ? ep.progress.positionSec : null;
          openSkipEditorModal({
            subscriptionId: subId,
            showTitle: sub && sub.title || ep.showTitle || "",
            skipIntroSec: sub && sub.skipIntroSec,
            skipOutroSec: sub && sub.skipOutroSec,
            // Queue/recent rows keep progress under ep.progress; history keeps it top-level.
            positionSec: progressPos != null ? progressPos : ep.positionSec != null ? ep.positionSec : null
          });
        }
      });
    });
  }

  // ui/views/recent.js
  var recentShown = 0;
  var recentError = null;
  var lastRecentPainted = [];
  var recentLastSuccessAt = 0;
  function setRecentLastSuccessAt(ms) {
    const n = Number(ms);
    recentLastSuccessAt = Number.isFinite(n) && n > 0 ? n : 0;
  }
  function formatRecentIdleHint(ms = recentLastSuccessAt) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return "\u8FD8\u6CA1\u6709\u6210\u529F\u5237\u65B0\u8BB0\u5F55";
    return `\u4E0A\u6B21\u5237\u65B0 ${fmtTime(n)}`;
  }
  function paintRecentRefreshHint(busy) {
    const hint = $("recentRefreshHint");
    applyRefreshHint(hint, !!busy, null, formatRecentIdleHint());
  }
  function recentListSignature(items) {
    if (!Array.isArray(items) || !items.length) return "empty";
    return items.map((ep) => {
      const prog = ep && ep.progress || {};
      return [
        ep && ep.feedUrl || "",
        ep && ep.guid || "",
        ep && ep.title || "",
        ep && ep.favorited ? "1" : "0",
        ep && ep.coverUrl || "",
        prog.completed ? "1" : "0",
        ep && (ep.pubDateMs || ep.pubDate) || ""
      ].join("	");
    }).join("\n");
  }
  function recentEpisodeKey(ep) {
    return `${ep && ep.feedUrl || ""}	${ep && ep.guid || ""}`;
  }
  function planRecentListPatch(prevItems, nextItems) {
    const prev = Array.isArray(prevItems) ? prevItems : [];
    const next = Array.isArray(nextItems) ? nextItems : [];
    if (!next.length) return { kind: "empty", added: [] };
    if (!prev.length) return { kind: "replace", added: [] };
    const prevKeys = prev.map(recentEpisodeKey);
    const nextKeys = next.map(recentEpisodeKey);
    if (nextKeys.join("\n") === prevKeys.join("\n")) {
      return { kind: "same-identity", added: [] };
    }
    if (prevKeys.length <= nextKeys.length && nextKeys.slice(nextKeys.length - prevKeys.length).join("\n") === prevKeys.join("\n")) {
      return { kind: "prepend", added: next.slice(0, nextKeys.length - prevKeys.length) };
    }
    return { kind: "replace", added: [] };
  }
  function setRecentListError(msg) {
    recentError = msg ? String(msg) : null;
  }
  function membershipOpts() {
    const data2 = getData();
    return {
      currentSongId: currentSongId(),
      queueSongs: data2.queueSongs
    };
  }
  function actionsFor(ep, idx) {
    return moreMenuHtml(
      [
        { key: "cast", label: "\u6295\u653E\u5230\u97F3\u7BB1", iconName: "speaker", attrs: `data-idx="${idx}"` },
        { key: "skip", label: "\u8DF3\u8FC7\u7247\u5934\u7247\u5C3E", iconName: "clock", attrs: `data-idx="${idx}"` }
      ],
      "recent-" + idx
    );
  }
  function rowHtml(ep, idx, queueIndex, qOpts) {
    const queueState = queueButtonState(ep, queueIndex, qOpts);
    return episodeRowHtml(ep, idx, {
      showDate: false,
      channelLink: true,
      actions: [
        {
          act: "queue",
          iconName: queueState.iconName,
          title: queueState.label,
          cls: queueState.inQueue ? "is-in-queue" : "",
          attrs: queueButtonAttrs(ep, queueIndex, qOpts)
        },
        {
          act: "fav",
          iconName: "star",
          title: "\u6536\u85CF",
          cls: "icon-btn--star",
          attrs: `aria-pressed="${ep.favorited ? "true" : "false"}"`
        }
      ],
      moreHtml: actionsFor(ep, idx)
    });
  }
  function groupedHtml(rows, queueIndex, qOpts) {
    const groups = /* @__PURE__ */ new Map();
    for (const { ep, idx } of rows) {
      const ms = ep.pubDateMs || (ep.pubDate ? Date.parse(ep.pubDate) : 0);
      const key = dateGroupKey(ms);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ ep, idx });
    }
    return Array.from(groups.entries()).map(([label, groupRows]) => {
      const cards = groupRows.map(({ ep, idx }) => rowHtml(ep, idx, queueIndex, qOpts)).join("");
      return `<div class="date-group"><div class="date-label">${escapeHtml(label)}</div>` + cards + `</div>`;
    }).join("");
  }
  function pagerHtml(hasMore) {
    return `<div class="recent-pager" id="recentPager"><button type="button" class="btn btn--ghost btn--sm" id="recentLoadMore"${hasMore ? "" : " hidden"}>\u52A0\u8F7D\u66F4\u591A</button></div>`;
  }
  function errorBannerHtml(msg) {
    if (!msg) return "";
    return `<div class="recent-list-error empty" id="recentListError" role="alert">${escapeHtml(msg)}</div>`;
  }
  function paintRecentPager(box, total) {
    const more = box && box.querySelector("#recentLoadMore");
    if (!more) return;
    const hasMore = recentShown < total;
    more.hidden = !hasMore;
  }
  function bindRecentLoadMore(box) {
    const more = box.querySelector("#recentLoadMore");
    if (!more || more.dataset.bound === "1") return;
    more.dataset.bound = "1";
    more.addEventListener("click", () => {
      appendRecentPage(box, getData().recent || []);
    });
  }
  function appendRecentPage(box, allItems) {
    const items = allItems || getData().recent || [];
    const page = pageEpisodes(items, recentShown, EPISODE_PAGE_SIZE);
    if (!page.items.length) {
      paintRecentPager(box, items.length);
      return;
    }
    const qOpts = membershipOpts();
    const queueIndex = buildQueueIndex(qOpts.queueSongs);
    const startIdx = recentShown;
    const rows = page.items.map((ep, i) => ({ ep, idx: startIdx + i }));
    const groups = /* @__PURE__ */ new Map();
    for (const row of rows) {
      const ms = row.ep.pubDateMs || (row.ep.pubDate ? Date.parse(row.ep.pubDate) : 0);
      const key = dateGroupKey(ms);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const pager = box.querySelector("#recentPager");
    const wrapper = document.createElement("div");
    for (const [label, groupRows] of groups.entries()) {
      const cardsHtml = groupRows.map(({ ep, idx }) => rowHtml(ep, idx, queueIndex, qOpts)).join("");
      const trailing = trailingDateGroup(box, pager);
      if (trailing && trailingLabel(trailing) === label) {
        const tmp = document.createElement("div");
        tmp.innerHTML = cardsHtml;
        bindRowInteractions(tmp, items);
        while (tmp.firstChild) trailing.appendChild(tmp.firstChild);
      } else {
        const groupEl = document.createElement("div");
        groupEl.className = "date-group";
        groupEl.innerHTML = `<div class="date-label">${escapeHtml(label)}</div>${cardsHtml}`;
        bindRowInteractions(groupEl, items);
        wrapper.appendChild(groupEl);
      }
    }
    while (wrapper.firstChild) {
      if (pager) box.insertBefore(wrapper.firstChild, pager);
      else box.appendChild(wrapper.firstChild);
    }
    recentShown = page.nextOffset;
    paintRecentPager(box, items.length);
  }
  function trailingDateGroup(box, pager) {
    const children = Array.from(box.children).filter((el2) => el2 !== pager && el2.id !== "recentListError");
    for (let i = children.length - 1; i >= 0; i -= 1) {
      if (children[i].classList && children[i].classList.contains("date-group")) return children[i];
    }
    return null;
  }
  function trailingLabel(groupEl) {
    const lab = groupEl && groupEl.querySelector(".date-label");
    return lab ? lab.textContent : "";
  }
  function patchRecentCover(row, ep) {
    const abs = absoluteCoverUrl(ep && ep.coverUrl);
    const img = row.querySelector("[data-cover]");
    if (img) {
      if (abs && img.getAttribute("src") !== abs) img.setAttribute("src", abs);
      return;
    }
    if (!abs) return;
    const btn = row.querySelector(".cover-btn");
    if (btn) btn.innerHTML = coverHtml(ep.coverUrl, ep.title || ep.showTitle);
  }
  function patchRecentRowChrome(box, items) {
    const byKey = /* @__PURE__ */ new Map();
    box.querySelectorAll("[data-row]").forEach((row) => {
      const key = `${row.getAttribute("data-feed") || ""}	${row.getAttribute("data-guid") || ""}`;
      byKey.set(key, row);
    });
    (items || []).forEach((ep, idx) => {
      const row = byKey.get(recentEpisodeKey(ep));
      if (!row) return;
      row.setAttribute("data-idx", String(idx));
      row.querySelectorAll("[data-idx]").forEach((el2) => el2.setAttribute("data-idx", String(idx)));
      const titleBtn = row.querySelector(".ep-title--tap");
      const title = ep && ep.title || "\u672A\u547D\u540D";
      if (titleBtn && titleBtn.textContent !== title) titleBtn.textContent = title;
      patchRecentCover(row, ep);
      const fav = row.querySelector('[data-act="fav"]');
      if (fav) fav.setAttribute("aria-pressed", ep && ep.favorited ? "true" : "false");
      const prog = ep && ep.progress || null;
      if (prog) row.setAttribute("data-progress", JSON.stringify(prog));
      const slot = row.querySelector("[data-prog-slot]");
      if (slot) slot.innerHTML = progressBadgeHtml(prog, ep && ep.durationSec);
    });
  }
  function prependRecentRows(box, added, allItems) {
    if (!added.length) return;
    const qOpts = membershipOpts();
    const queueIndex = buildQueueIndex(qOpts.queueSongs);
    const rows = added.map((ep, idx) => ({ ep, idx }));
    const tmp = document.createElement("div");
    tmp.innerHTML = groupedHtml(rows, queueIndex, qOpts);
    bindRowInteractions(tmp, allItems);
    const newGroups = Array.from(tmp.querySelectorAll(".date-group"));
    const existingFirst = box.querySelector(".date-group");
    const pager = box.querySelector("#recentPager");
    if (existingFirst && newGroups.length && trailingLabel(newGroups[newGroups.length - 1]) === trailingLabel(existingFirst)) {
      const merge = newGroups.pop();
      const cards = Array.from(merge.children).filter(
        (el2) => !(el2.classList && el2.classList.contains("date-label"))
      );
      let anchor = existingFirst.querySelector(".date-label");
      for (const card of cards) {
        if (anchor) anchor.after(card);
        else existingFirst.insertBefore(card, existingFirst.firstChild);
        anchor = card;
      }
    }
    const before = existingFirst || pager || null;
    for (const group of newGroups) {
      box.insertBefore(group, before);
    }
    recentShown += added.length;
    paintRecentPager(box, allItems.length);
  }
  function renderRecent() {
    const box = $("recentList");
    if (!box) return;
    const items = getData().recent || [];
    const sig = recentListSignature(items);
    if (box.dataset.renderSig === sig && !recentError) {
      lastRecentPainted = items.slice();
      return;
    }
    const plan = planRecentListPatch(lastRecentPainted, items);
    const hasRows = !!box.querySelector("[data-row]");
    if (plan.kind === "same-identity" && hasRows && !recentError) {
      box.dataset.renderSig = sig;
      box.classList.remove("is-skeleton");
      patchRecentRowChrome(box, items);
      lastRecentPainted = items.slice();
      bindRowInteractions(box, items);
      return;
    }
    if (plan.kind === "prepend" && hasRows && !recentError) {
      box.dataset.renderSig = sig;
      box.classList.remove("is-skeleton");
      delete box.dataset.bootPending;
      prependRecentRows(box, plan.added, items);
      lastRecentPainted = items.slice();
      return;
    }
    const sigChanged = box.dataset.renderSig !== sig;
    box.dataset.renderSig = sig;
    box.classList.remove("is-skeleton");
    if (!items.length) {
      if (box.dataset.bootPending === "1" && !recentError) return;
      recentShown = 0;
      lastRecentPainted = [];
      const emptyMsg = recentError ? recentError : "\u8FD8\u6CA1\u6709\u66F4\u65B0\u3002\u5148\u5728\u300C\u8BA2\u9605\u300D\u91CC\u6DFB\u52A0\u9891\u9053\u3002";
      box.innerHTML = `<div class="empty${recentError ? " recent-list-error" : ""}"${recentError ? ' role="alert"' : ""}>${escapeHtml(emptyMsg)}</div>`;
      return;
    }
    delete box.dataset.bootPending;
    if (sigChanged || recentShown <= 0) recentShown = 0;
    const qOpts = membershipOpts();
    const queueIndex = buildQueueIndex(qOpts.queueSongs);
    const page = pageEpisodes(items, 0, EPISODE_PAGE_SIZE);
    const initial = page.items.map((ep, idx) => ({ ep, idx }));
    recentShown = page.nextOffset;
    const err = recentError;
    recentError = null;
    box.innerHTML = (err ? errorBannerHtml(err) : "") + groupedHtml(initial, queueIndex, qOpts) + pagerHtml(page.hasMore);
    lastRecentPainted = items.slice();
    bindRowInteractions(box, items);
    bindRecentLoadMore(box);
  }
  var unbindQueueRepaint2 = null;
  function bindRecentQueueState() {
    if (unbindQueueRepaint2) return;
    unbindQueueRepaint2 = onQueueChange((index, opts) => {
      const box = $("recentList");
      if (!box) return;
      repaintQueueButtons(box, index, opts);
    });
  }
  function noteRecentFailure(err, fallback) {
    const msg = humanizeRefreshFailure(err, fallback || "\u52A0\u8F7D\u5931\u8D25");
    setRecentListError(msg);
    const box = $("recentList");
    if (!box) return;
    delete box.dataset.renderSig;
    renderRecent();
  }
  function requestFeedRefresh({ quietBusy = false } = {}) {
    if (isFullRefreshBusy()) return Promise.resolve({ noop: true });
    return runFeedRefresh({
      refreshAll: () => wrapRefreshCall(() => api.refreshAll()),
      afterRefresh: async (r) => {
        if (!r || r.noop) return;
        let lastCompleted = -1;
        const wait = await awaitRefreshAccept(r, api, {
          onStatus: async (status) => {
            const completed = Number(status && status.refreshCompletedCount) || 0;
            if (completed === lastCompleted) return;
            lastCompleted = completed;
            if (completed <= 0) return;
            try {
              await reloadRecent();
              renderRecent();
            } catch (_) {
            }
          }
        });
        if (wait.skipped) {
          if (!quietBusy) notify(REFRESH_BUSY_TOAST, "warn");
          return;
        }
        if (wait.timedOut) {
          if (!quietBusy) notify(REFRESH_STILL_RUNNING_TOAST, "warn");
          return;
        }
        try {
          await reloadRecent();
          await reloadSubs();
          markFeedSynced();
          setRecentLastSuccessAt(Date.now());
          paintRecentRefreshHint(false);
          setRecentListError(null);
          renderRecent();
        } catch (e) {
          if (!quietBusy) {
            notify(humanizeRefreshFailure(e, "\u5237\u65B0\u540E\u8BFB\u53D6\u66F4\u65B0\u5931\u8D25"), "err");
            noteRecentFailure(e, "\u5237\u65B0\u540E\u8BFB\u53D6\u66F4\u65B0\u5931\u8D25");
          }
          return;
        }
        if (!quietBusy && r.ok === false && !r.started && !isSkippedBusy(r)) {
          const msg = humanizeRefreshFailure(r, "\u90E8\u5206\u5237\u65B0\u5931\u8D25");
          notify(msg, "warn");
          noteRecentFailure(r, "\u90E8\u5206\u5237\u65B0\u5931\u8D25");
        }
      }
    });
  }
  function bindRecentToolbar() {
    const btn = $("btnRecentRefresh");
    if (!btn) return;
    const cached = loadUiCache();
    if (cached && cached.feedSyncedAt) setRecentLastSuccessAt(cached.feedSyncedAt);
    paintRecentRefreshHint(isFullRefreshBusy());
    onFeedRefreshState(() => {
      const busy = isFullRefreshBusy();
      applyRefreshButtonBusy(btn, busy);
      paintRecentRefreshHint(busy);
    });
    void (async () => {
      try {
        const status = await api.status();
        const last = status && status.schedule && typeof status.schedule.lastSuccessAt === "number" ? status.schedule.lastSuccessAt : null;
        if (last) {
          setRecentLastSuccessAt(last);
          if (!isFullRefreshBusy()) paintRecentRefreshHint(false);
        }
      } catch (_) {
      }
    })();
    btn.addEventListener("click", async () => {
      if (isFullRefreshBusy()) return;
      try {
        const r = await requestFeedRefresh({ quietBusy: false });
        if (r && r.noop) return;
        setRecentLastSuccessAt(Date.now());
        paintRecentRefreshHint(false);
        renderRecent();
      } catch (e) {
        if (isSkippedBusy(e)) {
          notify(REFRESH_BUSY_TOAST, "warn");
          void trackRemoteRefreshBusy(api);
          return;
        }
        notify(humanizeRefreshFailure(e), "err");
        noteRecentFailure(e, "\u5237\u65B0\u5931\u8D25");
      }
    });
  }

  // ui/views/favorites.js
  var query = "";
  function filtered(items) {
    if (!query.trim()) return items;
    return items.filter(
      (ep) => matchesQuery(ep.title, query) || matchesQuery(ep.showTitle, query)
    );
  }
  function membershipOpts2() {
    const data2 = getData();
    return {
      currentSongId: currentSongId(),
      queueSongs: data2.queueSongs
    };
  }
  function renderFavorites() {
    const box = $("favList");
    if (!box) return;
    const all = getData().favorites || [];
    if (!all.length) {
      box.innerHTML = '<div class="empty">\u8FD8\u6CA1\u6709\u6536\u85CF\u3002\u5728\u300C\u66F4\u65B0\u300D\u91CC\u70B9\u661F\u6807\u5373\u53EF\u3002</div>';
      syncClearButton();
      return;
    }
    const items = filtered(all);
    if (!items.length) {
      box.innerHTML = `<div class="empty">\u6CA1\u6709\u5339\u914D\u300C${escapeHtml(query)}\u300D\u7684\u6536\u85CF\u3002</div>`;
      syncClearButton();
      return;
    }
    const qOpts = membershipOpts2();
    const queueIndex = buildQueueIndex(qOpts.queueSongs);
    box.innerHTML = items.map((ep, idx) => {
      const queueState = queueButtonState(ep, queueIndex, qOpts);
      const more = moreMenuHtml(
        [
          { key: "cast", label: "\u6295\u653E\u5230\u97F3\u7BB1", iconName: "speaker", attrs: `data-idx="${idx}"` },
          { key: "unfav", label: "\u53D6\u6D88\u6536\u85CF", iconName: "star", danger: true, attrs: `data-idx="${idx}"` }
        ],
        "fav-" + idx
      );
      return episodeRowHtml(ep, idx, {
        showDate: false,
        channelLink: true,
        actions: [
          {
            act: "queue",
            iconName: queueState.iconName,
            title: queueState.label,
            cls: queueState.inQueue ? "is-in-queue" : "",
            attrs: queueButtonAttrs(ep, queueIndex, qOpts)
          }
        ],
        moreHtml: more
      });
    }).join("");
    bindRowInteractions(box, items, {
      unfav: async (ep) => {
        closePopovers();
        if (!ep) return;
        await toggleFavorite({ ...ep, favorited: true }, null);
        renderFavorites();
      }
    });
    syncClearButton();
  }
  function syncClearButton() {
    const clear = $("favSearchClear");
    if (clear) clear.classList.toggle("hidden", !query.trim());
  }
  var unbindQueueRepaint3 = null;
  function bindFavoritesQueueState() {
    if (unbindQueueRepaint3) return;
    unbindQueueRepaint3 = onQueueChange((index, opts) => {
      const box = $("favList");
      if (!box) return;
      repaintQueueButtons(box, index, opts);
    });
  }
  function bindFavoritesToolbar() {
    const input = $("favSearch");
    const clear = $("favSearchClear");
    if (!input) return;
    input.addEventListener("input", () => {
      query = input.value;
      renderFavorites();
    });
    if (clear) {
      clear.addEventListener("click", () => {
        query = "";
        input.value = "";
        renderFavorites();
        input.focus();
      });
    }
  }

  // ui/lib/addSubForm.js
  function resetOpmlImport(els = {}, pending = null) {
    if (pending && typeof pending === "object") pending.opmlText = null;
    if (els.opmlText) els.opmlText.value = "";
    if (els.opmlFile) els.opmlFile.value = "";
    if (els.opmlSummary) els.opmlSummary.textContent = "";
    if (els.importBtn) els.importBtn.disabled = true;
    return { reset: true };
  }
  function closeAddSubForm(els = {}, pending = null) {
    resetOpmlImport(els, pending);
    if (els.feedUrl) els.feedUrl.value = "";
    const card = els.card;
    if (card) {
      if (typeof card.setAttribute === "function") card.setAttribute("hidden", "");
      if (card.classList && typeof card.classList.toggle === "function") {
        card.classList.toggle("hidden", true);
      }
    }
    return { closed: true };
  }

  // ui/views/subs.js
  var subQuery = "";
  var pendingState = { opmlText: null };
  var selectState = { mode: false, keys: /* @__PURE__ */ new Set() };
  function syncSubsSelectUi() {
    const bar = $("subsSelectBar");
    const del2 = $("btnSubsDeleteSelected");
    const count = $("subsSelectCount");
    const toggle = $("btnSubsSelect");
    setHidden(bar, !selectState.mode);
    if (del2) del2.disabled = selectState.keys.size === 0;
    if (count) {
      count.textContent = selectState.mode ? selectState.keys.size ? `\u5DF2\u9009 ${selectState.keys.size} \u4E2A` : "\u70B9\u9009\u8BA2\u9605" : "";
    }
    if (toggle) {
      toggle.classList.toggle("is-on", selectState.mode);
      toggle.setAttribute("aria-pressed", selectState.mode ? "true" : "false");
      toggle.title = selectState.mode ? "\u9000\u51FA\u591A\u9009" : "\u591A\u9009";
      setButtonIcon(toggle, "listChecks", 16);
    }
  }
  function setSubsSelectMode(on) {
    selectState.mode = !!on;
    if (!on) selectState.keys.clear();
    syncSubsSelectUi();
    renderSubs();
  }
  function subCoverHtml(sub) {
    const abs = absoluteCoverUrl(sub.coverUrl);
    const letterSrc = String(sub.title || "?").trim();
    const letter = letterSrc.charAt(0).toUpperCase() || "?";
    const color = colorFromString(letterSrc === "?" ? "" : letterSrc);
    if (abs) {
      return `<img class="sub-card__cover" src="${escapeHtml(abs)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-cover data-cover-letter="${escapeHtml(letter)}" data-cover-color="${escapeHtml(color)}" />`;
    }
    return `<div class="sub-card__cover cover-ph" style="background:${color}">${escapeHtml(letter)}</div>`;
  }
  function renderSubs() {
    const box = $("subList");
    if (!box) return;
    const all = getData().subs || [];
    if (!all.length) {
      box.innerHTML = '<div class="empty">\u8FD8\u6CA1\u6709\u8BA2\u9605\u3002\u70B9\u53F3\u4E0A\u89D2\u300C+\u300D\u7C98\u8D34 RSS URL \u6216\u5BFC\u5165 OPML\u3002</div>';
      syncSubClear();
      syncSubsSelectUi();
      return;
    }
    const list = subQuery.trim() ? all.filter((s) => matchesQuery(s.title, subQuery) || matchesQuery(s.url, subQuery)) : all;
    if (!list.length) {
      box.innerHTML = `<div class="empty">\u6CA1\u6709\u5339\u914D\u300C${escapeHtml(subQuery)}\u300D\u7684\u9891\u9053\u3002</div>`;
      syncSubClear();
      syncSubsSelectUi();
      return;
    }
    box.innerHTML = list.map((s, idx) => {
      const selected = selectState.keys.has(s.id);
      const lead = selectState.mode ? `<input type="checkbox" class="sel-box" data-sel-key="${escapeHtml(s.id)}" ${selected ? "checked" : ""} aria-label="\u9009\u62E9\u8BA2\u9605" />` : "";
      const author = typeof s.author === "string" ? s.author.trim() : "";
      const authorHtml = author ? `<div class="sub-card__author">${escapeHtml(author)}</div>` : "";
      const more = selectState.mode ? "" : moreMenuHtml(
        [
          {
            key: "refresh",
            label: isChannelRefreshBusy(s.id) ? REFRESH_MENU_BUSY_LABEL : REFRESH_MENU_IDLE_LABEL,
            iconName: "rotateCcw",
            attrs: `data-idx="${idx}" data-sub-id="${escapeHtml(s.id)}"`
          },
          {
            key: "index-history",
            label: "\u7D22\u5F15\u5386\u53F2",
            iconName: "history",
            attrs: `data-idx="${idx}"`
          },
          {
            key: "copy-url",
            label: "\u590D\u5236\u6E90\u5730\u5740",
            iconName: "copy",
            attrs: `data-idx="${idx}"`
          },
          {
            key: "delete",
            label: "\u53D6\u6D88\u8BA2\u9605",
            iconName: "trash",
            danger: true,
            attrs: `data-idx="${idx}"`
          }
        ],
        "sub-" + s.id
      );
      return `<div class="sub-card${selectState.mode ? " select-mode" : ""}${selected ? " is-selected" : ""}" data-sub-card data-sub-id="${escapeHtml(s.id)}" data-idx="${idx}" role="button" tabindex="0">` + lead + subCoverHtml(s) + `<div class="sub-card__body"><div class="sub-card__title">${escapeHtml(s.title || s.url)}</div>` + authorHtml + `</div>` + more + `</div>`;
    }).join("");
    bindCoverFallbacks(box);
    if (selectState.mode) {
      box.querySelectorAll("input[data-sel-key]").forEach((input) => {
        input.addEventListener("click", (ev) => ev.stopPropagation());
        input.addEventListener("change", () => {
          const key = input.getAttribute("data-sel-key");
          if (!key) return;
          if (input.checked) selectState.keys.add(key);
          else selectState.keys.delete(key);
          const card = input.closest(".sub-card");
          if (card) card.classList.toggle("is-selected", input.checked);
          syncSubsSelectUi();
        });
      });
      box.querySelectorAll("[data-sub-card]").forEach((card) => {
        card.addEventListener("click", (ev) => {
          if (ev.target instanceof Element && ev.target.closest("input")) return;
          const input = card.querySelector("input[data-sel-key]");
          if (!input) return;
          input.checked = !input.checked;
          const key = input.getAttribute("data-sel-key");
          if (!key) return;
          if (input.checked) selectState.keys.add(key);
          else selectState.keys.delete(key);
          card.classList.toggle("is-selected", input.checked);
          syncSubsSelectUi();
        });
      });
      syncSubClear();
      syncSubsSelectUi();
      return;
    }
    box.querySelectorAll(".sub-card").forEach((card) => {
      const idx = Number(card.getAttribute("data-idx"));
      const sub = list[idx];
      if (!sub) return;
      const open = () => {
        void openEpisodes(sub.id);
      };
      card.addEventListener("click", (ev) => {
        if (ev.target instanceof Element && ev.target.closest(".more-wrap, input")) return;
        open();
      });
      card.addEventListener("keydown", (ev) => {
        if (ev.key !== "Enter" && ev.key !== " ") return;
        if (ev.target instanceof Element && ev.target.closest(".more-wrap, input")) return;
        ev.preventDefault();
        open();
      });
      card.querySelectorAll("[data-more-toggle]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          togglePopover(btn.closest(".more-wrap"));
        });
      });
      card.querySelectorAll("[data-more-act]").forEach((btn) => {
        const act = btn.getAttribute("data-more-act");
        btn.addEventListener("click", async (ev) => {
          ev.stopPropagation();
          closePopovers();
          if (act === "refresh") {
            if (isChannelRefreshBusy(sub.id)) return;
            try {
              const r = await runFeedRefreshOne({
                subscriptionId: sub.id,
                refreshOne: () => api.refreshOne(sub.id),
                afterRefresh: async (result) => {
                  if (!result || result.noop) return;
                  const wait = await awaitRefreshAccept(result, api, { subscriptionId: sub.id });
                  if (wait.skipped) {
                    notify(REFRESH_BUSY_TOAST, "warn");
                    return;
                  }
                  if (wait.timedOut) {
                    notify(REFRESH_STILL_RUNNING_TOAST, "warn");
                    return;
                  }
                  await reloadSubs();
                  renderSubs();
                  const fresh = (getData().subs || []).find((s) => s.id === sub.id);
                  if (fresh && fresh.lastError) {
                    notify(humanizeRefreshFailure(fresh.lastError), "err");
                    return;
                  }
                  if (result.ok || result.started) {
                    notify("\u5DF2\u5237\u65B0\uFF08\u672A\u6539\u64AD\u653E\u5217\u8868\uFF09", "ok");
                  } else {
                    notify(humanizeRefreshFailure(result), "err");
                  }
                }
              });
              if (r && r.noop) return;
            } catch (e) {
              if (isSkippedBusy(e)) {
                notify(REFRESH_BUSY_TOAST, "warn");
                void trackRemoteRefreshBusy(api);
                return;
              }
              notify(humanizeRefreshFailure(e), "err");
            }
          } else if (act === "index-history") {
            btn.disabled = true;
            try {
              notify("\u6B63\u5728\u7D22\u5F15\u8BE5\u9891\u9053\u7684\u5386\u53F2\u8282\u76EE\u2026", "muted");
              const r = await api.indexHistory(sub.id);
              if (r && r.alreadyRunning) {
                notify("\u8BE5\u9891\u9053\u6B63\u5728\u7D22\u5F15\uFF0C\u8BF7\u7A0D\u5019", "warn");
                return;
              }
              if (!r || !r.ok) {
                notify(r && (r.error || r.historyIndexError) || "\u7D22\u5F15\u5931\u8D25", "err");
                return;
              }
              notify("\u5DF2\u6309\u6E90\u91CC\u73B0\u6709\u8282\u76EE\u6536\u5F55\uFF0C\u66F4\u65E9\u7684\u65E0\u6CD5\u627E\u56DE\u3002", "ok");
              await reloadSubs();
              renderSubs();
            } catch (e) {
              notify(String(e), "err");
            } finally {
              btn.disabled = false;
            }
          } else if (act === "copy-url") {
            const ok = await copyText(String(sub.url || ""));
            if (ok) notify("\u5DF2\u590D\u5236\u6E90\u5730\u5740", "ok");
            else notify("\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u9009\u62E9\u5730\u5740\u590D\u5236", "warn");
          } else if (act === "delete") {
            const ok = await uiConfirm({
              title: "\u53D6\u6D88\u8BA2\u9605",
              message: "\u53D6\u6D88\u540E\u8BE5\u9891\u9053\u5C06\u4ECE\u8BA2\u9605\u5217\u8868\u79FB\u9664\u3002\u64AD\u653E\u5217\u8868\u4E0E\u8FDB\u5EA6\u4E0D\u4F1A\u81EA\u52A8\u6E05\u9664\u3002",
              okText: "\u53D6\u6D88\u8BA2\u9605",
              danger: true
            });
            if (!ok) return;
            await api.deleteSubscription(sub.id);
            notify("\u5DF2\u53D6\u6D88\u8BA2\u9605", "ok");
            await reloadSubs();
            renderSubs();
          }
        });
      });
    });
    syncSubClear();
    syncSubsSelectUi();
  }
  function syncSubClear() {
    const clear = $("subSearchClear");
    if (clear) clear.classList.toggle("hidden", !subQuery.trim());
  }
  async function openEpisodes(id) {
    await openChannelDialog(id);
  }
  function bindSubsToolbar() {
    onFeedRefreshState(() => {
      const root = document.getElementById("subList") || document;
      const busyIds = [];
      root.querySelectorAll('[data-more-act="refresh"][data-sub-id]').forEach((el2) => {
        const id = el2.getAttribute("data-sub-id");
        if (id && isChannelRefreshBusy(id)) busyIds.push(id);
      });
      applyRefreshMenuBusy(root, busyIds);
    });
    const input = $("subSearch");
    const clear = $("subSearchClear");
    if (input) {
      input.addEventListener("input", () => {
        subQuery = input.value;
        renderSubs();
      });
    }
    if (clear) {
      clear.addEventListener("click", () => {
        subQuery = "";
        if (input) input.value = "";
        renderSubs();
        if (input) input.focus();
      });
    }
    const selectBtn = $("btnSubsSelect");
    if (selectBtn) {
      selectBtn.addEventListener("click", () => setSubsSelectMode(!selectState.mode));
    }
    const selectCancel = $("btnSubsSelectCancel");
    if (selectCancel) {
      selectCancel.addEventListener("click", () => setSubsSelectMode(false));
    }
    const deleteSelected = $("btnSubsDeleteSelected");
    if (deleteSelected) {
      deleteSelected.addEventListener("click", async () => {
        const ids = Array.from(selectState.keys);
        if (!ids.length) return;
        const ok = await uiConfirm({
          title: "\u5220\u9664\u6240\u9009\u8BA2\u9605",
          message: `\u5220\u9664\u9009\u4E2D\u7684 ${ids.length} \u4E2A\u8BA2\u9605\u7BA1\u7406\u9879\uFF1F\u64AD\u653E\u5217\u8868\u4E0E\u8FDB\u5EA6\u4E0D\u4F1A\u81EA\u52A8\u6E05\u9664\u3002`,
          okText: "\u5220\u9664",
          danger: true
        });
        if (!ok) return;
        deleteSelected.disabled = true;
        try {
          const r = await api.batchDeleteSubscriptions(ids);
          if (!r.ok) {
            notify(r.error || "\u5220\u9664\u5931\u8D25", "err");
            return;
          }
          notify(r.tip || `\u5DF2\u5220\u9664 ${r.removedCount || ids.length} \u6761\u8BA2\u9605`, "ok");
          selectState.keys.clear();
          setSubsSelectMode(false);
          await reloadSubs();
          renderSubs();
        } catch (e) {
          notify(String(e), "err");
        } finally {
          syncSubsSelectUi();
        }
      });
    }
    const btnExport = $("btnOpmlExport");
    if (btnExport) btnExport.addEventListener("click", exportOpml);
    const btnOpenAdd = $("btnOpenAddSub");
    const addCard = $("addSubCard");
    function closeAddSubCard() {
      closeAddSubForm(
        {
          card: addCard,
          feedUrl: $("feedUrl"),
          opmlText: $("opmlText"),
          opmlFile: $("opmlFile"),
          opmlSummary: $("opmlSummary"),
          importBtn: $("btnOpmlImport")
        },
        pendingState
      );
    }
    if (btnOpenAdd && addCard) {
      btnOpenAdd.addEventListener("click", () => {
        setHidden(addCard, false);
        const field = $("feedUrl");
        if (field) field.focus();
      });
    }
    const btnCloseAdd = $("btnCloseAddSub");
    if (btnCloseAdd && addCard) {
      btnCloseAdd.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        closeAddSubCard();
      });
    }
    const btnCancelAdd = $("btnCancelAddSub");
    if (btnCancelAdd && addCard) {
      btnCancelAdd.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        closeAddSubCard();
      });
    }
    const btnAdd = $("btnAdd");
    if (btnAdd) {
      btnAdd.addEventListener("click", async () => {
        const url = ($("feedUrl").value || "").trim();
        if (!url) {
          notify("\u8BF7\u586B\u5199 RSS URL", "warn");
          return;
        }
        btnAdd.disabled = true;
        try {
          const r = await api.addSubscription(url);
          if (!r.ok) notify(r.error || "\u6DFB\u52A0\u5931\u8D25", "err");
          else {
            notify(r.already ? "\u5DF2\u5B58\u5728\uFF0C\u5DF2\u5237\u65B0\u7D22\u5F15" : "\u5DF2\u6DFB\u52A0\u5E76\u62C9\u53D6\u7D22\u5F15", "ok");
            $("feedUrl").value = "";
            closeAddSubCard();
            await reloadSubs();
            await renderSubs();
          }
        } catch (e) {
          notify(String(e), "err");
        } finally {
          btnAdd.disabled = false;
        }
      });
    }
    bindOpmlControls({ closeAddSubCard });
  }
  function bindOpmlControls(hooks = {}) {
    const closeAddSubCard = typeof hooks.closeAddSubCard === "function" ? hooks.closeAddSubCard : null;
    const file = $("opmlFile");
    if (file) {
      file.addEventListener("change", async () => {
        const f = file.files && file.files[0];
        if (!f) return;
        $("opmlText").value = await f.text();
      });
    }
    const preview = $("btnOpmlPreview");
    if (preview) {
      preview.addEventListener("click", async () => {
        const text = $("opmlText").value;
        if (!text.trim()) {
          notify("\u9700\u8981 OPML \u6587\u672C", "warn");
          return;
        }
        try {
          const r = await api.opmlPreview(text);
          if (!r.ok) {
            notify(r.error || "\u9884\u89C8\u5931\u8D25", "err");
            pendingState.opmlText = null;
            $("btnOpmlImport").disabled = true;
            return;
          }
          pendingState.opmlText = text;
          $("btnOpmlImport").disabled = false;
          const s = r.summary || {};
          $("opmlSummary").textContent = `\u65B0\u589E ${s.neu ?? s.new ?? 0} \xB7 \u91CD\u590D ${s.duplicate ?? 0} \xB7 \u65E0\u6548 ${s.invalid ?? 0}`;
          notify("\u9884\u89C8\u5B8C\u6210\uFF0C\u786E\u8BA4\u540E\u624D\u4F1A\u5199\u5165", "ok");
        } catch (e) {
          notify(String(e), "err");
        }
      });
    }
    const imp = $("btnOpmlImport");
    if (imp) {
      imp.addEventListener("click", async () => {
        if (!pendingState.opmlText) return;
        imp.disabled = true;
        try {
          const r = await api.opmlImport(pendingState.opmlText);
          if (!r.ok) notify(r.error || "\u5BFC\u5165\u5931\u8D25", "err");
          else {
            notify(r.tip || "\u5BFC\u5165\u5B8C\u6210", "ok");
            pendingState.opmlText = null;
            if (closeAddSubCard) closeAddSubCard();
            await reloadSubs();
            renderSubs();
          }
        } catch (e) {
          notify(String(e), "err");
        } finally {
          if (pendingState.opmlText) imp.disabled = false;
        }
      });
    }
    const cancel = $("btnOpmlCancel");
    if (cancel) {
      cancel.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        resetOpmlImport(
          {
            opmlText: $("opmlText"),
            opmlFile: $("opmlFile"),
            opmlSummary: $("opmlSummary"),
            importBtn: $("btnOpmlImport")
          },
          pendingState
        );
      });
    }
  }
  async function exportOpml() {
    try {
      const r = await api.opmlExport();
      if (!r || !r.ok) {
        notify(r && r.error || "\u5BFC\u51FA\u5931\u8D25", "err");
        return;
      }
      if (!r.count) {
        notify("\u8FD8\u6CA1\u6709\u53EF\u5BFC\u51FA\u7684\u8BA2\u9605", "warn");
        return;
      }
      let downloaded = false;
      try {
        const blob = new Blob([r.opml], { type: "text/x-opml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = r.filename || "podcasts.opml";
        a.rel = "noopener";
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          URL.revokeObjectURL(url);
          a.remove();
        }, 2e3);
        downloaded = true;
      } catch (_) {
        downloaded = false;
      }
      if (downloaded) {
        notify(`\u5DF2\u5BFC\u51FA ${r.count} \u4E2A\u8BA2\u9605`, "ok");
        return;
      }
      const ta = document.createElement("div");
      ta.innerHTML = `<p class="muted">\u5F53\u524D\u73AF\u5883\u53EF\u80FD\u963B\u6B62\u4E0B\u8F7D\uFF0C\u53EF\u590D\u5236\u4E0B\u9762\u7684\u5185\u5BB9\u4FDD\u5B58\u4E3A <code>${escapeHtml(
        r.filename || "podcasts.opml"
      )}</code>\u3002</p><textarea id="opmlExportText" readonly style="min-height:220px"></textarea>`;
      const dlg = openModal({
        title: "\u5BFC\u51FA OPML",
        body: ta,
        size: "wide",
        actions: [
          {
            label: "\u590D\u5236",
            kind: "primary",
            iconName: "copy",
            close: false,
            onClick: async () => {
              const area2 = document.getElementById("opmlExportText");
              if (!area2) return false;
              area2.select();
              const ok = await copyText(area2.value);
              if (ok) notify("\u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F", "ok");
              else notify("\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u9009\u62E9\u590D\u5236", "warn");
              return false;
            }
          },
          { label: "\u5173\u95ED", kind: "ghost", close: true }
        ]
      });
      const area = document.getElementById("opmlExportText");
      if (area) area.value = r.opml;
      await dlg;
    } catch (e) {
      notify(String(e), "err");
    }
  }

  // ui/lib/queueDrag.js
  var FRONT_MOVED_TO_FIRST = "\u5DF2\u6392\u5230\u7B2C\u4E00\u4F4D";
  function planReorderResult(ids, fromId, toId, opts = null) {
    const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite);
    const from = Number(fromId);
    const to = Number(toId);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) {
      return { next: null, blocked: false };
    }
    const fromIndex = list.indexOf(from);
    if (fromIndex < 0 || list.indexOf(to) < 0) {
      return { next: null, blocked: false };
    }
    const placeAfter = !!(opts && opts.placeAfter);
    const next = list.slice();
    const [moved] = next.splice(fromIndex, 1);
    let insertAt = next.indexOf(to);
    if (insertAt < 0) return { next: null, blocked: false };
    if (placeAfter) insertAt += 1;
    next.splice(insertAt, 0, moved);
    if (next.length === list.length && next.every((id, i) => id === list[i])) {
      return { next: null, blocked: false };
    }
    return { next, blocked: false };
  }
  function placeAfterFromClientY(rowTop, rowBottom, clientY) {
    const top = Number(rowTop);
    const bottom = Number(rowBottom);
    const y = Number(clientY);
    if (!Number.isFinite(top) || !Number.isFinite(bottom) || !Number.isFinite(y)) return false;
    if (!(bottom > top)) return false;
    return y > top + (bottom - top) / 2;
  }
  function useHtml5RowDrag({ pointerFine = false, mobile = false } = {}) {
    return !!pointerFine && !mobile;
  }
  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }
  function rowSlotsFromBoxes(boxes) {
    const list = (Array.isArray(boxes) ? boxes : []).map((b) => ({
      id: Number(b && b.id),
      top: Number(b && b.top),
      bottom: Number(b && b.bottom)
    })).filter((b) => Number.isFinite(b.id) && Number.isFinite(b.top) && Number.isFinite(b.bottom));
    return list.map((b, i) => {
      const height = b.bottom - b.top;
      const stride = i < list.length - 1 ? list[i + 1].top - b.top : i > 0 ? b.top - list[i - 1].top : height;
      return { ...b, height, slot: stride > 0 ? stride : height };
    });
  }
  function scrollAdjustedSlots(slots, scrollDelta) {
    const delta = Number(scrollDelta) || 0;
    return (Array.isArray(slots) ? slots : []).map((s) => ({
      ...s,
      top: s.top - delta,
      bottom: s.bottom - delta
    }));
  }
  function followTranslate(startX, startY, x, y, { maxX = 56, scrollDelta = 0 } = {}) {
    return {
      x: clamp((Number(x) || 0) - (Number(startX) || 0), -maxX, maxX),
      y: (Number(y) || 0) - (Number(startY) || 0) + (Number(scrollDelta) || 0)
    };
  }
  function targetIndexForCenter(slots, fromId, centerY) {
    const list = Array.isArray(slots) ? slots : [];
    const fromIndex = list.findIndex((s) => s.id === Number(fromId));
    if (fromIndex < 0 || !Number.isFinite(centerY)) return Math.max(0, fromIndex);
    let insert = 0;
    for (const s of list) {
      if (s.id === Number(fromId)) continue;
      if (centerY > s.top + s.height / 2) insert += 1;
    }
    return insert;
  }
  function planReorderToIndex(ids, fromId, toIndex) {
    const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite);
    const from = Number(fromId);
    const fromIndex = list.indexOf(from);
    if (fromIndex < 0) return null;
    const dest = clamp(Math.round(Number(toIndex)), 0, Math.max(0, list.length - 1));
    if (dest === fromIndex) return null;
    const next = list.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(dest, 0, moved);
    if (next.every((id, i) => id === list[i])) return null;
    return next;
  }
  function shiftMapForMove(slots, fromId, toIndex) {
    const list = Array.isArray(slots) ? slots : [];
    const fromIndex = list.findIndex((s) => s.id === Number(fromId));
    if (fromIndex < 0) return [];
    const dest = clamp(Math.round(Number(toIndex)), 0, Math.max(0, list.length - 1));
    const lifted = list[fromIndex].slot;
    return list.map((s, i) => {
      if (i === fromIndex) return { id: s.id, y: 0, isDragged: true };
      let y = 0;
      if (fromIndex < dest && i > fromIndex && i <= dest) y = -lifted;
      else if (dest < fromIndex && i >= dest && i < fromIndex) y = lifted;
      return { id: s.id, y, isDragged: false };
    });
  }
  function settleTranslate(slots, fromId, toIndex) {
    const list = Array.isArray(slots) ? slots : [];
    const fromIndex = list.findIndex((s) => s.id === Number(fromId));
    if (fromIndex < 0 || !list.length) return { x: 0, y: 0 };
    const dest = clamp(Math.round(Number(toIndex)), 0, list.length - 1);
    const originTop = list[fromIndex].top;
    const ids = list.map((s) => s.id);
    const order = planReorderToIndex(ids, fromId, dest) || ids;
    let top = list[0].top;
    for (const id of order) {
      if (id === Number(fromId)) break;
      const row = list.find((s) => s.id === id);
      top += row ? row.slot : 0;
    }
    return { x: 0, y: top - originTop };
  }
  function planPointerMotion({
    slots,
    fromId,
    startX,
    startY,
    x,
    y,
    maxX = 56,
    scrollDelta = 0
  } = {}) {
    const follow = followTranslate(startX, startY, x, y, { maxX, scrollDelta });
    const from = (Array.isArray(slots) ? slots : []).find((s) => s.id === Number(fromId));
    const centerY = from ? from.top + from.height / 2 + follow.y : Number(y) || 0;
    const toIndex = targetIndexForCenter(slots, fromId, centerY);
    const shifts = shiftMapForMove(slots, fromId, toIndex);
    const settle = settleTranslate(slots, fromId, toIndex);
    const nextIds = planReorderToIndex(
      (Array.isArray(slots) ? slots : []).map((s) => s.id),
      fromId,
      toIndex
    );
    return { fromId: Number(fromId), follow, toIndex, shifts, settle, nextIds };
  }
  function autoScrollDelta({
    pointerY,
    viewTop,
    viewBottom,
    scrollTop,
    scrollHeight,
    clientHeight,
    edge = 40,
    step = 14
  } = {}) {
    const maxScroll = Math.max(0, (Number(scrollHeight) || 0) - (Number(clientHeight) || 0));
    const top = Number(scrollTop) || 0;
    if (maxScroll <= 0 || !Number.isFinite(pointerY)) return 0;
    const edgeSize = Math.max(1, Number(edge) || 40);
    const maxStep = Math.max(1, Number(step) || 14);
    let delta = 0;
    if (pointerY < viewTop + edgeSize) {
      const t = (viewTop + edgeSize - pointerY) / edgeSize;
      delta = -Math.ceil(maxStep * clamp(t, 0.25, 1));
    } else if (pointerY > viewBottom - edgeSize) {
      const t = (pointerY - (viewBottom - edgeSize)) / edgeSize;
      delta = Math.ceil(maxStep * clamp(t, 0.25, 1));
    }
    if (!delta) return 0;
    const next = clamp(top + delta, 0, maxScroll);
    return next - top;
  }
  function settleDurationMs(reducedMotion) {
    return reducedMotion ? 0 : 180;
  }
  function createQueuePointerDrag(opts = {}) {
    const threshold = Number.isFinite(Number(opts.threshold)) ? Number(opts.threshold) : 8;
    let session = null;
    let restSlots = null;
    let restScrollTop = 0;
    function scrollTopNow() {
      return typeof opts.getScrollTop === "function" ? Number(opts.getScrollTop()) || 0 : 0;
    }
    function currentSlots() {
      if (restSlots) return scrollAdjustedSlots(restSlots, scrollTopNow() - restScrollTop);
      return rowSlotsFromBoxes(typeof opts.getRows === "function" ? opts.getRows() || [] : []);
    }
    function motionAt(x, y) {
      if (!session) return null;
      return planPointerMotion({
        slots: currentSlots(),
        fromId: session.fromId,
        startX: session.startX,
        startY: session.startY,
        x,
        y,
        maxX: opts.maxX,
        scrollDelta: scrollTopNow() - restScrollTop
      });
    }
    function clear(info) {
      const had = session;
      session = null;
      restSlots = null;
      restScrollTop = 0;
      if (had && had.started && typeof opts.onDragEnd === "function") opts.onDragEnd(info || {});
    }
    return {
      isActive() {
        return !!(session && (session.started || session.settling));
      },
      onPointerDown(ev, fromId) {
        const id = Number(fromId);
        if (!Number.isFinite(id) || !ev) return;
        session = {
          fromId: id,
          pointerId: ev.pointerId,
          startX: ev.clientX ?? 0,
          startY: ev.clientY ?? 0,
          lastX: ev.clientX ?? 0,
          lastY: ev.clientY ?? 0,
          started: false,
          settling: false
        };
      },
      onPointerMove(ev) {
        if (!session || ev && ev.pointerId != null && ev.pointerId !== session.pointerId) return;
        const x = ev && ev.clientX != null ? ev.clientX : session.lastX;
        const y = ev && ev.clientY != null ? ev.clientY : session.lastY;
        session.lastX = x;
        session.lastY = y;
        if (!session.started) {
          if (Math.hypot(x - session.startX, y - session.startY) < threshold) return;
          session.started = true;
          restSlots = currentSlots();
          restScrollTop = scrollTopNow();
          if (typeof opts.onDragStart === "function") opts.onDragStart(session.fromId);
        }
        if (session.settling) return;
        const motion = motionAt(x, y);
        if (motion && typeof opts.onDragMove === "function") opts.onDragMove(motion);
      },
      async onPointerUp(ev) {
        if (!session || ev && ev.pointerId != null && ev.pointerId !== session.pointerId) return;
        const x = ev && ev.clientX != null ? ev.clientX : session.lastX;
        const y = ev && ev.clientY != null ? ev.clientY : session.lastY;
        if (!session.started) {
          clear();
          return;
        }
        session.settling = true;
        const mine = session;
        const motion = motionAt(x, y);
        if (typeof opts.onSettle === "function") await opts.onSettle(motion);
        if (session !== mine) return;
        const nextIds = motion && motion.nextIds;
        clear({ keepPaint: !!nextIds });
        if (nextIds && typeof opts.commit === "function") await opts.commit(nextIds);
      },
      cancel() {
        clear();
      }
    };
  }

  // ui/views/queue.js
  var selectState2 = { mode: false, ids: /* @__PURE__ */ new Set() };
  var dragId = null;
  var pointerDrag = null;
  function maybeHintMovedToFirst(beforeIds, nextIds, fromId) {
    const from = Number(fromId);
    const before = (Array.isArray(beforeIds) ? beforeIds : []).map(Number);
    const next = (Array.isArray(nextIds) ? nextIds : []).map(Number);
    if (!Number.isFinite(from) || !next.length) return;
    if (next[0] === from && before[0] !== from) {
      notify(FRONT_MOVED_TO_FIRST, "ok");
    }
  }
  function isMobile() {
    return window.matchMedia("(max-width: 720px)").matches;
  }
  function setQueueOpen(open) {
    const panel = $("queuePanel");
    if (!panel) return;
    const next = !!open;
    if (isMobile()) {
      panel.classList.toggle("is-open", next);
    } else {
      panel.classList.toggle("is-collapsed", !next);
    }
    const layout = $("layout");
    if (layout) layout.classList.toggle("queue-hidden", !next && !isMobile());
    patch({ queueOpen: next });
    syncQueueToggleButtons(next);
  }
  function syncQueueToggleButtons(open) {
    const label = open ? "\u9690\u85CF\u300C\u64AD\u5BA2\u300D\u5217\u8868" : "\u663E\u793A\u300C\u64AD\u5BA2\u300D\u5217\u8868";
    const btnTop = $("btnToggleQueue");
    if (btnTop) {
      btnTop.setAttribute("aria-pressed", open ? "true" : "false");
      btnTop.setAttribute("title", label);
      btnTop.setAttribute("aria-label", label);
      setButtonIcon(btnTop, "listMusic", 17);
    }
  }
  function toggleQueue() {
    setQueueOpen(!getData().queueOpen);
  }
  function syncSelectUi() {
    const bar = $("queueSelectBar");
    const del2 = $("btnQueueDeleteSelected");
    setHidden(bar, !selectState2.mode);
    if (del2) del2.disabled = selectState2.ids.size === 0;
  }
  function setSelectMode(on) {
    selectState2.mode = !!on;
    if (!on) selectState2.ids.clear();
    syncSelectUi();
    renderQueue();
  }
  function queueListSignature(songs, extras) {
    const select = extras && extras.selectMode ? "1" : "0";
    if (!Array.isArray(songs) || !songs.length) return `empty	${select}`;
    return select + "\n" + songs.map(
      (s) => [
        s && s.id != null ? String(s.id) : "",
        s && s.pending ? "1" : "0",
        s && s.favorited ? "1" : "0",
        s && s.title || "",
        s && (s.album || s.artist) || "",
        s && (s.coverUrl || s.cover_url) || ""
      ].join("	")
    ).join("\n");
  }
  function planQueueRowPatch(existingIds, nextIds) {
    const existing = (existingIds || []).map((id) => String(id)).filter((id) => id !== "");
    const next = (nextIds || []).map((id) => String(id)).filter((id) => id !== "");
    if (!next.length) return { kind: "empty", order: [] };
    if (!existing.length) return { kind: "insert-all", order: next };
    const nextSet = new Set(next);
    const existingSet = new Set(existing);
    const remove = existing.filter((id) => !nextSet.has(id));
    const insert = next.filter((id) => !existingSet.has(id));
    if (!remove.length && !insert.length && existing.join("\n") === next.join("\n")) {
      return { kind: "keep", order: next, remove, insert };
    }
    return { kind: "patch", order: next, remove, insert };
  }
  function songDomId(s) {
    if (!s || s.id == null || s.id === "") return "";
    const n = Number(s.id);
    return Number.isFinite(n) ? String(n) : String(s.id);
  }
  function leadHtmlFor(s) {
    const pending = !!s.pending;
    const selected = selectState2.ids.has(s.id);
    if (pending) return `<span class="q-pending-lead" aria-hidden="true"></span>`;
    if (selectState2.mode) {
      return `<input type="checkbox" class="sel-box" data-sel="${s.id}" ${selected ? "checked" : ""} aria-label="\u9009\u62E9" />`;
    }
    return `<span class="drag-handle" title="\u62D6\u62FD\u6392\u5E8F" aria-hidden="true">${icon("gripVertical", 16)}</span>`;
  }
  function moreHtmlFor(s, idx) {
    if (s.pending || selectState2.mode) return "";
    const canFav = !!(s.feedUrl && s.guid);
    return moreMenuHtml(
      [
        {
          key: "fav",
          label: s.favorited ? "\u53D6\u6D88\u6536\u85CF" : "\u6536\u85CF",
          iconName: "star",
          attrs: `data-idx="${idx}"${!canFav ? " disabled" : ""}`
        },
        { key: "cast", label: "\u6295\u653E\u5230\u97F3\u7BB1", iconName: "speaker", attrs: `data-idx="${idx}"` },
        { key: "skip", label: "\u8DF3\u8FC7\u7247\u5934\u7247\u5C3E", iconName: "clock", attrs: `data-idx="${idx}"` },
        {
          key: "remove",
          label: "\u79FB\u51FA\u5217\u8868",
          iconName: "trash",
          danger: true,
          attrs: `data-idx="${idx}"`
        }
      ],
      "queue-" + idx
    );
  }
  function queueSongHtml(s, idx) {
    const pending = !!s.pending;
    return episodeRowHtml(
      {
        ...s,
        songId: s.id,
        durationSec: s.duration,
        // album = channel title; artist = author (host music fields).
        showTitle: s.album || s.artist || "",
        progress: s.progress || null
      },
      idx,
      {
        showDate: false,
        extraClass: "q-row",
        pending,
        fromWaitlist: true,
        channelLink: !!(s && s.subscriptionId),
        leadHtml: leadHtmlFor(s),
        actions: [],
        moreHtml: moreHtmlFor(s, idx)
      }
    );
  }
  function htmlToRow(html) {
    const wrap = document.createElement("div");
    wrap.innerHTML = html;
    return wrap.firstElementChild;
  }
  function liveSongFromBtn(btn) {
    const row = btn && btn.closest && btn.closest("[data-row]");
    const raw = row && row.getAttribute("data-song-id");
    const songs = getData().queueSongs || [];
    if (raw == null || raw === "") return null;
    const n = Number(raw);
    if (Number.isFinite(n)) return songs.find((s) => Number(s && s.id) === n) || null;
    return songs.find((s) => String(s && s.id) === String(raw)) || null;
  }
  function queueRowHandlers() {
    return {
      playOpts: { fromWaitlist: true },
      remove: async (ep, idx, btn) => {
        const song = liveSongFromBtn(btn) || ep;
        const id = song && song.id;
        if (id == null) return;
        await removeSongs([id]);
      },
      cast: async (ep, idx, btn) => {
        const song = liveSongFromBtn(btn) || ep;
        if (!song) return;
        const live = getData().queueSongs || [];
        const songIds = live.map((s) => Number(s && s.id)).filter((id) => Number.isFinite(id) && id > 0);
        await castQueueToSpeaker({ songIds, songId: song.id });
      },
      fav: async (ep, idx, btn) => {
        const song = liveSongFromBtn(btn) || ep;
        if (!song || !song.feedUrl || !song.guid) return;
        await toggleFavorite(
          {
            feedUrl: song.feedUrl,
            guid: song.guid,
            title: song.title,
            showTitle: song.album || song.artist || "",
            coverUrl: song.coverUrl || song.cover_url,
            subscriptionId: song.subscriptionId,
            durationSec: song.duration,
            favorited: song.favorited
          },
          btn
        );
      }
    };
  }
  function patchQueueCover(row, s) {
    const abs = absoluteCoverUrl(s.coverUrl || s.cover_url);
    const img = row.querySelector("[data-cover]");
    if (img) {
      if (abs && img.getAttribute("src") !== abs) img.setAttribute("src", abs);
      return;
    }
    if (!abs) return;
    const btn = row.querySelector(".cover-btn");
    if (btn) btn.innerHTML = coverHtml(s.coverUrl || s.cover_url, s.title);
  }
  function replaceLead(row, s) {
    const head = row.querySelector(".q-head");
    if (!head || !head.firstElementChild) return;
    const old = head.firstElementChild;
    if (!old.matches(".drag-handle, .sel-box, .q-pending-lead")) return;
    const next = htmlToRow(leadHtmlFor(s));
    if (next) head.replaceChild(next, old);
  }
  function bindSelectRow(row) {
    const input = row.querySelector("input[data-sel]");
    if (input && input.dataset.selBound !== "1") {
      input.dataset.selBound = "1";
      input.addEventListener("click", (ev) => ev.stopPropagation());
      input.addEventListener("change", () => {
        const id = Number(input.getAttribute("data-sel"));
        if (input.checked) selectState2.ids.add(id);
        else selectState2.ids.delete(id);
        syncSelectUi();
      });
    }
    if (row.dataset.selRowBound === "1") return;
    row.dataset.selRowBound = "1";
    row.addEventListener("click", (ev) => {
      if (!selectState2.mode) return;
      if (ev.target instanceof Element && ev.target.closest("input")) return;
      const inp = row.querySelector("input[data-sel]");
      if (!inp) return;
      inp.checked = !inp.checked;
      const id = Number(inp.getAttribute("data-sel"));
      if (inp.checked) selectState2.ids.add(id);
      else selectState2.ids.delete(id);
      syncSelectUi();
    });
  }
  function patchQueueRowChrome(row, s, idx) {
    row.setAttribute("data-idx", String(idx));
    row.querySelectorAll("[data-idx]").forEach((el2) => el2.setAttribute("data-idx", String(idx)));
    const titleBtn = row.querySelector(".ep-title--tap");
    const title = s.title || "\u672A\u547D\u540D";
    if (titleBtn && titleBtn.textContent !== title) titleBtn.textContent = title;
    patchQueueCover(row, s);
    const favLabel = row.querySelector('[data-more-act="fav"] span');
    if (favLabel) favLabel.textContent = s.favorited ? "\u53D6\u6D88\u6536\u85CF" : "\u6536\u85CF";
    const wantPending = !!s.pending;
    const isPending = row.classList.contains("is-pending");
    if (wantPending !== isPending) return "replace";
    const wantSelect = selectState2.mode && !wantPending;
    const hasSelect = !!row.querySelector("input[data-sel]");
    if (wantSelect !== hasSelect) replaceLead(row, s);
    else if (hasSelect) {
      const input = row.querySelector("input[data-sel]");
      if (input) input.checked = selectState2.ids.has(s.id);
    }
    return "ok";
  }
  function applyQueueDom(box, songs) {
    const byId2 = /* @__PURE__ */ new Map();
    box.querySelectorAll("[data-row]").forEach((row) => {
      const id = row.getAttribute("data-song-id");
      if (id) byId2.set(id, row);
    });
    box.querySelectorAll(":scope > .empty").forEach((el2) => el2.remove());
    const nextRows = [];
    songs.forEach((s, idx) => {
      const id = songDomId(s);
      let row = id ? byId2.get(id) : null;
      if (row) {
        byId2.delete(id);
        if (patchQueueRowChrome(row, s, idx) === "replace") {
          const next = htmlToRow(queueSongHtml(s, idx));
          row.replaceWith(next);
          row = next;
        }
        nextRows.push(row);
      } else {
        nextRows.push(htmlToRow(queueSongHtml(s, idx)));
      }
    });
    byId2.forEach((row) => row.remove());
    const scrollTop = box.scrollTop;
    const frag = document.createDocumentFragment();
    nextRows.forEach((row) => {
      if (row) frag.appendChild(row);
    });
    box.appendChild(frag);
    box.scrollTop = scrollTop;
  }
  function finishQueuePaint(box, songs) {
    clearDragMarks(box);
    if (selectState2.mode) {
      box.querySelectorAll("[data-row]").forEach((row) => bindSelectRow(row));
      syncSelectUi();
      return;
    }
    bindRowInteractions(box, songs, queueRowHandlers());
    wireDragAndDrop(box);
    syncSelectUi();
  }
  function renderQueue() {
    if (pointerDrag && pointerDrag.isActive()) return;
    const data2 = getData();
    const songs = data2.queueSongs || [];
    const metaEl = $("queueMeta");
    if (metaEl) {
      metaEl.textContent = `${songs.length} \u96C6`;
    }
    const box = $("queueList");
    if (!box) return;
    const replaceBtn = document.querySelector('[data-queue-act="replace"]');
    if (replaceBtn) replaceBtn.disabled = !songs.length;
    const sig = queueListSignature(songs, { selectMode: selectState2.mode });
    if (box.dataset.renderSig === sig) {
      syncSelectUi();
      return;
    }
    box.classList.remove("is-skeleton");
    if (!songs.length) {
      if (box.dataset.bootPending === "1") {
        syncSelectUi();
        return;
      }
      box.dataset.renderSig = sig;
      box.innerHTML = '<div class="empty">\u300C\u64AD\u5BA2\u300D\u5217\u8868\u4E3A\u7A7A\u3002\u5728\u300C\u66F4\u65B0\u300D\u91CC\u52A0\u5165\u5355\u96C6\uFF0C\u70B9\u64AD\u653E\u65F6\u4F1A\u4ECE\u8FD9\u4E00\u96C6\u5F00\u59CB\u987A\u5E8F\u64AD\u5B8C\u3002</div>';
      syncSelectUi();
      return;
    }
    delete box.dataset.bootPending;
    const existingIds = Array.from(box.querySelectorAll("[data-row]")).map((row) => row.getAttribute("data-song-id")).filter(Boolean);
    const plan = planQueueRowPatch(
      existingIds,
      songs.map((s) => songDomId(s))
    );
    if (plan.kind === "insert-all" || !existingIds.length) {
      box.innerHTML = songs.map((s, idx) => queueSongHtml(s, idx)).join("");
    } else if (plan.kind === "keep") {
      const rows = Array.from(box.querySelectorAll("[data-row]"));
      songs.forEach((s, idx) => {
        const row = rows[idx];
        if (!row) return;
        if (patchQueueRowChrome(row, s, idx) === "replace") {
          const next = htmlToRow(queueSongHtml(s, idx));
          row.replaceWith(next);
        }
      });
    } else {
      applyQueueDom(box, songs);
    }
    box.dataset.renderSig = sig;
    finishQueuePaint(box, songs);
  }
  function clearDragMarks(box) {
    box.querySelectorAll("[data-row]").forEach((row) => {
      row.classList.remove(
        "dragging",
        "drag-over",
        "is-lifted",
        "is-shifting",
        "is-settling"
      );
      row.style.transform = "";
    });
  }
  function rowBoxes(box) {
    return Array.from(box.querySelectorAll("[data-row]")).map((row) => {
      const rect = row.getBoundingClientRect();
      return {
        id: Number(row.getAttribute("data-song-id")),
        top: rect.top,
        bottom: rect.bottom
      };
    });
  }
  function prefersReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  function motionTransform(x, y) {
    return "translate(" + (Number(x) || 0) + "px, " + (Number(y) || 0) + "px)";
  }
  function paintPointerMotion(box, fromId, motion, settling) {
    if (!motion) return;
    const shifts = motion.shifts || [];
    box.querySelectorAll("[data-row]").forEach((row) => {
      const id = Number(row.getAttribute("data-song-id"));
      if (id === fromId) {
        const t = settling ? motion.settle : motion.follow;
        row.classList.add("is-lifted");
        row.classList.toggle("is-settling", !!settling);
        row.classList.remove("is-shifting", "drag-over", "dragging");
        row.style.transform = motionTransform(t && t.x, t && t.y);
        return;
      }
      const shift = shifts.find((s) => s.id === id);
      row.classList.add("is-shifting");
      row.classList.remove("is-lifted", "is-settling", "drag-over");
      row.style.transform = motionTransform(0, shift ? shift.y : 0);
    });
  }
  function waitForRowSettle(row, reduced) {
    const ms = settleDurationMs(reduced);
    if (!ms || !row) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        row.removeEventListener("transitionend", onEnd);
        resolve();
      };
      const onEnd = (ev) => {
        if (!ev || ev.propertyName === "transform") finish();
      };
      row.addEventListener("transitionend", onEnd);
      setTimeout(finish, ms + 40);
    });
  }
  var bindQueuePointerHandle = null;
  function wirePointerReorder(box) {
    if (!bindQueuePointerHandle) {
      let stopAutoScroll2 = function() {
        if (scrollRaf) cancelAnimationFrame(scrollRaf);
        scrollRaf = 0;
      }, tickAutoScroll2 = function() {
        if (!pointerDrag || !pointerDrag.isActive() || !lastPointer) {
          stopAutoScroll2();
          return;
        }
        scrollRaf = requestAnimationFrame(() => {
          if (!pointerDrag || !pointerDrag.isActive() || !lastPointer) {
            stopAutoScroll2();
            return;
          }
          const view = box.getBoundingClientRect();
          const delta = autoScrollDelta({
            pointerY: lastPointer.clientY,
            viewTop: view.top,
            viewBottom: view.bottom,
            scrollTop: box.scrollTop,
            scrollHeight: box.scrollHeight,
            clientHeight: box.clientHeight
          });
          if (delta) {
            box.scrollTop += delta;
            pointerDrag.onPointerMove(lastPointer);
          }
          tickAutoScroll2();
        });
      };
      var stopAutoScroll = stopAutoScroll2, tickAutoScroll = tickAutoScroll2;
      let lastPointer = null;
      let scrollRaf = 0;
      pointerDrag = createQueuePointerDrag({
        getRows: () => rowBoxes(box),
        getScrollTop: () => box.scrollTop,
        threshold: 8,
        onDragStart(fromId) {
          const row = box.querySelector('[data-song-id="' + fromId + '"]');
          if (row) row.classList.add("is-lifted");
          tickAutoScroll2();
        },
        onDragMove(motion) {
          if (!motion) return;
          paintPointerMotion(box, motion.fromId, motion, false);
        },
        async onSettle(motion) {
          stopAutoScroll2();
          if (!motion) return;
          const lifted = box.querySelector('[data-song-id="' + motion.fromId + '"]') || box.querySelector(".q-row.is-lifted");
          const reduced = prefersReducedMotion();
          paintPointerMotion(box, motion.fromId, motion, false);
          if (lifted) lifted.getBoundingClientRect();
          paintPointerMotion(box, motion.fromId, motion, true);
          await waitForRowSettle(lifted, reduced);
        },
        onDragEnd(info) {
          stopAutoScroll2();
          lastPointer = null;
          if (!(info && info.keepPaint)) clearDragMarks(box);
        },
        commit: async (nextIds) => {
          try {
            await applyOrderIds(nextIds);
          } finally {
            clearDragMarks(box);
          }
        }
      });
      bindQueuePointerHandle = (handle) => {
        if (!handle || handle.dataset.pointerBound === "1") return;
        handle.dataset.pointerBound = "1";
        handle.addEventListener("pointerdown", (ev) => {
          const row = handle.closest("[data-row]");
          const songId = Number(row && row.getAttribute("data-song-id"));
          if (!Number.isFinite(songId)) return;
          lastPointer = ev;
          pointerDrag.onPointerDown(ev, songId);
          try {
            handle.setPointerCapture(ev.pointerId);
          } catch (_) {
          }
        });
        handle.addEventListener("pointermove", (ev) => {
          lastPointer = ev;
          pointerDrag.onPointerMove(ev);
        });
        handle.addEventListener("pointerup", (ev) => {
          lastPointer = ev;
          pointerDrag.onPointerUp(ev);
        });
        handle.addEventListener("pointercancel", () => {
          lastPointer = null;
          stopAutoScroll2();
          if (pointerDrag) pointerDrag.cancel();
        });
      };
    }
    box.querySelectorAll("[data-row] .drag-handle").forEach((handle) => bindQueuePointerHandle(handle));
  }
  function wireHtml5Reorder(box) {
    box.querySelectorAll("[data-row]").forEach((row) => {
      if (row.dataset.dragBound === "1") return;
      row.dataset.dragBound = "1";
      row.setAttribute("draggable", "true");
      row.draggable = true;
      row.querySelectorAll(".actions-row, button, a, input").forEach((el2) => {
        el2.addEventListener("mousedown", () => {
          row.draggable = false;
        });
        el2.addEventListener("mouseup", () => {
          row.draggable = true;
        });
        el2.addEventListener("mouseleave", () => {
          row.draggable = true;
        });
      });
      row.addEventListener("dragstart", (ev) => {
        const songId = Number(row.getAttribute("data-song-id"));
        dragId = songId;
        row.classList.add("dragging");
        try {
          ev.dataTransfer.effectAllowed = "move";
          ev.dataTransfer.setData("text/plain", String(songId));
        } catch (_) {
        }
      });
      row.addEventListener("dragend", () => {
        row.classList.remove("dragging");
        row.draggable = true;
        box.querySelectorAll(".drag-over").forEach((el2) => el2.classList.remove("drag-over"));
        dragId = null;
      });
      row.addEventListener("dragover", (ev) => {
        ev.preventDefault();
        row.classList.add("drag-over");
        try {
          ev.dataTransfer.dropEffect = "move";
        } catch (_) {
        }
      });
      row.addEventListener("dragleave", () => {
        row.classList.remove("drag-over");
      });
      row.addEventListener("drop", async (ev) => {
        ev.preventDefault();
        row.classList.remove("drag-over");
        const toId = Number(row.getAttribute("data-song-id"));
        const fromId = dragId != null ? dragId : Number(ev.dataTransfer.getData("text/plain"));
        const rect = row.getBoundingClientRect();
        const placeAfter = placeAfterFromClientY(rect.top, rect.bottom, ev.clientY);
        await applyOrder(fromId, toId, { placeAfter });
      });
    });
  }
  function wireDragAndDrop(box) {
    const html5 = useHtml5RowDrag({
      pointerFine: window.matchMedia("(pointer: fine)").matches,
      mobile: isMobile()
    });
    if (html5) {
      if (!(pointerDrag && pointerDrag.isActive())) pointerDrag = null;
      wireHtml5Reorder(box);
    } else {
      box.querySelectorAll("[data-row]").forEach((row) => {
        row.setAttribute("draggable", "false");
      });
      wirePointerReorder(box);
    }
  }
  async function applyOrder(fromId, toId, opts = null) {
    const ids = (getData().queueSongs || []).map((s) => s.id);
    const result = planReorderResult(ids, fromId, toId, opts);
    if (result.blocked) return;
    if (!result.next) return;
    maybeHintMovedToFirst(ids, result.next, fromId);
    await reorderQueue(result.next);
  }
  async function applyOrderIds(nextIds) {
    const before = (getData().queueSongs || []).map((s) => s.id);
    const next = (Array.isArray(nextIds) ? nextIds : []).map(Number).filter(Number.isFinite);
    if (!next.length) return;
    maybeHintMovedToFirst(before, next, next[0]);
    await reorderQueue(next);
  }
  function flashPlayingRow(songId) {
    const box = $("queueList");
    if (!box) return;
    const id = Number(songId);
    const row = Number.isFinite(id) ? box.querySelector('[data-song-id="' + id + '"]') : null;
    if (!row) return;
    row.classList.remove("is-pin-flash");
    void row.offsetWidth;
    row.classList.add("is-pin-flash");
  }
  function bindQueuePanel() {
    onQueueViewChange(() => renderQueue());
    onEnsureQueueVisible(() => setQueueOpen(true));
    setQueueAfterPlayRunner((songId) => {
      flashPlayingRow(songId);
    });
    const panel = $("queuePanel");
    const backdrop = $("queueBackdrop");
    if (backdrop) backdrop.addEventListener("click", () => setQueueOpen(false));
    const grab = $("queueGrab");
    if (grab) {
      grab.addEventListener("click", () => {
        if (isMobile()) setQueueOpen(false);
      });
    }
    const btnTop = $("btnToggleQueue");
    if (btnTop) btnTop.addEventListener("click", () => toggleQueue());
    const menuBtn = $("btnQueueMenu");
    if (menuBtn) {
      menuBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        togglePopover(menuBtn.closest(".more-wrap"));
      });
    }
    if (panel) {
      panel.querySelectorAll("[data-queue-act]").forEach((btn) => {
        btn.addEventListener("click", async (ev) => {
          ev.stopPropagation();
          closePopovers();
          const act = btn.getAttribute("data-queue-act");
          if (act === "select") setSelectMode(!selectState2.mode);
          else if (act === "remove-played") await removePlayed();
          else if (act === "cast-all") await castQueueToSpeaker();
          else if (act === "adopt-host-order") await adoptHostPlaybackOrder();
          else if (act === "refresh") {
            renderQueue();
            await reloadQueue();
            renderQueue();
          } else if (act === "replace") await replaceQueueAndPlay2();
          else if (act === "clear") await clearQueue();
        });
      });
    }
    const cancel = $("btnQueueSelectCancel");
    if (cancel) cancel.addEventListener("click", () => setSelectMode(false));
    const del2 = $("btnQueueDeleteSelected");
    if (del2) {
      del2.addEventListener("click", async () => {
        const ids = Array.from(selectState2.ids);
        if (!ids.length) return;
        const ok = await uiConfirm({
          title: "\u5220\u9664\u6240\u9009",
          message: `\u4ECE\u300C\u64AD\u5BA2\u300D\u5217\u8868\u5220\u9664\u9009\u4E2D\u7684 ${ids.length} \u9996\uFF1F`,
          okText: "\u5220\u9664",
          danger: true
        });
        if (!ok) return;
        const r = await removeSongs(ids);
        if (r && r.ok !== false) {
          notify(`\u5DF2\u5220\u9664 ${ids.length} \u9996`, "ok");
          setSelectMode(false);
        }
      });
    }
    if (isMobile()) setQueueOpen(false);
    else setQueueOpen(true);
    let wasMobile = isMobile();
    window.addEventListener(
      "resize",
      () => {
        const nowMobile = isMobile();
        if (nowMobile === wasMobile) return;
        wasMobile = nowMobile;
        setQueueOpen(!nowMobile);
      },
      { passive: true }
    );
  }

  // ui/lib/about.js
  var INJECTED_VERSION = true ? String("0.7.0") : "";
  var INJECTED_HOMEPAGE = true ? String("https://github.com/viazure/songloft-plugin-podcast") : "";
  var PLUGIN_VERSION = INJECTED_VERSION || "dev";
  var PLUGIN_HOMEPAGE = INJECTED_HOMEPAGE || "https://github.com/viazure/songloft-plugin-podcast";
  var REPO_URL = PLUGIN_HOMEPAGE;
  var FEEDBACK_URL = `${REPO_URL}/issues`;
  function versionLabel(version = PLUGIN_VERSION) {
    const v = String(version || "").trim();
    if (!v) return "v?";
    return v.startsWith("v") ? v : `v${v}`;
  }

  // ui/views/settings.js
  var selectedDeviceId = "";
  async function openExternal(url) {
    try {
      const win = window.open(url, "_blank", "noopener,noreferrer");
      if (win) return "window";
    } catch (_) {
    }
    try {
      const a = document.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      const copied2 = await copyText(url);
      return copied2 ? "maybe" : "failed";
    } catch (_) {
    }
    const copied = await copyText(url);
    return copied ? "copied" : "failed";
  }
  function paintAbout() {
    const versionEl = $("pluginVersion");
    if (versionEl) versionEl.textContent = versionLabel();
    const bindOpen = (el2, url, label) => {
      if (!el2 || el2.dataset.bound === "1") return;
      el2.dataset.bound = "1";
      el2.addEventListener("click", async () => {
        const how = await openExternal(url);
        if (how === "maybe") {
          notify(`\u5DF2\u5C1D\u8BD5\u6253\u5F00${label}\uFF1B\u5982\u679C\u6CA1\u5F39\u51FA\uFF0C\u94FE\u63A5\u5DF2\u590D\u5236\uFF0C\u53EF\u7C98\u8D34\u5230\u6D4F\u89C8\u5668`, "muted");
        } else if (how === "copied") {
          notify(`\u6CA1\u80FD\u81EA\u52A8\u6253\u5F00\uFF0C${label}\u94FE\u63A5\u5DF2\u590D\u5236\uFF0C\u7C98\u8D34\u5230\u6D4F\u89C8\u5668\u5373\u53EF`, "warn");
        } else if (how === "failed") {
          notify(`\u6CA1\u80FD\u6253\u5F00\uFF0C\u8BF7\u624B\u52A8\u8BBF\u95EE\uFF1A${url}`, "err");
        }
      });
    };
    bindOpen($("btnFeedback"), FEEDBACK_URL, "\u53CD\u9988");
    bindOpen($("btnRepo"), REPO_URL, "\u4ED3\u5E93");
    bindOpen($("pluginVersion"), REPO_URL, "\u4ED3\u5E93");
  }
  async function loadSettings() {
    try {
      const r = await api.settings();
      if (!r || !r.ok) return;
      patch({ settings: r });
      const enabled = $("scheduleEnabled");
      const interval = $("scheduleInterval");
      const max = $("maxEpisodes");
      const limit = Number(r.maxEpisodesLimit) || 200;
      if (enabled) enabled.checked = !!r.scheduleEnabled;
      if (interval) interval.value = String(r.scheduleIntervalHours || 6);
      if (max) {
        max.max = String(limit);
        max.value = String(r.maxEpisodes || 50);
      }
      const hint = $("maxEpisodesHint");
      if (hint) {
        hint.textContent = `\u53EF\u586B 1\u2013${limit}\uFF0C\u9ED8\u8BA4 50\u3002\u66F4\u65E9\u7684\u8282\u76EE\u8BF7\u5230\u9891\u9053\u9875\u7528\u300C\u7D22\u5F15\u5386\u53F2\u300D\u3002`;
      }
      const meta = $("scheduleMeta");
      if (meta) {
        const last = r.scheduleLastSuccessAt ? fmtTime(r.scheduleLastSuccessAt) : "\u2014";
        const next = r.scheduleNextDueAt ? fmtTime(r.scheduleNextDueAt) : "\u2014";
        meta.textContent = `\u4E0A\u6B21\uFF1A${last} \xB7 \u4E0B\u6B21\uFF1A${next}`;
      }
      const removeFinished = $("removeFinishedFromQueue");
      if (removeFinished) {
        const on = r.removeFinishedFromQueue !== false;
        removeFinished.checked = on;
        removeFinished.setAttribute("aria-checked", on ? "true" : "false");
      }
    } catch (_) {
    }
  }
  async function loadCastDevices() {
    const box = $("castDeviceList");
    if (!box) return;
    box.innerHTML = '<div class="empty">\u6B63\u5728\u8BFB\u53D6\u97F3\u7BB1\u2026</div>';
    let res;
    try {
      res = await api.castStatus();
    } catch (e) {
      box.innerHTML = `<div class="empty">\u8BFB\u53D6\u5931\u8D25\uFF1A${escapeHtml(String(e))}</div>`;
      return;
    }
    if (!res || !res.ok) {
      box.innerHTML = '<div class="empty">\u8BFB\u53D6\u8BBE\u5907\u5931\u8D25</div>';
      return;
    }
    if (!res.devices || !res.devices.length) {
      box.innerHTML = '<div class="empty">\u6CA1\u6709\u8BFB\u5230\u8BBE\u5907\uFF1A\u8BF7\u5148\u5728\u300C\u667A\u80FD\u97F3\u7BB1\u300D\u63D2\u4EF6\u767B\u5F55\u5C0F\u7C73\u8D26\u53F7\u3002</div>';
      return;
    }
    const devices = res.devices || [];
    if (!selectedDeviceId || !devices.some((d) => d.deviceId === selectedDeviceId)) {
      const preferred = devices.find((d) => d.selected && d.online) || devices.find((d) => d.selected) || devices.find((d) => d.online) || devices[0];
      selectedDeviceId = preferred ? preferred.deviceId : "";
    }
    const offlineCount = devices.filter((d) => !d.online).length;
    const hints = [];
    if (!res.available) hints.push("\u6240\u6709\u97F3\u7BB1\u90FD\u79BB\u7EBF\uFF0C\u6295\u653E\u524D\u8BF7\u5148\u5524\u9192\u97F3\u7BB1");
    else if (offlineCount) hints.push(`\u6709 ${offlineCount} \u53F0\u8BBE\u5907\u79BB\u7EBF`);
    box.innerHTML = (hints.length ? `<div class="cast-hint">${escapeHtml(hints.join("\uFF1B"))}</div>` : "") + devices.map((d) => {
      const checked = d.deviceId === selectedDeviceId;
      const status = d.online ? "\u5728\u7EBF" : "\u79BB\u7EBF";
      return `<label class="cast-device${checked ? " is-selected" : ""}${d.online ? "" : " is-offline"}"><input type="radio" name="castDevice" value="${escapeHtml(d.deviceId)}" ${checked ? "checked" : ""} /><span class="cast-device__name">${escapeHtml(d.name)}</span><span class="cast-device__status${d.online ? " is-online" : ""}">${escapeHtml(status)}</span>` + (d.selected ? '<span class="badge badge--warn">\u4E0A\u6B21\u4F7F\u7528</span>' : "") + `</label>`;
    }).join("");
    box.querySelectorAll('input[name="castDevice"]').forEach((input) => {
      input.addEventListener("change", () => {
        selectedDeviceId = input.value;
        box.querySelectorAll(".cast-device").forEach((el2) => el2.classList.remove("is-selected"));
        const label = input.closest(".cast-device");
        if (label) label.classList.add("is-selected");
      });
    });
  }
  async function loadLog() {
    try {
      const r = await api.log();
      if (!r || !r.ok) return;
      const box = $("logBox");
      if (!box) return;
      const lines = (r.log || []).map((x) => `[${fmtTime(x.ts)}] ${x.level}: ${x.message}`);
      box.textContent = lines.join("\n") || "\uFF08\u7A7A\uFF09";
    } catch (_) {
    }
  }
  function bindSettings() {
    const save = $("btnSaveSchedule");
    if (save) {
      save.addEventListener("click", async () => {
        try {
          await api.saveSettings({
            scheduleEnabled: $("scheduleEnabled").checked,
            scheduleIntervalHours: Number($("scheduleInterval").value)
          });
          notify("\u8BBE\u7F6E\u5DF2\u4FDD\u5B58", "ok");
          await loadSettings();
        } catch (e) {
          notify(String(e), "err");
        }
      });
    }
    const removeFinished = $("removeFinishedFromQueue");
    if (removeFinished && removeFinished.dataset.bound !== "1") {
      removeFinished.dataset.bound = "1";
      removeFinished.addEventListener("change", async () => {
        const next = !!removeFinished.checked;
        removeFinished.setAttribute("aria-checked", next ? "true" : "false");
        try {
          const r = await api.saveSettings({ removeFinishedFromQueue: next });
          const saved = r && r.removeFinishedFromQueue !== void 0 ? r.removeFinishedFromQueue !== false : next;
          removeFinished.checked = saved;
          removeFinished.setAttribute("aria-checked", saved ? "true" : "false");
          patch({ settings: { ...getData().settings || {}, removeFinishedFromQueue: saved } });
          notify(saved ? "\u542C\u5B8C\u4E00\u96C6\u4F1A\u4ECE\u300C\u64AD\u5BA2\u300D\u5217\u8868\u79FB\u9664" : "\u542C\u5B8C\u4E0D\u518D\u81EA\u52A8\u79FB\u9664\uFF0C\u9700\u624B\u52A8\u6E05\u7406", "ok");
        } catch (e) {
          removeFinished.checked = !next;
          removeFinished.setAttribute("aria-checked", !next ? "true" : "false");
          notify(`\u4FDD\u5B58\u5931\u8D25\uFF1A${String(e && e.message || e)}`, "err");
        }
      });
    }
    const saveIndex = $("btnSaveIndex");
    if (saveIndex) {
      saveIndex.addEventListener("click", async () => {
        const input = $("maxEpisodes");
        const limit = Number(input && input.max) || 200;
        const raw = Number(input && input.value);
        if (!Number.isFinite(raw) || raw < 1) {
          notify("\u7D22\u5F15\u6DF1\u5EA6\u9700\u4E3A 1 \u4EE5\u4E0A\u7684\u6574\u6570", "warn");
          return;
        }
        const value = Math.min(Math.round(raw), limit);
        if (value !== raw) notify(`\u5DF2\u6536\u655B\u5230\u4E0A\u9650 ${limit}`, "warn");
        try {
          const r = await api.saveSettings({ maxEpisodes: value });
          if (r && r.ok !== false && r.maxEpisodes != null && input) {
            input.value = String(r.maxEpisodes);
          }
          notify("\u7D22\u5F15\u6DF1\u5EA6\u5DF2\u4FDD\u5B58\uFF1B\u4E0B\u6B21\u5237\u65B0\u6309\u65B0\u6DF1\u5EA6\u4FDD\u7559", "ok");
          await loadSettings();
        } catch (e) {
          notify(String(e), "err");
        }
      });
    }
    const refreshCast = $("btnCastRefresh");
    if (refreshCast) {
      refreshCast.addEventListener("click", async () => {
        refreshCast.disabled = true;
        try {
          await loadCastDevices();
        } finally {
          refreshCast.disabled = false;
        }
      });
    }
    const openMiot = $("btnOpenMiot");
    if (openMiot) {
      openMiot.addEventListener("click", () => {
        const url = `${location.origin}/api/v1/jsplugin/miot/`;
        const opened = window.open(url, "_blank", "noopener");
        if (!opened) notify(`\u8BF7\u624B\u52A8\u6253\u5F00\uFF1A${url}`, "warn");
      });
    }
    const testCast = $("btnTestCast");
    if (testCast) {
      testCast.addEventListener("click", async () => {
        const cur = get().current;
        if (!cur || cur.songId == null) {
          notify("\u5148\u64AD\u653E\u4E00\u96C6\u518D\u6D4B\u8BD5\u6295\u653E", "warn");
          return;
        }
        testCast.disabled = true;
        try {
          await castToSpeaker(cur.songId, {
            deviceId: selectedDeviceId || void 0,
            forceSingle: true,
            prepareIfMissing: cur
          });
        } finally {
          testCast.disabled = false;
        }
      });
    }
    const reloadLog = $("btnReloadLog");
    if (reloadLog) reloadLog.addEventListener("click", () => loadLog());
    paintAbout();
  }

  // ui/lib/episodeMeta.js
  function isPlaceholderTitle(title) {
    const t = String(title || "").trim();
    return !t || t === "Untitled";
  }
  function normalizeFeedUrl(raw) {
    const t = String(raw || "").trim();
    if (!t) return "";
    try {
      const u = new URL(t);
      u.hash = "";
      u.hostname = u.hostname.toLowerCase();
      if (u.protocol === "http:") u.protocol = "https:";
      if (u.pathname.length > 1 && u.pathname.endsWith("/")) {
        u.pathname = u.pathname.replace(/\/+$/, "");
      }
      return u.toString();
    } catch {
      return t;
    }
  }
  function episodeStorageKey(feedUrl, guid) {
    return `${normalizeFeedUrl(feedUrl)}::${String(guid || "").trim()}`;
  }
  function findEpisodeMeta(subs, feedUrl, guid) {
    const key = episodeStorageKey(feedUrl, guid);
    if (!guid || key.startsWith("::")) return null;
    for (const sub of Array.isArray(subs) ? subs : []) {
      if (!sub) continue;
      const subUrl = sub.url || sub.feedUrl || "";
      for (const ep of sub.episodes || []) {
        if (!ep) continue;
        const epGuid = String(ep.guid || "").trim();
        if (!epGuid) continue;
        if (episodeStorageKey(subUrl, epGuid) !== key) continue;
        const title = !isPlaceholderTitle(ep.title) ? String(ep.title).trim() : void 0;
        return {
          title,
          showTitle: sub.title && String(sub.title).trim() ? String(sub.title).trim() : void 0,
          coverUrl: typeof ep.coverUrl === "string" && ep.coverUrl ? ep.coverUrl : null,
          durationSec: ep.durationSec ?? null,
          subscriptionId: sub.id,
          dedupKey: ep.dedupKey
        };
      }
    }
    return null;
  }
  function enrichHistoryEntry(entry, subs) {
    if (!entry) return entry;
    const meta = findEpisodeMeta(subs, entry.feedUrl, entry.guid);
    if (!meta) return entry;
    const next = { ...entry };
    if (isPlaceholderTitle(next.title) && meta.title) next.title = meta.title;
    if (!(next.showTitle && String(next.showTitle).trim()) && meta.showTitle) {
      next.showTitle = meta.showTitle;
    }
    if (!next.coverUrl && meta.coverUrl) next.coverUrl = meta.coverUrl;
    if ((next.durationSec == null || next.durationSec <= 0) && meta.durationSec) {
      next.durationSec = meta.durationSec;
    }
    if (!next.subscriptionId && meta.subscriptionId) next.subscriptionId = meta.subscriptionId;
    if (!next.dedupKey && meta.dedupKey) next.dedupKey = meta.dedupKey;
    return next;
  }

  // ui/lib/historyCover.js
  var HISTORY_COVER_TIMEOUT_MS = 8e3;
  var HISTORY_COVER_ROOT_MARGIN = "80px";
  function channelCoverFromSubs(feedUrl, subs) {
    const target = normalizeFeedLookup(feedUrl);
    if (!target || !Array.isArray(subs)) return null;
    for (const sub of subs) {
      const u = normalizeFeedLookup(sub && (sub.url || sub.feedUrl));
      if (u && u === target) {
        const abs = absoluteCoverUrl(sub.coverUrl);
        return abs || null;
      }
    }
    return null;
  }
  function normalizeFeedLookup(url) {
    const raw = String(url || "").trim();
    if (!raw) return "";
    try {
      const u = new URL(raw);
      u.hash = "";
      u.username = "";
      u.password = "";
      u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
      if (u.protocol === "http:") u.protocol = "https:";
      if (u.pathname.length > 1 && u.pathname.endsWith("/")) {
        u.pathname = u.pathname.replace(/\/+$/, "");
      }
      return u.toString().toLowerCase();
    } catch {
      return raw.replace(/\/+$/, "").toLowerCase();
    }
  }
  function letterPlaceholderSource(showTitle, title) {
    const show = String(showTitle || "").trim();
    if (show) return show;
    const ep = String(title || "").trim();
    if (ep) return ep;
    return "?";
  }
  function historyCoverCandidates(input) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const raw of [input && input.coverUrl, input && input.channelCoverUrl]) {
      const abs = absoluteCoverUrl(raw);
      if (!abs || seen.has(abs)) continue;
      seen.add(abs);
      out.push(abs);
    }
    return out;
  }
  function historyCoverHtml(entry, opts = {}) {
    const candidates = historyCoverCandidates({
      coverUrl: entry && entry.coverUrl,
      channelCoverUrl: opts.channelCoverUrl
    });
    const letterSrc = letterPlaceholderSource(entry && entry.showTitle, entry && entry.title);
    const letter = letterSrc.trim().charAt(0).toUpperCase() || "?";
    const color = colorFromString(letterSrc === "?" ? "" : letterSrc);
    const ph = `<div class="cover-ph" style="background:${color}" aria-hidden="true">${escapeHtml(letter)}</div>`;
    if (!candidates.length) return ph;
    return `<img class="ep-cover" src="${escapeHtml(candidates[0])}" alt="" loading="lazy" referrerpolicy="no-referrer" data-history-cover="1" data-cover-candidates="${escapeHtml(JSON.stringify(candidates))}" data-cover-letter="${escapeHtml(letter)}" data-cover-color="${escapeHtml(color)}" />`;
  }
  function uniqueAbsolute(urls) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const raw of urls) {
      const abs = absoluteCoverUrl(raw);
      if (!abs || seen.has(abs)) continue;
      seen.add(abs);
      out.push(abs);
    }
    return out;
  }
  function historyCoverReduce(session, event) {
    if (!session || session.cancelled) {
      return { session, action: { type: "ignore" } };
    }
    if (event.generation != null && event.generation !== session.generation) {
      return { session, action: { type: "ignore" } };
    }
    if (event.type === "cancel") {
      return { session: { ...session, cancelled: true }, action: { type: "cleanup" } };
    }
    if (event.type === "load") {
      return { session: { ...session, cancelled: true }, action: { type: "keep" } };
    }
    if (event.type === "error" || event.type === "timeout") {
      const next = session.index + 1;
      if (next >= session.candidates.length) {
        return {
          session: { ...session, cancelled: true, index: next },
          action: { type: "placeholder" }
        };
      }
      return {
        session: { ...session, index: next },
        action: { type: "set-src", url: session.candidates[next] }
      };
    }
    return { session, action: { type: "ignore" } };
  }
  function historyCoverImageState(img, opts = {}) {
    if (!img) return "pending";
    if ((Number(img.naturalWidth) || 0) > 0) return "loaded";
    if (!isCoverEligibleToLoad(img, opts)) return "pending";
    return "pending";
  }
  function isLazyCoverLoading(img) {
    const loading = img && img.loading != null ? img.loading : img && typeof img.getAttribute === "function" ? img.getAttribute("loading") : "";
    return String(loading || "").toLowerCase() === "lazy";
  }
  function isCoverEligibleToLoad(img, opts) {
    if (opts && opts.eligible === true) return true;
    if (opts && opts.eligible === false) return false;
    return !isLazyCoverLoading(img);
  }
  function bindHistoryCoverRoot(root, opts = {}) {
    const timeoutMs = opts.timeoutMs || HISTORY_COVER_TIMEOUT_MS;
    const rootMargin = opts.rootMargin || HISTORY_COVER_ROOT_MARGIN;
    if (!root || typeof root.querySelectorAll !== "function") return () => {
    };
    const cleanups = [];
    const waiters = /* @__PURE__ */ new WeakMap();
    const Observer = typeof IntersectionObserver === "function" ? IntersectionObserver : null;
    const observer = Observer ? new Observer(
      (entries) => {
        for (const entry of entries) {
          if (!entry || !entry.isIntersecting || !entry.target) continue;
          const fn = waiters.get(entry.target);
          if (!fn) continue;
          waiters.delete(entry.target);
          try {
            observer.unobserve(entry.target);
          } catch {
          }
          try {
            fn();
          } catch {
          }
        }
      },
      { rootMargin }
    ) : null;
    root.querySelectorAll("[data-history-cover]").forEach((img) => {
      cleanups.push(attachHistoryCover(img, timeoutMs, { observer, waiters }));
    });
    return () => {
      if (observer) {
        try {
          observer.disconnect();
        } catch {
        }
      }
      for (const fn of cleanups) {
        try {
          fn();
        } catch {
        }
      }
    };
  }
  function attachHistoryCover(img, timeoutMs, io) {
    let candidates = [];
    try {
      candidates = uniqueAbsolute(JSON.parse(img.getAttribute("data-cover-candidates") || "[]"));
    } catch {
      candidates = uniqueAbsolute([img.getAttribute("src")]);
    }
    const generation = Date.now() + Math.random();
    img.setAttribute("data-cover-gen", String(generation));
    let session = {
      candidates,
      generation,
      index: 0,
      cancelled: false,
      timeoutMs
    };
    let timer2 = null;
    const stopTimer = () => {
      if (timer2 != null) {
        clearTimeout(timer2);
        timer2 = null;
      }
    };
    let eligible = !isLazyCoverLoading(img);
    let decodeToken = 0;
    const apply = (event) => {
      const result = historyCoverReduce(session, event);
      session = result.session;
      const action = result.action;
      if (action.type === "ignore" || action.type === "keep") {
        if (action.type === "keep") stopTimer();
        return;
      }
      if (action.type === "cleanup") {
        stopTimer();
        return;
      }
      if (action.type === "set-src") {
        stopTimer();
        if (img && img.getAttribute("data-cover-gen") === String(generation)) {
          img.src = action.url;
          settleOrArm();
        }
        return;
      }
      if (action.type === "placeholder") {
        stopTimer();
        replaceWithPlaceholder(img, generation);
      }
    };
    const onLoad = () => apply({ type: "load", generation });
    const onError = () => apply({ type: "error", generation });
    const armTimeout = () => {
      stopTimer();
      timer2 = setTimeout(() => apply({ type: "timeout", generation }), timeoutMs);
    };
    const settleOrArm = () => {
      if (session.cancelled) return;
      decodeToken += 1;
      const token = decodeToken;
      const state3 = historyCoverImageState(img, { eligible });
      if (state3 === "loaded") {
        apply({ type: "load", generation });
        return;
      }
      if (!eligible) {
        stopTimer();
        return;
      }
      if (img.complete && typeof img.decode === "function") {
        let pending;
        try {
          pending = img.decode();
        } catch {
          apply({ type: "error", generation });
          return;
        }
        if (pending && typeof pending.then === "function") {
          pending.then(
            () => {
              if (token !== decodeToken || session.cancelled) return;
              apply({ type: "load", generation });
            },
            () => {
              if (token !== decodeToken || session.cancelled) return;
              apply({ type: "error", generation });
            }
          );
        }
      }
      armTimeout();
    };
    const markEligible = () => {
      if (session.cancelled || eligible) return;
      eligible = true;
      settleOrArm();
    };
    img.addEventListener("load", onLoad);
    img.addEventListener("error", onError);
    if (!eligible && io && io.observer && io.waiters) {
      io.waiters.set(img, markEligible);
      try {
        io.observer.observe(img);
      } catch {
      }
    } else if (eligible) {
      settleOrArm();
    }
    return () => {
      decodeToken += 1;
      if (io && io.waiters) io.waiters.delete(img);
      if (io && io.observer) {
        try {
          io.observer.unobserve(img);
        } catch {
        }
      }
      apply({ type: "cancel", generation });
      img.removeEventListener("load", onLoad);
      img.removeEventListener("error", onError);
    };
  }
  function replaceWithPlaceholder(img, generation) {
    if (!img || !img.parentNode) return;
    if (img.getAttribute("data-cover-gen") !== String(generation)) return;
    const letter = img.getAttribute("data-cover-letter") || "?";
    const color = img.getAttribute("data-cover-color") || colorFromString("");
    const ph = (img.ownerDocument || document).createElement("div");
    ph.className = "cover-ph";
    ph.setAttribute("aria-hidden", "true");
    ph.style.background = color;
    ph.textContent = letter;
    img.replaceWith(ph);
  }

  // ui/views/history.js
  var query2 = "";
  var filter = "all";
  var selectState3 = { mode: false, keys: /* @__PURE__ */ new Set() };
  var unbindHistoryCovers = null;
  function disposeHistoryCovers() {
    if (typeof unbindHistoryCovers === "function") {
      unbindHistoryCovers();
      unbindHistoryCovers = null;
    }
  }
  function entryKey(entry) {
    return `${entry.feedUrl}::${entry.guid}`;
  }
  function isCompletedEntry(entry) {
    if (entry && entry.completed) return true;
    const pos = Number(entry && entry.positionSec) || 0;
    const dur = Number(entry && entry.durationSec) || 0;
    return isNearEnd(pos, dur);
  }
  function withEpisodeMeta(entry) {
    return enrichHistoryEntry(entry, getData().subs || []);
  }
  function filtered2(items) {
    let list = (items || []).map(withEpisodeMeta);
    if (filter === "completed") list = list.filter(isCompletedEntry);
    if (query2.trim()) {
      list = list.filter(
        (h) => matchesQuery(h.title, query2) || matchesQuery(h.showTitle, query2)
      );
    }
    return list;
  }
  function toRowItem(entry) {
    const item = withEpisodeMeta(entry);
    return {
      ...item,
      // `progress` drives the badge; history keeps the highest position reached.
      progress: {
        positionSec: item.positionSec || 0,
        durationSec: item.durationSec || null,
        completed: isCompletedEntry(item)
      },
      // Reuse the date column for "played at".
      pubDateMs: item.playedAt || null,
      pubDate: null
    };
  }
  function syncSelectUi2() {
    const bar = $("historySelectBar");
    const del2 = $("btnHistoryDeleteSelected");
    const count = $("historySelectCount");
    const toggle = $("btnHistorySelect");
    setHidden(bar, !selectState3.mode);
    if (del2) del2.disabled = selectState3.keys.size === 0;
    if (count) {
      count.textContent = selectState3.mode ? selectState3.keys.size ? `\u5DF2\u9009 ${selectState3.keys.size} \u6761` : "\u70B9\u9009\u6761\u76EE" : "";
    }
    if (toggle) {
      toggle.classList.toggle("is-on", selectState3.mode);
      toggle.setAttribute("aria-pressed", selectState3.mode ? "true" : "false");
      toggle.title = selectState3.mode ? "\u9000\u51FA\u591A\u9009" : "\u591A\u9009";
      setButtonIcon(toggle, "listChecks", 16);
    }
  }
  function setSelectMode2(on) {
    selectState3.mode = !!on;
    if (!on) selectState3.keys.clear();
    syncSelectUi2();
    renderHistory();
  }
  function syncSearchClear() {
    const clear = $("historySearchClear");
    if (clear) clear.classList.toggle("hidden", !query2.trim());
  }
  function renderHistory() {
    const box = $("historyList");
    if (!box) return;
    disposeHistoryCovers();
    const all = getData().history || [];
    box.classList.remove("is-skeleton");
    if (!all.length) {
      if (box.dataset.bootPending === "1") {
        syncSelectUi2();
        return;
      }
      box.innerHTML = '<div class="empty">\u8FD8\u6CA1\u6709\u6536\u542C\u8BB0\u5F55</div>';
      syncSelectUi2();
      return;
    }
    delete box.dataset.bootPending;
    const items = filtered2(all);
    if (!items.length) {
      box.innerHTML = `<div class="empty">${filter === "completed" && !query2.trim() ? "\u6CA1\u6709\u5DF2\u542C\u5B8C\u7684\u8BB0\u5F55" : "\u6CA1\u6709\u5339\u914D\u7684\u8BB0\u5F55"}</div>`;
      syncSelectUi2();
      return;
    }
    const rows = items.map(toRowItem);
    const subs = getData().subs || [];
    const qOpts = {
      currentSongId: currentSongId(),
      queueSongs: getData().queueSongs
    };
    const queueIndex = buildQueueIndex(qOpts.queueSongs);
    box.innerHTML = rows.map((entry, idx) => {
      const key = entryKey(entry);
      const lead = selectState3.mode ? `<input type="checkbox" class="sel-box" data-sel-key="${escapeHtml(key)}" ${selectState3.keys.has(key) ? "checked" : ""} aria-label="\u9009\u62E9" />` : "";
      const queueState = queueButtonState(entry, queueIndex, qOpts);
      const more = moreMenuHtml(
        [
          { key: "cast", label: "\u6295\u653E\u5230\u97F3\u7BB1", iconName: "speaker", attrs: `data-idx="${idx}"` },
          {
            key: "remove-history",
            label: "\u4ECE\u5386\u53F2\u4E2D\u79FB\u9664",
            iconName: "trash",
            danger: true,
            attrs: `data-idx="${idx}"`
          }
        ],
        "history-" + idx
      );
      return episodeRowHtml(entry, idx, {
        // Show "played at" rather than the episode's publish date.
        showDate: true,
        channelLink: true,
        coverHtml: historyCoverHtml(entry, {
          channelCoverUrl: channelCoverFromSubs(entry.feedUrl, subs)
        }),
        leadHtml: lead,
        actions: selectState3.mode ? [] : [
          {
            act: "queue",
            iconName: queueState.iconName,
            title: queueState.label,
            cls: queueState.inQueue ? "is-in-queue" : "",
            attrs: queueButtonAttrs(entry, queueIndex, qOpts)
          },
          {
            act: "fav",
            iconName: "star",
            title: "\u6536\u85CF",
            cls: "icon-btn--star",
            attrs: `aria-pressed="${entry.favorited ? "true" : "false"}"`
          }
        ],
        moreHtml: selectState3.mode ? "" : more
      });
    }).join("");
    unbindHistoryCovers = bindHistoryCoverRoot(box);
    if (selectState3.mode) {
      box.querySelectorAll("input[data-sel-key]").forEach((input) => {
        input.addEventListener("click", (ev) => ev.stopPropagation());
        input.addEventListener("change", () => {
          const key = input.getAttribute("data-sel-key");
          if (!key) return;
          if (input.checked) selectState3.keys.add(key);
          else selectState3.keys.delete(key);
          syncSelectUi2();
        });
      });
      box.querySelectorAll("[data-row]").forEach((row) => {
        row.addEventListener("click", (ev) => {
          if (ev.target instanceof Element && ev.target.closest("input")) return;
          const input = row.querySelector("input[data-sel-key]");
          if (!input) return;
          input.checked = !input.checked;
          const key = input.getAttribute("data-sel-key");
          if (!key) return;
          if (input.checked) selectState3.keys.add(key);
          else selectState3.keys.delete(key);
          syncSelectUi2();
        });
      });
      syncSelectUi2();
      return;
    }
    bindRowInteractions(box, rows, {
      "remove-history": async (entry, idx) => {
        const target = rows[idx];
        if (!target) return;
        const ok = await removeHistoryItem(target);
        if (ok) {
          notify("\u5DF2\u4ECE\u5386\u53F2\u4E2D\u79FB\u9664", "ok");
          renderHistory();
        }
      }
    });
    syncSelectUi2();
  }
  var unbindQueueRepaint4 = null;
  function bindHistoryQueueState() {
    if (unbindQueueRepaint4) return;
    unbindQueueRepaint4 = onQueueChange((index, opts) => {
      const box = $("historyList");
      if (!box) return;
      repaintQueueButtons(box, index, opts);
    });
  }
  function bindHistoryToolbar() {
    const clear = $("btnClearHistory");
    if (clear) {
      clear.addEventListener("click", async () => {
        const ok = await clearPlayHistory();
        if (ok) {
          setSelectMode2(false);
          renderHistory();
        }
      });
    }
    const input = $("historySearch");
    const searchClear = $("historySearchClear");
    if (input) {
      input.addEventListener("input", () => {
        query2 = input.value;
        syncSearchClear();
        renderHistory();
      });
    }
    if (searchClear) {
      searchClear.addEventListener("click", () => {
        query2 = "";
        if (input) input.value = "";
        syncSearchClear();
        renderHistory();
      });
    }
    const completedOnly = $("historyCompletedOnly");
    if (completedOnly) {
      completedOnly.checked = filter === "completed";
      completedOnly.setAttribute("aria-checked", completedOnly.checked ? "true" : "false");
      completedOnly.addEventListener("change", () => {
        filter = completedOnly.checked ? "completed" : "all";
        completedOnly.setAttribute("aria-checked", completedOnly.checked ? "true" : "false");
        renderHistory();
      });
    }
    const selectBtn = $("btnHistorySelect");
    if (selectBtn) {
      selectBtn.addEventListener("click", () => setSelectMode2(!selectState3.mode));
    }
    const cancel = $("btnHistorySelectCancel");
    if (cancel) cancel.addEventListener("click", () => setSelectMode2(false));
    const del2 = $("btnHistoryDeleteSelected");
    if (del2) {
      del2.addEventListener("click", async () => {
        const all = getData().history || [];
        const selected = all.filter((h) => selectState3.keys.has(entryKey(h)));
        if (!selected.length) return;
        const ok = await batchDeleteHistoryItems(selected);
        if (ok) {
          setSelectMode2(false);
          renderHistory();
        }
      });
    }
    setHistoryChangeHandler(() => {
      if (!$("tab-history") || $("tab-history").classList.contains("hidden")) return;
      renderHistory();
    });
  }
  async function loadHistoryView() {
    renderHistory();
    await reloadHistory();
    renderHistory();
  }

  // ui/main.js
  var TABS = ["recent", "favorites", "history", "subs", "settings"];
  var activeTab = "recent";
  var bootFeedRefreshStarted = false;
  var SCROLL_IDS = ["recentList", "historyList", "queueList", "subList"];
  function readScrolls() {
    const scrolls = {};
    for (const id of SCROLL_IDS) {
      const el2 = $(id);
      if (el2) scrolls[id] = el2.scrollTop || 0;
    }
    return scrolls;
  }
  function applyScrolls(scrolls) {
    if (!scrolls || typeof scrolls !== "object") return;
    for (const id of SCROLL_IDS) {
      const el2 = $(id);
      const top = Number(scrolls[id]);
      if (el2 && Number.isFinite(top)) el2.scrollTop = top;
    }
  }
  function persistUiCache(extra = {}) {
    saveUiCache({
      ...cacheFromStoreData(getData(), {
        activeTab,
        queueOpen: !!getData().queueOpen,
        scrolls: readScrolls()
      }),
      ...extra
    });
  }
  function scrollNavTabFullyIntoView(btn) {
    const nav = btn && btn.closest ? btn.closest(".nav") : null;
    if (!nav || !btn || typeof btn.getBoundingClientRect !== "function") return;
    const pad = 12;
    const navRect = nav.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    if (btnRect.left < navRect.left + pad) {
      nav.scrollLeft -= navRect.left + pad - btnRect.left;
    } else if (btnRect.right > navRect.right - pad) {
      nav.scrollLeft += btnRect.right - (navRect.right - pad);
    }
  }
  function switchTab(name) {
    if (!TABS.includes(name) || name === activeTab) {
      if (TABS.includes(name)) {
        document.querySelectorAll(".nav button").forEach((btn) => {
          const on = btn.getAttribute("data-tab") === name;
          btn.setAttribute("aria-current", on ? "page" : "false");
          if (on) scrollNavTabFullyIntoView(btn);
        });
      }
      return;
    }
    activeTab = name;
    TABS.forEach((tab) => setHidden($("tab-" + tab), tab !== name));
    let activeBtn = null;
    document.querySelectorAll(".nav button").forEach((btn) => {
      const isActive = btn.getAttribute("data-tab") === name;
      if (isActive) {
        btn.setAttribute("aria-current", "page");
        activeBtn = btn;
      } else btn.removeAttribute("aria-current");
    });
    if (activeBtn) scrollNavTabFullyIntoView(activeBtn);
    if (name === "favorites") renderFavorites();
    if (name === "history") loadHistoryView();
    if (name === "subs") renderSubs();
    if (name === "settings") {
      loadSettings();
      loadCastDevices();
      loadLog();
    }
    if (name === "recent") renderRecent();
    refreshBackToTopTargets();
    persistUiCache();
  }
  function bindNav() {
    document.querySelectorAll(".nav button").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab")));
    });
  }
  function renderAll() {
    paintRows(get());
    renderQueue();
    if (activeTab === "recent") renderRecent();
    if (activeTab === "history") renderHistory();
    if (activeTab === "favorites") renderFavorites();
    if (activeTab === "subs") renderSubs();
  }
  async function refreshFromHost() {
    try {
      await resyncProgressFromHost();
    } catch (_) {
    }
    const snapshotBeforeReload = {
      recent: (getData().recent || []).slice(),
      history: (getData().history || []).slice(),
      favorites: (getData().favorites || []).slice(),
      subs: (getData().subs || []).slice(),
      queueSongs: (getData().queueSongs || []).slice(),
      queueMeta: getData().queueMeta || null
    };
    await Promise.allSettled([
      reloadQueue(),
      reloadRecent(),
      reloadFavorites(),
      reloadHistory()
    ]);
    const retained = retainNonEmptyLists(getData(), snapshotBeforeReload);
    if (retained.changed) patch(retained.patch);
    renderAll();
    persistUiCache();
  }
  function startEntrySkeletons() {
    const targets = [
      {
        id: "recentList",
        hasContent: () => (getData().recent || []).length > 0
      },
      {
        id: "historyList",
        hasContent: () => (getData().history || []).length > 0
      },
      {
        id: "queueList",
        hasContent: () => (getData().queueSongs || []).length > 0
      }
    ];
    return targets.map((t) => {
      const gate = createSkeletonGate({
        delayMs: SKELETON_DELAY_MS,
        hasContent: t.hasContent,
        show: () => {
          const el2 = $(t.id);
          if (!el2 || t.hasContent()) return;
          el2.classList.add("is-skeleton");
          el2.innerHTML = episodeSkeletonHtml(t.id === "queueList" ? 5 : 6);
        }
      });
      gate.start();
      return gate;
    });
  }
  function hydrateFromUiCache(cache) {
    if (!hasValidListCache(cache)) return false;
    patch({
      recent: cache.recent || [],
      history: cache.history || [],
      favorites: cache.favorites || [],
      subs: cache.subs || [],
      queueSongs: cache.queueSongs || [],
      queueMeta: cache.queueMeta || null,
      queueOpen: !!cache.queueOpen
    });
    return true;
  }
  function startConditionalFeedRefresh(cache) {
    if (bootFeedRefreshStarted) return;
    bootFeedRefreshStarted = true;
    const localDue = needsInitialFeedRefresh(cache) || shouldBackgroundFeedRefresh(cache);
    if (!localDue) return;
    void (async () => {
      let schedule = null;
      try {
        const status = await api.status();
        schedule = status && status.schedule ? status.schedule : null;
      } catch (_) {
        schedule = null;
      }
      if (isScheduleFeedFresh(schedule && schedule.lastSuccessAt, schedule && schedule.intervalHours)) {
        if (schedule && schedule.lastSuccessAt) {
          markFeedSynced(schedule.lastSuccessAt);
          persistUiCache({ feedSyncedAt: schedule.lastSuccessAt });
        }
        return;
      }
      if (!shouldBootFeedRefresh(cache, schedule)) return;
      try {
        await requestFeedRefresh({ quietBusy: true });
        markFeedSynced();
        persistUiCache({ feedSyncedAt: Date.now() });
        if (activeTab === "recent") renderRecent();
        if (activeTab === "subs") renderSubs();
      } catch (_) {
      }
    })();
  }
  async function init() {
    hydrateIconSlots(document);
    bindPopoverDismiss();
    bindNav();
    bindRecentToolbar();
    bindRecentQueueState();
    bindFavoritesToolbar();
    bindFavoritesQueueState();
    bindHistoryToolbar();
    bindHistoryQueueState();
    bindSubsToolbar();
    bindQueuePanel();
    bindSettings();
    bindBackToTop();
    const cached = loadUiCache();
    const hadCache = hydrateFromUiCache(cached);
    for (const id of ["recentList", "historyList", "queueList"]) {
      const el2 = $(id);
      if (el2 && !hadCache) el2.dataset.bootPending = "1";
    }
    const skeletonGates = hadCache ? [] : startEntrySkeletons();
    if (hadCache) {
      if (cached.activeTab && TABS.includes(cached.activeTab)) {
        activeTab = "recent";
        switchTab(cached.activeTab);
      }
      setQueueOpen(!!cached.queueOpen);
      renderAll();
      applyScrolls(cached.scrolls);
    } else {
      renderAll();
    }
    setProgressCapable(true);
    onChange((snap) => {
      paintRows(snap);
      refreshQueueMembershipButtons();
      refreshBackToTopTargets();
    });
    const caps2 = await getCapabilities();
    setCapabilities(caps2);
    await loadSettings();
    if (caps2.available && caps2.hasPlayer) {
      startProgressTracking();
      try {
        applyHostState(await getState());
      } catch (_) {
      }
    } else {
      toast("\u672A\u68C0\u6D4B\u5230\u5BBF\u4E3B\u64AD\u653E\u5668\uFF1B\u5217\u8868\u4ECD\u53EF\u6D4F\u89C8", "warn");
    }
    const loads = [
      ["\u8BA2\u9605\u66F4\u65B0", reloadRecent],
      ["\u6536\u85CF", reloadFavorites],
      ["\u6536\u542C\u5386\u53F2", reloadHistory],
      ["\u8BA2\u9605\u5217\u8868", reloadSubs],
      ["\u64AD\u653E\u5217\u8868", reloadQueue]
    ];
    const snapshotBeforeReload = {
      recent: (getData().recent || []).slice(),
      history: (getData().history || []).slice(),
      favorites: (getData().favorites || []).slice(),
      subs: (getData().subs || []).slice(),
      queueSongs: (getData().queueSongs || []).slice(),
      queueMeta: getData().queueMeta || null
    };
    async function finishSoftReload(results) {
      const failed = results.map((r, i) => r.status === "rejected" ? loads[i][0] : null).filter(Boolean);
      if (failed.length && !hadCache) toast(`\u672A\u80FD\u52A0\u8F7D\uFF1A${failed.join("\u3001")}`, "err");
      const retained = retainNonEmptyLists(getData(), snapshotBeforeReload);
      if (retained.changed) patch(retained.patch);
      skeletonGates.forEach((g) => g.stop());
      for (const id of ["recentList", "historyList", "queueList"]) {
        const el2 = $(id);
        if (el2) delete el2.dataset.bootPending;
      }
      renderAll();
      if (hadCache && cached && cached.scrolls) applyScrolls(cached.scrolls);
      persistUiCache(cached && cached.feedSyncedAt ? { feedSyncedAt: cached.feedSyncedAt } : {});
    }
    if (hadCache) {
      Promise.allSettled(loads.map(([, fn]) => fn())).then((results) => finishSoftReload(results)).catch(() => {
        skeletonGates.forEach((g) => g.stop());
      });
    } else {
      const results = await Promise.allSettled(loads.map(([, fn]) => fn()));
      await finishSoftReload(results);
    }
    startConditionalFeedRefresh(cached);
    startDataSync(refreshFromHost);
    startQueueMembersSync(() => reloadQueue());
    setTimeout(() => {
      refreshFromHost().catch(() => {
      });
    }, 1500);
    try {
      const wanted = new URLSearchParams(location.search).get("tab");
      if (wanted && TABS.includes(wanted)) switchTab(wanted);
    } catch (_) {
    }
    window.addEventListener("pagehide", () => persistUiCache());
  }
  init().catch((e) => {
    toast("\u754C\u9762\u521D\u59CB\u5316\u5931\u8D25\uFF1A" + (e && e.message || e), "err");
  });
})();
