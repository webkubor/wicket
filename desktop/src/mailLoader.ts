import type { AccountError, MessageDetail, MessageSummary } from "./types";

type Row = MessageSummary | AccountError;
type Sources = {
  read: (mail: MessageSummary) => Promise<MessageDetail>;
  list: (account?: string, limit?: number, alias?: string) => Promise<Row[]>;
};

function shared<T>(pending: Map<string, Promise<T>>, key: string, request: () => Promise<T>, save?: (data: T) => void) {
  const active = pending.get(key);
  if (active) return active;
  const result = request().then((data) => {
    if (pending.get(key) === result) save?.(data);
    return data;
  }).finally(() => {
    if (pending.get(key) === result) pending.delete(key);
  });
  pending.set(key, result);
  return result;
}

export function createMailLoader(source: Sources) {
  const reading = new Map<string, Promise<MessageDetail>>();
  const listing = new Map<string, Promise<Row[]>>();
  const cache = new Map<string, { mail: MessageDetail; until: number }>();
  return {
    list(account?: string, limit = 20, alias?: string) {
      return shared(listing, JSON.stringify([account, limit, alias]), () => source.list(account, limit, alias));
    },
    read(m: MessageSummary): MessageDetail | Promise<MessageDetail> {
      // 没有稳定 UID 的旧通道用行号读信，收件后同一行可能已是另一封。
      if (!m.uid) return source.read(m);
      const key = JSON.stringify([m.account, m.channel, m.folder, m.uid]);
      const hit = cache.get(key);
      cache.delete(key);
      if (hit && hit.until > Date.now()) {
        cache.set(key, hit);
        return hit.mail;
      }
      return shared(reading, key, () => source.read(m), (mail) => {
        if (mail.body.length + mail.html.length > 512 * 1024) return;
        cache.set(key, { mail, until: Date.now() + 180_000 });
        if (cache.size > 24) cache.delete(cache.keys().next().value!);
      });
    },
    clear() {
      reading.clear();
      listing.clear();
      cache.clear();
    },
  };
}
