//! `mrstudio check` is how the MCP server asks the app's own rules before it writes (#1118).

use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

fn check(text: &str) -> (bool, serde_json::Value) {
    let sample = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sites/sample");
    let mut child = Command::new(env!("CARGO_BIN_EXE_mrstudio"))
        .args(["check", sample.to_str().unwrap(), "--stdin", "--json"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(text.as_bytes()).unwrap();
    let out = child.wait_with_output().unwrap();
    (out.status.success(), serde_json::from_slice(&out.stdout).unwrap())
}

#[test]
fn check_says_what_opening_the_table_would() {
    let text = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sites/sample/site.json")).unwrap();
    let (ok, json) = check(&text);
    assert!(ok, "{json}");
    assert_eq!(json["ok"], true);

    let mut site: serde_json::Value = serde_json::from_str(&text).unwrap();
    site["layers"]["sun-x"] = serde_json::json!({ "package": "sunlight", "settings": { "hour": 12 } });
    let (ok, json) = check(&site.to_string());
    assert!(!ok);
    assert!(json["problems"].as_array().unwrap().iter().any(|p| p.as_str().unwrap().contains("'hour' is a setting of the")), "{json}");

    site["layers"].as_object_mut().unwrap().remove("sun-x");
    site["top"].as_array_mut().unwrap().push(serde_json::json!({ "ref": "teleporter" }));
    let (ok, json) = check(&site.to_string());
    assert!(!ok, "{json}");
}
