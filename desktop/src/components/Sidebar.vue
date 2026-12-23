<script setup lang="ts">
import MailSkeleton from "./MailSkeleton.vue";
import { computed, ref } from "vue";
import { popupMenu } from "../native";
import type { TestAddress } from "../api";
import { notifySettings } from "../newMail";
import { isAgently, isLark, type Account, type Alias, type Stats, type View } from "../types";
import { KEYS } from "../shortcuts";
import { aliasName, providerLabel, unreadText } from "../util";
import { redacted } from "../redact";
import Icon from "./Icon.vue";
import ProviderLogo from "./ProviderLogo.vue";
import AgentLogo from "./AgentLogo.vue";
import BrandMark from "./BrandMark.vue";
import { L } from "../i18n";
import { communityLinks, openCommunity } from "../community";

const props = defineProps<{
  accounts: Account[];
  stats: Record<string, Stats>;
  view: View;
  loading: boolean;
  error: string;
  tagIndex: (account: string) => number;
  /** 这次收信失败的账号（key → 报错原文），账号行上标一个「!」，不用翻到收件箱顶部才知道 */
  accountErrors?: Record<string, string>;
  /** 同一服务商有多个账号时返回账号色，用来在标识角上区分 */
  accountDot: (account: string) => string | undefined;
  /** 最近的验证码邮件数 */
  codeCount: number;
  /** 待批申请 + 待发草稿 */
  gateCount: number;
  /** 有你还没看过的新申请或新草稿 */
  gateFresh: boolean;
  /** 身份验证器里的条目数 */
  totpCount: number;
  /** 有生效授权的 Agent，叠成小图标显示 */
  authorizedAgents: { id: string; label: string }[];
  /** 转发地址（Cloudflare Email Routing），挂在它转发到的账号下面 */
  aliases: Alias[];
  /** 已添加的临时测试邮箱 */
  testAddresses: TestAddress[];
  version: string;
  /** 有新版本时是它的版本号，否则空 */
  updateVersion: string;
  checkingUpdate: boolean;
}>();
export type AccountAction = "test" | "password" | "remove" | "relogin" | "notify";
export type TestMailAction = "copy" | "open" | "remove";
const emit = defineEmits<{
  android: [];
  select: [View]; retry: []; add: [provider?: string]; action: [kind: AccountAction, account: Account];
  changelog: []; checkUpdate: []; manageAliases: []; testMail: []; testMailAction: [kind: TestMailAction, address: TestAddress];
}>();

// 开源入口：点一下弹菜单（Star / 反馈 / 贡献 / 官网）
function openCommunityMenu(e: MouseEvent) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  void popupMenu(communityLinks().map((l) => ({ label: l.label, action: () => openCommunity(l.id) })), { clientX: r.left, clientY: r.top - 8 });
}

// 账号行菜单：右键或点悬停出现的「⋯」打开，macOS 原生菜单
const menuFor = ref("");
async function openMenu(a: Account, e: MouseEvent) {
  menuFor.value = a.key;
  // Agent Mail 没有密码，登录在 agently-cli 里：只有「重新登录」和「移除」
  await popupMenu([
    ...(isLark(a)
      ? [{ label: L("重新授权（浏览器）", "Authorize again (browser)"), action: () => emit("action", "relogin", a) }]
      : isAgently(a)
      ? [{ label: L("重新登录（微信扫码）", "Sign in again (WeChat QR)"), action: () => emit("action", "relogin", a) }]
      : [
          { label: L("重新验证", "Verify again"), action: () => emit("action", "test", a) },
          { label: L("更换密码", "Change password"), action: () => emit("action", "password", a) },
        ]),
    { label: notifySettings.muted.includes(a.key) ? L("新邮件提醒我", "Notify me of new mail") : L("新邮件不提醒", "Don't notify me of new mail"), action: () => emit("action", "notify", a) },
    ...(aliasesOf(a).length ? [{ label: L("管理转发地址…", "Manage forwarding addresses…"), action: () => emit("manageAliases") }] : []),
    { separator: true },
    { label: L("移除…", "Remove…"), danger: true, action: () => emit("action", "remove", a) },
  ], e);
  menuFor.value = "";
}

async function openTestMenu(a: TestAddress, e: MouseEvent) {
  menuFor.value = `test:${a.address}`;
  await popupMenu([
    { label: L("复制地址", "Copy address"), action: () => emit("testMailAction", "copy", a) },
    { label: L("在浏览器打开", "Open in browser"), action: () => emit("testMailAction", "open", a) },
    { separator: true },
    { label: L("从列表去掉", "Remove from list"), danger: true, action: () => emit("testMailAction", "remove", a) },
  ], e);
  menuFor.value = "";
}

// ---------- 转发地址：挂在账号下面，可以收起；收起状态存本机 ----------
const COLLAPSED_KEY = "wicket.sidebar.aliasCollapsed";
function readCollapsed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
const collapsed = ref<string[]>(readCollapsed());
function toggleAliases(key: string) {
  collapsed.value = collapsed.value.includes(key) ? collapsed.value.filter((k) => k !== key) : [...collapsed.value, key];
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed.value));
  } catch {
    /* 存不下就只对本次生效 */
  }
}
const aliasesOf = (a: Account) => props.aliases.filter((x) => x.enabled !== false && (x.target === a.email || x.target === a.key));
const aliasActive = (address: string) => props.view.kind === "alias" && props.view.address === address;
/** 收起时，正在看的那个转发地址所在的账号仍然展开，免得选中项看不见 */
const aliasesOpen = (a: Account) => !collapsed.value.includes(a.key) || aliasesOf(a).some((x) => aliasActive(x.address));

const totalUnread = computed(() => {
  const ns = Object.values(props.stats).map((s) => s.unread).filter((n): n is number => typeof n === "number");
  return ns.length ? ns.reduce((a, b) => a + b, 0) : null;
});
/** 有账号的未读数封顶了（Agent Mail 最多数到 50），总数后面也带个 + */
const totalCapped = computed(() => Object.values(props.stats).some((s) => s.unread_capped));

const isActive = (v: View) =>
  v.kind === props.view.kind &&
  (v.kind !== "library" || (props.view.kind === "library" && v.tab === props.view.tab)) &&
  (v.kind !== "account" || (props.view.kind === "account" && props.view.account === v.account)) &&
  (v.kind !== "testmail" || (props.view.kind === "testmail" && props.view.address === v.address));
</script>

<template>
  <nav class="sidebar" :aria-label="L('邮箱', 'Mailboxes')">
    <!-- 顶部留给红黄绿三个窗口按钮，整条可拖动窗口 -->
    <div class="traffic" data-tauri-drag-region />

    <div class="scroll">
      <div class="heading">{{ L("邮件", "Mail") }}</div>
      <div class="group">
        <button class="item" :class="{ active: isActive({ kind: 'all' }) }" :aria-current="isActive({ kind: 'all' }) ? 'page' : undefined" @click="emit('select', { kind: 'all' })">
          <span class="ico"><Icon name="inbox" /></span>
          <span class="name">{{ L("全部收件箱", "All inboxes") }}</span>
          <span v-if="totalUnread" class="badge" :aria-label="L(`${totalCapped ? '至少 ' : ''}${totalUnread} 封未读`, `${totalCapped ? 'At least ' : ''}${totalUnread} unread`)">{{ totalUnread }}{{ totalCapped ? "+" : "" }}</span>
        </button>
        <button
          class="item"
          :class="{ active: isActive({ kind: 'replies' }) }"
          :aria-current="isActive({ kind: 'replies' }) ? 'page' : undefined"
          :title="L('你发出去的回信：对方回没回、哪些是 Agent 代发', 'Replies you sent: who wrote back, which ones an agent sent')"
          @click="emit('select', { kind: 'replies' })"
        >
          <span class="ico"><Icon name="reply" /></span>
          <span class="name">{{ L("我的回信", "My replies") }}</span>
        </button>
        <button v-for="tab in (['favorites', 'files'] as const)" :key="tab" class="item"
          :class="{ active: isActive({ kind: 'library', tab }) }" :aria-current="isActive({ kind: 'library', tab }) ? 'page' : undefined"
          @click="emit('select', { kind: 'library', tab })">
          <span class="ico"><Icon :name="tab === 'favorites' ? 'star' : 'clip'" /></span>
          <span class="name">{{ tab === "favorites" ? L("收藏", "Favorites") : L("附件", "Attachments") }}</span>
        </button>
        <button
          class="item"
          :class="{ active: isActive({ kind: 'contacts' }) }"
          :aria-current="isActive({ kind: 'contacts' }) ? 'page' : undefined"
          :title="L('常联系的人：邮箱、手机号、微信号', 'People you write to: email, phone, WeChat')"
          @click="emit('select', { kind: 'contacts' })"
        >
          <span class="ico"><Icon name="at" /></span>
          <span class="name">{{ L("通讯录", "Contacts") }}</span>
        </button>
      </div>

      <div class="heading">{{ L("工具", "Tools") }}</div>
      <div class="group">
        <button class="item" :class="{ active: isActive({ kind: 'codes' }) }" :aria-current="isActive({ kind: 'codes' }) ? 'page' : undefined" @click="emit('select', { kind: 'codes' })">
          <span class="ico"><Icon name="key" /></span>
          <span class="name">{{ L("验证码", "Codes") }}</span>
          <span v-if="codeCount" class="badge" :aria-label="L(`最近 ${codeCount} 封验证码邮件`, codeCount === 1 ? '1 recent code email' : `${codeCount} recent code emails`)">{{ codeCount }}</span>
        </button>
        <button
          class="item"
          :class="{ active: isActive({ kind: 'totp' }) }"
          :aria-current="isActive({ kind: 'totp' }) ? 'page' : undefined"
          :title="L(`网站登录用的动态码（${KEYS.authenticator}）`, `One-time codes for signing in to sites (${KEYS.authenticator})`)"
          @click="emit('select', { kind: 'totp' })"
        >
          <span class="ico"><Icon name="authenticator" /></span>
          <span class="name">{{ L("身份验证器", "Authenticator") }}</span>
          <span v-if="totpCount" class="badge" :aria-label="L(`${totpCount} 个网站`, totpCount === 1 ? '1 site' : `${totpCount} sites`)">{{ totpCount }}</span>
        </button>
        <button
          class="item"
          :class="{ active: isActive({ kind: 'gate' }) }"
          :aria-current="isActive({ kind: 'gate' }) ? 'page' : undefined"
          @click="emit('select', { kind: 'gate' })"
        >
          <span class="ico"><Icon name="shield" /></span>
          <span class="name">{{ L("Agent 授权", "Agent access") }}</span>
          <span
            v-if="authorizedAgents.length" class="agent-stack"
            :title="L(`已授权：${authorizedAgents.map((a) => a.label).join('、')}`, `Authorized: ${authorizedAgents.map((a) => a.label).join(', ')}`)"
            :aria-label="L(`已授权 ${authorizedAgents.length} 个 Agent：${authorizedAgents.map((a) => a.label).join('、')}`, `${authorizedAgents.length} authorized ${authorizedAgents.length === 1 ? 'agent' : 'agents'}: ${authorizedAgents.map((a) => a.label).join(', ')}`)"
          >
            <AgentLogo v-for="a in authorizedAgents.slice(0, 3)" :key="a.id" :id="a.id" :label="a.label" :size="16" ring />
            <span v-if="authorizedAgents.length > 3" class="stack-more">+{{ authorizedAgents.length - 3 }}</span>
          </span>
          <span v-if="gateCount" class="badge" :class="{ strong: gateFresh }" :aria-label="L(`${gateCount} 件待处理`, `${gateCount} pending`)">{{ gateCount }}</span>
        </button>
        <button
          class="item"
          :class="{ active: isActive({ kind: 'digest' }) }"
          :aria-current="isActive({ kind: 'digest' }) ? 'page' : undefined"
          :title="L(`把新邮件总结成日报，推到飞书或企业微信群（${KEYS.digest}）`, `Sum up new mail in a daily digest and push it to a Lark or WeCom group (${KEYS.digest})`)"
          @click="emit('select', { kind: 'digest' })"
        >
          <span class="ico"><Icon name="digest" /></span>
          <span class="name">{{ L("邮件日报", "Mail digest") }}</span>
        </button>
      </div>

      <div class="heading">
        <span>{{ L("账号", "Accounts") }}</span>
        <span class="head-actions">
          <button v-if="accounts.length" class="icon add" :aria-label="L('扫码同步到安卓', 'Pair with Android')" :data-tip="L('扫码同步到安卓', 'Pair with Android')" data-tip-end @click="emit('android')">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="3.5" y="1" width="9" height="14" rx="2"/><path d="M6.5 12.5h3"/></svg>
          </button>
          <button class="icon add" :aria-label="L('转发地址', 'Forwarding addresses')" :data-tip="L('转发地址（Cloudflare）', 'Forwarding addresses (Cloudflare)')" data-tip-end @click="emit('manageAliases')"><Icon name="route" :size="14" /></button>
          <button class="icon add" :aria-label="L('添加邮箱', 'Add mailbox')" :data-tip="L('添加邮箱', 'Add mailbox')" data-tip-end @click="emit('add')"><Icon name="plus" :size="14" /></button>
        </span>
      </div>
      <div class="group accounts" :aria-busy="loading">
        <MailSkeleton v-if="loading && !accounts.length" kind="accounts" :label="L('正在读取账号…', 'Loading accounts…')" />
        <div v-report v-else-if="error" class="hint err">
          <span class="selectable">{{ error }}</span>
          <button class="btn" @click="emit('retry')">{{ L("重试", "Retry") }}</button>
        </div>
        <div v-else-if="!accounts.length" class="hint">{{ L("还没有绑定邮箱", "No mailboxes yet") }}</div>
        <template v-for="a in accounts" :key="a.key">
        <div
          class="row"
          :class="{ 'menu-open': menuFor === a.key }"
          @contextmenu.prevent="openMenu(a, $event)"
        >
          <button
            class="item account"
            :class="{ active: isActive({ kind: 'account', account: a.key }), failed: !!accountErrors?.[a.key] }"
            :aria-current="isActive({ kind: 'account', account: a.key }) ? 'page' : undefined"
            :title="(redacted ? providerLabel(a.provider) : `${providerLabel(a.provider)} · ${a.display_email ?? a.email}`) + (accountErrors?.[a.key] ? `\n${accountErrors[a.key]}` : '')"
            @click="emit('select', { kind: 'account', account: a.key })"
          >
            <ProviderLogo :provider="a.provider" :size="18" :dot="accountDot(a.key)" />
            <span v-redact class="name">
              <span class="local">{{ (a.display_email ?? a.email).split("@")[0] }}</span><span class="domain">@{{ (a.display_email ?? a.email).split("@")[1] }}</span>
            </span>
            <span v-if="accountErrors?.[a.key]" class="badge fail" :aria-label="L(`收信失败：${accountErrors[a.key]}`, `Can't fetch mail: ${accountErrors[a.key]}`)">!</span>
            <span v-else-if="stats[a.key]?.unread" class="badge" :aria-label="L(`${stats[a.key].unread_capped ? '至少 ' : ''}${stats[a.key].unread} 封未读`, `${stats[a.key].unread_capped ? 'At least ' : ''}${stats[a.key].unread} unread`)">{{ unreadText(stats[a.key]) }}</span>
          </button>
          <button class="icon more" :aria-label="L(`${a.display_email ?? a.email} 的更多操作`, `More actions for ${a.display_email ?? a.email}`)" aria-haspopup="menu" @click="openMenu(a, $event)">
            <Icon name="more" :size="14" />
          </button>
        </div>
        <!-- 转到这个邮箱的转发地址 -->
        <div v-if="aliasesOf(a).length" class="aliases">
          <button
            class="alias-toggle" :aria-expanded="aliasesOpen(a)" :aria-controls="`aliases-${a.key}`"
            @click="toggleAliases(a.key)"
          >
            <Icon name="chevron" :size="12" class="chev" :class="{ shut: !aliasesOpen(a) }" />{{ L(`${aliasesOf(a).length} 个转发地址`, aliasesOf(a).length === 1 ? "1 forwarding address" : `${aliasesOf(a).length} forwarding addresses`) }}
          </button>
          <div v-if="aliasesOpen(a)" :id="`aliases-${a.key}`" class="alias-list">
            <button
              v-for="x in aliasesOf(a)" :key="x.address" class="item alias"
              :class="{ active: aliasActive(x.address) }" :aria-current="aliasActive(x.address) ? 'page' : undefined"
              :title="redacted ? L('转发地址', 'Forwarding address') : `${x.address} → ${x.target}`"
              @click="emit('select', { kind: 'alias', address: x.address, account: a.key })"
            >
              <span class="ico"><Icon name="route" :size="13" /></span>
              <span v-redact="!x.label" class="name">{{ aliasName(x) }}</span>
            </button>
          </div>
        </div>
        </template>
      </div>

      <div class="heading">
        <span>{{ L("临时邮箱", "Test inboxes") }}</span>
        <span class="head-actions">
          <button class="icon add" :aria-label="L('生成临时邮箱', 'New test inbox')" :data-tip="L('生成临时邮箱', 'New test inbox')" data-tip-end @click="emit('testMail')"><Icon name="plus" :size="14" /></button>
        </span>
      </div>
      <div class="group accounts" :aria-busy="loading">
        <div v-if="!testAddresses.length" class="hint">{{ L("还没有临时邮箱", "No test inboxes yet") }}</div>
        <div
          v-for="t in testAddresses"
          :key="t.address"
          class="row"
          :class="{ 'menu-open': menuFor === `test:${t.address}` }"
          @contextmenu.prevent="openTestMenu(t, $event)"
        >
          <button
            class="item account"
            :class="{ active: isActive({ kind: 'testmail', address: t.address }) }"
            :aria-current="isActive({ kind: 'testmail', address: t.address }) ? 'page' : undefined"
            :title="redacted ? t.provider_name : `${t.provider_name} · ${t.address}`"
            @click="emit('select', { kind: 'testmail', address: t.address })"
          >
            <span class="ico"><Icon name="flask" :size="15" /></span>
            <span v-redact class="name">
              <span class="local">{{ t.address.split("@")[0] }}</span><span class="domain">@{{ t.address.split("@")[1] }}</span>
            </span>
          </button>
          <button class="icon more" :aria-label="L(`${t.address} 的更多操作`, `More actions for ${t.address}`)" aria-haspopup="menu" @click="openTestMenu(t, $event)">
            <Icon name="more" :size="14" />
          </button>
        </div>
      </div>
    </div>

    <div v-if="!loading && !error" class="foot">
      <!-- 快捷添加只在还没有邮箱时出现；有了以后用「账号」旁的 +，把高度让给菜单 -->
      <template v-if="!accounts.length">
      <div class="quick-head">
        <span class="quick-label">{{ L("添加邮箱", "Add mailbox") }}</span>
        <button class="quick-more" :aria-label="L('添加其他邮箱', 'Add another mailbox')" :data-tip="L('其他邮箱（126、QQ）', 'Other mailboxes (126, QQ)')" data-tip-end @click="emit('add')">
          {{ L("其他", "Other") }}<Icon name="plus" :size="11" />
        </button>
      </div>
      <div class="quick-add">
        <button class="add-mail" :data-tip="L('添加一个 Gmail 邮箱', 'Add a Gmail account')" @click="emit('add', 'gmail')">
          <ProviderLogo provider="gmail" :size="16" /><span>Gmail</span>
        </button>
        <button class="add-mail" :data-tip="L('添加一个 163 邮箱', 'Add a 163 account')" data-tip-end @click="emit('add', '163')">
          <ProviderLogo provider="163" :size="16" /><span>163</span>
        </button>
        <button class="add-mail" :data-tip="L('QQ 邮箱为 Agent 打造的专属邮箱，微信扫码登录', 'Mailbox built by QQ Mail for agents, sign in with WeChat')" @click="emit('add', 'agentmail')">
          <ProviderLogo provider="agentmail" :size="16" /><span>Agent Mail</span>
        </button>
        <button class="add-mail" :data-tip="L('自行新增飞书或 Lark 邮箱，在浏览器里授权', 'Add a Feishu or Lark mailbox and authorize it in the browser')" @click="emit('add', 'lark')" data-tip-end>
          <ProviderLogo provider="feishu" :size="16" /><span>{{ L("飞书 / Lark", "Feishu / Lark") }}</span>
        </button>
      </div>
      </template>
      <!-- 反馈入口：不藏在小星星菜单里，直接开 GitHub Issues -->
      <button class="item feedback" :title="L('MIT 开源项目：去 GitHub 提功能或报 Bug', 'MIT open source: request features or report bugs on GitHub')" @click="openCommunity('issues')">
        <span class="ico"><Icon name="send" /></span>
        <span class="name">{{ L("反馈问题", "Send feedback") }}</span>
      </button>
      <div class="version-line">
        <BrandMark
          class="brand-link" :lit="!!updateVersion" :aria-label="`Wicket ${version || '…'}`"
          :data-tip="L('看看每个版本更新了什么', 'See what changed in each version')" data-tip-start data-tip-up @click="emit('changelog')"
        >{{ version || "…" }}</BrandMark>
        <span class="sep" aria-hidden="true">·</span>
        <button v-if="updateVersion" class="ver-link has-update" @click="emit('checkUpdate')">
          <span class="upd-dot" aria-hidden="true" />{{ L(`${updateVersion} 可更新`, `${updateVersion} available`) }}
        </button>
        <button v-else class="ver-link" :disabled="checkingUpdate" @click="emit('checkUpdate')">
          {{ checkingUpdate ? L("正在检查…", "Checking…") : L("检查更新", "Check for updates") }}
        </button>
        <button class="star-link" :aria-label="L('MIT 开源项目与帮助', 'MIT open source and help')" :data-tip="L('MIT 开源，为保护隐私而生 · 点 Star 支持、查源码、去 GitHub 提 Issue', 'MIT open source, built for privacy · Star, inspect code, or open an issue')" @click="openCommunityMenu" data-tip-end data-tip-up>
          <!-- 英文的「Check for updates」更长，这一行放不下再多一个词，只留星标 -->
          <Icon name="star" :size="12" /><span class="star-label">{{ L("Star", "") }}</span>
        </button>
      </div>
    </div>

  </nav>
</template>

<style scoped>
/* 桌面端：底下是系统 sidebar 材质（原生毛玻璃），这里只叠一层很薄的色，不再自己 blur。
   浏览器预览：body 垫了实色 + 气质轨氛围，看起来接近。降低透明度时 --bg-sidebar 换成实色（styles.css）。 */
.sidebar {
  grid-row: 1 / span 2; grid-column: 1; min-height: 0;
  display: flex; flex-direction: column;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--hairline);
}
.traffic { height: var(--toolbar-h); flex: none; }
.scroll { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: 8px; }
.group { padding: 0 8px; display: flex; flex-direction: column; gap: 2px; }
.heading {
  display: flex; align-items: center; justify-content: space-between; height: 24px;
  margin-top: 16px; padding: 0 8px 0 16px; font-size: 11px; font-weight: 600; color: var(--text-3);
}
.heading:first-child { margin-top: 0; }
.heading .add { width: 22px; height: 22px; }
.head-actions { display: inline-flex; gap: 2px; }
.aliases { display: flex; flex-direction: column; gap: 1px; padding-left: 18px; }
.alias-toggle {
  display: flex; align-items: center; gap: 4px; height: 22px; padding: 0 8px; border: 0; border-radius: var(--r-s);
  background: transparent; color: var(--text-3); font-size: 11px; font-weight: 500; cursor: default; text-align: left;
}
.alias-toggle:hover { background: var(--bg-hover); color: var(--text-2); }
.chev { transition: rotate var(--dur-fast) ease; }
.chev.shut { rotate: -90deg; }
.alias-list { display: flex; flex-direction: column; gap: 1px; padding-bottom: 2px; }
.item.alias { height: 26px; font-size: 12.5px; }
.item.alias .ico { width: 16px; color: var(--text-3); }
.item.alias.active .ico { color: var(--accent); }
.item {
  display: flex; align-items: center; gap: 8px; width: 100%; height: 30px; padding: 0 8px;
  border: 0; border-radius: var(--r-s); background: transparent; text-align: left; cursor: default; color: var(--text);
  transition: background-color var(--dur-fast) ease;
}
.item:hover { background: var(--bg-hover); }
.item.active { background: var(--bg-selected); }
.item.active .ico { color: var(--accent); }
.ico { width: 18px; display: grid; place-items: center; color: var(--accent); flex: none; }
.name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.account { height: 32px; --dot-ring: var(--window); }
.agent-stack { display: inline-flex; align-items: center; flex: none; --dot-ring: var(--window); }
.agent-stack > :not(:first-child) { margin-left: -5px; }
.stack-more { margin-left: 3px !important; font-size: 10.5px; font-weight: 600; color: var(--text-3); font-variant-numeric: tabular-nums; }
.account .domain { color: var(--text-3); }
.account.failed .name { color: var(--text-3); }
.badge.fail { background: var(--error); color: #fff; font-weight: 700; min-width: 16px; text-align: center; }
.row { position: relative; }
.row .more { position: absolute; right: 4px; top: 4px; width: 24px; height: 24px; opacity: 0; }
.row:hover .more, .row.menu-open .more, .row .more:focus-visible { opacity: 1; }
.row:hover .account, .row.menu-open .account { padding-right: 32px; }
.row:hover .account .badge, .row.menu-open .account .badge { display: none; }
.foot { flex: none; padding: 8px 12px 8px; }
.item.feedback { width: calc(100% + 8px); margin: 0 -4px; color: var(--text-2); }
.item.feedback .ico { color: var(--text-3); }
.quick-add + .item.feedback { margin-top: 6px; }
.add-mail {
  min-width: 0; height: 30px; padding: 0 6px; display: flex; align-items: center; gap: 5px;
  border: 1px solid var(--hairline); border-radius: var(--radius); background: transparent;
  color: var(--text-2); cursor: pointer; font-size: 12px; font-weight: 500;
}
.add-mail span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.add-mail:hover { background: var(--bg-hover); color: var(--text); border-color: var(--border-strong); }
.quick-head { display: flex; align-items: center; justify-content: space-between; padding: 0 4px 6px; }
.quick-label { font-size: 11px; font-weight: 600; color: var(--text-3); }
.quick-more {
  display: inline-flex; align-items: center; gap: 3px; padding: 0; border: 0; background: none;
  color: var(--text-3); font-size: 11px; cursor: pointer;
}
.quick-more:hover { color: var(--text); }
.quick-add { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.version-line { display: flex; align-items: center; gap: 6px; margin-top: 6px; padding: 3px 0 0; border-top: 1px solid var(--hairline); font-size: 11px; color: var(--text-3); container-type: inline-size; }
/* 侧栏拖到最窄时这一行放不下：先收起装饰用的间隔点和「Star」的字（星标还在），再放不下就让更新这一格自己省略。始终不折行、不挤走星标 */
@container (max-width: 169px) {
  .sep, .star-label { display: none; }
}
/* 有更新时文字更长，再宽一点就得收 */
@container (max-width: 197px) {
  :has(.has-update) :is(.sep, .star-label) { display: none; }
}
/* 标志在它的方框里左右各留了约 4px 白边：整体左移，让门身的左边和上面各行的图标对齐 */
.brand-link { margin-left: -1px; }
.ver-link {
  flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  padding: 0; border: 0; background: none; color: var(--text-3); font-size: 11px; cursor: pointer; display: block;
}
.star-link {
  margin-left: auto; flex: none; display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none;
  color: var(--text-3); font-size: 11px; cursor: pointer;
}
.star-link svg { color: #e3b341; }
.star-link:hover { color: var(--text); }
.ver-link:hover:not(:disabled) { color: var(--text); }
.ver-link.has-update { color: var(--accent); font-weight: 600; }
.upd-dot { display: inline-block; vertical-align: middle; margin-right: 4px; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
.plus {
  width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center;
  background: var(--accent-fill); color: var(--text-on-accent);
}
.hint { padding: 8px; color: var(--text-3); font-size: 12px; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.hint.err { color: var(--error); word-break: break-word; }
</style>
