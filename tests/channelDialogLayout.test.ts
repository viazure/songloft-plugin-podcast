import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  REFRESH_UP_TO_DATE_TOAST,
  historyIndexCopy,
} from "../ui/lib/episodePages.js";

describe("channel dialog narrow layout", () => {
  const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8").replace(/\r\n?/g, "\n");
  const dialogSrc = fs.readFileSync(path.join(process.cwd(), "ui/views/channel-dialog.js"), "utf8").replace(/\r\n?/g, "\n");
  const modalSrc = fs.readFileSync(path.join(process.cwd(), "ui/lib/modal.js"), "utf8").replace(/\r\n?/g, "\n");

  it("keeps desktop action chips non-shrinking and packs three actions on one phone row", () => {
    expect(css).toMatch(/\.channel-dialog__head\s*\{[^}]*flex-direction:\s*column/s);
    expect(css).toMatch(
      /\.channel-dialog__actions\s*>\s*\.chip-btn[^}]*white-space:\s*nowrap/s
    );
    expect(css).toMatch(
      /\.channel-dialog__actions\s*>\s*\.chip-btn[^}]*flex:\s*0\s+0\s+auto/s
    );
    expect(css).toMatch(
      /\.channel-dialog__actions\s*>\s*\.chip-btn[^}]*min-width:\s*auto/s
    );
    expect(css).toMatch(
      /\.channel-dialog__actions\s*>\s*\.chip-btn[^}]*width:\s*max-content/s
    );
    // Phone: one row for refresh / index / add-all; list fills leftover height.
    expect(css).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*?\.channel-dialog__actions\s*\{[^}]*flex-wrap:\s*nowrap/s
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*?\.channel-dialog__actions\s*>\s*\.chip-btn[\s\S]*?flex:\s*1\s+1\s+0/s
    );
    expect(css).not.toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*?\.channel-dialog__actions\s*>\s*#channelAddAll[^}]*flex:\s*1\s+1\s+100%/s
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*?\.channel-dialog\s*\{[^}]*height:\s*100%/s
    );
    expect(dialogSrc).toMatch(/channelRefresh/);
    expect(dialogSrc).not.toMatch(/索引历史/);
    expect(dialogSrc).not.toMatch(/channelIndexHistory/);
    expect(dialogSrc).toMatch(/title="刷新该频道的节目"/);
    expect(dialogSrc).toMatch(/这个频道还没有剧集。点「刷新」重新拉取。/);
    expect(dialogSrc).toMatch(/批量加入/);
    expect(dialogSrc).not.toMatch(/全部加入/);
    expect(dialogSrc).not.toMatch(/channelAddAllConfirm/);
  });

  it("uses one shared skip editor instead of the old stretched two-row form", () => {
    // The old markup had a grid row per field with the unit on its own line.
    expect(dialogSrc).not.toMatch(/channelSkipIntro/);
    expect(dialogSrc).not.toMatch(/channelSkipSave/);
    expect(dialogSrc).not.toMatch(/channel-dialog__skip-row/);
    expect(dialogSrc).toMatch(/channelSkipMount/);
    expect(dialogSrc).toMatch(/renderSkipEditor\(/);
    expect(dialogSrc).toMatch(/bindSkipEditor\(/);
    // No full-width collapsed row any more: the entry is a chip in the action row.
    expect(dialogSrc).not.toMatch(/<details class="channel-dialog__skip"/);
    expect(dialogSrc).not.toMatch(/channel-dialog__skip-summary/);
    expect(dialogSrc).toMatch(/data-channel-skip-value/);
    expect(dialogSrc).toMatch(/skipSummary\(/);
    expect(css).not.toMatch(/border-top:\s*1px dashed/);

    // Label + input stay on one line; the field flexes instead of stretching.
    expect(css).toMatch(/\.skip-edit__row\s*\{[^}]*display:\s*flex/s);
    expect(css).toMatch(/\.skip-edit__row\s*\{[^}]*margin:\s*0/s);
    expect(css).toMatch(/input\.skip-edit__field\s*\{[^}]*flex:\s*1\s+1\s+auto/s);
    expect(css).toMatch(/input\.skip-edit__field\s*\{[^}]*width:\s*auto/s);
    expect(css).not.toMatch(/\.channel-dialog__skip-row\s*\{[^}]*grid-template-columns/s);
  });

  it("puts a compact skip button in the action row and expands the editor below it", () => {
    const actionsAt = dialogSrc.indexOf('<div class="channel-dialog__actions">');
    const refreshAt = dialogSrc.indexOf('id="channelRefresh"');
    const addAt = dialogSrc.indexOf('id="channelAddAll"');
    const skipBtnAt = dialogSrc.indexOf('id="channelSkipToggle"');
    const orderAt = dialogSrc.indexOf('id="channelOrder"');
    const actionsEnd = dialogSrc.indexOf("</div>`", orderAt);
    const panelAt = dialogSrc.indexOf('id="channelSkipPanel"');
    expect(actionsAt).toBeGreaterThan(-1);
    expect(refreshAt).toBeGreaterThan(actionsAt);
    expect(addAt).toBeGreaterThan(refreshAt);
    expect(skipBtnAt).toBeGreaterThan(addAt);
    expect(orderAt).toBeGreaterThan(skipBtnAt);
    // Editor panel comes after the action row, inside the header, so opening it
    // does not reshuffle the buttons.
    expect(panelAt).toBeGreaterThan(actionsEnd);
    expect(dialogSrc).toMatch(/class="chip-btn channel-skip-btn" id="channelSkipToggle"/);
    expect(dialogSrc).toMatch(/aria-controls="channelSkipPanel"/);
    expect(dialogSrc).toMatch(/aria-expanded="false"/);
    expect(dialogSrc).toMatch(/aria-label="跳过片头片尾"/);
    // Panel starts collapsed and is not the description「更多」area.
    expect(dialogSrc).toMatch(/id="channelSkipPanel" hidden/);
    const extraAt = dialogSrc.indexOf('id="channelAboutExtra"');
    const extraEnd = dialogSrc.indexOf("</div></div>`", extraAt);
    expect(dialogSrc.slice(extraAt, extraEnd)).not.toContain("channelSkip");
    expect(dialogSrc).toMatch(/channelSkipMount/);
    expect(dialogSrc).toMatch(/renderSkipEditor\(/);
    expect(dialogSrc).toMatch(/bindSkipEditor\(/);

    // Phone: short visible label, full accessible name kept.
    expect(dialogSrc).toMatch(/channel-skip-btn__short" aria-hidden="true">跳过</);
    expect(css).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*?\.channel-skip-btn__label[\s\S]*?display:\s*none/s
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*?\.channel-skip-btn__short\s*\{\s*display:\s*inline/s
    );
    expect(css).toMatch(/\.channel-dialog__skip\[hidden\]\s*\{\s*display:\s*none/);
  });


  it("gives「批量加入」the same chip shape as refresh / index history", () => {
    expect(dialogSrc).toMatch(
      /<button type="button" class="chip-btn" id="channelAddAll"/
    );
    expect(dialogSrc).not.toMatch(/class="btn btn--tonal btn--sm" id="channelAddAll"/);
  });

  it("reports a failed「批量加入」instead of silently doing nothing", () => {
    // The handler used to be try/finally with no catch, so a thrown request
    // restored the button and showed nothing at all.
    const at = dialogSrc.indexOf(`async function addWholeShow(`);
    expect(at).toBeGreaterThan(-1);
    const end = dialogSrc.indexOf("\n}\n", at);
    const handler = dialogSrc.slice(at, end > at ? end : at + 2200);
    expect(handler).toMatch(/catch\s*\(/);
    expect(handler).toContain("加入「播客」列表失败");
    // Restoring `textContent` wiped the chip's icon span permanently.
    expect(handler).toContain("innerHTML = prevHtml");
    expect(handler).not.toContain("btn.textContent = prev");
  });

  it("puts the channel close control on the right of the cover row", () => {
    expect(dialogSrc).toMatch(/actions:\s*\[\s*\]/);
    expect(dialogSrc).toMatch(/closeIcon:\s*"x"/);
    expect(dialogSrc).toMatch(/closeLabel:\s*"关闭"/);
    expect(dialogSrc).toMatch(/closeInHero:\s*true/);
    expect(dialogSrc).not.toMatch(/closeLeading:\s*true/);
    expect(dialogSrc).toMatch(/onClose:\s*\(\)\s*=>/);
    expect(dialogSrc).toMatch(/resetChannelState\(\)/);
    expect(dialogSrc).toMatch(/stopRefreshUi/);
    expect(dialogSrc).toMatch(/closeChannelDialog/);
    // Top bar no longer repeats the channel name; the hero title names the dialog.
    expect(dialogSrc).not.toMatch(/setModalTitle/);
    expect(dialogSrc).toMatch(/aria-labelledby", "channelHeroTitle/);
    expect(dialogSrc).toMatch(/labelDialogByHeroTitle\(\)/);
    expect(dialogSrc).toMatch(/channel-dialog__hero/);
    expect(dialogSrc).toMatch(/channelHeroTitle/);
    expect(dialogSrc).toMatch(/channelHeroCount/);
    // The fixed bottom「已显示 x / y 集」+「加载更多」bar is gone; the list tail
    // shows「正在加载…」/ retry instead (see channelTailLoading.test.ts).
    expect(dialogSrc).not.toMatch(/已显示 \$\{state\.rendered\} \/ \$\{state\.total\} 集/);
    expect(dialogSrc).not.toMatch(/channelLoadMore/);
    expect(dialogSrc).not.toMatch(/channel-dialog__foot/);
    expect(dialogSrc).toMatch(/channelDescMore/);
    expect(dialogSrc).toMatch(/channelAboutExtra/);
    expect(dialogSrc).toMatch(/上次刷新成功/);
    expect(dialogSrc).toMatch(/hasDesc/);
    expect(dialogSrc).toMatch(/moreBtn\.hidden\s*=\s*!hasDesc/);
    expect(dialogSrc).toMatch(/copyText\(/);
    expect(dialogSrc).toMatch(/class="channel-dialog__more"/);
    expect(dialogSrc).not.toMatch(/btn btn--ghost btn--sm channel-dialog__more/);
    expect(dialogSrc).not.toMatch(/id="channelTitle"/);
    expect(dialogSrc).not.toMatch(/label:\s*"关闭"/);
    expect(modalSrc).toMatch(/opts\.closeLeading/);
    expect(modalSrc).toMatch(/modal__head--nav/);
    expect(modalSrc).toMatch(/modalOnClose/);
    expect(css).toMatch(/\.modal__head--nav/);
    // Default × is top-right; leading back clears margin-left.
    expect(css).toMatch(/\.modal__head #appModalClose[^{]*\{[^}]*margin-left:\s*auto/s);
    expect(css).toMatch(/\.modal__head--nav #appModalClose[^{]*\{[^}]*margin-left:\s*0/s);
    expect(css).toMatch(/\.channel-dialog__hero/);
    expect(css).toMatch(/\.channel-dialog__desc/);
    expect(css).toMatch(/\.channel-dialog__more[^{]*\{[^}]*background:\s*none/s);
    expect(css).toMatch(/\.channel-dialog__url[^{]*\{[^}]*user-select:\s*all/s);
  });

  it("keeps success copy out of the top status strip and does not park a persistent source-scope hint", () => {
    expect(historyIndexCopy({ status: "success", indexedCount: 20, feedAvailableCount: 20 }).text).toBe(
      ""
    );
    expect(historyIndexCopy({ truncated: true, indexedCount: 20 }).text).toBe("");
    expect(historyIndexCopy({ indexedCount: 20 }).text).toBe("");
    expect(dialogSrc).not.toMatch(/HISTORY_INDEX_COMPLETE_TOAST/);
    expect(dialogSrc).toMatch(/REFRESH_UP_TO_DATE_TOAST/);
    expect(dialogSrc).not.toMatch(/SOURCE_SCOPE_HINT/);
    expect(dialogSrc).not.toMatch(/channelSourceHint/);
    expect(dialogSrc).toMatch(/paintTail/);
    expect(dialogSrc).toMatch(
      /id="channelIndexStatus"[\s\S]{0,200}id="channelEpList"/
    );
    const statusAt = dialogSrc.indexOf('id="channelIndexStatus"');
    const listAt = dialogSrc.indexOf('id="channelEpList"');
    expect(statusAt).toBeGreaterThan(-1);
    expect(statusAt).toBeLessThan(listAt);
    expect(dialogSrc).not.toMatch(/源当前露出的已全部收录/);
    expect(dialogSrc).not.toMatch(/仅含源中现有节目/);
    expect(REFRESH_UP_TO_DATE_TOAST).toBe("已是最新");
  });

  it("drops the repeated channel name and divider from the top bar", () => {
    expect(dialogSrc).not.toMatch(/appModalTitle/);
    expect(dialogSrc).toMatch(/closeInHero:\s*true/);
    expect(dialogSrc).toMatch(/closeIcon:\s*"x"/);
    expect(dialogSrc).toMatch(/classList\.add\("modal--channel-nav"\)/);
    // Closing or opening another dialog clears the channel-only head style.
    expect(modalSrc).toMatch(/classList\.remove\("modal--channel-nav"\)/);
    expect(css).toMatch(/\.modal\.modal--channel-nav \.modal__head\s*\{[^}]*border-bottom:\s*0/s);
    expect(css).toMatch(/\.modal\.modal--channel-close \.modal__head\s*\{[^}]*display:\s*none/s);
    expect(modalSrc).toMatch(/closeInHero/);
    expect(modalSrc).toMatch(/channel-dialog__hero/);
  });

  it("enlarges the channel cover and title on desktop and phone", () => {
    expect(css).toMatch(/\.channel-dialog__cover\s*\{[^}]*width:\s*96px;[^}]*height:\s*96px/s);
    expect(css).toMatch(/\.channel-dialog__hero-title\s*\{[^}]*font-weight:\s*700;[^}]*font-size:\s*1\.25rem/s);
    expect(css).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*?\.channel-dialog__cover\s*\{[^}]*width:\s*72px;[^}]*height:\s*72px/s
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*?\.channel-dialog__hero-title\s*\{[^}]*font-size:\s*1\.12rem/s
    );
    // Description stays below the cover row, full width, with 更多 / 收起.
    const heroAt = dialogSrc.indexOf("channel-dialog__hero");
    const aboutAt = dialogSrc.indexOf("channel-dialog__about");
    const actionsAt = dialogSrc.indexOf("channel-dialog__actions");
    expect(heroAt).toBeGreaterThan(-1);
    expect(aboutAt).toBeGreaterThan(heroAt);
    expect(actionsAt).toBeGreaterThan(aboutAt);
    expect(dialogSrc).toMatch(/channelDescMore/);
  });

  it("renders channel dialog rows as 日期 · 时长 without the repeated show name", () => {
    const rowsSrc = fs.readFileSync(path.join(process.cwd(), "ui/lib/rows.js"), "utf8").replace(/\r\n?/g, "\n");
    expect(dialogSrc).toMatch(/dateDurationMeta:\s*true/);
    expect(rowsSrc).toMatch(/opts\.dateDurationMeta === true/);
    expect(rowsSrc).toMatch(/const showName = dateDuration\s*\?\s*""/);
    // Date in channel rows is not hidden on narrow screens.
    const helperAt = rowsSrc.indexOf("function channelDateDurationHtml");
    const helperEnd = rowsSrc.indexOf("\n}\n", helperAt);
    const helper = rowsSrc.slice(helperAt, helperEnd);
    expect(helper).toContain("ep-date");
    expect(helper).not.toContain("hide-sm");
    expect(helper.indexOf("ep-date")).toBeLessThan(helper.indexOf("data-prog-slot"));
    expect(helper).toContain("·");
    // Other lists keep the shared row default.
    for (const f of ["ui/views/recent.js", "ui/views/favorites.js", "ui/views/history.js", "ui/views/channel-preview.js"]) {
      const src = fs.readFileSync(path.join(process.cwd(), f), "utf8").replace(/\r\n?/g, "\n");
      expect(src).not.toMatch(/dateDurationMeta/);
    }
  });
  it("puts unsubscribe and channel star on the right of the cover row, without an extra row", () => {
    // The separate row between the blurb and the action row is gone.
    expect(dialogSrc).not.toMatch(/channel-dialog__manage"/);
    expect(css).not.toMatch(/\.channel-dialog__manage\s*\{/);
    const heroAt = dialogSrc.indexOf('class="channel-dialog__hero"');
    const groupAt = dialogSrc.indexOf('class="channel-dialog__hero-actions"');
    const aboutAt = dialogSrc.indexOf('class="channel-dialog__about"');
    const actionsAt = dialogSrc.indexOf('class="channel-dialog__actions"');
    const unsubAt = dialogSrc.indexOf('id="channelUnsubscribe"');
    const starAt = dialogSrc.indexOf('id="channelStar"');
    expect(heroAt).toBeGreaterThan(-1);
    expect(groupAt).toBeGreaterThan(heroAt);
    // Cover, then title block, then the buttons, all before the blurb.
    expect(dialogSrc.indexOf('id="channelHeroTitle"')).toBeLessThan(groupAt);
    expect(aboutAt).toBeGreaterThan(groupAt);
    expect(actionsAt).toBeGreaterThan(aboutAt);
    // Left: 取消订阅. Right: 星标.
    expect(unsubAt).toBeGreaterThan(groupAt);
    expect(starAt).toBeGreaterThan(unsubAt);
    expect(starAt).toBeLessThan(aboutAt);
    // Not folded into the refresh / batch / skip / order row.
    const actionsBlock = dialogSrc.slice(actionsAt, dialogSrc.indexOf('id="channelSkipPanel"', actionsAt));
    expect(actionsBlock).not.toMatch(/channelUnsubscribe|channelStar/);
    const order = ["channelRefresh", "channelAddAll", "channelSkipToggle", "channelOrder"].map((id) =>
      actionsBlock.indexOf('id="' + id + '"')
    );
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Desktop: small text buttons that do not stretch.
    expect(css).toMatch(/\.channel-dialog__hero-actions > \.channel-dialog__manage-btn\s*\{[^}]*flex:\s*0 0 auto/s);
    expect(css).toMatch(/\.channel-dialog__hero-actions > \.channel-dialog__manage-btn\s*\{[^}]*height:\s*32px/s);
    expect(css).toMatch(/\.channel-dialog__unsub-icon\s*\{\s*display:\s*none/);
    // Phone: icon-only 36px buttons, minus-circle for unsubscribe, labels hidden.
    const phone = css.slice(css.indexOf(".channel-dialog__hero-actions {"));
    expect(phone).toMatch(
      /@media\s*\(max-width:\s*480px\)\s*\{[\s\S]*?\.channel-dialog__hero-actions > \.channel-dialog__manage-btn\s*\{[^}]*width:\s*36px;[^}]*height:\s*36px/s
    );
    expect(phone).toMatch(/\.channel-dialog__hero-actions \.channel-dialog__btn-label\s*\{\s*display:\s*none/);
    expect(phone).toMatch(/\.channel-dialog__unsub-icon\s*\{\s*display:\s*inline-flex/);
    expect(dialogSrc).toMatch(/class="channel-dialog__unsub-icon" data-icon="circleMinus"/);
    const iconsSrc = fs.readFileSync(path.join(process.cwd(), "ui/lib/icons.js"), "utf8");
    expect(iconsSrc).toMatch(/circleMinus:/);
    // Long titles wrap or clamp inside the text column, left of the buttons.
    expect(css).toMatch(/\.channel-dialog__hero-text\s*\{[^}]*min-width:\s*0;[^}]*flex:\s*1/s);
    expect(css).toMatch(/\.channel-dialog__hero-title\s*\{[^}]*-webkit-line-clamp:\s*2/s);
    expect(dialogSrc).toMatch(/<span class="channel-dialog__btn-label">取消订阅<\/span>/);
    // Subscribed dialog never offers「订阅」.
    expect(dialogSrc).not.toMatch(/>订阅<\/button>/);
  });

  it("switches the star label and pressed state with the channel star", () => {
    expect(dialogSrc).toMatch(/state\.starred \? "取消星标" : "星标"/);
    expect(dialogSrc).toMatch(/label\.textContent = starred \? "取消星标" : "星标"/);
    expect(dialogSrc).toMatch(/btn\.setAttribute\("aria-pressed", starred \? "true" : "false"\)/);
    // Channel-level wording follows the subscription list, not episode「收藏」.
    const manageAt = dialogSrc.indexOf('class="channel-dialog__hero-actions"');
    const manageBlock = dialogSrc.slice(manageAt, dialogSrc.indexOf('class="channel-dialog__about"', manageAt));
    expect(manageBlock).not.toMatch(/收藏/);
    expect(manageBlock).toMatch(/星标/);
    // Same star source and endpoint as the subscription list.
    expect(dialogSrc).toMatch(/typeof sub\.starredAt === "number" && sub\.starredAt > 0/);
    expect(dialogSrc).toMatch(/api\.starSubscription\(subId, next\)/);
    expect(dialogSrc).toMatch(/state\.starred \? "已星标" : "已取消星标"/);
    expect(css).toMatch(/\.channel-dialog__star-btn\[aria-pressed="true"\]/);
    // Accessible names stay on the buttons when phones hide the visible text.
    expect(dialogSrc).toMatch(/id="channelUnsubscribe" aria-label="取消订阅"/);
    expect(dialogSrc).toMatch(/btn\.setAttribute\("aria-label", name\)/);
    expect(dialogSrc).toMatch(/const name = starred \? "取消星标" : "星标"/);
  });

  it("does not add a channel star or unsubscribe to the unsubscribed preview", () => {
    const previewSrc = fs.readFileSync(path.join(process.cwd(), "ui/views/channel-preview.js"), "utf8");
    expect(previewSrc).not.toMatch(/channel-dialog__manage|channel-dialog__hero-actions/);
    expect(previewSrc).not.toMatch(/channelStar|channelUnsubscribe/);
    expect(previewSrc).not.toMatch(/取消星标/);
  });

  it("confirms unsubscribe with the same copy as the subscription list", () => {
    const subsSrc = fs.readFileSync(path.join(process.cwd(), "ui/views/subs.js"), "utf8");
    const copy = [
      'title: "取消订阅"',
      'message: "取消后该频道将从订阅列表移除。「播客」列表与进度不会自动清除。"',
      'okText: "取消订阅"',
    ];
    for (const line of copy) {
      expect(subsSrc).toContain(line);
      expect(dialogSrc).toContain(line);
    }
    expect(dialogSrc).toMatch(/await uiConfirm\(\{[\s\S]*?danger: true/);
    expect(dialogSrc).toMatch(/api\.deleteSubscription\(subId\)/);
    expect(dialogSrc).toMatch(/notify\("已取消订阅", "ok"\)/);
    // Cancelling the confirm brings the channel dialog back.
    expect(dialogSrc).toMatch(/if \(!ok\) \{\s*await openChannelDialog\(subId\);/);
  });

  it("names the dialog by the hero title once", () => {
    const calls = dialogSrc.match(/^\s*labelDialogByHeroTitle\(\);$/gm) || [];
    expect(calls.length).toBe(1);
  });

  it("imports reloadSubs so alias, auto-refresh, star and unsubscribe do not hit an undefined name", () => {
    const importMatch = dialogSrc.match(/import\s*\{([^}]*)\}\s*from\s*"\.\.\/lib\/actions\.js";/);
    expect(importMatch).not.toBeNull();
    const imported = (importMatch as RegExpMatchArray)[1].split(",").map((s) => s.trim());
    expect(imported).toContain("reloadSubs");
    // No local stand-in with the same name.
    expect(dialogSrc).not.toMatch(/function\s+reloadSubs\b/);
    expect(dialogSrc).not.toMatch(/(?:const|let|var)\s+reloadSubs\b/);
    // Every call site relies on that import.
    const calls = dialogSrc.match(/\breloadSubs\(\)/g) || [];
    expect(calls.length).toBeGreaterThanOrEqual(4);
    for (const marker of ["channelAliasSave", "channelToggleAutoRefresh", "channelStar", "channelUnsubscribe"]) {
      expect(dialogSrc).toContain(marker);
    }
  });

});
