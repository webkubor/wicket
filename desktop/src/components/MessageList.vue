<script setup lang="ts">
import MailSkeleton from "./MailSkeleton.vue";
import { logoFor } from "../senderLogos";
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Account, AccountError, MessageSummary } from "../types";
import { copyText, msgKey, parseSender, relativeTime } from "../util";
import { popupMenu } from "../native";
import { createSwipe } from "../swipe";
import { hasAddr, redacted } from "../redact";
import Avatar from "./Avatar.vue";
import AccountErrors from "./AccountErrors.vue";
import Icon from "./Icon.vue";
import { L } from "../i18n";

const props = defineProps<{
  items: MessageSummary[];
  accountErrors: AccountError[];
  loading: boolean;
  error: string;
  cursorKey: string;
  openKey: string;
  /** 「全部收件箱」里在头像角上标出是哪个账号的信 */
  showAccount: boolean;
  activeQuery: string;
  accountOf: (key: string) => Account | undefined;
  accountDot: (key: string) => string | undefined;
  codesOf: (m: MessageSummary) => string[];
  copiedCode: string;
  /** 这封信能不能标已读 / 未读（Agent Mail 不能）：不能时右键、横滑、悬停按钮都不给 */
  canMark: (m: MessageSummary) => boolean;
  /** 行上标出「经哪个转发地址来的」；在转发地址视图里不标，免得每行都一样 */
  showAlias: boolean;
  /** 转发地址 → 显示名 */
  aliasLabel: (address: string) => string;
}>();
const emit = defineEmits<{
  open: [MessageSummary];
  refresh: [];
  mark: [m: MessageSummary, read: boolean];
  copy: [code: string];
  fixPassword: [email: string];
  cursor: [key: string];
  toast: [text: string];
}>();

const listEl = ref<HTMLElement>();
const byKey = (k: string) => props.items.find((m) => msgKey(m) === k);
const rowId = (m: MessageSummary) => `mrow-${props.items.indexOf(m)}`;

watch(() => props.cursorKey, async (k) => {
  await nextTick();
  listEl.value?.querySelector<HTMLElement>(`[data-key="${CSS.escape(k)}"]`)?.scrollIntoView({ block: "nearest" });
});

// ---------- 触控板横滑：左滑标已读 / 未读，右滑复制验证码 ----------
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const onWheel = createSwipe({
  onLeft: (k) => {
    const m = byKey(k);
    if (m && props.canMark(m)) emit("mark", m, m.read === false);
  },
  canLeft: (k) => {
    const m = byKey(k);
    return !!m && props.canMark(m);
  },
  onRight: (k) => {
    const m = byKey(k);
    const c = m && props.codesOf(m)[0];
    if (c) emit("copy", c);
  },
  canRight: (k) => {
    const m = byKey(k);
    return !!m && props.codesOf(m).length > 0;
  },
  reducedMotion: () => reduced.matches,
});
onMounted(() => listEl.value?.addEventListener("wheel", onWheel, { passive: false }));
onBeforeUnmount(() => listEl.value?.removeEventListener("wheel", onWheel));

// ---------- 右键：macOS 原生菜单 ----------
/** done：复制成功后的提示（已按当前语言取好） */
async function copyAndSay(text: string, done: string) {
  emit("toast", (await copyText(text)) ? done : L("没能写入剪贴板", "Couldn't copy to clipboard"));
}
function onContext(m: MessageSummary, e: MouseEvent) {
  emit("cursor", msgKey(m));
  const code = props.codesOf(m)[0];
  const from = parseSender(m.sender);
  popupMenu([
    { label: L("打开", "Open"), action: () => emit("open", m) },
    ...(props.canMark(m) ? [{ label: m.read === false ? L("标为已读", "Mark as read") : L("标为未读", "Mark as unread"), accelerator: "U", action: () => emit("mark", m, m.read === false) }] : []),
    ...(code ? [{ label: redacted.value ? L("复制验证码", "Copy code") : L(`复制验证码 ${code}`, `Copy code ${code}`), accelerator: "C", action: () => emit("copy", code) }] : []),
    { separator: true },
    { label: L("复制发件人地址", "Copy sender address"), action: () => copyAndSay(from.addr, L("已复制发件人地址", "Copied sender address")) },
    ...(m.alias ? [{ label: L("复制转发地址", "Copy forwarding address"), action: () => copyAndSay(m.alias!, L("已复制转发地址", "Copied forwarding address")) }] : []),
    { label: L("复制主题", "Copy subject"), action: () => copyAndSay(m.subject || "", L("已复制主题", "Copied subject")) },
  ], e);
}

defineExpose({
  scroller: () => listEl.value,
  focus: () => listEl.value?.focus({ preventScroll: true }),
});
</script>

<template>
  <section class="list-pane" :aria-label="L('邮件列表', 'Message list')">
    <MailSkeleton v-if="loading && items.length" kind="refresh" :label="L('正在刷新邮件…', 'Refreshing mail…')" />
    <div v-if="error && items.length" class="warn" role="alert">
      <span v-report class="selectable">{{ error }}</span>
      <button class="btn" @click="emit('refresh')">{{ L("重试", "Retry") }}</button>
    </div>
    <AccountErrors
      v-if="accountErrors.length && !error"
      :errors="accountErrors"
      :account-of="accountOf"
      @fix-password="(email) => emit('fixPassword', email)"
      @retry="emit('refresh')"
    />

    <div
      ref="listEl" class="items" :aria-busy="loading" role="listbox" :aria-label="L('邮件', 'Messages')" tabindex="0"
      :aria-activedescendant="items.find((m) => msgKey(m) === cursorKey) ? rowId(items.find((m) => msgKey(m) === cursorKey)!) : undefined"
    >
      <MailSkeleton v-if="loading && !items.length" kind="messages" :label="L('正在读取邮件…', 'Loading mail…')" />
      <div v-else-if="error && !items.length" class="state">
        <div v-report class="err">{{ error }}</div>
        <button class="btn" @click="emit('refresh')">{{ L("重试", "Retry") }}</button>
      </div>
      <div v-else-if="!items.length" class="state">
        {{ activeQuery ? L(`没有找到包含「${activeQuery}」的邮件`, `No messages matching "${activeQuery}"`)
          : accountErrors.length ? L("这个邮箱暂时读不到邮件，按上面的提示处理后重试", "Can't read this mailbox right now. Follow the steps above, then retry.")
          : L("收件箱是空的", "Inbox is empty") }}
      </div>
      <template v-else>
        <div
          v-for="m in items"
          :id="rowId(m)"
          :key="msgKey(m)"
          :data-key="msgKey(m)"
          role="option"
          class="row"
          :class="{ unread: m.read === false, open: msgKey(m) === openKey, cursor: msgKey(m) === cursorKey }"
          :aria-selected="msgKey(m) === openKey"
          @click="emit('open', m)"
          @contextmenu.prevent="onContext(m, $event)"
        >
          <!-- 横滑时露出来的动作：右滑（内容往右）露出左边的「复制验证码」，左滑露出右边的「标已读」 -->
          <div class="swipe-bg" aria-hidden="true">
            <span class="act copy"><template v-if="codesOf(m).length"><Icon name="key" :size="16" />{{ L("复制验证码", "Copy code") }}</template></span>
            <span class="act mark"><template v-if="canMark(m)"><Icon :name="m.read === false ? 'markRead' : 'markUnread'" :size="16" />{{ m.read === false ? L("标为已读", "Mark as read") : L("标为未读", "Mark as unread") }}</template></span>
          </div>
          <div class="swipe-body">
            <span class="dot" :aria-label="m.read === false ? L('未读', 'Unread') : undefined" />
            <Avatar
              :name="parseSender(m.sender).name"
              :logo="logoFor(m.sender)"
              :provider="showAccount ? accountOf(m.account)?.provider : undefined"
              :account-dot="accountDot(m.account)"
              :account-label="accountOf(m.account)?.display_email ?? m.account"
            />
            <div class="content">
              <div class="line1">
                <span v-redact="hasAddr(parseSender(m.sender).name)" class="sender">{{ parseSender(m.sender).name }}</span>
                <time :datetime="m.date">{{ relativeTime(m.date) }}</time>
              </div>
              <div class="line2">
                <span class="subject">{{ m.subject || L("（无主题）", "(No subject)") }}</span>
                <span
                  v-if="showAlias && m.alias" class="alias-chip"
                  :title="redacted ? L('经转发地址收到', 'Received via forwarding address') : L(`发给 ${m.alias}`, `Sent to ${m.alias}`)"
                  :aria-label="L(`经转发地址 ${aliasLabel(m.alias)} 收到`, `Received via ${aliasLabel(m.alias)}`)"
                ><Icon name="route" :size="11" /><span v-redact class="alias-name">{{ aliasLabel(m.alias) }}</span></span>
              </div>
              <button
                v-for="c in codesOf(m).slice(0, 1)"
                :key="c"
                class="code"
                :class="{ done: copiedCode === c }"
                :aria-label="L(`复制验证码 ${c}`, `Copy code ${c}`)"
                tabindex="-1"
                @click.stop="emit('copy', c)"
              >
                <Icon :name="copiedCode === c ? 'check' : 'key'" :size="12" /><span v-redact class="digits">{{ c }}</span>
                <span class="copied">{{ copiedCode === c ? L("已复制", "Copied") : L("复制", "Copy") }}</span>
              </button>
            </div>

            <!-- 悬停出现的快捷动作 -->
            <div class="quick" @click.stop>
              <button
                v-if="codesOf(m).length"
                class="icon"
                :aria-label="L(`复制验证码 ${codesOf(m)[0]}`, `Copy code ${codesOf(m)[0]}`)"
                :data-tip="L('复制验证码', 'Copy code')"
                data-tip-end
                tabindex="-1"
                @click="emit('copy', codesOf(m)[0])"
              ><Icon name="copy" :size="14" /></button>
              <button
                v-if="canMark(m)"
                class="icon"
                :aria-label="m.read === false ? L('标为已读', 'Mark as read') : L('标为未读', 'Mark as unread')"
                :data-tip="m.read === false ? L('标为已读', 'Mark as read') : L('标为未读', 'Mark as unread')"
                data-tip-end
                tabindex="-1"
                @click="emit('mark', m, m.read === false)"
              ><Icon :name="m.read === false ? 'markRead' : 'markUnread'" :size="14" /></button>
            </div>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.list-pane {
  position: relative;
  grid-row: 2; grid-column: 2; min-width: 0; min-height: 0; display: flex; flex-direction: column;
  background: var(--bg-list); border-right: 1px solid var(--hairline);
}
.warn {
  padding: 8px 16px; background: var(--bg-warn); color: var(--warn); font-size: 12px;
  border-bottom: 1px solid var(--hairline); word-break: break-word;
}
.items { flex: 1; overflow-y: auto; min-height: 0; position: relative; padding: 6px 8px 16px; outline: none; overscroll-behavior-x: none; }
.items:focus-visible .row.cursor .swipe-body { box-shadow: inset 0 0 0 2px var(--accent); }
.row { position: relative; border-radius: var(--radius); cursor: default; }
.row + .row::before {
  content: ""; position: absolute; left: 64px; right: 12px; top: -1px; height: 1px; background: var(--hairline); z-index: 1;
}
.row:hover::before, .row.open::before, .row.cursor::before, .row.swiping::before,
.row:hover + .row::before, .row.open + .row::before, .row.cursor + .row::before, .row.swiping + .row::before { opacity: 0; }

/* 每行两层：底下是横滑露出的动作，上面是内容。状态底色叠在列表底色上，内容层必须不透明才盖得住动作层。 */
.swipe-body {
  position: relative; display: flex; align-items: flex-start; gap: 12px;
  padding: 10px 12px 10px 20px; border-radius: inherit;
  --state: transparent;
  background: linear-gradient(var(--state), var(--state)), var(--bg-list);
  transition: background-color var(--dur-fast) ease;
  --dot-ring: var(--bg-list);
}
.row:hover .swipe-body { --state: var(--bg-hover); }
.row.cursor .swipe-body { --state: var(--bg-cursor); }
.row.open .swipe-body { --state: var(--bg-selected); }
.row.swiping .swipe-body { box-shadow: var(--shadow-s); }

.swipe-bg {
  position: absolute; inset: 0; border-radius: inherit; overflow: hidden; display: none;
  justify-content: space-between; align-items: center; font-size: 12px; font-weight: 600;
}
.row[data-swipe="left"] .swipe-bg, .row[data-swipe="right"] .swipe-bg { display: flex; }
.act {
  display: flex; align-items: center; gap: 6px; height: 100%; padding: 0 18px; color: var(--text-2); white-space: nowrap;
  transition: color var(--dur) ease, background-color var(--dur) ease;
}
.act :deep(svg) { transition: scale var(--dur-spring) var(--ease-spring); }
.row[data-swipe="right"] .act.mark, .row[data-swipe="left"] .act.copy { visibility: hidden; }
.row[data-swipe="right"] .swipe-bg { background: var(--bg-chip); }
.row[data-swipe="left"] .swipe-bg { background: var(--bg-hover); justify-content: flex-end; }
.row.armed .act { color: var(--text-on-accent); }
.row.armed .swipe-bg { background: var(--accent-fill); }
.row.armed .act :deep(svg) { scale: 1.25; }

.dot { position: absolute; left: 7px; top: 24px; width: 8px; height: 8px; border-radius: 50%; }
.row.unread .dot { background: var(--unread-dot); }
.content { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; align-items: flex-start; }
.line1 { display: flex; align-items: baseline; gap: 8px; width: 100%; }
.sender { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); font-weight: 500; }
time { flex: none; font-size: 11.5px; color: var(--text-3); font-variant-numeric: tabular-nums; }
.line2 { display: flex; align-items: center; gap: 6px; width: 100%; min-width: 0; }
.subject { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.alias-chip {
  flex: none; max-width: 40%; display: inline-flex; align-items: center; gap: 3px; height: 18px; padding: 0 6px;
  border-radius: 9px; background: var(--bg-chip); color: var(--chip-text); font-size: 11px; font-weight: 500;
}
.alias-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row.unread .sender { font-weight: 700; }
.row.unread .subject { color: var(--text); font-weight: 600; }
.code {
  margin-top: 4px; display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px;
  border: 0; border-radius: 11px; background: var(--bg-chip); color: var(--chip-text); cursor: pointer;
  transition: box-shadow var(--dur) ease;
}
.code .digits { font: 600 12.5px/1 var(--mono); letter-spacing: 1.5px; }
.code .copied { font-size: 11px; color: var(--chip-text); }
.code:hover { box-shadow: inset 0 0 0 1px var(--accent); }
@media (prefers-reduced-motion: no-preference) {
  .code.done { animation: flash 0.5s var(--ease-out); }
}
@keyframes flash { from { box-shadow: inset 0 0 0 1px var(--accent), 0 0 0 4px var(--bg-chip); } }
.quick {
  position: absolute; right: 8px; top: 6px; display: none; gap: 2px; padding: 2px;
  border-radius: var(--r-s); background: var(--bg-elevated); box-shadow: var(--shadow-s);
}
.quick .icon { width: 26px; height: 26px; }
.row:hover:not(.swiping) .quick:not(:empty) { display: flex; }
.row:hover:not(.swiping):has(.quick:not(:empty)) :is(time, .alias-chip) { visibility: hidden; }
</style>
