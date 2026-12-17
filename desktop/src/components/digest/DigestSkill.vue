<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { digest } from "../../api";
import type { DigestSkill } from "../../types";
import { L } from "../../i18n";

// 总结 skill：交给 Agent 的写作说明。改过就存成自定义版，Wicket 调 Agent 和 MCP 的 daily_digest prompt 都用它。
const emit = defineEmits<{ toast: [message: string]; changed: [] }>();

const skill = ref<DigestSkill | null>(null);
const text = ref("");
const loading = ref(false);
const error = ref("");
const busy = ref("");
const opError = ref("");
const confirmReset = ref(false);

const dirty = computed(() => !!skill.value && text.value !== skill.value.markdown);
const bytes = computed(() => new TextEncoder().encode(text.value).length);
const tooBig = computed(() => bytes.value > 32 * 1024);

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function load() {
  loading.value = true;
  error.value = "";
  try {
    skill.value = await digest.skill();
    text.value = skill.value.markdown;
  } catch (e) {
    error.value = errText(e);
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!dirty.value || tooBig.value || !text.value.trim()) return;
  busy.value = L("保存中…", "Saving…");
  opError.value = "";
  try {
    await digest.skillSet(text.value);
    skill.value = { source: "custom", markdown: text.value };
    emit("toast", L("已保存，下次总结就用这份说明", "Saved. The next digest will use these instructions"));
    emit("changed");
  } catch (e) {
    opError.value = errText(e);
  } finally {
    busy.value = "";
  }
}

async function reset() {
  if (!confirmReset.value) {
    confirmReset.value = true;
    return;
  }
  busy.value = L("恢复中…", "Restoring…");
  opError.value = "";
  try {
    await digest.skillReset();
    confirmReset.value = false;
    await load();
    emit("toast", L("已恢复默认说明", "Restored the default instructions"));
    emit("changed");
  } catch (e) {
    opError.value = errText(e);
  } finally {
    busy.value = "";
  }
}

onMounted(load);
defineExpose({ reload: load });
</script>

<template>
  <div class="skill">
    <div v-if="loading && !skill" class="state small"><div class="spinner" />{{ L("正在读取…", "Loading…") }}</div>
    <div v-report v-else-if="error && !skill" class="op-err">
      <span class="selectable">{{ error }}</span>
      <button class="btn" @click="load">{{ L("重试", "Retry") }}</button>
    </div>
    <template v-else-if="skill">
      <div class="meta">
        <span class="src" :class="skill.source">{{ skill.source === "custom" ? L("自定义", "Custom") : L("默认", "Default") }}</span>
        <span class="muted">{{ L("只在「本机 Agent」方式下用到；已授权的 Agent 也会照它来写", "Used only with the Local Agent summarizer. Agents with access follow it too") }}</span>
      </div>
      <textarea
        v-model="text" class="field md selectable" spellcheck="false" :aria-label="L('总结 skill 正文（Markdown）', 'Summary skill text (Markdown)')"
        :disabled="!!busy" @keydown.meta.s.prevent="save"
      />
      <div v-report v-if="opError" class="op-err"><span class="selectable">{{ opError }}</span></div>
      <footer>
        <span class="muted" :class="{ bad: tooBig }">
          <template v-if="tooBig">{{ L("超过 32 KB，删减一些再保存", "Over 32 KB. Trim it before saving") }}</template>
          <template v-else-if="dirty">{{ L("有改动没保存（⌘S 保存）", "Unsaved changes (⌘S to save)") }}</template>
          <template v-else>{{ L("Markdown 格式", "Markdown") }}</template>
        </span>
        <template v-if="confirmReset">
          <span class="warn-text">{{ L("自定义的内容会被删掉", "Your custom text will be deleted") }}</span>
          <button class="btn" :disabled="!!busy" @click="confirmReset = false">{{ L("取消", "Cancel") }}</button>
          <button class="btn danger" :disabled="!!busy" @click="reset">{{ busy || L("确认恢复", "Confirm restore") }}</button>
        </template>
        <template v-else>
          <button v-if="dirty" class="btn plain" :disabled="!!busy" @click="text = skill.markdown">{{ L("撤销改动", "Discard changes") }}</button>
          <button v-if="skill.source === 'custom'" class="btn" :disabled="!!busy" @click="reset">{{ L("恢复默认", "Restore default") }}</button>
          <button class="btn primary" :disabled="!dirty || tooBig || !text.trim() || !!busy" @click="save">{{ busy || L("保存", "Save") }}</button>
        </template>
      </footer>
    </template>
  </div>
</template>

<style scoped>
.skill { display: flex; flex-direction: column; gap: 10px; }
.state.small { padding: 16px; flex-direction: row; }
.meta { display: flex; align-items: center; gap: 8px; }
.src {
  padding: 0 8px; border-radius: 9px; font-size: 11px; line-height: 18px; font-weight: 600;
  background: var(--bg-input); color: var(--text-2);
}
.src.custom { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
.muted { color: var(--text-3); font-size: 12px; flex: 1; }
.muted.bad { color: var(--error); }
.md {
  min-height: 240px; height: 320px; resize: vertical; padding: 10px 12px;
  font: 12px/1.65 var(--mono); tab-size: 2;
}
footer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.warn-text { color: var(--warn); font-size: 12px; font-weight: 600; }
.op-err {
  display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px;
  background: var(--bg-error); color: var(--error); word-break: break-word; font-size: 12px;
}
.op-err span { flex: 1; }
</style>
