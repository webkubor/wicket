#!/usr/bin/env node
// 对比度检查：15 套 Bloom 色板 × 浅色/深色，逐个核对界面里真实会出现的「文字 × 底色」组合 ≥ 4.5:1（WCAG AA）。
// 颜色直接取 src/palettes.ts 的 paletteVars()，和界面用的是同一份派生结果。
// 用法：node scripts/check_contrast.mjs        打印结果表，有不达标的退出码 1
//       node scripts/check_contrast.mjs --md   输出 Markdown 表
// 需要 Node 22.18+ / 23.6+（直接 import .ts）。
import { PALETTE_IDS, VARIANT_LABELS, paletteVars } from "../src/palettes.ts";

const MIN = 4.5;

/** oklch(...) 或 rgb(r g b / a) → 0..1 的 sRGB（gamma 编码）和 alpha */
function parse(color) {
  let m = /oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+))?\)/.exec(color);
  if (m) return { ...oklchToSrgb(Number(m[1]) / 100, Number(m[2]), Number(m[3])), a: m[4] ? Number(m[4]) : 1 };
  m = /rgb\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+))?\)/.exec(color);
  if (m) return { r: m[1] / 255, g: m[2] / 255, b: m[3] / 255, a: m[4] ? Number(m[4]) : 1 };
  throw new Error(`不认识的颜色：${color}`);
}

function oklchToSrgb(L, C, H) {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => Math.min(1, Math.max(0, v)));
  const enc = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  return { r: enc(lin[0]), g: enc(lin[1]), b: enc(lin[2]) };
}

/** 半透明的 top 叠在不透明的 bottom 上（浏览器在 sRGB gamma 空间里混） */
const over = (top, bottom) => ({
  r: top.r * top.a + bottom.r * (1 - top.a),
  g: top.g * top.a + bottom.g * (1 - top.a),
  b: top.b * top.a + bottom.b * (1 - top.a),
  a: 1,
});
const lum = ({ r, g, b }) => {
  const f = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (fg, bg) => {
  const [x, y] = [lum(fg), lum(bg)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** 要核对的组合：[名字, 文字变量, 底色（可以是叠起来的几层，从下往上）] */
const PAIRS = [
  ["主色×阅读区", "--accent", ["--bg"]],
  ["主色×列表", "--accent", ["--bg-list"]],
  ["主色×卡片", "--accent", ["--bg-card"]],
  ["主色×弹窗", "--accent", ["--bg-elevated"]],
  ["正文×阅读区", "--text", ["--bg"]],
  ["正文×选中行", "--text", ["--bg-list", "--bg-selected"]],
  ["次要×阅读区", "--text-2", ["--bg"]],
  ["次要×列表", "--text-2", ["--bg-list"]],
  ["次要×选中行", "--text-2", ["--bg-list", "--bg-selected"]],
  ["弱化×阅读区", "--text-3", ["--bg"]],
  ["弱化×列表", "--text-3", ["--bg-list"]],
  ["弱化×卡片", "--text-3", ["--bg-card"]],
  ["按钮字×按钮", "--text-on-accent", ["--accent-fill"]],
  // 空态、授权页、身份验证器的底下有极光（两条叠在一起是最坏情况），文字直接压在上面
  ["次要×极光", "--text-2", ["--bg", "--aurora-1", "--aurora-2"]],
  ["弱化×极光", "--text-3", ["--bg", "--aurora-1", "--aurora-2"]],
  ["验证码×码条", "--chip-text", ["--bg-list", "--bg-chip"]],
];

const md = process.argv.includes("--md");
const rows = [];
let fails = 0;
let worst = { v: Infinity };
for (const id of PALETTE_IDS) {
  for (const dark of [false, true]) {
    const vars = paletteVars(id, dark);
    const cells = PAIRS.map(([name, fg, layers]) => {
      const bg = layers.map((k) => parse(vars[k])).reduce((acc, top) => (acc ? over(top, acc) : top), null);
      const v = ratio(parse(vars[fg]), bg);
      if (v < MIN) fails++;
      if (v < worst.v) worst = { v, where: `${id} ${dark ? "深" : "浅"} ${name}` };
      return v;
    });
    rows.push({ id, dark, cells });
  }
}

const head = ["色板", "模式", ...PAIRS.map((p) => p[0])];
const line = (r) => [`${VARIANT_LABELS[r.id].zh} ${r.id}`, r.dark ? "深" : "浅", ...r.cells.map((v) => (v < MIN ? `✗${v.toFixed(2)}` : v.toFixed(2)))];
if (md) {
  console.log(`| ${head.join(" | ")} |`);
  console.log(`|${head.map(() => " --- ").join("|")}|`);
  for (const r of rows) console.log(`| ${line(r).join(" | ")} |`);
} else {
  console.log(head.join("\t"));
  for (const r of rows) console.log(line(r).join("\t"));
}
console.log(`\n${rows.length} 组 × ${PAIRS.length} 项 = ${rows.length * PAIRS.length} 个组合；最低 ${worst.v.toFixed(2)}:1（${worst.where}）；不达标 ${fails} 个`);
process.exit(fails ? 1 : 0);
