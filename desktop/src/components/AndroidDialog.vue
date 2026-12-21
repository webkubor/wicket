<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { androidAddresses, pairableAddresses } from "../androidAccounts";
import { L } from "../i18n";
import type { Account } from "../types";
import GlassCheckbox from "./GlassCheckbox.vue";
import ProviderLogo from "./ProviderLogo.vue";
import Icon from "./Icon.vue";

const props = defineProps<{ accounts: Account[] }>();
const emit = defineEmits<{ close: []; export: [] }>();
const dialog = ref<HTMLDialogElement>();
const canvas = ref<HTMLCanvasElement>();
const eligible = computed(() => pairableAddresses(props.accounts));
const chosen = ref([...eligible.value]);
const phase = ref<"select" | "starting" | "waiting" | "confirming" | "failed" | "done">("select");
const seconds = ref(120);
const problem = ref("");
let timer: number | undefined;
let generation = 0;

function stop() {
  generation++;
  window.clearTimeout(timer);
  if (canvas.value) canvas.value.width = 0;
  if (["waiting", "starting", "confirming"].includes(phase.value)) {
    void invoke("pair_cancel").catch(() => {});
  }
}

function close() {
  stop();
  phase.value = "select";
  dialog.value?.close();
  emit("close");
}

function reset() {
  stop();
  phase.value = "select";
}

function failed(error?: unknown) {
  problem.value = error === "no_accounts" || error === "no_network" ? error : "";
  stop();
  phase.value = "failed";
}

async function poll(id: number, deadline: number) {
  try {
    const status = await invoke<string>("pair_status");
    if (id !== generation) return;
    seconds.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (status === "done") {
      phase.value = "done";
      stop();
      return;
    }
    if (seconds.value === 0 || !["waiting", "confirming"].includes(status)) return failed();
    if (status === "confirming") {
      phase.value = "confirming";
      if (canvas.value) canvas.value.width = 0;
    }
    timer = window.setTimeout(() => poll(id, deadline), 500);
  } catch (error) {
    if (id === generation) failed(error);
  }
}

async function start() {
  const addresses = chosen.value.filter(email => eligible.value.includes(email));
  if (!addresses.length) return;
  const id = ++generation;
  phase.value = "starting";
  try {
    const { default: qrcode } = await import("qrcode-generator");
    if (id !== generation) return;
    const deadline = Date.now() + 120000;
    const payload = await invoke<string>("pair_start", { addresses });
    if (id !== generation) return;
    const qr = qrcode(0, "M");
    qr.addData(payload);
    qr.make();
    const target = canvas.value!;
    const count = qr.getModuleCount();
    target.width = target.height = (count + 8) * 8;
    const ctx = target.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.fillStyle = "#000";
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) {
        if (qr.isDark(y, x)) ctx.fillRect((x + 4) * 8, (y + 4) * 8, 8, 8);
      }
    }
    seconds.value = 120;
    phase.value = "waiting";
    void poll(id, deadline);
  } catch (error) {
    if (id === generation) failed(error);
  }
}
onMounted(() => dialog.value?.showModal());
onBeforeUnmount(stop);
</script>

<template>
  <dialog ref="dialog" class="sheet android-pair" aria-labelledby="android-title" @cancel.prevent="close">
    <header>
      <h2 id="android-title">{{ L("扫码同步到安卓", "Pair with Android") }}</h2>
      <button class="icon" :aria-label="L('关闭', 'Close')" @click="close"><Icon name="close" :size="14" /></button>
    </header>
    <section v-if="phase === 'select'">
      <p>{{ eligible.length ? L("选择要带到手机上的邮箱。仅传输保存在本机 Wicket 钥匙串中的授权码，全程加密。", "Choose mailboxes. Only Wicket app passwords saved in this Mac’s Keychain can transfer. The connection is encrypted.") : L("请先连接 Gmail、QQ、163 或 126 邮箱。", "Connect Gmail, QQ, 163 or 126 first.") }}</p>
      <div v-if="eligible.length" class="glass-card choices">
        <GlassCheckbox v-for="email in eligible" :key="email" :value="email" :model-value="chosen" @update:model-value="v => { if (Array.isArray(v)) chosen = v }">
          <ProviderLogo :provider="email.split('@')[1].split('.')[0]" />
          <span v-redact>{{ email }}</span>
        </GlassCheckbox>
      </div>
      <button v-if="eligible.length" class="btn primary" :disabled="!chosen.length" @click="start">{{ L("生成一次性二维码", "Create one-time QR code") }} · {{ chosen.length }}</button>
      <button v-if="androidAddresses(accounts).length" class="btn" @click="emit('export'); close()">{{ L("仅导出全部邮箱地址", "Export all addresses only") }}</button>
    </section>
    <section v-else class="stage" aria-live="polite">
      <canvas v-show="phase === 'waiting'" ref="canvas" :aria-label="L('配对二维码', 'Pairing QR code')" />
      <p v-if="phase === 'starting'">{{ L("正在生成二维码…", "Creating QR code…") }}</p>
      <template v-if="phase === 'waiting'">
        <strong>{{ L("用手机上的 Wicket 扫码", "Scan with Wicket on Android") }} · {{ seconds }} s</strong>
        <p>{{ L("两台设备请连接同一局域网。核对手机与 Mac 上的六位数字，一致后再允许同步。", "Use the same local network. Only approve if the six digits match on both devices.") }}</p>
      </template>
      <p v-if="phase === 'confirming'">{{ L("核对六位数字，在 Mac 上确认，然后在手机上点「连接」。", "Match the six digits, approve on Mac, then tap Connect on your phone.") }}</p>
      <strong v-if="phase === 'done'">{{ L("同步完成，请在手机上查看邮箱。", "Transfer complete. Check your phone.") }}</strong>
      <p v-if="phase === 'failed' && problem === 'no_accounts'">{{ L("所选邮箱没有可迁移的 Wicket 钥匙串授权码。请返回导出地址，在手机上授权。", "No transferable Wicket Keychain credentials. Go back to export addresses and authorize on your phone.") }}</p>
      <p v-else-if="phase === 'failed' && problem === 'no_network'">{{ L("无法开启局域网连接。请检查 Wi-Fi 和本地网络权限。", "Local connection unavailable. Check Wi-Fi and local network permissions.") }}</p>
      <p v-else-if="phase === 'failed'">{{ L("未确认同步成功。请检查两台设备是否在同一局域网，再生成新码。", "Transfer not confirmed. Check the local network and generate a new code.") }}</p>
      <button v-if="phase !== 'done'" class="btn" @click="reset">{{ L("返回选择邮箱", "Back to mailboxes") }}</button>
      <button v-else class="btn primary" @click="close">{{ L("完成", "Done") }}</button>
    </section>
  </dialog>
</template>

<style scoped>
dialog.android-pair { width: min(416px, 94vw); max-height: 90vh; overflow-y: auto; }
header { display:flex; align-items:center; justify-content:space-between; padding:16px 14px 4px 24px; }
h2 { font-size:16px; margin:0; }
section { display:flex; flex-direction:column; padding:8px 24px 24px; gap:14px; }
p { margin:0; color:var(--text-2); font-size:13px; line-height:1.6; }
.choices { padding:6px 14px; max-height:32vh; overflow-y:auto; border-radius:var(--r-l); }
.choices :deep(.gcheck) { padding:9px 0; }
.choices :deep(.text) { display:flex; align-items:center; gap:8px; min-width:0; overflow-wrap:anywhere; }
.stage { text-align:center; padding-top:18px; }
canvas { width:min(260px, 100%); align-self:center; border-radius:var(--r-l); image-rendering:pixelated; }
strong { font-size:14px; font-variant-numeric:tabular-nums; }
</style>
