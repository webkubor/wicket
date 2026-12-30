// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { lang } from "./i18n";
import { canOpenReply, counterReplySummary, filterSent, recipientsText, replyKey, replyState, replyToSummary } from "./replies";
import type { MyReply } from "./types";

const base: MyReply = {
  account: "me@corp.example", channel: "lark", uid: "s1", folder: "sent", index: 0, date: "2026-12-21T10:00:00+08:00",
  subject: "Re: 合作方案", to: "Alice <alice@partner.example>", sender: "me@corp.example", read: true,
  replied: false, reply: null, agent: null, is_reply: true, source: "mailbox",
};

describe("sent mail", () => {
  it("lists new mail under All only, and doesn't nag about replies to it", () => {
    const fresh = { ...base, uid: "s2", subject: "周报", is_reply: false };
    expect(filterSent([base, fresh], "all")).toHaveLength(2);
    expect(filterSent([base, fresh], "replies")).toEqual([base]);
    expect(replyState(fresh)).toBe("sent");
    expect(replyState({ ...fresh, replied: true })).toBe("replied");
  });

  it("states: pending / failed drafts first, then replied or waiting", () => {
    expect(replyState(base)).toBe("waiting");
    expect(replyState({ ...base, replied: true })).toBe("replied");
    expect(replyState({ ...base, uid: null, replied: null, agent: { name: "codex", draft_id: "d_1", status: "pending" } })).toBe("pending");
    expect(replyState({ ...base, agent: { name: "codex", draft_id: "d_2", status: "failed" } })).toBe("failed");
    expect(replyState({ ...base, replied: true, agent: { name: "codex", draft_id: "d_3", status: "sent" } })).toBe("replied");
  });

  it("keys and summaries keep the sent folder so the reader opens the right mail", () => {
    expect(replyKey(base)).toBe("me@corp.example:sent:s1");
    expect(replyToSummary(base)).toMatchObject({ uid: "s1", folder: "sent", channel: "lark", read: true });
    const gateOnly = { ...base, uid: null, agent: { name: "codex", draft_id: "d_9", status: "pending" as const } };
    expect(replyKey(gateOnly)).toBe("gate:d_9");
    expect(canOpenReply(gateOnly)).toBe(false);
  });

  it("opens the counterpart's reply from the inbox", () => {
    expect(counterReplySummary(base)).toBeNull();
    const r = { ...base, replied: true, reply: { date: "2026-12-21T12:00:00+08:00", sender: "Alice <alice@partner.example>", subject: "回复：合作方案", uid: "i1", folder: null } };
    expect(counterReplySummary(r)).toMatchObject({ uid: "i1", folder: "INBOX", account: "me@corp.example" });
  });

  it("shows the first recipient by name, in both languages", () => {
    lang.value = "zh";
    expect(recipientsText("Alice <alice@partner.example>")).toBe("Alice");
    expect(recipientsText("alice@partner.example, bob@partner.example")).toBe("alice@partner.example 等 2 人");
    expect(recipientsText("")).toBe("（无收件人）");
    lang.value = "en";
    expect(recipientsText("alice@partner.example, bob@partner.example")).toBe("alice@partner.example +1");
    expect(recipientsText("")).toBe("(no recipients)");
  });
});
