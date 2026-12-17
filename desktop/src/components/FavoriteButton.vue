<script setup lang="ts">
import { computed, ref } from "vue";
import { isSaved, toggleFavorite, type LibraryRow } from "../library";
import { L } from "../i18n";
import Icon from "./Icon.vue";

const props = defineProps<{ row: LibraryRow }>();
const saved = computed(() => isSaved(props.row));
const failed = ref(false);
const label = computed(() => saved.value
  ? (props.row.id ? L("取消收藏附件", "Unstar attachment") : L("取消收藏邮件", "Unstar email"))
  : (props.row.id ? L("收藏附件", "Star attachment") : L("收藏邮件", "Star email")));
function toggle() {
  try { toggleFavorite(props.row); failed.value = false; }
  catch { failed.value = true; }
}
</script>
<template>
  <button class="icon favorite" :class="{ saved }" :aria-label="label" :aria-pressed="saved" :title="label" @click.stop="toggle">
    <Icon name="star" :size="17" />
  </button>
  <span v-if="failed" role="alert">{{ L("无法保存收藏", "Could not save favorite") }}</span>
</template>
<style scoped>
.favorite.saved { color: var(--accent); }
.saved :deep(path) { fill: currentColor; }
</style>
