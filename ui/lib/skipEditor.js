/**
 * Per-subscription skip-intro / skip-outro editor.
 *
 * Pure parsing/clamping lives here so it can be tested without a DOM; the
 * open/bind helpers render a compact panel that can be dropped into the
 * ShowNote body or a modal without the user digging through the channel dialog.
 *
 * Inputs accept both plain seconds ("90") and clock form ("1:30" / "1:02:03")
 * because a podcast intro is naturally described as a clock position.
 */

import { closeModal, openModal } from "./modal.js";
import { patch, getData } from "./store.js";
import { api } from "./api.js";
import { toast } from "./toast.js";
import { MAX_SKIP_SEC, trimSecondsFor } from "./playbackTrim.js";
import { primeSkipCache } from "./skipSettings.js";

/** Local alias: this module must not import actions.js (that would cycle). */
function notify(text, kind) {
  toast(String(text), kind);
}

/** "90" | "1:30" | "0:01:30" → seconds. Returns null when unparseable. */
export function parseClockInput(value) {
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

/** Seconds → "1:30" / "1:02:03"; 0 → "" so an empty field reads as "off". */
export function formatClockInput(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return "";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v) => String(v).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * Clamp a typed pair into what the server will store.
 * @returns {{ intro: number, outro: number }}
 */
export function normalizeSkipPair(introValue, outroValue) {
  return {
    intro: trimSecondsFor(parseClockInput(introValue), 0),
    outro: trimSecondsFor(parseClockInput(outroValue), 0),
  };
}

/** Human summary for a collapsed row: "跳过片头 0:30 · 片尾 1:00" or "未设置". */
export function skipSummary(introSec, outroSec) {
  const intro = trimSecondsFor(introSec, 0);
  const outro = trimSecondsFor(outroSec, 0);
  const bits = [];
  if (intro > 0) bits.push(`片头 ${formatClockInput(intro)}`);
  if (outro > 0) bits.push(`片尾 ${formatClockInput(outro)}`);
  return bits.length ? bits.join(" · ") : "未设置";
}

function currentSub(subscriptionId) {
  const id = String(subscriptionId || "");
  if (!id) return null;
  return (getData().subs || []).find((s) => s && String(s.id) === id) || null;
}

function normalizeFeed(value) {
  return String(value || "").trim().replace(/\/+$/, "").toLowerCase();
}

/**
 * Which subscription owns this episode. Falls back to matching the feed URL so
 * rows that were cached without `subscriptionId` still open the right settings.
 */
export function resolveSubscriptionIdForEpisode(ep) {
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
    subs: subs.map((s) =>
      s && String(s.id) === String(subscriptionId) ? { ...s, skipIntroSec: intro, skipOutroSec: outro } : s
    ),
  });
}

/**
 * Save one subscription's skip pair. Updates the local subs list on success so
 * the very next play in this session already uses the new values.
 */
export async function saveSkipPair(subscriptionId, introValue, outroValue) {
  const { intro, outro } = normalizeSkipPair(introValue, outroValue);
  const r = await api.updateSubscriptionSkip(subscriptionId, {
    skipIntroSec: intro,
    skipOutroSec: outro,
  });
  if (!r || r.ok === false) {
    throw new Error((r && r.error) || "保存跳过设置失败");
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
  // Seed the playback cache too: the player may not have this channel in its
  // in-memory list (failed load / cached row without subscriptionId), and the
  // saved value must still apply on the very next play.
  primeSkipCache(subscriptionId, savedIntro, savedOutro);
  return { intro: savedIntro, outro: savedOutro };
}

const FIELD_CLASS = "skip-edit__field";
const CHIP_CLASS = "chip-btn skip-edit__chip";

/**
 * Inline editor body. Call {@link bindSkipEditor} once it is in the DOM.
 *
 * @param {{ subscriptionId: string, skipIntroSec?: number, skipOutroSec?: number,
 *           positionSec?: number|null, onSaved?: (v: {intro:number,outro:number}) => void }} opts
 * @returns {HTMLElement}
 */
export function renderSkipEditor(opts = {}) {
  const intro = trimSecondsFor(opts.skipIntroSec, 0);
  const outro = trimSecondsFor(opts.skipOutroSec, 0);
  const here = Number(opts.positionSec);
  const canUseHere = Number.isFinite(here) && here > 0 && here <= MAX_SKIP_SEC;

  const wrap = document.createElement("div");
  wrap.className = "skip-edit";
  wrap.dataset.subId = String(opts.subscriptionId || "");

  wrap.innerHTML =
    `<div class="skip-edit__grid">` +
    `<label class="skip-edit__row">` +
    `<span>片头</span>` +
    `<input class="${FIELD_CLASS}" data-skip-intro type="text" inputmode="numeric" ` +
    `placeholder="0:00" value="${escapeAttr(formatClockInput(intro))}" aria-label="跳过片头长度" />` +
    `</label>` +
    `<label class="skip-edit__row">` +
    `<span>片尾</span>` +
    `<input class="${FIELD_CLASS}" data-skip-outro type="text" inputmode="numeric" ` +
    `placeholder="0:00" value="${escapeAttr(formatClockInput(outro))}" aria-label="跳过片尾长度" />` +
    `</label>` +
    `</div>` +
    `<div class="skip-edit__hints muted">可填 90 或 1:30；留空表示不跳。最多 ${MAX_SKIP_SEC / 60} 分钟。</div>` +    `<div class="skip-edit__actions">` +
    (canUseHere
      ? `<button type="button" class="${CHIP_CLASS}" data-skip-here="intro">把当前进度设为片头</button>`
      : "") +
    `<button type="button" class="${CHIP_CLASS}" data-skip-clear>清除</button>` +
    `<button type="button" class="${CHIP_CLASS} chip-btn--primary" data-skip-save>保存</button>` +
    `<span class="skip-edit__status muted" data-skip-status></span>` +
    `</div>`;
  return wrap;
}

function escapeAttr(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Wire the inline editor. Idempotent per element.
 * @returns {{ refresh: (v?: {skipIntroSec?:number, skipOutroSec?:number}) => void }}
 */
export function bindSkipEditor(root, opts = {}) {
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
      setStatus("格式不对，填 90 或 1:30");
      notify("跳过片头片尾的时间格式不对", "warn");
      return;
    }
    saving = true;
    if (saveBtn) saveBtn.disabled = true;
    setStatus("保存中…");
    try {
      const saved = await saveSkipPair(
        (root && root.dataset && root.dataset.subId) || opts.subscriptionId,
        introEl ? introEl.value : "0",
        outroEl ? outroEl.value : "0"
      );
      refresh({ skipIntroSec: saved.intro, skipOutroSec: saved.outro });
      setStatus("已保存");
      notify("已保存跳过片头片尾", "ok");
      if (typeof opts.onSaved === "function") opts.onSaved(saved);
    } catch (e) {
      setStatus("");
      notify(String((e && e.message) || e || "保存失败"), "err");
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
      setStatus("已填入当前进度");
    });
  }

  return { refresh };
}

/**
 * Modal variant for places that do not have room for an inline block
 * (e.g. a row's「更多」menu).
 *
 * @param {{ subscriptionId: string, showTitle?: string, skipIntroSec?: number,
 *           skipOutroSec?: number, positionSec?: number|null,
 *           onSaved?: (v: {intro:number,outro:number}) => void }} opts
 */
export function openSkipEditorModal(opts = {}) {
  const subId = String(opts.subscriptionId || "");
  if (!subId) {
    notify("找不到这个频道，无法设置跳过片头片尾", "warn");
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
    },
  });
  openModal({
    title: `跳过片头片尾${opts.showTitle ? " · " + opts.showTitle : ""}`,
    body,
    size: "compact",
    actions: [],
  });
  bindSkipEditor(body, {
    subscriptionId: subId,
    skipIntroSec: opts.skipIntroSec != null ? opts.skipIntroSec : sub && sub.skipIntroSec,
    skipOutroSec: opts.skipOutroSec != null ? opts.skipOutroSec : sub && sub.skipOutroSec,
    positionSec: opts.positionSec,
    onSaved: opts.onSaved,
  });
}
