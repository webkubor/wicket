# Security

If a problem could expose mail, login codes, credentials or Agent permissions, report it through [GitHub private vulnerability reporting](https://github.com/webkubor/wicket/security/advisories/new). Include the Wicket version, operating system and reproduction steps with a test account.

Never attach real messages, tokens, passwords, verification codes, contact lists, account exports or unredacted logs. For ordinary bugs, use [Issues](https://github.com/webkubor/wicket/issues).

如果问题可能泄露邮件、验证码、登录凭据或 Agent 权限，请通过 [GitHub 私密漏洞报告](https://github.com/webkubor/wicket/security/advisories/new) 提交。请注明 Wicket 版本、操作系统和测试账号下的复现步骤。

请勿上传真实邮件、密码、令牌、验证码、通讯录、账号导出文件或未经脱敏的日志。一般使用问题请提交到 [Issues](https://github.com/webkubor/wicket/issues)。

## 提交前检查

首次克隆后，在仓库根目录执行以下命令。安装脚本只修改本仓的 Git 配置，并继续调用已有钩子。规则或脚本更新后重新运行安装命令。

```sh
brew install gitleaks
python3 -I scripts/install-sensitive-hooks.py
python3 -I scripts/check-sensitive.py history
```

建议使用 Gitleaks 8.30.1。提交时检查暂存内容和提交说明，推送前检查待推送分支或标签的完整历史。浅克隆需先执行 `git fetch --unshallow`。本机钩子缺少扫描工具或扫描失败时会阻止操作。GitHub 在推送和拉取请求时也会独立检查。远端检查发生在上传之后，不能替代本机拦截。

示例邮箱使用 example.com 等保留域名。请勿提交真实邮件、密码导出、账号配置、身份验证器二维码或私人截图。扫描无法识别所有敏感内容，图片和附件仍需人工检查。如果真实凭据已暴露，先撤销或轮换，再清理相关提交。

## Local checks

Install Gitleaks 8.30.1 and run the commands above after cloning or changing the scanner. The installer chains existing Git hooks. Staged content, commit messages and outgoing history are checked locally. GitHub Actions checks pushes and pull requests after upload. Review images, archives and fixtures manually. Use reserved example domains and rotate exposed credentials immediately.
