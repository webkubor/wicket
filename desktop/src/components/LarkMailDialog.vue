<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { account, openExternal } from "../api";
import { useAuthFlow } from "../authFlow";
import type { LarkProfile, LarkStatus } from "../types";
import AuthWait from "./AuthWait.vue";
import CopyLine from "./CopyLine.vue";
import Icon from "./Icon.vue";
import ProviderLogo from "./ProviderLogo.vue";
import { L, isEn } from "../i18n";

const props = defineProps<{ relogin?: string }>();
const emit = defineEmits<{ close: []; done: [email: string, relogin: boolean] }>();

const status = ref<LarkStatus | null>(null);
const checking = ref(false);
const statusError = ref("");
const busy = ref("");
const actionError = ref("");
const target = ref("");
const dialog = ref<HTMLDialogElement>();

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const profiles = computed(() => status.value?.profiles ?? []);
const people = computed(() => profiles.value.filter((p) => p.has_user || p.connected || /^wicket-(feishu|lark)-[a-f0-9]{32}$/.test(p.profile)));
const targetRow = computed(() => profiles.value.find((p) => p.profile === target.value));
const setupBrand = ref<LarkProfile["brand"]>("feishu");
const setupProfile = ref("");
const dismissed = computed(() => people.value.filter((p) => p.dismissed));
const reusable = computed(() => people.value.filter((p) => !p.dismissed && (p.connected || (p.mail_ready && !p.no_mailbox))));
const otherProfiles = computed(() => people.value.filter((p) => !p.dismissed && !reusable.value.includes(p)));
const showOther = ref(false);

async function check() {
  checking.value = true;
  statusError.value = "";
  try {
    status.value = await account.larkStatus();
  } catch (e) {
    statusError.value = errText(e);
  } finally {
    checking.value = false;
  }
}

async function connect(p: LarkProfile, relogin = false) {
  busy.value = p.profile;
  actionError.value = "";
  try {
    const r = await account.larkConnect(p.profile);
    emit("done", r.email, relogin);
  } catch (e) {
    actionError.value = errText(e);
    // 没开通邮箱这类情况，行内会给引导，不再只留一条红字
    await check();
    if (profiles.value.find((x) => x.profile === p.profile)?.no_mailbox) {
      actionError.value = "";
      showOther.value = true;
    }
  } finally {
    busy.value = "";
  }
}

async function setVisibility(p: LarkProfile, show: boolean) {
  busy.value = p.profile;
  actionError.value = "";
  try {
    const result = await account.larkVisibility(p.profile, show);
    p.dismissed = result.dismissed;
    if (show) showOther.value = true;
  } catch (e) {
    actionError.value = errText(e);
  } finally {
    busy.value = "";
  }
}

const linkError = ref("");
async function openLink(url: string) {
  linkError.value = "";
  try {
    await openExternal(url);
  } catch (e) {
    linkError.value = errText(e);
  }
}

const flow = useAuthFlow(
  () => account.larkLogin(target.value),
  async () => {
    const s = await account.larkStatus();
    status.value = s;
    const row = s.profiles.find((p) => p.profile === target.value);
    // 用户同意了，但公司应用的邮件权限还要管理员审核：别干等到超时，回到列表给引导
    if (row && !row.mail_ready && row.pending_review) {
      showOther.value = true;
      flow.cancel();
    }
    return !!row?.mail_ready;
  },
  async () => {
    const row = targetRow.value;
    if (row) await connect(row, !!props.relogin);
  },
);
const waiting = computed(() => flow.state.phase !== "idle" && flow.state.phase !== "done");

function authorize(p: LarkProfile) {
  target.value = p.profile;
  actionError.value = "";
  flow.begin();
}

const setup = useAuthFlow(
  async () => {
    const result = await account.larkSetup(setupBrand.value);
    setupProfile.value = result.profile;
    return result;
  },
  async () => {
    status.value = await account.larkStatus();
    return profiles.value.some((p) => p.profile === setupProfile.value && p.brand === setupBrand.value);
  },
  async () => {
    const profile = profiles.value.find((p) => p.profile === setupProfile.value);
    if (profile) {
      if (profile.mail_ready) await connect(profile);
      else authorize(profile);
    }
  },
);
const settingUp = computed(() => setup.state.phase !== "idle" && setup.state.phase !== "done");

function addMailbox(brand: LarkProfile["brand"]) {
  setupBrand.value = brand;
  actionError.value = "";
  setup.begin();
}

function close() {
  if (busy.value) return;
  setup.cancel();
  flow.cancel();
  emit("close");
}

onMounted(async () => {
  dialog.value?.showModal();
  await check();
  const row = props.relogin ? profiles.value.find((p) => p.profile === props.relogin) : undefined;
  if (row) authorize(row);
});
</script>

<template>
  <dialog ref="dialog" class="sheet larkmail" aria-labelledby="larkmail-title" @cancel.prevent="close">
    <header>
      <ProviderLogo provider="feishu" :size="32" />
      <div class="titles">
        <h2 id="larkmail-title">{{ relogin ? L("重新授权飞书 / Lark 邮箱", "Authorize Feishu / Lark Mail again") : L("接入飞书 / Lark 邮箱", "Add Feishu / Lark Mail") }}</h2>
        <p>{{ L("选择服务商新增邮箱，或接入已授权的邮箱", "Choose a provider to add a mailbox, or reuse an authorized one") }}</p>
      </div>
      <button class="icon" :aria-label="L('关闭', 'Close')" :data-tip="L('关闭（Esc）', 'Close (Esc)')" data-tip-end :disabled="!!busy" @click="close"><Icon name="close" :size="14" /></button>
    </header>

    <div v-if="!status && checking" class="state"><div class="spinner" />{{ L("正在检查 lark-cli…", "Checking lark-cli…") }}</div>
    <div v-else-if="!status" class="state">
      <div v-report class="err">{{ statusError }}</div>
      <button class="btn" @click="check">{{ L("重试", "Retry") }}</button>
    </div>

    <!-- 没装 lark-cli -->
    <div v-else-if="!status.installed" class="body">
      <p class="lead">
        <template v-if="isEn">Feishu / Lark Mail works through the official <b>lark-cli</b>, which isn't installed on this Mac yet. Run the line below in Terminal, then click Check again.</template>
        <template v-else>飞书 / Lark 邮箱经官方命令行 <b>lark-cli</b> 收发，这台 Mac 上还没有装。在终端里运行下面这行，装好后回来点「重新检测」。</template>
      </p>
      <CopyLine :text="status.install_hint" :label="L('安装命令', 'install command')" />
      <footer>
        <span class="note spacer">{{ L("需要先装好 Node.js", "Requires Node.js") }}</span>
        <button class="btn" @click="close">{{ L("取消", "Cancel") }}</button>
        <button class="btn primary" :disabled="checking" @click="check">{{ checking ? L("检测中…", "Checking…") : L("重新检测", "Check again") }}</button>
      </footer>
    </div>

    <div v-else-if="settingUp" class="body">
      <AuthWait
        :state="setup.state"
        :hint="L('在官方页面选择你要接入的账号，完成新连接的设置。', 'On the official page, choose the account you want and finish setting up the new connection.')"
        @reopen="setup.open"
        @retry="setup.begin"
      />
      <footer>
        <button class="btn" :disabled="setup.state.phase === 'starting'" @click="setup.cancel">{{ L("返回", "Back") }}</button>
      </footer>
    </div>

    <!-- 浏览器里授权中 / 超时 -->
    <div v-else-if="waiting" class="body">
      <AuthWait
        :state="flow.state"
        :hint="targetRow?.brand === 'lark'
          ? L('已在浏览器打开 Lark 授权页，登录后点同意', 'The Lark authorization page is open in your browser. Sign in and approve.')
          : L('已在浏览器打开飞书授权页，登录后点同意', 'The Feishu authorization page is open in your browser. Sign in and approve.')"
        @reopen="flow.open"
        @retry="flow.begin"
      />
      <footer>
        <span class="note spacer">{{ L("只申请读信、标已读和发信的权限", "Only asks for read, mark-as-read and send") }}</span>
        <button class="btn" @click="close">{{ L("取消", "Cancel") }}</button>
        <button v-if="flow.state.phase === 'timeout'" class="btn primary" @click="flow.begin">{{ L("重试", "Retry") }}</button>
      </footer>
    </div>

    <div v-else class="body">
      <section v-if="!relogin" class="group">
        <h3>{{ L("新增邮箱", "New mailbox") }}</h3>
        <div class="provider-actions">
          <button type="button" class="btn" :disabled="!!busy" @click="addMailbox('feishu')">
            <ProviderLogo provider="feishu" :size="20" />{{ L("新增飞书邮箱", "Add Feishu Mail") }}
          </button>
          <button type="button" class="btn" :disabled="!!busy" @click="addMailbox('lark')">
            <ProviderLogo provider="lark" :size="20" />{{ L("新增 Lark 邮箱", "Add Lark Mail") }}
          </button>
        </div>
      </section>
      <section v-if="relogin || reusable.length" class="group">
        <h3>{{ L("已授权邮箱", "Authorized mailboxes") }}</h3>
        <div v-for="p in relogin ? profiles.filter((p) => p.profile === relogin) : reusable" :key="p.profile" class="row">
          <ProviderLogo :provider="p.brand" :size="24" />
          <div class="who">
            <div class="name"><span v-redact>{{ p.display_email || p.email || p.user || p.label }}</span></div>
            <div v-if="p.send_as_aliases?.length" class="meta" v-redact>
              {{ L("主地址", "Primary") }} {{ p.email }} · {{ L("别名", "Aliases") }} {{ p.send_as_aliases.join(", ") }}
            </div>
            <div class="meta">{{ p.label }} · {{
              !p.mail_ready ? (p.signed_in ? L("还没授权邮件", "Mail not authorized yet") : L("登录已过期", "Sign-in expired"))
              : p.connected ? L("已接入", "Added") : L("已授权邮件", "Mail authorized") }}</div>
          </div>
          <button v-if="relogin" class="btn small" :disabled="!!busy" @click="authorize(p)">{{ L("重新授权", "Authorize again") }}</button>
          <span v-else-if="p.connected" class="done" :aria-label="L('已接入', 'Added')"><Icon name="check" :size="14" /></span>
          <button v-else class="btn small" :disabled="!!busy" @click="connect(p)">{{ L("接入", "Add") }}</button>
        </div>
      </section>
      <details v-if="!relogin && otherProfiles.length" class="group" :open="showOther"
        @toggle.self="showOther = ($event.target as HTMLDetailsElement).open">
        <summary>{{ L("其他已配置账号", "Other configured accounts") }}（{{ otherProfiles.length }}）</summary>
        <div v-for="p in otherProfiles" :key="p.profile" class="row">
          <ProviderLogo :provider="p.brand" :size="24" />
          <div class="who">
            <div class="name"><span v-redact>{{ p.connected ? p.display_email || p.email : p.user || p.profile }}</span></div>
            <div v-if="p.send_as_aliases?.length" class="meta" v-redact>
              {{ L("主地址", "Primary") }} {{ p.email }} · {{ L("别名", "Aliases") }} {{ p.send_as_aliases.join(", ") }}
            </div>
            <div class="meta">
              {{ p.label }}
              <template v-if="p.connected"> · {{ L("已接入", "added") }}</template>
              <template v-else-if="p.no_mailbox"> · {{ L("还没有邮箱地址", "no mailbox yet") }}</template>
              <template v-else-if="p.pending_review"> · {{ L("邮件权限等管理员审核", "mail permission awaiting admin review") }}</template>
              <template v-else-if="p.mail_ready"> · {{ L("已授权邮件", "mail authorized") }}</template>
              <template v-else-if="p.signed_in"> · {{ L("还没授权邮件", "mail not authorized yet") }}</template>
              <template v-else> · {{ p.has_user ? L("登录已过期", "Sign-in expired") : L("待登录授权", "Sign-in required") }}</template>
            </div>
          </div>
          <span v-if="p.connected" class="done"><Icon name="check" :size="14" /></span>
          <button v-else-if="p.mail_ready" class="btn small" :class="{ primary: !p.no_mailbox }" :disabled="!!busy" @click="connect(p)">
            {{ busy === p.profile ? L("检测中…", "Checking…") : p.no_mailbox ? L("重新检测", "Check again") : L("接入", "Add") }}
          </button>
          <button v-else class="btn small" :disabled="!!busy" @click="authorize(p)">{{ L("授权邮箱", "Authorize mail") }}</button>
          <button class="btn small" :disabled="!!busy" @click="setVisibility(p, false)">{{ L("隐藏", "Hide") }}</button>
          <details v-if="p.no_mailbox && !p.connected" class="guide">
            <summary>{{ L("想用这个账号？查看开通方法", "Want to use this account? See how to enable mail") }}</summary>
            <p class="g-note">{{ L("管理员分配邮箱地址后，回来点「重新检测」。", "Once your administrator assigns a mailbox, click Check again.") }}</p>
            <div class="g-links">
              <button type="button" class="link" @click="openLink(p.links.admin)">{{ L("打开管理后台 ↗", "Open admin console ↗") }}</button>
              <button type="button" class="link" @click="openLink(p.links.mail)">{{ L("了解邮箱 ↗", "About mail ↗") }}</button>
            </div>
          </details>
          <!-- 公司应用的邮件权限在等管理员审核 -->
          <div v-else-if="p.pending_review && !p.mail_ready" class="guide">
            <p class="g-title">{{ L("邮件权限还在等公司管理员审核", "The mail permission is waiting for your admin's review") }}</p>
            <ol>
              <li>{{ L("你已经点了同意，但这个公司应用第一次申请读信权限，要管理员在开放平台审核通过。", "You approved it, but this company app is requesting mail access for the first time, so an admin must approve it on the developer platform.") }}</li>
              <li>{{ L(`审核通过后${p.brand === "lark" ? " Lark" : "飞书"}的「开发者小助手」会通知你，再回来点「授权邮箱」。`, `Once approved, ${p.brand === "lark" ? "Lark" : "Feishu"}'s Developer Assistant will notify you. Then click Authorize mail again.`) }}</li>
            </ol>
            <div v-if="p.review_url" class="g-links">
              <button type="button" class="link" @click="openLink(p.review_url)">{{ L("查看审核进度 ↗", "View review status ↗") }}</button>
            </div>
          </div>
        </div>
      </details>
      <details v-if="!relogin && dismissed.length" class="group">
        <summary>{{ L("已隐藏账号", "Hidden accounts") }}（{{ dismissed.length }}）</summary>
        <div v-for="p in dismissed" :key="p.profile" class="row">
          <ProviderLogo :provider="p.brand" :size="24" />
          <div class="who">
            <div class="name"><span v-redact>{{ p.user || p.profile }}</span></div>
            <div class="meta">{{ p.label }}</div>
          </div>
          <button class="btn small" :disabled="!!busy" @click="setVisibility(p, true)">{{ L("恢复显示", "Show again") }}</button>
        </div>
      </details>
      <div v-report v-if="actionError || flow.state.error || setup.state.error" class="op-err selectable" role="alert">{{ actionError || flow.state.error || setup.state.error }}</div>
      <div v-report v-if="linkError" class="op-err selectable" role="alert">{{ linkError }}</div>
      <footer>
        <span class="note spacer">{{ L("登录状态由 lark-cli 保管，Wicket 不保存密码", "lark-cli keeps the sign-in; Wicket doesn't store a password") }}</span>
        <button class="btn" :disabled="!!busy" @click="close">{{ L("完成", "Done") }}</button>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.larkmail { width: min(520px, 92vw); }
header { display: flex; align-items: center; gap: 12px; padding: 16px 12px 4px 24px; }
.titles { flex: 1; min-width: 0; }
h2 { margin: 0; font-size: 15px; font-weight: 600; }
.titles p { margin: 2px 0 0; font-size: 12px; color: var(--text-3); }
.body { padding: 12px 24px 20px; display: flex; flex-direction: column; gap: 12px; }
.lead { margin: 0; color: var(--text-2); line-height: 1.6; }
.lead b { color: var(--text); font-weight: 600; }
.note { margin: 0; font-size: 12px; color: var(--text-3); }
.group summary { cursor: pointer; color: var(--text-2); margin-bottom: 6px; }
.provider-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.provider-actions .btn { display: inline-flex; align-items: center; gap: 8px; }
.group h3 { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: var(--text-3); }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 8px; background: var(--bg-2, rgba(127,127,127,.06)); }
.row + .row { margin-top: 6px; }
.who { flex: 1; min-width: 0; }
.name { font-size: 13px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta { font-size: 11px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.done { color: var(--success); display: inline-flex; }
.guide { flex-basis: 100%; margin: 2px 0 2px 34px; padding: 10px 12px; border-radius: 8px; background: var(--bg-warn); font-size: 12px; color: var(--text-2); line-height: 1.6; }
.guide .g-title { margin: 0 0 4px; font-weight: 600; color: var(--text); }
.guide ol { margin: 0; padding-left: 18px; }
.guide .g-note { margin: 6px 0 0; color: var(--text-3); }
.g-links { display: flex; gap: 14px; margin-top: 6px; }
button.link { border: 0; background: transparent; padding: 0; color: var(--accent); cursor: pointer; font-size: 12px; }
button.link:hover { text-decoration: underline; }
.op-err { padding: 8px 10px; border-radius: 6px; background: var(--bg-error); color: var(--error); word-break: break-word; white-space: pre-wrap; }
footer { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
.spacer { flex: 1; min-width: 0; }
</style>
