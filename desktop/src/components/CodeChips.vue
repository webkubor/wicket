<script setup lang="ts">
import { ref } from "vue";
import { copyText } from "../util";
import { redacted } from "../redact";
import { play } from "../soundSettings";

defineProps<{ codes: string[]; size?: "big" | "small" }>();
const copied = ref("");
let timer: number | undefined;

async function copy(code: string) {
  if (await copyText(code)) {
    copied.value = code;
    play("copy");
    clearTimeout(timer);
    timer = window.setTimeout(() => (copied.value = ""), 1500);
  }
}
</script>

<template>
  <div class="chips" :class="size ?? 'big'">
    <button
      v-for="c in codes"
      :key="c"
      class="chip"
      :title="redacted ? L('复制验证码', 'Copy verification code') : L(`复制 ${c}`, `Copy ${c}`)"
      :aria-label="L(`复制验证码 ${c}`, `Copy verification code ${c}`)"
      @click.stop="copy(c)"
    >
      <span v-redact class="code">{{ c }}</span>
      <span class="act" aria-live="polite">{{ copied === c ? L("已复制", "Copied") : L("复制", "Copy") }}</span>
    </button>
  </div>
</template>

<style scoped>
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chip {
  display: inline-flex; align-items: center; gap: 12px; border: 1px solid var(--border);
  background: var(--bg-chip); color: var(--chip-text); border-radius: 10px; cursor: pointer;
}
.chip:hover { border-color: var(--accent); }
.big .chip { padding: 8px 14px; }
.big .code { font: 600 26px/1.1 var(--mono); letter-spacing: 4px; }
.small .chip { padding: 3px 10px; border-radius: 7px; gap: 8px; }
.small .code { font: 600 16px/1.2 var(--mono); letter-spacing: 2px; }
.act { font-size: 12px; color: var(--accent); min-width: 3em; text-align: right; }
</style>
