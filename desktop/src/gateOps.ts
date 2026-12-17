// 授权面板和审批弹窗共用：按条目记录「正在做什么 / 失败原文」，失败后可以原样重试。
import { reactive } from "vue";

interface Op {
  busy: string; // 正在进行的动作文案，如「批准中…」；空串表示空闲
  error: string; // wicket 的 stderr 原文
  retry?: () => Promise<void>;
}

export function useOps() {
  const ops = reactive<Record<string, Op>>({});

  const of = (key: string): Op => ops[key] ?? { busy: "", error: "" };

  async function run(key: string, busy: string, fn: () => Promise<unknown>, onDone?: () => void) {
    const attempt = async () => {
      ops[key] = { busy, error: "", retry: attempt };
      try {
        await fn();
        delete ops[key];
        onDone?.();
      } catch (e) {
        ops[key] = { busy: "", error: e instanceof Error ? e.message : String(e), retry: attempt };
      }
    };
    await attempt();
  }

  const dismiss = (key: string) => delete ops[key];

  return { of, run, dismiss };
}
