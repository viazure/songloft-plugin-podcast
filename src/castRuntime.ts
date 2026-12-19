/**
 * Host wiring for MIoT casting.
 * Kept out of castSlots.ts so unit tests can inject a fake runtime.
 */

import type { CastSlotRuntime } from "./castSlots";
import {
  fetchMiotGroups,
  fetchMiotPlayerStatus,
  listMiotDeviceTargets,
  pickDeviceTarget,
  playPlaylistOnDevice,
  seekMiotPlayer,
} from "./castMiot";
import { resolveEpisodeIdentity } from "./episodeIdentity";
import { resumeSeekSec } from "./progressMath";
import { getProgress, loadSettings } from "./store";

export function buildHostCastRuntime(): CastSlotRuntime {
  const anyGlobal = globalThis as unknown as { songloft?: { playlists?: CastSlotRuntime["playlists"] } };
  const playlists = anyGlobal.songloft && anyGlobal.songloft.playlists;
  if (!playlists) {
    throw new Error("songloft.playlists 不可用");
  }
  return {
    playlists,
    async getWaitlistId() {
      const settings = await loadSettings();
      return settings.podcastPlaylistId;
    },
    listDevices: listMiotDeviceTargets,
    pickTarget: pickDeviceTarget,
    listGroups: fetchMiotGroups,
    playerStatus: fetchMiotPlayerStatus,
    play: playPlaylistOnDevice,
    async speakerResumeEnabled() {
      const settings = await loadSettings();
      // Same opt-out semantics as removeFinishedFromQueue: absent = on.
      return settings.speakerResumeFromProgress !== false;
    },
    async speakerResumeSec(songId) {
      const identity = await resolveEpisodeIdentity(songId, { remember: false });
      if (!identity) return null;
      const prog = await getProgress(identity.feedUrl, identity.guid);
      return resumeSeekSec(prog, identity.durationSec ?? null);
    },
    speakerSeek: seekMiotPlayer,
  };
}
