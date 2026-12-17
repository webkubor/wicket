<script setup lang="ts">
import { computed } from "vue";

// 动态码换码时每一位数字向上滚出、新数字从下面滚进来，左到右错开 25ms。
// 只有变了的那一位会动；系统「减少动态效果」时改成原地淡入淡出。
const props = defineProps<{ text: string }>();
const chars = computed(() => [...props.text]);
</script>

<template>
  <span class="rolling" :aria-label="text">
    <span v-for="(ch, i) in chars" :key="i" class="slot" :style="{ '--i': i }" aria-hidden="true">
      <Transition name="roll"><span :key="ch" class="ch">{{ ch === " " ? " " : ch }}</span></Transition>
    </span>
  </span>
</template>

<style scoped>
.rolling { display: inline-flex; white-space: nowrap; }
.slot { position: relative; display: inline-block; overflow: hidden; height: 1.15em; line-height: 1.15; }
.ch { display: inline-block; }
.roll-leave-active { position: absolute; left: 0; top: 0; }
@media (prefers-reduced-motion: no-preference) {
  .roll-enter-active, .roll-leave-active {
    transition: translate 360ms var(--ease-spring), opacity 200ms var(--ease-out);
    transition-delay: calc(var(--i) * 25ms);
  }
  .roll-enter-from { translate: 0 100%; opacity: 0; }
  .roll-leave-to { translate: 0 -100%; opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .roll-enter-active, .roll-leave-active { transition: opacity var(--dur) var(--ease-out); }
  .roll-enter-from, .roll-leave-to { opacity: 0; }
}
</style>
