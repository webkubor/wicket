<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { gate } from "../api";
import { useOps } from "../gateOps";
import type { Account, GateAgents, GateRequest } from "../types";
import ProviderLogo from "./ProviderLogo.vue";
import AgentLogo from "./AgentLogo.vue";
import GlassSelect from "./GlassSelect.vue";
import { sparkle } from "../fx/sparkle";
import { actionsLabel, filterLabel, hourChoices, hoursLabel } from "../util";
import { hasAddr } from "../redact";
import { L, isEn } from "../i18n";

// 一次只弹一条；App 维护队列，处理完或点「稍后处理」后换下一条。
const props = defineProps<{ request: GateRequest; remaining: number; accounts: Account[]; agents?: GateAgents | null }>();
const emit = defineEmits<{ done: [message: string]; later: []; laterAll: [] }>();

const { of, run } = useOps();
const hours = ref(props.request.hours);
const dialog = ref<HTMLDialogElement>();
const denyBtn = ref<HTMLButtonElement>();

watch(() => props.request.id, () => (hours.value = props.request.hours));

const op = computed(() => of(props.request.id));
const scope = computed(() => filterLabel(props.request.filter));
/** 申请涉及的账号，带上服务商标识；"*" 是全部账号 */
const asked = computed(() =>
  props.request.accounts.includes("*")
    ? props.accounts
    : props.request.accounts.map((k) => props.accounts.find((a) => a.key === k) ?? ({ key: k, email: k, provider: "" } as Account)),
);

/** 申请用的名字可以和 Agent 的 id 不一样（agent_names 列了它用的所有名字）：先对上已知 Agent，再取图标 */
const iconId = computed(() => {
  const all = [...(props.agents?.agents ?? []), ...(props.agents?.others ?? [])];
  return all.find((a) => a.agent_names.includes(props.request.agent))?.id ?? props.request.agent;
});

function approve() {
  const r = props.request;
  const h = hours.value;
  run(r.id, L("批准中…", "Approving…"), () => gate.approve(r.id, h === r.hours ? undefined : h),
    () => {
      sparkle();
      emit("done", L(`已允许 ${r.agent}，${hoursLabel(h)}后自动失效`, `Approved ${r.agent}. Expires in ${hoursLabel(h)}`));
    });
}
function deny() {
  const r = props.request;
  run(r.id, L("拒绝中…", "Denying…"), () => gate.deny(r.id), () => emit("done", L(`已拒绝 ${r.agent} 的申请`, `Denied ${r.agent}'s request`)));
}

onMounted(async () => {
  dialog.value?.showModal();
  await nextTick();
  denyBtn.value?.focus(); // 默认焦点放在不放权的按钮上，误按回车不会放行
});
</script>

<template>
  <dialog ref="dialog" class="sheet approval flow-rim" aria-labelledby="approval-title" @cancel.prevent="emit('later')">
    <header>
      <h2 id="approval-title">{{ L("有 Agent 想读写你的邮件", "An Agent wants access to your mail") }}</h2>
      <span v-if="remaining > 0" class="queue">{{ L(`后面还有 ${remaining} 条`, `${remaining} more waiting`) }}</span>
    </header>
    <div class="body">
      <div class="asker">
        <AgentLogo :id="iconId" :label="request.agent" :size="36" class="asker-logo" />
        <p class="ask selectable">
          <template v-if="isEn"><b>{{ request.agent }}</b> requests <b class="what">{{ actionsLabel(request.actions) }}</b> for {{ request.accounts.includes("*") ? "all accounts" : "these accounts" }}:</template>
          <template v-else><b>{{ request.agent }}</b> 想要<b class="what">{{ actionsLabel(request.actions) }}</b>，涉及{{ request.accounts.includes("*") ? "全部账号" : "这些账号" }}：</template>
        </p>
      </div>
      <ul class="accts" :aria-label="L('涉及的账号', 'Accounts involved')">
        <li v-for="a in asked" :key="a.key"><ProviderLogo :provider="a.provider" :size="16" /><span v-redact>{{ a.email }}</span></li>
      </ul>
      <dl class="kv selectable">
        <template v-if="scope"><dt>{{ L("范围", "Scope") }}</dt><dd><span v-redact="hasAddr(scope)">{{ L(`只看${scope}的邮件`, `Only mail where ${scope}`) }}</span></dd></template>
        <dt>{{ L("理由", "Reason") }}</dt><dd>{{ request.reason || L("（没写理由）", "(No reason given)") }}</dd>
        <dt>{{ L("时长", "Duration") }}</dt><dd>{{ hoursLabel(request.hours) }}</dd>
      </dl>
      <p v-if="request.actions.includes('send')" class="note warn-note">{{ L("直接发信：它写的信不再等你确认，立刻发出。发过的每封信都记在「Agent 授权 → 已发送」。", "Send without asking: its mail goes out right away, without your review. Every sent message is listed under Agent access → Sent.") }}</p>
      <p v-else-if="request.actions.includes('draft')" class="note">{{ L("写草稿不等于发信：每封信都会先放进「Agent 授权」，你点了发送才会发出。", "Writing a draft doesn't send it. Every draft waits in Agent access until you click Send.") }}</p>
      <div v-report v-if="op.error" class="op-err">
        <span class="selectable">{{ op.error }}</span>
        <button class="btn" @click="op.retry?.()">{{ L("重试", "Retry") }}</button>
      </div>
    </div>
    <footer>
      <div class="hours">{{ L("允许", "Allow for") }}
        <GlassSelect v-model="hours" :options="hourChoices(request.hours)" :aria-label="L('允许时长', 'Access duration')" :disabled="!!op.busy" />
      </div>
      <span class="spacer" />
      <button v-if="remaining > 0" class="btn plain" :disabled="!!op.busy" @click="emit('laterAll')">{{ L("全部稍后", "All later") }}</button>
      <button class="btn plain" :disabled="!!op.busy" @click="emit('later')">{{ L("稍后处理", "Later") }}</button>
      <button ref="denyBtn" class="btn" :disabled="!!op.busy" @click="deny">{{ L("拒绝", "Deny") }}</button>
      <button class="btn primary" :disabled="!!op.busy" @click="approve">{{ op.busy || L("批准", "Approve") }}</button>
    </footer>
  </dialog>
</template>

<style scoped>
.approval { width: min(520px, 92vw); }
header { display: flex; align-items: baseline; gap: 12px; padding: 20px 24px 4px; }
h2 { flex: 1; margin: 0; font-size: 15px; }
.queue { color: var(--text-3); font-size: 12px; }
.body { padding: 8px 24px 4px; display: flex; flex-direction: column; gap: 12px; }
.accts { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
.accts li {
  display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px 0 6px;
  border-radius: 13px; background: var(--glass-card-fill); box-shadow: var(--glass-highlight), var(--glass-card-shadow); font-size: 12px; color: var(--text-2);
}
.asker { display: flex; align-items: center; gap: 12px; }
.ask { flex: 1; margin: 0; font-size: 14px; line-height: 1.6; }
/* 弹窗落定后图标敲两下：门外有人等着你开门 */
@media (prefers-reduced-motion: no-preference) {
  .asker-logo { animation: knock 0.64s var(--ease-out) 0.5s both; }
}
@keyframes knock {
  0%, 32%, 100% { translate: 0 0; }
  16%, 58% { translate: 0 3px; }
  42% { translate: 0 0; }
}
.what { color: var(--accent); }
.kv { display: grid; grid-template-columns: minmax(40px, max-content) 1fr; gap: 4px 10px; margin: 0; }
dt { color: var(--text-2); text-align: right; }
dd { margin: 0; word-break: break-word; }
.note.warn-note { background: var(--bg-warn); color: var(--warn); }
.note { margin: 0; padding: 6px 10px; border-radius: 6px; background: var(--bg-chip); color: var(--chip-text); font-size: 12px; }
.op-err {
  display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 6px;
  background: var(--bg-error); color: var(--error); word-break: break-word;
}
.op-err span { flex: 1; }
footer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 16px 24px 20px; }
.spacer { flex: 1; }
.hours { display: flex; align-items: center; gap: 6px; color: var(--text-2); }
button.btn.plain { border-color: transparent; background: transparent; color: var(--text-2); }
</style>
