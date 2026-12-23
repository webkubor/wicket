// 新邮件提醒：App 开着（哪怕在后台）就每隔一会儿查一次各邮箱最新几封信，出现没见过的未读信就发 macOS 系统通知。
// 第一次查只记下「已经有哪些信」不提醒，免得一打开 App 弹一堆旧信。验证码邮件把码直接写在通知标题里。
// 开关和「不提醒这个邮箱」存在本机 localStorage。
import { reactive, watch } from "vue";
import { L } from "./i18n";
import { msgKey } from "./util";
import { isAccountError, type AccountError, type CodeMail, type MessageSummary } from "./types";

export const NOTIFY_INTERVAL_MS = 60_000;
const MAX_RETRIES = 2;
const CODE_TIMEOUT_MS = 500;
/** 一次来太多封就合成一条，别刷屏 */
export const NOTIFY_MAX_SINGLE = 3;
const KEY = "wicket.notify";

export interface NotifySettings {
  enabled: boolean;
  /** 不提醒的邮箱（账号 key） */
  muted: string[];
}

function load(): NotifySettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "{}");
    return { enabled: v.enabled !== false, muted: Array.isArray(v.muted) ? v.muted.filter((x: unknown) => typeof x === "string") : [] };
  } catch {
    return { enabled: true, muted: [] };
  }
}

export const notifySettings = reactive<NotifySettings>(load());
watch(notifySettings, (v) => localStorage.setItem(KEY, JSON.stringify(v)), { deep: true });

export function toggleMuted(account: string) {
  const i = notifySettings.muted.indexOf(account);
  if (i >= 0) notifySettings.muted.splice(i, 1);
  else notifySettings.muted.push(account);
}

/** 没见过、还没读、没被静音的信 */
export function freshMail(seen: Set<string>, rows: MessageSummary[], muted: string[]): MessageSummary[] {
  return rows.filter((m) => !seen.has(msgKey(m)) && m.read !== true && !muted.includes(m.account));
}

/** 「张三 <a@b.com>」→「张三」；没名字就用地址 */
export function senderName(raw: string): string {
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return (m ? m[1] || m[2] : raw).trim();
}

export interface Notice {
  title: string;
  body: string;
  /** 点通知回到 App 时打开哪封；合并通知没有 */
  mail?: MessageSummary;
}

export function buildNotices(fresh: MessageSummary[], codes: CodeMail[] = []): Notice[] {
  if (!fresh.length) return [];
  const codeOf = (m: MessageSummary) =>
    codes.find((c) => c.account === m.account && (c.uid ?? "") === (m.uid ?? "") && c.codes.length)?.codes[0];
  if (fresh.length > NOTIFY_MAX_SINGLE) {
    const names = [...new Set(fresh.map((m) => senderName(m.sender)))].slice(0, 3);
    return [{
      title: L(`收到 ${fresh.length} 封新邮件`, `${fresh.length} new emails`),
      body: L(`来自 ${names.join("、")}${names.length < fresh.length ? " 等" : ""}`, `From ${names.join(", ")}${names.length < fresh.length ? " and others" : ""}`),
    }];
  }
  return fresh.map((m) => {
    const code = codeOf(m);
    return {
      title: code ? L(`验证码 ${code}`, `Code ${code}`) : senderName(m.sender) || L("新邮件", "New email"),
      body: code ? `${senderName(m.sender)} · ${m.subject}` : m.subject || L("（无主题）", "(no subject)"),
      mail: m,
    };
  });
}

export interface WatcherDeps {
  list: () => Promise<(MessageSummary | AccountError)[]>;
  /** 只在有新信时调，拿验证码 */
  codes: () => Promise<CodeMail[]>;
  notify: (n: Notice) => Promise<boolean | void>;
  /** App 窗口在前台：不弹系统通知，只刷新列表 */
  focused: () => boolean;
  onFresh: (fresh: MessageSummary[]) => void;
  /** 每轮查完都报一次这一轮收信失败的账号（空数组 = 全部正常），侧栏据此常驻标出坏掉的邮箱 */
  onErrors?: (errors: AccountError[]) => void;
  /** 账号 key → 界面上显示的地址（飞书别名等），通知里用它 */
  label?: (account: string) => string;
}

async function quickCodes(codes: WatcherDeps["codes"]): Promise<CodeMail[]> {
  let timeout: number | undefined;
  try {
    return await Promise.race([
      codes(),
      new Promise<CodeMail[]>((resolve) => {
        timeout = window.setTimeout(() => resolve([]), CODE_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return [];
  } finally {
    window.clearTimeout(timeout);
  }
}

export function createWatcher(deps: WatcherDeps) {
  const unprimed = new Set<string>();
  const retries = new Map<string, number>();
  const seen = new Set<string>();
  /** 已经提醒过登录过期的账号：同一次过期只提醒一次，恢复后清掉，下次再坏再提醒 */
  const loginDown = new Set<string>();
  let primed = false;
  let running = false;
  let timer: number | undefined;

  async function tick() {
    if (running) return;
    running = true;
    try {
      const result = await deps.list();
      const errors = result.filter(isAccountError);
      deps.onErrors?.(errors);
      const failed = new Set(errors.map((r) => r.account));
      for (const account of loginDown) if (!failed.has(account)) loginDown.delete(account);
      for (const e of errors) {
        if (e.reason !== "login" || loginDown.has(e.account)) continue;
        loginDown.add(e.account);
        // 窗口在前台时侧栏「!」和顶部提示已经看得到，不再弹系统通知
        if (notifySettings.enabled && !deps.focused()) {
          const who = deps.label?.(e.account) ?? e.account;
          await deps.notify({ title: L(`${who} 收不到信了`, `Can't fetch mail for ${who}`),
            body: L("登录过期，打开 Wicket 重新授权", "Sign-in expired. Open Wicket to sign in again.") }).catch(() => false);
        }
      }
      const rows = result.filter((m): m is MessageSummary => !isAccountError(m) && !failed.has(m.account));
      // 首轮失败的账号恢复时只建立基线，已成功过的账号保留断网前的记录。
      if (!primed) for (const account of failed) unprimed.add(account);
      const fresh = primed && notifySettings.enabled
        ? freshMail(seen, rows, notifySettings.muted).filter((m) => !unprimed.has(m.account))
        : [];
      for (const account of unprimed) if (!failed.has(account)) unprimed.delete(account);
      for (const m of rows) seen.add(msgKey(m));
      primed = true;
      if (!notifySettings.enabled) retries.clear();
      const pending = rows.filter((m) => {
        const key = msgKey(m);
        if (m.read === true || notifySettings.muted.includes(m.account)) retries.delete(key);
        return retries.has(key);
      });
      if (fresh.length) deps.onFresh(fresh);
      const batch = [...fresh, ...pending];
      if (!batch.length) return;
      const codes = !deps.focused() && batch.length <= NOTIFY_MAX_SINGLE ? await quickCodes(deps.codes) : [];
      for (const notice of buildNotices(batch, codes)) {
        const group = notice.mail ? [notice.mail] : batch;
        const delivered = deps.focused() || await deps.notify(notice).catch(() => false) !== false;
        for (const m of group) {
          const key = msgKey(m);
          const attempts = retries.get(key) ?? 0;
          if (delivered || attempts >= MAX_RETRIES) retries.delete(key);
          else retries.set(key, attempts + 1);
        }
      }
    } catch {
      // 偶尔查不到（断网、邮箱抽风）不打扰，下一轮再查
    } finally {
      running = false;
    }
  }

  return {
    tick,
    start(intervalMs = NOTIFY_INTERVAL_MS) {
      clearInterval(timer);
      void tick();
      timer = window.setInterval(tick, intervalMs);
    },
    stop() {
      clearInterval(timer);
    },
    /** 用户自己刷新出来的信也算见过，免得下一轮又提醒 */
    markSeen(rows: MessageSummary[]) {
      for (const m of rows) {
        seen.add(msgKey(m));
        retries.delete(msgKey(m));
      }
    },
  };
}
