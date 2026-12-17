// 开源项目、官网与帮助入口。侧栏底部和 ⌘K 都用这一份。
import { openExternal } from "./api";
import { isEn, L } from "./i18n";

export const SITE_URL = "https://wicket.webkubor.online";

const REPO_URL = "https://github.com/webkubor/wicket";

export interface CommunityLink {
  id: "repo" | "issues" | "contribute" | "site" | "faq";
  label: string;
  sub: string;
  url: string;
}

export function communityLinks(): CommunityLink[] {
  const base = `${SITE_URL}/${isEn.value ? "en/" : ""}`;
  return [
    { id: "repo", label: L("MIT 开源源码 · 去 GitHub 点 Star", "Open-source code (MIT) · Star on GitHub"), sub: L("代码公开可查，创立之初即为保护隐私而设计", "Auditable source code, built for privacy from day one"), url: REPO_URL },
    { id: "issues", label: L("去 GitHub 提功能 / 报 Bug", "Feature requests & bugs on GitHub"), sub: L("直接在 GitHub Issues 提交，公开前请遮住邮箱和验证码", "Open directly on GitHub Issues · redact addresses and codes first"), url: `${REPO_URL}/issues` },
    { id: "contribute", label: L("贡献指南", "Contributing"), sub: L("了解如何参与开发", "Learn how to contribute"), url: `${REPO_URL}/blob/main/CONTRIBUTING.md` },
    { id: "site", label: L("打开官网", "Open the website"), sub: "wicket.webkubor.online", url: base },
    { id: "faq", label: L("常见问题与帮助", "FAQ & Help"), sub: L("查看安装、邮箱接入与常见问答", "Install, accounts, and FAQ"), url: `${base}#faq` },
  ];
}

export function openCommunity(id: CommunityLink["id"]) {
  const link = communityLinks().find((l) => l.id === id);
  if (link) void openExternal(link.url);
}
