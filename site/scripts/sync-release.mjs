#!/usr/bin/env node
// 发版时把版本号和发布日期同步到官网、README、llms.txt：node site/scripts/sync-release.mjs
// 版本号取自 tauri.conf.json，日期取自 changelog.json 里这一版的 date。漏跑时 check.mjs 会报出来。
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { release, releaseLine, RELEASE_LINE, LASTMOD } from "./release-info.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { version, date } = release(ROOT);
const old = /<span data-version>([^<]+)<\/span>/.exec(readFileSync(join(ROOT, "site/index.html"), "utf8"))?.[1];
if (!old) throw new Error("site/index.html 里找不到 data-version");

const edit = (file, fn) => {
  const before = readFileSync(join(ROOT, file), "utf8");
  const after = fn(before);
  if (after !== before) { writeFileSync(join(ROOT, file), after); console.log(`已更新 ${file}`); }
};
for (const file of ["README.md", "README.en.md", "llms.txt", "site/llms.txt"]) edit(file, (s) => s.replaceAll(old, version));
for (const page of ["index.html", "en/index.html"]) {
  edit(`site/${page}`, (s) => s.replaceAll(old, version).replace(RELEASE_LINE[page], releaseLine(page, date)));
}
// 首页改在发版之后的，日期更新，不往回改
edit("site/sitemap.xml", (s) => s.replace(LASTMOD, (m, d) => (d < date ? `<lastmod>${date}</lastmod>` : m)));
console.log(`官网版本 ${version}，发布日期 ${date}。「最近更新」的两条介绍要自己写。`);
