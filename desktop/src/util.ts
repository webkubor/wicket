// 时间、发件人、复制等小工具。
import { L, lang } from "./i18n";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 把 ISO 时间转成「刚刚 / 5 分钟前 / 昨天 09:12 / 12月3日」。 */
export function relativeTime(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso || "";
  const d = new Date(t);
  const diff = (now - t) / 1000;
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (diff < 60) return L("刚刚", "Just now");
  if (diff < 3600) return L(`${Math.floor(diff / 60)} 分钟前`, `${Math.floor(diff / 60)} min ago`);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (t >= today.getTime()) {
    const h = Math.floor(diff / 3600);
    return L(`${h} 小时前`, `${h} hr ago`);
  }
  if (t >= today.getTime() - 86400_000) return L(`昨天 ${hm}`, `Yesterday ${hm}`);
  if (d.getFullYear() === today.getFullYear())
    return L(`${d.getMonth() + 1}月${d.getDate()}日`, `${MONTHS[d.getMonth()]} ${d.getDate()}`);
  return L(`${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`, `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`);
}

export function fullTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso || "";
  const en = lang.value === "en";
  return new Date(t).toLocaleString(en ? "en-US" : "zh-CN", {
    year: "numeric", month: en ? "short" : "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit",
  });
}

/** "GitHub <noreply@github.com>" → { name: "GitHub", addr: "noreply@github.com" } */
export function parseSender(s: string): { name: string; addr: string } {
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || m[2], addr: m[2] };
  return { name: s.trim(), addr: s.trim() };
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

export const providerLabel = (p: string) =>
  ({ gmail: "Gmail", "163": "163", "126": "126", qq: "QQ", outlook: "Outlook", icloud: "iCloud", agentmail: "Agent Mail", feishu: "飞书邮箱", lark: "Lark Mail" })[p] ?? p;

// ---------- 转发地址 ----------

/** 转发地址的显示名：起过名字用名字；catch-all 是「其他 @域名」；否则取 @ 前面那段。 */
export function aliasName(a: { address: string; label?: string; catch_all?: boolean }): string {
  if (a.label) return a.label;
  const [local, domain] = a.address.split("@");
  return a.catch_all || local === "*" ? L(`其他 @${domain ?? ""}`, `Other @${domain ?? ""}`) : local;
}

/** 邮件行上的 alias（实际收件地址）→ 显示名：先精确找，找不到（catch-all 命中）就取 @ 前面那段。 */
export function aliasNameOf(address: string, list: { address: string; label?: string; catch_all?: boolean }[]): string {
  const hit = list.find((a) => a.address.toLowerCase() === address.toLowerCase());
  return hit ? aliasName(hit) : address.split("@")[0];
}

/** 未读数：Agent Mail 最多数到 50，封顶时显示「50+」。 */
export const unreadText = (s: { unread: number | null; unread_capped?: boolean } | undefined) =>
  typeof s?.unread === "number" ? `${s.unread}${s.unread_capped ? "+" : ""}` : "";

export const msgKey = (m: { folder?: string; account: string; uid?: string | null; index?: number }) =>
  `${m.account}:${m.folder && m.folder !== "INBOX" ? encodeURIComponent(m.folder) + ":" : ""}${m.uid ?? `#${m.index}`}`;

// ---------- Agent 授权：把契约里的字段翻成人话 ----------

const ACTION_LABEL = (): Record<string, string> => ({
  read: L("读邮件", "Read mail"),
  mark: L("标已读", "Mark as read"),
  draft: L("写草稿", "Write drafts"),
  send: L("直接发信", "Send without asking"),
});
export const actionLabel = (a: string) => ACTION_LABEL()[a] ?? a;
export const actionsLabel = (as: string[]) => as.map(actionLabel).join(L("、", ", "));

/** ["*"] → 全部账号；空 → —。 */
export const accountsLabel = (as: string[]) =>
  as.includes("*") ? L("全部账号", "All accounts") : as.length ? as.join(L("、", ", ")) : "—";

/** 24 → 24 小时，168 → 7 天。 */
export function hoursLabel(h: number): string {
  if (h >= 48 && h % 24 === 0) return L(`${h / 24} 天`, `${h / 24} days`);
  return L(`${h} 小时`, h === 1 ? "1 hour" : `${h} hours`);
}

/** 发件人 / 主题 / 收件地址过滤，没有过滤时返回空串。 */
export function filterLabel(f: { sender: string; subject: string; recipient?: string } | null | undefined): string {
  if (!f) return "";
  const parts = [];
  if (f.sender) parts.push(L(`发件人含「${f.sender}」`, `sender contains "${f.sender}"`));
  if (f.subject) parts.push(L(`主题含「${f.subject}」`, `subject contains "${f.subject}"`));
  if (f.recipient) parts.push(L(`发给「${f.recipient}」`, `sent to "${f.recipient}"`));
  return parts.join(L("，", ", "));
}

/** 到期时间 → 「40 分钟后到期 / 22 小时后到期 / 5 天后到期 / 已到期」。 */
export function expiresIn(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso || "";
  const s = (t - now) / 1000;
  if (s <= 0) return L("已到期", "Expired");
  if (s < 3600) {
    const m = Math.max(1, Math.round(s / 60));
    return L(`${m} 分钟后到期`, `Expires in ${m} min`);
  }
  if (s < 48 * 3600) {
    const h = Math.round(s / 3600);
    return L(`${h} 小时后到期`, `Expires in ${h} ${h === 1 ? "hour" : "hours"}`);
  }
  const d = Math.round(s / 86400);
  return L(`${d} 天后到期`, `Expires in ${d} days`);
}

const TOOL_LABEL = (): Record<string, string> => ({
  my_access: L("查自己的权限", "Check own access"),
  request_access: L("申请权限", "Request access"),
  list_accounts: L("看账号列表", "List accounts"),
  list_messages: L("看邮件列表", "List messages"),
  search: L("搜索邮件", "Search mail"),
  read_message: L("读邮件", "Read message"),
  get_codes: L("取验证码", "Get codes"),
  mark: L("标已读", "Mark as read"),
  create_draft: L("写草稿", "Create draft"),
  draft_status: L("查草稿进度", "Check draft status"),
  send_draft: L("发信", "Send mail"),
  "agent.connect": L("接入到本机 Agent", "Connect to local agent"),
  "agent.disconnect": L("从本机 Agent 断开", "Disconnect from local agent"),
});
export const toolLabel = (t: string) => TOOL_LABEL()[t] ?? t;

export const decisionLabel = (d: string) =>
  ({
    allow: L("放行", "Allowed"),
    deny: L("拦下", "Denied"),
    pending: L("等你批", "Awaiting you"),
    error: L("出错", "Error"),
  })[d] ?? d;

/** 批准时可选的时长：申请的时长排第一，再加 1 小时 / 24 小时 / 7 天（去重）。 */
export function hourChoices(requested: number): { value: number; label: string }[] {
  const out = [{ value: requested, label: L(`按申请：${hoursLabel(requested)}`, `As requested: ${hoursLabel(requested)}`) }];
  for (const h of [1, 24, 168]) if (h !== requested) out.push({ value: h, label: hoursLabel(h) });
  return out;
}
