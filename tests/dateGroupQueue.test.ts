import { describe, expect, it } from "vitest";
import {
  checkedBatchIndices,
  dateGroupBatchBodyHtml,
  episodesFromDateGroup,
  formatBatchQueueToast,
  pickEpisodesByIndices,
  summarizeBatchQueueResults,
} from "../ui/lib/dateGroupQueue.js";

function ep(feedUrl: string, guid: string, title: string, showTitle = "") {
  return { feedUrl, guid, title, showTitle };
}

describe("episodesFromDateGroup", () => {
  it("resolves rows by feed+guid against items", () => {
    const items = [
      ep("https://a.example/x.xml", "g1", "One", "Show A"),
      ep("https://a.example/x.xml", "g2", "Two", "Show A"),
    ];
    const group = {
      querySelectorAll(sel: string) {
        if (sel !== "[data-row]") return [];
        return [
          {
            getAttribute(name: string) {
              if (name === "data-feed") return items[1].feedUrl;
              if (name === "data-guid") return items[1].guid;
              if (name === "data-idx") return "1";
              return null;
            },
          },
          {
            getAttribute(name: string) {
              if (name === "data-feed") return items[0].feedUrl;
              if (name === "data-guid") return items[0].guid;
              if (name === "data-idx") return "0";
              return null;
            },
          },
        ];
      },
    };
    expect(episodesFromDateGroup(group, items).map((e) => e.title)).toEqual(["Two", "One"]);
  });

  it("dedupes repeated rows", () => {
    const items = [ep("https://a.example/x.xml", "g1", "One")];
    const row = {
      getAttribute(name: string) {
        if (name === "data-feed") return items[0].feedUrl;
        if (name === "data-guid") return items[0].guid;
        if (name === "data-idx") return "0";
        return null;
      },
    };
    const group = {
      querySelectorAll() {
        return [row, row];
      },
    };
    expect(episodesFromDateGroup(group, items)).toHaveLength(1);
  });
});

describe("dateGroupBatchBodyHtml", () => {
  it("renders checkboxes default-checked and marks in-queue rows", () => {
    const html = dateGroupBatchBodyHtml(
      [ep("https://a.example/x.xml", "g1", "Hello <World>", "Chan")],
      { isInQueue: () => true }
    );
    expect(html).toContain("data-batch-idx=\"0\"");
    expect(html).toContain("checked");
    expect(html).toContain("Hello &lt;World&gt;");
    expect(html).toContain("已在「播客」列表");
    expect(html).toContain('data-batch-select="all"');
  });

  it("shows empty copy when no episodes", () => {
    expect(dateGroupBatchBodyHtml([])).toContain("还没有可加入的节目");
  });
});

describe("checkedBatchIndices + pickEpisodesByIndices", () => {
  it("reads checked indices and picks episodes", () => {
    const root = {
      querySelectorAll(sel: string) {
        if (sel !== ".date-batch__check:checked") return [];
        return [
          { getAttribute: () => "0" },
          { getAttribute: () => "2" },
          { getAttribute: () => "nope" },
        ];
      },
    };
    expect(checkedBatchIndices(root)).toEqual([0, 2]);
    const items = [
      ep("https://a.example/x.xml", "a", "A"),
      ep("https://a.example/x.xml", "b", "B"),
      ep("https://a.example/x.xml", "c", "C"),
    ];
    expect(pickEpisodesByIndices(items, [0, 2]).map((e) => e.title)).toEqual(["A", "C"]);
  });
});

describe("summarizeBatchQueueResults + toast", () => {
  it("counts added / already / failed", () => {
    const summary = summarizeBatchQueueResults([
      { ok: true, added: true },
      { ok: true, already: true },
      { ok: false },
      { ok: false, pending: true },
    ]);
    expect(summary).toEqual({ added: 1, already: 1, failed: 1, pending: 1, total: 4 });
    const toast = formatBatchQueueToast(summary);
    expect(toast.kind).toBe("ok");
    expect(toast.message).toContain("已追加 1 集");
    expect(toast.message).toContain("1 集已在列表里");
    expect(toast.message).toContain("1 集失败");
  });

  it("warns when nothing selected", () => {
    expect(formatBatchQueueToast(summarizeBatchQueueResults([]))).toEqual({
      message: "没有选中节目",
      kind: "warn",
    });
  });
});
