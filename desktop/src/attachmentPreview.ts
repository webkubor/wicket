import type { Ref } from "vue";
import { wicket } from "./api";
import { favoriteKey, type DownloadRecord, type LibraryRow } from "./library";
import { L } from "./i18n";

type PreviewFile = LibraryRow | DownloadRecord;
export function canPreview(name: string): boolean {
  return /\.(?:pdf|png|jpe?g|gif|webp|heic|heif|tiff?|bmp|docx?|xlsx?|pptx?|csv)$/i.test(name);
}

function previewKey(file: PreviewFile) {
  return "preview:" + ("attachment_id" in file ? file.id : favoriteKey(file));
}

export function useAttachmentPreview(busy: Ref<string>, report: (text: string) => void) {
  const previewing = (file: PreviewFile) => busy.value === previewKey(file);
  async function preview(file: PreviewFile) {
    if (busy.value || !file.id || !canPreview(file.filename)) return;
    busy.value = previewKey(file);
    try {
      const result = "attachment_id" in file ? await wicket.previewDownload(file.id)
        : await wicket.preview(file, file.id, file.filename);
      if (!result.ok) report(L("无法打开预览，请重试", "Could not open preview. Try again."));
    } catch (e) {
      report(L("预览失败 · ", "Preview failed · ") + (e instanceof Error ? e.message : String(e)));
    } finally {
      busy.value = "";
    }
  }
  return { preview, previewing };
}
