<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { Scope } from "../types";
import Icon from "./Icon.vue";
import ThemeMenu from "./ThemeMenu.vue";
import SoundMenu from "./SoundMenu.vue";
import SettingsMenu from "./SettingsMenu.vue";
import GlassSelect from "./GlassSelect.vue";
import { KEYS } from "../shortcuts";
import { hasAddr, redacted, toggleRedact } from "../redact";
import { shooting, takeScreenshot } from "../screenshot";
import { isEn, L, toggleLang } from "../i18n";

// 整窗统一工具栏：左边是当前视图的标题，右边是写信、刷新、搜索和快捷键入口。整条可拖动窗口。
const props = withDefaults(defineProps<{
  title: string;
  subtitle: string;
  /** 验证码、Agent 授权、欢迎页不提供搜索 */
  searchable: boolean;
  activeQuery: string;
  loading: boolean;
  canCompose: boolean;
  /** 没有列表栏（Agent 授权、欢迎页）时标题不再按列表宽度截断 */
  wide?: boolean;
  /** 侧栏收起时，左边让出系统的红黄绿三个按钮 */
  sidebarCollapsed?: boolean;
  /** 当前页有邮件列表栏时给收起按钮：true 已收起，false 展开着，null 这一页没有列表栏 */
  listCollapsed?: boolean | null;
}>(), { listCollapsed: null });
const emit = defineEmits<{ compose: []; refresh: []; search: [query: string, scope: Scope]; shortcuts: []; toggleSidebar: []; toggleList: [] }>();

const query = ref(props.activeQuery);
const SCOPES = computed<{ value: Scope; label: string }[]>(() => [
  { value: "subject", label: L("主题", "Subject") },
  { value: "sender", label: L("发件人", "Sender") },
  { value: "body", label: L("正文", "Body") },
]);
const scope = ref<Scope>("subject");
const input = ref<HTMLInputElement>();

watch(() => props.activeQuery, (q) => { if (q !== query.value) query.value = q; });

function submit() {
  emit("search", query.value.trim(), scope.value);
}
function clear() {
  query.value = "";
  submit();
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") {
    if (query.value) clear();
    input.value?.blur();
  }
}

defineExpose({ focusSearch: () => { input.value?.focus(); input.value?.select(); } });
</script>

<template>
  <header class="toolbar" :class="{ wide: wide || listCollapsed, 'no-sidebar': sidebarCollapsed }" data-tauri-drag-region>
    <div class="titles" data-tauri-drag-region>
      <button
        class="icon side-toggle" :class="{ lit: sidebarCollapsed }" :aria-expanded="!sidebarCollapsed"
        :aria-label="sidebarCollapsed ? L('展开侧栏', 'Show sidebar') : L('收起侧栏', 'Hide sidebar')"
        :data-tip="sidebarCollapsed ? L(`展开侧栏（${KEYS.sidebar}）`, `Show sidebar (${KEYS.sidebar})`) : L(`收起侧栏（${KEYS.sidebar}）`, `Hide sidebar (${KEYS.sidebar})`)" data-tip-start
        @click="emit('toggleSidebar')"
      ><Icon name="sidebar" /></button>
      <button
        v-if="typeof listCollapsed === 'boolean'"
        class="icon side-toggle list-toggle" :class="{ lit: listCollapsed }" :aria-expanded="!listCollapsed"
        :aria-label="listCollapsed ? L('展开邮件列表', 'Show message list') : L('收起邮件列表', 'Hide message list')"
        :data-tip="listCollapsed ? L(`展开邮件列表（${KEYS.list}）`, `Show message list (${KEYS.list})`) : L(`收起邮件列表（${KEYS.list}）`, `Hide message list (${KEYS.list})`)" data-tip-start
        @click="emit('toggleList')"
      ><Icon name="listPane" /></button>
      <div class="title-text" data-tauri-drag-region>
      <h1 v-redact="hasAddr(title)" data-tauri-drag-region>{{ title }}</h1>
      <div v-redact="hasAddr(subtitle)" class="sub" data-tauri-drag-region>{{ subtitle }}</div>
      </div>
    </div>

    <div class="actions" data-tauri-drag-region>
      <button class="btn primary compose" :disabled="!canCompose" :data-tip="canCompose ? L('写一封新邮件（⌘N）', 'New message (⌘N)') : L('先添加一个邮箱', 'Add a mailbox first')" data-tip-start @click="emit('compose')">
        <Icon name="compose" />{{ L("写信", "New") }}
      </button>
      <button class="icon" :aria-label="L('刷新', 'Refresh')" :data-tip="L('刷新（⌘R）', 'Refresh (⌘R)')" :disabled="loading" @click="emit('refresh')">
        <Icon name="refresh" :class="{ spinning: loading }" />
      </button>

      <span class="spacer" data-tauri-drag-region />

      <form v-if="searchable" class="search" role="search" @submit.prevent="submit">
        <Icon name="search" :size="14" class="lens" />
        <input ref="input" v-model="query" type="search" :placeholder="L('搜索', 'Search')" :aria-label="L('搜索邮件', 'Search mail')" @keydown="onKey" />
        <kbd v-if="!query" aria-hidden="true">/</kbd>
        <button v-else type="button" class="clear" :aria-label="L('清除搜索', 'Clear search')" @click="clear"><Icon name="close" :size="12" /></button>
        <GlassSelect v-model="scope" class="scope" variant="bare" :options="SCOPES" :aria-label="L('搜索范围', 'Search scope')" @change="query && submit()" />
      </form>

      <button
        class="redact-toggle" :class="{ on: redacted }" :aria-pressed="redacted"
        :aria-label="redacted ? L('账号已打码，点一下取消', 'Accounts redacted, click to unredact') : L('打码', 'Redact')"
        :data-tip="redacted ? L(`取消打码（${KEYS.redact}）`, `Unredact (${KEYS.redact})`) : L(`打码（截图分享前打开）${KEYS.redact}`, `Redact before sharing screenshots ${KEYS.redact}`)" data-tip-end
        @click="toggleRedact"
      >
        <Icon :name="redacted ? 'eyeOff' : 'eye'" /><span v-if="redacted" class="redact-label">{{ L("已打码", "Redacted") }}</span>
      </button>
      <!-- 一键截图：存到本机「图片/Wicket」。打码开着时亮起，提示现在拍出来的图可以直接分享 -->
      <button
        class="icon shot-btn" :class="{ lit: redacted }" :disabled="shooting"
        :aria-label="L('一键截图', 'Screenshot')"
        :data-tip="redacted ? L('一键截图（已打码，存到「图片/Wicket」）', 'Screenshot (redacted, saved to Pictures/Wicket)') : L('一键截图（存到「图片/Wicket」，分享前先打码）', 'Screenshot (saved to Pictures/Wicket, redact first before sharing)')" data-tip-end
        @click="takeScreenshot"
      >
        <Icon name="camera" />
      </button>
      <button
        class="icon lang-toggle" :aria-label="isEn ? '切换到中文' : 'Switch to English'"
        :data-tip="isEn ? '切换到中文' : 'Switch to English'" data-tip-end @click="toggleLang"
      >
        <Icon name="lang" />
      </button>
      <ThemeMenu />
      <SoundMenu />
      <SettingsMenu />
      <button class="icon" :aria-label="L('键盘快捷键', 'Keyboard shortcuts')" :data-tip="L('键盘快捷键（?）', 'Keyboard shortcuts (?)')" data-tip-end @click="emit('shortcuts')">
        <Icon name="command" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.toolbar {
  grid-row: 1; grid-column: 2 / span 2; height: var(--toolbar-h); min-width: 0;
  display: grid; grid-template-columns: var(--list-w) 1fr; align-items: center;
  background: var(--bg-toolbar); border-bottom: 1px solid var(--hairline);
  -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px);
  position: relative; z-index: 5;
}
:global(html.reduce-transparency .toolbar) { -webkit-backdrop-filter: none; backdrop-filter: none; background: var(--bg); }
.toolbar.wide { grid-template-columns: minmax(0, auto) 1fr; }
/* 窄窗口：标题栏不再占满列表那么宽，把地方让给搜索框，免得和右边的图标叠在一起 */
@media (max-width: 1080px) { .toolbar { grid-template-columns: minmax(0, auto) minmax(0, 1fr); } }
.titles { min-width: 0; padding: 0 16px 0 10px; display: flex; align-items: center; gap: 2px; transition: padding-left var(--dur) ease; }
/* 侧栏收起后，系统的红黄绿按钮落在工具栏上：让出 78px */
.no-sidebar .titles { padding-left: 78px; }
.title-text { min-width: 0; flex: 1; margin-left: 6px; }
.side-toggle { flex: none; color: var(--text-3); }
.side-toggle:hover { color: var(--text); }
/* 侧栏收起后图标亮着：侧栏收在这里，点一下展开 */
.side-toggle.lit { color: var(--chip-text); background: var(--bg-chip); }
.side-toggle.lit:hover { background: color-mix(in srgb, var(--bg-chip) 88%, var(--text)); }
h1 { margin: 0; font-size: 15px; font-weight: 700; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sub { font-size: 11.5px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.actions { display: flex; align-items: center; gap: 8px; padding: 0 12px 0 16px; min-width: 0; height: 100%; }
.compose { padding: 0 12px 0 10px; }
.spacer { flex: 1; align-self: stretch; }
.search {
  display: flex; align-items: center; gap: 6px; height: 28px; width: clamp(180px, 30vw, 320px); min-width: 0;
  padding: 0 4px 0 8px; border-radius: 8px; color: var(--text-3);
  background: color-mix(in oklab, var(--bg-input) 70%, transparent);
  box-shadow: inset 0 0 0 0.5px var(--border), inset 0 1px 2px rgb(0 0 0 / 0.06);
  transition: box-shadow var(--dur) ease, background-color var(--dur) ease;
}
.search:focus-within { box-shadow: inset 0 0 0 1px var(--accent), 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent); }
.search input { flex: 1; min-width: 0; border: 0; background: transparent; outline: none; color: var(--text); }
.search input::-webkit-search-cancel-button { display: none; }
.clear { border: 0; background: transparent; color: var(--text-3); cursor: pointer; padding: 2px; display: grid; place-items: center; border-radius: 50%; }
.clear:hover { color: var(--text); }
.scope { flex: none; border-left: 1px solid var(--hairline); padding-left: 4px; font-size: 12px; }
.scope :deep(button) { height: 22px; color: var(--text-2); padding: 0 2px 0 4px; }
.redact-toggle {
  flex: none; display: inline-flex; align-items: center; gap: 4px; height: 28px; min-width: 28px; padding: 0 6px;
  border: 0; border-radius: var(--r-s); background: transparent; color: var(--text-2); cursor: pointer;
  justify-content: center; font-size: 12px; font-weight: 600; white-space: nowrap;
}
.redact-toggle:hover { background: var(--bg-hover); color: var(--text); }
.redact-toggle.on { padding: 0 8px 0 6px; background: var(--bg-chip); color: var(--chip-text); }
.redact-toggle.on:hover { background: color-mix(in srgb, var(--bg-chip) 88%, var(--text)); }
.shot-btn { flex: none; color: var(--text-2); }
.shot-btn.lit { color: var(--chip-text); background: var(--bg-chip); }
.shot-btn.lit:hover { background: color-mix(in srgb, var(--bg-chip) 88%, var(--text)); }
@media (prefers-reduced-motion: no-preference) {
  .spinning { animation: spin 0.9s linear infinite; }
  .side-toggle.lit { animation: light-up var(--dur-spring) var(--ease-spring); }
  .shot-btn.lit { animation: light-up var(--dur-spring) var(--ease-spring); }
}
@keyframes light-up { from { scale: 0.6; } }
</style>
