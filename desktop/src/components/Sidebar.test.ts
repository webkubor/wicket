// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick } from "vue";

vi.mock("../native", () => ({ popupMenu: async () => {} }));
vi.mock("../api", () => ({ openExternal: vi.fn() }));

import Sidebar from "./Sidebar.vue";
import { L, setLang } from "../i18n";
import { openExternal, type TestAddress } from "../api";
import type { Account, View } from "../types";

setLang("zh");

let host: HTMLElement;
afterEach(() => host?.remove());

const addr: TestAddress = {
  address: "demo@catchmail.io",
  provider: "catchmail",
  provider_name: "Catchmail",
  readable: true,
  public: true,
  retention_days: 7,
  web_url: "https://catchmail.io/?inbox=demo",
  created_at: "2026-12-09T00:00:00Z",
};

async function mountSidebar(testAddresses: TestAddress[], view: View = { kind: "all" }, updateVersion = "", accounts: Account[] = []) {
  host = document.createElement("div");
  document.body.appendChild(host);
  const selected: View[] = [];
  let testMailClicked = 0;
  let changelogOpened = 0;
  const app = createApp(Sidebar, {
    accounts,
    stats: {},
    view,
    loading: false,
    error: "",
    tagIndex: () => 0,
    accountDot: () => undefined,
    codeCount: 0,
    gateCount: 0,
    gateFresh: false,
    totpCount: 0,
    authorizedAgents: [],
    aliases: [],
    testAddresses,
    version: "0.10.0",
    updateVersion,
    checkingUpdate: false,
    onSelect: (v: View) => selected.push(v),
    onTestMail: () => testMailClicked++,
    onChangelog: () => changelogOpened++,
  });
  app.directive("report", {});
  app.directive("redact", {});
  app.config.globalProperties.L = L;
  app.mount(host);
  await nextTick();
  return { host, selected, getTestMailClicked: () => testMailClicked, getChangelogOpened: () => changelogOpened };
}

describe("Sidebar brand mark", () => {
  it("takes the place of the Wicket wordmark at the bottom left and still opens the changelog", async () => {
    const { host, getChangelogOpened } = await mountSidebar([]);
    const brand = host.querySelector("button.brand") as HTMLButtonElement;
    expect(brand.getAttribute("aria-label")).toBe("Wicket 0.10.0");
    expect(brand.textContent?.trim()).toBe("0.10.0");
    expect(host.textContent).toContain("检查更新");
    brand.click();
    expect(getChangelogOpened()).toBe(1);
  });

  it("keeps the door light on while an update is available", async () => {
    const { host } = await mountSidebar([], { kind: "all" }, "0.11.0");
    expect(host.querySelector("button.brand")?.classList.contains("lit")).toBe(true);
    expect(host.textContent).toContain("0.11.0 可更新");
  });
});

describe("Sidebar test inboxes", () => {
  it("lists added temporary inboxes in the left sidebar and selects testmail view on click", async () => {
    const { host, selected, getTestMailClicked } = await mountSidebar([addr], { kind: "testmail", address: addr.address });
    expect(host.textContent).toContain("临时邮箱");
    expect(host.textContent).toContain("demo@catchmail.io");

    const item = [...host.querySelectorAll("button.item.account")].find((b) => b.textContent?.includes("demo@catchmail.io")) as HTMLButtonElement;
    expect(item.classList.contains("active")).toBe(true);
    item.click();
    expect(selected).toEqual([{ kind: "testmail", address: "demo@catchmail.io" }]);

    const addBtn = host.querySelector('button[aria-label="生成临时邮箱"]') as HTMLButtonElement;
    addBtn.click();
    expect(getTestMailClicked()).toBe(1);
  });
});

describe("Sidebar open-source feedback & star", () => {
  it("routes sidebar feedback directly to GitHub Issues and highlights MIT open source on Star", async () => {
    const { host } = await mountSidebar([]);
    const feedbackBtn = [...host.querySelectorAll("button.item")].find((b) => b.textContent?.includes("反馈问题")) as HTMLButtonElement;
    expect(feedbackBtn).toBeTruthy();
    feedbackBtn.click();
    expect(openExternal).toHaveBeenCalledWith("https://github.com/webkubor/wicket/issues");

    const starBtn = host.querySelector("button.star-link") as HTMLButtonElement;
    expect(starBtn.dataset.tip).toContain("MIT 开源");
    expect(starBtn.dataset.tip).toContain("隐私");
  });
});

describe("Sidebar grouping", () => {
  const acc = { key: "a@example.com", email: "a@example.com", provider: "gmail" } as Account;

  it("splits mail and tools into separate groups", async () => {
    const { host } = await mountSidebar([]);
    const names = [...host.querySelectorAll(".scroll .group")].slice(0, 2).map((g) => [...g.querySelectorAll(".name")].map((n) => n.textContent));
    expect(names).toEqual([
      ["全部收件箱", "我的回信", "收藏", "附件", "通讯录"],
      ["验证码", "身份验证器", "Agent 授权", "邮件日报"],
    ]);
  });

  it("only offers the quick-add buttons before the first mailbox is added", async () => {
    expect((await mountSidebar([])).host.querySelector(".quick-add")).toBeTruthy();
    host.remove();
    const { host: h } = await mountSidebar([], { kind: "all" }, "", [acc]);
    expect(h.querySelector(".quick-add")).toBeNull();
    expect(h.querySelector('button[aria-label="添加邮箱"]')).toBeTruthy();
  });
});
