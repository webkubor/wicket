// 浏览器预览（pnpm dev）里「已发送」的假数据：全部是虚构的人和地址，对应 fake-data.json 里的收件箱。
// 真数据走 `wicket replies --all --json`（scripts/wicket_replies.py）。

type SentMock = {
  account: string; uid: string; minutes_ago: number; to: string; subject: string; body: string;
  reply?: { uid: string; minutes_ago: number; sender: string; subject: string };
  agent?: { name: string; draft_id: string };
};

const SENT: SentMock[] = [
  { account: "sample65@gmail.com", uid: "s-3021", minutes_ago: 150, to: "李雷 <lilei@example.com>",
    subject: "Re: 周五技术分享的议题确认", body: "李雷你好，\n\n议题没问题，我讲 30 分钟，带一个现场演示。\n\n— Alex",
    reply: { uid: "48190", minutes_ago: 60, sender: "李雷 <lilei@example.com>", subject: "回复：周五技术分享的议题确认" } },
  { account: "sample65@163.com", uid: "s-0907", minutes_ago: 120, to: "张伟 <zhangwei@example.com>",
    subject: "回复：Wicket 绑定 163 邮箱时一直转圈", body: "张伟你好，\n\n163 需要先在网页版开启 IMAP 并生成授权码，用授权码代替登录密码绑定就行。\n\n— Alex",
    agent: { name: "codex", draft_id: "d_7a1c20" } },
  { account: "demo.work@gmail.com", uid: "s-1188", minutes_ago: 2700, to: "Linear <notifications@linear.app>, pm@example.com",
    subject: "Re: MAIL-42 被分配给你：桌面端三栏布局", body: "收到，本周内给出第一版。" },
  { account: "sample65@gmail.com", uid: "s-3022", minutes_ago: 30, to: "team@example.com",
    subject: "下周分享会场地安排", body: "各位好，\n\n场地定在三楼会议室，周五下午两点。\n\n— Alex" },
];

const PENDING = [
  { account: "sample65@163.com", minutes_ago: 8, to: "support-user@example.org", subject: "Re: 能否导出联系人？",
    agent: { name: "vex", draft_id: "d_3be901" } },
];

function iso(minutesAgo: number): string {
  const d = new Date(Date.now() - minutesAgo * 60_000);
  return `${new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 19)}+08:00`;
}

export function mockReplies(accounts: string[], limit: number) {
  const rows = [
    ...SENT.filter((s) => accounts.includes(s.account)).map((s, index) => ({
      account: s.account, channel: "imap", uid: s.uid, folder: "Sent Messages", index, date: iso(s.minutes_ago),
      subject: s.subject, to: s.to, sender: s.account, read: true,
      replied: !!s.reply, reply: s.reply ? { date: iso(s.reply.minutes_ago), sender: s.reply.sender, subject: s.reply.subject, uid: s.reply.uid, folder: "INBOX" } : null,
      agent: s.agent ? { ...s.agent, status: "sent" } : null, is_reply: /^(re|回复)[:：]/i.test(s.subject), source: "mailbox",
    })),
    ...PENDING.filter((p) => accounts.includes(p.account)).map((p) => ({
      account: p.account, channel: "gate", uid: null, folder: "", index: 0, date: iso(p.minutes_ago),
      subject: p.subject, to: p.to, sender: p.account, read: true, replied: null, reply: null,
      agent: { ...p.agent, status: "pending" }, is_reply: true, source: "gate",
    })),
  ];
  return rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}

/** 读已发送里的信、或对方的回信（收件箱里没有这封时找这里） */
export function mockSentMail(account: string, uid: string) {
  const s = SENT.find((x) => x.account === account && x.uid === uid);
  if (s) return { account, channel: "imap", uid, folder: "Sent Messages", subject: s.subject, sender: `Alex <${account}>`,
    to: s.to, cc: "", date: iso(s.minutes_ago), body: s.body, html: "", codes: [], attachments: [] };
  const r = SENT.find((x) => x.account === account && x.reply?.uid === uid)?.reply;
  if (r) return { account, channel: "imap", uid, folder: "INBOX", subject: r.subject, sender: r.sender, to: account, cc: "",
    date: iso(r.minutes_ago), body: "好的，那就这么定，周五见。", html: "", codes: [], attachments: [] };
  return null;
}
