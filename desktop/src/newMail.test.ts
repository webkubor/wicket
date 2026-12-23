// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

localStorage.setItem("wicket.lang", "zh");
const { buildNotices, createWatcher, freshMail, notifySettings, senderName, toggleMuted } = await import("./newMail");
import type { MessageSummary } from "./types";
import type { Notice } from "./newMail";

const mail = (uid: string, extra: Partial<MessageSummary> = {}): MessageSummary => ({
  account: "me@corp.example", channel: "imap", index: 0, uid, date: "2026-12-09T10:00:00+08:00",
  sender: "张三 <zs@corp.example>", subject: `主题 ${uid}`, read: false, folder: "INBOX", ...extra,
});

function setup(rounds: MessageSummary[][], focused = false) {
  let i = 0;
  const notify = vi.fn(async (_n: Notice) => {});
  const onFresh = vi.fn();
  const codes = vi.fn(async () => [{ account: "me@corp.example", uid: "c1", date: "", sender: "", subject: "", codes: ["482913"] }]);
  const w = createWatcher({ list: async () => rounds[Math.min(i++, rounds.length - 1)], codes, notify, focused: () => focused, onFresh });
  return { w, notify, onFresh, codes };
}

beforeEach(() => {
  notifySettings.enabled = true;
  notifySettings.muted.splice(0);
});

describe("新邮件提醒", () => {
  it("第一次只记基线，不提醒旧信", async () => {
    const { w, notify } = setup([[mail("1"), mail("2")]]);
    await w.tick();
    expect(notify).not.toHaveBeenCalled();
  });

  it("后来出现的未读信才提醒，已读的不提醒", async () => {
    const { w, notify, onFresh } = setup([[mail("1")], [mail("1"), mail("2"), mail("3", { read: true })]]);
    await w.tick();
    await w.tick();
    expect(onFresh).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]?.[0]).toMatchObject({ title: "张三", body: "主题 2" });
  });

  it("同一封不会提醒两次", async () => {
    const { w, notify } = setup([[], [mail("2")], [mail("2")]]);
    await w.tick();
    await w.tick();
    await w.tick();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("验证码写进通知标题", async () => {
    const { w, notify } = setup([[], [mail("c1", { subject: "Your code" })]]);
    await w.tick();
    await w.tick();
    expect(notify.mock.calls[0]?.[0].title).toBe("验证码 482913");
  });

  it("App 在前台时只刷新，不弹系统通知", async () => {
    const { w, notify, onFresh } = setup([[], [mail("2")]], true);
    await w.tick();
    await w.tick();
    expect(onFresh).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it("关掉开关、静音的邮箱不提醒", async () => {
    toggleMuted("me@corp.example");
    const a = setup([[], [mail("2")]]);
    await a.w.tick();
    await a.w.tick();
    expect(a.notify).not.toHaveBeenCalled();
    toggleMuted("me@corp.example");
    notifySettings.enabled = false;
    const b = setup([[], [mail("3")]]);
    await b.w.tick();
    await b.w.tick();
    expect(b.notify).not.toHaveBeenCalled();
  });

  it("自己刷出来看过的信不再提醒", async () => {
    const { w, notify } = setup([[], [mail("2")]]);
    await w.tick();
    w.markSeen([mail("2")]);
    await w.tick();
    expect(notify).not.toHaveBeenCalled();
  });

  it("一次来很多封合成一条", () => {
    const fresh = ["1", "2", "3", "4", "5"].map((u, n) => mail(u, { sender: `人${n} <p${n}@x.com>` }));
    const out = buildNotices(fresh);
    expect(out).toHaveLength(1);
    expect(out[0].title).toBe("收到 5 封新邮件");
    expect(out[0].body).toBe("来自 人0、人1、人2 等");
  });

  it("查信失败不抛出、不提醒", async () => {
    const notify = vi.fn(async () => {});
    const w = createWatcher({ list: async () => { throw new Error("断网"); }, codes: async () => [], notify, focused: () => false, onFresh: () => {} });
    await expect(w.tick()).resolves.toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
  });

  it("每轮都报收信失败的账号，恢复后报空", async () => {
    const bad = { account: "lark@corp.example", error: "飞书 / Lark 邮箱登录过期，请重新授权", reason: "login" as const };
    const rounds = [[mail("1"), bad], [mail("1")]];
    let i = 0;
    const onErrors = vi.fn();
    const w = createWatcher({ list: async () => rounds[i++], codes: async () => [], notify: async () => {},
      focused: () => false, onFresh: () => {}, onErrors });
    await w.tick();
    expect(onErrors).toHaveBeenLastCalledWith([bad]);
    await w.tick();
    expect(onErrors).toHaveBeenLastCalledWith([]);
  });

  it("登录过期在后台只提醒一次，恢复后再坏再提醒，前台不提醒", async () => {
    const bad = { account: "lark@corp.example", error: "飞书 / Lark 邮箱登录过期，请重新授权", reason: "login" as const };
    const other = { account: "imap@corp.example", error: "连接超时" };
    const rounds = [[mail("1"), bad, other], [mail("1"), bad], [mail("1")], [mail("1"), bad]];
    let i = 0;
    let focused = false;
    const notify = vi.fn(async (_n: Notice) => {});
    const w = createWatcher({ list: async () => rounds[i++], codes: async () => [], notify, focused: () => focused, onFresh: () => {} });
    await w.tick();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0].title).toContain("lark@corp.example");
    await w.tick();
    expect(notify).toHaveBeenCalledTimes(1);
    await w.tick();
    focused = true;
    await w.tick();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("发件人名字、freshMail 过滤", () => {
    expect(senderName("张三 <a@b.com>")).toBe("张三");
    expect(senderName("<a@b.com>")).toBe("a@b.com");
    expect(senderName("a@b.com")).toBe("a@b.com");
    const seen = new Set(["me@corp.example:1"]);
    expect(freshMail(seen, [mail("1"), mail("2"), mail("3", { read: null })], []).map((m) => m.uid)).toEqual(["2", "3"]);
  });
});

describe("通知失败与邮箱恢复", () => {
  it("只重试投递失败的邮件，最多补发两次，不重复刷新", async () => {
    let first = true;
    const notify = vi.fn(async (n: Notice) => n.mail?.uid !== "2");
    const onFresh = vi.fn();
    const w = createWatcher({
      list: async () => first ? [] : [mail("1"), mail("2")],
      codes: async () => [], notify, focused: () => false, onFresh,
    });
    await w.tick();
    first = false;
    for (let i = 0; i < 5; i++) await w.tick();
    expect(notify.mock.calls.map(([n]) => n.mail?.uid)).toEqual(["1", "2", "2", "2"]);
    expect(onFresh).toHaveBeenCalledTimes(1);
  });

  it("首次失败的邮箱恢复后不提醒旧信，已有基线的邮箱断网恢复后仍提醒", async () => {
    const other = mail("old", { account: "other" });
    const rounds = [
      [mail("1"), { account: "other", error: "offline" }],
      [mail("1"), mail("2"), other],
      [{ account: "other", error: "offline" }],
      [other, mail("new", { account: "other" })],
    ];
    const notify = vi.fn(async (_n: Notice) => {});
    const w = createWatcher({
      list: async () => rounds.shift() ?? [],
      codes: async () => [], notify, focused: () => false, onFresh: () => {},
    });
    while (rounds.length) await w.tick();
    expect(notify.mock.calls.map(([n]) => n.mail?.uid)).toEqual(["2", "new"]);
  });

  it("验证码请求挂起时仍及时通知，用户已看过的邮件不再重试", async () => {
    vi.useFakeTimers();
    try {
      const { w, notify, codes } = setup([[], [mail("1")]]);
      codes.mockImplementation(() => new Promise(() => {}));
      notify.mockRejectedValueOnce(new Error("blocked"));
      await w.tick();
      const tick = w.tick();
      await vi.advanceTimersByTimeAsync(550);
      await tick;
      w.markSeen([mail("1")]);
      await w.tick();
      expect(notify).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
});
