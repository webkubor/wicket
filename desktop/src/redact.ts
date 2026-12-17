// 一键打码：截图分享前把邮箱地址、验证码、动态码这类标识糊掉，其他内容照常显示。
// 做法只有一套：需要遮的元素挂 v-redact（= data-redact 属性），打码时 <html data-redact="on">，
// styles.css 里一条规则统一 blur + 禁选中。只影响显示：复制验证码 / 动态码照常拿到原文。
// 状态存本机（wicket.redact），重开 App 保持；地址带 ?redact=1 时默认开启（官网截图脚本用）。
import { ref, type Directive } from "vue";

const KEY = "wicket.redact";

function initial(): boolean {
  const p = new URLSearchParams(location.search).get("redact");
  if (p !== null) return p !== "0";
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export const redacted = ref(initial());

let offTimer: number | undefined;
/**
 * 打开：先挂 data-redact（模糊量 0），下一帧换成 on，--redact 从 0 过渡到 1；
 * 关闭：换成 off（模糊量回到 0），过渡完再摘掉属性。系统「减少动态效果」时 CSS 里不做过渡，直接切。
 */
function apply(on: boolean, animate: boolean) {
  const root = document.documentElement;
  clearTimeout(offTimer);
  if (on) {
    if (!animate) {
      root.dataset.redact = "on";
      return;
    }
    if (root.dataset.redact !== "off") root.dataset.redact = "off";
    void getComputedStyle(root).getPropertyValue("--redact"); // 先让 0 生效，再过渡到 1
    root.dataset.redact = "on";
  } else if (root.dataset.redact) {
    if (!animate) {
      delete root.dataset.redact;
      return;
    }
    root.dataset.redact = "off";
    offTimer = window.setTimeout(() => delete root.dataset.redact, 200);
  }
}
apply(redacted.value, false);

export function setRedact(on: boolean) {
  if (on === redacted.value) return;
  redacted.value = on;
  apply(on, !matchMedia("(prefers-reduced-motion: reduce)").matches);
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* 存不下就只对本次生效 */
  }
}
export const toggleRedact = () => setRedact(!redacted.value);

/** 文本里带邮箱地址（显示名本身就是地址、账号列表等）时才需要遮。 */
export const hasAddr = (s: string | null | undefined) => !!s && s.includes("@");

const EMAIL = /[^\s<>"'(),;:：，、]+@[^\s<>"'(),;:：，、]+/g;
/** 纯文本里没法单独糊一段（提示条、原生菜单、悬停提示）：打码时把邮箱换成占位符。 */
export const maskText = (s: string) => (redacted.value ? s.replace(EMAIL, "•••@•••") : s);

/** v-redact：挂上就遮；v-redact="false" 不遮（按条件，比如显示名不是邮箱时）。 */
export const vRedact: Directive<HTMLElement, boolean | undefined> = {
  mounted: (el, b) => mark(el, b.value !== false),
  updated: (el, b) => mark(el, b.value !== false),
};
function mark(el: HTMLElement, on: boolean) {
  if (on) el.setAttribute("data-redact", "");
  else el.removeAttribute("data-redact");
}

declare module "vue" {
  interface ComponentCustomProperties {
    vRedact: typeof vRedact;
  }
}
