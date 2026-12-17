<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { alias as aliasApi, openExternal } from "../api";
import { useAuthFlow } from "../authFlow";
import { useOps } from "../gateOps";
import type { Account, Alias, AliasSkipped, AliasStatus, AliasSyncResult } from "../types";
import { relativeTime } from "../util";
import { redacted } from "../redact";
import AuthWait from "./AuthWait.vue";
import CopyLine from "./CopyLine.vue";
import GlassSelect from "./GlassSelect.vue";
import Icon from "./Icon.vue";
import ProviderLogo from "./ProviderLogo.vue";
import { L, isEn } from "../i18n";

// 「转发地址」管理：连接 Cloudflare（账号授权为主，粘贴只读 API 令牌为辅）、同步、给地址起显示名、手动登记。
// 令牌只经 stdin 交给 wicket，填完就清掉，之后不会再显示。Wicket 只读转发规则，从不改 Cloudflare 里的设置。
const props = defineProps<{ accounts: Account[] }>();
const emit = defineEmits<{ close: []; changed: []; toast: [text: string] }>();

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const dialog = ref<HTMLDialogElement>();

const status = ref<AliasStatus | null>(null);
const list = ref<Alias[]>([]);
const loading = ref(false);
const loadError = ref("");
/** 最近一次同步跳过的规则（只在同步 / 连接后有） */
const skipped = ref<AliasSkipped[]>([]);

async function load() {
  loading.value = true;
  loadError.value = "";
  try {
    // list 只读本地文件，先出来；status 要问一次 wrangler，慢 1–2 秒
    const [l, s] = await Promise.all([aliasApi.list(), aliasApi.status()]);
    list.value = l;
    status.value = s;
    for (const a of l) drafts[a.address] = a.label;
  } catch (e) {
    loadError.value = errText(e);
  } finally {
    loading.value = false;
  }
}

async function reloadList() {
  list.value = await aliasApi.list();
  for (const a of list.value) drafts[a.address] = a.label;
  emit("changed");
}

function applySync(r: AliasSyncResult, auth?: string) {
  list.value = r.aliases;
  for (const a of r.aliases) drafts[a.address] = a.label;
  skipped.value = r.skipped ?? [];
  if (status.value) status.value = { ...status.value, connected: true, auth: auth ?? status.value.auth, synced_at: r.synced_at };
  emit("changed");
}

// ---------- 连接：Cloudflare 账号授权（wrangler） ----------
const wrangler = computed(() => status.value?.wrangler);
/** 正在连接的阶段；空串表示没在连。文案随语言现算 */
const connecting = ref<"" | "rules" | "token">("");
const connectingText = computed(() =>
  connecting.value === "rules"
    ? L("正在读取 Cloudflare 里的转发规则…", "Reading forwarding rules from Cloudflare…")
    : connecting.value === "token"
      ? L("正在验证令牌并同步…", "Verifying the token and syncing…")
      : "",
);
const syncedToast = (n: number) =>
  L(`已连接 Cloudflare，同步了 ${n} 个转发地址`, `Connected to Cloudflare. Synced ${n} forwarding ${n === 1 ? "address" : "addresses"}.`);
const connectError = ref("");

async function connectWrangler() {
  connecting.value = "rules";
  connectError.value = "";
  try {
    const r = await aliasApi.connect({ wrangler: true });
    applySync(r, "wrangler");
    emit("toast", syncedToast(r.aliases.length));
  } catch (e) {
    connectError.value = errText(e);
  } finally {
    connecting.value = "";
  }
}

const flow = useAuthFlow(
  () => aliasApi.login(),
  async () => {
    const s = await aliasApi.status();
    status.value = s;
    return !!s.wrangler?.logged_in;
  },
  connectWrangler,
);
const waiting = computed(() => flow.state.phase === "starting" || flow.state.phase === "waiting" || flow.state.phase === "timeout");

/** wrangler 已经授权过就直接连，否则先去浏览器里点「允许」 */
function authorize() {
  connectError.value = "";
  if (wrangler.value?.logged_in) connectWrangler();
  else flow.begin();
}

const rechecking = ref(false);
async function recheck() {
  rechecking.value = true;
  connectError.value = "";
  try {
    status.value = await aliasApi.status();
  } catch (e) {
    connectError.value = errText(e);
  } finally {
    rechecking.value = false;
  }
}

// ---------- 连接：粘贴只读 API 令牌 ----------
const token = ref("");
const tokenError = ref("");
async function connectToken() {
  if (connecting.value) return;
  if (!token.value.trim()) {
    tokenError.value = L("先把 API 令牌粘贴进来", "Paste an API token first");
    return;
  }
  connecting.value = "token";
  tokenError.value = "";
  try {
    const r = await aliasApi.connect({ token: token.value.trim() });
    applySync(r, "token");
    emit("toast", syncedToast(r.aliases.length));
  } catch (e) {
    tokenError.value = errText(e);
  } finally {
    token.value = ""; // 成功失败都不留在界面里
    connecting.value = "";
  }
}

const linkError = ref("");
async function openTokens() {
  linkError.value = "";
  try {
    await openExternal("https://dash.cloudflare.com/profile/api-tokens");
  } catch (e) {
    linkError.value = errText(e);
  }
}

// ---------- 已连接：同步 / 断开 ----------
const syncing = ref(false);
const syncError = ref("");
async function sync() {
  syncing.value = true;
  syncError.value = "";
  try {
    const r = await aliasApi.sync();
    applySync(r);
    const n = r.aliases.length;
    emit("toast", L(`已同步 ${n} 个转发地址`, `Synced ${n} forwarding ${n === 1 ? "address" : "addresses"}`));
  } catch (e) {
    syncError.value = errText(e);
  } finally {
    syncing.value = false;
  }
}

/** 断开要点两次 */
const confirmDisc = ref(false);
const discBusy = ref(false);
async function disconnect() {
  if (!confirmDisc.value) {
    confirmDisc.value = true;
    return;
  }
  discBusy.value = true;
  syncError.value = "";
  try {
    await aliasApi.disconnect();
    confirmDisc.value = false;
    skipped.value = [];
    if (status.value) status.value = { ...status.value, connected: false, auth: "" };
    emit("toast", L("已断开 Cloudflare，已同步的转发地址还在", "Disconnected from Cloudflare. Synced forwarding addresses are kept."));
  } catch (e) {
    syncError.value = errText(e);
  } finally {
    discBusy.value = false;
  }
}

const authLabel = computed(() =>
  status.value?.auth === "token" ? L("API 令牌", "API token") : status.value?.auth === "wrangler" ? L("账号授权", "Account sign-in") : "",
);

// ---------- 列表：按域名分组，显示名就地改 ----------
const { of, run, dismiss } = useOps();
const drafts = reactive<Record<string, string>>({});
const groups = computed(() => {
  const m = new Map<string, Alias[]>();
  for (const a of list.value) {
    const zone = a.zone || a.address.split("@")[1] || "";
    m.set(zone, [...(m.get(zone) ?? []), a]);
  }
  return [...m].map(([zone, items]) => ({ zone, items }));
});
const accountOf = (email: string) => props.accounts.find((a) => a.email === email || a.key === email);

function saveLabel(a: Alias) {
  const v = (drafts[a.address] ?? "").trim();
  drafts[a.address] = v;
  if (v === a.label || of(a.address).busy) return;
  run(a.address, L("保存中…", "Saving…"), () => aliasApi.label(a.address, v), async () => {
    a.label = v;
    emit("changed");
  });
}
function remove(a: Alias) {
  run(a.address, L("删除中…", "Deleting…"), () => aliasApi.remove(a.address), async () => {
    list.value = list.value.filter((x) => x.address !== a.address);
    emit("changed");
    emit("toast", L("已删除这条手动登记的转发地址", "Deleted this manually added forwarding address"));
  });
}

// ---------- 手动登记 ----------
/** 转发地址只能落到用密码绑定的邮箱（imap）里 */
const targets = computed(() => props.accounts.filter((a) => a.channel === "imap").map((a) => ({ value: a.key, label: a.email })));
const addAddr = ref("");
const addTarget = ref("");
const addBusy = ref(false);
const addError = ref("");
async function add() {
  if (addBusy.value) return;
  const address = addAddr.value.trim();
  const target = addTarget.value || targets.value[0]?.value || "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    addError.value = L("填一个完整的转发地址，比如 hello@你的域名", "Enter a full forwarding address, e.g. hello@yourdomain");
    return;
  }
  if (!target) {
    addError.value = L("先选它转发到哪个邮箱", "Choose which mailbox it forwards to");
    return;
  }
  addBusy.value = true;
  addError.value = "";
  try {
    await aliasApi.add(address, target);
    addAddr.value = "";
    await reloadList();
    emit("toast", L("已登记这个转发地址", "Forwarding address added"));
  } catch (e) {
    addError.value = errText(e);
  } finally {
    addBusy.value = false;
  }
}

function close() {
  if (connecting.value || discBusy.value) return; // wicket 还在跑
  flow.cancel();
  token.value = "";
  emit("close");
}

onMounted(() => {
  dialog.value?.showModal();
  load();
});
</script>

<template>
  <dialog ref="dialog" class="sheet alias-dialog" aria-labelledby="alias-title" @cancel.prevent="close">
    <header>
      <div class="titles">
        <h2 id="alias-title">{{ L("转发地址", "Forwarding addresses") }}</h2>
        <p>{{ L("在 Cloudflare 里配的「某个地址 → 你的邮箱」。连上后，Wicket 能认出每封信是发给哪个地址的，也能按地址筛选和授权。", "The “address → your mailbox” rules set up in Cloudflare. Once connected, Wicket can tell which address each email was sent to, and filter and grant access by address.") }}</p>
      </div>
      <button class="icon" :aria-label="L('关闭', 'Close')" :data-tip="L('关闭（Esc）', 'Close (Esc)')" data-tip-end @click="close"><Icon name="close" :size="14" /></button>
    </header>

    <div v-if="!status && loading" class="state"><div class="spinner" />{{ L("正在读取转发地址…", "Loading forwarding addresses…") }}</div>
    <div v-else-if="!status" class="state">
      <div v-report class="err">{{ loadError }}</div>
      <button class="btn" @click="load">{{ L("重试", "Retry") }}</button>
    </div>

    <div v-else class="body">
      <!-- 已连接 -->
      <section v-if="status.connected" class="panel glass-card" :aria-label="L('Cloudflare 连接', 'Cloudflare connection')">
        <div class="conn">
          <span class="dot ok" aria-hidden="true" />
          <div class="conn-text">
            <b>{{ L("已连接 Cloudflare", "Connected to Cloudflare") }}</b>
            <span class="muted">
              <template v-if="authLabel">{{ authLabel }} · </template>{{ status.synced_at ? L(`上次同步 ${relativeTime(status.synced_at)}`, `Last synced ${relativeTime(status.synced_at)}`) : L("还没有同步过", "Not synced yet") }}
            </span>
          </div>
          <button v-if="confirmDisc" class="btn" :disabled="discBusy" @click="confirmDisc = false">{{ L("返回", "Back") }}</button>
          <button v-else class="btn" :disabled="syncing" @click="sync">{{ syncing ? L("同步中…", "Syncing…") : L("同步", "Sync") }}</button>
          <button class="btn" :class="{ danger: confirmDisc }" :disabled="discBusy || syncing" @click="disconnect">
            {{ discBusy ? L("断开中…", "Disconnecting…") : confirmDisc ? L("确认断开", "Confirm disconnect") : L("断开", "Disconnect") }}
          </button>
        </div>
        <p v-if="confirmDisc" class="note warn-text">{{ L("再点一次「确认断开」。已同步的转发地址会保留，只是不能再同步。", "Click Confirm disconnect again. Synced forwarding addresses are kept, but won't sync anymore.") }}</p>
        <div v-report v-if="syncError" class="op-err selectable" role="alert">{{ syncError }}</div>
      </section>

      <!-- 没连接 -->
      <section v-else class="panel glass-card" :aria-label="L('连接 Cloudflare', 'Connect Cloudflare')">
        <div class="conn">
          <span class="dot" aria-hidden="true" />
          <div class="conn-text">
            <b>{{ L("还没有连接 Cloudflare", "Not connected to Cloudflare") }}</b>
            <span class="muted">{{ L("连上后同步你在 Email Routing 里配的转发规则", "Connect to sync the forwarding rules you set up in Email Routing") }}</span>
          </div>
        </div>

        <div v-if="connecting" class="progress" role="status">
          <div class="spinner" />{{ connectingText }}<span class="muted">{{ L("域名多时要 10–30 秒", "Can take 10–30 seconds with many domains") }}</span>
        </div>
        <template v-else-if="waiting">
          <AuthWait :state="flow.state" :hint="L('已在浏览器打开 Cloudflare 授权页，点「允许」', 'Cloudflare sign-in opened in your browser. Click Allow.')" @reopen="flow.open" @retry="flow.begin" />
          <div class="row-end">
            <button class="btn" @click="flow.cancel">{{ L("取消", "Cancel") }}</button>
            <button v-if="flow.state.phase === 'timeout'" class="btn primary" @click="flow.begin">{{ L("重试", "Retry") }}</button>
          </div>
        </template>
        <template v-else-if="wrangler && !wrangler.installed">
          <p class="note">
            <template v-if="isEn">Signing in with a Cloudflare account needs Cloudflare's official command-line tool <b>wrangler</b>. Run the line below in Terminal, then click Check again.</template>
            <template v-else>用 Cloudflare 账号授权要先装 Cloudflare 官方命令行 <b>wrangler</b>。在终端里运行下面这行，装好后点「重新检测」。</template>
          </p>
          <CopyLine :text="wrangler.install_hint" :label="L('安装命令', 'install command')" />
          <div class="row-end">
            <button class="btn primary" :disabled="rechecking" @click="recheck">{{ rechecking ? L("检测中…", "Checking…") : L("重新检测", "Check again") }}</button>
          </div>
        </template>
        <template v-else>
          <div class="authorize">
            <button class="btn primary" @click="authorize">{{ L("用 Cloudflare 账号授权", "Sign in with Cloudflare") }}</button>
            <span class="note">
              {{ wrangler?.logged_in
                ? L("这台 Mac 已经授权过 Cloudflare，点一下就能连上", "This Mac is already signed in to Cloudflare. One click to connect.")
                : L("会在浏览器里打开 Cloudflare，点「允许」就行", "Opens Cloudflare in your browser; just click Allow.") }}
            </span>
          </div>
          <p class="note">{{ L("Wicket 只读取转发规则，从不修改。授权页上写的是「读写」，因为 Cloudflare 给命令行的邮件路由权限只有这一档。", "Wicket only reads forwarding rules and never changes them. The sign-in page says “read and write” because that's the only Email Routing permission Cloudflare offers the command line.") }}</p>
        </template>
        <div v-report v-if="connectError || flow.state.error" class="op-err selectable" role="alert">{{ connectError || flow.state.error }}</div>

        <details v-if="!connecting || tokenError" class="token">
          <summary>{{ L("改用 API 令牌", "Use an API token instead") }}</summary>
          <ol>
            <li>{{ L("Cloudflare 控制台 → 我的个人资料 → API 令牌 → 创建令牌", "Cloudflare dashboard → My Profile → API Tokens → Create Token") }}</li>
            <li>{{ L("权限选", "Grant") }} <b>Zone → Zone → Read</b> {{ L("和", "and") }} <b>Zone → Email Routing Rules → Read</b></li>
            <li>{{ L("把生成的令牌粘贴到下面", "Paste the new token below") }}</li>
          </ol>
          <button type="button" class="link" @click="openTokens">{{ L("打开 Cloudflare 的 API 令牌页 ↗", "Open Cloudflare API Tokens ↗") }}</button>
          <div v-report v-if="linkError" class="link-err selectable">{{ linkError }}</div>
          <form class="token-form" @submit.prevent="connectToken">
            <input
              v-model="token" class="field" type="password" autocomplete="off" spellcheck="false" :aria-label="L('Cloudflare API 令牌', 'Cloudflare API token')"
              :placeholder="L('粘贴 API 令牌', 'Paste API token')" :disabled="!!connecting"
            />
            <button type="submit" class="btn" :disabled="!!connecting">{{ L("连接", "Connect") }}</button>
          </form>
          <p class="note">{{ L("令牌保存在本机钥匙串，连接后不会再显示。", "The token is stored in this Mac's Keychain and won't be shown again.") }}</p>
          <div v-report v-if="tokenError" class="op-err selectable" role="alert">{{ tokenError }}</div>
        </details>
      </section>

      <!-- 同步时跳过的 -->
      <section v-if="skipped.length" class="skipped" :aria-label="L('没有同步的规则', 'Rules not synced')">
        <h3>{{ L(`这 ${skipped.length} 条没有同步`, skipped.length === 1 ? "1 rule wasn't synced" : `${skipped.length} rules weren't synced`) }}</h3>
        <ul>
          <li v-for="s in skipped" :key="s.address"><span v-redact class="mono">{{ s.address }}</span><span v-redact="s.reason.includes('@')" class="muted">{{ s.reason }}</span></li>
        </ul>
      </section>

      <!-- 列表 -->
      <section v-for="g in groups" :key="g.zone" class="zone" :aria-label="L(`${g.zone} 的转发地址`, `Forwarding addresses for ${g.zone}`)">
        <h3><span v-redact>{{ g.zone }}</span><span class="count">{{ g.items.length }}</span></h3>
        <ul class="rows glass-card">
          <li v-for="a in g.items" :key="a.address" class="alias" :class="{ off: !a.enabled }">
            <div class="addr">
              <span v-redact class="mono">{{ a.address }}</span>
              <span v-if="a.catch_all" class="tag">{{ L("其他地址都算", "Catch-all") }}</span>
              <span v-if="a.source === 'manual'" class="tag">{{ L("手动登记", "Manual") }}</span>
              <span v-if="!a.enabled" class="tag">{{ L("已停用", "Disabled") }}</span>
            </div>
            <div class="target" :title="redacted ? undefined : L(`转发到 ${a.target}`, `Forwards to ${a.target}`)">
              <Icon name="forward" :size="12" />
              <ProviderLogo v-if="accountOf(a.target)" :provider="accountOf(a.target)!.provider" :size="14" />
              <span v-redact class="t-addr">{{ a.target }}</span>
            </div>
            <input
              v-model="drafts[a.address]" class="field label" type="text" maxlength="24" :aria-label="L(`${a.address} 的显示名`, `Display name for ${a.address}`)"
              :placeholder="L('起个名字', 'Add a name')" :disabled="!!of(a.address).busy"
              @blur="saveLabel(a)" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
            />
            <button
              v-if="a.source === 'manual'" class="icon" :aria-label="L(`删除 ${a.address}`, `Delete ${a.address}`)" :data-tip="L('删除这条手动登记', 'Delete this manual entry')" data-tip-end
              :disabled="!!of(a.address).busy" @click="remove(a)"
            ><Icon name="trash" :size="14" /></button>
            <span v-else class="pad" aria-hidden="true" />
            <div v-report v-if="of(a.address).error" class="op-err row-err">
              <span class="selectable">{{ of(a.address).error }}</span>
              <button class="btn" @click="of(a.address).retry?.()">{{ L("重试", "Retry") }}</button>
              <button class="btn plain" @click="dismiss(a.address); drafts[a.address] = a.label">{{ L("关闭", "Dismiss") }}</button>
            </div>
          </li>
        </ul>
      </section>
      <p v-if="!list.length" class="empty">
        {{ status.connected
          ? L("Cloudflare 里还没有转到已绑定邮箱的转发地址。", "Cloudflare has no forwarding addresses that go to your added mailboxes yet.")
          : L("还没有转发地址。连接 Cloudflare 同步过来，或者在下面手动登记。", "No forwarding addresses yet. Connect Cloudflare to sync them, or add one manually below.") }}
      </p>

      <!-- 手动登记 -->
      <section class="manual" :aria-label="L('手动登记', 'Add manually')">
        <h3>{{ L("手动登记一个", "Add one manually") }}</h3>
        <p class="note">{{ L("不用 Cloudflare 的转发服务也能用：填上地址和它转到的邮箱。", "Works without Cloudflare's forwarding too: enter the address and the mailbox it forwards to.") }}</p>
        <form class="add" @submit.prevent="add">
          <input
            v-model="addAddr" v-redact="addAddr.includes('@')" class="field" type="text" autocomplete="off" spellcheck="false"
            :aria-label="L('转发地址', 'Forwarding address')" :placeholder="L('hello@你的域名', 'hello@yourdomain')" :disabled="addBusy"
          />
          <Icon name="forward" :size="14" class="arrow" />
          <GlassSelect
            v-if="targets.length" :model-value="addTarget || targets[0].value" :options="targets" :aria-label="L('转发到哪个邮箱', 'Forwards to mailbox')"
            :disabled="addBusy" redact @update:model-value="(v: string) => (addTarget = v)"
          />
          <span v-else class="note">{{ L("先绑定一个邮箱", "Add a mailbox first") }}</span>
          <button type="submit" class="btn" :disabled="addBusy || !targets.length">{{ addBusy ? L("登记中…", "Adding…") : L("登记", "Add") }}</button>
        </form>
        <div v-report v-if="addError" class="op-err selectable" role="alert">{{ addError }}</div>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.alias-dialog { width: min(640px, 94vw); max-height: 88vh; }
.alias-dialog[open] { display: flex; flex-direction: column; }
header { flex: none; display: flex; align-items: flex-start; gap: 12px; padding: 16px 12px 8px 24px; }
.titles { flex: 1; min-width: 0; }
h2 { margin: 0; font-size: 15px; font-weight: 600; }
.titles p { margin: 4px 0 0; font-size: 12px; line-height: 1.5; color: var(--text-3); }
.body { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 24px 20px; display: flex; flex-direction: column; gap: 16px; }
h3 { margin: 0 0 8px; font-size: 12px; font-weight: 600; color: var(--text-2); display: flex; align-items: center; gap: 6px; }
.count { font-weight: 500; color: var(--text-3); font-variant-numeric: tabular-nums; }
.panel { padding: 12px 14px; border-radius: var(--r-l); display: flex; flex-direction: column; gap: 10px; }
.conn { display: flex; align-items: center; gap: 10px; }
.dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--border-strong); }
.dot.ok { background: var(--success); }
.conn-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.conn-text b { font-weight: 600; }
.muted { color: var(--text-3); font-size: 12px; }
.note { margin: 0; font-size: 12px; line-height: 1.5; color: var(--text-3); }
.note b { color: var(--text-2); font-weight: 600; }
.warn-text { color: var(--warn); }
.progress { display: flex; align-items: center; gap: 8px; color: var(--text); }
.progress .spinner { width: 14px; height: 14px; flex: none; }
.authorize { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.row-end { display: flex; justify-content: flex-end; gap: 8px; }
.token { font-size: 12.5px; color: var(--text-2); }
.token summary { cursor: pointer; color: var(--text-2); font-weight: 500; width: fit-content; }
.token[open] summary { margin-bottom: 8px; }
.token ol { margin: 0 0 6px; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
.token b { color: var(--text); font-weight: 600; }
.token-form { display: flex; gap: 8px; margin: 8px 0 6px; }
.token-form .field { flex: 1; min-width: 0; }
button.link { border: 0; background: transparent; padding: 0; color: var(--accent); cursor: pointer; font-size: 12.5px; }
button.link:hover { text-decoration: underline; }
.link-err { margin-top: 4px; color: var(--error); font-size: 12px; }
.op-err {
  display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 6px;
  background: var(--bg-error); color: var(--error); word-break: break-word; white-space: pre-wrap;
}
.op-err span { flex: 1; }
button.btn.plain { border-color: transparent; background: transparent; }

.skipped ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.skipped li { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; font-size: 12.5px; }
.mono { font: 12.5px/1.4 var(--mono); color: var(--text); overflow-wrap: anywhere; }

.rows { list-style: none; margin: 0; padding: 0; border-radius: var(--r-l); }
.alias {
  display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) 112px 28px; align-items: center; gap: 4px 10px;
  padding: 8px 8px 8px 14px;
}
.alias + .alias { border-top: 1px solid var(--hairline); }
.alias.off .addr .mono, .alias.off .target { opacity: 0.55; }
.addr { min-width: 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.target { min-width: 0; display: flex; align-items: center; gap: 6px; color: var(--text-2); font-size: 12px; }
.t-addr { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.label { height: 26px; padding: 3px 8px; font-size: 12.5px; }
.pad { width: 28px; }
.row-err { grid-column: 1 / -1; font-size: 12px; }
.empty { margin: 0; color: var(--text-3); }

.manual { padding-top: 12px; border-top: 1px solid var(--hairline); }
.manual .note { margin: -4px 0 8px; }
.add { display: flex; align-items: center; gap: 8px; }
.add .field { flex: 1; min-width: 0; }
.add .arrow { flex: none; color: var(--text-3); }
.add :deep(.gselect) { flex: 1; min-width: 0; }
.manual .op-err { margin-top: 8px; }
</style>
