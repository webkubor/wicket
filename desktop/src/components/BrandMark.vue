<script setup lang="ts">
// 品牌标志「圆顶小门」，后面跟版本号（侧栏左下角）。图形和 site/assets/brand/logo.svg 是同一条路径（BrandMark.test.ts 核对），
// 但不直接引用那份文件：标志要跟色板走，换配色、切深浅色都跟着变。
// 交互按「走近一扇门」来：悬停 / 聚焦 = 门里的灯亮了，一层光跟着指针在门面上走；按下 = 敲一下门，弹回来。lit = 有新版本，灯常亮。
import { ref, useId } from "vue";

defineProps<{ lit?: boolean }>();

const MARK = "M128 44 C194 44 216 96 216 150 V216 H40 V150 C40 96 62 44 128 44 Z M122 216 V179.0 A19.0 19.0 0 0 1 160 179.0 V216 Z";
// 整条路径有两段：门身、门洞（门身用 evenodd 把门洞挖空）
const DOOR = MARK.slice(MARK.indexOf("M", 1));
const uid = useId();

// 门面上那层光的圆心 = 指针在标志里的位置，换算成 viewBox 坐标
const light = ref({ x: 128, y: 128 });
function track(e: PointerEvent) {
  const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
  const k = 256 / r.width;
  light.value = { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
}
</script>

<template>
  <button class="brand glass-sheen" :class="{ lit }">
    <svg class="mark" viewBox="0 0 256 256" aria-hidden="true" focusable="false" @pointermove="track">
      <defs>
        <radialGradient :id="`${uid}-sheen`" gradientUnits="userSpaceOnUse" :cx="light.x" :cy="light.y" r="120">
          <stop offset="0" stop-color="#fff" stop-opacity="0.5" />
          <stop offset="1" stop-color="#fff" stop-opacity="0" />
        </radialGradient>
        <radialGradient :id="`${uid}-door`" gradientUnits="userSpaceOnUse" cx="141" cy="204" r="62">
          <stop offset="0" stop-color="#fffbea" />
          <stop offset="1" stop-color="#ffd98f" />
        </radialGradient>
        <radialGradient :id="`${uid}-spill`">
          <stop offset="0" stop-color="#ffd98f" stop-opacity="0.9" />
          <stop offset="0.45" stop-color="#ffbe5c" stop-opacity="0.45" />
          <stop offset="1" stop-color="#ffbe5c" stop-opacity="0" />
        </radialGradient>
      </defs>
      <!-- 暖光垫在门洞下面：门里亮，光顺着门缝洒到门前的地上 -->
      <ellipse class="glow" cx="141" cy="216" rx="62" ry="46" :fill="`url(#${uid}-spill)`" />
      <path class="glow" :d="DOOR" :fill="`url(#${uid}-door)`" />
      <path class="dome" fill-rule="evenodd" :d="MARK" />
      <path class="sheen" fill-rule="evenodd" :d="MARK" :fill="`url(#${uid}-sheen)`" />
    </svg>
    <span v-if="$slots.default" class="brand-text"><slot /></span>
  </button>
</template>

<style scoped>
.brand {
  --glow: 0.75; /* 浅色底上暖光收一点，深色下才放到最亮 */
  position: relative; isolation: isolate; flex: none;
  display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 5px 0 2px;
  border: 0; border-radius: var(--r-s); background: transparent; cursor: pointer;
  transition: scale var(--dur-spring) var(--ease-spring), background-color var(--dur) ease, color var(--dur-fast) ease;
}
@media (prefers-color-scheme: dark) { :root:not([data-scheme="light"]) .brand { --glow: 1; } }
:root[data-scheme="dark"] .brand { --glow: 1; }
.brand:hover, .brand:focus-visible { background-color: var(--bg-hover); color: var(--text); }
.brand:active { background-color: var(--bg-selected); }
/* 玻璃底上跟着指针走的柔光，位置由 src/fx/sheen.ts 写进 --mx / --my */
.brand::before {
  content: ""; position: absolute; inset: 0; z-index: -1; border-radius: inherit; pointer-events: none;
  background: radial-gradient(44px circle at var(--mx, 50%) var(--my, 50%), var(--glass-sheen), transparent 70%);
  opacity: 0; transition: opacity 220ms var(--ease-out);
}
.brand:hover::before, .brand:focus-visible::before { opacity: 1; }
.mark { display: block; width: 24px; height: 24px; overflow: visible; transition: scale var(--dur-spring) var(--ease-spring); }
.brand:hover .mark, .brand:focus-visible .mark { scale: 1.08; }
.brand:active .mark { scale: 0.9; }
.dome { fill: var(--accent); transition: fill var(--dur) ease; }
.brand:hover .dome, .brand:focus-visible .dome { fill: var(--accent-hover); }
.glow, .sheen { opacity: 0; transition: opacity 260ms var(--ease-out); }
.brand:hover .glow, .brand:focus-visible .glow, .brand.lit .glow { opacity: var(--glow); }
.brand:hover .sheen, .brand:focus-visible .sheen { opacity: 1; }
.brand-text { font-size: 11px; line-height: 1; white-space: nowrap; }
@media (prefers-reduced-motion: reduce) {
  .brand { transition: background-color var(--dur-fast) ease, color var(--dur-fast) ease; }
  .brand:hover .mark, .brand:focus-visible .mark, .brand:active .mark { scale: none; }
  .brand::before, .sheen { display: none; }
}
</style>
