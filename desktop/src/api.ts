import type { DownloadRecord, LibraryRow } from "./library";
// 所有数据都来自 `wicket <命令> --json`。桌面端走 Tauri 的 run_wicket，
// 普通浏览器里（pnpm dev）退回到内置 mock，方便看界面。
import type {
  Account, AccountAddResult, AgentlyLogin, AgentlyStatus, LarkConnect, LarkLogin, LarkStatus, Alias, AliasStatus, AliasSyncResult, AccountError, AccountRemoveResult, Provider, CodeMail, GateAudit, GateDraft, GateAgent, GateAgents, GateGrant, GateGrantInput, GateStatus,
  MessageDetail, MessageSummary, MyReply, Scope, SendResult, Stats, DiscoveredAccount, TotpAddResult, TotpCode, TotpCodeError,
  TotpItem, DigestState, DigestPatch, DigestConfig, DigestChannel, DigestChannelType, Digest, DigestRunResult,
  DigestHistoryEntry, DigestReport, DigestSkill, DigestSchedule, Contact, ContactFields, ContactDiscovery } from "./types";

import { recordCommand, setSubmitter } from "./feedback";

export interface SendExtras {
  in_reply_to?: string;
  references?: string;
  attachments?: { name: string; type: string; data: string }[];
}

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** stdin：交给子进程标准输入的内容（account add 的密码、totp add 的密钥/链接，都不能放进 args）。 */
async function run<T>(args: string[], stdin?: string): Promise<T> {
  let out: string;
  const started = performance.now();
  try {
    if (inTauri) {
      const { invoke } = await import("@tauri-apps/api/core");
      try {
        out = await invoke<string>("run_wicket", { args, stdin: stdin ?? null });
      } catch (e) {
        throw new Error(String(e));
      }
    } else {
      const { mockWicket } = await import("./mock");
      out = await mockWicket(args, stdin);
    }
  } catch (e) {
    recordCommand(args, false, performance.now() - started, (e as Error).message);
    throw e;
  }
  recordCommand(args, true, performance.now() - started);
  try {
    return JSON.parse(out) as T;
  } catch {
    throw new Error(`wicket 输出不是 JSON：${out.slice(0, 200)}`);
  }
}

/** 选中的邮件用 uid 定位（imap），没有 uid 时退回 index。 */
function target(m: { account: string; uid?: string | null; index?: number }): string[] {
  const t = ["--account", m.account];
  if (m.uid) t.push("--uid", m.uid);
  else t.push("--id", String(m.index ?? 0));
  return t;
}

const acct = (a?: string) => (a ? ["--account", a] : []);
const viaAlias = (a?: string) => (a ? ["--alias", a] : []);

export const wicket = {
  accounts: (local = false) => run<Account[]>(["accounts", "--json", ...(local ? ["--local-only"] : [])]),
  stats: (account?: string) => run<(Stats | AccountError)[]>(["stats", "--json", ...acct(account)]),
  /** alias：只看发给这个转发地址的信（`--alias`）。 */
  list: (account?: string, limit = 20, alias?: string) =>
    run<(MessageSummary | AccountError)[]>(["list", "--json", ...acct(account), ...viaAlias(alias), "--limit", String(limit)]),
  search: (query: string, scope: Scope, account?: string, limit = 30, alias?: string) =>
    run<(MessageSummary | AccountError)[]>([
      "search", "--json", "--query", query, "--scope", scope, ...acct(account), ...viaAlias(alias), "--limit", String(limit),
    ]),
  download: (mail: Pick<MessageDetail, "uid" | "account" | "folder">, id: string, name = "") =>
    run<DownloadRecord>(["read", "--json", ...target(mail), "--folder", mail.folder, "--attachment", id, "--original-name", name]),
  preview: (mail: Pick<MessageDetail, "uid" | "account" | "folder">, id: string, name: string) =>
    run<{ ok: boolean }>(["read", "--json", ...target(mail), "--folder", mail.folder, "--attachment", id, "--original-name", name, "--preview"]),
  previewDownload: (id: string) => run<{ ok: boolean }>(["library", "preview", "--id", id]),
  downloads: () => run<DownloadRecord[]>(["library", "downloads", "--json"]),
  clearDownloads: (ids: string[]) => run<{ removed: number; skipped: number }>(["library", "clear", "--json"], JSON.stringify(ids)),
  reveal: (id: string) => run(["library", "reveal", "--id", id]),
  files: (query: string, offset: number) => run<{items: LibraryRow[]; total: number}>(["library", "search", "--offset", String(offset)], query),
  scan: (account: string, restart: boolean) => run<{ more: boolean; scanned: number; changed: boolean }>(
    ["library", "scan", "--account", account, ...(restart ? ["--restart"] : [])]),
  read: (m: MessageSummary) => run<MessageDetail>(["read", "--json", ...target(m), "--folder", m.folder, "--index-attachments"]),
  mark: (m: MessageSummary, read: boolean) =>
    run<{ ok: boolean; read: boolean }>(["mark", "--json", ...target(m), "--folder", m.folder, read ? "--read" : "--unread"]),
  codes: (limit = 5) => run<(CodeMail | AccountError)[]>(["codes", "--json", "--limit", String(limit)]),
  /** 已发送：各账号发出去的信 + Agent 代发 / 待确认的草稿，is_reply 标出哪些是回信。 */
  sent: (limit = 400) => run<(MyReply | AccountError)[]>(["replies", "--json", "--all", "--limit", String(limit)]),
  /** extras：回的是哪封信、附件内容。只在真正发送时走标准输入，不进命令参数。 */
  send: (d: { from: string; to: string; cc: string; subject: string; body: string }, confirm: boolean, extras?: SendExtras) => {
    const args = ["send", "--json", "--from", d.from, "--to", d.to, "--subject", d.subject, "--body", d.body];
    if (d.cc.trim()) args.push("--cc", d.cc);
    if (!confirm) return run<SendResult>(args);
    args.push("--yes");
    if (!extras?.in_reply_to && !extras?.attachments?.length) return run<SendResult>(args);
    return run<SendResult>([...args, "--extras-stdin"], JSON.stringify(extras));
  },
};

type Ok = { ok: boolean };

/** Agent 授权层：`wicket gate <子命令> ... --json`，见 docs/agent-gate.md。 */
export const gate = {
  status: () => run<GateStatus>(["gate", "status", "--json"]),
  approve: (id: string, hours?: number) =>
    run<Ok & { grant: GateGrant }>(["gate", "approve", id, ...(hours ? ["--hours", String(hours)] : []), "--json"]),
  deny: (id: string) => run<Ok>(["gate", "deny", id, "--json"]),
  grant: (g: GateGrantInput) => {
    const args = ["gate", "grant", "--agent", g.agent, "--accounts", g.accounts.join(","), "--actions", g.actions.join(",")];
    if (g.hours) args.push("--hours", String(g.hours));
    if (g.sender) args.push("--sender", g.sender);
    if (g.subject) args.push("--subject", g.subject);
    if (g.recipient) args.push("--recipient", g.recipient);
    return run<Ok & { grant: GateGrant }>([...args, "--json"]);
  },
  revoke: (id: string) => run<Ok>(["gate", "revoke", id, "--json"]),
  grants: () => run<GateGrant[]>(["gate", "grants", "--json"]),
  sendDraft: (id: string) => run<Ok & { draft: GateDraft }>(["gate", "send-draft", id, "--json"]),
  rejectDraft: (id: string) => run<Ok>(["gate", "reject-draft", id, "--json"]),
  audit: (limit = 200) => run<GateAudit[]>(["gate", "audit", "--limit", String(limit), "--json"]),
  /** 本机 Agent 探测：哪些装了、接入了、被授权了。 */
  agents: () => run<GateAgents>(["gate", "agents", "--json"]),
  /** 把 wicket 写进这个 Agent 的 MCP 配置（会先留备份），重启它后生效。 */
  connect: (id: string) => run<Ok & { agent: GateAgent }>(["gate", "connect", "--agent", id, "--json"]),
  /** 从它的 MCP 配置里去掉 wicket（留备份），不撤销已有授权。 */
  disconnect: (id: string) => run<Ok & { agent: GateAgent }>(["gate", "disconnect", "--agent", id, "--json"]),
};

/** 绑定邮箱：`wicket account <子命令> --json`，见 docs/json-contract.md「account」。 */
export const account = {
  providers: () => run<Provider[]>(["account", "providers", "--json"]),
  discover: () => run<DiscoveredAccount[]>(["account", "discover", "--json"]),
  /** 密码只经 stdin 传给 wicket，不进命令参数。 */
  add: (email: string, password: string, provider?: string, display?: string) => {
    const args = ["account", "add", "--json", "--email", email];
    if (provider) args.push("--provider", provider);
    if (display?.trim()) args.push("--display", display.trim());
    return run<AccountAddResult>(args, `${password}\n`);
  },
  test: (email: string) => run<Ok>(["account", "test", "--json", "--email", email]),
  remove: (email: string) => run<AccountRemoveResult>(["account", "remove", "--json", "--email", email]),
  /** Agent Mail（QQ）：本机 agently-cli 装没装、登没登录。show：把之前移除（隐藏）的账号恢复显示。 */
  agentlyStatus: (show = false) => run<AgentlyStatus>(["account", "agently-status", "--json", ...(show ? ["--show"] : [])]),
  /** 后台启动 agently-cli 的登录，拿到授权链接就返回；之后轮询 agentlyStatus。 */
  agentlyLogin: () => run<AgentlyLogin>(["account", "agently-login", "--json"]),
  /** 只是让 Wicket 不再显示这个账号，不动 agently-cli 的登录态。 */
  agentlyLogout: () => run<Ok>(["account", "agently-logout", "--json"]),
  /** 飞书 / Lark 邮箱：本机 lark-cli 有哪些 profile，哪个已授权邮箱、哪个已接入。 */
  larkStatus: () => run<LarkStatus>(["account", "lark-status", "--json"]),
  /** 给某个 profile 发起邮箱授权（只要邮件权限），拿到授权链接就返回；之后轮询 larkStatus。 */
  larkVisibility: (profile: string, show: boolean) =>
    run<{ dismissed: boolean }>(["account", "lark-visibility", "--profile", profile, ...(show ? ["--show"] : []), "--json"]),
  larkSetup: (brand: "feishu" | "lark") =>
    run<{ profile: string; url: string }>(["account", "lark-setup", "--brand", brand, "--json"]),
  larkLogin: (profile: string) => run<LarkLogin>(["account", "lark-login", "--profile", profile, "--json"]),
  /** 已授权的 profile 接进 Wicket：查一次邮箱地址记下来。 */
  larkConnect: (profile: string) => run<LarkConnect>(["account", "lark-connect", "--profile", profile, "--json"]),
  /** 只是让 Wicket 不再显示，不动 lark-cli 的登录态。 */
  larkLogout: (profile: string) => run<Ok>(["account", "lark-logout", "--profile", profile, "--json"]),
};

/** 转发地址：`wicket alias <子命令> --json`，见 docs/agent-mail-and-aliases.md。Cloudflare Token 只经 stdin 传，读不回来。 */
export const alias = {
  status: () => run<AliasStatus>(["alias", "status", "--json"]),
  /** 后台启动 Cloudflare 浏览器授权，返回授权链接；之后轮询 status 等 wrangler.logged_in。 */
  login: () => run<{ ok: boolean; url: string }>(["alias", "login", "--json"]),
  /** wrangler：用已授权的 Cloudflare 账号连接（域名多时要 10–30 秒）；token：粘贴的只读 API 令牌，经 stdin 传。 */
  connect: (o: { wrangler: true } | { token: string }) =>
    "token" in o
      ? run<AliasSyncResult>(["alias", "connect", "--json"], `${o.token}\n`)
      : run<AliasSyncResult>(["alias", "connect", "--json", "--wrangler"]),
  sync: () => run<AliasSyncResult>(["alias", "sync", "--json"]),
  /** 只读本地文件，不联网。 */
  list: (account?: string) => run<Alias[]>(["alias", "list", "--json", ...acct(account)]),
  /** label 传空串清除显示名。 */
  label: (address: string, label: string) => run<Ok>(["alias", "label", "--json", "--address", address, "--label", label]),
  add: (address: string, target: string, label?: string) =>
    run<Ok>(["alias", "add", "--json", "--address", address, "--target", target, ...(label?.trim() ? ["--label", label.trim()] : [])]),
  remove: (address: string) => run<Ok>(["alias", "remove", "--json", "--address", address]),
  /** 删钥匙串里的 Token，已同步的列表保留。 */
  disconnect: () => run<Ok>(["alias", "disconnect", "--json"]),
};

/** 身份验证器：`wicket totp <子命令> --json`，见 docs/totp.md。界面只拿算好的动态码，拿不到密钥。 */
export const totp = {
  list: () => run<TotpItem[]>(["totp", "list", "--json"]),
  codes: (id?: string) => run<(TotpCode | TotpCodeError)[]>(["totp", "codes", "--json", ...(id ? ["--id", id] : [])]),
  /** input：otpauth:// 链接、otpauth-migration:// 链接或纯密钥，只经 stdin 传。纯密钥时 issuer 必填。 */
  add: (input: string, issuer?: string, account?: string) => {
    const args = ["totp", "add", "--json"];
    if (issuer?.trim()) args.push("--issuer", issuer.trim());
    if (account?.trim()) args.push("--account", account.trim());
    return run<TotpAddResult>(args, `${input}\n`);
  },
  rename: (id: string, issuer: string, account: string) =>
    run<Ok & { item: TotpItem }>(["totp", "rename", "--json", "--id", id, "--issuer", issuer, "--account", account]),
  remove: (id: string) => run<Ok>(["totp", "remove", "--json", "--id", id]),
  /** 填站点地址并从这个站点取图标；url 传空串 = 清掉。insecure：忽略证书错误（内网自签证书）。 */
  site: (id: string, url: string, insecure = false) =>
    run<Ok & { item: TotpItem }>(["totp", "site", "--json", "--id", id, "--url", url, ...(insecure ? ["--insecure"] : [])]),
  /** 自己选的图片，data: 链接经 stdin 传。 */
  icon: (id: string, dataUrl: string) => run<Ok & { item: TotpItem }>(["totp", "icon", "--json", "--id", id], dataUrl),
  iconClear: (id: string) => run<Ok & { item: TotpItem }>(["totp", "icon", "--json", "--id", id, "--clear"]),
};

/** 本机通讯录：`wicket contacts <子命令> --json`，见 docs/contacts.md。 */
export const contacts = {
  list: (query = "") => run<{ contacts: Contact[]; total: number }>(["contacts", "list", "--json", ...(query ? ["--query", query] : [])]),
  lookup: (emails: string[]) => run<{ found: Record<string, Contact | null> }>(["contacts", "lookup", "--json", "--email", emails.join(",")]),
  add: (fields: ContactFields) => run<Ok & { contact: Contact }>(["contacts", "add", "--json"], JSON.stringify(fields)),
  update: (id: string, fields: ContactFields) => run<Ok & { contact: Contact }>(["contacts", "update", "--json", "--id", id], JSON.stringify(fields)),
  remove: (id: string) => run<Ok>(["contacts", "remove", "--json", "--id", id]),
  /** 扫各邮箱最近的来信和已发送，列出常联系的人（不写入） */
  discover: () => run<ContactDiscovery>(["contacts", "discover", "--json"]),
  /** 发件方官网自己的图标（给头像用），本机缓存；值为 null 表示对方没有 */
  /** 发件人名单（默认 + 本机追加的合并结果），字段见 docs/sender-rules.md */
  senderRules: () => run<Record<string, unknown>>(["contacts", "sender-rules", "--json"]),
  logos: (domains: string[]) => run<{ logos: Record<string, string | null> }>(["contacts", "logos", "--json", "--domain", domains.join(",")]),
  import: (list: ContactFields[]) =>
    run<Ok & { added: Contact[]; skipped: { emails: string[] | null; reason: string }[] }>(["contacts", "import", "--json"], JSON.stringify({ contacts: list })),
};

/** 邮件日报与推送：`wicket digest <子命令> --json`，见 docs/digest.md。webhook 地址和密钥只经 stdin 传，读不回来。 */
export const digest = {
  config: () => run<DigestState>(["digest", "config", "--json"]),
  /** patch 是要改的部分，按层合并；channels 不能在这里改。 */
  set: (patch: DigestPatch) => run<Ok & { config: DigestConfig }>(["digest", "set", "--json"], JSON.stringify(patch)),
  channelAdd: (type: DigestChannelType, name: string, url: string, secret?: string) =>
    run<Ok & { channel: DigestChannel }>(
      ["digest", "channel-add", "--json", "--type", type, "--name", name],
      JSON.stringify(secret?.trim() ? { url, secret: secret.trim() } : { url }),
    ),
  /** 只改名字 / 开关时不传 stdin；给了 url 或 secret 才经 stdin 换地址。 */
  channelUpdate: (id: string, o: { name?: string; enabled?: boolean; url?: string; secret?: string }) => {
    const args = ["digest", "channel-update", "--json", "--id", id];
    if (o.name !== undefined) args.push("--name", o.name);
    if (o.enabled !== undefined) args.push("--enabled", String(o.enabled));
    const body: Record<string, string> = {};
    if (o.url) body.url = o.url;
    if (o.secret) body.secret = o.secret;
    return run<Ok & { channel: DigestChannel }>(args, Object.keys(body).length ? JSON.stringify(body) : undefined);
  },
  channelRemove: (id: string) => run<Ok>(["digest", "channel-remove", "--json", "--id", id]),
  channelTest: (id: string) =>
    run<Ok & { channel: string; detail: string }>(["digest", "channel-test", "--json", "--id", id]),
  preview: (hours?: number) =>
    run<{ digest: Digest }>(["digest", "preview", "--json", ...(hours ? ["--hours", String(hours)] : [])]),
  run: (o: { trigger?: "manual" | "daily"; noPush?: boolean } = {}) =>
    run<DigestRunResult>([
      "digest", "run", "--json", ...(o.trigger ? ["--trigger", o.trigger] : []), ...(o.noPush ? ["--no-push"] : []),
    ]),
  history: (limit = 20) => run<DigestHistoryEntry[]>(["digest", "history", "--json", "--limit", String(limit)]),
  report: (file: string) => run<DigestReport>(["digest", "report", "--json", "--file", file]),
  skill: () => run<DigestSkill>(["digest", "skill", "--json"]),
  /** 正文经 stdin 传，≤ 32 KB。 */
  skillSet: (markdown: string) => run<Ok & Partial<DigestSkill>>(["digest", "skill-set", "--json"], markdown),
  skillReset: () => run<Ok & Partial<DigestSkill>>(["digest", "skill-reset", "--json"]),
  /** 装 / 卸 launchd 任务（每 5 分钟 tick 一次）。 */
  schedule: (on: boolean) =>
    run<Ok & { schedule?: DigestSchedule }>(["digest", "schedule", "--json", on ? "--on" : "--off"]),
};

/**
 * 调系统截图让用户框选屏幕上的二维码，返回 PNG 的 Base64；用户按 Esc 取消时返回 null。
 * 浏览器预览里没有这个能力，抛错让界面提示改用粘贴或选图。
 */
export async function captureQr(): Promise<string | null> {
  if (!inTauri) throw new Error("浏览器预览里不能截屏，请粘贴截图或选择图片");
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    return await invoke<string | null>("capture_qr");
  } catch (e) {
    throw new Error(String(e));
  }
}

/** 一键截图：把 Wicket 当前界面存到 ~/Pictures/Wicket，返回完整路径；没拍到返回 null。只有桌面版能用。 */
export async function saveScreenshot(): Promise<string | null> {
  if (!inTauri) throw new Error("浏览器预览里不能截图，请用桌面版");
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    return await invoke<string | null>("save_screenshot");
  } catch (e) {
    throw new Error(String(e));
  }
}

/** 在系统浏览器里打开链接，只放行 https。 */
export async function openExternal(url: string): Promise<void> {
  if (!/^https:\/\//i.test(url)) throw new Error(`只能打开 https 链接：${url}`);
  if (inTauri) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/** 开发测试用的临时收件箱：`wicket testmail <子命令> --json`，见 docs/testmail.md。 */
export interface TestProvider { id: string; name: string; domains: string[]; readable: boolean; public: boolean; retention_days: number | null; web: string; summary: string }
export interface TestAddress { address: string; provider: string; provider_name: string; readable: boolean; public: boolean; retention_days: number | null; web_url: string; created_at: string | null }
export interface TestMessage { id: string; sender: string; subject: string; date: string; codes: string[]; /** 读过正文（验证码可信）；false = 只看了主题 */ checked: boolean }
export interface TestInbox extends TestAddress { total: number; messages: TestMessage[] }
export interface TestMessageFull extends TestMessage { to: string; body: string; html: string }
export const testmail = {
  providers: () => run<{ providers: TestProvider[]; errors: unknown[] }>(["testmail", "providers", "--json"]),
  addresses: () => run<{ addresses: TestAddress[] }>(["testmail", "addresses", "--json"]),
  create: (provider: string, name = "") => run<TestAddress>(["testmail", "new", "--json", "--provider", provider, ...(name ? ["--name", name] : [])]),
  inbox: (address: string) => run<TestInbox>(["testmail", "inbox", "--json", "--address", address]),
  read: (address: string, id: string) => run<TestMessageFull>(["testmail", "read", "--json", "--address", address, "--id", id]),
  forget: (address: string) => run<Ok>(["testmail", "forget", "--json", "--address", address]),
};

/** 本机问题反馈收件箱：`wicket feedback <子命令> --json`，见 docs/feedback.md。 */
export const feedback = {
  add: (report: unknown, screenshot: string | null) =>
    run<Ok & { id: string; dir: string; screenshot: boolean }>(["feedback", "add", "--json", ...(screenshot ? ["--screenshot", screenshot] : [])], JSON.stringify(report)),
};

setSubmitter({
  async capture() {
    if (!inTauri) return null;
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string | null>("feedback_capture");
  },
  async env() {
    if (!inTauri) return { app: "browser-preview" };
    const { invoke } = await import("@tauri-apps/api/core");
    const { getVersion } = await import("@tauri-apps/api/app");
    const [app, diag] = await Promise.all([getVersion().catch(() => ""), invoke<Record<string, unknown>>("diag_info").catch(() => ({}))]);
    return { app, ...diag };
  },
  add: (report, screenshot) => feedback.add(report, screenshot),
  haptic() {
    if (inTauri) import("@tauri-apps/api/core").then(({ invoke }) => invoke("haptic")).catch(() => {});
  },
});

/** 发一条系统通知。第一次会触发 macOS 的「允许通知」询问；用户拒绝了就返回 false，不再打扰。 */
export const nativeMac = inTauri && /Macintosh|Mac OS X/.test(navigator.userAgent);

async function macNotification(notice: [string, string, string] | null) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<boolean>("mail_notification", { notice });
}

export async function systemNotify(title: string, body: string, id?: string): Promise<boolean> {
  if (nativeMac) return macNotification([id ?? crypto.randomUUID(), title, body]);
  if (!inTauri) {
    if (typeof Notification === "undefined") return false;
    if (Notification.permission === "default") await Notification.requestPermission();
    if (Notification.permission !== "granted") return false;
    new Notification(title, { body });
    return true;
  }
  const n = await import("@tauri-apps/plugin-notification");
  let ok = await n.isPermissionGranted();
  if (!ok) ok = (await n.requestPermission()) === "granted";
  if (ok) n.sendNotification({ title, body });
  return ok;
}

/** 提前问一次通知权限（macOS 只会弹一次），免得第一封新信到了才弹询问、那封信的通知丢掉。 */
export async function ensureNotifyPermission(): Promise<boolean> {
  if (nativeMac) return macNotification(null);
  if (!inTauri) return typeof Notification !== "undefined" && Notification.permission === "granted";
  const n = await import("@tauri-apps/plugin-notification");
  if (await n.isPermissionGranted()) return true;
  return (await n.requestPermission()) === "granted";
}
