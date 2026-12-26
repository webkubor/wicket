# Wicket 桌面端

`wicket` 的 macOS 图形界面（Tauri v2 + Vue 3）。三栏布局：左侧账号、中间邮件列表、右侧阅读；另有「验证码」视图和写信窗口。

Wicket 免费开源，采用 [MIT 许可](../LICENSE)。在侧栏底部点 Star，或按 ⌘K 搜索 GitHub，可查看[源码](https://github.com/webkubor/wicket)、反馈问题或阅读[贡献指南](../CONTRIBUTING.md)。

官网：https://wicket.webkubor.online/

桌面端自己不连邮箱服务器、不读凭据（添加邮箱时，用户输入的密码只经子进程 stdin 转交给 `wicket account add`，见下文「添加邮箱」）。所有数据都来自 `wicket <命令> --json`，格式见 `../docs/json-contract.md`。命令失败时，界面直接显示 wicket 的 stderr，并给一个「重试」按钮。

## 它从哪里找 wicket

1. 环境变量 `WICKET_BIN`，有就用它（空字符串视为没设）；
2. 否则用 `~/.local/bin/wicket`（`install.sh` 的安装位置）；
3. 都没有时用 App 自带的一份：`Wicket.app/Contents/Resources/cli/wicket`（打包时从 `../scripts/` 拷入 `wicket`、`wicket-gate`、`wicket-totp`、`wicket-migrate`），用 `/usr/bin/python3` 执行。系统没有 `/usr/bin/python3` 时报错，提示先装 Xcode 命令行工具（`xcode-select --install`）。

从 Dock 或 Finder 打开的 App 拿不到终端里的 PATH。为了让 wicket 能找到 `kyvault` 和 `python3`，子进程的 PATH 固定为：

```
~/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin
```

子进程还会带上 `WICKET_CHANNELS=imap`，只走 IMAP 直连。不设这个变量的话，wicket 会顺带枚举 Apple Mail（通过 osascript 拉起 Mail.app）和 Chrome 里的账号，在 GUI 里又慢又有副作用。想改通道，启动 App 前自己设置 `WICKET_CHANNELS`，桌面端不会覆盖。

其他约束：

- 只允许 `accounts / list / search / read / mark / stats / codes / send / gate / account / totp` 十一个子命令，其他命令（包括 `mcp`）在 Rust 侧直接拒绝；
- 单条命令 120 秒没返回就终止；
- 命令在后台线程执行，界面不会卡住；
- `run_wicket(args, stdin?)`：`stdin` 有值时写进子进程标准输入后立刻关闭，没有时子进程 stdin 是 `/dev/null`。密码和身份验证器的密钥 / 绑定链接只走这条路，不进命令参数、日志或错误信息；
- `capture_qr()`：调 `/usr/sbin/screencapture -i -x` 让用户框选屏幕上的二维码，返回 PNG 的 Base64，读完即删临时文件；按 Esc 取消返回空；
- 「去获取」链接用 `tauri-plugin-opener` 在系统浏览器打开，capability 只放行 `https://*`。

## 开发

需要 Node、pnpm、Rust（cargo）。在本目录执行：

```bash
pnpm install

# 只看界面：普通浏览器打开，自动使用内置假数据（不需要 Rust）
pnpm dev                       # http://localhost:1420
# 地址后面加 ?fail=list 可以看列表的错误态；?fail=gate 看授权面板的错误态，
# ?fail=send-draft 只让「发送草稿」失败；?late=5 让第三条申请 5 秒后出现（默认 25 秒）
# ?accounts=0 从「一个账号都没有」开始（看空态）；?login=5 让添加/重新验证邮箱耗时 5 秒（默认 2 秒）
# ?fail=test 让「重新验证」失败；?fail=add 让添加邮箱时配置写入失败；添加邮箱时密码填 wrong 会登录失败
# 身份验证器：?totp=0 从空开始；?totpfail=AWS 让这一条读不到（看卡片错误态）；?fail=totp 全部失败，?fail=totp-rename 之类只让一个子命令失败
# ?redact=1 打开时默认打码（截图用）

# 完整桌面端，用假的 wicket（真 CLI 不需要装）
WICKET_BIN="$PWD/dev/fake-wicket" pnpm tauri dev

# 完整桌面端，用本机真实的 wicket
pnpm tauri dev
```

`dev/fake-wicket` 是一个只用 Python 标准库的假 CLI，按契约返回 3 个账号（两个 Gmail、一个 163）的假数据，含验证码邮件和未读邮件，支持 `--account / --uid / --query / --read / --unread / --yes`。数据在 `dev/fake-data.json`，浏览器里的 mock 用的是同一份。

- `FAKE_WICKET_DELAY=1`：每条命令模拟 1 秒延迟（默认 0.3 秒）；
- `FAKE_WICKET_FAIL=list`：让 `list` 命令失败，用来看错误态；
- `FAKE_WICKET_FAIL=gate`：所有 gate 命令失败；也可以只写 gate 的子命令名，如 `send-draft`；
- 已读状态记在 `$TMPDIR/fake-wicket-state.json`，删掉即可复位；
- 绑定邮箱的增删记在 `$TMPDIR/fake-wicket-accounts.json`（`FAKE_WICKET_ACCOUNT_STATE` 可改），删掉即可复位；`FAKE_WICKET_EMPTY=1` 且状态文件不存在时从零个账号开始；`FAKE_WICKET_LOGIN_DELAY` 改添加/验证的模拟耗时（默认 2 秒）；`account add` 从 stdin 读密码，密码是 `wrong` 时失败；`FAKE_WICKET_FAIL=test` 让 `account test` 失败；
- 身份验证器条目记在 `$TMPDIR/fake-wicket-totp.json`（`FAKE_WICKET_TOTP_STATE` 可改，含假密钥），删掉即可复位；假数据有 GitHub、Google、Cloudflare、AWS 四条，动态码按真实算法用假密钥算；`FAKE_WICKET_TOTP_EMPTY=1` 从空开始，`FAKE_WICKET_TOTP_BROKEN=<id 或服务名>` 让这一条返回 error；`totp add` 从 stdin 读密钥或 `otpauth://` / `otpauth-migration://` 链接，密钥 `bad` 时报错；
- gate 状态记在 `$TMPDIR/fake-wicket-gate.json`（`FAKE_WICKET_GATE_STATE` 可改），删掉即可复位。假数据有 2 条待批申请、1 份待发草稿、2 条生效授权和 10 条审计；状态文件创建 25 秒后会再冒出一条申请，用来测弹窗。

## 添加邮箱

多个 Gmail、163、126、QQ 邮箱都在这里绑定。命令契约见 `../docs/json-contract.md` 的「account（绑定邮箱）」。

- 入口：侧栏「账号」旁的「+」；还没有账号时侧栏底部另有几个快捷按钮，一个账号都没有时，主区域直接显示「添加第一个邮箱」。
- 对话框两步：先选服务商（列表来自 `account providers`），再填邮箱地址和该服务商给第三方 App 用的密码（Gmail 叫「应用专用密码」，163/126 叫「客户端授权码」，QQ 叫「授权码」），下面列出获取步骤和「去获取」链接。输入的邮箱域名能认出服务商时自动切过去。显示名可不填。
- 「验证并添加」调用 `account add`，wicket 会先真登录一次（可能要 10–30 秒），期间按钮禁用并显示「正在登录验证…」。成功后关掉对话框、刷新账号并选中新账号；失败时在表单里显示 stderr 原文，密码框保留，改完再点一次。密码只经 stdin 传，提交后清掉内存里的副本。
- 账号行右键或悬停出现的「⋯」：
  - 重新验证：调用 `account test`，显示「登录正常」或 stderr 原文，可重试或直接「更换密码」；
  - 更换密码：同一个对话框，邮箱固定，只填新密码，走 `account add`；
  - 移除：二次确认后调用 `account remove`，只从 App 里移除，kyvault 里的密码保留。

## 身份验证器

侧栏「邮箱」组里的「身份验证器」（快捷键 `T`），存网站两步验证的动态码，和邮件验证码放在一个 App 里。命令契约见 `../docs/totp.md`。界面只拿 `totp codes` 算好的码，拿不到密钥。

- 每个网站一张卡片：服务标识（常见服务用首字母彩色圆标，Gmail / 163 复用邮箱标识）、服务名、账号、动态码（3+3 分组）和倒计时环。剩 5 秒以内码和环变成警示色，下方显示下一个码。点卡片或码即复制。
- 刷新：进入视图调一次 `totp codes`，在最早的 `expires_at` 到点时再调一次（所有条目合并成一次调用），中间倒计时本地算；到点但新码还没回来时先显示 `next`。离开视图或窗口隐藏时停掉计时器。单个条目返回 `error` 时只有这张卡片显示错误和「重试」。
- 顶部搜索框按服务名 / 账号过滤（`/` 聚焦）；「添加」打开对话框：
  - 扫描二维码：「从屏幕截取」调 `capture_qr` 让你框选；也可以 ⌘V 粘贴截图、拖入或选择图片。前端用 `jsqr` 本地解码，拿到 `otpauth://` 或 `otpauth-migration://`（Google Authenticator「转移账号 → 导出」）后经 stdin 交给 `totp add`；
  - 手动输入：服务名、账号（可不填）、密钥（可显示 / 隐藏），也可以直接粘贴绑定链接；
  - 结果显示「已添加 N 个」和跳过的原因；失败显示 stderr 原文。解码出的文本和输入的密钥提交后清掉。
- 卡片「⋯」：重命名（`totp rename`）；删除（`totp remove`，二次确认，说明会删掉钥匙串里的密钥、无法恢复，提醒先在原网站换绑或留好备份码）。
- 截图看不到其他窗口内容时，要在「系统设置 → 隐私与安全性 → 录屏与系统录音」里允许 Wicket。窗口关闭了 Tauri 自带的文件拖放拦截（`dragDropEnabled: false`），网页里的拖入图片才能收到。

## Agent 授权

侧栏「Agent 授权」管 Agent 经 `wicket mcp` 读写邮件的权限，规则和命令契约见 `../docs/agent-gate.md`。右边的数字是「等你批准的申请 + 等你确认发送的信」；有新草稿且你还没点进来看时，数字变成蓝色。

顶部「本机 Agent」来自 `gate agents`（契约见 `../docs/agent-gate.md`「本机 Agent 探测」）：每个 Agent 一行，带识别标识（`components/AgentLogo.vue`，简化的字母或几何图形，不是官方 logo）、状态徽章、生效中的授权（邮箱 + 动作 + 剩多久，可直接「撤销」）和最近使用时间。

- 状态：待你批准 / 已授权 / 已接入，未授权 / 未接入；未安装的折叠在「其他可接入」里。配置里没有、但有授权或调用记录的名字列在「其他 Agent」。
- 已安装但没接入：「接入」调 `gate connect`，提示「已接入，重启 X 后生效」。
- 已接入：「⋯」里有「直接授权…」（选邮箱、动作、时长，调 `gate grant`）和「断开…」（二次确认，说明会改它的配置文件并留备份、不会撤销已有授权，调 `gate disconnect`）。有待批申请时「去批准」滚到下面的申请。
- 侧栏「Agent 授权」旁叠显示已授权 Agent 的小图标（最多 3 个 + 数字），待处理数字照旧。Agent 列表进面板时、每次操作后、以及每 30 秒刷新一次。
- 假数据：Claude Code 已授权、Codex 已接入未授权、Cursor 未接入、Hermes 有待批申请、Windsurf 未安装，其他 Agent 里有 my-bot；接入状态记在 gate 状态文件里。

面板下面分四块：

- **等你批准**：Agent 名、要哪些账号（`*` 显示为「全部账号」）、要做什么（读邮件 / 标已读 / 写草稿）、发件人或主题范围、理由、申请时长。可以按申请的时长批准，也可以改成 1 小时 / 24 小时 / 7 天，或者拒绝。
- **等你确认发送的信**：Agent 写好的草稿，正文按纯文本原样显示。「发送」要点两次（第二次是「确认发送」）才会调用 `gate send-draft`；「不发」调用 `gate reject-draft`。
- **正在生效的权限**：每条显示到期的相对时间，「撤销」立即收回。
- **Agent 做过什么**（默认折叠）：最近 50 条审计，结果按颜色区分（放行 / 拦下 / 等你批 / 出错），「看更早的记录」再拉 200 条。

App 启动后每 5 秒跑一次 `gate status`，上一次没返回就跳过这一轮。发现没见过的申请时，不管你在哪个视图都会弹审批框（批准 / 拒绝 / 稍后处理），多条依次弹；「稍后处理」的申请不再弹，留在面板里。新草稿不弹窗，只更新侧栏数字。审批框默认焦点在「拒绝」上，误按回车不会放行。

任何 gate 命令失败都显示 wicket 的 stderr 原文和「重试」；轮询失败时面板保留上次读到的内容，顶部提示刷新失败。

## 构建 .app

```bash
pnpm tauri build --bundles app
```

产物：`src-tauri/target/release/bundle/macos/Wicket.app`。拖进「应用程序」即可使用。没有签名，第一次打开时如果被系统拦截，在 Finder 里右键 → 打开。

## 检查

```bash
pnpm build                       # 类型检查 + 前端构建
node scripts/check_contrast.mjs  # 15 套色板 × 深浅色，所有文字 / 背景组合 ≥ 4.5:1
cd src-tauri && cargo test --lib # 子命令白名单 + 用 fake-wicket 跑一遍子进程（含 gate、带 stdin 的 account add / totp add 成功与失败）+ 截图回传用的 Base64
```

## 快捷键

| 按键 | 作用 |
| --- | --- |
| ↑ / ↓ | 在列表里移动 |
| Home / End | 跳到第一封 / 最后一封 |
| Enter | 打开选中的邮件 |
| 空格 | 打开选中的邮件；已打开时向下翻页，⇧ 空格向上 |
| ⌘K | 命令面板 |
| R / A / F | 回复 / 回复全部 / 转发 |
| 双指左滑 / 右滑 | 标已读 / 复制验证码 |
| / | 聚焦搜索框（Esc 清空并退出） |
| ⌘N | 写信 |
| ⌘R | 刷新 |
| T | 打开身份验证器 |
| ⇧⌘H | 打码 / 取消打码 |

## 一键打码

截图分享前点工具栏的眼睛按钮（或 ⇧⌘H、⌘K 里的「打码」），按钮变成「已打码」，这些内容会被模糊掉：

- 邮箱地址：侧栏账号、列表和阅读区的发件人地址（显示名本身就是地址时也遮）、收件人、抄送、收件账号、写信窗口的发件人和收件人
- 验证码：列表里的验证码、验证码视图、阅读区的验证码
- 身份验证器：当前动态码、下一个码、账号；服务名照常显示
- Agent 授权：授权和申请涉及的邮箱、审计记录里的账号、草稿的发件人和收件人

**打码只遮账号和验证码，邮件内容请自己挑选**：主题、正文、发件人显示名不遮，截哪一封由你决定。打码只影响显示：点验证码、动态码照常复制，提示里不带码本身（「已复制验证码」）。

状态记在 `localStorage["wicket.redact"]`，重开 App 保持。浏览器预览地址加 `?redact=1` 默认开启（截图脚本用）。实现：要遮的元素挂 `v-redact`（`src/redact.ts`），`styles.css` 里一条 `:root[data-redact] [data-redact]` 规则统一 `filter: blur` + 禁选中，切换有 140ms 过渡，系统「减少动态效果」时直接切。

写到一半的信边写边存在 `localStorage["wicket.drafts"]`（`src/savedDrafts.ts`）：新邮件一份，每封信的回复 / 回复全部 / 转发各一份，30 天过期；附件只记名字。

写信分两步：先点「预览」（调用不带 `--yes` 的 `send`，只返回预览不发送），确认无误再点「确认发送」（带 `--yes`）。

HTML 邮件放在禁用脚本的 sandbox iframe 里显示。

## 外观与色板

工具栏「外观」：深浅色三选一（跟随系统 / 浅色 / 深色），加 15 套色板，按色系分 赤 / 橙 / 黄 / 绿 / 青 / 蓝 / 紫 / 粉，默认「雾」（mist）。选了立即生效，整窗淡过去，记在 `localStorage["wicket.theme"]`。

- 色值原样搬自 dsh-bloom-theme（v0.31.0，commit `df5561d`）的 `src/palette.ts`，放在 `src/palettes.ts`，文件头写了出处。
- 双轨：`accentL / accentD` 是可读轨，用于文字、按钮、选中；`morandi` 是气质轨，只以 0.05–0.2 的透明度做悬停、选中、芯片底和背景氛围。表面层按 Bloom 的 `surfacePalette` 推导；成功 / 警告 / 危险这些语义色不随色板变。
- 旧版存的 `palette: "default"` 迁到 `mist`，`palette: "morandi"` 迁到 `ripple`（旧莫兰迪的强调色色相约 190°，ripple 是 195°，最接近）。
- 对比度检查：`node scripts/check_contrast.mjs`（加 `--md` 输出表格），15 套 × 深浅两种 × 14 组前景 / 背景，任何一组低于 4.5:1 退出码为 1。

## macOS 体验

- **原生毛玻璃侧栏**：窗口 `transparent: true` + `windowEffects: ["sidebar"]`（窗口失焦时自动变灰，跟系统一致）。这需要 `app.macOSPrivateApi: true` 和 tauri 的 `macos-private-api` feature。代价：用了私有 API，**不能上架 Mac App Store**；窗口透明后网页背景要自己铺，正文区域都有实色底。系统开了「降低透明度」时（Rust 侧 `reduce_transparency` 读 `NSWorkspace`，窗口每次获得焦点重读），侧栏换成实色。
- **原生右键菜单**：邮件行、身份验证器卡片、Agent 行、侧栏账号都用 `@tauri-apps/api/menu` 的 `Menu.popup()`，浏览器预览里退回网页菜单（`components/ContextMenu.vue`）。
- **⌘K 命令面板**：搜邮件（当前列表 + 「在邮件里搜索」）、跳视图 / 账号、找动态码（回车复制）、换色板（支持拼音，如 `zhusha`）、切深浅色、接入 Agent。模糊匹配，最近用过的排在前面（记在 `wicket.cmdk.recent`）。
- **触控板横滑**：邮件行双指左滑标已读 / 未读，右滑复制验证码（没有验证码的行只给一点橡皮筋）。超过 76px 才生效，越过那一下触控板轻震（`haptic`，`NSHapticFeedbackManager`），超出部分加阻尼；松手按手指速度弹回。实现在 `src/swipe.ts`，只用 wheel 事件，不常驻 rAF。
- **打开邮件**：列表行用 View Transitions 展开到阅读区标题；换色板、换深浅色整窗淡过去。
- **动效**：对话框、菜单、提示用弹簧曲线（`--ease-spring`，CSS `linear()`，由 `src/spring.ts` 的阻尼弹簧算出）；普通过渡 120–140ms。动态码换码时数字向上滚动；复制后打勾并显示「已复制」；倒计时环用 CSS 动画连续转动。
- **键盘**：↑ ↓ / Home / End 移动，Enter 打开，空格翻页（到底打开下一封），切视图记住滚动位置和选中项。
- 系统开了「减弱动态效果」：位移和缩放都换成淡入淡出，倒计时环改成按秒跳；开了「降低透明度」：去掉所有毛玻璃。

## 版本更新

- App 启动 5 秒后检查一次新版本，之后每 6 小时一次；侧栏底部「检查更新」可手动查，左下角的品牌标志（圆顶小门，`components/BrandMark.vue`）连同版本号打开完整更新日志。标志颜色跟色板走；悬停 / 聚焦时门里的灯亮，有新版本时灯常亮。
- 有新版本时弹窗列出更新内容，「现在更新」下载、验签、安装后自动重开；「跳过这个版本」之后不再自动提示它。
- 升级后第一次打开，弹出这次的更新日志（首次安装不弹）。Agent 审批框优先，不会叠两层弹窗。
- 更新地址取自 `src-tauri/tauri.conf.json` 的 `plugins.updater.endpoints`，用同一配置里的公钥验签。
- 更新日志唯一来源是 `src/changelog.json`，界面和 Release 说明都用它。

发版：改 `tauri.conf.json`、`src-tauri/Cargo.toml`、`package.json` 三处版本号，在 `src/changelog.json` 最前面写这一版，`CHANGELOG.md` 也加一节，然后：

```bash
node ../site/scripts/sync-release.mjs   # 把版本号和发布日期同步到官网、README、llms.txt
./scripts/release.sh            # 只构建、签名、生成 latest.json，不发布
./scripts/release.sh --publish  # 向 R2 上传更新包、签名和清单
```

签名私钥只在本机钥匙串（服务 `wicket-updater`，账户 `signing-key`）。改名前存在旧服务名下的，要么在「钥匙串访问」里迁过去，要么发版时设 `WICKET_UPDATER_SERVICE=<旧服务名>`。丢了它，已装的 App 收不到后续更新，请另外备份。

浏览器预览：地址加 `?update=1` 假装有新版本；在控制台把 `localStorage.wicket.lastSeenVersion` 改成旧版本号再刷新，可看升级后的更新日志弹窗。
