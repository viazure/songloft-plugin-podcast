/**
 * Copy text for the plugin webview.
 *
 * Prefer the synchronous execCommand path while the click's user activation is
 * still valid. navigator.clipboard.writeText can resolve without writing on
 * insecure origins (LAN HTTP) and in some mobile WebViews, and awaiting it
 * drops the user gesture so a later execCommand fallback silently fails.
 *
 * A modal <dialog> is in the top layer: a temporary textarea appended to
 * document.body cannot take focus or selection, so execCommand copies nothing.
 * Mount the textarea inside the open dialog instead.
 */

function openDialogHost() {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return null;
  const dialogs = document.querySelectorAll("dialog[open]");
  return dialogs.length ? dialogs[dialogs.length - 1] : null;
}

function copyWithExecCommand(value) {
  if (typeof document === "undefined" || !document.body) return false;
  const host = openDialogHost() || document.body;
  const ta = document.createElement("textarea");
  ta.value = value;
  // Do not set readonly: iOS will not select a readonly field, so copy gets nothing.
  ta.setAttribute("aria-hidden", "true");
  ta.setAttribute("autocomplete", "off");
  ta.contentEditable = "true";
  ta.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;outline:0;opacity:0.01;font-size:16px;";
  host.appendChild(ta);
  const selection = typeof document.getSelection === "function" ? document.getSelection() : null;
  const saved = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  try {
    try {
      ta.focus({ preventScroll: true });
    } catch (_) {
      ta.focus();
    }
    ta.select();
    if (typeof ta.setSelectionRange === "function") ta.setSelectionRange(0, value.length);
    return !!(document.execCommand && document.execCommand("copy"));
  } catch (_) {
    return false;
  } finally {
    try {
      host.removeChild(ta);
    } catch (_) {}
    if (saved && selection) {
      try {
        selection.removeAllRanges();
        selection.addRange(saved);
      } catch (_) {}
    }
  }
}

async function copyWithClipboardApi(value) {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.writeText !== "function"
  ) {
    return false;
  }
  if (typeof window !== "undefined" && window.isSecureContext === false) return false;
  try {
    await navigator.clipboard.writeText(value);
  } catch (_) {
    return false;
  }
  if (typeof navigator.clipboard.readText === "function") {
    try {
      const got = await navigator.clipboard.readText();
      if (typeof got === "string" && got !== value) return false;
    } catch (_) {
      /* Read permission denied: cannot verify, trust the resolved write. */
    }
  }
  return true;
}

export async function copyText(text) {
  const value = String(text ?? "");
  if (!value) return false;
  if (copyWithExecCommand(value)) return true;
  return copyWithClipboardApi(value);
}
