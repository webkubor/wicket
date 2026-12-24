// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick, type App } from "vue";

const send = vi.hoisted(() => vi.fn());
vi.mock("../api", () => ({ wicket: { send }, contacts: { list: async () => ({ contacts: [] }) }, inTauri: false }));

import Compose from "./Compose.vue";
import { L, setLang } from "../i18n";
import { loadDraft } from "../savedDrafts";
import type { DraftInit } from "../draft";

setLang("zh");
const accounts = [{ key: "me@example.com", email: "me@example.com", provider: "gmail" }];
let app: App | undefined;
let host: HTMLElement;
const closed = vi.fn(), kept = vi.fn();

async function open(init: DraftInit | null = null) {
  host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp(Compose, { accounts, init, onClose: closed, onKept: kept });
  app.directive("report", {});
  app.directive("redact", {});
  app.config.globalProperties.L = L;
  app.mount(host);
  await nextTick();
}
const shut = () => { app?.unmount(); app = undefined; host.remove(); };
const body = () => host.querySelector("textarea") as HTMLTextAreaElement;
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
async function type(text: string) {
  body().value = text;
  body().dispatchEvent(new Event("input"));
  await nextTick();
}
const reply: DraftInit = { from: "me@example.com", to: "a@example.com", cc: "", subject: "Re: x", body: "\n\n> 原文", focus: "body", mode: "reply", key: "reply:1", inReplyTo: "<m@x>", references: "<r@x>" };

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
afterEach(() => { if (app) shut(); });

describe("Compose", () => {
  it("Esc keeps what you wrote and reopening brings it back", async () => {
    await open();
    await type("写了半天");
    host.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(kept).toHaveBeenCalledWith("new", 0);
    expect(closed).toHaveBeenCalled();
    shut();
    await open();
    expect(body().value).toBe("写了半天");
    expect(host.textContent).toContain("已恢复上次没写完的内容");
  });

  it("cancelling the file picker does not close the window", async () => {
    await open();
    host.querySelector("input[type=file]")!.dispatchEvent(new Event("cancel", { bubbles: true, cancelable: true }));
    expect(closed).not.toHaveBeenCalled();
  });

  it("leaves nothing behind when nothing was written", async () => {
    await open(reply);
    button("取消").click();
    expect(kept).not.toHaveBeenCalled();
    expect(loadDraft("reply:1")).toBeNull();
  });

  it("discard needs a second click, then the draft is gone", async () => {
    await open();
    await type("不要了");
    button("丢弃").click();
    await nextTick();
    expect(closed).not.toHaveBeenCalled();
    button("确认丢弃").click();
    expect(closed).toHaveBeenCalled();
    shut();
    expect(loadDraft("new")).toBeNull();
  });

  it("sends the thread and attachments, then forgets the draft", async () => {
    send.mockResolvedValue({ ok: true, preview: true, html: "" });
    await open(reply);
    await type("好的\n\n> 原文");
    const picker = host.querySelector("input[type=file]") as HTMLInputElement;
    Object.defineProperty(picker, "files", { value: [new File(["hi"], "a.txt", { type: "text/plain" })] });
    picker.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(host.textContent).toContain("a.txt"));
    await vi.waitFor(() => expect(button("预览").disabled).toBe(false));
    host.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await vi.waitFor(() => expect(button("确认发送")).toBeTruthy());
    button("确认发送").click();
    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
    expect(send.mock.lastCall![1]).toBe(true);
    expect(send.mock.lastCall![2]).toEqual({ in_reply_to: "<m@x>", references: "<r@x>", attachments: [{ name: "a.txt", type: "text/plain", data: btoa("hi") }] });
    shut();
    expect(loadDraft("reply:1")).toBeNull();
  });

  it("a failed send keeps the text", async () => {
    send.mockResolvedValueOnce({ ok: true, preview: true, html: "" }).mockRejectedValueOnce(new Error("SMTP 发信失败"));
    await open(reply);
    await type("别丢");
    host.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await vi.waitFor(() => expect(button("确认发送")).toBeTruthy());
    button("确认发送").click();
    await vi.waitFor(() => expect(host.textContent).toContain("SMTP 发信失败"));
    expect(closed).not.toHaveBeenCalled();
    shut();
    expect(loadDraft("reply:1")?.body).toBe("别丢");
  });
});
