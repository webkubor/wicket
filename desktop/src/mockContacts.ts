// 浏览器预览用的通讯录 mock，行为对齐 scripts/wicket-contacts。?contacts=0 从空通讯录开始。
import senderRulesDefaults from "../../scripts/sender-rules.json";
import type { Contact, ContactFields } from "./types";

class ContactsFail extends Error {}

const EMAIL = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/;
const now = () => new Date().toISOString().replace(/\.\d+Z$/, "+00:00");

function seed(): Contact[] {
  if (new URLSearchParams(location.search).get("contacts") === "0") return [];
  const at = now();
  return [
    { id: "c_lilei", name: "李雷", emails: ["lilei@example.com"], phone: "138 0000 0001", wechat: "lilei_dev", company: "某科技", note: "周五技术分享的组织者", created_at: at, updated_at: at },
    { id: "c_wang", name: "王老师", emails: ["wang@school.edu.cn"], phone: "", wechat: "", company: "某中学", note: "", created_at: at, updated_at: at },
  ];
}

let list: Contact[] | null = null;
const all = () => (list ??= seed());

export const normalizeEmail = (raw: string) => {
  const m = raw.trim().match(/<([^<>]+)>\s*$/);
  return (m ? m[1] : raw).trim().toLowerCase();
};

function clean(patch: ContactFields, base?: Contact): Omit<Contact, "id" | "created_at" | "updated_at"> {
  const out = { name: "", emails: [] as string[], phone: "", wechat: "", company: "", note: "", ...(base ?? {}) };
  for (const k of ["name", "phone", "wechat", "company", "note"] as const) {
    if (patch[k] !== undefined) out[k] = String(patch[k] ?? "").trim();
  }
  if (out.phone && !/^[0-9+\-() ]{3,30}$/.test(out.phone)) throw new ContactsFail(`手机号格式不对：${out.phone}`);
  if (out.wechat && !/^[\w\-.@]{1,40}$/.test(out.wechat)) throw new ContactsFail(`微信号只能是字母、数字、下划线和减号：${out.wechat}`);
  if (patch.emails !== undefined) {
    const emails: string[] = [];
    for (const raw of patch.emails) {
      const e = normalizeEmail(raw);
      if (!e) continue;
      if (!EMAIL.test(e)) throw new ContactsFail(`邮箱格式不对：${raw}`);
      if (!emails.includes(e)) emails.push(e);
    }
    out.emails = emails;
  }
  if (!out.name && !out.emails.length) throw new ContactsFail("名字和邮箱至少填一个");
  return out;
}

function checkUnique(c: { id?: string; emails: string[] }) {
  for (const e of c.emails) {
    const other = all().find((x) => x.id !== c.id && x.emails.includes(e));
    if (other) throw new ContactsFail(`${e} 已经在联系人「${other.name || other.emails[0]}」里了`);
  }
}

const opt = (args: string[], name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

export function handleContacts(args: string[], stdin?: string): unknown {
  const body = (): ContactFields => {
    try {
      return JSON.parse(stdin || "{}");
    } catch {
      throw new ContactsFail("标准输入不是合法的 JSON");
    }
  };
  switch (args[1]) {
    case "list": {
      const q = (opt(args, "--query") ?? "").toLowerCase();
      const hit = all().filter((c) => !q || [c.name, c.phone, c.wechat, c.company, c.note, ...c.emails].some((h) => h.toLowerCase().includes(q)));
      hit.sort((a, b) => (a.name || a.emails[0]).localeCompare(b.name || b.emails[0], "zh"));
      return { contacts: hit, total: hit.length };
    }
    case "lookup": {
      const found: Record<string, Contact | null> = {};
      for (const raw of (opt(args, "--email") ?? "").split(/[,;]+/)) {
        const e = normalizeEmail(raw);
        if (e) found[e] = all().find((c) => c.emails.includes(e)) ?? null;
      }
      return { found };
    }
    case "add": {
      const c = clean(body());
      checkUnique(c);
      const at = now();
      const contact: Contact = { id: `c_${Math.random().toString(16).slice(2, 14)}`, ...c, created_at: at, updated_at: at };
      all().push(contact);
      return { ok: true, contact };
    }
    case "update": {
      const cur = all().find((c) => c.id === opt(args, "--id"));
      if (!cur) throw new ContactsFail(`没有这个联系人：${opt(args, "--id")}`);
      const next = { ...cur, ...clean(body(), cur) };
      checkUnique(next);
      Object.assign(cur, next, { updated_at: now() });
      return { ok: true, contact: cur };
    }
    case "sender-rules":
      return { ...senderRulesDefaults, sources: ["scripts/sender-rules.json"], errors: [] };
    case "logos": {
      // 演示用：常见服务给一个品牌色圆底 + 首字母的小 SVG，其余当作对方官网没有图标
      const BRAND: Record<string, string> = {
        "github.com": "#24292f", "cloudflare.com": "#f38020", "vercel.com": "#111111", "huggingface.co": "#ffcc4d",
        "alipay.com": "#1677ff", "12306.cn": "#2f6fd6", "feishu.cn": "#3370ff", "google.com": "#4285f4",
      };
      const logos: Record<string, string | null> = {};
      for (const d of (opt(args, "--domain") ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
        const c = BRAND[d];
        logos[d] = c
          ? `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${c}"/><text x="16" y="22" font-family="-apple-system,sans-serif" font-size="17" font-weight="700" fill="#fff" text-anchor="middle">${d[0].toUpperCase()}</text></svg>`)}`
          : null;
      }
      return { logos };
    }
    case "discover": {
      const pool = [
        { email: "chen.yu@studio.cn", name: "陈雨", sent: 6, received: 9, last: "2026-12-07" },
        { email: "li.ming@corp.com", name: "李明", sent: 3, received: 2, last: "2026-12-05" },
        { email: "hr@company.cn", name: "HR 小王", sent: 1, received: 4, last: "2026-11-30" },
        { email: "zhou@friend.cn", name: "周周", sent: 0, received: 5, last: "2026-11-28" },
        { email: "gitlab@mg.gitlab.com", name: "GitLab", sent: 0, received: 120, last: "2026-12-08" },
      ];
      const fresh = pool.filter((p) => !all().some((c) => c.emails.includes(p.email)));
      return {
        candidates: fresh.map((p) => ({ ...p, saved: false, recommended: p.sent > 0 || (p.received >= 3 && !p.email.includes("@mg.")) })),
        saved_already: pool.length - fresh.length,
        scanned: [{ account: "me@gmail.com", messages: 400, sent_folder: "[Gmail]/已发邮件" }, { account: "me@163.com", messages: 380, sent_folder: "已发送" }],
        errors: [],
        skipped: [{ account: "work@corp.com", reason: "这类账号扫起来太慢，先跳过" }],
      };
    }
    case "import": {
      const items = (JSON.parse(stdin || "{}") as { contacts?: ContactFields[] }).contacts ?? [];
      const added: Contact[] = [];
      for (const raw of items) {
        const c = clean(raw);
        if (c.emails.some((e) => all().some((x) => x.emails.includes(e)))) continue;
        const at = now();
        const contact: Contact = { id: `c_${Math.random().toString(16).slice(2, 14)}`, ...c, created_at: at, updated_at: at };
        all().push(contact);
        added.push(contact);
      }
      return { ok: true, added, skipped: [] };
    }
    case "remove": {
      const id = opt(args, "--id");
      if (!all().some((c) => c.id === id)) throw new ContactsFail(`没有这个联系人：${id}`);
      list = all().filter((c) => c.id !== id);
      return { ok: true };
    }
  }
  throw new ContactsFail(`不认识的子命令：${args[1]}`);
}

export { ContactsFail };
