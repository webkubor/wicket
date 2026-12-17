// 指针柔光：悬停在玻璃卡片 / 按钮上时，一团柔光跟着指针走（CSS 见 styles.css 的 .glass-card::after、button.btn::before）。
// 全局只挂一个 pointermove（passive），每帧最多写一次：把指针在元素里的坐标写进 --mx / --my。
// 只改自定义属性，不碰布局；「减少动态效果」时 CSS 里本来就不显示柔光，这里也不写。
const SELECTOR = ".glass-card, button.btn, .glass-sheen";

let pending: PointerEvent | null = null;
let frame = 0;
let last: HTMLElement | null = null;

function flush() {
  frame = 0;
  const e = pending;
  pending = null;
  if (!e) return;
  const el = (e.target as Element | null)?.closest?.<HTMLElement>(SELECTOR) ?? null;
  if (!el) {
    last = null;
    return;
  }
  const r = el.getBoundingClientRect();
  el.style.setProperty("--mx", `${(e.clientX - r.left).toFixed(1)}px`);
  el.style.setProperty("--my", `${(e.clientY - r.top).toFixed(1)}px`);
  last = el;
}

function onMove(e: PointerEvent) {
  if (e.pointerType === "touch") return;
  pending = e;
  if (!frame) frame = requestAnimationFrame(flush);
}

export function initSheen() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.addEventListener("pointermove", onMove, { passive: true });
  // 离开窗口时不留半截状态
  document.addEventListener("pointerleave", () => (last = null), { passive: true });
}

/** 测试 / 调试用：最近一次写入的元素 */
export const sheenTarget = () => last;
