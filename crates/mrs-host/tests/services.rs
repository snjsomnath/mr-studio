//! Outside compute (#278): the host starts a site's service, forwards to it, keeps its answers,
//! gives the kept answer when the service is gone, and starts it again after a crash.

use std::path::PathBuf;
use std::time::Duration;

use mrs_engine::Backend;
use mrs_host::{HostConfig, RunningHost};
use serde_json::{json, Value};

fn repo() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// A service that answers `/health`, echoes a POST to `/sum` as the sum of its numbers, and
/// exits when asked to `/crash`.
const SERVER: &str = r#"
import json, os, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): print("request", self.path, flush=True)
    def send(self, code, value):
        body = json.dumps(value).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        if self.path == "/health": self.send(200, {"ok": True})
        elif self.path == "/crash": os._exit(3)
        else: self.send(200, {"path": self.path, "mode": os.environ.get("MODE"), "licence": os.environ.get("LICENCE"), "licensee": os.environ.get("LICENSEE")})
    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.path == "/job":
            import uuid
            return self.send(202, {"job": uuid.uuid4().hex})
        self.send(200, {"sum": sum(data["numbers"])})
from http.server import ThreadingHTTPServer
ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
"#;

fn site_with_service(name: &str) -> PathBuf {
    site_with_service_in(&std::env::temp_dir(), name)
}

fn site_with_service_in(root: &std::path::Path, name: &str) -> PathBuf {
    let dir = root.join(format!("mrs-services-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    copy(&repo().join("sites/sample"), &dir);
    std::fs::create_dir_all(dir.join("services/adder")).unwrap();
    std::fs::write(dir.join("services/adder/server.py"), SERVER).unwrap();
    let mut manifest: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("site.json")).unwrap()).unwrap();
    let python = if cfg!(windows) { "python" } else { "python3" };
    manifest["services"] = json!([{
        "id": "adder", "name": "Adder", "health": "/health",
        "run": { "cwd": "services/adder", "command": [python, "server.py", "{port}"], "env": { "MODE": "test-{port}" } }
    }]);
    std::fs::write(dir.join("site.json"), serde_json::to_string_pretty(&manifest).unwrap()).unwrap();
    dir
}

/// `dir` as a path relative to the current directory (`../../tmp/...`), where one can be made.
fn relative_to_here(dir: &std::path::Path) -> PathBuf {
    let here = std::env::current_dir().unwrap();
    let mut common = 0;
    for (a, b) in here.components().zip(dir.components()) {
        if a != b {
            break;
        }
        common += 1;
    }
    if common == 0 {
        return dir.to_path_buf(); // Another drive: no relative path exists.
    }
    let mut out = PathBuf::new();
    for _ in here.components().skip(common) {
        out.push("..");
    }
    for part in dir.components().skip(common) {
        out.push(part);
    }
    out
}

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

async fn start(site_dir: PathBuf) -> RunningHost {
    start_with(site_dir, true).await
}

async fn start_with(site_dir: PathBuf, programs: bool) -> RunningHost {
    start_with_sources(site_dir, programs, mrs_host::Sources::in_memory()).await
}

async fn start_with_sources(site_dir: PathBuf, programs: bool, sources: mrs_host::Sources) -> RunningHost {
    mrs_host::start(HostConfig {
        site_dir,
        layers_dir: repo().join("packages/layers"),
        web_dir: None,
        bind: "127.0.0.1:0".parse().unwrap(),
        backend: Backend::Cpu,
        session: Default::default(),
        sources: std::sync::Arc::new(sources),
        programs,
    })
    .await
    .unwrap()
}

async fn state_of(base: &str) -> String {
    let page: Value = reqwest::get(format!("{base}/api/services")).await.unwrap().json().await.unwrap();
    page["services"][0]["state"].as_str().unwrap_or_default().to_string()
}

async fn until(base: &str, wanted: &str) {
    for _ in 0..600 {
        if state_of(base).await == wanted {
            return;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    panic!("the service never became {wanted}; it is {}", state_of(base).await);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_site_service_is_started_forwarded_kept_and_restarted() {
    let dir = site_with_service("adder");
    let host = start(dir.clone()).await;
    let base = format!("http://{}", host.addr);
    until(&base, "up").await;
    let client = reqwest::Client::new();

    // Forwarded, any method, with the body and the query; the port reached the environment.
    let sum: Value = client
        .post(format!("{base}/api/services/adder/call/sum"))
        .json(&json!({ "numbers": [1, 2, 3.5] }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(sum["sum"], 6.5);
    let echoed: Value =
        client.get(format!("{base}/api/services/adder/call/scenario?year=2022")).send().await.unwrap().json().await.unwrap();
    assert_eq!(echoed["path"], "/scenario?year=2022");
    assert!(echoed["mode"].as_str().unwrap().starts_with("test-"));
    let unknown = client.get(format!("{base}/api/services/nobody/call/x")).send().await.unwrap();
    assert_eq!(unknown.status(), 404);

    // The projector and the editor both run the layer, so the same job request comes twice at
    // once: it is started once, and both get its id.
    let ask = || client.post(format!("{base}/api/services/adder/call/job")).json(&json!({ "days": 2 })).send();
    let (a, b) = tokio::join!(ask(), ask());
    let (a, b): (Value, Value) = (a.unwrap().json().await.unwrap(), b.unwrap().json().await.unwrap());
    assert_eq!(a["job"], b["job"]);
    tokio::time::sleep(Duration::from_millis(2100)).await;
    let c: Value = ask().await.unwrap().json().await.unwrap();
    assert_ne!(a["job"], c["job"], "a later request is a new one");

    // A layer keeps a value of its own, such as a finished job.
    let kept = client.put(format!("{base}/api/services/adder/kept?key=year-2022")).body(r#"{"saving":12}"#).send().await.unwrap();
    assert_eq!(kept.status(), 204);

    // It crashes: the host says so and starts it again; meanwhile the kept answer stands in.
    let _ = client.get(format!("{base}/api/services/adder/call/crash")).send().await;
    let mut down = false;
    for _ in 0..50 {
        let answer =
            client.post(format!("{base}/api/services/adder/call/sum")).json(&json!({ "numbers": [1, 2, 3.5] })).send().await.unwrap();
        if answer.headers().contains_key("x-mrs-cached") {
            assert_eq!(answer.json::<Value>().await.unwrap()["sum"], 6.5);
            down = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(down, "a kept answer stands in while the service is down");
    // A request never asked before has nothing kept.
    let page: Value = reqwest::get(format!("{base}/api/services")).await.unwrap().json().await.unwrap();
    if page["services"][0]["state"] != "up" {
        let fresh = client.post(format!("{base}/api/services/adder/call/sum")).json(&json!({ "numbers": [9] })).send().await.unwrap();
        assert_eq!(fresh.status(), 503);
    }
    until(&base, "up").await;
    let page: Value = reqwest::get(format!("{base}/api/services")).await.unwrap().json().await.unwrap();
    assert_eq!(page["services"][0]["restarts"], 1);
    let log: Value = reqwest::get(format!("{base}/api/services/adder/log")).await.unwrap().json().await.unwrap();
    assert!(log["lines"].as_array().unwrap().iter().any(|l| l.as_str().unwrap().contains("/sum")));

    // What was kept is in the site's hidden folder, which an export leaves out.
    let kept: Value = reqwest::get(format!("{base}/api/services/adder/kept?key=year-2022")).await.unwrap().json().await.unwrap();
    assert_eq!(kept["saving"], 12);
    assert!(dir.join(mrs_host::services::CACHE_DIR).join("adder").is_dir());

    host.shutdown().await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn bad_service_entries_are_reported() {
    let mut site = mrs_site::Site::load(repo().join("sites/sample")).unwrap();
    let service = |value: Value| serde_json::from_value::<mrs_site::Service>(value).unwrap();
    site.manifest.services = vec![
        service(json!({ "id": "a", "url": "ftp://x" })),
        service(json!({ "id": "a", "url": "https://x", "run": { "cwd": "data", "command": ["x"] } })),
        service(json!({ "id": "b", "run": { "cwd": "../elsewhere", "command": [] } })),
        service(json!({ "id": "c", "run": { "cwd": "data", "command": ["python", "x.py"], "venv": "../../venv" }, "health": "ok" })),
    ];
    let problems = site.problems().join("\n");
    for expected in [
        "services.a.url",
        "another service has this id",
        "give either run or url",
        "leaves the site folder",
        "name the program",
        "stays inside",
        "services.c.health",
    ] {
        assert!(problems.contains(expected), "missing '{expected}' in:\n{problems}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_service_with_a_venv_gets_one_made_and_runs_in_it() {
    // Kept beside the build, not in /tmp: from the crate's folder that is `../../target/tmp/...`,
    // which goes wrong when joined twice (from /tmp, extra `..` stop at the root and hide it).
    let dir = site_with_service_in(&PathBuf::from(env!("CARGO_TARGET_TMPDIR")), "venv");
    let mut manifest: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("site.json")).unwrap()).unwrap();
    manifest["services"][0]["run"]["venv"] = json!(".venv");
    manifest["services"][0]["run"]["command"] = json!(["{python}", "server.py", "{port}"]);
    std::fs::write(dir.join("site.json"), manifest.to_string()).unwrap();
    // Given as a relative path, as `mrstudio dev --site chalmers` does (#975): the venv still
    // lands in the service's own folder.
    let relative = relative_to_here(&dir);
    let host = start(relative).await;
    let base = format!("http://{}", host.addr);
    until(&base, "up").await;
    assert!(dir.join("services/adder/.venv").is_dir());
    host.shutdown().await;
    let _ = std::fs::remove_dir_all(&dir);
}

/// #506: a table opened without its programs starts nothing, says so, and still answers
/// from what it kept.
#[tokio::test(flavor = "multi_thread")]
async fn a_table_opened_without_its_programs_starts_nothing() {
    let dir = site_with_service("held");
    let host = start_with(dir.clone(), false).await;
    let base = format!("http://{}", host.addr);
    tokio::time::sleep(Duration::from_millis(500)).await;
    let page: Value = reqwest::get(format!("{base}/api/services")).await.unwrap().json().await.unwrap();
    assert_eq!(page["services"][0]["state"], "held", "{page}");
    assert!(page["services"][0]["message"].as_str().unwrap().contains("not run on this computer"), "{page}");
    let answer = reqwest::get(format!("{base}/api/services/{}/call/anything", page["services"][0]["id"].as_str().unwrap())).await.unwrap();
    let status = answer.status();
    let said: Value = answer.json().await.unwrap();
    assert!(status.is_server_error(), "{status} {said}");
    assert!(said["error"].as_str().unwrap().contains("held"), "{said}");
    host.shutdown().await;
    std::fs::remove_dir_all(&dir).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_recording_keeps_what_a_service_answered_and_its_playback_gives_it_back() {
    // #523: while recording, the host keeps outside answers; playback answers from them and
    // reaches nothing outside (here, no service runs at all).
    let dir = site_with_service("feeds");
    let recordings = dir.with_extension("recordings");
    let host = mrs_host::start(HostConfig {
        site_dir: dir.clone(),
        layers_dir: repo().join("packages/layers"),
        web_dir: None,
        bind: "127.0.0.1:0".parse().unwrap(),
        backend: Backend::Cpu,
        session: mrs_host::SessionOptions { recordings_dir: Some(recordings.clone()), ..Default::default() },
        sources: std::sync::Arc::new(mrs_host::Sources::in_memory()),
        programs: true,
    })
    .await
    .unwrap();
    let base = format!("http://{}", host.addr);
    until(&base, "up").await;
    let hub = &host.state.hub;
    let started = hub.request(mrs_host::Role::Dev, 0, "recording.start", &json!({ "contact": "Test organiser" })).unwrap();
    let id = started["recording"]["id"].as_str().unwrap().to_string();
    let live: Value = reqwest::get(format!("{base}/api/services/adder/call/now?x=1")).await.unwrap().json().await.unwrap();
    tokio::time::sleep(Duration::from_millis(300)).await;
    hub.request(mrs_host::Role::Dev, 0, "recording.stop", &json!({})).unwrap();
    host.shutdown().await;
    let folder = recordings.join(&id);
    assert!(folder.join("feeds.jsonl").is_file(), "the answer was kept");

    let copy = mrs_host::playback_table(&folder, &dir, &dir.with_extension("playback")).unwrap();
    let played = mrs_host::start(HostConfig {
        site_dir: copy.clone(),
        layers_dir: repo().join("packages/layers"),
        web_dir: None,
        bind: "127.0.0.1:0".parse().unwrap(),
        backend: Backend::Cpu,
        session: mrs_host::SessionOptions { playback: Some(folder.clone()), ..Default::default() },
        sources: std::sync::Arc::new(mrs_host::Sources::in_memory()),
        programs: false,
    })
    .await
    .unwrap();
    let base = format!("http://{}", played.addr);
    let again: Value = reqwest::get(format!("{base}/api/services/adder/call/now?x=1")).await.unwrap().json().await.unwrap();
    assert_eq!(again, live, "the same answer, from the recording");
    let missing = reqwest::get(format!("{base}/api/services/adder/call/other")).await.unwrap();
    assert_eq!(missing.status(), 404, "nothing outside is reached");
    played.shutdown().await;
    for d in [dir.clone(), recordings, copy] {
        let _ = std::fs::remove_dir_all(d);
    }
}

/// #972: a service's licence comes from Sources and keys, never from site.json. Missing, the
/// service is not started and says which; saved, it reaches the program's environment.
#[tokio::test(flavor = "multi_thread")]
async fn a_service_gets_its_licence_from_sources_and_keys() {
    let dir = site_with_service("secrets");
    let mut manifest: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("site.json")).unwrap()).unwrap();
    manifest["services"][0]["run"]["secrets"] = json!({ "LICENCE": "solver", "LICENSEE": "solver.user" });
    std::fs::write(dir.join("site.json"), manifest.to_string()).unwrap();
    assert!(!std::fs::read_to_string(dir.join("site.json")).unwrap().contains("s3cret"));

    let host = start_with_sources(dir.clone(), true, mrs_host::Sources::in_memory()).await;
    let base = format!("http://{}", host.addr);
    until(&base, "down").await;
    let page: Value = reqwest::get(format!("{base}/api/services")).await.unwrap().json().await.unwrap();
    assert!(page["services"][0]["message"].as_str().unwrap().contains("'solver' in Sources and keys"), "{page}");
    host.shutdown().await;

    let sources = mrs_host::Sources::in_memory();
    sources
        .save(mrs_host::sources::Change {
            id: Some("solver".into()),
            kind: Some(mrs_host::sources::Kind::Key),
            name: Some("Solver licence".into()),
            user: Some("lab-17".into()),
            secret: Some("s3cret".into()),
            ..Default::default()
        })
        .unwrap();
    let host = start_with_sources(dir.clone(), true, sources).await;
    let base = format!("http://{}", host.addr);
    until(&base, "up").await;
    let echoed: Value = reqwest::get(format!("{base}/api/services/adder/call/env")).await.unwrap().json().await.unwrap();
    assert_eq!((echoed["licence"].as_str(), echoed["licensee"].as_str()), (Some("s3cret"), Some("lab-17")));
    host.shutdown().await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn service_secrets_are_checked() {
    let mut site = mrs_site::Site::load(repo().join("sites/sample")).unwrap();
    let service = |value: Value| serde_json::from_value::<mrs_site::Service>(value).unwrap();
    site.manifest.services = vec![service(json!({ "id": "s", "run": { "cwd": "data", "command": ["x"],
        "env": { "KEY": "x" }, "secrets": { "KEY": "solver", "bad-name": "solver", "OK": "Not An Id" } } }))];
    let problems = site.problems().join("\n");
    for expected in ["secrets.KEY: is also in env", "secrets.bad-name: an environment variable", "secrets.OK: 'Not An Id'"] {
        assert!(problems.contains(expected), "missing '{expected}' in:\n{problems}");
    }
}

/// A service that starts a worker of its own, the way a venv's launcher starts the real Python
/// on Windows. The worker writes a heartbeat file while it lives.
const PARENT: &str = r#"
import subprocess, sys, json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
subprocess.Popen([sys.executable, "-c", "import time\nwhile True:\n    open('heartbeat', 'w').write(str(time.time()))\n    time.sleep(0.1)\n"])
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        body = b'{"ok": true}'
        self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
"#;

#[tokio::test(flavor = "multi_thread")]
async fn stopping_the_table_stops_everything_its_services_started() {
    let dir = site_with_service("tree");
    std::fs::write(dir.join("services/adder/server.py"), PARENT).unwrap();
    let heartbeat = dir.join("services/adder/heartbeat");
    let host = start(dir.clone()).await;
    let base = format!("http://{}", host.addr);
    until(&base, "up").await;
    for _ in 0..100 {
        if heartbeat.exists() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!(heartbeat.exists(), "the worker never started");

    // Something else still holds the table's state, as a background task may: the services
    // stop anyway when the table stops (#999).
    let held = host.state.clone();
    host.shutdown().await;
    tokio::time::sleep(Duration::from_millis(1500)).await;
    let beat = std::fs::read_to_string(&heartbeat).unwrap_or_default();
    tokio::time::sleep(Duration::from_millis(1000)).await;
    assert_eq!(std::fs::read_to_string(&heartbeat).unwrap_or_default(), beat, "the service's worker outlived the table");
    drop(held);
    let _ = std::fs::remove_dir_all(&dir);
}
