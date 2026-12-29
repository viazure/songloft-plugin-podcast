/**
 * Subscription storage layout v2: metadata in `subscriptions`, episodes in
 * `sub_episodes_<id>`. Migration keeps a full pre-split backup and only flips
 * to ready after every key verifies.
 */

export const SUBS_KEY = "subscriptions";
export const SUBS_LAYOUT_KEY = "subscriptions_layout";
export const SUBS_PRE_SPLIT_KEY = "subscriptions_pre_split";

export type SubscriptionsLayoutState = "migrating" | "ready";

export type SubscriptionsLayout = {
  version: 2;
  state: SubscriptionsLayoutState;
};

/** Episode storage key. Must not contain /, \\ or .. */
export function subEpisodesKey(id: string): string {
  const safe = String(id || "")
    .trim()
    .replace(/[/\\]/g, "_")
    .split("..")
    .join("_");
  if (!safe) throw new Error("订阅 id 无效");
  return `sub_episodes_${safe}`;
}

export function isSubscriptionsLayoutReady(layout: unknown): layout is SubscriptionsLayout {
  return (
    !!layout &&
    typeof layout === "object" &&
    (layout as SubscriptionsLayout).version === 2 &&
    (layout as SubscriptionsLayout).state === "ready"
  );
}

export function parseSubscriptionsLayout(raw: unknown): SubscriptionsLayout | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.version !== 2) return null;
  if (o.state !== "migrating" && o.state !== "ready") return null;
  return { version: 2, state: o.state };
}

/** True when a stored subscriptions array still embeds episode rows. */
export function subscriptionsBlobHasEmbeddedEpisodes(data: unknown): boolean {
  if (!Array.isArray(data)) return false;
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const eps = (row as { episodes?: unknown }).episodes;
    if (Array.isArray(eps) && eps.length > 0) return true;
  }
  return false;
}

export function episodeCountForMeta(sub: {
  episodes?: unknown[] | null;
  episodeCount?: number | null;
}): number {
  if (Array.isArray(sub.episodes) && sub.episodes.length > 0) return sub.episodes.length;
  return Math.max(0, Math.floor(Number(sub.episodeCount) || 0));
}

/** Meta row written to the subscriptions array (episodes omitted). */
export function subscriptionMetaForStorage(sub: Record<string, unknown>): Record<string, unknown> {
  const { episodes: _drop, ...rest } = sub;
  return {
    ...rest,
    episodeCount: episodeCountForMeta({
      episodes: Array.isArray(sub.episodes) ? (sub.episodes as unknown[]) : [],
      episodeCount: sub.episodeCount as number | null | undefined,
    }),
  };
}

export function countEpisodesInBlob(data: unknown): Map<string, number> {
  const out = new Map<string, number>();
  if (!Array.isArray(data)) return out;
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const o = row as { id?: unknown; url?: unknown; episodes?: unknown };
    const id =
      typeof o.id === "string" && o.id.trim()
        ? o.id.trim()
        : typeof o.url === "string"
          ? o.url
          : "";
    if (!id) continue;
    const n = Array.isArray(o.episodes) ? o.episodes.length : 0;
    out.set(id, n);
  }
  return out;
}

export function sameEpisodeCounts(
  expected: Map<string, number>,
  actual: Map<string, number>
): boolean {
  if (expected.size !== actual.size) return false;
  for (const [id, n] of expected) {
    if (actual.get(id) !== n) return false;
  }
  return true;
}
