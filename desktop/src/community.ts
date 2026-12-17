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
    { id: "repo", label: L("在 GitHub 查看源码", "View source on GitHub"), sub: L("免费开源 · MIT 许可", "Free and open source · MIT"), url: REPO_URL },
    { id: "issues", label: L("反馈问题", "Report an issue"), sub: L("公开反馈前请遮住邮箱和验证码", "Redact addresses and codes before posting publicly"), url: `${REPO_URL}/issues` },
    { id: "contribute", label: L("贡献指南", "Contributing"), sub: L("了解如何参与开发", "Learn how to contribute"), url: `${REPO_URL}/blob/main/CONTRIBUTING.md` },
    { id: "site", label: L("打开官网", "Open the website"), sub: "wicket.webkubor.online", url: base },
    { id: "faq", label: L("常见问题与帮助", "FAQ & Help"), sub: L("查看安装、邮箱接入与常见问答", "Install, accounts, and FAQ"), url: `${base}#faq` },
  ];
}

export function openCommunity(id: CommunityLink["id"]) {
  const link = communityLinks().find((l) => l.id === id);
  if (link) void openExternal(link.url);
}
