// 星辉：几十颗很小的星点在背后慢慢明灭。一块 canvas，30fps 封顶，只重画每颗星所在的小方块（不整屏清），
// 窗口藏起来、弹窗打开、切到「安静」模式（读信时）都停；「减少动态效果」时只画一帧静止的星。
// 深色下是白里带一点强调色的光点，浅色下换成强调色、很淡。
// 深色的 hero 模式下，隔 15～30 秒偶尔划过一颗流星（不到 1 秒）；流星在的那几帧整块重画，平时仍只重画星点。
export interface Starfield {
  setActive(on: boolean): void;
  refreshColors(): void;
  destroy(): void;
}

const FRAME_MS = 1000 / 30;
const METEOR_MS = 900;

interface Meteor { x: number; y: number; dx: number; dy: number; len: number; born: number }

interface Star { fx: number; fy: number; r: number; base: number; speed: number; phase: number; glint: boolean }

/** 固定种子的伪随机：窗口大小变了星星的相对位置不变 */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeStars(n: number): Star[] {
  const rand = rng(20261207);
  return Array.from({ length: n }, () => {
    const big = rand() < 0.12;
    return {
      fx: rand(),
      fy: rand() ** 1.35, // 上半部分多一些，像天空
      r: big ? 1.5 + rand() * 0.8 : 0.6 + rand() * 0.8,
      base: big ? 0.75 : 0.35 + rand() * 0.4,
      speed: 0.4 + rand() * 1.1,
      phase: rand() * Math.PI * 2,
      glint: big,
    };
  });
}

export function createStarfield(canvas: HTMLCanvasElement): Starfield {
  const ctx = canvas.getContext("2d")!;
  const stars = makeStars(46);
  let w = 0, h = 0, dpr = 1;
  let active = false;
  let raf = 0;
  let lastDraw = 0;
  let dark = true;
  let sprite: HTMLCanvasElement | null = null;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let meteor: Meteor | null = null;
  let nextMeteor = 0;
  const scheduleMeteor = (t: number) => (nextMeteor = t + 15000 + Math.random() * 15000);

  function spawnMeteor(t: number) {
    // 从右上半区出发，往左下斜着划；角度、长度每次略有不同
    const ang = (200 + Math.random() * 20) * (Math.PI / 180);
    const speed = (w * 0.45 + 160) / METEOR_MS; // px / ms
    meteor = {
      x: w * (0.45 + Math.random() * 0.5), y: h * (0.04 + Math.random() * 0.3),
      dx: Math.cos(ang) * speed, dy: -Math.sin(ang) * speed,
      len: 90 + Math.random() * 70, born: t,
    };
  }

  function drawMeteor(t: number) {
    if (!meteor) return;
    const age = t - meteor.born;
    if (age > METEOR_MS) {
      meteor = null;
      scheduleMeteor(t);
      return;
    }
    const k = age / METEOR_MS;
    const fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85; // 快速亮起、慢慢熄
    const hx = (meteor.x + meteor.dx * age) * dpr, hy = (meteor.y + meteor.dy * age) * dpr;
    const v = Math.hypot(meteor.dx, meteor.dy);
    const tx = hx - (meteor.dx / v) * meteor.len * dpr, ty = hy - (meteor.dy / v) * meteor.len * dpr;
    const g = ctx.createLinearGradient(hx, hy, tx, ty);
    g.addColorStop(0, `rgba(255,255,255,${0.9 * fade})`);
    g.addColorStop(0.25, `rgba(255,255,255,${0.35 * fade})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.2 * dpr;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    if (sprite) {
      const d = 7 * dpr;
      ctx.globalAlpha = fade;
      ctx.drawImage(sprite, hx - d / 2, hy - d / 2, d, d);
      ctx.globalAlpha = 1;
    }
  }

  /** 一颗星的贴图：中心实、外圈柔光，按 dpr 画好，之后只 drawImage + globalAlpha */
  function buildSprite() {
    const root = document.documentElement;
    dark = root.dataset.scheme === "dark" || (root.dataset.scheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    const accent = getComputedStyle(root).getPropertyValue("--accent").trim() || "#fff";
    const size = Math.ceil(12 * dpr);
    const s = document.createElement("canvas");
    s.width = s.height = size;
    const c = s.getContext("2d")!;
    const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    if (dark) {
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.18, "rgba(255,255,255,0.9)");
      g.addColorStop(0.4, accent);
      g.addColorStop(1, "rgba(255,255,255,0)");
    } else {
      g.addColorStop(0, accent);
      g.addColorStop(0.35, accent);
      g.addColorStop(1, "rgba(255,255,255,0)");
    }
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    sprite = s;
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    w = r.width;
    h = r.height;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    buildSprite();
    drawAll(performance.now());
  }

  const box = (s: Star) => {
    const d = (s.glint ? 9 : 5) * s.r * dpr;
    return { x: s.fx * w * dpr - d / 2, y: s.fy * h * dpr - d / 2, d };
  };

  function alphaOf(s: Star, t: number) {
    if (reduced.matches) return s.base * 0.8;
    const tw = 0.5 + 0.5 * Math.sin((t / 1000) * s.speed + s.phase);
    return s.base * (0.25 + 0.75 * tw * tw) * (dark ? 1 : 0.4);
  }

  function drawStar(s: Star, t: number) {
    if (!sprite) return;
    const { x, y, d } = box(s);
    ctx.clearRect(x - 1, y - 1, d + 2, d + 2);
    const a = alphaOf(s, t);
    if (a < 0.01) return;
    ctx.globalAlpha = a;
    ctx.drawImage(sprite, x, y, d, d);
    if (s.glint && dark) {
      // 亮星加一道很细的十字光
      ctx.globalAlpha = a * 0.35;
      ctx.fillStyle = "#fff";
      const cx = x + d / 2, cy = y + d / 2, len = d / 2, th = Math.max(0.5, 0.35 * dpr);
      ctx.fillRect(cx - len, cy - th / 2, len * 2, th);
      ctx.fillRect(cx - th / 2, cy - len, th, len * 2);
    }
    ctx.globalAlpha = 1;
  }

  function drawAll(t: number) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of stars) drawStar(s, t);
  }

  function loop(t: number) {
    raf = 0;
    if (!active || document.hidden || reduced.matches) return;
    raf = requestAnimationFrame(loop);
    if (t - lastDraw < FRAME_MS) return;
    lastDraw = t;
    // 弹窗开着时背后的星星不用动（也省下弹窗毛玻璃的重算）
    if (document.querySelector("dialog[open]")) return;
    if (!meteor && dark && t >= nextMeteor) spawnMeteor(t);
    if (meteor) {
      // 流星经过的地方不在任何星点的小方块里，只能整块重画；就这不到一秒
      drawAll(t);
      drawMeteor(t);
      if (!meteor) drawAll(t);
      return;
    }
    for (const s of stars) drawStar(s, t);
  }

  function start() {
    if (!nextMeteor) scheduleMeteor(performance.now() - 9000); // 第一颗来得早一点（6～21 秒）
    if (!raf && active && !document.hidden && !reduced.matches) raf = requestAnimationFrame(loop);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (meteor) {
      meteor = null;
      drawAll(performance.now());
    }
  }

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  const onVis = () => (document.hidden ? stop() : start());
  document.addEventListener("visibilitychange", onVis);
  const onReduced = () => {
    stop();
    drawAll(performance.now());
    start();
  };
  reduced.addEventListener("change", onReduced);

  return {
    setActive(on) {
      active = on;
      if (on) start();
      else stop();
    },
    refreshColors() {
      buildSprite();
      drawAll(performance.now());
    },
    destroy() {
      stop();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      reduced.removeEventListener("change", onReduced);
    },
  };
}
