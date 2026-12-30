<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { mailFrameEl, pageMailFrame, reportMailFocus, watchMailKeys } from "./mailKeys";
import { alias as aliasApi, nativeMac, inTauri, ensureNotifyPermission, gate, openExternal, systemNotify, testmail, wicket, totp, type TestAddress } from "./api";
import { createMailLoader } from "./mailLoader";
import { createWatcher, notifySettings, toggleMuted } from "./newMail";
import Sidebar from "./components/Sidebar.vue";
import MessageList from "./components/MessageList.vue";
import CodesView from "./components/CodesView.vue";
import RepliesView from "./components/RepliesView.vue";
import { canOpenReply, filterSent, replyToSummary, type SentFilter } from "./replies";
import Reader from "./components/Reader.vue";
import Compose from "./components/Compose.vue";
import GateView from "./components/GateView.vue";
import TotpView from "./components/TotpView.vue";
import DigestView from "./components/DigestView.vue";
import LibraryView from "./components/LibraryView.vue";
import ContactsView from "./components/ContactsView.vue";
import GateApproval from "./components/GateApproval.vue";
import { androidAddresses } from "./androidAccounts";
import AccountDialog from "./components/AccountDialog.vue";
import AgentOnboardSheet from "./components/AgentOnboardSheet.vue";
import AgentMailDialog from "./components/AgentMailDialog.vue";
import LarkMailDialog from "./components/LarkMailDialog.vue";
import TestmailDialog from "./components/TestmailDialog.vue";
import { dragSidebarTo, resetSidebarWidth, SIDEBAR_MAX, SIDEBAR_MIN, sidebar, sidebarDragging, startSidebarDrag, toggleSidebar } from "./sidebarLayout";
import { listCollapsed, toggleList } from "./listLayout";
import AndroidDialog from "./components/AndroidDialog.vue";
import AliasDialog from "./components/AliasDialog.vue";
import UpdateDialog from "./components/UpdateDialog.vue";
import TelemetryNotice from "./components/TelemetryNotice.vue";
import { acknowledgeTelemetryNotice, initTelemetry, noteUserActivity, showTelemetryNotice } from "./telemetry";
import { CHANGELOG, checkForUpdate, currentVersion, markSeen, pendingWhatsNew, skipVersion, type AvailableUpdate, type ChangelogEntry } from "./updates";
import AccountCheck from "./components/AccountCheck.vue";
import Toolbar from "./components/Toolbar.vue";
import ShortcutPanel from "./components/ShortcutPanel.vue";
import Icon from "./components/Icon.vue";
import ContextMenu from "./components/ContextMenu.vue";
import CommandPalette from "./components/CommandPalette.vue";
import { initGlass } from "./native";
import ProviderLogo from "./components/ProviderLogo.vue";
import Atmosphere from "./components/Atmosphere.vue";
import { initSenderLogos, noteSenders } from "./senderLogos";
import { sparkle } from "./fx/sparkle";
import { canReplyAll, forwardDraft, replyDraft, type DraftInit } from "./draft";
import type { AccountAction, TestMailAction } from "./components/Sidebar.vue";
import {
  isAccountError, isAgently, isLark, type Account, type AccountAddResult, type AccountError, type Alias, type CodeMail, type GateAgent, type GateAgents, type GateStatus,
  type MessageDetail,
  type MessageSummary, type MyReply, type Scope, type Stats, type View,
} from "./types";
import { actionsLabel, aliasName, aliasNameOf, copyText, msgKey, providerLabel, unreadText } from "./util";
import { KEYS } from "./shortcuts";
import { maskText, toggleRedact } from "./redact";
import { feedbackToast } from "./feedback";
import { play } from "./soundSettings";
import { L } from "./i18n";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- 账号与统计 ----------
const accounts = ref<Account[]>([]);
const stats = ref<Record<string, Stats>>({});
const accountsLoading = ref(false);
const accountsError = ref("");
/** 至少成功读过一次账号列表；之前不判断「没有账号」，免得空态一闪而过。 */
const accountsReady = ref(false);

let accountsToken = 0;
async function loadAccounts() {
  const token = ++accountsToken;
  accountsLoading.value = true;
  accountsError.value = "";
  try {
    const local = await wicket.accounts(true).catch(() => []);
    if (token !== accountsToken) return;
    const enabled = local.filter((a) => a.enabled !== false);
    if (enabled.length) {
      accounts.value = enabled;
      accountsReady.value = true;
    }
    const update = wicket.accounts().then((rows) => {
      if (token !== accountsToken) return;
      const live = rows.filter((a) => a.enabled !== false);
      for (const old of accounts.value) {
        if (!live.some((a) => a.key === old.key && a.channel === old.channel)) forgetMail(old.key);
      }
      accounts.value = live;
      accountsReady.value = true;
    });
    if (enabled.length) void update.catch(() => { /* 离线时仍能使用本机账号 */ });
    else await update;
  } catch (e) {
    if (token === accountsToken) accountsError.value = errText(e);
  } finally {
    if (token === accountsToken) accountsLoading.value = false;
  }
}

async function loadStats(account?: string) {
  try {
    const rows = await wicket.stats(account);
    const next = account ? { ...stats.value } : {};
    for (const r of rows) if (!isAccountError(r)) next[r.account] = r;
    stats.value = next;
  } catch {
    // 统计失败只影响未读数，不打断主流程
  }
}

const tagIndex = (account: string) => {
  const i = accounts.value.findIndex((a) => a.key === account);
  return (i < 0 ? 0 : i) % 5;
};
const accountOf = (key: string) => accounts.value.find((a) => a.key === key);
/** 同一服务商绑了不止一个账号（比如两个 Gmail）时，用账号色小圆点区分。 */
const accountDot = (key: string) => {
  const a = accountOf(key);
  if (!a) return undefined;
  const same = accounts.value.filter((x) => x.provider === a.provider).length;
  return same > 1 ? `var(--tag-${tagIndex(key)})` : undefined;
};

// ---------- 当前视图与列表 ----------
const view = ref<View>({ kind: "all" });
const items = ref<MessageSummary[]>([]);
const codeItems = ref<CodeMail[]>([]);
/** 「已发送」：各账号发出去的信 + Agent 代发 / 待确认的草稿；分段控件可以只看回信 */
const sentItems = ref<MyReply[]>([]);
const sentFilter = ref<SentFilter>("all");
const replyItems = computed(() => filterSent(sentItems.value, sentFilter.value));
const accountErrors = ref<AccountError[]>([]);
/** 后台每分钟收信时发现的失败账号；侧栏常驻标「!」，不随切换页面丢掉 */
const watchedErrors = ref<AccountError[]>([]);
const sidebarErrors = computed(() =>
  Object.fromEntries([...watchedErrors.value, ...accountErrors.value].map((e) => [e.account, e.error])));
const listLoading = ref(false);
const listError = ref("");
const activeQuery = ref("");
const activeScope = ref<Scope>("subject");
let listToken = 0;

/** 转发地址视图也算在某个账号里（它转发到的那个邮箱） */
const currentAccount = computed(() => (view.value.kind === "account" || view.value.kind === "alias" ? view.value.account : undefined));
const currentAlias = computed(() => (view.value.kind === "alias" ? view.value.address : undefined));

// ---------- 转发地址：侧栏、邮件行上的小标、授权表单的候选都用这一份（只读本地文件，很快） ----------
const aliases = ref<Alias[]>([]);
async function loadAliases() {
  try {
    aliases.value = await aliasApi.list();
  } catch {
    // 没配过转发地址或读不到时就当没有，管理对话框里会显示完整错误
  }
}
const aliasLabel = (address: string) => aliasNameOf(address, aliases.value);
/** 临时测试邮箱地址列表 */
const testAddresses = ref<TestAddress[]>([]);
const currentTestAddress = computed(() => {
  const v = view.value;
  return v.kind === "testmail" ? testAddresses.value.find((a) => a.address === v.address) ?? null : null;
});
async function loadTestAddresses() {
  try {
    testAddresses.value = (await testmail.addresses()).addresses;
  } catch {
    // 读不到时静默，点开生成对话框时会显示错误
  }
}
/** Agent Mail 和临时测试邮箱不支持标已读 / 未读 */
const canMark = (m: { account: string; channel?: string }) => m.channel !== "agently" && m.channel !== "testmail" && !isAgently(accountOf(m.account));
/** 整页的设置类视图（授权、身份验证器、日报）：不走邮件列表和阅读区。 */
const libraryRef = ref<InstanceType<typeof LibraryView>>();
const pageView = computed(() => view.value.kind === "library" || view.value.kind === "gate" || view.value.kind === "totp" || view.value.kind === "digest" || view.value.kind === "contacts");

/** 这一页有没有可以收起的列表栏。只能去浏览器看信的测试邮箱，中间栏就是全部内容，不给收 */
const hasList = computed(() => !pageView.value && !noAccounts.value && !(currentTestAddress.value && !currentTestAddress.value.readable));
const listHidden = computed(() => hasList.value && listCollapsed.value);

// ---------- 验证码：后台取一次最近的验证码邮件，列表行内显示码、空态卡片「复制最新验证码」都用它 ----------
const recentCodes = ref<CodeMail[]>([]);
/** 打开过的邮件里识别出的验证码，按 msgKey 记住 */
const detailCodes = ref<Record<string, string[]>>({});
let codesToken = 0;
async function loadCodes() {
  const token = ++codesToken;
  try {
    const rows = await wicket.codes(5);
    if (token === codesToken) recentCodes.value = rows.filter((r): r is CodeMail => !isAccountError(r));
  } catch {
    // 只是锦上添花，失败不打扰；验证码视图里会显示完整错误
  }
}
const codeMap = computed(() => {
  const m: Record<string, string[]> = { ...detailCodes.value };
  for (const c of recentCodes.value) if (c.codes.length) m[msgKey(c)] ??= c.codes;
  return m;
});
const codesOf = (m: { account: string; uid?: string | null; index?: number }) => codeMap.value[msgKey(m)] ?? [];
const latestCode = computed(() =>
  [...recentCodes.value].filter((c) => c.codes.length).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null,
);

const copiedCode = ref("");
let copiedTimer: number | undefined;
async function copyCode(code: string) {
  if (!code) return;
  if (await copyText(code)) {
    copiedCode.value = code;
    play("copy");
    sparkle();
    clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => (copiedCode.value = ""), 1800);
    showToast(L("已复制验证码", "Code copied")); // 提示里不带码本身：打码截图时也不会露出来
  } else showToast(L("没能写入剪贴板，请手动选中复制", "Couldn't copy to clipboard. Select and copy it manually."));
}

// 通知只带随机标识，原信留在进程内。
const pendingOpen = new Map<string, { mail: MessageSummary; at: number }>();
let stopNoticeClicks: (() => void) | undefined;
let lastNotice = "";
const appFocused = () => document.visibilityState === "visible" && document.hasFocus();
const mail = createMailLoader(wicket);
const mailWatcher = createWatcher({
  list: () => mail.list(),
  codes: async () => (await wicket.codes(5)).filter((r): r is CodeMail => !isAccountError(r)),
  notify: async (n) => {
    const id = crypto.randomUUID();
    if (n.mail) pendingOpen.set(id, { mail: n.mail, at: Date.now() });
    const ok = await systemNotify(n.title, n.body, id).catch(() => false);
    if (!ok) pendingOpen.delete(id);
    else lastNotice = id;
    for (const [key, value] of pendingOpen) {
      if (pendingOpen.size > 50 || Date.now() - value.at > 10 * 60_000) pendingOpen.delete(key);
    }
    return ok;
  },
  focused: appFocused,
  onErrors: (errors) => { watchedErrors.value = errors; },
  label: (k) => { const a = accounts.value.find((x) => x.key === k); return a?.display_email ?? a?.email ?? k; },
  onFresh: (fresh) => {
    // 前台：应用内提醒 + 一声；后台走系统通知，用系统通知音，不再叠一声（fresh 已排除静音账号）
    if (appFocused()) {
      showToast(L(`收到 ${fresh.length} 封新邮件`, `New mail (${fresh.length})`));
      play("newMail");
    }
    warmAccountViews([...new Set(fresh.map((m) => m.account))]);
    loadStats();
    loadCodes();
    if (listView.value && view.value.kind !== "testmail" && !activeQuery.value) loadList();
  },
});

async function openNotice(id: string) {
  const p = pendingOpen.get(id);
  pendingOpen.delete(id);
  if (!p || Date.now() - p.at > 10 * 60_000) return;
  if (!listView.value) await selectView({ kind: "all" });
  openMessage(p.mail);
}

function onAppFocus() {
  if (!nativeMac && lastNotice) void openNotice(lastNotice);
}

function onUserActivity() {
  noteUserActivity();
}

async function onTelemetryNoticeDone(enabled: boolean) {
  try {
    const st = await acknowledgeTelemetryNotice(enabled);
    if (!st.enabled && !st.dnt) {
      showToast(L("已关闭匿名统计使用人数", "Anonymous active device count off"));
    }
  } catch {
    // 忽略异常，避免卡住界面
  }
}

async function checkNotifications(test = false) {
  if (!inTauri) return;
  try {
    const ok = test
      ? await systemNotify("Wicket", L("测试通知 · 新邮件会在这里提醒你", "Test notification · New mail will appear here"))
      : await ensureNotifyPermission();
    if (!ok) showToast(L("通知未获允许，请前往系统设置 → 通知 → Wicket 开启", "Allow Wicket in System Settings → Notifications"));
    else if (test) showToast(L("系统已接收测试通知", "Test notification accepted"));
  } catch {
    showToast(L("无法连接通知中心，请按 ⌘K 重试测试通知", "Notification center unavailable. Retry from ⌘K."));
  }
}

function toggleNotify() {
  notifySettings.enabled = !notifySettings.enabled;
  if (notifySettings.enabled) void checkNotifications(true);
  else showToast(L("已关闭新邮件通知", "New-mail notifications off"));
}

function toggleAccountNotify(a: Account) {
  toggleMuted(a.key);
  const muted = notifySettings.muted.includes(a.key);
  showToast(muted ? L(`${a.email} 的新邮件不再提醒`, `No more notifications for ${a.email}`) : L(`${a.email} 的新邮件会提醒`, `Notifications on for ${a.email}`));
}

let testmailFilling = "";
async function fillTestmailCodes(addr: string, messages: { id: string; checked: boolean }[]) {
  if (testmailFilling === addr) return;
  testmailFilling = addr;
  const epoch = generation;
  try {
    for (const m of messages) {
      if (m.checked) continue;
      if (view.value.kind !== "testmail" || view.value.address !== addr) break;
      try {
        const full = await testmail.read(addr, m.id);
        if (epoch !== generation) return;
        if (full.codes.length) {
          detailCodes.value = { ...detailCodes.value, [msgKey({ account: addr, uid: m.id, index: 0 })]: full.codes };
        }
      } catch { /* 读不到就留空 */ }
    }
  } finally {
    if (testmailFilling === addr) testmailFilling = "";
  }
}

async function loadList(opts: { silent?: boolean } = {}) {
  const token = ++listToken;
  listLoading.value = !pageView.value && !opts.silent;
  listError.value = "";
  if (pageView.value) return;
  try {
    if (view.value.kind === "codes") {
      const rows = await wicket.codes(5);
      if (token !== listToken) return;
      codeItems.value = rows.filter((r): r is CodeMail => !isAccountError(r));
      recentCodes.value = codeItems.value;
      accountErrors.value = rows.filter(isAccountError);
    } else if (view.value.kind === "replies") {
      const rows = await wicket.sent();
      if (token !== listToken) return;
      sentItems.value = rows.filter((r): r is MyReply => !isAccountError(r));
      accountErrors.value = rows.filter(isAccountError);
    } else if (view.value.kind === "testmail") {
      const addr = view.value.address;
      if (!testAddresses.value.length) await loadTestAddresses();
      const info = testAddresses.value.find((a) => a.address === addr);
      if (info && !info.readable) {
        if (token !== listToken) return;
        items.value = [];
        accountErrors.value = [];
        return;
      }
      const r = await testmail.inbox(addr);
      if (token !== listToken) return;
      items.value = r.messages.map((m, index) => ({
        account: addr,
        channel: "testmail",
        index,
        uid: m.id,
        date: m.date,
        sender: m.sender,
        subject: m.subject,
        read: null,
        folder: "INBOX",
      }));
      accountErrors.value = [];
      const nextCodes = { ...detailCodes.value };
      for (const m of r.messages) {
        if (m.codes.length) nextCodes[msgKey({ account: addr, uid: m.id, index: 0 })] = m.codes;
      }
      detailCodes.value = nextCodes;
      if (r.messages.some((m) => !m.checked)) void fillTestmailCodes(addr, r.messages);
    } else {
      const rows = activeQuery.value
        ? await wicket.search(activeQuery.value, activeScope.value, currentAccount.value, 30, currentAlias.value)
        : await mail.list(currentAccount.value, currentAccount.value ? 50 : 20, currentAlias.value);
      if (token !== listToken) return;
      const failed = rows.filter(isAccountError);
      const keep = failed.length ? items.value.filter((m) => failed.some((a) => a.account === m.account)) : [];
      items.value = [...rows.filter((r): r is MessageSummary => !isAccountError(r)), ...keep];
      accountErrors.value = failed;
      if (!activeQuery.value && !currentAlias.value) {
        // 这次刷新覆盖到的账号以这次结果为准：重新授权后马上去掉「!」，不用等后台下一轮
        const covered = (k: string) => !currentAccount.value || k === currentAccount.value;
        watchedErrors.value = [...watchedErrors.value.filter((e) => !covered(e.account)), ...failed];
      }
      if (appFocused() && !activeQuery.value) mailWatcher.markSeen(items.value); // 自己看到的信，后台就不再提醒
      if (!activeQuery.value && view.value.kind === "all") seedAccountViews(items.value);
    }
  } catch (e) {
    if (token !== listToken) return;
    listError.value = errText(e);
  } finally {
    if (token === listToken && !opts.silent) listLoading.value = false;
  }
}

function refresh() {
  if (view.value.kind === "library") {
    libraryRef.value?.refresh();
    return;
  }
  if (view.value.kind === "gate") {
    loadGate();
    loadAgents();
    return;
  }
  if (view.value.kind === "totp") {
    totpRef.value?.refresh();
    return;
  }
  if (view.value.kind === "digest") {
    digestRef.value?.refresh();
    return;
  }
  if (view.value.kind === "contacts") {
    contactsRef.value?.refresh();
    return;
  }
  loadList();
  loadStats();
  if (view.value.kind !== "codes") loadCodes();
  if (accountsError.value) loadAccounts();
}

// ---------- 切邮箱秒开：每个邮箱的列表提前在后台取好放进 viewMemory，点过去先画缓存再静默刷新 ----------
// 一个邮箱取一次要 1～2 秒（连服务器、登录、选文件夹都是网络往返），没法再快；能做的是别让人等在点击之后。
let warmed = false;
let warmTimer: number | undefined;
let generation = 0;
/** 全部收件箱刚取回来：还没缓存过的邮箱先用这里面属于它的几封垫上，第一次点也不是空白 */
function seedAccountViews(rows: MessageSummary[]) {
  for (const a of accounts.value) {
    const key = viewKey({ kind: "account", account: a.key });
    if (viewMemory.has(key)) continue;
    const mine = rows.filter((m) => m.account === a.key);
    if (mine.length) viewMemory.set(key, { items: mine, codeItems: [], scroll: 0, cursor: "" });
  }
  if (accounts.value.length && !warmed) {
    warmed = true;
    const epoch = generation;
    warmTimer = window.setTimeout(async () => {
      await warmAccountViews();
      if (epoch === generation) await warmAliasViews();
    }, 800);
  }
}

/** 后台把各邮箱完整的列表（50 封）取好；用户正在看的那个不碰，交给 loadList */
async function warmAccountViews(only?: string[]) {
  const epoch = generation;
  const targets = accounts.value.filter((a) => !only || only.includes(a.key));
  async function worker() {
    for (let a = targets.shift(); a && generation === epoch; a = targets.shift()) {
      if (a.key === currentAccount.value) continue;
      const key = viewKey({ kind: "account", account: a.key });
      try {
        const rows = (await mail.list(a.key, 50)).filter((r): r is MessageSummary => !isAccountError(r));
        if (generation !== epoch) return;
        noteSenders(rows);
        if (viewKey(view.value) === key || !rows.length) continue;
        const old = viewMemory.get(key);
        viewMemory.set(key, { items: rows, codeItems: [], scroll: old?.scroll ?? 0, cursor: old?.cursor ?? "" });
      } catch {
        // 预取失败不打扰，点进去时 loadList 会照常取并报错
      }
    }
  }
  await Promise.all([worker(), worker()]);
}

/** 转发地址的视图也预取：要按收件地址筛，比整个邮箱慢，所以等邮箱都取完、一个一个来，不跟别的抢 */
async function warmAliasViews() {
  const epoch = generation;
  for (const x of aliases.value) {
    if (epoch !== generation) return;
    const acc = accounts.value.find((a) => x.enabled !== false && (a.email === x.target || a.key === x.target));
    if (!acc || x.address === currentAlias.value) continue;
    const v: View = { kind: "alias", address: x.address, account: acc.key };
    try {
      const result = await mail.list(acc.key, 50, x.address);
      if (generation !== epoch) return;
      if (result.some(isAccountError)) continue;
      const rows = result.filter((r): r is MessageSummary => !isAccountError(r));
      if (viewKey(view.value) === viewKey(v)) continue;
      const old = viewMemory.get(viewKey(v));
      viewMemory.set(viewKey(v), { items: rows, codeItems: [], scroll: old?.scroll ?? 0, cursor: old?.cursor ?? "" });
    } catch {
      // 同上：预取失败不打扰
    }
  }
}

// ---------- 切视图保留滚动位置和光标：每个视图记住上次的列表、滚动和光标，切回来先原样画出来再后台刷新 ----------
const viewKey = (v: View) => (v.kind === "account" ? `account:${v.account}` : v.kind === "alias" ? `alias:${v.account}:${v.address}` : v.kind === "testmail" ? `testmail:${v.address}` : v.kind);
const listScroller = () => document.querySelector<HTMLElement>(".list-pane .items");
const viewMemory = new Map<string, { items: MessageSummary[]; codeItems: CodeMail[]; replyItems?: MyReply[]; scroll: number; cursor: string }>();

function rememberList() {
  if (!pageView.value && !activeQuery.value) {
    viewMemory.set(viewKey(view.value), {
      items: items.value, codeItems: codeItems.value, replyItems: sentItems.value, scroll: listScroller()?.scrollTop ?? 0, cursor: cursorKey.value,
    });
  }
}

async function selectView(v: View, opts: { focusList?: boolean } = {}) {
  rememberList();
  const mem = viewMemory.get(viewKey(v));
  view.value = v;
  activeQuery.value = "";
  items.value = mem?.items ?? [];
  codeItems.value = mem?.codeItems ?? [];
  sentItems.value = mem?.replyItems ?? [];
  accountErrors.value = [];
  cursorKey.value = mem?.cursor ?? "";
  loadList();
  await nextTick();
  const sc = listScroller();
  if (sc) sc.scrollTop = mem?.scroll ?? 0;
  if (opts.focusList) sc?.focus({ preventScroll: true });
}

function onSearch(q: string, scope: Scope) {
  if (q) listCollapsed.value = false; // 搜索结果在列表里，收着就看不到
  if (q !== activeQuery.value || scope !== activeScope.value) {
    rememberList();
    closeReader();
    const mem = q ? undefined : viewMemory.get(viewKey(view.value));
    items.value = mem?.items ?? [];
    codeItems.value = mem?.codeItems ?? [];
    cursorKey.value = mem?.cursor ?? "";
    accountErrors.value = [];
    activeQuery.value = q;
    activeScope.value = scope;
    void nextTick(() => {
      const sc = listScroller();
      if (sc) sc.scrollTop = mem?.scroll ?? 0;
    });
  }
  loadList();
}

const listTitle = computed(() => {
  if (view.value.kind === "library") return view.value.tab === "favorites" ? L("收藏", "Favorites") : L("附件", "Attachments");
  if (view.value.kind === "gate") return L("Agent 授权", "Agent access");
  if (view.value.kind === "totp") return L("身份验证器", "Authenticator");
  if (view.value.kind === "digest") return L("邮件日报", "Mail digest");
  if (view.value.kind === "contacts") return L("通讯录", "Contacts");
  if (noAccounts.value) return L("欢迎", "Welcome");
  if (view.value.kind === "codes") return L("验证码", "Codes");
  if (view.value.kind === "replies") return L("已发送", "Sent");
  if (activeQuery.value) return L(`搜索：${activeQuery.value}`, `Search: ${activeQuery.value}`);
  if (view.value.kind === "alias") return viewAlias.value ? aliasName(viewAlias.value) : view.value.address;
  if (view.value.kind === "testmail") return view.value.address;
  if (view.value.kind === "account") return accountOf(view.value.account)?.display_email ?? view.value.account;
  return L("全部收件箱", "All inboxes");
});
/** 正在看的转发地址（列表里找不到时，比如刚被删，是 undefined） */
const viewAlias = computed(() => {
  const v = view.value;
  return v.kind === "alias" ? aliases.value.find((a) => a.address === v.address) : undefined;
});
const listSubtitle = computed(() => {
  if (view.value.kind === "library") return view.value.tab === "favorites" ? L("邮件和附件单独收藏，保存在本机", "Emails and files starred on this device") : L("跨邮箱查找文件，管理本机下载", "Find files across accounts and manage downloads");
  if (view.value.kind === "gate") return L("Agent 读写邮件前要先经你同意；它写的信默认等你确认，也可以授权它直接发", "Agents need your OK before reading or writing mail. Their drafts wait for you unless you let them send directly");
  if (view.value.kind === "totp") {
    const n = totpCount.value;
    return n
      ? L(`${n} 个网站的动态码 · 点一下复制`, `Codes for ${n} ${n === 1 ? "site" : "sites"} · Click to copy`)
      : L("网站登录要的动态码，在这里拿", "Get sign-in codes for your sites here");
  }
  if (view.value.kind === "digest") return digestSubtitle.value;
  if (view.value.kind === "contacts") return contactCount.value ? L(`${contactCount.value} 位联系人 · 只存在这台 Mac 上`, `${contactCount.value} ${contactCount.value === 1 ? "contact" : "contacts"} · Stored only on this Mac`) : L("常联系的人，写信时输名字就能找到", "People you write to, found by name when you compose");
  if (noAccounts.value) return L("添加一个邮箱就能开始", "Add a mailbox to get started");
  if (view.value.kind === "codes") return L("各账号最近的验证码邮件，点验证码直接复制", "Recent code emails from all accounts, click a code to copy");
  if (view.value.kind === "replies") {
    const n = replyItems.value.filter((r) => r.is_reply && r.uid && r.replied === false).length;
    const pending = replyItems.value.filter((r) => r.agent?.status === "pending").length;
    const parts = [L("各账号最近发出的信，新的在前", "Recent mail you sent from every account, newest first")];
    if (n) parts.push(L(`${n} 封回信对方还没回`, `${n} ${n === 1 ? "reply" : "replies"} unanswered`));
    if (pending) parts.push(L(`${pending} 封 Agent 草稿待确认`, `${pending} agent ${pending === 1 ? "draft" : "drafts"} to approve`));
    return parts.join(" · ");
  }
  const scopeName = { subject: L("主题", "subject"), sender: L("发件人", "sender"), body: L("正文", "body") }[activeScope.value];
  if (activeQuery.value) {
    const n = items.value.length;
    const where = currentAlias.value
      ? L(`发给 ${currentAlias.value} 的信`, `mail sent to ${currentAlias.value}`)
      : currentAccount.value ?? L("全部账号", "all accounts");
    return L(`在${where}的${scopeName}中，${n} 封`, `${n} ${n === 1 ? "message" : "messages"} by ${scopeName} in ${where}`);
  }
  if (view.value.kind === "alias") {
    const what = viewAlias.value?.catch_all
      ? L(`发到 ${view.value.address.slice(1)} 其他地址的信`, `Mail to other ${view.value.address.slice(1)} addresses`)
      : L(`发给 ${view.value.address} 的信`, `Mail sent to ${view.value.address}`);
    return L(`${what} · 转发到 ${view.value.account}`, `${what} · Forwarded to ${view.value.account}`);
  }
  if (view.value.kind === "testmail") {
    const t = currentTestAddress.value;
    if (!t) return L("临时测试邮箱", "Temporary test inbox");
    const parts = [t.provider_name];
    parts.push(t.retention_days ? L(`公开 · ${t.retention_days} 天后自动删除`, `Public · deleted after ${t.retention_days} days`) : L("公开收件箱", "Public inbox"));
    if (t.readable) parts.push(L(`共 ${items.value.length} 封 · 每 5 秒自动刷新`, `${items.value.length} ${items.value.length === 1 ? "message" : "messages"} · refreshes every 5 s`));
    else parts.push(L("在浏览器里看信", "Read in browser"));
    return parts.join(" · ");
  }
  if (view.value.kind === "account") {
    const acc = accounts.value.find((a) => a.key === currentAccount.value);
    const s = stats.value[currentAccount.value!];
    const parts = [acc ? providerLabel(acc.provider) : ""];
    if (typeof s?.total === "number") parts.push(L(`共 ${s.total} 封`, s.total === 1 ? "1 message" : `${s.total} messages`));
    if (typeof s?.unread === "number") parts.push(L(`${unreadText(s)} 封未读`, `${unreadText(s)} unread`));
    return parts.filter(Boolean).join(" · ");
  }
  const unread = Object.values(stats.value).map((s) => s.unread).filter((n): n is number => typeof n === "number");
  const na = accounts.value.length;
  const parts = [L(`${na} 个账号`, na === 1 ? "1 account" : `${na} accounts`)];
  const capped = Object.values(stats.value).some((s) => s.unread_capped);
  if (unread.length) parts.push(L(`${unread.reduce((a, b) => a + b, 0)}${capped ? "+" : ""} 封未读`, `${unread.reduce((a, b) => a + b, 0)}${capped ? "+" : ""} unread`));
  return parts.join(" · ");
});

// ---------- 阅读 ----------
const opened = ref<MessageSummary | null>(null);
const detail = ref<MessageDetail | null>(null);
const detailLoading = ref(false);
const detailError = ref("");
const marking = ref(false);
const markError = ref("");
let detailToken = 0;

const openKey = computed(() => (opened.value ? msgKey(opened.value) : ""));
const openedRead = computed(() => {
  if (!opened.value) return null;
  const inList = items.value.find((m) => msgKey(m) === openKey.value);
  return inList ? inList.read : opened.value.read;
});

function codeToSummary(c: CodeMail): MessageSummary {
  return { account: c.account, channel: accountOf(c.account)?.channel ?? "imap", index: 0, uid: c.uid, date: c.date, sender: c.sender,
    subject: c.subject, read: null, folder: "INBOX" };
}

async function openOriginal(m: MessageSummary) {
  await selectView({ kind: "account", account: m.account });
  if (currentAccount.value === m.account) void openMessage(m);
}

async function openMessage(m: MessageSummary) {
  opened.value = m;
  cursorKey.value = msgKey(m);
  const token = ++detailToken;
  detailError.value = "";
  markError.value = "";
  marking.value = false;
  try {
    const request = m.channel === "testmail"
      ? testmail.read(m.account, m.uid ?? "").then((full) => ({
          account: m.account,
          channel: "testmail",
          uid: full.id,
          folder: "INBOX",
          subject: full.subject,
          sender: full.sender,
          to: full.to,
          cc: "",
          date: full.date,
          body: full.body,
          html: full.html,
          codes: full.codes,
        }))
      : mail.read(m);
    detailLoading.value = request instanceof Promise;
    if (detailLoading.value) detail.value = null;
    const d = request instanceof Promise ? await request : request;
    if (token !== detailToken) return;
    detail.value = d;
    if (d.codes?.length) detailCodes.value = { ...detailCodes.value, [msgKey(m)]: d.codes };
  } catch (e) {
    if (token === detailToken) {
      detail.value = null;
      detailError.value = errText(e);
    }
  } finally {
    if (token === detailToken) detailLoading.value = false;
  }
}

/**
 * 从列表打开：被点的那一行「长」成阅读区顶部（View Transitions）。
 * 只给这一行和阅读区标题起同一个 view-transition-name，其余部分不截图、直接换；不支持或减少动态效果时直接打开。
 */
function openFromList(m: MessageSummary) {
  const key = msgKey(m);
  const doc = document as Document & { startViewTransition?: (cb: () => Promise<void>) => { finished: Promise<void> } };
  const sel = CSS.escape(key);
  const row = document.querySelector<HTMLElement>(`[data-key="${sel}"] .swipe-body, .card[data-key="${sel}"]`);
  if (!doc.startViewTransition || !row || listHidden.value || key === openKey.value || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    openMessage(m);
    return;
  }
  const root = document.documentElement;
  row.style.viewTransitionName = "mail-hero";
  root.classList.add("vt-open");
  const token = ++detailToken;
  const vt = doc.startViewTransition(async () => {
    row.style.viewTransitionName = "";
    if (token !== detailToken) return;
    root.classList.add("vt-new");
    openMessage(m);
    await nextTick();
  });
  vt.finished.finally(() => root.classList.remove("vt-open", "vt-new"));
}

/** 标已读 / 未读：阅读区动作栏、列表行悬停按钮、横滑、右键菜单、快捷键 U 共用。 */
async function markMessage(m: MessageSummary, read: boolean) {
  if (!canMark(m)) return;
  const token = detailToken;
  const isOpen = msgKey(m) === openKey.value;
  if (isOpen) {
    marking.value = true;
    markError.value = "";
  }
  try {
    const r = await wicket.mark(m, read);
    const value = typeof r.read === "boolean" ? r.read : read;
    if (opened.value && msgKey(opened.value) === msgKey(m)) opened.value = { ...opened.value, read: value };
    const inList = items.value.find((x) => msgKey(x) === msgKey(m));
    if (inList) inList.read = value;
    loadStats(m.account);
  } catch (e) {
    if (isOpen && token === detailToken) markError.value = errText(e);
    else showToast(L("没能标记：", "Couldn't mark: ") + errText(e));
  } finally {
    if (isOpen && token === detailToken) marking.value = false;
  }
}
function mark(read: boolean) {
  if (opened.value) markMessage(opened.value, read);
}

/** 阅读区标题里的「经转发地址 … 收到」；在这个地址自己的视图里不重复说 */
const openedAlias = computed(() => {
  const address = detail.value?.alias || opened.value?.alias;
  if (!address || (view.value.kind === "alias" && view.value.address === address)) return null;
  return { address, name: aliasLabel(address) };
});

const openIndex = computed(() => visibleRows.value.findIndex((m) => msgKey(m) === openKey.value));
const hasPrev = computed(() => openIndex.value > 0);
const hasNext = computed(() => openIndex.value >= 0 && openIndex.value < visibleRows.value.length - 1);
/** 打开上一封 / 下一封；还没打开过时从光标处或第一封开始。 */
function openAdjacent(delta: number) {
  const rows = visibleRows.value;
  if (!rows.length) return;
  let i = openIndex.value;
  if (i < 0) i = rows.findIndex((m) => msgKey(m) === cursorKey.value);
  const next = i < 0 ? 0 : i + delta;
  if (next < 0 || next >= rows.length) return;
  openMessage(rows[next]);
}

// ---------- 写信 / 回复 / 转发 ----------
const composeInit = ref<DraftInit | null>(null);
function startCompose(init: DraftInit | null = null) {
  if (!accounts.value.length) return;
  composeInit.value = init;
  composing.value = true;
}
/** 收这封信的邮箱自己的地址（含别名和转发地址）：回复全部时不写给自己 */
const ownAddresses = computed(() => {
  const a = detail.value && accountOf(detail.value.account);
  return a ? [a.email, a.display_email ?? "", ...aliases.value.filter((x) => x.target === a.email || x.target === a.key).map((x) => x.address)] : [];
});
const replyAllable = computed(() => !!detail.value && !detailLoading.value && canReplyAll(detail.value, ownAddresses.value));
function reply(all = false) {
  if (detail.value && !detailLoading.value) startCompose(replyDraft(detail.value, all, ownAddresses.value));
}
function draftKept(mode: DraftInit["mode"], fileCount: number) {
  const where = mode === "new" ? L("下次点「写信」接着写", "Compose again to pick it up")
    : mode === "reply" ? L("下次回复这封信时接着写", "reply to this message again to pick it up")
    : L("下次转发这封信时接着写", "forward this message again to pick it up");
  showToast(L(`没写完的内容已存在本机，${where}`, `Draft kept on this Mac; ${where}`) + (fileCount ? L("。附件要重新添加", ". Attachments need adding again") : ""));
}
function forward() {
  if (detail.value && !detailLoading.value) startCompose(forwardDraft(detail.value));
}
function closeCompose() {
  composing.value = false;
  composeInit.value = null;
}

// ---------- 快捷键面板、⌘K 命令面板、搜索入口 ----------
const showKeys = ref(false);
const showPalette = ref(false);
const toolbarRef = ref<InstanceType<typeof Toolbar>>();
const listView = computed(() => view.value.kind === "all" || view.value.kind === "account" || view.value.kind === "alias" || view.value.kind === "testmail");
const searchable = computed(() => !noAccounts.value && listView.value && view.value.kind !== "testmail");
async function focusSearch() {
  if (view.value.kind === "totp") {
    totpRef.value?.focusSearch();
    return;
  }
  if (!searchable.value) {
    if (noAccounts.value) return;
    selectView({ kind: "all" });
    await nextTick();
  }
  toolbarRef.value?.focusSearch();
}

// ---------- 键盘 ----------
const cursorKey = ref("");
const composing = ref(false);

const visibleRows = computed<MessageSummary[]>(() =>
  view.value.kind === "codes" ? codeItems.value.map(codeToSummary)
    : view.value.kind === "replies" ? replyItems.value.filter(canOpenReply).map(replyToSummary)
    : items.value,
);

const smoothScroll = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

function moveCursor(delta: number) {
  const rows = visibleRows.value;
  if (!rows.length) return;
  const i = rows.findIndex((m) => msgKey(m) === cursorKey.value);
  const next = !Number.isFinite(delta)
    ? (delta > 0 ? rows.length - 1 : 0)
    : i < 0 ? (delta > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, i + delta));
  cursorKey.value = msgKey(rows[next]);
}

// 侧栏宽度：拖动和双击恢复见 sidebarLayout.ts；这里是拖动条聚焦时用左右方向键调宽度
function resizeByKey(e: KeyboardEvent) {
  const step = e.shiftKey ? 40 : 10;
  if (e.key === "ArrowLeft") { e.preventDefault(); dragSidebarTo(sidebar.width - step); }
  else if (e.key === "ArrowRight") { e.preventDefault(); dragSidebarTo(sidebar.width + step); }
}

function onKeydown(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey;
  // ⇧⌘H 打码 / 取消打码：任何时候都能按（写信、命令面板开着也行），截图前随手一按
  if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "h") {
    e.preventDefault();
    toggleRedact();
    return;
  }
  if (mod && e.key.toLowerCase() === "n") {
    e.preventDefault();
    if (!composing.value) startCompose();
    return;
  }
  if (mod && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (!composing.value && !currentApproval.value) showPalette.value = !showPalette.value;
    return;
  }
  // ⌃⌘S 收起 / 展开侧栏（macOS 的通用快捷键）；写信、对话框开着也能按
  if (e.metaKey && e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
    e.preventDefault();
    toggleSidebar();
    return;
  }
  // ⌃⌘L 收起 / 展开邮件列表
  if (e.metaKey && e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "l") {
    e.preventDefault();
    if (hasList.value) toggleList();
    return;
  }
  if (showPalette.value) return;
  if (mod && e.key.toLowerCase() === "r") {
    e.preventDefault(); // 拦住 WebView 自带的整页刷新
    refresh();
    return;
  }
  if (composing.value || currentApproval.value || addDialog.value || agentOnboardList.value.length || checkDialog.value || showKeys.value || agentMailDialog.value || larkDialog.value || testmailDialog.value || aliasDialog.value || androidDialog.value) return;
  if (document.querySelector("dialog[open]")) return; // 身份验证器的添加 / 重命名 / 删除确认框开着
  const t = e.target as HTMLElement | null;
  const typing = !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
  if (typing || mod || e.altKey) return;
  // 焦点在按钮或链接上时，回车和空格留给它自己（比如侧栏按钮），不拿来开邮件
  const onControl = !!t && !!t.closest("button, a, [role=menuitem], summary");
  if (e.key === "?") {
    e.preventDefault();
    showKeys.value = true;
    return;
  }
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (key === KEYS.authenticator.toLowerCase()) {
    e.preventDefault();
    if (view.value.kind !== "totp") selectView({ kind: "totp" });
    return;
  }
  if (key === KEYS.digest.toLowerCase()) {
    e.preventDefault();
    if (view.value.kind !== "digest") selectView({ kind: "digest" });
    return;
  }
  if (view.value.kind === "totp" && e.key === "/") {
    e.preventDefault();
    focusSearch();
    return;
  }
  if (pageView.value) return;
  if (e.key === "/") {
    if (view.value.kind === "codes" || view.value.kind === "replies") return;
    e.preventDefault();
    focusSearch();
  } else if (key === "j" || key === "k") {
    e.preventDefault();
    openAdjacent(key === "j" ? 1 : -1);
  } else if (key === "r" && detail.value) {
    e.preventDefault();
    reply();
  } else if (key === "a" && replyAllable.value) {
    e.preventDefault();
    reply(true);
  } else if (key === "f" && detail.value) {
    e.preventDefault();
    forward();
  } else if (key === "u" && detail.value && !marking.value && opened.value && canMark(opened.value)) {
    e.preventDefault();
    mark(openedRead.value === false);
  } else if (key === "c") {
    const code = detail.value?.codes?.[0] ?? codesOf({ account: "", ...visibleRows.value.find((x) => msgKey(x) === cursorKey.value) })[0];
    if (code) {
      e.preventDefault();
      copyCode(code);
    }
  } else if (listHidden.value && ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
    return; // 列表收着，不去移动看不见的光标
  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    moveCursor(e.key === "ArrowDown" ? 1 : -1);
  } else if (e.key === "Home" || e.key === "End") {
    e.preventDefault();
    moveCursor(e.key === "Home" ? -Infinity : Infinity);
  } else if (e.key === "Enter" && !onControl) {
    const m = visibleRows.value.find((x) => msgKey(x) === cursorKey.value);
    if (m) {
      e.preventDefault();
      openFromList(m);
    }
  } else if (e.key === " " && !onControl) {
    // 空格：光标那封还没打开就打开；已经打开就往下翻页（Shift+空格往回翻），纯文字的信翻到底再打开下一封
    e.preventDefault();
    const m = visibleRows.value.find((x) => msgKey(x) === cursorKey.value) ?? visibleRows.value[0];
    if (!m) return;
    if (msgKey(m) !== openKey.value) {
      cursorKey.value = msgKey(m);
      openFromList(m);
      return;
    }
    if (!detail.value) return; // 正文还没到，别跳过这一封
    // 带排版的正文在 iframe 里，读不到有没有翻到底：只翻页，换信用 J / K
    const frame = mailFrameEl();
    if (frame) return pageMailFrame(frame, e.shiftKey);
    const page = document.querySelector<HTMLElement>(".reader .mail");
    const sc = page && page.scrollHeight > page.clientHeight + 2 ? page : null;
    const atEnd = !sc || sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
    if (e.shiftKey) sc?.scrollBy({ top: -sc.clientHeight * 0.85, behavior: smoothScroll() });
    else if (!atEnd) sc!.scrollBy({ top: sc!.clientHeight * 0.85, behavior: smoothScroll() });
    else openAdjacent(1);
  }
}

// ---------- 添加 / 管理邮箱 ----------
const noAccounts = computed(() => accountsReady.value && !accountsError.value && !accounts.value.length && view.value.kind !== "testmail");
/** 背后的极光：空态、授权页、身份验证器、没打开邮件时完整显示；在读信时压淡并停住 */
const auroraMode = computed<"hero" | "calm">(() =>
  pageView.value || noAccounts.value || !opened.value ? "hero" : "calm",
);
/** 添加邮箱对话框；带 email 时是「更换密码」。 */
const addDialog = ref<{ email?: string; provider?: string } | null>(null);
const ONBOARD_AGENT_DISMISSED = "wicket.onboard.agent-dismissed";
const agentOnboardList = ref<GateAgent[]>([]);
function closeAgentOnboard() {
  agentOnboardList.value = [];
  try { localStorage.setItem(ONBOARD_AGENT_DISMISSED, "1"); } catch {}
}
const checkDialog = ref<{ mode: "test" | "remove"; account: Account } | null>(null);

/** Agent Mail 的添加 / 重新登录（微信扫码）；relogin 是登录过期的那个地址 */
const agentMailDialog = ref<{ relogin?: string } | null>(null);
/** 飞书 / Lark 邮箱的接入 / 重新授权；relogin 是要重新授权的 lark-cli profile */
const larkDialog = ref<{ relogin?: string } | null>(null);
const testmailDialog = ref(false);
const androidDialog = ref(false);
const aliasDialog = ref(false);

/** 侧栏「添加邮箱」：Agent Mail 不填密码，走自己的对话框 */
function startAdd(provider?: string) {
  if (provider === "agentmail") agentMailDialog.value = {};
  else if (provider === "lark") larkDialog.value = {};
  else addDialog.value = provider ? { provider } : {};
}

async function onAgentMailDone(email: string, relogin: boolean) {
  agentMailDialog.value = null;
  larkDialog.value = null;
  showToast(relogin ? L(`${email} 已重新登录`, `Signed in again as ${email}`) : L(`已添加 ${email}`, `Added ${email}`));
  await loadAccounts();
  const acc = accounts.value.find((a) => a.email === email);
  if (acc && !relogin) selectView({ kind: "account", account: acc.key });
  else loadList();
  loadStats();
  loadCodes();
  void mailWatcher.tick();
}

function onAccountAction(kind: AccountAction, a: Account) {
  if (kind === "notify") return toggleAccountNotify(a);
  if (kind === "relogin" && isLark(a)) larkDialog.value = { relogin: a.lark_profile };
  else if (kind === "relogin") agentMailDialog.value = { relogin: a.email };
  else if (kind === "password") addDialog.value = { email: a.email, provider: a.provider };
  else checkDialog.value = { mode: kind, account: a };
}

async function onAccountAdded(r: AccountAddResult) {
  const wasEmpty = accounts.value.length === 0;
  addDialog.value = null;
  showToast(r.created ? L(`已添加 ${r.account.email}`, `Added ${r.account.email}`) : L(`已更新 ${r.account.email} 的密码`, `Updated password for ${r.account.email}`));
  await loadAccounts();
  selectView({ kind: "account", account: r.account.key });
  loadStats();
  if (wasEmpty && r.created) {
    let dismissed = false;
    try { dismissed = localStorage.getItem(ONBOARD_AGENT_DISMISSED) === "1"; } catch {}
    if (!dismissed) {
      if (!gateAgents.value) await loadAgents();
      const pending = (gateAgents.value?.agents ?? []).filter((a) => a.installed && a.connected === false);
      if (pending.length) agentOnboardList.value = pending;
    }
  }
}

function forgetMail(account: string) {
  ++generation;
  ++listToken;
  ++codesToken;
  clearTimeout(warmTimer);
  warmed = false;
  mail.clear();
  viewMemory.clear();
  listLoading.value = false;
  if (opened.value?.account === account) closeReader();
  for (const [key, p] of pendingOpen) if (p.mail.account === account) pendingOpen.delete(key);
  items.value = items.value.filter((m) => m.account !== account);
  recentCodes.value = recentCodes.value.filter((m) => m.account !== account);
  codeItems.value = codeItems.value.filter((m) => m.account !== account);
  sentItems.value = sentItems.value.filter((m) => m.account !== account);
  detailCodes.value = {};
}

async function onAccountRemoved(email: string) {
  forgetMail(email);
  checkDialog.value = null;
  showToast(L(`已移除 ${email}`, `Removed ${email}`));
  await loadAccounts();
  const { [email]: _gone, ...rest } = stats.value;
  stats.value = rest;
  if (currentAccount.value === email || view.value.kind === "all") selectView({ kind: "all" });
  else if (!pageView.value) loadList();
}

/** 错误条上的按钮：普通邮箱是「更换密码」，Agent Mail 是「重新登录」 */
function fixPassword(email: string) {
  const acc = accountOf(email);
  if (isLark(acc)) larkDialog.value = { relogin: acc?.lark_profile };
  else if (isAgently(acc)) agentMailDialog.value = { relogin: email };
  else addDialog.value = { email, provider: accountOf(email)?.provider };
}

/** 转发地址改过之后：重读列表；正在看的那个地址没了就回到它的账号 */
async function onAliasesChanged() {
  await loadAliases();
  const v = view.value;
  if (v.kind === "alias" && !aliases.value.some((a) => a.address === v.address)) selectView({ kind: "account", account: v.account });
  else if (listView.value) loadList(); // 行上的转发地址小标跟着变
}

function changePasswordFromCheck() {
  const a = checkDialog.value?.account;
  checkDialog.value = null;
  if (a) addDialog.value = { email: a.email, provider: a.provider };
}

async function onTestMailCreated(a: TestAddress) {
  await loadTestAddresses();
  if (a.readable) {
    testmailDialog.value = false;
    selectView({ kind: "testmail", address: a.address });
    showToast(L(`已生成并复制 ${a.address}`, `Created & copied ${a.address}`));
  }
}

async function onTestMailAction(kind: TestMailAction, a: TestAddress) {
  if (kind === "copy") {
    if (await copyText(a.address)) showToast(L("已复制地址", "Address copied"));
    return;
  }
  if (kind === "open") {
    void openExternal(a.web_url);
    return;
  }
  try {
    await testmail.forget(a.address);
    forgetMail(a.address);
    await loadTestAddresses();
    showToast(L(`已移除 ${a.address}`, `Removed ${a.address}`));
    if (view.value.kind === "testmail" && view.value.address === a.address) {
      selectView({ kind: "all" });
    } else if (!pageView.value) loadList();
  } catch (e) {
    showToast(errText(e));
  }
}

// ---------- 身份验证器：条目数给侧栏和空态卡片用；码只在视图里取 ----------
const totpRef = ref<InstanceType<typeof TotpView>>();
const totpCount = ref(0);
const totpLoading = ref(false);
async function loadTotpCount() {
  try {
    totpCount.value = (await totp.list()).length;
  } catch {
    // 只影响数字，视图里会显示完整错误
  }
}
// ---------- 邮件日报：视图自己读写设置，这里只接工具栏要的说明和加载状态 ----------
const digestRef = ref<InstanceType<typeof DigestView>>();
const contactsRef = ref<InstanceType<typeof ContactsView>>();
const contactCount = ref(0);
const contactsLoading = ref(false);
const digestSubtitle = ref("");
const digestLoading = ref(false);

async function openAuthenticator() {
  if (view.value.kind !== "totp") selectView({ kind: "totp" });
}

// ---------- 提示 ----------
async function exportAndroid() {
  const addresses = androidAddresses(accounts.value);
  if (!addresses.length) return showToast(L("没有启用的 IMAP 邮箱", "No active IMAP mailboxes"));
  if (!inTauri) return showToast(L("请在 Mac 客户端导出", "Export from the Mac app"));
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("export_android", { addresses });
    showToast(L("地址已存到下载文件夹。请在安卓端导入并授权", "Addresses saved to Downloads. Import and authorize on Android."));
  } catch {
    showToast(L("导出失败，请检查下载文件夹权限", "Export failed. Check Downloads permissions."));
  }
}

const toast = ref("");
let toastTimer: number | undefined;
function showToast(text: string) {
  toast.value = maskText(text);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = ""), 2600);
}
// 报错旁「反馈」按钮的结果也走同一个 toast
watch(feedbackToast, (t) => { if (t) showToast(t.text); });

// ---------- Agent 授权：每 5 秒轮询 gate status ----------
const gateStatus = ref<GateStatus | null>(null);
const gateLoading = ref(false);
const gateError = ref("");
const seenRequests = new Set<string>();
const seenDrafts = new Set<string>();
const seenSent = new Set<string>();
// 第一次读到的是已有的申请和草稿，不发通知；之后新出现的才提醒（gate 命令行在桌面端开着时不再自己发）
let gatePrimed = false;
function gateNotify(body: string) {
  if (document.hasFocus()) return;
  systemNotify("Wicket", body).catch(() => {});
}
const approvalQueue = ref<string[]>([]);
const gateFresh = ref(false);
let gateInFlight = false;
let gateAgain = false;
let gateTimer: number | undefined;
let testmailTimer: number | undefined;

const gateCount = computed(() => (gateStatus.value ? gateStatus.value.requests.length + gateStatus.value.drafts.length : 0));

/** 队列里第一条仍在待批的申请；在面板里已经处理掉的直接跳过。 */
const currentApproval = computed(() => {
  const pending = gateStatus.value?.requests ?? [];
  for (const id of approvalQueue.value) {
    const r = pending.find((x) => x.id === id);
    if (r) return r;
  }
  return null;
});
const approvalRemaining = computed(() => {
  const pending = new Set((gateStatus.value?.requests ?? []).map((r) => r.id));
  return approvalQueue.value.filter((id) => pending.has(id)).length - 1;
});

/**
 * 读一次 gate status。轮询时上一次没回来就跳过（force=false）；
 * 用户操作后的刷新（force=true）会排在当前这次之后再跑一遍。
 */
async function loadGate(force = true) {
  if (gateInFlight) {
    if (force) gateAgain = true;
    return;
  }
  gateInFlight = true;
  gateLoading.value = true;
  try {
    const s = await gate.status();
    gateError.value = "";
    let freshDraft = false;
    let freshRequest = false;
    for (const r of s.requests) {
      if (!seenRequests.has(r.id)) {
        seenRequests.add(r.id);
        approvalQueue.value.push(r.id);
        if (gatePrimed) freshRequest = true;
        if (gatePrimed) gateNotify(L(`${r.agent} 想要${actionsLabel(r.actions)}，打开 Wicket 审批`, `${r.agent} requests ${actionsLabel(r.actions)}. Open Wicket to review`));
      }
    }
    for (const d of s.drafts) {
      if (!seenDrafts.has(d.id)) {
        seenDrafts.add(d.id);
        freshDraft = true;
        if (gatePrimed) gateNotify(d.status === "failed"
          ? L(`${d.agent} 代你发信失败，草稿等你处理：${d.subject}`, `${d.agent} couldn't send; draft waiting for you: ${d.subject}`)
          : L(`${d.agent} 写好一封草稿等你确认：${d.subject}`, `${d.agent} wrote a draft for you to review: ${d.subject}`));
      }
    }
    for (const d of s.sent ?? []) {
      if (!seenSent.has(d.id)) {
        seenSent.add(d.id);
        if (gatePrimed && d.sent_by && d.sent_by !== "user") gateNotify(L(`${d.sent_by} 已代你发出：${d.subject}`, `${d.sent_by} sent: ${d.subject}`));
      }
    }
    gatePrimed = true;
    // 新的授权申请弹出来时，前台响一声；后台交给系统通知
    if (freshRequest && appFocused()) play("agent");
    if (freshDraft && view.value.kind !== "gate") gateFresh.value = true;
    const pending = new Set(s.requests.map((r) => r.id));
    approvalQueue.value = approvalQueue.value.filter((id) => pending.has(id));
    gateStatus.value = s;
  } catch (e) {
    gateError.value = errText(e);
  } finally {
    gateInFlight = false;
    gateLoading.value = false;
    if (gateAgain) {
      gateAgain = false;
      loadGate();
    }
  }
}

const dropApproval = (id: string) => (approvalQueue.value = approvalQueue.value.filter((x) => x !== id));
function onApprovalDone(id: string, message: string) {
  dropApproval(id);
  showToast(message);
  loadGate();
}
/** 稍后处理：仍在「Agent 授权」里等着，只是不再弹。给一条回执，免得用户以为申请没了。 */
const onApprovalLater = (id: string) => {
  dropApproval(id);
  showToast(L("已放到「Agent 授权」，稍后去那里批准或拒绝", "Saved in Agent access — approve or deny there later"));
};
/** 全部稍后：一次性收起排队的所有申请，都留在「Agent 授权」里，不动任何授权。 */
const onApprovalLaterAll = () => {
  const n = approvalQueue.value.length;
  approvalQueue.value = [];
  showToast(L(`已把 ${n} 条申请放到「Agent 授权」，稍后在那里处理`, `Saved ${n} requests in Agent access — handle them there later`));
};
function onGateChanged(message: string) {
  showToast(message);
  loadGate();
  loadAgents();
}

// ---------- 本机 Agent 探测：进「Agent 授权」时、操作后、每 30 秒读一次（侧栏要显示已授权的 Agent） ----------
const gateAgents = ref<GateAgents | null>(null);
const agentsError = ref("");
const agentsLoading = ref(false);
let agentsTimer: number | undefined;
async function loadAgents() {
  if (agentsLoading.value) return;
  agentsLoading.value = true;
  try {
    gateAgents.value = await gate.agents();
    agentsError.value = "";
  } catch (e) {
    agentsError.value = errText(e);
  } finally {
    agentsLoading.value = false;
  }
}
/** 有生效授权的 Agent，给侧栏叠图标用 */
const authorizedAgents = computed(() =>
  [...(gateAgents.value?.agents ?? []), ...(gateAgents.value?.others ?? [])]
    .filter((a) => a.grants.length)
    .map((a) => ({ id: a.id, label: a.label })),
);

watch(view, (v) => {
  if (v.kind === "gate") {
    gateFresh.value = false;
    loadGate();
    loadAgents();
  }
});

function closeReader() {
  ++detailToken;
  opened.value = null;
  detail.value = null;
  detailLoading.value = false;
  detailError.value = "";
  marking.value = false;
  markError.value = "";
}
watch(view, closeReader, { flush: "sync" });

// ---------- 版本更新 ----------
const appVersion = ref("");
const update = ref<AvailableUpdate | null>(null);
const updateDialog = ref<{ mode: "available" | "whatsnew" | "history"; entries?: ChangelogEntry[] } | null>(null);
const checkingUpdate = ref(false);
let updateTimer: number | undefined;

async function runUpdateCheck(manual: boolean) {
  if (checkingUpdate.value) return;
  checkingUpdate.value = true;
  try {
    const u = await checkForUpdate(manual);
    update.value = u;
    if (u && (manual || !updateDialog.value)) updateDialog.value = { mode: "available" };
    else if (!u && manual) showToast(L(`已经是最新版本（${appVersion.value}）`, `You're up to date (${appVersion.value})`));
  } catch (e) {
    if (manual) showToast(L("检查更新失败：", "Couldn't check for updates: ") + ((e as Error).message || String(e)));
    else console.warn("检查更新失败", e);
  } finally {
    checkingUpdate.value = false;
  }
}

function closeUpdateDialog() {
  const wasWhatsNew = updateDialog.value?.mode === "whatsnew";
  if (wasWhatsNew) markSeen(appVersion.value);
  // 看更新日志期间查到了新版本：关掉后接着提示
  updateDialog.value = wasWhatsNew && update.value ? { mode: "available" } : null;
}

async function initUpdates() {
  appVersion.value = await currentVersion();
  const fresh = pendingWhatsNew(appVersion.value);
  if (fresh.length) updateDialog.value = { mode: "whatsnew", entries: fresh };
  else markSeen(appVersion.value);
  window.setTimeout(() => runUpdateCheck(false), 5000);
  updateTimer = window.setInterval(() => runUpdateCheck(false), 6 * 3600 * 1000);
}

// 列表里出现过的发件人都数一遍：常来往的平台换成对方官网的图标当头像（senderLogos.ts）
watch(items, (rows) => noteSenders(rows));
watch(codeItems, (rows) => noteSenders(rows));

let stopMailKeys: (() => void) | null = null;
// 换信时正文的 iframe 可能整个换掉，焦点跟着没了，不一定有事件
watch(detail, reportMailFocus, { flush: "post" });
onMounted(() => {
  initSenderLogos();
  initGlass();
  window.addEventListener("keydown", onKeydown);
  stopMailKeys = watchMailKeys();
  loadAccounts();
  loadAliases();
  loadTestAddresses();
  loadStats();
  loadList();
  loadCodes();
  loadGate();
  loadTotpCount();
  loadAgents();
  agentsTimer = window.setInterval(loadAgents, 30_000);
  gateTimer = window.setInterval(() => loadGate(false), 5000);
  testmailTimer = window.setInterval(() => {
    if (!document.hidden && view.value.kind === "testmail" && currentTestAddress.value?.readable && !listLoading.value) {
      loadList({ silent: true });
    }
  }, 5000);
  initUpdates();
  void initTelemetry(appFocused);
  mailWatcher.start();
  if (nativeMac) {
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<string>("wicket-notice-click", event => void openNotice(event.payload))
    ).then(stop => { stopNoticeClicks = stop; });
  }
  if (notifySettings.enabled) void checkNotifications();
  window.addEventListener("focus", onAppFocus);
  window.addEventListener("pointerdown", onUserActivity, { passive: true });
  window.addEventListener("keydown", onUserActivity, { passive: true });
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  stopMailKeys?.();
  window.removeEventListener("focus", onAppFocus);
  window.removeEventListener("pointerdown", onUserActivity);
  window.removeEventListener("keydown", onUserActivity);
  stopNoticeClicks?.();
  mailWatcher.stop();
  clearTimeout(warmTimer);
  ++generation;
  mail.clear();
  clearInterval(gateTimer);
  clearInterval(testmailTimer);
  clearInterval(agentsTimer);
  clearInterval(updateTimer);
});
</script>

<template>
  <div
    class="app" :class="{ 'sidebar-collapsed': sidebar.collapsed, 'list-collapsed': listHidden, resizing: sidebarDragging }"
    :style="{ '--sidebar-w': sidebar.collapsed ? '0px' : `${sidebar.width}px`, ...(listHidden ? { '--list-w': '0px' } : {}) }"
  >
    <Atmosphere :mode="auroraMode" />
    <Sidebar
      @android="androidDialog = true"
      :inert="sidebar.collapsed"
      :aria-hidden="sidebar.collapsed || undefined"
      :accounts="accounts"
      :stats="stats"
      :view="view"
      :loading="accountsLoading"
      :error="accountsError"
      :tag-index="tagIndex"
      :account-dot="accountDot"
      :account-errors="sidebarErrors"
      :code-count="recentCodes.length"
      :gate-count="gateCount"
      :gate-fresh="gateFresh"
      :totp-count="totpCount"
      :authorized-agents="authorizedAgents"
      :aliases="aliases"
      :test-addresses="testAddresses"
      @select="selectView"
      @retry="loadAccounts"
      @add="startAdd"
      @test-mail="testmailDialog = true"
      @test-mail-action="onTestMailAction"
      @manage-aliases="aliasDialog = true"
      @action="onAccountAction"
      :version="appVersion"
      :update-version="update?.version ?? ''"
      :checking-update="checkingUpdate"
      @changelog="updateDialog = { mode: 'history', entries: CHANGELOG }"
      @check-update="update ? (updateDialog = { mode: 'available' }) : runUpdateCheck(true)"
    />
    <div
      v-if="!sidebar.collapsed" class="side-resizer" role="separator" aria-orientation="vertical" tabindex="0"
      :aria-valuenow="sidebar.width" :aria-valuemin="SIDEBAR_MIN" :aria-valuemax="SIDEBAR_MAX"
      :aria-label="L('侧栏宽度：拖动调整，拖到最窄再往左收起，双击恢复默认', 'Sidebar width: drag to resize, drag past the narrowest to hide, double-click to reset')"
      @pointerdown="startSidebarDrag" @dblclick="resetSidebarWidth" @keydown="resizeByKey"
    />
    <Toolbar
      ref="toolbarRef"
      :title="listTitle"
      :subtitle="listSubtitle"
      :searchable="searchable"
      :active-query="activeQuery"
      :loading="view.kind === 'gate' ? gateLoading : view.kind === 'totp' ? totpLoading : view.kind === 'digest' ? digestLoading : view.kind === 'contacts' ? contactsLoading : listLoading"
      :can-compose="accounts.length > 0"
      :wide="pageView || noAccounts"
      :sidebar-collapsed="sidebar.collapsed"
      :list-collapsed="hasList ? listCollapsed : null"
      @toggle-sidebar="toggleSidebar"
      @toggle-list="toggleList"
      @compose="startCompose()"
      @refresh="refresh"
      @search="onSearch"
      @shortcuts="showKeys = true"
    />
    <LibraryView v-if="view.kind === 'library'" ref="libraryRef" :tab="view.tab" :accounts="accounts" @open="openOriginal" @toast="showToast" />
    <TotpView
      v-else-if="view.kind === 'totp'"
      ref="totpRef"
      @toast="showToast"
      @count="(n: number) => (totpCount = n)"
      @loading="(b: boolean) => (totpLoading = b)"
    />
    <DigestView
      v-else-if="view.kind === 'digest'"
      ref="digestRef"
      :accounts="accounts"
      @toast="showToast"
      @subtitle="(s: string) => (digestSubtitle = s)"
      @loading="(b: boolean) => (digestLoading = b)"
    />
    <ContactsView
      v-else-if="view.kind === 'contacts'"
      ref="contactsRef"
      @toast="showToast"
      @count="(n: number) => (contactCount = n)"
      @loading="(b: boolean) => (contactsLoading = b)"
      @compose="(to: string) => startCompose({ to, cc: '', subject: '', body: '', focus: 'body', mode: 'new' })"
    />
    <GateView
      v-else-if="view.kind === 'gate'"
      :status="gateStatus"
      :loading="gateLoading"
      :error="gateError"
      :agents="gateAgents"
      :agents-error="agentsError"
      :agents-loading="agentsLoading"
      :accounts="accounts"
      :aliases="aliases"
      @refresh="loadGate()"
      @refresh-agents="loadAgents"
      @changed="onGateChanged"
    />
    <section v-else-if="noAccounts" class="welcome">
      <div class="welcome-inner">
        <div class="hero-logos" aria-hidden="true">
          <ProviderLogo provider="gmail" :size="44" />
          <ProviderLogo provider="163" :size="44" />
          <ProviderLogo provider="126" :size="44" />
          <ProviderLogo provider="qq" :size="44" />
        </div>
        <h1>{{ L("把你的邮箱都放到这里", "Bring all your mailboxes here") }}</h1>
        <p class="lead">{{ L("Gmail、163、126、QQ 邮箱都能绑定。", "Works with Gmail, 163, 126 and QQ Mail.") }}<br />{{ L("一个窗口收所有的信、取验证码。", "One window for all your mail and codes.") }}</p>
        <ul class="perks glass-card">
          <li><span class="perk-ico"><Icon name="inbox" /></span><span><b>{{ L("一个收件箱", "One inbox") }}</b>{{ L("所有账号的新邮件按时间排在一起", "New mail from every account, sorted by time") }}</span></li>
          <li><span class="perk-ico"><Icon name="key" /></span><span><b>{{ L("验证码一键复制", "One-click codes") }}</b>{{ L("自动从邮件里找出验证码", "Verification codes are pulled from your mail automatically") }}</span></li>
          <li><span class="perk-ico"><Icon name="shield" /></span><span><b>{{ L("Agent 要你点头", "Agents ask first") }}</b>{{ L("AI 读信、发信前都先问你", "AI asks you before reading or sending mail") }}</span></li>
        </ul>
        <button class="btn primary big" @click="addDialog = {}"><Icon name="plus" />{{ L("添加第一个邮箱", "Add your first mailbox") }}</button>
        <p class="fine">{{ L("密码保存在本机钥匙串，只用来收发你的邮件", "Passwords stay in this Mac's Keychain and are only used for your mail") }}</p>
      </div>
    </section>
    <CodesView
      v-else-if="view.kind === 'codes'"
      :inert="listHidden"
      :items="codeItems"
      :account-errors="accountErrors"
      :loading="listLoading"
      :error="listError"
      :open-key="openKey"
      :cursor-key="cursorKey"
      :account-of="accountOf"
      :account-dot="accountDot"
      @open="(c) => openFromList(codeToSummary(c))"
      @refresh="refresh"
      @fix-password="fixPassword"
    />
    <RepliesView
      v-else-if="view.kind === 'replies'"
      :inert="listHidden"
      v-model:filter="sentFilter"
      :items="replyItems"
      :account-errors="accountErrors"
      :loading="listLoading"
      :error="listError"
      :open-key="openKey"
      :cursor-key="cursorKey"
      :account-of="accountOf"
      :account-dot="accountDot"
      @open="(r) => openFromList(replyToSummary(r))"
      @open-reply="openMessage"
      @gate="selectView({ kind: 'gate' })"
      @refresh="refresh"
      @fix-password="fixPassword"
    />
    <section v-else-if="view.kind === 'testmail' && currentTestAddress && !currentTestAddress.readable" class="list-pane testmail-web">
      <div class="testmail-card glass-card">
        <span class="perk-ico"><Icon name="flask" :size="18" /></span>
        <p class="testmail-addr selectable">{{ currentTestAddress.address }}</p>
        <p class="testmail-note">{{ L(`${currentTestAddress.provider_name} 不提供收信接口，需要在浏览器里查看邮件。`, `${currentTestAddress.provider_name} has no API, so mail is read in your browser.`) }}</p>
        <div class="testmail-actions">
          <button class="btn" @click="onTestMailAction('copy', currentTestAddress)">{{ L("复制地址", "Copy address") }}</button>
          <button class="btn primary" @click="onTestMailAction('open', currentTestAddress)">{{ L("在浏览器打开 ↗", "Open in browser ↗") }}</button>
        </div>
      </div>
    </section>
    <MessageList
      v-else
      :inert="listHidden"
      :items="items"
      :account-errors="accountErrors"
      :loading="listLoading"
      :error="listError"
      :cursor-key="cursorKey"
      :open-key="openKey"
      :show-account="view.kind === 'all'"
      :active-query="activeQuery"
      :account-of="accountOf"
      :account-dot="accountDot"
      :codes-of="codesOf"
      :copied-code="copiedCode"
      :can-mark="canMark"
      :show-alias="view.kind !== 'alias'"
      :alias-label="aliasLabel"
      @open="openFromList"
      @cursor="(k: string) => (cursorKey = k)"
      @toast="showToast"
      @refresh="refresh"
      @mark="markMessage"
      @copy="copyCode"
      @fix-password="fixPassword"
    />
    <Reader
      v-if="!pageView && !noAccounts"
      :has-open="!!opened"
      :list-hidden="listHidden"
      @show-list="listCollapsed = false"
      :summary="opened"
      :detail="detail"
      :loading="detailLoading"
      :error="detailError"
      :read="openedRead"
      :marking="marking"
      :mark-error="markError"
      :has-prev="hasPrev"
      :has-next="hasNext"
      :account="opened ? accountOf(opened.account) : undefined"
      :account-dot="opened ? accountDot(opened.account) : undefined"
      :can-mark="opened ? canMark(opened) : true"
      :alias="openedAlias"
      :latest-code="latestCode"
      :can-compose="accounts.length > 0"
      :can-search="!noAccounts"
      :copied-code="copiedCode"
      @retry="opened && openMessage(opened)"
      @mark="mark"
      :can-reply-all="replyAllable"
      @reply="reply()"
      @reply-all="reply(true)"
      @forward="forward"
      @prev="openAdjacent(-1)"
      @next="openAdjacent(1)"
      @copy="copyCode"
      @compose="startCompose()"
      @search="focusSearch"
      :totp-count="totpCount"
      @authenticator="openAuthenticator"
      @shortcuts="showKeys = true"
    />
    <Compose
      v-if="composing"
      :accounts="accounts"
      :default-from="currentAccount"
      :init="composeInit"
      @close="closeCompose"
      @kept="draftKept"
      @sent="(to) => { play('sent'); showToast(L(`已发送给 ${to}`, `Sent to ${to}`)); if (view.kind === 'replies') refresh(); }"
    />
    <ShortcutPanel v-if="showKeys" @close="showKeys = false" />
    <CommandPalette
      v-if="showPalette"
      :accounts="accounts"
      :items="visibleRows"
      :agents="gateAgents"
      :aliases="aliases"
      :test-addresses="testAddresses"
      @manage-aliases="aliasDialog = true"
      @agent-mail="agentMailDialog = {}"
      @lark-mail="larkDialog = {}"
      @test-mail="testmailDialog = true"
      @toggle-notify="toggleNotify"
      @test-notify="checkNotifications(true)"
      @close="showPalette = false"
      @view="(v: View) => selectView(v, { focusList: true })"
      @open="(m: MessageSummary) => { cursorKey = msgKey(m); openFromList(m); }"
      @search="(q: string) => { if (!listView) selectView({ kind: 'all' }); onSearch(q, 'subject'); }"
      @compose="startCompose()"
      @toast="showToast"
      @agents-changed="(msg: string) => onGateChanged(msg)"
    />
    <ContextMenu />
    <GateApproval
      v-if="currentApproval"
      :key="currentApproval.id"
      :request="currentApproval"
      :remaining="approvalRemaining"
      :accounts="accounts"
      :agents="gateAgents"
      @done="(msg) => onApprovalDone(currentApproval!.id, msg)"
      @later="onApprovalLater(currentApproval!.id)"
      @later-all="onApprovalLaterAll"
    />
    <AccountDialog
      v-if="addDialog"
      :email="addDialog.email"
      :provider="addDialog.provider"
      @close="addDialog = null"
      @added="onAccountAdded"
      @agent-mail="addDialog = null; agentMailDialog = {}"
      @lark-mail="addDialog = null; larkDialog = {}"
      @test-mail="addDialog = null; testmailDialog = true"
    />
    <AgentOnboardSheet
      v-if="agentOnboardList.length"
      :agents="agentOnboardList"
      @close="closeAgentOnboard"
      @connected="(msg: string) => onGateChanged(msg)"
    />
    <TestmailDialog v-if="testmailDialog" @close="testmailDialog = false" @created="onTestMailCreated" @changed="loadTestAddresses" />
    <LarkMailDialog
      v-if="larkDialog"
      :relogin="larkDialog.relogin"
      @close="larkDialog = null"
      @done="onAgentMailDone"
    />
    <AgentMailDialog
      v-if="agentMailDialog"
      :accounts="accounts"
      :relogin="agentMailDialog.relogin"
      @close="agentMailDialog = null"
      @done="onAgentMailDone"
    />
    <AndroidDialog v-if="androidDialog" :accounts="accounts" @close="androidDialog = false" @export="exportAndroid" />
    <AliasDialog
      v-if="aliasDialog"
      :accounts="accounts"
      @close="aliasDialog = false"
      @changed="onAliasesChanged"
      @toast="showToast"
    />
    <AccountCheck
      v-if="checkDialog"
      :key="checkDialog.mode + checkDialog.account.key"
      :mode="checkDialog.mode"
      :account="checkDialog.account"
      @close="checkDialog = null"
      @removed="onAccountRemoved"
      @change-password="changePasswordFromCheck"
    />
    <!-- Agent 审批框优先，审完再弹更新相关的窗，不叠两层模态 -->
    <UpdateDialog
      v-if="updateDialog && !currentApproval"
      :key="updateDialog.mode"
      :mode="updateDialog.mode"
      :current="appVersion"
      :update="update"
      :entries="updateDialog.entries"
      @close="closeUpdateDialog"
      @later="updateDialog = null"
      @skip="(v) => { skipVersion(v); update = null; updateDialog = null; }"
    />
    <TelemetryNotice
      v-if="showTelemetryNotice && !currentApproval && !updateDialog"
      @done="onTelemetryNoticeDone"
    />
    <Transition name="toast">
      <div v-if="toast" class="toast glass" role="status">{{ toast }}</div>
    </Transition>
  </div>
</template>

<style scoped>
.app {
  display: grid; height: 100%; isolation: isolate;
  grid-template-columns: var(--sidebar-w) var(--list-w) minmax(0, 1fr);
  grid-template-rows: var(--toolbar-h) minmax(0, 1fr);
}
.app { transition: grid-template-columns 220ms cubic-bezier(.2, .8, .2, 1); }
.app.resizing { transition: none; cursor: col-resize; user-select: none; }
@media (prefers-reduced-motion: reduce) { .app { transition: none; } }
.app :deep(.sidebar) { overflow: hidden; min-width: 0; }
/* 邮件列表收起：和侧栏一样把这一栏的宽度收到 0，收完再隐藏，不留 1px 的边线；列表还在，展开时滚动位置不变 */
.app :deep(.list-pane) { overflow: hidden; transition: visibility 0s; }
.list-collapsed :deep(.list-pane) { visibility: hidden; transition: visibility 0s 220ms; }
@media (prefers-reduced-motion: reduce) { .list-collapsed :deep(.list-pane) { transition: none; } }
.side-resizer {
  grid-row: 1 / span 2; grid-column: 1; justify-self: end; z-index: 6;
  width: 7px; margin-right: -4px; cursor: col-resize; touch-action: none; outline: none;
}
.side-resizer::after {
  content: ""; display: block; width: 2px; height: 100%; margin-inline: auto;
  background: var(--accent); opacity: 0; transition: opacity var(--dur) ease;
}
.side-resizer:hover::after, .side-resizer:focus-visible::after, .resizing .side-resizer::after { opacity: .55; }
.welcome { grid-row: 2; grid-column: 2 / span 2; display: grid; place-items: center; overflow-y: auto; padding: 32px; }
.welcome-inner { display: flex; flex-direction: column; align-items: center; max-width: 440px; text-align: center; }
.hero-logos { display: flex; gap: 12px; margin-bottom: 24px; }
.welcome h1 { margin: 0; font-size: 24px; font-weight: 700; letter-spacing: -0.01em; }
.lead { margin: 8px 0 24px; color: var(--text-2); line-height: 1.6; font-size: 14px; }
.perks { list-style: none; margin: 0 0 28px; padding: 16px; display: flex; flex-direction: column; gap: 12px; width: 100%; text-align: left; border-radius: 14px; }
.perks li { display: flex; align-items: center; gap: 12px; color: var(--text-3); font-size: 12.5px; }
.perks b { display: block; color: var(--text); font-size: 13px; font-weight: 600; }
.perk-ico { width: 32px; height: 32px; flex: none; border-radius: 8px; display: grid; place-items: center; background: var(--bg-chip); color: var(--accent); }
button.btn.big { height: 36px; padding: 0 20px; font-size: 14px; }
.fine { margin: 12px 0 0; font-size: 12px; color: var(--text-3); }
.testmail-web {
  grid-row: 2; grid-column: 2; display: grid; place-items: center; padding: 20px;
  background: var(--bg-list); border-right: 1px solid var(--hairline);
}
.testmail-card {
  display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px;
  padding: 20px 18px; border-radius: 14px; max-width: 280px;
}
.testmail-addr { margin: 0; font-size: 13px; font-weight: 600; word-break: break-all; }
.testmail-note { margin: 0; font-size: 12px; color: var(--text-3); line-height: 1.5; }
.testmail-actions { display: flex; gap: 8px; margin-top: 4px; }
.toast {
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 50;
  color: var(--text);
  padding: 8px 16px; border-radius: 18px; font-size: 13px; font-weight: 500;
}
</style>
