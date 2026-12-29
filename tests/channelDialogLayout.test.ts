import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  REFRESH_UP_TO_DATE_TOAST,
  historyIndexCopy,
} from "../ui/lib/episodePages.js";

describe("channel dialog narrow layout", () => {
  const css = fs.readFileSync(path.join(process.cwd(), "static/css/app.css"), "utf8");
  const dialogSrc = fs.readFileSync(path.join(process.cwd(), "ui/views/channel-dialog.js"), "utf8");
  const modalSrc = fs.readFileSync(path.join(process.cwd(), "ui/lib/modal.js"), "utf8");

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
    // Collapsed by default — same pattern as ShowNote.
    expect(dialogSrc).toMatch(/<details class="channel-dialog__skip"/);
    expect(dialogSrc).toMatch(/data-channel-skip-value/);
    expect(dialogSrc).toMatch(/skipSummary\(/);
    expect(dialogSrc).not.toMatch(/channel-dialog__skip-title/);
    expect(css).not.toMatch(/border-top:\s*1px dashed/);

    // Label + input stay on one line; the field flexes instead of stretching.
    expect(css).toMatch(/\.skip-edit__row\s*\{[^}]*display:\s*flex/s);
    expect(css).toMatch(/\.skip-edit__row\s*\{[^}]*margin:\s*0/s);
    expect(css).toMatch(/input\.skip-edit__field\s*\{[^}]*flex:\s*1\s+1\s+auto/s);
    expect(css).toMatch(/input\.skip-edit__field\s*\{[^}]*width:\s*auto/s);
    expect(css).not.toMatch(/\.channel-dialog__skip-row\s*\{[^}]*grid-template-columns/s);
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

  it("uses a leading back control with channel hero and no footer close action", () => {
    expect(dialogSrc).toMatch(/actions:\s*\[\s*\]/);
    expect(dialogSrc).toMatch(/closeIcon:\s*"arrowLeft"/);
    expect(dialogSrc).toMatch(/closeLabel:\s*"返回"/);
    expect(dialogSrc).toMatch(/closeLeading:\s*true/);
    expect(dialogSrc).toMatch(/onClose:\s*\(\)\s*=>/);
    expect(dialogSrc).toMatch(/resetChannelState\(\)/);
    expect(dialogSrc).toMatch(/stopRefreshUi/);
    expect(dialogSrc).toMatch(/closeChannelDialog/);
    expect(dialogSrc).toMatch(/setModalTitle\((?:state\.customTitle \|\| )?state\.title/);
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
});
