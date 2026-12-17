<script setup lang="ts">
import { computed } from "vue";
import ProviderLogo from "./ProviderLogo.vue";

// 身份验证器条目的服务标识：不用各家完整商标，只用首字母彩色圆标。
// 常见服务给接近品牌主色的底色；Gmail / 163 / 126 / QQ 复用邮箱的 ProviderLogo；其余按名字散列到账号色。
// 条目自己有图标（从站点取的，或用户选的图片）时优先用它。
const props = defineProps<{ issuer: string; size?: number; icon?: string }>();

const KNOWN: Record<string, string> = {
  github: "#24292f",
  gitlab: "#e24329",
  google: "#4285f4",
  cloudflare: "#f38020",
  microsoft: "#0078d4",
  azure: "#0078d4",
  aws: "#232f3e",
  amazon: "#232f3e",
  apple: "#555555",
  icloud: "#3693f3",
  slack: "#4a154b",
  discord: "#5865f2",
  dropbox: "#0061ff",
  facebook: "#1877f2",
  twitter: "#1d9bf0",
  x: "#111111",
  npm: "#cb3837",
  openai: "#10a37f",
  binance: "#b98b00",
  coinbase: "#0052ff",
  vercel: "#111111",
  notion: "#2f2f2f",
  figma: "#a259ff",
  steam: "#1b2838",
  paypal: "#003087",
  aliyun: "#ff6a00",
  alibaba: "#ff6a00",
};
const MAIL = ["gmail", "163", "126", "qq"];

const px = computed(() => props.size ?? 32);
const key = computed(() => props.issuer.trim().toLowerCase().split(/[\s.(（]/)[0] ?? "");
const mail = computed(() => (MAIL.includes(key.value) ? key.value : ""));
const initial = computed(() => {
  const s = props.issuer.trim();
  if (!s) return "?";
  return /^aws$/i.test(s) ? "AWS" : [...s][0].toUpperCase();
});
const bg = computed(() => {
  const known = KNOWN[key.value];
  if (known) return known;
  let h = 0;
  for (const c of key.value) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `var(--tag-${h % 5})`;
});
</script>

<template>
  <span v-if="icon" class="pic" role="img" :aria-label="issuer" :style="{ width: `${px}px`, height: `${px}px` }">
    <img :src="icon" alt="" draggable="false" />
  </span>
  <ProviderLogo v-else-if="mail" :provider="mail" :label="issuer" :size="px" />
  <span
    v-else
    class="mono"
    role="img"
    :aria-label="issuer"
    :style="{ width: `${px}px`, height: `${px}px`, background: bg, fontSize: `${px * (initial.length > 1 ? 0.3 : 0.46)}px` }"
  >{{ initial }}</span>
</template>

<style scoped>
.mono {
  flex: none; display: inline-grid; place-items: center; border-radius: 50%;
  color: #fff; font-weight: 700; line-height: 1; letter-spacing: -0.02em;
  font-family: var(--font-display);
  box-shadow: inset 0 0 0 1px var(--border-strong); /* 深色底上的深色标识（GitHub、AWS）也看得见边 */
}
/* 站点图标：白底圆角小方块。很多图标是透明底深色字，直接放在深色界面上看不见。 */
.pic {
  flex: none; display: inline-grid; place-items: center; overflow: hidden;
  border-radius: 24%; background: #fff; box-shadow: inset 0 0 0 1px var(--border-strong);
}
.pic img { width: 76%; height: 76%; object-fit: contain; }
</style>
