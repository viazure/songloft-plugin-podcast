/**
 * Host playback adapter — probes the host and drives `SongloftPlugin.player`.
 *
 * `play(id)` resumes or jumps within the host's current queue.
 * Replacing that queue goes through `replaceQueueAndPlay` → `player.setQueue`.
 * Callers decide whether to confirm; this adapter only probes and forwards.
 */

function pluginRoot() {
  return typeof window !== "undefined" ? window.SongloftPlugin : null;
}

export function isClient() {
  try {
    const h = pluginRoot() && window.SongloftPlugin.host;
    return !!(h && typeof h.isAvailable === "function" && h.isAvailable());
  } catch {
    return false;
  }
}

export async function getCapabilities() {
  const root = pluginRoot();
  if (!isClient()) {
    return { available: false, hasPlayer: false, version: null, platform: null, capabilities: [] };
  }
  const playerOk = !!(root && root.player && typeof root.player.play === "function");
  try {
    const info = await root.host.getInfo();
    const caps = (info && info.capabilities) || [];
    return {
      available: true,
      hasPlayer: caps.includes("player") || playerOk,
      version: info.version || null,
      platform: info.platform || null,
      capabilities: caps,
    };
  } catch {
    return { available: true, hasPlayer: playerOk, version: null, platform: null, capabilities: [] };
  }
}

function requirePlayer() {
  const root = pluginRoot();
  if (!isClient() || !root || !root.player || typeof root.player.play !== "function") {
    throw new Error("宿主播放器不可用（请在 Songloft 客户端内打开本插件）");
  }
  return root.player;
}

export function hasSetQueue() {
  try {
    return typeof requirePlayer().setQueue === "function";
  } catch {
    return false;
  }
}

function requireSetQueue() {
  const player = requirePlayer();
  if (typeof player.setQueue !== "function") {
    throw new Error("宿主不支持整表播放（请在 Songloft 客户端内打开本插件，或升级宿主）");
  }
  return player;
}

export async function play(songId) {
  const player = requirePlayer();
  if (songId == null) return player.play();
  return player.play(Number(songId));
}

export async function pause() {
  return requirePlayer().pause();
}

export async function getState() {
  return requirePlayer().getState();
}

export function onStateChange(cb) {
  return requirePlayer().onStateChange(cb);
}

export async function seek(seconds) {
  return requirePlayer().seek(Number(seconds));
}

/**
 * Replace the host now-playing queue and start at startIndex.
 * Throws if `setQueue` is missing — callers must not fall back to play(id).
 */
export async function replaceQueueAndPlay(songIds, startIndex, opts = {}) {
  const player = requireSetQueue();
  const options = { startIndex: startIndex == null ? 0 : Number(startIndex) };
  const sourceId = opts && opts.sourcePlaylistId;
  if (sourceId != null && sourceId !== "" && Number.isFinite(Number(sourceId))) {
    options.sourcePlaylistId = Number(sourceId);
  }
  // Optional: some hosts honor play:false to avoid auto-start after setQueue.
  if (opts && opts.play === false) options.play = false;
  return player.setQueue(songIds.map(Number), options);
}

export async function addToHostQueue(songIds) {
  return requirePlayer().addToQueue(songIds.map(Number));
}

/** True when the host can reshape the live queue without setQueue autoplay. */
export function hasSilentQueueMutators() {
  try {
    const player = requirePlayer();
    return (
      typeof player.reorderQueue === "function" ||
      typeof player.removeFromQueue === "function" ||
      typeof player.insertToQueue === "function" ||
      typeof player.clearQueue === "function"
    );
  } catch {
    return false;
  }
}

export async function clearHostQueue() {
  const player = requirePlayer();
  if (typeof player.clearQueue !== "function") {
    throw new Error("宿主不支持清空正在播放队列");
  }
  return player.clearQueue();
}

export async function removeFromHostQueue(index) {
  const player = requirePlayer();
  if (typeof player.removeFromQueue !== "function") {
    throw new Error("宿主不支持从正在播放队列移除");
  }
  return player.removeFromQueue(Number(index));
}

export async function reorderHostQueue(fromIndex, toIndex) {
  const player = requirePlayer();
  if (typeof player.reorderQueue !== "function") {
    throw new Error("宿主不支持重排正在播放队列");
  }
  return player.reorderQueue(Number(fromIndex), Number(toIndex));
}

export async function insertToHostQueue(index, songId) {
  const player = requirePlayer();
  if (typeof player.insertToQueue !== "function") {
    throw new Error("宿主不支持插入正在播放队列");
  }
  return player.insertToQueue(Number(index), Number(songId));
}

/** Preflight: true when every patch op has a matching host API (no partial apply). */
export function canApplyLiveQueuePatches(patches) {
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

/**
 * Apply silent patch ops from `planLiveQueuePatches`. Returns false when an
 * op needs an API the host does not expose. Call `canApplyLiveQueuePatches`
 * first so a missing API cannot leave a half-applied queue.
 */
export async function applyLiveQueuePatches(patches, liveLen = 0) {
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

export async function setPlayMode(mode) {
  const player = requirePlayer();
  if (typeof player.setPlayMode !== "function") {
    throw new Error("宿主不支持切换播放模式");
  }
  return player.setPlayMode(mode);
}

/** Songloft ≥ 2.26: open the host full-screen now-playing page. */
export function hasOpenPlayer() {
  try {
    return typeof requirePlayer().openPlayer === "function";
  } catch {
    return false;
  }
}

export async function openPlayer() {
  const player = requirePlayer();
  if (typeof player.openPlayer !== "function") {
    throw new Error("宿主不支持打开全屏播放页（请升级 Songloft ≥ 2.26）");
  }
  return player.openPlayer();
}

/** Songloft ≥ 2.26: open the host live-queue sheet. */
export function hasOpenQueue() {
  try {
    return typeof requirePlayer().openQueue === "function";
  } catch {
    return false;
  }
}

export async function openQueue() {
  const player = requirePlayer();
  if (typeof player.openQueue !== "function") {
    throw new Error("宿主不支持打开播放队列（请升级 Songloft ≥ 2.26）");
  }
  return player.openQueue();
}

