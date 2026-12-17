# 问题反馈（wicket feedback）

桌面端每一处报错旁边都有个「反馈」小按钮。点一下，Wicket 把现场打包存进本机的反馈收件箱：
用户不用描述问题，修的人（或 Agent）照着就能复现。

## 一份反馈里有什么

| 字段 | 内容 |
|---|---|
| `error` | 报错原文（去掉「重试」「关闭」这些按钮字） |
| `scene` | 在哪：`{page, dialog, section, path}`，例如 `Agent 授权 › Codex` |
| `context` | 报错所在那块卡片 / 列表项 / 对话框上的文字 |
| `failed_command` | 最近一条和这条报错对得上的失败命令 |
| `commands` | 最近 15 条执行过的命令：参数、成败、耗时、报错。`--body` `--subject` `--password` `--secret` `--token` `--url` `--code` 后面的值换成「[已隐去]」 |
| `env` | App 版本、macOS 版本与 build、芯片、用的是本机装的还是 App 自带的命令行、界面语言、主题、窗口大小、是否联网 |
| 截图 | Wicket 界面本身（`screenshot.png`），由 WebView 自己拍，不需要「屏幕录制」权限；万一拍不到照样提交，只是不带图 |

成功时有一声提示音、触控板轻震、按钮上一小簇星光，toast「问题反馈成功」，按钮变成「已反馈」；
同一条报错不会重复交，报错换了按钮再变回可点。提交失败会说原因，按钮回到可点。

## 存在哪

只存在本机 `~/.config/wicket/feedback/<id>/`：`report.json` + `screenshot.png`，目录 700、文件 600，不上传。
最多留 500 条，超了先删最旧的已解决的。测试可用 `WICKET_FEEDBACK_DIR` 换目录。

## 命令

- `wicket feedback add --json [--screenshot PATH]`，stdin 给报告 JSON（至少有 `error` 或 `note`，上限 512KB）
  → `{"ok": true, "id": "fb_20261209-001500-a1b2", "dir": "...", "screenshot": true}`
  `--screenshot` 只收桌面端刚截的那张临时图（系统临时目录里的 `wicket-feedback-*.png`），会搬进反馈目录；其他路径不收，记在 `screenshot_error`。
- `wicket feedback list --json [--all] [--limit 50]`：默认只列没解决的
  → `{"items": [{id, created_at, status, scene, error, screenshot}], "total"}`
- `wicket feedback show --json --id ID`：完整报告，带 `screenshot_path`
- `wicket feedback resolve --json --id ID [--note "怎么修的"]`

## 修问题的人怎么用

```bash
wicket feedback list --json
wicket feedback show --id fb_xxx --json
# 看 screenshot_path 那张图，照 scene / failed_command / commands 复现
wicket feedback resolve --id fb_xxx --note "修复说明"
```
