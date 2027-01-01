/**
 * Shared export delivery for the favourites / listening-log tools.
 *
 * Tries a normal Blob download. When the webview blocks downloads (or the
 * platform lacks the APIs), it falls back to the same wide read-only textarea
 * +「复制」dialog used by the OPML export, so there is only one fallback UI.
 */

import { copyText } from "./clipboard.js";
import { escapeHtml } from "./dom.js";
import { openModal } from "./modal.js";
import { notify } from "./actions.js";

function canDownload() {
  return (
    typeof Blob === "function" &&
    typeof URL !== "undefined" &&
    typeof URL.createObjectURL === "function" &&
    typeof document !== "undefined" &&
    typeof document.createElement === "function"
  );
}

function tryDownload({ content, filename, mimeType }) {
  if (!canDownload()) return false;
  try {
    const blob = new Blob([content], { type: mimeType || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || "export";
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 2000);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Download `content`, or show the copy dialog when the download is blocked.
 *
 * @param {object} opts
 * @param {string} opts.content
 * @param {string} opts.filename
 * @param {string} [opts.mimeType]
 * @param {string} [opts.title]            dialog title
 * @param {string} [opts.successMessage]   toast on a successful download
 * @param {string} [opts.blockedMessage]   toast when even copying is unavailable
 * @returns {Promise<boolean>} whether the file downloaded directly
 */
export async function downloadOrCopyExport(opts = {}) {
  const content = String(opts.content ?? "");
  const filename = String(opts.filename || "export");
  if (tryDownload({ content, filename, mimeType: opts.mimeType })) {
    if (opts.successMessage) notify(opts.successMessage, "ok");
    return true;
  }

  const wrap = document.createElement("div");
  wrap.innerHTML =
    `<p class="muted">当前环境可能阻止下载，可复制下面的内容保存为 <code>${escapeHtml(
      filename
    )}</code>。</p>` +
    `<textarea class="export-copy-text" readonly style="min-height:220px"></textarea>`;
  const area = wrap.querySelector("textarea");
  if (area) area.value = content;

  const dlg = openModal({
    title: opts.title || "导出",
    body: wrap,
    size: "wide",
    actions: [
      {
        label: "复制",
        kind: "primary",
        iconName: "copy",
        close: false,
        onClick: async () => {
          if (!area) return false;
          area.select();
          const ok = await copyText(area.value);
          if (ok) notify("已复制到剪贴板", "ok");
          else notify("复制失败，请手动选择复制", "warn");
          return false;
        },
      },
      { label: "关闭", kind: "ghost", close: true },
    ],
  });
  await dlg;
  return false;
}

/**
 * Download raw bytes (for example a gzip backup). Unlike the text helper this
 * never falls back to a copy dialog, because binary data cannot be copied as
 * text without being corrupted.
 *
 * @param {object} opts
 * @param {Uint8Array} opts.bytes
 * @param {string} opts.filename
 * @param {string} [opts.mimeType]
 * @returns {boolean} whether the download was started
 */
export function downloadBinaryExport(opts = {}) {
  const bytes = opts.bytes;
  if (!(bytes instanceof Uint8Array) || !bytes.length) return false;
  return tryDownload({
    content: bytes,
    filename: String(opts.filename || "export"),
    mimeType: opts.mimeType || "application/octet-stream",
  });
}
