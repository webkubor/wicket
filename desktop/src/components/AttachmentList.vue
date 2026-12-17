<script setup lang="ts">
import { canPreview, useAttachmentPreview } from "../attachmentPreview";
import Icon from "./Icon.vue";
import { entry } from "../library";
import FavoriteButton from "./FavoriteButton.vue";
import { ref } from "vue";
import { wicket } from "../api";
import { L } from "../i18n";
import type { MessageDetail } from "../types";

const props = defineProps<{ mail: MessageDetail }>();
const busy = ref("");
const status = ref("");

const { preview, previewing } = useAttachmentPreview(busy, text => { status.value = text; });

async function download(id: string) {
  if (busy.value) return;
  busy.value = "download";
  status.value = L("正在下载…", "Downloading…");
  try {
    const { filename } = await wicket.download(props.mail, id, props.mail.attachments?.find(f => f.id === id)?.filename);
    status.value = L(`已保存到下载文件夹 · ${filename}`, `Saved to Downloads · ${filename}`);
  } catch (error) {
    status.value = (error as Error).message;
  } finally {
    busy.value = "";
  }
}
</script>

<template>
  <section class="attachments">
    <span>{{ L(`${mail.attachments?.length} 个附件`, `Attachments (${mail.attachments?.length})`) }}</span>
    <div v-for="file in mail.attachments" :key="file.id" class="attachment">
      <FavoriteButton :row="entry(mail, file)" />
      <button v-if="canPreview(file.filename)" class="btn ghost preview" :disabled="!!busy"
        :title="L('预览附件','Preview attachment')" :aria-label="L('预览 ','Preview ') + file.filename"
        @click="status = ''; preview(entry(mail, file))">
        <Icon name="eye" :size="15"/>
        <span v-redact>{{ file.filename }}</span>
        <small v-if="previewing(entry(mail, file))" role="status">{{ L("准备预览…","Preparing…") }}</small>
      </button>
      <button :disabled="!!busy" class="btn ghost save" :title="L('保存到下载文件夹', 'Save to Downloads')"
        :aria-label="L('下载 ','Download ') + file.filename" @click="download(file.id)">
        <span v-if="!canPreview(file.filename)" v-redact>{{ file.filename }}</span>
        {{ L("下载","Download") }}
      </button>
    </div>
    <span v-redact role="status">{{ status }}</span>
  </section>
</template>

<style scoped>
.attachments { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 12px 32px; max-height: 22vh; overflow: auto; flex: none; font-size: 13px; color: var(--text-3); }
.attachment { display: flex; align-items: center; max-width: 100%; background: var(--bg-chip); border-radius: 9px; }
.attachment .btn { min-width: 0; max-width: 100%; background: var(--bg-chip); color: var(--chip-text); }
.attachments span { overflow-wrap: anywhere; }
.attachment .preview + .save { flex:none; border-left:1px solid var(--hairline); color:var(--accent); }
.attachment .btn:hover { background:var(--bg-hover); }
.attachment small { white-space:nowrap; }
button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
