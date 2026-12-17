import { reactive } from "vue";
import { contacts } from "./api";
import { parseSender } from "./util";
import { brandDomain, isSystemSender, loadSenderRules, senderRules } from "./senderRules";

export { brandDomain, isSystemSender } from "./senderRules";

// 常来往的公司 / 服务（同一个主域名来过 3 封以上）的头像换成对方官网自己的图标，不然一排灰色首字母看着有点空。
// 系统发信地址（no-reply@、notifications@……，或从 em1. / mg. 这类群发子域发出）本身就说明是平台不是人，第一封就去取，不用等够 3 封。
// 个人邮箱（gmail、163、qq……）不算：那是人，不是平台，换成邮箱服务商的图标反而更怪。
// 几封算常来往、哪些算个人邮箱 / 系统发信，都在发件人名单里（senderRules.ts），这里不写死。
// 一个域名一旦够格就记在本机，下次打开不用重新数；图标本身由 `wicket contacts logos` 从对方官网取、缓存在本机。

const STORE = "wicket.senderLogos";

/** 域名 → 图标（data: URI）；null = 取过但对方没有；没有键 = 还没取 */
export const senderLogos = reactive<Record<string, string | null>>({});

const counted = new Set<string>();
const counts = new Map<string, number>();
const qualified = new Set<string>(load());
const pending = new Set<string>();
let timer = 0;

function load(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 500) : [];
  } catch {
    return [];
  }
}

function qualify(domain: string) {
  if (qualified.has(domain)) return;
  qualified.add(domain);
  try {
    localStorage.setItem(STORE, JSON.stringify([...qualified].slice(-500)));
  } catch { /* 存不下就只在这次打开里有效 */ }
  request(domain);
}

function request(domain: string) {
  if (domain in senderLogos || pending.has(domain)) return;
  pending.add(domain);
  if (!timer) timer = window.setTimeout(flush, 1200);
}

async function flush() {
  timer = 0;
  const batch = [...pending].slice(0, 12);
  if (!batch.length) return;
  try {
    const { logos } = await contacts.logos(batch);
    for (const d of batch) senderLogos[d] = logos[d] ?? null;
  } catch {
    for (const d of batch) senderLogos[d] = null; // 取图标失败不打扰，头像照旧用首字母
  } finally {
    for (const d of batch) pending.delete(d);
    if (pending.size) timer = window.setTimeout(flush, 300);
  }
}

/** 列表里看到的信都过一遍：按主域名数封数，同一封信（账号 + uid）只算一次，够数的去取图标 */
export function noteSenders(rows: { account?: string; uid?: string | null; sender: string; date?: string }[]) {
  for (const r of rows) {
    const key = `${r.account ?? ""}\u0000${r.uid ?? r.date ?? ""}\u0000${r.sender}`;
    if (counted.has(key)) continue;
    counted.add(key);
    const addr = parseSender(r.sender).addr;
    const d = brandDomain(addr);
    if (!d) continue;
    const n = (counts.get(d) ?? 0) + 1;
    counts.set(d, n);
    if (n >= senderRules.logo_min_messages || isSystemSender(addr)) qualify(d);
  }
}

/** 头像用：这个发件人有平台图标就给，没有返回 undefined（照旧首字母） */
export function logoFor(sender: string): string | undefined {
  const d = brandDomain(parseSender(sender).addr);
  return (d && qualified.has(d) && senderLogos[d]) || undefined;
}

/** 打开 App 时：以前够格的域名先从本机缓存里拿图标 */
export async function initSenderLogos() {
  await loadSenderRules();
  for (const d of qualified) request(d);
}

/** 测试用 */
export function _resetSenderLogos() {
  counted.clear();
  counts.clear();
  qualified.clear();
  pending.clear();
  for (const k of Object.keys(senderLogos)) delete senderLogos[k];
}
