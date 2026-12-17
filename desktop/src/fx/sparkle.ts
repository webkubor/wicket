// 成功时刻的一小簇星光：复制验证码 / 动态码、批准授权、导入身份验证器成功时，从点击位置迸出十几颗小星，600ms 内散开、淡出。
// 一块全窗 canvas，只在有粒子时跑 rAF，跑完就收起来。用 popover（顶层）挂出来，这样弹窗开着时也画在弹窗上面。
// 「减少动态效果」时不放。
let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let raf = 0;
let lastPointer = { x: 0, y: 0, t: 0 };

interface P { x: number; y: number; vx: number; vy: number; life: number; age: number; size: number; spin: number; rot: number; color: string }
let parts: P[] = [];
let ring: { x: number; y: number; age: number } | null = null;

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const supportsPopover = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;

document.addEventListener("pointerdown", (e) => (lastPointer = { x: e.clientX, y: e.clientY, t: performance.now() }), { capture: true, passive: true });

function ensure() {
  if (canvas) return;
  canvas = document.createElement("canvas");
  canvas.className = "fx-burst";
  canvas.setAttribute("aria-hidden", "true");
  if (supportsPopover) canvas.setAttribute("popover", "manual");
  document.body.appendChild(canvas);
  ctx = canvas.getContext("2d");
}

function resize() {
  if (!canvas || !ctx) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = innerWidth, h = innerHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function show() {
  if (!canvas) return;
  // 每次重新挂一次，保证在最新打开的弹窗之上
  if (supportsPopover) {
    try {
      if (canvas.matches(":popover-open")) canvas.hidePopover();
      canvas.showPopover();
    } catch {
      /* 不支持就退回 z-index */
    }
  }
  canvas.style.display = "block";
}
function hide() {
  if (!canvas) return;
  if (supportsPopover && canvas.matches(":popover-open")) canvas.hidePopover();
  canvas.style.display = "none";
}

/** 四角星：中间亮、四个尖 */
function star(c: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    c.lineTo(Math.cos(a + Math.PI / 4) * r * 0.28, Math.sin(a + Math.PI / 4) * r * 0.28);
  }
  c.closePath();
  c.fill();
  c.restore();
}

let prev = 0;
function tick(now: number) {
  const c = ctx!;
  const dt = Math.min(0.05, (now - (prev || now)) / 1000);
  prev = now;
  c.clearRect(0, 0, innerWidth, innerHeight);
  if (ring) {
    ring.age += dt;
    const k = ring.age / 0.45;
    if (k >= 1) ring = null;
    else {
      const e = 1 - (1 - k) ** 3;
      c.globalAlpha = (1 - k) * 0.5;
      c.strokeStyle = parts[0]?.color ?? "#fff";
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(ring.x, ring.y, 6 + e * 34, 0, Math.PI * 2);
      c.stroke();
    }
  }
  parts = parts.filter((p) => (p.age += dt) < p.life);
  for (const p of parts) {
    const k = p.age / p.life;
    const drag = Math.exp(-4.2 * dt);
    p.vx *= drag;
    p.vy = p.vy * drag + 60 * dt; // 一点点下坠，像火星
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.spin * dt;
    // 先亮一下再淡：前 15% 渐入，之后按平方淡出
    const a = k < 0.15 ? k / 0.15 : (1 - (k - 0.15) / 0.85) ** 2;
    c.globalAlpha = a;
    c.fillStyle = p.color;
    star(c, p.x, p.y, p.size * (1 - k * 0.4), p.rot);
  }
  c.globalAlpha = 1;
  if (parts.length || ring) raf = requestAnimationFrame(tick);
  else {
    raf = 0;
    prev = 0;
    hide();
  }
}

type Origin = Element | { x: number; y: number } | null | undefined;

function originOf(at: Origin): { x: number; y: number } {
  if (at && "getBoundingClientRect" in at) {
    const r = at.getBoundingClientRect();
    if (r.width || r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  } else if (at && "x" in at) return at;
  // 没指定：刚点过的位置（1.5 秒内），否则当前焦点，否则窗口中间
  if (performance.now() - lastPointer.t < 1500) return lastPointer;
  const f = document.activeElement;
  if (f && f !== document.body) {
    const r = f.getBoundingClientRect();
    if (r.width) return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 40) };
  }
  return { x: innerWidth / 2, y: innerHeight / 2 };
}

/** 在 at（元素中心 / 坐标 / 默认刚点过的位置）放一簇星光。 */
export function sparkle(at?: Origin) {
  if (reduced()) return;
  ensure();
  resize();
  const o = originOf(at);
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const accent = cs.getPropertyValue("--accent").trim() || "#888";
  const dark = root.dataset.scheme === "dark" || (root.dataset.scheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  // 深色下白色和暖白最亮；浅色白底上白星看不见，换成强调色和码条字色
  const colors = dark ? [accent, "#ffffff", "#fff4d6"] : [accent, cs.getPropertyValue("--chip-text").trim() || accent, accent];
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
    const v = 140 + Math.random() * 190;
    parts.push({
      x: o.x, y: o.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
      life: 0.5 + Math.random() * 0.35, age: 0,
      size: 2.5 + Math.random() * 3.5, rot: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 8,
      color: colors[i % 3 === 0 ? 0 : i % 3],
    });
  }
  ring = { x: o.x, y: o.y, age: 0 };
  show();
  if (!raf) raf = requestAnimationFrame(tick);
}
