<script setup lang="ts">
import { computed } from "vue";
import type { AuthState } from "../authFlow";
import CopyLine from "./CopyLine.vue";

// 浏览器授权的等待 / 超时界面（Agent Mail 扫码、Cloudflare 账号授权共用）。
const props = defineProps<{
  state: AuthState;
  /** 等待时的第一句，如「已在浏览器打开授权页，用微信扫码」 */
  hint: string;
  /** 链接的叫法，用在复制按钮的朗读文案里 */
  linkLabel?: string;
}>();
const emit = defineEmits<{ reopen: []; retry: [] }>();

const left = computed(() => `${Math.floor(props.state.left / 60)}:${String(props.state.left % 60).padStart(2, "0")}`);
</script>

<template>
  <div v-if="state.phase === 'starting'" class="wait" role="status"><div class="spinner" />{{ L("正在准备授权链接…", "Preparing the sign-in link…") }}</div>
  <div v-else-if="state.phase === 'waiting'" class="auth">
    <div class="wait" role="status">
      <div class="spinner" />
      <span class="hint">{{ hint }}</span>
      <span class="left" :aria-label="L('剩余时间', 'Time left')">{{ left }}</span>
    </div>
    <div v-report v-if="state.linkError" class="op-err selectable" role="alert">{{ L("浏览器没能打开：", "Couldn't open the browser: ") }}{{ state.linkError }}</div>
    <p class="fallback">
      {{ L("浏览器没有反应？", "Browser didn't respond? ") }}<button type="button" class="link" @click="emit('reopen')">{{ L("再打开一次", "Open it again") }}</button>{{ L("，或者把链接复制到浏览器里：", ", or copy the link into your browser:") }}
    </p>
    <CopyLine :text="state.url" :label="linkLabel ?? L('授权链接', 'sign-in link')" />
  </div>
  <div v-else-if="state.phase === 'timeout'" class="auth">
    <div v-report class="op-err" role="alert">{{ L("2 分钟内没有完成授权。", "Sign-in wasn't completed within 2 minutes.") }}</div>
    <p class="fallback">{{ L("可能是授权页没有打开，或者没来得及确认。", "The sign-in page may not have opened, or it wasn't confirmed in time.") }} <button type="button" class="link" @click="emit('retry')">{{ L("重新开始", "Start over") }}</button></p>
  </div>
</template>

<style scoped>
.auth { display: flex; flex-direction: column; gap: 8px; }
.wait { display: flex; align-items: center; gap: 8px; color: var(--text); }
.wait .spinner { width: 14px; height: 14px; flex: none; }
.hint { flex: 1; min-width: 0; font-weight: 500; }
.left { flex: none; color: var(--text-3); font-size: 12px; font-variant-numeric: tabular-nums; }
.fallback { margin: 0; font-size: 12px; color: var(--text-3); }
button.link { border: 0; background: transparent; padding: 0; color: var(--accent); cursor: pointer; font-size: 12px; }
button.link:hover { text-decoration: underline; }
.op-err { padding: 8px 10px; border-radius: 6px; background: var(--bg-error); color: var(--error); word-break: break-word; white-space: pre-wrap; }
</style>
