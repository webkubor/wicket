import type { Account } from "./types";

type Source = Pick<Account, "channel" | "email" | "enabled">;

export function androidAddresses(accounts: readonly Source[]): string[] {
  const addresses = accounts
    .filter(a => a.enabled && a.channel === "imap")
    .map(a => a.email.trim())
    .filter(email => /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(email));
  return [...new Set(addresses)];
}

export function pairableAddresses(accounts: readonly Source[]): string[] {
  return [...new Set(androidAddresses(accounts)
    .filter(email => /@(gmail\.com|qq\.com|163\.com|126\.com)$/i.test(email))
    .map(email => email.toLowerCase()))];
}
