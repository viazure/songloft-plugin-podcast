/**
 * Unsubscribed channel preview.
 *
 * Fetches a public feed or Xiaoyuzhou page and returns the same episode shape
 * as a subscribed channel, without writing the subscription list.
 * Prepared preview episodes stay in memory so playback can create a host song
 * with the same feedUrl / guid / dedupKey the later subscription will use.
 */

import { episodeDedupKey } from "./dedup";
import { feedIdFromUrl, normalizeFeedUrl } from "./hash";
import { fetchSubscriptionSource, resolveXiaoyuzhouSubscriptionUrl } from "./xiaoyuzhou";
import {
  episodeIdentityKey,
  findByUrl,
  loadAllProgress,
  loadSubscriptions,
  publicEpisode,
  type EpisodeSummary,
} from "./store";
import type { RefreshDeps } from "./refresh";
import type { FetchRssOptions, RssEpisode } from "./rss";

export type PreviewChannel = {
  url: string;
  title: string;
  author: string | null;
  description: string | null;
  coverUrl: string | null;
  subscribed: boolean;
  subscriptionId: string | null;
  episodes: EpisodeSummary[];
};

type PreviewCacheEntry = {
  url: string;
  title: string;
  author: string | null;
  coverUrl: string | null;
  episodes: EpisodeSummary[];
};

const previewCache = new Map<string, PreviewCacheEntry>();

function cacheKey(url: string): string {
  return (normalizeFeedUrl(url) || url).toLowerCase();
}

function fetchOpts(deps: RefreshDeps): FetchRssOptions {
  const opts: FetchRssOptions = {};
  if (typeof deps.fetchTimeoutMs === "number") opts.timeoutMs = deps.fetchTimeoutMs;
  if (deps.fetchDelay) opts.delay = deps.fetchDelay;
  return opts;
}

function toSummaries(feedId: string, feedUrl: string, eps: RssEpisode[]): EpisodeSummary[] {
  return eps.map((ep) => {
    const identity = episodeIdentityKey(feedUrl, ep.guid, ep.enclosure.url);
    const summary: EpisodeSummary = {
      title: ep.title,
      guid: ep.guid,
      guidSource: identity.guidSource,
      pubDate: ep.pubDate,
      pubDateMs: ep.pubDateMs,
      durationSec: ep.durationSec,
      coverUrl: ep.coverUrl,
      enclosureUrl: ep.enclosure.url,
      dedupKey: episodeDedupKey(feedId, ep.guid, ep.enclosure.url),
      description: ep.description || null,
    };
    if (Array.isArray(ep.chapters) && ep.chapters.length) summary.chapters = ep.chapters;
    return summary;
  });
}

export async function previewChannel(
  urlRaw: string,
  deps: RefreshDeps = {}
): Promise<{ ok: true; channel: PreviewChannel } | { ok: false; reason: string }> {
  const opts = fetchOpts(deps);
  const resolved = await resolveXiaoyuzhouSubscriptionUrl(urlRaw, deps.fetchImpl || fetch, opts);
  if (!resolved.ok) return resolved;
  const url = normalizeFeedUrl(resolved.url);
  if (!url) return { ok: false, reason: "URL 为空" };

  const parsed = await fetchSubscriptionSource(url, deps.fetchImpl || fetch, opts);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  if (parsed.notModified || !parsed.channel) return { ok: false, reason: "源无正文" };

  const feedId = feedIdFromUrl(url);
  const episodes = toSummaries(feedId, url, parsed.channel.episodes);
  const subs = await loadSubscriptions();
  const existing = findByUrl(subs, url);
  const channel: PreviewChannel = {
    url,
    title: parsed.channel.title,
    author: parsed.channel.author,
    description: parsed.channel.description || null,
    coverUrl: parsed.channel.coverUrl,
    subscribed: !!existing,
    subscriptionId: existing ? existing.id : null,
    episodes,
  };
  previewCache.set(cacheKey(url), {
    url,
    title: channel.title,
    author: channel.author,
    coverUrl: channel.coverUrl,
    episodes,
  });
  return { ok: true, channel };
}

export function findPreviewEpisode(
  feedUrl: string,
  opts: { guid?: string; dedupKey?: string; enclosureUrl?: string }
): { channel: PreviewCacheEntry; episode: EpisodeSummary } | null {
  const entry = previewCache.get(cacheKey(feedUrl));
  if (!entry) return null;
  const guid = opts.guid != null ? String(opts.guid).trim() : "";
  const dedupKey = opts.dedupKey != null ? String(opts.dedupKey).trim() : "";
  const enc = opts.enclosureUrl != null ? String(opts.enclosureUrl).trim() : "";
  const episode = entry.episodes.find((ep) => {
    if (dedupKey && ep.dedupKey === dedupKey) return true;
    if (guid && (ep.guid === guid || episodeIdentityKey(entry.url, ep.guid, ep.enclosureUrl).guid === guid)) {
      return true;
    }
    if (enc && ep.enclosureUrl === enc) return true;
    return false;
  });
  if (!episode) return null;
  return { channel: entry, episode };
}

export async function previewEpisodesPublic(channel: PreviewChannel) {
  const progressList = await loadAllProgress();
  const normChannelUrl = normalizeFeedUrl(channel.url) || channel.url;
  return channel.episodes.map((ep) => {
    const identity = episodeIdentityKey(channel.url, ep.guid, ep.enclosureUrl);
    const prog =
      progressList.find(
        (p) =>
          (normalizeFeedUrl(p.feedUrl) || p.feedUrl) === normChannelUrl &&
          p.guid === identity.guid
      ) || null;
    return {
      ...publicEpisode(channel.url, ep, prog),
      enclosureUrl: ep.enclosureUrl,
      subscriptionId: channel.subscriptionId,
      showTitle: channel.title,
      preview: !channel.subscribed,
    };
  });
}

export function __resetPreviewCacheForTests() {
  previewCache.clear();
}
