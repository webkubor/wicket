# AGENTS.md — Wicket 仓库协作规范

Wicket 是 MIT 开源的 macOS 邮箱客户端与命令行工具（含 MCP Agent 授权门禁），创立之初即以保护用户隐私为第一原则。

## 仓库结构

- `scripts/`：零第三方依赖的 Python 3.9+ 命令行与 MCP 服务（`wicket`、`wicket-gate`、`wicket-totp`、`wicket-digest`、`wicket-feedback`、`wicket-tui` 等）
- `tests/`：Python `unittest` 测试集
- `desktop/`：Tauri v2 + Vue 3 + TypeScript 桌面端（`desktop/src/` 与 `desktop/src-tauri/`）
- `site/`：双语静态官网（`index.html`、`en/index.html`、`style.css`、`app.js`、`film.js`、`skill.md`、`install-agent.sh`），设计规范见 `site/DESIGN.md`
- `docs/`：CLI、MCP 授权、JSON 契约、TOTP、日报、通讯录等参考文档
- `llms.txt` & `site/llms.txt`：面向 AI 搜索与 Agent 的项目清单（两份必须逐字节一致）

## 常用验证命令

```bash
# 1. Python 命令行与 MCP 单元测试
python3 -I -m unittest discover -s tests -v

# 2. 桌面端前端单元测试 + 类型检查与构建
cd desktop && pnpm test && pnpm build

# 3. 桌面端 Rust 单元测试
cd desktop/src-tauri && cargo test

# 4. 官网完整性与双语对齐检查
node site/scripts/check.mjs

# 5. 敏感数据提交前扫描
python3 scripts/check-sensitive.py staged
```

## 必须遵守的约束

1. **隐私与极简匿名统计红线**：
   - 桌面端仅允许上报 `user_active`（按日 / 周 / 月 / 首次在本地去重统计匿名活跃设备数），不含邮箱、账号数量、邮件内容、设备编号或版本以外的环境信息；接收服务会看到网络请求的来源 IP，但不保存。必须保留设置开关与 `DO_NOT_TRACK=1` 支持，新装和升级用户首次打开时须先展示说明并由用户关闭后才允许第一次上报。
   - 严禁新增功能点击/次数埋点或私有远端反馈上传接口；命令行、MCP 服务与后台收信均不上报；问题反馈统一走 GitHub Issues，本机诊断包只存 `~/.config/wicket/feedback/` 不上传。
   - 密码、授权码和 TOTP 密钥只存 macOS 钥匙串，仅经 `stdin` 传递，严禁写入明文配置、命令参数或日志。
   - 严禁提交真实邮箱、授权码、密钥、邮件样本或本机配置；提交前必须通过 `scripts/check-sensitive.py`。
2. **官网不变量（`site/scripts/check.mjs` 强制校验）**：
   - `site/index.html` 与 `site/en/index.html` 的影片 6 章及所有字幕时间点必须完全一致，每页仅有一个 `<h1>`。
   - 页面 `<div class="faq">` 的问答文案必须与 JSON-LD `FAQPage` 逐字一致。
   - 根目录 `llms.txt` 与 `site/llms.txt` 必须完全一致。
   - 页面中的版本号必须与 `desktop/src-tauri/tauri.conf.json` 一致。
3. **发布与部署**：
   - App 发版只写 `desktop/src/changelog.json` 第一条，再跑 `desktop/scripts/ship.sh`（演练）和 `ship.sh --publish`（main 上正式发），不手改版本号和日期。
   - 官网发布仅使用 `bash site/scripts/deploy.sh`（先 `--check` 校验白名单 staging 目录再推 `--branch main`）。
   - `site/assets/video/*.mp4` 禁止入库，仅作为外部发布素材。
