<script setup lang="ts">
import { computed } from "vue";
import { providerLabel } from "../util";

// 服务商识别标识（简化图形，不是官方商标文件）：Gmail 四色 M、163 网易红、126 绿、QQ 蓝、飞书 / Lark 三色飞鸟，其他用通用信封。
// Agent Mail 是自己画的小机器人脸（紫底白脸），和腾讯 / QQ 的标识无关。
// dot：同一服务商有多个账号时，右下角加账号色小圆点区分。
const props = defineProps<{ provider: string; size?: number; dot?: string; label?: string }>();

const kind = computed(() => {
  const p = (props.provider || "").toLowerCase();
  if (p === "gmail") return "gmail";
  if (p === "163" || p === "126" || p === "qq") return p;
  // 飞书（国内）和 Lark（海外）是同一套产品，标识相同；哪一个由 title 说明
  if (p === "feishu" || p === "lark") return "feishu";
  if (p === "agentmail" || p === "agently") return "agentmail";
  return "other";
});
const TEXT: Record<string, { bg: string; text: string; size: number }> = {
  "163": { bg: "#d81e06", text: "163", size: 8.6 },
  "126": { bg: "#178a43", text: "126", size: 8.6 },
  qq: { bg: "#1062d6", text: "QQ", size: 9.4 },
};
const px = computed(() => props.size ?? 16);
const name = computed(() => props.label ?? providerLabel(props.provider));
</script>

<template>
  <span class="logo" :style="{ width: `${px}px`, height: `${px}px` }" role="img" :aria-label="name" :title="name">
    <svg :width="px" :height="px" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <template v-if="kind === 'gmail'">
        <rect x="0.5" y="0.5" width="19" height="19" rx="4.5" fill="#fff" stroke="rgba(0,0,0,.14)" />
        <path d="M4 15V7.2" stroke="#4285f4" stroke-width="2.6" stroke-linecap="round" fill="none" />
        <path d="M16 15V7.2" stroke="#34a853" stroke-width="2.6" stroke-linecap="round" fill="none" />
        <path d="M4 7.2L10 11.6 16 7.2" stroke="#ea4335" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none" />
        <path d="M16 7.2l-1.6 1.2" stroke="#fbbc04" stroke-width="2.6" stroke-linecap="round" fill="none" />
        <path d="M4 7.2l1.6 1.2" stroke="#c5221f" stroke-width="2.6" stroke-linecap="round" fill="none" />
      </template>
      <template v-else-if="kind === 'agentmail'">
        <rect width="20" height="20" rx="4.5" fill="#5746d6" />
        <path d="M10 5.8V4" stroke="#fff" stroke-width="1.3" stroke-linecap="round" fill="none" />
        <circle cx="10" cy="3.5" r="1.05" fill="#fff" />
        <rect x="4.4" y="5.8" width="11.2" height="8.8" rx="2.8" fill="#fff" />
        <circle cx="7.9" cy="9.6" r="1.15" fill="#5746d6" />
        <circle cx="12.1" cy="9.6" r="1.15" fill="#5746d6" />
        <path d="M8.2 12.2h3.6" stroke="#5746d6" stroke-width="1.1" stroke-linecap="round" fill="none" />
      </template>
      <template v-else-if="kind === 'feishu'">
        <rect x="0.5" y="0.5" width="19" height="19" rx="4.5" fill="#fff" stroke="rgba(0,0,0,.14)" />
        <path d="M6.3 4.7h4.9c.5 0 .9.3 1 .8.4 1.2.6 2.3.6 3.2-1 .3-2 .9-2.9 1.7C9.2 8.2 8 6.3 6.3 4.7z" fill="#00d6b9" />
        <path d="M3.7 7.9c1.9 2.4 4 4.1 6.3 4.9 1.7.6 3.3.1 4.6-1.3-1.1 2.5-3.2 4-5.9 4-1.8 0-3.4-.5-4.7-1.4-.2-.1-.3-.4-.3-.6z" fill="#3370ff" />
        <path d="M9.2 10.9c1.1-1.9 2.6-3.1 4.5-3.3 1-.1 1.9.1 2.8.5-.8.7-1.3 1.6-1.9 2.6-.9 1.5-2.2 2.4-3.8 2.3-.6 0-1.2-.2-1.8-.5.2-.5.2-1 .2-1.6z" fill="#133c9a" />
      </template>
      <template v-else-if="kind !== 'other'">
        <rect width="20" height="20" rx="4.5" :fill="TEXT[kind].bg" />
        <text
          x="10" y="10.3" text-anchor="middle" dominant-baseline="central" fill="#fff"
          :font-size="TEXT[kind].size" font-weight="800" letter-spacing="-0.4"
          font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Rounded', 'Helvetica Neue', sans-serif"
        >{{ TEXT[kind].text }}</text>
      </template>
      <template v-else>
        <rect width="20" height="20" rx="4.5" fill="var(--logo-generic, #6e6e76)" />
        <rect x="4.5" y="6" width="11" height="8" rx="1.4" fill="none" stroke="#fff" stroke-width="1.4" />
        <path d="M5 6.8l5 3.6 5-3.6" fill="none" stroke="#fff" stroke-width="1.4" stroke-linejoin="round" />
      </template>
    </svg>
    <span v-if="dot" class="dot" :style="{ background: dot }" aria-hidden="true" />
  </span>
</template>

<style scoped>
.logo { position: relative; display: inline-block; flex: none; line-height: 0; }
.logo svg { display: block; }
.dot {
  position: absolute; right: -2px; bottom: -2px; width: 40%; height: 40%; min-width: 6px; min-height: 6px;
  border-radius: 50%; box-shadow: 0 0 0 1.5px var(--dot-ring, var(--bg));
}
</style>
