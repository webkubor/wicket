<script setup lang="ts">
import { computed, ref } from "vue";
import { splitAddresses, suggest } from "../contacts";
import { hasAddr } from "../redact";
import { L } from "../i18n";

// 收件人输入框：照旧是一行文字（逗号分隔），正在输的那一段按通讯录联想，↑↓ 选、回车或 Tab 填进去。
const model = defineModel<string>({ required: true });
defineProps<{ placeholder?: string; label: string }>();

const input = ref<HTMLInputElement>();
const focused = ref(false);
const active = ref(0);
const dismissed = ref(false);

/** 最后一个逗号后面正在输的那段 */
const token = computed(() => {
  const m = model.value.match(/[^,;，；]*$/);
  return (m ? m[0] : "").trim();
});
const items = computed(() =>
  focused.value && !dismissed.value && token.value
    ? suggest(token.value, splitAddresses(model.value).slice(0, -1))
    : [],
);

function pick(i: number) {
  const it = items.value[i];
  if (!it) return;
  const head = model.value.replace(/[^,;，；]*$/, "");
  model.value = `${head}${head && !/\s$/.test(head) ? " " : ""}${it.email}, `;
  active.value = 0;
  input.value?.focus();
}

function onKey(e: KeyboardEvent) {
  if (!items.value.length) return;
  if (e.key === "ArrowDown") { e.preventDefault(); active.value = (active.value + 1) % items.value.length; }
  else if (e.key === "ArrowUp") { e.preventDefault(); active.value = (active.value - 1 + items.value.length) % items.value.length; }
  else if ((e.key === "Enter" || e.key === "Tab") && !e.isComposing) { e.preventDefault(); pick(active.value); }
  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); dismissed.value = true; }
}
function onInput() {
  dismissed.value = false;
  active.value = 0;
}
defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <div class="rin">
    <input
      ref="input" v-model="model" v-redact="hasAddr(model)" class="bare" type="text" :placeholder="placeholder" :aria-label="label"
      role="combobox" :aria-expanded="items.length > 0" aria-autocomplete="list" autocomplete="off" spellcheck="false"
      @keydown="onKey" @input="onInput" @focus="focused = true" @blur="focused = false"
    />
    <ul v-if="items.length" class="pop glass-pop" role="listbox" :aria-label="L('通讯录里的联系人', 'Contacts')">
      <li
        v-for="(it, i) in items" :key="it.contact.id + it.email" role="option" :aria-selected="i === active" :class="{ on: i === active }"
        @mousedown.prevent="pick(i)" @mouseenter="active = i"
      >
        <span class="n">{{ it.contact.name || it.email }}</span>
        <span v-redact="true" class="e">{{ it.email }}</span>
        <span v-if="it.contact.company" class="c">{{ it.contact.company }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.rin { position: relative; flex: 1; min-width: 0; display: flex; }
.bare { flex: 1; min-width: 0; border: 0; background: transparent; outline: none; padding: 6px 0; color: var(--text); }
.pop {
  position: absolute; left: -8px; top: calc(100% + 4px); z-index: 20; min-width: 280px; max-width: 420px; margin: 0; padding: 4px; list-style: none;
  border-radius: var(--radius); background: var(--bg-elevated); box-shadow: var(--shadow);
}
.pop li { display: flex; align-items: baseline; gap: 8px; padding: 6px 8px; border-radius: 6px; cursor: pointer; font-size: 13px; }
.pop li.on { background: var(--bg-selected); }
.n { font-weight: 600; white-space: nowrap; }
.e { color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.c { margin-left: auto; color: var(--text-3); font-size: 12px; white-space: nowrap; }
</style>
