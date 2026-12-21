import type { Account } from "./types";

type Source = Pick<Account, "channel" | "email" | "enabled">;

export function androidAddresses(accounts: readonly Source[]): string[] {
  const addresses = accounts
    .filter(a => a.enabled && a.channel === "imap")
    .map(a => a.email.trim())
    .filter(email => /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(email));
  return [...new Set(addresses)];
}
