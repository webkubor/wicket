// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick } from "vue";
import { handleTestmail } from "../mockTestmail";

const opened: string[] = [];
vi.mock("../api", () => {
  const call = async (args: string[]) => handleTestmail(["testmail", ...args]);
  return {
    openExternal: async (u: string) => void opened.push(u),
    testmail: {
      providers: () => call(["providers"]),
      addresses: () => call(["addresses"]),
      create: (p: string, n = "") => call(["new", "--provider", p, ...(n ? ["--name", n] : [])]),
      inbox: (a: string) => call(["inbox", "--address", a]),
      read: (a: string, id: string) => call(["read", "--address", a, "--id", id]),
      forget: (a: string) => call(["forget", "--address", a]),
    },
  };
});
vi.mock("../util", () => ({ copyText: async () => true }));

import TestmailDialog from "./TestmailDialog.vue";
import { L, setLang } from "../i18n";

setLang("zh");

const flush = async () => { for (let i = 0; i < 5; i++) { await Promise.resolve(); await nextTick(); } };
let host: HTMLElement;
afterEach(() => { host?.remove(); vi.useRealTimers(); });

async function mount() {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  host = document.createElement("div");
  document.body.appendChild(host);
  const app = createApp(TestmailDialog);
  app.directive("report", {});
  app.directive("redact", {});
  app.config.globalProperties.L = L; // main.ts 里全局注册的
  app.mount(host);
  await flush();
  return host;
}

const btn = (root: HTMLElement, text: string) => [...root.querySelectorAll("button")].filter((b) => b.textContent?.includes(text));

describe("TestmailDialog", () => {
  it("shows the public warning and both providers", async () => {
    const root = await mount();
    expect(root.textContent).toContain("公开的");
    expect(root.textContent).toContain("Catchmail");
    expect(root.textContent).toContain("YOPmail");
    expect(root.textContent).toContain("只提供入口");
  });

  it("creates a Catchmail address, then shows the code when mail arrives", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const root = await mount();
    btn(root, "生成地址")[0].click();
    await flush();
    expect(root.querySelector(".a-mail")?.textContent).toMatch(/@catchmail\.io$/);
    expect(root.textContent).toContain("公开 · 7 天后自动删除");
    expect(root.textContent).toContain("还没有信");
    vi.setSystemTime(Date.now() + 7000);
    btn(root, "刷新")[0].click();
    await flush();
    expect(root.textContent).toContain("Your Acme sign-in code");
    expect(root.querySelector(".chips .code")?.textContent).toBe("482913");
  });

  it("YOPmail opens the browser instead of reading", async () => {
    const root = await mount();
    const input = root.querySelector("input")!;
    input.value = "mytest";
    input.dispatchEvent(new Event("input"));
    await flush();
    btn(root, "生成地址")[1].click();
    await flush();
    expect(opened.at(-1)).toBe("https://yopmail.com/?login=mytest");
  });
});
