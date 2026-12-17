// 邮件行的触控板双指横滑（像「邮件」App）：左滑标已读 / 未读，右滑复制验证码。
//
// 浏览器拿不到触控板的手势阶段，只有 wheel 事件（deltaX / deltaY，含松手后的惯性）。做法：
// 1. 每次手势先攒 6px 再定方向：横向明显大于纵向（1.2 倍）才锁成横滑，否则整次手势都交给原生竖向滚动，不会误判；
// 2. 横滑时直接改那一行的 transform（不经过 Vue），超过阈值后加阻尼，越过阈值那一下触控板轻震；
// 3. 松手：已越过阈值且 deltaX 连续变小（进入惯性）就立刻执行，不用等惯性走完；否则停 140ms 没有新事件算松手；
// 4. 回弹用 spring.ts 算的阻尼弹簧关键帧，初速度取松手前 80ms 的手指速度，没有接缝。
// 没有常驻 rAF，没有指针追踪；手势之外不做任何事。
import { springPath } from "./spring";
import { haptic } from "./native";

export const SWIPE_THRESHOLD = 76;
const AXIS_LOCK_PX = 6;
const IDLE_MS = 140;
const MAX_PULL = 150;

export interface SwipeOpts {
  /** 左滑过阈值（内容往左走，右边露出动作）：标已读 / 未读 */
  onLeft: (key: string) => void;
  /** 右滑过阈值（内容往右走，左边露出动作）：复制验证码 */
  onRight: (key: string) => void;
  /** 这一行能不能右滑（有验证码才行）；不能时只给一点橡皮筋 */
  canRight: (key: string) => boolean;
  /** 这一行能不能左滑（Agent Mail 不能标已读 / 未读）；不传就是都能 */
  canLeft?: (key: string) => boolean;
  reducedMotion?: () => boolean;
}

type Gesture = {
  row: HTMLElement;
  body: HTMLElement;
  key: string;
  dx: number;
  dy: number;
  axis: "x" | "y" | null;
  offset: number;
  armed: -1 | 0 | 1;
  samples: { t: number; x: number }[];
  lastAbs: number;
  decays: number;
  released: boolean;
};

/** 超过阈值后的阻尼：越拉越沉，最多到 MAX_PULL。 */
function resist(raw: number, allowed: boolean): number {
  const sign = Math.sign(raw);
  const abs = Math.abs(raw);
  if (!allowed) return sign * Math.min(18, abs * 0.25);
  if (abs <= SWIPE_THRESHOLD) return raw;
  const extra = abs - SWIPE_THRESHOLD;
  return sign * Math.min(MAX_PULL, SWIPE_THRESHOLD + extra * 0.45);
}

/** 返回 wheel 处理函数（需要 passive: false 注册）。 */
export function createSwipe(opts: SwipeOpts) {
  let g: Gesture | null = null;
  let idle: number | undefined;

  function setOffset(x: number) {
    if (!g) return;
    g.offset = x;
    g.body.style.transform = x ? `translate3d(${x}px,0,0)` : "";
    g.row.dataset.swipe = x < 0 ? "left" : x > 0 ? "right" : "";
    const armed = Math.abs(x) >= SWIPE_THRESHOLD ? (Math.sign(x) as -1 | 1) : 0;
    if (armed !== g.armed) {
      g.armed = armed;
      g.row.classList.toggle("armed", armed !== 0);
      if (armed) haptic();
    }
  }

  function velocity(s: { t: number; x: number }[]): number {
    const now = s[s.length - 1];
    const old = s.find((p) => now.t - p.t <= 80) ?? s[0];
    const dt = (now.t - old.t) / 1000;
    return dt > 0 ? (now.x - old.x) / dt : 0;
  }

  function release() {
    clearTimeout(idle);
    const cur = g;
    if (!cur || cur.released) return;
    cur.released = true;
    if (cur.axis === "x") {
      if (cur.armed === -1) opts.onLeft(cur.key);
      else if (cur.armed === 1) opts.onRight(cur.key);
      springBack(cur, velocity(cur.samples));
    }
  }

  function springBack(cur: Gesture, v: number) {
    const { body, row, offset } = cur;
    const done = () => {
      body.style.transform = "";
      row.dataset.swipe = "";
      row.classList.remove("armed", "swiping");
    };
    if (!offset) return done();
    body.style.transform = "";
    if (opts.reducedMotion?.()) {
      body.animate([{ transform: `translateX(${offset}px)` }, { transform: "translateX(0)" }], { duration: 120, easing: "ease-out" })
        .finished.then(done, done);
      return;
    }
    // 回弹方向和手指速度相反时（往回甩）也照样接住：速度原样交给弹簧
    const path = springPath(offset, 0, { stiffness: 420, damping: 30, velocity: v });
    body.animate(path.values.map((x) => ({ transform: `translate3d(${x}px,0,0)` })), { duration: path.duration, easing: "linear" })
      .finished.then(done, done);
  }

  return function onWheel(e: WheelEvent) {
    if (e.ctrlKey) return; // 捏合缩放
    const now = performance.now();
    if (!g || (g.released && !idle)) {
      const row = (e.target as HTMLElement).closest<HTMLElement>("[data-key]");
      const body = row?.querySelector<HTMLElement>(".swipe-body");
      if (!row || !body) return;
      body.getAnimations().forEach((a) => a.cancel());
      g = { row, body, key: row.dataset.key!, dx: 0, dy: 0, axis: null, offset: 0, armed: 0, samples: [], lastAbs: 0, decays: 0, released: false };
    }
    const cur = g;
    clearTimeout(idle);
    idle = window.setTimeout(() => {
      release();
      idle = undefined;
      g = null;
    }, IDLE_MS);

    if (cur.released) {
      // 已经执行过了，惯性的余量吞掉，免得列表横着乱动
      if (cur.axis === "x") e.preventDefault();
      return;
    }
    cur.dx -= e.deltaX;
    cur.dy -= e.deltaY;
    if (!cur.axis) {
      if (Math.abs(cur.dx) + Math.abs(cur.dy) < AXIS_LOCK_PX) {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) e.preventDefault();
        return;
      }
      cur.axis = Math.abs(cur.dx) > Math.abs(cur.dy) * 1.2 ? "x" : "y";
      if (cur.axis === "x") cur.row.classList.add("swiping");
    }
    if (cur.axis === "y") return; // 交给原生滚动
    e.preventDefault();
    const x = resist(cur.dx, cur.dx < 0 ? opts.canLeft?.(cur.key) ?? true : opts.canRight(cur.key));
    setOffset(x);
    cur.samples.push({ t: now, x });
    if (cur.samples.length > 12) cur.samples.shift();
    // 惯性检测：|deltaX| 连续 4 次变小 = 手指已经离开
    const abs = Math.abs(e.deltaX);
    cur.decays = abs < cur.lastAbs ? cur.decays + 1 : 0;
    cur.lastAbs = abs;
    if (cur.armed && cur.decays >= 4) release();
  };
}
