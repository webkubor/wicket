<script setup lang="ts">
import { ref } from "vue";
import Icon from "../Icon.vue";

// 可编辑的词条列表：回车或逗号加一条，点 × 删一条，输入框空着时退格删最后一条。每次增删都整条 emit 出去。
const props = defineProps<{ modelValue: string[]; placeholder?: string; label: string; disabled?: boolean }>();
const emit = defineEmits<{ "update:modelValue": [value: string[]] }>();

const draft = ref("");

function commit() {
  const parts = draft.value.split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);
  draft.value = "";
  const next = [...props.modelValue];
  for (const p of parts) if (!next.some((x) => x.toLowerCase() === p.toLowerCase())) next.push(p);
  if (next.length !== props.modelValue.length) emit("update:modelValue", next);
}
function remove(i: number) {
  emit("update:modelValue", props.modelValue.filter((_, j) => j !== i));
}
function onKey(e: KeyboardEvent) {
  if (e.isComposing) return;
  if (e.key === "Enter" || e.key === "," || e.key === "，") {
    e.preventDefault();
    commit();
  } else if (e.key === "Backspace" && !draft.value && props.modelValue.length) {
    remove(props.modelValue.length - 1);
  }
}
</script>

<template>
  <div class="chips" :class="{ disabled }" @click="($el as HTMLElement).querySelector('input')?.focus()">
    <span v-for="(c, i) in modelValue" :key="c" class="chip">
      <span class="selectable">{{ c }}</span>
      <button type="button" class="x" :aria-label="L(`删除 ${c}`, `Remove ${c}`)" :disabled="disabled" @click.stop="remove(i)">
        <Icon name="close" :size="10" />
      </button>
    </span>
    <input
      v-model="draft" type="text" :aria-label="label" :placeholder="modelValue.length ? '' : placeholder"
      :disabled="disabled" spellcheck="false" autocomplete="off" @keydown="onKey" @blur="commit"
    />
  </div>
</template>

<style scoped>
.chips {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 32px; padding: 4px 6px;
  border-radius: var(--r-s); background: var(--bg-input); cursor: text;
  box-shadow: inset 0 0 0 1px var(--border), inset 0 1px 2px rgb(0 0 0 / 0.05);
  transition: box-shadow var(--dur) ease;
}
.chips:focus-within {
  box-shadow: inset 0 0 0 1px var(--accent), 0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent);
}
.chips.disabled { opacity: 0.6; }
.chip {
  display: inline-flex; align-items: center; gap: 2px; height: 22px; padding: 0 2px 0 8px; border-radius: 11px;
  background: var(--btn-fill); box-shadow: var(--btn-shadow); font-size: 12px; max-width: 100%;
}
.chip > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.x {
  width: 18px; height: 18px; border: 0; border-radius: 50%; padding: 0; display: grid; place-items: center;
  background: transparent; color: var(--text-3); cursor: pointer;
}
.x:hover:not(:disabled) { background: var(--bg-hover); color: var(--text); }
input { flex: 1; min-width: 120px; border: 0; outline: none; background: transparent; padding: 2px 4px; font-size: 13px; }
input::placeholder { color: var(--text-3); }
</style>
