use super::*;
use crate::model::KnownKind;

/// A copy of the sample site in a fresh temporary folder.
fn scratch(name: &str) -> Site {
    scratch_of("sample", name)
}

/// A copy of one of the repository's sites in a fresh temporary folder.
fn scratch_of(site: &str, name: &str) -> Site {
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sites").join(site);
    let dir = std::env::temp_dir().join(format!("mrs-import-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    copy(&source, &dir);
    Site::load(&dir).unwrap()
}

fn copy(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy(&entry.path(), &target);
        } else {
            std::fs::copy(entry.path(), target).unwrap();
        }
    }
}

fn codes(report: &Report) -> Vec<&'static str> {
    report.issues.iter().map(|i| i.code).collect()
}

/// A small square footprint at a WGS84 position.
fn footprint(lon: f64, lat: f64, properties: Value) -> Value {
    let d = 0.0001;
    json!({ "type": "Feature", "properties": properties, "geometry": { "type": "Polygon",
        "coordinates": [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]] } })
}

fn collection(features: Vec<Value>) -> Vec<u8> {
    serde_json::to_vec(&json!({ "type": "FeatureCollection", "features": features })).unwrap()
}

#[test]
fn targets_parse() {
    assert_eq!(Target::parse("buildings").unwrap(), Target::Buildings);
    assert_eq!(Target::parse("data:trees").unwrap(), Target::Trees);
    assert_eq!(Target::parse("data:bike_counts").unwrap(), Target::Data("bike_counts".into()));
    assert!(Target::parse("data:Bike Counts").is_err());
    assert!(Target::parse("slideshow").is_err());
    assert_eq!(Target::Trips.path(), "data/trips.json");
}

#[test]
fn buildings_are_written_and_heights_found_or_estimated() {
    let site = scratch("buildings");
    let file = collection(vec![
        footprint(11.970, 57.700, json!({ "height": "15 m" })),
        footprint(11.971, 57.700, json!({ "building:levels": "4" })),
        footprint(11.972, 57.700, json!({ "name": "Kiosk" })),
        json!({ "type": "Feature", "properties": {}, "geometry": { "type": "Point", "coordinates": [11.97, 57.70] } }),
    ]);
    let prepared = inspect(&site, &Target::Buildings, "b.geojson", &file, Options::default());
    let r = &prepared.report;
    assert!(r.ok, "{:?}", r.issues);
    assert_eq!((r.count, r.inside, r.outside), (3, 3, 0));
    assert_eq!(r.summary, "3 buildings, 2 with a height");
    assert_eq!(r.height_property.as_deref(), Some("height"));
    assert!(codes(r).contains(&"geom.mixed") && codes(r).contains(&"height.estimated") && codes(r).contains(&"height.missing"));
    assert!(codes(r).contains(&"data.replaces"));

    // The sample has buildings already: the new ones are saved beside them (#512).
    let (updated, report) = apply(&site, prepared).unwrap();
    assert_eq!(report.path.as_deref(), Some("data/buildings.v2.geojson"));
    let b = updated.known_data(KnownKind::Buildings).unwrap();
    assert_eq!(
        (b.path.as_deref(), b.height.as_ref().and_then(|h| h.column.as_deref())),
        (Some("data/buildings.v2.geojson"), Some("height"))
    );
    let (_, stats) = updated.bake().unwrap();
    assert_eq!(stats.buildings, 3);
    let written: Value = serde_json::from_slice(&std::fs::read(updated.dir.join("data/buildings.v2.geojson")).unwrap()).unwrap();
    assert_eq!(written["features"][1]["properties"]["height"], json!(12.0));
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn a_zipped_shapefile_lands_and_its_layers_are_listed() {
    use crate::gisfile::tests::{shp_points, zip_of};
    let site = scratch("shapefile-zip");
    let crs = Crs::from_epsg(3006).unwrap();
    let (lon, lat) = (site.manifest.origin.lon, site.manifest.origin.lat);
    let (x, y) = crs.forward(lon, lat);
    let (wells, wells_dbf) = shp_points(&[(x, y, "Energibrunn"), (x + 20.0, y + 5.0, "Brunn 2")]);
    let (far, far_dbf) = shp_points(&[(x + 90_000.0, y, "Far away")]);
    let prj: &[u8] = br#"PROJCS["SWEREF99_TM",GEOGCS["GCS_SWEREF99"],AUTHORITY["EPSG","3006"]]"#;
    let zip = zip_of(&[
        ("far.shp", &far),
        ("far.dbf", &far_dbf),
        ("far.prj", prj),
        ("wells.shp", &wells),
        ("wells.dbf", &wells_dbf),
        ("wells.prj", prj),
    ]);

    // The layer with most on the table is read first, and the others are offered.
    let r = inspect(&site, &Target::Data("wells".into()), "sgu.zip", &zip, Options::default()).report;
    assert!(r.ok, "{:?}", r.issues);
    assert_eq!(r.count, 2);
    assert_eq!(r.crs.as_ref().map(|c| (c.code.as_str(), c.guessed)), Some(("EPSG:3006", false)));
    assert!(codes(&r).contains(&"read.layers"));
    let chosen: Vec<(&str, usize, bool)> = r.layers.iter().map(|l| (l.name.as_str(), l.on_table, l.chosen)).collect();
    assert_eq!(chosen, [("far", 0, false), ("wells", 2, true)]);
    assert_eq!(r.preview.as_ref().unwrap()["features"][0]["properties"]["NAMN"], "Energibrunn");

    // The author chooses another; an unknown name is refused with the names.
    let other = Options { layer: Some("far".into()), ..Default::default() };
    let r = inspect(&site, &Target::Data("wells".into()), "sgu.zip", &zip, other).report;
    assert!(!r.ok && codes(&r).contains(&"extent.outside_all"));
    let wrong = Options { layer: Some("nope".into()), ..Default::default() };
    let r = inspect(&site, &Target::Data("wells".into()), "sgu.zip", &zip, wrong).report;
    assert!(r.issues[0].message.contains("wells"), "{:?}", r.issues);

    // A zip with nothing to read says so.
    let r = inspect(&site, &Target::Data("wells".into()), "x.zip", &zip_of(&[("a.pdf", b"%PDF")]), Options::default()).report;
    assert_eq!(codes(&r), ["read.gis"]);
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn an_area_larger_than_the_table_is_on_it() {
    let site = scratch("big-area");
    let (lon, lat) = (site.manifest.origin.lon, site.manifest.origin.lat);
    // A square 0.1 degree wide with a hole far from the table: no corner on the table.
    let square = |d: f64, at: (f64, f64)| {
        json!([[at.0 - d, at.1 - d], [at.0 + d, at.1 - d], [at.0 + d, at.1 + d], [at.0 - d, at.1 + d], [at.0 - d, at.1 - d]])
    };
    let area = json!({ "type": "Feature", "properties": {}, "geometry": { "type": "MultiPolygon", "coordinates": [[square(0.1, (lon, lat)), square(0.01, (lon + 0.05, lat))]] } });
    let r = inspect(&site, &Target::Data("aquifer".into()), "a.geojson", &collection(vec![area]), Options::default()).report;
    assert!(r.ok && r.inside == 1, "{:?}", r.issues);
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn national_grid_coordinates_are_recognised_and_converted() {
    let site = scratch("sweref");
    let crs = Crs::from_epsg(3006).unwrap();
    let (x, y) = crs.forward(11.970, 57.700);
    let ring = json!([[x, y], [x + 10.0, y], [x + 10.0, y + 10.0], [x, y + 10.0], [x, y]]);
    let file = collection(vec![json!({ "type": "Feature", "properties": {}, "geometry": { "type": "Polygon", "coordinates": [ring] } })]);
    let r = inspect(&site, &Target::Buildings, "b.geojson", &file, Options::default()).report;
    assert!(r.ok, "{:?}", r.issues);
    assert_eq!(r.crs.as_ref().map(|c| (c.code.as_str(), c.guessed)), Some(("EPSG:3006", true)));
    assert!(codes(&r).contains(&"coords.projected"));
    let first = &r.preview.as_ref().unwrap()["features"][0]["geometry"]["coordinates"][0][0];
    assert!((first[0].as_f64().unwrap() - 11.970).abs() < 1e-6 && (first[1].as_f64().unwrap() - 57.700).abs() < 1e-6, "{first}");
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn swapped_and_distant_data_is_refused_with_the_reason() {
    let site = scratch("refused");
    let swapped =
        collection(vec![json!({ "type": "Feature", "properties": {}, "geometry": { "type": "Point", "coordinates": [57.70, 11.97] } })]);
    let r = inspect(&site, &Target::Trees, "t.geojson", &swapped, Options::default()).report;
    assert!(!r.ok);
    assert_eq!(r.issues.last().map(|i| (i.code, i.fix)), Some(("coords.swapped", Some("swap"))));
    let fixed = inspect(&site, &Target::Trees, "t.geojson", &swapped, Options { swap: true, ..Default::default() }).report;
    assert!(fixed.ok, "{:?}", fixed.issues);

    let stockholm =
        collection(vec![json!({ "type": "Feature", "properties": {}, "geometry": { "type": "Point", "coordinates": [18.07, 59.33] } })]);
    let r = inspect(&site, &Target::Trees, "t.geojson", &stockholm, Options::default()).report;
    let issue = r.issues.iter().find(|i| i.code == "extent.outside_all").unwrap();
    assert!(issue.message.contains("km north-east"), "{}", issue.message);

    let lines = collection(vec![
        json!({ "type": "Feature", "properties": {}, "geometry": { "type": "LineString", "coordinates": [[11.97, 57.70], [11.971, 57.70]] } }),
    ]);
    let r = inspect(&site, &Target::Buildings, "b.geojson", &lines, Options::default()).report;
    assert_eq!(r.issues[0].message, "Buildings need areas, and this file has 1 lines.");

    let r = inspect(&site, &Target::Buildings, "b.zip", b"PK\x03\x04rest", Options::default()).report;
    assert!(r.issues[0].message.contains("zip archive"));
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn trees_from_a_swedish_csv() {
    let site = scratch("csv");
    let csv = "id;latitud;longitud;höjd;art\n1;57,7001;11,9701;9,5;Lind\n2;57,7002;11,9702;;Ek\n3;;;4;Björk\n".as_bytes();
    let latin1: Vec<u8> = String::from_utf8(csv.to_vec()).unwrap().chars().map(|c| c as u32 as u8).collect();
    let prepared = inspect(&site, &Target::Trees, "trees.csv", &latin1, Options::default());
    let r = &prepared.report;
    assert!(r.ok, "{:?}", r.issues);
    assert_eq!(r.count, 2);
    assert_eq!(r.height_property.as_deref(), Some("höjd"));
    assert!(
        ["read.encoding", "read.decimal_comma", "pos.missing", "height.missing"].iter().all(|c| codes(r).contains(c)),
        "{:?}",
        codes(r)
    );
    let tree = &r.preview.as_ref().unwrap()["features"][0];
    assert_eq!(tree["properties"]["art"], "Lind");
    assert_eq!(tree["properties"]["höjd"], json!(9.5));
    let (updated, _) = apply(&site, prepared).unwrap();
    assert_eq!(updated.known_height(KnownKind::Trees).column.as_deref(), Some("höjd"));
    assert_eq!(updated.manifest.scene.trees.crown_radius_m, 3.5, "settings already there are kept");
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn swedish_column_names_in_any_case() {
    let site = scratch("case");
    let csv = "Latitud,Longitud,Höjd\n57.7001,11.9701,9.5\n57.7002,11.9702,6\n".as_bytes();
    let r = inspect(&site, &Target::Trees, "trees.csv", csv, Options::default()).report;
    assert!(r.ok, "{:?}", r.issues);
    assert_eq!(r.height_property.as_deref(), Some("Höjd"));
    assert!(r.summary.contains("2 with a height"), "{}", r.summary);
    assert!(!codes(&r).contains(&"height.missing"));

    let mut features = vec![json!({ "properties": { "Antal_Våningar": "4" } }), json!({ "properties": { "HÖJD": 12 } })];
    let (property, known, renamed, estimated) = building_heights(&mut features);
    assert_eq!((property.as_str(), known, renamed, estimated), ("HÖJD", 1, 0, 1));
    assert_eq!(features[0]["properties"]["HÖJD"], json!(4.0 * METRES_PER_STOREY));
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn buildings_that_mix_height_names_keep_every_height() {
    // #411: most use `height`, one only has `höjd`, one only storeys.
    let mut features = vec![
        json!({ "properties": { "height": 20 } }),
        json!({ "properties": { "height": "15 m" } }),
        json!({ "properties": { "höjd": 9 } }),
        json!({ "properties": { "building:levels": 2 } }),
        json!({ "properties": {} }),
    ];
    let (property, known, renamed, estimated) = building_heights(&mut features);
    assert_eq!((property.as_str(), known, renamed, estimated), ("height", 3, 1, 1));
    assert_eq!(features[2]["properties"]["height"], json!(9.0));
    assert!(features[4]["properties"]["height"].is_null());

    let site = scratch("mixed-heights");
    let square = |x: f64| json!([[[11.97 + x, 57.70], [11.9702 + x, 57.70], [11.9702 + x, 57.7002], [11.97 + x, 57.70]]]);
    let file = json!({ "type": "FeatureCollection", "features": [
        { "type": "Feature", "properties": { "height": 20 }, "geometry": { "type": "Polygon", "coordinates": square(0.0) } },
        { "type": "Feature", "properties": { "height": 18 }, "geometry": { "type": "Polygon", "coordinates": square(0.0004) } },
        { "type": "Feature", "properties": { "höjd": 9 }, "geometry": { "type": "Polygon", "coordinates": square(0.0008) } },
    ]});
    let bytes = serde_json::to_vec(&file).unwrap();
    let r = inspect(&site, &Target::Buildings, "mixed.geojson", &bytes, Options::default()).report;
    assert!(r.ok, "{:?}", r.issues);
    assert_eq!(r.height_property.as_deref(), Some("height"));
    assert!(r.summary.contains("3 with a height"), "{}", r.summary);
    assert!(codes(&r).contains(&"height.renamed") && !codes(&r).contains(&"height.missing"), "{:?}", r.issues);
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn tables_without_positions_are_kept_as_csv_for_named_datasets() {
    let site = scratch("table");
    let csv = "place;hour;visitors;note\nLibrary;9;12,5;\"quiet, mostly\"\nCafé;12;40;\n".as_bytes();
    let prepared = inspect(&site, &Target::Data("activity".into()), "activity.csv", csv, Options::default());
    let r = &prepared.report;
    assert!(r.ok, "{:?}", r.issues);
    assert_eq!(r.count, 2);
    assert!(r.summary.starts_with("A table of 2 rows: place, hour, visitors, note"), "{}", r.summary);
    assert!(codes(r).contains(&"table.no_positions") && codes(r).contains(&"read.decimal_comma"));
    assert!(r.preview.is_none());
    let (site2, report) = apply(&site, prepared).unwrap();
    assert_eq!(report.path.as_deref(), Some("data/activity.csv"));
    assert_eq!(site2.data()["activity"], "data/activity.csv");
    let written = std::fs::read_to_string(site2.dir.join("data/activity.csv")).unwrap();
    assert_eq!(written, "place,hour,visitors,note\nLibrary,9,12.5,\"quiet, mostly\"\nCafé,12,40,\n");

    // Trees need positions: the same file is refused for them.
    let trees = inspect(&site2, &Target::Trees, "activity.csv", csv, Options::default()).report;
    assert!(!trees.ok);
    assert_eq!(trees.issues[0].code, "pos.none");
    // Column names alone are not a table.
    let empty = inspect(&site2, &Target::Data("flows".into()), "flows.csv", b"from,to,weight\n", Options::default()).report;
    assert!(!empty.ok);
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn a_video_lands_with_its_length() {
    let site = scratch("video");
    // An MP4 whose movie header says 90 s: ftyp, then moov > mvhd.
    let mut mvhd = vec![0u8; 100];
    mvhd[12..16].copy_from_slice(&600u32.to_be_bytes());
    mvhd[16..20].copy_from_slice(&54_000u32.to_be_bytes());
    let boxed = |kind: &[u8], body: &[u8]| [&((body.len() + 8) as u32).to_be_bytes()[..], kind, body].concat();
    let bytes = [boxed(b"ftyp", b"isom\0\0\x02\0"), boxed(b"moov", &boxed(b"mvhd", &mvhd))].concat();
    let prepared = inspect(&site, &Target::Data("walk".into()), "walk.mp4", &bytes, Options::default());
    assert!(prepared.report.ok, "{:?}", prepared.report.issues);
    assert_eq!(prepared.report.summary, "An MP4 video, 1 min 30 s");
    let (site2, report) = apply(&site, prepared).unwrap();
    assert_eq!(report.path.as_deref(), Some("data/walk.mp4"));
    assert_eq!(site2.data()["walk"], "data/walk.mp4");
    assert_eq!(std::fs::read(site.dir.join("data/walk.mp4")).unwrap(), bytes);
    let trees = inspect(&site2, &Target::Trees, "walk.mp4", &bytes, Options::default()).report;
    assert!(!trees.ok && trees.issues[0].code == "video.target");
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn a_plan_drawing_lands_as_svg_with_its_phases() {
    let site = scratch("plan");
    let drawing = br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600"><script>alert(1)</script>
        <g id="boundary"><path d="M0 0H10" stroke="#e03131"/></g><g id="green_spaces"><rect width="5" height="5" fill="#2f9e44"/></g></svg>"##;
    let prepared = inspect(&site, &Target::Data("masterplan".into()), "campus.svg", drawing, Options::default());
    let report = &prepared.report;
    assert!(report.ok, "{:?}", report.issues);
    assert_eq!(report.summary, "A plan in 2 phases: Boundary, Green spaces");
    assert!(report.issues.iter().any(|i| i.code == "plan.cleaned"));
    assert!(!report.issues.iter().any(|i| i.code == "plan.shape"), "1000 by 600 is the sample table's shape");
    let (site2, report) = apply(&site, prepared).unwrap();
    assert_eq!(report.path.as_deref(), Some("data/masterplan.svg"));
    assert_eq!(site2.data()["masterplan"], "data/masterplan.svg");
    let written = std::fs::read_to_string(site.dir.join("data/masterplan.svg")).unwrap();
    assert!(written.contains(r#"data-mrs-name="Green spaces""#) && !written.contains("alert"));

    // Another shape is stretched, and said so; a drawing is never buildings.
    let square = br#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g id="a"><path d="M0 0"/></g></svg>"#;
    let r = inspect(&site2, &Target::Data("square".into()), "square.svg", square, Options::default()).report;
    assert!(r.ok && r.issues.iter().any(|i| i.code == "plan.shape" && i.message.contains("wider")), "{:?}", r.issues);
    let r = inspect(&site2, &Target::Buildings, "square.svg", square, Options::default()).report;
    assert!(!r.ok && r.issues[0].code == "plan.target");
    let r = inspect(
        &site2,
        &Target::Data("flat".into()),
        "flat.svg",
        br#"<svg viewBox="0 0 10 10"><path d="M0 0"/></svg>"#,
        Options::default(),
    )
    .report;
    assert!(!r.ok && r.issues[0].code == "plan.unreadable");
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn buildings_around_the_table_go_into_the_scene_for_the_wind() {
    // One footprint on the table and one about 200 m west of its edge (#488).
    let site = scratch("context");
    let square = |lon: f64| {
        json!({
            "type": "Feature", "properties": {},
            "geometry": { "type": "Polygon", "coordinates": [[[lon, 57.6998], [lon + 0.0004, 57.6998], [lon + 0.0004, 57.7002], [lon, 57.7002], [lon, 57.6998]]] }
        })
    };
    let ring = collection(vec![square(11.970), square(11.958)]);
    let prepared = inspect(&site, &Target::Context, "context.geojson", &ring, Options::default());
    assert!(prepared.report.ok, "{:?}", prepared.report.issues);
    assert!(
        prepared.report.issues.iter().all(|i| i.code != "extent.outside_some"),
        "outside is where they belong: {:?}",
        prepared.report.issues
    );
    let (site2, _) = apply(&site, prepared).unwrap();
    let context = site2.manifest.scene.context.as_ref().unwrap();
    assert_eq!((context.path.as_str(), context.reach_m), ("data/context.geojson", 500.0));
    assert_eq!(site2.data()["context"], "data/context.geojson");
    let (scene, stats) = site2.bake().unwrap();
    assert_eq!(stats.context_buildings, 2);
    let ring = scene.context.unwrap();
    assert_eq!(ring.margin, 500);
    // The west one lies outside the grid, in the ring; nothing of it is raised on the table.
    let (east, north) = site2.projection().to_local(11.9582, 57.70);
    let (col, row) = scene.grid.local_to_cell(east, north);
    assert!(col < 0.0);
    assert!(ring.is_solid(&scene.grid, col.floor() as i64, row.floor() as i64));
    assert!(!ring.is_solid(&scene.grid, col.floor() as i64, row.floor() as i64 - 60));
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn water_areas_go_into_the_scene_and_bake_as_water() {
    let site = scratch("water");
    let river = collection(vec![json!({
        "type": "Feature", "properties": { "natural": "water" },
        "geometry": { "type": "Polygon", "coordinates": [[[11.968, 57.6995], [11.972, 57.6995], [11.972, 57.7005], [11.968, 57.7005], [11.968, 57.6995]]] }
    })]);
    let prepared = inspect(&site, &Target::Water, "river.geojson", &river, Options::default());
    assert!(prepared.report.ok, "{:?}", prepared.report.issues);
    let lines = collection(vec![
        json!({ "type": "Feature", "properties": {}, "geometry": { "type": "LineString", "coordinates": [[11.969, 57.70], [11.971, 57.70]] } }),
    ]);
    assert!(!inspect(&site, &Target::Water, "l.geojson", &lines, Options::default()).report.ok, "water needs areas");
    let (site2, _) = apply(&site, prepared).unwrap();
    assert_eq!(site2.known_path(KnownKind::Water), Some("data/water.geojson"));
    assert_eq!(site2.data()["water"], "data/water.geojson");
    let (scene, stats) = site2.bake().unwrap();
    assert!(stats.water_fraction > 0.01, "{stats:?}");
    assert_eq!(scene.water.iter().filter(|w| **w != 0).count() as f32 / scene.water.len() as f32, stats.water_fraction);
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn walkways_trips_and_named_datasets_land_under_data() {
    let site = scratch("data");
    let walk = collection(vec![
        json!({ "type": "Feature", "properties": {}, "geometry": { "type": "LineString", "coordinates": [[11.969, 57.70], [11.971, 57.70]] } }),
    ]);
    let (site2, _) = apply(&site, inspect(&site, &Target::Walkways, "w.geojson", &walk, Options::default())).unwrap();
    assert_eq!(site2.data()["walkways"], "data/walkways.v2.geojson");

    let trips = json!({ "trips": [{ "group": "walk", "legs": [{ "start": 0, "duration": 60, "coordinates": [[11.969, 57.70], [11.971, 57.70]] }] }] });
    let prepared = inspect(&site2, &Target::Trips, "trips.json", &serde_json::to_vec(&trips).unwrap(), Options::default());
    assert!(prepared.report.ok, "{:?}", prepared.report.issues);
    assert_eq!(prepared.report.summary, "1 trips in 1 groups");
    let (site3, _) = apply(&site2, prepared).unwrap();
    assert_eq!(site3.data()["trips"], "data/trips.v2.json");

    let bad = inspect(&site3, &Target::Trips, "trips.json", br#"{ "nope": [] }"#, Options::default());
    assert_eq!(bad.report.issues[0].code, "trips.format");
    assert!(apply(&site3, bad).is_err());
    assert!(!site3.dir.join("data/trips.v3.json").exists(), "a refused import leaves no file");

    let far_and_near = collection(vec![
        json!({ "type": "Feature", "properties": { "n": 1 }, "geometry": { "type": "Point", "coordinates": [11.97, 57.70] } }),
        json!({ "type": "Feature", "properties": { "n": 2 }, "geometry": { "type": "Point", "coordinates": [12.5, 57.70] } }),
    ]);
    let r = inspect(&site3, &Target::Data("counters".into()), "c.geojson", &far_and_near, Options::default()).report;
    assert_eq!(r.issues[0].fix, Some("crop"));
    let cropped =
        inspect(&site3, &Target::Data("counters".into()), "c.geojson", &far_and_near, Options { crop: true, ..Default::default() });
    let (site4, _) = apply(&site3, cropped).unwrap();
    let written: Value = serde_json::from_slice(&std::fs::read(site4.dir.join("data/counters.geojson")).unwrap()).unwrap();
    assert_eq!(written["features"].as_array().unwrap().len(), 1);
    std::fs::remove_dir_all(&site.dir).unwrap();
}

/// #512: an import never writes over other data, so putting site.json back (Undo, the
/// version history) brings the earlier data back with it.
#[test]
fn an_import_keeps_the_data_it_replaces_and_undo_finds_it() {
    let site = scratch("keeps");
    let original = std::fs::read(site.dir.join("data/buildings.geojson")).unwrap();
    let first_manifest = std::fs::read_to_string(site.dir.join("site.json")).unwrap();
    let square = |lon: f64| {
        collection(vec![json!({ "type": "Feature", "properties": { "height": 9 }, "geometry": { "type": "Polygon", "coordinates":
            [[[lon, 57.70], [lon + 0.0004, 57.70], [lon + 0.0004, 57.7002], [lon, 57.7002], [lon, 57.70]]] } })])
    };
    let import =
        |site: &Site, lon: f64| apply(site, inspect(site, &Target::Buildings, "b.geojson", &square(lon), Options::default())).unwrap().0;

    let second = import(&site, 11.9690);
    assert_eq!(second.known_path(KnownKind::Buildings), Some("data/buildings.v2.geojson"));
    assert_eq!(std::fs::read(site.dir.join("data/buildings.geojson")).unwrap(), original, "the earlier buildings are untouched");
    assert_eq!(second.bake().unwrap().1.buildings, 1);

    // Undo is site.json as it was: the table has its first buildings again.
    std::fs::write(site.dir.join("site.json"), &first_manifest).unwrap();
    let undone = Site::load(&site.dir).unwrap();
    assert_eq!(undone.known_path(KnownKind::Buildings), Some("data/buildings.geojson"));
    assert_eq!(std::fs::read(undone.dir.join("data/buildings.geojson")).unwrap(), original);

    // The same data again is the same file, not another copy.
    let again = import(&undone, 11.9690);
    assert_eq!(again.known_path(KnownKind::Buildings), Some("data/buildings.v2.geojson"));
    assert!(!site.dir.join("data/buildings.v3.geojson").exists());

    // Only the last few earlier versions are kept, and never fewer than what site.json names.
    let mut latest = again;
    for n in 0..6 {
        latest = import(&latest, 11.9700 + n as f64 * 0.0005);
    }
    assert_eq!(latest.known_path(KnownKind::Buildings), Some("data/buildings.v8.geojson"));
    let kept: Vec<u32> = versions(&site.dir, "data/buildings.geojson").into_iter().map(|(n, _)| n).collect();
    assert_eq!(kept, [5, 6, 7, 8], "the current one and the {KEPT_VERSIONS} before it");
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn versions_are_told_from_ordinary_names() {
    assert_eq!(version_of("data/buildings.geojson"), ("data/buildings".into(), "geojson".into(), 1));
    assert_eq!(version_of("data/buildings.v3.geojson"), ("data/buildings".into(), "geojson".into(), 3));
    // A name that only looks like one is a name.
    assert_eq!(version_of("data/plan.v1.geojson").2, 1);
    assert_eq!(version_of("data/survey.vast.geojson"), ("data/survey.vast".into(), "geojson".into(), 1));
}

/// A WGS84 GeoTIFF over `bounds` (s, w, n, e) with `height(lon, lat)` in each pixel.
fn wgs84_tif(bounds: [f64; 4], pixel: f64, height: impl Fn(f64, f64) -> f32) -> Vec<u8> {
    use tiff::encoder::{colortype::Gray32Float, TiffEncoder};
    use tiff::tags::Tag;
    let [s, w, n, e] = bounds;
    let (width, rows) = (((e - w) / pixel).ceil() as usize, ((n - s) / pixel).ceil() as usize);
    let mut data = Vec::with_capacity(width * rows);
    for row in 0..rows {
        for col in 0..width {
            data.push(height(w + (col as f64 + 0.5) * pixel, n - (row as f64 + 0.5) * pixel));
        }
    }
    let mut bytes = std::io::Cursor::new(Vec::new());
    let mut encoder = TiffEncoder::new(&mut bytes).unwrap();
    let mut image = encoder.new_image::<Gray32Float>(width as u32, rows as u32).unwrap();
    image.encoder().write_tag(Tag::ModelPixelScaleTag, &[pixel, pixel, 0.0][..]).unwrap();
    image.encoder().write_tag(Tag::ModelTiepointTag, &[0.0, 0.0, 0.0, w, n, 0.0][..]).unwrap();
    let keys: [u16; 16] = [1, 1, 0, 3, 1024, 0, 1, 2, 1025, 0, 1, 1, 2048, 0, 1, 4326];
    image.encoder().write_tag(Tag::GeoKeyDirectoryTag, &keys[..]).unwrap();
    image.write_data(&data).unwrap();
    bytes.into_inner()
}

#[test]
fn a_geotiff_of_values_is_kept_as_a_dataset_and_sampled_on_the_grid() {
    let site = scratch("value-raster");
    let (lon, lat) = (site.manifest.origin.lon, site.manifest.origin.lat);
    // Soil depth growing from west to east, 0 to 20 m across the raster.
    let tif = wgs84_tif([lat - 0.01, lon - 0.02, lat + 0.01, lon + 0.02], 0.0005, |x, _| ((x - (lon - 0.02)) / 0.04 * 20.0) as f32);
    let prepared = inspect(&site, &Target::Data("soil-depth".into()), "jorddjup.tif", &tif, Options::default());
    assert!(prepared.report.ok, "{:?}", prepared.report.issues);
    assert!(prepared.report.summary.starts_with("A raster of values from"), "{}", prepared.report.summary);
    let (site, report) = apply(&site, prepared).unwrap();
    assert_eq!(report.path.as_deref(), Some("data/soil-depth.tif"));
    let field = crate::field::read(&site, "soil-depth", None).unwrap().unwrap();
    let (low, high) = field.range();
    assert!(low > 5.0 && high < 15.0 && high > low, "{low} {high}");
    // A raster for buildings is still refused, and a raster that misses the table too.
    assert!(!inspect(&site, &Target::Buildings, "d.tif", &tif, Options::default()).report.ok);
    let far = wgs84_tif([lat + 1.0, lon, lat + 1.01, lon + 0.01], 0.001, |_, _| 1.0);
    assert_eq!(codes(&inspect(&site, &Target::Data("x".into()), "far.tif", &far, Options::default()).report), ["extent.outside_all"]);
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn a_surface_model_with_the_buildings_in_it_is_offered_flattening() {
    let site = scratch("terrain-dsm");
    // The sample's footprints (courtyards left as ground), raised 15 m above flat ground at 10 m: a surface model.
    let path = site.resolve(site.known_path(KnownKind::Buildings).unwrap()).unwrap();
    let rings: Vec<Vec<(f64, f64)>> = crate::bake::features(&path)
        .unwrap()
        .iter()
        .flat_map(|f| {
            crate::bake::polygons(&f["geometry"])
                .into_iter()
                .flat_map(|p| {
                    p.iter().map(|ring| ring.as_array().unwrap().iter().map(|q| (q[0].as_f64().unwrap(), q[1].as_f64().unwrap())).collect())
                })
                .collect::<Vec<_>>()
        })
        .collect();
    let inside = |x: f64, y: f64, ring: &[(f64, f64)]| {
        let mut hit = false;
        for (i, a) in ring.iter().enumerate() {
            let b = ring[(i + 1) % ring.len()];
            if (a.1 > y) != (b.1 > y) && x < a.0 + (y - a.1) * (b.0 - a.0) / (b.1 - a.1) {
                hit = !hit;
            }
        }
        hit
    };
    let boxes: Vec<[f64; 4]> = rings
        .iter()
        .map(|r| {
            r.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, p| [b[0].min(p.0), b[1].min(p.1), b[2].max(p.0), b[3].max(p.1)])
        })
        .collect();
    // Even-odd over every ring, so courtyards stay ground.
    let raised = |x: f64, y: f64| {
        rings.iter().zip(&boxes).filter(|(r, b)| x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inside(x, y, r)).count() % 2 == 1
    };
    // About a metre a pixel, as a national surface model.
    let dsm = wgs84_tif([57.6955, 11.9590, 57.7040, 11.9810], 0.000012, |x, y| if raised(x, y) { 25.0 } else { 10.0 });
    let plain = inspect(&site, &Target::Terrain, "dsm.tif", &dsm, Options::default());
    let issue = plain.report.issues.iter().find(|i| i.code == "terrain.buildings").expect("raised footprints are noticed");
    assert_eq!((issue.severity, issue.fix), (Severity::Warning, Some("flatten")));
    assert!(issue.message.contains("15 m"), "{}", issue.message);

    let taken = inspect(&site, &Target::Terrain, "dsm.tif", &dsm, Options { flatten: true, ..Default::default() });
    assert_eq!(taken.report.issues.iter().find(|i| i.code == "terrain.buildings").unwrap().severity, Severity::Note);
    let (site, _) = apply(&site, taken).unwrap();
    assert!(site.manifest.scene.terrain.flatten_buildings);
    let (scene, stats) = site.bake().unwrap();
    assert!(stats.terrain_flattened_cells > 100, "{stats:?}");
    // Only the ground is left (narrow courtyards keep a little of the roofs around them).
    let ground = scene.dtm.iter().filter(|&&z| (z - 10.0).abs() < 0.5).count();
    assert!(ground * 1000 >= scene.dtm.len() * 998, "{ground} of {}", scene.dtm.len());
    assert!(scene.dtm.iter().all(|&z| z < 15.0));

    // Ground with no buildings in it is left alone.
    let ground = wgs84_tif([57.6955, 11.9590, 57.7040, 11.9810], 0.0002, |_, _| 10.0);
    assert!(!codes(&inspect(&site, &Target::Terrain, "dtm.tif", &ground, Options::default()).report).contains(&"terrain.buildings"));
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn terrain_from_a_national_grid_geotiff() {
    // The Chalmers campus files, kept as fixtures since the site moved to its own repository (#740).
    let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    let tif = std::fs::read(fixtures.join("campus-terrain.tif")).unwrap();

    // The sample district lies a few hundred metres north of the campus raster.
    let sample = scratch("terrain-miss");
    let r = inspect(&sample, &Target::Terrain, "terrain.tif", &tif, Options::default()).report;
    // The file only cites its grid, and no grid puts it on this table.
    assert_eq!(codes(&r), ["coords.unknown"]);
    let named = inspect(&sample, &Target::Terrain, "terrain.tif", &tif, Options { crs: Some(3006), ..Default::default() }).report;
    assert_eq!(codes(&named), ["extent.outside_all"]);
    assert!(inspect(&sample, &Target::Terrain, "t.geojson", b"{}", Options::default()).report.issues[0].message.contains("not a TIFF"));
    assert_eq!(
        inspect(&sample, &Target::Terrain, "t.tif", &tif, Options { crs: Some(2154), ..Default::default() }).report.issues[0].code,
        "coords.unsupported"
    );
    std::fs::remove_dir_all(&sample.dir).unwrap();

    // A new table on the campus takes it, and the bake raises the ground.
    let base = std::env::temp_dir().join(format!("mrs-import-campus-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let campus = Site::load(&{
        let dir = base.join("campus");
        crate::create::create(&dir, "Campus", 11.977769, 57.688384, 1250.0, 750.0, -92.555).unwrap();
        dir
    })
    .unwrap();
    let prepared = inspect(&campus, &Target::Terrain, "terrain.tif", &tif, Options::default());
    assert!(prepared.report.ok, "{:?}", prepared.report.issues);
    assert_eq!(codes(&prepared.report), ["coords.projected"]);
    assert!(
        prepared.report.summary.starts_with("Ground from") && prepared.report.summary.ends_with("100% of the table"),
        "{}",
        prepared.report.summary
    );
    let (campus, _) = apply(&campus, prepared).unwrap();
    let terrain = campus.known_data(KnownKind::Terrain).unwrap();
    // The grid was found by trying, so it is written down for the bake.
    assert_eq!((terrain.path.as_deref(), terrain.cells, terrain.crs.as_deref()), (Some("data/terrain.tif"), None, Some("EPSG:3006")));
    // The same file as a raster of values (#601) is placed the same way, and the grid sampler finds it.
    let values = inspect(&campus, &Target::Data("ground".into()), "terrain.tif", &tif, Options::default());
    assert!(values.report.ok, "{:?}", values.report.issues);
    assert!(codes(&values.report).contains(&"coords.guessed"), "{:?}", values.report.issues);
    let (campus, _) = apply(&campus, values).unwrap();
    let field = crate::field::read(&campus, "ground", None).unwrap().unwrap();
    assert!(field.range().1 > field.range().0);
    let (scene, stats) = campus.bake().unwrap();
    assert_eq!(stats.terrain_missing_cells, 0);
    let (low, high) = scene.dtm.iter().fold((f32::MAX, f32::MIN), |(a, b), &z| (a.min(z), b.max(z)));
    assert!(high - low > 10.0, "{low} {high}");

    // A whole campus of buildings and trees, as exported for the old app.
    let started = std::time::Instant::now();
    let buildings = std::fs::read(fixtures.join("campus-buildings.geojson")).unwrap();
    let prepared = inspect(&campus, &Target::Buildings, "buildings.geojson", &buildings, Options::default());
    assert!(prepared.report.ok && prepared.report.count == 788, "{:?}", prepared.report);
    let (campus, _) = apply(&campus, prepared).unwrap();
    let trees = std::fs::read(fixtures.join("campus-trees.geojson")).unwrap();
    let prepared = inspect(&campus, &Target::Trees, "trees.geojson", &trees, Options::default());
    assert_eq!(prepared.report.count, 8120);
    assert_eq!(prepared.report.preview.as_ref().unwrap()["features"].as_array().unwrap().len(), PREVIEW_LIMIT);
    let (campus, _) = apply(&campus, prepared).unwrap();
    let (_, stats) = campus.bake().unwrap();
    assert!(stats.buildings > 700 && stats.trees > 7000, "{stats:?}");
    assert!(started.elapsed().as_secs_f64() < 20.0, "{:?}", started.elapsed());
    std::fs::remove_dir_all(&base).unwrap();
}

#[test]
fn known_data_comes_in_versions_and_one_is_in_use() {
    let site = scratch("variants");
    let file = collection(vec![footprint(11.970, 57.700, json!({ "height": 30 })), footprint(11.971, 57.700, json!({ "height": 40 }))]);
    let options = Options { variant: Some("Plan 2035".into()), ..Default::default() };
    let prepared = inspect(&site, &Target::Buildings, "plan.geojson", &file, options.clone());
    assert!(prepared.report.ok, "{:?}", prepared.report.issues);
    let (site, report) = apply(&site, prepared).unwrap();
    assert_eq!(report.path.as_deref(), Some("data/buildings-plan-2035.geojson"));
    let plan = &site.manifest.data["buildings-plan-2035"];
    assert_eq!((plan.known, plan.variant.as_deref()), (Some(KnownKind::Buildings), Some("Plan 2035")));
    // Bringing in a version leaves the one in use as it was.
    assert_eq!(site.known_entry(KnownKind::Buildings).unwrap().0, "buildings");
    assert_eq!(
        site.known_versions(KnownKind::Buildings).iter().map(|(id, _)| *id).collect::<Vec<_>>(),
        ["buildings", "buildings-plan-2035"]
    );
    let (_, today) = site.bake().unwrap();

    // The site's `known` picks the version the scene is baked from.
    let mut document: Value = serde_json::from_str(&std::fs::read_to_string(site.dir.join("site.json")).unwrap()).unwrap();
    document["known"] = json!({ "buildings": "buildings-plan-2035" });
    std::fs::write(site.dir.join("site.json"), document.to_string()).unwrap();
    let site = Site::load(&site.dir).unwrap();
    assert_eq!(site.known_path(KnownKind::Buildings), Some("data/buildings-plan-2035.geojson"));
    let (_, plan) = site.bake().unwrap();
    assert_eq!(plan.buildings, 2);
    assert_ne!(plan.buildings, today.buildings);
    let listed: Vec<_> = crate::library::list(&site).into_iter().filter(|i| i.known == Some(KnownKind::Buildings)).collect();
    assert_eq!(
        listed.iter().map(|i| (i.name.as_deref().unwrap(), i.in_use)).collect::<Vec<_>>(),
        [("buildings-plan-2035", true), ("buildings", false)]
    );

    // Only known data has versions.
    let refused = inspect(&site, &Target::Data("bikes".into()), "b.geojson", &file, options).report;
    assert!(!refused.ok && codes(&refused).contains(&"variant.refused"));
    // A `known` that names data of another kind is caught when the site loads.
    document["known"] = json!({ "buildings": "streets" });
    std::fs::write(site.dir.join("site.json"), document.to_string()).unwrap();
    assert!(Site::load(&site.dir).is_err());
    std::fs::remove_dir_all(&site.dir).unwrap();
}

#[test]
fn heights_come_from_a_column_storeys_or_one_height() {
    use crate::model::Height;
    let props = json!({ "h": "21", "floors": 4 });
    assert_eq!(Height { column: Some("h".into()), ..Default::default() }.of(&props, 12.0), 21.0);
    assert_eq!(Height { storeys: Some("floors".into()), ..Default::default() }.of(&props, 12.0), 12.0);
    assert_eq!(Height { storeys: Some("floors".into()), ..Default::default() }.of(&json!({ "floors": 5 }), 12.0), 15.0);
    assert_eq!(Height { metres: Some(9.0), ..Default::default() }.of(&props, 12.0), 9.0, "one height for all reads no column");
    assert_eq!(Height { column: Some("nope".into()), metres: Some(6.0), ..Default::default() }.of(&props, 12.0), 6.0);
    assert_eq!(Height::default().of(&json!({ "height": 7 }), 12.0), 7.0);
    assert_eq!(Height::default().of(&json!({}), 12.0), 12.0);
}

#[test]
fn local_data_stays_on_this_computer() {
    let site = scratch("local");
    let mut document: Value = serde_json::from_str(&std::fs::read_to_string(site.dir.join("site.json")).unwrap()).unwrap();
    document["data"]["trees"]["local"] = json!(true);
    std::fs::write(site.dir.join("site.json"), document.to_string()).unwrap();
    let site = Site::load(&site.dir).unwrap();
    assert!(crate::stays_here(&site, "data/trees.geojson"));
    assert!(!crate::stays_here(&site, "data/buildings.geojson"));
    let restricted: Vec<String> = crate::restricted(&crate::data_sources(&site)).into_iter().map(|s| s.file.clone()).collect();
    assert_eq!(restricted, ["data/trees.geojson"]);

    let out = site.dir.with_extension("mrstable");
    let exported = crate::package::export(&site.dir, &out, Vec::new(), "test").unwrap();
    assert_eq!(exported.stayed, ["data/trees.geojson"]);
    // The table opens on the other computer without it, and goes without trees.
    let sites = site.dir.with_extension("opened");
    let _ = std::fs::remove_dir_all(&sites);
    std::fs::create_dir_all(&sites).unwrap();
    let opened = crate::package::import(&out, &sites).unwrap();
    let there = Site::load(&opened.dir).unwrap();
    assert!(!there.has_known(KnownKind::Trees));
    assert_eq!(there.bake().unwrap().1.trees, 0);
    for path in [&site.dir, &sites] {
        std::fs::remove_dir_all(path).unwrap();
    }
    std::fs::remove_file(out).unwrap();
}
