<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { L } from "../i18n";
import { entryItems, entryTitle, type AvailableUpdate, type ChangelogEntry } from "../updates";
import Icon from "./Icon.vue";

// 三种用法：有新版本（可更新）、刚升级完（这次更新了什么）、手动打开的完整更新日志。
const props = defineProps<{
  mode: "available" | "whatsnew" | "history";
  current: string;
  update?: AvailableUpdate | null;
  entries?: ChangelogEntry[];
}>();
const emit = defineEmits<{ close: []; later: []; skip: [version: string] }>();

const dialog = ref<HTMLDialogElement>();
const installing = ref(false);
const progress = ref<{ done: number; total: number | null } | null>(null);
const error = ref("");

/** Release 说明是 Markdown 列表，拆成一行一条。 */
const updateItems = computed(() =>
  (props.update?.notes ?? "")
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+\.)\s*/, "").trim())
    .filter((l) => l && !l.startsWith("#")),
);
const percent = computed(() => {
  const p = progress.value;
  return p && p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : null;
});
const title = computed(() =>
  props.mode === "available" ? L(`新版本 ${props.update?.version} 可以更新了`, `Version ${props.update?.version} is available`)
  : props.mode === "whatsnew" ? L(`已更新到 ${props.current}`, `Updated to ${props.current}`)
  : L("更新日志", "Release notes"),
);

function mb(n: number) {
  return (n / 1024 / 1024).toFixed(1);
}

async function install() {
  if (!props.update || installing.value) return;
  installing.value = true;
  error.value = "";
  progress.value = { done: 0, total: null };
  try {
    await props.update.install((done, total) => (progress.value = { done, total }));
  } catch (e) {
    error.value = (e as Error).message || String(e);
    installing.value = false;
  }
}

function close() {
  if (installing.value) return;
  if (props.mode === "available") emit("later");
  else emit("close");
}

onMounted(() => dialog.value?.showModal());
</script>

<template>
  <dialog ref="dialog" class="sheet update-dialog" aria-labelledby="upd-title" @cancel.prevent="close">
    <header>
      <span class="badge" aria-hidden="true"><Icon :name="mode === 'available' ? 'down' : 'check'" :size="18" /></span>
      <div class="head-text">
        <h2 id="upd-title">{{ title }}</h2>
        <p class="sub">
          <template v-if="mode === 'available'">{{ L(`你现在用的是 ${current}，更新只要几秒，装好后自动重新打开。`, `You're on ${current}. Updating takes a few seconds, then Wicket reopens.`) }}</template>
          <template v-else-if="mode === 'whatsnew'">{{ L("这次带来了这些变化", "Here's what's new") }}</template>
          <template v-else>{{ L(`当前版本 ${current}`, `Current version ${current}`) }}</template>
        </p>
      </div>
      <button class="icon" :aria-label="L('关闭', 'Close')" :data-tip="L('关闭（Esc）', 'Close (Esc)')" data-tip-end :disabled="installing" @click="close">
        <Icon name="close" :size="14" />
      </button>
    </header>

    <div class="body">
      <ul v-if="mode === 'available'" class="items">
        <li v-for="(t, i) in updateItems" :key="i">{{ t }}</li>
        <li v-if="!updateItems.length" class="muted">{{ L("这个版本没有写更新说明", "No release notes for this version") }}</li>
      </ul>
      <section v-for="e in entries ?? []" v-else :key="e.version" class="entry">
        <div class="entry-head">
          <span class="ver">{{ e.version }}</span>
          <span v-if="entryTitle(e)" class="entry-title">{{ entryTitle(e) }}</span>
          <span class="date">{{ e.date }}</span>
        </div>
        <ul class="items">
          <li v-for="(t, i) in entryItems(e)" :key="i">{{ t }}</li>
        </ul>
      </section>

      <div v-if="progress" class="progress" role="status">
        <div class="bar" :class="{ indeterminate: percent === null }">
          <i :style="percent !== null ? { width: percent + '%' } : undefined" />
        </div>
        <span>
          {{ percent === null ? L("正在下载…", "Downloading…")
            : percent < 100 ? L(`正在下载 ${percent}%（${mb(progress.done)} / ${mb(progress.total!)} MB）`, `Downloading ${percent}% (${mb(progress.done)} / ${mb(progress.total!)} MB)`)
            : L("下载完成，正在安装并重新打开…", "Downloaded. Installing and reopening…") }}
        </span>
      </div>
      <div v-report v-if="error" class="err selectable">{{ L("更新没装上：", "Update failed: ") }}{{ error }}</div>
    </div>

    <footer>
      <template v-if="mode === 'available'">
        <button class="link" :disabled="installing" @click="emit('skip', update!.version)">{{ L('跳过这个版本', 'Skip this version') }}</button>
        <span class="grow" />
        <button class="btn" :disabled="installing" @click="close">{{ L('稍后', 'Later') }}</button>
        <button class="btn primary" :disabled="installing" @click="install">
          {{ installing ? L("正在更新…", "Updating…") : error ? L("重试", "Retry") : L("现在更新", "Update now") }}
        </button>
      </template>
      <template v-else>
        <span class="grow" />
        <button class="btn primary" autofocus @click="emit('close')">{{ L('知道了', 'Got it') }}</button>
      </template>
    </footer>
  </dialog>
</template>

<style scoped>
.update-dialog { width: min(480px, calc(100vw - 48px)); }
header { display: flex; align-items: flex-start; gap: 12px; padding: 20px 12px 8px 24px; }
.badge {
  flex: none; width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center;
  background: var(--accent-fill); color: var(--text-on-accent);
}
.head-text { flex: 1; min-width: 0; }
h2 { margin: 0; font-size: 17px; font-weight: 600; }
.sub { margin: 4px 0 0; color: var(--text-2); font-size: 12px; }
.body { padding: 8px 24px 4px; max-height: min(52vh, 420px); overflow-y: auto; }
.entry + .entry { margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--hairline); }
.entry-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
.ver { font-weight: 600; font-family: var(--mono); font-size: 12px; padding: 1px 6px; border-radius: 4px; background: var(--bg-chip); color: var(--chip-text); }
.entry-title { font-weight: 600; flex: 1 1 0; min-width: 0; }
.date { margin-left: auto; color: var(--text-3); font-size: 12px; }
.items { margin: 8px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; color: var(--text); line-height: 1.5; }
.items li::marker { color: var(--accent); }
.muted { color: var(--text-3); list-style: none; margin-left: -18px; }
.progress { margin-top: 16px; display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--text-2); }
.bar { height: 6px; border-radius: 3px; background: var(--bg-input); overflow: hidden; }
.bar i { display: block; height: 100%; width: 0; background: var(--accent-fill); border-radius: 3px; }
.bar.indeterminate i { width: 30%; }
.err { margin-top: 12px; padding: 8px 12px; border-radius: var(--r-s); background: var(--bg-error); color: var(--error); font-size: 12px; overflow-wrap: anywhere; }
footer { display: flex; align-items: center; gap: 8px; padding: 16px 24px 20px; }
.grow { flex: 1; }
.link { padding: 0; border: 0; background: none; color: var(--text-3); font-size: 12px; cursor: pointer; }
.link:hover:not(:disabled) { color: var(--text); text-decoration: underline; }
@media (prefers-reduced-motion: no-preference) {
  .bar i { transition: width 0.2s ease; }
  .bar.indeterminate i { animation: slide 1.1s ease-in-out infinite; }
}
@keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
</style>
