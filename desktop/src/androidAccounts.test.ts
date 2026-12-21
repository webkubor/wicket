import { expect, test } from "vitest";
import { androidAddresses } from "./androidAccounts";

test("export only valid enabled IMAP addresses without profile fields", () => {
  const account = { channel: "imap", email: "one@example.org", enabled: true, server: "private" };
  expect(androidAddresses([
    account, account, { ...account, channel: "agently", email: "two@example.org" },
    { ...account, enabled: false, email: "three@example.org" }, { ...account, email: "invalid" },
  ])).toEqual([account.email]);
});
