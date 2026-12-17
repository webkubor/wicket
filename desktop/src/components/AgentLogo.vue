<script setup lang="ts">
import { computed } from "vue";
import { getAgentColor, getRuntime } from "@webkubor/agent-kit/ui";

// 本机 Agent 的品牌图标：来自公开图标包（@model-go/icons 3.3.0，见 assets/agent-icons/NOTICE.md）。
// 彩色图标原样显示；单色图标用遮罩上色，跟着深浅色走。认不出的 Agent 用名字首字母 + 账号色。
const props = defineProps<{ id: string; label?: string; size?: number; ring?: boolean }>();

const files = import.meta.glob("../assets/agent-icons/*.svg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const url = (name: string) => files[`../assets/agent-icons/${name}.svg`];

const MONO = new Set(["cursor", "opencode", "hermes", "goose", "windsurf"]);
// 本机 Agent 的 id 和图标名不一定一样：DeepSeek Harness（dsh / deepseekharness）用的是 DeepSeek 那枚图标
const ALIASES: Record<string, string> = {
  dsh: "deepseek",
  deepseekharness: "deepseek",
  zcode: "zcode",
};

const px = computed(() => props.size ?? 28);
const iconName = computed(() => ALIASES[props.id] ?? getRuntime(props.id)?.id ?? props.id);
const icon = computed(() => url(iconName.value));
const mono = computed(() => MONO.has(iconName.value));
// 小图标会被 Vite 内联成 data: URI，里面有空格和引号，url() 必须加引号，否则 WebKit 整条丢弃、只剩一块底色
const maskUrl = computed(() => (icon.value ? `url(${JSON.stringify(icon.value)})` : undefined));
const fallback = computed(() => {
  const name = props.label || props.id || "?";
  const known = getRuntime(props.id);
  let h = 0;
  for (const c of props.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { bg: known ? getAgentColor(props.id) : `var(--tag-${h % 5})`, text: [...name][0].toUpperCase() };
});
const name = computed(() => props.label || props.id);
</script>

<template>
  <span
    class="agent-logo" :class="{ ring, known: !!icon }" role="img" :aria-label="name" :title="name"
    :style="{ width: `${px}px`, height: `${px}px`, background: icon ? undefined : fallback.bg }"
  >
    <span
      v-if="icon && mono" class="glyph mask" aria-hidden="true"
      :style="{ maskImage: maskUrl, WebkitMaskImage: maskUrl }"
    />
    <img v-else-if="icon" class="glyph" :src="icon" alt="" aria-hidden="true" draggable="false">
    <span v-else class="letter" aria-hidden="true" :style="{ fontSize: `${Math.round(px * 0.46)}px` }">{{ fallback.text }}</span>
  </span>
</template>

<style scoped>
.agent-logo {
  flex: none; display: inline-grid; place-items: center; line-height: 0; border-radius: 26%;
  box-shadow: inset 0 0 0 1px var(--border-strong); /* 深色底上的深色标识也看得见边 */
}
.agent-logo.known { background: var(--bg-chip); }
.glyph { width: 64%; height: 64%; display: block; }
.mask {
  background: var(--text);
  -webkit-mask: center / contain no-repeat; mask: center / contain no-repeat;
}
.letter { color: #fff; font-weight: 800; line-height: 1; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Rounded", sans-serif; }
.agent-logo.ring { box-shadow: 0 0 0 1.5px var(--dot-ring, var(--bg)); }
</style>
