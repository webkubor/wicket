<script setup lang="ts">
import { ref, watch } from "vue";
import type { DigestConfig, DigestPatch, DigestSchedule } from "../../types";
import GlassCheckbox from "../GlassCheckbox.vue";
import { L } from "../../i18n";

// 三种触发：每日日报、重点新邮件提醒、Agent 交来的日报。每种都有自己的「推送」开关，和总开关同时开着才推。
const props = defineProps<{ config: DigestConfig; schedule: DigestSchedule; scheduleBusy: boolean; scheduleError: string }>();
const emit = defineEmits<{ patch: [p: DigestPatch]; fixSchedule: [] }>();

const DAYS = ["一", "二", "三", "四", "五", "六", "日"];
const DAYS_EN = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const DAYS_EN_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAYS_EN_MID = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const dayShort = (i: number) => L(DAYS[i], DAYS_EN[i]);
const dayFull = (i: number) => L(`周${DAYS[i]}`, DAYS_EN_FULL[i]);

const time = ref(props.config.triggers.daily.time);
watch(() => props.config.triggers.daily.time, (t) => (time.value = t));
function commitTime() {
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(time.value) && time.value !== props.config.triggers.daily.time) {
    emit("patch", { triggers: { daily: { time: time.value } } });
  } else if (!time.value) time.value = props.config.triggers.daily.time;
}
function toggleDay(d: number) {
  const cur = props.config.triggers.daily.weekdays;
  const next = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort((a, b) => a - b);
  if (!next.length) return; // 至少留一天；想停就关掉「每日日报」
  emit("patch", { triggers: { daily: { weekdays: next } } });
}
const daysLabel = (ws: number[]) => {
  const s = [...ws].sort((a, b) => a - b).join(",");
  if (s === "1,2,3,4,5,6,7") return L("每天", "Every day");
  if (s === "1,2,3,4,5") return L("工作日", "Weekdays");
  if (s === "6,7") return L("周末", "Weekends");
  return L(ws.map((w) => `周${DAYS[w - 1]}`).join("、"), ws.map((w) => DAYS_EN_MID[w - 1]).join(", "));
};
</script>

<template>
  <div class="triggers">
    <!-- 每日日报 -->
    <div class="trig">
      <div class="trig-head">
        <GlassCheckbox
          :model-value="config.triggers.daily.enabled"
          @update:model-value="(v) => emit('patch', { triggers: { daily: { enabled: v as boolean } } })"
        ><span class="t-name">{{ L("每日日报", "Daily digest") }}</span></GlassCheckbox>
        <GlassCheckbox
          class="push" :model-value="config.triggers.daily.push" :disabled="!config.triggers.daily.enabled"
          @update:model-value="(v) => emit('patch', { triggers: { daily: { push: v as boolean } } })"
        >{{ L("推送到群", "Send to groups") }}</GlassCheckbox>
      </div>
      <p class="t-desc">
        <template v-if="config.triggers.daily.enabled">{{ L(`${daysLabel(config.triggers.daily.weekdays)} ${config.triggers.daily.time} 总结一次最近 ${config.window_hours} 小时的邮件`, `${daysLabel(config.triggers.daily.weekdays)} at ${config.triggers.daily.time}, summarize mail from the last ${config.window_hours} ${config.window_hours === 1 ? "hour" : "hours"}`) }}</template>
        <template v-else>{{ L("每天固定时间把新邮件总结成一份日报", "Summarize new mail into one digest at a set time each day") }}</template>
      </p>
      <div v-if="config.triggers.daily.enabled" class="daily-opts">
        <label class="time">{{ L("时间", "Time") }}
          <input v-model="time" class="field" type="time" step="60" :aria-label="L('出日报的时间', 'Digest time')" @change="commitTime" @blur="commitTime" />
        </label>
        <div class="days" role="group" :aria-label="L('哪几天出日报', 'Digest days')">
          <button
            v-for="(d, i) in DAYS" :key="d" type="button" class="day" :class="{ on: config.triggers.daily.weekdays.includes(i + 1) }"
            :aria-pressed="config.triggers.daily.weekdays.includes(i + 1)" :aria-label="dayFull(i)" @click="toggleDay(i + 1)"
          >{{ dayShort(i) }}</button>
        </div>
      </div>
    </div>

    <!-- 重点新邮件 -->
    <div class="trig">
      <div class="trig-head">
        <GlassCheckbox
          :model-value="config.triggers.new_mail.enabled"
          @update:model-value="(v) => emit('patch', { triggers: { new_mail: { enabled: v as boolean } } })"
        ><span class="t-name">{{ L("重点新邮件提醒", "Priority mail alerts") }}</span></GlassCheckbox>
        <GlassCheckbox
          class="push" :model-value="config.triggers.new_mail.push" :disabled="!config.triggers.new_mail.enabled"
          @update:model-value="(v) => emit('patch', { triggers: { new_mail: { push: v as boolean } } })"
        >{{ L("推送到群", "Send to groups") }}</GlassCheckbox>
      </div>
      <p class="t-desc">{{ L("命中下面「重点」规则的新邮件到了，5 分钟内提醒一次；普通邮件不提醒", "When new mail matches the Highlights rules below, get one alert within 5 minutes. Other mail doesn't alert") }}</p>
    </div>

    <!-- Agent 交来的 -->
    <div class="trig">
      <div class="trig-head">
        <GlassCheckbox
          :model-value="config.triggers.agent_submit.enabled"
          @update:model-value="(v) => emit('patch', { triggers: { agent_submit: { enabled: v as boolean } } })"
        ><span class="t-name">{{ L("Agent 交来的日报", "Digests from Agents") }}</span></GlassCheckbox>
        <GlassCheckbox
          class="push" :model-value="config.triggers.agent_submit.push" :disabled="!config.triggers.agent_submit.enabled"
          @update:model-value="(v) => emit('patch', { triggers: { agent_submit: { push: v as boolean } } })"
        >{{ L("推送到群", "Send to groups") }}</GlassCheckbox>
      </div>
      <p class="t-desc">{{ L("已授权的 Agent 写好日报交给 Wicket 时存档，按这里的设置推送；Agent 拿不到群地址", "When an Agent with access submits a digest to Wicket, it's saved and sent per these settings. Agents never see group URLs") }}</p>
    </div>

    <div class="sched" :class="{ ok: schedule.installed && schedule.loaded }">
      <span class="dot" aria-hidden="true" />
      <span class="s-text">
        <template v-if="scheduleBusy">{{ L("正在设置后台任务…", "Setting up background task…") }}</template>
        <template v-else-if="schedule.installed && schedule.loaded">{{ L("后台任务在运行，每 5 分钟检查一次，关掉 Wicket 也照常出日报", "Background task is running. It checks every 5 minutes and makes digests even when Wicket is closed") }}</template>
        <template v-else-if="schedule.installed">{{ L("后台任务装好了但没在运行", "Background task is installed but not running") }}</template>
        <template v-else>{{ L("后台任务没开，打开「每日日报」或「重点新邮件提醒」会自动开启", "Background task is off. It turns on when you enable Daily digest or Priority mail alerts") }}</template>
      </span>
      <button v-if="!scheduleBusy && schedule.installed && !schedule.loaded" class="btn" @click="emit('fixSchedule')">{{ L("重新开启", "Restart") }}</button>
    </div>
    <div v-report v-if="scheduleError" class="op-err">
      <span class="selectable">{{ scheduleError }}</span>
      <button class="btn" @click="emit('fixSchedule')">{{ L("重试", "Retry") }}</button>
    </div>
  </div>
</template>

<style scoped>
.trig { padding: 10px 0; }
.trig:first-child { padding-top: 0; }
.trig + .trig { border-top: 1px solid var(--hairline); }
.trig-head { display: flex; align-items: center; gap: 12px; }
.trig-head > :first-child { flex: 1; }
.t-name { font-weight: 600; }
.push { font-size: 12px; color: var(--text-2); }
.t-desc { margin: 2px 0 0 24px; color: var(--text-3); font-size: 12px; }
.daily-opts { display: flex; align-items: center; flex-wrap: wrap; gap: 16px; margin: 10px 0 0 24px; }
.time { display: flex; align-items: center; gap: 8px; color: var(--text-2); font-size: 12px; }
.time .field { width: 96px; font-variant-numeric: tabular-nums; }
.days { display: flex; gap: 4px; }
.day {
  width: 28px; height: 28px; border: 0; border-radius: 50%; padding: 0; cursor: pointer; font-size: 12px; font-weight: 500;
  background: var(--btn-fill); box-shadow: var(--btn-shadow); color: var(--text-2);
  transition: background-color var(--dur) ease, color var(--dur) ease, scale var(--dur-spring) var(--ease-spring);
}
.day:hover { color: var(--text); }
.day:active { scale: 0.92; }
.day.on {
  background: var(--btn-gloss), var(--accent-fill); color: var(--text-on-accent);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.28), 0 0 0 0.5px color-mix(in oklab, var(--accent-fill) 70%, black);
}
.sched {
  display: flex; align-items: center; gap: 8px; margin-top: 8px; padding: 8px 10px; border-radius: var(--r-s);
  font-size: 12px; color: var(--text-2); background: color-mix(in oklab, var(--bg) 60%, transparent);
  box-shadow: inset 0 0 0 0.5px var(--hairline);
}
.s-text { flex: 1; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--text-3); flex: none; }
.sched.ok .dot { background: var(--success); box-shadow: 0 0 0 3px color-mix(in srgb, var(--success) 20%, transparent); }
.op-err {
  display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px; margin-top: 8px;
  background: var(--bg-error); color: var(--error); word-break: break-word; font-size: 12px;
}
.op-err span { flex: 1; }
@media (prefers-reduced-motion: reduce) { .day:active { scale: none; } }
</style>
