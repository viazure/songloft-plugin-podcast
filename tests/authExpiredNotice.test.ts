import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  api,
  AUTH_EXPIRED_MESSAGE,
  isAuthFailure,
  isFailedResult,
  mutationFailureMessage,
} from "../ui/lib/api.js";

function bridge(impl: Record<string, unknown>) {
  (globalThis as any).window = { SongloftPlugin: impl };
}

afterEach(() => {
  delete (globalThis as any).window;
});

describe("login expired detection", () => {
  it("recognises the host bridge error text for an expired or missing token", () => {
    expect(isAuthFailure(new Error("无效的 token"))).toBe(true);
    expect(isAuthFailure(new Error("缺少认证信息"))).toBe(true);
    expect(isAuthFailure(new Error("Unauthorized"))).toBe(true);
    expect(isAuthFailure("HTTP 401")).toBe(true);
  });

  it("recognises failure objects that carry a 401 status", () => {
    expect(isAuthFailure({ ok: false, status: 401 })).toBe(true);
    expect(isAuthFailure({ ok: false, error: "无效的 token" })).toBe(true);
    expect(isAuthFailure({ response: { status: 401 } })).toBe(true);
  });

  it("does not treat ordinary failures or source 403 as a login problem", () => {
    expect(isAuthFailure(new Error("network down"))).toBe(false);
    expect(isAuthFailure({ ok: false, error: "订阅不存在" })).toBe(false);
    expect(isAuthFailure({ ok: false, reason: "HTTP 403：源站拒绝访问（可能被 CDN/IP 限制）" })).toBe(false);
    expect(isAuthFailure({ ok: true, error: "无效的 token" })).toBe(false);
    expect(isAuthFailure(null)).toBe(false);
  });
});

describe("api bridge auth normalisation", () => {
  it("turns a thrown host 401 into the login hint, and String(e) has no Error prefix", async () => {
    bridge({ apiDelete: vi.fn(async () => { throw new Error("无效的 token"); }) });
    const err = await api.deleteSubscription("s1").catch((e: unknown) => e);
    expect(String(err)).toBe(AUTH_EXPIRED_MESSAGE);
    expect((err as any).authExpired).toBe(true);
  });

  it("turns a resolved 401 failure object into the same thrown hint", async () => {
    bridge({ apiPost: vi.fn(async () => ({ ok: false, status: 401, error: "Unauthorized" })) });
    await expect(api.starSubscription("s1", true)).rejects.toThrow(AUTH_EXPIRED_MESSAGE);
  });

  it("leaves successful deletes and ordinary plugin failures unchanged", async () => {
    const ok = { ok: true, tip: "" };
    bridge({ apiDelete: vi.fn(async () => ok) });
    expect(await api.deleteSubscription("s1")).toBe(ok);

    const missing = { ok: false, error: "订阅不存在" };
    bridge({ apiDelete: vi.fn(async () => missing) });
    expect(await api.deleteSubscription("s1")).toBe(missing);
    expect(isFailedResult(missing)).toBe(true);
    expect(isFailedResult(ok)).toBe(false);
    expect(isFailedResult(null)).toBe(false);
  });

  it("keeps non-auth thrown errors as they are", async () => {
    bridge({ apiDelete: vi.fn(async () => { throw new Error("boom"); }) });
    await expect(api.deleteSubscription("s1")).rejects.toThrow("boom");
  });
});

describe("failure messages", () => {
  it("uses the login hint for auth failures and says the action failed otherwise", () => {
    const auth = new Error(AUTH_EXPIRED_MESSAGE) as any;
    auth.authExpired = true;
    expect(mutationFailureMessage(auth, "取消订阅失败")).toBe(AUTH_EXPIRED_MESSAGE);
    expect(mutationFailureMessage(new Error("无效的 token"), "取消订阅失败")).toBe(AUTH_EXPIRED_MESSAGE);
    expect(mutationFailureMessage(new Error("boom"), "取消订阅失败")).toBe("取消订阅失败：boom");
    expect(mutationFailureMessage("", "取消订阅失败")).toBe("取消订阅失败，没有成功");
  });
});

describe("unsubscribe and star entry points", () => {
  const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), "utf8");

  it("channel dialog checks the delete result, reports failure, and reopens the channel", () => {
    const src = read("ui/views/channel-dialog.js");
    const start = src.indexOf('body.querySelector("#channelUnsubscribe")');
    const block = src.slice(start, src.indexOf("stopQueueUi", start));
    expect(block).toContain("const r = await api.deleteSubscription(subId)");
    expect(block).toContain("isFailedResult(r)");
    const failIdx = block.indexOf("isFailedResult(r)");
    const okIdx = block.indexOf('notify("已取消订阅", "ok")');
    expect(failIdx).toBeGreaterThan(-1);
    expect(failIdx).toBeLessThan(okIdx);
    const catchBlock = block.slice(block.lastIndexOf("catch (e)"));
    expect(catchBlock).toContain("mutationFailureMessage(e, \"取消订阅失败\")");
    expect(catchBlock).toContain("await openChannelDialog(subId)");
    expect(catchBlock).not.toContain("已取消订阅");
  });

  it("subscription list unsubscribe catches request failures instead of staying silent", () => {
    const src = read("ui/views/subs.js");
    const start = src.indexOf('} else if (act === "delete") {');
    const block = src.slice(start, src.indexOf("bindSubDrag(box, list)", start));
    expect(block).toContain("try {");
    expect(block).toContain("isFailedResult(r)");
    expect(block).toContain("catch (e)");
    expect(block).toContain("mutationFailureMessage(e, \"取消订阅失败\")");
    expect(block.indexOf("isFailedResult(r)")).toBeLessThan(block.indexOf('notify("已取消订阅", "ok")'));
  });

  it("channel dialog star reports auth failures with the login hint", () => {
    const src = read("ui/views/channel-dialog.js");
    const start = src.indexOf('body.querySelector("#channelStar")');
    const block = src.slice(start, src.indexOf('body.querySelector("#channelUnsubscribe")', start));
    expect(block).toContain("mutationFailureMessage(e, \"星标保存失败\")");
  });

  it("unhandled auth rejections from other writes still show the login hint", () => {
    const src = read("ui/main.js");
    expect(src).toContain('window.addEventListener("unhandledrejection"');
    expect(src).toContain("isAuthFailure(ev && ev.reason)");
    expect(src).toContain('toast(AUTH_EXPIRED_MESSAGE, "err")');
  });
});
