import { afterEach, describe, expect, it, vi } from "vitest";
import { createMailLoader } from "./mailLoader";
import type { MessageDetail, MessageSummary } from "./types";

const row: MessageSummary = {
  account: "first@example.com", channel: "lark", folder: "INBOX", uid: "1", index: 0,
  date: "2026-12-14", sender: "test@example.org", subject: "Example", read: true,
};
const detail: MessageDetail = { ...row, to: "", cc: "", body: "hello", html: "", codes: [] };
const setup = () => {
  const read = vi.fn(async (_m: MessageSummary) => detail);
  const list = vi.fn(async () => [row]);
  return { read, list, loader: createMailLoader({ read, list }) };
};

describe("邮件阅读缓存", () => {
  afterEach(() => vi.useRealTimers());

  it("同一封只读取一次，再打开时同步命中，三分钟后重新加载", async () => {
    vi.useFakeTimers();
    const { loader, read } = setup();
    const pending = loader.read(row);
    expect(loader.read({ ...row, index: 5 })).toBe(pending);
    expect(await pending).toBe(detail);
    expect(loader.read(row)).toBe(detail);
    expect(read).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(180_000);
    await loader.read(row);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("相同 UID 的不同账号、通道、文件夹不能复用，缺少 UID 时不缓存", async () => {
    const { loader, read } = setup();
    for (const extra of [{}, { account: "second" }, { folder: "SENT" }, { channel: "imap" }, { uid: null }, { uid: null }]) {
      await loader.read({ ...row, ...extra });
    }
    expect(read).toHaveBeenCalledTimes(6);
  });

  it("读取失败可重试，过大的邮件不会驻留", async () => {
    const { loader, read } = setup();
    read.mockRejectedValueOnce(new Error("offline"));
    await expect(loader.read(row)).rejects.toThrow("offline");
    read.mockResolvedValueOnce({ ...detail, html: "x".repeat(530_000) });
    await loader.read(row);
    expect(await loader.read(row)).toBe(detail);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("只保留最近使用的 24 封", async () => {
    const { loader, read } = setup();
    for (let i = 1; i <= 24; i++) await loader.read({ ...row, uid: String(i) });
    expect(loader.read(row)).toBe(detail);
    await loader.read({ ...row, uid: "25" });
    expect(loader.read(row)).toBe(detail);
    await loader.read({ ...row, uid: "2" });
    expect(read).toHaveBeenCalledTimes(26);
  });

  it("账号移除时连进行中的读取也失效，不会覆盖新请求", async () => {
    const { loader, read } = setup();
    const before = loader.read(row);
    loader.clear();
    const next = { ...detail, body: "new" };
    read.mockResolvedValueOnce(next);
    const after = loader.read(row);
    await before;
    await after;
    expect(loader.read(row)).toBe(next);
  });

  it("启动检查、预取和切换共享请求，不复用已完成的列表或不同的转发地址", async () => {
    const { loader, list } = setup();
    const initial = loader.list();
    expect(loader.list(undefined, 20)).toBe(initial);
    const account = loader.list(row.account, 50);
    expect(loader.list(row.account, 50)).toBe(account);
    expect(loader.list(row.account, 50, "alias")).not.toBe(account);
    await initial;
    await loader.list();
    expect(list).toHaveBeenCalledTimes(4);
  });
});
