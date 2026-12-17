// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => { localStorage.clear(); vi.resetModules(); });

describe("sidebar layout", () => {
  it("toggles, clamps, and hides once dragged past the narrowest", async () => {
    const m = await import("./sidebarLayout");
    expect(m.sidebar).toEqual({ collapsed: false, width: 228 });
    m.toggleSidebar();
    expect(m.sidebar.collapsed).toBe(true);
    m.dragSidebarTo(300);
    expect(m.sidebar).toEqual({ collapsed: false, width: 300 });
    m.dragSidebarTo(900);
    expect(m.sidebar.width).toBe(360);
    m.dragSidebarTo(180);
    expect(m.sidebar).toEqual({ collapsed: false, width: 180 });
    // 最小宽度再往左 1px 就收起，宽度留在收起前，不停在更窄的宽度上
    m.dragSidebarTo(179);
    expect(m.sidebar).toEqual({ collapsed: true, width: 180 });
    m.resetSidebarWidth();
    expect(m.sidebar).toEqual({ collapsed: false, width: 228 });
  });

  it("remembers state and ignores junk", async () => {
    localStorage.setItem("wicket.sidebar", JSON.stringify({ collapsed: true, width: 5000 }));
    let m = await import("./sidebarLayout");
    expect(m.sidebar).toEqual({ collapsed: true, width: 360 });
    vi.resetModules();
    localStorage.setItem("wicket.sidebar", "{oops");
    m = await import("./sidebarLayout");
    expect(m.sidebar).toEqual({ collapsed: false, width: 228 });
  });

  it("ends the drag on release even when the bar is gone, and drags back out", async () => {
    const m = await import("./sidebarLayout");
    expect(m.sidebarDragging.value).toBe(false);
    // 侧栏收起后拖动条会从页面上消失，所以监听不能挂在它身上
    const bar = document.createElement("div");
    document.body.append(bar);
    bar.addEventListener("pointerdown", m.startSidebarDrag);
    const pressed = new Event("pointerdown", { bubbles: true, cancelable: true });
    Object.assign(pressed, { button: 0, pointerId: 7 });
    bar.dispatchEvent(pressed);
    expect(m.sidebarDragging.value).toBe(true);

    const move = (x: number) => window.dispatchEvent(Object.assign(new Event("pointermove"), { clientX: x }));
    move(260);
    expect(m.sidebar).toEqual({ collapsed: false, width: 260 });
    move(150);
    expect(m.sidebar).toEqual({ collapsed: true, width: 260 });
    bar.remove();

    // 还按着：往右拉回最小宽度以外，侧栏跟着回来
    move(210);
    expect(m.sidebar).toEqual({ collapsed: false, width: 210 });
    move(120);
    expect(m.sidebar.collapsed).toBe(true);

    window.dispatchEvent(new Event("pointerup"));
    expect(m.sidebarDragging.value).toBe(false);
    // 松手后指针再动，不再改侧栏
    move(330);
    expect(m.sidebar).toEqual({ collapsed: true, width: 210 });

    // 窗口失焦也算松手；右键按下不开始拖
    bar.dispatchEvent(pressed);
    expect(m.sidebarDragging.value).toBe(true);
    window.dispatchEvent(new Event("blur"));
    expect(m.sidebarDragging.value).toBe(false);
    Object.assign(pressed, { button: 2 });
    bar.dispatchEvent(pressed);
    expect(m.sidebarDragging.value).toBe(false);
  });
});
