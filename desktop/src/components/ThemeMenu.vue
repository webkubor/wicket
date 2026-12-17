<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { setTheme, theme, type Scheme } from "../theme";
import { PALETTE, PALETTE_GROUPS, VARIANT_LABELS, type PaletteId } from "../palettes";
import { familyLabel, variantName, variantPoem } from "../paletteLabels";
import { isEn, L } from "../i18n";
import Icon from "./Icon.vue";
import GlassSegmented from "./GlassSegmented.vue";

// 工具栏里的「外观」按钮：深浅色三选一 + 15 套 Bloom 色板（按色系分组，色块上一个字是它的印记）。
// 选了立即生效（整窗淡过去）并记住。键盘：方向键在色块间移动，回车 / 空格选中，Esc 关闭。
const open = ref(false);
const root = ref<HTMLElement>();
const grid = ref<HTMLElement>();
const hovered = ref<PaletteId | null>(null);

const SCHEMES = computed<{ value: Scheme; label: string }[]>(() => [
  { value: "auto", label: L("跟随系统", "System") },
  { value: "light", label: L("浅色", "Light") },
  { value: "dark", label: L("深色", "Dark") },
]);

const dark = ref(false);
const media = matchMedia("(prefers-color-scheme: dark)");
const syncDark = () => (dark.value = theme.value.scheme === "dark" || (theme.value.scheme === "auto" && media.matches));
const accentOf = (id: PaletteId) => (dark.value ? PALETTE[id].accentD : PALETTE[id].accentL);
/** 气质轨做色块底：rgb(morandi / 0.2)，强调色只出现在字上 */
const tintOf = (id: PaletteId) => `rgb(${PALETTE[id].morandi.split(",").join(" ")} / 0.2)`;
const shownId = computed(() => hovered.value ?? theme.value.palette);

function toggle() {
  syncDark();
  open.value = !open.value;
  if (open.value) requestAnimationFrame(() => grid.value?.querySelector<HTMLElement>(".chip.on")?.focus());
}
function pickScheme(s: Scheme) {
  setTheme({ scheme: s });
  syncDark();
}
function onGridKey(e: KeyboardEvent) {
  const chips = [...(grid.value?.querySelectorAll<HTMLElement>(".chip") ?? [])];
  const i = chips.indexOf(document.activeElement as HTMLElement);
  if (i < 0) return;
  // 一行 5 个色块
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 5, ArrowUp: -5 }[e.key];
  if (!step) return;
  e.preventDefault();
  chips[Math.min(chips.length - 1, Math.max(0, i + step))]?.focus();
}

function onDoc(e: Event) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false;
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape" && open.value) {
    open.value = false;
    e.stopPropagation();
  }
}
onMounted(() => {
  document.addEventListener("mousedown", onDoc, true);
  document.addEventListener("keydown", onKey, true);
  media.addEventListener("change", syncDark);
});
onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onDoc, true);
  document.removeEventListener("keydown", onKey, true);
  media.removeEventListener("change", syncDark);
});
</script>

<template>
  <div ref="root" class="theme-menu">
    <button class="icon" :aria-label="L('外观和色板', 'Appearance and palette')" :data-tip="L('外观和色板', 'Appearance and palette')" data-tip-end :aria-expanded="open" @click="toggle">
      <Icon name="palette" />
    </button>
    <div v-if="open" class="pop glass spring-in" role="dialog" :aria-label="L('外观和色板', 'Appearance and palette')">
      <div class="label">{{ L("外观", "Appearance") }}</div>
      <GlassSegmented :model-value="theme.scheme" :options="SCHEMES" :aria-label="L('外观', 'Appearance')" @update:model-value="(v) => pickScheme(v as Scheme)" />
      <div class="label">{{ L("色板", "Palette") }}</div>
      <div ref="grid" class="groups" role="radiogroup" :aria-label="L('色板', 'Palette')" @keydown="onGridKey" @mouseleave="hovered = null">
        <template v-for="g in PALETTE_GROUPS" :key="g.family">
          <button
            v-for="id in g.variants" :key="id" role="radio" class="chip"
            :class="{ on: theme.palette === id }" :aria-checked="theme.palette === id"
            :aria-label="L(`${variantName(id)}（${familyLabel(g.family)}色系）`, `${variantName(id)} (${familyLabel(g.family)})`)"
            :tabindex="theme.palette === id ? 0 : -1"
            :style="{ '--chip-bg': tintOf(id), '--chip-fg': accentOf(id) }"
            @mouseenter="hovered = id" @focus="hovered = id"
            @click="setTheme({ palette: id })"
          >
            <span class="glyph" aria-hidden="true">{{ VARIANT_LABELS[id].glyph }}</span>
            <!-- 色系角标只有一个汉字才放得下；英文界面不显示，色系名在 aria-label 里 -->
            <span v-if="!isEn" class="fam" aria-hidden="true">{{ familyLabel(g.family) }}</span>
          </button>
        </template>
      </div>
      <div class="caption" aria-live="polite">
        <b>{{ variantName(shownId) }}</b><span class="poem">{{ variantPoem(shownId) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.theme-menu { position: relative; }
.pop {
  position: absolute; right: 0; top: calc(100% + 8px); z-index: 30; width: 280px; padding: 12px;
  border-radius: 14px;
  display: flex; flex-direction: column; gap: 8px; transform-origin: top right;
}
.label { font-size: 11px; font-weight: 600; color: var(--text-3); }
.groups { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.chip {
  position: relative; aspect-ratio: 1; border: 0; border-radius: 10px; cursor: pointer; padding: 0;
  background: linear-gradient(var(--chip-bg), var(--chip-bg)), var(--bg-elevated); color: var(--chip-fg);
  box-shadow: inset 0 0 0 1px var(--border), inset 0 1px 0 rgb(255 255 255 / 0.18);
  display: grid; place-items: center;
  transition: box-shadow var(--dur) ease, scale var(--dur-spring) var(--ease-spring);
}
.chip:hover { scale: 1.06; }
.chip:active { scale: 0.96; }
.chip.on { box-shadow: inset 0 0 0 2px var(--chip-fg), 0 0 14px -3px var(--chip-fg); }
.glyph { font: 600 17px/1 "Songti SC", "STSong", var(--font-display); }
.fam { position: absolute; right: 4px; bottom: 3px; font-size: 9px; color: var(--text-3); }
.caption { display: flex; align-items: baseline; gap: 8px; min-height: 20px; padding: 2px 2px 0; }
.caption b { font-weight: 600; flex: none; }
.poem { color: var(--text-3); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (prefers-reduced-motion: reduce) {
  .chip { transition: box-shadow var(--dur) ease; }
  .chip:hover, .chip:active { scale: none; }
}
</style>
