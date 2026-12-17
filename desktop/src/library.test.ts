import { expect, it, vi } from "vitest";
import { entry, favorites, isSaved, toggleFavorite } from "./library";

it("keeps mail and files independent without storing message bodies", () => {
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { setItem });
  const mail = { uid: "1", account: "a", channel: "imap", folder: "INBOX", date: "",
    subject: "", sender: "", to: "", cc: "", codes: [], body: "private", html: "private" };
  const file = entry(mail, { id: "1", filename: "test" });
  try {
    toggleFavorite(file);
    toggleFavorite(entry(mail));
    expect(favorites.value).toHaveLength(2);
    toggleFavorite(entry(mail));
    expect(isSaved(file)).toBe(true);
    expect(isSaved({ ...file, account: "b" })).toBe(false);
    expect(isSaved({ ...file, id: "2" })).toBe(false);
    expect(JSON.stringify(setItem.mock.calls)).not.toContain("private");
  } finally {
    favorites.value = [];
    vi.unstubAllGlobals();
  }
});
