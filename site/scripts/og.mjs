#!/usr/bin/env node
// 生成社交分享图和 README 横幅，logo / 吉祥物定稿后重跑一次：
//   node site/scripts/og.mjs
// 输出：site/assets/og.png、site/assets/og-en.png（1200×630），docs/assets/banner.png、banner-en.png（1280×640）。
// 画板是 site/scripts/og.html；依赖 ego-browser、python3（起静态服务）、sips（macOS 自带）。

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = 5191;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = join(ROOT, "site/scripts/.og-tmp");

const OUT = [
  { lang: "zh", w: 1200, h: 630, out: join(ROOT, "site/assets/og.png") },
  { lang: "en", w: 1200, h: 630, out: join(ROOT, "site/assets/og-en.png") },
  { lang: "zh", w: 1280, h: 640, out: join(ROOT, "docs/assets/banner.png") },
  { lang: "en", w: 1280, h: 640, out: join(ROOT, "docs/assets/banner-en.png") },
];

const up = () => new Promise((ok) => {
  const s = net.connect(PORT, "127.0.0.1");
  s.once("connect", () => { s.destroy(); ok(true); });
  s.once("error", () => ok(false));
});

const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: join(ROOT, "site"), stdio: "ignore" });
try {
  for (let i = 0; i < 40 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));
  mkdirSync(TMP, { recursive: true });
  const jobs = OUT.map((o, i) => ({ ...o, url: `${BASE}/scripts/og.html?lang=${o.lang}&w=${o.w}&h=${o.h}`, tmp: join(TMP, `${i}.png`) }));
  const script = `
const JOBS = ${JSON.stringify(jobs)};
const NAME = "wicket 分享图";
const found = (await listTaskSpaces()).find((s) => s.name === NAME);
const task = found ? (found.ownership === "user" ? await claimTaskSpace(found.id) : await taskSpace(found.id)) : await taskSpace(NAME);
const page = (await task.pages())[0] ?? (await task.adopt((await task.tabs())[0].page));
for (const j of JOBS) {
  await page.goto(${JSON.stringify(BASE)} + "/robots.txt");
  await page.evaluate((j) => {
    document.open();
    document.write('<body style="margin:0;background:#f0f"><iframe id="f" src="' + j.url + '" style="width:' + j.w + 'px;height:' + j.h + 'px;border:0;display:block"></iframe>');
    document.close();
  }, j);
  await page.waitForFunction(() => document.getElementById("f")?.contentDocument?.readyState === "complete", undefined, { timeout: 15000 });
  await page.waitForTimeout(800);
  const vp = await page.evaluate(() => [innerWidth, innerHeight]);
  const raw = await page.cdp("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: vp[0], height: vp[1], scale: 2 } });
  const cropped = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const isBg = (x, y) => { const p = g.getImageData(x, y, 1, 1).data; return p[0] > 240 && p[1] < 15 && p[2] > 240; };
    let w = 0; while (w < img.width && !isBg(w, 4)) w++;
    let h = 0; while (h < img.height && !isBg(4, h)) h++;
    const o = document.createElement("canvas"); o.width = w; o.height = h;
    o.getContext("2d").drawImage(c, 0, 0, w, h, 0, 0, w, h);
    return o.toDataURL("image/png").split(",")[1];
  }, raw.data);
  const fs = await import("node:fs/promises");
  await fs.writeFile(j.tmp, Buffer.from(cropped, "base64"));
  console.log("SHOT " + j.tmp);
}
await task.finish({ keep: [] });
`;
  const r = spawnSync("ego-browser", ["nodejs"], { input: script, encoding: "utf8" });
  if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }
  for (const j of jobs) {
    // 截图是 2 倍左右，缩回标准尺寸（分享卡片要求精确的 1200×630）
    const x = spawnSync("sips", ["-z", String(j.h), String(j.w), j.tmp, "--out", j.out], { encoding: "utf8" });
    if (x.status !== 0) { console.error(x.stderr); process.exit(1); }
    console.log(`${j.out.replace(ROOT + "/", "")}  ${j.w}×${j.h}`);
  }
  spawnSync("rm", ["-rf", TMP]);
} finally {
  server.kill();
}
