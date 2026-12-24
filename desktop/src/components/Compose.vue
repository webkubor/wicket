<script setup lang="ts">
import { mailSrcdoc } from "../mailFrame";
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { wicket } from "../api";
import type { DraftInit } from "../draft";
import { dropDraft, loadDraft, saveDraft } from "../savedDrafts";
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
const emit = defineEmits<{ close: []; sent: [to: string]; kept: [mode: DraftInit["mode"], files: number] }>();

const known = (k?: string) => (k && props.accounts.some((a) => a.key === k) ? k : undefined);
const blank = {
  from: known(props.init?.from) ?? known(props.defaultFrom) ?? props.accounts[0]?.key ?? "",
  to: props.init?.to ?? "",
  cc: props.init?.cc ?? "",
  subject: props.init?.subject ?? "",
  body: props.init?.body ?? "",
};
const form = reactive({ ...blank });

// ---------- 写到一半的内容：边写边存在本机，关窗、误按 Esc、App 重启都能接着写 ----------
const draftKey = props.init?.key ?? "new";
const restored = ref(false);
const lostFiles = ref<string[]>([]);
const saved = loadDraft(draftKey);
if (saved) {
  Object.assign(form, { from: known(saved.from) ?? blank.from, to: saved.to, cc: saved.cc, subject: saved.subject, body: saved.body });
  restored.value = true;
  lostFiles.value = saved.files ?? [];
}
/** 发出或丢弃之后不再存 */
let finished = false;

// ---------- 附件：选中时就读进内存，之后原文件挪走也不影响 ----------
const FILES_MAX = 20 * 1024 * 1024;
interface OutFile { id: number; name: string; type: string; size: number; data: string }
const files = ref<OutFile[]>([]);
const reading = ref(0);
const filePicker = ref<HTMLInputElement>();
let fileId = 0;
const sizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const readFile = (f: File) => new Promise<string>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1] ?? "");
  r.onerror = () => no(r.error);
  r.readAsDataURL(f);
});
async function addFiles(e: Event) {
  const input = e.target as HTMLInputElement;
  const picked = [...(input.files ?? [])];
  input.value = ""; // 同一个文件去掉后还能再选
  error.value = "";
  reading.value++;
  try {
    for (const f of picked) {
      if (files.value.reduce((n, x) => n + x.size, f.size) > FILES_MAX) {
        error.value = L(`「${f.name}」没加上：附件合计不能超过 20 MB`, `“${f.name}” wasn't added: attachments can total 20 MB at most`);
        continue;
      }
      try {
        files.value.push({ id: ++fileId, name: f.name, type: f.type, size: f.size, data: await readFile(f) });
      } catch {
        error.value = L(`读不了「${f.name}」，没有加上`, `Couldn't read “${f.name}”, so it wasn't added`);
      }
    }
  } finally {
    reading.value--;
  }
}

const dirty = computed(() =>
  (["to", "cc", "subject", "body"] as const).some((k) => form[k] !== blank[k]) || files.value.length > 0);
function keep(): boolean {
  if (finished) return true;
  if (!dirty.value) {
    dropDraft(draftKey);
    return true;
  }
  return saveDraft(draftKey, { ...form, files: files.value.map((f) => f.name) });
}
let keepTimer = 0;
watch([form, () => files.value.length], () => {
  window.clearTimeout(keepTimer);
  keepTimer = window.setTimeout(keep, 400);
});
onBeforeUnmount(() => {
  window.clearTimeout(keepTimer);
  keep();
});

/** 丢弃要点两次：第一次只变成「确认丢弃」 */
const discarding = ref(false);
function discard() {
  if (!discarding.value) {
    discarding.value = true;
    window.setTimeout(() => (discarding.value = false), 4000);
    return;
  }
  finished = true;
  dropDraft(draftKey);
  shut();
}
const title = computed(() =>
  step.value === "preview" ? L("确认发送", "Confirm send")
  : props.init?.mode === "reply" ? (draftKey.startsWith("reply-all") ? L("回复全部", "Reply all") : L("回复", "Reply"))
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
  if (reading.value) return;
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
    await wicket.send(form, true, {
      in_reply_to: props.init?.inReplyTo,
      references: props.init?.references,
      attachments: files.value.map(({ name, type, data }) => ({ name, type, data })),
    });
    finished = true;
    dropDraft(draftKey);
    emit("sent", form.to);
    shut();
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

function shut() {
  dialog.value?.close();
  emit("close");
}
function close() {
  if (busy.value && step.value === "preview") return; // 正在发，等结果出来再关
  if (!keep()) {
    error.value = L("草稿存不下，先别关窗口。可以把正文复制出去，或去掉一部分内容再试。", "The draft couldn't be saved, so this window stays open. Copy the text out, or shorten it and try again.");
    return;
  }
  if (dirty.value) emit("kept", props.init?.mode ?? "new", files.value.length);
  shut();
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
  <dialog ref="dialog" class="sheet compose" :class="{ en: isEn }" aria-labelledby="compose-title" @cancel.self.prevent="close">
    <header>
      <h2 id="compose-title">{{ title }}</h2>
      <button class="icon" :aria-label="L('关闭', 'Close')" :data-tip="L('关闭（Esc）', 'Close (Esc)')" data-tip-end @click="close"><Icon name="close" :size="14" /></button>
    </header>

    <form v-if="step === 'edit'" class="body" @submit.prevent="doPreview">
      <p v-if="restored" class="note" role="status">
        {{ L("已恢复上次没写完的内容。", "Restored what you hadn't finished.") }}
        <template v-if="lostFiles.length">{{ L(`附件要重新添加：${lostFiles.join("、")}`, `Add these attachments again: ${lostFiles.join(", ")}`) }}</template>
      </p>
      <p v-if="init?.lostFiles?.length" class="note">
        {{ L(`原邮件的 ${init.lostFiles.length} 个附件不会一起转发，需要的话先下载，再在下面添加。`, `The original message's attachments (${init.lostFiles.length}) aren't forwarded. Download them first, then add them below.`) }}
      </p>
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
      <div class="files">
        <span v-for="f in files" :key="f.id" class="rc file">
          <Icon name="clip" :size="12" /><span class="fname">{{ f.name }}</span><span class="rc-sub">{{ sizeText(f.size) }}</span>
          <button type="button" class="x" :aria-label="L(`去掉附件 ${f.name}`, `Remove ${f.name}`)" @click="files = files.filter((x) => x.id !== f.id)"><Icon name="close" :size="10" /></button>
        </span>
        <button type="button" class="linkish attach" :disabled="!!reading" @click="filePicker?.click()">
          <Icon name="clip" :size="13" />{{ reading ? L("读取中…", "Reading…") : L("添加附件", "Attach files") }}
        </button>
        <!-- 系统选文件窗口点取消时，input 也会冒出 cancel 事件，别让它把写信窗口关了 -->
        <input ref="filePicker" type="file" multiple hidden @change="addFiles" @cancel.stop />
      </div>
      <div v-report v-if="error" class="error selectable" role="alert">{{ error }}</div>
      <footer>
        <span class="hint">{{ L("先看一遍预览，确认后才会真正发出", "You'll see a preview before anything is sent") }}</span>
        <button v-if="dirty" type="button" class="btn" :class="{ danger: discarding }" @click="discard">{{ discarding ? L("确认丢弃", "Confirm discard") : L("丢弃", "Discard") }}</button>
        <button v-else type="button" class="btn" @click="close">{{ L("取消", "Cancel") }}</button>
        <button type="submit" class="btn primary" :disabled="busy || !!reading">{{ busy ? L("生成预览…", "Preparing preview…") : L("预览", "Preview") }}</button>
      </footer>
    </form>

    <div v-else class="body">
      <dl class="preview selectable">
        <template v-for="[k, v] in previewRows" :key="k"><dt>{{ k }}</dt><dd v-redact="hasAddr(v)">{{ v }}</dd></template>
        <template v-if="files.length"><dt>{{ L("附件", "Attachments") }}</dt><dd>{{ files.map((f) => `${f.name}（${sizeText(f.size)}）`).join(L("、", ", ")) }}</dd></template>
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
.note { margin: 4px 0 0; padding: 7px 12px; border-radius: var(--r-s); background: var(--bg-chip); color: var(--text-2); font-size: 12px; line-height: 1.5; }
.files { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.file { max-width: 100%; }
.fname { min-width: 0; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.file .x { display: grid; place-items: center; width: 16px; height: 16px; margin-right: -4px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--text-3); cursor: pointer; }
.file .x:hover { background: var(--bg-hover); color: var(--text); }
.attach { display: inline-flex; align-items: center; gap: 4px; padding: 2px 0; font-size: 12px; }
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
