//! A computer with a web proxy set (HTTP_PROXY, ALL_PROXY, as on many managed PCs) must still
//! reach the table's own services on 127.0.0.1: the host talks to them directly (#993).
//! A file of its own, because it sets the proxy for the whole test process.

use std::path::PathBuf;
use std::time::Duration;

use mrs_engine::Backend;
use mrs_host::HostConfig;
use serde_json::{json, Value};

fn repo() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

const SERVER: &str = r#"
import json, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        body = json.dumps({"ok": True, "path": self.path}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
"#;

fn copy(from: &std::path::Path, to: &std::path::Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        if entry.file_name() == ".mrstudio" {
            continue;
        }
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy(&entry.path(), &target);
        } else {
            std::fs::copy(entry.path(), target).unwrap();
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_proxy_set_on_the_computer_does_not_come_between_the_host_and_its_services() {
    // Nothing listens on port 9, so anything sent through this proxy fails.
    for name in ["HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"] {
        std::env::set_var(name, "http://127.0.0.1:9");
    }
    for name in ["NO_PROXY", "no_proxy"] {
        std::env::remove_var(name);
    }

    let dir = std::env::temp_dir().join(format!("mrs-service-proxy-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    copy(&repo().join("sites/sample"), &dir);
    std::fs::create_dir_all(dir.join("services/echo")).unwrap();
    std::fs::write(dir.join("services/echo/server.py"), SERVER).unwrap();
    let mut manifest: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("site.json")).unwrap()).unwrap();
    let python = if cfg!(windows) { "python" } else { "python3" };
    manifest["services"] = json!([{
        "id": "echo", "name": "Echo", "health": "/health",
        "run": { "cwd": "services/echo", "command": [python, "server.py", "{port}"] }
    }]);
    std::fs::write(dir.join("site.json"), serde_json::to_string_pretty(&manifest).unwrap()).unwrap();

    let host = mrs_host::start(HostConfig {
        site_dir: dir.clone(),
        layers_dir: repo().join("packages/layers"),
        web_dir: None,
        bind: "127.0.0.1:0".parse().unwrap(),
        backend: Backend::Cpu,
        session: Default::default(),
        sources: std::sync::Arc::new(mrs_host::Sources::in_memory()),
        programs: true,
    })
    .await
    .unwrap();
    let base = format!("http://{}", host.addr);
    // The test's own client goes direct; only the host's clients are on trial.
    let client = reqwest::Client::builder().no_proxy().build().unwrap();

    let mut state = String::new();
    for _ in 0..300 {
        let page: Value = client.get(format!("{base}/api/services")).send().await.unwrap().json().await.unwrap();
        state = page["services"][0]["state"].as_str().unwrap_or_default().to_string();
        if state == "up" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(state, "up", "the host's health check went through the proxy");

    let answer = client.get(format!("{base}/api/services/echo/call/hello")).send().await.unwrap();
    assert_eq!(answer.status(), 200, "the host's forward went through the proxy");
    let answer: Value = answer.json().await.unwrap();
    assert_eq!(answer["path"], "/hello");

    host.shutdown().await;
    let _ = std::fs::remove_dir_all(&dir);
}
