<script setup lang="ts">
import { hasAddr } from "../redact";
import { ref } from "vue";
import { isAgently, isLark, type Account, type AccountError } from "../types";
import ProviderLogo from "./ProviderLogo.vue";
import { L } from "../i18n";

const props = defineProps<{
  errors: AccountError[];
  accountOf: (key: string) => Account | undefined;
}>();
const emit = defineEmits<{ fixPassword: [email: string]; retry: [] }>();

const open = ref<Record<string, boolean>>({});

const PASSWORD_NAME: Record<string, string> = {
  gmail: "应用专用密码",
  "163": "客户端授权码",
  "126": "客户端授权码",
  qq: "授权码",
};

function isLogin(e: AccountError) {
  return e.reason === "login" || e.error.includes("登录失败"); // 匹配 CLI 返回的原文，不翻译
}
/** 和侧栏同一个地址：飞书 / Lark 有别名时显示别名，不显示内部主地址 */
function addr(e: AccountError) {
  const a = props.accountOf(e.account);
  return a?.display_email ?? a?.email ?? e.account;
}
function provider(e: AccountError) {
  return props.accountOf(e.account)?.provider ?? "";
}
/** Agent Mail 没有密码：登录过期就重新扫码 */
const agently = (e: AccountError) => isAgently(props.accountOf(e.account)) || isLark(props.accountOf(e.account));
const lark = (e: AccountError) => isLark(props.accountOf(e.account));
function passwordName(e: AccountError) {
  const zh = PASSWORD_NAME[provider(e)];
  return L(zh ?? "密码", zh ? "app password" : "password");
}
</script>

<template>
  <div class="account-errors" role="status">
    <div v-for="e in errors" :key="e.account" class="item">
      <ProviderLogo :provider="provider(e)" :size="20" />
      <div class="body">
        <template v-if="isLogin(e) && agently(e)">
          <div class="title"><span v-redact>{{ addr(e) }}</span> {{ L("登录过期了", "sign-in expired") }}</div>
          <div v-if="lark(e)" class="desc">{{ L("邮箱授权过期或还没授权，在浏览器里重新点一次同意就能继续收信。", "Mail authorization expired or is missing. Approve again in your browser to keep receiving mail.") }}</div>
          <div v-else class="desc">{{ L("Agent Mail 的登录已经过期，用微信重新扫码就能继续收信。", "Your Agent Mail sign-in has expired. Scan again with WeChat to keep receiving mail.") }}</div>
        </template>
        <template v-else-if="isLogin(e)">
          <div class="title"><span v-redact>{{ addr(e) }}</span> {{ L("登录不上", "can't sign in") }}</div>
          <div class="desc">{{ L(`保存的${passwordName(e)}已失效或被撤销，换一个新的就能收信。`, `The saved ${passwordName(e)} is invalid or was revoked. Enter a new one to keep receiving mail.`) }}</div>
        </template>
        <template v-else>
          <div class="title"><span v-redact>{{ addr(e) }}</span> {{ L("暂时读不到邮件", "can't be read right now") }}</div>
          <div v-report v-redact="hasAddr(e.error)" class="desc selectable">{{ e.error }}</div>
        </template>
        <button v-if="isLogin(e) && !agently(e)" class="link" @click="open[e.account] = !open[e.account]">
          {{ open[e.account] ? L("收起详情", "Hide details") : L("查看详情", "Show details") }}
        </button>
        <div v-if="isLogin(e) && open[e.account]" v-redact="hasAddr(e.error)" class="raw selectable">{{ e.error }}</div>
      </div>
      <div class="actions">
        <button v-if="isLogin(e)" class="btn primary small" @click="emit('fixPassword', e.account)">{{ lark(e) ? L("重新授权", "Authorize again") : agently(e) ? L("重新登录", "Sign in again") : L("更换密码", "Change password") }}</button>
        <button class="btn small" @click="emit('retry')">{{ L("重试", "Retry") }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.account-errors { border-bottom: 1px solid var(--hairline); background: var(--bg-warn); }
.item { display: flex; align-items: flex-start; gap: 12px; padding: 12px 16px; }
.item + .item { border-top: 1px solid var(--hairline); }
.body { flex: 1; min-width: 0; }
.title { font-size: 13px; font-weight: 600; color: var(--text); overflow-wrap: anywhere; }
.desc { margin-top: 2px; font-size: 12px; color: var(--text-2); line-height: 1.5; overflow-wrap: anywhere; }
.raw { margin-top: 6px; font-size: 11px; color: var(--text-3); font-family: var(--mono); overflow-wrap: anywhere; }
.link { margin-top: 4px; padding: 0; border: 0; background: none; color: var(--accent); font-size: 12px; cursor: pointer; }
.actions { display: flex; flex-direction: column; gap: 6px; flex-shrink: 0; }
.btn.small { height: 26px; padding: 0 10px; font-size: 12px; }
</style>
