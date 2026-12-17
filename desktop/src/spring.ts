// 阻尼弹簧：横滑回弹用它生成 Web Animations 关键帧（带手指离开时的速度），
// styles.css 里的 --ease-spring 也是用它采样出来的（stiffness 380 / damping 26 / mass 1，见 linearEasing）。
// 不引入动画库，也不跑常驻 rAF：一次性算好关键帧交给合成线程。

export interface SpringOpts {
  stiffness?: number;
  damping?: number;
  mass?: number;
  /** 初速度，单位：位移单位/秒（和 from/to 同一单位） */
  velocity?: number;
}

/** 从 from 弹到 to，返回每 1/60 秒一个位置和总时长（毫秒）。 */
export function springPath(from: number, to: number, o: SpringOpts = {}): { values: number[]; duration: number } {
  const k = o.stiffness ?? 380, c = o.damping ?? 26, m = o.mass ?? 1;
  const dt = 1 / 240;
  const span = Math.max(1, Math.abs(to - from));
  let x = from, v = o.velocity ?? 0, t = 0;
  const values = [from];
  let nextSample = 1 / 60;
  while (t < 2) {
    const a = (-k * (x - to) - c * v) / m;
    v += a * dt;
    x += v * dt;
    t += dt;
    if (t >= nextSample) {
      values.push(x);
      nextSample += 1 / 60;
    }
    if (Math.abs(x - to) < span * 0.001 && Math.abs(v) < span * 0.01) break;
  }
  values.push(to);
  return { values, duration: Math.round((values.length - 1) * (1000 / 60)) };
}

/** 0→1 的弹簧曲线写成 CSS linear()，相邻点几乎共线的就省掉。 */
export function linearEasing(o: SpringOpts = {}): string {
  const { values } = springPath(0, 1, o);
  const n = values.length - 1;
  const keep: string[] = [];
  values.forEach((y, i) => {
    const prev = values[i - 1], next = values[i + 1];
    if (i > 0 && i < n && Math.abs(prev + next - 2 * y) < 0.0015) return;
    keep.push(i === 0 || i === n ? String(+y.toFixed(3)) : `${+y.toFixed(3)} ${+((i / n) * 100).toFixed(1)}%`);
  });
  return `linear(${keep.join(", ")})`;
}
