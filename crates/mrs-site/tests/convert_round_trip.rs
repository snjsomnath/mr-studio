//! Converting the real tables (when MRS_TABLES names a folder of table folders): the format 4
//! that comes out reads back and passes the authoring model's checks.

use std::path::Path;

use mrs_site::convert;

#[test]
fn real_tables_convert() {
    let Ok(root) = std::env::var("MRS_TABLES") else { return };
    let core = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/layers");
    for entry in std::fs::read_dir(&root).unwrap() {
        let dir = entry.unwrap().path();
        let category = convert::categories(Some(&core), &dir);
        let mut doc: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(dir.join("site.json")).unwrap()).unwrap();
        let report = convert::document(&mut doc, &category).unwrap().unwrap();
        println!("== {}: {:#?}", dir.display(), report.notes);
        std::fs::write(dir.join("site.v4.json"), serde_json::to_string_pretty(&doc).unwrap()).unwrap();
        let manifest: mrs_site::SiteManifest = serde_json::from_value(doc).unwrap();
        assert!(!manifest.uses().is_empty(), "{}: something to play", dir.display());
    }
}
