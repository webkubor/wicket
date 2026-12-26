#!/usr/bin/env node
// 核对线上：更新清单、安装包、中英文官网是不是这一版。部署生效要等几秒，最多重试约 1 分钟。
// 用法：node site/scripts/verify-live.mjs <官网地址> <下载地址>
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { newsHtml, release, releaseLine } from "./release-info.mjs";

const entry = release(resolve(dirname(fileURLToPath(import.meta.url)), "../.."));
const [site, downloads] = process.argv.slice(2);
if (!site || !downloads) { console.error("用法: verify-live.mjs <官网地址> <下载地址>"); process.exit(2); }
const get = async (url, init) => {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000), ...init });
  if (!r.ok) throw new Error(`${url} 返回 ${r.status}`);
  return r;
};

async function problems() {
  const bad = [];
  const latest = await (await get(`${downloads}/latest.json?t=${Date.now()}`)).json();
  if (latest.version !== entry.version) bad.push(`更新清单还是 ${latest.version}`);
  for (const { url } of Object.values(latest.platforms)) {
    const size = Number((await get(url, { method: "HEAD" })).headers.get("content-length"));
    if (!(size > 1_000_000)) bad.push(`安装包大小不对：${url}`);
  }
  for (const page of ["index.html", "en/index.html"]) {
    const html = await (await get(`${site}/${page.replace("index.html", "")}`)).text();
    if (!html.includes(`<span data-version>${entry.version}</span>`)) bad.push(`官网 ${page} 版本号没更新`);
    if (!html.includes(releaseLine(page, entry.date))) bad.push(`官网 ${page} 日期没更新`);
    if (!html.includes(newsHtml(page, entry))) bad.push(`官网 ${page} 的介绍没更新`);
  }
  return bad;
}

let bad = [];
for (let i = 0; i < 12; i++) {
  if (i) await new Promise((r) => setTimeout(r, 5000));
  bad = await problems().catch((e) => [e.message]);
  if (!bad.length) { console.log(`✓ 线上已是 ${entry.version}（${entry.date}）：更新清单、安装包、中英文官网都对`); process.exit(0); }
}
console.error(bad.map((b) => "✗ " + b).join("\n"));
process.exit(1);
