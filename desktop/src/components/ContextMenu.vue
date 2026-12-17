<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { fallbackMenu, type MenuSpec } from "../native";

// 浏览器预览里的右键菜单（桌面端用 macOS 原生菜单，不走这里）。键盘 ↑↓ / Enter / Esc，点外面关闭。
const el = ref<HTMLElement>();
const pos = ref({ x: 0, y: 0 });

watch(fallbackMenu, async (m) => {
  if (!m) return;
  pos.value = { x: m.x, y: m.y };
  await nextTick();
  const r = el.value?.getBoundingClientRect();
  if (r) pos.value = { x: Math.min(m.x, innerWidth - r.width - 8), y: Math.min(m.y, innerHeight - r.height - 8) };
  el.value?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
});

const close = () => (fallbackMenu.value = null);
function pick(i: MenuSpec) {
  close();
  i.action?.();
}
function onKey(e: KeyboardEvent) {
  if (!fallbackMenu.value) return;
  const buttons = [...(el.value?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
  const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (e.key === "Escape") close();
  else if (e.key === "ArrowDown") buttons[(i + 1) % buttons.length]?.focus();
  else if (e.key === "ArrowUp") buttons[(i - 1 + buttons.length) % buttons.length]?.focus();
  else return;
  e.preventDefault();
  e.stopPropagation();
}
function onDoc(e: Event) {
  if (fallbackMenu.value && !el.value?.contains(e.target as Node)) close();
}
onMounted(() => {
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("mousedown", onDoc, true);
  window.addEventListener("blur", close);
});
onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKey, true);
  document.removeEventListener("mousedown", onDoc, true);
  window.removeEventListener("blur", close);
});
</script>

<template>
  <div
    v-if="fallbackMenu" ref="el" class="menu glass spring-in" role="menu"
    :style="{ left: `${pos.x}px`, top: `${pos.y}px` }"
    @contextmenu.prevent
  >
    <template v-for="(i, n) in fallbackMenu.items" :key="n">
      <div v-if="i.separator" class="sep" role="separator" />
      <button v-else role="menuitem" :class="{ danger: i.danger }" :disabled="i.disabled" @click="pick(i)">
        <span>{{ i.label }}</span><kbd v-if="i.accelerator">{{ i.accelerator }}</kbd>
      </button>
    </template>
  </div>
</template>

<style scoped>
.menu {
  position: fixed; z-index: 60; min-width: 168px; padding: 5px; border-radius: 11px;
  display: flex; flex-direction: column;
  transform-origin: top left;
}
.menu button {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  height: 24px; padding: 0 10px; border: 0; border-radius: 6px; background: transparent; white-space: nowrap;
  text-align: left; cursor: default; color: var(--text);
}
.menu button:hover:not(:disabled), .menu button:focus-visible {
  background: var(--btn-gloss), var(--accent-fill); color: var(--text-on-accent); outline: none;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.22), 0 2px 8px -3px color-mix(in srgb, var(--accent-fill) 70%, transparent);
}
.menu button.danger:hover:not(:disabled), .menu button.danger:focus-visible { background: var(--btn-gloss), #c4291c; color: #fff; }
.menu button:disabled { color: var(--text-3); }
.menu button kbd { background: none; color: inherit; opacity: 0.7; }
.menu .danger { color: var(--error); }
.sep { height: 1px; margin: 4px 8px; background: var(--hairline); }
</style>
