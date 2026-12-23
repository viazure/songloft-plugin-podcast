import { describe, expect, it } from "vitest";
import { addedSubscriptionNotice } from "../ui/views/subs.js";

describe("RSS add success notice", () => {
  it("shows the added channel name", () => {
    expect(
      addedSubscriptionNotice({ ok: true, subscription: { title: "忽左忽右" } })
    ).toBe("已添加「忽左忽右」并拉取索引");
  });

  it("shows the channel name when the subscription already exists", () => {
    expect(
      addedSubscriptionNotice({
        ok: true,
        already: true,
        subscription: { title: "  忽左忽右  " },
      })
    ).toBe("「忽左忽右」已存在，已刷新索引");
  });

  it("keeps the old wording when the channel name is missing", () => {
    expect(addedSubscriptionNotice({ ok: true })).toBe("已添加并拉取索引");
    expect(addedSubscriptionNotice({ ok: true, already: true, subscription: { title: "  " } })).toBe(
      "已存在，已刷新索引"
    );
  });
});
