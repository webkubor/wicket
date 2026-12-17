## 改动说明

<!-- 一两句话说明这次改动解决了什么问题 -->

## 改动范围

- [ ] 命令行 / MCP（`scripts/`、`tests/`）
- [ ] 桌面端（`desktop/`）
- [ ] 官网（`site/`）
- [ ] 文档（`README*`、`docs/`、`llms.txt`）

## 验证清单

- [ ] Python 单测通过：`python3 -I -m unittest discover -s tests -v`
- [ ] 桌面端测试与构建通过（如有改动）：`cd desktop && pnpm test && pnpm build`
- [ ] 官网自检通过（如有改动）：`node site/scripts/check.mjs`
- [ ] 已确认不包含真实邮箱、密码、授权码、密钥或本机数据（`python3 scripts/check-sensitive.py staged`）
