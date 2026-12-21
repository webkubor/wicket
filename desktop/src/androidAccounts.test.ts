import { expect, test } from "vitest";
import { androidAddresses, pairableAddresses } from "./androidAccounts";

test("export only valid enabled IMAP addresses without profile fields", () => {
  const account = { channel: "imap", email: "one@example.org", enabled: true, server: "private" };
  expect(androidAddresses([
    account, account, { ...account, channel: "agently", email: "two@example.org" },
    { ...account, enabled: false, email: "three@example.org" }, { ...account, email: "invalid" },
  ])).toEqual([account.email]);
});

test("pair only supported active IMAP domains, deduplicated", () => {
  const addresses = ["USER@gmail.com", "user@gmail.com", "a@qq.com", "b@163.com", "c@126.com", "d@qq.com.invalid"];
  expect(pairableAddresses(addresses.map(email => ({ email, channel: "imap", enabled: true }))))
    .toEqual(addresses.slice(1, 5));
});
