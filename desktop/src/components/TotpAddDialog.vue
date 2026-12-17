<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { captureQr, inTauri, totp } from "../api";
import type { TotpAddResult } from "../types";
import Icon from "./Icon.vue";
import TotpLogo from "./TotpLogo.vue";
import GlassSegmented from "./GlassSegmented.vue";
import { sparkle } from "../fx/sparkle";
import { L } from "../i18n";

// 添加身份验证器条目。三种方式：
// 1. 扫描二维码：从屏幕截取（系统截图框选）、⌘V 粘贴截图、拖入或选择图片，本地解码出绑定链接；
// 2. 手动输入：服务名 + 账号 + 密钥，或直接粘贴绑定链接；
// 3. 导入：其他验证器导出的未加密文件（每行一条 otpauth:// 链接，或 Aegis / 2FAS / Bitwarden 的 JSON），
//    拖进来、选择文件或粘贴多行文字。
// 链接、密钥和文件内容只经 stdin 交给 `wicket totp add`，提交后立即从内存清掉。
type Tab = "scan" | "manual" | "import";
const props = defineProps<{ initialTab?: Tab }>();
const emit = defineEmits<{ close: []; added: [result: TotpAddResult] }>();

const tab = ref<Tab>(props.initialTab ?? "scan");
const TABS = computed<{ value: Tab; label: string; icon: "scan" | "key" | "import" }[]>(() => [
  { value: "scan", label: L("扫描二维码", "Scan QR code"), icon: "scan" },
  { value: "manual", label: L("手动输入", "Enter manually"), icon: "key" },
  { value: "import", label: L("从其他验证器导入", "Import"), icon: "import" },
]);
function pickTab(t: Tab) {
  tab.value = t;
  error.value = "";
}
// busy 存状态而不是文案，文案随语言现算
type Busy = "" | "adding" | "decoding" | "screen";
const busy = ref<Busy>("");
const busyText = computed(() => {
  switch (busy.value) {
    case "adding": return L("正在添加…", "Adding…");
    case "decoding": return L("正在识别二维码…", "Reading QR code…");
    case "screen": return L("在屏幕上框选二维码，按 Esc 取消…", "Select the QR code on screen. Press Esc to cancel…");
    default: return "";
  }
});
const error = ref("");
const result = ref<TotpAddResult | null>(null);
const dragging = ref(false);
const dialog = ref<HTMLDialogElement>();
const fileInput = ref<HTMLInputElement>();
const importInput = ref<HTMLInputElement>();
const issuerInput = ref<HTMLInputElement>();
const secretInput = ref<HTMLInputElement>();

const issuer = ref("");
const accountName = ref("");
const secret = ref("");
const reveal = ref(false);

const isLink = (s: string) => /^otpauth(-migration)?:\/\//i.test(s.trim());
const secretIsLink = computed(() => isLink(secret.value));

// ---------- 提交 ----------
async function submit(input: string, iss?: string, acc?: string): Promise<boolean> {
  busy.value = "adding";
  error.value = "";
  try {
    const r = await totp.add(input, iss, acc);
    result.value = r;
    emit("added", r);
    if (r.added.length) nextTick(() => sparkle(dialog.value?.querySelector(".badge-ico")));
    return true;
  } catch (e) {
    error.value = (e as Error).message;
    return false;
  } finally {
    input = "";
    busy.value = "";
  }
}

async function submitManual() {
  if (busy.value) return;
  const s = secret.value.trim();
  if (!s) {
    error.value = L("填上网站给的密钥，或者粘贴绑定链接", "Enter the secret key from the site, or paste the setup link");
    secretInput.value?.focus();
    return;
  }
  if (!isLink(s) && !issuer.value.trim()) {
    error.value = L("填上服务名，比如 GitHub", "Enter a service name, e.g. GitHub");
    issuerInput.value?.focus();
    return;
  }
  const ok = await submit(s, issuer.value, accountName.value);
  secret.value = ""; // 不管成败都清掉；失败时请重新粘贴
  if (!ok) {
    await nextTick();
    secretInput.value?.focus();
  }
}

// ---------- 二维码 ----------
/** 解码图片里的二维码。先缩到 1600px 内再试原图；四周补白边，框得太紧也能认。 */
async function decodeImage(blob: Blob): Promise<string | null> {
  const { default: jsQR } = await import("jsqr"); // 只在识别时加载，不拖慢启动
  const bmp = await createImageBitmap(blob);
  try {
    for (const max of [1600, Infinity]) {
      const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const w = Math.round(bmp.width * scale);
      const h = Math.round(bmp.height * scale);
      const pad = 24;
      const canvas = document.createElement("canvas");
      canvas.width = w + pad * 2;
      canvas.height = h + pad * 2;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, pad, pad, w, h);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
      if (hit?.data) return hit.data;
      if (scale === 1) break;
    }
    return null;
  } finally {
    bmp.close();
  }
}

async function useImage(blob: Blob, fromScreen = false) {
  if (busy.value) return;
  tab.value = "scan";
  result.value = null;
  error.value = "";
  busy.value = "decoding";
  let text: string | null = null;
  try {
    text = await decodeImage(blob);
  } catch {
    text = null;
  }
  busy.value = "";
  if (!text) {
    error.value = fromScreen
      ? L(
          "截图里没有认出二维码。只框住二维码再试一次；如果截出来看不到其他窗口的内容，去「系统设置 → 隐私与安全性 → 录屏与系统录音」允许 Wicket。",
          "No QR code found in the capture. Select just the QR code and try again. If other windows don't show up in the capture, allow Wicket in System Settings → Privacy & Security → Screen & System Audio Recording.",
        )
      : L("图里没有认出二维码。换一张更清楚的截图，或者只截二维码那一块。", "No QR code found in the image. Try a clearer screenshot, or crop to just the QR code.");
    return;
  }
  if (!isLink(text)) {
    text = "";
    error.value = L(
      "这个二维码不是两步验证的绑定码。请截取网站「两步验证 / 身份验证器」页面上的二维码。",
      "This QR code isn't a two-factor setup code. Capture the QR code from the site's two-factor / authenticator page.",
    );
    return;
  }
  await submit(text);
  text = "";
}

async function fromScreen() {
  if (busy.value) return;
  error.value = "";
  busy.value = "screen";
  let b64: string | null = null;
  try {
    b64 = await captureQr();
  } catch (e) {
    busy.value = "";
    error.value = (e as Error).message;
    return;
  }
  busy.value = "";
  if (!b64) return; // 用户按了 Esc
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  b64 = null;
  await useImage(new Blob([bytes], { type: "image/png" }), true);
}

function pickFile() {
  fileInput.value?.click();
}
function onFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = "";
  if (f) useImage(f);
}

function imageOf(list: DataTransferItemList | FileList | undefined | null): File | null {
  if (!list) return null;
  for (const it of Array.from(list as ArrayLike<DataTransferItem | File>)) {
    if (it instanceof File) {
      if (it.type.startsWith("image/")) return it;
    } else if (it.kind === "file" && it.type.startsWith("image/")) return it.getAsFile();
  }
  return null;
}

/** ⌘V：剪贴板里是图片就识别；在「扫描」页粘贴的是绑定链接文字也直接添加。 */
function onPaste(e: ClipboardEvent) {
  if (result.value || busy.value) return;
  const img = imageOf(e.clipboardData?.items);
  if (img) {
    e.preventDefault();
    useImage(img);
    return;
  }
  if (tab.value === "scan" || tab.value === "import") {
    let text = e.clipboardData?.getData("text/plain")?.trim() ?? "";
    if (tab.value === "import" && text) {
      e.preventDefault();
      importText(text, "paste");
    } else if (isLink(text)) {
      e.preventDefault();
      submit(text);
    }
    text = "";
  }
}

function onDrop(e: DragEvent) {
  dragging.value = false;
  const img = imageOf(e.dataTransfer?.files);
  if (img) useImage(img);
  else error.value = L("拖进来的不是图片", "That's not an image");
}

// ---------- 导入文件 ----------
const MAX_IMPORT = 64 * 1024; // 和命令行的输入上限一致
const importLinks = (s: string) => (s.match(/otpauth(-migration)?:\/\//gi) ?? []).length;

async function importText(text: string, from: "paste" | "file") {
  if (busy.value) return;
  result.value = null;
  error.value = "";
  if (text.length > MAX_IMPORT) {
    error.value = from === "file"
      ? L("文件太大了（超过 64 KB），导出文件一般只有几 KB，确认选对了文件", "File is too large (over 64 KB). Export files are usually a few KB; check you picked the right one.")
      : L("粘贴的内容太大了（超过 64 KB），导出文件一般只有几 KB，确认选对了文件", "Pasted text is too large (over 64 KB). Export files are usually a few KB; check you copied the right one.");
    return;
  }
  const looksJson = /^\s*[[{]/.test(text);
  if (!importLinks(text) && !looksJson) {
    error.value = from === "file"
      ? L("文件里没找到 otpauth:// 链接。确认导出时选的是「未加密」或「纯文本 / URI」格式。", "No otpauth:// links found in the file. Make sure you exported in an unencrypted or plain text / URI format.")
      : L("粘贴的内容里没找到 otpauth:// 链接。确认导出时选的是「未加密」或「纯文本 / URI」格式。", "No otpauth:// links found in the pasted text. Make sure you exported in an unencrypted or plain text / URI format.");
    return;
  }
  await submit(text);
}

async function useImportFile(f: File) {
  if (busy.value) return;
  if (f.type.startsWith("image/")) {
    await useImage(f); // 拖进来的是二维码截图，就按扫码处理
    return;
  }
  if (f.size > MAX_IMPORT) {
    error.value = L("文件太大了（超过 64 KB），导出文件一般只有几 KB，确认选对了文件", "File is too large (over 64 KB). Export files are usually a few KB; check you picked the right one.");
    return;
  }
  let text = await f.text();
  await importText(text, "file");
  text = "";
}

function pickImport() {
  importInput.value?.click();
}
function onImportFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = "";
  if (f) useImportFile(f);
}
function onImportDrop(e: DragEvent) {
  dragging.value = false;
  const f = e.dataTransfer?.files?.[0];
  if (f) useImportFile(f);
}

// ---------- 结果 ----------
function again() {
  result.value = null;
  error.value = "";
  issuer.value = "";
  accountName.value = "";
  secret.value = "";
}

function close() {
  if (busy.value && busy.value !== "screen") return;
  secret.value = "";
  emit("close");
}

onMounted(() => {
  dialog.value?.showModal();
  document.addEventListener("paste", onPaste);
});
onBeforeUnmount(() => {
  secret.value = "";
  document.removeEventListener("paste", onPaste);
});
</script>

<template>
  <dialog ref="dialog" class="sheet add-dialog" aria-labelledby="totp-add-title" @cancel.prevent="close">
    <header>
      <h2 id="totp-add-title">{{ L("添加到身份验证器", "Add to Authenticator") }}</h2>
      <button class="icon" :aria-label="L('关闭', 'Close')" :data-tip="L('关闭（Esc）', 'Close (Esc)')" data-tip-end @click="close"><Icon name="close" :size="14" /></button>
    </header>

    <!-- 结果 -->
    <div v-if="result" class="body">
      <div class="result-head" :class="{ none: !result.added.length }">
        <span class="badge-ico" aria-hidden="true"><Icon :name="result.added.length ? 'check' : 'authenticator'" :size="18" /></span>
        <h3>{{ result.added.length ? L(`已添加 ${result.added.length} 个`, result.added.length === 1 ? "Added 1 item" : `Added ${result.added.length} items`) : L("没有添加新的", "Nothing new added") }}</h3>
      </div>
      <ul v-if="result.added.length" class="added" role="list">
        <li v-for="x in result.added" :key="x.id">
          <TotpLogo :issuer="x.issuer" :icon="x.icon" :size="24" />
          <span class="a-name">{{ x.issuer }}</span>
          <span v-redact class="a-acc">{{ x.account }}</span>
        </li>
      </ul>
      <div v-if="result.skipped.length" class="skipped">
        <div class="sk-title">{{ L(`跳过 ${result.skipped.length} 个`, result.skipped.length === 1 ? "Skipped 1 item" : `Skipped ${result.skipped.length} items`) }}</div>
        <ul role="list">
          <li v-for="(s, i) in result.skipped" :key="i"><span class="selectable">{{ s.label }}</span>{{ L("：", ": ") }}{{ s.reason }}</li>
        </ul>
      </div>
      <footer>
        <span class="spacer" />
        <button type="button" class="btn" @click="again">{{ L("再添加一个", "Add another") }}</button>
        <button type="button" class="btn primary" @click="emit('close')">{{ L("完成", "Done") }}</button>
      </footer>
    </div>

    <template v-else>
      <GlassSegmented class="seg" :model-value="tab" :options="TABS" role="tab" :aria-label="L('添加方式', 'Add method')" :disabled="!!busy" @update:model-value="(v) => pickTab(v as Tab)" />

      <!-- 扫描二维码 -->
      <div v-if="tab === 'scan'" class="body" role="tabpanel">
        <div
          class="drop"
          :class="{ over: dragging }"
          @dragover.prevent="dragging = true"
          @dragleave="dragging = false"
          @drop.prevent="onDrop"
        >
          <Icon name="scan" :size="28" class="drop-ico" />
          <p class="drop-main">{{ L("把网站上的二维码截下来交给这里", "Capture the QR code from the site") }}</p>
          <p class="drop-sub">{{ L("按", "Press") }} <kbd>⌘</kbd><kbd>V</kbd> {{ L("粘贴截图，或者把图片拖到这里", "to paste a screenshot, or drop an image here") }}</p>
          <div class="drop-actions">
            <button
              type="button" class="btn primary" :disabled="!!busy"
              :data-tip="inTauri ? L('用鼠标框选屏幕上的二维码', 'Drag to select the QR code on screen') : L('浏览器预览里不可用', 'Not available in the browser preview')" @click="fromScreen"
            >
              <Icon name="scan" />{{ L("从屏幕截取", "Capture from screen") }}
            </button>
            <button type="button" class="btn" :disabled="!!busy" @click="pickFile"><Icon name="image" />{{ L("选择图片…", "Choose image…") }}</button>
            <input ref="fileInput" type="file" accept="image/*" hidden @change="onFile" />
          </div>
        </div>
      </div>

      <!-- 导入 -->
      <div v-else-if="tab === 'import'" class="body" role="tabpanel">
        <div
          class="drop"
          :class="{ over: dragging }"
          @dragover.prevent="dragging = true"
          @dragleave="dragging = false"
          @drop.prevent="onImportDrop"
        >
          <Icon name="import" :size="28" class="drop-ico" />
          <p class="drop-main">{{ L("把导出的文件拖到这里", "Drop the exported file here") }}</p>
          <p class="drop-sub">{{ L("每行一条 otpauth:// 链接的文本，或未加密的 JSON；也可以", "One otpauth:// link per line, or unencrypted JSON. Or press") }} <kbd>⌘</kbd><kbd>V</kbd> {{ L("粘贴", "to paste") }}</p>
          <div class="drop-actions">
            <button type="button" class="btn primary" :disabled="!!busy" @click="pickImport"><Icon name="import" />{{ L("选择文件…", "Choose file…") }}</button>
            <input ref="importInput" type="file" accept=".txt,.json,.csv,.uri,.2fas,text/plain,application/json" hidden @change="onImportFile" />
          </div>
        </div>
        <details class="guide" open>
          <summary>{{ L("怎么从原来的验证器导出", "How to export from your old app") }}</summary>
          <dl>
            <dt>Google Authenticator</dt>
            <dd>{{ L("手机上点「转移账号 → 导出账号」，会出一个二维码。切到「扫描二维码」，截取它就行，一次导入全部。", "On your phone, tap Transfer accounts → Export accounts to get a QR code. Switch to Scan QR code and capture it to import everything at once.") }}</dd>
            <dt>{{ L("Aegis、2FAS、Ente Auth", "Aegis, 2FAS, Ente Auth") }}</dt>
            <dd>{{ L("设置里选「导出」，格式选未加密的（纯文本 / URI 或 JSON），把文件拖进来。", "Choose Export in settings, pick an unencrypted format (plain text / URI or JSON), then drop the file here.") }}</dd>
            <dt>{{ L("1Password、Bitwarden", "1Password, Bitwarden") }}</dt>
            <dd>{{ L("导出成未加密的 JSON 或 CSV，里面带 otpauth:// 链接的条目会被认出来，其他条目自动忽略。", "Export as unencrypted JSON or CSV. Entries with otpauth:// links are picked up; everything else is ignored.") }}</dd>
            <dt>{{ L("Authy、微软 Authenticator", "Authy, Microsoft Authenticator") }}</dt>
            <dd>{{ L("官方不给导出。到每个网站的两步验证设置里重新绑定，用「扫描二维码」加进来。", "These apps don't support export. Set up two-factor again in each site's settings and add it with Scan QR code.") }}</dd>
          </dl>
          <p class="guide-warn">{{ L("导出文件里是明文密钥。导入成功后，把它从下载文件夹删掉，并清空废纸篓。", "Export files contain secrets in plain text. After importing, delete the file from Downloads and empty the Trash.") }}</p>
        </details>
      </div>

      <!-- 手动输入 -->
      <form v-else class="body" role="tabpanel" @submit.prevent="submitManual">
        <label class="row">
          <span class="lbl">{{ L("服务名", "Service") }}<span v-if="secretIsLink" class="opt">{{ L("（链接里已经有了，可不填）", " (already in the link, optional)") }}</span></span>
          <input ref="issuerInput" v-model="issuer" class="field" type="text" :placeholder="L('比如：GitHub', 'e.g. GitHub')" :disabled="!!busy" />
        </label>
        <label class="row">
          <span class="lbl">{{ L("账号", "Account") }}<span class="opt">{{ L("（可不填）", " (optional)") }}</span></span>
          <input v-model="accountName" class="field" type="text" :placeholder="L('登录这个网站用的用户名或邮箱', 'Username or email you sign in with')" :disabled="!!busy" />
        </label>
        <label class="row">
          <span class="lbl">{{ L("密钥", "Secret key") }}</span>
          <span class="secret">
            <input
              ref="secretInput" v-model="secret" class="field" :type="reveal ? 'text' : 'password'" autocomplete="off"
              spellcheck="false" :placeholder="L('粘贴网站给的密钥，或 otpauth:// 开头的链接', 'Paste the secret key, or a link starting with otpauth://')" :disabled="!!busy"
            />
            <button
              type="button" class="icon eye" :aria-label="reveal ? L('隐藏密钥', 'Hide secret key') : L('显示密钥', 'Show secret key')" :aria-pressed="reveal"
              :data-tip="reveal ? L('隐藏', 'Hide') : L('显示', 'Show')" data-tip-end @click="reveal = !reveal"
            >
              <Icon :name="reveal ? 'eyeOff' : 'eye'" :size="14" />
            </button>
          </span>
        </label>
        <p class="hint">{{ L("网站在二维码旁边通常有「无法扫描？」「手动输入」，点开就能看到这串密钥（Base32，一串字母和数字）。", "Next to the QR code, sites usually have a “Can't scan?” or “Enter manually” link that shows this key (Base32, a string of letters and digits).") }}</p>
        <footer class="inline">
          <span class="spacer" />
          <button type="submit" class="btn primary" :disabled="!!busy">{{ busy ? L("添加中…", "Adding…") : L("添加", "Add") }}</button>
        </footer>
      </form>

      <div class="status-area">
        <div v-if="busy" class="busy" role="status"><div class="spinner" />{{ busyText }}</div>
        <div v-report v-else-if="error" class="op-err selectable" role="alert">{{ error }}</div>
      </div>

      <p class="note">
        {{ L("密钥保存在本机钥匙串，界面上只显示算好的动态码。", "Secret keys stay in this Mac's Keychain; only the generated codes are shown.") }}<br />
        {{ L("换验证器？切到「从其他验证器导入」，按里面的步骤一次搬过来，重复的会自动跳过。", "Switching apps? Go to Import and follow the steps to move everything at once. Duplicates are skipped.") }}
      </p>
    </template>
  </dialog>
</template>

<style scoped>
.add-dialog { width: min(560px, 92vw); }
header { display: flex; align-items: center; gap: 12px; padding: 16px 12px 4px 24px; }
h2 { flex: 1; margin: 0; font-size: 15px; font-weight: 600; }
.seg { margin: 8px 24px 0; }
.seg :deep(button) { height: 28px; font-size: 13px; }
.body { padding: 16px 24px 8px; display: flex; flex-direction: column; gap: 12px; }
.drop {
  display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 24px 16px;
  border: 1.5px dashed var(--border-strong); border-radius: var(--r-l); text-align: center;
}
.drop.over { border-color: var(--accent); background: var(--bg-selected); }
.drop-ico { color: var(--accent); margin-bottom: 4px; }
.drop-main { margin: 0; font-weight: 600; }
.drop-sub { margin: 0; font-size: 12px; color: var(--text-3); text-wrap: balance; line-height: 1.7; }
.drop-actions { display: flex; gap: 8px; margin-top: 12px; }
.guide { border: 1px solid var(--border); border-radius: var(--radius); padding: 8px 12px; font-size: 12.5px; }
.guide summary { cursor: pointer; font-weight: 600; color: var(--text-2); }
.guide dl { margin: 8px 0 0; display: grid; grid-template-columns: fit-content(40%) 1fr; gap: 6px 12px; }
.guide dt { font-weight: 600; color: var(--text); }
.guide dd { margin: 0; color: var(--text-2); line-height: 1.5; }
.guide-warn { margin: 10px 0 2px; color: var(--warn); }
.row { display: flex; flex-direction: column; gap: 4px; }
.lbl { font-size: 12px; color: var(--text-2); font-weight: 500; }
.opt { font-weight: 400; color: var(--text-3); }
.secret { position: relative; display: block; }
.secret .field { padding-right: 34px; font-family: var(--mono); }
.secret .field::placeholder { font-family: var(--font); }
.eye { position: absolute; right: 2px; top: 50%; transform: translateY(-50%); width: 26px; height: 26px; }
.hint { margin: -4px 0 0; font-size: 12px; color: var(--text-3); }
.status-area { padding: 0 24px; }
.busy { display: flex; align-items: center; gap: 8px; color: var(--text-2); padding: 4px 0; }
.busy .spinner { width: 14px; height: 14px; }
.op-err { padding: 8px 10px; border-radius: 6px; background: var(--bg-error); color: var(--error); word-break: break-word; white-space: pre-wrap; }
.note { margin: 8px 24px 20px; font-size: 12px; color: var(--text-3); line-height: 1.6; }
footer { display: flex; align-items: center; gap: 8px; padding: 4px 0 16px; }
footer.inline { padding-bottom: 0; }
.spacer { flex: 1; }
.result-head { display: flex; align-items: center; gap: 10px; }
.result-head h3 { margin: 0; font-size: 17px; font-weight: 700; }
.badge-ico {
  width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; color: var(--bg-elevated);
  background: linear-gradient(180deg, rgb(255 255 255 / 0.25), rgb(255 255 255 / 0) 60%), var(--success);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.3), 0 4px 14px -4px color-mix(in srgb, var(--success) 70%, transparent);
}
.result-head.none .badge-ico { background: var(--avatar-b); }
.added { list-style: none; margin: 0; padding: 8px; display: flex; flex-direction: column; gap: 6px; background: var(--glass-card-fill); box-shadow: var(--glass-highlight), var(--glass-card-shadow); border-radius: var(--radius); }
.added li { display: flex; align-items: center; gap: 10px; }
.a-name { font-weight: 600; }
.a-acc { color: var(--text-3); font-size: 12px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skipped { padding: 8px 12px; border-radius: var(--radius); background: var(--bg-warn); color: var(--warn); font-size: 12.5px; }
.sk-title { font-weight: 600; margin-bottom: 4px; }
.skipped ul { margin: 0; padding-left: 18px; }
</style>
