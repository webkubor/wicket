// @vitest-environment happy-dom
import { createApp, nextTick, reactive } from "vue";
import { describe, expect, it, vi } from "vitest";
import Reader from "./components/Reader.vue";
import { loadReaderFont, mailSrcdoc, readerFontKey, readerFonts } from "./mailFrame";

vi.mock("./contacts", () => ({ loadContacts: vi.fn(), findContact: vi.fn(), contactsLoaded: { value: false } }));

describe("正文字体", () => {
  it("切换后立即覆盖 HTML 行内字体，纯文本沿用选择，重开后仍有效", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
    const detail = reactive({
      subject: "Test", sender: "test@example.org", to: "", cc: "", date: "2026-01-01", body: "测试",
      html: '<span style="font-family:serif">测试</span>', codes: [], folder: "INBOX", account: "", channel: "lark",
    });
    const root = document.createElement("div");
    const app = createApp(Reader, {
      detail, hasOpen: true, loading: false, error: "", read: true, marking: false, markError: "",
      hasPrev: false, hasNext: false, latestCode: null, canCompose: true, canSearch: true, copiedCode: "", totpCount: 0,
    });
    app.directive("redact", {}).directive("report", {});
    app.mount(root);
    try {
      const select = root.querySelector("select")!;
      expect(root.querySelector("iframe")!.srcdoc).toContain(readerFonts.system);
      select.value = "serif";
      select.dispatchEvent(new Event("change"));
      await nextTick();
      expect(root.querySelector("iframe")!.srcdoc).toContain(`font-family:${readerFonts.serif} !important`);
      expect(storage.get(readerFontKey)).toBe("serif");
      expect(loadReaderFont()).toBe("serif");
      detail.html = "";
      await nextTick();
      expect(root.querySelector("pre")!.style.fontFamily).toContain("Songti SC");
      select.value = "original";
      select.dispatchEvent(new Event("change"));
      await nextTick();
      expect(root.querySelector("pre")!.style.fontFamily).toBe("");
    } finally {
      app.unmount();
      vi.unstubAllGlobals();
    }
  });

  it("有背景的邮件也可切换，写信预览和保留原文不强制替换字体", () => {
    const html = '<html><head></head><body bgcolor="white">Test</body></html>';
    expect(mailSrcdoc(html, undefined, "mono")).toContain(readerFonts.mono);
    expect(mailSrcdoc(html, undefined, "original")).toBe(mailSrcdoc(html));
    expect(mailSrcdoc(html)).not.toContain("font-family:");
  });
});
