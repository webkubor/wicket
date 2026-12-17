<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { gate } from "../api";
import type { GateAgent } from "../types";
import AgentLogo from "./AgentLogo.vue";
import { sparkle } from "../fx/sparkle";
import { L } from "../i18n";

// 首次添加完第一个邮箱后的第二步引导：发现本机已有未接入的 Agent，一键接通 MCP + Skill，并立刻给出可复制的首句测试词。
const props = defineProps<{ agents: GateAgent[] }>();
const emit = defineEmits<{ close: []; connected: [message: string] }>();

const dialog = ref<HTMLDialogElement>();
const busy = ref(false);
const error = ref("");
const connectedLabels = ref<string[]>([]);
const copied = ref(false);

const starterPrompt = computed(() =>
  L("帮我找最近邮箱里有没有新的验证码", "Find any recent sign-in verification codes in my inbox."),
);

const connectBtnLabel = computed(() => {
  if (busy.value) return L("正在接入…", "Connecting…");
  if (props.agents.length === 1) return L(`接入 ${props.agents[0].label}`, `Connect ${props.agents[0].label}`);
  return L(`一键接入全部（${props.agents.length}）`, `Connect all (${props.agents.length})`);
});

onMounted(() => {
  dialog.value?.showModal();
});

async function connectAll(e: Event) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  const ok: string[] = [];
  const failed: string[] = [];
  for (const a of props.agents) {
    try {
      await gate.connect(a.id);
      ok.push(a.label);
    } catch (err) {
      failed.push(`${a.label}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  busy.value = false;
  if (ok.length) {
    connectedLabels.value = ok;
    sparkle(e.currentTarget as HTMLElement | null);
    emit(
      "connected",
      L(
        `已接入 ${ok.join("、")}（MCP + Skill 已装好），重启后生效`,
        `Connected ${ok.join(", ")} (MCP + Skill installed). Restart to apply`,
      ),
    );
  }
  if (failed.length) {
    error.value = failed.join("\n");
  }
}

async function copyPrompt(e: Event) {
  try {
    await navigator.clipboard.writeText(starterPrompt.value);
    copied.value = true;
    sparkle(e.currentTarget as HTMLElement | null);
    window.setTimeout(() => { copied.value = false; }, 1600);
  } catch {
    error.value = L("没能写入剪贴板，可以直接选中上方文字复制", "Couldn't copy automatically — select the text above");
  }
}

function dismiss() {
  if (busy.value) return;
  dialog.value?.close();
  emit("close");
}
</script>

<template>
  <dialog ref="dialog" class="sheet small" aria-labelledby="onboard-title" @cancel.prevent="dismiss">
    <div class="dlg">
      <template v-if="!connectedLabels.length">
        <h2 id="onboard-title">{{ L("顺手接上你的 AI？", "Connect your AI agents?") }}</h2>
        <p class="dlg-text">
          {{ L("邮箱已经绑好。检测到这台 Mac 装了以下 AI 工具，点一下就能把 MCP 和配套 Skill 一起接好；之后它要读信都会先弹框问你。", "Your mailbox is ready. Click once to install both MCP and the companion Skill for these agents on your Mac — every mail request still asks your OK first.") }}
        </p>
        <ul class="list" role="list">
          <li v-for="a in agents" :key="a.id" class="item">
            <AgentLogo :id="a.id" :label="a.label" :size="26" />
            <span class="name">{{ a.label }}</span>
          </li>
        </ul>
        <div v-if="error" class="op-err selectable" role="alert">{{ error }}</div>
        <footer>
          <button type="button" class="btn" :disabled="busy" @click="dismiss">{{ L("以后再说", "Not now") }}</button>
          <button type="button" class="btn primary" :disabled="busy" @click="connectAll">{{ connectBtnLabel }}</button>
        </footer>
      </template>

      <template v-else>
        <h2 id="onboard-title">{{ L("接好了，直接发这句试试", "Connected — try sending this") }}</h2>
        <p class="dlg-text">
          {{ L(`已为 ${connectedLabels.join("、")} 写好 MCP 并装好配套 Skill。重启它后，把下面这句发过去，Wicket 会立刻弹出审批框：`, `Installed MCP and the companion Skill for ${connectedLabels.join(", ")}. Restart it and send this line — Wicket will pop up an approval dialog right away:`) }}
        </p>
        <div class="prompt-box selectable">{{ starterPrompt }}</div>
        <div v-if="error" class="op-err selectable" role="alert">{{ error }}</div>
        <footer>
          <button type="button" class="btn" @click="dismiss">{{ L("开始看邮件", "Go to inbox") }}</button>
          <button type="button" class="btn primary" @click="copyPrompt">{{ copied ? L("已复制", "Copied") : L("复制测试提示词", "Copy test prompt") }}</button>
        </footer>
      </template>
    </div>
  </dialog>
</template>

<style scoped>
.small.sheet { width: min(440px, 92vw); }
.dlg { padding: 22px 24px; display: flex; flex-direction: column; gap: 14px; }
h2 { margin: 0; font-size: 16px; font-weight: 650; }
.dlg-text { margin: 0; color: var(--text-2); line-height: 1.6; font-size: 13px; }
.list {
  list-style: none; margin: 0; padding: 6px 10px; border-radius: 12px;
  background: color-mix(in oklab, var(--bg-input) 55%, transparent);
  box-shadow: inset 0 0 0 0.5px var(--hairline);
  display: flex; flex-direction: column;
}
.item { display: flex; align-items: center; gap: 10px; padding: 7px 2px; }
.item + .item { border-top: 0.5px solid var(--hairline); }
.name { font-size: 13.5px; font-weight: 600; color: var(--text); }
.prompt-box {
  padding: 12px 14px; border-radius: 10px; font-size: 13.5px; line-height: 1.5; font-weight: 500;
  color: var(--text); background: color-mix(in oklab, var(--bg-input) 70%, transparent);
  box-shadow: inset 0 0 0 0.5px var(--hairline);
}
.op-err {
  padding: 8px 10px; border-radius: 8px; font-size: 12px;
  background: var(--bg-error); color: var(--error); white-space: pre-wrap; word-break: break-word;
}
footer { display: flex; justify-content: flex-end; gap: 8px; padding-top: 2px; }
</style>
