import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({ contacts: {} }));

import defaults from "../../scripts/sender-rules.json";
import cases from "../../tests/fixtures/sender-rules-cases.json";
import { applySenderRules, brandDomain, isBulkHost, isSystemLocal, senderRules } from "./senderRules";

afterEach(() => applySenderRules(defaults as Record<string, unknown>));

describe("sender rules (shared cases with the CLI)", () => {
  it("system local parts", () => {
    for (const [local, want] of Object.entries(cases.system_local)) expect([local, isSystemLocal(local)]).toEqual([local, want]);
  });
  it("bulk subdomains", () => {
    for (const [host, want] of Object.entries(cases.bulk_host)) expect([host, isBulkHost(host)]).toEqual([host, want]);
  });
  it("brand domains", () => {
    for (const [addr, want] of Object.entries(cases.brand_domain)) expect([addr, brandDomain(addr)]).toEqual([addr, want]);
  });
});

describe("merged rules from the CLI", () => {
  it("local additions take effect without code changes", () => {
    expect(brandDomain("a@corp-mail.cn")).toBe("corp-mail.cn");
    applySenderRules({ ...defaults, personal_domains: [...defaults.personal_domains, "corp-mail.cn"], logo_min_messages: 5 });
    expect(brandDomain("a@corp-mail.cn")).toBeNull();
    expect(senderRules.logo_min_messages).toBe(5);
  });
  it("keeps the previous value for a broken field", () => {
    applySenderRules({ personal_domains: "oops", logo_min_messages: 999 });
    expect(senderRules.personal_domains).toContain("gmail.com");
    expect(senderRules.logo_min_messages).toBe(3);
  });
});
