#!/usr/bin/env node
// 把官网首页那支「影片」录成社交视频：同一条时间轴，按固定步长设进度、逐帧截图，再用 ffmpeg 合成。
//
//   node site/scripts/record.mjs                       # 两种画幅都录：16:9 1080p + 4:5 竖版
//   node site/scripts/record.mjs --only 4x5            # 只录一种（16x9 / 4x5）
//   node site/scripts/record.mjs --lang en             # 英文字幕版（文件名加 -en）
//   node site/scripts/record.mjs --scheme light        # 浅色（默认深色）
//   node site/scripts/record.mjs --seconds 45 --fps 30
//
// 输出 site/assets/video/wicket-demo.mp4（1920×1080）和 wicket-demo-4x5.mp4（1080×1350）。
// 视频不进 git（.gitignore 排除了 site/assets/video/*.mp4），发布时手动上传。
//
// 做什么：
//   1. 用 python3 在 site/ 起一个静态服务（端口 5192）；
//   2. 用 ego-browser 打开 /?record=1：舞台铺满视口，没有导航和进度条，
//      页面暴露 window.__film.seek(t)，每帧设一次 t（0→1 线性，结尾停 1.5 秒）再截图；
//   3. ffmpeg 把 JPEG 帧合成 H.264 MP4（yuv420p、faststart，能直接发推特）。
// 依赖：ego-browser（Ego Lite）、python3、ffmpeg。帧先存在系统临时目录，合成完删掉。

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = join(ROOT, "site/assets/video");
const PORT = 5192;
const BASE = `http://127.0.0.1:${PORT}`;
const CHUNK = 240; // 每次 ego-browser 调用截多少帧

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : dflt; };
const lang = opt("lang", "zh");
const scheme = opt("scheme", "dark");
const seconds = Number(opt("seconds", 45));
const fps = Number(opt("fps", 30));
const only = opt("only", "");
const HOLD = 1.5; // 结尾落版停留秒数

const FORMATS = [
  { id: "16x9", w: 1920, h: 1080, file: "wicket-demo" },
  { id: "4x5", w: 1080, h: 1350, file: "wicket-demo-4x5" },
].filter((f) => !only || f.id === only);
if (!FORMATS.length) { console.error(`--only 只能是 16x9 或 4x5`); process.exit(2); }

const need = (cmd, a) => { if (spawnSync(cmd, a, { encoding: "utf8" }).status !== 0) { console.error(`缺少 ${cmd}`); process.exit(1); } };
need("ffmpeg", ["-version"]);
need("ego-browser", ["--help"]);

const up = () => new Promise((ok) => {
  const s = net.connect(PORT, "127.0.0.1");
  s.once("connect", () => { s.destroy(); ok(true); });
  s.once("error", () => ok(false));
});

function chunkScript(fmt, dir, from, to, total) {
  const url = `${BASE}/${lang === "en" ? "en/" : ""}?record=1&scheme=${scheme}`;
  return `
const NAME = "wicket 录影片";
const found = (await listTaskSpaces()).find((s) => s.name === NAME);
const task = found ? (found.ownership === "user" ? await claimTaskSpace(found.id) : found.ownership === "agentDelegatedToUser" ? await takeOverTaskSpace(found.id) : await taskSpace(found.id)) : await taskSpace(NAME);
const page = (await task.pages())[0] ?? (await task.adopt((await task.tabs())[0].page));
await page.cdp("Emulation.setDeviceMetricsOverride", { width: ${fmt.w}, height: ${fmt.h}, deviceScaleFactor: 1, mobile: false });
await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
await page.goto(${JSON.stringify(url)});
await page.waitForFunction(() => window.__film && window.__film.ready && document.fonts.status === "loaded", undefined, { timeout: 20000 });
await page.waitForTimeout(400);
const fs = await import("node:fs/promises");
const MOVE = ${seconds * fps};
for (let i = ${from}; i < ${to}; i++) {
  const t = Math.min(1, i / (MOVE - 1));
  // 浏览器插件可能往页面里塞悬浮按钮（挂在 <html> 下、<body> 之外），每帧清一次，免得录进视频
  await page.evaluate((t) => new Promise((ok) => {
    for (const el of [...document.documentElement.children]) if (!["HEAD", "BODY"].includes(el.tagName)) el.remove();
    window.__film.seek(t); requestAnimationFrame(() => requestAnimationFrame(ok));
  }), t);
  const shot = await page.cdp("Page.captureScreenshot", { format: "jpeg", quality: 92, clip: { x: 0, y: 0, width: ${fmt.w}, height: ${fmt.h}, scale: 1 } });
  await fs.writeFile(${JSON.stringify(dir)} + "/" + String(i).padStart(5, "0") + ".jpg", Buffer.from(shot.data, "base64"));
}
console.log("CHUNK_DONE ${from}-${to}/${total}");
${to >= total ? "await task.finish({ keep: [] });" : ""}
`;
}

const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: join(ROOT, "site"), stdio: "ignore" });
try {
  for (let i = 0; i < 40 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));
  mkdirSync(OUT, { recursive: true });
  for (const fmt of FORMATS) {
    const dir = join(tmpdir(), `wicket-record-${fmt.id}-${lang}-${scheme}`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const total = Math.round((seconds + HOLD) * fps);
    const started = Date.now();
    for (let from = 0; from < total; from += CHUNK) {
      const to = Math.min(total, from + CHUNK);
      const r = spawnSync("ego-browser", ["nodejs"], { input: chunkScript(fmt, dir, from, to, total), encoding: "utf8", maxBuffer: 1 << 26 });
      const log = (r.stdout || "") + (r.stderr || "");
      if (r.status !== 0 || !log.includes("CHUNK_DONE")) { console.error(log); throw new Error(`ego-browser 截帧失败（${from}-${to}）`); }
      process.stdout.write(`\r${fmt.id}：${to}/${total} 帧`);
    }
    const frames = readdirSync(dir).filter((f) => f.endsWith(".jpg")).length;
    if (frames !== total) throw new Error(`帧数不对：${frames}/${total}`);
    const file = join(OUT, `${fmt.file}${lang === "en" ? "-en" : ""}${scheme === "light" ? "-light" : ""}.mp4`);
    const ff = spawnSync("ffmpeg", [
      "-y", "-loglevel", "error", "-framerate", String(fps), "-i", join(dir, "%05d.jpg"),
      "-c:v", "libx264", "-preset", "slow", "-crf", "21", "-tune", "animation",
      "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-r", String(fps), file,
    ], { encoding: "utf8" });
    if (ff.status !== 0) throw new Error(`ffmpeg 失败：${ff.stderr}`);
    rmSync(dir, { recursive: true, force: true });
    const mb = (statSync(file).size / 1048576).toFixed(1);
    console.log(`\r${file.replace(ROOT + "/", "")}  ${fmt.w}×${fmt.h} · ${fps}fps · ${(total / fps).toFixed(1)} 秒 · ${mb} MB · 截帧用时 ${Math.round((Date.now() - started) / 1000)} 秒`);
  }
} finally {
  server.kill();
}
