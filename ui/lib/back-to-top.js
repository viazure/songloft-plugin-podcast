/**
 * Back-to-top floating button.
 *
 * Belongs to the list on the left (or the main column): 最近更新, 收藏,
 * 历史, 订阅. The 「播客」 queue never owns it. Settings has no such list,
 * so the button stays hidden there.
 *
 * The button is placed at the bottom-right of `main`, which is the left
 * column when the queue sits beside it and the upper block when the queue
 * stacks underneath (721–900px). On a phone the main column is full width,
 * so that corner is the page corner. An open mobile queue sheet hides it.
 */

import { $ } from "./dom.js";
import { icon } from "./icons.js";

const THRESHOLD = 480;

/** Tab id -> the list that tab scrolls. Settings is intentionally absent. */
const TAB_LISTS = {
  recent: "recentList",
  favorites: "favList",
  history: "historyList",
  subs: "subList",
};

const MAIN_LIST_IDS = Object.values(TAB_LISTS);


function currentTab() {
  const btn = document.querySelector('.nav button[aria-current="page"]');
  const tab = btn && btn.getAttribute("data-tab");
  return tab || "recent";
}

function currentList() {
  const id = TAB_LISTS[currentTab()];
  if (!id) return null;
  return document.getElementById(id);
}

function isMobileViewport() {
  return window.matchMedia("(max-width: 720px)").matches;
}

function mobileQueueSheetOpen() {
  if (!isMobileViewport()) return false;
  const panel = document.getElementById("queuePanel");
  return !!(panel && panel.classList.contains("is-open"));
}

function prefersReducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (_) {
    return false;
  }
}

/** Distance from the viewport edge to the matching edge of `main`, plus inset. */
export function edgeOffset(viewportSize, contentEdge, inset) {
  const gap = Number(viewportSize) - Number(contentEdge);
  const base = Number.isFinite(gap) ? gap : 0;
  return Math.max(inset, base + inset);
}

function placeButton() {
  const btn = $("btnBackToTop");
  const main = document.querySelector("main");
  if (!btn || !main || typeof main.getBoundingClientRect !== "function") return;
  const rect = main.getBoundingClientRect();
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return;
  const mobile = isMobileViewport();
  const insetX = mobile ? 12 : 18;
  const insetY = mobile ? 12 : 16;
  const right = edgeOffset(window.innerWidth, rect.right, insetX);
  const bottom = edgeOffset(window.innerHeight, rect.bottom, insetY);
  btn.style.right = right + "px";
  btn.style.bottom = "calc(" + bottom + "px + env(safe-area-inset-bottom, 0px))";
}

function syncButton() {
  const btn = $("btnBackToTop");
  if (!btn) return;
  placeButton();
  const list = currentList();
  const scrolled = list ? list.scrollTop || 0 : 0;
  const show = !!list && !mobileQueueSheetOpen() && scrolled > THRESHOLD;
  btn.classList.toggle("show", show);
}

function bindListScrolls() {
  for (const id of MAIN_LIST_IDS) {
    const el = document.getElementById(id);
    if (!el || el.dataset.fabBound === "1") continue;
    el.dataset.fabBound = "1";
    el.addEventListener("scroll", syncButton, { passive: true });
  }
}

function watchLayout() {
  const main = document.querySelector("main");
  if (main && typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => syncButton());
    ro.observe(main);
  }
  const panel = document.getElementById("queuePanel");
  const layout = document.getElementById("layout");
  if (typeof MutationObserver === "function") {
    const mo = new MutationObserver(() => syncButton());
    if (panel) mo.observe(panel, { attributes: true, attributeFilter: ["class"] });
    if (layout) mo.observe(layout, { attributes: true, attributeFilter: ["class"] });
  }
}

export function bindBackToTop() {
  const btn = $("btnBackToTop");
  if (!btn) return;
  if (!btn.querySelector(".ico")) btn.innerHTML = icon("arrowUp", 18);

  bindListScrolls();
  if (btn.dataset.fabBound !== "1") {
    btn.dataset.fabBound = "1";
    window.addEventListener("resize", syncButton, { passive: true });
    watchLayout();
    btn.addEventListener("click", () => {
      const list = currentList();
      if (!list) return;
      const behavior = prefersReducedMotion() ? "auto" : "smooth";
      try {
        list.scrollTo({ top: 0, behavior });
      } catch (_) {
        list.scrollTop = 0;
      }
      btn.classList.remove("show");
    });
  }
  syncButton();
}

/** Recompute visibility and placement for the list that is showing now. */
export function refreshBackToTopTargets() {
  bindListScrolls();
  syncButton();
}
