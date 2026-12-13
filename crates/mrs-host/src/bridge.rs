//! The studio's side of the join page (#275): phones that cannot reach this computer, on
//! eduroam or mobile data, open a page on GitHub Pages that reaches the table over WebRTC.
//!
//! A studio surface on this computer (the table) holds the WebRTC peer and opens this socket,
//! `/api/phones/bridge`, from the computer itself. Over it the phones' traffic arrives as the
//! relay protocol's frames (`mrs_relay::protocol`), and the host answers them exactly as it
//! answers a relay: as from the network, GET and HEAD only, and every socket must start with
//! a phone's (or the guide's) `hello`. The bridge only carries bytes; it is not trusted with
//! more than a relay is.
//!
//! The socket's own messages, as text:
//! - host to bridge, first: `{"t":"bridge","page":<join page>,"peer":<PeerJS options>,"id":<peer id>}`,
//!   or `{"t":"off"}` when the join page is turned off, or `{"t":"busy"}` while another surface
//!   is already the bridge. The host closes the socket after `off` and `busy`. `id` is the same
//!   for as long as the host runs (#422): whichever surface carries phones next takes the same
//!   peer, so phones that joined through the controller find the table's bridge by themselves
//!   when the controller closes or sleeps, without scanning again.
//! - host to bridge, later: `{"t":"waiting"}` when another surface asked to be the bridge. A
//!   controller window that is hidden then steps aside, so the table carries the phones.
//! - bridge to host: `{"t":"peer","id":<peer id or null>}` when its peer is (or stops being)
//!   reachable. While it is, the QR code points at the join page.

use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::sync::mpsc;

use crate::AppState;

/// The version of the link between the join page and the bridge. It must equal
/// `LINK_VERSION` in `packages/sdk/src/link.ts` (a test checks), and each version's join page
/// stays published at `/v<N>/`.
pub const LINK_VERSION: u32 = 1;

/// One bridge at a time: a second surface is told the host is busy.
pub struct BridgeSlot {
    taken: AtomicBool,
    /// The join page's peer id for as long as the host runs (#422).
    id: String,
    /// When a surface last found the slot taken, in ms since the host started (0: never).
    waiting: AtomicU64,
    started: std::time::Instant,
}

impl Default for BridgeSlot {
    fn default() -> Self {
        Self { taken: AtomicBool::new(false), id: peer_id(), waiting: AtomicU64::new(0), started: std::time::Instant::now() }
    }
}

impl BridgeSlot {
    fn now(&self) -> u64 {
        self.started.elapsed().as_millis() as u64 + 1
    }
}

/// A PeerJS id nobody else will pick: `mrs-` and 14 letters and digits.
fn peer_id() -> String {
    use std::hash::{BuildHasher, Hasher};
    const ALPHABET: &[u8] = b"abcdefghijkmnpqrstuvwxyz23456789";
    let mut id = String::from("mrs-");
    let mut bits = 0u64;
    for i in 0..14 {
        if i % 6 == 0 {
            bits = std::collections::hash_map::RandomState::new().build_hasher().finish();
        }
        id.push(ALPHABET[(bits % 32) as usize] as char);
        bits /= 32;
    }
    id
}

pub async fn upgrade(ws: WebSocketUpgrade, ConnectInfo(from): ConnectInfo<SocketAddr>, State(state): State<Arc<AppState>>) -> Response {
    // Only a surface on this computer may carry phones in.
    if !from.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_message_size(mrs_relay::protocol::MAX_BODY + 4096).on_upgrade(move |socket| bridge(socket, state))
}

/// The join link for peer `id`: the page, the peer and, when they are not the defaults, the
/// PeerJS options; the path (`/phone?c=…`) follows the `#`.
pub fn join_base(page: &str, id: &str, options: Option<&Value>) -> String {
    let mut base = format!("{page}{}t={}", if page.contains('?') { '&' } else { '?' }, encode(id));
    if let Some(options) = options.filter(|o| !o.is_null()) {
        base.push_str("&s=");
        base.push_str(&encode(&options.to_string()));
    }
    base.push('#');
    base
}

/// PeerJS's own servers (1.5.5's `util.defaultConfig`). PeerJS uses them only when the options
/// name no `config`, so they are written out beside any servers added here.
fn peerjs_ice() -> Vec<Value> {
    vec![
        json!({ "urls": "stun:stun.l.google.com:19302" }),
        json!({ "urls": ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478"], "username": "peerjs", "credential": "peerjsp" }),
    ]
}

/// The addresses of a TURN entry a phone needs (#1187): UDP on 3478 where the network allows
/// it, and TCP on 80 and TLS on 443 where only web ports are open. The rest are left out so
/// the QR code, which carries them, stays easy to scan.
fn wanted(url: &str) -> bool {
    (url.starts_with("turns:") && url.contains(":443")) || url.ends_with(":3478?transport=udp") || url.ends_with(":80?transport=tcp")
}

/// PeerJS options with TURN servers added (#1187): the servers the options already name, or
/// PeerJS's own, and then the TURN entries with the addresses a phone needs.
pub fn with_turn(options: Option<Value>, turn: Option<Vec<Value>>) -> Option<Value> {
    let turn: Vec<Value> = turn
        .unwrap_or_default()
        .into_iter()
        .filter(|server| server.get("username").is_some())
        .map(|mut server| {
            let urls: Vec<String> = crate::sources::urls_of(&server);
            let kept: Vec<String> = urls.iter().filter(|u| wanted(u)).cloned().collect();
            server["urls"] = json!(if kept.is_empty() { urls } else { kept });
            server
        })
        .collect();
    if turn.is_empty() {
        return options;
    }
    let mut options = options.filter(Value::is_object).unwrap_or_else(|| json!({}));
    let mut servers = options["config"]["iceServers"].as_array().cloned().unwrap_or_else(peerjs_ice);
    servers.extend(turn);
    if !options["config"].is_object() {
        options["config"] = json!({});
    }
    options["config"]["iceServers"] = Value::Array(servers);
    Some(options)
}

/// Percent-encodes everything but unreserved characters.
fn encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

async fn bridge(socket: WebSocket, state: Arc<AppState>) {
    let (mut sink, mut source) = socket.split();
    let Some((page, options)) = state.hub.join_page() else {
        let _ = sink.send(Message::Text(json!({ "t": "off" }).to_string().into())).await;
        return;
    };
    // A TURN source on this computer lets phones on strict networks (eduroam) in over 443 (#1187).
    let options = with_turn(options, state.sources.turn_servers().await);
    if state.bridge.taken.swap(true, Ordering::SeqCst) {
        state.bridge.waiting.store(state.bridge.now(), Ordering::SeqCst);
        let _ = sink.send(Message::Text(json!({ "t": "busy" }).to_string().into())).await;
        return;
    }
    struct Release(Arc<AppState>);
    impl Drop for Release {
        fn drop(&mut self) {
            self.0.hub.set_bridge(None);
            self.0.bridge.taken.store(false, Ordering::SeqCst);
        }
    }
    let _release = Release(state.clone());
    state.bridge.waiting.store(0, Ordering::SeqCst);
    let hello = json!({ "t": "bridge", "page": page, "peer": options, "id": state.bridge.id });
    if sink.send(Message::Text(hello.to_string().into())).await.is_err() {
        return;
    }
    let Some(app) = state.links.get().cloned() else { return };
    let port = state.hub.session().port;
    let (frames, incoming) = mpsc::unbounded_channel::<Vec<u8>>();
    let (out, mut outbox) = mpsc::unbounded_channel::<Vec<u8>>();
    let carrying = tokio::spawn(crate::relay::carry(incoming, out, app, port));
    let mut check = tokio::time::interval(std::time::Duration::from_secs(2));
    let mut told = false;
    loop {
        tokio::select! {
            _ = check.tick() => {
                // Another surface asked in the last 10 s: say so once, and the bridge may step aside.
                let asked = state.bridge.waiting.load(Ordering::SeqCst);
                let recent = asked > 0 && state.bridge.now().saturating_sub(asked) < 10_000;
                if recent && !told && sink.send(Message::Text(json!({ "t": "waiting" }).to_string().into())).await.is_err() { break }
                told = recent;
            }
            frame = outbox.recv() => {
                let Some(frame) = frame else { break };
                if sink.send(Message::Binary(frame.into())).await.is_err() { break }
            }
            incoming = source.next() => match incoming {
                Some(Ok(Message::Binary(bytes))) => { let _ = frames.send(bytes.to_vec()); }
                Some(Ok(Message::Text(text))) => {
                    let said: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
                    if said["t"] == "peer" {
                        match said["id"].as_str().filter(|id| valid_peer(id)) {
                            Some(id) => {
                                let base = join_base(&page, id, options.as_ref());
                                tracing::info!("phones join through the join page at {base}");
                                state.hub.set_bridge(Some(base));
                            }
                            None => state.hub.set_bridge(None),
                        }
                    }
                }
                Some(Ok(Message::Close(_))) | Some(Err(_)) | None => break,
                Some(Ok(_)) => {}
            },
        }
    }
    drop(frames);
    carrying.abort();
}

/// A PeerJS id the bridge may announce: letters, digits and dashes, not too long.
fn valid_peer(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The join page on GitHub Pages and the table's bridge are built from the same source,
    /// but a table at a venue may be older than the page: both sides must name the same link.
    #[test]
    fn the_host_and_the_join_page_speak_the_same_link() {
        let link = include_str!("../../../packages/sdk/src/link.ts");
        let line = link.lines().find(|l| l.starts_with("export const LINK_VERSION = ")).expect("LINK_VERSION in link.ts");
        let version: u32 = line.trim_start_matches("export const LINK_VERSION = ").trim_end_matches(';').parse().unwrap();
        assert_eq!(version, LINK_VERSION, "bump both, and keep the old join page published at /v{LINK_VERSION}/");
        let pages = include_str!("../../../.github/workflows/pages.yml");
        assert!(pages.contains(&format!("LINK_VERSION: {LINK_VERSION}")), "pages.yml publishes the join page for this link version");
    }

    #[test]
    fn turn_servers_join_peerjs_own_and_keep_the_web_ports() {
        let cloudflare = vec![
            json!({ "urls": ["stun:stun.cloudflare.com:3478", "stun:stun.cloudflare.com:443"] }),
            json!({ "urls": [
                "turn:turn.cloudflare.com:3478?transport=udp", "turn:turn.cloudflare.com:3478?transport=tcp",
                "turns:turn.cloudflare.com:5349?transport=tcp", "turn:turn.cloudflare.com:443?transport=udp",
                "turn:turn.cloudflare.com:80?transport=tcp", "turns:turn.cloudflare.com:443?transport=tcp"
            ], "username": "u", "credential": "c" }),
        ];
        let options = with_turn(None, Some(cloudflare.clone())).unwrap();
        let servers = options["config"]["iceServers"].as_array().unwrap();
        assert_eq!(servers.len(), 3, "PeerJS's STUN and TURN, then Cloudflare's TURN");
        assert_eq!(servers[0]["urls"], "stun:stun.l.google.com:19302");
        assert_eq!(
            servers[2]["urls"],
            json!([
                "turn:turn.cloudflare.com:3478?transport=udp",
                "turn:turn.cloudflare.com:80?transport=tcp",
                "turns:turn.cloudflare.com:443?transport=tcp"
            ])
        );
        assert_eq!(servers[2]["credential"], "c");
        // Servers someone set themselves stay, and the TURN entry follows them; other options are kept.
        let own = json!({ "host": "peer.example", "config": { "iceServers": [{ "urls": "stun:mine.example:3478" }] } });
        let options = with_turn(Some(own), Some(cloudflare)).unwrap();
        assert_eq!(options["host"], "peer.example");
        assert_eq!(options["config"]["iceServers"].as_array().unwrap().len(), 2);
        // Without TURN, nothing changes.
        assert_eq!(with_turn(None, None), None);
        assert_eq!(with_turn(Some(json!({ "debug": 1 })), Some(vec![])), Some(json!({ "debug": 1 })));
    }

    #[test]
    fn the_join_link_carries_the_peer_and_its_options() {
        assert_eq!(join_base("https://x.github.io/mr-studio/", "mrs-abc123def", None), "https://x.github.io/mr-studio/?t=mrs-abc123def#");
        let options = json!({ "host": "peer.example" });
        assert_eq!(
            join_base("https://x/j/?v=1", "mrs-abc123def", Some(&options)),
            "https://x/j/?v=1&t=mrs-abc123def&s=%7B%22host%22%3A%22peer.example%22%7D#"
        );
        assert!(crate::hub::DEFAULT_JOIN_PAGE.ends_with(&format!("/v{LINK_VERSION}/")));
        assert!(valid_peer("mrs-abc123def") && !valid_peer("short") && !valid_peer("mrs-abc123def#x"));
        let id = peer_id();
        assert!(valid_peer(&id) && id.len() == 18 && id != peer_id(), "{id}");
    }
}
