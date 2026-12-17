<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { account, openExternal } from "../api";
import type { AccountAddResult, DiscoveredAccount, Provider } from "../types";
import Icon from "./Icon.vue";
import ProviderLogo from "./ProviderLogo.vue";
import { hasAddr } from "../redact";
import { L, isEn } from "../i18n";

// 添加邮箱：先选服务商，再填地址和该服务商给第三方 App 用的密码。
// 传了 email 就是「更换密码」：跳过第一步，邮箱不能改，只换密码（同样走 account add）。
const props = defineProps<{ email?: string; provider?: string }>();
const emit = defineEmits<{ close: []; added: [result: AccountAddResult]; agentMail: []; larkMail: []; testMail: [] }>();

const changing = !!props.email;
const providers = ref<Provider[]>([]);
const providersLoading = ref(false);
const providersError = ref("");
// 从侧栏「添加 Gmail / 163」进来时已经知道服务商，直接到填写这一步
const step = ref<"provider" | "form">(changing || props.provider ? "form" : "provider");
const found = ref<DiscoveredAccount[]>([]);
const providerId = ref(props.provider ?? "");
const email = ref(props.email ?? "");
const password = ref("");
const display = ref("");
const busy = ref(false);
const error = ref("");
const linkError = ref("");
const dialog = ref<HTMLDialogElement>();
const emailInput = ref<HTMLInputElement>();
const passwordInput = ref<HTMLInputElement>();

const current = computed(() => providers.value.find((p) => p.id === providerId.value));
// 服务商给的叫法（授权码 / 应用专用密码）来自 CLI，是中文；英文界面统一叫 app password
const passwordLabel = computed(() =>
  isEn.value ? (current.value?.password_label ? "App password" : "Password") : current.value?.password_label || "密码",
);
/** 句中用的小写形式（英文） */
const passwordWord = computed(() => (isEn.value ? passwordLabel.value.toLowerCase() : passwordLabel.value));

async function loadProviders() {
  providersLoading.value = true;
  providersError.value = "";
  try {
    providers.value = await account.providers();
  } catch (e) {
    providersError.value = (e as Error).message;
  } finally {
    providersLoading.value = false;
  }
}

async function pick(p: Provider) {
  providerId.value = p.id;
  step.value = "form";
  error.value = "";
  await nextTick();
  emailInput.value?.focus();
}

/** 输入的邮箱域名能认出服务商时自动切过去。 */
watch(email, (v) => {
  if (changing) return;
  const domain = v.split("@")[1]?.trim().toLowerCase();
  if (!domain) return;
  const hit = providers.value.find((p) => p.domains.includes(domain));
  if (hit && hit.id !== providerId.value) providerId.value = hit.id;
});

const missing = computed(() => {
  if (!providerId.value) return L("先选一个邮箱服务商", "Choose an email provider first");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) return L("填一个完整的邮箱地址", "Enter a full email address");
  if (!password.value.trim()) return L(`填上${passwordLabel.value}`, `Enter the ${passwordWord.value}`);
  return "";
});

async function submit() {
  if (busy.value) return;
  if (missing.value) {
    error.value = missing.value;
    return;
  }
  busy.value = true;
  error.value = "";
  let secret = password.value;
  try {
    const r = await account.add(email.value.trim(), secret, providerId.value, changing ? undefined : display.value);
    password.value = "";
    emit("added", r);
  } catch (e) {
    error.value = (e as Error).message;
    await nextTick();
    passwordInput.value?.focus();
    passwordInput.value?.select();
  } finally {
    secret = "";
    busy.value = false;
  }
}

async function openHelp() {
  linkError.value = "";
  if (!current.value) return;
  try {
    await openExternal(current.value.help_url);
  } catch (e) {
    linkError.value = (e as Error).message;
  }
}

function close() {
  if (busy.value) return; // 正在验证时不能关，wicket 还在跑
  password.value = "";
  emit("close");
}

onMounted(async () => {
  dialog.value?.showModal();
  if (!changing) account.discover().then((rows) => (found.value = rows.filter((r) => !r.bound))).catch(() => {});
  await loadProviders();
  await nextTick();
  if (changing) passwordInput.value?.focus();
  else if (step.value === "form") emailInput.value?.focus();
});

/** 点「在本机找到的邮箱」：服务商和地址都填好，光标直接到密码框。 */
async function useFound(r: DiscoveredAccount) {
  if (r.provider) providerId.value = r.provider;
  email.value = r.email;
  step.value = "form";
  error.value = "";
  await nextTick();
  passwordInput.value?.focus();
}
onBeforeUnmount(() => (password.value = ""));
</script>

<template>
  <dialog ref="dialog" class="sheet acct-dialog" aria-labelledby="acct-title" @cancel.prevent="close">
    <header>
      <h2 id="acct-title">{{ changing ? L("更换密码", "Change password") : L("添加邮箱", "Add mailbox") }}</h2>
      <button class="icon" :aria-label="L('关闭', 'Close')" :data-tip="L('关闭（Esc）', 'Close (Esc)')" data-tip-end :disabled="busy" @click="close"><Icon name="close" :size="14" /></button>
    </header>

    <div v-if="providersLoading && !providers.length" class="state"><div class="spinner" />{{ L("正在读取服务商…", "Loading providers…") }}</div>
    <div v-else-if="providersError && !providers.length" class="state">
      <div v-report class="err">{{ providersError }}</div>
      <button class="btn" @click="loadProviders">{{ L("重试", "Retry") }}</button>
    </div>

    <!-- 第一步：选服务商 -->
    <div v-else-if="step === 'provider'" class="body">
      <p class="lead">{{ L("你的邮箱是哪家的？", "Who provides your email?") }}</p>
      <div class="providers">
        <button v-for="p in providers" :key="p.id" class="provider" @click="pick(p)">
          <ProviderLogo :provider="p.id" :label="p.label" :size="32" />
          <span class="p-text">
            <span class="p-name">{{ p.label }}</span>
            <span class="p-domains">{{ p.domains.map((d) => "@" + d).join(" ") }}</span>
          </span>
        </button>
        <!-- Agent Mail 不填密码：换到微信扫码登录的对话框 -->
        <button class="provider" @click="emit('agentMail')">
          <ProviderLogo provider="agentmail" :size="32" />
          <span class="p-text">
            <span class="p-name">Agent Mail</span>
            <span class="p-domains">{{ L("QQ 邮箱为 Agent 打造的专属邮箱", "QQ Mail's mailbox built for agents") }}</span>
          </span>
        </button>
        <!-- 飞书 / Lark 企业邮箱也不填密码：经 lark-cli 在浏览器里授权 -->
        <button class="provider" @click="emit('larkMail')">
          <ProviderLogo provider="feishu" :size="32" />
          <span class="p-text">
            <span class="p-name">{{ L("飞书 / Lark 邮箱", "Feishu / Lark Mail") }}</span>
            <span class="p-domains">{{ L("自行新增或接入已授权的邮箱", "Add a new mailbox or reuse an authorized one") }}</span>
          </span>
        </button>
      </div>
      <!-- 开发测试用的临时邮箱不是账号，不进左侧列表：单独的对话框 -->
      <button type="button" class="test-link" @click="emit('testMail')">{{ L("只是测自己网站的注册 / 验证码登录？用测试邮箱 →", "Just testing sign-up or code login on your own site? Use a test inbox →") }}</button>
      <template v-if="found.length">
        <p class="lead found-lead">{{ L(`在${found[0].source}里找到这些邮箱，点一下直接填好地址`, `Found these in ${found[0].source}. Click one to fill in the address.`) }}</p>
        <div class="found">
          <button v-for="r in found" :key="r.email" class="found-item" @click="useFound(r)">
            <ProviderLogo :provider="r.provider ?? ''" :size="20" />
            <span v-redact class="found-email">{{ r.email }}</span>
            <Icon name="chevron" :size="14" class="found-go" />
          </button>
        </div>
      </template>
      <p class="keychain">{{ L("密码保存在本机钥匙串", "Passwords are stored in this Mac's Keychain") }}</p>
    </div>

    <!-- 第二步：地址 + 密码 -->
    <form v-else class="body" @submit.prevent="submit">
      <div v-if="!changing" class="chosen">
        <ProviderLogo :provider="providerId" :label="current?.label" :size="20" />
        <span>{{ L("服务商：", "Provider: ") }}<b>{{ current?.label ?? providerId }}</b></span>
        <button type="button" class="link" :disabled="busy" @click="step = 'provider'">{{ L("换一个", "Change") }}</button>
      </div>
      <label class="row">
        <span class="lbl">{{ L("邮箱地址", "Email address") }}</span>
        <input
          ref="emailInput" v-model="email" v-redact="hasAddr(email)" class="field" type="email" autocomplete="off" spellcheck="false"
          placeholder="name@gmail.com" :readonly="changing" :disabled="busy"
        />
      </label>
      <label class="row">
        <span class="lbl">{{ passwordLabel }}</span>
        <input
          ref="passwordInput" v-model="password" class="field" type="password" autocomplete="off"
          :placeholder="L(`粘贴${passwordLabel}`, `Paste the ${passwordWord}`)" :disabled="busy"
        />
      </label>
      <p class="pw-note">
        {{ L(
          `这里要填的是 ${current?.label ?? "邮箱"} 给其他 App 用的「${passwordLabel}」，不是你平时网页登录的密码。`,
          `Use the ${passwordWord} ${current?.label ?? "your provider"} gives to other apps, not the password you sign in with on the web.`,
        ) }}
      </p>
      <label v-if="!changing" class="row">
        <span class="lbl">{{ L("显示名", "Display name") }}<span class="opt">{{ L("（可不填）", " (optional)") }}</span></span>
        <input v-model="display" class="field" type="text" :placeholder="L('比如：工作邮箱', 'e.g. Work')" :disabled="busy" />
      </label>

      <section v-if="current" class="help">
        <div class="help-head">
          <span>{{ L(`怎么拿到${passwordLabel}`, `How to get your ${passwordWord}`) }}</span>
          <button type="button" class="link" @click="openHelp">{{ L("去获取 ↗", "Get one ↗") }}</button>
        </div>
        <ol>
          <li v-for="(s, i) in current.steps" :key="i">{{ s }}</li>
        </ol>
        <div v-report v-if="linkError" class="link-err selectable">{{ linkError }}</div>
      </section>

      <div v-report v-if="error" class="op-err" role="alert">
        <span class="selectable">{{ error }}</span>
      </div>
      <div v-if="busy" class="verifying" role="status">
        <div class="spinner" />{{ L("正在登录验证…", "Signing in to verify…") }}<span class="sub">{{ L("通常要 10–30 秒", "Usually takes 10–30 seconds") }}</span>
      </div>

      <footer>
        <span class="keychain spacer">{{ L("密码保存在本机钥匙串", "Passwords are stored in this Mac's Keychain") }}</span>
        <button type="button" class="btn" :disabled="busy" @click="close">{{ L("取消", "Cancel") }}</button>
        <button type="submit" class="btn primary" :disabled="busy">
          {{ busy ? L("验证中…", "Verifying…") : changing ? L("验证并保存", "Verify and save") : L("验证并添加", "Verify and add") }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.acct-dialog { width: min(520px, 92vw); }
header { display: flex; align-items: center; gap: 12px; padding: 16px 12px 4px 24px; }
h2 { flex: 1; margin: 0; font-size: 15px; font-weight: 600; }
.body { padding: 8px 24px 20px; display: flex; flex-direction: column; gap: 12px; }
.keychain { margin: 0; font-size: 12px; color: var(--text-3); }
.found-lead { margin-top: 8px; font-size: 12px; }
.found { display: flex; flex-direction: column; gap: 2px; max-height: 196px; overflow-y: auto; }
.found-item {
  display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 8px; border: 0; border-radius: var(--r-s);
  background: transparent; color: var(--text); cursor: pointer; text-align: left;
}
.found-item:hover, .found-item:focus-visible { background: var(--bg-hover); }
.found-email { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.found-go { transform: rotate(-90deg); color: var(--text-3); }
.lead { margin: 0; color: var(--text-2); }
.providers { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.test-link { align-self: flex-start; border: 0; background: transparent; padding: 0; color: var(--accent); cursor: pointer; font-size: 12px; }
.test-link:hover { text-decoration: underline; }
.provider {
  display: flex; align-items: center; gap: 12px; padding: 12px;
  border: 0; border-radius: var(--r-l); background: var(--glass-card-fill);
  box-shadow: var(--glass-highlight), var(--glass-card-shadow);
  cursor: pointer; text-align: left; transition: box-shadow var(--dur) ease, translate var(--dur-spring) var(--ease-spring);
}
.provider:hover { box-shadow: inset 0 0 0 1.5px var(--accent), var(--glass-card-shadow-hover); translate: 0 -1px; }
@media (prefers-reduced-motion: reduce) { .provider:hover { translate: none; } }
.p-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.p-name { font-size: 14px; font-weight: 600; }
.p-domains { font-size: 11.5px; color: var(--text-3); }
.chosen { display: flex; align-items: center; gap: 8px; color: var(--text-2); }
.row { display: flex; flex-direction: column; gap: 4px; }
.lbl { font-size: 12px; color: var(--text-2); font-weight: 500; }
.opt { font-weight: 400; color: var(--text-3); }
.field[readonly] { color: var(--text-2); }
.pw-note { margin: -4px 0 0; font-size: 12px; color: var(--text-3); }
.help { padding: 12px 16px; border-radius: var(--radius); background: var(--bg-chip); color: var(--chip-text); font-size: 12.5px; }
.help-head { display: flex; align-items: center; justify-content: space-between; font-weight: 600; }
.help ol { margin: 6px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
.link-err { margin-top: 6px; color: var(--error); }
button.link {
  border: 0; background: transparent; padding: 0; color: var(--accent); cursor: pointer; font-size: 12.5px;
}
button.link:hover:not(:disabled) { text-decoration: underline; }
button.link:disabled { opacity: 0.5; cursor: default; }
.op-err {
  padding: 8px 10px; border-radius: 6px; background: var(--bg-error); color: var(--error);
  word-break: break-word; white-space: pre-wrap;
}
.verifying { display: flex; align-items: center; gap: 8px; color: var(--text-2); }
.verifying .spinner { width: 14px; height: 14px; }
.verifying .sub { color: var(--text-3); font-size: 12px; }
footer { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
.spacer { flex: 1; }
</style>
