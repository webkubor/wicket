<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { digest } from "../../api";
import { renderDigestMarkdown } from "../../digestMarkdown";
import type { Digest, DigestAgentOption, DigestHistoryEntry, DigestPushResult, DigestStats } from "../../types";
import { fullTime, relativeTime } from "../../util";
import Icon from "../Icon.vue";
import { L } from "../../i18n";

// 日报看板：最上面是最近一份日报的正文，往前翻历史；生成预览 / 立即生成也在这里。
// 历史里只存了摘要，正文按需用 `digest report` 读回来。
const props = defineProps<{ agents: DigestAgentOption[]; pushReady: boolean; pushHint: string }>();
const emit = defineEmits<{ toast: [message: string]; ran: []; setup: [] }>();

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- 历史 ----------
const history = ref<DigestHistoryEntry[]>([]);
const historyLoading = ref(true);
const historyError = ref("");
async function loadHistory() {
  historyLoading.value = true;
  try {
    history.value = await digest.history(30);
    historyError.value = "";
  } catch (e) {
    historyError.value = errText(e);
  } finally {
    historyLoading.value = false;
  }
}
onMounted(loadHistory);
defineExpose({ reload: loadHistory });

// ---------- 正在看的那一份 ----------
/** 预览不存档，单独放；选中历史时清掉 */
const previewDigest = ref<Digest | null>(null);
const selected = ref(""); // history 里的 file
const body = ref<{ file: string; title: string; markdown: string } | null>(null);
const bodyLoading = ref(false);
const bodyError = ref("");

const entry = computed(() => history.value.find((h) => h.file === selected.value) ?? null);

watch(history, (list) => {
  if (!list.some((h) => h.file === selected.value)) selected.value = list[0]?.file ?? "";
});
watch(selected, async (file) => {
  bodyError.value = "";
  if (!file) {
    body.value = null;
    return;
  }
  if (body.value?.file === file) return;
  bodyLoading.value = true;
  try {
    body.value = await digest.report(file);
  } catch (e) {
    body.value = null;
    bodyError.value = errText(e);
  } finally {
    bodyLoading.value = false;
  }
});

function pick(file: string) {
  previewDigest.value = null;
  selected.value = file;
}

// ---------- 生成 ----------
const busy = ref<"" | "preview" | "run">("");
const opError = ref("");
const lastPush = ref<{ file: string; skipped: string } | null>(null);

async function preview() {
  busy.value = "preview";
  opError.value = "";
  try {
    previewDigest.value = (await digest.preview()).digest;
  } catch (e) {
    opError.value = errText(e);
  } finally {
    busy.value = "";
  }
}

async function runNow() {
  busy.value = "run";
  opError.value = "";
  try {
    const r = await digest.run({ trigger: "manual" });
    const ok = r.pushed.filter((p) => p.ok).length;
    emit("toast", r.pushed.length
      ? L(`已生成，推到 ${ok}/${r.pushed.length} 个群`, `Generated and sent to ${ok}/${r.pushed.length} ${r.pushed.length === 1 ? "group" : "groups"}`)
      : L("已生成并存档", "Generated and saved"));
    emit("ran");
    previewDigest.value = null;
    body.value = null;
    await loadHistory();
    selected.value = history.value[0]?.file ?? "";
    lastPush.value = r.pushed.length ? null : { file: selected.value, skipped: r.push_skipped ?? "" };
  } catch (e) {
    opError.value = errText(e);
  } finally {
    busy.value = "";
  }
}

// ---------- 展示 ----------
const shown = computed(() => {
  if (previewDigest.value) {
    const d = previewDigest.value;
    return { kind: "preview" as const, title: d.title, markdown: d.markdown, by: d.generated_by, stats: d.stats, note: d.note, at: d.generated_at, trigger: "", pushed: [] as DigestPushResult[] };
  }
  const h = entry.value;
  if (!h) return null;
  return { kind: "saved" as const, title: body.value?.title || h.title, markdown: body.value?.file === h.file ? body.value.markdown : "", by: h.generated_by, stats: h.stats, note: h.note, at: h.at, trigger: h.trigger, pushed: h.pushed };
});
const html = computed(() => (shown.value?.markdown ? renderDigestMarkdown(shown.value.markdown) : ""));

const TRIGGER = (): Record<string, string> => ({
  manual: L("手动生成", "Manual"),
  daily: L("每日定时", "Daily"),
  new_mail: L("重点提醒", "Priority alert"),
  agent_submit: L("Agent 交来", "From Agent"),
});
const triggerLabel = (t: string) => TRIGGER()[t] ?? t;
const isAgent = (g: string) => g !== "builtin";
const byLabel = (g: string) =>
  g === "builtin" ? L("内置规则整理", "Built-in rules") : g === "custom" ? L("自定义命令整理", "Custom command") : L(`${props.agents.find((a) => a.id === g)?.label ?? g} 按 skill 整理`, `Written by ${props.agents.find((a) => a.id === g)?.label ?? g} with your skill`);
const shortBy = (g: string) =>
  g === "builtin" ? L("内置规则", "Built-in") : g === "custom" ? L("自定义命令", "Custom") : props.agents.find((a) => a.id === g)?.label ?? g;

const statChips = (s: DigestStats) =>
  [
    { n: s.total, label: L("封新邮件", s.total === 1 ? "new message" : "new messages"), tone: "" },
    { n: s.focus, label: L("条重点", "highlighted"), tone: "accent" },
    { n: s.codes, label: L("个验证码", s.codes === 1 ? "code" : "codes"), tone: "" },
    { n: s.muted, label: L("封略过", "skipped"), tone: "muted" },
  ].filter((c, i) => i === 0 || c.n > 0);
const hasStats = (s: DigestStats) => s.total > 0 || s.focus > 0 || s.codes > 0;

const dayLabel = (iso: string) => {
  const d = new Date(Date.parse(iso));
  const today = new Date();
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const hm = d.toLocaleTimeString(L("zh-CN", "en-US"), { hour: "2-digit", minute: "2-digit", hour12: false });
  if (same(d, today)) return L(`今天 ${hm}`, `Today ${hm}`);
  if (same(d, y)) return L(`昨天 ${hm}`, `Yesterday ${hm}`);
  return L(`${d.getMonth() + 1}月${d.getDate()}日 ${hm}`, `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${hm}`);
};
</script>

<template>
  <div class="board">
    <!-- 还没有任何日报：先讲清楚它是干什么的、怎么开始 -->
    <div v-if="!historyLoading && !historyError && !history.length && !previewDigest" class="intro glass-card">
      <div class="intro-head">
        <Icon name="digest" :size="20" />
        <div>
          <h2>{{ L("每天一页，看完所有邮箱", "One page a day for all your inboxes") }}</h2>
          <p>{{ L("几个邮箱一天几十封信，不用一封封点开。Wicket 把新邮件总结成一页：哪些要你处理、哪些是验证码和通知、哪些可以略过。", "Dozens of messages across several inboxes, and you don't have to open each one. Wicket sums up new mail on one page: what needs you, what's a code or a notice, and what you can skip.") }}</p>
        </div>
      </div>
      <ol class="steps">
        <li>
          <b>{{ L("谁来写", "Who writes it") }}</b>
          <span>{{ L("内置规则直接整理；也可以交给本机的 Claude Code、Codex，按你的「总结 skill」写。Agent 也能通过 Wicket 的 MCP 自己写好交过来。", "Built-in rules work out of the box, or hand it to Claude Code or Codex on this Mac to write with your summary skill. Agents can also write one and hand it in through Wicket's MCP.") }}</span>
        </li>
        <li>
          <b>{{ L("什么时候出", "When") }}</b>
          <span>{{ L("每天定点出一份，重点新邮件到了单独提醒，或者随时点「立即生成」。", "Once a day at a set time, an alert when a priority message lands, or any time with Generate now.") }}</span>
        </li>
        <li>
          <b>{{ L("在哪看", "Where to read it") }}</b>
          <span>{{ L("每份都存在这一页，往前翻得到历史；想在手机上看，就推到飞书或企业微信群。", "Every digest is kept on this page with its history. To read it on your phone, send it to a Feishu/Lark or WeCom group.") }}</span>
        </li>
      </ol>
      <div class="actions">
        <button class="btn primary" :disabled="!!busy" @click="runNow">
          <Icon name="send" :size="14" />{{ busy === "run" ? L("正在生成…", "Generating…") : L("生成第一份日报", "Make your first digest") }}
        </button>
        <button class="btn" :disabled="!!busy" @click="preview">
          <Icon name="eye" :size="14" />{{ busy === "preview" ? L("生成中…", "Generating…") : L("先预览一下", "Preview first") }}
        </button>
        <button class="btn ghost" @click="emit('setup')">{{ L("去设置", "Settings") }}</button>
      </div>
      <div v-report v-if="opError" class="op-err"><span class="selectable">{{ opError }}</span></div>
    </div>

    <template v-else>
      <!-- 顶栏：历史日期 + 操作 -->
      <div class="bar">
        <div class="days" role="tablist" :aria-label="L('日报历史', 'Digest history')">
          <button
            v-if="previewDigest" class="day on" role="tab" aria-selected="true"
          ><span class="d-when">{{ L("预览", "Preview") }}</span><span class="d-sub">{{ L("未存档", "Not saved") }}</span></button>
          <button
            v-for="h in history" :key="h.file + h.at" class="day" role="tab"
            :class="{ on: !previewDigest && h.file === selected }" :aria-selected="!previewDigest && h.file === selected"
            :title="fullTime(h.at)" @click="pick(h.file)"
          >
            <span class="d-when">{{ dayLabel(h.at) }}</span>
            <span class="d-sub"><i v-if="isAgent(h.generated_by)" class="dot" />{{ triggerLabel(h.trigger) }}</span>
          </button>
          <span v-if="historyLoading && !history.length" class="muted">{{ L("正在读取…", "Loading…") }}</span>
        </div>
        <div class="bar-actions">
          <button class="icon" :aria-label="L('刷新历史', 'Refresh history')" :data-tip="L('刷新', 'Refresh')" :disabled="historyLoading" @click="loadHistory">
            <Icon name="refresh" :size="14" />
          </button>
          <button class="btn" :disabled="!!busy" @click="preview">
            <Icon name="eye" :size="14" />{{ busy === "preview" ? L("生成中…", "Generating…") : L("预览", "Preview") }}
          </button>
          <button class="btn primary" :disabled="!!busy" @click="runNow">
            <Icon name="send" :size="14" />{{ busy === "run" ? L("正在生成…", "Generating…") : pushReady ? L("立即生成并推送", "Generate and send") : L("立即生成", "Generate now") }}
          </button>
        </div>
      </div>
      <div v-report v-if="historyError" class="op-err">
        <span class="selectable">{{ historyError }}</span>
        <button class="btn" @click="loadHistory">{{ L("重试", "Retry") }}</button>
      </div>
      <div v-report v-if="opError" class="op-err"><span class="selectable">{{ opError }}</span></div>

      <!-- 正文 -->
      <article v-if="shown" class="paper glass-card" :class="{ dim: !!busy }">
        <header>
          <h2 class="p-title">{{ shown.title }}</h2>
          <div class="p-meta">
            <span class="by" :class="{ agent: isAgent(shown.by) }"><Icon :name="isAgent(shown.by) ? 'command' : 'digest'" :size="12" />{{ byLabel(shown.by) }}</span>
            <span v-if="shown.trigger">{{ triggerLabel(shown.trigger) }}</span>
            <time v-if="shown.at" :datetime="shown.at" :title="fullTime(shown.at)">{{ relativeTime(shown.at) }}</time>
            <span v-if="shown.kind === 'preview'" class="tag">{{ L("预览：不推送、不存档", "Preview: not sent or saved") }}</span>
          </div>
          <div v-if="hasStats(shown.stats)" class="stats">
            <span v-for="c in statChips(shown.stats)" :key="c.label" class="stat" :class="c.tone"><b>{{ c.n }}</b>{{ c.label }}</span>
          </div>
        </header>
        <p v-if="shown.note" class="p-note">{{ shown.note }}</p>
        <div v-report v-if="bodyError && shown.kind === 'saved'" class="op-err"><span class="selectable">{{ bodyError }}</span></div>
        <div v-else-if="!html && bodyLoading" class="muted loading">{{ L("正在读取正文…", "Loading…") }}</div>
        <!-- renderDigestMarkdown 先整体转义再加标签，不认链接和图片 -->
        <div v-else class="md selectable" v-html="html" />
        <footer v-if="shown.kind === 'saved'" class="pushes">
          <template v-if="shown.pushed.length">
            <span class="muted">{{ L("推送：", "Sent to: ") }}</span>
            <span
              v-for="p in shown.pushed" :key="p.channel" class="push" :class="p.ok ? 'ok' : 'bad'"
              :title="p.ok ? L(`已推到 ${p.name}`, `Sent to ${p.name}`) : `${p.name}${L('：', ': ')}${p.detail || L('推送失败', 'Send failed')}`"
            ><Icon :name="p.ok ? 'check' : 'close'" :size="12" />{{ p.name }}</span>
          </template>
          <span v-else class="muted">{{ lastPush?.file === selected && lastPush.skipped ? L(`没有推送：${lastPush.skipped}`, `Not sent: ${lastPush.skipped}`) : pushReady ? L("这份没有推送", "This one wasn't sent") : pushHint }}</span>
        </footer>
      </article>
      <p class="hint muted">
        {{ L(`最近 ${history.length} 份都在这里。`, `Your last ${history.length} digests are here. `) }}<template v-if="history.some((h) => isAgent(h.generated_by))"><i class="dot" />{{ L("标着点的是 Agent 写的。", "A dot means an Agent wrote it.") }}</template>
        <span class="by-list">{{ [...new Set(history.map((h) => shortBy(h.generated_by)))].join(" · ") }}</span>
      </p>
    </template>
  </div>
</template>

<style scoped>
.board { display: flex; flex-direction: column; gap: 12px; }
.muted { color: var(--text-3); font-size: 12px; }
.actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

.intro { border-radius: var(--r-l); padding: 20px; display: flex; flex-direction: column; gap: 16px; }
.intro-head { display: flex; gap: 12px; align-items: flex-start; color: var(--accent); }
.intro-head > div { color: var(--text); }
.intro h2 { margin: 0 0 4px; font-size: 16px; font-weight: 700; }
.intro p { margin: 0; color: var(--text-2); font-size: 13px; line-height: 1.6; }
.steps { margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; counter-reset: s; }
.steps li {
  counter-increment: s; display: flex; flex-direction: column; gap: 4px; padding: 12px; border-radius: var(--radius);
  background: color-mix(in oklab, var(--bg) 60%, transparent); box-shadow: inset 0 0 0 0.5px var(--hairline); font-size: 12px; line-height: 1.55;
}
.steps b::before { content: counter(s) "  "; color: var(--accent); }
.steps b { font-size: 13px; }
.steps span { color: var(--text-2); }
@media (max-width: 720px) { .steps { grid-template-columns: 1fr; } }

.bar { display: flex; align-items: center; gap: 12px; }
.days { flex: 1; min-width: 0; display: flex; gap: 6px; overflow-x: auto; padding: 2px; scrollbar-width: none; }
.day {
  flex: none; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 6px 10px; border-radius: var(--radius);
  border: 0; background: transparent; color: var(--text-2); font: inherit; cursor: pointer; box-shadow: inset 0 0 0 0.5px var(--hairline);
}
.day:hover { background: var(--bg-hover); }
.day.on { background: var(--bg-selected); color: var(--text); box-shadow: none; }
.d-when { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.d-sub { font-size: 11px; color: var(--text-3); display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); margin-right: 4px; vertical-align: middle; }
.d-sub .dot { margin-right: 0; }
.bar-actions { flex: none; display: flex; align-items: center; gap: 6px; }
.bar-actions .icon { width: 28px; height: 28px; }

.paper { border-radius: var(--r-l); padding: 18px 20px; transition: opacity var(--dur) ease; }
.paper.dim { opacity: 0.6; }
.p-title { margin: 0; font-weight: 700; font-size: 16px; }
.p-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; color: var(--text-3); font-size: 12px; margin-top: 4px; }
.by { display: inline-flex; align-items: center; gap: 4px; }
.by.agent { color: var(--accent); }
.tag { --tag-color: var(--warn); }
.stats { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.stat {
  display: inline-flex; align-items: baseline; gap: 4px; padding: 4px 10px; border-radius: 999px; font-size: 12px; color: var(--text-2);
  background: color-mix(in oklab, var(--bg) 60%, transparent); box-shadow: inset 0 0 0 0.5px var(--hairline);
}
.stat b { font-size: 15px; color: var(--text); font-variant-numeric: tabular-nums; }
.stat.accent b { color: var(--accent); }
.stat.muted b { color: var(--text-3); }
.p-note { margin: 12px 0 0; padding: 6px 10px; border-radius: 6px; background: var(--bg-warn); color: var(--warn); font-size: 12px; }
.loading { margin-top: 14px; }
.md { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--hairline); font-size: 13.5px; line-height: 1.75; word-break: break-word; }
.md :deep(p) { margin: 0 0 8px; }
.md :deep(ul) { margin: 0 0 12px; padding-left: 20px; }
.md :deep(li) { margin: 2px 0; }
.md :deep(h4) { margin: 12px 0 4px; font-size: 13.5px; }
.md :deep(strong) { color: var(--text); }
.md :deep(code) { font: 12px var(--mono); padding: 0 4px; border-radius: 4px; background: var(--bg-input); }
.md :deep(> :last-child) { margin-bottom: 0; }
.pushes { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--hairline); }
.push {
  display: inline-flex; align-items: center; gap: 4px; padding: 0 8px; border-radius: 9px; font-size: 11.5px; line-height: 20px;
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.push.ok { color: var(--success); background: color-mix(in srgb, var(--success) 13%, transparent); }
.push.bad { color: var(--error); background: color-mix(in srgb, var(--error) 13%, transparent); }
.hint { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.by-list { margin-left: auto; }
.op-err {
  display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px;
  background: var(--bg-error); color: var(--error); word-break: break-word; font-size: 12px;
}
.op-err span { flex: 1; }
</style>
