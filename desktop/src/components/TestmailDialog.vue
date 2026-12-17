<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { openExternal, testmail, type TestAddress, type TestInbox, type TestMessageFull, type TestProvider } from "../api";
import { copyText } from "../util";
import CodeChips from "./CodeChips.vue";
import Icon from "./Icon.vue";
import { L } from "../i18n";

// 开发测试用的临时邮箱：给自己的网站测注册、验证码登录。
// 有接口的（Catchmail）在这里直接收信、复制验证码，打开着每 5 秒查一次；没接口的（YOPmail）只给地址和浏览器入口。
// 这些收件箱是公开的，知道地址的人都能读：界面上一直写明，别拿去收重要账号的信。服务商名单见 scripts/test-inboxes.json。
const emit = defineEmits<{ close: []; created: [address: TestAddress]; changed: [] }>();

const dialog = ref<HTMLDialogElement>();
const providers = ref<TestProvider[]>([]);
const addresses = ref<TestAddress[]>([]);
const loadError = ref("");
const busy = ref("");
const actionError = ref("");
const name = ref("");
const selected = ref("");
const box = ref<TestInbox | null>(null);
const boxError = ref("");
const checking = ref(false);
const opened = ref<TestMessageFull | null>(null);
const copied = ref("");
let timer = 0;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const current = computed(() => addresses.value.find((a) => a.address === selected.value) ?? null);
const nameOk = computed(() => !name.value || /^[a-z0-9][a-z0-9._-]{0,39}$/.test(name.value));

function keep(a: TestAddress) {
  return a.retention_days ? L(`公开 · ${a.retention_days} 天后自动删除`, `Public · deleted after ${a.retention_days} days`) : L("公开收件箱", "Public inbox");
}

async function load() {
  loadError.value = "";
  try {
    const [p, a] = await Promise.all([testmail.providers(), testmail.addresses()]);
    providers.value = p.providers;
    addresses.value = a.addresses;
    if (!selected.value && a.addresses[0]?.readable) select(a.addresses[0]);
  } catch (e) {
    loadError.value = errText(e);
  }
}

async function create(p: TestProvider) {
  if (!nameOk.value) return;
  busy.value = p.id;
  actionError.value = "";
  try {
    const a = await testmail.create(p.id, name.value);
    addresses.value = [a, ...addresses.value.filter((x) => x.address !== a.address)];
    name.value = "";
    copy(a.address);
    emit("created", a);
    if (a.readable) select(a);
    else openExternal(a.web_url);
  } catch (e) {
    actionError.value = errText(e);
  } finally {
    busy.value = "";
  }
}

async function copy(text: string) {
  if (await copyText(text)) {
    copied.value = text;
    window.setTimeout(() => copied.value === text && (copied.value = ""), 1600);
  }
}

function select(a: TestAddress) {
  if (!a.readable) return void openExternal(a.web_url);
  if (selected.value === a.address) return;
  selected.value = a.address;
  box.value = null;
  opened.value = null;
  boxError.value = "";
  refresh();
}

async function refresh() {
  const addr = selected.value;
  if (!addr || checking.value) return;
  checking.value = true;
  try {
    const r = await testmail.inbox(addr);
    if (selected.value === addr) {
      // 已经补读过的码留着，免得每 5 秒刷新一次又闪回「读取中」
      const prev = new Map((box.value?.messages ?? []).filter((m) => m.checked).map((m) => [m.id, m.codes]));
      for (const m of r.messages) if (!m.checked && prev.has(m.id)) { m.codes = prev.get(m.id)!; m.checked = true; }
      box.value = r;
      boxError.value = "";
      void fillCodes(addr);
    }
  } catch (e) {
    if (selected.value === addr) boxError.value = errText(e);
  } finally {
    checking.value = false;
  }
}

// 列表只给主题，验证码多在正文：没读过的逐封补读（命令行那边每秒一封、读过记在本机，下次直接有）
let filling = "";
async function fillCodes(addr: string) {
  if (filling === addr) return;
  filling = addr;
  try {
    for (;;) {
      const next = box.value?.messages.find((m) => !m.checked);
      if (!next || selected.value !== addr) break;
      try {
        const full = await testmail.read(addr, next.id);
        next.codes = full.codes;
      } catch { /* 读不到就只留主题里的 */ }
      next.checked = true;
    }
  } finally {
    if (filling === addr) filling = "";
  }
}

async function openMessage(id: string) {
  if (opened.value?.id === id) return void (opened.value = null);
  try {
    opened.value = await testmail.read(selected.value, id);
  } catch (e) {
    boxError.value = errText(e);
  }
}

async function forget(a: TestAddress) {
  try {
    await testmail.forget(a.address);
    addresses.value = addresses.value.filter((x) => x.address !== a.address);
    if (selected.value === a.address) { selected.value = ""; box.value = null; opened.value = null; }
    emit("changed");
  } catch (e) {
    actionError.value = errText(e);
  }
}

function age(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s)) return "";
  if (s < 60) return L("刚刚", "just now");
  if (s < 3600) return L(`${Math.floor(s / 60)} 分钟前`, `${Math.floor(s / 60)} min ago`);
  if (s < 86400) return L(`${Math.floor(s / 3600)} 小时前`, `${Math.floor(s / 3600)} h ago`);
  return L(`${Math.floor(s / 86400)} 天前`, `${Math.floor(s / 86400)} d ago`);
}

onMounted(() => {
  dialog.value?.showModal();
  load();
  // 打开着就每 5 秒查一次选中的收件箱（Catchmail 匿名每秒限 1 次，命令行那边也会排队）
  timer = window.setInterval(() => { if (!document.hidden) refresh(); }, 5000);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <dialog ref="dialog" class="sheet testmail" aria-labelledby="testmail-title" @cancel.prevent="emit('close')">
    <header>
      <span class="badge"><Icon name="at" :size="18" /></span>
      <div class="titles">
        <h2 id="testmail-title">{{ L("测试邮箱", "Test inboxes") }}</h2>
        <p>{{ L("测自己网站的注册、验证码登录：生成一个地址填进去，验证码在这里一键复制", "Test sign-up and code login on your own site: make an address, paste it in, copy the code here") }}</p>
      </div>
      <button class="icon" :aria-label="L('关闭', 'Close')" :data-tip="L('关闭（Esc）', 'Close (Esc)')" data-tip-end @click="emit('close')"><Icon name="close" :size="14" /></button>
    </header>

    <div class="body">
      <p class="warn">{{ L("这些收件箱是公开的，知道地址的人都能看。只拿来测试和一次性注册，别收重要账号的找回或重置密码邮件。", "These inboxes are public: anyone who knows the address can read them. Use them for testing and throwaway sign-ups only, never for account recovery or password resets.") }}</p>

      <div v-if="loadError" v-report class="op-err selectable" role="alert">{{ loadError }}</div>

      <div class="make">
        <label class="name">
          <span class="lbl">{{ L("名字（可不填）", "Name (optional)") }}</span>
          <input v-model.trim="name" class="field" :placeholder="L('不填就随机生成', 'Random if empty')" spellcheck="false" autocapitalize="off" maxlength="40" :aria-invalid="!nameOk" @input="name = name.toLowerCase()" />
        </label>
        <div class="providers">
          <div v-for="p in providers" :key="p.id" class="prov">
            <div class="p-text">
              <span class="p-name">{{ p.name }} <span class="p-dom">@{{ p.domains[0] }}</span></span>
              <span class="p-sum">{{ p.readable ? L("在 Wicket 里收信、复制验证码", "Read mail and copy codes in Wicket") : L("只提供入口：信在浏览器里看", "Entry only: read mail in your browser") }}</span>
            </div>
            <button class="btn small" :class="{ primary: p.readable }" :disabled="!!busy || !nameOk" @click="create(p)">
              {{ busy === p.id ? L("生成中…", "Creating…") : L("生成地址", "New address") }}
            </button>
          </div>
        </div>
        <p v-if="!nameOk" class="note err-note">{{ L("名字只能用小写字母、数字和 . _ -", "Use lowercase letters, digits and . _ - only") }}</p>
      </div>
      <div v-if="actionError" v-report class="op-err selectable" role="alert">{{ actionError }}</div>

      <section v-if="addresses.length" class="recent">
        <h3>{{ L("最近的地址", "Recent addresses") }}</h3>
        <div v-for="a in addresses" :key="a.address" class="addr" :class="{ on: a.address === selected }">
          <button class="pick" :aria-pressed="a.address === selected" @click="select(a)">
            <span class="a-mail">{{ a.address }}</span>
            <span class="a-meta">{{ a.provider_name }} · {{ keep(a) }}</span>
          </button>
          <button class="btn small" @click="copy(a.address)">{{ copied === a.address ? L("已复制", "Copied") : L("复制", "Copy") }}</button>
          <button class="icon" :aria-label="L('在浏览器打开', 'Open in browser')" :data-tip="L('在浏览器打开', 'Open in browser')" @click="openExternal(a.web_url)">↗</button>
          <button class="icon" :aria-label="L('从列表去掉', 'Remove from list')" :data-tip="L('从列表去掉（服务商那边的信不会删）', 'Remove from list (mail stays at the provider)')" data-tip-end @click="forget(a)"><Icon name="close" :size="12" /></button>
        </div>
      </section>

      <section v-if="current" class="inbox" aria-live="polite">
        <div class="i-head">
          <span>{{ L("收件箱", "Inbox") }}<template v-if="box"> · {{ box.total }}</template></span>
          <span class="spacer" />
          <span class="note">{{ checking ? L("正在查…", "Checking…") : L("每 5 秒自动查一次", "Checks every 5 s") }}</span>
          <button class="btn small" :disabled="checking" @click="refresh">{{ L("刷新", "Refresh") }}</button>
        </div>
        <div v-if="boxError" v-report class="op-err selectable" role="alert">{{ boxError }}</div>
        <p v-else-if="box && !box.messages.length" class="empty">{{ L("还没有信。把地址填进要测的网站，发验证码后这里会自动出现。", "No mail yet. Paste the address into the site you're testing; the code shows up here on its own.") }}</p>
        <div v-for="m in box?.messages ?? []" :key="m.id" class="msg">
          <button class="m-row" :aria-expanded="opened?.id === m.id" @click="openMessage(m.id)">
            <span class="m-subj">{{ m.subject || L("（无主题）", "(no subject)") }}</span>
            <span class="m-meta">{{ m.sender }} · {{ age(m.date) }}</span>
          </button>
          <CodeChips v-if="m.codes.length" :codes="m.codes" size="small" />
          <span v-else-if="!m.checked" class="note">{{ L("读取验证码…", "Reading code…") }}</span>
          <pre v-if="opened?.id === m.id" class="m-body selectable">{{ opened.body || L("（正文为空）", "(empty body)") }}</pre>
        </div>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.testmail { width: min(560px, 92vw); }
header { display: flex; align-items: center; gap: 12px; padding: 16px 12px 4px 24px; }
.badge { display: inline-grid; place-items: center; width: 32px; height: 32px; border-radius: 8px; background: var(--bg-2, rgba(127,127,127,.1)); color: var(--accent); }
.titles { flex: 1; min-width: 0; }
h2 { margin: 0; font-size: 15px; font-weight: 600; }
.titles p { margin: 2px 0 0; font-size: 12px; color: var(--text-3); }
.body { padding: 12px 24px 20px; display: flex; flex-direction: column; gap: 12px; max-height: min(72vh, 640px); overflow: auto; }
.warn { margin: 0; padding: 8px 10px; border-radius: 8px; background: var(--bg-warn); font-size: 12px; color: var(--text-2); line-height: 1.6; }
.make { display: flex; flex-direction: column; gap: 8px; }
.name { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--text-3); }
.name input { flex: 1; min-width: 0; }
.name input[aria-invalid="true"] { outline: 1.5px solid var(--error); }
.providers { display: flex; flex-direction: column; gap: 6px; }
.prov, .addr { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px; background: var(--bg-2, rgba(127,127,127,.06)); }
.p-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.p-name { font-size: 13px; color: var(--text); font-weight: 600; }
.p-dom { font-weight: 400; color: var(--text-3); }
.p-sum, .a-meta, .m-meta { font-size: 11px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
h3 { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: var(--text-3); }
.recent { display: flex; flex-direction: column; gap: 6px; }
.recent h3 { margin: 0; }
.addr.on { box-shadow: inset 0 0 0 1.5px var(--accent); }
.pick, .m-row { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; border: 0; background: transparent; padding: 0; text-align: left; cursor: pointer; color: inherit; }
.a-mail { font-size: 13px; color: var(--text); font-family: var(--mono, ui-monospace, monospace); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.inbox { display: flex; flex-direction: column; gap: 6px; }
.i-head { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; color: var(--text-3); }
.i-head .note { font-weight: 400; }
.empty { margin: 0; font-size: 12px; color: var(--text-3); line-height: 1.6; }
.msg { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px; background: var(--bg-2, rgba(127,127,127,.06)); }
.m-subj { font-size: 13px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.m-body { flex-basis: 100%; margin: 4px 0 0; padding: 8px; border-radius: 6px; background: var(--bg, transparent); font: 12px/1.6 var(--mono, ui-monospace, monospace); white-space: pre-wrap; word-break: break-word; max-height: 220px; overflow: auto; color: var(--text-2); }
.note { margin: 0; font-size: 12px; color: var(--text-3); }
.err-note { color: var(--error); }
.op-err { padding: 8px 10px; border-radius: 6px; background: var(--bg-error); color: var(--error); word-break: break-word; white-space: pre-wrap; }
.spacer { flex: 1; }
</style>
