import { computed, ref, watch } from "vue";

// 界面双语：中文 / English。文案就地写成一对：L("保存", "Save")，模板里也能直接用 L（main.ts 里全局注册）。
// 默认跟随系统语言；用户点工具栏的语言按钮切换后记在本地。URL 带 ?lang=en / ?lang=zh 时以它为准（截图、调试用）。
// 注意：只有在渲染或 computed 里调用 L 才会随切换更新；模块顶层算好的常量不会变，要写成函数或 computed。
export type Lang = "zh" | "en";

const KEY = "wicket.lang";

function initial(): Lang {
  const fromUrl = new URLSearchParams(location.search).get("lang");
  if (fromUrl === "zh" || fromUrl === "en") return fromUrl;
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "zh" || saved === "en") return saved;
  } catch {
    /* 隐私模式等读不了本地存储：退回系统语言 */
  }
  return (navigator.language || "").toLowerCase().startsWith("zh") ? "zh" : "en";
}

export const lang = ref<Lang>(initial());
export const isEn = computed(() => lang.value === "en");

/** 双语文案：中文在前，英文在后。 */
export function L(zh: string, en: string): string {
  return lang.value === "en" ? en : zh;
}

export function setLang(next: Lang): void {
  lang.value = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* 存不了就只在这次打开里生效 */
  }
}

export function toggleLang(): void {
  setLang(lang.value === "en" ? "zh" : "en");
}

function applyDocLang(v: Lang): void {
  document.documentElement.lang = v === "zh" ? "zh-CN" : "en";
}
applyDocLang(lang.value);
watch(lang, applyDocLang);
