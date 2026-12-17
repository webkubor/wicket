// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const logos = vi.fn(async (domains: string[]) => ({
  logos: Object.fromEntries(domains.map((d) => [d, d === "github.com" ? "data:image/png;base64,AAA" : null])),
}));
vi.mock("./api", () => ({ contacts: { logos: (d: string[]) => logos(d) } }));

import { _resetSenderLogos, brandDomain, isSystemSender, logoFor, noteSenders, senderLogos } from "./senderLogos";

const mail = (uid: string, sender: string) => ({ account: "me@x.com", uid, sender });

describe("brandDomain", () => {
  it("takes the registrable domain and skips personal mailboxes", () => {
    expect(brandDomain("noreply@mail.github.com")).toBe("github.com");
    expect(brandDomain("service@mail.alipay.com.cn")).toBe("alipay.com.cn");
    expect(brandDomain("a@news.bbc.co.uk")).toBe("bbc.co.uk");
    expect(brandDomain("friend@gmail.com")).toBeNull();
    expect(brandDomain("someone@vip.qq.com")).toBeNull();
    expect(brandDomain("not-an-address")).toBeNull();
    expect(isSystemSender("no-reply@console.opencode.ai")).toBe(true);
    expect(isSystemSender("notifications@github.com")).toBe(true);
    expect(isSystemSender("alice@opencode.ai")).toBe(false);
    expect(isSystemSender("em@em1.cloudflare.com")).toBe(true);
    expect(isSystemSender("gitlab@mg.gitlab.com")).toBe(true);
    expect(isSystemSender("alice@mail.ru")).toBe(false); // 主域名本身就是 mail.ru，不是子域
    expect(isSystemSender("bob@dev.example.com")).toBe(false);
  });
});

describe("sender logos", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    _resetSenderLogos();
    logos.mockClear();
  });

  it("fetches a logo after the third message from the same company", async () => {
    noteSenders([mail("1", "Octo <octo@github.com>"), mail("2", "Octo <octo@github.com>")]);
    await vi.runAllTimersAsync();
    expect(logos).not.toHaveBeenCalled();
    noteSenders([mail("3", "Mona <mona@mail.github.com>")]);
    await vi.runAllTimersAsync();
    expect(logos).toHaveBeenCalledWith(["github.com"]);
    expect(logoFor("GitHub <noreply@github.com>")).toBe("data:image/png;base64,AAA");
  });

  it("asks right away for a platform's automated sender address", async () => {
    noteSenders([mail("oc1", "OpenCode Console <no-reply@console.opencode.ai>")]);
    await vi.runAllTimersAsync();
    expect(logos).toHaveBeenCalledWith(["opencode.ai"]);
  });

  it("asks right away for bulk-mail subdomains like em1.cloudflare.com", async () => {
    noteSenders([mail("cf1", "Cloudflare <em@em1.cloudflare.com>")]);
    await vi.runAllTimersAsync();
    expect(logos).toHaveBeenCalledWith(["cloudflare.com"]);
  });

  it("still waits for three messages from a person at a company", async () => {
    noteSenders([mail("p1", "Alice <alice@opencode.ai>"), mail("p2", "Alice <alice@opencode.ai>")]);
    await vi.runAllTimersAsync();
    expect(logos).not.toHaveBeenCalled();
  });

  it("counts the same message once, however many lists it shows up in", async () => {
    const row = mail("9", "Octo <octo@github.com>");
    noteSenders([row]);
    noteSenders([row]);
    noteSenders([row]);
    await vi.runAllTimersAsync();
    expect(logos).not.toHaveBeenCalled();
  });

  it("never asks for personal mailboxes and falls back when the site has no icon", async () => {
    noteSenders([1, 2, 3, 4].map((i) => mail(`g${i}`, `Friend <f${i}@gmail.com>`)));
    noteSenders([1, 2, 3].map((i) => mail(`v${i}`, "Vercel <rauch@vercel.com>")));
    await vi.runAllTimersAsync();
    expect(logos).toHaveBeenCalledWith(["vercel.com"]);
    expect(senderLogos["vercel.com"]).toBeNull();
    expect(logoFor("Vercel <ship@vercel.com>")).toBeUndefined();
  });
});
