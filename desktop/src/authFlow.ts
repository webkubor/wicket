// 「在浏览器里授权」的等待流程，Agent Mail 扫码登录和 Cloudflare 账号授权共用：
// start() 拿到授权链接 → 用系统浏览器打开（打不开也没关系，界面上有链接可复制）→ 每 3 秒 check() 一次，
// 成功就 onDone()；2 分钟没完成进 timeout，让用户重试。链接原样使用，不改写。
import { onBeforeUnmount, reactive } from "vue";
import { openExternal } from "./api";

export const AUTH_POLL_MS = 3000;
export const AUTH_TIMEOUT_MS = 120_000;

export interface AuthState {
  phase: "idle" | "starting" | "waiting" | "timeout" | "done";
  url: string;
  /** start() 失败的原文 */
  error: string;
  /** 浏览器没打开的原因 */
  linkError: string;
  /** 还剩多少秒 */
  left: number;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useAuthFlow(start: () => Promise<{ url: string }>, check: () => Promise<boolean>, onDone: () => void | Promise<void>) {
  const state = reactive<AuthState>({ phase: "idle", url: "", error: "", linkError: "", left: 0 });
  let poll: number | undefined;
  let tick: number | undefined;
  let deadline = 0;
  let checking = false;

  function stop() {
    clearInterval(poll);
    clearInterval(tick);
  }

  async function open() {
    state.linkError = "";
    try {
      await openExternal(state.url);
    } catch (e) {
      state.linkError = msg(e);
    }
  }

  async function step() {
    if (checking || state.phase !== "waiting") return;
    checking = true;
    try {
      const ok = await check();
      if (state.phase !== "waiting") return; // 等结果的时候被取消了
      if (ok) {
        stop();
        state.phase = "done";
        await onDone();
        return;
      }
    } catch {
      // 偶尔查不到不算失败，接着等到超时
    } finally {
      checking = false;
    }
    if (state.phase === "waiting" && Date.now() >= deadline) {
      stop();
      state.phase = "timeout";
    }
  }

  async function begin() {
    stop();
    Object.assign(state, { phase: "starting", error: "", linkError: "", url: "" });
    try {
      state.url = (await start()).url;
    } catch (e) {
      Object.assign(state, { phase: "idle", error: msg(e) });
      return;
    }
    if (state.phase !== "starting") return;
    deadline = Date.now() + AUTH_TIMEOUT_MS;
    Object.assign(state, { phase: "waiting", left: AUTH_TIMEOUT_MS / 1000 });
    open();
    tick = window.setInterval(() => (state.left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))), 1000);
    poll = window.setInterval(step, AUTH_POLL_MS);
  }

  function cancel() {
    stop();
    state.phase = "idle";
  }

  onBeforeUnmount(stop);
  return { state, begin, cancel, open };
}
