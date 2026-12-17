<script setup lang="ts">
import { mailSrcdoc } from "../mailFrame";
import { computed, nextTick, onMounted, reactive, ref } from "vue";
import { wicket } from "../api";
import type { DraftInit } from "../draft";
import type { Account, SendResult } from "../types";
import Icon from "./Icon.vue";
import ProviderLogo from "./ProviderLogo.vue";
import GlassSelect from "./GlassSelect.vue";
import { hasAddr } from "../redact";
import { isEn, L } from "../i18n";
import RecipientInput from "./RecipientInput.vue";
import { bareEmail, contactsLoaded, findContact, loadContacts, quickAdd, splitAddresses } from "../contacts";

// init：回复 / 转发时预填的内容；不传就是空白新信。
const props = defineProps<{ accounts: Account[]; defaultFrom?: string; init?: DraftInit | null }>();
const emit = defineEmits<{ close: []; sent: [to: string] }>();

const known = (k?: string) => (k && props.accounts.some((a) => a.key === k) ? k : undefined);
const form = reactive({
  from: known(props.init?.from) ?? known(props.defaultFrom) ?? props.accounts[0]?.key ?? "",
  to: props.init?.to ?? "",
  cc: props.init?.cc ?? "",
  subject: props.init?.subject ?? "",
  body: props.init?.body ?? "",
});
const title = computed(() =>
  step.value === "preview" ? L("确认发送", "Confirm send")
  : props.init?.mode === "reply" ? L("回复", "Reply")
  : props.init?.mode === "forward" ? L("转发", "Forward")
  : L("新邮件", "New message"),
);
const fromAccount = computed(() => props.accounts.find((a) => a.key === form.from));
const fromOptions = computed(() => props.accounts.map((a) => ({ value: a.key, label: a.email })));
// edit → 预览（不带 --yes）→ 确认发送（带 --yes）
const step = ref<"edit" | "preview">("edit");
const busy = ref(false);
const error = ref("");
const preview = ref<SendResult | null>(null);
const dialog = ref<HTMLDialogElement>();
const toInput = ref<InstanceType<typeof RecipientInput>>();
const bodyInput = ref<HTMLTextAreaElement>();

const missing = computed(() => {
  if (!form.from) return L("请选择发件账号", "Choose an account to send from");
  if (!form.to.trim()) return L("请填写收件人", "Add a recipient");
  if (!form.subject.trim()) return L("请填写主题", "Add a subject");
  return "";
});

/** 预览里除 ok/preview 以外的字段，原样展示 wicket 返回的内容。 */
const previewRows = computed(() => {
  const p = preview.value ?? {};
  const names: Record<string, string> = {
    from: L("发件人", "From"), to: L("收件人", "To"), cc: L("抄送", "Cc"), subject: L("主题", "Subject"), smtp: L("发信服务器", "SMTP server"),
  };
  return Object.entries(p)
    .filter(([k, v]) => !["ok", "preview", "body", "html", "via"].includes(k) && v !== "" && v !== null && v !== undefined)
    .map(([k, v]) => [names[k] ?? k, typeof v === "string" ? v : JSON.stringify(v)] as const);
});
/** 对方看到的样子：wicket 按 Markdown 排好的 HTML，放进不能跑脚本的 iframe。 */
const previewHtml = computed(() => {
  const h = preview.value?.html;
  return typeof h === "string" && h.trim() ? mailSrcdoc(h, "14px 18px") : "";
});
const showSource = ref(false);
const previewBody = computed(() => {
  const b = preview.value?.body;
  return typeof b === "string" ? b : form.body;
});

async function doPreview() {
  if (missing.value) { error.value = missing.value; return; }
  busy.value = true;
  error.value = "";
  try {
    preview.value = await wicket.send(form, false);
    step.value = "preview";
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function doSend() {
  busy.value = true;
  error.value = "";
  try {
    await wicket.send(form, true);
    emit("sent", form.to);
    close();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

// ---------- 收件人在不在通讯录里 ----------
const recipients = computed(() => {
  const seen = new Set<string>();
  const out: { raw: string; email: string }[] = [];
  for (const raw of [...splitAddresses(form.to), ...splitAddresses(form.cc)]) {
    const email = bareEmail(raw);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({ raw, email });
  }
  return out;
});
const saving = ref("");
const saveError = ref("");
async function saveRecipient(raw: string, email: string) {
  saving.value = email;
  saveError.value = "";
  try {
    await quickAdd(raw);
  } catch (e) {
    saveError.value = (e as Error).message;
  } finally {
    saving.value = "";
  }
}
const contactTip = (email: string) => {
  const c = findContact(email);
  if (!c) return "";
  return [c.company, c.phone && L(`手机 ${c.phone}`, `Phone ${c.phone}`), c.wechat && L(`微信 ${c.wechat}`, `WeChat ${c.wechat}`), c.note]
    .filter(Boolean).join(" · ");
};

function close() {
  dialog.value?.close();
  emit("close");
}

onMounted(async () => {
  void loadContacts();
  dialog.value?.showModal();
  await nextTick();
  if (props.init?.focus === "body" && bodyInput.value) {
    bodyInput.value.focus();
    bodyInput.value.setSelectionRange(0, 0);
    bodyInput.value.scrollTop = 0;
  } else toInput.value?.focus();
});
</script>

<template>
  <dialog ref="dialog" class="sheet compose" :class="{ en: isEn }" aria-labelledby="compose-title" @cancel.prevent="close">
    <header>
      <h2 id="compose-title">{{ title }}</h2>
      <button class="icon" :aria-label="L('关闭', 'Close')" :data-tip="L('关闭（Esc）', 'Close (Esc)')" data-tip-end @click="close"><Icon name="close" :size="14" /></button>
    </header>

    <form v-if="step === 'edit'" class="body" @submit.prevent="doPreview">
      <div class="fields">
        <label class="f"><span>{{ L("发件人", "From") }}</span>
          <ProviderLogo v-if="fromAccount" :provider="fromAccount.provider" :size="16" />
          <GlassSelect v-model="form.from" class="from" variant="bare" :options="fromOptions" :aria-label="L('发件人', 'From')" redact />
        </label>
        <label class="f"><span>{{ L("收件人", "To") }}</span><RecipientInput ref="toInput" v-model="form.to" :label="L('收件人', 'To')" :placeholder="L('输名字或邮箱，多个用逗号分隔', 'Type a name or address, separate with commas')" /></label>
        <label class="f"><span>{{ L("抄送", "Cc") }}</span><RecipientInput v-model="form.cc" :label="L('抄送', 'Cc')" :placeholder="L('可不填', 'Optional')" /></label>
        <label class="f"><span>{{ L("主题", "Subject") }}</span><input v-model="form.subject" class="bare subject" type="text" /></label>
      </div>
      <div v-if="recipients.length && contactsLoaded" class="recips" aria-live="polite">
        <template v-for="r in recipients" :key="r.email">
          <span v-if="findContact(r.email)" class="rc saved" :data-tip="contactTip(r.email) || undefined">
            <Icon name="check" :size="12" />{{ findContact(r.email)!.name || r.email }}<span class="rc-sub">{{ L("通讯录", "Contact") }}</span>
          </span>
          <span v-else class="rc">
            <span v-redact="true">{{ r.email }}</span>
            <button type="button" class="linkish" :disabled="saving === r.email" @click="saveRecipient(r.raw, r.email)">
              {{ saving === r.email ? L("存入中…", "Saving…") : L("存入通讯录", "Save to contacts") }}
            </button>
          </span>
        </template>
        <span v-report v-if="saveError" class="rc-err selectable">{{ saveError }}</span>
      </div>
      <textarea ref="bodyInput" v-model="form.body" class="text" :placeholder="L('写点什么…', 'Write something…')" :aria-label="L('正文', 'Body')" />
      <div v-report v-if="error" class="error selectable" role="alert">{{ error }}</div>
      <footer>
        <span class="hint">{{ L("先看一遍预览，确认后才会真正发出", "You'll see a preview before anything is sent") }}</span>
        <button type="button" class="btn" @click="close">{{ L("取消", "Cancel") }}</button>
        <button type="submit" class="btn primary" :disabled="busy">{{ busy ? L("生成预览…", "Preparing preview…") : L("预览", "Preview") }}</button>
      </footer>
    </form>

    <div v-else class="body">
      <dl class="preview selectable">
        <template v-for="[k, v] in previewRows" :key="k"><dt>{{ k }}</dt><dd v-redact="hasAddr(v)">{{ v }}</dd></template>
      </dl>
      <template v-if="previewHtml && !showSource">
        <iframe class="phtml" sandbox="" :srcdoc="previewHtml" :title="L('对方看到的样子', 'What the recipient sees')" referrerpolicy="no-referrer" />
      </template>
      <pre v-else class="pbody selectable">{{ previewBody || L("（正文为空）", "(Empty body)") }}</pre>
      <p v-if="previewHtml" class="fmt-note">
        {{ L("正文里的 Markdown（标题、加粗、列表、链接、引用）会排版后发出，另附一份纯文本给只看纯文本的邮箱。", "Markdown in the body (headings, bold, lists, links, quotes) is sent formatted, with a plain-text copy for mail apps that only show text.") }}
        <button type="button" class="linkish" @click="showSource = !showSource">{{ showSource ? L("看排版效果", "Show formatted") : L("看原文", "Show source") }}</button>
      </p>
      <div v-report v-if="error" class="error selectable" role="alert">{{ error }}</div>
      <footer>
        <span class="hint">{{ L("点「确认发送」后邮件会立即发出", "The message goes out as soon as you click Confirm send") }}</span>
        <button class="btn" :disabled="busy" @click="step = 'edit'">{{ L("返回修改", "Back to edit") }}</button>
        <button class="btn primary" :disabled="busy" @click="doSend">{{ busy ? L("发送中…", "Sending…") : L("确认发送", "Confirm send") }}</button>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.compose { width: min(680px, 92vw); max-height: 88vh; }
.compose[open] { display: flex; flex-direction: column; }
header { display: flex; align-items: center; padding: 12px 12px 4px 20px; }
h2 { flex: 1; margin: 0; font-size: 15px; font-weight: 600; }
.body { display: flex; flex-direction: column; gap: 12px; padding: 4px 20px 16px; overflow-y: auto; min-height: 0; }
.fields { display: flex; flex-direction: column; }
.f { display: flex; align-items: center; gap: 8px; min-height: 36px; border-bottom: 1px solid var(--hairline); }
.f > span { width: 48px; flex: none; color: var(--text-3); }
.en .f > span { width: 56px; }
.bare { flex: 1; min-width: 0; border: 0; background: transparent; outline: none; padding: 6px 0; color: var(--text); }
.from { flex: 1; min-width: 0; }
.from :deep(button) { width: auto; max-width: 100%; }
.subject { font-weight: 600; }
.f:focus-within { border-bottom-color: var(--accent); }
.text {
  min-height: 260px; flex: 1; resize: vertical; line-height: 1.65; border: 0; outline: none; padding: 4px 0;
  background: transparent; color: var(--text); font: 14px/1.65 var(--font);
}
.error { color: var(--error); background: var(--bg-error); padding: 8px 12px; border-radius: var(--r-s); word-break: break-word; white-space: pre-wrap; }
footer { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
.hint { flex: 1; color: var(--text-3); font-size: 12px; }
.preview { display: grid; grid-template-columns: 72px 1fr; gap: 8px 12px; margin: 0; }
.en .preview { grid-template-columns: 92px 1fr; }
dt { color: var(--text-3); text-align: right; }
dd { margin: 0; word-break: break-all; }
.phtml {
  display: block; width: 100%; height: 320px; border: 1px solid var(--hairline); border-radius: var(--radius); background: var(--bg-input);
}
.recips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: -4px; }
.rc {
  display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; border-radius: 999px; font-size: 12px; color: var(--text-2);
  box-shadow: inset 0 0 0 0.5px var(--border);
}
.rc.saved { color: var(--text); background: var(--bg-chip); box-shadow: none; }
.rc.saved svg { color: var(--success); }
.rc-sub { color: var(--text-3); font-size: 11px; }
.rc .linkish { padding: 0; font-size: 12px; }
.rc-err { color: var(--error); font-size: 12px; }
.fmt-note { margin: 0; font-size: 12px; color: var(--text-3); line-height: 1.5; }
.linkish { border: 0; background: none; padding: 0 0 0 4px; color: var(--accent); font: inherit; cursor: pointer; }
.linkish:hover { text-decoration: underline; }
.pbody {
  margin: 0; padding: 12px 16px; border-radius: var(--radius); background: var(--glass-card-fill); box-shadow: var(--glass-highlight), var(--glass-card-shadow);
  white-space: pre-wrap; word-break: break-word; font: 13px/1.6 var(--font); max-height: 320px; overflow: auto;
}
</style>
