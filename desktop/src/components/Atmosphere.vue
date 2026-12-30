<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { createStarfield, type Starfield } from "../fx/starfield";

// 内容区背后的氛围层：极光 + 星辉。整个 App 只有这一层，固定在侧栏右边，不跟内容滚动，不接收指针。
//   hero  空态、授权页、身份验证器：极光完整、星辉在闪
//   calm  在读信 / 刷列表：极光压到很淡并停住，星辉停，滚动时合成器什么都不用重算
// 极光只从窗口顶上照下来：一道宽的主光加一道偏右的副光，往下均匀收进底色，中间和下半部分是干净的。
// （原来三团光散在四处，强调色在黑底上压得很暗，看着是一块块脏棕色。）
// 只动 transform（合成线程），颜色来自色板的 --aurora-1、2（palettes.ts，已过对比度检查）；上面盖一层静止的细颗粒，打散深色底的色带。
// 「减少动态效果」：极光不漂、星星不闪（静止画一帧）。「降低透明度」：整层只剩实色底。
const props = defineProps<{ mode: "hero" | "calm" }>();

const canvas = ref<HTMLCanvasElement>();
let field: Starfield | null = null;
let mo: MutationObserver | null = null;
const media = matchMedia("(prefers-color-scheme: dark)");
const recolor = () => field?.refreshColors();

onMounted(() => {
  if (!canvas.value) return;
  field = createStarfield(canvas.value);
  field.setActive(props.mode === "hero");
  // 换色板 / 深浅色：theme.ts 同步改 data-palette / data-scheme 和色板样式，下一个微任务重画星星的颜色
  mo = new MutationObserver(recolor);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-palette", "data-scheme"] });
  media.addEventListener("change", recolor);
});
watch(() => props.mode, (m) => field?.setActive(m === "hero"));
onBeforeUnmount(() => {
  field?.destroy();
  mo?.disconnect();
  media.removeEventListener("change", recolor);
});
</script>

<template>
  <div class="atmos" :class="mode" aria-hidden="true">
    <div class="aurora">
      <i class="a1" /><i class="a2" />
    </div>
    <div class="grain" />
    <canvas ref="canvas" class="stars" />
  </div>
</template>

<style scoped>
.atmos {
  position: fixed; top: 0; bottom: 0; left: var(--sidebar-w); right: 0; z-index: -1;
  background: var(--bg); pointer-events: none; contain: strict; overflow: hidden;
}
.aurora { position: absolute; inset: 0; transition: opacity 600ms var(--ease-out); }
.aurora i {
  position: absolute; display: block; border-radius: 50%; will-change: transform;
  --c: var(--aurora-1);
  /* 按高斯曲线取的停点：边缘没有折痕，看不出光斑的轮廓 */
  background: radial-gradient(closest-side,
    var(--c),
    color-mix(in oklab, var(--c) 88%, transparent) 14%,
    color-mix(in oklab, var(--c) 66%, transparent) 28%,
    color-mix(in oklab, var(--c) 42%, transparent) 42%,
    color-mix(in oklab, var(--c) 22%, transparent) 57%,
    color-mix(in oklab, var(--c) 9%, transparent) 72%,
    color-mix(in oklab, var(--c) 2%, transparent) 87%,
    transparent);
}
/* 圆心都在窗口上沿之外，只露出下半边的光 */
.a1 { --c: var(--aurora-1); width: 130%; height: 110%; left: -15%; top: -62%; animation: drift-1 60s ease-in-out infinite alternate; }
.a2 { --c: var(--aurora-2); width: 80%; height: 90%; right: -30%; top: -52%; animation: drift-2 76s ease-in-out infinite alternate; }
@keyframes drift-1 { from { transform: translate3d(-4%, 0, 0); } to { transform: translate3d(5%, 3%, 0); } }
@keyframes drift-2 { to { transform: translate3d(-14%, 4%, 0); } }

.grain {
  position: absolute; inset: 0; opacity: 0.05; mix-blend-mode: overlay;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='192' height='192'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='192' height='192' filter='url(%23n)'/%3E%3C/svg%3E");
}

.stars { position: absolute; inset: 0 0 auto; width: 100%; height: 34%; mask-image: linear-gradient(#000 55%, transparent); -webkit-mask-image: linear-gradient(#000 55%, transparent); transition: opacity 600ms var(--ease-out); }

.calm .aurora { opacity: 0.35; }
.calm .aurora i { animation-play-state: paused; }
.calm .stars { opacity: 0; }
/* 弹窗开着：背后停住，弹窗的毛玻璃不用每帧重算 */
:global(:root:has(dialog[open]) .atmos .aurora i) { animation-play-state: paused; }

@media (prefers-reduced-motion: reduce) {
  .aurora i { animation: none; }
}
/* 注意 :global() 要把整条选择器包进去，写成 :global(x) .y 会被编译成只剩 x */
:global(html.reduce-transparency .atmos .aurora), :global(html.reduce-transparency .atmos .grain), :global(html.reduce-transparency .atmos .stars) { display: none; }
@media (prefers-reduced-transparency: reduce) {
  .aurora, .grain, .stars { display: none; }
}
</style>
