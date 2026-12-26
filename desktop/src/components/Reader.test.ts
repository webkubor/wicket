// @vitest-environment happy-dom
import { createApp, nextTick } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import Reader from "./Reader.vue";
import { setLang } from "../i18n";

vi.mock("../contacts", () => ({ loadContacts: vi.fn(), findContact: vi.fn(), contactsLoaded: { value: false } }));
setLang("zh");

let app: ReturnType<typeof createApp> | undefined;
afterEach(() => app?.unmount());

function mount(props: Record<string, unknown>) {
  const root = document.createElement("div");
  app = createApp(Reader, {
    hasOpen: true, detail: null, loading: false, error: "", read: false, marking: false, markError: "",
    hasPrev: true, hasNext: true, latestCode: null, canCompose: true, canSearch: true, copiedCode: "", totpCount: 0, ...props,
  });
  app.directive("redact", {}).directive("report", {});
  app.mount(root);
  return root;
}
const mail = (over = {}) => ({
  subject: "测试", sender: "me@example.com", to: "me@example.com", cc: "", date: "2026-01-01", body: "正文", html: "<p>正文</p>",
  codes: [], folder: "INBOX", account: "me@example.com", channel: "imap", ...over,
});

describe("阅读区标题", () => {
  it("发件人没有名字时地址只写一遍；收件人细节点「详情」才展开", async () => {
    const root = mount({ detail: mail({ to: '"王, 小明" <a@example.com>, b@example.com', cc: "c@example.com" }) });
    expect(root.querySelector(".name-line")!.textContent!.match(/me@example\.com/g)).toHaveLength(1);
    expect(root.querySelector(".to-text")!.textContent).toBe("发给 王, 小明 等 3 人");
    expect(root.querySelector(".info")).toBeNull();
    root.querySelector<HTMLButtonElement>(".more")!.click();
    await nextTick();
    expect(root.querySelector(".more")!.getAttribute("aria-expanded")).toBe("true");
    expect(root.querySelector(".info")!.textContent).toContain("c@example.com");
  });

  it("正文 iframe 的隔离不变：只给 allow-popups", () => {
    const frame = mount({ detail: mail() }).querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-popups");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  });

  it("列表收着又没打开邮件时，给一个展开入口", () => {
    const onShowList = vi.fn();
    const root = mount({ hasOpen: false, listHidden: true, onShowList });
    root.querySelector<HTMLButtonElement>(".show-list")!.click();
    expect(onShowList).toHaveBeenCalledOnce();
  });
});
