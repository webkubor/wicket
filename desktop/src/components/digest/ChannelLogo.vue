<script setup lang="ts">
import type { DigestChannelType } from "../../types";
import { L } from "../../i18n";

// 渠道标识：品牌色圆角方块 + 一个字（飞 / 企），不放官方商标图。
defineProps<{ type: DigestChannelType; size?: number }>();
const INFO: Record<DigestChannelType, { text: () => string; label: () => string; bg: string }> = {
  feishu: { text: () => L("飞", "L"), label: () => L("飞书", "Feishu/Lark"), bg: "linear-gradient(140deg, #3d8bff, #1f5fe0)" },
  wecom: { text: () => L("企", "W"), label: () => L("企业微信", "WeCom"), bg: "linear-gradient(140deg, #2fa4ff, #0a6fd8)" },
};
</script>

<template>
  <span
    class="clogo" role="img" :aria-label="INFO[type].label()" :title="INFO[type].label()"
    :style="{ width: `${size ?? 32}px`, height: `${size ?? 32}px`, background: INFO[type].bg, fontSize: `${Math.round((size ?? 32) * 0.47)}px` }"
  >{{ INFO[type].text() }}</span>
</template>

<style scoped>
.clogo {
  flex: none; display: inline-grid; place-items: center; border-radius: 28%; color: #fff; font-weight: 700; line-height: 1;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.3), 0 0 0 0.5px rgb(0 0 0 / 0.12), 0 2px 6px -2px rgb(0 0 0 / 0.25);
}
</style>
