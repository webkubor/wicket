<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { digest } from "../api";
import type { Account, DigestConfig, DigestPatch, DigestState } from "../types";
import GlassCheckbox from "./GlassCheckbox.vue";
import Icon from "./Icon.vue";
import DigestChannels from "./digest/DigestChannels.vue";
import DigestTriggers from "./digest/DigestTriggers.vue";
import DigestFocus from "./digest/DigestFocus.vue";
import DigestSummarizer from "./digest/DigestSummarizer.vue";
import DigestSkill from "./digest/DigestSkill.vue";
import DigestRuns from "./digest/DigestRuns.vue";
import { L } from "../i18n";

// 邮件日报：配置推送渠道、触发、重点规则、总结方式，预览和看历史。契约见 docs/digest.md。
// 改设置先改本地（界面立刻跟上），再按顺序排队调 `digest set`，只传改动的那部分；失败就把原话显示在那一块，并重新读一次配置回到真实状态。
const props = defineProps<{ accounts: Account[] }>();
const emit = defineEmits<{ toast: [message: string]; loading: [busy: boolean]; subtitle: [text: string] }>();

type Section = "push" | "triggers" | "focus" | "summarizer" | "skill";

const state = ref<DigestState | null>(null);
const loading = ref(false);
const error = ref("");
const errors = ref<Partial<Record<Section, string>>>({});
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function load() {
  loading.value = true;
  emit("loading", true);
  try {
    state.value = await digest.config();
    error.value = "";
  } catch (e) {
    error.value = errText(e);
  } finally {
    loading.value = false;
    emit("loading", false);
  }
}

// ---------- 保存：乐观更新 + 串行队列 ----------
function merge(target: Record<string, unknown>, patch: Record<string, unknown>) {
  for (const [k, v] of Object.entries(patch)) {
    const cur = target[k];
    if (v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object") {
      merge(cur as Record<string, unknown>, v as Record<string, unknown>);
    } else target[k] = v;
  }
}

let queue: Promise<unknown> = Promise.resolve();
let pending = 0;
const saving = ref(false);

function save(patch: DigestPatch, section: Section) {
  if (!state.value) return;
  merge(state.value.config as unknown as Record<string, unknown>, patch as Record<string, unknown>);
  delete errors.value[section];
  pending++;
  saving.value = true;
  queue = queue.then(async () => {
    try {
      const r = await digest.set(patch);
      // 后面还有排队的改动时不拿这次的结果覆盖，免得界面往回跳
      if (pending === 1 && state.value) state.value.config = r.config;
    } catch (e) {
      errors.value[section] = errText(e);
      await load();
    } finally {
      pending--;
      saving.value = pending > 0;
    }
  });
  if (patch.triggers) queue = queue.then(syncSchedule);
}

// ---------- 后台任务：开了任一触发就装上，全关了就卸掉 ----------
const scheduleBusy = ref(false);
const scheduleError = ref("");
const anyTrigger = (c: DigestConfig) =>
  c.triggers.daily.enabled || c.triggers.new_mail.enabled; // Agent 交来的日报不靠后台任务

async function setSchedule(on: boolean) {
  if (!state.value) return;
  scheduleBusy.value = true;
  scheduleError.value = "";
  try {
    const r = await digest.schedule(on);
    if (r.schedule) state.value.schedule = r.schedule;
    else state.value.schedule = (await digest.config()).schedule;
  } catch (e) {
    scheduleError.value = errText(e);
  } finally {
    scheduleBusy.value = false;
  }
}
async function syncSchedule() {
  const s = state.value;
  if (!s || errors.value.triggers) return;
  const want = anyTrigger(s.config);
  if (want !== s.schedule.installed || (want && !s.schedule.loaded)) await setSchedule(want);
}

// ---------- 渠道变了：重新读配置 ----------
async function onChannelsChanged(message?: string) {
  if (message) emit("toast", message);
  await load();
}

// ---------- 给工具栏的一行说明 ----------
const enabledChannels = computed(() => state.value?.config.channels.filter((c) => c.enabled).length ?? 0);
const pushReady = computed(() => !!state.value?.config.push.enabled && enabledChannels.value > 0);
const pushHint = computed(() => {
  const c = state.value?.config;
  if (!c) return "";
  if (!c.channels.length) return L("还没有推送渠道，只生成、存档", "No push channels yet. Digests are only generated and saved");
  if (!c.push.enabled) return L("推送总开关没开，只生成、存档", "Push is off. Digests are only generated and saved");
  if (!enabledChannels.value) return L("渠道都停用了，只生成、存档", "All channels are off. Digests are only generated and saved");
  return "";
});
const subtitle = computed(() => {
  const c = state.value?.config;
  if (!c) return L("把新邮件总结成日报，推到飞书或企业微信群", "Summarize new mail into a daily digest and send it to Feishu/Lark or WeCom groups");
  const d = c.triggers.daily;
  const days = [...d.weekdays].sort().join(",");
  const when = days === "1,2,3,4,5,6,7" ? L("每天", "Every day") : days === "1,2,3,4,5" ? L("工作日", "Weekdays") : L("每周几天", "Some days");
  const parts = [d.enabled ? L(`${when} ${d.time} 出日报`, `${when} at ${d.time}`) : L("每日日报没开", "Daily digest off")];
  const n = enabledChannels.value;
  parts.push(pushReady.value ? L(`推到 ${n} 个群`, `Sends to ${n} ${n === 1 ? "group" : "groups"}`) : L("不推送", "No push"));
  return parts.join(" · ");
});
watch(subtitle, (s) => emit("subtitle", s), { immediate: true });

// ---------- 设置：一行一项，摘要说清现在是什么状态 ----------
const openRow = ref("");
function onToggle(id: string, e: Event) {
  const open = (e.target as HTMLDetailsElement).open;
  if (open) openRow.value = id;
  else if (openRow.value === id) openRow.value = "";
}
const setupRef = ref<HTMLElement>();
const scrollRef = ref<HTMLElement>();
function openSetup() {
  if (!openRow.value) openRow.value = "summarizer";
  setupRef.value?.scrollIntoView({ behavior: "smooth", block: "start" });
}
const rows = computed(() => {
  const c = state.value?.config;
  if (!c) return [];
  const d = c.triggers.daily;
  const days = [...d.weekdays].sort().join(",");
  const when = days === "1,2,3,4,5,6,7" ? L("每天", "Every day") : days === "1,2,3,4,5" ? L("工作日", "Weekdays") : L("每周几天", "Some days");
  const trig = [
    d.enabled ? L(`${when} ${d.time}`, `${when} ${d.time}`) : L("不定时", "No daily time"),
    c.triggers.new_mail.enabled ? L("重点邮件即时提醒", "Alerts for priority mail") : "",
    c.triggers.agent_submit.enabled ? L("接收 Agent 交来的", "Accepts Agent digests") : "",
  ].filter(Boolean).join(" · ");
  const f = c.focus;
  const focusSum = [
    f.vip_senders.length ? L(`${f.vip_senders.length} 个重要发件人`, `${f.vip_senders.length} VIP ${f.vip_senders.length === 1 ? "sender" : "senders"}`) : "",
    f.keywords.length ? L(`${f.keywords.length} 个关键词`, `${f.keywords.length} ${f.keywords.length === 1 ? "keyword" : "keywords"}`) : "",
    f.mute_senders.length ? L(`略过 ${f.mute_senders.length} 个发件人`, `${f.mute_senders.length} muted`) : "",
  ].filter(Boolean).join(" · ");
  const s = c.summarizer;
  const agent = state.value?.agents.find((a) => a.id === s.agent);
  const sumBy = s.mode !== "agent" ? L("内置规则", "Built-in rules")
    : s.agent === "custom" ? L("自定义命令", "Custom command")
      : L(`${agent?.label ?? s.agent} 按 skill 写`, `${agent?.label ?? s.agent} writes it with your skill`);
  const skillSrc = state.value?.skill?.source;
  return [
    { id: "push", name: L("推送到群", "Send to groups"), summary: pushReady.value ? L(`推到 ${enabledChannels.value} 个群`, `To ${enabledChannels.value} ${enabledChannels.value === 1 ? "group" : "groups"}`) : pushHint.value, off: !pushReady.value },
    { id: "triggers", name: L("什么时候出", "When"), summary: trig, off: !d.enabled && !c.triggers.new_mail.enabled && !c.triggers.agent_submit.enabled },
    { id: "focus", name: L("重点", "Highlights"), summary: focusSum || L("还没设，按默认规则挑", "Not set. Default rules pick them"), off: !focusSum },
    { id: "summarizer", name: L("谁来写", "Who writes it"), summary: sumBy, off: false },
    { id: "skill", name: L("总结 skill", "Summary skill"), summary: skillSrc === "custom" ? L("用你改过的写法", "Your edited version") : L("默认写法，可以改成你要的格式", "Default. Edit it to your format"), off: false },
  ];
});

let skillRef: InstanceType<typeof DigestSkill> | null = null;
// 在 v-for 里，字符串 ref 会变成数组，用函数 ref 存唯一那一个
const setSkillRef = (el: unknown) => { skillRef = el as InstanceType<typeof DigestSkill> | null; };
const runsRef = ref<InstanceType<typeof DigestRuns>>();
function refresh() {
  load();
  skillRef?.reload();
  runsRef.value?.reload();
}

onMounted(load);
defineExpose({ refresh });
</script>

<template>
  <section class="digest" :aria-label="L('邮件日报', 'Daily digest')">
    <div v-if="!state && loading" class="state"><div class="spinner" />{{ L("正在读取日报设置…", "Loading digest settings…") }}</div>
    <div v-else-if="!state && error" class="state">
      <div v-report class="err">{{ error }}</div>
      <button class="btn" @click="load">{{ L("重试", "Retry") }}</button>
    </div>

    <div v-else-if="state" ref="scrollRef" class="scroll">
      <div v-if="error" class="warn">
        <span class="selectable">{{ L("刷新失败，下面是上次读到的设置：", "Refresh failed. Showing the last loaded settings: ") }}{{ error }}</span>
        <button class="btn" @click="load">{{ L("重试", "Retry") }}</button>
      </div>

      <!-- 先给结果：最近的日报和历史 -->
      <section class="block">
        <DigestRuns
          ref="runsRef" :agents="state.agents" :push-ready="pushReady" :push-hint="pushHint"
          @toast="(m) => emit('toast', m)" @ran="load" @setup="openSetup"
        />
      </section>

      <!-- 设置收成一行一项，想改哪项展开哪项 -->
      <section ref="setupRef" class="block">
        <h2>{{ L("设置", "Settings") }}</h2>
        <div class="settings glass-card">
          <details v-for="row in rows" :key="row.id" class="row" :open="openRow === row.id" @toggle="onToggle(row.id, $event)">
            <summary>
              <span class="r-name">{{ row.name }}</span>
              <span class="r-sum" :class="{ off: row.off }">{{ row.summary }}</span>
              <span v-if="errors[row.id as Section]" class="r-err">{{ L("保存失败", "Not saved") }}</span>
              <Icon name="chevron" :size="14" class="chev" />
            </summary>
            <div class="r-body">
              <template v-if="row.id === 'push'">
                <DigestChannels :channels="state.config.channels" @changed="onChannelsChanged" />
                <div class="switch-line">
                  <GlassCheckbox
                    :model-value="state.config.push.enabled" :disabled="!state.config.channels.length && !state.config.push.enabled"
                    @update:model-value="(v) => save({ push: { enabled: v as boolean } }, 'push')"
                  ><span class="sw-name">{{ L("推送到群", "Send to groups") }}</span></GlassCheckbox>
                  <span class="sw-desc">
                    <template v-if="!state.config.channels.length">{{ L("先在上面加一个群机器人", "Add a group bot above first") }}</template>
                    <template v-else-if="!state.config.push.enabled">{{ L("总开关，关着时日报只生成、存档，哪儿也不推", "Master switch. When off, digests are only generated and saved, never sent") }}</template>
                    <template v-else-if="enabledChannels">{{ L(`日报和提醒会推到 ${enabledChannels} 个群；每种触发还可以单独关`, `Digests and alerts go to ${enabledChannels} ${enabledChannels === 1 ? "group" : "groups"}. You can also turn off each trigger`) }}</template>
                    <template v-else>{{ L("渠道都停用了，启用一个才会推", "All channels are off. Turn one on to send") }}</template>
                  </span>
                </div>
              </template>
              <DigestTriggers
                v-else-if="row.id === 'triggers'"
                :config="state.config" :schedule="state.schedule" :schedule-busy="scheduleBusy" :schedule-error="scheduleError"
                @patch="(p) => save(p, 'triggers')" @fix-schedule="setSchedule(anyTrigger(state.config))"
              />
              <DigestFocus v-else-if="row.id === 'focus'" :config="state.config" :accounts="props.accounts" @patch="(p) => save(p, 'focus')" />
              <DigestSummarizer v-else-if="row.id === 'summarizer'" :config="state.config" :agents="state.agents" @patch="(p) => save(p, 'summarizer')" />
              <DigestSkill v-else-if="row.id === 'skill'" :ref="setSkillRef" @toast="(m) => emit('toast', m)" @changed="load" />
              <div v-report v-if="errors[row.id as Section]" class="op-err"><span class="selectable">{{ errors[row.id as Section] }}</span></div>
            </div>
          </details>
        </div>
      </section>
      <p class="saving" aria-live="polite">{{ saving ? L("正在保存…", "Saving…") : "" }}</p>
    </div>
  </section>
</template>

<style scoped>
.digest { grid-row: 2; grid-column: 2 / span 2; min-width: 0; display: flex; flex-direction: column; min-height: 0; }
.scroll { flex: 1; overflow-y: auto; min-height: 0; padding: 8px 32px 40px; }
.scroll > * { max-width: 760px; margin-left: auto; margin-right: auto; }
.warn {
  display: flex; align-items: center; gap: 10px; margin-top: 8px; padding: 8px 12px; border-radius: var(--radius);
  background: var(--bg-warn); color: var(--warn); font-size: 12px; word-break: break-word;
}
.warn span { flex: 1; }
.block { margin-top: 20px; }
.block:first-of-type { margin-top: 12px; }
h2 { margin: 0 0 10px; font-size: 13px; font-weight: 600; }
.settings { border-radius: var(--r-l); padding: 0 4px; }
.row + .row { border-top: 1px solid var(--hairline); }
.row > summary {
  display: flex; align-items: center; gap: 12px; padding: 12px; cursor: pointer; list-style: none; border-radius: var(--radius);
}
.row > summary::-webkit-details-marker { display: none; }
.row > summary:hover { background: var(--bg-hover); }
.row > summary:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.r-name { flex: none; width: 96px; font-weight: 600; font-size: 13px; }
.r-sum { flex: 1; min-width: 0; color: var(--text-2); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.r-sum.off { color: var(--text-3); }
.r-err { flex: none; color: var(--error); font-size: 12px; }
.chev { flex: none; color: var(--text-3); transform: rotate(-90deg); transition: transform var(--dur) ease; }
.row[open] .chev { transform: none; }
.r-body { padding: 4px 12px 16px; }
.switch-line { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 16px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--hairline); }
.sw-name { font-weight: 600; }
.sw-desc { flex: 1; color: var(--text-3); font-size: 12px; min-width: 200px; }
.op-err {
  display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px; margin-top: 10px;
  background: var(--bg-error); color: var(--error); word-break: break-word; font-size: 12px;
}
.op-err span { flex: 1; }
.saving { position: sticky; bottom: 0; margin: 12px auto 0; height: 16px; font-size: 11.5px; color: var(--text-3); text-align: center; }
</style>
