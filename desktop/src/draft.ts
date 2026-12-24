// 回复 / 转发：纯前端拼出写信窗口的初始内容，发送仍走 Compose 的「预览 → 确认发送」两步。
import type { MessageDetail } from "./types";
import { L } from "./i18n";
import { fullTime, parseSender } from "./util";
import { bareEmail, splitAddresses } from "./contacts";

export interface DraftInit {
  from?: string;
  to: string;
  cc: string;
  subject: string;
  body: string;
  /** 打开后光标落在哪里：回复落正文开头，转发落收件人 */
  focus: "to" | "body";
  mode: "new" | "reply" | "forward";
  /** 写到一半的内容按这个存：同一封信的回复 / 转发各一份，新邮件一份 */
  key?: string;
  /** 回的是哪封信：带上它，对方的邮箱才会把回信归到同一串 */
  inReplyTo?: string;
  references?: string;
  /** 转发时原邮件带的附件名：不会跟着转，写信窗口里提醒一下 */
  lostFiles?: string[];
}

const mailKey = (d: MessageDetail) => `${d.account}:${d.folder}:${d.uid ?? ""}`;

/** 一栏地址拆成纯邮箱（去重）。名字里可能有逗号，所以只认带 @ 的那段，有尖括号的取尖括号里的。 */
function addressesOf(field: string | undefined): string[] {
  const out: string[] = [];
  for (const part of splitAddresses(field ?? "")) {
    const a = bareEmail(part);
    if (/^[^@\s"<>]+@[^@\s"<>]+$/.test(a) && !out.includes(a)) out.push(a);
  }
  return out;
}

/** 回复 / 回复全部各写给谁。own：收这封信的邮箱自己的地址，不会写进收件人。 */
export function replyTargets(d: MessageDetail, own: string[] = []): { to: string[]; all: { to: string[]; cc: string[] } } {
  const mine = new Set([d.account, d.alias ?? "", ...own].map((a) => a.toLowerCase()).filter(Boolean));
  const others = (list: string[]) => list.filter((a) => !mine.has(a));
  const from = bareEmail(parseSender(d.sender).addr);
  const answer = addressesOf(d.reply_to).length ? addressesOf(d.reply_to) : [from];
  // 打开的是自己发出的信：接着写给当时的收件人，而不是写给自己
  const sentByMe = mine.has(from) && others(addressesOf(d.to)).length > 0;
  const to = sentByMe ? others(addressesOf(d.to)) : answer;
  const allTo = [...new Set([...to, ...others(addressesOf(d.to))])];
  const cc = others(addressesOf(d.cc)).filter((a) => !allTo.includes(a));
  return { to, all: { to: allTo, cc } };
}

/** 除了「回复」会写给的人，还有没有别人：没有就不用给「回复全部」 */
export function canReplyAll(d: MessageDetail, own: string[] = []): boolean {
  const t = replyTargets(d, own);
  return t.all.to.length + t.all.cc.length > t.to.length;
}

/** HTML 邮件只有 HTML 时取纯文本做引用。DOMParser 生成的是惰性文档，不执行脚本、不加载资源。 */
function textOf(d: MessageDetail): string {
  if (d.body?.trim()) return d.body.replace(/\r\n/g, "\n").trim();
  if (!d.html?.trim()) return "";
  const doc = new DOMParser().parseFromString(d.html, "text/html");
  doc.querySelectorAll("style, script, head, title").forEach((n) => n.remove());
  doc.querySelectorAll("br").forEach((n) => n.replaceWith("\n"));
  doc.querySelectorAll("p, div, h1, h2, h3, h4, li, tr").forEach((n) => n.append("\n"));
  return (doc.body?.textContent ?? "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function prefixed(prefix: "Re" | "Fwd", subject: string): string {
  const s = (subject || "").trim();
  const re = prefix === "Re" ? /^(re|回复)\s*[:：]/i : /^(fwd?|转发)\s*[:：]/i;
  return re.test(s) ? s : `${prefix}: ${s}`;
}

export function replyDraft(d: MessageDetail, all = false, own: string[] = []): DraftInit {
  const targets = replyTargets(d, own);
  const who = parseSender(d.sender);
  const quoted = textOf(d).split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
  return {
    from: d.account,
    to: (all ? targets.all.to : targets.to).join(", "),
    cc: all ? targets.all.cc.join(", ") : "",
    subject: prefixed("Re", d.subject),
    body: L(`\n\n${fullTime(d.date)}，${who.name} 写道：\n${quoted}\n`, `\n\nOn ${fullTime(d.date)}, ${who.name} wrote:\n${quoted}\n`),
    focus: "body",
    mode: "reply",
    key: `${all ? "reply-all" : "reply"}:${mailKey(d)}`,
    inReplyTo: d.message_id || undefined,
    references: d.references || undefined,
  };
}

export function forwardDraft(d: MessageDetail): DraftInit {
  const lines = [
    L("---------- 转发的邮件 ----------", "---------- Forwarded message ----------"),
    L(`发件人：${d.sender}`, `From: ${d.sender}`),
    L(`日期：${fullTime(d.date)}`, `Date: ${fullTime(d.date)}`),
    L(`主题：${d.subject || "（无主题）"}`, `Subject: ${d.subject || "(No subject)"}`),
    L(`收件人：${d.to || "—"}`, `To: ${d.to || "—"}`),
  ];
  if (d.cc) lines.push(L(`抄送：${d.cc}`, `Cc: ${d.cc}`));
  return {
    from: d.account,
    to: "",
    cc: "",
    subject: prefixed("Fwd", d.subject),
    body: `\n\n${lines.join("\n")}\n\n${textOf(d)}\n`,
    focus: "to",
    mode: "forward",
    key: `forward:${mailKey(d)}`,
    lostFiles: d.attachments?.map((a) => a.filename),
  };
}
