#!/usr/bin/env node
// 官网与 README 用的产品截图，一键重截。
//
//   node site/scripts/capture.mjs                 # 截全部画面（深浅各一张）
//   node site/scripts/capture.mjs inbox codes     # 只截这几张
//   node site/scripts/capture.mjs --palette morandi   # 用某套色调截（写进 App 的主题存储）
//   node site/scripts/capture.mjs --no-redact     # 不打码。默认会给 mock 加 ?redact=1，
//                                                 # 让 App 的「一键打码」把账号邮箱和验证码模糊掉；
//                                                 # App 还没有这个功能时参数被忽略，截出来就是原样
//
// 做什么：
//   1. 在 desktop/ 里起 `pnpm vite --port 5182 --strictPort`（端口已经有人在跑就直接用），
//      浏览器里跑的是 desktop 自带的假数据 mock，不碰真实邮箱，也不改 desktop 的任何文件；
//   2. 用 ego-browser 打开一个 1280×800 的 iframe 当「窗口」，按场景点到对应界面，截 iframe 那一块；
//   3. 输出 site/assets/shots/<name>-<light|dark>.webp（官网用）和
//      docs/assets/<name>-<light|dark>.png（README 用）。窗口外框、圆角、阴影由官网 CSS 画，截图本身是平的。
//
// 依赖：ego-browser（Ego Lite）、pnpm、cwebp（brew install webp）。desktop 改了界面或色板，重跑本脚本即可。
// desktop 的主题存储格式变了，改下面的 THEME_KEY / themeValue() 两处。

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = 5182;
const BASE = `http://localhost:${PORT}`;
const W = 1280;
const H = 800;
const OUT_WEBP = join(ROOT, "site/assets/shots");
const OUT_PNG = join(ROOT, "docs/assets");
const TMP = join(ROOT, "site/scripts/.capture-tmp");

const THEME_KEY = "wicket.theme";
const themeValue = (scheme, palette) => ({ scheme, palette: palette || "default" });

// 每个场景：进入哪个视图、要不要留着 Agent 申请弹窗；later 是先点几次「稍后处理」，让队列后面那条（vex：读+写草稿、限收件地址）露出来。
const SCENES = {
  inbox: { view: "all", open: "GitHub", dialog: false },
  codes: { view: "验证码", dialog: false },
  totp: { view: "身份验证器", dialog: false },
  "gate-dialog": { view: "all", open: "支付宝", dialog: true, later: 2 },
  gate: { view: "Agent 授权", dialog: false },
};

const args = process.argv.slice(2);
let palette = "default";
const pi = args.indexOf("--palette");
if (pi >= 0) { palette = args[pi + 1]; args.splice(pi, 2); }
const ri = args.indexOf("--no-redact");
const redact = ri < 0;
if (ri >= 0) args.splice(ri, 1);
const QUERY = "/?late=99999" + (redact ? "&redact=1" : "");
const names = args.length ? args : Object.keys(SCENES);
for (const n of names) if (!SCENES[n]) { console.error(`没有这个场景：${n}（可选：${Object.keys(SCENES).join(" ")}）`); process.exit(2); }

// vite 默认只听 localhost，可能是 ::1 也可能是 127.0.0.1，两个都试
const probe = (host) => new Promise((ok) => {
  const s = net.connect(PORT, host);
  s.once("connect", () => { s.destroy(); ok(true); });
  s.once("error", () => ok(false));
});
const portBusy = async () => (await probe("127.0.0.1")) || (await probe("::1"));

async function startVite() {
  if (await portBusy()) { console.log(`端口 ${PORT} 已有服务，直接用`); return null; }
  const p = spawn("pnpm", ["vite", "--port", String(PORT), "--strictPort"], { cwd: join(ROOT, "desktop"), stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await portBusy()) return p;
  }
  p.kill();
  throw new Error("vite 30 秒内没起来");
}

// 在 ego-browser 里执行的部分。它跑在 ego 自己的 Node 运行时里，拿不到本进程的变量，所以参数直接拼进源码。
function browserScript(jobs) {
  return `
const JOBS = ${JSON.stringify(jobs)};
const BASE = ${JSON.stringify(BASE)}, W = ${W}, H = ${H};
const QUERY = ${JSON.stringify(QUERY)};
const NAME = "wicket 官网截图";
const found = (await listTaskSpaces()).find((s) => s.name === NAME);
const task = found
  ? (found.ownership === "user" ? await claimTaskSpace(found.id) : found.ownership === "agentDelegatedToUser" ? await takeOverTaskSpace(found.id) : await taskSpace(found.id))
  : await taskSpace(NAME);
const page = (await task.pages())[0] ?? (await task.adopt((await task.tabs())[0].page));

for (const job of JOBS) {
  // 先在同源顶层页写好主题，再把整页换成一个固定尺寸的 iframe：窗口多大都不影响截图尺寸
  await page.goto(BASE + QUERY);
  await page.evaluate(([k, v]) => { localStorage.setItem(k, JSON.stringify(v)); }, [${JSON.stringify(THEME_KEY)}, job.theme]);
  await page.evaluate(([w, h, src]) => {
    document.open();
    document.write('<!doctype html><html><body style="margin:0;background:#f0f"><iframe id="f" src="' + src + '" style="width:' + w + 'px;height:' + h + 'px;border:0;display:block"></iframe></body></html>');
    document.close();
  }, [W, H, BASE + QUERY]);
  await page.waitForFunction(() => {
    const d = document.getElementById("f")?.contentDocument;
    return !!d?.querySelector(".sidebar .item") && !!d.querySelector('[role="option"]');
  }, undefined, { timeout: 20000 });
  // Agent 申请弹窗会在启动后立刻出现，等它出来再决定留不留
  await page.waitForFunction(() => !!document.getElementById("f").contentDocument.querySelector("dialog.approval[open]"), undefined, { timeout: 15000 }).catch(() => {});

  await page.evaluate((s) => {
    const d = document.getElementById("f").contentDocument;
    // 浏览器插件可能往页面里塞悬浮按钮，截图前清掉
    for (const el of [...d.documentElement.children]) if (!["HEAD", "BODY"].includes(el.tagName)) el.remove();
    const btn = (root, text) => [...root.querySelectorAll("button")].find((b) => b.textContent.includes(text));
    if (!s.dialog) {
      for (let i = 0; i < 5; i++) {
        const dlg = d.querySelector("dialog.approval[open]");
        if (!dlg) break;
        btn(dlg, "稍后处理")?.click();
      }
    }
    for (let i = 0; i < (s.later || 0); i++) btn(d.querySelector("dialog.approval[open]") || d, "稍后处理")?.click();
    if (s.view === "all") btn(d.querySelector(".sidebar"), "全部收件箱")?.click();
    else btn(d.querySelector(".sidebar"), s.view)?.click();
  }, job.scene);
  await page.waitForTimeout(900);
  if (!job.scene.dialog) {
    // 稍后处理是异步关窗，再扫一遍
    await page.evaluate(() => {
      const d = document.getElementById("f").contentDocument;
      for (const dlg of d.querySelectorAll("dialog.approval[open]")) [...dlg.querySelectorAll("button")].find((b) => b.textContent.includes("稍后处理"))?.click();
    });
  }
  // 升级后第一次打开会弹「已更新到 x.y.z」，它排在审批框后面，关掉再截
  await page.evaluate(() => {
    const d = document.getElementById("f").contentDocument;
    for (const dlg of d.querySelectorAll("dialog[open]")) [...dlg.querySelectorAll("button")].find((x) => x.textContent.includes("知道了"))?.click();
  });
  await page.waitForTimeout(400);
  if (job.scene.open) {
    await page.evaluate((who) => {
      const d = document.getElementById("f").contentDocument;
      const row = [...d.querySelectorAll('[role="option"]')].find((r) => r.textContent.includes(who));
      row?.click();
    }, job.scene.open);
  }
  await page.waitForTimeout(1200);
  // 鼠标移开，免得 hover 态和 tooltip 进画面
  await page.mouse.move(W + 50, 10);
  await page.evaluate(() => document.getElementById("f").contentDocument.activeElement?.blur?.());
  await page.waitForTimeout(300);
  // 只要 iframe 那块，2 倍清晰度。ego 的视口缩放和设备像素比在不同屏幕上对不上，
  // 所以直接按 2 倍截整个视口，再在页面里用 canvas 找到品红底色的边界裁出 iframe，不靠换算。
  const vp = await page.evaluate(() => [innerWidth, innerHeight]);
  const raw = await page.cdp("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: vp[0], height: vp[1], scale: 2 } });
  const cropped = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/png;base64," + b64;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const isBg = (x, y) => { const p = g.getImageData(x, y, 1, 1).data; return p[0] > 240 && p[1] < 15 && p[2] > 240; };
    let w = 0; while (w < img.width && !isBg(w, 4)) w++;
    let h = 0; while (h < img.height && !isBg(4, h)) h++;
    const o = document.createElement("canvas");
    o.width = w; o.height = h;
    o.getContext("2d").drawImage(c, 0, 0, w, h, 0, 0, w, h);
    return o.toDataURL("image/png").split(",")[1];
  }, raw.data);
  const fs = await import("node:fs/promises");
  await fs.writeFile(job.out, Buffer.from(cropped, "base64"));
  console.log("SHOT " + JSON.stringify({ out: job.out }));
}
await task.finish({ keep: [] });
`;
}

const vite = await startVite();
try {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  mkdirSync(OUT_WEBP, { recursive: true });
  mkdirSync(OUT_PNG, { recursive: true });
  const jobs = [];
  for (const n of names) for (const scheme of ["light", "dark"]) {
    jobs.push({ name: `${n}-${scheme}`, scene: SCENES[n], theme: themeValue(scheme, palette), out: join(TMP, `${n}-${scheme}.png`) });
  }
  const r = spawnSync("ego-browser", ["nodejs"], { input: browserScript(jobs), stdio: ["pipe", "pipe", "pipe"], encoding: "utf8" });
  const log = (r.stdout || "") + (r.stderr || ""); // ego-browser 把 console.log 打到 stderr
  if (r.status !== 0) { console.error(log); throw new Error(`ego-browser 退出码 ${r.status}`); }
  const shots = [...log.matchAll(/SHOT (\{.*?\})\s*$/gm)].map((m) => JSON.parse(m[1]));
  if (shots.length !== jobs.length) { console.error(log); throw new Error(`只拿到 ${shots.length}/${jobs.length} 张`); }
  const run = (cmd, a) => { const x = spawnSync(cmd, a, { encoding: "utf8" }); if (x.status !== 0) throw new Error(`${cmd} 失败：${x.stderr}`); };
  for (const { out } of shots) {
    const name = out.split("/").pop().replace(/\.png$/, "");
    // 官网用有损 webp；README 用 png 原图（尺寸随屏幕像素比，比例固定 16:10）
    // 官网：2560×1600（1280×800 的 2 倍）；README：1600×1000，GitHub 正文最宽约 880px，够 Retina 用，仓库不至于太胖
    run("cwebp", ["-quiet", "-q", "84", "-resize", String(W * 2), String(H * 2), out, "-o", join(OUT_WEBP, `${name}.webp`)]);
    run("sips", ["-z", "1000", "1600", out, "--out", join(OUT_PNG, `${name}.png`)]);
    const png = readFileSync(out);
    console.log(`${name}  原图 ${png.readUInt32BE(16)}×${png.readUInt32BE(20)} → 官网 ${W * 2}×${H * 2} / README 1600×1000`);
  }
  rmSync(TMP, { recursive: true, force: true });
  console.log(`完成：${jobs.length} 张 → site/assets/shots/*.webp, docs/assets/*.png`);
} finally {
  vite?.kill();
}
