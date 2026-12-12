//! `mrstudio table` edits a table with the editor's own requests (#1143): what a shell agent runs
//! and what the MCP server calls.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// A copy of the sample table to change.
fn table(name: &str) -> PathBuf {
    let sample = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sites/sample");
    let dir = std::env::temp_dir().join(format!("mrs-cli-table-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(dir.join("data")).unwrap();
    std::fs::copy(sample.join("site.json"), dir.join("site.json")).unwrap();
    // The data files are checked to exist; they are not read by an edit.
    fn copy(from: &Path, to: &Path) {
        std::fs::create_dir_all(to).unwrap();
        for entry in std::fs::read_dir(from).unwrap().flatten() {
            let target = to.join(entry.file_name());
            if entry.path().is_dir() {
                copy(&entry.path(), &target);
            } else {
                std::fs::copy(entry.path(), target).unwrap();
            }
        }
    }
    copy(&sample.join("data"), &dir.join("data"));
    dir
}

fn run(dir: &Path, args: &[&str], stdin: Option<&str>) -> (bool, serde_json::Value) {
    let layers = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/layers");
    let mut command = Command::new(env!("CARGO_BIN_EXE_mrstudio"));
    command.arg("table").arg(args[0]).arg(dir).args(&args[1..]).arg("--json").stdout(Stdio::piped()).stdin(Stdio::piped());
    if args[0] == "edit" {
        command.arg("--layers").arg(layers);
    }
    let mut child = command.spawn().unwrap();
    child.stdin.take().unwrap().write_all(stdin.unwrap_or("").as_bytes()).unwrap();
    let out = child.wait_with_output().unwrap();
    (out.status.success(), serde_json::from_slice(&out.stdout).unwrap_or_else(|e| panic!("{e}: {}", String::from_utf8_lossy(&out.stdout))))
}

fn site(dir: &Path) -> serde_json::Value {
    serde_json::from_str(&std::fs::read_to_string(dir.join("site.json")).unwrap()).unwrap()
}

#[test]
fn show_lists_the_things_and_where_each_sits() {
    let dir = table("show");
    let (ok, json) = run(&dir, &["show"], None);
    assert!(ok, "{json}");
    assert_eq!(json["name"], "Sample district");
    assert_eq!(json["layers"]["trees"]["places"][0]["in"], "at_rest");
    assert_eq!(json["layers"]["wind"]["places"][0], serde_json::json!({ "in": "top", "index": 0 }));
    assert_eq!(json["problems"], serde_json::json!([]));
}

#[test]
fn edit_makes_several_requests_as_one_checked_change() {
    let dir = table("edit");
    let before = std::fs::read_to_string(dir.join("site.json")).unwrap();

    // Standard input takes a list: all or nothing.
    let requests = r#"[
        { "method": "layer.duplicate", "params": { "layer": "trees" } },
        { "method": "group.make", "params": { "kind": "set", "members": ["wind", "trees"], "id": "windy" } },
        { "method": "place.set", "params": { "at": { "in": "top", "index": 1 }, "patch": { "labels": ["Climate"] } } },
        { "method": "label.update", "params": { "name": "Climate", "side": "left" } }
    ]"#;
    let (ok, json) = run(&dir, &["edit", "--dry-run"], Some(requests));
    assert!(ok, "{json}");
    assert_eq!((json["written"].as_bool(), json["changed"].as_bool()), (Some(false), Some(true)));
    assert_eq!(std::fs::read_to_string(dir.join("site.json")).unwrap(), before, "--dry-run writes nothing");
    assert_eq!(json["site"]["groups"]["windy"]["kind"], "set", "a dry run shows the table as it would be written");

    let (ok, json) = run(&dir, &["edit", "--by", "mcp"], Some(requests));
    assert!(ok, "{json}");
    assert_eq!(json["written"], true);
    assert!(json.get("site").is_none(), "only a dry run carries the table");
    assert_eq!(json["answers"][0]["id"], "trees-2");
    assert_eq!(json["answers"][1]["id"], "windy");
    let now = site(&dir);
    assert_eq!(now["groups"]["windy"]["kind"], "set");
    assert_eq!(now["labels"][0], serde_json::json!({ "name": "Climate", "side": "left" }));
    assert_eq!(now["top"][1]["labels"][0], "Climate");
    assert!(now["layers"]["trees-2"].is_object());
    // The app's history reads who and what from the note.
    let note: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(dir.join(".mrstudio/next-change.json")).unwrap()).unwrap();
    assert_eq!(note["by"], "mcp");
    assert!(note["summary"].as_str().unwrap().contains("Duplicated trees"), "{note}");

    // One request on the command line.
    let (ok, json) = run(&dir, &["edit", "--request", r#"{"method":"layer.remove","params":{"layer":"trees-2","everywhere":true}}"#], None);
    assert!(ok, "{json}");
    assert!(site(&dir)["layers"]["trees-2"].is_null());
}

#[test]
fn edit_refuses_what_the_app_would_and_writes_nothing() {
    let dir = table("refuse");
    let before = std::fs::read_to_string(dir.join("site.json")).unwrap();
    let cases = [
        // No such thing.
        (r#"{ "method": "layer.remove", "params": { "layer": "nobody" } }"#, "nobody"),
        // No such request.
        (r#"{ "method": "layer.paint", "params": {} }"#, "unknown method"),
        // A layer package the app does not have.
        (r#"{ "method": "layer.create", "params": { "layer": { "package": "teleporter" } } }"#, "not a core layer"),
        // The second request fails, so the first is not made either.
        (
            r#"[{ "method": "layer.duplicate", "params": { "layer": "trees" } }, { "method": "group.ungroup", "params": { "group": "nobody" } }]"#,
            "request 2 (group.ungroup)",
        ),
        // Not a request at all.
        (r#"{ "params": {} }"#, "needs a method"),
    ];
    for (request, words) in cases {
        let (ok, json) = run(&dir, &["edit"], Some(request));
        assert!(!ok, "{request}: {json}");
        assert_eq!(json["written"], false);
        assert!(json["problems"].as_array().unwrap().iter().any(|p| p.as_str().unwrap().contains(words)), "{request}: {json}");
        assert_eq!(std::fs::read_to_string(dir.join("site.json")).unwrap(), before, "{request}");
    }
    assert!(!dir.join(".mrstudio/next-change.json").exists(), "no note for a change that was not made");
}
