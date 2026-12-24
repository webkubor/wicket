// 浏览器预览用的 mock，行为对齐 dev/fake-wicket，数据来自同一份 fake-data.json。
// 地址参数：?fail=<命令> 让该命令失败（gate 的子命令如 send-draft 也可以单独指定）；
// ?late=<秒> 改「中途新申请」出现的时间（默认取 fake-data.json 里的 appear_after_seconds）。
// ?accounts=0 从「一个账号都没有」开始；?login=<秒> 改添加/验证邮箱的模拟耗时（默认 2 秒）；
// ?fail=test 只让「重新验证」失败。添加邮箱时密码填 wrong 会登录失败。
// 身份验证器：?totp=0 从空开始；?totpfail=<条目 id 或服务名> 让这一条读不到（看卡片错误态）；
// ?fail=totp 让所有 totp 命令失败，?fail=totp-rename 之类只让一个子命令失败。添加时密钥填 bad 会报错。动态码用真实算法基于假密钥算。
// 邮件日报：?fail=digest 让所有 digest 命令失败，?fail=digest-channel-test 之类只让一个子命令失败；
// 渠道名里带「坏」时测试推送失败；?digest=0 从「没有渠道、全部关着」开始。
// ?redact=1 默认打码（逻辑在 src/redact.ts）。
// 通讯录：?contacts=0 从空通讯录开始；?fail=contacts 让所有 contacts 命令失败（逻辑在 src/mockContacts.ts）。
// Agent Mail：?agently=0 本机没装 agently-cli；?agently=login 装了没登录；?agently=capped 未读封顶（50+）；
// ?agentlylogin=<秒> 改「扫码」到登录成功的时间（默认取 fake-data.json 的 login_seconds，填 never 永不成功，看 2 分钟超时）；
// ?authfail=<Agent Mail 地址> 看「登录过期 → 重新登录」。
// 转发地址：?alias=0 没连 Cloudflare、一条都没有，但 wrangler 已授权（点一下就能连）；?alias=login wrangler 没授权（走浏览器授权）；
// ?alias=nowrangler 本机没装 wrangler；?aliaslogin=<秒> 改授权完成的时间（默认 6，填 never 看 2 分钟超时）；
// 改用 API 令牌时 Token 填 bad / noperm 会失败；
// ?fail=alias 让所有 alias 命令失败，?fail=alias-sync 之类只让一个子命令失败。
import data from "../dev/fake-data.json";
import { ContactsFail, handleContacts } from "./mockContacts";
import { handleTestmail } from "./mockTestmail";
import { mockReplies, mockSentMail } from "./mockReplies";
import type {
  Account, Alias, GateAgent, GateAgents, GateAgentStatus, GateAudit, GateDraft, GateGrant, GateRequest, GateStatus, Provider, TotpCode, TotpCodeError, TotpItem,
  Digest, DigestConfig, DigestHistoryEntry, DigestPushResult, DigestSchedule, DigestState,
} from "./types";

type FakeMsg = (typeof data.messages)[number] & { date?: string; alias?: string };

const readState = new Map<string, boolean>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Fail extends Error {}

function iso(minutesAgo: number): string {
  const d = new Date(Date.now() - minutesAgo * 60_000);
  const tz = new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 19);
  return `${tz}+08:00`;
}

function messages(): FakeMsg[] {
  return data.messages.map((m) => ({
    ...m,
    read: readState.get(`${m.account}:${m.uid}`) ?? m.read,
    date: iso(m.minutes_ago),
  }));
}

function opt(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

// ---------- account：绑定的邮箱，内存里增删 ----------
type FakeAccount = Account & { total: number | null };
const params = () => new URLSearchParams(location.search);
let accountList: FakeAccount[] | null = null;
/** 用密码绑定的邮箱（imap） */
const boundNow = (): FakeAccount[] =>
  (accountList ??= params().get("accounts") === "0" ? [] : data.accounts.map((a) => ({ ...a })));
/** accounts 命令看到的全部账号：绑定的邮箱 + 登录着且没被隐藏的 Agent Mail */
function accountsNow(): FakeAccount[] {
  const s = agentlyNow();
  const base = s.loggedIn && !s.hidden ? [...boundNow(), { ...data.agently.account, total: null }] : boundNow();
  return [...base, ...larkAccounts()];
}

// ---------- 飞书 / Lark 邮箱（lark-cli）：?lark=0 没装；profile 状态放内存，点「授权邮箱」3 秒后算授权完成 ----------
type LarkMock = { profile: string; brand: "feishu" | "lark"; user: string; email: string; ready: boolean; signed: boolean;
  connected: boolean; loginAt: number; dismissed?: boolean; noMailbox?: boolean; tried?: boolean; review?: boolean };
let larkState: LarkMock[] | null = null;
function larkNow(): LarkMock[] {
  larkState ??= [
    { profile: "cn-corp", brand: "feishu", user: "张三", email: "zhangsan@corp.example.cn", ready: true, signed: true, connected: params().get("lark") === "connected", loginAt: 0 },
    { profile: "global-corp", brand: "lark", user: "zhang", email: "zhang@corp.example.com", ready: false, signed: true, connected: false, loginAt: 0 },
    { profile: "old-team", brand: "feishu", user: "张三", email: "zs@old.example.cn", ready: false, signed: false, connected: false, loginAt: 0, review: true },
    { profile: "personal", brand: "feishu", user: "张三", email: "", ready: true, signed: true, connected: false, loginAt: 0, noMailbox: true },
  ];
  for (const p of larkState) {
    if (!p.loginAt || Date.now() - p.loginAt < 3000) continue;
    // review：点了同意但公司应用的权限要管理员审核，授权不会完成
    Object.assign(p, p.review ? { loginAt: 0, tried: true } : { ready: true, signed: true, loginAt: 0 });
  }
  return larkState;
}
const larkLabel = (b: string) => (b === "lark" ? "Lark Mail" : "飞书邮箱");
function larkAccounts(): FakeAccount[] {
  return larkNow().filter((p) => p.connected).map((p) => ({
    key: p.email, email: p.email, display: larkLabel(p.brand), kind: "lark", channel: "lark", provider: p.brand,
    gmail: false, enabled: true, server: null as unknown as string, port: null, lark_profile: p.profile, total: null,
  }) as FakeAccount);
}
function larkProfile(args: string[]): LarkMock {
  const name = args[args.indexOf("--profile") + 1];
  const p = larkNow().find((x) => x.profile === name);
  if (!p) throw new Fail(`lark-cli 里没有叫 ${name} 的 profile`);
  return p;
}

// ---------- Agent Mail（agently-cli）：安装 / 登录状态放内存 ----------
const AGENTLY = data.agently.account.key;
type Agently = { installed: boolean; loggedIn: boolean; expired: boolean; hidden: boolean; loginAt: number };
let agentlyState: Agently | null = null;
function agentlyNow(): Agently {
  if (!agentlyState) {
    const mode = params().get("agently");
    const expired = params().get("authfail") === AGENTLY;
    agentlyState = { installed: mode !== "0", expired, hidden: false, loginAt: 0,
      loggedIn: expired || (mode !== "0" && mode !== "login" && (mode !== null || params().get("accounts") !== "0")) };
  }
  const s = agentlyState;
  // 点了「扫码登录」之后过 login_seconds 秒算授权完成
  const wait = Number(params().get("agentlylogin") ?? data.agently.login_seconds);
  if (s.loginAt && Date.now() - s.loginAt >= wait * 1000) Object.assign(s, { loggedIn: true, expired: false, hidden: false, loginAt: 0 });
  return s;
}

// ---------- 转发地址：连接状态和列表放内存 ----------
type AliasMock = { connected: boolean; auth: string; synced_at: string | null; items: Alias[];
  wrangler: { installed: boolean; logged_in: boolean }; loginAt: number };
let aliasState: AliasMock | null = null;
function aliasNow(): AliasMock {
  if (!aliasState) {
    const mode = params().get("alias");
    const off = mode === "0" || mode === "login" || mode === "nowrangler";
    aliasState = { connected: !off, auth: off ? "" : "wrangler", synced_at: off ? null : iso(35), loginAt: 0,
      items: off ? [] : data.aliases.items.map((a) => ({ ...a })),
      wrangler: { installed: mode !== "nowrangler", logged_in: mode !== "login" && mode !== "nowrangler" } };
  }
  const st = aliasState;
  // 点了「用 Cloudflare 账号授权」之后过几秒算在浏览器里点了「允许」
  if (st.loginAt && Date.now() - st.loginAt >= Number(params().get("aliaslogin") ?? 6) * 1000) {
    st.wrangler.logged_in = true;
    st.loginAt = 0;
  }
  return st;
}
/** 这封信算不算经转发地址来的：收件地址在列表里（或落在 catch-all 的域名下）才算 */
function aliasOf(m: FakeMsg): string {
  const a = m.alias;
  if (!a) return "";
  return aliasNow().items.some((x) => x.enabled && (x.address === a || (x.catch_all && a.endsWith(x.address.slice(1))))) ? a : "";
}
/** --alias 过滤：`*@域名` 只留命中 catch-all 的（没有专门规则的地址） */
function viaAlias(m: FakeMsg, via: string): boolean {
  const a = aliasOf(m);
  if (!a) return false;
  if (via.startsWith("*@")) return a.endsWith(via.slice(1)) && !aliasNow().items.some((x) => !x.catch_all && x.address === a);
  return a === via.toLowerCase();
}
const aliasTarget = (via?: string) => (via ? aliasNow().items.find((x) => x.address === via.toLowerCase())?.target : undefined);

function keys(account?: string): string[] {
  const all = accountsNow().map((a) => a.key);
  if (!account) return all;
  if (!all.includes(account)) throw new Fail(`找不到账号 ${account}`);
  return [account];
}

function of(key: string): FakeMsg[] {
  return messages().filter((m) => m.account === key).sort((a, b) => a.minutes_ago - b.minutes_ago);
}

function summary(m: FakeMsg, index: number) {
  const row = { account: m.account, channel: "imap", index, uid: m.uid, date: m.date, sender: m.sender,
    subject: m.subject, read: m.read, folder: "INBOX" };
  // Agent Mail 的行没有 to / alias，body 是摘要
  return m.account === AGENTLY ? { ...row, channel: "agently", body: m.body.slice(0, 80) } : { ...row, to: m.to, alias: aliasOf(m) };
}

const byDate = <T extends { date?: string }>(xs: T[]) =>
  xs.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

function find(args: string[]): FakeMsg {
  const account = opt(args, "--account");
  const ms = of(keys(account)[0]);
  const uid = opt(args, "--uid");
  const m = uid ? ms.find((x) => x.uid === uid) : ms[Number(opt(args, "--id") ?? -1)];
  if (!m) throw new Fail(`${account} 里没有这封邮件`);
  return m;
}

function providerFor(email: string, id?: string) {
  if (id) {
    const p = data.providers.find((x) => x.id === id);
    if (!p) throw new Fail(`不认识的服务商：${id}`);
    return p;
  }
  const domain = email.split("@").pop()!.toLowerCase();
  const p = data.providers.find((x) => x.domains.includes(domain));
  if (!p) throw new Fail(`认不出 ${domain} 是哪家的邮箱，请用 --provider 指定`);
  return p;
}

async function fakeLogin(p: (typeof data.providers)[number], password: string) {
  await sleep(Number(params().get("login") ?? 2) * 1000);
  if (password === "wrong") {
    const host = ({ gmail: "imap.gmail.com", qq: "imap.qq.com" } as Record<string, string>)[p.id] ?? `imap.${p.id}.com`;
    throw new Fail(`登录 ${host} 失败：用户名或密码不对。${p.fail_hint}`);
  }
}

function existing(email: string | undefined): FakeAccount {
  const a = accountsNow().find((x) => x.key === email);
  if (!a) throw new Fail(`找不到账号 ${email}`);
  return a;
}

async function handleAccount(args: string[], stdin?: string): Promise<unknown> {
  const sub = args[1];
  const email = (opt(args, "--email") ?? "").trim();
  switch (sub) {
    case "providers":
      return data.providers.map(({ fail_hint: _h, ...p }) => p) satisfies Provider[];
    case "discover": {
      const bound = new Set(accountsNow().map((x) => x.email));
      return ["sample1@example.org", "sample2@example.org", "sample65@163.com", "sample65@gmail.com"]
        .map((e) => ({ email: e, provider: e.endsWith("@gmail.com") ? "gmail" : "163", source: "网易邮箱大师", bound: bound.has(e) }))
        .sort((x, y) => Number(x.bound) - Number(y.bound));
    }
    case "add": {
      if (!email.includes("@")) throw new Fail(`邮箱地址无效：${email}`);
      const password = (stdin ?? "").split("\n")[0].replace(/\s+/g, "");
      if (!password) throw new Fail("没有收到密码（应从标准输入传一行）");
      const p = providerFor(email, opt(args, "--provider"));
      await fakeLogin(p, password);
      const list = boundNow();
      const old = list.find((x) => x.key === email);
      const acc: FakeAccount = { key: email, email, display: opt(args, "--display") || old?.display || email,
        kind: "imap", channel: "imap", provider: p.id, gmail: p.id === "gmail", enabled: true, total: old?.total ?? 0 };
      if (old) Object.assign(old, acc);
      else list.push(acc);
      const { total: _t, ...account } = acc;
      return { ok: true, created: !old, account };
    }
    case "test": {
      const a = existing(email);
      const p = providerFor(a.email, a.provider);
      if (params().get("fail") === "test") {
        await sleep(Number(params().get("login") ?? 2) * 1000);
        throw new Fail(`登录失败：密码可能已失效（?fail= 模拟）。${p.fail_hint}`);
      }
      await fakeLogin(p, "ok");
      return { ok: true };
    }
    case "remove":
      existing(email);
      accountList = boundNow().filter((x) => x.key !== email);
      return { ok: true, secret: `secret://email/${email}`, secret_deleted: true };
    case "agently-status": {
      const s = agentlyNow();
      if (args.includes("--show")) s.hidden = false;
      const ok = s.installed && s.loggedIn && !s.expired;
      return { installed: s.installed, version: s.installed ? data.agently.version : "", logged_in: ok,
        email: ok ? AGENTLY : "", aliases: ok ? [AGENTLY] : [],
        error: !s.installed ? "本机没有找到 agently-cli" : ok ? "" : s.expired ? "登录过期，请重新登录" : "还没有登录",
        install_hint: data.agently.install_hint };
    }
    case "agently-login": {
      const s = agentlyNow();
      if (!s.installed) throw new Fail(`本机没有找到 agently-cli，先运行：${data.agently.install_hint}`);
      await sleep(600);
      s.loginAt = Date.now();
      return { ok: true, url: data.agently.login_url, log: "/Users/me/.config/wicket/agently-login.log" };
    }
    case "agently-logout":
      agentlyNow().hidden = true;
      return { ok: true };
    case "lark-setup": {
      const brand = args[args.indexOf("--brand") + 1] === "lark" ? "lark" : "feishu";
      const profile = `wicket-${brand}-${crypto.randomUUID()}`;
      larkNow().push({ profile, brand, user: "", email: `${profile}@example.test`,
        ready: false, signed: false, connected: false, loginAt: 0 });
      return {profile, url: `https://open.${brand === "lark" ? "larksuite.com" : "feishu.cn"}/page/openclaw`};
    }
    case "lark-status": {
      const installed = params().get("lark") !== "0";
      return { installed, version: installed ? "1.0.100" : "", error: installed ? "" : "本机没有 lark-cli",
        install_hint: "npm install -g @larksuite/cli",
        profiles: installed ? [...larkNow().map((p) => ({ profile: p.profile, brand: p.brand, label: larkLabel(p.brand), user: p.user,
          has_user: true, active: false, signed_in: p.signed, mail_ready: p.ready, missing_scopes: p.ready ? [] : ["mail:user_mailbox:readonly"],
          email: p.connected ? p.email : "", connected: p.connected, dismissed: p.dismissed, no_mailbox: !!(p.noMailbox && p.tried),
          pending_review: !!(p.review && p.tried), review_url: p.review && p.tried ? "https://open.feishu.cn/app/cli_mock/version/1" : "",
          links: p.brand === "lark" ? { admin: "https://www.larksuite.com/admin", mail: "https://www.larksuite.com/mail" } : { admin: "https://www.feishu.cn/admin", mail: "https://www.feishu.cn/mail" } })),
          { profile: "bot-app", brand: "feishu", label: "飞书邮箱", user: "", has_user: false, active: false, signed_in: false,
            mail_ready: false, missing_scopes: [], email: "", connected: false, no_mailbox: false, pending_review: false, review_url: "",
            links: { admin: "https://www.feishu.cn/admin", mail: "https://www.feishu.cn/mail" } }] : [] };
    }
    case "lark-login": {
      const p = larkProfile(args);
      await sleep(500);
      p.loginAt = Date.now();
      return { ok: true, profile: p.profile, url: p.brand === "lark" ? "https://accounts.larksuite.com/oauth/v1/device/verify?user_code=MOCK" : "https://accounts.feishu.cn/oauth/v1/device/verify?user_code=MOCK" };
    }
    case "lark-connect": {
      const p = larkProfile(args);
      if (!p.ready) throw new Fail("飞书 / Lark 邮箱登录过期，请重新授权");
      if (p.noMailbox) {
        p.tried = true;
        throw new Fail("这个飞书邮箱账号还没有邮箱地址：需要公司管理员在管理后台给你分配邮箱，开通后再点「重新检测」");
      }
      await sleep(400);
      p.connected = true;
      return { ok: true, profile: p.profile, email: p.email, brand: p.brand, label: larkLabel(p.brand) };
    }
    case "lark-visibility": {
      const p = larkProfile(args);
      p.dismissed = !args.includes("--show");
      return { ok: true, profile: p.profile, dismissed: p.dismissed };
    }
    case "lark-logout":
      larkProfile(args).connected = false;
      return { ok: true };
    default:
      throw new Fail(`不支持的命令：account ${sub}`);
  }
}

// ---------- gate ----------
type GateState = { born: number; lateAdded: boolean; requests: GateRequest[]; grants: GateGrant[];
  drafts: GateDraft[]; audit: GateAudit[]; conn: Record<string, string | null> };
let gateState: GateState | null = null;
const after = (hours: number) => iso(-hours * 60);
const rid = (p: string) => `${p}_${Math.random().toString(16).slice(2, 8)}`;

function gateInit(): GateState {
  const g = data.gate;
  return {
    born: Date.now(),
    lateAdded: false,
    requests: g.requests.map(({ minutes_ago, ...r }) => ({ ...r, actions: r.actions as GateRequest["actions"],
      created: iso(minutes_ago), status: "pending", decided: null, grant_id: null })),
    grants: g.grants.map(({ minutes_ago, hours_left, ...x }) => ({ ...x, actions: x.actions as GateGrant["actions"],
      created: iso(minutes_ago), expires: after(hours_left), revoked: null, status: "active" })),
    drafts: g.drafts.map(({ minutes_ago, ...d }) => ({ ...d, created: iso(minutes_ago), status: "pending",
      decided: null, error: null })),
    audit: g.audit.map(({ minutes_ago, ...a }) => ({ ts: iso(minutes_ago), ...a,
      decision: a.decision as GateAudit["decision"] })),
    conn: Object.fromEntries(g.agents.map((d) => [d.id, d.connected_as])),
  };
}

function gateLoad(): GateState {
  const g = (gateState ??= gateInit());
  const late = data.gate.late_request;
  const wait = Number(new URLSearchParams(location.search).get("late") ?? late.appear_after_seconds);
  if (!g.lateAdded && Date.now() - g.born >= wait * 1000) {
    g.lateAdded = true;
    const { appear_after_seconds: _s, ...r } = late;
    g.requests.push({ ...r, actions: r.actions as GateRequest["actions"], created: iso(0), status: "pending",
      decided: null, grant_id: null });
    g.audit.unshift({ ts: iso(0), agent: r.agent, tool: "request_access", account: r.accounts.join(","), target: "",
      decision: "pending", grant_id: null, detail: r.reason });
  }
  return g;
}

function grantView(x: GateGrant): GateGrant {
  const status = x.revoked ? "revoked" : Date.parse(x.expires) <= Date.now() ? "expired" : "active";
  return { ...x, status };
}

function pending<T extends { id: string; status: string }>(xs: T[], id: string | undefined, what: string): T {
  const x = xs.find((v) => v.id === id);
  if (!x) throw new Fail(`找不到${what} ${id}`);
  if (x.status !== "pending") throw new Fail(`${what} ${id} 已经处理过了`);
  return x;
}

function newGrant(g: GateState, x: Omit<GateGrant, "id" | "created" | "expires" | "revoked" | "status">, hours: number) {
  const grant: GateGrant = { ...x, id: rid("g"), created: iso(0), expires: after(hours), revoked: null, status: "active" };
  g.grants.unshift(grant);
  return grant;
}

// ---------- 本机 Agent 探测：接入状态记在 gateState.conn ----------
function agentRow(base: { id: string; label: string }, names: string[], g: GateState, installed: boolean | null,
  connected: boolean | null, configPath: string | null): GateAgent {
  // 授权按 agent_names 加上 id 本身匹配：断开后旧授权仍算它的，和真 CLI 一致
  const match = new Set([...names, base.id]);
  const grants = g.grants.map(grantView).filter((x) => x.status === "active" && match.has(x.agent));
  const pend = g.requests.filter((r) => r.status === "pending" && match.has(r.agent));
  const used = g.audit.filter((a) => match.has(a.agent)).map((a) => a.ts).sort();
  const status: GateAgentStatus = pend.length ? "pending" : grants.length ? "authorized"
    : connected !== false ? "connected" : installed ? "not_connected" : "not_installed";
  return { ...base, installed, connected, agent_names: names, config_path: configPath, status, grants, pending: pend,
    last_used: used[used.length - 1] ?? null, error: null };
}

function gateAgents(g: GateState): GateAgents {
  const agents = data.gate.agents.map((d) => {
    const name = g.conn[d.id];
    return agentRow(d, name ? [name] : [], g, d.installed, !!name, d.config.replace("~", "/Users/me"));
  });
  const known = new Set([...agents.flatMap((a) => a.agent_names), ...data.gate.agents.map((d) => d.id), "user", ""]);
  const names = new Set([...g.grants.map((x) => x.agent), ...g.requests.filter((r) => r.status === "pending").map((r) => r.agent),
    ...g.audit.map((a) => a.agent)].filter((n) => !known.has(n)));
  return { agents, others: [...names].sort().map((n) => agentRow({ id: n, label: n }, [n], g, null, null, null)) };
}

function agentDef(id?: string) {
  const d = data.gate.agents.find((x) => x.id === id);
  if (!d) throw new Fail(`不认识的 Agent：${id}`);
  return d;
}

function handleGate(args: string[]): unknown {
  const sub = args[1];
  const id = args[2];
  const g = gateLoad();
  switch (sub) {
    case "status":
      return {
        requests: g.requests.filter((r) => r.status === "pending"),
        grants: g.grants.map(grantView).filter((x) => x.status === "active"),
        drafts: g.drafts.filter((d) => d.status === "pending"),
        sent: g.drafts.filter((d) => d.status === "sent").sort((a, b) => (b.decided ?? "").localeCompare(a.decided ?? "")),
        audit: g.audit.slice(0, 50),
      } satisfies GateStatus;
    case "approve": {
      const r = pending(g.requests, id, "申请");
      const hours = Number(opt(args, "--hours") ?? r.hours);
      const grant = newGrant(g, { agent: r.agent, accounts: r.accounts, actions: r.actions, filter: r.filter,
        request_id: r.id }, hours);
      Object.assign(r, { status: "approved", decided: grant.created, grant_id: grant.id });
      return { ok: true, grant };
    }
    case "deny":
      Object.assign(pending(g.requests, id, "申请"), { status: "denied", decided: iso(0) });
      return { ok: true };
    case "grant": {
      const list = (name: string) => (opt(args, name) ?? "").split(",").filter(Boolean);
      const grant = newGrant(g, { agent: opt(args, "--agent") ?? "", accounts: list("--accounts"),
        actions: list("--actions") as GateGrant["actions"],
        filter: { sender: opt(args, "--sender") ?? "", subject: opt(args, "--subject") ?? "", recipient: opt(args, "--recipient") ?? "" }, request_id: null },
      Number(opt(args, "--hours") ?? 24));
      return { ok: true, grant };
    }
    case "revoke": {
      const x = g.grants.find((v) => v.id === id);
      if (!x) throw new Fail(`找不到授权 ${id}`);
      x.revoked ??= iso(0);
      return { ok: true };
    }
    case "grants":
      return g.grants.map(grantView).sort((a, b) => b.created.localeCompare(a.created));
    case "send-draft": {
      const d = pending(g.drafts, id, "草稿");
      Object.assign(d, { status: "sent", decided: iso(0), sent_by: "user" });
      return { ok: true, draft: d };
    }
    case "reject-draft":
      Object.assign(pending(g.drafts, id, "草稿"), { status: "rejected", decided: iso(0) });
      return { ok: true };
    case "audit":
      return g.audit.slice(0, Number(opt(args, "--limit") ?? 200));
    case "agents":
      return gateAgents(g);
    case "connect":
    case "disconnect": {
      const d = agentDef(opt(args, "--agent"));
      if (sub === "connect") {
        if (!d.installed) throw new Fail(`本机没有装 ${d.label}，找不到它的配置文件 ${d.config}`);
        if (g.conn[d.id]) throw new Fail(`${d.label} 已经接入了`);
        g.conn[d.id] = d.id;
      } else {
        if (!g.conn[d.id]) throw new Fail(`${d.label} 没有接入`);
        g.conn[d.id] = null;
      }
      g.audit.unshift({ ts: iso(0), agent: "user", tool: `agent.${sub}`, account: "", target: d.id, decision: "allow",
        grant_id: null, detail: "" });
      return { ok: true, agent: gateAgents(g).agents.find((x) => x.id === d.id) };
    }
    default:
      throw new Fail(`不支持的命令：gate ${sub}`);
  }
}

const sampleFiles = (uid: string) => uid === "48207" ? [
  { id: "1", filename: "技术分享议程.pdf" }, { id: "2", filename: "演示清单.xlsx" },
] : [];
let demoDownloads: import("./library").DownloadRecord[] = [];
function handle(args: string[], stdin?: string): unknown {
  const [cmd] = args;
  const account = opt(args, "--account");
  const limit = Number(opt(args, "--limit") ?? 10);
  switch (cmd) {
    case "library": {
      if (args[1] === "downloads") return demoDownloads;
      if (args[1] === "clear") {
        const ids: string[] = JSON.parse(stdin || "[]");
        demoDownloads = demoDownloads.filter(d => !ids.includes(d.id));
        return { removed: ids.length, skipped: 0 };
      }
      if (args[1] === "preview") throw new Fail("请在 Mac 桌面版中预览附件");
      if (args[1] === "reveal") throw new Fail("浏览器预览没有本机文件");
      if (args[1] === "scan") return { more: false, changed: false, scanned: 1 };
      const items = messages().flatMap(m => sampleFiles(m.uid).map(f => ({...summary(m,0), ...f})))
        .filter(r => [r.sender, r.filename, r.subject, r.account].join(" ").toLowerCase().includes((stdin || "").toLowerCase()));
      return { items, total: items.length };
    }
    case "accounts":
      return accountsNow().map(({ total: _t, ...a }) => a);
    case "list": {
      // ?authfail=<邮箱>[,<邮箱>]：模拟这些邮箱登录失效，看「登录不上 → 更换密码 / 重新授权」提示；?lark=connected 让飞书邮箱一开始就接好
      const via = opt(args, "--alias");
      const bad = agentlyNow().expired ? [AGENTLY] : (params().get("authfail") ?? "").split(",").filter(Boolean);
      const ks = keys(account ?? aliasTarget(via));
      const lark = new Set(larkAccounts().map((a) => a.key));
      const errs = ks.filter((k) => bad.includes(k)).map((k) => ({ account: k, reason: "login",
        error: k === AGENTLY ? "Agent Mail 登录过期，请重新登录" : lark.has(k) ? "飞书 / Lark 邮箱登录过期，请重新授权"
          : `${k} 登录失败：[AUTHENTICATIONFAILED] Invalid credentials (Failure)` }));
      return [...errs, ...byDate(ks.filter((k) => !bad.includes(k)).flatMap((k) =>
        of(k).map((m, i) => [m, i] as const).filter(([m]) => !via || viaAlias(m, via)).slice(0, limit).map(([m, i]) => summary(m, i))))];
    }
    case "search": {
      const q = (opt(args, "--query") ?? "").toLowerCase();
      const scope = (opt(args, "--scope") ?? "subject") as "subject" | "sender" | "body";
      const via = opt(args, "--alias");
      return byDate(
        keys(account ?? aliasTarget(via)).flatMap((k) =>
          of(k).map((m, i) => [m, i] as const).filter(([m]) => m[scope].toLowerCase().includes(q) && (!via || viaAlias(m, via)))
            .map(([m, i]) => summary(m, i))),
      ).slice(0, limit);
    }
    case "read": {
      const sent = opt(args, "--attachment") ? null : mockSentMail(opt(args, "--account") ?? "", opt(args, "--uid") ?? "");
      if (sent) return sent;
      const m = find(args);
      const id = opt(args, "--attachment");
      if (id) {
        if (args.includes("--preview")) throw new Fail("请在 Mac 桌面版中预览附件");
        const filename = opt(args, "--original-name") || "attachment";
        const d = { id: crypto.randomUUID(), filename, account:m.account, uid:m.uid, folder:"INBOX", attachment_id:id,
          original_name: filename, size: 20240, downloaded_at: new Date().toISOString() };
        demoDownloads = [d, ...demoDownloads];
        return d;
      }
      return { account: m.account, channel: m.account === AGENTLY ? "agently" : "imap", uid: m.uid, folder: "INBOX", subject: m.subject, attachments: sampleFiles(m.uid),
        sender: m.sender, to: m.to, cc: m.cc, date: m.date, body: m.body, html: m.html, codes: m.codes, alias: aliasOf(m),
        ...(m.account === AGENTLY ? {} : { reply_to: "", message_id: `<${m.uid}@example.com>`, references: "" }) };
    }
    case "mark": {
      const m = find(args);
      if (m.account === AGENTLY) throw new Fail("Agent Mail 暂不支持标记已读 / 未读");
      const read = args.includes("--read");
      readState.set(`${m.account}:${m.uid}`, read);
      return { ok: true, read };
    }
    case "stats":
      return keys(account).map((k) => {
        const unread = of(k).filter((m) => !m.read).length;
        // Agent Mail：没有总数，未读最多数到 50
        if (k === AGENTLY) {
          const capped = params().get("agently") === "capped";
          return { account: k, channel: "agently", folder: "INBOX", total: null, unread: capped ? 50 : Math.min(unread, 50), unread_capped: capped };
        }
        return { account: k, channel: "imap", folder: "INBOX", total: accountsNow().find((a) => a.key === k)!.total, unread };
      });
    case "codes": {
      const q = opt(args, "--query") ?? "验证码";
      return byDate(keys(account).flatMap((k) =>
        of(k).filter((m) => m.codes.length && m.subject.includes(q)).slice(0, limit)
          .map((m) => ({ account: m.account, uid: m.uid, date: m.date, sender: m.sender,
            subject: m.subject, codes: m.codes }))));
    }
    case "replies":
      return mockReplies(keys(account), limit);
    case "gate":
      return handleGate(args);
    case "send": {
      const from = opt(args, "--from") ?? "";
      keys(from);
      const to = opt(args, "--to") ?? "";
      if (!to.includes("@")) throw new Fail(`收件人地址无效：${to}`);
      if (!args.includes("--yes")) {
        return { ok: true, preview: true, from, to, cc: opt(args, "--cc") ?? "",
          subject: opt(args, "--subject") ?? "", body: opt(args, "--body") ?? "",
          // 真 CLI 会按 Markdown 排版；mock 只做最简单的：转义后保留换行、**加粗**
          html: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="generator" content="Wicket"></head><body><div style="font:15px/1.6 -apple-system,sans-serif;color:#1f2328">${
            (opt(args, "--body") ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string)
              .replace(/\*\*(\S.*?\S|\S)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>")}</div></body></html>`,
          ...(from === AGENTLY ? {} : { smtp: `smtp.${from.split("@")[1]}:465` }) };
      }
      // 预览里核对用：最后一次真正发出的内容
      (window as unknown as { __wicketSent?: unknown }).__wicketSent = { args, extras: args.includes("--extras-stdin") ? JSON.parse(stdin || "{}") : null };
      return { ok: true };
    }
    default:
      throw new Fail(`不支持的命令：${cmd}`);
  }
}

// ---------- alias：转发地址（Cloudflare Email Routing） ----------
function aliasFind(st: AliasMock, address?: string): Alias {
  const a = st.items.find((x) => x.address === (address ?? "").trim().toLowerCase());
  if (!a) throw new Fail(`找不到转发地址 ${address}`);
  return a;
}

function aliasSync(st: AliasMock) {
  const old = new Map(st.items.map((a) => [a.address, a]));
  const fresh: Alias[] = data.aliases.items.map((a) => ({ ...a, label: old.get(a.address)?.label ?? a.label }));
  st.items = [...fresh, ...st.items.filter((a) => a.source === "manual" && !fresh.some((f) => f.address === a.address))];
  st.synced_at = iso(0);
  return { ok: true, synced_at: st.synced_at, aliases: st.items, skipped: data.aliases.skipped };
}

async function handleAlias(args: string[], stdin?: string): Promise<unknown> {
  const sub = args[1];
  const st = aliasNow();
  const address = opt(args, "--address");
  switch (sub) {
    case "status":
      return { connected: st.connected, auth: st.auth, synced_at: st.synced_at, count: st.items.length,
        zones: [...new Set(st.items.map((a) => a.zone))],
        wrangler: { ...st.wrangler, install_hint: data.aliases.wrangler_install_hint } };
    case "login":
      if (!st.wrangler.installed) throw new Fail(`本机没有找到 wrangler，先运行：${data.aliases.wrangler_install_hint}`);
      await sleep(500);
      st.loginAt = Date.now();
      return { ok: true, url: data.aliases.login_url };
    case "connect": {
      if (args.includes("--wrangler")) {
        if (!st.wrangler.logged_in) throw new Fail("还没有用 Cloudflare 账号授权，先运行 wicket alias login");
        await sleep(2500);
        Object.assign(st, { connected: true, auth: "wrangler" });
        return aliasSync(st);
      }
      const token = (stdin ?? "").split("\n")[0].trim();
      if (!token) throw new Fail("没有收到 Token（应从标准输入传一行）");
      await sleep(1200);
      if (token === "bad") throw new Fail("Cloudflare 不认这个 Token：Invalid API Token（code 1000）");
      if (token === "noperm") throw new Fail("Token 权限不够：需要 Zone → Zone → Read 和 Zone → Email Routing Rules → Read");
      Object.assign(st, { connected: true, auth: "token" });
      return aliasSync(st);
    }
    case "sync":
      if (!st.connected) throw new Fail("还没有连接 Cloudflare，先运行 wicket alias connect");
      await sleep(900);
      return aliasSync(st);
    case "list": {
      const target = opt(args, "--account");
      return st.items.filter((a) => !target || a.target === target);
    }
    case "label": {
      const a = aliasFind(st, address);
      a.label = (opt(args, "--label") ?? "").trim();
      return { ok: true, alias: a };
    }
    case "add": {
      const addr = (address ?? "").trim().toLowerCase();
      if (!/^[^\s@*]+@[^\s@]+\.[^\s@]+$/.test(addr)) throw new Fail(`转发地址无效：${address}`);
      const target = opt(args, "--target") ?? "";
      if (!boundNow().some((x) => x.key === target)) throw new Fail(`找不到账号 ${target}`);
      if (st.items.some((x) => x.address === addr)) throw new Fail(`${addr} 已经登记过了`);
      const a: Alias = { address: addr, zone: addr.split("@")[1], target, action: "forward", enabled: true, catch_all: false,
        label: (opt(args, "--label") ?? "").trim(), source: "manual" };
      st.items.push(a);
      return { ok: true, alias: a };
    }
    case "remove": {
      const a = aliasFind(st, address);
      if (a.source !== "manual") throw new Fail(`${a.address} 是从 Cloudflare 同步来的，请到 Cloudflare 里删这条规则`);
      st.items = st.items.filter((x) => x !== a);
      return { ok: true };
    }
    case "disconnect":
      Object.assign(st, { connected: false, auth: "" });
      return { ok: true };
    default:
      throw new Fail(`不支持的命令：alias ${sub}`);
  }
}

// ---------- totp：身份验证器，内存里增删；动态码按 RFC 6238 真算 ----------
type FakeTotp = TotpItem & { secret: string };
let totpList: FakeTotp[] | null = null;
const totpNow = (): FakeTotp[] =>
  (totpList ??= params().get("totp") === "0" ? [] : data.totp.items.map(({ seed, ...x }) => ({ ...x, secret: b32encode(new TextEncoder().encode(seed)) })));
const totpPublic = ({ secret: _s, ...x }: FakeTotp): TotpItem => x;

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32clean(secret: string): string {
  const s = secret.replace(/[\s-]/g, "").toUpperCase().replace(/=+$/, "");
  if (!s || [...s].some((c) => !B32.includes(c))) throw new Fail("密钥格式不对：只能包含字母 A–Z 和数字 2–7");
  if (s.length < 16) throw new Fail("密钥太短，至少 16 位；请核对后重新粘贴");
  return s;
}
function b32decode(secret: string): Uint8Array {
  const s = b32clean(secret);
  const out: number[] = [];
  let bits = 0, acc = 0;
  for (const c of s) {
    acc = (acc << 5) | B32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}
function b32encode(bytes: Uint8Array): string {
  let out = "", bits = 0, acc = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += B32[(acc >> bits) & 31];
    }
  }
  if (bits) out += B32[(acc << (5 - bits)) & 31];
  return out;
}

async function hotp(secret: string, counter: number, digits: number, algorithm: string): Promise<string> {
  const hash = ({ SHA256: "SHA-256", SHA512: "SHA-512" } as Record<string, string>)[algorithm.toUpperCase()] ?? "SHA-1";
  const key = await crypto.subtle.importKey("raw", b32decode(secret), { name: "HMAC", hash }, false, ["sign"]);
  const msg = new DataView(new ArrayBuffer(8));
  msg.setUint32(0, Math.floor(counter / 2 ** 32));
  msg.setUint32(4, counter >>> 0);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg.buffer));
  const off = mac[mac.length - 1] & 0x0f;
  const n = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(n % 10 ** digits).padStart(digits, "0");
}

type Found = { label: string; issuer: string; account: string; secret: string; digits: number; period: number;
  algorithm: string; hotp: boolean };

/** 极简 protobuf 读取：只认 varint（0）和长度前缀（2）两种字段。 */
function pbFields(buf: Uint8Array): [number, number | Uint8Array][] {
  const out: [number, number | Uint8Array][] = [];
  let i = 0;
  const varint = () => {
    let n = 0, mul = 1, b: number;
    do {
      if (i >= buf.length) throw new Fail("迁移二维码的数据无法识别");
      b = buf[i++];
      n += (b & 0x7f) * mul;
      mul *= 128;
    } while (b & 0x80);
    return n;
  };
  while (i < buf.length) {
    const key = varint();
    const wt = key & 7;
    if (wt === 0) out.push([Math.floor(key / 8), varint()]);
    else if (wt === 2) {
      const len = varint();
      out.push([Math.floor(key / 8), buf.slice(i, i + len)]);
      i += len;
    } else throw new Fail("迁移二维码的数据无法识别");
  }
  return out;
}

function parseMigration(text: string): Found[] {
  const data64 = new URL(text).searchParams.get("data");
  if (!data64) throw new Fail("迁移链接里没有 data 参数");
  let raw: Uint8Array;
  try {
    raw = Uint8Array.from(atob(data64.replace(/\s/g, "+")), (c) => c.charCodeAt(0));
  } catch {
    throw new Fail("迁移链接的 data 不是合法的 Base64");
  }
  const dec = new TextDecoder();
  const out = pbFields(raw).filter(([no]) => no === 1).map(([, v]) => {
    const f = new Map(pbFields(v as Uint8Array));
    const name = f.has(2) ? dec.decode(f.get(2) as Uint8Array) : "";
    const issuer = f.has(3) ? dec.decode(f.get(3) as Uint8Array) : "";
    const account = name.includes(":") ? name.split(":").slice(1).join(":").trim() : name;
    return { label: issuer ? `${issuer}:${account}` : name, secret: b32encode(f.get(1) as Uint8Array),
      issuer: issuer || (name.includes(":") ? name.split(":")[0] : name), account,
      digits: f.get(5) === 2 ? 8 : 6, period: 30,
      algorithm: ({ 2: "SHA256", 3: "SHA512" } as Record<number, string>)[f.get(4) as number] ?? "SHA1",
      hotp: f.get(6) === 1 };
  });
  if (!out.length) throw new Fail("迁移二维码里没有账号");
  return out;
}

function parseOtpauth(text: string, issuer?: string, account?: string): Found[] {
  const u = new URL(text);
  const q = u.searchParams;
  const label = decodeURIComponent(u.pathname.replace(/^\/+/, ""));
  const [li, la] = label.includes(":") ? [label.split(":")[0], label.split(":").slice(1).join(":")] : ["", label];
  const secret = q.get("secret");
  if (!secret) throw new Fail("链接里没有 secret 参数");
  return [{ label, issuer: issuer || q.get("issuer") || li.trim() || "未命名", account: account ?? la.trim(),
    secret: b32clean(secret), digits: Number(q.get("digits") ?? 6), period: Number(q.get("period") ?? 30),
    algorithm: (q.get("algorithm") ?? "SHA1").toUpperCase(), hotp: u.host.toLowerCase() === "hotp" }];
}

function totpFind(id?: string): FakeTotp {
  const x = totpNow().find((t) => t.id === id);
  if (!x) throw new Fail(`找不到动态码条目 ${id}`);
  return x;
}

async function handleTotp(args: string[], stdin?: string): Promise<unknown> {
  const sub = args[1];
  const id = opt(args, "--id");
  switch (sub) {
    case "list":
      return totpNow().map(totpPublic);
    case "codes": {
      const broken = params().get("totpfail");
      const step = (p: number) => Math.floor(Date.now() / 1000 / p);
      const rows = totpNow().filter((x) => !id || x.id === id);
      if (id && !rows.length) throw new Fail(`找不到动态码条目 ${id}`);
      return Promise.all(rows.map(async (x): Promise<TotpCode | TotpCodeError> => {
        if (broken && (x.id === broken || x.issuer === broken)) {
          return { id: x.id, error: `钥匙串里找不到这个条目的密钥（wicket-totp / ${x.id}）` };
        }
        const t = step(x.period);
        return { id: x.id, code: await hotp(x.secret, t, x.digits, x.algorithm),
          next: await hotp(x.secret, t + 1, x.digits, x.algorithm), period: x.period, expires_at: (t + 1) * x.period };
      }));
    }
    case "add": {
      const text = (stdin ?? "").trim();
      if (!text) throw new Fail("没有收到密钥或链接（应从标准输入传入）");
      const issuer = opt(args, "--issuer");
      const account = opt(args, "--account");
      const low = text.toLowerCase();
      let found: Found[];
      const links = text.match(/otpauth(?:-migration)?:\/\/[^\s"'<>]+/gi) ?? [];
      if (links.length > 1 || (links.length === 1 && !low.startsWith("otpauth"))) {
        // 导出文件：多条链接，一条坏了只跳过这一条
        found = [];
        const bad: { label: string; reason: string }[] = [];
        for (const l of links) {
          try {
            found.push(...(l.toLowerCase().startsWith("otpauth-migration://") ? parseMigration(l) : parseOtpauth(l)));
          } catch (e) {
            bad.push({ label: decodeURIComponent(new URL(l).pathname.replace(/^\/+/, "")) || l.slice(0, 24), reason: (e as Error).message });
          }
        }
        (found as unknown as { bad?: typeof bad }).bad = bad;
      } else if (low.startsWith("otpauth-migration://")) found = parseMigration(text);
      else if (low.startsWith("otpauth://")) found = parseOtpauth(text, issuer, account);
      else {
        if (!issuer) throw new Fail("只给了密钥时必须指定服务名（--issuer）");
        found = [{ label: issuer, issuer, account: account ?? "", secret: b32clean(text), digits: 6, period: 30,
          algorithm: "SHA1", hotp: false }];
      }
      await sleep(400);
      const added: TotpItem[] = [];
      const skipped: { label: string; reason: string }[] = [...((found as unknown as { bad?: [] }).bad ?? [])];
      for (const f of found) {
        if (f.hotp) {
          skipped.push({ label: f.label, reason: "计数器型动态码不支持" });
          continue;
        }
        if (totpNow().some((x) => x.issuer === f.issuer && x.account === f.account && x.secret === f.secret)) {
          skipped.push({ label: f.label, reason: "已经有了" });
          continue;
        }
        const item: FakeTotp = { id: `t_${Math.random().toString(16).slice(2, 8)}`, issuer: f.issuer, account: f.account,
          digits: f.digits, period: f.period, algorithm: f.algorithm, added: iso(0), secret: f.secret };
        totpNow().push(item);
        added.push(totpPublic(item));
      }
      return { ok: true, added, skipped };
    }
    case "rename": {
      const x = totpFind(id);
      const issuer = opt(args, "--issuer");
      const account = opt(args, "--account");
      if (issuer !== undefined) {
        if (!issuer.trim()) throw new Fail("服务名不能为空");
        x.issuer = issuer.trim();
      }
      if (account !== undefined) x.account = account.trim();
      return { ok: true, item: totpPublic(x) };
    }
    case "site": {
      const x = totpFind(id);
      const url = (opt(args, "--url") ?? "").trim();
      if (!url) {
        x.site = "";
        if (x.icon_source === "site") Object.assign(x, { icon: "", icon_source: "" });
        return { ok: true, item: totpPublic(x) };
      }
      if (/selfsigned/.test(url) && !args.includes("--insecure")) throw new Fail("站点证书不受信任（内网自签证书常见）；确认是自己的站点后可以忽略证书再取");
      if (/noicon/.test(url)) throw new Fail("这个站点没找到能用的图标，可以自己选一张图片");
      const letter = (x.issuer.trim()[0] ?? "?").toUpperCase();
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#3b6ef5"/><text x="32" y="43" font-size="34" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="#fff">${letter}</text></svg>`;
      Object.assign(x, { site: url.includes("://") ? url : `https://${url}`, icon: `data:image/svg+xml;base64,${btoa(svg)}`, icon_source: "site" });
      return { ok: true, item: totpPublic(x) };
    }
    case "icon": {
      const x = totpFind(id);
      if (args.includes("--clear")) Object.assign(x, { icon: "", icon_source: "" });
      else {
        if (!stdin?.startsWith("data:image/")) throw new Fail("没收到图片");
        Object.assign(x, { icon: stdin.trim(), icon_source: "manual" });
      }
      return { ok: true, item: totpPublic(x) };
    }
    case "remove": {
      const x = totpFind(id);
      totpList = totpNow().filter((t) => t !== x);
      return { ok: true };
    }
    default:
      throw new Fail(`不支持的命令：totp ${sub}`);
  }
}

// ---------- digest：邮件日报，配置和历史放内存；日报按 fake messages 现算 ----------
type DigestMock = {
  config: DigestConfig; schedule: DigestSchedule; skill: string | null; history: DigestHistoryEntry[];
  reports: Record<string, { title: string; markdown: string }>;
};
let digestState: DigestMock | null = null;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function digestNow(): DigestMock {
  if (digestState) return digestState;
  const d = data.digest;
  const config = clone(d.config) as DigestConfig;
  const schedule = clone(d.schedule);
  let history: DigestHistoryEntry[] = d.history.map(({ minutes_ago, ...h }) => {
    const at = iso(minutes_ago);
    return { ...h, at, title: digestTitle(at), file: reportFile(at) };
  });
  if (params().get("digest") === "0") {
    config.channels = [];
    config.push.enabled = false;
    config.triggers.daily.enabled = false;
    config.triggers.agent_submit.enabled = false;
    schedule.installed = schedule.loaded = false;
    history = [];
  }
  return (digestState = { config, schedule, skill: null, history, reports: {} });
}

const reportFile = (at: string) => `reports/${at.slice(0, 10)}-${at.slice(11, 19).replace(/:/g, "")}.md`;

function digestTitle(at: string): string {
  const d = new Date(Date.parse(at));
  return `邮件日报 · ${d.getMonth() + 1}月${d.getDate()}日 周${"日一二三四五六"[d.getDay()]}`;
}

const addrOf = (sender: string) => (sender.match(/<([^>]+)>/)?.[1] ?? sender).toLowerCase();
const nameOf = (sender: string) => sender.replace(/\s*<[^>]+>\s*$/, "").replace(/^"|"$/g, "").trim() || sender;

/** 内置规则：重点 → 其余（按账号）→ 统计。和 skills/mail-digest 的四段格式一致。 */
function builtinDigest(c: DigestConfig, hours: number): Digest {
  const inc = (list: string[], text: string) => list.find((x) => x && text.toLowerCase().includes(x.toLowerCase()));
  const accts = c.accounts.includes("*") ? accountsNow().map((a) => a.key) : c.accounts;
  const pool = messages().filter((m) => accts.includes(m.account) && m.minutes_ago <= hours * 60);
  const muted = pool.filter((m) => inc(c.focus.mute_senders, m.sender));
  const live = pool.filter((m) => !muted.includes(m)).sort((a, b) => a.minutes_ago - b.minutes_ago);
  const codes = live.filter((m) => m.codes.length || /验证码|verification code/i.test(m.subject));
  const focus: { m: FakeMsg; why: string }[] = [];
  for (const m of live) {
    if (codes.includes(m)) continue;
    const vip = inc(c.focus.vip_senders, addrOf(m.sender)) ?? inc(c.focus.vip_senders, m.sender);
    const kw = inc(c.focus.keywords, m.subject);
    if (vip || kw) focus.push({ m, why: vip ? "重要发件人" : `含「${kw}」` });
  }
  const rest = live.filter((m) => !codes.includes(m) && !focus.some((f) => f.m === m));
  const lines: string[] = [];
  if (focus.length) {
    lines.push(`**重点（${focus.length}）**`);
    for (const { m, why } of focus) lines.push(`- ${nameOf(m.sender)}：${m.subject}（${m.account} · ${why}）`);
    lines.push("");
  }
  if (rest.length) {
    lines.push("**其余摘要**");
    const by = new Map<string, FakeMsg[]>();
    for (const m of rest) by.set(m.account, [...(by.get(m.account) ?? []), m]);
    for (const [a, ms] of by) lines.push(`- ${a} ${ms.length} 封：${ms.slice(0, 3).map((m) => nameOf(m.sender)).join("、")}${ms.length > 3 ? " 等" : ""}`);
    lines.push("");
  }
  const used = new Set(live.map((m) => m.account)).size;
  if (!live.length) lines.push(`过去 ${hours} 小时没有新邮件。`);
  else lines.push(`**统计**：共 ${live.length} 封，重点 ${focus.length} 封，验证码 ${codes.length} 封，涉及 ${used} 个邮箱`);
  const at = iso(0);
  return { title: digestTitle(at), markdown: lines.join("\n"), generated_by: "builtin", generated_at: at, window_hours: hours,
    stats: { total: live.length, focus: focus.length, accounts: used, codes: codes.length, muted: muted.length }, note: "" };
}

async function makeDigest(c: DigestConfig, hours: number): Promise<Digest> {
  const d = builtinDigest(c, hours);
  if (c.summarizer.mode !== "agent") return d;
  await sleep(1200);
  const agent = data.digest.agents.find((a) => a.id === c.summarizer.agent);
  if (c.summarizer.agent === "custom") {
    if (!c.summarizer.command.trim()) return { ...d, note: "没有填自定义命令，已改用内置规则" };
    return { ...d, generated_by: "custom", markdown: d.markdown.replace("**其余摘要**", "**其余摘要**（自定义命令整理）") };
  }
  if (!agent?.available) return { ...d, note: `本机没有找到 ${agent?.label ?? c.summarizer.agent}，已改用内置规则` };
  return { ...d, generated_by: agent.id, markdown: d.markdown.replace("**其余摘要**", `**其余摘要**（${agent.label} 整理）`) };
}

const FEISHU_HOOK = /^https:\/\/open\.(feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\/\S+$/;
const WECOM_HOOK = /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=\S+$/;

function hookBody(type: string, stdin?: string): { url: string; secret: string } {
  let body: { url?: unknown; secret?: unknown };
  try {
    body = JSON.parse(stdin ?? "");
  } catch {
    throw new Fail("标准输入应是 JSON：{\"url\": \"...\", \"secret\": \"...\"}");
  }
  const url = String(body.url ?? "").trim();
  if (type === "feishu" && !FEISHU_HOOK.test(url)) {
    throw new Fail("飞书地址应以 https://open.feishu.cn/open-apis/bot/v2/hook/ 开头");
  }
  if (type === "wecom" && !WECOM_HOOK.test(url)) {
    throw new Fail("企业微信地址应以 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key= 开头");
  }
  return { url, secret: String(body.secret ?? "").trim() };
}

function mergeInto(target: Record<string, unknown>, patch: Record<string, unknown>, path: string) {
  for (const [k, v] of Object.entries(patch)) {
    const at = path ? `${path}.${k}` : k;
    if (!(k in target)) throw new Fail(`不认识的配置项：${at}`);
    const cur = target[k];
    if (cur && typeof cur === "object" && !Array.isArray(cur)) {
      if (!v || typeof v !== "object" || Array.isArray(v)) throw new Fail(`${at} 应该是对象`);
      mergeInto(cur as Record<string, unknown>, v as Record<string, unknown>, at);
    } else {
      if (Array.isArray(cur) !== Array.isArray(v) || (!Array.isArray(cur) && typeof cur !== typeof v)) {
        throw new Fail(`${at} 的类型不对`);
      }
      target[k] = v;
    }
  }
}

function digestChannel(st: DigestMock, id?: string) {
  const ch = st.config.channels.find((c) => c.id === id);
  if (!ch) throw new Fail(`找不到推送渠道 ${id}`);
  return ch;
}

async function pushAll(st: DigestMock, push: boolean): Promise<{ pushed: DigestPushResult[]; push_skipped?: string }> {
  if (!push) return { pushed: [], push_skipped: "这次没有要求推送" };
  if (!st.config.push.enabled) return { pushed: [], push_skipped: "推送总开关没开" };
  const chs = st.config.channels.filter((c) => c.enabled);
  if (!chs.length) return { pushed: [], push_skipped: "没有启用的推送渠道" };
  await sleep(600);
  return { pushed: chs.map((c) => (c.name.includes("坏")
    ? { channel: c.id, name: c.name, ok: false, detail: c.type === "feishu" ? "飞书返回 code 19021：签名校验失败" : "企业微信返回 errcode 93000：webhook 地址无效" }
    : { channel: c.id, name: c.name, ok: true, detail: "" })) };
}

async function handleDigest(args: string[], stdin?: string): Promise<unknown> {
  const sub = args[1];
  const st = digestNow();
  const id = opt(args, "--id");
  switch (sub) {
    case "config":
      return {
        config: st.config, schedule: st.schedule,
        skill: { source: st.skill === null ? "default" : "custom", path: st.skill === null ? "skills/mail-digest/SKILL.md" : "~/.config/wicket/digest-skill.md", custom_path: "~/.config/wicket/digest-skill.md" },
        agents: data.digest.agents, last_run: st.history[0] ?? null,
      } satisfies DigestState;
    case "set": {
      let patch: Record<string, unknown>;
      try {
        patch = JSON.parse(stdin ?? "");
      } catch {
        throw new Fail("标准输入不是合法的 JSON");
      }
      if ("channels" in patch) throw new Fail("推送渠道请用 channel-add / channel-update / channel-remove 修改");
      const next = clone(st.config);
      mergeInto(next as unknown as Record<string, unknown>, patch, "");
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(next.triggers.daily.time)) throw new Fail(`时间格式不对：${next.triggers.daily.time}，应为 HH:MM`);
      if (next.triggers.daily.weekdays.some((w) => !Number.isInteger(w) || w < 1 || w > 7)) throw new Fail("weekdays 只能是 1–7");
      if (!(next.window_hours >= 1 && next.window_hours <= 168)) throw new Fail("window_hours 应在 1–168 之间");
      st.config = next;
      return { ok: true, config: st.config };
    }
    case "channel-add": {
      const type = opt(args, "--type") ?? "";
      if (type !== "feishu" && type !== "wecom") throw new Fail(`不支持的渠道类型：${type}`);
      const name = (opt(args, "--name") ?? "").trim();
      if (!name) throw new Fail("渠道名称不能为空");
      const { secret } = hookBody(type, stdin);
      const channel = { id: rid("c"), type, name, enabled: true, signed: type === "feishu" && !!secret } as const;
      st.config.channels.push({ ...channel });
      return { ok: true, channel };
    }
    case "channel-update": {
      const ch = digestChannel(st, id);
      const name = opt(args, "--name");
      if (name !== undefined) {
        if (!name.trim()) throw new Fail("渠道名称不能为空");
        ch.name = name.trim();
      }
      const en = opt(args, "--enabled");
      if (en !== undefined) ch.enabled = en === "true";
      if (stdin?.trim()) ch.signed = ch.type === "feishu" && !!hookBody(ch.type, stdin).secret;
      return { ok: true, channel: ch };
    }
    case "channel-remove":
      digestChannel(st, id);
      st.config.channels = st.config.channels.filter((c) => c.id !== id);
      return { ok: true };
    case "channel-test": {
      const ch = digestChannel(st, id);
      await sleep(700);
      if (ch.name.includes("坏")) {
        throw new Fail(ch.type === "feishu" ? "推送失败：飞书返回 code 19021：签名校验失败，请核对签名密钥" : "推送失败：企业微信返回 errcode 93000：webhook 地址无效");
      }
      return { ok: true, channel: ch.id, detail: ch.type === "feishu" ? "飞书已收到（code 0）" : "企业微信已收到（errcode 0）" };
    }
    case "preview":
      return { digest: await makeDigest(st.config, Number(opt(args, "--hours") ?? st.config.window_hours)) };
    case "run": {
      const trigger = opt(args, "--trigger") ?? "manual";
      const d = await makeDigest(st.config, st.config.window_hours);
      const push = !args.includes("--no-push") && (trigger !== "daily" || st.config.triggers.daily.push);
      const r = await pushAll(st, push);
      st.history.unshift({ at: d.generated_at, trigger, title: d.title, generated_by: d.generated_by, note: d.note,
        stats: d.stats, pushed: r.pushed, file: reportFile(d.generated_at) });
      st.reports[reportFile(d.generated_at)] = { title: d.title, markdown: d.markdown };
      return { ok: true, digest: d, ...r };
    }
    case "history":
      return st.history.slice(0, Number(opt(args, "--limit") ?? 20));
    case "report": {
      const file = opt(args, "--file") ?? "";
      const h = st.history.find((x) => x.file === file);
      if (!h) throw new Fail(`不是日报文件：${file}`);
      // 种子历史没有存正文，就按当前设置现生成一份顶上
      const got = st.reports[file] ?? { title: h.title, markdown: builtinDigest(st.config, st.config.window_hours).markdown };
      return { file, ...got };
    }
    case "skill":
      return { source: st.skill === null ? "default" : "custom", markdown: st.skill ?? data.digest.skill_default };
    case "skill-set": {
      const md = stdin ?? "";
      if (!md.trim()) throw new Fail("skill 正文不能为空");
      if (new TextEncoder().encode(md).length > 32 * 1024) throw new Fail("skill 正文超过 32 KB");
      st.skill = md;
      return { ok: true, source: "custom", markdown: md };
    }
    case "skill-reset":
      st.skill = null;
      return { ok: true, source: "default", markdown: data.digest.skill_default };
    case "schedule": {
      const on = args.includes("--on");
      st.schedule = { ...st.schedule, installed: on, loaded: on };
      return { ok: true, schedule: st.schedule };
    }
    default:
      throw new Fail(`不支持的命令：digest ${sub}`);
  }
}

export async function mockWicket(args: string[], stdin?: string): Promise<string> {
  await sleep(250);
  const fail = new URLSearchParams(location.search).get("fail");
  try {
    if (fail && args[0] === "gate" && (fail === "gate" || fail === args[1])) {
      throw new Fail("gate 目录 ~/.config/wicket/gate 不可写（?fail= 模拟）");
    }
    if (args[0] === "totp") {
      // ?fail=totp 全部失败；?fail=totp-add / totp-rename 之类只让这一个子命令失败
      if (fail === "totp" || fail === `totp-${args[1]}`) throw new Fail("钥匙串访问被拒绝（?fail= 模拟）");
      return JSON.stringify(await handleTotp(args, stdin));
    }
    if (args[0] === "alias") {
      if (fail === "alias" || fail === `alias-${args[1]}`) throw new Fail("~/.config/wicket/aliases.json 不可写（?fail= 模拟）");
      return JSON.stringify(await handleAlias(args, stdin));
    }
    if (args[0] === "feedback") {
      if (fail === "feedback") throw new Fail("~/.config/wicket/feedback 不可写（?fail= 模拟）");
      console.info("[mock] wicket feedback", args, stdin && JSON.parse(stdin));
      return JSON.stringify({ ok: true, id: `fb_mock-${Date.now()}`, dir: "~/.config/wicket/feedback/mock", screenshot: false });
    }
    if (args[0] === "testmail") {
      if (fail === "testmail" || fail === `testmail-${args[1]}`) throw new Fail("api.catchmail.io 接口出错：站点返回 503（?fail= 模拟）");
      return JSON.stringify(handleTestmail(args));
    }
    if (args[0] === "contacts") {
      if (fail === "contacts" || fail === `contacts-${args[1]}`) throw new Fail("~/.config/wicket/contacts.json 不可写（?fail= 模拟）");
      return JSON.stringify(handleContacts(args, stdin));
    }
    if (args[0] === "digest") {
      if (fail === "digest" || fail === `digest-${args[1]}`) throw new Fail("~/.config/wicket/digest.json 不可写（?fail= 模拟）");
      return JSON.stringify(await handleDigest(args, stdin));
    }
    if (fail && fail === args[0]) throw new Fail("连接 imap.gmail.com:993 超时（?fail= 模拟）");
    if (args[0] === "account") {
      if (fail && fail === args[1] && fail !== "test") {
        throw new Fail("账号配置 ~/.config/wicket/imap.json 不可写（?fail= 模拟）");
      }
      return JSON.stringify(await handleAccount(args, stdin));
    }
    return JSON.stringify(handle(args, stdin));
  } catch (e) {
    // 与 Tauri 侧一致：抛出 stderr 文本
    throw new Error(e instanceof Fail || e instanceof ContactsFail ? `错误: ${e.message}` : String(e));
  }
}
