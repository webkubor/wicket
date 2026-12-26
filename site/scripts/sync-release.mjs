#!/usr/bin/env node
// 按 desktop/src/changelog.json 第一条（这一版的更新日志），把版本号、发布日期、官网「最近更新」和 CHANGELOG.md 都改好：
//   node site/scripts/sync-release.mjs
// 可以反复跑。发版用 desktop/scripts/ship.sh，它会先跑这个；漏跑时 check.mjs 会报出来。
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { draft, newsHtml, releaseLine, NEWS_LIST, RELEASE_LINE, LASTMOD } from "./release-info.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file) => readFileSync(join(ROOT, file), "utf8");
const entry = draft(ROOT);
const { version, date } = entry;
const old = /<span data-version>([^<]+)<\/span>/.exec(read("site/index.html"))?.[1];
if (!old) throw new Error("site/index.html 里找不到 data-version");

const edit = (file, fn) => {
  const before = read(file);
  const after = fn(before);
  if (after !== before) { writeFileSync(join(ROOT, file), after); console.log(`已更新 ${file}`); }
};
/** 只换第一处匹配里的版本号；找不到就报错，不悄悄漏掉 */
const setVersion = (re) => (s) => {
  if (!re.test(s)) throw new Error(`找不到版本号：${re}`);
  return s.replace(re, (_, head, tail) => head + version + tail);
};

for (const file of ["desktop/package.json", "desktop/src-tauri/tauri.conf.json"]) edit(file, setVersion(/("version": ")[^"]+(")/));
const crate = /^name = "([^"]+)"/m.exec(read("desktop/src-tauri/Cargo.toml"))[1];
edit("desktop/src-tauri/Cargo.toml", setVersion(/^(version = ")[^"]+(")/m));
edit("desktop/src-tauri/Cargo.lock", setVersion(new RegExp(`(name = "${crate}"\\nversion = ")[^"]+(")`)));

for (const file of ["README.md", "README.en.md", "llms.txt", "site/llms.txt"]) edit(file, (s) => s.replaceAll(old, version));
for (const page of ["index.html", "en/index.html"]) {
  edit(`site/${page}`, (s) => s.replaceAll(old, version)
    .replace(RELEASE_LINE[page], () => releaseLine(page, date))
    .replace(NEWS_LIST, () => newsHtml(page, entry)));
}
// 首页改在发版之后的，日期更新，不往回改
edit("site/sitemap.xml", (s) => s.replace(LASTMOD, (m, d) => (d < date ? `<lastmod>${date}</lastmod>` : m)));
// 还没有这一版就加一节：平时记在 [Unreleased] 下面的归到这一版，没记过就用更新日志的条目
edit("CHANGELOG.md", (s) => {
  if (s.includes(`## [${version}]`)) return s;
  const m = /## \[Unreleased\]\n([\s\S]*?)(?=\n## \[|$)/.exec(s);
  if (!m) throw new Error("CHANGELOG.md 里没有 [Unreleased]");
  const notes = m[1].trim() || entry.items.map((i) => `- ${i}`).join("\n");
  return s.replace(m[0], () => `## [Unreleased]\n\n## [${version}] - ${date}\n\n${notes}\n`);
});
console.log(`已同步到 ${version}（${date}）`);
