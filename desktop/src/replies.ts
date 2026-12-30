// 「已发送」列表的小工具：行的唯一键、转成读信用的 MessageSummary、状态文案。
// 「是不是回复」「对方回没回」在命令行里判断（scripts/wicket_replies.py），这里只管展示。
import { L } from "./i18n";
import type { MessageSummary, MyReply } from "./types";
import { msgKey } from "./util";

/** 「已发送」顶上的分段：全部，或只看回信 */
export type SentFilter = "all" | "replies";
export const filterSent = (rows: MyReply[], filter: SentFilter) =>
  (filter === "replies" ? rows.filter((r) => r.is_reply) : rows);

export type ReplyState = "pending" | "failed" | "replied" | "waiting" | "sent";

/** 能打开正文的行用邮件的键（和阅读区、键盘光标一致）；只在草稿记录里的行用草稿号。 */
export const replyKey = (r: MyReply) => (r.uid ? msgKey(r) : `gate:${r.agent?.draft_id ?? r.subject}`);

/** 邮箱里真有这封信，才能在阅读区打开 */
export const canOpenReply = (r: MyReply) => !!r.uid;

export function replyToSummary(r: MyReply): MessageSummary {
  return { account: r.account, channel: r.channel, index: r.index, uid: r.uid, date: r.date, sender: r.sender,
    subject: r.subject, read: true, folder: r.folder, to: r.to };
}

/** 对方的回信，点开看线程里的下一封 */
export function counterReplySummary(r: MyReply): MessageSummary | null {
  const x = r.reply;
  if (!x?.uid) return null;
  return { account: r.account, channel: r.channel, index: 0, uid: x.uid, date: x.date, sender: x.sender,
    subject: x.subject, read: null, folder: x.folder || "INBOX" };
}

export function replyState(r: MyReply): ReplyState {
  if (r.agent?.status === "pending") return "pending";
  if (r.agent?.status === "failed") return "failed";
  if (r.replied) return "replied";
  return r.is_reply ? "waiting" : "sent"; // 新写的信（通知、周报）不催「对方未回」
}

export function replyStateLabel(s: ReplyState): string {
  return {
    pending: L("待确认", "Awaiting approval"),
    failed: L("发送失败", "Failed to send"),
    replied: L("对方已回", "They replied"),
    waiting: L("对方未回", "No reply yet"),
    sent: L("已发出", "Sent"),
  }[s];
}

/** 收件人只显示第一个，多的写「等 N 人」 */
export function recipientsText(to: string): string {
  const list = to.split(",").map((x) => x.trim()).filter(Boolean);
  if (!list.length) return L("（无收件人）", "(no recipients)");
  const first = list[0].replace(/^\s*"?([^"<]*?)"?\s*<[^>]+>\s*$/, (_m, n: string) => n.trim() || _m);
  return list.length > 1 ? L(`${first} 等 ${list.length} 人`, `${first} +${list.length - 1}`) : first;
}
