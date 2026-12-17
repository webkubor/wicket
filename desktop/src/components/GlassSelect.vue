<script setup lang="ts" generic="T extends string | number">
import { computed, nextTick, onBeforeUnmount, ref, useId } from "vue";

// 玻璃下拉：替代原生 <select>。按 WAI-ARIA「只能选的 combobox」做：焦点一直在按钮上，
// 打开后 ↑↓ / Home / End 移动、Enter / 空格选中、Esc 关闭（不会连带关掉外面的弹窗）、Tab 选中当前项并离开、直接打字按首字跳转。
// 列表挂在顶层（popover），在弹窗里也不会被裁掉；选中项前面一个勾，高亮条弹簧滑到指针 / 键盘所在的那一项。
const props = defineProps<{
  modelValue: T;
  options: { value: T; label: string }[];
  ariaLabel?: string;
  disabled?: boolean;
  /** field：输入框外观；bare：嵌在一行里（写信的发件人、搜索范围） */
  variant?: "field" | "bare";
  /** 选项是邮箱地址之类，一键打码时要糊掉 */
  redact?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [value: T]; change: [value: T] }>();

const id = useId();
const btn = ref<HTMLButtonElement>();
const list = ref<HTMLUListElement>();
const open = ref(false);
const active = ref(0);
const pos = ref({ left: 0, top: 0, minWidth: 0, up: false });

const selectedIndex = computed(() => props.options.findIndex((o) => o.value === props.modelValue));
const current = computed(() => props.options[selectedIndex.value]);
const ROW = 28;
const PAD = 5;
const optId = (i: number) => `${id}-o${i}`;
const hasPopover = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;

function place() {
  const r = btn.value!.getBoundingClientRect();
  const h = props.options.length * ROW + PAD * 2;
  const up = r.bottom + 6 + h > innerHeight - 8 && r.top - 6 - h > 8;
  // 和原生 macOS 弹出菜单一样：左边对齐按钮文字，宽度不小于按钮
  pos.value = {
    left: Math.min(Math.max(8, r.left - (props.variant === "bare" ? 8 : 0)), innerWidth - Math.max(r.width, 120) - 8),
    top: up ? r.top - 6 - h : r.bottom + 6,
    minWidth: Math.max(r.width + (props.variant === "bare" ? 16 : 0), 120),
    up,
  };
}

async function show() {
  if (open.value || props.disabled || !props.options.length) return;
  active.value = Math.max(0, selectedIndex.value);
  place();
  open.value = true;
  await nextTick();
  if (hasPopover) {
    try {
      list.value?.showPopover();
    } catch {
      /* 退回 position: fixed + z-index */
    }
  }
  document.addEventListener("mousedown", onDoc, true);
  window.addEventListener("resize", hide);
  window.addEventListener("blur", hide);
  document.addEventListener("scroll", onScroll, true);
}
function hide() {
  if (!open.value) return;
  if (hasPopover && list.value?.matches(":popover-open")) list.value.hidePopover();
  open.value = false;
  document.removeEventListener("mousedown", onDoc, true);
  window.removeEventListener("resize", hide);
  window.removeEventListener("blur", hide);
  document.removeEventListener("scroll", onScroll, true);
}
function onScroll(e: Event) {
  if (list.value && e.target instanceof Node && list.value.contains(e.target)) return;
  hide();
}
function onDoc(e: Event) {
  const t = e.target as Node;
  if (!list.value?.contains(t) && !btn.value?.contains(t)) hide();
}
function choose(i: number) {
  const o = props.options[i];
  hide();
  btn.value?.focus();
  if (!o || o.value === props.modelValue) return;
  emit("update:modelValue", o.value);
  emit("change", o.value);
}

// 打字跳转：半秒内连续输入算一个前缀
let typed = "";
let typedTimer: number | undefined;
function typeAhead(ch: string) {
  clearTimeout(typedTimer);
  typed += ch.toLowerCase();
  typedTimer = window.setTimeout(() => (typed = ""), 500);
  const n = props.options.length;
  const from = open.value ? active.value : Math.max(0, selectedIndex.value);
  for (let k = typed.length === 1 ? 1 : 0; k <= n; k++) {
    const i = (from + k) % n;
    if (props.options[i].label.toLowerCase().startsWith(typed)) return i;
  }
  return -1;
}

function onKey(e: KeyboardEvent) {
  const n = props.options.length;
  if (!open.value) {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      show();
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const i = typeAhead(e.key);
      if (i >= 0) {
        e.preventDefault();
        show().then(() => (active.value = i));
      }
    }
    return;
  }
  switch (e.key) {
    case "ArrowDown": active.value = Math.min(n - 1, active.value + 1); break;
    case "ArrowUp": active.value = Math.max(0, active.value - 1); break;
    case "Home": case "PageUp": active.value = 0; break;
    case "End": case "PageDown": active.value = n - 1; break;
    case "Enter": case " ": choose(active.value); break;
    case "Escape": hide(); break;
    case "Tab": choose(active.value); return; // 不拦，焦点照常移走
    default: {
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const i = typeAhead(e.key);
        if (i >= 0) active.value = i;
        break;
      }
      return;
    }
  }
  e.preventDefault();
  e.stopPropagation(); // Esc 只关下拉，不关外面的弹窗
}

onBeforeUnmount(hide);
</script>

<template>
  <div class="gselect" :class="[variant ?? 'field', { open, disabled }]">
    <button
      ref="btn" type="button" role="combobox" aria-haspopup="listbox" :aria-expanded="open" :aria-controls="id"
      :aria-activedescendant="open ? optId(active) : undefined" :aria-label="ariaLabel" :disabled="disabled"
      @click="open ? hide() : show()" @keydown="onKey"
    >
      <span v-redact="!!redact" class="val">{{ current?.label ?? "" }}</span>
      <svg class="chev" viewBox="0 0 10 14" aria-hidden="true"><path d="M2.5 5.2 5 2.7l2.5 2.5M2.5 8.8 5 11.3l2.5-2.5" /></svg>
    </button>
    <ul
      v-if="open" :id="id" ref="list" v-bind="hasPopover ? { popover: 'manual' } : {}" role="listbox" :aria-label="ariaLabel"
      class="gselect-pop glass" :class="{ up: pos.up }"
      :style="{ left: `${pos.left}px`, top: `${pos.top}px`, minWidth: `${pos.minWidth}px`, '--active': active }"
      @mousedown.prevent
    >
      <span class="hl" aria-hidden="true" />
      <li
        v-for="(o, i) in options" :id="optId(i)" :key="String(o.value)" role="option" :aria-selected="i === selectedIndex"
        :class="{ active: i === active }" @mousemove="active = i" @click="choose(i)"
      >
        <svg class="tick" viewBox="0 0 12 12" aria-hidden="true"><path v-if="i === selectedIndex" d="M2.6 6.4 4.9 8.6 9.4 3.4" /></svg>
        <span v-redact="!!redact">{{ o.label }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.gselect { position: relative; display: inline-flex; min-width: 0; }
.gselect > button {
  display: inline-flex; align-items: center; gap: 6px; min-width: 0; width: 100%; cursor: pointer; text-align: left;
  border: 0; color: var(--text);
}
.field > button {
  height: 26px; padding: 0 6px 0 9px; border-radius: var(--r-s);
  background: var(--btn-fill); box-shadow: var(--btn-shadow);
  transition: box-shadow var(--dur) ease, background-color var(--dur) ease;
}
.field > button:hover:not(:disabled) { background-color: color-mix(in oklab, var(--bg-elevated) 92%, var(--text)); }
.field.open > button, .field > button:focus-visible {
  outline: none; box-shadow: var(--btn-shadow), 0 0 0 3px color-mix(in srgb, var(--accent) 28%, transparent);
}
.bare > button { height: 24px; padding: 0 2px; background: transparent; border-radius: 4px; }
.bare > button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.gselect > button:disabled { opacity: 0.5; cursor: default; }
.val { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chev { flex: none; width: 10px; height: 14px; fill: none; stroke: var(--text-2); stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
.field .chev {
  width: 16px; height: 18px; padding: 2px 3px; border-radius: 4px; stroke: var(--text-on-accent);
  background: var(--btn-gloss), var(--accent-fill);
}

/* 列表：顶层玻璃面板。popover 的默认样式（居中、边框、底色）全部重置 */
.gselect-pop {
  position: fixed; inset: auto; margin: 0; z-index: 70; padding: 5px; border: 0; border-radius: 10px;
  list-style: none; color: var(--text); overflow: visible; max-height: none;
  transform-origin: top left;
}
.gselect-pop.up { transform-origin: bottom left; }
.gselect-pop li {
  position: relative; z-index: 1; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px 0 6px;
  border-radius: 6px; cursor: default; white-space: nowrap; font-size: 13px;
  transition: color var(--dur-fast) ease;
}
.gselect-pop li.active { color: var(--text-on-accent); }
/* 高光条：一块强调色的玻璃，跟着当前项滑动 */
.hl {
  position: absolute; left: 5px; right: 5px; top: 5px; height: 28px; border-radius: 6px; pointer-events: none;
  background: var(--btn-gloss), var(--accent-fill);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.25), 0 2px 8px -3px color-mix(in srgb, var(--accent-fill) 70%, transparent);
  transform: translateY(calc(var(--active) * 28px));
  transition: transform 260ms var(--ease-spring);
}
.tick { width: 12px; height: 12px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
@media (prefers-reduced-motion: no-preference) {
  .gselect-pop { animation: pop-in var(--dur-spring) var(--ease-spring), fade-in var(--dur) var(--ease-out); }
}
@media (prefers-reduced-motion: reduce) {
  .hl { transition: none; }
}
@keyframes pop-in { from { transform: scale(0.94) translateY(-4px); } }
.up.gselect-pop { animation-name: pop-in-up, fade-in; }
@keyframes pop-in-up { from { transform: scale(0.94) translateY(4px); } }
</style>
