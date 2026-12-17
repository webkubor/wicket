<script setup lang="ts">
import { reactive, ref } from "vue";
import { gate } from "../api";
import { useOps } from "../gateOps";
import { L } from "../i18n";
import type { Account, Alias, GateAgents as GateAgentsData, GateAudit, GateStatus } from "../types";
import GateAgents from "./GateAgents.vue";
import GlassSelect from "./GlassSelect.vue";
import { sparkle } from "../fx/sparkle";
import { hasAddr } from "../redact";
import {
  accountsLabel, actionsLabel, decisionLabel, expiresIn, filterLabel, fullTime, hourChoices, hoursLabel,
  relativeTime, toolLabel,
} from "../util";

const props = defineProps<{
  status: GateStatus | null; loading: boolean; error: string;
  /** 本机 Agent 探测（gate agents） */
  agents: GateAgentsData | null; agentsError: string; agentsLoading: boolean; accounts: Account[];
  /** 已知的转发地址：直接授权时给「收件地址」做候选 */
  aliases: Alias[];
}>();
const emit = defineEmits<{ refresh: []; changed: [message: string]; refreshAgents: [] }>();

const requestsEl = ref<HTMLElement>();
const showRequests = () => requestsEl.value?.scrollIntoView({ behavior: "smooth", block: "start" });

const { of, run, dismiss } = useOps();

// ---------- 待批申请 ----------
const hours = reactive<Record<string, number>>({});
const pickHours = (id: string, requested: number) => hours[id] ?? requested;

function approve(id: string, agent: string, requested: number) {
  const h = pickHours(id, requested);
  run(id, L("批准中…", "Approving…"), () => gate.approve(id, h === requested ? undefined : h),
    () => {
      sparkle();
      emit("changed", L(`已允许 ${agent}，${hoursLabel(h)}后自动失效`, `Approved ${agent}. Expires in ${hoursLabel(h)}`));
    });
}
function deny(id: string, agent: string) {
  run(id, L("拒绝中…", "Denying…"), () => gate.deny(id), () => emit("changed", L(`已拒绝 ${agent} 的申请`, `Denied ${agent}'s request`)));
}

// ---------- 待发草稿：发送要点两次 ----------
const confirming = ref("");
function send(id: string, to: string) {
  if (confirming.value !== id) {
    confirming.value = id;
    return;
  }
  run(id, L("发送中…", "Sending…"), () => gate.sendDraft(id), () => {
    confirming.value = "";
    emit("changed", L(`已发送给 ${to}`, `Sent to ${to}`));
  });
}
function reject(id: string) {
  if (confirming.value === id) confirming.value = "";
  run(id, L("处理中…", "Working…"), () => gate.rejectDraft(id), () => emit("changed", L("这份草稿不会发出", "This draft won't be sent")));
}

// ---------- 已发送：哪天、哪个 Agent、发了什么 ----------
const openSent = ref("");
const sentByLabel = (d: { agent: string; sent_by?: string }) =>
  !d.sent_by || d.sent_by === "user" ? L("你确认后发出", "Sent after your review") : L(`${d.sent_by} 直接发出`, `Sent directly by ${d.sent_by}`);

// ---------- 生效中的授权 ----------
function revoke(id: string, agent: string) {
  run(id, L("撤销中…", "Revoking…"), () => gate.revoke(id), () => emit("changed", L(`已收回 ${agent} 的这项权限`, `Revoked this access for ${agent}`)));
}

// ---------- 审计记录：默认用 status 里最近 50 条，可再拉 200 条 ----------
const more = ref<GateAudit[] | null>(null);
const auditBusy = ref(false);
const auditError = ref("");
async function loadMore() {
  auditBusy.value = true;
  auditError.value = "";
  try {
    more.value = await gate.audit(200);
  } catch (e) {
    auditError.value = e instanceof Error ? e.message : String(e);
  } finally {
    auditBusy.value = false;
  }
}
const auditRows = () => more.value ?? props.status?.audit ?? [];
</script>

<template>
  <section class="gate" :aria-label="L('Agent 授权', 'Agent access')">

    <div v-if="!status && loading" class="state"><div class="spinner" />{{ L("正在读取授权状态…", "Loading access status…") }}</div>
    <div v-else-if="!status && error" class="state">
      <div v-report class="err">{{ error }}</div>
      <button class="btn" @click="emit('refresh')">{{ L("重试", "Retry") }}</button>
    </div>

    <div v-else-if="status" class="scroll">
      <div v-if="error" class="warn">
        <span class="selectable">{{ L("刷新失败，下面是上次读到的内容：", "Refresh failed. Showing the last loaded data: ") }}{{ error }}</span>
        <button class="btn" @click="emit('refresh')">{{ L("重试", "Retry") }}</button>
      </div>

      <GateAgents
        :data="agents" :error="agentsError" :loading="agentsLoading" :accounts="accounts" :aliases="aliases"
        @changed="(m: string) => emit('changed', m)" @refresh="emit('refreshAgents')" @show-requests="showRequests"
      />

      <!-- 待批申请 -->
      <section ref="requestsEl" class="block">
        <h2>{{ L("等你批准", "Waiting for approval") }} <span v-if="status.requests.length" class="num">{{ status.requests.length }}</span></h2>
        <div v-if="!status.requests.length" class="empty glass-card">{{ L("没有等你批准的申请", "No requests waiting for approval") }}</div>
        <article v-for="r in status.requests" :key="r.id" class="card glass-card">
          <div class="line1">
            <span class="agent">{{ r.agent }}</span>
            <span class="muted">{{ L("想要", "requests") }}</span>
            <span class="what">{{ actionsLabel(r.actions) }}</span>
            <time :datetime="r.created" :title="fullTime(r.created)">{{ relativeTime(r.created) }}</time>
          </div>
          <dl class="kv selectable">
            <dt>{{ L("账号", "Account") }}</dt><dd><span v-redact="hasAddr(accountsLabel(r.accounts))">{{ accountsLabel(r.accounts) }}</span></dd>
            <template v-if="filterLabel(r.filter)"><dt>{{ L("范围", "Scope") }}</dt><dd><span v-redact="hasAddr(filterLabel(r.filter))">{{ L(`只看${filterLabel(r.filter)}的邮件`, `Only mail where ${filterLabel(r.filter)}`) }}</span></dd></template>
            <dt>{{ L("理由", "Reason") }}</dt><dd>{{ r.reason || L("（没写理由）", "(No reason given)") }}</dd>
            <dt>{{ L("时长", "Duration") }}</dt><dd>{{ hoursLabel(r.hours) }}</dd>
          </dl>
          <div v-report v-if="of(r.id).error" class="op-err">
            <span class="selectable">{{ of(r.id).error }}</span>
            <button class="btn" @click="of(r.id).retry?.()">{{ L("重试", "Retry") }}</button>
            <button class="btn plain" @click="dismiss(r.id)">{{ L("关闭", "Dismiss") }}</button>
          </div>
          <footer>
            <label class="hours">{{ L("允许", "Allow for") }}
              <GlassSelect
                :model-value="pickHours(r.id, r.hours)" :options="hourChoices(r.hours)" :aria-label="L('允许时长', 'Access duration')"
                :disabled="!!of(r.id).busy" @update:model-value="(v: number) => (hours[r.id] = v)"
              />
            </label>
            <span class="spacer" />
            <button class="btn" :disabled="!!of(r.id).busy" @click="deny(r.id, r.agent)">{{ L("拒绝", "Deny") }}</button>
            <button class="btn primary" :disabled="!!of(r.id).busy" @click="approve(r.id, r.agent, r.hours)">
              {{ of(r.id).busy || L("批准", "Approve") }}
            </button>
          </footer>
        </article>
      </section>

      <!-- 待发草稿 -->
      <section class="block">
        <h2>{{ L("等你确认发送的信", "Drafts waiting to send") }} <span v-if="status.drafts.length" class="num">{{ status.drafts.length }}</span></h2>
        <div v-if="!status.drafts.length" class="empty glass-card">{{ L("Agent 写的信都处理完了", "No Agent drafts left to review") }}</div>
        <article v-for="d in status.drafts" :key="d.id" class="card glass-card" :class="{ arming: confirming === d.id }">
          <div class="line1">
            <span class="agent">{{ d.agent }}</span>
            <span class="muted">{{ L("写了一封信", "wrote a draft") }}</span>
            <time :datetime="d.created" :title="fullTime(d.created)">{{ relativeTime(d.created) }}</time>
          </div>
          <dl class="kv selectable">
            <dt>{{ L("发件人", "From") }}</dt><dd><span v-redact="hasAddr(d.from)">{{ d.from }}</span></dd>
            <dt>{{ L("收件人", "To") }}</dt><dd><span v-redact="hasAddr(d.to)">{{ d.to }}</span></dd>
            <template v-if="d.cc"><dt>{{ L("抄送", "Cc") }}</dt><dd><span v-redact="hasAddr(d.cc)">{{ d.cc }}</span></dd></template>
            <dt>{{ L("主题", "Subject") }}</dt><dd>{{ d.subject || L("（无主题）", "(No subject)") }}</dd>
          </dl>
          <pre class="body selectable">{{ d.body || L("（正文为空）", "(Empty body)") }}</pre>
          <div v-report v-if="of(d.id).error" class="op-err">
            <span class="selectable">{{ of(d.id).error }}</span>
            <button class="btn" @click="of(d.id).retry?.()">{{ L("重试", "Retry") }}</button>
            <button class="btn plain" @click="dismiss(d.id)">{{ L("关闭", "Dismiss") }}</button>
          </div>
          <footer>
            <span v-if="confirming === d.id" class="hint warn-text">{{ L("再点一次「确认发送」，这封信会立即发出", "Click “Confirm send” again to send it now") }}</span>
            <span v-else class="hint">{{ L("看过内容再发送", "Review before sending") }}</span>
            <button v-if="confirming === d.id" class="btn" :disabled="!!of(d.id).busy" @click="confirming = ''">{{ L("返回", "Back") }}</button>
            <button v-else class="btn" :disabled="!!of(d.id).busy" @click="reject(d.id)">{{ L("不发", "Don't send") }}</button>
            <button class="btn primary" :disabled="!!of(d.id).busy" @click="send(d.id, d.to)">
              {{ of(d.id).busy || (confirming === d.id ? L("确认发送", "Confirm send") : L("发送", "Send")) }}
            </button>
          </footer>
        </article>
      </section>

      <!-- 已发送 -->
      <section class="block">
        <h2>{{ L("已发送", "Sent") }} <span class="muted">{{ L("Agent 写的、已经发出的信", "Mail written by Agents that has gone out") }}</span></h2>
        <div v-if="!status.sent?.length" class="empty glass-card">{{ L("还没有 Agent 写的信发出过", "No Agent mail has been sent yet") }}</div>
        <div v-else class="sent glass-card">
          <div v-for="d in status.sent" :key="d.id" class="sent-row" :class="{ open: openSent === d.id }">
            <button class="sent-head" :aria-expanded="openSent === d.id" @click="openSent = openSent === d.id ? '' : d.id">
              <time class="t" :datetime="d.decided ?? d.created" :title="fullTime(d.decided ?? d.created)">{{ fullTime(d.decided ?? d.created) }}</time>
              <span class="agent">{{ d.agent }}</span>
              <span class="subj">{{ d.subject || L("（无主题）", "(No subject)") }}</span>
              <span class="to"><span v-redact="hasAddr(d.to)">{{ d.to }}</span></span>
            </button>
            <div v-if="openSent === d.id" class="sent-body">
              <dl class="kv selectable">
                <dt>{{ L("发件人", "From") }}</dt><dd><span v-redact="hasAddr(d.from)">{{ d.from }}</span></dd>
                <dt>{{ L("收件人", "To") }}</dt><dd><span v-redact="hasAddr(d.to)">{{ d.to }}</span></dd>
                <template v-if="d.cc"><dt>{{ L("抄送", "Cc") }}</dt><dd><span v-redact="hasAddr(d.cc)">{{ d.cc }}</span></dd></template>
                <dt>{{ L("怎么发的", "How") }}</dt><dd>{{ sentByLabel(d) }}</dd>
              </dl>
              <pre class="body selectable">{{ d.body || L("（正文为空）", "(Empty body)") }}</pre>
            </div>
          </div>
        </div>
      </section>

      <!-- 生效中的授权 -->
      <section class="block">
        <h2>{{ L("正在生效的权限", "Active access") }}</h2>
        <div v-if="!status.grants.length" class="empty glass-card">{{ L("现在没有 Agent 能读写你的邮件", "No Agent can read or send your mail right now") }}</div>
        <div v-else class="grants glass-card">
          <div v-for="g in status.grants" :key="g.id" class="grant">
            <div class="g-main">
              <div class="g-line"><span class="agent">{{ g.agent }}</span><span class="what">{{ actionsLabel(g.actions) }}</span></div>
              <div class="g-sub selectable">
                <span v-redact="hasAddr(accountsLabel(g.accounts))">{{ accountsLabel(g.accounts) }}</span><template v-if="filterLabel(g.filter)"> · <span v-redact="hasAddr(filterLabel(g.filter))">{{ L(`只看${filterLabel(g.filter)}的邮件`, `Only mail where ${filterLabel(g.filter)}`) }}</span></template>
              </div>
              <div v-report v-if="of(g.id).error" class="op-err">
                <span class="selectable">{{ of(g.id).error }}</span>
                <button class="btn" @click="of(g.id).retry?.()">{{ L("重试", "Retry") }}</button>
              </div>
            </div>
            <time class="exp" :datetime="g.expires" :title="fullTime(g.expires)">{{ expiresIn(g.expires) }}</time>
            <button class="btn" :disabled="!!of(g.id).busy" @click="revoke(g.id, g.agent)">{{ of(g.id).busy || L("撤销", "Revoke") }}</button>
          </div>
        </div>
      </section>

      <!-- 审计记录 -->
      <details class="block audit">
        <summary><h2>{{ L("Agent 做过什么", "Agent activity") }}</h2><span class="muted">{{ L("每次读写、被拦下、等你批的记录", "Every read, send, block and pending request") }}</span></summary>
        <div v-if="!auditRows().length" class="empty">{{ L("还没有记录", "No activity yet") }}</div>
        <table v-else class="selectable">
          <thead><tr><th>{{ L("时间", "Time") }}</th><th>Agent</th><th>{{ L("做了什么", "Action") }}</th><th>{{ L("账号", "Account") }}</th><th>{{ L("结果", "Result") }}</th><th>{{ L("说明", "Details") }}</th></tr></thead>
          <tbody>
            <tr v-for="(a, i) in auditRows()" :key="`${a.ts}-${i}`">
              <td class="t" :title="fullTime(a.ts)">{{ relativeTime(a.ts) }}</td>
              <td>{{ a.agent }}</td>
              <td>{{ toolLabel(a.tool) }}</td>
              <td class="acct"><span v-redact="hasAddr(a.account)">{{ a.account === "*" ? L("全部账号", "All accounts") : a.account || "—" }}</span></td>
              <td><span class="decision" :class="a.decision">{{ decisionLabel(a.decision) }}</span></td>
              <td class="detail"><span v-redact="hasAddr(a.detail)">{{ a.detail || "—" }}</span></td>
            </tr>
          </tbody>
        </table>
        <div class="audit-foot">
          <span v-report v-if="auditError" class="err selectable">{{ auditError }}</span>
          <button v-if="auditError" class="btn" @click="loadMore">{{ L("重试", "Retry") }}</button>
          <button v-else-if="!more" class="btn" :disabled="auditBusy" @click="loadMore">
            {{ auditBusy ? L("读取中…", "Loading…") : L("看更早的记录", "Show older activity") }}
          </button>
          <span v-else class="muted">{{ L(`最近 ${more.length} 条`, `Latest ${more.length} ${more.length === 1 ? "entry" : "entries"}`) }}</span>
        </div>
      </details>
    </div>
  </section>
</template>

<style scoped>
.gate { grid-row: 2; grid-column: 2 / span 2; min-width: 0; display: flex; flex-direction: column; min-height: 0; }
.scroll { flex: 1; overflow-y: auto; min-height: 0; padding: 8px 32px 40px; }
.scroll > * { max-width: 820px; margin-left: auto; margin-right: auto; }
.warn {
  display: flex; align-items: center; gap: 10px; margin-top: 8px; padding: 8px 12px; border-radius: var(--radius);
  background: var(--bg-warn); color: var(--warn); font-size: 12px; word-break: break-word;
}
.warn span { flex: 1; }
.block { margin-top: 24px; }
h2 { margin: 0 0 12px; font-size: 13px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.num {
  min-width: 18px; padding: 0 6px; border-radius: 9px; background: var(--accent-fill); color: var(--text-on-accent);
  font-size: 11px; line-height: 18px; text-align: center; font-variant-numeric: tabular-nums;
}
.empty { color: var(--text-3); padding: 12px 16px; border-radius: var(--r-l); }
.card {
  border-radius: var(--r-l);
  padding: 16px; display: flex; flex-direction: column; gap: 12px; margin-bottom: 12px;
}
.card.arming, .card.arming:hover { box-shadow: inset 0 0 0 1.5px var(--warn), var(--glass-card-shadow); }
.line1 { display: flex; align-items: baseline; gap: 6px; }
.agent { font-weight: 700; }
.what { font-weight: 600; color: var(--accent); }
.muted { color: var(--text-3); font-size: 12px; font-weight: 400; }
.line1 time { margin-left: auto; font-size: 11.5px; color: var(--text-3); }
.kv { display: grid; grid-template-columns: minmax(52px, max-content) 1fr; gap: 4px 10px; margin: 0; }
dt { color: var(--text-2); text-align: right; }
dd { margin: 0; word-break: break-word; }
.body {
  margin: 0; padding: 12px; border-radius: var(--r-s); background: color-mix(in oklab, var(--bg) 70%, transparent);
  box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.06), inset 0 0 0 0.5px var(--hairline);
  white-space: pre-wrap; word-break: break-word; font: 13px/1.6 var(--font); max-height: 280px; overflow: auto;
}
footer { display: flex; align-items: center; gap: 8px; }
.spacer, .hint { flex: 1; }
.hint { color: var(--text-3); font-size: 12px; }
.warn-text { color: var(--warn); font-weight: 600; }
.hours { display: flex; align-items: center; gap: 6px; color: var(--text-2); }
.hours :deep(.gselect) { width: auto; }
.op-err {
  display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px;
  background: var(--bg-error); color: var(--error); word-break: break-word;
}
.op-err span { flex: 1; }
button.btn.plain { border-color: transparent; background: transparent; }

.sent { border-radius: var(--r-l); }
.sent-row + .sent-row { border-top: 1px solid var(--hairline); }
.sent-head {
  all: unset; box-sizing: border-box; width: 100%; cursor: pointer; display: grid;
  grid-template-columns: max-content max-content 1fr minmax(0, 220px); gap: 12px; align-items: baseline; padding: 10px 16px;
}
.sent-head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: var(--r-l); }
.sent-head .t { color: var(--text-2); font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sent-head .subj { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sent-head .to { color: var(--text-2); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; }
.sent-body { display: flex; flex-direction: column; gap: 10px; padding: 0 16px 14px; }
.grants { border-radius: var(--r-l); }
.grant { display: flex; align-items: center; gap: 12px; padding: 12px 16px; }
.grant + .grant { border-top: 1px solid var(--hairline); }
.g-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.g-line { display: flex; gap: 8px; align-items: baseline; }
.g-sub { color: var(--text-2); font-size: 12px; word-break: break-word; }
.exp { color: var(--text-2); font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }

.audit summary { cursor: pointer; display: flex; align-items: baseline; gap: 8px; list-style: none; }
.audit summary::-webkit-details-marker { display: none; }
.audit summary h2 { margin: 0; }
.audit summary h2::before { content: "▸"; color: var(--text-2); font-size: 13px; display: inline-block; width: 12px; }
.audit[open] summary h2::before { content: "▾"; }
.audit[open] summary { margin-bottom: 8px; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th { text-align: left; font-weight: 600; color: var(--text-3); padding: 4px 8px; border-bottom: 1px solid var(--hairline); }
td { padding: 6px 8px; border-bottom: 1px solid var(--hairline); vertical-align: top; }
td.t { white-space: nowrap; color: var(--text-2); }
td.acct { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
td.detail { color: var(--text-2); word-break: break-word; }
.decision { display: inline-block; padding: 0 6px; border-radius: 4px; font-size: 11px; line-height: 17px; white-space: nowrap; }
.decision.allow { color: var(--success); background: color-mix(in srgb, var(--success) 14%, transparent); }
.decision.deny { color: var(--error); background: color-mix(in srgb, var(--error) 14%, transparent); }
.decision.pending { color: var(--warn); background: color-mix(in srgb, var(--warn) 16%, transparent); }
.decision.error { color: var(--tag-1); background: color-mix(in srgb, var(--tag-1) 14%, transparent); }
.audit-foot { display: flex; align-items: center; gap: 8px; padding-top: 8px; }
.audit-foot .err { color: var(--error); flex: 1; word-break: break-word; }
</style>
