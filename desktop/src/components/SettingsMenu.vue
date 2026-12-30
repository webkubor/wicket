<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { L } from "../i18n";
import { setTelemetryEnabled, telemetryState } from "../telemetry";
import Icon from "./Icon.vue";
import GlassCheckbox from "./GlassCheckbox.vue";

// 工具栏「设置」弹层：匿名统计使用人数开关，关掉立即生效并记住；检测到 DO_NOT_TRACK=1 时自动关闭。
const open = ref(false);
const saving = ref(false);
const root = ref<HTMLElement>();

async function onToggle(next: boolean) {
  if (saving.value || telemetryState.dnt) return;
  saving.value = true;
  try {
    await setTelemetryEnabled(next);
  } finally {
    saving.value = false;
  }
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
  <div ref="root" class="settings-menu">
    <button
      class="icon"
      :aria-label="L('设置', 'Settings')"
      :data-tip="L('设置', 'Settings')"
      data-tip-end
      :aria-expanded="open"
      @click="open = !open"
    >
      <Icon name="settings" />
    </button>
    <div v-if="open" class="pop glass spring-in" role="dialog" :aria-label="L('设置', 'Settings')">
      <div class="label">{{ L("隐私", "Privacy") }}</div>
      <div class="row">
        <GlassCheckbox
          :model-value="telemetryState.enabled && !telemetryState.dnt"
          :disabled="telemetryState.dnt || saving"
          @update:model-value="(v) => onToggle(v as boolean)"
        >
          <b>{{ L("匿名统计使用人数", "Anonymous active device count") }}</b>
        </GlassCheckbox>
      </div>
      <p class="desc">
        {{
          L(
            "只统计匿名活跃设备数，不含邮箱、账号数量、邮件内容和设备编号。接收服务会看到请求来源 IP，但不保存。",
            "Counts anonymous active devices only. No email addresses, account counts, mail content, or device IDs. The receiving server sees the request IP but does not store it.",
          )
        }}
      </p>
      <p v-if="telemetryState.dnt" class="dnt">
        {{ L("已检测到 DO_NOT_TRACK=1，统计已自动关闭。", "DO_NOT_TRACK=1 is set; counting is automatically off.") }}
      </p>
      <p v-else class="hint">
        {{ L("关掉后立即生效并记住，同时支持 DO_NOT_TRACK=1。", "Takes effect immediately and is remembered. Also respects DO_NOT_TRACK=1.") }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.settings-menu { position: relative; }
.pop {
  position: absolute; right: 0; top: calc(100% + 8px); z-index: 30; width: 296px; padding: 12px;
  border-radius: 14px;
  display: flex; flex-direction: column; gap: 8px; transform-origin: top right;
}
.label { font-size: 11px; font-weight: 600; color: var(--text-3); }
.row b { font-weight: 600; }
.desc { margin: 0; font-size: 12px; line-height: 1.5; color: var(--text-2); }
.hint { margin: 0; font-size: 11px; line-height: 1.45; color: var(--text-3); }
.dnt { margin: 0; font-size: 11.5px; line-height: 1.45; color: var(--accent); font-weight: 500; }
</style>
