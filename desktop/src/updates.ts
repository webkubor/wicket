// 版本更新：启动后检查一次、之后每 6 小时一次；装好新版本后第一次打开时弹出这次的更新日志。
// 更新包来自 GitHub Release 的 latest.json，用内置公钥验签，签名对不上不会安装。
import { inTauri } from "./api";
import { isEn, L } from "./i18n";
import changelog from "./changelog.json";

export interface ChangelogEntry {
  version: string;
  date: string;
  title?: string;
  items: string[];
  /** 英文版；没写的旧条目英文界面下退回中文 */
  title_en?: string;
  items_en?: string[];
}

/** 按当前语言取一条更新日志的标题和条目。 */
export function entryTitle(e: ChangelogEntry): string | undefined {
  return isEn.value ? (e.title_en ?? e.title) : e.title;
}
export function entryItems(e: ChangelogEntry): string[] {
  return isEn.value ? (e.items_en ?? e.items) : e.items;
}
export interface AvailableUpdate {
  version: string;
  notes: string;
  date?: string;
  install: (onProgress: (done: number, total: number | null) => void) => Promise<void>;
}

export const CHANGELOG = changelog as ChangelogEntry[];
const SEEN_KEY = "wicket.lastSeenVersion";
const SKIP_KEY = "wicket.skipVersion";

/** 按点分数字比较版本号：a > b 返回正数。 */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export async function currentVersion(): Promise<string> {
  if (!inTauri) return CHANGELOG[0]?.version ?? "0.0.0";
  const { getVersion } = await import("@tauri-apps/api/app");
  return getVersion();
}

/** 刚升级过：返回上次看过的版本之后、当前版本及以前的更新日志；首次安装不弹（有欢迎页）。 */
export function pendingWhatsNew(current: string): ChangelogEntry[] {
  const seen = localStorage.getItem(SEEN_KEY);
  if (!seen) {
    localStorage.setItem(SEEN_KEY, current);
    return [];
  }
  if (compareVersions(current, seen) <= 0) return [];
  return CHANGELOG.filter((e) => compareVersions(e.version, seen) > 0 && compareVersions(e.version, current) <= 0);
}

export function markSeen(version: string) {
  localStorage.setItem(SEEN_KEY, version);
}

export function skipVersion(version: string) {
  localStorage.setItem(SKIP_KEY, version);
}

/** 查有没有新版本。manual=true 时不理会「跳过这个版本」。没有新版本返回 null。 */
export async function checkForUpdate(manual = false): Promise<AvailableUpdate | null> {
  if (!inTauri) return mockUpdate();
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) return null;
  if (!manual && localStorage.getItem(SKIP_KEY) === update.version) return null;
  return {
    version: update.version,
    notes: update.body ?? "",
    date: update.date,
    install: async (onProgress) => {
      let total: number | null = null;
      let done = 0;
      await update.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? null;
        else if (ev.event === "Progress") done += ev.data.chunkLength;
        onProgress(done, total);
      });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },
  };
}

/** 浏览器预览：地址带 ?update=1 时假装有新版本，方便看提示窗。 */
function mockUpdate(): AvailableUpdate | null {
  if (new URLSearchParams(location.search).get("update") !== "1") return null;
  return {
    version: "0.6.0",
    notes: L(
      "- 支持 Outlook 邮箱\n- 列表滚动更顺滑\n- 修复深色模式下验证码看不清的问题",
      "- Outlook support\n- Smoother list scrolling\n- Fixed codes hard to read in dark mode",
    ),
    date: new Date().toISOString(),
    install: async (onProgress) => {
      const total = 8_000_000;
      for (let done = 0; done <= total; done += 800_000) {
        onProgress(done, total);
        await new Promise((r) => setTimeout(r, 120));
      }
      location.reload();
    },
  };
}
