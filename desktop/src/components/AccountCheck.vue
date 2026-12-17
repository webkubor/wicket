<script setup lang="ts">
import { nextTick, onMounted, ref } from "vue";
import { account as accountApi } from "../api";
import { isAgently, isLark, type Account } from "../types";
import { providerLabel } from "../util";
import { L } from "../i18n";

// 账号行菜单里的两个操作：test = 重新验证（打开就开始登录一次），remove = 移除（要再确认一次）。
const props = defineProps<{ mode: "test" | "remove"; account: Account }>();
const emit = defineEmits<{ close: []; removed: [email: string]; changePassword: [] }>();

const busy = ref(false);
const error = ref("");
const ok = ref(false);
const dialog = ref<HTMLDialogElement>();
const cancelBtn = ref<HTMLButtonElement>();

async function test() {
  busy.value = true;
  error.value = "";
  ok.value = false;
  try {
    await accountApi.test(props.account.email);
    ok.value = true;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function remove() {
  busy.value = true;
  error.value = "";
  try {
    // Agent Mail：只是让 Wicket 不再显示它，agently-cli 的登录态不动
    if (isAgently(props.account)) await accountApi.agentlyLogout();
    else if (isLark(props.account)) await accountApi.larkLogout(props.account.lark_profile ?? "");
    else await accountApi.remove(props.account.email);
    emit("removed", props.account.email);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

function close() {
  if (!busy.value) emit("close");
}

onMounted(async () => {
  dialog.value?.showModal();
  if (props.mode === "test") test();
  else {
    await nextTick();
    cancelBtn.value?.focus(); // 默认焦点在「取消」，误按回车不会删
  }
});
</script>

<template>
  <dialog ref="dialog" class="sheet check" aria-labelledby="check-title" @cancel.prevent="close">
    <template v-if="mode === 'test'">
      <h2 id="check-title">{{ L("重新验证", "Verify") }} <span v-redact>{{ account.email }}</span></h2>
      <div class="body">
        <div v-if="busy" class="line" role="status"><div class="spinner" />{{ L("正在登录验证…", "Signing in to verify…") }}<span class="sub">{{ L("通常要 10–30 秒", "Usually takes 10–30 seconds") }}</span></div>
        <div v-else-if="ok" class="line good" role="status">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
          {{ L("登录正常，可以正常收发邮件", "Signed in. Mail is working normally.") }}
        </div>
        <template v-else-if="error">
          <div v-report class="op-err selectable" role="alert">{{ error }}</div>
          <p class="hint">{{ L(`如果 ${providerLabel(account.provider)} 的密码换过或被撤销了，点「更换密码」重新填一次。`, `If the ${providerLabel(account.provider)} password was changed or revoked, click Change password to enter a new one.`) }}</p>
        </template>
      </div>
      <footer>
        <button v-if="error" class="btn" :disabled="busy" @click="emit('changePassword')">{{ L("更换密码", "Change password") }}</button>
        <span class="spacer" />
        <button v-if="error" class="btn" :disabled="busy" @click="test">{{ L("重试", "Retry") }}</button>
        <button class="btn" :class="{ primary: !error }" :disabled="busy" @click="close">{{ L("完成", "Done") }}</button>
      </footer>
    </template>

    <template v-else>
      <h2 id="check-title">{{ L("移除", "Remove") }} <span v-redact>{{ account.email }}</span>{{ L("？", "?") }}</h2>
      <div class="body">
        <p v-if="isLark(account)" class="desc">
          {{ L(
            `只是不在 Wicket 里显示这个邮箱。${account.display}本身的登录和邮件都不受影响，之后点「添加邮箱 → 飞书 / Lark 邮箱」就能接回来。`,
            `This only hides the mailbox in Wicket. Your ${account.display} sign-in and mail aren't affected. To bring it back, choose Add mailbox → Feishu / Lark Mail.`,
          ) }}
        </p>
        <p v-else-if="isAgently(account)" class="desc">
          {{ L(
            "只是不在 Wicket 里显示这个邮箱。Agent Mail 本身的登录状态和邮件都不受影响，之后点「添加邮箱 → Agent Mail」就能加回来，不用再扫码。",
            "This only hides the mailbox in Wicket. Your Agent Mail sign-in and mail aren't affected. To bring it back, choose Add mailbox → Agent Mail; no need to scan again.",
          ) }}
        </p>
        <p v-else class="desc">{{ L("会从 App 里移除这个邮箱，并删除钥匙串里保存的密码。邮箱里的邮件不受影响。", "Removes this mailbox from the app and deletes its password from Keychain. Mail in the mailbox isn't affected.") }}</p>
        <div v-report v-if="error" class="op-err selectable" role="alert">{{ error }}</div>
      </div>
      <footer>
        <span class="spacer" />
        <button ref="cancelBtn" class="btn" :disabled="busy" @click="close">{{ L("取消", "Cancel") }}</button>
        <button class="btn danger" :disabled="busy" @click="remove">{{ busy ? L("移除中…", "Removing…") : error ? L("重试移除", "Retry") : L("移除", "Remove") }}</button>
      </footer>
    </template>
  </dialog>
</template>

<style scoped>
.check { width: min(440px, 92vw); }
h2 { margin: 0; padding: 20px 24px 4px; font-size: 15px; font-weight: 600; word-break: break-all; }
.body { padding: 8px 24px 4px; display: flex; flex-direction: column; gap: 8px; min-height: 36px; }
.line { display: flex; align-items: center; gap: 8px; color: var(--text-2); }
.line .spinner { width: 14px; height: 14px; }
.line .sub { color: var(--text-3); font-size: 12px; }
.line.good { color: var(--success); }
.desc, .hint { margin: 0; color: var(--text-2); line-height: 1.6; }
.hint { font-size: 12px; color: var(--text-3); }
.op-err {
  padding: 8px 10px; border-radius: 6px; background: var(--bg-error); color: var(--error);
  word-break: break-word; white-space: pre-wrap;
}
footer { display: flex; align-items: center; gap: 8px; padding: 16px 24px 20px; }
.spacer { flex: 1; }
</style>
