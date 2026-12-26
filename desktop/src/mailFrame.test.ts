// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { adaptsToTheme, canTypeset, mailSrcdoc, READER_PAD } from "./mailFrame";

const read = (html: string) => mailSrcdoc(html, READER_PAD, "system", true);
const WICKET = '<!DOCTYPE html><html><head><meta name="generator" content="Wicket"><style>pre{background:#eee}</style></head><body style="margin:0;padding:0;"><div>正文</div></body></html>';
const LAYOUT = '<table role="presentation" width="600"><tr><td><p>通知</p></td></tr></table>';
const DESIGNED = '<html><head><style>@media (prefers-color-scheme: dark){p{color:#fff}}body{padding:0}</style></head><body style="background:#f7f4ee"><header>头</header><p>周刊</p></body></html>';

describe("邮件正文外壳", () => {
  it("简单邮件和 Wicket 发的信用自己的排版，留白压得过 body 上的 padding:0", () => {
    for (const html of [WICKET, "<p>你好</p>"]) {
      expect(canTypeset(html)).toBe(true);
      expect(read(html)).toContain(`padding:${READER_PAD} !important`);
      expect(read(html)).toContain("line-height:1.7 !important");
    }
    // 写信预览不套阅读区的排版
    expect(mailSrcdoc(WICKET, "14px 18px")).not.toContain("line-height:1.7");
  });

  it("用表格搭版面的邮件只换颜色，不动间距", () => {
    expect(adaptsToTheme(LAYOUT)).toBe(true);
    expect(canTypeset(LAYOUT)).toBe(false);
    expect(read(LAYOUT)).not.toContain("line-height:1.7");
  });

  it("设计过的邮件：我们的样式排在它前面只垫底，深色规则不启用", () => {
    const out = read(DESIGNED);
    expect(canTypeset(DESIGNED)).toBe(false);
    expect(out.indexOf("padding:20px 0")).toBeLessThan(out.indexOf("body{padding:0}"));
    expect(out).not.toContain("prefers-color-scheme");
    expect(out).toContain("::-webkit-scrollbar-track{background:#f7f4ee}");
    expect(out).not.toContain("background-color:transparent !important");
  });

  it("三类邮件都带着禁脚本的 CSP，且排在邮件自己的内容前面", () => {
    for (const html of [WICKET, LAYOUT, DESIGNED]) {
      const out = read(html);
      expect(out.match(/script-src 'none'; object-src 'none'; frame-src 'none'/g)).toHaveLength(1);
      expect(out.indexOf("Content-Security-Policy")).toBeLessThan(out.search(/<style/));
    }
  });
});
