# Wicket 版本邮件

个人域的独立 Worker 每 5 分钟检查一次桌面版正式更新清单，核对安装包可用性，按清单里的发布时间筛选此前已确认订阅的邮箱。仅处理检测到的正式版本，不回补订阅前的历史版本。两次检查之间如连续发布多个版本，只能看到最新版本。官网中英文入口分别指向 https://wicket-updates.webkubor.online/ 和 https://wicket-updates.webkubor.online/?en 。

确认链接 24 小时有效，打开页面后需再次点击确认。退订删除邮箱和对应投递记录。确认请求按来源、收件人和全局计数限制。每版每个订阅只建一条投递，以固定请求标识重试。供应商接收后记录回执，不代表邮件已进入收件箱。最多尝试 6 次，超过 23 小时停止向供应商重试。

在 updates 目录执行，显式指定配置以免误用上级项目。

```sh
node --test worker.test.mjs
wrangler d1 execute wicket-updates --remote --config ./wrangler.toml --file schema.sql
# 首次部署时绑定 SEND_KEY，仅使用个人域限域发信凭据
wrangler deploy --config ./wrangler.toml
wrangler d1 execute wicket-updates --remote --config ./wrangler.toml --command "SELECT r.version,r.audience,count(d.receipt) accepted,count(d.error) errors FROM releases r LEFT JOIN deliveries d ON d.version=r.version GROUP BY r.version ORDER BY r.published DESC LIMIT 10"
```

首发前检查中英文官网版本与下载链接。测试使用内存数据库和模拟投递，不会发送真实邮件。密钥通过 Wrangler secret 注入，禁止写入配置或仓库。
