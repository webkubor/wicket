//! Single-use, certificate-pinned LAN transfer. The webview never receives credentials.
use ring::{
    digest,
    rand::{SecureRandom, SystemRandom},
};
use rustls::{ServerConfig, ServerConnection, StreamOwned};
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    net::{Ipv4Addr, Shutdown, TcpListener, TcpStream},
    process::{Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use zeroize::Zeroizing;

type ResultAny<T> = Result<T, Box<dyn std::error::Error>>;
type Wire = StreamOwned<ServerConnection, TcpStream>;
const TTL: Duration = Duration::from_secs(120);
struct Session {
    end: Instant,
    phase: Mutex<&'static str>,
    connection: Mutex<Option<TcpStream>>,
}
static CURRENT: Mutex<Option<Arc<Session>>> = Mutex::new(None);

impl Session {
    fn transition(&self, from: &str, to: &'static str) -> bool {
        let mut phase = self.phase.lock().unwrap();
        if *phase != from || Instant::now() >= self.end {
            return false;
        }
        *phase = to;
        true
    }
    fn live(&self) -> bool {
        Instant::now() < self.end && matches!(*self.phase.lock().unwrap(), "waiting" | "confirming")
    }
    fn stop(&self) {
        let mut phase = self.phase.lock().unwrap();
        if *phase != "done" {
            *phase = "failed";
        }
        if let Some(socket) = self.connection.lock().unwrap().take() {
            let _ = socket.shutdown(Shutdown::Both);
        }
    }
}

#[tauri::command]
pub fn pair_status() -> String {
    CURRENT
        .lock()
        .unwrap()
        .as_ref()
        .map_or("idle", |s| *s.phase.lock().unwrap())
        .to_string()
}
#[tauri::command]
pub fn pair_cancel() {
    if let Some(s) = CURRENT.lock().unwrap().take() {
        s.stop();
    }
}

fn eligible(config: &Value, requested: &[String]) -> Vec<String> {
    let mut result = Vec::new();
    for row in config
        .as_array()
        .or_else(|| config["accounts"].as_array())
        .into_iter()
        .flatten()
    {
        let Some(email) = row["email"].as_str() else {
            continue;
        };
        let Some((name, domain)) = email.split_once('@') else {
            continue;
        };
        if email.len() > 254
            || name.is_empty()
            || !name
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"._+-".contains(&b))
        {
            continue;
        }
        if !matches!(domain, "gmail.com" | "qq.com" | "163.com" | "126.com")
            || !requested.iter().any(|a| a.eq_ignore_ascii_case(email))
        {
            continue;
        }
        if row.get("enabled").is_some_and(|v| v != true)
            || row["secret"] != format!("keychain://wicket/{email}")
            // The CLI leaves standard provider defaults out of imap.json.
            || row.get("provider").is_some_and(|v| v != domain.trim_end_matches(".com"))
            || row.get("imap_host").is_some_and(|v| *v != format!("imap.{domain}"))
            || row.get("imap_port").is_some_and(|v| v != 993)
            || row.get("smtp_host").is_some_and(|v| *v != format!("smtp.{domain}"))
            || row.get("smtp_port").is_some_and(|v| v != 465)
        {
            continue;
        }
        if !result.iter().any(|a| a == email) {
            result.push(email.to_string());
        }
    }
    result
}

fn configured(requested: &[String]) -> Vec<String> {
    let file = super::home().join(".config/wicket/imap.json");
    std::fs::read(file)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .map(|config| eligible(&config, requested))
        .unwrap_or_default()
}

fn lan() -> Option<Ipv4Addr> {
    (0..10).find_map(|n| {
        let output = Command::new("/usr/sbin/ipconfig")
            .args(["getifaddr", &format!("en{n}")])
            .output()
            .ok()?;
        let addr: Ipv4Addr = std::str::from_utf8(&output.stdout)
            .ok()?
            .trim()
            .parse()
            .ok()?;
        addr.is_private().then_some(addr)
    })
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

// The Android client supports the ring provider's TLS 1.2/1.3 suites.
#[allow(deprecated)]
fn provider() -> Arc<rustls::crypto::CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

fn certificate(ip: Ipv4Addr) -> ResultAny<(Arc<ServerConfig>, String)> {
    let cert = rcgen::generate_simple_self_signed(vec![ip.to_string()])?;
    server(cert)
}
fn server(cert: rcgen::CertifiedKey) -> ResultAny<(Arc<ServerConfig>, String)> {
    let der = cert.cert.der().clone();
    let pin = hex(digest::digest(&digest::SHA256, &der).as_ref());
    let mut tls = ServerConfig::builder_with_provider(provider())
        .with_safe_default_protocol_versions()?
        .with_no_client_auth()
        .with_single_cert(
            vec![der],
            rustls::pki_types::PrivatePkcs8KeyDer::from(cert.key_pair.serialize_der()).into(),
        )?;
    tls.send_tls13_tickets = 0;
    Ok((Arc::new(tls), pin))
}

#[tauri::command]
pub fn pair_start(addresses: Vec<String>) -> Result<String, String> {
    let emails = configured(&addresses);
    if emails.is_empty() {
        return Err("no_accounts".into());
    }
    if emails.len() > 100 {
        return Err("failed".into());
    }
    let host = lan().ok_or("no_network")?;
    let listener = TcpListener::bind((host, 0)).map_err(|_| "no_network")?;
    listener.set_nonblocking(true).map_err(|_| "failed")?;
    let port = listener.local_addr().map_err(|_| "failed")?.port();
    let (tls, pin) = certificate(host).map_err(|_| "failed")?;
    let mut bytes = [0; 32];
    SystemRandom::new().fill(&mut bytes).map_err(|_| "failed")?;
    let token = hex(&bytes);
    let qr =
        json!({"v":"wicket-pair-1","host":host.to_string(),"pin":pin,"port":port,"token":token})
            .to_string();
    let session = Arc::new(Session {
        end: Instant::now() + TTL,
        phase: Mutex::new("waiting"),
        connection: Mutex::new(None),
    });
    if let Some(old) = CURRENT.lock().unwrap().replace(session.clone()) {
        old.stop();
    }
    let timer = Arc::downgrade(&session);
    thread::spawn(move || {
        while let Some(state) = timer.upgrade() {
            if !state.live() {
                state.stop();
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
    });
    thread::spawn(move || {
        let _ = serve(&session, listener, tls, &token, |code| {
            if !confirm(&session, code, &emails)? || configured(&emails) != emails {
                return Err("denied".into());
            }
            credentials(&session, &emails)
        });
        session.stop();
    });
    Ok(qr)
}

fn line(reader: &mut impl Read, limit: usize) -> ResultAny<Vec<u8>> {
    let mut buf = Vec::new();
    for _ in 0..limit {
        let mut b = [0];
        reader.read_exact(&mut b)?;
        if b[0] == b'\n' {
            return Ok(buf);
        }
        buf.push(b[0]);
    }
    Err("oversize".into())
}

fn serve(
    state: &Session,
    listener: TcpListener,
    tls: Arc<ServerConfig>,
    token: &str,
    authorize: impl FnOnce(&str) -> ResultAny<Zeroizing<Vec<u8>>>,
) -> ResultAny<()> {
    let tcp = loop {
        if !state.live() {
            return Err("expired".into());
        }
        match listener.accept() {
            Ok((client, _)) => break client,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(60))
            }
            Err(e) => return Err(e.into()),
        }
    };
    drop(listener);
    *state.connection.lock().unwrap() = Some(tcp.try_clone()?);
    tcp.set_nonblocking(false)?;
    tcp.set_read_timeout(Some(Duration::from_secs(8)))?;
    tcp.set_write_timeout(Some(Duration::from_secs(5)))?;
    let mut wire = Wire::new(ServerConnection::new(tls)?, tcp);
    let request: Value = serde_json::from_slice(&line(&mut wire, 256)?)?;
    let code = request["code"].as_str().unwrap_or_default();
    if request["token"] != token
        || code.len() != 6
        || !code.bytes().all(|c| c.is_ascii_digit())
        || !state.transition("waiting", "confirming")
    {
        return Err("invalid".into());
    }
    let Ok(bytes) = authorize(code) else {
        wire.write_all(b"{\"error\":\"denied\"}\n")?;
        wire.flush()?;
        return Err("denied".into());
    };
    if !state.live() {
        return Err("cancelled".into());
    }
    wire.write_all(&bytes)?;
    wire.write_all(b"\n")?;
    wire.flush()?;
    wire.sock.set_read_timeout(Some(Duration::from_secs(60)))?;
    if line(&mut wire, 4)? != b"OK" || !state.transition("confirming", "done") {
        return Err("missing receipt".into());
    }
    Ok(())
}

fn run(state: &Session, mut cmd: Command, input: &[u8]) -> ResultAny<Zeroizing<Vec<u8>>> {
    if !state.live() {
        return Err("cancelled".into());
    }
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    if child.stdin.take().unwrap().write_all(input).is_err() {
        let _ = child.kill();
        let _ = child.wait();
        return Err("stdin".into());
    }
    loop {
        if !state.live() {
            let _ = child.kill();
            let _ = child.wait();
            return Err("cancelled".into());
        }
        if let Some(status) = child.try_wait()? {
            if !status.success() {
                return Err("denied".into());
            }
            let mut bytes = Zeroizing::new(Vec::new());
            child
                .stdout
                .take()
                .unwrap()
                .take(1025)
                .read_to_end(&mut bytes)?;
            if bytes.len() > 1024 {
                return Err("oversize".into());
            }
            while bytes.last() == Some(&b'\n') {
                bytes.pop();
            }
            return Ok(bytes);
        }
        thread::sleep(Duration::from_millis(80));
    }
}

fn confirm(state: &Session, code: &str, emails: &[String]) -> ResultAny<bool> {
    // Both code and addresses have already passed a restricted ASCII allowlist.
    let prompt = format!(
        r#"set response to display dialog "核对手机上的六位数字：{code}

仅在数字一致且手机属于你时允许。手机将获得以下邮箱的授权码，可独立收发邮件。移除设备后请到邮箱服务商撤销授权。

{}" with title "Wicket · 连接安卓手机" buttons {{"取消", "允许同步"}} default button "取消" cancel button "取消" with icon caution giving up after 120
if gave up of response then return "no"
if button returned of response is "允许同步" then return "ok"
"#,
        emails.join("\n")
    );
    Ok(*run(state, Command::new("/usr/bin/osascript"), prompt.as_bytes())? == b"ok")
}

fn credentials(state: &Session, emails: &[String]) -> ResultAny<Zeroizing<Vec<u8>>> {
    let mut bytes = Zeroizing::new(Vec::with_capacity(emails.len() * 2048 + 64));
    bytes.extend_from_slice(b"{\"accounts\":[");
    for (i, email) in emails.iter().enumerate() {
        let mut cmd = Command::new("/usr/bin/security");
        cmd.args(["find-generic-password", "-s", "wicket", "-a", email, "-w"]);
        let secret = run(state, cmd, &[])?;
        if secret.is_empty() || !secret.iter().all(u8::is_ascii_graphic) {
            return Err("invalid".into());
        }
        if i > 0 {
            bytes.push(b',')
        }
        bytes.extend_from_slice(b"{\"email\":");
        serde_json::to_writer(&mut *bytes, email)?;
        bytes.extend_from_slice(b",\"password\":");
        serde_json::to_writer(&mut *bytes, std::str::from_utf8(&secret)?)?;
        bytes.push(b'}');
    }
    bytes.extend_from_slice(b"]}");
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    mod checks;
    use super::*;
    #[test]
    #[ignore = "manual Android emulator test, synthetic data only"]
    fn android_loopback() {
        let host = std::env::var("WICKET_TEST_HOST").unwrap_or_else(|_| "10.0.2.2".into());
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let (tls, pin) = certificate(host.parse().unwrap()).unwrap();
        let mut token = [0; 32];
        SystemRandom::new().fill(&mut token).unwrap();
        let token = hex(&token);
        println!(
            "QR={}",
            json!({"v":"wicket-pair-1","host":host,"port":listener.local_addr().unwrap().port(),"pin":pin,"token":token})
        );
        let state = Session {
            end: Instant::now() + TTL,
            phase: Mutex::new("waiting"),
            connection: Mutex::new(None),
        };
        serve(&state, listener, tls, &token, |_| {
            thread::sleep(Duration::from_secs(3));
            let rows: Vec<_> = ["qq.com","gmail.com"].iter().map(|domain| {
                json!({"email":format!("demo-{}@{domain}", &token[..6]),"password":format!("fixture-{}", &token[8..16])})
            }).collect();
            Ok(Zeroizing::new(
                serde_json::to_vec(
                    &json!({"accounts":rows}),
                )
                .unwrap(),
            ))
        })
        .unwrap();
        assert_eq!(*state.phase.lock().unwrap(), "done");
    }
}
