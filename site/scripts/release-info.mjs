// 版本号、发布日期、「最近更新」，以及它们在官网里的写法；sync-release.mjs 写，check.mjs 查。
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (root, file) => JSON.parse(readFileSync(join(root, file), "utf8"));

function valid(entry, version) {
  const where = `desktop/src/changelog.json 的 ${version}`;
  if (!entry || !/^\d+\.\d+\.\d+$/.test(entry.version)) throw new Error(`${where} 没写或版本号格式不对`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date ?? "")) throw new Error(`${where} 没有日期`);
  if (!entry.items?.length || entry.items.length !== entry.items_en?.length) throw new Error(`${where} 中英文条目为空或条数不一致`);
  for (const key of ["site", "site_en"]) {
    if (entry[key]?.length !== 2 || !entry[key].every((x) => x.title && x.text)) throw new Error(`${where} 缺 ${key}：官网「最近更新」的两条介绍，每条有 title 和 text`);
  }
  return entry;
}
/** 正要发的那一版：更新日志第一条 */
export function draft(root) {
  const entry = read(root, "desktop/src/changelog.json")[0];
  return valid(entry, entry?.version ?? "第一条");
}
/** App 现在的版本，和它在更新日志里的那条 */
export function release(root) {
  const { version } = read(root, "desktop/src-tauri/tauri.conf.json");
  return valid(read(root, "desktop/src/changelog.json").find((r) => r.version === version), version);
}

const MONTHS = "January February March April May June July August September October November December".split(" ");
/** 「最近更新」里写发布日期的那半句 */
export const RELEASE_LINE = {
  "index.html": /\d{4} 年 \d{1,2} 月 \d{1,2} 日发布/,
  "en/index.html": /Released [A-Z][a-z]+ \d{1,2}, \d{4}/,
};
export function releaseLine(page, date) {
  const [y, m, d] = date.split("-").map(Number);
  return page === "index.html" ? `${y} 年 ${m} 月 ${d} 日发布` : `Released ${MONTHS[m - 1]} ${d}, ${y}`;
}
export const LASTMOD = /<lastmod>([^<]+)<\/lastmod>/g;

export const NEWS_LIST = /<ul class="news" data-reveal>[\s\S]*?<\/ul>/;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export function newsHtml(page, entry) {
  const list = page === "index.html" ? entry.site : entry.site_en;
  return `<ul class="news" data-reveal>\n${list.map((x) => `      <li><b>${esc(x.title)}</b>${esc(x.text)}</li>\n`).join("")}    </ul>`;
}
