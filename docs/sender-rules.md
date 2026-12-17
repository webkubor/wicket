# 发件人名单（sender rules）

哪些发件地址算个人邮箱、哪些是平台自动发信、取图标时试哪些子站、来往几封算常联系，都写在名单里，不写在代码里。命令行（`scripts/wicket-contacts`）和桌面端（`desktop/src/senderRules.ts`）读同一份。

## 在哪

| 位置 | 作用 |
|---|---|
| `scripts/sender-rules.json` | 默认名单，随仓库和 App 一起发 |
| `~/.config/wicket/sender-rules.d/*.json` | 本机追加，不用改仓库；按文件名顺序合并 |

看当前生效的合并结果（Agent 先跑这个，不用读源码）：

```bash
wicket contacts sender-rules --json
# → {personal_domains, system_local_parts, bulk_subdomains, second_level_labels, logo_sites, logo_min_messages, sources, errors}
```

## 字段

| 字段 | 类型 | 含义 | 匹配规则 |
|---|---|---|---|
| `personal_domains` | 字符串数组 | 个人邮箱域名（gmail.com、163.com…）。这些发件人是人，不取平台图标 | 发件地址的主域名或完整主机名等于条目 |
| `system_local_parts` | 字符串数组 | 平台自动发信的 @ 前部分（no-reply、billing…）。第一封就取图标；不推荐进通讯录；读信页不显示「存入通讯录」 | 等于条目，或以条目开头、紧跟 `- _ . +` 或数字（`news-digest`、`alerts2`） |
| `bulk_subdomains` | 字符串数组 | 群发平台的发信子域第一段（em、mg、mail…）。同样算平台发信 | 主机名第一段等于条目，或条目后只跟数字（`em1.`）；主机名本身就是主域名（`mail.ru`）时不算 |
| `second_level_labels` | 字符串数组 | 取主域名时要多保留一段的二级后缀（com、co…） | `x.alipay.com.cn` → `alipay.com.cn` |
| `logo_sites` | 字符串数组 | 取图标依次试的子站，`""` 表示官网首页 | `https://<子站>.<主域名>/` |
| `logo_min_messages` | 整数 1–50 | 真人发信要来往几封才取图标 | — |

条目一律小写。

## 合并规则

- 数组字段：默认在前，本机追加在后，取并集、去重。本机文件只能追加，不能删默认条目；要删就改 `scripts/sender-rules.json` 提 PR。
- 数值字段：后读到的覆盖前面的。
- 坏条目、不认识的字段、读不了的文件都跳过，记进结果的 `errors`，其余照常生效。

## 例：公司自建邮箱当个人邮箱处理

写到 `~/.config/wicket/sender-rules.d/company.json`：

```json
{ "personal_domains": ["corp-mail.cn"], "system_local_parts": ["ops-bot"] }
```

## 改名单时

`tests/fixtures/sender-rules-cases.json` 是两边共用的匹配用例，Python 和前端测试都跑它。改匹配规则时先改这份用例。
