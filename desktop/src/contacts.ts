// 通讯录在界面里的共享状态：通讯录页、写信、读信都读这一份，改完一处其他地方立刻跟上。
import { computed, ref } from "vue";
import { contacts as api } from "./api";
import type { Contact, ContactFields } from "./types";

export const contactList = ref<Contact[]>([]);
export const contactsLoaded = ref(false);
export const contactsError = ref("");

let inflight: Promise<void> | null = null;
export function loadContacts(force = false): Promise<void> {
  if (contactsLoaded.value && !force) return Promise.resolve();
  inflight ??= api.list()
    .then((r) => {
      contactList.value = r.contacts;
      contactsLoaded.value = true;
      contactsError.value = "";
    })
    .catch((e: unknown) => {
      contactsError.value = e instanceof Error ? e.message : String(e);
    })
    .finally(() => (inflight = null));
  return inflight;
}

/** 小写裸地址 → 联系人 */
export const contactByEmail = computed(() => {
  const map = new Map<string, Contact>();
  for (const c of contactList.value) for (const e of c.emails) map.set(e, c);
  return map;
});

/** 「张三 <A@b.com>」或裸地址 → a@b.com */
export function bareEmail(raw: string): string {
  const m = raw.trim().match(/<([^<>]+)>\s*$/);
  return (m ? m[1] : raw).trim().toLowerCase();
}
/** 「张三 <a@b.com>」里的名字；没有就是空 */
export function displayName(raw: string): string {
  const m = raw.trim().match(/^"?([^"<]*?)"?\s*<[^<>]+>\s*$/);
  return m ? m[1].trim() : "";
}
/** 收件人一栏拆成一个个地址 */
export function splitAddresses(field: string): string[] {
  return field.split(/[,;，；]+/).map((s) => s.trim()).filter(Boolean);
}

export const findContact = (raw: string) => contactByEmail.value.get(bareEmail(raw));

function upsert(c: Contact) {
  const i = contactList.value.findIndex((x) => x.id === c.id);
  const next = [...contactList.value];
  if (i >= 0) next[i] = c;
  else next.push(c);
  next.sort((a, b) => (a.name || a.emails[0] || "").localeCompare(b.name || b.emails[0] || "", "zh"));
  contactList.value = next;
}

export async function addContact(fields: ContactFields): Promise<Contact> {
  const r = await api.add(fields);
  upsert(r.contact);
  return r.contact;
}
export async function updateContact(id: string, fields: ContactFields): Promise<Contact> {
  const r = await api.update(id, fields);
  upsert(r.contact);
  return r.contact;
}
/** 批量存入（从邮件里找到的人），存完重新拉一遍名单 */
export async function importContacts(list: ContactFields[]): Promise<Contact[]> {
  const r = await api.import(list);
  await loadContacts(true);
  return r.added;
}
export async function removeContact(id: string): Promise<void> {
  await api.remove(id);
  contactList.value = contactList.value.filter((c) => c.id !== id);
}

/** 把一个地址存成联系人：名字取「张三 <…>」里的名字，没有就留空让人自己填 */
export function quickAdd(raw: string): Promise<Contact> {
  return addContact({ name: displayName(raw), emails: [bareEmail(raw)] });
}

/** 写信联想：按名字、邮箱、公司匹配，已经填过的地址不再出现 */
export function suggest(query: string, exclude: string[] = [], limit = 6): { contact: Contact; email: string }[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const skip = new Set(exclude.map(bareEmail));
  const out: { contact: Contact; email: string }[] = [];
  for (const c of contactList.value) {
    const byPerson = [c.name, c.company, c.wechat].some((h) => h.toLowerCase().includes(q));
    for (const e of c.emails) {
      if (skip.has(e)) continue;
      if (byPerson || e.includes(q)) out.push({ contact: c, email: e });
    }
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}
