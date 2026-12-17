<script setup lang="ts" generic="T extends string | number">
import { computed } from "vue";
import Icon, { type IconName } from "./Icon.vue";

// 玻璃分段控件：一块凹下去的槽，选中的那格是一块浮起来的玻璃，换选项时它弹簧滑过去。
// role="radio"（外观三选一）或 role="tab"（添加方式），←/→ 在选项间移动并选中（同 macOS 分段控件），焦点只停在选中项上。
const props = defineProps<{
  modelValue: T;
  options: { value: T; label: string; icon?: IconName }[];
  role?: "radio" | "tab";
  ariaLabel: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [value: T] }>();

const kind = computed(() => props.role ?? "radio");
const index = computed(() => Math.max(0, props.options.findIndex((o) => o.value === props.modelValue)));

function pick(v: T) {
  if (!props.disabled && v !== props.modelValue) emit("update:modelValue", v);
}
function onKey(e: KeyboardEvent) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step || props.disabled) return;
  e.preventDefault();
  const n = props.options.length;
  const next = (index.value + step + n) % n;
  pick(props.options[next].value);
  const btns = (e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>("button");
  btns[next]?.focus();
}
</script>

<template>
  <div
    class="gseg" :class="{ disabled }" :role="kind === 'tab' ? 'tablist' : 'radiogroup'" :aria-label="ariaLabel"
    :style="{ '--n': options.length, '--i': index }" @keydown="onKey"
  >
    <span class="thumb" aria-hidden="true" />
    <button
      v-for="o in options" :key="String(o.value)" type="button" :role="kind"
      :aria-checked="kind === 'radio' ? o.value === modelValue : undefined"
      :aria-selected="kind === 'tab' ? o.value === modelValue : undefined"
      :tabindex="o.value === modelValue ? 0 : -1" :class="{ on: o.value === modelValue }" :disabled="disabled"
      @click="pick(o.value)"
    >
      <Icon v-if="o.icon" :name="o.icon" :size="14" />{{ o.label }}
    </button>
  </div>
</template>

<style scoped>
.gseg {
  position: relative; display: grid; grid-template-columns: repeat(var(--n), 1fr); padding: 2px; border-radius: 9px;
  background: color-mix(in oklab, var(--bg-input) 70%, transparent);
  box-shadow: inset 0 0 0 0.5px var(--border), inset 0 1px 3px rgb(0 0 0 / 0.08);
}
/* 浮起来的玻璃块：宽度 = 一格，位置 = 第 i 格 */
.thumb {
  position: absolute; top: 2px; bottom: 2px; left: 2px; width: calc((100% - 4px) / var(--n));
  border-radius: 7px; background: var(--bg-elevated);
  box-shadow: var(--glass-highlight), 0 0 0 0.5px rgb(0 0 0 / 0.08), 0 1px 3px rgb(0 0 0 / 0.12), 0 4px 10px -4px rgb(0 0 0 / 0.18);
  transform: translateX(calc(var(--i) * 100%));
  transition: transform var(--dur-spring) var(--ease-spring);
}
button {
  position: relative; z-index: 1; height: 26px; border: 0; border-radius: 7px; background: transparent; color: var(--text-2);
  cursor: pointer; font-size: 12.5px; font-weight: 500; white-space: nowrap; padding: 0 8px;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  transition: color var(--dur) ease;
}
button:hover:not(:disabled):not(.on) { color: var(--text); }
button.on { color: var(--text); font-weight: 600; }
button:disabled { cursor: default; }
.disabled { opacity: 0.6; }
@media (prefers-reduced-motion: reduce) {
  .thumb { transition: none; }
}
</style>
