<script setup lang="ts">
import { onMounted, ref } from "vue";
import { L } from "../i18n";
import { telemetryState } from "../telemetry";
import Icon from "./Icon.vue";

// 首次说明：新装和升级用户第一次打开时显示。说明报什么、不报什么、在哪关，并可直接关统计；
// 用户看到并关掉说明后才允许第一次上报。
const emit = defineEmits<{ done: [enabled: boolean] }>();
const dialog = ref<HTMLDialogElement>();
const busy = ref(false);

function finish(enabled: boolean) {
  if (busy.value) return;
  busy.value = true;
  dialog.value?.close();
  emit("done", enabled);
}

onMounted(() => dialog.value?.showModal());
</script>

<template>
  <dialog ref="dialog" class="sheet telemetry-notice" aria-labelledby="tn-title" @cancel.prevent="finish(!telemetryState.dnt)">
    <header>
      <span class="badge" aria-hidden="true"><Icon name="shield" :size="18" /></span>
      <div class="head-text">
        <h2 id="tn-title">{{ L("匿名统计使用人数说明", "Anonymous active device count") }}</h2>
        <p class="sub">
          {{
            L(
              "Wicket 此前完全不上报使用数据。从这个版本起新增了极简匿名人数统计，关闭这条说明前不会发送任何请求。",
              "Wicket previously sent no usage data. Starting with this version, a minimal anonymous device count was added. Nothing is sent until you close this notice.",
            )
          }}
        </p>
      </div>
      <button
        class="icon"
        :aria-label="L('关闭', 'Close')"
        :data-tip="L('关闭（Esc）', 'Close (Esc)')"
        data-tip-end
        :disabled="busy"
        @click="finish(!telemetryState.dnt)"
      >
        <Icon name="close" :size="14" />
      </button>
    </header>

    <div class="body">
      <ul class="items">
        <li>
          <b>{{ L("会上报什么：", "What is sent: ") }}</b>
          {{
            L(
              "仅发送项目名（wicket）、一次性随机事件 ID、活跃周期（日 / 周 / 月 / 首次）和应用版本号。接收服务会看到网络请求的来源 IP，但不保存。",
              "Only the project name (wicket), a one-time random event ID, the active period (day / week / month / new), and the app version. The receiving server sees the request IP but does not store it.",
            )
          }}
        </li>
        <li>
          <b>{{ L("不会上报什么：", "What is never sent: ") }}</b>
          {{
            L(
              "不上报邮箱、账号数量、邮件内容、设备编号或其它环境信息；命令行、MCP 服务和后台收信均不上报。",
              "No email addresses, account counts, mail content, device IDs, or other environment details. The CLI, MCP server, and background mail checks never report.",
            )
          }}
        </li>
        <li>
          <b>{{ L("在哪里关闭：", "Where to turn it off: ") }}</b>
          {{
            L(
              "随时可在右上角「设置」或按 ⌘K 搜「统计」关闭，关掉立即生效，也支持环境变量 DO_NOT_TRACK=1。",
              "Turn it off anytime under Settings in the toolbar or via ⌘K. Takes effect immediately and also respects DO_NOT_TRACK=1.",
            )
          }}
        </li>
      </ul>
      <p v-if="telemetryState.dnt" class="dnt">
        {{ L("已检测到环境变量 DO_NOT_TRACK=1，统计不会开启。", "DO_NOT_TRACK=1 is set in your environment, so counting stays off.") }}
      </p>
    </div>

    <footer>
      <span class="grow" />
      <button v-if="!telemetryState.dnt" class="btn" :disabled="busy" @click="finish(false)">
        {{ L("关闭统计", "Turn off") }}
      </button>
      <button class="btn primary" autofocus :disabled="busy" @click="finish(!telemetryState.dnt)">
        {{ L("知道了", "Got it") }}
      </button>
    </footer>
  </dialog>
</template>

<style scoped>
.telemetry-notice { width: min(500px, calc(100vw - 48px)); }
header { display: flex; align-items: flex-start; gap: 12px; padding: 20px 12px 8px 24px; }
.badge {
  flex: none; width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center;
  background: var(--accent-fill); color: var(--text-on-accent);
}
.head-text { flex: 1; min-width: 0; }
h2 { margin: 0; font-size: 17px; font-weight: 600; }
.sub { margin: 6px 0 0; color: var(--text-2); font-size: 12.5px; line-height: 1.5; }
.body { padding: 8px 24px 4px; }
.items { margin: 4px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 10px; color: var(--text); font-size: 13px; line-height: 1.55; }
.items li::marker { color: var(--accent); }
.items b { font-weight: 600; }
.dnt { margin: 12px 0 0; font-size: 12px; color: var(--accent); font-weight: 500; }
footer { display: flex; align-items: center; gap: 8px; padding: 16px 24px 20px; }
.grow { flex: 1; }
</style>
