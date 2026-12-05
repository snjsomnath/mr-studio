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
        let report = convert::document(&mut doc, &category, &|_| None).unwrap().unwrap();
        println!("== {}: {:#?}", dir.display(), report.notes);
        std::fs::write(dir.join("site.v4.json"), serde_json::to_string_pretty(&doc).unwrap()).unwrap();
        let manifest: mrs_site::SiteManifest = serde_json::from_value(doc).unwrap();
        assert!(!manifest.uses().is_empty(), "{}: something to play", dir.display());
    }
}

#[test]
fn a_layers_own_sound_settings_and_the_opening_music_move_to_the_sound_model() {
    let mut doc = serde_json::json!({
        "format": 3, "id": "t", "name": "t", "origin": { "lon": 11.97, "lat": 57.69 }, "extent": { "width_m": 100, "height_m": 60 },
        "scene": { "cell_m": 1 },
        "table": { "intro_sound": "bloom" },
        "layers": [
            { "use": "wind", "id": "wind", "params": { "speed": 6, "sound": "data/sounds/wind.mp3", "soundVolume": 0.4 } },
            { "use": "street-life", "id": "street-life", "active": true, "params": { "sound": "", "soundVolume": 0.5 } }
        ]
    });
    let category = |_: &str| Some("analysis".to_string());
    convert::document(&mut doc, &category, &|_| None).unwrap().unwrap();
    assert_eq!(doc["table"], serde_json::json!({ "sound": { "intro": "bloom" } }));
    let wind = &doc["layers"]["wind"];
    assert!(wind.get("settings").is_none(), "the wind speed is the analysis's: {wind}");
    assert_eq!(wind["draws"], serde_json::json!(["wind"]));
    assert_eq!(
        doc["data"]["wind"],
        serde_json::json!({ "source": "analysis", "analysis": { "kind": "wind", "settings": { "speed": 6 } } })
    );
    assert_eq!(wind["sound"], serde_json::json!({ "play": { "file": "data/sounds/wind.mp3" }, "when": "value", "volume": 0.4 }));
    let street = doc["layers"].as_object().unwrap().values().find(|l| l["package"] == "street-life").unwrap();
    assert!(street.get("sound").is_none() && street.get("settings").is_none(), "{street}");
}

#[test]
fn roads_become_known_streets() {
    // A table saved before #1027 calls its streets `roads`; format 4 has them as known data `streets`.
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let text = std::fs::read_to_string(repo.join("crates/mrs-host/tests/fixtures/earlier/format-2.json")).unwrap();
    let mut doc: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert!(doc["data"]["roads"].is_string());
    let category = convert::categories(Some(&repo.join("packages/layers")), &repo.join("sites/sample"));
    convert::document(&mut doc, &category, &|_| None).unwrap().unwrap();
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
    let report = convert::document(&mut doc, &category, &|_| None).unwrap().unwrap();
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

#[test]
fn a_map_data_layer_becomes_a_layer_drawn_by_blocks_that_reveals_one_category_at_a_time() {
    let mut doc = serde_json::json!({
        "format": 3, "id": "t", "name": "t", "origin": { "lon": 11.97, "lat": 57.69 }, "extent": { "width_m": 100, "height_m": 60 },
        "scene": { "cell_m": 1 },
        "data": { "epc": "data/epc.geojson", "streets": "data/streets.geojson" },
        "layers": [
            { "use": "mapdata", "id": "epc", "params": { "dataset": "epc", "colorBy": "energy_class", "reveal": true } },
            { "use": "mapdata", "id": "streets", "params": { "dataset": "streets", "color": "#ffaa00", "width": 2, "reveal": false } }
        ]
    });
    let category = |_: &str| None;
    let geometry = |path: &str| Some(if path.contains("streets") { "lines" } else { "fill" });
    convert::document(&mut doc, &category, &geometry).unwrap().unwrap();
    let epc = &doc["layers"]["epc"];
    let look = &epc["look"][0];
    assert_eq!(look["block"], "fill");
    assert_eq!(look["props"]["color"], serde_json::json!({ "by": "energy_class", "kind": "category" }));
    // A fill's outline is one colour, so a fill coloured by a column has none.
    assert_eq!(look["props"]["stroke"], serde_json::Value::Null, "{look}");
    assert_eq!(epc["motion"], serde_json::json!([{ "id": "look-reveal", "block": "reveal", "on": "look" }]));
    assert!(epc.get("settings").is_none() && epc.get("package").is_none(), "{epc}");
    let streets = &doc["layers"]["streets"];
    assert_eq!(streets["look"][0]["block"], "lines");
    assert_eq!(streets["look"][0]["props"]["color"], "#ffaa00");
    assert_eq!(streets["look"][0]["props"]["width_mm"], 1.0);
    assert!(streets.get("motion").is_none(), "{streets}");
    let _: mrs_site::SiteManifest = serde_json::from_value(doc).unwrap();
}
