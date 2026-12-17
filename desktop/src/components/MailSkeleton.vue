<script setup lang="ts">
defineProps<{ kind: "accounts" | "messages" | "body" | "refresh"; label: string }>();
</script>

<template>
  <div role="status" :aria-label="label" class="placeholder" :class="kind">
    <div v-if="kind === 'body'" class="letter" aria-hidden="true">
      <i v-for="width in [23, 91, 97, 66, 82, 52]" :key="width" :style="{ width: width + '%' }" />
    </div>
    <template v-else-if="kind !== 'refresh'">
      <div v-for="i in kind === 'accounts' ? 3 : 9" :key="i" class="preview" aria-hidden="true">
        <i class="avatar" />
        <div class="lines">
          <i class="primary" />
          <i v-if="kind === 'messages'" class="subject" />
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.placeholder {
  --tone: var(--hairline);
  pointer-events: none;
  animation: appear 120ms 120ms backwards;
}
@supports (color: color-mix(in srgb, red 10%, transparent)) {
  .placeholder { --tone: color-mix(in srgb, var(--text) 10%, transparent); }
}
@keyframes appear { from { opacity: 0; } }
i { display: block; border-radius: 4px; height: 10px; background: var(--tone, var(--hairline)); }
.preview { display: flex; align-items: center; height: 58px; padding: 0 12px 0 20px; gap: 12px; }
.avatar { flex: none; width: 36px; height: 36px; border-radius: 50%; }
.lines { flex: 1; display: grid; gap: 9px; }
.primary { width: 39%; }
.subject { width: 89%; }
.preview:nth-child(3n + 2) .primary { width: 28%; }
.preview:nth-child(3n + 2) .subject { width: 64%; }
.preview:nth-child(3n) .primary { width: 50%; }
.preview:nth-child(3n) .subject { width: 78%; }
.accounts .preview { height: 32px; padding: 0 8px; gap: 8px; }
.accounts .avatar { width: 18px; height: 18px; border-radius: 5px; }
.accounts .primary { width: 73%; }
.accounts .preview:nth-child(2) .primary { width: 87%; }
.body { padding: 16px 32px; border-top: 1px solid var(--hairline); }
.letter { max-width: 680px; display: grid; gap: 13px; padding-top: 6px; }
.letter i:nth-child(1), .letter i:nth-child(4) { margin-bottom: 13px; }
.refresh { position: absolute; inset: 0 0 auto; height: 2px; overflow: hidden; z-index: 2; }
.refresh::after { content: ""; display: block; height: 100%; background: var(--accent); }
@media (prefers-reduced-motion: no-preference) {
  .refresh::after { width: 38%; animation: move 1.35s ease-in-out infinite; }
  @keyframes move { from { transform: translateX(-100%); } to { transform: translateX(265%); } }
  i {
    background-image: linear-gradient(108deg, transparent 30%, var(--tone) 50%, transparent 70%);
    background-size: 260% 100%;
    animation: shimmer 1.8s linear infinite;
  }
  @keyframes shimmer { from { background-position: 100% 0; } to { background-position: -60% 0; } }
}
@media (forced-colors: active) {
  i, .refresh::after { forced-color-adjust: none; background: GrayText; }
}
</style>
