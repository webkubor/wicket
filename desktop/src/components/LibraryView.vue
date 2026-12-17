<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { canPreview, useAttachmentPreview } from "../attachmentPreview";
import { wicket } from "../api";
import { favorites, favoriteKey, type DownloadRecord, type LibraryRow } from "../library";
import type { Account, MessageSummary } from "../types";
import { relativeTime, parseSender } from "../util";
import { L } from "../i18n";
import Icon from "./Icon.vue";
import FavoriteButton from "./FavoriteButton.vue";
import MailSkeleton from "./MailSkeleton.vue";

const props = defineProps<{ accounts: Account[]; tab: "favorites" | "files" }>();
const emit = defineEmits<{ open: [MessageSummary]; toast: [string] }>();
const query = ref("");
const filter = ref<"all" | "mail" | "attachments" | "downloads">("all");
const rows = ref<LibraryRow[]>([]);
const total = ref(0);
const downloads = ref<DownloadRecord[]>([]);
const loading = ref(false);
const error = ref("");
const busy = ref("");
const { preview, previewing } = useAttachmentPreview(busy, text => emit("toast", text));
const scanActive = ref(false);
const paused = ref(false);
const errors = ref<string[]>([]);
const progress = ref("");
const confirmation = ref<HTMLDialogElement>();
const pending = ref<DownloadRecord[]>([]);
const selected = ref<string[]>([]);
const files = computed(() => props.tab === "files");
const local = computed(() => filter.value === "downloads");
const connected = (account: string) => props.accounts.find(a => a.key === account);
const words = computed(() => query.value.toLowerCase().trim().split(/\s+/));
const matches = (...fields: string[]) => words.value.every(q => fields.join(" ").toLowerCase().includes(q));
const shown = computed(() => files.value ? rows.value : favorites.value.filter(row =>
  connected(row.account)?.channel === row.channel &&
  (filter.value === "all" || Boolean(row.id) === (filter.value === "attachments")) &&
  matches(row.filename, row.subject, row.sender, row.account, connected(row.account)?.display_email || "")));
const downloaded = computed(() => downloads.value.filter(row => matches(row.filename, row.original_name, row.account, connected(row.account)?.display_email || "")));
const count = computed(() => local.value ? downloaded.value.length : files.value ? total.value : shown.value.length);
const size = (n: number) => n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB";
const sum = (records: DownloadRecord[]) => size(records.reduce((n, item) => n + item.size, 0));
const format = (file: string) => file.includes(".") ? file.split(".").pop()!.toUpperCase().slice(0,5) : "FILE";
const message = (e: unknown) => e instanceof Error ? e.message : String(e);
const tabs = computed(() => files.value
  ? [{id:"all", label:L("全部附件","All files")}, {id:"downloads", label:L("本机下载","Downloads")} ] as const
  : [{id:"all", label:L("全部","All")}, {id:"mail", label:L("邮件","Mail")}, {id:"attachments", label:L("附件","Attachments")} ] as const);

let generation = 0;
let timer: number | undefined;
async function load(more = false) {
  const id = ++generation;
  if (!files.value) { loading.value = false; return; }
  loading.value = true;
  error.value = "";
  try {
    if (local.value) {
      const data = await wicket.downloads();
      if (id === generation) downloads.value = data;
    } else {
      const result = await wicket.files(query.value, more ? rows.value.length : 0);
      if (id !== generation) return;
      rows.value = more ? [...rows.value, ...result.items] : result.items;
      total.value = result.total;
    }
  } catch (e) {
    if (id === generation) error.value = message(e);
  } finally { if (id === generation) loading.value = false; }
}

let disposed = false;
async function scan(restart = false) {
  if (scanActive.value || !files.value || local.value || !props.accounts.length) return;
  scanActive.value = true;
  paused.value = false;
  errors.value = [];
  const queue = props.accounts.map(a => ({account: a, restart}));
  const counts = new Map<string,number>();
  const worker = async () => {
    while (!disposed && !paused.value && queue.length) {
      const task = queue.shift()!;
      const a = task.account;
      if (!connected(a.key)) continue;
      try {
        const page = await wicket.scan(a.key, task.restart);
        if (disposed) return;
        counts.set(a.key, page.scanned);
        const n = [...counts.values()].reduce((x,y) => x + y, 0);
        progress.value = L(`已检查 ${n} 封邮件`, `${n} messages checked`);
        if (page.more) queue.push({account: a, restart: false});
        if (page.changed && files.value && !local.value && !loading.value && rows.value.length <= 100) await load();
      } catch (e) { errors.value = [...errors.value, a.email + " · " + message(e)]; }
    }
  };
  await Promise.all([worker(),worker()]);
  scanActive.value = false;
  if (!disposed && files.value && !local.value && rows.value.length <= 100) void load();
}
function refresh() {
  void load();
  if (!local.value && files.value) void scan(true);
}
defineExpose({ refresh });
watch(() => props.tab, () => {
  filter.value = "all";
  query.value = "";
  if (!files.value) paused.value = true;
});
watch([() => props.tab, filter, () => props.accounts.map(a => a.key).join("\n")], () => {
  selected.value = [];
  error.value = "";
  window.clearTimeout(timer);
  void load();
  if (files.value && !local.value && !progress.value) void scan();
}, { immediate:true });
watch(query, () => {
  selected.value = [];
  if (!files.value || local.value) return;
  generation++;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void load(), 160);
});
onBeforeUnmount(() => { disposed = true; generation++; window.clearTimeout(timer); });
function open(row: LibraryRow) {
  emit("open", { ...row, index: 0, read: null });
}
async function download(row: LibraryRow) {
  if (busy.value) return;
  busy.value = favoriteKey(row);
  try {
    const file = await wicket.download(row, row.id, row.filename);
    emit("toast", L("已保存到下载文件夹", "Saved to Downloads") + " · " + file.filename);
    if (local.value) void load();
  } catch (e) { emit("toast", message(e)); }
  finally { busy.value = ""; }
}
function ask(records: DownloadRecord[]) {
  pending.value = records;
  confirmation.value?.showModal();
}
async function clear() {
  busy.value = "clear";
  confirmation.value?.close();
  try {
    const r = await wicket.clearDownloads(pending.value.map(d => d.id));
    emit("toast", L(`已移至废纸篓 ${r.removed} 个，跳过 ${r.skipped} 个`, `Moved ${r.removed} to Trash, skipped ${r.skipped}`));
  } catch (e) { emit("toast", message(e)); }
  finally { selected.value = []; busy.value = ""; void load(); }
}
</script>
<template>
  <section class="library">
    <div class="bar">
      <div class="tabs">
        <button v-for="t in tabs" :key="t.id" :aria-pressed="t.id === filter" @click="filter = t.id">{{ t.label }}</button>
      </div>
      <label class="find"><Icon name="search" />
        <input v-model="query" type="search" :aria-label="L('搜索','Search')" :placeholder="local ? L('搜索下载文件','Search downloads') : L('文件名、主题、发件人或邮箱','File, subject, sender or account')" />
      </label>
    </div>
    <div class="info" role="status">
      <span>{{ L(`${count} 项`, `${count} items`) }}<template v-if="local"> · {{ sum(downloaded) }}</template></span>
      <template v-if="local">
        <button class="btn ghost" :disabled="!count" @click="selected = selected.length === count ? [] : downloaded.map(d=>d.id)">{{ selected.length && selected.length === count ? L("取消全选","Deselect all") : L("全选","Select all") }}</button>
        <button class="btn ghost danger" :disabled="!selected.length || !!busy" @click="ask(downloaded.filter(d=>selected.includes(d.id)))"><Icon name="trash"/>{{ L("清除所选","Clear selected") }} ({{ selected.length }})</button>
      </template>
      <template v-else-if="files">
        <span>{{ scanActive ? (paused ? L("正在暂停…","Pausing…") : L("正在查找附件…","Finding files…")) : paused ? L("已暂停","Paused") : errors.length ? L("部分邮箱未完成","Partial results") : L("已收录","Indexed") }} {{ progress }}</span>
        <button class="btn ghost" :disabled="scanActive && paused" @click="scanActive ? paused = true : scan(!paused)">{{ scanActive ? L("暂停","Pause") : paused ? L("继续","Resume") : L("更新","Update") }}</button>
      </template>
    </div>
    <div v-if="local" class="note">{{ L("仅管理新版 Wicket 登记的下载。清除不会影响原邮件和收藏。","Only tracked downloads appear here. Clearing keeps original mail and favorites.") }}</div>
    <div v-if="error" class="note danger" role="alert">{{ error }} <button class="btn" @click="load()">{{ L("重试","Retry") }}</button></div>
    <details v-if="files && !local && errors.length" class="note danger">
      <summary>{{ L(`${errors.length} 个邮箱未查完，查看原因`, `${errors.length} accounts incomplete`) }}</summary>
      <div v-for="e in errors" :key="e" v-redact>{{ e }}</div>
      <button class="btn" @click="refresh">{{ L("重新扫描","Rescan") }}</button>
    </details>
    <div class="results">
      <MailSkeleton v-if="!count && (loading || (scanActive && files && !local && !query))" kind="messages" :label="L('正在加载','Loading')" />
      <div v-else-if="!count" class="empty">
        <Icon :name="files ? 'clip' : 'star'" :size="30" />
        <b>{{ query ? L("没有匹配项","No matches") : local ? L("暂无本机下载","No downloads yet") : files ? L("暂未找到附件","No attachments found") : L("这里还没有收藏","No favorites yet") }}</b>
        <span v-if="!files && !query">{{ L("点邮件工具栏或附件旁的星标，随时回来查看。","Star a message or an individual attachment to find it here.") }}</span>
      </div>
      <template v-if="local">
        <div v-for="d in downloaded" :key="d.id" class="line">
          <input type="checkbox" :aria-label="d.filename" :value="d.id" v-model="selected" />
          <span class="badge">{{ format(d.filename) }}</span>
          <button class="body" :disabled="!!busy && canPreview(d.filename)"
            :title="canPreview(d.filename) ? L('预览附件','Preview attachment') : L('在 Finder 中显示','Show in Finder')"
            @click="canPreview(d.filename) ? preview(d) : wicket.reveal(d.id).catch(e=>emit('toast',message(e)))">
            <small v-if="previewing(d)" role="status">{{ L("准备预览…","Preparing…") }}</small>
            <strong v-redact>{{ d.filename }}</strong><small>{{ size(d.size) }} · {{ relativeTime(d.downloaded_at) }}</small>
          </button>
          <button class="btn ghost" @click="wicket.reveal(d.id).catch(e=>emit('toast',message(e)))">{{ L("在 Finder 中显示","Show in Finder") }}</button>
          <button class="icon danger" :disabled="!!busy" :aria-label="L('清除下载','Clear download')" @click="ask([d])"><Icon name="trash" /></button>
        </div>
      </template>
      <template v-else>
        <div v-for="row in shown" :key="favoriteKey(row)" class="line">
          <span v-if="row.id" class="badge" :class="{pdf:format(row.filename)==='PDF'}">{{ format(row.filename) }}</span>
          <span v-else class="badge"><Icon name="inbox" :size="19"/></span>
          <button class="body" :disabled="!!busy && canPreview(row.filename)"
            :title="canPreview(row.filename) ? L('预览附件','Preview attachment') : L('打开原邮件','Open original email')"
            @click="canPreview(row.filename) ? preview(row) : open(row)">
            <small v-if="previewing(row)" role="status">{{ L("准备预览…","Preparing…") }}</small>
            <strong v-redact>{{ row.filename || row.subject || L("无主题","No subject") }}</strong>
            <small v-redact>{{ parseSender(row.sender).name || row.sender }} · {{ connected(row.account)?.display_email || row.account }}<template v-if="row.id"> · {{ row.subject }}</template></small>
          </button>
          <time>{{ relativeTime(row.date) }}</time>
          <button v-if="row.id" class="btn ghost" :title="L('打开原邮件','Open original email')" @click="open(row)">
            {{ L("原邮件","Original email") }}
          </button>
          <button v-if="row.id" class="btn ghost" :disabled="!!busy" @click="download(row)">{{ busy === favoriteKey(row) ? L("下载中…","Saving…") : L("下载","Download") }}</button>
          <FavoriteButton :row="row"/>
        </div>
        <button v-if="files && rows.length < total" class="btn more" :disabled="loading" @click="load(true)">{{ L("加载更多","Load more") }}</button>
      </template>
    </div>
    <dialog ref="confirmation" aria-labelledby="clear-title">
      <h3 id="clear-title">{{ L(`将 ${pending.length} 个下载文件移至废纸篓？`, `Move ${pending.length} downloads to Trash?`) }}</h3>
      <p v-if="pending.length === 1" v-redact>{{ pending[0].filename }}</p>
      <p>{{ sum(pending) }} · {{ L("跳过已修改或替换的文件，保留原邮件和收藏。","Changed or replaced files are skipped. Mail and favorites are kept.") }}</p>
      <footer><button autofocus class="btn" @click="confirmation?.close()">{{ L("取消","Cancel") }}</button>
      <button class="btn danger" @click="clear">{{ L("移至废纸篓","Move to Trash") }}</button></footer>
    </dialog>
  </section>
</template>
<style scoped>
.library { grid-row:2; grid-column:2 / span 2; display:flex; flex-direction:column; min-height:0; min-width:0; padding:20px clamp(18px,3vw,48px) 0; background:var(--bg); }
.bar,.info,.line,.find,.tabs,footer { display:flex; align-items:center; gap:12px; }
.bar,.info { justify-content:space-between; flex-wrap:wrap; }
.tabs,.find { background:var(--bg-chip); border-radius:10px; padding:3px; gap:2px; }
.tabs button { color:var(--text-2); font-size:13px; font-weight:550; padding:6px 14px; border:0; background:none; border-radius:8px; cursor:pointer; }
.tabs button[aria-pressed=true] { background:var(--bg-elevated); color:var(--accent); box-shadow:0 1px 3px #0002; }
.find { width:min(390px,46%); min-width:210px; padding:8px 12px; gap:8px; color:var(--text-3); }
.find:focus-within { outline:2px solid var(--accent); }
.find input { background:none; min-width:0; border:0; outline:0; color:var(--text); width:100%; font:inherit; font-size:13px; }
.info,.note,.empty,small,time { color:var(--text-3); font-size:12px; }
.info { min-height:49px; gap:6px; }
.info span:first-child { margin-right:auto; }
.note { margin-bottom:10px; }
.results { min-height:0; overflow:auto; border-top:1px solid var(--hairline); flex:1; }
.line { min-height:72px; padding:10px 8px; border-bottom:1px solid var(--hairline); }
.line:hover { background:var(--bg-hover); }
.line input { accent-color:var(--accent); }
.badge { display:grid; place-items:center; flex:none; width:42px; height:42px; background:var(--bg-chip); color:var(--accent); font-size:11px; font-weight:650; border-radius:10px; }
.pdf { color:var(--error); }
.body { display:grid; gap:6px; flex:1; min-width:0; text-align:left; border:none; background:none; color:var(--text); cursor:pointer; font-size:14px; }
strong,small { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; min-width:0; }
strong { font-weight:550; }
.body:hover strong,.body:focus-visible strong,.body [role=status] { color:var(--accent); }
.empty { display:grid; gap:12px; justify-items:center; margin:16vh auto; }
.empty b { font-size:16px; color:var(--text); }
.more { display:block; margin:16px auto; }
.danger { color:var(--error); }
dialog { border:1px solid var(--hairline); border-radius:18px; padding:24px; max-width:400px; color:var(--text); background:var(--bg-elevated); box-shadow:0 14px 48px #0003; }
dialog::backdrop { background:#0005; }
dialog h3 { margin:0; }
dialog p { color:var(--text-2); font-size:13px; overflow-wrap:anywhere; }
footer { justify-content:flex-end; margin-top:20px; }
</style>
