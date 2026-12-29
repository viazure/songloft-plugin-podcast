/** Unsubscribed channel preview, styled like the subscribed channel dialog. */

import { escapeHtml } from "../lib/dom.js";
import { absoluteCoverUrl, colorFromString } from "../lib/format.js";
import { hydrateIconSlots } from "../lib/icons.js";
import { api } from "../lib/api.js";
import { openModal, closeModal } from "../lib/modal.js";
import { notify, reloadSubs } from "../lib/actions.js";
import { episodeRowHtml, moreMenuHtml, completionMenuItem } from "../lib/rows.js";
import {
  buildQueueIndex,
  queueButtonAttrs,
  queueButtonState,
} from "../lib/queueMembership.js";
import * as Playback from "../lib/playback.js";
import { getData } from "../lib/store.js";
import { bindRowInteractions } from "./row-events.js";
import { openChannelDialog } from "./channel-dialog.js";
import { renderSubs } from "./subs.js";

function coverHtml(title, coverUrl) {
  const abs = absoluteCoverUrl(coverUrl);
  if (abs) {
    return '<img class="channel-dialog__cover" src="' + escapeHtml(abs) + '" alt="" loading="lazy" referrerpolicy="no-referrer" />';
  }
  return (
    '<div class="channel-dialog__cover cover-ph" style="background:' +
    colorFromString(title || "") +
    '"></div>'
  );
}

function rowsHtml(episodes) {
  const qOpts = {
    currentSongId: Playback.currentSongId(),
    queueSongs: getData().queueSongs,
  };
  const queueIndex = buildQueueIndex(qOpts.queueSongs);
  return episodes
    .map((ep, idx) => {
      const queueState = queueButtonState(ep, queueIndex, qOpts);
      return episodeRowHtml(ep, idx, {
        showDate: true,
        actions: [
          {
            act: "queue",
            iconName: queueState.iconName,
            title: queueState.label,
            cls: queueState.inQueue ? "is-in-queue" : "",
            attrs: queueButtonAttrs(ep, queueIndex, qOpts),
          },
          {
            act: "fav",
            iconName: "star",
            title: ep.favorited ? "取消收藏" : "收藏",
            cls: "icon-btn--star",
            attrs: 'aria-pressed="' + (ep.favorited ? "true" : "false") + '"',
          },
        ],
        moreHtml: moreMenuHtml(
          [
            { key: "cast", label: "投放到音箱", iconName: "speaker", attrs: 'data-idx="' + idx + '"' },
            completionMenuItem(ep, idx),
          ],
          "pv-" + idx
        ),
      });
    })
    .join("");
}

export async function openChannelPreview(feedUrl, seed = {}) {
  const url = String(feedUrl || "").trim();
  if (!url) return;

  const body = document.createElement("div");
  body.className = "channel-dialog channel-dialog--preview";
  body.innerHTML =
    '<div class="channel-dialog__head">' +
    '<div class="channel-dialog__hero">' +
    '<div class="channel-dialog__cover-wrap" id="previewHeroCover"></div>' +
    '<div class="channel-dialog__hero-text">' +
    '<div class="channel-dialog__hero-title" id="previewHeroTitle"></div>' +
    '<div class="channel-dialog__hero-author muted" id="previewHeroAuthor" hidden></div>' +
    '<div class="channel-dialog__hero-count muted" id="previewHeroCount">加载中…</div>' +
    "</div></div>" +
    '<div class="channel-dialog__about">' +
    '<div class="channel-dialog__desc" id="previewDesc" hidden></div>' +
    "</div>" +
    '<div class="channel-dialog__actions">' +
    '<button type="button" class="btn btn--primary btn--sm" id="previewSubscribe">订阅</button>' +
    "</div></div>" +
    '<div class="ep-list channel-dialog__list" id="channelEpList"><div class="empty">加载中…</div></div>';

  const paintHead = (data) => {
    const title = data.title || seed.title || "未命名节目";
    body.querySelector("#previewHeroCover").innerHTML = coverHtml(title, data.coverUrl || seed.coverUrl);
    body.querySelector("#previewHeroTitle").textContent = title;
    const author = body.querySelector("#previewHeroAuthor");
    const authorText = data.author || seed.author || "";
    author.textContent = authorText;
    author.hidden = !authorText;
    const count = body.querySelector("#previewHeroCount");
    const total = data.total != null ? data.total : Array.isArray(data.episodes) ? data.episodes.length : 0;
    count.textContent = data.loading ? "加载中…" : "共 " + total + " 集";
    const desc = body.querySelector("#previewDesc");
    const text = typeof data.description === "string" ? data.description.trim() : "";
    desc.textContent = text;
    desc.hidden = !text;
    const btn = body.querySelector("#previewSubscribe");
    if (data.subscribed) {
      btn.textContent = "已订阅";
      btn.disabled = true;
    } else {
      btn.textContent = "订阅";
      btn.disabled = false;
    }
  };

  paintHead({ ...seed, loading: true });
  hydrateIconSlots(body);
  openModal({
    title: "",
    body,
    size: "wide",
    actions: [],
    closeIcon: "arrowLeft",
    closeLabel: "返回",
    closeLeading: true,
  });

  let data;
  try {
    data = await api.previewChannel(url);
  } catch (e) {
    body.querySelector("#channelEpList").innerHTML =
      '<div class="empty">预览失败：' + escapeHtml(String((e && e.message) || e)) + "</div>";
    return;
  }
  if (!data || !data.ok) {
    body.querySelector("#channelEpList").innerHTML =
      '<div class="empty">' + escapeHtml((data && data.error) || "预览失败") + "</div>";
    paintHead({ ...seed, loading: false, total: 0 });
    return;
  }

  if (data.subscribed && data.subscriptionId) {
    closeModal();
    await openChannelDialog(data.subscriptionId);
    return;
  }

  const episodes = (data.episodes || []).map((ep) => ({
    ...ep,
    feedUrl: ep.feedUrl || data.url,
    showTitle: ep.showTitle || data.title,
    subscriptionId: ep.subscriptionId || undefined,
  }));
  paintHead({ ...data, total: data.total != null ? data.total : episodes.length });
  const list = body.querySelector("#channelEpList");
  if (!episodes.length) {
    list.innerHTML = '<div class="empty">这个频道暂时没有可显示的剧集</div>';
  } else {
    list.innerHTML = rowsHtml(episodes);
    bindRowInteractions(list, episodes);
  }

  const btn = body.querySelector("#previewSubscribe");
  btn.addEventListener("click", async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = "订阅中…";
    try {
      const r = await api.addSubscription(data.url || url);
      if (!r || !r.ok) {
        notify((r && r.error) || "订阅失败", "err");
        btn.disabled = false;
        btn.textContent = "订阅";
        return;
      }
      notify("已订阅「" + (data.title || seed.title || "节目") + "」", "ok");
      await reloadSubs();
      renderSubs();
      const id = r.subscription && r.subscription.id;
      closeModal();
      if (id) await openChannelDialog(id);
    } catch (e) {
      notify(String((e && e.message) || e), "err");
      btn.disabled = false;
      btn.textContent = "订阅";
    }
  });
}
