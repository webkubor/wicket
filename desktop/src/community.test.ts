// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { communityLinks, openCommunity } from "./community";
import { openExternal } from "./api";
import { setLang } from "./i18n";

vi.mock("./api", () => ({ openExternal: vi.fn() }));

describe("Wicket community links", () => {
  it.each(["zh", "en"] as const)("keeps project links public and help localized in %s", (lang) => {
    setLang(lang);
    const repo = "https://github.com/webkubor/wicket";
    const site = "https://wicket.webkubor.online/" + (lang === "en" ? "en/" : "");
    const links = communityLinks();
    expect(links.map(link => link.url)).toEqual([
      repo, repo + "/issues", repo + "/blob/main/CONTRIBUTING.md", site, site + "#faq",
    ]);
    for (const link of links) {
      openCommunity(link.id);
      expect(openExternal).toHaveBeenLastCalledWith(link.url);
    }
  });
});
