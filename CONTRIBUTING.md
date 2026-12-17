# 参与 Wicket / Contributing

Wicket 是开源的（MIT）。用着顺手，给仓库点个 Star 就是最直接的支持；用着不顺手，更想听你说。

Wicket is open source (MIT). A Star is the simplest way to support it; if something bugs you, I want to hear it even more.

## 提交前 / Before committing

请先按 [安全说明](SECURITY.md) 安装 Gitleaks 和本仓 Git 钩子。测试只用虚构账号，截图先打码。发现真实凭据请私下报告。

Install Gitleaks and the repository hooks using [SECURITY.md](SECURITY.md). Use fictional accounts, redact screenshots and report exposed credentials privately.

## 反馈问题或想法 / Bugs and ideas

[开个 issue](https://github.com/webkubor/wicket/issues/new)，写清三件事就够：

1. 你想做什么（比如「从 163 账号回复一封信」）
2. 实际发生了什么（报错原文、截图；截图前可以在 App 里点「打码」遮住邮箱和验证码）
3. 版本号（侧栏左下角）和 macOS 版本

[Open an issue](https://github.com/webkubor/wicket/issues/new) with: what you tried to do, what happened (exact error, a screenshot — use Redact in the app first), and your Wicket and macOS versions.

## 提代码 / Pull requests

- 先跑测试 / run tests: `python3 -I -m unittest discover -s tests -v`
- 桌面端在浏览器里用假数据就能开发 / the desktop UI runs in a browser with fake data: see [desktop/README.md](desktop/README.md)
  ```bash
  cd desktop && pnpm install && pnpm dev
  ```
- 改了界面就跑类型检查 / type-check UI changes: `cd desktop && pnpm exec vue-tsc --noEmit`
- 官网在 `site/`，设计说明见 [site/DESIGN.md](site/DESIGN.md) / the website lives in `site/`
- 官网改动推到 main 后自动部署（部署失败会自动再试一次）；想主动发或补发，跑 `./site/scripts/depooy.sh`，它会先自检、触发部署、失败自动重跑，最后核对线上版本号 / push to main deploys the site automatically; `./site/scripts/deploy.sh` deploys on demand with retries
- 一个 PR 做一件事，写清改了什么、怎么验证的 / one change per PR, with what changed and how you checked it

不确定方向值不值得做，先开 issue 聊。小改动（错字、文案、文档）直接提 PR。

Not sure an idea fits? Open an issue first. Small fixes (typos, copy, docs) can go straight to a PR.
