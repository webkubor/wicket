# Agent 图标来源

公开 npm 包 `@model-go/icons@3.3.0`（MIT），文件取自个人图床
`webkubor/free-imgbed` 的 `ai-icons/modelgo-agents-v3.3.0/`，下载后按 manifest 的 sha256 逐个核对过。
随 App 打包，离线可用。品牌图标的商标权归各自所有者，这里只用来在本机标出对应的 Agent。

| 文件 | manifest slug | 变体 |
|---|---|---|
| claude-code.svg | claude-code | color |
| claude-desktop.svg | brands/claude | color |
| codex.svg | codex | color |
| cursor.svg | cursor | mono |
| gemini.svg | gemini-cli | color |
| antigravity.svg | antigravity | color |
| opencode.svg | open-code | mono |
| hermes.svg | hermes-agent | mono |
| goose.svg | goose | mono |
| kiro.svg | kiro | color |
| windsurf.svg | windsurf | mono |
| deepseek.svg | DeepSeek（Agent 条目 DeepSeekHarness） | color |
| zcode.svg | ZCode | color |

其中 `dsh` / `deepseekharness` 是 DeepSeek Harness 在本机的 id，图标文件叫 `deepseek.svg`，在 `AgentLogo.vue` 里做别名映射。

更新：改 manifest 版本后重新下载、核对 sha256，替换本目录文件。
