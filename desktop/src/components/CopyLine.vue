<script setup lang="ts">
import { ref } from "vue";
import { copyText } from "../util";
import Icon from "./Icon.vue";

// 一行可复制的文字：安装命令、授权链接。文字原样显示、原样复制。
const props = defineProps<{ text: string; label: string }>();
const copied = ref(false);
let timer: number | undefined;
async function copy() {
  if (!(await copyText(props.text))) return;
  copied.value = true;
  clearTimeout(timer);
  timer = window.setTimeout(() => (copied.value = false), 1800);
}
</script>

<template>
  <div class="copyline">
    <code class="selectable">{{ text }}</code>
    <button type="button" class="btn" :aria-label="L(`复制${label}`, `Copy ${label}`)" @click="copy">
      <Icon :name="copied ? 'check' : 'copy'" :size="14" />{{ copied ? L("已复制", "Copied") : L("复制", "Copy") }}
    </button>
  </div>
</template>

<style scoped>
.copyline {
  display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 10px; border-radius: var(--radius);
  background: var(--bg-input); box-shadow: inset 0 0 0 1px var(--border);
}
code { flex: 1; min-width: 0; font: 12px/1.5 var(--mono); color: var(--text); word-break: break-all; max-height: 4.5em; overflow-y: auto; }
.btn { flex: none; height: 24px; padding: 0 8px; font-size: 12px; }
</style>
