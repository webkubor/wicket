// 写到一半的信：随写随存在本机（localStorage），关窗、误按 Esc、App 重启都不丢。发出或丢弃后删掉。
export interface SavedDraft {
  from: string;
  to: string;
  cc: string;
  subject: string;
  body: string;
  /** 附件内容不存，只记名字，恢复时提醒重新添加 */
  files: string[];
  at: number;
}

const KEY = "wicket.drafts";
const MAX = 30;
const KEEP_MS = 30 * 24 * 3600 * 1000;

function readAll(): Record<string, SavedDraft> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function loadDraft(key: string): SavedDraft | null {
  const d = readAll()[key];
  return d && typeof d.body === "string" && Date.now() - d.at < KEEP_MS ? d : null;
}

/** 存不下时返回 false，由写信窗口提示，不能悄悄丢。 */
export function saveDraft(key: string, draft: Omit<SavedDraft, "at">): boolean {
  const all = Object.entries({ ...readAll(), [key]: { ...draft, at: Date.now() } })
    .filter(([, d]) => Date.now() - d.at < KEEP_MS)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(all)));
    return true;
  } catch {
    return false;
  }
}

export function dropDraft(key: string) {
  const all = readAll();
  if (!(key in all)) return;
  delete all[key];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* 删不掉就留着，30 天后过期 */
  }
}
