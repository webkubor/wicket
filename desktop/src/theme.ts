// 外观（跟随系统 / 浅色 / 深色）和 Bloom 色板（15 套，见 palettes.ts），存在本机，启动时先套上再渲染，避免闪一下。
// 色板变量写进 <style id="palette">：浅色一段、深色一段（跟随系统时用媒体查询，手动时用 data-scheme）。
// 切换时用 View Transitions 整窗淡过去；系统「减少动态效果」时同样只是淡入淡出，没有位移。
import { ref } from "vue";
import { DEFAULT_PALETTE, PALETTE, paletteVars, type PaletteId } from "./palettes";

export type Scheme = "auto" | "light" | "dark";
export type Palette = PaletteId;
export interface Theme { scheme: Scheme; palette: Palette }

const KEY = "wicket.theme";
/**
 * 旧版本的两档色调：default（系统蓝）→ 黛蓝 mist；morandi（灰调青绿强调色）→ 天青 ripple，
 * 两者强调色都在青绿一带（旧 #4f6d6b ≈ hue 190，ripple 是 hue 195），换过去最不突兀。
 */
const LEGACY: Record<string, PaletteId> = { default: "mist", morandi: "ripple" };

function load(): Theme {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || "{}");
    const raw = String(t.palette ?? "");
    const palette: PaletteId = raw in PALETTE ? (raw as PaletteId) : LEGACY[raw] ?? DEFAULT_PALETTE;
    return { scheme: t.scheme === "light" || t.scheme === "dark" ? t.scheme : "auto", palette };
  } catch {
    return { scheme: "auto", palette: DEFAULT_PALETTE };
  }
}

const block = (sel: string, vars: Record<string, string>) =>
  `${sel}{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";")}}`;

/** 色板变量每换一次加 1（含跟随系统时系统切深浅）：要读解析后颜色的地方（邮件 iframe）靠它重算。 */
export const themeVersion = ref(0);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => themeVersion.value++);

function apply(t: Theme) {
  const root = document.documentElement;
  if (t.scheme === "auto") delete root.dataset.scheme;
  else root.dataset.scheme = t.scheme;
  root.dataset.palette = t.palette;
  let style = document.getElementById("palette") as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = "palette";
    document.head.appendChild(style);
  }
  const light = paletteVars(t.palette, false);
  const dark = paletteVars(t.palette, true);
  style.textContent = [
    block(":root", light),
    `@media (prefers-color-scheme: dark){${block(':root:not([data-scheme="light"])', dark)}}`,
    block(':root[data-scheme="dark"]', dark),
  ].join("\n");
  themeVersion.value++;
}

export const theme = ref<Theme>(load());
apply(theme.value);

export function setTheme(patch: Partial<Theme>) {
  const next = { ...theme.value, ...patch };
  if (next.scheme === theme.value.scheme && next.palette === theme.value.palette) return;
  theme.value = next;
  const run = () => apply(next);
  // 整窗快照淡过去；不支持 View Transitions 时直接换
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (doc.startViewTransition) {
    document.documentElement.classList.add("vt-theme");
    const vt = doc.startViewTransition(run) as { finished: Promise<void> };
    vt.finished.finally(() => document.documentElement.classList.remove("vt-theme"));
  } else run();
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* 存不下就只对本次生效 */
  }
}
