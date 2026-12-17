<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { account, openExternal } from "../api";
import { useAuthFlow } from "../authFlow";
import { isAgently, type Account, type AgentlyStatus } from "../types";
import AuthWait from "./AuthWait.vue";
import CopyLine from "./CopyLine.vue";
import Icon from "./Icon.vue";
import ProviderLogo from "./ProviderLogo.vue";
import { L, isEn } from "../i18n";

// 添加 Agent Mail（QQ 邮箱给 Agent 用的专属邮箱）。Wicket 不存它的凭据，全部经腾讯官方命令行 agently-cli：
// 先查 agently-status → 没装给安装命令；装了没登录就微信扫码（agently-login 给链接，每 3 秒查一次状态，最多等 2 分钟）；
// 本机已经登录但之前从 Wicket 里移除过的，直接恢复显示（agently-status --show）。
// relogin：登录过期后从错误条 / 账号菜单进来，打开就直接开始扫码。
const props = defineProps<{ accounts: Account[]; relogin?: string }>();
const emit = defineEmits<{ close: []; done: [email: string, relogin: boolean] }>();

const status = ref<AgentlyStatus | null>(null);
const checking = ref(false);
const statusError = ref("");
const busy = ref(false);
const actionError = ref("");
const linkError = ref("");
const dialog = ref<HTMLDialogElement>();

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 这个 Agent Mail 账号已经在 Wicket 的账号列表里了 */
const shown = computed(() => !!status.value?.logged_in && props.accounts.some((a) => isAgently(a) && a.email === status.value!.email));

async function check() {
  checking.value = true;
  statusError.value = "";
  try {
    status.value = await account.agentlyStatus();
  } catch (e) {
    statusError.value = errText(e);
  } finally {
    checking.value = false;
  }
}

const flow = useAuthFlow(
  () => account.agentlyLogin(),
  async () => {
    const s = await account.agentlyStatus();
    if (s.logged_in) status.value = s;
    return s.logged_in;
  },
  () => emit("done", status.value?.email ?? "", !!props.relogin),
);
const waiting = computed(() => flow.state.phase !== "idle" && flow.state.phase !== "done");

/** 本机已经登录、只是 Wicket 里没显示：恢复显示就行，不用再扫码 */
async function restore() {
  busy.value = true;
  actionError.value = "";
  try {
    const s = await account.agentlyStatus(true);
    status.value = s;
    if (s.logged_in) emit("done", s.email, false);
  } catch (e) {
    actionError.value = errText(e);
  } finally {
    busy.value = false;
  }
}

async function openSite() {
  linkError.value = "";
  try {
    await openExternal("https://agent.qq.com");
  } catch (e) {
    linkError.value = errText(e);
  }
}

function close() {
  if (busy.value) return;
  flow.cancel();
  emit("close");
}

onMounted(async () => {
  dialog.value?.showModal();
  await check();
  if (props.relogin && status.value?.installed && !status.value.logged_in) flow.begin();
});
</script>

<template>
  <dialog ref="dialog" class="sheet agentmail" aria-labelledby="agentmail-title" @cancel.prevent="close">
    <header>
      <ProviderLogo provider="agentmail" :size="32" />
      <div class="titles">
        <h2 id="agentmail-title">{{ relogin ? L("重新登录 Agent Mail", "Sign in to Agent Mail again") : L("添加 Agent Mail", "Add Agent Mail") }}</h2>
        <p>{{ L("QQ 邮箱为 Agent 打造的专属邮箱", "QQ Mail's mailbox built for agents") }}</p>
      </div>
      <button class="icon" :aria-label="L('关闭', 'Close')" :data-tip="L('关闭（Esc）', 'Close (Esc)')" data-tip-end :disabled="busy" @click="close"><Icon name="close" :size="14" /></button>
    </header>

    <div v-if="!status && checking" class="state"><div class="spinner" />{{ L("正在检查 agently-cli…", "Checking agently-cli…") }}</div>
    <div v-else-if="!status" class="state">
      <div v-report class="err">{{ statusError }}</div>
      <button class="btn" @click="check">{{ L("重试", "Retry") }}</button>
    </div>

    <!-- 没装 agently-cli -->
    <div v-else-if="!status.installed" class="body">
      <p class="lead">
        <template v-if="isEn">Agent Mail sends and receives through Tencent's official <b>agently-cli</b> command-line tool, which isn't installed on this Mac yet. Run the line below in Terminal, then come back and click Check again.</template>
        <template v-else>Agent Mail 经腾讯官方命令行 <b>agently-cli</b> 收发邮件，这台 Mac 上还没有装。在终端里运行下面这行，装好后回来点「重新检测」。</template>
      </p>
      <CopyLine :text="status.install_hint" :label="L('安装命令', 'install command')" />
      <div v-report v-if="statusError" class="op-err selectable" role="alert">{{ statusError }}</div>
      <footer>
        <span class="note spacer">{{ L("需要先装好 Node.js", "Requires Node.js") }}</span>
        <button class="btn" @click="close">{{ L("取消", "Cancel") }}</button>
        <button class="btn primary" :disabled="checking" @click="check">{{ checking ? L("检测中…", "Checking…") : L("重新检测", "Check again") }}</button>
      </footer>
    </div>

    <!-- 扫码中 / 超时 -->
    <div v-else-if="waiting" class="body">
      <AuthWait :state="flow.state" :hint="L('已在浏览器打开授权页，用微信扫码', 'Sign-in page opened in your browser. Scan it with WeChat.')" @reopen="flow.open" @retry="flow.begin" />
      <footer>
        <span class="spacer" />
        <button class="btn" @click="close">{{ L("取消", "Cancel") }}</button>
        <button v-if="flow.state.phase === 'timeout'" class="btn primary" @click="flow.begin">{{ L("重试", "Retry") }}</button>
      </footer>
    </div>

    <!-- 本机已经登录 -->
    <div v-else-if="status.logged_in" class="body">
      <p v-if="shown" class="lead good">
        <Icon name="check" /><span><span v-redact>{{ status.email }}</span> {{ relogin ? L("登录正常。", "is signed in.") : L("登录正常，已经在 Wicket 里了。", "is signed in and already in Wicket.") }}</span>
      </p>
      <p v-else class="lead">
        {{ L("这台 Mac 上的 agently-cli 已经登录了", "agently-cli on this Mac is already signed in as") }} <b v-redact>{{ status.email }}</b>{{ L("，不用再扫码，直接加进来就行。", ". No need to scan again; just add it.") }}
      </p>
      <div v-report v-if="actionError" class="op-err selectable" role="alert">{{ actionError }}</div>
      <footer>
        <span class="spacer" />
        <template v-if="shown">
          <button class="btn primary" @click="relogin ? emit('done', status.email, true) : close()">{{ L("完成", "Done") }}</button>
        </template>
        <template v-else>
          <button class="btn" :disabled="busy" @click="close">{{ L("取消", "Cancel") }}</button>
          <button class="btn primary" :disabled="busy" @click="restore">{{ busy ? L("添加中…", "Adding…") : L("添加到 Wicket", "Add to Wicket") }}</button>
        </template>
      </footer>
    </div>

    <!-- 装了，还没登录 / 登录过期 -->
    <div v-else class="body">
      <p class="lead">
        <template v-if="relogin">{{ L("Agent Mail 的登录已经过期，用微信重新扫码就能继续收信。", "Your Agent Mail sign-in has expired. Scan again with WeChat to keep receiving mail.") }}</template>
        <template v-else>{{ L("用微信扫码登录你的 Agent Mail，它会和 Gmail、163 并排出现在账号里。", "Scan with WeChat to sign in to Agent Mail. It will appear in your accounts alongside Gmail and 163.") }}</template>
      </p>
      <p v-if="status.error && !relogin" class="note">agently-cli{{ L("：", ": ") }}{{ status.error }}</p>
      <div v-report v-if="flow.state.error" class="op-err selectable" role="alert">{{ flow.state.error }}</div>
      <p class="note">
        {{ L("还没有 Agent Mail？", "Don't have Agent Mail? ") }}<button type="button" class="link" @click="openSite">{{ L("去 agent.qq.com 开通 ↗", "Sign up at agent.qq.com ↗") }}</button>
        <span v-report v-if="linkError" class="link-err selectable">{{ linkError }}</span>
      </p>
      <footer>
        <span class="note spacer">{{ L("登录状态由 agently-cli 保管，Wicket 不保存密码", "agently-cli keeps the sign-in; Wicket doesn't store a password") }}</span>
        <button class="btn" @click="close">{{ L("取消", "Cancel") }}</button>
        <button class="btn primary" @click="flow.begin">{{ L("微信扫码登录", "Sign in with WeChat") }}</button>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.agentmail { width: min(480px, 92vw); }
header { display: flex; align-items: center; gap: 12px; padding: 16px 12px 4px 24px; }
.titles { flex: 1; min-width: 0; }
h2 { margin: 0; font-size: 15px; font-weight: 600; }
.titles p { margin: 2px 0 0; font-size: 12px; color: var(--text-3); }
.body { padding: 12px 24px 20px; display: flex; flex-direction: column; gap: 12px; }
.lead { margin: 0; color: var(--text-2); line-height: 1.6; }
.lead b { color: var(--text); font-weight: 600; }
.lead.good { display: flex; align-items: center; gap: 8px; color: var(--success); }
.note { margin: 0; font-size: 12px; color: var(--text-3); }
button.link { border: 0; background: transparent; padding: 0; color: var(--accent); cursor: pointer; font-size: 12px; }
button.link:hover { text-decoration: underline; }
.link-err { display: block; margin-top: 4px; color: var(--error); }
.op-err { padding: 8px 10px; border-radius: 6px; background: var(--bg-error); color: var(--error); word-break: break-word; white-space: pre-wrap; }
footer { display: flex; align-items: center; gap: 8px; padding-top: 4px; }
.spacer { flex: 1; min-width: 0; }
</style>
