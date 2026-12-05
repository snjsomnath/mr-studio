//! Converting the real tables (when MRS_TABLES names a folder of table folders): the format 4
//! that comes out plays as the same session, and converting that session again gives the same
//! format 4.

use std::path::Path;

use mrs_site::convert;

#[test]
fn real_tables_round_trip() {
    let Ok(root) = std::env::var("MRS_TABLES") else { return };
    let core = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/layers");
    for entry in std::fs::read_dir(&root).unwrap() {
        let dir = entry.unwrap().path();
        let category = convert::categories(Some(&core), &dir);
        let mut doc: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(dir.join("site.json")).unwrap()).unwrap();
        let report = convert::document(&mut doc, &category).unwrap().unwrap();
        println!("== {}: {:#?}", dir.display(), report.notes);
        std::fs::write(dir.join("site.v4.json"), serde_json::to_string_pretty(&doc).unwrap()).unwrap();
        let manifest: mrs_site::SiteManifest = serde_json::from_value(doc.clone()).unwrap();
        let plan = manifest.plan().unwrap();
        std::fs::write(dir.join("plan.json"), serde_json::to_string_pretty(&plan.layers).unwrap()).unwrap();
        let mut data = manifest.data.clone();
        let parts = convert::layers(&plan.layers, &plan.custom, &mut data, &category).unwrap();
        assert_eq!(data, manifest.data, "{}: data", dir.display());
        assert_eq!(parts.layers, manifest.layers, "{}: layers", dir.display());
        assert_eq!(parts.groups, manifest.groups, "{}: groups", dir.display());
        assert_eq!(parts.base, manifest.base);
        assert_eq!(parts.at_rest, manifest.at_rest);
        assert_eq!(parts.top, manifest.top, "{}: top", dir.display());
        assert_eq!(parts.labels, manifest.labels);
    }
}

#[test]
fn roads_become_known_streets() {
    // A table saved before #1027 calls its streets `roads`; format 4 has them as known data `streets`.
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let text = std::fs::read_to_string(repo.join("crates/mrs-host/tests/fixtures/earlier/format-2.json")).unwrap();
    let mut doc: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert!(doc["data"]["roads"].is_string());
    let category = convert::categories(Some(&repo.join("packages/layers")), &repo.join("sites/sample"));
    convert::document(&mut doc, &category).unwrap().unwrap();
    assert!(doc["data"].get("roads").is_none(), "{}", doc["data"]);
    assert_eq!(doc["data"]["streets"]["known"], "streets");
    assert_eq!(doc["data"]["walkways"]["known"], "walkways");
}

#[test]
fn scene_files_become_known_data() {
    // Format 3 kept the files of buildings, terrain and trees in `scene`; format 4 has them in
    // the library as known data, with their heights, and the scene keeps how it bakes them.
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let text = std::fs::read_to_string(repo.join("crates/mrs-host/tests/fixtures/earlier/format-2.json")).unwrap();
    let mut doc: serde_json::Value = serde_json::from_str(&text).unwrap();
    let category = convert::categories(Some(&repo.join("packages/layers")), &repo.join("sites/sample"));
    let report = convert::document(&mut doc, &category).unwrap().unwrap();
    assert!(report.notes.iter().any(|n| n.contains("known data in the library")), "{:?}", report.notes);
    let data = &doc["data"];
    assert_eq!(data["buildings"]["known"], "buildings");
    assert_eq!(data["buildings"]["height"]["column"], "height");
    assert_eq!(data["terrain"]["known"], "terrain");
    assert_eq!(data["terrain"]["cells"], serde_json::json!({ "columns": 100, "rows": 60 }));
    assert_eq!(data["trees"]["known"], "trees");
    let scene = &doc["scene"];
    assert!(scene.get("buildings").is_none() && scene.get("terrain").is_none(), "{scene}");
    assert_eq!(scene["trees"], serde_json::json!({ "crown_radius_m": 3.5 }));
}
