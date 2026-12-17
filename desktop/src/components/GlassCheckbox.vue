<script setup lang="ts" generic="T">
import { computed } from "vue";

// 玻璃复选框：外观是自己画的（玻璃小方块 + 弹出来的勾），底下仍是原生 <input type="checkbox">，
// 键盘（空格）、VoiceOver、表单语义都不变。v-model 既可以绑 boolean，也可以和 value 一起绑数组（同原生多选）。
const props = defineProps<{ modelValue: boolean | T[]; value?: T; disabled?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [value: boolean | T[]] }>();

const checked = computed(() =>
  Array.isArray(props.modelValue) ? props.modelValue.includes(props.value as T) : !!props.modelValue,
);

function onChange(e: Event) {
  const on = (e.target as HTMLInputElement).checked;
  const mv = props.modelValue;
  if (Array.isArray(mv)) emit("update:modelValue", on ? [...mv, props.value as T] : mv.filter((x) => x !== props.value));
  else emit("update:modelValue", on);
}
</script>

<template>
  <label class="gcheck" :class="{ on: checked, disabled }">
    <input type="checkbox" :checked="checked" :disabled="disabled" @change="onChange" />
    <span class="box" aria-hidden="true">
      <svg viewBox="0 0 12 12"><path d="M2.6 6.4 4.9 8.6 9.4 3.4" /></svg>
    </span>
    <span class="text"><slot /></span>
  </label>
</template>

<style scoped>
.gcheck { position: relative; display: flex; align-items: center; gap: 8px; min-height: 24px; cursor: pointer; }
.gcheck.disabled { cursor: default; opacity: 0.5; }
/* 原生框留在原位（点得到、读屏读得到），只是看不见 */
input { position: absolute; left: 0; top: 50%; width: 16px; height: 16px; margin: -8px 0 0; opacity: 0; cursor: inherit; }
.box {
  position: relative; flex: none; width: 16px; height: 16px; border-radius: 5px; display: grid; place-items: center;
  background: var(--btn-fill);
  box-shadow: var(--btn-shadow), inset 0 1px 2px rgb(0 0 0 / 0.06);
  transition: background-color var(--dur) ease, box-shadow var(--dur) ease, scale var(--dur-spring) var(--ease-spring);
}
.gcheck:hover:not(.disabled) .box { box-shadow: var(--btn-shadow), inset 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent); }
.gcheck:active:not(.disabled) .box { scale: 0.9; }
.on .box {
  background: var(--btn-gloss), var(--accent-fill);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.3), 0 0 0 0.5px color-mix(in oklab, var(--accent-fill) 70%, black),
    0 2px 8px -2px color-mix(in srgb, var(--accent-fill) 65%, transparent);
}
svg { width: 12px; height: 12px; fill: none; stroke: var(--text-on-accent); stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
path { stroke-dasharray: 12; stroke-dashoffset: 12; transition: stroke-dashoffset 180ms var(--ease-out); }
.on path { stroke-dashoffset: 0; transition-delay: 40ms; }
input:focus-visible + .box { outline: 2px solid var(--accent); outline-offset: 2px; }
.text { min-width: 0; }
@media (prefers-reduced-motion: reduce) {
  .box { transition: background-color var(--dur) ease; }
  .gcheck:active .box { scale: none; }
  path { transition: none; }
}
</style>
