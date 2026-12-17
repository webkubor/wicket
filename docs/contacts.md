# 通讯录（wicket contacts）

本机通讯录：一个人可以有多个邮箱，另外记手机号、微信号、公司、备注。只存在 `~/.config/wicket/contacts.json`（权限 600，`WICKET_CONTACTS_CONFIG` 可改路径），不上传、不同步，Agent 经 MCP 读不到。

桌面端用在三处：侧栏「通讯录」页增删改；写信时收件人一栏输名字联想出邮箱，下面标出每个收件人有没有存过，没存的一键存；读信时发件人旁边「存入通讯录」（noreply 之类的通知地址不显示）。

所有命令都输出 JSON，出错时退出码 2，stderr 是 `错误: …`。

## list

`wicket contacts list --json [--query Q] [--limit N]`
→ `{"contacts": [Contact, ...], "total": 3}`。按名字排序；`--query` 匹配名字、邮箱、手机号、微信号、公司、备注（不分大小写）。

Contact：

```json
{"id": "c_1a2b3c4d5e6f", "name": "张三", "emails": ["zs@example.com"], "phone": "138 0000 0000",
 "wechat": "zhang_san", "company": "某公司", "note": "", "created_at": "...", "updated_at": "..."}
```

邮箱统一成小写裸地址；一个地址只属于一个人。

## lookup

`wicket contacts lookup --json --email "a@x.com, 张三 <B@y.com>"`
→ `{"found": {"a@x.com": Contact, "b@y.com": null}}`：写信时查收件人存没存过。

## add / update / remove

- `wicket contacts add --json`，stdin 给 `{"name", "emails", "phone", "wechat", "company", "note"}` → `{"ok": true, "contact": Contact}`
- `wicket contacts update --json --id ID`，stdin 只给要改的字段 → `{"ok": true, "contact": Contact}`
- `wicket contacts remove --json --id ID` → `{"ok": true}`

校验：名字和邮箱至少一个；邮箱格式要对，最多 10 个，「张三 <a@b.com>」会取出地址；手机号只能是数字、空格、`+ - ( )`；微信号只能是字母、数字、下划线、减号、点；名字、公司最多 80 字，备注最多 1000 字；某个邮箱已经属于别人时报错并说出是谁。

## discover / import：从邮件里找常联系的人

- `wicket contacts discover --json [--limit 200] [--max 100]`：看每个邮箱收件箱和「已发送」最近 `--limit` 封信（10–500），
  汇总发件人和收件人，**只列出、不写入**。
  → `{"candidates": [{email, name, sent, received, last, recommended, saved}], "saved_already", "scanned": [{account, messages, sent_folder}], "errors": [{account, error}], "skipped": [{account, reason}]}`
  - `sent`：已发送里发给他的封数；`received`：他来信的封数。按 `sent`、再按 `received` 排序。
  - `recommended`：发过信给他，或来信 ≥3 封、带名字、又不是群发子域（`mg.`、`em1.`、`updates.` 等）——界面默认勾上。
  - 不推荐自己的地址（各账号地址、已发送里的发件地址）和 noreply / notifications 这类通知地址。
  - 只扫直连（imap）和 Agent Mail（agently）账号；Apple Mail 和网页版账号读起来太慢，列在 `skipped`。一个账号连不上只进 `errors`，不影响别的。
- `wicket contacts import --json`，stdin 给 `{"contacts": [{name, emails, ...}]}`：批量存入；已在通讯录里的地址、不合法的条目跳过并在 `skipped` 里说明。
  → `{"ok": true, "added": [Contact], "skipped": [{emails, reason}]}`

## 发件方图标（`wicket contacts logos`）

```
wicket contacts logos --json --domain github.com,vercel.com [--cached]
→ {"logos": {"github.com": "data:image/svg+xml;base64,…", "vercel.com": null}}
```

桌面端给常来往的平台用：同一主域名来过 3 封以上（个人邮箱域名除外）才会来取。图标只从 `https://<域名>/` 首页声明的图标或 `/favicon.ico` 取（首页拦脚本时依次试 `docs.` / `help.` / `support.` / `blog.` 子站），复用身份验证器取图标的逻辑，不经过任何第三方图标服务。取到的存 `~/.config/wicket/sender-logos/<域名>.<格式>`（目录 700、文件 600）；取不到的记在 `misses.json`，7 天内不再去试。`--cached` 只看本机，不联网。一次最多 12 个域名；`localhost`、`.local` / `.internal` 这类内网域名和 IP 直接拒绝。

哪些地址算平台发信、哪些算个人邮箱、取图标试哪些子站，见 [sender-rules.md](sender-rules.md)。
