<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { gate } from "../api";
import { useOps } from "../gateOps";
import type { Account, Alias, GateAction, GateAgent, GateAgents, GateAgentStatus } from "../types";
import { accountsLabel, actionLabel, actionsLabel, aliasName, expiresIn, filterLabel, fullTime, hoursLabel, relativeTime } from "../util";
import AgentLogo from "./AgentLogo.vue";
import Icon from "./Icon.vue";
import GlassCheckbox from "./GlassCheckbox.vue";
import GlassSelect from "./GlassSelect.vue";
import { sparkle } from "../fx/sparkle";
import { hasAddr } from "../redact";
import { popupMenu, type MenuSpec } from "../native";
import { L, isEn } from "../i18n";

// 「Agent 授权」顶部的「本机 Agent」：探测本机装了哪些 Agent、接没接入 wicket、被授权了什么。
// 数据来自 `gate agents`；接入 / 断开调 `gate connect / disconnect`，直接授权调 `gate grant`，撤销调 `gate revoke`。
const props = defineProps<{ data: GateAgents | null; error: string; loading: boolean; accounts: Account[]; aliases?: Alias[] }>();
const emit = defineEmits<{ changed: [message: string]; refresh: []; showRequests: [] }>();

const { of, run, dismiss } = useOps();

const STATUS = (): Record<GateAgentStatus, string> => ({
  pending: L("待你批准", "Awaiting approval"),
  authorized: L("已授权", "Granted"),
  connected: L("已接入，未授权", "Connected, no access"),
  not_connected: L("未接入", "Not connected"),
  not_installed: L("未安装", "Not installed"),
});

const shown = computed(() => (props.data?.agents ?? []).filter((a) => a.status !== "not_installed"));
const notInstalled = computed(() => (props.data?.agents ?? []).filter((a) => a.status === "not_installed"));
const connectable = computed(() => shown.value.filter((a) => a.installed && a.connected === false));
const others = computed(() => props.data?.others ?? []);
/** 授权按 `wicket mcp --agent <名字>` 绑定：接入了用配置里的名字，没接入就用 id。 */
const nameOf = (a: GateAgent) => a.agent_names[0] ?? a.id;

const starterPrompt = computed(() =>
  L("帮我找最近邮箱里有没有新的验证码", "Find any recent sign-in verification codes in my inbox."),
);
const justConnected = ref<string[]>([]);
const starterDismissed = ref(false);
const starterCopied = ref(false);
const batchBusy = ref(false);

const starterTarget = computed(() => {
  if (starterDismissed.value) return "";
  if (justConnected.value.length) return justConnected.value.join(L("、", ", "));
  const fresh = shown.value.find((a) => a.connected && !a.last_used && a.grants.length === 0 && a.pending.length === 0);
  return fresh ? fresh.label : "";
});

// ---------- 接入 ----------
function connect(a: GateAgent) {
  run(a.id, L("接入中…", "Connecting…"), () => gate.connect(a.id), () => {
    starterDismissed.value = false;
    justConnected.value = [a.label];
    emit("changed", L(`已接入 ${a.label}（MCP + Skill 已装好），重启后生效`, `Connected ${a.label} (MCP + Skill installed). Restart to apply`));
  });
}

async function connectAll(e: Event) {
  if (batchBusy.value || !connectable.value.length) return;
  batchBusy.value = true;
  const targets = [...connectable.value];
  const ok: string[] = [];
  for (const a of targets) {
    try {
      await gate.connect(a.id);
      ok.push(a.label);
    } catch {
      // 单项失败留给用户单独看错误或重试，不中断其余 Agent 接入
    }
  }
  batchBusy.value = false;
  if (ok.length) {
    starterDismissed.value = false;
    justConnected.value = ok;
    sparkle(e.currentTarget as HTMLElement | null);
    emit("changed", L(`已接入 ${ok.join("、")}（MCP + Skill 已装好），重启后生效`, `Connected ${ok.join(", ")} (MCP + Skill installed). Restart to apply`));
  } else {
    emit("refresh");
  }
}

async function copyStarter(e: Event) {
  try {
    await navigator.clipboard.writeText(starterPrompt.value);
    starterCopied.value = true;
    sparkle(e.currentTarget as HTMLElement | null);
    window.setTimeout(() => { starterCopied.value = false; }, 1600);
  } catch {
    // 剪贴板不可用时，用户可直接选中文字复制
  }
}

// ---------- 撤销 ----------
function revoke(a: GateAgent, grantId: string) {
  run(grantId, L("撤销中…", "Revoking…"), () => gate.revoke(grantId), () => emit("changed", L(`已收回 ${a.label} 的这项权限`, `Revoked this access for ${a.label}`)));
}

// ---------- 右键 / ⋯：macOS 原生菜单 ----------
const menuFor = ref("");
async function openMenu(agent: GateAgent, other: boolean, e: MouseEvent) {
  const items: MenuSpec[] = [];
  if (agent.installed && agent.connected === false) items.push({ label: L("接入", "Connect"), action: () => connect(agent) });
  if (agent.connected || other) items.push({ label: L("直接授权…", "Grant access…"), action: () => startGrant(agent) });
  for (const g of agent.grants) {
    items.push({ label: L(`撤销：${accountsLabel(g.accounts)} · ${actionsLabel(g.actions)}`, `Revoke: ${accountsLabel(g.accounts)} · ${actionsLabel(g.actions)}`), action: () => revoke(agent, g.id) });
  }
  if (agent.pending.length) items.push({ label: L("去批准申请", "Review requests"), action: () => emit("showRequests") });
  if (!other && agent.connected) items.push({ separator: true }, { label: L("断开…", "Disconnect…"), danger: true, action: () => startDisconnect(agent) });
  if (!items.length) return;
  menuFor.value = agent.id;
  await popupMenu(items, e);
  menuFor.value = "";
}

// ---------- 断开：二次确认 ----------
const disconnecting = ref<GateAgent | null>(null);
const discBusy = ref(false);
const discError = ref("");
const discDialog = ref<HTMLDialogElement>();
const discCancel = ref<HTMLButtonElement>();
async function startDisconnect(a: GateAgent) {
  disconnecting.value = a;
  discError.value = "";
  await nextTick();
  discDialog.value?.showModal();
  discCancel.value?.focus();
}
async function confirmDisconnect() {
  const a = disconnecting.value;
  if (!a || discBusy.value) return;
  discBusy.value = true;
  discError.value = "";
  try {
    await gate.disconnect(a.id);
    discBusy.value = false;
    closeDisconnect();
    emit("changed", L(`已断开 ${a.label}，重启它后生效`, `Disconnected ${a.label}. Restart it to apply`));
  } catch (e) {
    discError.value = (e as Error).message;
  } finally {
    discBusy.value = false;
  }
}
function closeDisconnect() {
  if (discBusy.value) return;
  discDialog.value?.close();
  disconnecting.value = null;
}

// ---------- 直接授权 ----------
const granting = ref<GateAgent | null>(null);
const gAccounts = ref<string[]>([]);
const gActions = ref<GateAction[]>(["read"]);
const gHours = ref(24);
/** 可选：只限发给这个收件地址的信（包含匹配），候选是已知的转发地址 */
const gRecipient = ref("");
const recipientChoices = computed(() => (props.aliases ?? []).filter((a) => !a.catch_all));
const gBusy = ref(false);
const gError = ref("");
const grantDialog = ref<HTMLDialogElement>();
const ACTIONS: GateAction[] = ["read", "mark", "draft", "send"];
const HOURS = [1, 24, 168];
const allAccounts = computed(() => gAccounts.value.includes("*"));
async function startGrant(a: GateAgent) {
  granting.value = a;
  gAccounts.value = props.accounts.length === 1 ? [props.accounts[0].key] : [];
  gActions.value = ["read"];
  gHours.value = 24;
  gRecipient.value = "";
  gError.value = "";
  await nextTick();
  grantDialog.value?.showModal();
}
const hourOptions = computed(() => HOURS.map((h) => ({ value: h, label: hoursLabel(h) })));
function toggleAll(on: unknown) {
  gAccounts.value = on === true ? ["*"] : [];
}
async function submitGrant() {
  const a = granting.value;
  if (!a || gBusy.value) return;
  if (!gAccounts.value.length) {
    gError.value = L("至少选一个邮箱", "Pick at least one mailbox");
    return;
  }
  if (!gActions.value.length) {
    gError.value = L("至少允许做一件事", "Allow at least one action");
    return;
  }
  gBusy.value = true;
  gError.value = "";
  try {
    await gate.grant({ agent: nameOf(a), accounts: gAccounts.value, actions: gActions.value, hours: gHours.value,
      recipient: gRecipient.value.trim() || undefined });
    gBusy.value = false;
    sparkle(grantDialog.value?.querySelector("button[type=submit]"));
    closeGrant();
    emit("changed", L(`已授权 ${a.label}，${hoursLabel(gHours.value)}后自动失效`, `Granted ${a.label}. Expires in ${hoursLabel(gHours.value)}`));
  } catch (e) {
    gError.value = (e as Error).message;
  } finally {
    gBusy.value = false;
  }
}
function closeGrant() {
  if (gBusy.value) return;
  grantDialog.value?.close();
  granting.value = null;
}
</script>

<template>
  <section class="block agents" aria-labelledby="agents-title">
    <div class="agents-head">
      <div class="agents-titles">
        <h2 id="agents-title">{{ L("本机 Agent", "Agents on this Mac") }}</h2>
        <p class="intro">{{ L("点「接入」会同时配好 MCP 和配套 Skill；之后它要读信都会先弹框问你。", "Clicking Connect installs both MCP and the companion Skill; every mail request still asks your OK first.") }}</p>
      </div>
      <button v-if="connectable.length >= 2" type="button" class="btn primary" :disabled="batchBusy" @click="connectAll">
        {{ batchBusy ? L("正在接入…", "Connecting…") : L(`一键接入全部（${connectable.length}）`, `Connect all (${connectable.length})`) }}
      </button>
    </div>

    <div v-if="starterTarget" class="starter glass-card">
      <div class="starter-body">
        <div class="starter-title">{{ L(`重启 ${starterTarget} 后，把这句发给它试试`, `Restart ${starterTarget} and try sending this`) }}</div>
        <div class="starter-prompt selectable">「{{ starterPrompt }}」</div>
      </div>
      <div class="starter-actions">
        <button type="button" class="btn primary small-btn" @click="copyStarter">
          {{ starterCopied ? L("已复制", "Copied") : L("复制提示词", "Copy prompt") }}
        </button>
        <button type="button" class="btn plain small-btn" :aria-label="L('关闭提示', 'Dismiss')" @click="starterDismissed = true">×</button>
      </div>
    </div>

    <div v-if="!data && loading" class="empty"><div class="spinner" />{{ L("正在查找本机的 Agent…", "Looking for Agents on this Mac…") }}</div>
    <div v-report v-else-if="!data && error" class="op-err">
      <span class="selectable">{{ error }}</span>
      <button class="btn" @click="emit('refresh')">{{ L("重试", "Retry") }}</button>
    </div>

    <template v-else-if="data">
      <div v-if="error" class="warn-line selectable">{{ L("刷新失败，下面是上次读到的内容：", "Refresh failed. Showing the last loaded data: ") }}{{ error }}</div>
      <ul class="rows" role="list">
        <li
          v-for="a in shown" :key="a.id" class="row glass-card" :class="[a.status, { 'menu-open': menuFor === a.id }]"
          @contextmenu.prevent="openMenu(a, false, $event)"
        >
          <AgentLogo :id="a.id" :label="a.label" :size="32" />
          <div class="main">
            <div class="line1">
              <span class="name">{{ a.label }}</span>
              <span class="st" :class="a.status">{{ STATUS()[a.status] }}</span>
              <span v-if="nameOf(a) !== a.id" class="muted small">{{ L(`以「${nameOf(a)}」接入`, `Connected as "${nameOf(a)}"`) }}</span>
            </div>
            <template v-if="a.status === 'authorized' || a.grants.length">
              <div v-for="g in a.grants" :key="g.id" class="grant">
                <span class="selectable">
                  <span v-redact="hasAddr(accountsLabel(g.accounts))">{{ accountsLabel(g.accounts) }}</span> · {{ actionsLabel(g.actions) }}<template v-if="filterLabel(g.filter)"> · <span v-redact="hasAddr(filterLabel(g.filter))">{{ L(`只看${filterLabel(g.filter)}的邮件`, `Only mail where ${filterLabel(g.filter)}`) }}</span></template>
                </span>
                <time class="exp" :datetime="g.expires" :title="fullTime(g.expires)">{{ expiresIn(g.expires) }}</time>
                <button class="btn small-btn" :disabled="!!of(g.id).busy" @click="revoke(a, g.id)">{{ of(g.id).busy || L("撤销", "Revoke") }}</button>
                <div v-report v-if="of(g.id).error" class="op-err inline">
                  <span class="selectable">{{ of(g.id).error }}</span>
                  <button class="btn" @click="of(g.id).retry?.()">{{ L("重试", "Retry") }}</button>
                </div>
              </div>
            </template>
            <div v-for="r in a.pending" :key="r.id" class="sub">
              {{ L(`申请${actionsLabel(r.actions)}：`, `Requests ${actionsLabel(r.actions)}: `) }}<span v-redact="hasAddr(accountsLabel(r.accounts))">{{ accountsLabel(r.accounts) }}</span>{{ L("，", ", ") }}{{ hoursLabel(r.hours) }}
            </div>
            <div v-if="a.status === 'connected'" class="sub">{{ L("已接入，还没有授权。它第一次要用邮件时会来申请。", "Connected, no access yet. It will ask the first time it needs your mail.") }}</div>
            <div v-else-if="a.status === 'not_connected'" class="sub">{{ L("已安装，还没接入", "Installed, not connected") }}</div>
            <div v-else-if="a.connected === false" class="sub">{{ L("还没接入，接入后这些授权才用得上", "Not connected. These grants take effect once it's connected") }}</div>
            <div v-report v-if="a.error" class="sub err selectable">{{ a.error }}</div>
            <div v-report v-if="of(a.id).error" class="op-err inline">
              <span class="selectable">{{ of(a.id).error }}</span>
              <button class="btn" @click="of(a.id).retry?.()">{{ L("重试", "Retry") }}</button>
              <button class="btn plain" @click="dismiss(a.id)">{{ L("关闭", "Dismiss") }}</button>
            </div>
          </div>
          <div class="side">
            <time v-if="a.last_used" class="used" :datetime="a.last_used" :title="fullTime(a.last_used)">
              {{ L("最近使用", "Last used") }} {{ relativeTime(a.last_used) }}
            </time>
            <button v-if="a.status === 'pending'" class="btn primary" @click="emit('showRequests')">{{ L("去批准", "Review") }}</button>
            <button v-if="a.installed && a.connected === false" class="btn primary" :disabled="!!of(a.id).busy" @click="connect(a)">
              {{ of(a.id).busy || L("接入", "Connect") }}
            </button>
            <button
              v-if="a.connected" class="icon more" :aria-label="L(`${a.label} 的更多操作`, `More actions for ${a.label}`)" aria-haspopup="menu"
              @click="openMenu(a, false, $event)"
            >
              <Icon name="more" :size="14" />
            </button>
          </div>
        </li>
      </ul>

      <template v-if="others.length">
        <h3>{{ L("其他 Agent", "Other Agents") }}</h3>
        <p class="intro">{{ L("没在本机配置里找到，但有授权、申请或使用记录。", "Not found in local config, but they have grants, requests or activity.") }}</p>
        <ul class="rows" role="list">
          <li
            v-for="a in others" :key="a.id" class="row glass-card" :class="[a.status, { 'menu-open': menuFor === a.id }]"
            @contextmenu.prevent="openMenu(a, true, $event)"
          >
            <AgentLogo :id="a.id" :label="a.label" :size="32" />
            <div class="main">
              <div class="line1">
                <span class="name">{{ a.label }}</span>
                <span class="st" :class="a.status">{{ a.status === "connected" ? L("没有授权", "No access") : STATUS()[a.status] }}</span>
              </div>
              <div v-for="g in a.grants" :key="g.id" class="grant">
                <span class="selectable"><span v-redact="hasAddr(accountsLabel(g.accounts))">{{ accountsLabel(g.accounts) }}</span> · {{ actionsLabel(g.actions) }}<template v-if="filterLabel(g.filter)"> · <span v-redact="hasAddr(filterLabel(g.filter))">{{ L(`只看${filterLabel(g.filter)}的邮件`, `Only mail where ${filterLabel(g.filter)}`) }}</span></template></span>
                <time class="exp" :datetime="g.expires">{{ expiresIn(g.expires) }}</time>
                <button class="btn small-btn" :disabled="!!of(g.id).busy" @click="revoke(a, g.id)">{{ of(g.id).busy || L("撤销", "Revoke") }}</button>
              </div>
              <div v-for="r in a.pending" :key="r.id" class="sub">
                {{ L(`申请${actionsLabel(r.actions)}：`, `Requests ${actionsLabel(r.actions)}: `) }}<span v-redact="hasAddr(accountsLabel(r.accounts))">{{ accountsLabel(r.accounts) }}</span>{{ L("，", ", ") }}{{ hoursLabel(r.hours) }}
              </div>
            </div>
            <div class="side">
              <time v-if="a.last_used" class="used" :datetime="a.last_used" :title="fullTime(a.last_used)">
                {{ L("最近使用", "Last used") }} {{ relativeTime(a.last_used) }}
              </time>
              <button v-if="a.status === 'pending'" class="btn primary" @click="emit('showRequests')">{{ L("去批准", "Review") }}</button>
              <button class="icon more" :aria-label="L(`${a.label} 的更多操作`, `More actions for ${a.label}`)" aria-haspopup="menu" @click="openMenu(a, true, $event)">
                <Icon name="more" :size="14" />
              </button>
            </div>
          </li>
        </ul>
      </template>

      <details v-if="notInstalled.length" class="more-agents">
        <summary>{{ L(`其他可接入（${notInstalled.length}）`, `More you can connect (${notInstalled.length})`) }}<span class="muted">{{ L("本机还没装，装好后回来点「接入」", "Not installed yet. Install, then come back and click Connect") }}</span></summary>
        <ul class="chips" role="list">
          <li v-for="a in notInstalled" :key="a.id" class="chip glass-card">
            <AgentLogo :id="a.id" :label="a.label" :size="20" />{{ a.label }}<span class="muted">{{ L("未安装", "Not installed") }}</span>
          </li>
        </ul>
      </details>
    </template>

    <!-- 断开确认 -->
    <dialog v-if="disconnecting" ref="discDialog" class="sheet small" aria-labelledby="disc-title" @cancel.prevent="closeDisconnect">
      <div class="dlg">
        <div class="dlg-head">
          <AgentLogo :id="disconnecting.id" :label="disconnecting.label" :size="36" />
          <h2 id="disc-title">{{ L(`断开 ${disconnecting.label}？`, `Disconnect ${disconnecting.label}?`) }}</h2>
        </div>
        <p class="dlg-text">
          {{ L(`会改 ${disconnecting.label} 的配置文件，去掉读邮件的这一项；改之前在旁边留一份备份。重启 ${disconnecting.label} 后生效。`, `This edits ${disconnecting.label}'s config file to remove the mail entry, keeping a backup next to it first. Restart ${disconnecting.label} to apply.`) }}
        </p>
        <p v-if="disconnecting.config_path" class="dlg-path selectable">{{ disconnecting.config_path }}</p>
        <p class="dlg-text">
          <template v-if="isEn">Existing grants are <b>not revoked</b>{{ disconnecting.grants.length ? ` (${disconnecting.grants.length} still active)` : "" }}. To take them back, click Revoke next to each grant.</template>
          <template v-else>已经给它的授权<b>不会撤销</b>{{ disconnecting.grants.length ? `（还有 ${disconnecting.grants.length} 项生效中）` : "" }}，要收回请点授权旁边的「撤销」。</template>
        </p>
        <div v-report v-if="discError" class="op-err selectable" role="alert">{{ discError }}</div>
        <footer>
          <button ref="discCancel" type="button" class="btn" :disabled="discBusy" @click="closeDisconnect">{{ L("取消", "Cancel") }}</button>
          <button type="button" class="btn danger" :disabled="discBusy" @click="confirmDisconnect">{{ discBusy ? L("断开中…", "Disconnecting…") : L("断开", "Disconnect") }}</button>
        </footer>
      </div>
    </dialog>

    <!-- 直接授权 -->
    <dialog v-if="granting" ref="grantDialog" class="sheet small" aria-labelledby="grant-title" @cancel.prevent="closeGrant">
      <form class="dlg" @submit.prevent="submitGrant">
        <div class="dlg-head">
          <AgentLogo :id="granting.id" :label="granting.label" :size="36" />
          <h2 id="grant-title">{{ L(`直接授权给 ${granting.label}`, `Grant access to ${granting.label}`) }}</h2>
        </div>
        <p class="dlg-text">{{ L("不用等它来申请，现在就给它这些权限，到时间自动失效。", "Give it access now without waiting for a request. Access expires automatically.") }}</p>
        <fieldset>
          <legend>{{ L("能看哪些邮箱", "Mailboxes") }}</legend>
          <GlassCheckbox :model-value="allAccounts" :disabled="gBusy" @update:model-value="toggleAll">{{ L("全部邮箱", "All mailboxes") }}</GlassCheckbox>
          <GlassCheckbox v-for="acc in accounts" :key="acc.key" v-model="gAccounts" :value="acc.key" :disabled="gBusy || allAccounts">
            <span v-redact>{{ acc.email }}</span>
          </GlassCheckbox>
          <p v-if="!accounts.length" class="muted small">{{ L("还没有绑定邮箱", "No mailboxes added yet") }}</p>
        </fieldset>
        <fieldset>
          <legend>{{ L("能做什么", "Allowed actions") }}</legend>
          <GlassCheckbox v-for="x in ACTIONS" :key="x" v-model="gActions" :value="x" :disabled="gBusy">{{ actionLabel(x) }}</GlassCheckbox>
          <p class="muted small">{{ L("写草稿不会直接发出，每封信都要你在这里确认。", "Drafts are never sent directly. You confirm each one here.") }}</p>
        </fieldset>
        <label class="recipient">
          <span>{{ L("收件地址", "Recipient address") }}<span class="muted">{{ L("（可不填）", " (optional)") }}</span></span>
          <input
            v-model="gRecipient" v-redact="hasAddr(gRecipient)" class="field" type="text" list="grant-recipients" autocomplete="off" spellcheck="false"
            :placeholder="L('只限发给这个地址的信，比如某个转发地址', 'Only mail sent to this address, e.g. a forwarding address')" :disabled="gBusy"
          />
          <datalist id="grant-recipients">
            <option v-for="x in recipientChoices" :key="x.address" :value="x.address">{{ aliasName(x) }}</option>
          </datalist>
        </label>
        <div class="hours"><span>{{ L("时长", "Duration") }}</span>
          <GlassSelect v-model="gHours" :options="hourOptions" :aria-label="L('授权时长', 'Access duration')" :disabled="gBusy" />
        </div>
        <div v-report v-if="gError" class="op-err selectable" role="alert">{{ gError }}</div>
        <footer>
          <button type="button" class="btn" :disabled="gBusy" @click="closeGrant">{{ L("取消", "Cancel") }}</button>
          <button type="submit" class="btn primary" :disabled="gBusy">{{ gBusy ? L("授权中…", "Granting…") : L("授权", "Grant") }}</button>
        </footer>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.block { margin-top: 24px; }
.agents-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.agents-titles { min-width: 0; }
h2 { margin: 0 0 6px; font-size: 13px; font-weight: 600; }
.intro { margin: 0; font-size: 12px; color: var(--text-3); }
.starter {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 12px 14px; margin-bottom: 12px; border-radius: var(--r-l);
}
.starter-body { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.starter-title { font-size: 12px; color: var(--text-2); }
.starter-prompt { font-size: 13px; font-weight: 600; color: var(--text); }
.starter-actions { flex: none; display: flex; align-items: center; gap: 6px; }
h3 { margin: 20px 0 4px; font-size: 13px; font-weight: 600; }
.rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.row {
  display: flex; align-items: flex-start; gap: 12px; padding: 12px 12px 12px 14px;
  border-radius: var(--r-l);
}
.row.pending, .row.pending:hover {
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 55%, transparent), 0 0 22px -6px color-mix(in srgb, var(--accent) 45%, transparent), var(--glass-card-shadow);
}
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.line1 { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-height: 22px; }
.name { font-weight: 600; font-size: 13.5px; }
.st { font-size: 11px; font-weight: 600; line-height: 18px; padding: 0 7px; border-radius: 9px; background: var(--bg-input); color: var(--text-2); white-space: nowrap; }
.st.pending { background: var(--accent-fill); color: var(--text-on-accent); }
.st.authorized { background: color-mix(in srgb, var(--success) 16%, transparent); color: var(--success); }
.st.connected { background: var(--bg-chip); color: var(--chip-text); }
.st.not_connected { background: transparent; box-shadow: inset 0 0 0 1px var(--border-strong); color: var(--text-3); }
.sub { font-size: 12px; color: var(--text-3); }
.sub.err { color: var(--error); }
.grant { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12.5px; color: var(--text-2); }
.grant .exp { font-size: 12px; color: var(--text-3); }
.small-btn { height: 22px !important; padding: 0 8px !important; font-size: 12px; }
.side { flex: none; display: flex; align-items: center; gap: 8px; min-height: 32px; }
.used { font-size: 12px; color: var(--text-3); white-space: nowrap; }
.more { width: 26px; height: 26px; }
.muted { color: var(--text-3); }
.small { font-size: 12px; }
.warn-line { margin-bottom: 8px; font-size: 12px; color: var(--warn); }
.op-err {
  display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 6px;
  background: var(--bg-error); color: var(--error); word-break: break-word; white-space: pre-wrap;
}
.op-err span { flex: 1; }
.op-err.inline { width: 100%; font-size: 12px; }
.empty { display: flex; align-items: center; gap: 8px; color: var(--text-3); padding: 8px 0; }
.empty .spinner { width: 14px; height: 14px; }
.more-agents { margin-top: 12px; }
.more-agents summary { cursor: pointer; font-size: 12.5px; font-weight: 600; color: var(--text-2); display: flex; align-items: center; gap: 8px; }
.more-agents summary .muted { font-weight: 400; font-size: 12px; }
.chips { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
.chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px 4px 4px; border-radius: 16px; font-size: 12.5px; }
.chip .muted { font-size: 11px; }


.small.sheet { width: min(440px, 92vw); }
.dlg { padding: 20px 24px; display: flex; flex-direction: column; gap: 12px; }
.dlg-head { display: flex; align-items: center; gap: 12px; }
.dlg-head h2 { flex: 1; margin: 0; font-size: 15px; font-weight: 600; }
.dlg-text { margin: 0; color: var(--text-2); line-height: 1.6; }
.dlg-text b { color: var(--text); }
.dlg-path { margin: -4px 0 0; font: 12px/1.4 var(--mono); color: var(--text-3); word-break: break-all; }
fieldset { margin: 0; padding: 10px 12px; border: 0; display: flex; flex-direction: column; gap: 2px; border-radius: 10px;
  background: color-mix(in oklab, var(--bg-input) 55%, transparent); box-shadow: inset 0 0 0 0.5px var(--hairline); }
legend { float: left; width: 100%; padding: 0; margin-bottom: 4px; font-size: 12px; font-weight: 600; color: var(--text-2); }
.hours { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-2); }
.recipient { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 600; color: var(--text-2); }
.recipient .muted { font-weight: 400; }
.recipient .field { font-weight: 400; font-size: 13px; color: var(--text); }

.dlg footer { display: flex; justify-content: flex-end; gap: 8px; padding-top: 4px; }
</style>
