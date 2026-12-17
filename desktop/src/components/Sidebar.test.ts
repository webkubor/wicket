// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick } from "vue";

vi.mock("../native", () => ({ popupMenu: async () => {} }));

import Sidebar from "./Sidebar.vue";
import { L, setLang } from "../i18n";
import type { TestAddress } from "../api";
import type { View } from "../types";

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

async function mountSidebar(testAddresses: TestAddress[], view: View = { kind: "all" }, updateVersion = "") {
  host = document.createElement("div");
  document.body.appendChild(host);
  const selected: View[] = [];
  let testMailClicked = 0;
  let changelogOpened = 0;
  const app = createApp(Sidebar, {
    accounts: [],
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
