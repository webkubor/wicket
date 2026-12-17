import { reactive } from "vue";
import defaults from "../../scripts/sender-rules.json";
import { contacts } from "./api";

// 发件人名单：哪些是个人邮箱、哪些前缀 / 子域是平台自动发信、取图标试哪些子站、几封算常来往。
// 名单不写在代码里：默认条目是 scripts/sender-rules.json（和命令行同一份，打包时一起放进 App），
// 打开 App 后再从 `wicket contacts sender-rules --json` 拿「默认 + 本机 ~/.config/wicket/sender-rules.d/*.json」的合并结果。
// 字段和匹配规则见 docs/sender-rules.md；这里只放匹配函数，和 scripts/wicket-contacts 的同名函数规则一致。

export interface SenderRules {
  personal_domains: string[];
  system_local_parts: string[];
  bulk_subdomains: string[];
  second_level_labels: string[];
  logo_sites: string[];
  logo_min_messages: number;
}

const LISTS = ["personal_domains", "system_local_parts", "bulk_subdomains", "second_level_labels", "logo_sites"] as const;

function pick(raw: Partial<SenderRules> & Record<string, unknown>, fallback?: SenderRules): SenderRules {
  const out = { logo_min_messages: fallback?.logo_min_messages ?? 3 } as SenderRules;
  for (const k of LISTS) {
    const v = raw[k];
    out[k] = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.toLowerCase()) : [...(fallback?.[k] ?? [])];
  }
  const n = raw.logo_min_messages;
  if (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 50) out.logo_min_messages = n;
  return out;
}

/** 当前生效的名单：先用打包进来的默认值，loadSenderRules() 之后换成含本机追加的合并结果 */
export const senderRules = reactive<SenderRules>(pick(defaults as Record<string, unknown>));
let sets = buildSets();

function buildSets() {
  return {
    personal: new Set(senderRules.personal_domains),
    local: [...senderRules.system_local_parts],
    bulk: [...senderRules.bulk_subdomains],
    sld: new Set(senderRules.second_level_labels),
  };
}

export function applySenderRules(raw: Record<string, unknown>) {
  Object.assign(senderRules, pick(raw, senderRules));
  sets = buildSets();
}

/** 打开 App 时取一次合并结果；取不到就继续用默认名单，不打扰 */
export async function loadSenderRules(): Promise<void> {
  try {
    applySenderRules(await contacts.senderRules());
  } catch { /* 用默认名单 */ }
}

/** noreply@mail.github.com → github.com；service@alipay.com.cn → alipay.com.cn；个人邮箱或认不出返回 null */
export function brandDomain(address: string): string | null {
  const at = address.lastIndexOf("@");
  if (at < 0) return null;
  const host = address.slice(at + 1).trim().toLowerCase().replace(/\.$/, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null;
  const parts = host.split(".");
  const keep = parts.length >= 3 && parts[parts.length - 1].length === 2 && sets.sld.has(parts[parts.length - 2]) ? 3 : 2;
  const d = parts.slice(-keep).join(".");
  return sets.personal.has(d) || sets.personal.has(host) ? null : d;
}

/** 平台自动发信前缀：等于名单里的词，或以它开头再接 - _ . + 或数字（no-reply、billing、news.letter） */
export function isSystemLocal(local: string): boolean {
  const l = local.toLowerCase();
  return sets.local.some((w) => l === w || (l.startsWith(w) && /[-_.+0-9]/.test(l[w.length])));
}

/** 群发子域：第一段等于名单里的词，或词后只跟数字（em1.cloudflare.com、mg.gitlab.com）；主域名本身（mail.ru）不算 */
export function isBulkHost(host: string): boolean {
  const h = host.toLowerCase();
  const dot = h.indexOf(".");
  if (dot < 0 || !h.slice(dot + 1).includes(".")) return false;
  const first = h.slice(0, dot);
  return sets.bulk.some((w) => first === w || (first.startsWith(w) && /^\d+$/.test(first.slice(w.length))));
}

/** 平台自动发的信，不是人：发信前缀像系统地址，或从群发子域发出 */
export function isSystemSender(address: string): boolean {
  const at = address.lastIndexOf("@");
  if (at < 0) return false;
  return isSystemLocal(address.slice(0, at)) || isBulkHost(address.slice(at + 1));
}
