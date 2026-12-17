<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { createStarfield, type Starfield } from "../fx/starfield";

// 内容区背后的氛围层：极光 + 星辉。整个 App 只有这一层，固定在侧栏右边，不跟内容滚动，不接收指针。
//   hero  空态、授权页、身份验证器：极光完整、星辉在闪
//   calm  在读信 / 刷列表：极光压到很淡并停住，星辉停，滚动时合成器什么都不用重算
// 极光是三团大的径向渐变，只动 transform（合成线程），颜色来自色板的 --aurora-1..3（palettes.ts，已过对比度检查）。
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
      <i class="a1" /><i class="a2" /><i class="a3" />
    </div>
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
  /* 多段渐变压住深色底上的色带 */
  --c: var(--aurora-1);
  background: radial-gradient(closest-side,
    var(--c),
    color-mix(in oklab, var(--c) 72%, transparent) 30%,
    color-mix(in oklab, var(--c) 40%, transparent) 55%,
    color-mix(in oklab, var(--c) 14%, transparent) 78%,
    transparent);
}
/* 三条「光带」：拉长、斜放，分别慢慢漂 */
.a1 { --c: var(--aurora-1); width: 72%; height: 58%; left: -8%; top: -18%; rotate: -14deg; animation: drift-1 46s ease-in-out infinite alternate; }
.a2 { --c: var(--aurora-2); width: 64%; height: 46%; right: -14%; top: 4%; rotate: 18deg; animation: drift-2 58s ease-in-out infinite alternate; }
.a3 { --c: var(--aurora-3); width: 80%; height: 50%; left: 18%; bottom: -26%; rotate: -6deg; animation: drift-3 70s ease-in-out infinite alternate; }
@keyframes drift-1 { to { transform: translate3d(14%, 10%, 0) scale(1.12); } }
@keyframes drift-2 { to { transform: translate3d(-18%, 12%, 0) scale(0.92); } }
@keyframes drift-3 { to { transform: translate3d(-10%, -14%, 0) scale(1.08); } }

.stars { position: absolute; inset: 0; width: 100%; height: 100%; transition: opacity 600ms var(--ease-out); }

.calm .aurora { opacity: 0.35; }
.calm .aurora i { animation-play-state: paused; }
.calm .stars { opacity: 0; }
/* 弹窗开着：背后停住，弹窗的毛玻璃不用每帧重算 */
:global(:root:has(dialog[open]) .atmos .aurora i) { animation-play-state: paused; }

@media (prefers-reduced-motion: reduce) {
  .aurora i { animation: none; }
}
/* 注意 :global() 要把整条选择器包进去，写成 :global(x) .y 会被编译成只剩 x */
:global(html.reduce-transparency .atmos .aurora), :global(html.reduce-transparency .atmos .stars) { display: none; }
@media (prefers-reduced-transparency: reduce) {
  .aurora, .stars { display: none; }
}
</style>
