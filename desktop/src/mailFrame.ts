// 把 HTML 邮件包成 iframe 的 srcdoc。
// 自己排过版的邮件（带底色、字色）照原样放在白底上，否则深色模式下会糊成一片；
// 没设计过的邮件（Wicket 按 Markdown 排的、只有文字和链接的）跟着当前色板走，和界面融成一块，不再是一块刺眼的白板。
import { themeVersion } from "./theme";

/**
 * 邮件自己铺了底色（bgcolor / background）就算「设计过」：换底色会和它的色块打架。
 * 只改了字色的不算，字色由我们统一换掉。Wicket 生成的信带 generator 标记，颜色都是兜底值，可以换。
 */
const DESIGNED = /bgcolor\s*=|background(-color|-image)?\s*:/i;
const WICKET_MADE = /<meta\s+name=["']generator["']\s+content=["']Wicket["']/i;

export function adaptsToTheme(html: string): boolean {
  return WICKET_MADE.test(html) || !DESIGNED.test(html);
}

export const readerFonts = {
  system: '-apple-system, system-ui, "PingFang SC", sans-serif',
  serif: 'Georgia, "Songti SC", "Source Han Serif SC", serif',
  mono: 'ui-monospace, Menlo, "SF Mono", monospace',
  original: "",
} as const;
export type ReaderFont = keyof typeof readerFonts;
export const readerFontKey = "wicket.readerFont";

export function loadReaderFont(): ReaderFont {
  try {
    const key = localStorage.getItem(readerFontKey);
    if (key && Object.prototype.hasOwnProperty.call(readerFonts, key)) return key as ReaderFont;
  } catch { /* 本地存储不可用 */ }
  return "system";
}

const CSP = `<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; frame-src 'none'">`;

function vars() {
  void themeVersion.value; // 换色板、切深浅后重算
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    text: v("--text", "#1d1d1f"),
    text3: v("--text-3", "#6e6e73"),
    accent: v("--accent", "#0969da"),
    line: v("--border", "#d0d7de"),
    card: v("--bg-card", "#f6f8fa"),
    dark: document.documentElement.dataset.scheme === "dark"
      || (document.documentElement.dataset.scheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches),
  };
}

/**
 * html 可以是整份文档，也可以只是 body 片段。pad 是正文四周留白。
 * 在 Vue 的 computed 里调用：色板一变就会重算。
 */
export function mailSrcdoc(html: string, pad = "16px 20px", font: ReaderFont = "original"): string {
  const family = readerFonts[font];
  const override = family ? `body,body *:not(pre,pre *,code,code *,kbd,kbd *,samp,samp *){font-family:${family} !important}` : "";
  const base = `html,body{margin:0}body{padding:${pad};font:14px/1.6 -apple-system,"PingFang SC",sans-serif;word-break:break-word}img{max-width:100%;height:auto}${override}`;
  let head: string;
  if (adaptsToTheme(html)) {
    const c = vars();
    // !important 才压得过邮件里的行内样式；整页透明，直接露出外面的底色，看不出边界。
    head = `<meta name="color-scheme" content="${c.dark ? "dark" : "light"}"><style>${base}
html,body,body *{background-color:transparent !important;color:${c.text} !important;border-color:${c.line} !important}
a,a *{color:${c.accent} !important}
blockquote,blockquote *{color:${c.text3} !important}
pre,code{background-color:${c.card} !important}
th{background-color:${c.card} !important}</style>`;
  } else {
    head = `<meta name="color-scheme" content="light"><style>${base}html,body{background:#fff;color:#1d1d1f}</style>`;
  }
  // CSP 放在 <head> 最前面；样式追加在邮件自己的 <head> 末尾：同样是 !important 时后出现的赢，
  // 邮件里给深色模式写的规则也会被盖过。
  if (/<head[^>]*>/i.test(html) && /<\/head>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (m) => `${m}${CSP}<base target="_blank">`).replace(/<\/head>/i, `${head}</head>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8">${CSP}<base target="_blank">${head}</head><body>${html}</body></html>`;
}
