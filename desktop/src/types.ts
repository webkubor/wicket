// 与 docs/json-contract.md 对应的数据结构。

export interface Account {
  display_email?: string;
  key: string;
  email: string;
  display: string;
  kind: string;
  channel: "imap" | "mail" | "web" | string;
  provider: string;
  gmail: boolean;
  enabled: boolean;
  server?: string;
  port?: number | null;
  /** 飞书 / Lark 账号对应的 lark-cli profile */
  lark_profile?: string;
}

/** Agent Mail（QQ）账号：登录态在 agently-cli 里，不能标已读 / 未读，也没有密码可换。 */
export const isAgently = (a: { channel?: string; kind?: string } | null | undefined) =>
  !!a && (a.channel === "agently" || a.kind === "agently");

/** 飞书 / Lark 企业邮箱账号：登录态在 lark-cli 里，没有密码可换；provider 是 feishu（国内）或 lark（海外）。 */
export const isLark = (a: { channel?: string; kind?: string } | null | undefined) =>
  !!a && (a.channel === "lark" || a.kind === "lark");

/** 不填密码、在浏览器里授权的账号（Agent Mail、飞书 / Lark） */
export const isCliMail = (a: { channel?: string; kind?: string } | null | undefined) => isAgently(a) || isLark(a);

/** `account lark-status` 里的一个 lark-cli profile */
export interface LarkProfile {
  display_email?: string;
  send_as_aliases?: string[];
  profile: string;
  brand: "feishu" | "lark";
  /** 飞书邮箱 / Lark Mail */
  label: string;
  user: string;
  /** 没有用户身份（只是机器人应用）的 profile，界面上不列 */
  has_user: boolean;
  active: boolean;
  signed_in: boolean;
  /** 已授权读邮件 */
  mail_ready: boolean;
  missing_scopes: string[];
  email: string;
  /** 已经接进 Wicket */
  connected: boolean;
  /** 授权了，但这个账号没有邮箱地址（公司还没给开） */
  no_mailbox: boolean;
  dismissed?: boolean;
  /** 公司应用的邮件权限还在等管理员审核 */
  pending_review: boolean;
  /** 审核进度页（开放平台） */
  review_url: string;
  /** 管理后台、邮箱产品页 */
  links: { admin: string; mail: string };
  error?: string;
}

/** `account lark-status`：本机 lark-cli 装没装、有哪些 profile */
export interface LarkStatus {
  installed: boolean;
  version: string;
  profiles: LarkProfile[];
  error: string;
  install_hint: string;
}

export interface LarkLogin {
  ok: boolean;
  profile: string;
  url: string;
}

export interface LarkConnect {
  ok: boolean;
  profile: string;
  email: string;
  brand: "feishu" | "lark";
  label: string;
}

/** `account agently-status`：本机 agently-cli 的安装和登录情况。 */
export interface AgentlyStatus {
  installed: boolean;
  version: string;
  logged_in: boolean;
  email: string;
  aliases: string[];
  /** 没登录 / 登录过期的原因 */
  error: string;
  /** 没装时给用户看的安装命令 */
  install_hint: string;
}

/** `account agently-login`：授权链接，原样交给系统浏览器。 */
export interface AgentlyLogin {
  ok: boolean;
  url: string;
  log: string;
}

// ---------- 转发地址（Cloudflare Email Routing），对应 docs/agent-mail-and-aliases.md ----------

export interface Alias {
  /** catch-all 是 `*@域名` */
  address: string;
  zone: string;
  /** 转发到的邮箱 */
  target: string;
  action: string;
  enabled: boolean;
  catch_all: boolean;
  /** 显示名，空串表示没起 */
  label: string;
  /** manual = 手动登记的，可以在界面里删 */
  source?: "manual" | string;
}

export interface AliasStatus {
  connected: boolean;
  /** 连接方式：wrangler = Cloudflare 账号授权，token = 粘贴的 API 令牌，空串 = 没连接 */
  auth?: "wrangler" | "token" | "" | string;
  synced_at?: string | null;
  count: number;
  zones: string[];
  /** Cloudflare 官方命令行 wrangler 的安装 / 授权情况 */
  wrangler?: { installed: boolean; logged_in: boolean; install_hint: string };
}

export interface AliasSkipped {
  address: string;
  reason: string;
}

export interface AliasSyncResult {
  ok: boolean;
  synced_at: string;
  aliases: Alias[];
  skipped: AliasSkipped[];
}

/** `account providers`：可绑定的邮箱服务商，以及获取密码的步骤。 */
export interface Provider {
  id: string;
  label: string;
  domains: string[];
  /** 这家服务商对「给第三方 App 用的密码」的叫法，如「应用专用密码」「客户端授权码」 */
  password_label: string;
  help_url: string;
  steps: string[];
}

export interface AccountAddResult {
  ok: boolean;
  /** false：这个邮箱本来就有，这次是更新密码 */
  created: boolean;
  account: Account;
}

export interface AccountRemoveResult {
  ok: boolean;
  /** 密码在 kyvault 里的位置，移除后仍保留 */
  secret: string;
}

/** 多账号命令里单个账号失败时放进数组的元素。 */
export interface AccountError {
  account: string;
  error: string;
  /** login = 密码失效或被撤销，界面给「更换密码」；Agent Mail 账号是登录过期，给「重新登录」 */
  reason?: "login";
}

export interface MessageSummary {
  account: string;
  channel: string;
  index: number;
  uid?: string | null;
  date: string;
  sender: string;
  subject: string;
  read: boolean | null;
  folder: string;
  /** 收件人地址，逗号分隔（imap 通道） */
  to?: string;
  /** 这封信经哪个转发地址来的；不是转发来的是空串 */
  alias?: string;
}

export interface MessageDetail {
  attachments?: { id: string; filename: string }[];
  account: string;
  channel: string;
  uid?: string | null;
  folder: string;
  subject: string;
  sender: string;
  to: string;
  cc: string;
  date: string;
  body: string;
  html: string;
  codes: string[];
  alias?: string;
  /** 对方指定的回信地址（Reply-To），没有就是空 */
  reply_to?: string;
  /** 这封信和它所在邮件串的编号，回信时带上，对方那边才会归到同一串 */
  message_id?: string;
  references?: string;
}

export interface Stats {
  account: string;
  channel: string;
  folder: string;
  total: number | null;
  unread: number | null;
  /** Agent Mail：未读最多数到 50，true 表示还有更多 */
  unread_capped?: boolean;
}

export interface CodeMail {
  account: string;
  uid?: string | null;
  date: string;
  sender: string;
  subject: string;
  codes: string[];
}

/** `wicket replies --all --json` 的一行：我发出去的信，见 scripts/wicket_replies.py。 */
export interface MyReply {
  account: string;
  /** imap / lark / agently；只在 Agent 授权层草稿里的是 gate */
  channel: string;
  /** 邮箱里的邮件号；只在草稿记录里的（待确认、或已发出但邮箱已发送里没找到）是 null，打不开正文 */
  uid: string | null;
  folder: string;
  index: number;
  date: string;
  subject: string;
  to: string;
  sender: string;
  read: boolean;
  /** 对方在这封之后回没回；草稿还没发出时是 null */
  replied: boolean | null;
  /** 对方最早的一封回信 */
  reply: { date: string; sender: string; subject: string; uid?: string | null; folder?: string | null } | null;
  /** Agent 经授权层代发的记录 */
  agent: { name: string; draft_id: string; status: "sent" | "pending" | "failed" } | null;
  /** 是回信还是新写的信 */
  is_reply: boolean;
  source: "mailbox" | "gate";
}

export interface SendResult {
  ok: boolean;
  preview?: boolean;
  [key: string]: unknown;
}

export type Scope = "subject" | "sender" | "body";

export function isAccountError(x: unknown): x is AccountError {
  return typeof x === "object" && x !== null && "error" in x && "account" in x;
}

/** 左侧栏当前选中的视图。 */
export type View =
  | { kind: "library"; tab: "favorites" | "files" }
  | { kind: "all" }
  | { kind: "account"; account: string }
  /** 只看发给某个转发地址的信；account 是它转发到的邮箱 */
  | { kind: "alias"; address: string; account: string }
  /** 临时测试邮箱（Catchmail 等） */
  | { kind: "testmail"; address: string }
  | { kind: "codes" }
  | { kind: "replies" }
  | { kind: "gate" }
  | { kind: "totp" }
  | { kind: "digest" }
  | { kind: "contacts" };

/** 通讯录里的一个人，见 docs/contacts.md。只存在本机。 */
export interface Contact {
  id: string;
  name: string;
  /** 小写裸地址，一个地址只属于一个人 */
  emails: string[];
  phone: string;
  wechat: string;
  company: string;
  note: string;
  created_at: string;
  updated_at: string;
}
export type ContactFields = Partial<Pick<Contact, "name" | "emails" | "phone" | "wechat" | "company" | "note">>;

/** `wicket contacts discover`：从最近来信和已发送里找出来的常联系的人 */
export interface ContactCandidate {
  email: string;
  name: string;
  /** 已发送里发给他的封数 */
  sent: number;
  /** 收件箱里他来信的封数 */
  received: number;
  last: string;
  /** 建议默认勾上：发过信给他，或来信多、不像群发 */
  recommended: boolean;
  saved: boolean;
}
export interface ContactDiscovery {
  candidates: ContactCandidate[];
  saved_already: number;
  scanned: { account: string; messages: number; sent_folder: string | null }[];
  errors: { account: string; error: string }[];
  skipped: { account: string; reason: string }[];
}

// ---------- Agent 授权层，对应 docs/agent-gate.md ----------

export type GateAction = "read" | "mark" | "draft" | "send";

export interface GateFilter {
  sender: string;
  subject: string;
  /** 收件地址（包含匹配）；旧数据没有这一项 */
  recipient?: string;
}

/** Agent 提交的申请。accounts 里的 "*" 表示全部账号。 */
export interface GateRequest {
  id: string;
  agent: string;
  accounts: string[];
  actions: GateAction[];
  filter: GateFilter;
  hours: number;
  reason: string;
  created: string;
  status: "pending" | "approved" | "denied";
  decided: string | null;
  grant_id: string | null;
}

export interface GateGrant {
  id: string;
  agent: string;
  accounts: string[];
  actions: GateAction[];
  filter: GateFilter;
  created: string;
  expires: string;
  revoked: string | null;
  status: "active" | "expired" | "revoked";
  request_id: string | null;
}

/** Agent 写好、等你确认才发的草稿。 */
export interface GateDraft {
  id: string;
  agent: string;
  from: string;
  to: string;
  cc: string;
  subject: string;
  body: string;
  created: string;
  status: "pending" | "sent" | "rejected" | "failed";
  decided: string | null;
  error: string | null;
  /** 谁点的发送："user" 是你本人，Agent 名字表示它凭「直接发信」授权自己发的。 */
  sent_by?: string;
}

export type GateDecision = "allow" | "deny" | "pending" | "error";

export interface GateAudit {
  ts: string;
  agent: string;
  tool: string;
  account: string;
  target: string;
  decision: GateDecision;
  grant_id: string | null;
  detail: string;
}

export interface GateStatus {
  requests: GateRequest[];
  grants: GateGrant[];
  drafts: GateDraft[];
  /** 已发出的信，新的在前（最近 50 封）。旧版 wicket 没有这个字段。 */
  sent?: GateDraft[];
  audit: GateAudit[];
}

export interface GateGrantInput {
  agent: string;
  accounts: string[];
  actions: GateAction[];
  hours?: number;
  sender?: string;
  subject?: string;
  recipient?: string;
}

/** `gate agents` 里一个 Agent 的状态，优先级 pending > authorized > connected > not_connected > not_installed。 */
export type GateAgentStatus = "pending" | "authorized" | "connected" | "not_connected" | "not_installed";

/** `gate agents`：本机 Agent 探测结果，见 docs/agent-gate.md「本机 Agent 探测」。 */
export interface GateAgent {
  id: string;
  label: string;
  /** others 里的元素没有探测信息，是 null */
  installed: boolean | null;
  connected: boolean | null;
  /** 它在 `wicket mcp --agent` 里用的名字，授权按这个名字绑定 */
  agent_names: string[];
  config_path: string | null;
  status: GateAgentStatus;
  grants: GateGrant[];
  pending: GateRequest[];
  last_used: string | null;
  error: string | null;
}

export interface GateAgents {
  agents: GateAgent[];
  /** 配置里找不到、但有授权 / 申请 / 调用记录的名字 */
  others: GateAgent[];
}

/** `wicket account discover`：本机其他邮件 App 里登录过的邮箱地址。 */
export interface DiscoveredAccount {
  email: string;
  provider: string | null;
  source: string;
  bound: boolean;
}

// ---------- 身份验证器（动态码），对应 docs/totp.md ----------

/** `totp list`：条目信息，不含密钥。 */
export interface TotpItem {
  id: string;
  issuer: string;
  account: string;
  digits: number;
  period: number;
  algorithm: string;
  added: string;
  /** 用户填的站点地址；没填是空串。 */
  site?: string;
  /** 图标（data: 链接）；没有就是空串，界面退回首字母圆标。 */
  icon?: string;
  /** 图标来源：site = 从站点取的，manual = 用户自己选的图片。 */
  icon_source?: "site" | "manual" | "";
}

/** `totp codes` 的一个元素：当前码、下一个周期的码，以及当前码失效的 Unix 秒。 */
export interface TotpCode {
  id: string;
  code: string;
  next: string;
  period: number;
  expires_at: number;
}

/** 某个条目的钥匙串读不到时，codes 里放这个。 */
export interface TotpCodeError {
  id: string;
  error: string;
}

export interface TotpAddResult {
  ok: boolean;
  added: TotpItem[];
  skipped: { label: string; reason: string }[];
}

export function isTotpError(x: TotpCode | TotpCodeError): x is TotpCodeError {
  return "error" in x;
}

// ---------- 邮件日报与推送，对应 docs/digest.md ----------

export type DigestChannelType = "feishu" | "wecom";

/** 推送渠道。webhook 地址和签名密钥只在钥匙串里，CLI 从不返回。 */
export interface DigestChannel {
  id: string;
  type: DigestChannelType;
  name: string;
  enabled: boolean;
  /** 飞书开了签名校验 */
  signed: boolean;
}

export interface DigestTrigger {
  enabled: boolean;
  push: boolean;
}

export interface DigestDailyTrigger extends DigestTrigger {
  /** HH:MM */
  time: string;
  /** 1=周一 … 7=周日 */
  weekdays: number[];
}

export interface DigestFocus {
  vip_senders: string[];
  keywords: string[];
  mute_senders: string[];
}

export type DigestSummarizerMode = "builtin" | "agent";

export interface DigestSummarizer {
  mode: DigestSummarizerMode;
  /** claude-code / codex / custom */
  agent: string;
  /** agent = custom 时执行的命令 */
  command: string;
  timeout: number;
}

export interface DigestConfig {
  version: number;
  /** ["*"] = 全部邮箱 */
  accounts: string[];
  window_hours: number;
  per_account: number;
  focus: DigestFocus;
  summarizer: DigestSummarizer;
  triggers: { daily: DigestDailyTrigger; new_mail: DigestTrigger; agent_submit: DigestTrigger };
  push: { enabled: boolean };
  channels: DigestChannel[];
}

type DeepPartial<T> = { [K in keyof T]?: T[K] extends unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** `digest set` 的 stdin：按层合并的部分配置，不能带 channels。 */
export type DigestPatch = DeepPartial<Omit<DigestConfig, "channels" | "version">>;

export interface DigestStats {
  total: number;
  focus: number;
  accounts: number;
  codes: number;
  muted: number;
}

export interface Digest {
  title: string;
  markdown: string;
  /** builtin 或 Agent 名 */
  generated_by: string;
  generated_at: string;
  window_hours: number;
  stats: DigestStats;
  /** Agent 失败退回内置规则之类的说明，平时为空 */
  note: string;
}

export interface DigestPushResult {
  channel: string;
  name: string;
  ok: boolean;
  detail: string;
}

export interface DigestRunResult {
  ok: boolean;
  digest: Digest;
  pushed: DigestPushResult[];
  /** pushed 为空时说明原因 */
  push_skipped?: string;
}

export type DigestTriggerKind = "manual" | "daily" | "new_mail" | "agent_submit" | string;

export interface DigestHistoryEntry {
  at: string;
  trigger: DigestTriggerKind;
  title: string;
  generated_by: string;
  note: string;
  stats: DigestStats;
  pushed: DigestPushResult[];
  file: string;
}

export interface DigestSchedule {
  installed: boolean;
  loaded: boolean;
  plist: string;
}

export interface DigestAgentOption {
  id: string;
  label: string;
  available: boolean;
}

/** `digest config`：配置 + 后台任务 + skill 来源 + 可用 Agent + 最近一次运行。 */
export interface DigestState {
  config: DigestConfig;
  schedule: DigestSchedule;
  skill: { source: "default" | "custom"; path: string; custom_path: string };
  agents: DigestAgentOption[];
  last_run: DigestHistoryEntry | null;
}

/** `digest report`：一份存档日报的正文 */
export interface DigestReport {
  file: string;
  title: string;
  markdown: string;
}

export interface DigestSkill {
  source: "default" | "custom";
  markdown: string;
}
