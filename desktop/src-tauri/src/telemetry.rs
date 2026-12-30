//! 桌面端匿名活跃设备统计（仅 `user_active` 事件）。
//!
//! 隐私与口径约束：
//! - 只上报 `user_active`（`period`: `day` / `week` / `month` / `new`），不报功能使用、次数、邮箱、账号数、邮件内容、设备编号或版本以外的环境信息。
//! - 本地只在 `~/.config/wicket/telemetry-active.json`（权限 600）记录上次成功上报的 UTC 日期、ISO 周、UTC 月份及是否报过 `new`，不生成任何设备或用户编号。
//! - 用户偏好存在 `~/.config/wicket/telemetry-prefs.json`（权限 600）：新装和升级用户首次打开时未确认说明前禁止上报；关掉开关或设置 `DO_NOT_TRACK=1` 时立即停报且不写标记。
//! - 收到 HTTP 2xx 才写本地标记；失败不写、下次重试；本地标记读写失败时不发请求（绝不退化成每次都发）；同一时刻只允许一个上报在途。
//! - `CS_TELEMETRY_PROBE=1` 时请求体顶层加 `"is_probe": true`，且不读也不写真实本地标记。

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};

pub const DEFAULT_ENDPOINT: &str = "https://api.webkubor.online/v1/analytics/events";
pub const PROJECT_SLUG: &str = "wicket";
pub const EVENT_USER_ACTIVE: &str = "user_active";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

const PREFS_FILE: &str = "telemetry-prefs.json";
const MARKERS_FILE: &str = "telemetry-active.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TelemetryStatus {
    pub enabled: bool,
    pub notice_acknowledged: bool,
    pub dnt: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct TelemetryPrefs {
    #[serde(default = "default_true")]
    enabled: bool,
    #[serde(default)]
    notice_acknowledged: bool,
}

fn default_true() -> bool {
    true
}

impl Default for TelemetryPrefs {
    fn default() -> Self {
        Self {
            enabled: true,
            notice_acknowledged: false,
        }
    }
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct ActiveMarkers {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_day: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_week: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_month: Option<String>,
    #[serde(default)]
    reported_new: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Period {
    New,
    Day,
    Week,
    Month,
}

impl Period {
    pub fn as_str(self) -> &'static str {
        match self {
            Period::New => "new",
            Period::Day => "day",
            Period::Week => "week",
            Period::Month => "month",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UtcPeriods {
    pub day: String,
    pub week: String,
    pub month: String,
}

#[derive(Serialize)]
struct EventPayload<'a> {
    project: &'a str,
    event_id: String,
    event: &'a str,
    properties: PeriodProps<'a>,
    #[serde(skip_serializing_if = "Option::is_none")]
    is_probe: Option<bool>,
}

#[derive(Serialize)]
struct PeriodProps<'a> {
    period: &'a str,
}

/// Howard Hinnant civil-from-days（UTC 天数 → 年月日），避免额外时间依赖。
fn civil_from_days(z: i64) -> (i32, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = y + if m <= 2 { 1 } else { 0 };
    (y as i32, m as u32, d as u32)
}

fn days_from_civil(y: i32, m: u32, d: u32) -> i64 {
    let y = y as i64 - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = m as u64;
    let d = d as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + (doe as i64) - 719_468
}

/// 按 UTC 时间戳计算 YYYY-MM-DD、ISO 周（YYYY-Www）与 YYYY-MM。
pub fn utc_periods(unix_secs: i64) -> UtcPeriods {
    let days = unix_secs.div_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    // 1970-01-01 为星期四（Mon=0..Sun=6 中的 3）
    let weekday = (days + 3).rem_euclid(7);
    let thursday_days = days + (3 - weekday);
    let (iso_year, _, _) = civil_from_days(thursday_days);
    let thursday_doy = thursday_days - days_from_civil(iso_year, 1, 1);
    let iso_week = (thursday_doy / 7) + 1;
    UtcPeriods {
        day: format!("{year:04}-{month:02}-{day:02}"),
        week: format!("{iso_year:04}-W{iso_week:02}"),
        month: format!("{year:04}-{month:02}"),
    }
}

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// 生成一次性随机 UUID v4（不持久化，仅用于服务端 24 小时去重）。
pub fn new_uuid_v4() -> Result<String, String> {
    let rng = SystemRandom::new();
    let mut b = [0u8; 16];
    rng.fill(&mut b).map_err(|_| "random failed".to_string())?;
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    Ok(format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        b[0], b[1], b[2], b[3],
        b[4], b[5],
        b[6], b[7],
        b[8], b[9],
        b[10], b[11], b[12], b[13], b[14], b[15],
    ))
}

fn ensure_dir_0700(dir: &Path) -> Result<(), String> {
    if !dir.exists() {
        fs::create_dir_all(dir).map_err(|e| format!("create dir: {e}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(dir, fs::Permissions::from_mode(0o700));
        }
    }
    Ok(())
}

/// 原子写 0600 文件：先写同目录临时文件再 rename，避免中途断电或损坏。
fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let dir = path.parent().ok_or_else(|| "missing parent dir".to_string())?;
    ensure_dir_0700(dir)?;
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| format!("serialize: {e}"))?;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("telemetry");
    let nonce = new_uuid_v4().unwrap_or_else(|_| format!("{}", std::process::id()));
    let tmp = dir.join(format!(".{name}.tmp.{nonce}"));
    let mut opts = OpenOptions::new();
    opts.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let write_res = (|| -> Result<(), String> {
        let mut f = opts.open(&tmp).map_err(|e| format!("open tmp: {e}"))?;
        f.write_all(&bytes).map_err(|e| format!("write tmp: {e}"))?;
        f.sync_all().map_err(|e| format!("sync tmp: {e}"))?;
        Ok(())
    })();
    if let Err(e) = write_res {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("rename: {e}"));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

/// 发请求前先确认本地标记目录可写，防止发完 2xx 后写不进磁盘而退化成每次都发。
fn check_markers_writable(path: &Path) -> Result<(), String> {
    let dir = path.parent().ok_or_else(|| "missing parent dir".to_string())?;
    ensure_dir_0700(dir)?;
    if path.is_dir() {
        return Err("markers path is a directory".into());
    }
    let nonce = new_uuid_v4().unwrap_or_else(|_| format!("{}", std::process::id()));
    let probe = dir.join(format!(".telemetry-writecheck.{nonce}"));
    let mut opts = OpenOptions::new();
    opts.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts.open(&probe).map_err(|e| format!("preflight open: {e}"))?;
    let res = f.write_all(b"{}");
    drop(f);
    let _ = fs::remove_file(&probe);
    res.map_err(|e| format!("preflight write: {e}"))
}

fn read_json_or_default<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> Result<T, String> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| format!("parse {}: {e}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(T::default()),
        Err(e) => Err(format!("read {}: {e}", path.display())),
    }
}

fn due_periods(markers: &ActiveMarkers, now: &UtcPeriods) -> Vec<Period> {
    let mut out = Vec::with_capacity(4);
    if !markers.reported_new {
        out.push(Period::New);
    }
    if markers.last_day.as_deref() != Some(now.day.as_str()) {
        out.push(Period::Day);
    }
    if markers.last_week.as_deref() != Some(now.week.as_str()) {
        out.push(Period::Week);
    }
    if markers.last_month.as_deref() != Some(now.month.as_str()) {
        out.push(Period::Month);
    }
    out
}

fn mark_period(markers: &mut ActiveMarkers, period: Period, now: &UtcPeriods) {
    match period {
        Period::New => markers.reported_new = true,
        Period::Day => markers.last_day = Some(now.day.clone()),
        Period::Week => markers.last_week = Some(now.week.clone()),
        Period::Month => markers.last_month = Some(now.month.clone()),
    }
}

fn build_http_client() -> Result<reqwest::Client, String> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .user_agent(format!("Wicket/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("http client: {e}"))
}

struct InFlightGuard(Arc<AtomicBool>);
impl Drop for InFlightGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[derive(Debug, Clone)]
pub struct TelemetryConfig {
    pub config_dir: PathBuf,
    pub endpoint: String,
    pub dnt: bool,
    pub is_probe: bool,
}

impl TelemetryConfig {
    pub fn from_env() -> Self {
        let home = std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("/"));
        let dnt = std::env::var("DO_NOT_TRACK").ok().as_deref() == Some("1");
        let is_probe = std::env::var("CS_TELEMETRY_PROBE").ok().as_deref() == Some("1");
        // 仅在探针模式允许通过环境变量覆盖接收地址，便于本地假服务验收；正常模式固定官方地址。
        let endpoint = if is_probe {
            std::env::var("WICKET_TELEMETRY_ENDPOINT")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| DEFAULT_ENDPOINT.to_string())
        } else {
            DEFAULT_ENDPOINT.to_string()
        };
        Self {
            config_dir: home.join(".config").join("wicket"),
            endpoint,
            dnt,
            is_probe,
        }
    }
}

pub struct TelemetryManager {
    config: TelemetryConfig,
    in_flight: Arc<AtomicBool>,
    prefs_lock: Mutex<()>,
    enabled_live: AtomicBool,
    probe_markers: Mutex<ActiveMarkers>,
}

impl TelemetryManager {
    pub fn new(config: TelemetryConfig) -> Self {
        let initial_enabled = read_json_or_default::<TelemetryPrefs>(&config.config_dir.join(PREFS_FILE))
            .map(|p| p.enabled)
            .unwrap_or(false);
        Self {
            config,
            in_flight: Arc::new(AtomicBool::new(false)),
            prefs_lock: Mutex::new(()),
            enabled_live: AtomicBool::new(initial_enabled),
            probe_markers: Mutex::new(ActiveMarkers::default()),
        }
    }

    fn prefs_path(&self) -> PathBuf {
        self.config.config_dir.join(PREFS_FILE)
    }

    fn markers_path(&self) -> PathBuf {
        self.config.config_dir.join(MARKERS_FILE)
    }

    pub fn status(&self) -> TelemetryStatus {
        let _g = self.prefs_lock.lock().unwrap_or_else(|e| e.into_inner());
        let prefs = read_json_or_default::<TelemetryPrefs>(&self.prefs_path()).unwrap_or(TelemetryPrefs {
            enabled: false,
            notice_acknowledged: false,
        });
        self.enabled_live.store(prefs.enabled, Ordering::SeqCst);
        TelemetryStatus {
            enabled: prefs.enabled && !self.config.dnt,
            notice_acknowledged: prefs.notice_acknowledged,
            dnt: self.config.dnt,
        }
    }

    pub fn set_enabled(&self, enabled: bool) -> Result<TelemetryStatus, String> {
        let _g = self.prefs_lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut prefs = read_json_or_default::<TelemetryPrefs>(&self.prefs_path()).unwrap_or_default();
        prefs.enabled = enabled;
        self.enabled_live.store(enabled, Ordering::SeqCst);
        write_json_atomic(&self.prefs_path(), &prefs)?;
        Ok(TelemetryStatus {
            enabled: prefs.enabled && !self.config.dnt,
            notice_acknowledged: prefs.notice_acknowledged,
            dnt: self.config.dnt,
        })
    }

    pub fn acknowledge_notice(&self, enabled: bool) -> Result<TelemetryStatus, String> {
        let _g = self.prefs_lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut prefs = read_json_or_default::<TelemetryPrefs>(&self.prefs_path()).unwrap_or_default();
        prefs.notice_acknowledged = true;
        prefs.enabled = enabled;
        self.enabled_live.store(enabled, Ordering::SeqCst);
        write_json_atomic(&self.prefs_path(), &prefs)?;
        Ok(TelemetryStatus {
            enabled: prefs.enabled && !self.config.dnt,
            notice_acknowledged: prefs.notice_acknowledged,
            dnt: self.config.dnt,
        })
    }

    /// 检查并上报当前到期周期。返回本次实际成功（2xx）上报的周期列表。
    pub async fn report_active_at(&self, unix_secs: i64) -> Vec<Period> {
        if self.config.dnt {
            return Vec::new();
        }
        // 单飞保护：同一时刻只允许一个上报在途，避免并发重复。
        if self
            .in_flight
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Vec::new();
        }
        let _flight_guard = InFlightGuard(Arc::clone(&self.in_flight));

        let prefs = {
            let _g = self.prefs_lock.lock().unwrap_or_else(|e| e.into_inner());
            match read_json_or_default::<TelemetryPrefs>(&self.prefs_path()) {
                Ok(p) => p,
                Err(_) => return Vec::new(),
            }
        };
        self.enabled_live.store(prefs.enabled, Ordering::SeqCst);
        if !prefs.notice_acknowledged || !prefs.enabled {
            return Vec::new();
        }

        let now = utc_periods(unix_secs);
        let mut markers = if self.config.is_probe {
            self.probe_markers
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone()
        } else {
            // 本地标记读失败时不发人数事件，不能退化成每次都发。
            match read_json_or_default::<ActiveMarkers>(&self.markers_path()) {
                Ok(m) => m,
                Err(_) => return Vec::new(),
            }
        };

        let due = due_periods(&markers, &now);
        if due.is_empty() {
            return Vec::new();
        }

        if !self.config.is_probe && check_markers_writable(&self.markers_path()).is_err() {
            // 本地标记写失败时不发人数事件。
            return Vec::new();
        }

        let client = match build_http_client() {
            Ok(c) => c,
            Err(_) => return Vec::new(),
        };

        let mut sent = Vec::new();
        for period in due {
            // 发送前再查一次实时开关，关掉立即生效。
            if self.config.dnt || !self.enabled_live.load(Ordering::SeqCst) {
                break;
            }
            let event_id = match new_uuid_v4() {
                Ok(id) => id,
                Err(_) => break,
            };
            let payload = EventPayload {
                project: PROJECT_SLUG,
                event_id,
                event: EVENT_USER_ACTIVE,
                properties: PeriodProps {
                    period: period.as_str(),
                },
                is_probe: if self.config.is_probe { Some(true) } else { None },
            };
            let resp = client
                .post(&self.config.endpoint)
                .json(&payload)
                .send()
                .await;
            let ok = match resp {
                Ok(r) => r.status().is_success(),
                Err(_) => false,
            };
            if !ok {
                // 失败不写标记，下次重试；遇到错误立即结束本轮，避免连续撞击。
                break;
            }
            mark_period(&mut markers, period, &now);
            if self.config.is_probe {
                let mut guard = self.probe_markers.lock().unwrap_or_else(|e| e.into_inner());
                *guard = markers.clone();
            } else if write_json_atomic(&self.markers_path(), &markers).is_err() {
                // 写标记失败立即停止后续周期，避免退化成每次都发。
                break;
            }
            sent.push(period);
        }
        sent
    }

    pub async fn report_active_now(&self) -> Vec<Period> {
        self.report_active_at(now_unix_secs()).await
    }
}

static MANAGER: OnceLock<Arc<TelemetryManager>> = OnceLock::new();

pub fn manager() -> Arc<TelemetryManager> {
    Arc::clone(MANAGER.get_or_init(|| Arc::new(TelemetryManager::new(TelemetryConfig::from_env()))))
}

pub fn spawn_check_active() {
    let mgr = manager();
    tauri::async_runtime::spawn(async move {
        let _ = mgr.report_active_now().await;
    });
}

#[tauri::command]
pub fn telemetry_status() -> TelemetryStatus {
    manager().status()
}

#[tauri::command]
pub fn telemetry_set_enabled(enabled: bool) -> Result<TelemetryStatus, String> {
    let mgr = manager();
    let status = mgr.set_enabled(enabled)?;
    if status.enabled && status.notice_acknowledged && !status.dnt {
        spawn_check_active();
    }
    Ok(status)
}

#[tauri::command]
pub fn telemetry_acknowledge_notice(enabled: bool) -> Result<TelemetryStatus, String> {
    let mgr = manager();
    let status = mgr.acknowledge_notice(enabled)?;
    if status.enabled && status.notice_acknowledged && !status.dnt {
        spawn_check_active();
    }
    Ok(status)
}

#[tauri::command]
pub fn telemetry_ping() {
    spawn_check_active();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::thread;

    #[derive(Debug, Clone)]
    struct RecordedReq {
        method: String,
        path: String,
        headers: Vec<(String, String)>,
        body: serde_json::Value,
    }

    struct FakeServer {
        url: String,
        requests: Arc<Mutex<Vec<RecordedReq>>>,
        stop: Arc<AtomicBool>,
        handle: Option<thread::JoinHandle<()>>,
    }

    impl FakeServer {
        fn start(statuses: Vec<u16>, delay: Duration) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").expect("bind fake server");
            listener.set_nonblocking(true).expect("nonblocking");
            let addr = listener.local_addr().unwrap();
            let requests = Arc::new(Mutex::new(Vec::new()));
            let stop = Arc::new(AtomicBool::new(false));
            let queue = Arc::new(Mutex::new(VecDeque::from(statuses)));

            let reqs_c = Arc::clone(&requests);
            let stop_c = Arc::clone(&stop);
            let queue_c = Arc::clone(&queue);

            let handle = thread::spawn(move || {
                while !stop_c.load(Ordering::SeqCst) {
                    match listener.accept() {
                        Ok((mut stream, _)) => {
                            let _ = stream.set_nonblocking(false);
                            let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                            let mut reader = BufReader::new(stream.try_clone().unwrap());
                            let mut req_line = String::new();
                            if reader.read_line(&mut req_line).unwrap_or(0) == 0 {
                                continue;
                            }
                            let mut parts = req_line.split_whitespace();
                            let method = parts.next().unwrap_or("").to_string();
                            let path = parts.next().unwrap_or("").to_string();
                            let mut headers = Vec::new();
                            let mut content_len = 0usize;
                            loop {
                                let mut line = String::new();
                                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                                    break;
                                }
                                let trimmed = line.trim_end_matches(['\r', '\n']);
                                if trimmed.is_empty() {
                                    break;
                                }
                                if let Some((k, v)) = trimmed.split_once(':') {
                                    let kl = k.trim().to_ascii_lowercase();
                                    let vt = v.trim().to_string();
                                    if kl == "content-length" {
                                        content_len = vt.parse().unwrap_or(0);
                                    }
                                    headers.push((kl, vt));
                                }
                            }
                            let mut body_bytes = vec![0u8; content_len];
                            let _ = reader.read_exact(&mut body_bytes);
                            let body: serde_json::Value =
                                serde_json::from_slice(&body_bytes).unwrap_or(serde_json::Value::Null);
                            if !delay.is_zero() {
                                thread::sleep(delay);
                            }
                            reqs_c.lock().unwrap().push(RecordedReq {
                                method,
                                path,
                                headers,
                                body,
                            });
                            let status = queue_c.lock().unwrap().pop_front().unwrap_or(201);
                            let reason = match status {
                                200 => "OK",
                                201 => "Created",
                                400 => "Bad Request",
                                500 => "Internal Server Error",
                                _ => "Status",
                            };
                            let resp_body = if (200..300).contains(&status) {
                                r#"{"ok":true,"duplicate":false}"#
                            } else {
                                r#"{"ok":false}"#
                            };
                            let resp = format!(
                                "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{resp_body}",
                                resp_body.len()
                            );
                            let _ = stream.write_all(resp.as_bytes());
                            let _ = stream.flush();
                        }
                        Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                            thread::sleep(Duration::from_millis(5));
                        }
                        Err(_) => break,
                    }
                }
            });

            Self {
                url: format!("http://{addr}/v1/analytics/events"),
                requests,
                stop,
                handle: Some(handle),
            }
        }

        fn recorded(&self) -> Vec<RecordedReq> {
            self.requests.lock().unwrap().clone()
        }
    }

    impl Drop for FakeServer {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
            if let Some(h) = self.handle.take() {
                let _ = h.join();
            }
        }
    }

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(tag: &str) -> Self {
            let nonce = new_uuid_v4().unwrap();
            let p = std::env::temp_dir().join(format!("wicket-telemetry-{tag}-{nonce}"));
            fs::create_dir_all(&p).unwrap();
            Self(p)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o700));
            }
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn ts(year: i32, month: u32, day: u32, hour: u32, min: u32, sec: u32) -> i64 {
        days_from_civil(year, month, day) * 86_400 + (hour as i64) * 3600 + (min as i64) * 60 + sec as i64
    }

    #[test]
    fn utc_periods_and_iso_week_boundaries() {
        // 2026-12-30 (Wed) -> 2026-W53
        assert_eq!(
            utc_periods(ts(2026, 12, 30, 10, 15, 0)),
            UtcPeriods {
                day: "2026-12-30".into(),
                week: "2026-W53".into(),
                month: "2026-12".into(),
            }
        );
        // 2027-01-01 (Fri) 仍属 2026-W53，但月份和日期已跨年
        assert_eq!(
            utc_periods(ts(2027, 1, 1, 0, 0, 0)),
            UtcPeriods {
                day: "2027-01-01".into(),
                week: "2026-W53".into(),
                month: "2027-01".into(),
            }
        );
        // 2027-01-04 (Mon) 进入 2027-W01
        assert_eq!(
            utc_periods(ts(2027, 1, 4, 0, 0, 0)),
            UtcPeriods {
                day: "2027-01-04".into(),
                week: "2027-W01".into(),
                month: "2027-01".into(),
            }
        );
        // 2025-12-29 (Mon) 属 2026-W01
        assert_eq!(
            utc_periods(ts(2025, 12, 29, 23, 59, 59)),
            UtcPeriods {
                day: "2025-12-29".into(),
                week: "2026-W01".into(),
                month: "2025-12".into(),
            }
        );
        // 闰年 2024-02-29
        assert_eq!(
            utc_periods(ts(2024, 2, 29, 12, 0, 0)),
            UtcPeriods {
                day: "2024-02-29".into(),
                week: "2024-W09".into(),
                month: "2024-02".into(),
            }
        );
    }

    #[test]
    fn uuid_v4_format_and_uniqueness() {
        let a = new_uuid_v4().unwrap();
        let b = new_uuid_v4().unwrap();
        assert_ne!(a, b);
        assert_eq!(a.len(), 36);
        let parts: Vec<&str> = a.split('-').collect();
        assert_eq!(parts.len(), 5);
        assert_eq!(parts[0].len(), 8);
        assert_eq!(parts[1].len(), 4);
        assert_eq!(parts[2].len(), 4);
        assert!(parts[2].starts_with('4'));
        assert_eq!(parts[3].len(), 4);
        assert!(matches!(parts[3].chars().next(), Some('8' | '9' | 'a' | 'b')));
        assert_eq!(parts[4].len(), 12);
    }

    #[test]
    fn blocks_before_notice_and_sends_exact_minimal_payload_after_ack() {
        let dir = TempDir::new("notice-gate");
        let server = FakeServer::start(vec![201; 8], Duration::ZERO);
        let mgr = TelemetryManager::new(TelemetryConfig {
            config_dir: dir.0.clone(),
            endpoint: server.url.clone(),
            dnt: false,
            is_probe: false,
        });

        let t0 = ts(2026, 12, 30, 10, 0, 0);
        // 新装/升级首次打开，未确认说明前禁止上报
        assert!(!mgr.status().notice_acknowledged);
        let sent = tauri::async_runtime::block_on(mgr.report_active_at(t0));
        assert!(sent.is_empty());
        assert!(server.recorded().is_empty());
        assert!(!dir.0.join(MARKERS_FILE).exists());

        // 用户在说明里直接关掉统计：不发任何请求，不写标记
        let st = mgr.acknowledge_notice(false).unwrap();
        assert!(st.notice_acknowledged && !st.enabled);
        let sent = tauri::async_runtime::block_on(mgr.report_active_at(t0));
        assert!(sent.is_empty());
        assert!(server.recorded().is_empty());
        assert!(!dir.0.join(MARKERS_FILE).exists());

        // 用户后来重新打开开关：允许第一次上报，发齐 new / day / week / month
        let st = mgr.set_enabled(true).unwrap();
        assert!(st.enabled);
        let sent = tauri::async_runtime::block_on(mgr.report_active_at(t0));
        assert_eq!(sent, vec![Period::New, Period::Day, Period::Week, Period::Month]);

        let reqs = server.recorded();
        assert_eq!(reqs.len(), 4);
        let mut ids = std::collections::HashSet::new();
        for (req, expected_period) in reqs.iter().zip(["new", "day", "week", "month"]) {
            assert_eq!(req.method, "POST");
            assert_eq!(req.path, "/v1/analytics/events");
            // 不能带 Origin；User-Agent 只含应用名与版本
            assert!(!req.headers.iter().any(|(k, _)| k == "origin"));
            let ua = req
                .headers
                .iter()
                .find(|(k, _)| k == "user-agent")
                .map(|(_, v)| v.as_str())
                .unwrap_or("");
            assert_eq!(ua, format!("Wicket/{}", env!("CARGO_PKG_VERSION")));

            let obj = req.body.as_object().expect("json object");
            let mut keys: Vec<&str> = obj.keys().map(String::as_str).collect();
            keys.sort();
            assert_eq!(keys, vec!["event", "event_id", "project", "properties"]);
            assert_eq!(obj["project"], "wicket");
            assert_eq!(obj["event"], "user_active");
            let eid = obj["event_id"].as_str().unwrap();
            assert!(ids.insert(eid.to_string()), "event_id must be unique per request");
            let props = obj["properties"].as_object().unwrap();
            assert_eq!(props.len(), 1);
            assert_eq!(props["period"], expected_period);
        }
    }

    #[test]
    fn same_day_dedup_and_cross_day_week_month() {
        let dir = TempDir::new("periods");
        let server = FakeServer::start(vec![201; 20], Duration::ZERO);
        let mgr = TelemetryManager::new(TelemetryConfig {
            config_dir: dir.0.clone(),
            endpoint: server.url.clone(),
            dnt: false,
            is_probe: false,
        });
        mgr.acknowledge_notice(true).unwrap();

        // 2026-12-30（周三，2026-W53）首次打开 -> new, day, week, month
        let sent1 = tauri::async_runtime::block_on(mgr.report_active_at(ts(2026, 12, 30, 8, 0, 0)));
        assert_eq!(sent1, vec![Period::New, Period::Day, Period::Week, Period::Month]);

        // 同一天再次打开 / 切回前台 -> 不重复上报
        let sent2 = tauri::async_runtime::block_on(mgr.report_active_at(ts(2026, 12, 30, 23, 59, 0)));
        assert!(sent2.is_empty());

        // 跨天（2026-12-31 周四，同周同月）-> 只补 day
        let sent3 = tauri::async_runtime::block_on(mgr.report_active_at(ts(2026, 12, 31, 0, 1, 0)));
        assert_eq!(sent3, vec![Period::Day]);

        // 跨月（2027-01-01 周五，仍属 2026-W53）-> 补 day + month
        let sent4 = tauri::async_runtime::block_on(mgr.report_active_at(ts(2027, 1, 1, 9, 0, 0)));
        assert_eq!(sent4, vec![Period::Day, Period::Month]);

        // 跨周（2027-01-04 周一，进入 2027-W01，同月）-> 补 day + week
        let sent5 = tauri::async_runtime::block_on(mgr.report_active_at(ts(2027, 1, 4, 9, 0, 0)));
        assert_eq!(sent5, vec![Period::Day, Period::Week]);

        // 跨月又跨周（2027-02-01 周一，2027-W05）-> 补 day + week + month，绝不再报 new
        let sent6 = tauri::async_runtime::block_on(mgr.report_active_at(ts(2027, 2, 1, 9, 0, 0)));
        assert_eq!(sent6, vec![Period::Day, Period::Week, Period::Month]);

        assert_eq!(server.recorded().len(), 4 + 1 + 2 + 2 + 3);
    }

    #[test]
    fn retry_after_failure_and_partial_success() {
        let dir = TempDir::new("retry");
        // 第 1 次 500 失败；第 2 次 new=201, day=500；第 3 次 day/week/month 全 201
        let server = FakeServer::start(vec![500, 201, 500, 201, 201, 201], Duration::ZERO);
        let mgr = TelemetryManager::new(TelemetryConfig {
            config_dir: dir.0.clone(),
            endpoint: server.url.clone(),
            dnt: false,
            is_probe: false,
        });
        mgr.acknowledge_notice(true).unwrap();

        let t0 = ts(2026, 12, 30, 10, 0, 0);
        // 首次 500：不写标记
        assert!(tauri::async_runtime::block_on(mgr.report_active_at(t0)).is_empty());
        assert!(!dir.0.join(MARKERS_FILE).exists());

        // 第二次：new 成功写盘，day 失败停止
        assert_eq!(tauri::async_runtime::block_on(mgr.report_active_at(t0)), vec![Period::New]);
        let saved: ActiveMarkers = read_json_or_default(&dir.0.join(MARKERS_FILE)).unwrap();
        assert!(saved.reported_new);
        assert!(saved.last_day.is_none());

        // 第三次：只补未成功的 day / week / month，不再重发 new
        assert_eq!(
            tauri::async_runtime::block_on(mgr.report_active_at(t0)),
            vec![Period::Day, Period::Week, Period::Month]
        );
        // 第四次：全已标记，不再发
        assert!(tauri::async_runtime::block_on(mgr.report_active_at(t0)).is_empty());
    }

    #[test]
    fn dnt_and_disabled_send_nothing() {
        let dir = TempDir::new("dnt");
        let server = FakeServer::start(vec![201; 8], Duration::ZERO);
        let mgr = TelemetryManager::new(TelemetryConfig {
            config_dir: dir.0.clone(),
            endpoint: server.url.clone(),
            dnt: true,
            is_probe: false,
        });
        mgr.acknowledge_notice(true).unwrap();
        assert!(mgr.status().dnt);
        assert!(!mgr.status().enabled);

        let sent = tauri::async_runtime::block_on(mgr.report_active_at(ts(2026, 12, 30, 10, 0, 0)));
        assert!(sent.is_empty());
        assert!(server.recorded().is_empty());
        assert!(!dir.0.join(MARKERS_FILE).exists());
    }

    #[test]
    fn probe_mode_adds_is_probe_and_does_not_read_or_write_real_markers() {
        let dir = TempDir::new("probe");
        let server = FakeServer::start(vec![201; 20], Duration::ZERO);
        let t0 = ts(2026, 12, 30, 10, 0, 0);

        // 场景 A：磁盘还没有真实标记，先跑探针 -> 发带 is_probe: true，且不落真实标记
        let probe_mgr = TelemetryManager::new(TelemetryConfig {
            config_dir: dir.0.clone(),
            endpoint: server.url.clone(),
            dnt: false,
            is_probe: true,
        });
        probe_mgr.acknowledge_notice(true).unwrap();
        let sent_probe = tauri::async_runtime::block_on(probe_mgr.report_active_at(t0));
        assert_eq!(sent_probe, vec![Period::New, Period::Day, Period::Week, Period::Month]);
        assert!(!dir.0.join(MARKERS_FILE).exists(), "probe must not create real marker file");
        for req in server.recorded() {
            assert_eq!(req.body["is_probe"], serde_json::json!(true));
        }

        // 紧接着正常模式跑 -> 因为探针未写真实标记，正常模式仍发 4 条且不含 is_probe
        let normal_mgr = TelemetryManager::new(TelemetryConfig {
            config_dir: dir.0.clone(),
            endpoint: server.url.clone(),
            dnt: false,
            is_probe: false,
        });
        let sent_normal = tauri::async_runtime::block_on(normal_mgr.report_active_at(t0));
        assert_eq!(sent_normal, vec![Period::New, Period::Day, Period::Week, Period::Month]);
        let normal_reqs = &server.recorded()[4..8];
        for req in normal_reqs {
            assert!(req.body.get("is_probe").is_none());
        }
        let marker_snapshot = fs::read_to_string(dir.0.join(MARKERS_FILE)).unwrap();

        // 场景 B：磁盘已有今日真实标记，再起探针实例 -> 仍会发探针事件（不读真实标记），且磁盘真实标记不变
        let probe_mgr2 = TelemetryManager::new(TelemetryConfig {
            config_dir: dir.0.clone(),
            endpoint: server.url.clone(),
            dnt: false,
            is_probe: true,
        });
        let sent_probe2 = tauri::async_runtime::block_on(probe_mgr2.report_active_at(t0));
        assert_eq!(sent_probe2, vec![Period::New, Period::Day, Period::Week, Period::Month]);
        assert_eq!(fs::read_to_string(dir.0.join(MARKERS_FILE)).unwrap(), marker_snapshot);
    }

    #[test]
    fn marker_read_or_write_failure_never_sends() {
        let t0 = ts(2026, 12, 30, 10, 0, 0);

        // 1. 损坏的标记 JSON（读失败）
        let dir1 = TempDir::new("corrupt-read");
        let server1 = FakeServer::start(vec![201; 4], Duration::ZERO);
        let mgr1 = TelemetryManager::new(TelemetryConfig {
            config_dir: dir1.0.clone(),
            endpoint: server1.url.clone(),
            dnt: false,
            is_probe: false,
        });
        mgr1.acknowledge_notice(true).unwrap();
        fs::write(dir1.0.join(MARKERS_FILE), b"{not valid json").unwrap();
        assert!(tauri::async_runtime::block_on(mgr1.report_active_at(t0)).is_empty());
        assert!(server1.recorded().is_empty());

        // 2. 标记路径是目录（读失败）
        let dir2 = TempDir::new("dir-as-file");
        let server2 = FakeServer::start(vec![201; 4], Duration::ZERO);
        let mgr2 = TelemetryManager::new(TelemetryConfig {
            config_dir: dir2.0.clone(),
            endpoint: server2.url.clone(),
            dnt: false,
            is_probe: false,
        });
        mgr2.acknowledge_notice(true).unwrap();
        fs::create_dir(dir2.0.join(MARKERS_FILE)).unwrap();
        assert!(tauri::async_runtime::block_on(mgr2.report_active_at(t0)).is_empty());
        assert!(server2.recorded().is_empty());

        // 3. 配置目录只读（写失败）-> 预检直接拦截，0 请求发出
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let dir3 = TempDir::new("readonly-dir");
            let server3 = FakeServer::start(vec![201; 4], Duration::ZERO);
            let mgr3 = TelemetryManager::new(TelemetryConfig {
                config_dir: dir3.0.clone(),
                endpoint: server3.url.clone(),
                dnt: false,
                is_probe: false,
            });
            mgr3.acknowledge_notice(true).unwrap();
            // 仅在非 root 用户下只读权限才生效（CI 容器有时是 root）
            fs::set_permissions(&dir3.0, fs::Permissions::from_mode(0o500)).unwrap();
            let actually_readonly = fs::File::create(dir3.0.join(".root-check")).is_err();
            let _ = fs::remove_file(dir3.0.join(".root-check"));
            if actually_readonly {
                assert!(tauri::async_runtime::block_on(mgr3.report_active_at(t0)).is_empty());
                assert!(server3.recorded().is_empty());
            }
            fs::set_permissions(&dir3.0, fs::Permissions::from_mode(0o700)).unwrap();
        }
    }

    #[test]
    fn single_flight_prevents_concurrent_duplicates() {
        let dir = TempDir::new("single-flight");
        let server = FakeServer::start(vec![201; 16], Duration::from_millis(80));
        let mgr = Arc::new(TelemetryManager::new(TelemetryConfig {
            config_dir: dir.0.clone(),
            endpoint: server.url.clone(),
            dnt: false,
            is_probe: false,
        }));
        mgr.acknowledge_notice(true).unwrap();

        let t0 = ts(2026, 12, 30, 10, 0, 0);
        let m1 = Arc::clone(&mgr);
        let m2 = Arc::clone(&mgr);
        let (r1, r2) = tauri::async_runtime::block_on(async move {
            let h1 = tauri::async_runtime::spawn(async move { m1.report_active_at(t0).await });
            let h2 = tauri::async_runtime::spawn(async move { m2.report_active_at(t0).await });
            (h1.await.unwrap(), h2.await.unwrap())
        });
        // 两个并发调用里只有一个真正发送，另一个被单飞门禁跳过
        assert_eq!(r1.len() + r2.len(), 4);
        assert!(r1.is_empty() || r2.is_empty());
        assert_eq!(server.recorded().len(), 4);
    }
}
