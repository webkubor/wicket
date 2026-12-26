// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createApp, nextTick } from "vue";

import Toolbar from "./Toolbar.vue";
import { vRedact } from "../redact";
import { setLang } from "../i18n";

setLang("zh");

let host: HTMLElement;
afterEach(() => host?.remove());

async function mountToolbar(sidebarCollapsed?: boolean) {
  host = document.createElement("div");
  document.body.appendChild(host);
  let toggled = 0;
  const app = createApp(Toolbar, {
    title: "全部收件箱", subtitle: "", searchable: false, activeQuery: "", loading: false, canCompose: false, sidebarCollapsed,
    onToggleSidebar: () => { toggled++; },
  });
  // 打码指令平时在 main.ts 里全局注册
  app.directive("redact", vRedact);
  app.mount(host);
  await nextTick();
  return {
    app,
    toggled: () => toggled,
    button: () => host.querySelector(".side-toggle") as HTMLButtonElement,
  };
}

describe("Toolbar sidebar toggle", () => {
  it("lights up while the sidebar is hidden, and expands it on click", async () => {
    const t = await mountToolbar(true);
    expect(t.button().classList.contains("lit")).toBe(true);
    expect(t.button().getAttribute("aria-expanded")).toBe("false");
    expect(t.button().getAttribute("aria-label")).toBe("展开侧栏");
    t.button().click();
    expect(t.toggled()).toBe(1);
    t.app.unmount();
  });

  it("stays dim while the sidebar is shown", async () => {
    const t = await mountToolbar(false);
    expect(t.button().classList.contains("lit")).toBe(false);
    expect(t.button().getAttribute("aria-expanded")).toBe("true");
    expect(t.button().getAttribute("aria-label")).toBe("收起侧栏");
    t.app.unmount();
  });
});

describe("Toolbar list toggle", () => {
  const mountList = (listCollapsed?: boolean) => {
    host = document.createElement("div");
    let toggled = 0;
    const app = createApp(Toolbar, {
      title: "", subtitle: "", searchable: false, activeQuery: "", loading: false, canCompose: false, listCollapsed,
      onToggleList: () => { toggled++; },
    });
    app.directive("redact", vRedact);
    app.mount(host);
    return { app, toggled: () => toggled, button: host.querySelector<HTMLButtonElement>(".list-toggle") };
  };

  it("says what it does and reports its state", () => {
    const t = mountList(true);
    expect(t.button!.getAttribute("aria-label")).toBe("展开邮件列表");
    expect(t.button!.getAttribute("aria-expanded")).toBe("false");
    t.button!.click();
    expect(t.toggled()).toBe(1);
    t.app.unmount();
  });

  it("is absent on pages without a message list", () => {
    const t = mountList();
    expect(t.button).toBeNull();
    t.app.unmount();
  });
});
