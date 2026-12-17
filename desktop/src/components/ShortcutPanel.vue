<script setup lang="ts">
import { onMounted, ref } from "vue";
import { shortcutGroups } from "../shortcuts";
import Icon from "./Icon.vue";

const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();

function close() {
  dialog.value?.close();
  emit("close");
}
function onBackdrop(e: MouseEvent) {
  if (e.target === dialog.value) close();
}
onMounted(() => {
  dialog.value?.showModal();
  dialog.value?.focus(); // 焦点放在面板本身，别让关闭按钮一打开就亮焦点框
});
</script>

<template>
  <dialog ref="dialog" class="sheet keys" tabindex="-1" aria-labelledby="keys-title" @cancel.prevent="close" @click="onBackdrop">
    <header>
      <h2 id="keys-title">{{ L('键盘快捷键', 'Keyboard shortcuts') }}</h2>
      <button class="icon" :aria-label="L('关闭', 'Close')" :data-tip="L('关闭（Esc）', 'Close (Esc)')" data-tip-end @click="close"><Icon name="close" :size="14" /></button>
    </header>
    <div class="grid">
      <section v-for="g in shortcutGroups()" :key="g.title">
        <h3>{{ g.title }}</h3>
        <dl>
          <template v-for="it in g.items" :key="it.label">
            <dt>{{ it.label }}</dt>
            <dd><kbd v-for="k in it.keys" :key="k">{{ k }}</kbd></dd>
          </template>
        </dl>
      </section>
    </div>
    <p class="foot">{{ L('在输入框里打字时，单键快捷键不会生效。', 'Single-key shortcuts are off while typing in a text field.') }}</p>
  </dialog>
</template>

<style scoped>
.keys { width: min(600px, 92vw); }
.keys:focus { outline: none; }
header { display: flex; align-items: center; padding: 16px 12px 8px 24px; }
h2 { flex: 1; margin: 0; font-size: 15px; font-weight: 600; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 32px; padding: 8px 24px 8px; }
h3 { margin: 0 0 8px; font-size: 11px; font-weight: 600; color: var(--text-3); }
dl { margin: 0; display: grid; grid-template-columns: 1fr auto; row-gap: 8px; column-gap: 16px; align-items: center; }
dt { color: var(--text); }
dd { margin: 0; display: flex; gap: 4px; justify-content: flex-end; }
kbd { min-width: 22px; height: 22px; font-size: 12px; }
.foot { margin: 8px 24px 20px; color: var(--text-3); font-size: 12px; }
</style>
