// 回复 / 转发：纯前端拼出写信窗口的初始内容，发送仍走 Compose 的「预览 → 确认发送」两步。
import type { MessageDetail } from "./types";
import { L } from "./i18n";
import { fullTime, parseSender } from "./util";

export interface DraftInit {
  from?: string;
  to: string;
  cc: string;
  subject: string;
  body: string;
  /** 打开后光标落在哪里：回复落正文开头，转发落收件人 */
  focus: "to" | "body";
  mode: "new" | "reply" | "forward";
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

export function replyDraft(d: MessageDetail): DraftInit {
  const who = parseSender(d.sender);
  const quoted = textOf(d).split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
  return {
    from: d.account,
    to: who.addr,
    cc: "",
    subject: prefixed("Re", d.subject),
    body: L(`\n\n${fullTime(d.date)}，${who.name} 写道：\n${quoted}\n`, `\n\nOn ${fullTime(d.date)}, ${who.name} wrote:\n${quoted}\n`),
    focus: "body",
    mode: "reply",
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
  };
}
