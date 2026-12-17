import { reactive, ref, watch } from "vue";

// 侧栏宽度和收起状态：⌃⌘S 或工具栏左边的按钮收起 / 展开，拖侧栏右边缘调宽度（双击恢复默认），记在本机。
export const SIDEBAR_DEFAULT = 228;
export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 360;
const STORE = "wicket.sidebar";

const clamp = (w: number) => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)));

function load(): { collapsed: boolean; width: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    return {
      collapsed: raw.collapsed === true,
      width: typeof raw.width === "number" && Number.isFinite(raw.width) ? clamp(raw.width) : SIDEBAR_DEFAULT,
    };
  } catch {
    return { collapsed: false, width: SIDEBAR_DEFAULT };
  }
}

export const sidebar = reactive(load());

watch(sidebar, (s) => {
  try { localStorage.setItem(STORE, JSON.stringify({ collapsed: s.collapsed, width: s.width })); } catch { /* 存不了就只管这次 */ }
});

export function toggleSidebar() {
  sidebar.collapsed = !sidebar.collapsed;
}

/** 拖动中：指针离窗口左边 x 像素。到了最小宽度还往左就直接收起，不停在更窄的宽度上；其余夹在最小最大之间 */
export function dragSidebarTo(x: number) {
  if (x < SIDEBAR_MIN) {
    sidebar.collapsed = true;
    return;
  }
  sidebar.collapsed = false;
  sidebar.width = clamp(x);
}

/** 正在拖侧栏右边缘：界面先不做过渡，光标保持左右箭头 */
export const sidebarDragging = ref(false);

/** 在拖动条上按下开始拖。
 *  监听挂在 window 上：侧栏一收起拖动条就从页面上消失，挂在它身上就收不到松手，拖动状态会一直留着；
 *  按着往右拉回最小宽度以外，侧栏也跟着回来。 */
export function startSidebarDrag(e: PointerEvent) {
  if (e.button !== 0) return;
  e.preventDefault();
  // 指针抓在拖动条上，拖出窗口也跟得到；拖动条被收起时浏览器会自己放开抓取，之后的事件照常冒到 window
  try { (e.currentTarget as HTMLElement | null)?.setPointerCapture(e.pointerId); } catch { /* 这个指针已经不在了 */ }
  sidebarDragging.value = true;
  const move = (ev: PointerEvent) => dragSidebarTo(ev.clientX);
  const up = () => {
    sidebarDragging.value = false;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    window.removeEventListener("blur", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  window.addEventListener("blur", up);
}

export function resetSidebarWidth() {
  sidebar.collapsed = false;
  sidebar.width = SIDEBAR_DEFAULT;
}
