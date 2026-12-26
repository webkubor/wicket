<script setup lang="ts">
import { entry } from "../library";
import FavoriteButton from "./FavoriteButton.vue";
import MailSkeleton from "./MailSkeleton.vue";
import AttachmentList from "./AttachmentList.vue";
import { logoFor } from "../senderLogos";
import { isSystemLocal } from "../senderRules";
import { adaptsToTheme, loadReaderFont, mailSrcdoc, READER_PAD, READING_WIDTH, readerFontKey, readerFonts } from "../mailFrame";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { KEYS } from "../shortcuts";
import type { Account, CodeMail, MessageDetail } from "../types";
import { fullTime, parseSender, relativeTime } from "../util";
import { addContact, contactsLoaded, findContact, loadContacts } from "../contacts";
import Avatar from "./Avatar.vue";
import CodeChips from "./CodeChips.vue";
import Icon from "./Icon.vue";
import ProviderLogo from "./ProviderLogo.vue";
import { hasAddr } from "../redact";
import { L } from "../i18n";

const props = defineProps<{
  /** 有没有打开某封邮件（加载中也算） */
  hasOpen: boolean;
  /** 邮件列表收起了：空态里给一个展开入口 */
  listHidden?: boolean;
  detail: MessageDetail | null;
  loading: boolean;
  error: string;
  read: boolean | null;
  marking: boolean;
  markError: string;
  hasPrev: boolean;
  hasNext: boolean;
  /** 这封信是哪个账号收到的 */
  account?: Account;
  accountDot?: string;
  /** 空态卡片用：最近一封验证码邮件 */
  latestCode: CodeMail | null;
  canCompose: boolean;
  /** 除了发件人还有别的收件人：多给一个「回复全部」 */
  canReplyAll?: boolean;
  canSearch: boolean;
  copiedCode: string;
  /** 身份验证器里的条目数 */
  totpCount: number;
  /** 这封信能不能标已读 / 未读（Agent Mail 不能，按钮不给） */
  canMark?: boolean;
  /** 这封信经哪个转发地址来的（在这个地址自己的视图里不传） */
  alias?: { address: string; name: string } | null;
  /** 列表里的那一行：正文还没回来时先用它画标题区（打开邮件的过渡从这一行长过来） */
  summary?: { sender: string; subject: string; date: string } | null;
}>();
const emit = defineEmits<{
  retry: []; mark: [read: boolean]; reply: []; replyAll: []; forward: []; prev: []; next: []; copy: [code: string];
  compose: []; search: []; authenticator: []; shortcuts: []; showList: [];
}>();

/** 标题区的数据：正文回来前用列表里的摘要顶上，标题区不会空一下 */
const head = computed(() => {
  const d = props.detail && !props.loading ? props.detail : null;
  const src = d ?? props.summary;
  return src ? { subject: src.subject, sender: parseSender(src.sender), date: src.date } : null;
});
// ---------- 发件人在不在通讯录 ----------
onMounted(() => void loadContacts());

// 刚到（5 分钟内）还没复制过的验证码：那张卡片的边上走一道流光，提醒「有码可以直接拿」；复制过或放久了就停
const now = ref(Date.now());
const clock = window.setInterval(() => (now.value = Date.now()), 20_000);
onBeforeUnmount(() => window.clearInterval(clock));
const codeIsFresh = computed(() => {
  const c = props.latestCode;
  if (!c || props.copiedCode === c.codes[0]) return false;
  const t = Date.parse(c.date);
  return Number.isFinite(t) && now.value - t < 5 * 60_000;
});
const senderContact = computed(() => (head.value?.sender.addr ? findContact(head.value.sender.addr) : undefined));
const senderTip = computed(() => {
  const c = senderContact.value;
  if (!c) return "";
  return [c.name, c.company, c.phone && L(`手机 ${c.phone}`, `Phone ${c.phone}`), c.wechat && L(`微信 ${c.wechat}`, `WeChat ${c.wechat}`)].filter(Boolean).join(" · ");
});
/** 通知类发件地址（noreply 之类）不值得存，不显示按钮 */
const canSaveSender = computed(() => {
  const addr = head.value?.sender.addr ?? "";
  return contactsLoaded.value && /@/.test(addr) && !isSystemLocal(addr.slice(0, addr.lastIndexOf("@")));
});
const savingSender = ref(false);
const saveSenderError = ref("");
async function saveSender() {
  const h = head.value;
  if (!h) return;
  savingSender.value = true;
  saveSenderError.value = "";
  try {
    await addContact({ name: h.sender.name && h.sender.name !== h.sender.addr ? h.sender.name : "", emails: [h.sender.addr] });
  } catch (e) {
    saveSenderError.value = (e as Error).message;
  } finally {
    savingSender.value = false;
  }
}
watch(() => head.value?.sender.addr, () => (saveSenderError.value = ""));
const firstCode = computed(() => props.detail?.codes?.[0] ?? "");
/** 发件人没写名字时 name 就是地址，只显示一遍 */
const senderNamed = computed(() => !!head.value && head.value.sender.name.toLowerCase() !== head.value.sender.addr.toLowerCase());
// 标题下面只留一行「发给谁」，完整的收件人、抄送、收件账号、转发地址点「详情」再看
const infoOpen = ref(false);
watch(() => props.detail, () => (infoOpen.value = false));
/** 引号里的逗号是名字的一部分，不当分隔 */
const splitPeople = (v: string) => (v.match(/(?:"[^"]*"|[^,;"])+/g) ?? []).map((x) => x.trim()).filter(Boolean);
const toLine = computed(() => {
  const all = [...splitPeople(props.detail?.to ?? ""), ...splitPeople(props.detail?.cc ?? "")];
  return { first: all[0] ? parseSender(all[0]).name : "", more: Math.max(0, all.length - 1) };
});
const ready = computed(() => !!props.detail && !props.loading);
/** 自己账号发出的信（「我的回信」里打开的已发送）显示「发件账号」 */
const sentByAccount = computed(() => {
  const addr = head.value?.sender.addr?.toLowerCase();
  const a = props.account;
  return !!addr && !!a && [a.email, a.display_email].some((e) => e?.toLowerCase() === addr);
});

// HTML 邮件放进 sandbox iframe（不给 allow-scripts / allow-same-origin），再加一层 CSP 禁脚本。
// 只给 allow-popups：信里的链接（「立即订阅」之类）点了才能发出新窗口请求，
// App 在原生层拦下这个请求、交给系统默认浏览器打开（见 src-tauri/src/lib.rs 的 on_new_window）。
// 没设计过的邮件跟着色板走，设计过的放白底（见 mailFrame.ts）。
const readerFont = ref(loadReaderFont());
watch(readerFont, (value) => {
  try { localStorage.setItem(readerFontKey, value); } catch { /* 仅本次生效 */ }
});
const srcdoc = computed(() => {
  const html = props.detail?.html?.trim();
  return html ? mailSrcdoc(html, READER_PAD, readerFont.value, true) : "";
});
const htmlAdapts = computed(() => !!props.detail?.html && adaptsToTheme(props.detail.html));
</script>

<template>
  <section class="reader" :class="{ idle: !hasOpen }" :aria-label="L('阅读', 'Reader')">
    <template v-if="hasOpen">
      <!-- 动作栏 -->
      <div class="actionbar" role="toolbar" :aria-label="L('邮件操作', 'Message actions')">
        <button class="btn ghost" :disabled="!ready || !canCompose" :aria-label="L('回复', 'Reply')" :data-tip="L(`回复（${KEYS.reply}）`, `Reply (${KEYS.reply})`)" data-tip-start @click="emit('reply')">
          <Icon name="reply" /><span class="lbl">{{ L("回复", "Reply") }}</span>
        </button>
        <button v-if="canReplyAll" class="btn ghost" :disabled="!ready || !canCompose" :aria-label="L('回复全部', 'Reply all')" :data-tip="L(`回复全部（${KEYS.replyAll}）`, `Reply all (${KEYS.replyAll})`)" @click="emit('replyAll')">
          <Icon name="replyAll" /><span class="lbl">{{ L("回复全部", "Reply all") }}</span>
        </button>
        <button class="btn ghost" :disabled="!ready || !canCompose" :aria-label="L('转发', 'Forward')" :data-tip="L(`转发（${KEYS.forward}）`, `Forward (${KEYS.forward})`)" @click="emit('forward')">
          <Icon name="forward" /><span class="lbl">{{ L("转发", "Forward") }}</span>
        </button>
        <span v-if="canMark !== false" class="sep" aria-hidden="true" />
        <!-- 已读状态未知时（如从验证码列表打开）两个按钮都给 -->
        <button v-if="canMark !== false && read !== true" class="btn ghost" :disabled="!ready || marking" :aria-label="L('标为已读', 'Mark as read')" :data-tip="L(`标为已读（${KEYS.toggleRead}）`, `Mark as read (${KEYS.toggleRead})`)" @click="emit('mark', true)">
          <Icon name="markRead" /><span class="lbl">{{ L("标为已读", "Mark as read") }}</span>
        </button>
        <button v-if="canMark !== false && read !== false" class="btn ghost" :disabled="!ready || marking" :aria-label="L('标为未读', 'Mark as unread')" :data-tip="L(`标为未读（${KEYS.toggleRead}）`, `Mark as unread (${KEYS.toggleRead})`)" @click="emit('mark', false)">
          <Icon name="markUnread" /><span class="lbl">{{ L("标为未读", "Mark as unread") }}</span>
        </button>
        <span v-if="marking" class="marking" role="status">{{ L("正在更新…", "Updating…") }}</span>
        <button
          v-if="ready && firstCode"
          class="btn code-btn"
          :data-tip="L(`复制验证码（${KEYS.copyCode}）`, `Copy code (${KEYS.copyCode})`)"
          @click="emit('copy', firstCode)"
        >
          <Icon :name="copiedCode === firstCode ? 'check' : 'copy'" />
          <span class="lbl">{{ copiedCode === firstCode ? L("已复制", "Copied") : L("复制验证码", "Copy code") }}</span><span v-redact class="digits">{{ firstCode }}</span>
        </button>
        <FavoriteButton v-if="ready && detail?.uid && detail.channel !== 'testmail'" :row="entry(detail)" />
        <span class="spacer" />
        <label class="font-picker" :data-tip="L('正文字体', 'Reading font')" data-tip-end>
          <span aria-hidden="true">Aa</span><span class="font-label">{{ L("正文字体", "Reading font") }}</span>
          <Icon name="down" :size="12" />
          <select v-model="readerFont" :aria-label="L('正文字体', 'Reading font')">
            <option value="system">{{ L("系统默认", "System") }}</option>
            <option value="serif">{{ L("宋体", "Serif") }}</option>
            <option value="mono">{{ L("等宽", "Monospace") }}</option>
            <option value="original">{{ L("保留原文", "As sent") }}</option>
          </select>
        </label>
        <div class="nav">
          <button class="icon" :aria-label="L('上一封', 'Previous')" :data-tip="L(`上一封（${KEYS.prev}）`, `Previous (${KEYS.prev})`)" data-tip-end :disabled="!hasPrev" @click="emit('prev')"><Icon name="up" /></button>
          <button class="icon" :aria-label="L('下一封', 'Next')" :data-tip="L(`下一封（${KEYS.next}）`, `Next (${KEYS.next})`)" data-tip-end :disabled="!hasNext" @click="emit('next')"><Icon name="down" /></button>
        </div>
      </div>

      <article class="mail" :style="{ '--reading-w': `${READING_WIDTH}px` }" :aria-busy="loading">
        <div v-report v-if="markError" class="mark-err selectable" role="alert">{{ markError }}</div>
        <header v-if="head" class="meta hero selectable" tabindex="-1">
          <h2>{{ head.subject || L("（无主题）", "(No subject)") }}</h2>
          <div class="from">
            <Avatar :name="head.sender.name" :size="36" :logo="logoFor(head.sender.addr)" />
            <div class="who">
              <div class="name-line">
                <b v-redact="hasAddr(head.sender.name)">{{ head.sender.name }}</b>
                <span v-if="senderNamed" v-redact class="addr">{{ head.sender.addr }}</span>
                <span v-if="senderContact" class="ct-chip" :data-tip="senderTip || undefined"><Icon name="at" :size="11" />{{ L("通讯录", "Contact") }}</span>
              </div>
              <div v-if="ready" class="to-line">
                <ProviderLogo v-if="account && !sentByAccount" :provider="account.provider" :size="13" :dot="accountDot" />
                <span class="to-text">
                  <template v-if="alias">{{ L("发到 ", "To ") }}<span class="alias-chip"><span v-redact="hasAddr(alias.name)">{{ alias.name }}</span></span></template>
                  <template v-else>{{ L("发给 ", "To ") }}<span v-redact="hasAddr(toLine.first)">{{ toLine.first || "—" }}</span><template v-if="toLine.more">{{ L(` 等 ${toLine.more + 1} 人`, ` and ${toLine.more} more`) }}</template></template>
                </span>
                <button class="more" :aria-expanded="infoOpen" @click="infoOpen = !infoOpen">
                  {{ infoOpen ? L("收起", "Hide") : L("详情", "Details") }}<Icon :name="infoOpen ? 'up' : 'down'" :size="11" />
                </button>
              </div>
              <div v-else-if="loading" class="to-line pending" aria-hidden="true" />
            </div>
            <time :datetime="head.date" :title="fullTime(head.date)">{{ fullTime(head.date) }}</time>
          </div>
          <dl v-if="ready && infoOpen" class="info">
            <dt>{{ L("发件人", "From") }}</dt>
            <dd>
              <template v-if="senderNamed"><span v-redact="hasAddr(head.sender.name)">{{ head.sender.name }}</span>{{ " " }}</template><span v-redact>{{ head.sender.addr }}</span>
              <button v-if="!senderContact && canSaveSender" class="ct-save" :disabled="savingSender" @click="saveSender">
                {{ savingSender ? L("存入中…", "Saving…") : L("存入通讯录", "Save to contacts") }}
              </button>
              <div v-report v-if="saveSenderError" class="ct-err">{{ saveSenderError }}</div>
            </dd>
            <dt>{{ L("收件人", "To") }}</dt>
            <dd v-redact="hasAddr(detail!.to)">{{ detail!.to || "—" }}</dd>
            <template v-if="detail!.cc"><dt>{{ L("抄送", "Cc") }}</dt><dd v-redact="hasAddr(detail!.cc)">{{ detail!.cc }}</dd></template>
            <template v-if="alias"><dt>{{ L("转发地址", "Forwarded via") }}</dt><dd v-redact>{{ alias.address }}</dd></template>
            <template v-if="account">
              <dt>{{ sentByAccount ? L("发件账号", "Sent from") : L("收件账号", "Received by") }}</dt>
              <dd class="acct"><ProviderLogo :provider="account.provider" :size="13" :dot="accountDot" /><span v-redact>{{ account.display_email ?? account.email }}</span></dd>
            </template>
          </dl>
        </header>
        <MailSkeleton v-if="loading" kind="body" :label="L('正在打开邮件…', 'Opening message…')" />
        <div v-else-if="error" class="state grow">
          <div v-report class="err">{{ error }}</div>
          <button class="btn" @click="emit('retry')">{{ L("重试", "Retry") }}</button>
        </div>
        <template v-else-if="detail">
        <AttachmentList v-if="detail.attachments?.length" :key="JSON.stringify([detail.account, detail.folder, detail.uid])" :mail="detail" />
        <div v-if="detail.codes?.length" class="codes">
          <div class="label">{{ L("邮件里的验证码，点一下复制", "Codes in this message, click to copy") }}</div>
          <CodeChips :codes="detail.codes" />
        </div>
        <iframe v-if="srcdoc" class="html" :class="htmlAdapts ? 'adapt' : 'canvas'" sandbox="allow-popups" :srcdoc="srcdoc" :title="L('邮件正文', 'Message body')" referrerpolicy="no-referrer" />
          <pre v-else class="text selectable" :style="{ fontFamily: readerFonts[readerFont] }">{{ detail.body || L("（正文为空）", "(Empty body)") }}</pre>
        </template>
      </article>
    </template>

    <!-- 空态：没选中邮件时给出常用动作 -->
    <div v-else class="empty">
      <div class="empty-inner">
        <h2>{{ listHidden ? L("邮件列表收起来了", "The message list is hidden") : L("选一封邮件来阅读", "Select a message to read") }}</h2>
        <button v-if="listHidden" class="btn show-list" @click="emit('showList')"><Icon name="listPane" />{{ L("展开邮件列表", "Show message list") }}<kbd>{{ KEYS.list }}</kbd></button>
        <p v-else class="lead">{{ L("或者直接从这里开始", "Or start here") }}</p>
        <div class="cards">
          <button class="card glass-card lift" :disabled="!canCompose" @click="emit('compose')">
            <span class="c-ico blue"><Icon name="compose" :size="18" /></span>
            <span class="c-title">{{ L("写信", "New message") }}</span>
            <span class="c-sub">{{ canCompose ? L("从任意一个邮箱发出", "Send from any mailbox") : L("先添加一个邮箱", "Add a mailbox first") }}</span>
            <kbd class="c-key">⌘N</kbd>
          </button>
          <button class="card glass-card lift" :disabled="!canSearch" @click="emit('search')">
            <span class="c-ico gray"><Icon name="search" :size="18" /></span>
            <span class="c-title">{{ L("搜索邮件", "Search mail") }}</span>
            <span class="c-sub">{{ L("按主题、发件人或正文", "By subject, sender or body") }}</span>
            <kbd class="c-key">/</kbd>
          </button>
          <button class="card glass-card lift" :class="{ 'flow-rim': codeIsFresh }" :disabled="!latestCode" @click="latestCode && emit('copy', latestCode.codes[0])">
            <span class="c-ico green"><Icon name="key" :size="18" /></span>
            <span class="c-title">
              {{ latestCode && copiedCode === latestCode.codes[0] ? L("已复制", "Copied") : L("复制最新验证码", "Copy latest code") }}
            </span>
            <span v-if="latestCode" class="c-sub">
              <span v-redact class="digits">{{ latestCode.codes[0] }}</span> · <span v-redact="hasAddr(parseSender(latestCode.sender).name)">{{ parseSender(latestCode.sender).name }}</span> · {{ relativeTime(latestCode.date) }}
            </span>
            <span v-else class="c-sub">{{ L("最近没有验证码邮件", "No recent code emails") }}</span>
          </button>
          <button class="card glass-card lift" @click="emit('authenticator')">
            <span class="c-ico orange"><Icon name="authenticator" :size="18" /></span>
            <span class="c-title">{{ L("身份验证器", "Authenticator") }}</span>
            <span class="c-sub">{{ totpCount
              ? L(`${totpCount} 个网站的动态码，点开复制`, totpCount === 1 ? "Codes for 1 site, open to copy" : `Codes for ${totpCount} sites, open to copy`)
              : L("把网站的两步验证绑定到这里", "Set up two-step verification for your sites here") }}</span>
            <kbd class="c-key">{{ KEYS.authenticator }}</kbd>
          </button>
        </div>
        <button class="keys" @click="emit('shortcuts')">
          <span v-if="listHidden"><kbd>J</kbd><kbd>K</kbd> {{ L("下一封 / 上一封", "Next / previous") }}</span>
          <template v-else>
            <span><kbd>↑</kbd><kbd>↓</kbd> {{ L("选择", "Select") }}</span>
            <span><kbd>Enter</kbd> {{ L("打开", "Open") }}</span>
          </template>
          <span><kbd>R</kbd> {{ L("回复", "Reply") }}</span>
          <span><kbd>?</kbd> {{ L("全部快捷键", "All shortcuts") }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.reader { grid-row: 2; grid-column: 3; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--bg); }
/* 没打开邮件时让出底色，露出背后的极光和星辉（App.vue 的 Atmosphere） */
.reader.idle { background: transparent; }
.actionbar {
  flex: none; display: flex; align-items: center; gap: 4px; height: 44px; padding: 0 12px 0 16px;
  border-bottom: 1px solid var(--hairline);
}
.actionbar .btn { height: 28px; padding: 0 8px; gap: 6px; white-space: nowrap; }
/* 窄窗口（英文文案更长）：动作按钮只留图标，悬停提示和读屏文案还在 */
.actionbar { container-type: inline-size; }
@container (max-width: 520px) {
  .actionbar .lbl { display: none; }
}
.sep { width: 1px; height: 16px; background: var(--hairline); margin: 0 4px; }
.spacer { flex: 1; }
.font-picker {
  position: relative; display: inline-flex; align-items: center; gap: 4px; padding: 0 6px; height: 28px;
  border-radius: 6px; color: var(--text-2); white-space: nowrap;
}
.font-picker:hover { background: var(--bg-hover); }
.font-picker:focus-within { outline: 2px solid var(--accent); }
.font-picker select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
@container (max-width: 700px) {
  .font-label { display: none; }
}
.nav { display: flex; gap: 2px; }
.marking { color: var(--text-3); font-size: 12px; margin-left: 4px; }
button.btn.code-btn, button.btn.code-btn:hover:not(:disabled) {
  margin-left: 8px; background: var(--bg-chip); color: var(--chip-text);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent);
}
button.btn.code-btn:hover:not(:disabled) { box-shadow: inset 0 0 0 1px var(--accent); }
.digits { font: 600 12.5px/1 var(--mono); letter-spacing: 1.5px; margin-left: 2px; }
.grow { flex: 1; }
/* 标题、头像、附件、正文共用一条左边线：--gutter 和 mailFrame.ts 的 READER_PAD 是同一个算式，改要一起改 */
.mail {
  flex: 1; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; container-type: inline-size;
  --gutter: max(clamp(20px, 5cqw, 32px), calc((100cqw - var(--reading-w)) / 2));
}
.mark-err { padding: 8px var(--gutter); background: var(--bg-error); color: var(--error); font-size: 12px; white-space: pre-wrap; }
.meta { flex: none; padding: 20px var(--gutter) 8px; outline: none; }
h2 { margin: 0 0 12px; font-size: 20px; line-height: 1.3; font-weight: 700; word-break: break-word; letter-spacing: -0.01em; }
.from { display: flex; align-items: center; gap: 12px; }
.who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.name-line { display: flex; align-items: baseline; gap: 6px; min-width: 0; white-space: nowrap; }
.name-line b { font-weight: 600; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.name-line .addr { flex: 0 1000 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ct-chip {
  display: inline-flex; align-items: center; gap: 3px; flex: none; padding: 0 7px; border-radius: 9px; vertical-align: 1px;
  font-size: 11px; line-height: 18px; color: var(--chip-text); background: var(--bg-chip);
}
.ct-save {
  margin-left: 6px; padding: 0 8px; border: 0; border-radius: 9px; font-size: 11px; line-height: 18px; vertical-align: 1px; cursor: pointer;
  color: var(--text-2); background: transparent; box-shadow: inset 0 0 0 0.5px var(--border);
}
.ct-save:hover:not(:disabled) { color: var(--accent); box-shadow: inset 0 0 0 0.5px var(--accent); }
.ct-err { color: var(--error); }
.addr { color: var(--text-3); font-size: 12px; }
.to-line { display: flex; align-items: center; gap: 5px; min-width: 0; height: 20px; font-size: 12px; color: var(--text-3); --dot-ring: var(--bg); }
.to-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.to-line.pending { width: 52%; background: linear-gradient(var(--hairline), var(--hairline)) left center / 100% 9px no-repeat; }
.more {
  flex: none; display: inline-flex; align-items: center; gap: 2px; height: 20px; padding: 0 6px; border: 0; border-radius: var(--r-s);
  background: transparent; color: var(--text-2); font-size: 12px; cursor: pointer;
}
.more:hover { background: var(--bg-hover); color: var(--text); }
.alias-chip { padding: 1px 7px; border-radius: 9px; background: var(--bg-chip); color: var(--chip-text); font-weight: 500; }
time { flex: none; align-self: flex-start; font-size: 12px; line-height: 19px; color: var(--text-3); }
/* 左边让出头像的位置，和上面的名字对齐 */
.info {
  display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; margin: 8px 0 0 48px;
  font-size: 12px; line-height: 18px; max-height: 32vh; overflow-y: auto;
}
.info dt { color: var(--text-3); }
.info dd { margin: 0; color: var(--text-2); overflow-wrap: anywhere; }
.acct { display: flex; align-items: center; gap: 5px; --dot-ring: var(--bg); }
/* 阅读区窄的时候时间另起一行，不和名字抢地方 */
@container (max-width: 460px) {
  .from { flex-wrap: wrap; row-gap: 2px; }
  .who { flex-basis: calc(100% - 48px); }
  time { margin-left: 48px; }
}
.codes { flex: none; margin: 0 var(--gutter) 12px; padding: 12px 16px; border-radius: var(--radius); background: var(--bg-card); }
.label { font-size: 12px; color: var(--text-3); margin-bottom: 8px; }
.html { flex: 1; min-height: 360px; width: 100%; border: 0; }
/* 正文在自己的框里滚，标题区不动：上沿渐隐，文字滚到标题下面时淡出，不会切掉半行 */
.html.adapt {
  background: transparent;
  -webkit-mask-image: linear-gradient(to bottom, transparent, #000 20px); mask-image: linear-gradient(to bottom, transparent, #000 20px);
}
/* 设计过的邮件放在一张白纸上。纸里左右各留 12px，往外让出同样的 12px，字还是落在同一条左边线上 */
.html.canvas {
  flex-shrink: 0; width: calc(100% - 2 * (var(--gutter) - 12px)); margin: 8px calc(var(--gutter) - 12px) 16px;
  border-radius: var(--r-l); background: var(--mail-canvas); color-scheme: light; box-shadow: 0 0 0 0.5px var(--border);
}
.text {
  margin: 0; padding: 12px var(--gutter) 40px; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;
  font: 15px/1.7 var(--font); color: var(--text);
}
.mail :deep(.attachments) { padding: 4px var(--gutter) 12px; }
.mail :deep(.placeholder.body) { padding: 12px var(--gutter); border-top: 0; }

.empty { flex: 1; min-height: 0; overflow-y: auto; display: grid; place-items: center; padding: 32px; }
.empty-inner { width: min(520px, 100%); display: flex; flex-direction: column; align-items: center; }
.empty h2 { margin: 0; font-size: 17px; font-weight: 600; color: var(--text); }
.lead { margin: 4px 0 24px; color: var(--text-3); }
.show-list { margin: 12px 0 24px; }
.show-list kbd { margin-left: 4px; }
.cards { width: 100%; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.card {
  position: relative; display: grid; grid-template-columns: auto 1fr; grid-template-rows: auto auto; column-gap: 12px; row-gap: 2px;
  align-items: center; text-align: left; padding: 16px; border: 0; border-radius: 14px;
  color: var(--text); cursor: pointer; min-height: 72px;
}
.card:active:not(:disabled) { scale: 0.98; }
.card:disabled { cursor: default; opacity: 0.55; }
.c-ico {
  grid-row: 1 / span 2; width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; color: #fff;
  background-image: linear-gradient(180deg, rgb(255 255 255 / 0.22), rgb(255 255 255 / 0) 55%) !important;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.25), 0 4px 12px -4px rgb(0 0 0 / 0.35);
}
.c-ico.blue { background: var(--accent-fill); color: var(--text-on-accent); }
.c-ico.gray { background: var(--avatar-b); }
.c-ico.green { background: var(--c-green, #1c7d35); }
.c-ico.orange { background: var(--c-orange, #c25400); }
.c-title { font-weight: 600; padding-right: 32px; }
.c-sub { font-size: 12px; color: var(--text-3); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.c-sub .digits { color: var(--chip-text); font-size: 12px; margin: 0; }
.c-key { position: absolute; top: 12px; right: 12px; }
.keys {
  margin-top: 24px; display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; border: 0; background: transparent;
  color: var(--text-3); font-size: 12px; cursor: pointer; padding: 8px 12px; border-radius: var(--radius);
}
.keys:hover { background: var(--bg-hover); }
.keys span { display: inline-flex; align-items: center; gap: 4px; }
</style>
