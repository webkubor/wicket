<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import type { DigestAgentOption, DigestConfig, DigestPatch, DigestSummarizerMode } from "../../types";
import AgentLogo from "../AgentLogo.vue";
import GlassSegmented from "../GlassSegmented.vue";
import { L } from "../../i18n";

// 总结方式：内置规则（不出本机），或交给本机 Agent（邮件主题和摘要会发给它背后的模型）。
const props = defineProps<{ config: DigestConfig; agents: DigestAgentOption[] }>();
const emit = defineEmits<{ patch: [p: DigestPatch] }>();

const MODES = computed(() => [
  { value: "builtin" as const, label: L("内置规则", "Built-in rules") },
  { value: "agent" as const, label: L("本机 Agent", "Local Agent") },
]);
const s = computed(() => props.config.summarizer);
/** CLI 的 agents 里也带 custom（自定义命令），这里单独画成最后一个选项 */
const realAgents = computed(() => props.agents.filter((a) => a.id !== "custom"));
const agentLabel = computed(() =>
  s.value.agent === "custom" ? L("这条命令", "this command") : props.agents.find((a) => a.id === s.value.agent)?.label ?? s.value.agent,
);

function setMode(m: DigestSummarizerMode) {
  const p: DigestPatch = { summarizer: { mode: m } };
  // 切到 Agent 时当前选的 Agent 不可用：换成第一个可用的
  if (m === "agent" && s.value.agent !== "custom" && !props.agents.find((a) => a.id === s.value.agent)?.available) {
    const first = realAgents.value.find((a) => a.available);
    p.summarizer!.agent = first?.id ?? "custom";
  }
  emit("patch", p);
}
const pick = (id: string) => id !== s.value.agent && emit("patch", { summarizer: { agent: id } });

// 自定义命令：本地草稿，停手 800ms 再存；正在输入时不被外面的刷新覆盖
const cmd = ref(s.value.command);
const cmdInput = ref<HTMLInputElement>();
let timer: number | undefined;
watch(() => s.value.command, (v) => {
  if (document.activeElement !== cmdInput.value) cmd.value = v;
});
function onCmd() {
  clearTimeout(timer);
  timer = window.setTimeout(flushCmd, 800);
}
function flushCmd() {
  clearTimeout(timer);
  if (cmd.value !== s.value.command) emit("patch", { summarizer: { command: cmd.value } });
}
onBeforeUnmount(flushCmd);
</script>

<template>
  <div class="summ">
    <GlassSegmented
      class="mode" :model-value="s.mode" :options="MODES" :aria-label="L('总结方式', 'Summarizer')"
      @update:model-value="(v) => setMode(v as DigestSummarizerMode)"
    />
    <p v-if="s.mode === 'builtin'" class="desc">{{ L("按重点规则挑出重要邮件，其余按邮箱归类计数。全部在本机完成，不调用任何模型。", "Picks out important mail using your Highlights rules and counts the rest by mailbox. Runs entirely on this Mac, no model involved.") }}</p>
    <template v-else>
      <div class="agents" role="radiogroup" :aria-label="L('交给哪个 Agent', 'Which Agent summarizes')">
        <button
          v-for="a in realAgents" :key="a.id" type="button" role="radio" class="agent" :class="{ on: s.agent === a.id }"
          :aria-checked="s.agent === a.id" :disabled="!a.available" :title="a.available ? '' : L(`本机没有找到能用的 ${a.label}`, `No usable ${a.label} found on this Mac`)"
          @click="pick(a.id)"
        >
          <AgentLogo :id="a.id" :label="a.label" :size="20" />
          <span class="a-name">{{ a.label }}</span>
          <span v-if="!a.available" class="tag">{{ L("不可用", "Unavailable") }}</span>
        </button>
        <button
          type="button" role="radio" class="agent" :class="{ on: s.agent === 'custom' }" :aria-checked="s.agent === 'custom'"
          @click="pick('custom')"
        >
          <span class="cmd-ico" aria-hidden="true">&gt;_</span>
          <span class="a-name">{{ L("自定义命令", "Custom command") }}</span>
        </button>
      </div>
      <label v-if="s.agent === 'custom'" class="row">
        <span class="lbl">{{ L("命令", "Command") }}<span class="opt">{{ L("从标准输入读总结 skill 和邮件材料，把日报 Markdown 打到标准输出", "Reads the summary skill and mail material from stdin, writes the digest Markdown to stdout") }}</span></span>
        <input
          ref="cmdInput" v-model="cmd" class="field mono" type="text" spellcheck="false" autocomplete="off"
          :placeholder="L('比如：ollama run qwen2.5', 'e.g. ollama run qwen2.5')" @input="onCmd" @blur="flushCmd" @keydown.enter="flushCmd"
        />
      </label>
      <p class="note">
        {{ L(`邮件的发件人、主题和正文前 200 字会交给 ${agentLabel}，由它背后的模型来写；验证码邮件只给数量。`, `Each mail's sender, subject and first 200 characters go to ${agentLabel}, and its model writes the digest. Verification-code mail is only counted.`) }}
        {{ L(`${s.timeout} 秒没写完或出错，这一次自动改用内置规则。`, `If it errors or takes over ${s.timeout} seconds, that run falls back to built-in rules.`) }}
      </p>
    </template>
  </div>
</template>

<style scoped>
.summ { display: flex; flex-direction: column; gap: 12px; }
.mode { width: 240px; min-width: max-content; }
.desc { margin: 0; color: var(--text-3); font-size: 12px; }
.agents { display: flex; flex-wrap: wrap; gap: 8px; }
.agent {
  display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px 0 8px; border: 0; border-radius: var(--radius);
  background: var(--btn-fill); box-shadow: var(--btn-shadow); cursor: pointer; font-weight: 500;
  transition: box-shadow var(--dur) ease, background-color var(--dur) ease;
}
.agent:hover:not(:disabled) { background-color: color-mix(in oklab, var(--bg-elevated) 92%, var(--text)); }
.agent.on { box-shadow: var(--btn-shadow), inset 0 0 0 1.5px var(--accent); }
.agent:disabled { opacity: 0.5; cursor: default; }
.cmd-ico {
  width: 20px; height: 20px; border-radius: 5px; display: grid; place-items: center; font: 700 9px/1 var(--mono);
  background: var(--bg-chip); color: var(--text-2);
}
.tag { font-size: 11px; color: var(--text-3); }
.row { display: flex; flex-direction: column; gap: 6px; }
.lbl { font-size: 12px; font-weight: 600; color: var(--text-2); display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.opt { font-weight: 400; color: var(--text-3); }
.mono { font-family: var(--mono); font-size: 12px; }
.note {
  margin: 0; padding: 8px 10px; border-radius: var(--r-s); font-size: 12px; line-height: 1.6;
  background: var(--bg-warn); color: var(--warn);
}
</style>
