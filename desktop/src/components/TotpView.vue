<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { totp } from "../api";
import { isTotpError, type TotpAddResult, type TotpCode, type TotpCodeError, type TotpItem } from "../types";
import { copyText } from "../util";
import { play } from "../soundSettings";
import Icon from "./Icon.vue";
import TotpAddDialog from "./TotpAddDialog.vue";
import TotpLogo from "./TotpLogo.vue";
import RollingCode from "./RollingCode.vue";
import { popupMenu } from "../native";
import { sparkle } from "../fx/sparkle";
import { L, isEn } from "../i18n";

// 身份验证器：每个网站一张卡片，显示当前动态码和倒计时，点一下复制。
// 刷新策略：进来时调一次 `totp codes`；按各条目的 expires_at，到点时再调一次（所有条目合并成一次调用）；
// 中间的倒计时在本地算。视图卸载或窗口隐藏时停掉计时器。密钥从不经过这里。
const emit = defineEmits<{ toast: [message: string]; count: [n: number]; loading: [busy: boolean] }>();

const items = ref<TotpItem[]>([]);
const codes = ref<Record<string, TotpCode | TotpCodeError>>({});
const ready = ref(false);
const listLoading = ref(false);
const listError = ref("");
const codesBusy = ref(false);
const codesError = ref("");
const query = ref("");
const searchInput = ref<HTMLInputElement>();
const now = ref(Date.now());

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- 读取 ----------
async function loadList() {
  listLoading.value = true;
  emit("loading", true);
  try {
    items.value = await totp.list();
    listError.value = "";
    ready.value = true;
    emit("count", items.value.length);
  } catch (e) {
    listError.value = errText(e);
  } finally {
    listLoading.value = false;
    emit("loading", codesBusy.value);
  }
}

let codesTimer: number | undefined;
let codesToken = 0;
async function loadCodes() {
  clearTimeout(codesTimer);
  const token = ++codesToken;
  codesBusy.value = true;
  try {
    const rows = await totp.codes();
    if (token !== codesToken) return;
    codes.value = Object.fromEntries(rows.map((r) => [r.id, r]));
    codesError.value = "";
    schedule(rows);
  } catch (e) {
    if (token !== codesToken) return;
    codesError.value = errText(e);
    // 整次调用失败（比如 wicket 不在了）：10 秒后再试，不刷屏
    if (visible()) codesTimer = window.setTimeout(loadCodes, 10_000);
  } finally {
    if (token === codesToken) {
      codesBusy.value = false;
      emit("loading", listLoading.value);
    }
  }
}

/** 最早失效的那个码到点时再取一次；略晚 300ms，免得正好卡在边界上拿回旧码。 */
function schedule(rows: (TotpCode | TotpCodeError)[]) {
  clearTimeout(codesTimer);
  const ends = rows.filter((r): r is TotpCode => !isTotpError(r)).map((r) => r.expires_at);
  if (!ends.length || !visible()) return;
  const wait = Math.max(500, Math.min(...ends) * 1000 - Date.now() + 300);
  codesTimer = window.setTimeout(loadCodes, wait);
}

async function refresh() {
  await Promise.all([loadList(), loadCodes()]);
}

// ---------- 本地倒计时：每整秒更新一次数字（环是 CSS 动画自己连续转，不靠这里） ----------
let clock: number | undefined;
function tick() {
  now.value = Date.now();
  clock = window.setTimeout(tick, 1000 - (now.value % 1000) + 5);
}
const visible = () => document.visibilityState === "visible";
function startClock() {
  if (clock === undefined) tick();
}
function stopClock() {
  clearTimeout(clock);
  clock = undefined;
  clearTimeout(codesTimer);
}
function onVisibility() {
  if (visible()) {
    now.value = Date.now();
    startClock();
    loadCodes();
  } else stopClock();
}

type Shown =
  | { kind: "ok"; code: string; next: string; left: number; period: number }
  | { kind: "error"; message: string }
  | { kind: "wait" };

/** 当前该显示的码：还没到 expires_at 用 code；刚过期、新码还在路上时先用 next 顶上。 */
function shown(id: string): Shown {
  const c = codes.value[id];
  if (!c) return { kind: "wait" };
  if (isTotpError(c)) return { kind: "error", message: c.error };
  const t = now.value / 1000;
  if (t < c.expires_at) return { kind: "ok", code: c.code, next: c.next, left: c.expires_at - t, period: c.period };
  if (t < c.expires_at + c.period) return { kind: "ok", code: c.next, next: "", left: c.expires_at + c.period - t, period: c.period };
  return { kind: "wait" };
}

/** 482913 → 482 913；8 位 → 4 + 4。 */
const group = (code: string) => {
  const h = Math.ceil(code.length / 2);
  return `${code.slice(0, h)} ${code.slice(h)}`;
};
const WARN_AT = 5;
const isWarn = (id: string) => {
  const s = shown(id);
  return s.kind === "ok" && s.left <= WARN_AT;
};
const R = 11;
const CIRC = 2 * Math.PI * R;

/**
 * 倒计时环：一个码一段 CSS 动画，时长 = 周期，用负的 delay 从「已经过去的秒数」处接上，之后由合成线程连续走完。
 * 同一个码只算一次（按 id + 到期时间缓存），每秒的重渲染不会改 delay，环不会跳。
 */
const ringCache = new Map<string, Record<string, string>>();
function ringStyle(id: string, s: { left: number; period: number }) {
  const c = codes.value[id];
  const end = c && !isTotpError(c) ? (now.value / 1000 < c.expires_at ? c.expires_at : c.expires_at + c.period) : 0;
  const k = `${id}:${end}`;
  let st = ringCache.get(k);
  if (!st) {
    st = {
      "--circ": String(CIRC),
      "--period": `${s.period}s`,
      "--elapsed": `${-(s.period - s.left).toFixed(3)}s`,
      "--steps": String(s.period),
    };
    ringCache.set(k, st);
    if (ringCache.size > 64) ringCache.delete(ringCache.keys().next().value!);
  }
  return st;
}

// ---------- 搜索 ----------
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return items.value;
  return items.value.filter((x) => x.issuer.toLowerCase().includes(q) || x.account.toLowerCase().includes(q));
});
function onSearchKey(e: KeyboardEvent) {
  if (e.key === "Escape") {
    query.value = "";
    searchInput.value?.blur();
  }
}

// ---------- 复制 ----------
const copiedId = ref("");
let copiedTimer: number | undefined;
async function copy(item: TotpItem) {
  const s = shown(item.id);
  if (s.kind !== "ok") return;
  if (await copyText(s.code)) {
    copiedId.value = item.id;
    play("copy");
    sparkle();
    clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => (copiedId.value = ""), 1600);
    emit("toast", L(`已复制 ${item.issuer} 的动态码`, `Copied ${item.issuer} code`));
  } else emit("toast", L("没能写入剪贴板，请手动选中复制", "Couldn't copy to the clipboard. Select and copy it manually."));
}

// ---------- 右键 / ⋯：macOS 原生菜单 ----------
const menuFor = ref("");
async function openMenu(item: TotpItem, e: MouseEvent) {
  menuFor.value = item.id;
  const s = shown(item.id);
  await popupMenu([
    { label: L("复制动态码", "Copy code"), disabled: s.kind !== "ok", action: () => copy(item) },
    { label: L("重命名…", "Rename…"), action: () => startRename(item) },
    { label: L("设置图标…", "Set icon…"), action: () => startIcon(item) },
    { separator: true },
    { label: L("删除…", "Delete…"), danger: true, action: () => startRemove(item) },
  ], e);
  menuFor.value = "";
}

// ---------- 方向键在卡片之间走：按实际排版找上下左右的邻居 ----------
function onCardKey(e: KeyboardEvent, item: TotpItem) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    copy(item);
    return;
  }
  const dirs: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
  const d = dirs[e.key];
  if (!d) return;
  e.preventDefault();
  const cards = [...document.querySelectorAll<HTMLElement>(".totp .card")];
  const me = (e.currentTarget as HTMLElement).getBoundingClientRect();
  let best: HTMLElement | null = null, bestD = Infinity;
  for (const c of cards) {
    const r = c.getBoundingClientRect();
    const dx = r.left - me.left, dy = r.top - me.top;
    const along = d[0] ? dx * d[0] : dy * d[1];
    if (along <= 2) continue;
    const across = d[0] ? Math.abs(dy) : Math.abs(dx);
    const dist = along + across * 3;
    if (dist < bestD) [best, bestD] = [c, dist];
  }
  best?.focus();
  best?.scrollIntoView({ block: "nearest" });
}

// ---------- 重命名 ----------
const renaming = ref<TotpItem | null>(null);
const renameIssuer = ref("");
const renameAccount = ref("");
const renameBusy = ref(false);
const renameError = ref("");
const renameDialog = ref<HTMLDialogElement>();
const renameInput = ref<HTMLInputElement>();
async function startRename(item: TotpItem) {
  renaming.value = item;
  renameIssuer.value = item.issuer;
  renameAccount.value = item.account;
  renameError.value = "";
  await nextTick();
  renameDialog.value?.showModal();
  renameInput.value?.select();
}
async function submitRename() {
  const it = renaming.value;
  if (!it || renameBusy.value) return;
  if (!renameIssuer.value.trim()) {
    renameError.value = L("服务名不能空着", "Service name can't be empty");
    return;
  }
  renameBusy.value = true;
  renameError.value = "";
  try {
    const r = await totp.rename(it.id, renameIssuer.value.trim(), renameAccount.value.trim());
    items.value = items.value.map((x) => (x.id === it.id ? r.item : x));
    renameBusy.value = false;
    closeRename();
    emit("toast", L(`已改名为 ${r.item.issuer}`, `Renamed to ${r.item.issuer}`));
  } catch (e) {
    renameError.value = errText(e);
  } finally {
    renameBusy.value = false;
  }
}
function closeRename() {
  if (renameBusy.value) return;
  renameDialog.value?.close();
  renaming.value = null;
}

// ---------- 图标：填站点地址从站点取，或者自己选一张图 ----------
// 常见服务给一个建议地址，省得手打；内部服务只能自己填。
const SITE_HINTS: Record<string, string> = {
  github: "github.com", gitlab: "gitlab.com", google: "accounts.google.com", cloudflare: "dash.cloudflare.com",
  microsoft: "www.microsoft.com", aws: "aws.amazon.com", amazon: "www.amazon.com", apple: "www.apple.com",
  slack: "slack.com", discord: "discord.com", dropbox: "www.dropbox.com", npm: "www.npmjs.com",
  openai: "openai.com", vercel: "vercel.com", notion: "www.notion.so", figma: "www.figma.com",
  paypal: "www.paypal.com", aliyun: "www.aliyun.com", binance: "www.binance.com", coinbase: "www.coinbase.com",
};
const ICON_MAX_BYTES = 256 * 1024;
const iconFor = ref<TotpItem | null>(null);
const iconSite = ref("");
const iconBusy = ref(false);
const iconError = ref("");
const iconCert = ref(false);
const iconDialog = ref<HTMLDialogElement>();
const iconInput = ref<HTMLInputElement>();
const iconFile = ref<HTMLInputElement>();
function siteHint(item: TotpItem): string {
  const name = item.issuer.trim().toLowerCase();
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) return name; // 服务名本身就是域名
  return SITE_HINTS[name.split(/[\s.(（]/)[0] ?? ""] ?? "";
}
async function startIcon(item: TotpItem) {
  iconFor.value = item;
  iconSite.value = item.site || siteHint(item);
  iconError.value = "";
  iconCert.value = false;
  await nextTick();
  iconDialog.value?.showModal();
  iconInput.value?.select();
}
function applyIcon(item: TotpItem) {
  items.value = items.value.map((x) => (x.id === item.id ? item : x));
  iconFor.value = item;
}
async function runIcon(job: () => Promise<{ item: TotpItem }>, done: string) {
  if (!iconFor.value || iconBusy.value) return;
  iconBusy.value = true;
  iconError.value = "";
  try {
    applyIcon((await job()).item);
    iconCert.value = false;
    emit("toast", done);
  } catch (e) {
    iconError.value = errText(e);
    iconCert.value = iconError.value.includes("证书");
  } finally {
    iconBusy.value = false;
  }
}
function fetchIcon(insecure = false) {
  const it = iconFor.value;
  const url = iconSite.value.trim();
  if (!it) return;
  if (!url) {
    iconError.value = L("先填站点地址，比如 gitlab.example.com", "Enter a site address first, e.g. gitlab.example.com");
    iconInput.value?.focus();
    return;
  }
  void runIcon(() => totp.site(it.id, url, insecure), L(`已取到 ${it.issuer} 的图标`, `Got the icon for ${it.issuer}`));
}
function pickIcon(e: Event) {
  const it = iconFor.value;
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!it || !file) return;
  if (file.size > ICON_MAX_BYTES) {
    iconError.value = L("图片太大（上限 256 KB），换一张小一点的", "Image is too large (max 256 KB). Pick a smaller one.");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => void runIcon(() => totp.icon(it.id, String(reader.result)), L("图标已换", "Icon updated"));
  reader.onerror = () => (iconError.value = L("这张图片读不出来", "Couldn't read this image"));
  reader.readAsDataURL(file);
}
function resetIcon() {
  const it = iconFor.value;
  if (!it) return;
  void runIcon(async () => {
    const r = await totp.iconClear(it.id);
    return it.site ? totp.site(it.id, "") : r;
  }, L("已恢复默认图标", "Restored the default icon"));
  iconSite.value = "";
}
function closeIcon() {
  if (iconBusy.value) return;
  iconDialog.value?.close();
  iconFor.value = null;
}

// ---------- 删除：二次确认 ----------
const removing = ref<TotpItem | null>(null);
const removeBusy = ref(false);
const removeError = ref("");
const removeDialog = ref<HTMLDialogElement>();
const removeCancel = ref<HTMLButtonElement>();
async function startRemove(item: TotpItem) {
  removing.value = item;
  removeError.value = "";
  await nextTick();
  removeDialog.value?.showModal();
  removeCancel.value?.focus(); // 默认焦点在「取消」，误按回车不会删
}
async function confirmRemove() {
  const it = removing.value;
  if (!it || removeBusy.value) return;
  removeBusy.value = true;
  removeError.value = "";
  try {
    await totp.remove(it.id);
    items.value = items.value.filter((x) => x.id !== it.id);
    const { [it.id]: _gone, ...rest } = codes.value;
    codes.value = rest;
    emit("count", items.value.length);
    removeBusy.value = false;
    closeRemove();
    emit("toast", L(`已删除 ${it.issuer} 的动态码`, `Deleted ${it.issuer} code`));
  } catch (e) {
    removeError.value = errText(e);
  } finally {
    removeBusy.value = false;
  }
}
function closeRemove() {
  if (removeBusy.value) return;
  removeDialog.value?.close();
  removing.value = null;
}

// ---------- 添加 ----------
const adding = ref(false);
const addTab = ref<"scan" | "manual" | "import">("scan");
function openAdd(tab: "scan" | "manual" | "import" = "scan") {
  addTab.value = tab;
  adding.value = true;
}
function onAdded(r: TotpAddResult) {
  if (r.added.length) refresh();
}

const label = (x: TotpItem) => (x.account ? `${x.issuer} · ${x.account}` : x.issuer);

onMounted(() => {
  refresh();
  startClock();
  document.addEventListener("visibilitychange", onVisibility);
});
onBeforeUnmount(() => {
  stopClock();
  codesToken++;
  clearTimeout(copiedTimer);
  document.removeEventListener("visibilitychange", onVisibility);
  emit("loading", false);
});

defineExpose({
  refresh,
  focusSearch: () => {
    searchInput.value?.focus();
    searchInput.value?.select();
  },
  openAdd,
});
</script>

<template>
  <section class="totp" :aria-label="L('身份验证器', 'Authenticator')">
    <div v-if="!ready && listLoading" class="state grow"><div class="spinner" />{{ L("正在读取身份验证器…", "Loading Authenticator…") }}</div>
    <div v-else-if="!ready && listError" class="state grow">
      <div v-report class="err">{{ listError }}</div>
      <button class="btn" @click="refresh">{{ L("重试", "Retry") }}</button>
    </div>

    <!-- 空态 -->
    <div v-else-if="ready && !items.length" class="empty grow">
      <div class="empty-inner">
        <span class="hero glass-rim" aria-hidden="true"><Icon name="authenticator" :size="30" /></span>
        <h2>{{ L("把网站的两步验证绑定到这里", "Keep your two-factor codes here") }}</h2>
        <p class="lead">
          {{ L("GitHub、Google、Cloudflare 这些网站开启两步验证时会给你一个二维码。", "When you turn on two-factor authentication on GitHub, Google, Cloudflare and others, they show a QR code.") }}<br />
          {{ L("扫进来以后，登录要的 6 位动态码就在这里拿，和邮件验证码放在一起。", "Scan it here, and the 6-digit sign-in codes live right next to your email verification codes.") }}
        </p>
        <div class="empty-actions">
          <button class="btn primary big" @click="openAdd('scan')"><Icon name="scan" />{{ L("扫码添加", "Scan QR code") }}</button>
          <button class="btn big" @click="openAdd('import')"><Icon name="import" />{{ L("从其他验证器导入", "Import from another app") }}</button>
        </div>
        <p class="fine">{{ L("在用 Google Authenticator、Aegis、2FAS、1Password？导出后一次搬过来，重复的自动跳过。", "Using Google Authenticator, Aegis, 2FAS or 1Password? Export and bring everything over at once; duplicates are skipped.") }}<br />{{ L("密钥保存在本机钥匙串，只用来算动态码。", "Secrets stay in this Mac's Keychain and are only used to generate codes.") }}</p>
      </div>
    </div>

    <template v-else-if="ready">
      <div class="bar">
        <label class="search">
          <Icon name="search" :size="14" class="lens" />
          <input
            ref="searchInput" v-model="query" type="search" :placeholder="L('搜索服务名或账号', 'Search services or accounts')" :aria-label="L('搜索身份验证器', 'Search Authenticator')"
            @keydown="onSearchKey"
          />
          <kbd v-if="!query" aria-hidden="true">/</kbd>
          <button v-else type="button" class="clear" :aria-label="L('清除搜索', 'Clear search')" @click="query = ''"><Icon name="close" :size="12" /></button>
        </label>
        <span class="spacer" />
        <button class="btn" :data-tip="L('从其他验证器导入', 'Import from another app')" @click="openAdd('import')"><Icon name="import" />{{ L("导入", "Import") }}</button>
        <button class="btn primary" @click="openAdd('scan')"><Icon name="plus" />{{ L("添加", "Add") }}</button>
      </div>

      <div v-if="codesError" class="warn" role="alert">
        <span class="selectable">{{ L("动态码没能刷新：", "Couldn't refresh codes: ") }}{{ codesError }}</span>
        <button class="btn" :disabled="codesBusy" @click="loadCodes">{{ L("重试", "Retry") }}</button>
      </div>
      <div v-if="listError" class="warn" role="alert">
        <span class="selectable">{{ L("列表没能刷新，下面是上次读到的内容：", "Couldn't refresh the list; showing the last copy: ") }}{{ listError }}</span>
        <button class="btn" :disabled="listLoading" @click="loadList">{{ L("重试", "Retry") }}</button>
      </div>

      <div class="scroll">
        <div v-if="!filtered.length" class="state">{{ L(`没有找到「${query.trim()}」`, `No results for “${query.trim()}”`) }}</div>
        <ul v-else class="grid" role="list">
          <li
            v-for="it in filtered"
            :key="it.id"
            class="card glass-card lift"
            tabindex="0"
            :aria-label="L(`${label(it)}，回车复制动态码`, `${label(it)}, press Return to copy the code`)"
            :class="{
              expiring: isWarn(it.id),
              broken: shown(it.id).kind === 'error',
              copied: copiedId === it.id,
              'menu-open': menuFor === it.id,
            }"
            @click="copy(it)"
            @keydown.self="onCardKey($event, it)"
            @contextmenu.prevent="openMenu(it, $event)"
          >
            <div class="head">
              <TotpLogo :issuer="it.issuer" :icon="it.icon" :size="32" />
              <div class="who">
                <span class="issuer">{{ it.issuer }}</span>
                <span v-redact="!!it.account" class="account">{{ it.account || "—" }}</span>
              </div>
              <button class="icon more" :aria-label="L(`${label(it)} 的更多操作`, `More actions for ${label(it)}`)" aria-haspopup="menu" tabindex="-1" @click.stop="openMenu(it, $event)">
                <Icon name="more" :size="14" />
              </button>
            </div>

            <template v-for="s in [shown(it.id)]" :key="s.kind">
              <div v-if="s.kind === 'error'" class="error-body" @click.stop>
                <p v-report class="err selectable">{{ s.message }}</p>
                <button class="btn" :disabled="codesBusy" @click="loadCodes">{{ L("重试", "Retry") }}</button>
              </div>
              <div v-else class="body">
                <button
                  class="code"
                  :disabled="s.kind !== 'ok'"
                  :aria-label="s.kind === 'ok' ? L(`复制 ${it.issuer} 的动态码 ${s.code}`, `Copy ${it.issuer} code ${s.code}`) : L('动态码读取中', 'Loading code')"
                  @click.stop="copy(it)"
                >
                  <RollingCode v-redact="s.kind === 'ok'" class="digits" :text="s.kind === 'ok' ? group(s.code) : '··· ···'" />
                  <span class="copy-hint" aria-hidden="true"><Icon name="copy" :size="14" /></span>
                  <!-- 复制后码上闪一下勾和「已复制」 -->
                  <Transition name="stamp">
                    <span v-if="copiedId === it.id" class="stamp" aria-hidden="true"><Icon name="check" :size="15" />{{ L("已复制", "Copied") }}</span>
                  </Transition>
                </button>
                <span v-if="s.kind === 'ok'" class="ring" role="timer" :aria-label="L(`${Math.ceil(s.left)} 秒后换码`, `New code in ${Math.ceil(s.left)} s`)">
                  <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
                    <circle class="track" cx="15" cy="15" :r="R" />
                    <circle
                      :key="`${it.id}:${s.code}`" class="bar-arc" cx="15" cy="15" :r="R"
                      :stroke-dasharray="CIRC" :style="ringStyle(it.id, s)"
                    />
                  </svg>
                  <span class="secs">{{ Math.ceil(s.left) }}</span>
                </span>
              </div>
              <div v-if="s.kind === 'ok' && s.left <= WARN_AT && s.next" class="next">
                {{ L("下一个", "Next") }} <span v-redact class="next-digits">{{ group(s.next) }}</span>
              </div>
            </template>
          </li>
        </ul>
      </div>
    </template>

    <!-- 重命名 -->
    <dialog v-if="renaming" ref="renameDialog" class="sheet small" aria-labelledby="rn-title" @cancel.prevent="closeRename">
      <form class="dlg" @submit.prevent="submitRename">
        <h2 id="rn-title">{{ L("重命名", "Rename") }}</h2>
        <label class="row">
          <span class="lbl">{{ L("服务名", "Service") }}</span>
          <input ref="renameInput" v-model="renameIssuer" class="field" type="text" :disabled="renameBusy" />
        </label>
        <label class="row">
          <span class="lbl">{{ L("账号", "Account") }}<span class="opt">{{ L("（可不填）", " (optional)") }}</span></span>
          <input v-model="renameAccount" v-redact="!!renameAccount" class="field" type="text" :disabled="renameBusy" />
        </label>
        <p class="fine-left">{{ L("只改这里显示的名字，动态码不变。", "Only changes the name shown here. The code stays the same.") }}</p>
        <div v-report v-if="renameError" class="op-err selectable" role="alert">{{ renameError }}</div>
        <footer>
          <button type="button" class="btn" :disabled="renameBusy" @click="closeRename">{{ L("取消", "Cancel") }}</button>
          <button type="submit" class="btn primary" :disabled="renameBusy">{{ renameBusy ? L("保存中…", "Saving…") : L("保存", "Save") }}</button>
        </footer>
      </form>
    </dialog>

    <!-- 设置图标 -->
    <dialog v-if="iconFor" ref="iconDialog" class="sheet small" aria-labelledby="ic-title" @cancel.prevent="closeIcon">
      <form class="dlg" @submit.prevent="fetchIcon()">
        <div class="rm-head">
          <TotpLogo :issuer="iconFor.issuer" :icon="iconFor.icon" :size="44" />
          <h2 id="ic-title">{{ L(`${iconFor.issuer} 的图标`, `Icon for ${iconFor.issuer}`) }}</h2>
        </div>
        <label class="row">
          <span class="lbl">{{ L("站点地址", "Site address") }}</span>
          <input
            ref="iconInput" v-model="iconSite" class="field" type="text" inputmode="url" spellcheck="false"
            autocapitalize="off" autocomplete="off" placeholder="gitlab.example.com" :disabled="iconBusy"
          />
        </label>
        <p class="fine-left">{{ L("Wicket 从这台电脑直接去这个站点取它自己的图标，内网站点也可以，不经过别的服务。", "Wicket fetches the icon straight from that site on this Mac. Intranet sites work too; no other service is involved.") }}</p>
        <div v-report v-if="iconError" class="op-err selectable" role="alert">
          {{ iconError }}
          <button v-if="iconCert" type="button" class="btn ic-retry" :disabled="iconBusy" @click="fetchIcon(true)">{{ L("忽略证书再取", "Ignore certificate and retry") }}</button>
        </div>
        <input ref="iconFile" class="ic-file" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/x-icon,.ico" tabindex="-1" aria-hidden="true" @change="pickIcon" />
        <footer class="ic-foot">
          <button v-if="iconFor.icon || iconFor.site" type="button" class="btn" :disabled="iconBusy" @click="resetIcon">{{ L("恢复默认", "Reset") }}</button>
          <button type="button" class="btn" :disabled="iconBusy" @click="iconFile?.click()">{{ L("选一张图片…", "Choose image…") }}</button>
          <span class="ic-gap" />
          <button type="button" class="btn" :disabled="iconBusy" @click="closeIcon">{{ L("完成", "Done") }}</button>
          <button type="submit" class="btn primary" :disabled="iconBusy">{{ iconBusy ? L("正在取…", "Fetching…") : L("取图标", "Fetch icon") }}</button>
        </footer>
      </form>
    </dialog>

    <!-- 删除确认 -->
    <dialog v-if="removing" ref="removeDialog" class="sheet small" aria-labelledby="rm-title" @cancel.prevent="closeRemove">
      <div class="dlg">
        <div class="rm-head">
          <TotpLogo :issuer="removing.issuer" :icon="removing.icon" :size="36" />
          <h2 id="rm-title">{{ L("删除「", "Delete code for “") }}{{ removing.issuer }}<template v-if="removing.account"> · <span v-redact>{{ removing.account }}</span></template>{{ L("」的动态码？", "”?") }}</h2>
        </div>
        <p class="rm-text">
          <template v-if="isEn">This also deletes the secret saved in Keychain. <b>It can't be undone</b>, and this app will no longer be able to generate {{ removing.issuer }} codes.</template>
          <template v-else>会同时删掉钥匙串里保存的密钥，<b>删除后无法恢复</b>，这个 App 再也算不出 {{ removing.issuer }} 的动态码。</template>
        </p>
        <p class="rm-text">
          {{ L(`删除前，请先在 ${removing.issuer} 的安全设置里换绑到别的身份验证器，或者确认手上有它给的备份码，免得登录不上。`, `Before deleting, move ${removing.issuer} to another authenticator in its security settings, or make sure you have its backup codes, so you don't get locked out.`) }}
        </p>
        <div v-report v-if="removeError" class="op-err selectable" role="alert">{{ removeError }}</div>
        <footer>
          <button ref="removeCancel" type="button" class="btn" :disabled="removeBusy" @click="closeRemove">{{ L("取消", "Cancel") }}</button>
          <button type="button" class="btn danger" :disabled="removeBusy" @click="confirmRemove">
            {{ removeBusy ? L("删除中…", "Deleting…") : L("删除", "Delete") }}
          </button>
        </footer>
      </div>
    </dialog>

    <TotpAddDialog v-if="adding" :initial-tab="addTab" @close="adding = false" @added="onAdded" />
  </section>
</template>

<style scoped>
.totp { grid-row: 2; grid-column: 2 / span 2; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.grow { flex: 1; }
.bar { flex: none; display: flex; align-items: center; gap: 8px; padding: 16px 24px 8px; }
.spacer { flex: 1; }
.search {
  display: flex; align-items: center; gap: 6px; height: 30px; width: min(320px, 100%);
  padding: 0 6px 0 8px; border-radius: 8px; color: var(--text-3);
  background: var(--btn-fill); box-shadow: var(--btn-shadow);
}
.search:focus-within { box-shadow: inset 0 0 0 1px var(--accent), 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent); }
.search input { flex: 1; min-width: 0; border: 0; background: transparent; outline: none; color: var(--text); }
.search input::-webkit-search-cancel-button { display: none; }
.clear { border: 0; background: transparent; color: var(--text-3); cursor: pointer; padding: 2px; display: grid; place-items: center; border-radius: 50%; }
.clear:hover { color: var(--text); }
.warn {
  margin: 4px 24px; padding: 8px 12px; border-radius: var(--radius); background: var(--bg-warn); color: var(--warn);
  display: flex; align-items: center; gap: 12px; font-size: 12.5px;
}
.warn span { flex: 1; word-break: break-word; }
.scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 24px 24px; }
.grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 12px; }

.card {
  position: relative; display: flex; flex-direction: column; gap: 10px; padding: 14px 14px 12px 16px;
  border-radius: 14px; cursor: pointer; outline: none;
}
.card:focus-visible { box-shadow: inset 0 0 0 2px var(--accent), var(--glass-card-shadow); }
.card:active:not(.broken) { scale: 0.985; }
.card.copied, .card.copied:hover {
  box-shadow: inset 0 0 0 1.5px var(--accent), 0 0 26px -6px color-mix(in srgb, var(--accent) 55%, transparent), var(--glass-card-shadow);
}
.card.broken { cursor: default; }
.head { display: flex; align-items: center; gap: 10px; min-width: 0; }
.who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.issuer { font-weight: 600; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.account { font-size: 12px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.more { width: 26px; height: 26px; opacity: 0; }
.card:hover .more, .card.menu-open .more, .more:focus-visible { opacity: 1; }

.body { display: flex; align-items: center; gap: 8px; }
.code {
  position: relative; flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 2px 6px; margin-left: -6px;
  border: 0; border-radius: var(--r-s); background: transparent; color: var(--text); cursor: pointer; text-align: left;
}
.code:hover:not(:disabled) { background: var(--bg-hover); }
.code:disabled { cursor: default; color: var(--text-3); }
.digits { font: 600 28px/1.15 var(--mono); letter-spacing: 1px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.copy-hint { color: var(--text-3); opacity: 0; }
.card:hover .copy-hint, .card.copied .copy-hint, .code:focus-visible .copy-hint { opacity: 1; }
.card.copied .copy-hint { opacity: 0; }
.card.copied .digits { opacity: 0.25; transition: opacity var(--dur) ease; }
.stamp {
  position: absolute; left: 4px; top: 50%; translate: 0 -50%; display: inline-flex; align-items: center; gap: 6px;
  padding: 4px 10px; border-radius: 999px; background: var(--btn-gloss), var(--accent-fill); color: var(--text-on-accent);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.28), 0 4px 14px -4px color-mix(in srgb, var(--accent-fill) 70%, transparent);
  font-size: 13px; font-weight: 600; pointer-events: none;
}
@media (prefers-reduced-motion: no-preference) {
  .stamp-enter-active { transition: scale var(--dur-spring) var(--ease-spring), opacity var(--dur) var(--ease-out); }
  .stamp-enter-from { scale: 0.6; }
}
.stamp-enter-active, .stamp-leave-active { transition-property: scale, opacity; transition-duration: var(--dur-spring), var(--dur); }
.stamp-enter-from, .stamp-leave-to { opacity: 0; }
.card.expiring .digits { color: var(--totp-warn); }

.ring { position: relative; width: 30px; height: 30px; flex: none; display: grid; place-items: center; }
.ring svg { position: absolute; inset: 0; transform: rotate(-90deg); }
.ring circle { fill: none; stroke-width: 2.5; }
.ring .track { stroke: var(--border-strong); }
.ring .bar-arc {
  stroke: var(--accent); stroke-linecap: round;
  /* 连续走：一个周期一段线性动画，负 delay 接上已经过去的秒数 */
  animation: deplete var(--period) linear var(--elapsed) both;
}
@media (prefers-reduced-motion: reduce) {
  /* 减少动态效果：一秒跳一格，不连续转 */
  .ring .bar-arc { animation-timing-function: steps(var(--steps), end); }
}
@keyframes deplete { from { stroke-dashoffset: 0; } to { stroke-dashoffset: var(--circ); } }
.card.expiring .ring .bar-arc { stroke: var(--totp-warn); }
.secs { position: relative; font: 600 10.5px/1 var(--font); color: var(--text-2); font-variant-numeric: tabular-nums; }
.card.expiring .secs { color: var(--totp-warn); }

.next { margin-top: -6px; font-size: 12px; color: var(--text-3); }
.next-digits { font: 600 12px/1 var(--mono); letter-spacing: 1px; color: var(--text-2); }

.error-body { display: flex; align-items: center; gap: 12px; padding: 4px 0; cursor: default; }
.error-body .err { flex: 1; margin: 0; color: var(--error); font-size: 12px; word-break: break-word; }

.empty { display: grid; place-items: center; padding: 32px; overflow-y: auto; }
.empty-inner { display: flex; flex-direction: column; align-items: center; max-width: 460px; text-align: center; }
.hero {
  position: relative; width: 64px; height: 64px; border-radius: 18px; display: grid; place-items: center; color: var(--accent); margin-bottom: 20px;
  background: var(--glass-card-fill); box-shadow: var(--glass-highlight), var(--glass-card-shadow), 0 0 40px -6px color-mix(in srgb, var(--accent) 45%, transparent);
}
.empty h2 { margin: 0; font-size: 20px; font-weight: 700; }
.lead { margin: 8px 0 24px; color: var(--text-2); line-height: 1.6; }
button.btn.big { height: 36px; padding: 0 20px; font-size: 14px; }
.fine { margin: 12px 0 0; font-size: 12px; color: var(--text-3); line-height: 1.6; }
.empty-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }

.small { width: min(420px, 92vw); }
.dlg { padding: 20px 24px; display: flex; flex-direction: column; gap: 12px; }
.dlg h2 { margin: 0; font-size: 15px; font-weight: 600; }
.row { display: flex; flex-direction: column; gap: 4px; }
.lbl { font-size: 12px; color: var(--text-2); font-weight: 500; }
.opt { font-weight: 400; color: var(--text-3); }
.fine-left { margin: 0; font-size: 12px; color: var(--text-3); }
.rm-head { display: flex; align-items: center; gap: 12px; }
.rm-head h2 { flex: 1; min-width: 0; word-break: break-word; }
.rm-text { margin: 0; color: var(--text-2); line-height: 1.6; }
.rm-text b { color: var(--error); font-weight: 600; }
.op-err { padding: 8px 10px; border-radius: 6px; background: var(--bg-error); color: var(--error); word-break: break-word; white-space: pre-wrap; }
footer { display: flex; justify-content: flex-end; gap: 8px; padding-top: 4px; }
@media (prefers-reduced-motion: reduce) {
  .card { transition: box-shadow var(--dur) ease; }
  .card:active:not(.broken) { scale: none; }
}
.ic-file { display: none; }
.ic-foot { flex-wrap: wrap; }
.ic-gap { flex: 1; }
.ic-retry { margin-left: 8px; }
</style>
