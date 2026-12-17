# 测试邮箱（testmail）

给自己的网站测注册、验证码登录时用的临时收件箱。生成一个地址填进要测的网站，验证码在 Wicket 里一键复制。

这些收件箱是**公开的**：知道地址的人都能读。只拿来测试和一次性注册，别收重要账号的找回或重置密码邮件。Wicket 只读，不发信。

## 服务商

| 服务商 | 能不能在 Wicket 里收信 | 信保留 | 说明 |
|---|---|---|---|
| Catchmail（@catchmail.io 等） | 能，走官方接口 | 7 天 | 匿名接口每个 IP 每秒限 1 次，命令行自动排队 |
| YOPmail（@yopmail.com） | 不能，只提供入口 | 8 天 | 没有接口，网页有人机验证；Wicket 不抓网页，给浏览器链接 |

名单在 `scripts/test-inboxes.json`。本机追加放 `~/.config/wicket/test-inboxes.d/*.json`（同 id 覆盖默认），写错的条目跳过并在 `providers` 的 `errors` 里报出来。字段：

| 字段 | 必填 | 含义 |
|---|---|---|
| `id` | 是 | 小写字母、数字、横线 |
| `domains` | 是 | 能用的域名，第一个是默认 |
| `api` | 是 | `"catchmail-v1"` 或 `null`（只给入口） |
| `api_base` | 有接口时 | https 地址 |
| `web` | 是 | 浏览器入口，可用 `{name}` / `{address}` 占位 |
| `name` / `retention_days` / `public` / `summary` | 否 | 展示用 |

## 命令

```bash
wicket testmail providers --json                     # 可用服务商（合并后）
wicket testmail new --json [--provider catchmail] [--name xxx] [--domain d]   # 生成地址，不联网
wicket testmail addresses --json                     # 最近生成过的地址（本机 ~/.config/wicket/testmail.json，600）
wicket testmail inbox --json --address a@catchmail.io   # 收件列表，最新一封带验证码
wicket testmail read --json --address a@catchmail.io --id <id>   # 正文和验证码
wicket testmail forget --json --address a@catchmail.io  # 从最近列表去掉（服务商那边的信不删）
```

`inbox` 每封信带 `codes` 和 `checked`：读过正文的（`checked: true`）给记下的验证码，没读过的先看主题；默认只补读最新一封，加 `--all` 把没读过的全部补读（每秒一封）。读过的码记在本机 `~/.config/wicket/testmail-codes.json`（600），下次打开直接有。提取规则和普通邮箱的验证码一样。

## App 里

侧栏「测试邮箱」，或命令面板搜「测试邮箱」，或在「添加邮箱」里点「只是测自己网站的注册 / 验证码登录？」。测试邮箱不是账号，不进左侧邮箱列表。对话框打开时每 5 秒查一次选中的收件箱，没读过的信逐封补读，每封的验证码都列出来。
