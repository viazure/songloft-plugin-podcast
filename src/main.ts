import type { HTTPRequest, HTTPResponse } from "@songloft/plugin-sdk";
import { handleHTTP } from "./router";
import { refreshScheduler } from "./schedule";
import { ensureSubscriptionsSplit, loadRefreshSchedule, loadSubscriptions, saveRefreshSchedule } from "./store";
import { runScheduledRefreshAll } from "./refresh";
import { subscribePlayEvents, unsubscribePlayEvents } from "./playEvents";
import {
  subscribePlaylistSongsChange,
  unsubscribePlaylistSongsChange,
} from "./playlistSongsChange";
import { ensureHostKeepAlive } from "./keepalive";

async function onInit(): Promise<void> {
  await ensureSubscriptionsSplit();
  refreshScheduler.setPersist(async (st) => {
    await saveRefreshSchedule(st);
  });
  refreshScheduler.setOnTick(async () => {
    await runScheduledRefreshAll();
  });
  const saved = await loadRefreshSchedule();
  await refreshScheduler.applyState(saved, { rearm: true, persist: false });
  // Idle unload drops setTimeout; if nextDueAt is already past, fire on wake.
  refreshScheduler.catchUpIfOverdue();

  // P1: background history/progress when host broadcasts play events.
  // onPlayEvent needs host ≥ 2.8.2; no `events` permission (plugin-toolchain#10).
  const eventsOk = subscribePlayEvents();

  // #563: elsewhere add/remove on the「播客」playlist → bump queueMembersRev.
  // Host ≥ 2.13.10; older hosts no-op. Does not recast or touch RSS schedule.
  const playlistSongsOk = await subscribePlaylistSongsChange();

  // Prevent idle unload from dropping play-event subscription (history gaps).
  // Host does not wake onPlayEvent subscribers; keep-alive whitelist is the fix.
  const ka = await ensureHostKeepAlive();
  if (ka.ok) {
    songloft.log.info(
      ka.already
        ? `[podcast] host keep-alive ok (already listed): ${ka.plugins.join(",")}`
        : `[podcast] host keep-alive registered: ${ka.plugins.join(",")}`
    );
  } else {
    songloft.log.warn(
      `[podcast] keep-alive self-register failed (${ka.reason}); ` +
        `add "podcast" under Settings → plugin-keep-alive or host-bar history may miss after idle unload`
    );
  }

  const subs = await loadSubscriptions();
  songloft.log.info(
    `[podcast] ready; subscriptions=${subs.length}; playEvents=${
      eventsOk ? "on" : "off"
    }; playlistSongsChange=${playlistSongsOk ? "on" : "off"}`
  );
  if (saved.enabled) {
    songloft.log.info(
      `[podcast] refresh schedule armed: every ${saved.intervalHours}h; nextDue=${
        saved.nextDueAt ? new Date(saved.nextDueAt).toISOString() : "(pending)"
      }`
    );
  }
}

async function onDeinit(): Promise<void> {
  unsubscribePlayEvents();
  await unsubscribePlaylistSongsChange();
  refreshScheduler.dispose();
  songloft.log.info("[podcast] stopped");
}

async function onHTTPRequest(req: HTTPRequest): Promise<HTTPResponse> {
  return await handleHTTP(req);
}

globalThis.onInit = onInit;
globalThis.onDeinit = onDeinit;
globalThis.onHTTPRequest = onHTTPRequest;
