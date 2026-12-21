use super::*;
use rustls::{ClientConfig, ClientConnection, RootCertStore};

#[test]
fn local_enabled_only() {
    let domain = "gmail.com";
    let email = format!("sample@{domain}");
    let requested = vec![email.clone()];
    let row = json!({"email":email,"enabled":true,"secret":format!("keychain://wicket/{email}"),
        "provider":"gmail","imap_host":format!("imap.{domain}"),"imap_port":993});
    let defaults =
        json!({"email":email,"provider":"gmail","secret":format!("keychain://wicket/{email}")});
    assert_eq!(
        eligible(&json!({"accounts":[defaults]}), &requested),
        requested
    );
    let file = json!({"accounts":[row,row]});
    assert_eq!(eligible(&file, &requested), requested);
    assert!(eligible(&file, &[]).is_empty());
    for (key, value) in [
        ("enabled", json!(false)),
        ("secret", json!("keychain://wicket/other")),
        ("provider", json!("163")),
        ("imap_host", json!("example.invalid")),
        ("imap_port", json!(143)),
        ("smtp_host", json!("example.invalid")),
        ("smtp_port", json!(25)),
    ] {
        let mut bad = row.clone();
        bad[key] = value;
        assert!(eligible(&json!([bad]), &requested).is_empty());
    }
}

#[test]
fn handshake_requires_token_permission_and_receipt() {
    for mode in [
        "success",
        "denied",
        "invalid",
        "wrong_code",
        "missing_receipt",
        "cancelled",
    ] {
        let host = Ipv4Addr::LOCALHOST;
        let listener = TcpListener::bind((host, 0)).unwrap();
        let addr = listener.local_addr().unwrap();
        let key = rcgen::generate_simple_self_signed(vec![format!("{host}")]).unwrap();
        let mut roots = RootCertStore::empty();
        roots.add(key.cert.der().clone()).unwrap();
        let (tls, _) = server(key).unwrap();
        let handle = thread::spawn(move || {
            let config = ClientConfig::builder_with_provider(provider())
                .with_safe_default_protocol_versions()
                .unwrap()
                .with_root_certificates(roots)
                .with_no_client_auth();
            let stream = TcpStream::connect(addr).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let mut client = StreamOwned::new(
                ClientConnection::new(Arc::new(config), host.into()).unwrap(),
                stream,
            );
            let request = json!({"token":if mode=="invalid"{"bad"}else{"test"},"code":if mode=="wrong_code"{"a00000"}else{"012345"}});
            writeln!(client, "{request}").unwrap();
            client.flush().unwrap();
            let result = line(&mut client, 256);
            match mode {
                "invalid" | "wrong_code" | "cancelled" => assert!(result.is_err()),
                "denied" => assert_eq!(result.unwrap(), br#"{"error":"denied"}"#),
                _ => {
                    assert_eq!(result.unwrap(), br#"{"accounts":[]}"#);
                    if mode == "success" {
                        client.write_all(b"OK\n").unwrap();
                        client.flush().unwrap();
                    }
                }
            }
        });
        let state = Session {
            end: Instant::now() + TTL,
            phase: Mutex::new("waiting"),
            connection: Mutex::new(None),
        };
        let result = serve(&state, listener, tls, "test", |code| {
            assert!(!matches!(mode, "invalid" | "wrong_code"));
            assert_eq!(code, "012345");
            if mode == "denied" {
                return Err("denied".into());
            }
            if mode == "cancelled" {
                state.stop()
            }
            Ok(Zeroizing::new(br#"{"accounts":[]}"#.to_vec()))
        });
        state.stop();
        assert_eq!(result.is_ok(), mode == "success");
        assert!(!state.transition("waiting", "confirming"));
        handle.join().unwrap();
    }
}
