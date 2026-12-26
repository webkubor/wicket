#!/usr/bin/env node
// 官网自检：node site/scripts/check.mjs，有问题退出码 1。
// 查：标签是否成对、id 是否重复、JSON-LD 能否解析、页面 FAQ 和 JSON-LD 是否逐字一致、
// 站内链接 / 图片 / 锚点是否存在、影片章节和字幕时间点、两份 llms.txt 是否一致、视频不入库、分享图尺寸。

import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { newsHtml, release, releaseLine, RELEASE_LINE, LASTMOD } from "./release-info.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SITE = join(ROOT, "site");
const PAGES = ["index.html", "en/index.html"];
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const problems = [];
const counts = {};
const bad = (page, msg) => problems.push(`${page}: ${msg}`);

const decode = (s) => s
  .replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
  .replace(/\s+/g, " ").trim();

for (const page of PAGES) {
  const file = join(SITE, page);
  const html = readFileSync(file, "utf8");

  // 1. 标签成对
  const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "<$1></$1>");
  const stack = [];
  for (const m of body.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*?(\/?)>/g)) {
    const [, close, raw, selfClose] = m;
    const tag = raw.toLowerCase();
    if (VOID.has(tag) || selfClose) continue;
    if (!close) stack.push(tag);
    else if (stack.at(-1) === tag) stack.pop();
    else { bad(page, `标签不配对：遇到 </${tag}>，栈顶是 <${stack.at(-1)}>`); break; }
  }
  if (stack.length) bad(page, `没闭合的标签：${stack.join(" > ")}`);

  // 2. id 重复
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const dup = ids.filter((v, i) => ids.indexOf(v) !== i);
  if (dup.length) bad(page, `重复 id：${dup.join(", ")}`);

  // 3. JSON-LD
  let faq = null;
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      if (j["@type"] === "FAQPage") faq = j;
    } catch (e) { bad(page, `JSON-LD 解析失败：${e.message}`); }
  }
  if (!faq) bad(page, "没有 FAQPage");

  // 4. FAQ 和 JSON-LD 逐字一致
  const faqHtml = html.slice(html.indexOf('<div class="faq">'));
  const shown = [...faqHtml.matchAll(/<details>\s*<summary>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>\s*<\/details>/g)]
    .map((m) => [decode(m[1]), decode(m[2])]);
  const plain = (s) => s.replace(/\s+/g, " ").trim();
  const ld = (faq?.mainEntity || []).map((q) => [plain(q.name), plain(q.acceptedAnswer.text)]);
  if (shown.length !== ld.length) bad(page, `FAQ 条数不一致：页面 ${shown.length}，JSON-LD ${ld.length}`);
  shown.forEach(([q, a], i) => {
    if (!ld[i]) return;
    if (q !== ld[i][0]) bad(page, `FAQ 第 ${i + 1} 条问题不一致`);
    if (a !== ld[i][1]) bad(page, `FAQ 第 ${i + 1} 条回答不一致`);
  });

  // 5. 站内链接、图片、锚点
  const anchors = new Set(ids);
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    const url = m[1];
    // wicket: 是 App 登记的链接协议（官网的「打开 Wicket」），不是站内文件
    if (/^(https?:|mailto:|data:|wicket:)/.test(url)) continue;
    if (url.startsWith("#")) { if (url.length > 1 && !anchors.has(url.slice(1))) bad(page, `锚点不存在：${url}`); continue; }
    const path = url.split("#")[0];
    let target = resolve(dirname(file), path);
    if (path === "" || path.endsWith("/")) target = join(target, "index.html");
    if (!existsSync(target)) bad(page, `文件不存在：${url}`);
  }

  // 6. 影片：章节和字幕的时间点要有、要递增、两种语言一一对应；h1 只有一个
  const chs = [...html.matchAll(/<li class="ch" data-short="([^"]+)" data-start="([\d.]+)" data-key="([\d.]+)">/g)].map((m) => [+m[2], +m[3]]);
  const subs = [...html.matchAll(/class="sub[^"]*" data-in="([\d.]+)" data-out="([\d.]+)"/g)].map((m) => [+m[1], +m[2]]);
  if (chs.length !== 6) bad(page, `影片应有 6 章，实际 ${chs.length}`);
  chs.forEach(([s0, k], i) => { if (i && s0 <= chs[i - 1][0]) bad(page, `第 ${i + 1} 章开始时间没有递增`); if (k < s0 || (chs[i + 1] && k >= chs[i + 1][0])) bad(page, `第 ${i + 1} 章关键帧 ${k} 不在本章范围内`); });
  subs.forEach(([a, b], i) => { if (b <= a) bad(page, `第 ${i + 1} 条字幕出入点颠倒`); if (i && a < subs[i - 1][1]) bad(page, `第 ${i + 1} 条字幕和上一条重叠`); });
  (counts[page] = counts[page] || {}).film = [chs.length, subs.length, chs.map((c) => c.join("/")).join(" "), subs.map((x) => x.join("/")).join(" ")];
  if ((html.match(/<h1[\s>]/g) || []).length !== 1) bad(page, "h1 应该只有一个（第 1 章字幕）");

  // 7. 必备 meta
  for (const need of ['rel="canonical"', 'hreflang="zh-CN"', 'hreflang="en"', 'hreflang="x-default"', 'og:image"', 'twitter:creator" content="@doctorDacker"', 'name="description"']) {
    if (!html.includes(need)) bad(page, `缺少 ${need}`);
  }
}

// 8. 两种语言的影片结构（章节数、字幕数、所有时间点）必须一致
const [zh, en] = PAGES.map((p) => counts[p]?.film);
if (zh && en && JSON.stringify(zh) !== JSON.stringify(en)) problems.push("影片：中英文页的章节或字幕时间点不一致");

// 9. 社交视频不进 git
if (!readFileSync(join(ROOT, ".gitignore"), "utf8").includes("site/assets/video/*.mp4")) problems.push(".gitignore：没有排除 site/assets/video/*.mp4");

// 10. llms.txt 两份一致
if (readFileSync(join(ROOT, "llms.txt"), "utf8") !== readFileSync(join(SITE, "llms.txt"), "utf8")) problems.push("llms.txt：根目录和 site/ 两份不一致");

// 11. 分享图尺寸
for (const f of ["assets/og.png", "assets/og-en.png"]) {
  const b = readFileSync(join(SITE, f));
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  if (w !== 1200 || h !== 630) problems.push(`${f}：尺寸 ${w}×${h}，应为 1200×630`);
}

// 12. 页面上写的版本号、发布日期都和 App 一致（发版后忘了跑 sync-release.mjs 就报出来）
const appRelease = release(ROOT);
const { version: appVersion, date: releaseDate } = appRelease;
for (const page of PAGES) {
  const html = readFileSync(join(SITE, page), "utf8");
  const seen = new Set([
    ...[...html.matchAll(/"softwareVersion":\s*"([^"]+)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/<span data-version>([^<]+)<\/span>/g)].map((m) => m[1]),
    ...[...html.matchAll(/Wicket_(\d+\.\d+\.\d+)_/g)].map((m) => m[1]),
    ...[...html.matchAll(/Wicket (\d+\.\d+\.\d+) ·/g)].map((m) => m[1]),
  ]);
  if (!html.includes("data-version")) bad(page, "缺「最近更新」的版本号（data-version）");
  for (const v of seen) if (v !== appVersion) bad(page, `版本号 ${v} 和 App 的 ${appVersion} 不一致`);
  if (!html.includes(newsHtml(page, appRelease))) bad(page, "「最近更新」的介绍和更新日志里的 site / site_en 不一致；跑 node site/scripts/sync-release.mjs");
  const line = RELEASE_LINE[page].exec(html)?.[0];
  if (line !== releaseLine(page, releaseDate)) bad(page, `发布日期写的是「${line ?? "（没找到）"}」，更新日志里 ${appVersion} 是 ${releaseDate}；跑 node site/scripts/sync-release.mjs`);
}
for (const [, d] of readFileSync(join(SITE, "sitemap.xml"), "utf8").matchAll(LASTMOD)) {
  if (d < releaseDate) problems.push(`sitemap.xml：lastmod ${d} 早于 ${appVersion} 的发布日期 ${releaseDate}`);
}
if (!readFileSync(join(ROOT, "CHANGELOG.md"), "utf8").includes(`## [${appVersion}] - ${releaseDate}\n`)) problems.push(`CHANGELOG.md：没有「[${appVersion}] - ${releaseDate}」这一节，或日期和 changelog.json 不一致`);

// 历史定价链接只跳到免费下载，不再创建或查询订单。
if (!readFileSync(join(SITE, "_redirects"), "utf8").includes("/pricing /#install 302")) problems.push("缺少旧链接跳转");
for (const page of [...PAGES, "refund.html", "contact.html", "privacy.html", "terms.html"]) {
  const html = readFileSync(join(SITE, page), "utf8");
  if (/buy-btn|checkout_url|PAY_API|\/v1\/public\/orders|\$9\b/i.test(html)) bad(page, "残留付费入口");
  if (PAGES.includes(page)) {
    if (!html.includes('href="https://github.com/webkubor/wicket"')) bad(page, "缺少源码链接");
    if (!html.includes('href="https://github.com/webkubor/wicket/blob/main/LICENSE"')) bad(page, "缺少许可证链接");
    if (!html.includes(`Wicket_${appVersion}_aarch64.app.tar.gz`)) bad(page, "下载版本不一致");
  }
  if (PAGES.includes(page) && /href="[^"]*(?:pricing|refund)\.html"/.test(html)) bad(page, "仍链接旧定价页");
}

if (problems.length) {
  console.error(problems.map((p) => "✗ " + p).join("\n"));
  process.exit(1);
}
console.log(`✓ ${PAGES.length} 个页面：标签成对、id 不重复、JSON-LD 可解析、FAQ 与 JSON-LD 一致、站内链接和图片都在；影片 ${zh[0]} 章 ${zh[1]} 条字幕，中英文时间点一致；llms.txt 一致；视频不入库；分享图 1200×630`);
