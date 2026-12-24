// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { canReplyAll, forwardDraft, replyDraft, replyTargets } from "./draft";
import { dropDraft, loadDraft, saveDraft } from "./savedDrafts";
import type { MessageDetail } from "./types";

const mail = (over: Partial<MessageDetail> = {}): MessageDetail => ({
  account: "me@example.com", channel: "imap", uid: "7", folder: "INBOX", subject: "议题", sender: "李雷 <lilei@example.com>",
  to: "me@example.com", cc: "", date: "2026-12-24T10:00:00+08:00", body: "正文", html: "", codes: [], ...over,
});

describe("reply recipients", () => {
  it("reply all keeps everyone else once and never writes to yourself", () => {
    const d = mail({ to: 'Me <ME@example.com>, "Li, Lei" <bob@example.com>', cc: "han@example.com, bob@example.com, alias@example.org" });
    const all = replyDraft(d, true, ["alias@example.org"]);
    expect(all.to).toBe("lilei@example.com, bob@example.com");
    expect(all.cc).toBe("han@example.com");
    const one = replyDraft(d, false);
    expect([one.to, one.cc]).toEqual(["lilei@example.com", ""]);
  });

  it("offers reply all only when somebody else is on the mail", () => {
    expect(canReplyAll(mail())).toBe(false);
    expect(canReplyAll(mail({ cc: "han@example.com" }))).toBe(true);
  });

  it("answers the Reply-To address when the sender asks for it", () => {
    expect(replyTargets(mail({ reply_to: "help@example.com" })).to).toEqual(["help@example.com"]);
  });

  it("replying to your own sent mail goes to its recipients", () => {
    expect(replyTargets(mail({ sender: "me@example.com", to: "bob@example.com" })).to).toEqual(["bob@example.com"]);
  });

  it("reply carries the thread, forward does not", () => {
    const d = mail({ message_id: "<m@x>", references: "<r@x>", attachments: [{ id: "1", filename: "a.pdf" }] });
    expect(replyDraft(d)).toMatchObject({ inReplyTo: "<m@x>", references: "<r@x>" });
    expect(forwardDraft(d).inReplyTo).toBeUndefined();
    expect(forwardDraft(d).lostFiles).toEqual(["a.pdf"]);
  });
});

describe("saved drafts", () => {
  beforeEach(() => localStorage.clear());
  const draft = { from: "me@example.com", to: "a@example.com", cc: "", subject: "s", body: "写到一半", files: [] };

  it("keeps each reply separately and forgets dropped ones", () => {
    saveDraft("new", draft);
    saveDraft("reply:x", { ...draft, body: "另一封" });
    expect(loadDraft("new")?.body).toBe("写到一半");
    dropDraft("new");
    expect(loadDraft("new")).toBeNull();
    expect(loadDraft("reply:x")?.body).toBe("另一封");
  });

  it("expires after 30 days", () => {
    saveDraft("new", draft);
    vi.useFakeTimers({ now: Date.now() + 31 * 24 * 3600 * 1000 });
    expect(loadDraft("new")).toBeNull();
    vi.useRealTimers();
  });

  it("says so when the draft can't be stored", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("quota"); } });
    expect(saveDraft("new", draft)).toBe(false);
    vi.unstubAllGlobals();
  });
});
