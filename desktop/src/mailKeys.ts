// 焦点在邮件正文里时的键盘。正文是不给脚本、不同源的 iframe，按键归它自己，界面收不到、也翻不动它。
// 桌面端由原生层补上（src-tauri/src/mail_keys.rs）：应用的快捷键转回来，翻页交给系统；浏览器预览里没有这一层。
import { invoke } from "@tauri-apps/api/core";
import { nativeMac } from "./api";

export const mailFrameEl = () => document.querySelector<HTMLIFrameElement>(".reader iframe.html");

let reported = false;
/** 把焦点在不在正文里告诉原生层；没变就不发 */
export function reportMailFocus() {
  const frame = mailFrameEl();
  const inside = !!frame && document.activeElement === frame;
  if (inside === reported) return;
  reported = inside;
  if (nativeMac) invoke("mail_focus", { inside }).catch(() => {});
}

/** 把焦点交给正文并翻一页；之后的空格由正文自己接着翻 */
export function pageMailFrame(frame: HTMLIFrameElement, up: boolean) {
  frame.focus({ preventScroll: true });
  reportMailFocus();
  if (nativeMac) invoke("mail_page", { up }).catch(() => {});
}

export interface MailKey { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }

/** 原生层转来的快捷键，当成在页面上按下的 */
export function replayMailKey(k: MailKey) {
  document.body.dispatchEvent(new KeyboardEvent("keydown", { ...k, bubbles: true, cancelable: true }));
}

/** 开始跟踪焦点、接收转来的快捷键；返回停止函数 */
export function watchMailKeys(): () => void {
  // 点进 iframe 时父页面只收到 blur，而且那一刻 activeElement 还没换
  const later = () => { setTimeout(reportMailFocus, 0); };
  window.addEventListener("blur", later);
  window.addEventListener("focus", later);
  document.addEventListener("focusin", later);
  let stop: (() => void) | null = null;
  let stopped = false;
  if (nativeMac) {
    void import("@tauri-apps/api/event")
      .then(({ listen }) => listen<MailKey>("wicket-mail-key", (e) => replayMailKey(e.payload)))
      .then((off) => { if (stopped) off(); else stop = off; });
  }
  return () => {
    stopped = true;
    stop?.();
    window.removeEventListener("blur", later);
    window.removeEventListener("focus", later);
    document.removeEventListener("focusin", later);
  };
}
