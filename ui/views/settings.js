/** 「设置」view: refresh schedule, speaker casting, recent log. */

import { $ } from "../lib/dom.js";
import { fmtTime } from "../lib/format.js";
import { getData, patch } from "../lib/store.js";
import { api } from "../lib/api.js";
import {
  notify,
  castToSpeaker,
  reloadFavorites,
  reloadHistory,
  reloadQueue,
  reloadRecent,
  reloadSubs,
} from "../lib/actions.js";
import * as Playback from "../lib/playback.js";
import { escapeHtml } from "../lib/dom.js";
import { copyText } from "../lib/clipboard.js";
import { FEEDBACK_URL, REPO_URL, versionLabel } from "../lib/about.js";
import {
  applyListCardBordersSetting,
  normalizeListCardBorders,
} from "../lib/displaySettings.js";
import { downloadBinaryExport } from "../lib/exportDownload.js";
import { uiConfirm } from "../lib/modal.js";
import { UI_CACHE_KEY, saveUiCache, cacheFromStoreData } from "../lib/uiCache.js";

let selectedDeviceId = "";

/** Store the badge switch and repaint the subscription cards in place. */
async function applyBadges(on) {
  patch({ settings: { ...(getData().settings || {}), showBadges: on !== false } });
  try {
    const { renderSubs } = await import("./subs.js");
    renderSubs();
  } catch (_) {
    /* repaint is best-effort; the next subscription render reads the setting */
  }
}

/**
 * Open an external URL from inside the host WebView.
 *
 * `window.open` is frequently blocked (no user gesture after awaits, or a
 * WebView that ignores it) and returns null when it fails. Try it first because
 * it reports success honestly. A blocked WebView may still honour an anchor
 * click, but an anchor cannot report success — so the URL is copied as
 * insurance and the caller tells the user both things happened.
 *
 * @returns {Promise<"window"|"maybe"|"copied"|"failed">}
 */
async function openExternal(url) {
  try {
    const win = window.open(url, "_blank", "noopener,noreferrer");
    if (win) return "window";
  } catch (_) {
    /* some WebViews throw instead of returning null */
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
    // Cannot detect whether that opened; copy so the user can still paste it.
    const copied = await copyText(url);
    return copied ? "maybe" : "failed";
  } catch (_) {
    /* fall through to copy */
  }
  const copied = await copyText(url);
  return copied ? "copied" : "failed";
}

/** Static footer: version, repo link, feedback. */
function paintAbout() {
  const versionEl = $("pluginVersion");
  if (versionEl) versionEl.textContent = versionLabel();

  const bindOpen = (el, url, label) => {
    if (!el || el.dataset.bound === "1") return;
    el.dataset.bound = "1";
    el.addEventListener("click", async () => {
      const how = await openExternal(url);
      if (how === "maybe") {
        notify(`已尝试打开${label}；如果没弹出，链接已复制，可粘贴到浏览器`, "muted");
      } else if (how === "copied") {
        notify(`没能自动打开，${label}链接已复制，粘贴到浏览器即可`, "warn");
      } else if (how === "failed") {
        notify(`没能打开，请手动访问：${url}`, "err");
      }
    });
  };

  // Straight to the issue list, with no prefilled form: that is the page where
  // GitHub offers its own template chooser, so the reporter picks bug / feature
  // / question themselves instead of being funnelled into one preset.
  bindOpen($("btnFeedback"), FEEDBACK_URL, "反馈");
  bindOpen($("btnRepo"), REPO_URL, "仓库");
  // The version doubles as a shortcut to the repo, which is where most people
  // want to go after reading a version number.
  bindOpen($("pluginVersion"), REPO_URL, "仓库");
}

export async function loadSettings() {
  try {
    const r = await api.settings();
    if (!r || !r.ok) return;
    patch({ settings: r });
    const enabled = $("scheduleEnabled");
    const interval = $("scheduleInterval");
    if (enabled) enabled.checked = !!r.scheduleEnabled;
    if (interval) interval.value = String(r.scheduleIntervalHours || 6);
    const meta = $("scheduleMeta");
    if (meta) {
      const last = r.scheduleLastSuccessAt ? fmtTime(r.scheduleLastSuccessAt) : "—";
      const next = r.scheduleNextDueAt ? fmtTime(r.scheduleNextDueAt) : "—";
      meta.textContent = `上次：${last} · 下次：${next}`;
    }
    const removeFinished = $("removeFinishedFromQueue");
    if (removeFinished) {
      // Absent field = older plugin build; the server default is on.
      const on = r.removeFinishedFromQueue !== false;
      removeFinished.checked = on;
      removeFinished.setAttribute("aria-checked", on ? "true" : "false");
    }
    const speakerResume = $("speakerResumeFromProgress");
    if (speakerResume) {
      // Absent field = older plugin build; the server default is on.
      const on = r.speakerResumeFromProgress !== false;
      speakerResume.checked = on;
      speakerResume.setAttribute("aria-checked", on ? "true" : "false");
    }
    const listCardBorders = $("listCardBorders");
    if (listCardBorders) {
      const on = normalizeListCardBorders(r.listCardBorders);
      listCardBorders.checked = on;
      listCardBorders.setAttribute("aria-checked", on ? "true" : "false");
    }
    applyListCardBordersSetting(r.listCardBorders);
    const showChapters = $("showChapters");
    if (showChapters) {
      const on = r.showChapters !== false;
      showChapters.checked = on;
      showChapters.setAttribute("aria-checked", on ? "true" : "false");
    }
    const showBadges = $("showBadges");
    if (showBadges) {
      // Absent field = older plugin build; the server default is on.
      const on = r.showBadges !== false;
      showBadges.checked = on;
      showBadges.setAttribute("aria-checked", on ? "true" : "false");
    }
    // Lazy import avoids a cycle: settings ↔ subs both touch boot wiring.
    try {
      const { applySubsLayoutSetting, applySubsSortSetting } = await import("./subs.js");
      applySubsLayoutSetting(r.subsLayout);
      applySubsSortSetting(r.subsSort);
    } catch (_) {
      /* layout sync is best-effort */
    }
  } catch (_) {
    /* settings are non-critical on boot */
  }
}

/** Speaker device picker: reflects what the MIoT plugin actually has. */
export async function loadCastDevices() {
  const box = $("castDeviceList");
  if (!box) return;
  box.innerHTML = '<div class="empty">正在读取音箱…</div>';

  let res;
  try {
    res = await api.castStatus();
  } catch (e) {
    box.innerHTML = `<div class="empty">读取失败：${escapeHtml(String(e))}</div>`;
    return;
  }

  if (!res || !res.ok) {
    box.innerHTML = '<div class="empty">读取设备失败</div>';
    return;
  }
  if (!res.devices || !res.devices.length) {
    box.innerHTML =
      '<div class="empty">没有读到设备：请先在「智能音箱」插件登录小米账号。</div>';
    return;
  }

  const devices = res.devices || [];
  if (!selectedDeviceId || !devices.some((d) => d.deviceId === selectedDeviceId)) {
    const preferred =
      devices.find((d) => d.selected && d.online) ||
      devices.find((d) => d.selected) ||
      devices.find((d) => d.online) ||
      devices[0];
    selectedDeviceId = preferred ? preferred.deviceId : "";
  }

  const offlineCount = devices.filter((d) => !d.online).length;
  const hints = [];
  if (!res.available) hints.push("所有音箱都离线，投放前请先唤醒音箱");
  else if (offlineCount) hints.push(`有 ${offlineCount} 台设备离线`);

  box.innerHTML =
    (hints.length ? `<div class="cast-hint">${escapeHtml(hints.join("；"))}</div>` : "") +
    devices
      .map((d) => {
        const checked = d.deviceId === selectedDeviceId;
        const status = d.online ? "在线" : "离线";
        return (
          `<label class="cast-device${checked ? " is-selected" : ""}${d.online ? "" : " is-offline"}">` +
          `<input type="radio" name="castDevice" value="${escapeHtml(d.deviceId)}" ${checked ? "checked" : ""} />` +
          `<span class="cast-device__name">${escapeHtml(d.name)}</span>` +
          `<span class="cast-device__status${d.online ? " is-online" : ""}">${escapeHtml(status)}</span>` +
          (d.selected ? '<span class="badge badge--warn">上次使用</span>' : "") +
          `</label>`
        );
      })
      .join("");

  box.querySelectorAll('input[name="castDevice"]').forEach((input) => {
    input.addEventListener("change", () => {
      selectedDeviceId = input.value;
      box.querySelectorAll(".cast-device").forEach((el) => el.classList.remove("is-selected"));
      const label = input.closest(".cast-device");
      if (label) label.classList.add("is-selected");
    });
  });
}

export async function loadLog() {
  try {
    const r = await api.log();
    if (!r || !r.ok) return;
    const box = $("logBox");
    if (!box) return;
    const lines = (r.log || []).map((x) => `[${fmtTime(x.ts)}] ${x.level}: ${x.message}`);
    box.textContent = lines.join("\n") || "（空）";
  } catch (_) {
    /* ignore */
  }
}

async function refreshPageDataAfterImport() {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(UI_CACHE_KEY);
  } catch (_) {
    /* cache clear is best-effort */
  }
  patch({
    recent: [],
    history: [],
    favorites: [],
    subs: [],
    queueSongs: [],
  });
  await Promise.allSettled([
    reloadRecent(),
    reloadQueue(),
    reloadFavorites(),
    reloadSubs(),
    reloadHistory(),
    loadSettings(),
  ]);
  try {
    const { renderRecent } = await import("./recent.js");
    const { renderFavorites } = await import("./favorites.js");
    const { renderSubs } = await import("./subs.js");
    const { renderQueue } = await import("./queue.js");
    const { renderHistory } = await import("./history.js");
    renderRecent();
    renderFavorites();
    renderSubs();
    renderQueue();
    renderHistory();
  } catch (_) {
    /* views refresh on next paint if a module failed to load */
  }
  try {
    saveUiCache(cacheFromStoreData(getData()));
  } catch (_) {
    /* persist is best-effort */
  }
}

function base64ToBytes(b64) {
  const binary = atob(String(b64 || ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i) & 0xff;
  return out;
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    let part = "";
    for (let j = 0; j < slice.length; j++) part += String.fromCharCode(slice[j]);
    binary += part;
  }
  return btoa(binary);
}

function isGzipBytes(bytes) {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function readFileBytes(file) {
  if (typeof file.arrayBuffer === "function") {
    return new Uint8Array(await file.arrayBuffer());
  }
  // Older webviews: FileReader still returns the original bytes.
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(reader.error || new Error("read failed"));
    reader.readAsArrayBuffer(file);
  });
}

async function exportBackupFile() {
  try {
    const r = await api.backupExport();
    if (!r || !r.ok) {
      notify((r && r.error) || "导出备份失败", "err");
      return;
    }
    if (r.encoding !== "gzip-base64" || typeof r.contentBase64 !== "string" || !r.contentBase64) {
      notify("导出备份失败：没有得到压缩文件", "err");
      return;
    }
    let bytes;
    try {
      bytes = base64ToBytes(r.contentBase64);
    } catch (_) {
      notify("导出备份失败：压缩数据无法解码", "err");
      return;
    }
    if (!isGzipBytes(bytes)) {
      notify("导出备份失败：压缩数据无法解码", "err");
      return;
    }
    const filename = r.filename || "podcast-backup.json.gz";
    const started = downloadBinaryExport({
      bytes,
      filename,
      mimeType: "application/gzip",
    });
    if (started) notify("已导出完整备份", "ok");
    else notify("当前环境阻止了下载，压缩备份没有保存", "err");
  } catch (e) {
    notify(String((e && e.message) || e || "导出备份失败"), "err");
  }
}

function backupErrorMessage(result, fallback) {
  if (result && typeof result.error === "string" && result.error.trim()) return result.error;
  return fallback;
}

async function importBackupFromFile(file) {
  if (!file) return;
  let bytes;
  try {
    bytes = await readFileBytes(file);
  } catch (_) {
    notify("无法读取所选文件", "err");
    return;
  }
  if (!bytes || !bytes.length) {
    notify("备份文件是空的", "err");
    return;
  }

  const gzip = isGzipBytes(bytes);
  let text = "";
  if (!gzip) {
    // Plain JSON backup, including files saved by earlier versions.
    // Decode as UTF-8 from the bytes so every line ending stays intact.
    text = new TextDecoder("utf-8").decode(bytes);
    if (!String(text || "").trim()) {
      notify("备份文件是空的", "err");
      return;
    }
    try {
      JSON.parse(text);
    } catch (_) {
      notify("备份文件不是有效的 JSON，已拒绝导入", "err");
      return;
    }
  }

  const send = (confirmed) =>
    gzip ? api.backupImportGzip(bytesToBase64(bytes), confirmed) : api.backupImport(text, confirmed);

  let check;
  try {
    check = await send(false);
  } catch (e) {
    notify(String((e && e.message) || e || "备份校验失败"), "err");
    return;
  }
  if (!check || (check.ok !== true && check.needsConfirm !== true && check.validated !== true)) {
    notify(backupErrorMessage(check, "这不是可用的备份文件"), "err");
    return;
  }

  const ok = await uiConfirm({
    title: "从备份导入",
    message: "导入会覆盖当前的订阅、单集、进度、收听历史、收藏和设置。确定用这份备份替换现有数据吗？",
    okText: "覆盖并导入",
    cancelText: "取消",
    danger: true,
  });
  if (!ok) return;

  try {
    const r = await send(true);
    if (!r || !r.ok) {
      notify(backupErrorMessage(r, "导入失败"), "err");
      return;
    }
    notify("备份已导入，正在刷新页面数据", "ok");
    await refreshPageDataAfterImport();
    notify("页面数据已刷新", "ok");
  } catch (e) {
    notify(String((e && e.message) || e || "导入失败"), "err");
  }
}

export function bindSettings() {
  const save = $("btnSaveSchedule");
  if (save) {
    save.addEventListener("click", async () => {
      try {
        await api.saveSettings({
          scheduleEnabled: $("scheduleEnabled").checked,
          scheduleIntervalHours: Number($("scheduleInterval").value),
        });
        notify("设置已保存", "ok");
        await loadSettings();
      } catch (e) {
        notify(String(e), "err");
      }
    });
  }

  // Saves on toggle: a switch with a separate 保存 button reads like a mistake.
  const removeFinished = $("removeFinishedFromQueue");
  if (removeFinished && removeFinished.dataset.bound !== "1") {
    removeFinished.dataset.bound = "1";
    removeFinished.addEventListener("change", async () => {
      const next = !!removeFinished.checked;
      removeFinished.setAttribute("aria-checked", next ? "true" : "false");
      try {
        const r = await api.saveSettings({ removeFinishedFromQueue: next });
        const saved = r && r.removeFinishedFromQueue !== undefined
          ? r.removeFinishedFromQueue !== false
          : next;
        removeFinished.checked = saved;
        removeFinished.setAttribute("aria-checked", saved ? "true" : "false");
        patch({ settings: { ...(getData().settings || {}), removeFinishedFromQueue: saved } });
        notify(saved ? "听完一集会从「播客」列表移除" : "听完不再自动移除，需手动清理", "ok");
      } catch (e) {
        // Never leave the switch showing a state the server did not take.
        removeFinished.checked = !next;
        removeFinished.setAttribute("aria-checked", !next ? "true" : "false");
        notify(`保存失败：${String((e && e.message) || e)}`, "err");
      }
    });
  }

  const speakerResume = $("speakerResumeFromProgress");
  if (speakerResume && speakerResume.dataset.bound !== "1") {
    speakerResume.dataset.bound = "1";
    speakerResume.addEventListener("change", async () => {
      const next = !!speakerResume.checked;
      speakerResume.setAttribute("aria-checked", next ? "true" : "false");
      try {
        const r = await api.saveSettings({ speakerResumeFromProgress: next });
        const saved =
          r && r.speakerResumeFromProgress !== undefined
            ? r.speakerResumeFromProgress !== false
            : next;
        speakerResume.checked = saved;
        speakerResume.setAttribute("aria-checked", saved ? "true" : "false");
        patch({ settings: { ...(getData().settings || {}), speakerResumeFromProgress: saved } });
        notify(
          saved
            ? "投放后会尝试从已保存进度接力"
            : "投放后从这一集开头播放",
          "ok"
        );
      } catch (e) {
        speakerResume.checked = !next;
        speakerResume.setAttribute("aria-checked", !next ? "true" : "false");
        notify(`保存失败：${String((e && e.message) || e)}`, "err");
      }
    });
  }

  const listCardBorders = $("listCardBorders");
  if (listCardBorders && listCardBorders.dataset.bound !== "1") {
    listCardBorders.dataset.bound = "1";
    listCardBorders.addEventListener("change", async () => {
      const next = !!listCardBorders.checked;
      listCardBorders.setAttribute("aria-checked", next ? "true" : "false");
      // Apply immediately; a rejected save must put the switch and page back.
      applyListCardBordersSetting(next);
      try {
        const r = await api.saveSettings({ listCardBorders: next });
        if (!r || r.ok === false) {
          throw new Error((r && r.error) || "保存失败");
        }
        const saved = typeof r.listCardBorders === "boolean" ? r.listCardBorders === true : next;
        listCardBorders.checked = saved;
        listCardBorders.setAttribute("aria-checked", saved ? "true" : "false");
        applyListCardBordersSetting(saved);
        patch({ settings: { ...(getData().settings || {}), listCardBorders: saved } });
        notify(saved ? "列表卡片边框已开启" : "列表卡片边框已关闭", "ok");
      } catch (e) {
        listCardBorders.checked = !next;
        listCardBorders.setAttribute("aria-checked", !next ? "true" : "false");
        applyListCardBordersSetting(!next);
        notify(`保存失败：${String((e && e.message) || e)}`, "err");
      }
    });
  }

  const showChapters = $("showChapters");
  if (showChapters && showChapters.dataset.bound !== "1") {
    showChapters.dataset.bound = "1";
    showChapters.addEventListener("change", async () => {
      const next = !!showChapters.checked;
      showChapters.setAttribute("aria-checked", next ? "true" : "false");
      try {
        const r = await api.saveSettings({ showChapters: next });
        if (!r || r.ok === false) {
          throw new Error((r && r.error) || "保存失败");
        }
        const saved = typeof r.showChapters === "boolean" ? r.showChapters === true : next;
        showChapters.checked = saved;
        showChapters.setAttribute("aria-checked", saved ? "true" : "false");
        patch({ settings: { ...(getData().settings || {}), showChapters: saved } });
        notify(saved ? "章节列表已显示" : "章节列表已隐藏", "ok");
      } catch (e) {
        showChapters.checked = !next;
        showChapters.setAttribute("aria-checked", !next ? "true" : "false");
        notify(`保存失败：${String((e && e.message) || e)}`, "err");
      }
    });
  }

  const showBadges = $("showBadges");
  if (showBadges && showBadges.dataset.bound !== "1") {
    showBadges.dataset.bound = "1";
    showBadges.addEventListener("change", async () => {
      const next = !!showBadges.checked;
      showBadges.setAttribute("aria-checked", next ? "true" : "false");
      // Apply right away so the subscription list follows the switch;
      // a rejected save puts both the switch and the badges back.
      await applyBadges(next);
      try {
        const r = await api.saveSettings({ showBadges: next });
        if (!r || r.ok === false) {
          throw new Error((r && r.error) || "保存失败");
        }
        const saved = typeof r.showBadges === "boolean" ? r.showBadges === true : next;
        showBadges.checked = saved;
        showBadges.setAttribute("aria-checked", saved ? "true" : "false");
        await applyBadges(saved);
        notify(saved ? "订阅徽章已显示" : "订阅徽章已隐藏", "ok");
      } catch (e) {
        showBadges.checked = !next;
        showBadges.setAttribute("aria-checked", !next ? "true" : "false");
        await applyBadges(!next);
        notify(`保存失败：${String((e && e.message) || e)}`, "err");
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
      if (!opened) notify(`请手动打开：${url}`, "warn");
    });
  }

  const testCast = $("btnTestCast");
  if (testCast) {
    testCast.addEventListener("click", async () => {
      const cur = Playback.get().current;
      if (!cur || cur.songId == null) {
        notify("先播放一集再测试投放", "warn");
        return;
      }
      testCast.disabled = true;
      try {
        await castToSpeaker(cur.songId, {
          deviceId: selectedDeviceId || undefined,
          forceSingle: true,
          prepareIfMissing: cur,
        });
      } finally {
        testCast.disabled = false;
      }
    });
  }

  const reloadLog = $("btnReloadLog");
  if (reloadLog) reloadLog.addEventListener("click", () => loadLog());

  const exportBackupBtn = $("btnBackupExport");
  if (exportBackupBtn && exportBackupBtn.dataset.bound !== "1") {
    exportBackupBtn.dataset.bound = "1";
    exportBackupBtn.addEventListener("click", () => {
      void exportBackupFile();
    });
  }

  const backupFile = $("backupImportFile");
  if (backupFile && backupFile.dataset.bound !== "1") {
    backupFile.dataset.bound = "1";
    backupFile.addEventListener("change", async () => {
      const file = backupFile.files && backupFile.files[0];
      backupFile.value = "";
      await importBackupFromFile(file);
    });
  }

  paintAbout();
}

export function renderSettings() {
  const settings = getData().settings;
  if (!settings) return;
  const meta = $("scheduleMeta");
  if (meta) {
    const last = settings.scheduleLastSuccessAt ? fmtTime(settings.scheduleLastSuccessAt) : "—";
    const next = settings.scheduleNextDueAt ? fmtTime(settings.scheduleNextDueAt) : "—";
    meta.textContent = `上次：${last} · 下次：${next}`;
  }
}
