<script setup lang="ts">
import { computed, ref } from "vue";
import ProviderLogo from "./ProviderLogo.vue";
import { redacted } from "../redact";

// 发件人首字母头像（中性灰，不抢内容）；传 provider 时在右下角挂收件账号的服务商标识。
// 传 logo（常来往平台的官网图标，见 senderLogos.ts）时换成白底圆片上的图标；图片加载失败退回首字母。
const props = defineProps<{ name: string; size?: number; provider?: string; accountDot?: string; accountLabel?: string; logo?: string }>();
const broken = ref("");
// 打码模式下不露平台图标：图标本身就说明了是谁来的信
const showLogo = computed(() => !!props.logo && broken.value !== props.logo && !redacted.value);

const initial = computed(() => {
  const n = (props.name || "?").replace(/^["'\s]+/, "");
  const ch = Array.from(n)[0] ?? "?";
  return /[a-z]/i.test(ch) ? ch.toUpperCase() : ch;
});
const px = computed(() => props.size ?? 36);
</script>

<template>
  <span
    class="avatar" :class="{ pic: showLogo }"
    :style="{ width: `${px}px`, height: `${px}px`, fontSize: `${Math.round(px * 0.42)}px` }" aria-hidden="true"
  >
    <img v-if="showLogo" :src="logo" alt="" draggable="false" @error="broken = logo ?? ''">
    <template v-else>{{ initial }}</template>
    <span v-if="provider" class="badge-logo" :title="redacted ? undefined : accountLabel">
      <ProviderLogo :provider="provider" :size="Math.round(px * 0.44)" :dot="accountDot" />
    </span>
  </span>
</template>

<style scoped>
.avatar {
  position: relative; flex: none; border-radius: 50%; display: grid; place-items: center;
  background: linear-gradient(180deg, var(--avatar-a), var(--avatar-b)); color: #fff;
  font-weight: 600; font-family: var(--font-display); line-height: 1;
}
/* 平台图标：白底圆片 + 发丝边，图标留一圈边距，深浅色下都像一枚贴纸 */
.avatar.pic { background: #fff; box-shadow: inset 0 0 0 0.5px rgb(0 0 0 / 0.12), 0 1px 2px rgb(0 0 0 / 0.12); }
.avatar.pic img { width: 64%; height: 64%; object-fit: contain; border-radius: 4px; }
.badge-logo {
  position: absolute; right: -3px; bottom: -3px; line-height: 0; border-radius: 5px;
  box-shadow: 0 0 0 1.5px var(--dot-ring, var(--bg));
}
</style>
