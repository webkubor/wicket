// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { ref } from "vue";
import { wicket } from "./api";
import { canPreview, useAttachmentPreview } from "./attachmentPreview";

const mail = { account: "a", uid: "18", channel: "imap", folder: "Sent", subject: "s", sender: "b",
  date: "", id: "2", filename: "合同.DOCX" };
const local = { ...mail, id: "record-id", attachment_id: "2", original_name: mail.filename, size: 24, downloaded_at: "" };

afterEach(() => { vi.restoreAllMocks(); });

it("recognizes previewable names without accepting disguised executables", () => {
  for (const name of ["表格.XLSX", "a.doc", "a.PDF", "图.png", "a.jpeg", "a.tiff", "a.PPTX"]) {
    expect(canPreview(name)).toBe(true);
  }
  for (const name of ["", "a.pdf.exe", "a.zip", "a.html", "pdf"]) expect(canPreview(name)).toBe(false);
});

it("opens one preview for repeated clicks, without registering a download", async () => {
  const remote = vi.spyOn(wicket, "preview").mockResolvedValue({ ok: true });
  const download = vi.spyOn(wicket, "download");
  const error = vi.fn();
  const busy = ref("");
  const { preview, previewing } = useAttachmentPreview(busy, error);
  const pending = preview(mail);
  expect(previewing(mail)).toBe(true);
  await preview(mail);
  await pending;
  expect(remote).toHaveBeenCalledTimes(1);
  expect(remote).toHaveBeenCalledWith(mail, mail.id, mail.filename);
  expect(download).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  expect(busy.value).toBe("");
});

it("uses the local record ID and lets the user retry after errors", async () => {
  const localApi = vi.spyOn(wicket, "previewDownload").mockRejectedValueOnce(new Error("missing")).mockResolvedValue({ ok: true });
  const error = vi.fn();
  const { preview } = useAttachmentPreview(ref(""), error);
  await preview(local);
  expect(localApi).toHaveBeenCalledWith("record-id");
  expect(error).toHaveBeenCalledWith(expect.stringContaining("missing"));
  await preview(local);
  expect(localApi).toHaveBeenCalledTimes(2);
  expect(error).toHaveBeenCalledTimes(1);
});
