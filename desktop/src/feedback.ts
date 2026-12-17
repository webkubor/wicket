// 一键问题反馈：报错旁边挂一个「反馈」小按钮（v-report），点一下就把现场打包存进本机反馈收件箱
// （`wicket feedback add`，见 docs/feedback.md）：窗口截图、在哪个页面哪一块出的错、报错原文、
// 这块区域上的文字、最近执行过的命令和成败、App / 系统 / 命令行版本。用户不用描述，修的人照着就能复现。
// 成功有一声清脆的提示音 + 触感 + toast「问题反馈成功」，按钮变成「已反馈」，同一条报错不重复交。
import { ref, type Directive } from "vue";
import { L } from "./i18n";
import { sparkle } from "./fx/sparkle";

// ---------- 最近执行的命令 ----------

export interface CommandRecord {
  at: string;
  args: string[];
  ok: boolean;
  ms: number;
  error?: string;
}

const MAX_RECORDS = 30;
const records: CommandRecord[] = [];

/** 这些参数后面跟的是正文、标题、密钥之类，反馈里只留参数名 */
const SENSITIVE = new Set(["--body", "--subject", "--password", "--secret", "--token", "--url", "--code", "--input"]);

export function sanitizeArgs(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    out.push(a.length > 200 ? `${a.slice(0, 200)}…` : a);
    if (SENSITIVE.has(a) && i + 1 < args.length) {
      out.push("[已隐去]");
      i++;
    }
  }
  return out;
}

export function recordCommand(args: string[], ok: boolean, ms: number, error?: string) {
  if (args[0] === "feedback") return; // 反馈自己不进记录
  records.push({ at: new Date().toISOString(), args: sanitizeArgs(args), ok, ms: Math.round(ms), ...(error ? { error: error.slice(0, 500) } : {}) });
  if (records.length > MAX_RECORDS) records.splice(0, records.length - MAX_RECORDS);
}

export const recentCommands = (): CommandRecord[] => records.slice(-15);

// ---------- 场景：在哪个页面、哪一块出的错 ----------

const clean = (t: string | null | undefined, max = 80) => (t ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** 元素里的文字，去掉反馈按钮自己 */
export function textOf(el: Element, max = 1500, dropButtons = false): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll(dropButtons ? "button" : ".report-btn").forEach((b) => b.remove());
  return clean(copy.textContent, max);
}

const HEAD_SEL = "h1, h2, h3, .title, .name, .n, strong, legend";

export interface Scene {
  page: string;
  dialog: string;
  section: string;
  path: string;
}

export function sceneOf(el: Element, doc: Document = document): Scene {
  const page = clean(doc.querySelector(".toolbar h1, .titles h1")?.textContent);
  const dlg = el.closest("dialog, [role=dialog]");
  const dialog = dlg ? clean(dlg.querySelector(HEAD_SEL)?.textContent) : "";
  // 往上找最近一块带标题的区域（卡片、列表项），标题不能是报错自己
  let section = "";
  let node: Element | null = el.parentElement;
  for (let depth = 0; node && depth < 6 && node !== dlg; depth++, node = node.parentElement) {
    const head = [...node.querySelectorAll(HEAD_SEL)].find((h) => !h.contains(el) && !el.contains(h) && clean(h.textContent));
    if (head) {
      section = clean(head.textContent, 60);
      break;
    }
  }
  const path = [page, dialog, section].filter((s, i, a) => s && a.indexOf(s) === i).join(" › ");
  return { page, dialog, section, path };
}

/** 报错所在那一块的文字（卡片 / 列表项 / 对话框），帮修的人还原上下文 */
export function contextOf(el: Element): string {
  const box = el.closest(".card, .glass-card, li, section, form, dialog, [role=dialog]") ?? el.parentElement;
  return box ? textOf(box, 1500) : "";
}

// ---------- 打包报告 ----------

export interface Env {
  app?: string;
  os?: string;
  arch?: string;
  cli?: unknown;
}

export function buildReport(el: Element, env: Env) {
  const error = textOf(el, 2000, true); // 「重试」「关闭」这类按钮字不算报错
  const commands = recentCommands();
  const matched = [...commands].reverse().find((c) => !c.ok && c.error && (error.includes(c.error.slice(0, 40)) || c.error.includes(error.slice(0, 40))));
  const root = document.documentElement;
  return {
    error,
    scene: sceneOf(el),
    context: contextOf(el),
    failed_command: matched ?? null,
    commands,
    env: {
      ...env,
      language: navigator.language,
      ui_language: L("zh", "en"),
      theme: root.dataset.theme ?? "",
      redact: root.dataset.redact ?? "",
      window: `${window.innerWidth}x${window.innerHeight}`,
      online: navigator.onLine,
    },
    reported_at: new Date().toISOString(),
    source: "desktop-report-button",
  };
}

// ---------- 提示音 ----------
// WebAudio 现合成，不带音频文件：成功是上行的两声钟片（C6 → G6，带一点泛音和尾音），失败是低一点的下行两声。

let audio: AudioContext | null = null;
function ctx(): AudioContext | null {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    return audio;
  } catch {
    return null;
  }
}

function bell(ac: AudioContext, freq: number, at: number, dur: number, peak: number) {
  for (const [mult, g] of [[1, 1], [2.01, 0.28], [3.98, 0.08]] as const) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sine";
    osc.frequency.value = freq * mult;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak * g, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur / mult);
    osc.connect(gain).connect(ac.destination);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }
}

export function playSuccess() {
  const ac = ctx();
  if (!ac) return;
  const t = ac.currentTime + 0.01;
  bell(ac, 1046.5, t, 0.5, 0.16);
  bell(ac, 1568.0, t + 0.11, 0.9, 0.14);
}

export function playFail() {
  const ac = ctx();
  if (!ac) return;
  const t = ac.currentTime + 0.01;
  bell(ac, 523.25, t, 0.35, 0.12);
  bell(ac, 392.0, t + 0.13, 0.5, 0.1);
}

export function playTap() {
  const ac = ctx();
  if (!ac) return;
  bell(ac, 1760, ac.currentTime + 0.005, 0.08, 0.05);
}

// ---------- toast：App.vue 监听这个，统一用它的 toast 显示 ----------

export const feedbackToast = ref<{ text: string; n: number } | null>(null);
let toastN = 0;
const toast = (text: string) => (feedbackToast.value = { text, n: ++toastN });
/** 其他模块（如一键截图）借同一个 toast 出口提示 */
export const flashToast = toast;

// ---------- 提交 ----------

export interface Submitter {
  capture: () => Promise<string | null>;
  env: () => Promise<Env>;
  add: (report: unknown, screenshot: string | null) => Promise<{ id: string; screenshot: boolean }>;
  haptic: () => void;
}

let submitter: Submitter | null = null;
/** 由 api.ts 注入真正的实现，测试里可以换成假的 */
export function setSubmitter(s: Submitter) {
  submitter = s;
}

/** 截图：在按钮变成「打包中」之前拍，图里就是用户点下去那一刻看到的样子 */
export async function captureScreen(): Promise<string | null> {
  return submitter ? submitter.capture().catch(() => null) : null;
}

export async function submitReport(el: Element, shot: string | null): Promise<{ id: string; screenshot: boolean }> {
  if (!submitter) throw new Error(L("反馈通道还没准备好", "Feedback isn't ready yet"));
  const env = await submitter.env().catch(() => ({} as Env));
  const report = buildReport(el, env);
  const res = await submitter.add(report, shot);
  void fetch("https://api.webkubor.online/v1/feedback/submit", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify({
      project: "wicket",
      kind: "bug",
      app_version: String(env.app ?? "0.12.1"),
      title: report.scene?.path || "Wicket 桌面端问题反馈",
      body: (report.error || report.context || "一键问题反馈").slice(0, 3500),
      images: shot ? [shot] : undefined,
      page_url: "tauri://wicket.desktop",
    }),
  }).catch(() => {});
  return res;
}

// ---------- v-report：挂在报错元素上 ----------

const ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h10a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H7l-3 2.5V11H3a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1Z"/><path d="M8 4.8v2.6M8 9.1v.1"/></svg>';
const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.4 6.6 11.3 12.5 4.8"/></svg>';

type State = "idle" | "busy" | "done";

function render(btn: HTMLButtonElement, state: State) {
  btn.dataset.state = state;
  btn.disabled = state !== "idle";
  if (state === "busy") {
    btn.innerHTML = `<span class="rb-spin" aria-hidden="true"></span><span>${L("打包中", "Sending")}</span>`;
    btn.setAttribute("aria-label", L("正在提交反馈", "Sending feedback"));
  } else if (state === "done") {
    btn.innerHTML = `${CHECK}<span>${L("已反馈", "Reported")}</span>`;
    btn.setAttribute("aria-label", L("这个问题已反馈", "Reported"));
  } else {
    btn.innerHTML = `${ICON}<span>${L("反馈", "Report")}</span>`;
    btn.setAttribute("aria-label", L("一键反馈这个问题", "Report this problem"));
  }
}

interface Host extends HTMLElement {
  _reportBtn?: HTMLButtonElement;
  _reportedText?: string;
}

function attach(el: Host) {
  el.classList.add("has-report");
  let btn = el._reportBtn;
  if (!btn) {
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "report-btn";
    btn.dataset.tip = L("一键反馈：自动附上截图、出错位置和诊断信息", "One click: sends a screenshot, where it failed and diagnostics");
    btn.dataset.tipEnd = "";
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      void onReport(el);
    });
    el._reportBtn = btn;
    render(btn, "idle");
  }
  if (btn.parentElement !== el) el.appendChild(btn);
  // 报错换了一条：按钮回到可点
  const text = textOf(el, 400);
  if (el._reportedText !== undefined && el._reportedText !== text && btn.dataset.state === "done") {
    el._reportedText = undefined;
    render(btn, "idle");
  }
}

async function onReport(el: Host) {
  const btn = el._reportBtn;
  if (!btn || btn.dataset.state !== "idle") return;
  playTap();
  btn.dataset.state = "busy"; // 先锁住防连点，外观等截完图再变
  try {
    const shot = await captureScreen();
    render(btn, "busy");
    const r = await submitReport(el, shot);
    el._reportedText = textOf(el, 400);
    render(btn, "done");
    btn.classList.remove("rb-pop");
    void btn.offsetWidth; // 重新触发弹一下的动画
    btn.classList.add("rb-pop");
    playSuccess();
    sparkle(btn);
    submitter?.haptic();
    toast(r.screenshot
      ? L("问题反馈成功，已附上截图和诊断信息", "Reported, with a screenshot and diagnostics")
      : L("问题反馈成功，已附上诊断信息（没截到图）", "Reported with diagnostics (no screenshot)"));
  } catch (e) {
    render(btn, "idle");
    playFail();
    toast(L(`反馈没提交上：${(e as Error).message}`, `Couldn't send feedback: ${(e as Error).message}`));
  }
}

export const vReport: Directive<Host> & { mounted: (el: Host) => void; updated: (el: Host) => void } = {
  mounted: attach,
  // 报错文字是纯文本子节点时，Vue 更新会整段替换内容，把按钮冲掉；更新完再挂回去
  updated: attach,
  beforeUnmount(el) {
    el._reportBtn?.remove();
  },
};
