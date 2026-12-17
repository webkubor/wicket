<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import type { Contact, ContactDiscovery } from "../types";
import { contacts as contactsApi } from "../api";
import { addContact, contactList, contactsError, contactsLoaded, importContacts, loadContacts, removeContact, updateContact } from "../contacts";
import GlassCheckbox from "./GlassCheckbox.vue";
import { copyText } from "../util";
import Avatar from "./Avatar.vue";
import Icon from "./Icon.vue";
import { L } from "../i18n";

// 通讯录：左边名单（可搜名字、邮箱、手机号、微信号），右边看和改一个人。只存在本机。
const emit = defineEmits<{ toast: [message: string]; loading: [busy: boolean]; count: [n: number]; compose: [to: string] }>();

const query = ref("");
const selectedId = ref("");
const creating = ref(false);

const shown = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return contactList.value;
  return contactList.value.filter((c) => [c.name, c.phone, c.wechat, c.company, c.note, ...c.emails].some((h) => h.toLowerCase().includes(q)));
});
const selected = computed(() => contactList.value.find((c) => c.id === selectedId.value) ?? null);

watch(() => contactList.value.length, (n) => emit("count", n), { immediate: true });
watch(shown, (list) => {
  if (!creating.value && !list.some((c) => c.id === selectedId.value)) selectedId.value = list[0]?.id ?? "";
});

// ---------- 表单 ----------
const form = reactive({ name: "", emails: "", phone: "", wechat: "", company: "", note: "" });
const busy = ref(false);
const error = ref("");
const confirmDelete = ref(false);

function fill(c: Contact | null) {
  form.name = c?.name ?? "";
  form.emails = c?.emails.join(", ") ?? "";
  form.phone = c?.phone ?? "";
  form.wechat = c?.wechat ?? "";
  form.company = c?.company ?? "";
  form.note = c?.note ?? "";
  error.value = "";
  confirmDelete.value = false;
}
watch(selected, (c) => { if (!creating.value) fill(c); }, { immediate: true });

const fields = () => ({
  name: form.name, emails: form.emails.split(/[,;，；\s]+/).filter(Boolean),
  phone: form.phone, wechat: form.wechat, company: form.company, note: form.note,
});
const dirty = computed(() => {
  if (creating.value) return true;
  const c = selected.value;
  if (!c) return false;
  return form.name !== c.name || form.emails.split(/[,;，；\s]+/).filter(Boolean).join(",").toLowerCase() !== c.emails.join(",")
    || form.phone !== c.phone || form.wechat !== c.wechat || form.company !== c.company || form.note !== c.note;
});

function startNew() {
  creating.value = true;
  selectedId.value = "";
  fill(null);
}
function cancelNew() {
  creating.value = false;
  selectedId.value = shown.value[0]?.id ?? "";
  fill(selected.value);
}

async function save() {
  busy.value = true;
  error.value = "";
  try {
    if (creating.value) {
      const c = await addContact(fields());
      creating.value = false;
      selectedId.value = c.id;
      emit("toast", L(`已存入通讯录：${c.name || c.emails[0]}`, `Saved to contacts: ${c.name || c.emails[0]}`));
    } else if (selected.value) {
      const c = await updateContact(selected.value.id, fields());
      fill(c);
      emit("toast", L("已保存", "Saved"));
    }
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function doDelete() {
  const c = selected.value;
  if (!c) return;
  busy.value = true;
  try {
    await removeContact(c.id);
    emit("toast", L(`已删除：${c.name || c.emails[0]}`, `Deleted: ${c.name || c.emails[0]}`));
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
    confirmDelete.value = false;
  }
}

async function copy(text: string, what: string) {
  await copyText(text);
  emit("toast", L(`已复制${what}`, `Copied ${what}`));
}

async function refresh() {
  emit("loading", true);
  await loadContacts(true);
  emit("loading", false);
}
onMounted(refresh);
defineExpose({ refresh, startNew });

const initialOf = (c: Contact) => c.name || c.emails[0] || "?";

// ---------- 从邮件里找常联系的人 ----------
// 扫各邮箱最近的来信和已发送，列出候选人；发过信给他的、来信多又不像群发的默认勾上，存不存由人定。
const finding = ref<"" | "scanning" | "results">("");
const found = ref<ContactDiscovery | null>(null);
const picked = ref<string[]>([]);
const findError = ref("");
const importing = ref(false);

async function findFromMail() {
  creating.value = false;
  finding.value = "scanning";
  findError.value = "";
  found.value = null;
  try {
    const r = await contactsApi.discover();
    found.value = r;
    picked.value = r.candidates.filter((c) => c.recommended).map((c) => c.email);
    finding.value = "results";
  } catch (e) {
    findError.value = (e as Error).message;
    finding.value = "results";
  }
}
const scannedCount = computed(() => found.value?.scanned.reduce((n, s) => n + s.messages, 0) ?? 0);
function pickAll(on: boolean) {
  picked.value = on ? found.value?.candidates.map((c) => c.email) ?? [] : [];
}
function pickRecommended() {
  picked.value = found.value?.candidates.filter((c) => c.recommended).map((c) => c.email) ?? [];
}
function closeFinding() {
  finding.value = "";
  found.value = null;
  findError.value = "";
}
async function importPicked() {
  const chosen = found.value?.candidates.filter((c) => picked.value.includes(c.email)) ?? [];
  if (!chosen.length) return;
  importing.value = true;
  findError.value = "";
  try {
    const added = await importContacts(chosen.map((c) => ({ name: c.name, emails: [c.email] })));
    emit("toast", L(`已存入 ${added.length} 位联系人`, `Saved ${added.length} contacts`));
    closeFinding();
    if (added[0]) selectedId.value = added[0].id;
  } catch (e) {
    findError.value = (e as Error).message;
  } finally {
    importing.value = false;
  }
}
const metaOf = (c: { sent: number; received: number; last: string }) =>
  [
    c.sent && L(`你发过 ${c.sent} 封`, `You wrote ${c.sent}`),
    c.received && L(`来信 ${c.received} 封`, `${c.received} received`),
    c.last && L(`最近 ${c.last.slice(0, 10)}`, `Last ${c.last.slice(0, 10)}`),
  ].filter(Boolean).join(" · ");
</script>

<template>
  <section class="contacts" :aria-label="L('通讯录', 'Contacts')">
    <aside class="list">
      <div class="search">
        <Icon name="search" :size="14" />
        <input v-model="query" type="search" :placeholder="L('搜名字、邮箱、手机号、微信号', 'Search name, email, phone, WeChat')" :aria-label="L('搜联系人', 'Search contacts')" />
        <button class="icon" :aria-label="L('从邮件里找常联系的人', 'Find people from your mail')" :data-tip="L('从邮件里找常联系的人', 'Find people from your mail')" data-tip-end :disabled="finding === 'scanning'" @click="findFromMail"><Icon name="import" :size="14" /></button>
        <button class="icon" :aria-label="L('新建联系人', 'New contact')" :data-tip="L('新建联系人', 'New contact')" data-tip-end @click="startNew"><Icon name="plus" :size="14" /></button>
      </div>
      <div v-report v-if="contactsError" class="op-err">
        <span class="selectable">{{ contactsError }}</span>
        <button class="btn" @click="refresh">{{ L("重试", "Retry") }}</button>
      </div>
      <ul v-if="shown.length" class="people" role="listbox" :aria-label="L('联系人', 'Contacts')">
        <li
          v-for="c in shown" :key="c.id" role="option" :aria-selected="!creating && c.id === selectedId"
          :class="{ on: !creating && c.id === selectedId }" @click="creating = false; selectedId = c.id"
        >
          <Avatar :name="initialOf(c)" :size="30" />
          <div class="who">
            <div class="n">{{ c.name || c.emails[0] }}</div>
            <div v-redact="true" class="s">{{ c.name ? c.emails[0] || c.phone || c.wechat : c.company }}</div>
          </div>
        </li>
      </ul>
      <div v-else-if="contactsLoaded && query" class="empty-s">{{ L("没有找到", "No matches") }}</div>
    </aside>

    <div class="detail">
      <!-- 从邮件里找常联系的人 -->
      <div v-if="finding === 'scanning'" class="intro scanning" role="status">
        <div class="spinner" />
        <h2>{{ L("正在看你最近的来信和已发送…", "Reading your recent mail and sent items…") }}</h2>
        <p>{{ L("每个邮箱看最近几百封，通常 20–40 秒。只在这台 Mac 上读，不会改动任何邮件。", "A few hundred recent messages per mailbox, usually 20–40 seconds. Read only, on this Mac.") }}</p>
      </div>
      <section v-else-if="finding === 'results'" class="card glass-card find">
        <header class="head">
          <div class="head-t">
            <h2 v-if="found">{{ found.candidates.length ? L(`找到 ${found.candidates.length} 位可能常联系的人`, `Found ${found.candidates.length} people you may write to`) : L("没找到新的联系人", "No new people found") }}</h2>
            <h2 v-else>{{ L("没能读完邮件", "Couldn't read your mail") }}</h2>
            <p v-if="found" class="sub">
              {{ L(`看了 ${found.scanned.length} 个邮箱的 ${scannedCount} 封信`, `Read ${scannedCount} messages in ${found.scanned.length} mailboxes`) }}<template v-if="found.saved_already">{{ L(`，另有 ${found.saved_already} 位已经在通讯录里`, `; ${found.saved_already} already saved`) }}</template>{{ L("。你发过信的、来信多的已经勾好，群发通知没勾。", ". People you wrote to or hear from often are checked; bulk senders aren't.") }}
            </p>
          </div>
          <button type="button" class="icon" :aria-label="L('关闭', 'Close')" @click="closeFinding"><Icon name="close" :size="14" /></button>
        </header>
        <div v-report v-if="findError" class="op-err"><span class="selectable">{{ findError }}</span><button class="btn" @click="findFromMail">{{ L("重试", "Retry") }}</button></div>
        <div v-report v-for="e in found?.errors ?? []" :key="e.account" class="op-err"><span v-redact="true" class="selectable">{{ e.account }}</span><span class="selectable">{{ e.error }}</span></div>
        <template v-if="found?.candidates.length">
          <div class="pick-bar">
            <GlassCheckbox :model-value="picked.length === found.candidates.length" @update:model-value="(v) => pickAll(!!v)">{{ L("全选", "Select all") }}</GlassCheckbox>
            <button type="button" class="btn plain" @click="pickRecommended">{{ L("只选推荐的", "Only suggested") }}</button>
            <span class="spacer" />
            <span class="local">{{ L(`已选 ${picked.length} 位`, `${picked.length} selected`) }}</span>
          </div>
          <ul class="cands">
            <li v-for="c in found.candidates" :key="c.email">
              <GlassCheckbox v-model="picked" :value="c.email">
                <span class="cand">
                  <Avatar :name="c.name || c.email" :size="28" />
                  <span class="who">
                    <span class="n">{{ c.name || c.email }}<span v-if="c.recommended" class="tag">{{ L("推荐", "Suggested") }}</span></span>
                    <span v-redact="true" class="s">{{ c.name ? c.email : "" }}</span>
                  </span>
                  <span class="meta">{{ metaOf(c) }}</span>
                </span>
              </GlassCheckbox>
            </li>
          </ul>
        </template>
        <p v-if="found?.skipped.length" class="local">
          {{ L("没扫的邮箱（读起来太慢）：", "Not scanned (too slow to read): ") }}<span v-redact="true">{{ found.skipped.map((s) => s.account).join("、") }}</span>
        </p>
        <footer>
          <span class="local">{{ L("只存在这台 Mac 上", "Stored only on this Mac") }}</span>
          <span class="spacer" />
          <button type="button" class="btn" @click="closeFinding">{{ L("取消", "Cancel") }}</button>
          <button type="button" class="btn primary" :disabled="importing || !picked.length" @click="importPicked">
            {{ importing ? L("存入中…", "Saving…") : L(`存入 ${picked.length} 位`, `Save ${picked.length}`) }}
          </button>
        </footer>
      </section>

      <!-- 通讯录是空的：说清楚它有什么用 -->
      <div v-else-if="contactsLoaded && !contactList.length && !creating" class="intro">
        <Icon name="at" :size="28" />
        <h2>{{ L("把常联系的人存下来", "Keep the people you write to") }}</h2>
        <p>{{ L("一个人可以有好几个邮箱，再记上手机号、微信号、公司和备注。写信时输名字就能联想出邮箱，收件人有没有存过一眼就看得到；读信时点发件人旁边的「存入通讯录」也能加。只存在这台 Mac 上，Agent 读不到。", "One person can have several addresses, plus phone, WeChat, company and a note. When you write, type a name to fill in the address and see at a glance whether a recipient is saved. You can also save a sender from any message. Everything stays on this Mac, and Agents can't read it.") }}</p>
        <div class="intro-actions">
          <button class="btn primary" @click="findFromMail"><Icon name="import" :size="14" />{{ L("从邮件里找常联系的人", "Find people from your mail") }}</button>
          <button class="btn" @click="startNew"><Icon name="plus" :size="14" />{{ L("手动新建", "Add manually") }}</button>
        </div>
        <p class="hint">{{ L("会看各邮箱最近的来信和已发送，列出来你勾选后再存。", "Looks at recent mail and sent items, then lets you pick who to save.") }}</p>
      </div>

      <form v-else-if="creating || selected" class="card glass-card" @submit.prevent="save">
        <header class="head">
          <Avatar :name="form.name || form.emails || '?'" :size="44" />
          <div class="head-t">
            <h2>{{ creating ? L("新建联系人", "New contact") : (selected?.name || selected?.emails[0]) }}</h2>
            <p v-if="!creating && selected?.company" class="sub">{{ selected.company }}</p>
          </div>
          <button v-if="!creating && selected?.emails.length" type="button" class="btn" @click="emit('compose', selected.emails[0])">
            <Icon name="compose" :size="14" />{{ L("写信", "Write") }}
          </button>
        </header>

        <div class="grid">
          <label>{{ L("名字", "Name") }}<input v-model="form.name" type="text" maxlength="80" :placeholder="L('张三', 'Jane Doe')" /></label>
          <label>{{ L("公司 / 身份", "Company / role") }}<input v-model="form.company" type="text" maxlength="80" /></label>
          <label class="wide">{{ L("邮箱", "Email") }}
            <input v-model="form.emails" v-redact="!!form.emails" type="text" :placeholder="L('多个用逗号分隔', 'Separate with commas')" spellcheck="false" />
          </label>
          <label>{{ L("手机号", "Phone") }}
            <span class="with-copy">
              <input v-model="form.phone" v-redact="!!form.phone" type="tel" maxlength="30" />
              <button v-if="!creating && selected?.phone" type="button" class="icon" :aria-label="L('复制手机号', 'Copy phone')" @click="copy(selected.phone, L('手机号', 'phone'))"><Icon name="copy" :size="13" /></button>
            </span>
          </label>
          <label>{{ L("微信号", "WeChat") }}
            <span class="with-copy">
              <input v-model="form.wechat" v-redact="!!form.wechat" type="text" maxlength="40" spellcheck="false" />
              <button v-if="!creating && selected?.wechat" type="button" class="icon" :aria-label="L('复制微信号', 'Copy WeChat ID')" @click="copy(selected.wechat, L('微信号', 'WeChat ID'))"><Icon name="copy" :size="13" /></button>
            </span>
          </label>
          <label class="wide">{{ L("备注", "Note") }}<textarea v-model="form.note" maxlength="1000" rows="3" /></label>
        </div>

        <div v-report v-if="error" class="op-err"><span class="selectable">{{ error }}</span></div>
        <footer>
          <template v-if="!creating && selected">
            <button v-if="!confirmDelete" type="button" class="btn ghost danger-t" @click="confirmDelete = true">{{ L("删除", "Delete") }}</button>
            <template v-else>
              <span class="warn-t">{{ L("确定删除？", "Delete this contact?") }}</span>
              <button type="button" class="btn danger" :disabled="busy" @click="doDelete">{{ L("删除", "Delete") }}</button>
              <button type="button" class="btn" @click="confirmDelete = false">{{ L("取消", "Cancel") }}</button>
            </template>
          </template>
          <span class="spacer" />
          <span class="local">{{ L("只存在这台 Mac 上", "Stored only on this Mac") }}</span>
          <button v-if="creating" type="button" class="btn" @click="cancelNew">{{ L("取消", "Cancel") }}</button>
          <button type="submit" class="btn primary" :disabled="busy || !dirty">{{ busy ? L("保存中…", "Saving…") : L("保存", "Save") }}</button>
        </footer>
      </form>
    </div>
  </section>
</template>

<style scoped>
.contacts { grid-row: 2; grid-column: 2 / span 2; min-width: 0; min-height: 0; display: grid; grid-template-columns: minmax(220px, 300px) 1fr; }
.list { min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--hairline); }
.search { display: flex; align-items: center; gap: 6px; padding: 10px 12px; color: var(--text-3); border-bottom: 1px solid var(--hairline); }
.search input { flex: 1; min-width: 0; border: 0; background: transparent; outline: none; color: var(--text); font: inherit; font-size: 13px; text-overflow: ellipsis; }
.search input::placeholder { text-overflow: ellipsis; }
.search .icon { width: 26px; height: 26px; }
.people { flex: 1; overflow-y: auto; margin: 0; padding: 4px; list-style: none; }
.people li { display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: var(--radius); cursor: pointer; }
.people li:hover { background: var(--bg-hover); }
.people li.on { background: var(--bg-selected); }
.who { min-width: 0; }
.n { font-weight: 600; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.s { color: var(--text-3); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.empty-s { padding: 16px; color: var(--text-3); font-size: 12px; }

.detail { min-width: 0; min-height: 0; overflow-y: auto; padding: 20px 32px 40px; }
.detail > * { max-width: 640px; margin: 0 auto; }
.intro { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 10px; padding-top: 48px; color: var(--accent); }
.intro h2 { margin: 0; font-size: 17px; color: var(--text); }
.intro p { margin: 0 0 8px; color: var(--text-2); font-size: 13px; line-height: 1.7; max-width: 480px; }
.intro-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }
.intro .hint { color: var(--text-3); font-size: 12px; margin: 0; }
.intro.scanning { color: var(--text-2); }
.find .head { align-items: flex-start; }
.pick-bar { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.cands { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; max-height: 52vh; overflow-y: auto; }
.cands li { padding: 6px 8px; border-radius: var(--radius); }
.cands li:hover { background: var(--bg-hover); }
.cands :deep(.gcheck) { width: 100%; }
.cand { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; }
.cand .who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.cand .meta { color: var(--text-3); font-size: 11.5px; white-space: nowrap; }
.tag { margin-left: 6px; padding: 0 6px; border-radius: 99px; font-size: 10.5px; font-weight: 500; color: var(--accent); background: color-mix(in oklab, var(--accent) 14%, transparent); }
.card { border-radius: var(--r-l); padding: 20px; display: flex; flex-direction: column; gap: 16px; }
.head { display: flex; align-items: center; gap: 12px; }
.head-t { flex: 1; min-width: 0; }
.head h2 { margin: 0; font-size: 17px; }
.sub { margin: 2px 0 0; color: var(--text-3); font-size: 12px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 16px; }
.grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-3); }
.grid .wide { grid-column: 1 / -1; }
.grid input, .grid textarea {
  width: 100%; padding: 7px 10px; border: 0; border-radius: var(--r-s); background: var(--bg-input); color: var(--text);
  font: 13px/1.5 var(--font); box-shadow: inset 0 0 0 0.5px var(--border); outline: none;
}
.grid input:focus, .grid textarea:focus { box-shadow: inset 0 0 0 1.5px var(--accent); }
.grid textarea { resize: vertical; }
.with-copy { display: flex; align-items: center; gap: 4px; }
.with-copy .icon { width: 28px; height: 28px; flex: none; }
footer { display: flex; align-items: center; gap: 8px; }
.spacer { flex: 1; }
.local { color: var(--text-3); font-size: 11.5px; }
.danger-t { color: var(--error); }
.warn-t { color: var(--error); font-size: 12px; }
.op-err {
  display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px; margin: 8px;
  background: var(--bg-error); color: var(--error); word-break: break-word; font-size: 12px;
}
.card .op-err { margin: 0; }
.op-err span { flex: 1; }
@media (max-width: 760px) { .grid { grid-template-columns: 1fr; } }
</style>
