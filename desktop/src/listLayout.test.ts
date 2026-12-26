// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

beforeEach(() => { localStorage.clear(); vi.resetModules(); });

describe("邮件列表收起", () => {
  it("默认展开；收起后重开还记得，不动侧栏的记录", async () => {
    let m = await import("./listLayout");
    expect(m.listCollapsed.value).toBe(false);
    m.toggleList();
    await nextTick();
    expect(localStorage.getItem("wicket.sidebar")).toBeNull();
    vi.resetModules();
    m = await import("./listLayout");
    expect(m.listCollapsed.value).toBe(true);
  });

  it("存的内容坏了就当展开", async () => {
    for (const junk of ["{oops", "null", '{"collapsed":"yes"}']) {
      localStorage.setItem("wicket.list", junk);
      vi.resetModules();
      expect((await import("./listLayout")).listCollapsed.value).toBe(false);
    }
  });
});
