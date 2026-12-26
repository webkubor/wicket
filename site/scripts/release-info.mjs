// 当前版本和发布日期，以及它们在官网里的写法；sync-release.mjs 写，check.mjs 查。
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function release(root) {
  const read = (file) => JSON.parse(readFileSync(join(root, file), "utf8"));
  const { version } = read("desktop/src-tauri/tauri.conf.json");
  const date = read("desktop/src/changelog.json").find((r) => r.version === version)?.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) throw new Error(`desktop/src/changelog.json 里没有 ${version} 的日期`);
  return { version, date };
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
