//! 普通邮箱操作交给 wicket CLI；安卓配对经独立的原生确认后，在本机将授权码直接发送至已配对设备。
//! 「添加邮箱」的密码经子进程 stdin 交给 wicket account add。
//! 这里只负责转交，不落盘、不打日志、不出现在任何错误信息里。
//! 身份验证器的密钥 / otpauth 链接同样只经 stdin 交给 `wicket totp add`。
//! 另有 `capture_qr`：调系统截图让用户框选屏幕上的二维码，把图片交给前端解码，临时文件读完即删。
//! 还有问题反馈用的 `feedback_capture`（让 WebView 给界面拍一张，不要屏幕录制权限；临时文件交给 `wicket feedback add` 搬走）
//! 和 `diag_info`（系统版本、芯片、用的是哪份命令行，只读）。
//! 以及两个只读的系统小能力：`reduce_transparency`（系统「降低透明度」开关）和 `haptic`（触控板轻震）。

#[cfg(target_os = "macos")]
mod notifications;
mod mail_keys;
mod pairing;
mod telemetry;

#[tauri::command]
async fn mail_notification(notice: Option<(String, String, String)>) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(move || notifications::deliver(notice))
        .await.map_err(|_| "无法访问通知中心".to_string())?;
    #[cfg(not(target_os = "macos"))]
    { let _ = notice; Err("unsupported".into()) }
}

use std::ffi::OsString;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::thread;
use std::time::{Duration, Instant};

/// 前端只能调用这些子命令，其余一律拒绝。
/// `gate` 是 Agent 授权面板用的（审批、撤销、发草稿、看审计），见 docs/agent-gate.md。
/// `account` 是绑定邮箱用的（providers / add / test / remove），见 docs/json-contract.md。
/// `totp` 是身份验证器用的（list / codes / add / rename / remove），见 docs/totp.md。
/// `digest` 是邮件日报与飞书 / 企业微信推送，见 docs/digest.md；webhook 地址同样只经 stdin。
const ALLOWED: &[&str] = &[
    "accounts", "library", "list", "search", "read", "replies", "mark", "stats", "codes", "send", "gate", "account", "totp", "digest", "alias", "contacts", "feedback", "testmail",
];
const TIMEOUT: Duration = Duration::from_secs(120);
/// 发信可能带附件，上传慢；太早杀掉会分不清到底发没发出去
const SEND_TIMEOUT: Duration = Duration::from_secs(300);
/// App 里那份 CLI 用系统自带的 python3 跑（Dock 打开的 App 拿不到 Homebrew 的 PATH）。
const SYSTEM_PYTHON: &str = "/usr/bin/python3";

/// 打包进 App 的 CLI 目录（`Contents/Resources/cli`；dev 模式是 `target/debug/cli`），启动时由 setup 写入。
static BUNDLED_CLI: OnceLock<PathBuf> = OnceLock::new();

fn home() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/"))
}

/// 要启动的程序和放在子命令前面的参数。
#[derive(Debug, PartialEq)]
struct Launch {
    program: PathBuf,
    prefix: Vec<OsString>,
}

/// 找 wicket：`WICKET_BIN` → App 里打包的那份（用 /usr/bin/python3 跑）→ 本机装的 `~/.local/bin/wicket`。
/// 自带的和界面同一版、随 App 一起更新；单独装的那份不会跟着更新，优先用它会出现「界面新、命令行旧」。
/// 参数都从外面传进来，方便单测。
fn resolve_cli(env_bin: Option<OsString>, home: &Path, bundled: Option<&Path>, python: &Path) -> Result<Launch, String> {
    if let Some(p) = env_bin.filter(|p| !p.is_empty()) {
        return Ok(Launch { program: PathBuf::from(p), prefix: vec![] });
    }
    let script = bundled.map(|d| d.join("wicket")).filter(|s| s.is_file());
    let local = home.join(".local/bin/wicket");
    match script {
        Some(script) if python.exists() => Ok(Launch { program: python.to_path_buf(), prefix: vec![script.into_os_string()] }),
        _ if local.exists() => Ok(Launch { program: local, prefix: vec![] }),
        Some(_) => Err(format!(
            "错误: 本机没有安装 wicket，App 自带的那份要用 {} 运行，但它不存在。请先安装 Xcode 命令行工具（xcode-select --install），或安装 wicket 命令行",
            python.display()
        )),
        None => Err(format!(
            "错误: 找不到 wicket（{} 不存在，App 里也没有自带的那份）。请先安装 wicket，或用 WICKET_BIN 指定路径",
            local.display()
        )),
    }
}

fn wicket_cli() -> Result<Launch, String> {
    resolve_cli(
        std::env::var_os("WICKET_BIN"),
        &home(),
        BUNDLED_CLI.get().map(PathBuf::as_path),
        Path::new(SYSTEM_PYTHON),
    )
}

/// GUI 应用拿不到 shell 的 PATH，wicket 还要调 kyvault 和 python3，这里补齐。
fn child_path() -> String {
    format!(
        "{}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
        home().join(".local/bin").display()
    )
}

fn validate(args: &[String]) -> Result<(), String> {
    match args.first() {
        None => Err("错误: 没有指定 wicket 子命令".into()),
        Some(cmd) if !ALLOWED.contains(&cmd.as_str()) => {
            Err(format!("错误: 桌面端不允许调用 wicket {cmd}"))
        }
        Some(_) => Ok(()),
    }
}

/// `stdin` 有值时以管道写给子进程后立即关闭（`account add` 的密码走这里，不能进命令参数）；
/// 没有时子进程 stdin 是 /dev/null。
fn run_blocking(args: Vec<String>, stdin: Option<String>) -> Result<String, String> {
    validate(&args)?;
    let cli = wicket_cli()?;
    let mut cmd = Command::new(&cli.program);
    cmd.args(&cli.prefix)
        .args(&args)
        .env("PATH", child_path())
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // 只走 IMAP 和经官方命令行的通道（Agent Mail、飞书 / Lark），避免 wicket 去枚举 Apple Mail（会拉起 Mail.app）和 Chrome 账号。
    cmd.env("WICKET_CHANNELS", desktop_channels(std::env::var("WICKET_CHANNELS").ok().as_deref()));
    // 列表 / 读信这类命令交给常驻取信服务（wicket serve），复用已登录的邮箱连接，切邮箱、开信快很多；
    // 服务不在就由第一条命令拉起，起不来照旧本地跑。
    if std::env::var_os("WICKET_SERVE").is_none() {
        cmd.env("WICKET_SERVE", "1");
    }
    let mut child = cmd.spawn().map_err(|e| {
        format!(
            "错误: 无法启动 wicket（{}）：{e}。请先安装 wicket，或用 WICKET_BIN 指定路径",
            cli.program.display()
        )
    })?;

    // 在单独线程里写 stdin：子进程不读也不会卡住这里。写完（或失败）就关闭管道，
    // 再把缓冲区清零。写失败不报内容，子进程会因为读不到密码自己报错。
    let in_t = match (stdin, child.stdin.take()) {
        (Some(input), Some(mut pipe)) => Some(thread::spawn(move || {
            let mut bytes = input.into_bytes();
            let _ = pipe.write_all(&bytes);
            drop(pipe);
            bytes.iter_mut().for_each(|b| *b = 0);
        })),
        _ => None,
    };

    // 分别用线程读 stdout / stderr，避免管道写满卡死子进程。
    let mut out = child.stdout.take().expect("stdout piped");
    let mut err = child.stderr.take().expect("stderr piped");
    let out_t = thread::spawn(move || {
        let mut s = Vec::new();
        let _ = out.read_to_end(&mut s);
        s
    });
    let err_t = thread::spawn(move || {
        let mut s = Vec::new();
        let _ = err.read_to_end(&mut s);
        s
    });

    let limit = if args[0] == "send" { SEND_TIMEOUT } else { TIMEOUT };
    let deadline = Instant::now() + limit;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!(
                    "错误: wicket {} 超过 {} 秒没有返回，已终止",
                    args[0],
                    limit.as_secs()
                ));
            }
            Ok(None) => thread::sleep(Duration::from_millis(40)),
            Err(e) => return Err(format!("错误: 等待 wicket 失败：{e}")),
        }
    };

    if let Some(t) = in_t {
        let _ = t.join();
    }
    let stdout = String::from_utf8_lossy(&out_t.join().unwrap_or_default()).into_owned();
    let stderr = String::from_utf8_lossy(&err_t.join().unwrap_or_default()).trim().to_string();
    if status.success() {
        Ok(stdout)
    } else if !stderr.is_empty() {
        Err(stderr)
    } else {
        Err(format!("错误: wicket 退出码 {}", status.code().unwrap_or(-1)))
    }
}

/// 异步命令：在阻塞线程池里跑，界面不会卡住。
#[tauri::command]
async fn run_wicket(args: Vec<String>, stdin: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || run_blocking(args, stdin))
        .await
        .map_err(|e| format!("错误: 后台任务异常：{e}"))?
}

const BASE64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// 标准 Base64（带 = 填充），只给截图回传用，不值得为它引一个依赖。
fn base64_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16
            | (*chunk.get(1).unwrap_or(&0) as u32) << 8
            | *chunk.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(BASE64[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// 调 `/usr/sbin/screencapture -i -x` 让用户框选屏幕区域（-x 不出快门声）。
/// 返回 PNG 的 Base64；用户按 Esc 取消时没有文件，返回 None。临时文件读完立即删除。
fn capture_blocking() -> Result<Option<String>, String> {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let path = std::env::temp_dir().join(format!("wicket-qr-{}-{nanos}.png", std::process::id()));
    let status = Command::new("/usr/sbin/screencapture")
        .arg("-i")
        .arg("-x")
        .arg(&path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("错误: 无法启动系统截图：{e}"))?;
    let bytes = std::fs::read(&path).ok();
    let _ = std::fs::remove_file(&path);
    match bytes {
        Some(b) if !b.is_empty() => Ok(Some(base64_encode(&b))),
        // 没有文件：用户按了 Esc（screencapture 此时退出码也可能是 0）
        _ if status.success() || status.code() == Some(1) => Ok(None),
        _ => Err(format!("错误: 系统截图异常退出（退出码 {}）", status.code().unwrap_or(-1))),
    }
}

#[tauri::command]
async fn capture_qr() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(capture_blocking)
        .await
        .map_err(|e| format!("错误: 后台任务异常：{e}"))?
}

/// 系统设置「辅助功能 → 显示 → 降低透明度」是否打开。WebKit 不支持 prefers-reduced-transparency，
/// 所以由这里告诉前端去掉毛玻璃。原生侧栏材质（NSVisualEffectView）会自己变成不透明。
#[tauri::command]
fn reduce_transparency() -> bool {
    #[cfg(target_os = "macos")]
    {
        objc2_app_kit::NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceTransparency()
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

/// 问题反馈：让 WKWebView 给 Wicket 的界面拍一张（`takeSnapshotWithConfiguration`），
/// 不走系统截屏，所以不会弹「屏幕录制」权限。存成系统临时目录里的 wicket-feedback-*.png，路径交给前端，
/// 前端再交给 `wicket feedback add --screenshot`（它只收这个目录、这个名字的图，并把图搬进反馈目录）。
/// 拍不到返回 None：反馈照样提交，只是不带图。
/// 桌面端启用的取信通道；新加通道要在这里登记，否则 App 里看不到（有契约测试盯着）。
fn desktop_channels(requested: Option<&str>) -> String {
    let selected: Vec<_> = requested.unwrap_or_default().split(',').map(str::trim)
        .filter(|c| matches!(*c, "imap" | "agently" | "lark")).collect();
    if selected.is_empty() { DESKTOP_CHANNELS.to_string() } else { selected.join(",") }
}

#[test]
fn never_launch_other_mail_clients() {
    for value in [None, Some(""), Some("mail,web")] {
        assert_eq!(desktop_channels(value), DESKTOP_CHANNELS);
    }
    assert_eq!(desktop_channels(Some("mail, lark,web")), "lark");
}

const DESKTOP_CHANNELS: &str = "imap,agently,lark";

/// 让 WKWebView 给当前界面拍一张 PNG；拍不到（非 macOS、超时）返回 None。
async fn snapshot_png(webview: &tauri::Webview) -> Result<Option<Vec<u8>>, String> {
    let (tx, rx) = std::sync::mpsc::channel::<Option<Vec<u8>>>();
    webview
        .with_webview(move |pw| {
            #[cfg(target_os = "macos")]
            snapshot_webview(pw.inner(), tx);
            #[cfg(not(target_os = "macos"))]
            {
                let _ = (pw, tx.send(None));
            }
        })
        .map_err(|e| format!("错误: 拿不到界面：{e}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(5)).ok().flatten().filter(|p| !p.is_empty())
    })
    .await
    .map_err(|e| format!("错误: 后台任务异常：{e}"))
}

#[tauri::command]
async fn feedback_capture(webview: tauri::Webview) -> Result<Option<String>, String> {
    let Some(png) = snapshot_png(&webview).await? else { return Ok(None) };
    let path = temp_shot_path();
    std::fs::write(&path, png).map_err(|e| format!("错误: 截图写不进临时目录：{e}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// 一键截图：把当前界面存成 ~/Pictures/Wicket/Wicket-<日期时间>.png，返回完整路径。
/// 同样走 WebView 自己的快照，不要屏幕录制权限；拍不到返回 None。
#[tauri::command]
async fn save_screenshot(webview: tauri::Webview) -> Result<Option<String>, String> {
    let Some(png) = snapshot_png(&webview).await? else { return Ok(None) };
    tauri::async_runtime::spawn_blocking(move || {
        let dir = home().join("Pictures").join("Wicket");
        std::fs::create_dir_all(&dir).map_err(|e| format!("错误: 建不了截图目录 {}：{e}", dir.display()))?;
        let stamp = Command::new("/bin/date")
            .arg("+%Y%m%d-%H%M%S")
            .output()
            .ok()
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_secs().to_string())
                    .unwrap_or_default()
            });
        let mut path = dir.join(format!("Wicket-{stamp}.png"));
        let mut n = 1;
        while path.exists() {
            n += 1;
            path = dir.join(format!("Wicket-{stamp}-{n}.png"));
        }
        std::fs::write(&path, png).map_err(|e| format!("错误: 截图写不进 {}：{e}", path.display()))?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| format!("错误: 后台任务异常：{e}"))?
}

fn temp_shot_path() -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!("wicket-feedback-{}-{nanos}.png", std::process::id()))
}

/// 在主线程上调用（with_webview 的回调就在主线程）；拍完在完成回调里把 PNG 字节发回去。
#[cfg(target_os = "macos")]
fn snapshot_webview(raw: *mut std::ffi::c_void, tx: std::sync::mpsc::Sender<Option<Vec<u8>>>) {
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDictionary, NSError};
    use objc2_web_kit::WKWebView;

    if raw.is_null() {
        let _ = tx.send(None);
        return;
    }
    // SAFETY: tauri 在 macOS 上给的 inner() 就是 WKWebView，且回调运行在主线程
    let wk: &WKWebView = unsafe { &*(raw as *const WKWebView) };
    let block = block2::RcBlock::new(move |img: *mut NSImage, _err: *mut NSError| {
        let png = (!img.is_null())
            .then(|| {
                // SAFETY: WebKit 回调给的非空 NSImage
                let img: &NSImage = unsafe { &*img };
                let tiff = img.TIFFRepresentation()?;
                let rep = NSBitmapImageRep::imageRepWithData(&tiff)?;
                // SAFETY: 空字典，类型匹配
                let data = unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) }?;
                Some(data.to_vec())
            })
            .flatten();
        let _ = tx.send(png);
    });
    // SAFETY: 在主线程调用；配置传 None 表示拍整个可见区域
    unsafe { wk.takeSnapshotWithConfiguration_completionHandler(None, &block) };
}

/// 问题反馈附带的运行环境：系统版本、芯片、桌面端用的是哪份命令行。只读，不含任何账号信息。
#[tauri::command]
fn diag_info() -> serde_json::Value {
    let sw = |flag: &str| {
        Command::new("/usr/bin/sw_vers")
            .arg(flag)
            .output()
            .ok()
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .unwrap_or_default()
    };
    let cli = match wicket_cli() {
        Ok(l) => serde_json::json!({
            "program": l.program.to_string_lossy().replace(&home().to_string_lossy().to_string(), "~"),
            "bundled": !l.prefix.is_empty(),
        }),
        Err(e) => serde_json::json!({ "error": e }),
    };
    serde_json::json!({
        "os": format!("macOS {} ({})", sw("-productVersion"), sw("-buildVersion")),
        "arch": std::env::consts::ARCH,
        "cli": cli,
    })
}

/// 触控板轻震一下（横滑越过阈值时）。没有 Force Touch 触控板的机器上什么也不发生。
#[tauri::command]
fn haptic() {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSHapticFeedbackManager, NSHapticFeedbackPattern, NSHapticFeedbackPerformanceTime, NSHapticFeedbackPerformer};
        NSHapticFeedbackManager::defaultPerformer()
            .performFeedbackPattern_performanceTime(NSHapticFeedbackPattern::Alignment, NSHapticFeedbackPerformanceTime::Now);
    }
}

/// 交给系统浏览器打开的链接只认 http / https。
fn is_web_link(url: &tauri::Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use tauri::Manager;
    tauri::Builder::default()
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                notifications::install(app.handle().clone());
                mail_keys::install(app.handle().clone());
            }
            if let Ok(dir) = app.path().resource_dir() {
                let _ = BUNDLED_CLI.set(dir.join("cli"));
            }
            // 主窗口在这里建（tauri.conf.json 里 create: false），为了接住「开新窗口」的请求：
            // 邮件正文里的链接（<base target="_blank">）点了会请求新窗口，App 里不开，交给系统默认浏览器。
            // 只放行 http / https，其余（about:、javascript:、file: 等）直接丢掉。
            {
                use tauri_plugin_opener::OpenerExt;
                let handle = app.handle().clone();
                let config = app.config().app.windows.first().cloned().ok_or("tauri.conf.json 里没有窗口配置")?;
                let win = tauri::WebviewWindowBuilder::from_config(app, &config)?
                    .on_new_window(move |url, _| {
                        if is_web_link(&url) {
                            let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                        }
                        tauri::webview::NewWindowResponse::Deny
                    })
                    .build()?;
                // 窗口切回前台时检查匿名活跃周期（未确认说明、关闭开关或已报过时无任何网络请求）。
                win.on_window_event(|event| {
                    if let tauri::WindowEvent::Focused(true) = event {
                        telemetry::spawn_check_active();
                    }
                });
            }
            // 官网的「打开 Wicket」走 wicket:// 链接：只把窗口叫到前面。
            // 链接里的路径和参数一律不读，网页不能借它让邮箱做任何事。
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let handle = app.handle().clone();
                app.deep_link().on_open_url(move |_| {
                    if let Some(window) = handle.webview_windows().values().next() {
                        let _ = window.unminimize();
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                });
            }
            Ok(())
        })
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![pairing::pair_start, pairing::pair_status, pairing::pair_cancel, export_android, mail_notification, run_wicket, capture_qr, reduce_transparency, haptic, mail_keys::mail_focus, mail_keys::mail_page, feedback_capture, save_screenshot, diag_info, telemetry::telemetry_status, telemetry::telemetry_set_enabled, telemetry::telemetry_acknowledge_notice, telemetry::telemetry_ping])
        .run(tauri::generate_context!())
        .expect("启动 Wicket 失败");
}

#[cfg(test)]
mod tests {
    /// 测试用 Base32 编码（不带 padding），密钥原文写在测试里，避免在源码里放一串像凭据的字符。
    fn test_b32(bytes: &[u8]) -> String {
        const ALPHA: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        let (mut out, mut buf, mut bits) = (String::new(), 0u32, 0u32);
        for &b in bytes {
            buf = (buf << 8) | b as u32;
            bits += 8;
            while bits >= 5 {
                bits -= 5;
                out.push(ALPHA[((buf >> bits) & 31) as usize] as char);
            }
        }
        if bits > 0 {
            out.push(ALPHA[((buf << (5 - bits)) & 31) as usize] as char);
        }
        out
    }

    use super::*;
    use std::sync::{Mutex, MutexGuard};

    #[test]
    fn only_web_links_go_to_browser() {
        for (url, ok) in [("https://example.com/sub", true), ("http://click.example.com/x", true), ("about:srcdoc#top", false),
            ("javascript:alert(1)", false), ("file:///etc/passwd", false), ("wicket://open", false)] {
            assert_eq!(is_web_link(&url.parse().unwrap()), ok, "{url}");
        }
    }

    /// 用 fake-wicket 的测试都靠进程级环境变量指定状态文件，并行跑会互相串，这里排队。
    static ENV_LOCK: Mutex<()> = Mutex::new(());
    fn env_lock() -> MutexGuard<'static, ()> {
        ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// 找 CLI 的顺序：WICKET_BIN → App 自带（python3 跑）→ ~/.local/bin/wicket；都没有时报错。
    #[test]
    fn resolves_cli_in_order() {
        let tmp = std::env::temp_dir().join(format!("wicket-resolve-{}", std::process::id()));
        let home = tmp.join("home");
        let bundled = tmp.join("bundle/cli");
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(home.join(".local/bin")).unwrap();
        std::fs::create_dir_all(&bundled).unwrap();
        let python = tmp.join("python3");
        std::fs::write(&python, "").unwrap();

        // 什么都没有
        let err = resolve_cli(None, &home, Some(&bundled), &python).unwrap_err();
        assert!(err.contains("找不到 wicket"), "{err}");
        // 只有 App 自带的：用 python3 跑脚本
        std::fs::write(bundled.join("wicket"), "").unwrap();
        let l = resolve_cli(None, &home, Some(&bundled), &python).unwrap();
        assert_eq!(l.program, python);
        assert_eq!(l.prefix, vec![bundled.join("wicket").into_os_string()]);
        // python3 不在：明确报错
        let err = resolve_cli(None, &home, Some(&bundled), &tmp.join("nope")).unwrap_err();
        assert!(err.contains("xcode-select"), "{err}");
        // 本机另装了一份（可能是旧版）：仍用和界面同版的自带那份
        std::fs::write(home.join(".local/bin/wicket"), "").unwrap();
        let l = resolve_cli(None, &home, Some(&bundled), &python).unwrap();
        assert_eq!(l.program, python);
        assert_eq!(l.prefix, vec![bundled.join("wicket").into_os_string()]);
        // 自带的跑不了（没有 python3，或没打包进来）：退回本机装的
        for l in [resolve_cli(None, &home, Some(&bundled), &tmp.join("nope")), resolve_cli(None, &home, None, &python)] {
            let l = l.unwrap();
            assert_eq!(l.program, home.join(".local/bin/wicket"));
            assert!(l.prefix.is_empty());
        }
        // WICKET_BIN 最优先；空字符串当没设
        let l = resolve_cli(Some("/x/wicket".into()), &home, Some(&bundled), &python).unwrap();
        assert_eq!(l.program, PathBuf::from("/x/wicket"));
        let l = resolve_cli(Some("".into()), &home, Some(&bundled), &python).unwrap();
        assert_eq!(l.program, python);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// 打包进 App 的真 CLI 能用系统 python3 跑起来，并能找到同目录的 wicket-gate / wicket-totp。
    #[test]
    fn bundled_scripts_run_with_system_python() {
        let scripts = concat!(env!("CARGO_MANIFEST_DIR"), "/../../scripts");
        if !Path::new(SYSTEM_PYTHON).exists() {
            return;
        }
        for (args, want) in [(vec!["--help"], "usage"), (vec!["gate", "--help"], "usage"), (vec!["totp", "--help"], "usage"), (vec!["digest", "--help"], "usage"), (vec!["alias", "--help"], "usage")] {
            let out = Command::new(SYSTEM_PYTHON)
                .arg(format!("{scripts}/wicket"))
                .args(&args)
                .env("WICKET_NO_MIGRATE", "1")
                .output()
                .unwrap();
            let text = String::from_utf8_lossy(&out.stdout).to_lowercase() + &String::from_utf8_lossy(&out.stderr).to_lowercase();
            assert!(text.contains(want), "{args:?}: {text}");
        }
    }

    #[test]
    fn rejects_unknown_subcommands() {
        assert!(validate(&[]).is_err());
        assert!(validate(&["folders".into()]).is_err());
        assert!(validate(&["--help".into()]).is_err());
        assert!(validate(&["list".into(), "--json".into()]).is_ok());
        assert!(validate(&["replies".into(), "--json".into()]).is_ok());
        assert!(validate(&["gate".into(), "status".into(), "--json".into()]).is_ok());
        assert!(validate(&["mcp".into()]).is_err());
        assert!(validate(&["account".into(), "add".into(), "--json".into()]).is_ok());
        assert!(validate(&["accounts2".into()]).is_err());
        assert!(validate(&["totp".into(), "codes".into(), "--json".into()]).is_ok());
        assert!(validate(&["totp2".into()]).is_err());
        assert!(validate(&["digest".into(), "config".into(), "--json".into()]).is_ok());
        assert!(validate(&["alias".into(), "status".into(), "--json".into()]).is_ok());
        assert!(validate(&["contacts".into(), "list".into(), "--json".into()]).is_ok());
        assert!(validate(&["contacts2".into()]).is_err());
        assert!(validate(&["migrate".into()]).is_err());
        assert!(validate(&["feedback".into(), "add".into(), "--json".into()]).is_ok());
    }

    #[test]
    fn feedback_shot_lands_where_the_cli_accepts_it() {
        // wicket feedback add 只收系统临时目录里 wicket-feedback-*.png（见 scripts/wicket-feedback）
        let p = temp_shot_path();
        assert_eq!(p.parent(), Some(std::env::temp_dir().as_path()));
        let name = p.file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.starts_with("wicket-feedback-") && name.ends_with(".png"), "{name}");
    }

    /// 本机 Agent 探测：agents 返回 agents / others；接入未装的 Agent 报错，接入 / 断开已装的成功。
    #[test]
    fn gate_agents_connect_disconnect() {
        let _env = env_lock();
        let fake = concat!(env!("CARGO_MANIFEST_DIR"), "/../dev/fake-wicket");
        std::env::set_var("WICKET_BIN", fake);
        std::env::set_var("FAKE_WICKET_DELAY", "0");
        let state = std::env::temp_dir().join(format!("fake-agents-test-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&state);
        std::env::set_var("FAKE_WICKET_GATE_STATE", &state);
        let args = |xs: &[&str]| xs.iter().map(|x| x.to_string()).collect::<Vec<String>>();
        let out = run_blocking(args(&["gate", "agents", "--json"]), None).unwrap();
        assert!(out.contains("\"agents\"") && out.contains("\"others\"") && out.contains("not_installed"), "{out}");
        let out = run_blocking(args(&["gate", "connect", "--agent", "cursor", "--json"]), None).unwrap();
        assert!(out.contains("\"connected\": true"), "{out}");
        let out = run_blocking(args(&["gate", "disconnect", "--agent", "cursor", "--json"]), None).unwrap();
        assert!(out.contains("\"connected\": false"), "{out}");
        let err = run_blocking(args(&["gate", "connect", "--agent", "windsurf", "--json"]), None).unwrap_err();
        assert!(err.starts_with("错误:"), "{err}");
        let _ = std::fs::remove_file(&state);
    }

    #[test]
    fn base64_matches_rfc4648_vectors() {
        let cases = [("", ""), ("f", "Zg=="), ("fo", "Zm8="), ("foo", "Zm9v"), ("foob", "Zm9vYg=="),
            ("fooba", "Zm9vYmE="), ("foobar", "Zm9vYmFy")];
        for (input, want) in cases {
            assert_eq!(base64_encode(input.as_bytes()), want, "{input}");
        }
        assert_eq!(base64_encode(&[0xff, 0xfe, 0x00]), "//4A");
    }

    /// 身份验证器：密钥经 stdin 交给 `totp add`，列表和动态码里都不出现密钥；`bad` 报错且不回显。
    #[test]
    fn totp_add_reads_secret_from_stdin() {
        let _env = env_lock();
        let fake = concat!(env!("CARGO_MANIFEST_DIR"), "/../dev/fake-wicket");
        std::env::set_var("WICKET_BIN", fake);
        std::env::set_var("FAKE_WICKET_DELAY", "0");
        let state = std::env::temp_dir().join(format!("fake-totp-test-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&state);
        std::env::set_var("FAKE_WICKET_TOTP_STATE", &state);
        let args = |xs: &[&str]| xs.iter().map(|x| x.to_string()).collect::<Vec<String>>();

        // RFC 6238 附录 B 的公开测试密钥原文，现场转成 Base32
        let secret = test_b32(b"12345678901234567890");
        let out = run_blocking(args(&["totp", "add", "--json", "--issuer", "Example", "--account", "me"]), Some(format!("{secret}\n")))
            .unwrap();
        assert!(out.contains("\"ok\": true") && out.contains("Example"), "{out}");
        assert!(!out.contains(&secret), "{out}");
        let listed = run_blocking(args(&["totp", "list", "--json"]), None).unwrap();
        assert!(listed.contains("Example") && !listed.contains(&secret), "{listed}");
        let codes = run_blocking(args(&["totp", "codes", "--json"]), None).unwrap();
        assert!(codes.contains("\"expires_at\"") && codes.contains("\"next\""), "{codes}");

        let link = format!("otpauth://totp/Acme:bob?secret={}&issuer=Acme", test_b32(b"abcdefghijklmnopqrst"));
        let out = run_blocking(args(&["totp", "add", "--json"]), Some(link.clone())).unwrap();
        assert!(out.contains("Acme"), "{out}");
        let out = run_blocking(args(&["totp", "add", "--json"]), Some(link.clone())).unwrap();
        assert!(out.contains("\"skipped\"") && out.contains("已经有了"), "{out}");

        let err = run_blocking(args(&["totp", "add", "--json", "--issuer", "X"]), Some("bad\n".into())).unwrap_err();
        assert!(err.starts_with("错误:") && !err.contains("bad"), "{err}");
        let _ = std::fs::remove_file(&state);
    }

    /// 用 dev/fake-wicket 走一遍真实子进程：成功拿 stdout，失败拿 stderr，并确认注入了 WICKET_CHANNELS。
    #[test]
    fn runs_fake_wicket() {
        let _env = env_lock();
        let fake = concat!(env!("CARGO_MANIFEST_DIR"), "/../dev/fake-wicket");
        std::env::set_var("WICKET_BIN", fake);
        std::env::set_var("FAKE_WICKET_DELAY", "0");
        std::env::remove_var("WICKET_CHANNELS");
        let out = run_blocking(vec!["stats".into(), "--json".into()], None).unwrap();
        assert!(out.contains("\"unread\""), "{out}");
        let err = run_blocking(vec!["read".into(), "--json".into(), "--account".into(), "nobody".into(), "--uid".into(), "1".into()], None)
            .unwrap_err();
        assert!(err.starts_with("错误:"), "{err}");
        assert!(run_blocking(vec!["folders".into()], None).is_err());

        // gate：status 返回四块数据；不存在的申请 id 走 stderr
        let state = std::env::temp_dir().join(format!("fake-gate-test-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&state);
        std::env::set_var("FAKE_WICKET_GATE_STATE", &state);
        let out = run_blocking(vec!["gate".into(), "status".into(), "--json".into()], None).unwrap();
        assert!(out.contains("\"requests\"") && out.contains("\"drafts\""), "{out}");
        let err = run_blocking(vec!["gate".into(), "approve".into(), "r_nope".into(), "--json".into()], None).unwrap_err();
        assert!(err.starts_with("错误:"), "{err}");
        let _ = std::fs::remove_file(&state);
    }

    /// 带 stdin 的 `account add`：密码对了成功，`wrong` 失败；错误信息里不能出现密码。
    #[test]
    fn account_add_reads_password_from_stdin() {
        let _env = env_lock();
        let fake = concat!(env!("CARGO_MANIFEST_DIR"), "/../dev/fake-wicket");
        std::env::set_var("WICKET_BIN", fake);
        std::env::set_var("FAKE_WICKET_DELAY", "0");
        std::env::set_var("FAKE_WICKET_LOGIN_DELAY", "0");
        let state = std::env::temp_dir().join(format!("fake-account-test-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&state);
        std::env::set_var("FAKE_WICKET_ACCOUNT_STATE", &state);

        let add = |email: &str| -> Vec<String> {
            ["account", "add", "--json", "--email", email, "--provider", "gmail"].map(String::from).to_vec()
        };
        let out = run_blocking(add("new.box@gmail.com"), Some("abcd efgh ijkl mnop\n".into())).unwrap();
        assert!(out.contains("\"ok\": true") && out.contains("new.box@gmail.com"), "{out}");
        assert!(!out.contains("abcd"), "{out}");
        let listed = run_blocking(vec!["accounts".into(), "--json".into()], None).unwrap();
        assert!(listed.contains("new.box@gmail.com"), "{listed}");

        let err = run_blocking(add("new.box@gmail.com"), Some("wrong\n".into())).unwrap_err();
        assert!(err.starts_with("错误:") && err.contains("应用专用密码"), "{err}");
        assert!(!err.contains("wrong"), "{err}");

        // 没有 stdin 时子进程读到空，应当失败而不是卡住
        let err = run_blocking(add("other@gmail.com"), None).unwrap_err();
        assert!(err.starts_with("错误:"), "{err}");

        let out = run_blocking(
            ["account", "remove", "--json", "--email", "new.box@gmail.com"].map(String::from).to_vec(),
            None,
        )
        .unwrap();
        assert!(out.contains("\"ok\": true"), "{out}");
        let _ = std::fs::remove_file(&state);
    }
}


#[tauri::command]
fn export_android(addresses: Vec<String>) -> Result<(), ()> {
    use std::io::Write;
    let dir = home().join("Downloads");
    let data = serde_json::json!({"format":"wicket-accounts-v1","accounts":addresses});
    for i in 0..1000 {
        let name = if i == 0 {
            "wicket-accounts.json".to_owned()
        } else {
            format!("wicket-accounts-{i}.json")
        };
        let path = dir.join(name);
        let mut options = std::fs::OpenOptions::new();
        options.create_new(true).write(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        match options.open(&path) {
            Ok(mut file) => {
                if file.write_all(data.to_string().as_bytes()).is_err() {
                    let _ = std::fs::remove_file(path);
                    return Err(());
                }
                let _ = Command::new("/usr/bin/open").arg("-R").arg(path).spawn();
                return Ok(());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err(()),
        }
    }
    Err(())
}
