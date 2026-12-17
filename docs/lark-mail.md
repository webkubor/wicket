# 飞书 / Lark 企业邮箱

公司邮箱开在飞书（国内）或 Lark（海外）上时，Wicket 通过官方命令行 `lark-cli` 收发，不保存任何密码或 token。

## 飞书和 Lark 怎么区分

`lark-cli` 的每个 profile 绑定一个公司应用和一个人，profile 自带 `brand`：

| brand | 界面名称 | 授权页域名 |
|---|---|---|
| `feishu` | 飞书邮箱 | accounts.feishu.cn |
| `lark` | Lark Mail | accounts.larksuite.com |

账号的 `provider` 就是 brand，`display` 是界面名称，`lark_profile` 记着用哪个 profile。

## 接入

界面：侧栏「飞书 / Lark 邮箱」，或「添加邮箱」里选同名一项。按飞书 / Lark 分组列出本机有用户身份的 profile：

- 已授权邮件：点「接入」，查一次邮箱地址就加进来。
- 没授权 / 过期：点「授权邮箱」，在浏览器里同意后自动接入。只申请读信、标已读、发信这几项权限；lark-cli 是增量授权，不会冲掉这个 profile 已有的其他权限。

命令行：

```bash
wicket account lark-status --json                 # 有哪些 profile、哪个已授权邮件、哪个已接入
wicket account lark-login --profile <名字> --json # 发起邮箱授权，返回授权链接
wicket account lark-connect --profile <名字> --json
wicket account lark-logout --profile <名字> --json # 只在 Wicket 里隐藏，不动 lark-cli 登录态
```

本地只记 `~/.config/wicket/lark.json`（profile → 邮箱地址、brand），权限 600。

## 能做什么

列表、搜索（主题 / 发件人 / 全文）、读信、找验证码、未读数、标已读 / 未读、发信（真正发出，不留草稿）。

限制：未读数最多数到 100；列表不带收件人，所以「从邮件里找常联系的人」只统计来信。

## 出错时

- **账号没有邮箱地址**（个人版账号，或公司还没给你分配）：授权能过，但接入时查不到地址。这一行会留下开通引导：找管理员在管理后台 → 邮箱分配地址，开通后点「重新检测」。
- **邮件权限等管理员审核**：公司应用第一次申请读信权限时，lark-cli 会提示「待审核」。弹窗不再干等，这一行显示审核进度链接，审核通过后再点「授权邮箱」。


授权过期或缺邮件权限，账号上会显示「重新授权」，点一下重走浏览器授权。如果公司应用在开发者后台没开通邮件权限，授权页会直接报错，需要应用管理员先开通。
