// 把 HTML 邮件包成 iframe 的 srcdoc。
// 自己排过版的邮件（带底色、字色）照原样放在白底上，否则深色模式下会糊成一片；
// 没设计过的邮件（Wicket 按 Markdown 排的、只有文字和链接的）跟着当前色板走，和界面融成一块，不再是一块刺眼的白板。
// 其中没用表格搭版面的，阅读区再换上自己的排版（行高、段距、列表、引用、代码、表格）；用表格搭了版面的只换颜色，间距不动。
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

/** 用表格搭了版面（分栏、按钮、页脚）：改段距和单元格边框会把版面弄乱，只换颜色 */
const LAYOUT_TABLE = /<table\b[^>]*\s(?:role\s*=\s*["']?presentation|cellpadding|cellspacing|width|align)\b/i;
export function canTypeset(html: string): boolean {
  return WICKET_MADE.test(html) || (!DESIGNED.test(html) && !LAYOUT_TABLE.test(html));
}

/** 阅读区一栏正文的最大宽度；标题区用同一个数（Reader.vue 的 --gutter），左边线才对得齐 */
export const READING_WIDTH = 720;
/** 阅读区正文四周留白。vw 把滚动条也算进去，出不出滚动条左边线都不动 */
export const READER_PAD = `20px max(clamp(20px,5vw,32px),calc((100vw - ${READING_WIDTH}px)/2)) 40px`;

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
    text2: v("--text-2", "#515154"),
    text3: v("--text-3", "#6e6e73"),
    accent: v("--accent", "#0969da"),
    line: v("--border", "#d0d7de"),
    lineStrong: v("--border-strong", "#c4cad1"),
    card: v("--bg-card", "#f6f8fa"),
    dark: document.documentElement.dataset.scheme === "dark"
      || (document.documentElement.dataset.scheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches),
  };
}

/** 滚动条和应用里别处一样细（styles.css），轨道透明，不在邮件底色上露一条白边 */
const scrollbar = (thumb: string, track = "transparent") => `::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track{background:${track}}
::-webkit-scrollbar-thumb{background:${thumb};border-radius:5px;border:3px solid transparent;background-clip:content-box}`;

/** 邮件写在 <body> 标签上的底色，给滚动条轨道用（轨道透出来的是白纸，不是邮件底色）。只认十六进制，别的不取 */
function bodyColor(html: string): string {
  const tag = /<body\b[^>]*>/i.exec(html)?.[0] ?? "";
  return /(?:bgcolor\s*=\s*["']?|background(?:-color)?\s*:\s*)(#[0-9a-f]{3,8})\b/i.exec(tag)?.[1] ?? "transparent";
}

type Colors = ReturnType<typeof vars>;

/** 链接：颜色往正文靠一点，下划线放淡放细，一段里有十几个链接也不抢正文；指到时恢复成实线 */
const links = (c: Colors) => `a,a *{color:${c.accent} !important;color:color-mix(in oklab,${c.accent} 78%,${c.text}) !important}
a{text-decoration-color:color-mix(in srgb,${c.accent} 38%,transparent) !important;text-decoration-thickness:1px !important;text-underline-offset:.22em}
a:hover{text-decoration-color:currentColor !important}`;

/** 阅读区自己的排版。表格用分开的边框：能横着滚的表格上，WebKit 不画合并边框。
 *  !important 压过行内样式：Wicket 发的信每个元素上都写着间距 */
const typeset = (c: Colors) => `body{font-size:15px !important;line-height:1.7 !important}
body>div{font-size:inherit !important;line-height:inherit !important}
p{margin:0 0 .85em !important}
h1,h2,h3,h4,h5,h6{margin:1.6em 0 .5em !important;line-height:1.35 !important;font-weight:650 !important}
h1{font-size:20px !important}h2{font-size:17.5px !important}h3,h4,h5,h6{font-size:15.5px !important}
ul,ol{margin:0 0 1em !important;padding-left:1.5em !important}
li{margin:.35em 0 !important}li>p{margin:0 0 .35em !important}li>ul,li>ol{margin:.35em 0 !important}
li:has(>br,>p){margin:.95em 0 !important}
li::marker{color:${c.text3}}
blockquote{margin:0 0 1em !important;padding:2px 0 2px 14px !important;border:0 !important;border-left:3px solid ${c.lineStrong} !important}
blockquote>:last-child{margin-bottom:0 !important}
pre,code,kbd,samp{font-family:ui-monospace,"SF Mono",Menlo,monospace !important}
pre{margin:0 0 1em !important;padding:12px 14px !important;border-radius:8px !important;font-size:13px !important;line-height:1.6 !important;white-space:pre-wrap !important;overflow-wrap:anywhere;overflow-x:auto}
code{padding:.12em .36em !important;border-radius:4px !important;font-size:.88em !important}
pre code{padding:0 !important;font-size:inherit !important;background-color:transparent !important}
hr{height:0 !important;border:0 !important;border-top:1px solid ${c.line} !important;margin:1.75em 0 !important}
table:has(th){display:block;width:max-content !important;max-width:100%;overflow-x:auto;border-collapse:separate !important;border-spacing:0;border:1px solid ${c.lineStrong} !important;border-radius:8px;margin:0 0 1em !important;font-size:14px;line-height:1.55}
table:has(th) :is(th,td){padding:7px 12px !important;border:0 !important;border-top:1px solid ${c.lineStrong} !important;text-align:left;vertical-align:top;min-width:6em;word-break:normal;overflow-wrap:break-word}
table:has(th) tr:first-child>*{border-top:0 !important}table:has(th) tbody:not(:first-child) tr:first-child>*{border-top:1px solid ${c.lineStrong} !important}
body>:first-child,body>div:first-child>:first-child{margin-top:0 !important}`;

/**
 * html 可以是整份文档，也可以只是 body 片段。pad 是正文四周留白。
 * reader：阅读区里看信（简单的邮件换上自己的排版）；写信预览不传，尽量接近对方看到的样子。
 * 在 Vue 的 computed 里调用：色板一变就会重算。
 */
export function mailSrcdoc(html: string, pad = "16px 20px", font: ReaderFont = "original", reader = false): string {
  const family = readerFonts[font];
  const override = family ? `body,body *:not(pre,pre *,code,code *,kbd,kbd *,samp,samp *){font-family:${family} !important}` : "";
  const base = `body{font:14px/1.6 -apple-system,"PingFang SC",sans-serif;word-break:break-word}img{max-width:100%;height:auto}`;
  // first 排在邮件自己的样式前面，只当默认值；last 追加在邮件 <head> 末尾：同样是 !important 时后出现的赢，
  // 邮件里给深色模式写的规则也会被盖过。
  let first: string;
  let last: string;
  if (adaptsToTheme(html)) {
    const c = vars();
    // !important 才压得过邮件里的行内样式（Wicket 发的信 body 上写着 padding:0）；整页透明，直接露出外面的底色，看不出边界。
    first = `<meta name="color-scheme" content="${c.dark ? "dark" : "light"}">`;
    last = `<style>${scrollbar(c.lineStrong)}html{margin:0;padding:0}${base}body{margin:0 !important;padding:${pad} !important}${override}
html,body,body *{background-color:transparent !important;color:${c.text} !important;border-color:${c.line} !important}
${links(c)}
blockquote,blockquote *:not(a,a *){color:${c.text2} !important}
pre,code,th{background-color:${c.card} !important}
${reader && canTypeset(html) ? typeset(c) : ""}</style>`;
  } else {
    // 设计过的邮件：我们的样式只垫底，它自己写的留白、底色、字号都算数。
    // 白底由 iframe 自己铺（Reader.vue 的 .canvas），这里不写，邮件给 body 的底色才能铺满整张纸。
    // 白底是按浅色排的，它给深色模式写的那套不启用，免得白字落在白底上。
    html = html.replace(/<style\b[\s\S]*?<\/style>/gi, (css) => css.replace(/\(\s*prefers-color-scheme\s*:\s*dark\s*\)/gi, "(max-width:0px)"));
    first = `<meta name="color-scheme" content="light"><style>${scrollbar("rgba(0,0,0,.22)", bodyColor(html))}html{margin:0;padding:0 12px;color:#1d1d1f}${base}body{margin:0;padding:${reader ? "20px 0" : pad}}</style>`;
    last = override ? `<style>${override}</style>` : "";
  }
  // CSP 放在 <head> 最前面
  const lead = `${CSP}<base target="_blank">${first}`;
  if (/<head(\s[^>]*)?>/i.test(html) && /<\/head>/i.test(html)) {
    return html.replace(/<head(\s[^>]*)?>/i, (m) => m + lead).replace(/<\/head>/i, () => `${last}</head>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8">${lead}${last}</head><body>${html}</body></html>`;
}
