import { shallowRef } from "vue";
import type { MessageDetail } from "./types";

export type LibraryRow = Pick<MessageDetail, "account" | "channel" | "folder" | "subject" | "sender" | "date"> &
  { uid: string; id: string; filename: string };
export type DownloadRecord = {
  id: string; filename: string; account: string; uid: string; folder: string;
  attachment_id: string; original_name: string; size: number; downloaded_at: string;
};

const storageKey = "wicket.favorites.v1";
export const favoriteKey = (row: LibraryRow) => JSON.stringify([row.channel, row.account, row.folder, row.uid, row.id]);
export function entry(mail: MessageDetail, file?: {id: string; filename: string}): LibraryRow {
  const { account, channel, folder, subject, sender, date, uid } = mail;
  return { account, channel, folder, subject, sender, date, uid: uid ?? "", id: file?.id ?? "", filename: file?.filename ?? "" };
}
function load(): LibraryRow[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return Array.isArray(data) ? data.filter((row) => row?.uid && row.account && typeof row.id === "string") : [];
  } catch { return []; }
}
export const favorites = shallowRef<LibraryRow[]>(load());
export const isSaved = (row: LibraryRow) => favorites.value.some((r) => favoriteKey(r) === favoriteKey(row));
export function toggleFavorite(row: LibraryRow) {
  if (!row.uid) return;
  const next = isSaved(row) ? favorites.value.filter((r) => favoriteKey(r) !== favoriteKey(row)) : [row, ...favorites.value];
  localStorage.setItem(storageKey, JSON.stringify(next));
  favorites.value = next;
}
