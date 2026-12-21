<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { SOUND_EVENTS, SOUND_THEMES, type SoundEvent, type SoundTheme } from "../sounds";
import { preview, soundSettings } from "../soundSettings";
import { isEn, L } from "../i18n";
import Icon from "./Icon.vue";
import GlassSegmented from "./GlassSegmented.vue";
import GlassCheckbox from "./GlassCheckbox.vue";

// 工具栏里的「音效」按钮：总开关、音色三选一（选中试听一声新邮件）、音量（松手试听一声复制）、每个事件的开关和试听。
// 样式照 ThemeMenu 的弹层；Esc 或点外面关闭。
const open = ref(false);
const root = ref<HTMLElement>();

const THEMES = computed<{ value: SoundTheme; label: string }[]>(() =>
  SOUND_THEMES.map((t) => ({ value: t.key, label: L(t.zh, t.en) })),
);
const themeDesc = computed(() => {
  const t = SOUND_THEMES.find((x) => x.key === soundSettings.theme);
  return t ? L(t.descZh, t.descEn) : "";
});
const volumePct = computed(() => Math.round(soundSettings.volume * 100));
const eventName = (e: (typeof SOUND_EVENTS)[number]) => (isEn.value ? e.en : e.zh);

function pickTheme(t: SoundTheme) {
  soundSettings.theme = t;
  preview("newMail", t);
}
function onVolumeInput(e: Event) {
  soundSettings.volume = Number((e.target as HTMLInputElement).value) / 100;
}
function setEvent(key: SoundEvent, on: boolean) {
  soundSettings.events[key] = on;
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
});
onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onDoc, true);
  document.removeEventListener("keydown", onKey, true);
});
</script>

<template>
  <div ref="root" class="sound-menu">
    <button
      class="icon" :aria-label="L('音效', 'Sounds')" :data-tip="L('音效', 'Sounds')" data-tip-end
      :aria-expanded="open" @click="open = !open"
    >
      <Icon :name="soundSettings.enabled ? 'sound' : 'soundOff'" />
    </button>
    <div v-if="open" class="pop glass spring-in" role="dialog" :aria-label="L('音效', 'Sounds')">
      <div class="head">
        <GlassCheckbox v-model="soundSettings.enabled"><b>{{ L("音效", "Sounds") }}</b></GlassCheckbox>
        <span class="hint">{{ L("窗口在前台时才响", "Only while Wicket is in front") }}</span>
      </div>
      <fieldset :disabled="!soundSettings.enabled" :class="{ off: !soundSettings.enabled }">
        <div class="label">{{ L("音色", "Tone") }}</div>
        <GlassSegmented
          :model-value="soundSettings.theme" :options="THEMES" :aria-label="L('音色', 'Tone')"
          :disabled="!soundSettings.enabled" @update:model-value="(v) => pickTheme(v as SoundTheme)"
        />
        <div class="caption">{{ themeDesc }}</div>
        <div class="label row-between">
          <span>{{ L("音量", "Volume") }}</span><span class="num">{{ volumePct }}%</span>
        </div>
        <input
          class="vol" type="range" min="0" max="100" step="5" :value="volumePct"
          :aria-label="L('音量', 'Volume')" :style="{ '--pct': `${volumePct}%` }"
          @input="onVolumeInput" @change="preview('copy')"
        />
        <div class="label">{{ L("什么时候响", "Play for") }}</div>
        <ul class="events">
          <li v-for="e in SOUND_EVENTS" :key="e.key">
            <GlassCheckbox :model-value="soundSettings.events[e.key]" @update:model-value="(v) => setEvent(e.key, v as boolean)">
              {{ eventName(e) }}
            </GlassCheckbox>
            <button
              class="try" type="button" :aria-label="L(`试听「${e.zh}」`, `Preview ${e.en}`)"
              :data-tip="L('试听', 'Preview')" data-tip-end @click="preview(e.key)"
            >
              <Icon name="play" :size="12" />
            </button>
          </li>
        </ul>
      </fieldset>
    </div>
  </div>
</template>

<style scoped>
.sound-menu { position: relative; }
.pop {
  position: absolute; right: 0; top: calc(100% + 8px); z-index: 30; width: 280px; padding: 12px;
  border-radius: 14px;
  display: flex; flex-direction: column; gap: 8px; transform-origin: top right;
}
.head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.head b { font-weight: 600; }
.hint { font-size: 11px; color: var(--text-3); }
fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 8px; transition: opacity var(--dur) ease; }
fieldset.off { opacity: 0.5; }
.label { font-size: 11px; font-weight: 600; color: var(--text-3); }
.row-between { display: flex; justify-content: space-between; }
.num { font-variant-numeric: tabular-nums; font-weight: 500; }
.caption { font-size: 12px; color: var(--text-3); margin-top: -2px; }
.vol {
  -webkit-appearance: none; appearance: none; width: 100%; height: 18px; margin: 0; background: transparent; cursor: pointer;
}
.vol::-webkit-slider-runnable-track {
  height: 4px; border-radius: 2px;
  background: linear-gradient(to right, var(--accent) var(--pct), var(--btn-fill) var(--pct));
  box-shadow: inset 0 0 0 1px var(--border);
}
.vol::-webkit-slider-thumb {
  -webkit-appearance: none; width: 16px; height: 16px; margin-top: -6px; border-radius: 50%;
  background: #fff; box-shadow: 0 0 0 0.5px rgb(0 0 0 / 0.12), 0 1px 3px rgb(0 0 0 / 0.25);
  transition: scale var(--dur-spring) var(--ease-spring);
}
.vol:active::-webkit-slider-thumb { scale: 1.12; }
.vol:focus-visible { outline: none; }
.vol:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 35%, transparent); }
.events { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.events li { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.try {
  flex: none; width: 24px; height: 24px; border: 0; border-radius: 7px; padding: 0; cursor: pointer;
  display: grid; place-items: center; background: transparent; color: var(--text-3);
  transition: background-color var(--dur) ease, color var(--dur) ease;
}
.try:hover:not(:disabled) { background: var(--bg-hover); color: var(--text); }
.try:disabled { cursor: default; }
@media (prefers-reduced-motion: reduce) {
  .vol::-webkit-slider-thumb { transition: none; }
}
</style>
