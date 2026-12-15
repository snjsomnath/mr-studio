//! Bringing data into a site without a running table (#320): OpenStreetMap, free elevation and
//! files, read and checked by `mrs_site::import` exactly as the editor's Add data does. The host
//! uses these behind `/api/data/*`; `mrstudio data` uses them from the command line, and the MCP
//! server through that. A running table notices the change to site.json and records it.

use std::path::Path;

use mrs_site::elevation;
use mrs_site::import::{self, Options, Report, Target};
use mrs_site::osm::{self, OsmLayer};
use mrs_site::Site;
use serde_json::Value;

/// Each elevation tile is asked for this many times before the fetch gives up.
const ELEVATION_TRIES: u32 = 3;

/// The refusal when no Overpass server answered.
pub fn osm_offline(target: &Target, detail: String) -> Report {
    tracing::warn!("OpenStreetMap fetch failed: {detail}");
    Report::refused(
        target,
        "osm.offline",
        if detail.starts_with("every server") {
            // Resting servers or the day's queries used up (#1192): asking anyway is what gets an address banned.
            format!("OpenStreetMap was not asked, so this computer does not get banned: {detail}.")
        } else {
            format!("No OpenStreetMap server answered (last: {detail}). Check the internet connection and try again in a few minutes.")
        },
        "OpenStreetMap did not answer.",
    )
}

/// One layer's share of an Overpass answer as GeoJSON; nothing mapped there is a refusal.
pub fn osm_collection(target: &Target, layer: OsmLayer, answer: &Value) -> Result<Vec<u8>, Report> {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let collection = osm::to_geojson(layer, answer, &osm::date(now));
    if osm::count(&collection) == 0 {
        let words = osm::nothing_found(layer);
        return Err(Report::refused(target, "osm.empty", words.clone(), words));
    }
    Ok(serde_json::to_vec(&collection).expect("json"))
}

/// The table's extent plus a margin, as OpenStreetMap and the elevation service are asked for it.
pub fn site_bounds(site_dir: &Path, target: &Target) -> Result<[f64; 4], Report> {
    Site::load(site_dir)
        .map(|site| osm::bounds(&site))
        .map_err(|e| Report::refused(target, "site.unreadable", e.to_string(), e.to_string()))
}

/// The most features a web feature service (WFS) is asked for around the table (#1097).
const WFS_MOST: usize = 20_000;

/// The GetFeature address for one feature type around the table, as GeoJSON in lon/lat (#1097).
/// Any query the service address carries is kept; the WFS keys are ours.
pub fn wfs_url(service: &str, type_name: &str, bounds: [f64; 4]) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(service.trim()).map_err(|e| format!("the service address is not a web address: {e}"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("the service address must start with http:// or https://".into());
    }
    if type_name.trim().is_empty() {
        return Err("say which feature type to fetch".into());
    }
    const OURS: [&str; 8] = ["service", "version", "request", "typenames", "typename", "outputformat", "srsname", "bbox"];
    let kept: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(k, _)| !OURS.contains(&k.to_ascii_lowercase().as_str()) && k.to_ascii_lowercase() != "count")
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    let [w, s, e, n] = bounds;
    url.query_pairs_mut()
        .clear()
        .extend_pairs(kept)
        .append_pair("SERVICE", "WFS")
        .append_pair("VERSION", "2.0.0")
        .append_pair("REQUEST", "GetFeature")
        .append_pair("TYPENAMES", type_name.trim())
        .append_pair("COUNT", &WFS_MOST.to_string())
        .append_pair("OUTPUTFORMAT", "application/json")
        .append_pair("SRSNAME", "EPSG:4326")
        .append_pair("BBOX", &format!("{s},{w},{n},{e},urn:ogc:def:crs:EPSG::4326"));
    Ok(url)
}

/// Lon/lat order for every coordinate of a GeoJSON answer. Asked for in EPSG:4326 with the
/// `urn:` form, WFS 2.0 servers answer lat/lon; GeoServer and ArcGIS answer GeoJSON in lon/lat
/// anyway. The table's own place decides: a first point that only makes sense swapped is swapped.
fn lon_lat_first(collection: &mut Value, bounds: [f64; 4]) {
    fn first(v: &Value) -> Option<(f64, f64)> {
        match v {
            Value::Array(items) if items.len() >= 2 && items[0].is_number() && items[1].is_number() => {
                Some((items[0].as_f64()?, items[1].as_f64()?))
            }
            Value::Array(items) => items.iter().find_map(first),
            _ => None,
        }
    }
    fn swap(v: &mut Value) {
        if let Value::Array(items) = v {
            if items.len() >= 2 && items[0].is_number() && items[1].is_number() {
                items.swap(0, 1);
            } else {
                items.iter_mut().for_each(swap);
            }
        }
    }
    let Some(features) = collection.get_mut("features").and_then(Value::as_array_mut) else { return };
    let Some((a, b)) = features.iter().find_map(|f| f.pointer("/geometry/coordinates").and_then(first)) else { return };
    let [w, s, e, n] = bounds;
    let near = |lon: f64, lat: f64| lon >= w - 1.0 && lon <= e + 1.0 && lat >= s - 1.0 && lat <= n + 1.0;
    if !near(a, b) && near(b, a) {
        for f in features.iter_mut() {
            if let Some(c) = f.pointer_mut("/geometry/coordinates") {
                swap(c);
            }
        }
    }
}

/// Asks a web feature service (WFS) for one feature type around the table, as a GeoJSON file
/// `import_file` takes (#1097). Nothing there is a refusal, as with OpenStreetMap.
pub async fn wfs_for(site_dir: &Path, target: &Target, service: &str, type_name: &str) -> Result<Vec<u8>, Report> {
    let bounds = site_bounds(site_dir, target)?;
    let refuse = |code: &'static str, words: String| Report::refused(target, code, words.clone(), words);
    let url = wfs_url(service, type_name, bounds).map_err(|why| refuse("wfs.address", why))?;
    let client = reqwest::Client::builder()
        .user_agent(concat!("MR Studio/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(90))
        .build()
        .map_err(|e| refuse("wfs.offline", e.to_string()))?;
    let answer = client.get(url.clone()).send().await.map_err(|e| {
        refuse("wfs.offline", format!("The map service did not answer ({e}). Check the internet connection and try again."))
    })?;
    let status = answer.status();
    let bytes = answer.bytes().await.map_err(|e| refuse("wfs.offline", format!("The map service stopped answering ({e}).")))?;
    if !status.is_success() {
        let text = String::from_utf8_lossy(&bytes[..bytes.len().min(300)]).into_owned();
        return Err(refuse("wfs.refused", format!("The map service answered {status}: {text}")));
    }
    let mut collection: Value = serde_json::from_slice(&bytes).map_err(|_| {
        let text = String::from_utf8_lossy(&bytes[..bytes.len().min(300)]).into_owned();
        refuse("wfs.refused", format!("The map service did not send GeoJSON: {text}"))
    })?;
    let count = collection.get("features").and_then(Value::as_array).map_or(0, Vec::len);
    if count == 0 {
        return Err(refuse("wfs.empty", format!("The service has no {type_name} around the table.")));
    }
    lon_lat_first(&mut collection, bounds);
    tracing::info!("WFS {type_name}: {count} features from {}", url.host_str().unwrap_or("?"));
    Ok(serde_json::to_vec(&collection).expect("json"))
}

/// Asks OpenStreetMap for one layer around the table, as a GeoJSON file `import_file` takes.
pub async fn osm_for(site_dir: &Path, target: &Target) -> Result<Vec<u8>, Report> {
    let layer = OsmLayer::for_target(target).map_err(|why| Report::refused(target, "osm.unavailable", why.clone(), why))?;
    let bounds = site_bounds(site_dir, target)?;
    let say = |words: String| tracing::info!("{words}");
    let answer = crate::overpass::ask(&|b| osm::query(layer, b), bounds, &say).await.map_err(|detail| osm_offline(target, detail))?;
    osm_collection(target, layer, &answer)
}

/// Fetches free elevation around the table (Terrarium tiles on AWS, no key) as a GeoTIFF
/// `import_data` takes for the ground. The refusal is a report, as for OpenStreetMap.
pub async fn elevation_for(site_dir: &Path, target: &Target) -> Result<Vec<u8>, Report> {
    if *target != Target::Terrain {
        let why = "Free elevation is only for the ground.".to_string();
        return Err(Report::refused(target, "elevation.unavailable", why.clone(), why));
    }
    let dir = site_dir.to_path_buf();
    let bounds = tokio::task::spawn_blocking(move || Site::load(&dir).map(|site| osm::bounds(&site)))
        .await
        .map_err(|e| e.to_string())
        .and_then(|r| r.map_err(|e| e.to_string()))
        .map_err(|e| Report::refused(target, "site.unreadable", e.clone(), e))?;
    let offline = |detail: String| {
        tracing::warn!("elevation fetch failed: {detail}");
        Report::refused(
            target,
            "elevation.offline",
            "We can't reach the free elevation service right now. Check the internet connection and try again in a minute.",
            "The elevation service did not answer.",
        )
    };
    let client = reqwest::Client::builder()
        .user_agent("MR Studio")
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| offline(e.to_string()))?;
    let base = std::env::var("MRS_ELEVATION_URL").ok();
    let mut tasks = tokio::task::JoinSet::new();
    for id in elevation::tiles(bounds) {
        let client = client.clone();
        let url = match &base {
            Some(base) => format!("{base}/{}/{}/{}.png", id.z, id.x, id.y),
            None => id.url(),
        };
        tasks.spawn(async move {
            let mut last = String::new();
            for attempt in 0..ELEVATION_TRIES {
                if attempt > 0 {
                    tokio::time::sleep(std::time::Duration::from_secs(1 << (attempt - 1))).await;
                }
                match client.get(&url).send().await {
                    Ok(response) if response.status().is_success() => match response.bytes().await {
                        Ok(bytes) => return elevation::decode(&bytes).map(|heights| (id, heights)).map_err(|e| format!("{url}: {e}")),
                        Err(e) => last = format!("{url}: {e}"),
                    },
                    Ok(response) => last = format!("{url} answered {}", response.status()),
                    Err(e) => last = format!("{url}: {e}"),
                }
            }
            Err(last)
        });
    }
    let mut tiles = Vec::new();
    while let Some(done) = tasks.join_next().await {
        tiles.push(done.map_err(|e| offline(e.to_string()))?.map_err(offline)?);
    }
    tokio::task::spawn_blocking(move || elevation::geotiff(bounds, &tiles))
        .await
        .map_err(|e| offline(e.to_string()))?
        .map_err(|e| Report::refused(target, "elevation.unreadable", format!("The elevation could not be read: {e}"), e))
}

/// Reads and checks a file for `target` against the site as it is on disk and, with `write`,
/// saves it and wires it into site.json. A blocker leaves the site untouched; the report is the
/// same either way.
pub fn import_file(site_dir: &Path, target: &str, filename: &str, bytes: &[u8], options: Options, write: bool) -> Result<Report, String> {
    let target = Target::parse(target)?;
    let site = Site::load(site_dir).map_err(|e| e.to_string())?;
    let prepared = import::inspect(&site, &target, filename, bytes, options);
    if !write || !prepared.report.ok {
        return Ok(prepared.report);
    }
    import::apply(&site, prepared).map(|(_, report)| report).map_err(|e| e.to_string())
}

/// The note a free-elevation import carries.
pub fn elevation_note(report: &mut Report) {
    report.note(
        "source.elevation",
        format!(
            "From {}. About 30 m detail in most places: fine for hills, too coarse for kerbs and steps on a campus-sized table.",
            elevation::ATTRIBUTION
        ),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wfs_request_keeps_the_service_query_and_asks_around_the_table() {
        let url = wfs_url("https://geodata.scb.se/geoserver/stat/wfs?version=1.1.0&map=x", "stat:Tatorter_2023", [11.9, 57.6, 12.0, 57.7])
            .unwrap();
        let q: std::collections::HashMap<String, String> = url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
        assert_eq!(q["map"], "x");
        assert!(!q.contains_key("version"));
        assert_eq!(q["VERSION"], "2.0.0");
        assert_eq!(q["TYPENAMES"], "stat:Tatorter_2023");
        assert_eq!(q["BBOX"], "57.6,11.9,57.7,12,urn:ogc:def:crs:EPSG::4326");
        assert!(wfs_url("ftp://x", "a", [0.0; 4]).is_err());
        assert!(wfs_url("https://x", " ", [0.0; 4]).is_err());
    }

    #[test]
    fn wfs_points_in_lat_lon_are_turned_round() {
        let bounds = [11.9, 57.6, 12.0, 57.7];
        let mut swapped = serde_json::json!({"features": [{"geometry": {"type": "Point", "coordinates": [57.65, 11.95]}}]});
        lon_lat_first(&mut swapped, bounds);
        assert_eq!(swapped["features"][0]["geometry"]["coordinates"], serde_json::json!([11.95, 57.65]));
        let mut right =
            serde_json::json!({"features": [{"geometry": {"type": "LineString", "coordinates": [[11.95, 57.65], [11.96, 57.66]]}}]});
        lon_lat_first(&mut right, bounds);
        assert_eq!(right["features"][0]["geometry"]["coordinates"][0], serde_json::json!([11.95, 57.65]));
    }
}
