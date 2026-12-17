<script setup lang="ts">
import { logoFor } from "../senderLogos";
import type { Account, AccountError, CodeMail } from "../types";
import { msgKey, parseSender, relativeTime } from "../util";
import Avatar from "./Avatar.vue";
import AccountErrors from "./AccountErrors.vue";
import CodeChips from "./CodeChips.vue";
import { hasAddr } from "../redact";

defineProps<{
  items: CodeMail[];
  accountErrors: AccountError[];
  loading: boolean;
  error: string;
  openKey: string;
  cursorKey: string;
  accountOf: (key: string) => Account | undefined;
  accountDot: (key: string) => string | undefined;
}>();
const emit = defineEmits<{ open: [CodeMail]; refresh: []; fixPassword: [email: string] }>();
</script>

<template>
  <section class="list-pane" :aria-label="L('验证码', 'Verification codes')">
    <AccountErrors
      v-if="accountErrors.length && !error"
      :errors="accountErrors"
      :account-of="accountOf"
      @fix-password="(email) => emit('fixPassword', email)"
      @retry="emit('refresh')"
    />
    <div class="items">
      <div v-if="loading && !items.length" class="state"><div class="spinner" />{{ L("正在查找验证码…", "Looking for verification codes…") }}</div>
      <div v-else-if="error" class="state">
        <div v-report class="err">{{ error }}</div>
        <button class="btn" @click="emit('refresh')">{{ L("重试", "Retry") }}</button>
      </div>
      <div v-else-if="!items.length" class="state">{{ accountErrors.length ? L("有邮箱暂时读不到，处理后重试", "Some mailboxes can't be read right now. Fix them and try again.") : L("最近没有验证码邮件", "No recent verification code emails") }}</div>
      <template v-else>
        <div
          v-for="m in items"
          :key="msgKey(m)"
          :data-key="msgKey(m)"
          class="card"
          :class="{ open: msgKey(m) === openKey, cursor: msgKey(m) === cursorKey }"
          @click="emit('open', m)"
        >
          <div class="line1">
            <Avatar
              :name="parseSender(m.sender).name" :size="36" :logo="logoFor(m.sender)"
              :provider="accountOf(m.account)?.provider" :account-dot="accountDot(m.account)" :account-label="m.account"
            />
            <div class="who">
              <span v-redact="hasAddr(parseSender(m.sender).name)" class="sender">{{ parseSender(m.sender).name }}</span>
              <span class="subject">{{ m.subject }}</span>
            </div>
            <time :datetime="m.date">{{ relativeTime(m.date) }}</time>
          </div>
          <CodeChips :codes="m.codes" size="small" />
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.list-pane {
  grid-row: 2; grid-column: 2; min-width: 0; min-height: 0; display: flex; flex-direction: column;
  background: var(--bg-list); border-right: 1px solid var(--hairline);
}
.warn { padding: 8px 16px; background: var(--bg-warn); color: var(--warn); font-size: 12px; border-bottom: 1px solid var(--hairline); word-break: break-word; }
.items { flex: 1; overflow-y: auto; min-height: 0; padding: 8px 12px 16px; display: flex; flex-direction: column; gap: 8px; }
.card {
  padding: 12px; border-radius: var(--r-l); background: var(--bg-card); --dot-ring: var(--bg-card);
  display: flex; flex-direction: column; gap: 12px; align-items: flex-start; box-shadow: inset 0 0 0 1px transparent;
}
.card:hover { box-shadow: inset 0 0 0 1px var(--border-strong); }
.card.cursor { box-shadow: inset 0 0 0 1px var(--border-strong); }
.card.open { box-shadow: inset 0 0 0 2px var(--accent); }
.line1 { display: flex; width: 100%; gap: 12px; align-items: flex-start; }
.who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.sender { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
time { font-size: 11.5px; color: var(--text-3); flex: none; }
.subject { color: var(--text-2); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
