//! MR Studio local host: serves the surfaces and the active site, runs the session
//! hub and fronts the compute engine. The desktop shell embeds it; `mrstudio dev`
//! runs it on its own. Contract in `docs/contracts/session.md`.

mod basemap;
pub mod bridge;
mod calibration;
pub mod data;
pub mod datafeeds;
pub mod diagnostics;
mod drawings;
mod engine_bridge;
pub mod field;
pub mod git_signin;
pub mod health;
mod hub;
pub mod kept;
pub mod layers;
mod model;
mod osm_fetch;
mod places;
pub mod rasters;
mod recording_pictures;
pub mod relay;
pub mod services;
pub mod sources;
mod transit;
mod tree;
mod whatif;
mod wms;
mod ws;

use parking_lot::RwLock;
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::path::PathBuf;
use std::sync::Arc;

use anyhow::Context as _;
use axum::body::Bytes;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use mrs_engine::Backend;
use mrs_site::history::{By, Change};
use mrs_site::import::{self, Options, Report, Target};
use mrs_site::osm::{self, OsmLayer};
use mrs_site::Site;
use serde_json::{json, Value};
use tower_http::services::{ServeDir, ServeFile};
use tower_http::set_header::SetResponseHeader;

pub use calibration::Calibration;
pub use engine_bridge::EngineHandle;
pub use hub::{
    default_recordings_dir, edit_recording, export_checks, host_details, keep_recording_longer, list_recordings, log_without_media,
    playback_table, protocol_schema, recording_folder, recording_seats, remove_participant, replay, research_export, save_host_details,
    seek, Catalogue, Chapter, HostDetails, Hub, RecordingInfo, ResearchExport, Role, SessionOptions, CONSENT_VERSION, KEEP_DAYS,
    MAX_RECORDING, PROTOCOL, RECORDING_FORMAT,
};
pub use layers::{Control, ControlKind, LayerDef, Tool, ToolKind};
pub use sources::Sources;

#[derive(Debug, Clone)]
pub struct HostConfig {
    /// The site package to run.
    pub site_dir: PathBuf,
    /// Folder holding the core layer packages (`<id>/layer.json`).
    pub layers_dir: PathBuf,
    /// Built surfaces to serve. Without it only the API, site files and WebSocket are served.
    pub web_dir: Option<PathBuf>,
    pub bind: SocketAddr,
    pub backend: Backend,
    /// Phone limits and the address phones join at.
    pub session: SessionOptions,
    /// The app's outside services and their keys (#41). The app shares one with its Sources page.
    pub sources: Arc<Sources>,
    /// Whether the table's own programs run (#506): the services it starts and its layers'
    /// code. With false the table opens as data: services are held and its own layers draw
    /// nothing and say why. The app asks before a table from elsewhere runs its programs.
    pub programs: bool,
}

pub struct AppState {
    pub hub: Hub,
    pub engine: EngineHandle,
    pub site: Site,
    /// The site's digital twin in its wire form, built from the baked scene and rebuilt
    /// when imported data changes the scene.
    pub twin: RwLock<Bytes>,
    pub calibration: Calibration,
    /// Outside services and their keys. Surfaces reach them through the host only.
    pub sources: Arc<Sources>,
    /// Windows' signs of life and recovered incidents, for running unattended (#79).
    pub health: health::Health,
    transit: transit::Cache,
    /// One import at a time.
    imports: tokio::sync::Mutex<()>,
    /// Recent OpenStreetMap answers, one per layer and place, so Import brings in what the
    /// preview (or a fetch of everything, #310) got without asking again.
    osm_cache: parking_lot::Mutex<std::collections::HashMap<String, OsmFetch>>,
    /// What an OpenStreetMap fetch is doing now, in words ("Asking OpenStreetMap, part 2 of 4"), for
    /// `GET /api/data/osm/status` (#424). Empty when nothing is being asked.
    osm_status: parking_lot::Mutex<String>,
    /// `POST /api/data/osm` fetches running on the host, so a request can leave and come back (#794).
    osm_jobs: osm_fetch::Jobs,
    /// The join page's WebRTC bridge (#275): at most one surface carries phones at a time.
    bridge: bridge::BridgeSlot,
    /// The host's own router, for answering phones that come through a relay or the bridge.
    links: std::sync::OnceLock<Router>,
    /// The site's outside compute (#278), started with the host and stopped with it.
    pub services: services::Services,
    /// The latest picture each layer's table sent for its controller (`ctx.view`, #351), by layer instance.
    views: parking_lot::Mutex<std::collections::HashMap<String, LayerView>>,
    /// The field walk's spots, photos and sounds from visitors' phones (#445).
    pub field: field::Field,
    /// Wrong join codes by address, so a code cannot be guessed by trying them all (#504).
    pub(crate) tries: ws::Tries,
    /// Rasters laid on the grid, kept once read (#534).
    pub rasters: rasters::Rasters,
    /// Datasets from web feeds (#820): when each is due and how the last fetch went.
    pub feeds: datafeeds::Feeds,
}

/// A picture a layer's table sent for the controller: the Magnifier's view under its glass.
struct LayerView {
    revision: u64,
    kind: &'static str,
    bytes: Bytes,
}

/// One OpenStreetMap fetch: when, and the GeoJSON it became. Kept by layer and ground.
struct OsmFetch {
    at: std::time::Instant,
    bytes: Vec<u8>,
}

/// What a fetch is kept under: the layer and the ground it covers.
fn osm_key(layer: OsmLayer, bounds: [f64; 4]) -> String {
    format!("{layer:?} {bounds:?}")
}

/// How long a fetch is reused: long enough to look at the preview, short enough to stay fresh.
const OSM_REUSE: std::time::Duration = std::time::Duration::from_secs(15 * 60);

/// The largest file `/api/data/*` accepts.
pub const MAX_IMPORT_BYTES: usize = 256 * 1024 * 1024;

impl AppState {
    /// Packs the running table into one `.mrstable` file at `out` (#85). The package lists the
    /// outside sources its layers use, named as this computer knows them, and never their keys.
    pub fn export_table(&self, out: &std::path::Path, app: &str) -> Result<mrs_site::package::Exported, String> {
        self.export_table_stamped(out, app, None)
    }

    /// [`Self::export_table`], with the licence it is exported under written in (#732).
    pub fn export_table_stamped(
        &self,
        out: &std::path::Path,
        app: &str,
        licence: Option<serde_json::Value>,
    ) -> Result<mrs_site::package::Exported, String> {
        let known = self.sources.list();
        let used = self.hub.sources_in_use();
        let needs = used["sources"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|u| {
                let id = u["source"].as_str().unwrap_or_default().to_string();
                let connection = known.iter().find(|v| v.connection.id == id).map(|v| &v.connection);
                mrs_site::package::SourceNeed {
                    kind: connection
                        .and_then(|c| serde_json::to_value(c.kind).ok())
                        .and_then(|k| k.as_str().map(str::to_string))
                        .unwrap_or_default(),
                    name: connection.map(|c| c.name.clone()).unwrap_or_default(),
                    layers: u["layers"].as_array().into_iter().flatten().filter_map(|l| l["name"].as_str().map(str::to_string)).collect(),
                    id,
                }
            })
            .collect();
        mrs_site::package::export_stamped(&self.site.dir, out, needs, app, licence).map_err(|e| e.to_string())
    }
}

/// The sources a table needs that are not set up on this computer, or have no key yet.
pub fn missing_sources(sources: &Sources, needs: &[mrs_site::package::SourceNeed]) -> Vec<mrs_site::package::SourceNeed> {
    let known = sources.list();
    needs.iter().filter(|n| !known.iter().any(|v| v.connection.id == n.id && v.ready)).cloned().collect()
}

impl AppState {
    /// Handles a `calibration.*` request and tells every surface what changed. The desktop
    /// shell's calibration tab uses this directly; surfaces reach it over the WebSocket.
    pub fn calibration_request(&self, method: &str, p: &Value) -> Result<Value, String> {
        let (result, event) = self.calibration.request(method, p)?;
        if let Some((name, payload)) = event {
            self.hub.emit(name, payload);
        }
        Ok(result)
    }

    /// Reads and checks a file for `target` and, with `write`, saves it into the site,
    /// re-bakes the scene, swaps it into the engine and tells every surface (`site.changed`).
    /// The report is the same either way; a blocker leaves the site untouched.
    /// Asks OpenStreetMap for one layer around the table, as a GeoJSON file `import_data` takes.
    /// The refusal is a report: no network, a busy server, or nothing mapped there.
    pub async fn fetch_osm(&self, target: &Target) -> Result<Vec<u8>, Report> {
        let layer = OsmLayer::for_target(target).map_err(|why| Report::refused(target, "osm.unavailable", why.clone(), why))?;
        let bounds = self.osm_bounds(target).await?;
        // The preview and the import ask for the same thing a minute apart: the second one reuses the first.
        let key = osm_key(layer, bounds);
        if let Some(bytes) = self.osm_cached(&key) {
            return Ok(bytes);
        }
        let answer = self.ask_overpass(&|b| osm::query(layer, b), bounds).await.map_err(|detail| data::osm_offline(target, detail))?;
        self.osm_keep(target, layer, key, &answer)
    }

    /// Asks OpenStreetMap once for several layers (#310), and keeps each layer's share for the
    /// import that follows, so bringing them in asks nothing more. Each target gets its own
    /// answer: how many features it has, or the refusal `fetch_osm` would give.
    pub async fn fetch_osm_all(&self, targets: &[Target]) -> Vec<(Target, Result<usize, Report>)> {
        let mut results: Vec<(Target, Result<usize, Report>)> = Vec::new();
        let mut wanted: Vec<(Target, OsmLayer, String)> = Vec::new();
        let mut bounds = None;
        for target in targets {
            let layer = match OsmLayer::for_target(target) {
                Ok(layer) => layer,
                Err(why) => {
                    results.push((target.clone(), Err(Report::refused(target, "osm.unavailable", why.clone(), why))));
                    continue;
                }
            };
            let b = match bounds {
                Some(b) => b,
                None => match self.osm_bounds(target).await {
                    Ok(b) => *bounds.insert(b),
                    Err(report) => {
                        results.push((target.clone(), Err(report)));
                        continue;
                    }
                },
            };
            let key = osm_key(layer, b);
            match self.osm_cached(&key) {
                Some(bytes) => {
                    let count = serde_json::from_slice::<Value>(&bytes).map_or(0, |v| osm::count(&v));
                    results.push((target.clone(), Ok(count)));
                }
                None => wanted.push((target.clone(), layer, key)),
            }
        }
        if let (false, Some(bounds)) = (wanted.is_empty(), bounds) {
            let layers: Vec<OsmLayer> = wanted.iter().map(|(_, layer, _)| *layer).collect();
            match self.ask_overpass(&|b| osm::query_all(&layers, b), bounds).await {
                Ok(answer) => {
                    for (target, layer, key) in wanted {
                        let kept = self.osm_keep(&target, layer, key, &answer);
                        let count = kept.map(|bytes| serde_json::from_slice::<Value>(&bytes).map_or(0, |v| osm::count(&v)));
                        results.push((target, count));
                    }
                }
                Err(detail) => {
                    for (target, _, _) in wanted {
                        results.push((target.clone(), Err(data::osm_offline(&target, detail.clone()))));
                    }
                }
            }
        }
        // In the order asked.
        results.sort_by_key(|(target, _)| targets.iter().position(|t| t == target));
        results
    }

    /// The table's extent plus a margin, as OpenStreetMap is asked for it.
    async fn osm_bounds(&self, target: &Target) -> Result<[f64; 4], Report> {
        let dir = self.site.dir.clone();
        tokio::task::spawn_blocking(move || Site::load(&dir).map(|site| osm::bounds(&site)))
            .await
            .map_err(|e| e.to_string())
            .and_then(|r| r.map_err(|e| e.to_string()))
            .map_err(|e| Report::refused(target, "site.unreadable", e.clone(), e))
    }

    fn osm_cached(&self, key: &str) -> Option<Vec<u8>> {
        let mut cache = self.osm_cache.lock();
        cache.retain(|_, f| f.at.elapsed() < OSM_REUSE);
        cache.get(key).map(|f| f.bytes.clone())
    }

    /// One layer's share of an Overpass answer as GeoJSON, kept for the import; empty is a refusal.
    fn osm_keep(&self, target: &Target, layer: OsmLayer, key: String, answer: &Value) -> Result<Vec<u8>, Report> {
        let bytes = data::osm_collection(target, layer, answer)?;
        self.osm_cache.lock().insert(key, OsmFetch { at: std::time::Instant::now(), bytes: bytes.clone() });
        Ok(bytes)
    }

    /// Asks Overpass in tiles (`data::ask_overpass`), keeping what it is doing for the status endpoint.
    async fn ask_overpass(&self, query_for: &(dyn Fn([f64; 4]) -> String + Sync), bounds: [f64; 4]) -> Result<Value, String> {
        let say = |words: String| *self.osm_status.lock() = words;
        let answer = data::ask_overpass(query_for, bounds, &say).await;
        self.osm_status.lock().clear();
        answer
    }

    /// What an OpenStreetMap fetch is doing now, or "" (#424).
    pub fn osm_status(&self) -> String {
        self.osm_status.lock().clone()
    }

    /// Fetches free elevation around the table as a GeoTIFF (`data::elevation_for`).
    pub async fn fetch_elevation(&self, target: &Target) -> Result<Vec<u8>, Report> {
        data::elevation_for(&self.site.dir, target).await
    }

    pub async fn import_data(&self, target: &str, filename: &str, bytes: Vec<u8>, options: Options, write: bool) -> Result<Report, String> {
        let target = Target::parse(target)?;
        let _one = self.imports.lock().await;
        let dir = self.site.dir.clone();
        let filename = filename.to_string();
        let history = self.hub.history();
        // The site as it is on disk now: earlier imports and scene edits included.
        let (updated, report) = tokio::task::spawn_blocking(move || -> Result<(Option<(Site, Option<Change>)>, Report), String> {
            let site = Site::load(&dir).map_err(|e| e.to_string())?;
            let prepared = import::inspect(&site, &target, &filename, &bytes, options);
            if !write || !prepared.report.ok {
                return Ok((None, prepared.report));
            }
            let what = import_words(&target);
            let history = history.clone();
            let mut history = history.lock();
            let ((site, report), change) = history
                .write(By::Import, format!("Brought in {what}"), None, || import::apply(&site, prepared))
                .map_err(|e| e.to_string())?;
            drop(history);
            Ok((Some((site, change)), report))
        })
        .await
        .map_err(|e| e.to_string())??;
        let Some((site, change)) = updated else { return Ok(report) };
        if let Some(change) = &change {
            self.hub.history_changed(&change.revision, false);
            // The hub plays from its own copy of the table: without this, the next edit it saves
            // (adding Wind, which makes computed data) wrote the library back as it was before the import.
            self.hub.reload(&site, change).map_err(|e| format!("{e:#}"))?;
        }

        let rebuilt = tokio::task::spawn_blocking(move || -> anyhow::Result<_> {
            let (scene, stats) = site.bake()?;
            tracing::info!("re-baked after import: {} buildings, {} trees", stats.buildings, stats.trees);
            let twin = Bytes::from(site.twin(&scene)?.encode());
            Ok((scene, twin, site.info()))
        })
        .await
        .map_err(|e| e.to_string())?;
        let (scene, twin, info) = rebuilt.map_err(|e| format!("the data was saved, but the scene could not be rebuilt: {e}"))?;
        self.engine.load_scene(scene).await?;
        *self.twin.write() = twin;
        self.hub.site_changed(info);
        Ok(report)
    }
}

impl AppState {
    /// Renames, moves, resizes or turns the table (`Site::place`), re-bakes the scene for the
    /// ground it now covers and tells every surface (`site.changed`).
    pub async fn place_site(&self, place: mrs_site::Place) -> Result<mrs_site::SiteInfo, String> {
        let _one = self.imports.lock().await;
        let dir = self.site.dir.clone();
        let history = self.hub.history();
        let rebuilt = tokio::task::spawn_blocking(move || -> Result<_, String> {
            let before = Site::load(&dir).map_err(|e| e.to_string())?;
            let summary = place_words(&before, &place);
            let (site, change) = history.lock().write(By::Editor, summary, None, || before.place(&place)).map_err(|e| e.to_string())?;
            if let Some(change) = &change {
                tracing::info!("history: {}", change.revision.summary);
            }
            let (scene, stats) = site.bake().map_err(|e| format!("the table was moved, but its scene could not be rebuilt: {e}"))?;
            tracing::info!("re-baked after a move: {} buildings, {} trees", stats.buildings, stats.trees);
            let twin = Bytes::from(site.twin(&scene).map_err(|e| e.to_string())?.encode());
            Ok((scene, twin, site.info(), site.manifest.origin, change, site))
        })
        .await
        .map_err(|e| e.to_string())?;
        let (scene, twin, info, origin, change, site) = rebuilt?;
        if let Some(change) = &change {
            self.hub.history_changed(&change.revision, false);
            self.hub.reload(&site, change).map_err(|e| format!("{e:#}"))?;
        }
        self.engine.relocate(scene, origin).await?;
        *self.twin.write() = twin;
        self.hub.site_changed(info.clone());
        Ok(info)
    }
}

/// The keys of site.json a running table takes without re-baking its ground or reloading its surfaces.
const LIVE_KEYS: [&str; 12] =
    ["layers", "groups", "base", "at_rest", "top", "labels", "palette", "tv", "display", "name", "timezone", "branding"];

impl AppState {
    /// `history.list`, `history.get { revision }` (#395), `history.undo`, `history.redo` and `history.restore { revision }` (#72).
    /// Undo and redo walk the history; restore brings back any kept revision as a new one.
    /// A `field.*` request (#445): spots from phones, removed by the controller. A change to the
    /// list of spots reaches every Field walk layer as its `revision`, so its views fetch it again.
    pub fn field_request(&self, role: hub::Role, surface: u64, method: &str, p: &Value) -> Result<Value, String> {
        if method == "field.add" && !self.hub.has_package(field::PACKAGE) {
            return Err("this table has no field walk".into());
        }
        let seat = if role == hub::Role::Phone { self.hub.participant_of(surface) } else { None };
        let (answer, revision) = self.field.request(role, method, p, seat)?;
        if let Some(revision) = revision {
            self.hub.poke(field::PACKAGE, "revision", json!(revision));
        }
        Ok(answer)
    }

    /// The idle reset put the table back to rest: what visitors made and the table keeps only
    /// for a visit (`keep: "visit"` on its `visitors` dataset) goes, so the next visitors start
    /// clean. The field walk is the visitor data a table collects today.
    pub fn visit_over(&self) {
        let Ok(site) = Site::load(&self.site.dir) else { return };
        let for_a_visit = site
            .manifest
            .data
            .values()
            .any(|d| d.source == mrs_site::model::DataSource::Visitors && d.keep == Some(mrs_site::model::Keep::Visit));
        if !for_a_visit {
            return;
        }
        match self.field.request(hub::Role::Dev, "field.clear", &json!({}), None) {
            Ok((answer, revision)) => {
                tracing::info!("the visit is over: {} field walk spots cleared", answer["removed"]);
                self.hub.poke(field::PACKAGE, "shown", json!(""));
                if let Some(revision) = revision {
                    self.hub.poke(field::PACKAGE, "revision", json!(revision));
                }
            }
            Err(e) => tracing::warn!("the visit is over, but the field walk could not be cleared: {e}"),
        }
    }

    /// `layer.action` on a Field walk: `remove` deletes the spot it shows, `clear` the whole walk.
    pub fn field_action(&self, role: hub::Role, p: &Value) -> Result<(), String> {
        let Some((package, params)) = p["layer"].as_str().and_then(|l| self.hub.instance_params(l)) else { return Ok(()) };
        if package != field::PACKAGE {
            return Ok(());
        }
        let (method, what) = match p["action"].as_str() {
            Some("remove") => ("field.remove", json!({ "id": params.get("shown").cloned().unwrap_or(Value::Null) })),
            Some("clear") => ("field.clear", json!({})),
            _ => return Ok(()),
        };
        let (_, revision) = self.field.request(role, method, &what, None)?;
        self.hub.poke(field::PACKAGE, "shown", json!(""));
        if let Some(revision) = revision {
            self.hub.poke(field::PACKAGE, "revision", json!(revision));
        }
        Ok(())
    }

    /// `layer.action save` on a Field walk (#628): the walk becomes the table's `fieldwalk`
    /// dataset, points with what walkers said about them (`kind`, `feeling`, `note`), through
    /// Add data, so it is in the history and the data tree. Rain gardens and drains in it reach
    /// stormwater (`scene.surfaces`). Saving again keeps the earlier walk as an older version.
    pub async fn field_save(&self, role: hub::Role, p: &Value) -> Result<Option<Report>, String> {
        let Some((package, _)) = p["layer"].as_str().and_then(|l| self.hub.instance_params(l)) else { return Ok(None) };
        if package != field::PACKAGE || p["action"].as_str() != Some("save") {
            return Ok(None);
        }
        if !matches!(role, hub::Role::Tv | hub::Role::Dev) {
            return Err("only the controller saves the walk".into());
        }
        let walk = self.field.geojson();
        if walk["features"].as_array().is_none_or(|f| f.is_empty()) {
            return Err("the walk has no spots to save yet".into());
        }
        let bytes = serde_json::to_vec_pretty(&walk).map_err(|e| e.to_string())?;
        let report = self.import_data("data:fieldwalk", "fieldwalk.geojson", bytes, Options::default(), true).await?;
        if !report.ok {
            return Err(report.issues.iter().map(|i| i.message.clone()).collect::<Vec<_>>().join(" "));
        }
        Ok(Some(report))
    }

    pub async fn history_request(&self, role: Role, surface: u64, method: &str, p: &Value) -> Result<Value, String> {
        if role.from_a_phone() {
            return Err("phones cannot see the table's history".into());
        }
        if method == "history.list" {
            return Ok(self.hub.history_list());
        }
        if method == "history.get" {
            // A kept version and the one before it (#395): the editor shows what the change did.
            let rev = p["revision"].as_u64().ok_or("missing revision")?;
            let (before, after) = self.hub.history().lock().texts(rev).ok_or("that revision is no longer kept")?;
            let parse = |t: &str| serde_json::from_str::<Value>(t).unwrap_or(Value::Null);
            return Ok(json!({ "revision": rev, "before": before.as_deref().map_or(Value::Null, parse), "after": parse(&after) }));
        }
        if !role.may_compose() {
            return Err("this surface cannot change the table".into());
        }
        let rev = p["revision"].as_u64();
        if method == "history.restore" && rev.is_none() {
            return Err("missing revision".into());
        }
        let _one = self.imports.lock().await;
        let history = self.hub.history();
        let method_owned = method.to_string();
        let dir = self.site.dir.clone();
        let (change, from) = tokio::task::spawn_blocking(move || -> Result<(Change, u64), String> {
            let mut history = history.lock();
            let from = history.head().rev;
            let change = match method_owned.as_str() {
                "history.undo" => history.undo(),
                "history.redo" => history.redo(),
                "history.restore" => history.restore(rev.unwrap_or_default(), Some(surface)),
                other => Err(format!("unknown method '{other}'")),
            }?;
            // A version from before a Discard (#931) names data it moved aside: put it back.
            let back = mrs_site::autosave::bring_back(&dir, &change.after);
            if !back.is_empty() {
                tracing::info!("brought back from discarded: {}", back.join(", "));
            }
            Ok((change, from))
        })
        .await
        .map_err(|e| e.to_string())??;
        if let Err(e) = self.apply_change(&change).await {
            // That version does not load as the table now is: leave site.json as it was.
            let history = self.hub.history();
            let _ = tokio::task::spawn_blocking(move || history.lock().step_back(from)).await;
            return Err(format!("that version of the table could not be opened: {e}"));
        }
        self.hub.history_changed(&change.revision, method != "history.restore");
        Ok(self.hub.history_list())
    }

    /// AutoSave (#931): `save.state`, `save.autosave { on }`, `save.now` and `save.discard`.
    /// With AutoSave off the table still changes live; the save point is what Save moves and
    /// Discard goes back to (`mrs_site::autosave`). Every answer, and `save.changed`, is the
    /// state: `{ autosave, unsaved, saved_at?, saved? }`.
    pub async fn save_request(&self, role: Role, surface: u64, method: &str, p: &Value) -> Result<Value, String> {
        if role.from_a_phone() {
            return Err("phones cannot save the table".into());
        }
        let dir = self.site.dir.clone();
        if method == "save.state" {
            return Ok(self.hub.save_state());
        }
        if !role.may_compose() {
            return Err("this surface cannot change the table".into());
        }
        let _one = self.imports.lock().await;
        let mut discarded = None;
        match method {
            "save.autosave" => {
                let on = p["on"].as_bool().ok_or("missing on")?;
                tokio::task::spawn_blocking(move || mrs_site::autosave::set(&dir, on)).await.map_err(|e| e.to_string())??;
            }
            "save.now" => {
                tokio::task::spawn_blocking(move || mrs_site::autosave::save(&dir)).await.map_err(|e| e.to_string())??;
            }
            "save.discard" => {
                let history = self.hub.history();
                let (moved, change) = tokio::task::spawn_blocking(move || {
                    history.lock().write(By::History, "Discarded the unsaved changes", Some(surface), || mrs_site::autosave::discard(&dir))
                })
                .await
                .map_err(|e| e.to_string())??;
                if let Some(change) = &change {
                    tracing::info!("history: {}", change.revision.summary);
                    self.hub.history_changed(&change.revision, false);
                    self.apply_change(change).await.map_err(|e| format!("the saved version could not be opened: {e}"))?;
                }
                discarded = Some(moved);
            }
            other => return Err(format!("unknown method '{other}'")),
        }
        self.hub.save_changed();
        let mut state = self.hub.save_state();
        if let Some(moved) = discarded {
            state["discarded"] = json!(moved);
        }
        Ok(state)
    }

    /// Looks for a change to site.json made outside the host (the MCP server, a text editor,
    /// `git pull`), records it in the history and shows it on every surface. A file that does
    /// not load is recorded too, so it can be undone, and the table keeps what it shows.
    pub async fn check_outside(&self) {
        let Ok(_one) = self.imports.try_lock() else { return };
        let history = self.hub.history();
        let Ok(Some(change)) = tokio::task::spawn_blocking(move || history.lock().check_outside()).await else { return };
        tracing::info!("history: {}", change.revision.summary);
        self.hub.history_changed(&change.revision, false);
        if let Err(e) = self.apply_change(&change).await {
            tracing::warn!("site.json changed outside MR Studio and does not load: {e}");
            self.hub.emit("site.problem", json!({ "message": e, "revision": change.revision.rev }));
        }
    }

    /// Makes the running table match site.json after a change the hub did not make itself.
    async fn apply_change(&self, change: &Change) -> Result<(), String> {
        let dir = self.site.dir.clone();
        let deep_keys = change.keys.iter().any(|k| k != "data" && !LIVE_KEYS.contains(&k.as_str()));
        let data_changed = change.keys.iter().any(|k| k == "data" || k == "*");
        let ground = self.hub.ground_data();
        let loaded = tokio::task::spawn_blocking(move || -> Result<_, String> {
            let site = Site::load(&dir).map_err(|e| e.to_string())?;
            // A dataset the ground is baked from changed: bake again. Others play live.
            let ground_changed = data_changed && {
                let now: Vec<_> =
                    site.manifest.data.iter().filter(|(_, d)| d.known.is_some()).map(|(id, d)| (id.clone(), d.clone())).collect();
                now != ground
            };
            let rebuilt = if deep_keys || ground_changed {
                let (scene, _) = site.bake().map_err(|e| format!("the ground could not be rebuilt: {e}"))?;
                let twin = Bytes::from(site.twin(&scene).map_err(|e| e.to_string())?.encode());
                Some((scene, twin))
            } else {
                None
            };
            Ok((site, rebuilt))
        })
        .await
        .map_err(|e| e.to_string())??;
        let (site, rebuilt) = loaded;
        self.hub.reload(&site, change).map_err(|e| format!("{e:#}"))?;
        if let Some((scene, twin)) = rebuilt {
            self.engine.relocate(scene, site.manifest.origin).await?;
            *self.twin.write() = twin;
            self.hub.site_changed(site.info());
        }
        Ok(())
    }
}

/// "the buildings", for the history's "Brought in the buildings".
fn import_words(target: &Target) -> String {
    match target {
        Target::Buildings => "the buildings".into(),
        Target::Trees => "the trees".into(),
        Target::Water => "the water".into(),
        Target::Context => "the buildings around the table".into(),
        Target::Streets => "the streets".into(),
        Target::Walkways => "the walking paths".into(),
        Target::Trips => "the trips".into(),
        Target::Terrain => "the ground".into(),
        Target::Data(name) => format!("the {name} data"),
    }
}

/// What moving the table changed, in a few words.
fn place_words(site: &Site, place: &mrs_site::Place) -> String {
    let m = &site.manifest;
    let renamed = place.name.as_deref().is_some_and(|n| n.trim() != m.name);
    let moved = m.origin != place.origin;
    let resized = m.extent.width_m != place.extent.width_m || m.extent.height_m != place.extent.height_m || place.table_width_cm.is_some();
    let turned = m.extent.rotation_deg != place.extent.rotation_deg.rem_euclid(360.0);
    let mut parts = Vec::new();
    if renamed {
        parts.push("renamed");
    }
    if moved {
        parts.push("moved");
    }
    if resized {
        parts.push("resized");
    }
    if turned {
        parts.push("turned");
    }
    match parts.as_slice() {
        [] => "Changed the table's place".into(),
        [one] => format!("{} the table", capitalise(one)),
        [rest @ .., last] => format!("{} and {last} the table", capitalise(&rest.join(", "))),
    }
}

fn capitalise(s: &str) -> String {
    let mut c = s.chars();
    c.next().map_or_else(String::new, |f| f.to_uppercase().collect::<String>() + c.as_str())
}

/// A running host. Dropping it does not stop the server; call `shutdown`.
pub struct RunningHost {
    pub addr: SocketAddr,
    pub state: Arc<AppState>,
    app: Router,
    shutdown: tokio::sync::oneshot::Sender<()>,
    task: tokio::task::JoinHandle<()>,
}

impl RunningHost {
    pub async fn shutdown(self) {
        // The services' programs stop with the table, whatever else still holds the state (#999).
        self.state.services.stop();
        let _ = self.shutdown.send(());
        let _ = self.task.await;
    }

    /// Stops serving. Open connections get `grace` to close; after that the listener is
    /// released anyway, so the port is free for the next session.
    pub async fn stop(self, grace: std::time::Duration) {
        self.state.services.stop();
        let _ = self.shutdown.send(());
        let abort = self.task.abort_handle();
        if tokio::time::timeout(grace, self.task).await.is_err() {
            abort.abort();
        }
    }

    /// Whether the server is still serving. False after it stopped by itself, which only a
    /// failure does: the desktop app's watchdog then starts the table again (#79).
    pub fn is_serving(&self) -> bool {
        !self.task.is_finished()
    }

    /// Lets phones join through a relay (#89), besides the one from Sources and keys that
    /// `start` connects by itself. `mrstudio dev --relay` uses this.
    pub fn connect_relay(&self, link: relay::RelayLink) {
        relay::spawn(Arc::downgrade(&self.state), self.app.clone(), self.addr.port(), link);
    }

    /// Runs until the server stops.
    pub async fn wait(self) {
        let _ = self.task.await;
    }
}

/// Loads the site, bakes its scene, starts the engine and begins serving.
pub async fn start(config: HostConfig) -> anyhow::Result<RunningHost> {
    let site = Site::load(&config.site_dir).with_context(|| format!("loading site {}", config.site_dir.display()))?;
    let (scene, stats) = site.bake()?;
    tracing::info!(
        "site '{}': {}x{} cells at {} m, {} buildings, {} trees",
        site.manifest.id,
        scene.grid.width,
        scene.grid.height,
        scene.grid.cell_m,
        stats.buildings,
        stats.trees
    );
    let twin = site.twin(&scene)?;
    tracing::info!("twin: {} triangles", twin.triangle_count());
    let twin = Bytes::from(twin.encode());
    let calibration = Calibration::load(&site.dir);
    let catalog = layers::load_catalog(&site, &config.layers_dir, config.programs)?;
    let (incidents, mut incident_rx) = tokio::sync::mpsc::unbounded_channel();
    let engine = EngineHandle::spawn(config.backend, scene, site.manifest.origin, incidents)?;
    let info = engine.info().await?;
    tracing::info!("engine: {:?} backend{}", info.backend, info.adapter.as_ref().map(|a| format!(", {a}")).unwrap_or_default());

    let listener = tokio::net::TcpListener::bind(config.bind).await.with_context(|| format!("binding {}", config.bind))?;
    let addr = listener.local_addr()?;
    let join_base = config
        .session
        .public_url
        .clone()
        .or_else(|| reachable_ip(addr.ip()).map(|ip| format!("http://{}", SocketAddr::new(ip, addr.port()))));
    match &join_base {
        Some(base) => tracing::info!("phones join at {base}/phone"),
        None => tracing::info!("listening on this computer only; phones cannot join"),
    }
    let hub = Hub::new(&site, catalog, addr.port(), join_base, config.session.clone())?;
    let field = field::Field::open(&site.dir, (site.manifest.origin.lon, site.manifest.origin.lat), &hub.session().id);
    // The site's services start now and come up in the background; their incidents go to the operator log.
    let (service_incidents, mut service_incident_rx) = tokio::sync::mpsc::unbounded_channel::<String>();
    let services = services::Services::start(&site, config.programs, config.sources.clone(), move |message| {
        tracing::warn!("{message}");
        let _ = service_incidents.send(message);
    });
    let state = Arc::new(AppState {
        services,
        hub,
        engine,
        site,
        twin: RwLock::new(twin),
        calibration,
        sources: config.sources.clone(),
        transit: Default::default(),
        imports: Default::default(),
        osm_cache: Default::default(),
        osm_status: Default::default(),
        osm_jobs: Default::default(),
        health: Default::default(),
        bridge: Default::default(),
        views: Default::default(),
        tries: Default::default(),
        rasters: Default::default(),
        links: Default::default(),
        feeds: Default::default(),
        field,
    });
    // An engine that recovered from a failure (#79): noted for the operator log, and the
    // surfaces open their streams again on the new engine.
    {
        let state = Arc::downgrade(&state);
        tokio::spawn(async move {
            while let Some(incident) = incident_rx.recv().await {
                let Some(state) = state.upgrade() else { break };
                state.health.note(&incident.message);
                state.hub.emit("engine.restarted", json!({ "message": incident.message, "backend": incident.backend }));
            }
        });
    }
    {
        let state = Arc::downgrade(&state);
        tokio::spawn(async move {
            while let Some(message) = service_incident_rx.recv().await {
                let Some(state) = state.upgrade() else { break };
                state.health.note(&message);
            }
        });
    }
    let app = router(state.clone(), config.web_dir.clone());
    let _ = state.links.set(app.clone());
    // Phones join through the relay when this computer has one (#89).
    if let Some(link) = config.sources.relay().await {
        relay::spawn(Arc::downgrade(&state), app.clone(), addr.port(), link);
    }
    // Keeps what the table fetched for offline use within its limits (#516): now, and once a
    // day while it runs. It stops when the host is gone.
    {
        let state = Arc::downgrade(&state);
        tokio::spawn(async move {
            let mut every = tokio::time::interval(kept::EVERY);
            loop {
                every.tick().await;
                let Some(dir) = state.upgrade().map(|state| state.site.dir.clone()) else { break };
                if let Ok(removed) = tokio::task::spawn_blocking(move || kept::trim(&dir)).await {
                    if removed.files > 0 {
                        tracing::info!("kept for offline use: removed the {} oldest files ({})", removed.files, kept::words(removed.bytes));
                    }
                }
            }
        });
    }
    // Fetches the site's web feeds when they are due (#820). It stops when the host is gone.
    {
        let state = Arc::downgrade(&state);
        tokio::spawn(async move {
            let mut every = tokio::time::interval(datafeeds::EVERY);
            loop {
                every.tick().await;
                let Some(state) = state.upgrade() else { break };
                let feeds = state.hub.site().feeds;
                if !feeds.is_empty() && !state.hub.is_playing_back() {
                    state.feeds.run(&state.site.dir, &feeds, &state.sources, None).await;
                }
            }
        });
    }
    // Watches site.json for changes made outside the host (#72). It stops when the host is gone.
    {
        let state = Arc::downgrade(&state);
        tokio::spawn(async move {
            let mut every = tokio::time::interval(std::time::Duration::from_millis(700));
            loop {
                every.tick().await;
                match state.upgrade() {
                    Some(state) => state.check_outside().await,
                    None => break,
                }
            }
        });
    }
    // Moves playing slideshows and sub-steps on. It stops when the host is gone.
    {
        let state = Arc::downgrade(&state);
        tokio::spawn(async move {
            let mut every = tokio::time::interval(std::time::Duration::from_millis(200));
            loop {
                every.tick().await;
                match state.upgrade() {
                    Some(state) => {
                        if state.hub.tick() {
                            state.visit_over();
                        }
                    }
                    None => break,
                }
            }
        });
    }

    let app_for_relay = app.clone();
    let (shutdown, stop) = tokio::sync::oneshot::channel::<()>();
    let task = tokio::spawn(async move {
        let serve = axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(async {
            let _ = stop.await;
        });
        if let Err(e) = serve.await {
            tracing::error!("server stopped: {e}");
        }
    });
    Ok(RunningHost { addr, state, app: app_for_relay, shutdown, task })
}

/// The address a phone on the local network should use for a host bound to `bound`.
fn reachable_ip(bound: IpAddr) -> Option<IpAddr> {
    if bound.is_loopback() {
        return None;
    }
    if !bound.is_unspecified() {
        return Some(bound);
    }
    // Bound to every interface: use the one the system routes outward through. Connecting a
    // UDP socket sends nothing; it only makes the system pick the local address. The private
    // ranges are tried too, for a studio network with no route to the internet.
    for target in ["8.8.8.8:9", "192.168.255.254:9", "10.255.255.254:9", "172.31.255.254:9"] {
        let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else { continue };
        if socket.connect(target).is_err() {
            continue;
        }
        if let Ok(local) = socket.local_addr() {
            if !local.ip().is_loopback() && !local.ip().is_unspecified() {
                return Some(local.ip());
            }
        }
    }
    None
}

fn router(state: Arc<AppState>, web_dir: Option<PathBuf>) -> Router {
    let mut app = Router::new()
        .route("/ws", get(ws::upgrade))
        .route("/api/phones/bridge", get(bridge::upgrade))
        .route("/api/info", get(info))
        .route("/api/diagnostics", get(diagnostics_page))
        .route("/api/performance", get(performance_page))
        .route("/api/kept", get(kept_page))
        .route("/api/kept/clear", post(kept_clear))
        .route("/api/model", get(model))
        .route("/api/data/inspect", post(inspect_data))
        .route("/api/data/import", post(import_data))
        .route("/api/data/osm", post(osm_fetch::post))
        .route(
            "/api/data/osm/status",
            get(|State(state): State<Arc<AppState>>| async move { Json(json!({ "words": state.osm_status() })) }),
        )
        .route("/api/data/model", post(model::post))
        .route("/api/data/model/locate", get(model::locate))
        .route("/api/data/sounds", get(list_sounds).post(save_sound))
        .route("/api/data/media", get(list_media).post(save_media))
        .route("/api/data/drawing", post(drawings::save))
        .route("/api/data/field", get(data_field))
        .route("/api/data/frames", get(data_frames))
        .route("/api/field", get(field_list))
        .route("/api/field/{file}", get(field_file))
        .route("/api/media", get(list_library))
        .route("/api/analyses", get(list_analyses))
        .route("/api/starter", get(starter_pack))
        .route("/api/site/place", post(place_site))
        .route("/api/places", get(places::search))
        .route("/api/site/thumbnail", post(save_thumbnail))
        .route("/api/layers/{id}/view", get(layer_view).put(save_layer_view))
        .route("/api/recording/picture", axum::routing::put(recording_pictures::save))
        .route("/api/playback/picture/{file}", get(recording_pictures::played))
        .route("/api/wms", get(wms_map))
        .route("/api/wms/layers", get(wms_layers))
        .route("/api/basemap/{service}/{z}/{x}/{y}", get(basemap_tile))
        .route("/api/sources", get(sources_page).post(save_source))
        .route("/api/feeds", get(feeds_page))
        .route("/api/feeds/{id}", get(feed_answer))
        .route("/api/feeds/{id}/refresh", post(feed_refresh))
        .route("/api/sources/{id}", axum::routing::delete(remove_source))
        .route("/api/sources/{id}/test", post(test_source))
        .route("/api/sources/{id}/tile/{z}/{x}/{y}", get(source_tile))
        .route("/api/sources/{id}/proxy", get(source_proxy))
        .route("/api/transit/{id}/vehicles", get(transit_vehicles))
        .route("/api/services", get(services_page))
        .route("/api/services/{id}/log", get(service_log))
        .route("/api/services/{id}/kept", get(service_kept).put(keep_for_service))
        .route("/api/services/{id}/call/{*path}", axum::routing::any(call_service))
        .route("/api/services/{id}/call", axum::routing::any(call_service_root))
        .layer(DefaultBodyLimit::max(MAX_IMPORT_BYTES))
        // Site files are never kept by the browser (#125, #222). Every table is served at the
        // same address (127.0.0.1:4170/site/data/buildings.geojson), and the desktop app's
        // webview keeps its cache across tables and launches. With "no-cache" it revalidated by
        // date: a table whose file is older than the copy it had (one copied from a repository,
        // say) got "304 Not Modified" and drew another table's buildings and trees.
        .nest_service(
            "/site",
            SetResponseHeader::overriding(
                ServeDir::new(&state.site.dir),
                header::CACHE_CONTROL,
                header::HeaderValue::from_static("no-store"),
            ),
        );
    app = match web_dir {
        // Every surface path (/table, /tv, /phone, /dev) is the same single-page app. Its pages
        // are checked on every load, so an updated app never runs an earlier version's page.
        Some(dir) => app.fallback_service(SetResponseHeader::if_not_present(
            ServeDir::new(&dir).fallback(ServeFile::new(dir.join("index.html"))),
            header::CACHE_CONTROL,
            header::HeaderValue::from_static("no-cache"),
        )),
        None => app.fallback(|| async { "MR Studio host is running. Surfaces are not built; run the web dev server or pass --web." }),
    };
    // Outside answers are kept while recording and answered from the recording in playback (#523).
    app = app.layer(axum::middleware::from_fn_with_state(state.clone(), feeds_kept));
    // A feed's answer goes to phones over the network: gzipped when they take it (#921).
    app = app.layer(axum::middleware::from_fn(gzip_feeds));
    // What only this computer may read or change is settled here, before any route (#504).
    app = app.layer(axum::middleware::from_fn(guard));
    app.with_state(state)
}

/// A web feed's answer, gzipped for a page that takes it (#921): Göteborg & Co's events are a
/// few hundred kB of JSON that phones fetch over the room's Wi-Fi.
async fn gzip_feeds(request: axum::extract::Request, next: axum::middleware::Next) -> axum::response::Response {
    let takes_gzip = request.method() == axum::http::Method::GET
        && hub::feeds::is_feed(request.uri().path())
        && request.headers().get(header::ACCEPT_ENCODING).and_then(|v| v.to_str().ok()).is_some_and(|v| v.contains("gzip"));
    let response = next.run(request).await;
    if !takes_gzip || response.status() != StatusCode::OK || response.headers().contains_key(header::CONTENT_ENCODING) {
        return response;
    }
    let (mut parts, body) = response.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, 64 * 1024 * 1024).await else {
        return (StatusCode::BAD_GATEWAY, "the feed's answer was too large").into_response();
    };
    let packed = tokio::task::spawn_blocking(move || {
        use std::io::Write;
        let mut gz = flate2::write::GzEncoder::new(Vec::with_capacity(bytes.len() / 4), flate2::Compression::fast());
        gz.write_all(&bytes).and_then(|()| gz.finish()).map_err(|_| bytes)
    })
    .await;
    match packed {
        Ok(Ok(gzipped)) => {
            parts.headers.insert(header::CONTENT_ENCODING, header::HeaderValue::from_static("gzip"));
            parts.headers.insert(header::VARY, header::HeaderValue::from_static("accept-encoding"));
            parts.headers.remove(header::CONTENT_LENGTH);
            axum::response::Response::from_parts(parts, axum::body::Body::from(gzipped))
        }
        Ok(Err(bytes)) => axum::response::Response::from_parts(parts, axum::body::Body::from(bytes)),
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "could not pack the feed's answer").into_response(),
    }
}

/// What the outside answered, kept with a recording and given back in its playback (#523).
async fn feeds_kept(
    State(state): State<Arc<AppState>>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    let path = request.uri().path();
    if request.method() != axum::http::Method::GET || !hub::feeds::is_feed(path) {
        return next.run(request).await;
    }
    let url = request.uri().path_and_query().map_or_else(|| path.to_string(), |p| p.as_str().to_string());
    if let Some(played) = state.hub.feed_played(&url) {
        // A recording played back reaches nothing outside: what it kept, or nothing.
        let kept = match played {
            Some((status, kind, file)) => tokio::fs::read(&file).await.ok().map(|body| (status, kind, body)),
            None => None,
        };
        return match kept {
            Some((status, kind, body)) => (
                StatusCode::from_u16(status).unwrap_or(StatusCode::OK),
                [(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "no-store".to_string())],
                body,
            )
                .into_response(),
            None => (StatusCode::NOT_FOUND, "this recording has no answer kept for it").into_response(),
        };
    }
    let response = next.run(request).await;
    if !state.hub.is_recording() {
        return response;
    }
    let (parts, body) = response.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, 64 * 1024 * 1024).await else {
        return (StatusCode::BAD_GATEWAY, "the answer from outside was too large").into_response();
    };
    if let Some((folder, t)) = state.hub.feed_to_keep(bytes.len() as u64) {
        let kind = parts.headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
        let (status, body) = (parts.status.as_u16(), bytes.clone());
        tokio::task::spawn_blocking(move || hub::feeds::keep(&folder, t, &url, status, &kind, &body));
    }
    axum::response::Response::from_parts(parts, axum::body::Body::from(bytes))
}

/// Whether a request that says where it comes from comes from one of the host's own pages, at
/// this computer's own name. A page from another site sends its own `Origin`; a site whose name
/// was pointed at this computer sends its own `Host`.
pub(crate) fn own_page(headers: &HeaderMap) -> bool {
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok()).unwrap_or("");
    match headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
        None => true,
        Some(origin) => {
            let name = host.rsplit_once(':').map_or(host, |(name, port)| if port.contains(']') { host } else { name });
            origin == format!("http://{host}") && matches!(name, "127.0.0.1" | "localhost" | "[::1]")
        }
    }
}

/// Whether the request is the operator's: from this computer, and from MR Studio's own windows.
/// Everything else is a visitor: a phone on the network, through the relay or the join page,
/// or a page from some other site open in a browser here.
pub(crate) fn operator(from: &SocketAddr, headers: &HeaderMap) -> bool {
    from.ip().is_loopback() && own_page(headers)
}

/// The parts of the table folder a visitor is never served, however the path is spelt
/// (`.MRStudio`, `%2e`, doubled slashes): the table's description and calibration, its
/// history, caches and field walk (every folder that starts with a dot), and its services' code.
pub(crate) fn is_private_site_path(path: &str) -> bool {
    let decoded = field::percent_decode(path).to_ascii_lowercase().replace('\\', "/");
    let parts: Vec<&str> = decoded.split('/').filter(|p| !p.is_empty() && *p != ".").collect();
    parts.iter().any(|p| p.starts_with('.'))
        || matches!(parts.as_slice(), ["site.json"] | ["calibration.json"] | ["site-services.json"] | ["services", ..])
}

/// What a visitor is refused (#504): every change over HTTP, the table's private files, and the
/// pages that tell how this computer is doing or make it fetch from an address of the asker's choosing.
async fn guard(request: axum::extract::Request, next: axum::middleware::Next) -> axum::response::Response {
    let path = request.uri().path();
    let from = request.extensions().get::<ConnectInfo<SocketAddr>>().map(|c| c.0);
    let here = from.is_some_and(|from| from.ip().is_loopback());
    let ours = from.is_some_and(|from| operator(&from, request.headers()));
    let api = path.len() >= 5 && path[..5].eq_ignore_ascii_case("/api/");
    let reads = matches!(*request.method(), axum::http::Method::GET | axum::http::Method::HEAD | axum::http::Method::OPTIONS);
    if api && !reads && !ours {
        let error = "changes are made from MR Studio's own windows on this computer only";
        return (StatusCode::FORBIDDEN, Json(json!({ "error": error }))).into_response();
    }
    if !here {
        if path.len() > 5 && path[..5].eq_ignore_ascii_case("/site") && is_private_site_path(&path[5..]) {
            return (StatusCode::NOT_FOUND, "not found").into_response();
        }
        let lower = path.to_ascii_lowercase();
        if ["/api/diagnostics", "/api/performance", "/api/services", "/api/wms", "/api/kept"].iter().any(|p| lower.starts_with(p)) {
            return (StatusCode::FORBIDDEN, Json(json!({ "error": "this is shown on this computer only" }))).into_response();
        }
    }
    next.run(request).await
}

/// `GET /api/field`: the field walk's spots (#445), for the table and the controller on this computer.
async fn field_list(State(state): State<Arc<AppState>>, ConnectInfo(from): ConnectInfo<SocketAddr>) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "the field walk is shown on this computer only" }))).into_response();
    }
    ([(header::CACHE_CONTROL, "no-store")], Json(state.field.list())).into_response()
}

/// `GET /api/field/<file>`: one spot's photo or sound.
async fn field_file(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    axum::extract::Path(file): axum::extract::Path<String>,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "the field walk is shown on this computer only" }))).into_response();
    }
    let Some(path) = state.field.file(&file) else { return StatusCode::NOT_FOUND.into_response() };
    match tokio::fs::read(path).await {
        Ok(bytes) => {
            ([(header::CONTENT_TYPE, field::content_type(&file)), (header::CACHE_CONTROL, "max-age=86400")], bytes).into_response()
        }
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

/// Only this computer may use a source, and a page from another site in the same browser
/// may not change one: a request that says where it comes from must come from the host's own pages.
fn local(from: &SocketAddr, headers: &HeaderMap) -> Result<(), Box<axum::response::Response>> {
    if !from.ip().is_loopback() {
        return Err(Box::new(
            (StatusCode::FORBIDDEN, Json(json!({ "error": "sources are used from this computer only" }))).into_response(),
        ));
    }
    if own_page(headers) {
        return Ok(());
    }
    Err(Box::new((StatusCode::FORBIDDEN, Json(json!({ "error": "sources are used from MR Studio's own pages only" }))).into_response()))
}

/// `GET /api/basemap/<service>/<z>/<x>/<y>`: a base map tile, kept in the site folder so the
/// table shows its map again without a connection (#37). From this computer only, since it writes to disk.
async fn basemap_tile(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    axum::extract::Path((service, z, x, y)): axum::extract::Path<(String, u32, u32, String)>,
) -> axum::response::Response {
    let Ok(y) = y.split('.').next().unwrap_or("").parse::<u32>() else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "no such tile" }))).into_response();
    };
    // Phones get the tiles around the table for their map (#335), and nothing further afield.
    if !from.ip().is_loopback() && !basemap::near(&state.hub.site().corners, z, x, y) {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "phones get the base map around the table only" }))).into_response();
    }
    match basemap::tile(&state.site.dir, &service, z, x, y).await {
        Ok(bytes) => {
            let kind = basemap::content_type(&bytes);
            ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "max-age=86400")], bytes).into_response()
        }
        Err(why) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": why }))).into_response(),
    }
}

fn refused(refusal: sources::Refusal) -> axum::response::Response {
    (StatusCode::from_u16(refusal.status).unwrap_or(StatusCode::BAD_GATEWAY), Json(json!({ "error": refusal.message }))).into_response()
}

async fn wms_map(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(query): Query<wms::WmsQuery>,
) -> axum::response::Response {
    if query.source.as_deref().is_some_and(|s| !s.is_empty()) {
        if let Err(no) = local(&from, &headers) {
            return *no;
        }
    }
    wms::get_map(&state.site.dir, &state.sources, query).await
}

/// `GET /api/wms/layers?url=…[&service=arcgis][&source=<id>]`: the layers a service offers, as
/// `{ layers: [{ name, title }] }` (#306). From this computer only, since it reaches out to any address.
async fn wms_layers(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(query): Query<wms::LayersQuery>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    match wms::layers(&state.sources, query).await {
        Ok(layers) => Json(json!({ "layers": layers })).into_response(),
        Err((status, error)) => (status, Json(json!({ "error": error }))).into_response(),
    }
}

/// `GET /api/sources`: the connections (never their keys) and the kinds that can be added.
async fn sources_page(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    Json(state.sources.page()).into_response()
}

/// `POST /api/sources`, a change (`sources::Change`): adds or edits one, and stores its key in the keychain.
async fn save_source(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Bytes,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    let change: sources::Change = match serde_json::from_slice(&body) {
        Ok(change) => change,
        Err(e) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": e.to_string() }))).into_response(),
    };
    let sources = state.sources.clone();
    match tokio::task::spawn_blocking(move || sources.save(change)).await {
        Ok(Ok(view)) => Json(json!(view)).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

async fn remove_source(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    let sources = state.sources.clone();
    match tokio::task::spawn_blocking(move || sources.remove(&id)).await {
        Ok(Ok(())) => StatusCode::NO_CONTENT.into_response(),
        Ok(Err(error)) => (StatusCode::NOT_FOUND, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

async fn test_source(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    match state.sources.test(&id).await {
        Ok(status) => Json(json!(status)).into_response(),
        Err(error) => (StatusCode::NOT_FOUND, Json(json!({ "error": error }))).into_response(),
    }
}

/// Passes a signed answer on: its type and body, and nothing that names the address.
async fn pass_on(state: &AppState, id: &str, url: reqwest::Url) -> axum::response::Response {
    match state.sources.fetch(id, url).await {
        Ok(answer) => {
            let kind = answer
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("application/octet-stream")
                .to_string();
            match answer.bytes().await {
                Ok(body) => ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "max-age=300".to_string())], body).into_response(),
                Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": e.without_url().to_string() }))).into_response(),
            }
        }
        Err(refusal) => refused(refusal),
    }
}

/// `GET /api/sources/<id>/tile/<z>/<x>/<y>`: one map tile from a tile source, signed.
async fn source_tile(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path((id, z, x, y)): axum::extract::Path<(String, u32, u32, String)>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    // Map libraries ask for `…/{y}.png` or `…/{y}@2x`; the source's own address decides.
    let Ok(y) = y.split(['.', '@']).next().unwrap_or("").parse::<u32>() else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "no such tile" }))).into_response();
    };
    match state.sources.tile_url(&id, z, x, y) {
        Ok(url) => pass_on(&state, &id, url).await,
        Err(refusal) => refused(refusal),
    }
}

/// `GET /api/feeds`: how each of the site's web feeds is doing (#820).
async fn feeds_page(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let feeds = state.hub.site().feeds;
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({ "feeds": state.feeds.list(&state.site.dir, &feeds, &state.sources) })))
        .into_response()
}

/// `GET /api/feeds/<id>`: a feed's last good answer, with when it was fetched (#820). Public data,
/// so phones may read it too. A recorded session keeps it and plays it back as it was.
async fn feed_answer(State(state): State<Arc<AppState>>, axum::extract::Path(id): axum::extract::Path<String>) -> axum::response::Response {
    if !state.hub.site().feeds.contains_key(&id) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": format!("the table has no feed called '{id}'") }))).into_response();
    }
    let dir = state.site.dir.clone();
    let owned = id.clone();
    match tokio::task::spawn_blocking(move || datafeeds::kept(&dir, &owned)).await.ok().flatten() {
        Some((body, fetched, kind)) => (
            [
                (header::CONTENT_TYPE, kind),
                (header::CACHE_CONTROL, "no-store".to_string()),
                (header::HeaderName::from_static("x-feed-fetched"), fetched.to_string()),
            ],
            body,
        )
            .into_response(),
        None => {
            (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": format!("the '{id}' feed has not been fetched yet") }))).into_response()
        }
    }
}

/// `POST /api/feeds/<id>/refresh`: fetch a feed now, and say how it went.
async fn feed_refresh(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    let feeds = state.hub.site().feeds;
    if !feeds.contains_key(&id) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": format!("the table has no feed called '{id}'") }))).into_response();
    }
    state.feeds.run(&state.site.dir, &feeds, &state.sources, Some(&id)).await;
    let status = state.feeds.list(&state.site.dir, &feeds, &state.sources).into_iter().find(|s| s.id == id);
    ([(header::CACHE_CONTROL, "no-store")], Json(json!(status))).into_response()
}

#[derive(serde::Deserialize)]
struct ProxyQuery {
    url: String,
}

/// `GET /api/sources/<id>/proxy?url=…`: any address on the source's own server, signed.
async fn source_proxy(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(query): Query<ProxyQuery>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    match reqwest::Url::parse(&query.url) {
        Ok(url) => pass_on(&state, &id, url).await,
        Err(_) => (StatusCode::BAD_REQUEST, Json(json!({ "error": "url must be a web address" }))).into_response(),
    }
}

#[derive(serde::Deserialize)]
struct TransitQuery {
    bbox: String,
}

/// `GET /api/transit/<id>/vehicles?bbox=w,s,e,n`: live vehicles from a transit source.
async fn transit_vehicles(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(query): Query<TransitQuery>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    match transit::vehicles(&state.sources, &state.transit, &id, &query.bbox).await {
        Ok(value) => ([(header::CACHE_CONTROL, "no-store")], Json(value)).into_response(),
        Err(refusal) => refused(refusal),
    }
}

/// `GET /api/info`: the table and its engine. The session, with the code phones join with, is
/// told to this computer only (#504): a phone has the code from the QR code it scanned.
async fn info(State(state): State<Arc<AppState>>, ConnectInfo(from): ConnectInfo<SocketAddr>) -> Json<Value> {
    let engine = state.engine.info().await.map(|i| json!(i)).unwrap_or(Value::Null);
    let session = if from.ip().is_loopback() { json!(state.hub.session()) } else { Value::Null };
    Json(json!({ "site": state.hub.site(), "engine": engine, "session": session }))
}

#[derive(serde::Deserialize)]
struct DiagnosticsQuery {
    #[serde(default)]
    format: Option<String>,
}

/// How the running table is doing (#260): JSON, or plain text with `?format=text`.
/// How fast the table and controller windows draw, and their costliest layers (#262), for the
/// editor's slow-table warning.
async fn performance_page(State(state): State<Arc<AppState>>) -> axum::response::Response {
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({ "windows": state.health.windows() }))).into_response()
}

async fn diagnostics_page(State(state): State<Arc<AppState>>, Query(query): Query<DiagnosticsQuery>) -> axum::response::Response {
    let report = diagnostics::report(&state).await;
    if query.format.as_deref() == Some("text") {
        return ([(header::CONTENT_TYPE, "text/plain; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], diagnostics::text(&report))
            .into_response();
    }
    ([(header::CACHE_CONTROL, "no-store")], Json(report)).into_response()
}

/// `GET /api/kept`: how much the table keeps for offline use (#516).
async fn kept_page(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    let kept = tokio::task::spawn_blocking(move || kept::measure(&dir)).await.unwrap_or_default();
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({
            "maps": kept.maps, "services": kept.services, "feeds": kept.feeds, "files": kept.files,
            "words": kept::words(kept.total()),
            "limits": { "maps": kept::MAPS_LIMIT, "service": kept::SERVICE_LIMIT, "service_answers": kept::SERVICE_ANSWERS },
        })),
    )
        .into_response()
}

/// `POST /api/kept/clear`: removes the kept tiles, map pictures and service answers (#516).
/// The table fetches them again as it shows them.
async fn kept_clear(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    let removed = tokio::task::spawn_blocking(move || kept::clear(&dir)).await.unwrap_or_default();
    state.health.note(format!("Cleared what the table kept for offline use: {} files, {}.", removed.files, kept::words(removed.bytes)));
    Json(json!({ "removed": removed.files, "bytes": removed.bytes, "words": kept::words(removed.bytes) })).into_response()
}

/// The digital twin mesh. Layout in `docs/contracts/model.md`.
async fn model(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    ([(header::CONTENT_TYPE, "application/octet-stream"), (header::CACHE_CONTROL, "no-cache")], state.twin.read().clone())
}

#[derive(serde::Deserialize)]
struct ImportQuery {
    target: String,
    #[serde(default)]
    crop: Option<String>,
    #[serde(default)]
    swap: Option<String>,
    /// `1`: the terrain has the buildings raised in it; set them back to the ground (#344).
    #[serde(default)]
    flatten: Option<String>,
    /// `EPSG:3006`, for a terrain GeoTIFF that does not say.
    #[serde(default)]
    crs: Option<String>,
    /// Which layer of a zipped shapefile or GeoPackage to read (#600).
    #[serde(default)]
    layer: Option<String>,
    /// For known data: bring it in as another version (`2035`) beside the one in use.
    #[serde(default)]
    variant: Option<String>,
    /// `osm`: fetch the data from OpenStreetMap instead of reading the body; `elevation`: free
    /// elevation for the ground; `wfs`: features from a web feature service (#1097).
    #[serde(default)]
    source: Option<String>,
    /// With `source=wfs`: the service address and the feature type to fetch.
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    feature: Option<String>,
}

fn flag(value: &Option<String>) -> bool {
    value.as_deref().is_some_and(|v| v == "1" || v == "true")
}

/// `POST /api/data/inspect?target=buildings`, the file as the body: what it is and where it lands. Writes nothing.
async fn inspect_data(
    state: State<Arc<AppState>>,
    from: ConnectInfo<SocketAddr>,
    query: Query<ImportQuery>,
    headers: HeaderMap,
    body: Bytes,
) -> axum::response::Response {
    data_request(state, from, query, headers, body, false).await
}

/// `POST /api/data/import?target=buildings[&crop=1][&swap=1]`: the same, then saves it and rebuilds the scene.
async fn import_data(
    state: State<Arc<AppState>>,
    from: ConnectInfo<SocketAddr>,
    query: Query<ImportQuery>,
    headers: HeaderMap,
    body: Bytes,
) -> axum::response::Response {
    data_request(state, from, query, headers, body, true).await
}

/// `POST /api/site/place`, `{ name?, origin: { lon, lat }, extent: { width_m, height_m, rotation_deg } }`:
/// renames, moves, resizes or turns the table. Answers with the site as surfaces see it.
/// Where Home finds the picture of a table: the map as it was when the table was last left
/// (#131). Kept with the app's own files in the table folder, out of exports and copies.
pub const THUMBNAIL: &str = ".mrstudio/thumbnail.jpg";

/// Stores the editor's picture of the map, sent when the table is left.
async fn save_thumbnail(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "the picture of the table is kept from this computer only" })))
            .into_response();
    }
    if body.len() > 4 * 1024 * 1024 || !body.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "expected a JPEG picture under 4 MB" }))).into_response();
    }
    let path = state.site.dir.join(THUMBNAIL);
    let written = tokio::task::spawn_blocking(move || -> std::io::Result<()> {
        std::fs::create_dir_all(path.parent().expect("in a folder"))?;
        let partial = path.with_extension("jpg.part");
        std::fs::write(&partial, &body)?;
        std::fs::rename(&partial, &path)
    })
    .await;
    match written {
        Ok(Ok(())) => StatusCode::NO_CONTENT.into_response(),
        Ok(Err(e)) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// Largest picture a layer may send for its controller.
const MAX_VIEW_BYTES: usize = 3 * 1024 * 1024;

/// `PUT /api/layers/<id>/view`: the table sends a picture for the layer's controller (#351), a
/// JPEG or WebP. Kept in memory, the latest only. From this computer only, as the table runs here.
async fn save_layer_view(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    axum::extract::Path(id): axum::extract::Path<String>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "a layer's view is sent from this computer only" }))).into_response();
    }
    let kind = if body.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if body.len() > 12 && &body[0..4] == b"RIFF" && &body[8..12] == b"WEBP" {
        "image/webp"
    } else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "expected a JPEG or WebP picture" }))).into_response();
    };
    if body.len() > MAX_VIEW_BYTES || id.len() > 128 {
        return (StatusCode::PAYLOAD_TOO_LARGE, Json(json!({ "error": "the picture is too large" }))).into_response();
    }
    let mut views = state.views.lock();
    // A few layers at most; a table that keeps sending under new names cannot grow this without end.
    if !views.contains_key(&id) && views.len() >= 32 {
        views.clear();
    }
    let revision = views.get(&id).map_or(0, |v| v.revision) + 1;
    views.insert(id, LayerView { revision, kind, bytes: body });
    Json(json!({ "revision": revision })).into_response()
}

#[derive(serde::Deserialize)]
struct ViewQuery {
    /// The revision the controller already has: an answer of 204 means nothing newer.
    #[serde(default)]
    after: Option<u64>,
}

/// `GET /api/layers/<id>/view?after=N`: the latest picture the layer's table sent, with its
/// revision in `X-Revision`; 204 when there is none newer than `after`.
async fn layer_view(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(query): Query<ViewQuery>,
) -> axum::response::Response {
    let views = state.views.lock();
    match views.get(&id) {
        Some(view) if query.after.is_none_or(|after| view.revision > after) => (
            [
                (header::CONTENT_TYPE, view.kind.to_string()),
                (header::CACHE_CONTROL, "no-store".to_string()),
                (header::HeaderName::from_static("x-revision"), view.revision.to_string()),
            ],
            view.bytes.clone(),
        )
            .into_response(),
        _ => StatusCode::NO_CONTENT.into_response(),
    }
}

#[derive(serde::Deserialize)]
struct FieldQuery {
    /// The dataset's name in site.json `data`.
    name: String,
    /// For a folder of hourly rasters, the hour (0 to 23).
    #[serde(default)]
    hour: Option<u32>,
    /// For a stack of frames (#979), the frame from 0, in the order of the folder's names.
    #[serde(default)]
    frame: Option<u32>,
}

#[derive(serde::Deserialize)]
struct FramesQuery {
    name: String,
}

/// `GET /api/data/frames?name=coverage` (#979): the frames of a raster dataset, `{ frames: [{ label }] }`,
/// in the order `frame=` counts them. One file is one frame.
async fn data_frames(State(state): State<Arc<AppState>>, Query(FramesQuery { name }): Query<FramesQuery>) -> axum::response::Response {
    let read = {
        let dir = state.site.dir.clone();
        tokio::task::spawn_blocking(move || {
            let site = mrs_site::Site::load(&dir).map_err(|e| e.to_string())?;
            mrs_site::field::frame_files(&site, &name)
        })
        .await
    };
    match read {
        Ok(Ok(files)) => {
            let frames: Vec<Value> = files.iter().map(|p| json!({ "label": mrs_site::field::frame_label(p) })).collect();
            ([(header::CACHE_CONTROL, "no-cache")], Json(json!({ "frames": frames }))).into_response()
        }
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `GET /api/data/field?name=pet&hour=14`: a raster dataset sampled on the site grid, as a binary
/// field frame of f32 values (NaN where it has no data). 404 when a folder of hourly rasters has
/// none for that hour, so a layer can fall back to what it works out itself (#196). The frame is
/// kept until the raster or site.json changes (#534, `rasters`).
async fn data_field(State(state): State<Arc<AppState>>, Query(query): Query<FieldQuery>) -> axum::response::Response {
    let FieldQuery { name, hour, frame } = query;
    // Kept once read (#534): the same hour asked for again opens nothing.
    let read = {
        let state = state.clone();
        tokio::task::spawn_blocking(move || match frame {
            Some(frame) => state.rasters.frame_at(&state.site.dir, &name, frame),
            None => state.rasters.frame(&state.site.dir, &name, hour),
        })
        .await
    };
    match read {
        Ok(Ok(Some(frame))) => {
            ([(header::CONTENT_TYPE, "application/octet-stream"), (header::CACHE_CONTROL, "no-cache")], frame).into_response()
        }
        Ok(Ok(None)) => (StatusCode::NOT_FOUND, Json(json!({ "error": "no raster for that hour" }))).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

#[derive(serde::Deserialize)]
struct SoundQuery {
    /// The file's own name; the saved name is made safe from it.
    name: String,
}

#[derive(serde::Deserialize)]
struct StarterQuery {
    /// Comma-separated features and apps, as `mrs_site::starter` names them.
    #[serde(default)]
    features: Option<String>,
    #[serde(default)]
    apps: Option<String>,
    #[serde(default)]
    canvas: Option<String>,
    #[serde(default)]
    ppc: Option<f64>,
    /// `json` (the default): the preview drawing and what the pack would hold; `zip`: the pack.
    #[serde(default, rename = "as")]
    answer: Option<String>,
}

impl StarterQuery {
    fn options(&self) -> Result<mrs_site::starter::Options, String> {
        let mut options = mrs_site::starter::Options::default();
        let list = |text: &str| Value::from(text.split(',').map(str::trim).filter(|s| !s.is_empty()).collect::<Vec<_>>());
        if let Some(f) = &self.features {
            options.features = serde_json::from_value(list(f)).map_err(|e| format!("features: {e}"))?;
        }
        if let Some(a) = &self.apps {
            options.apps = serde_json::from_value(list(a)).map_err(|e| format!("apps: {e}"))?;
        }
        if let Some(c) = &self.canvas {
            options.canvas = serde_json::from_value(Value::from(c.as_str())).map_err(|e| format!("canvas: {e}"))?;
        }
        if let Some(p) = self.ppc.filter(|p| p.is_finite()) {
            options.px_per_cm = p;
        }
        Ok(options)
    }
}

/// `GET /api/starter` (#450): a starter pack of the table, read fresh from its folder. With
/// `as=zip` the pack itself, otherwise `{ svg, notes, picture, canvas, projection, files }`
/// for the editor's preview. From this computer only.
async fn starter_pack(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<StarterQuery>,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "starter packs are made on this computer only" }))).into_response();
    }
    let options = match query.options() {
        Ok(o) => o,
        Err(e) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))).into_response(),
    };
    let dir = state.site.dir.clone();
    let zip = query.answer.as_deref() == Some("zip");
    let made = tokio::task::spawn_blocking(move || -> Result<axum::response::Response, String> {
        let site = Site::load(&dir).map_err(|e| e.to_string())?;
        use mrs_site::starter;
        if zip {
            let out = std::env::temp_dir().join(format!("mrs-starter-{}-{}.zip", std::process::id(), site.manifest.id));
            starter::write(&site, &options, &out)?;
            let bytes = std::fs::read(&out).map_err(|e| e.to_string())?;
            let _ = std::fs::remove_file(&out);
            let name = format!("{} starter pack.zip", mrs_site::package::folder_name(&site.manifest.name));
            let disposition = format!("attachment; filename=\"{}\"", name.replace('"', ""));
            return Ok(([(header::CONTENT_TYPE, "application/zip".to_string()), (header::CONTENT_DISPOSITION, disposition)], bytes)
                .into_response());
        }
        let sheet = starter::sheet(&site, &options);
        let (pw, ph, ppc) = starter::picture_size(&sheet, options.px_per_cm);
        Ok(Json(json!({
            "svg": starter::svg(&sheet),
            "notes": sheet.notes,
            "table_cm": [sheet.table_cm.0, sheet.table_cm.1],
            "canvas": sheet.canvas,
            "picture": { "width_px": pw, "height_px": ph, "px_per_cm": ppc },
            "projection": sheet.projection,
            "features": sheet.groups.iter().map(|g| json!({ "id": g.feature.id(), "count": g.shapes.len() })).collect::<Vec<_>>(),
        }))
        .into_response())
    })
    .await;
    match made {
        Ok(Ok(response)) => response,
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `GET /api/data/sounds`: the site's sound files (#150), as `{ sounds: ["data/sounds/x.mp3"] }`.
async fn list_sounds(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    match tokio::task::spawn_blocking(move || mrs_site::sound::list(&dir)).await {
        Ok(sounds) => Json(json!({ "sounds": sounds })).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `POST /api/data/sounds?name=Blackbird.mp3`: keeps a WAV, MP3, OGG or M4A file under
/// `data/sounds/` as it came, for points that name it in a column. Answers `{ path }`.
async fn save_sound(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<SoundQuery>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "sounds are added from this computer only" }))).into_response();
    }
    let dir = state.site.dir.clone();
    match tokio::task::spawn_blocking(move || mrs_site::sound::save(&dir, &query.name, &body)).await {
        Ok(Ok(path)) => Json(json!({ "path": path })).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `GET /api/media`: everything the table has to show (#306), as `{ items: [{ kind, name?, path, bytes?, missing?,
/// known?, variant?, in_use?, local? }] }`: its datasets (known data first), pictures, video, sounds and 3D model. Online sources are `GET /api/sources`.
async fn list_library(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    let listed =
        tokio::task::spawn_blocking(move || Site::load(&dir).map(|site| mrs_site::library::list(&site)).map_err(|e| e.to_string())).await;
    match listed {
        Ok(Ok(items)) => ([(header::CACHE_CONTROL, "no-store")], Json(json!({ "items": items }))).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `GET /api/analyses`: every analysis the app runs, with whether this table has the known data it
/// needs: `{ analyses: [{ kind, name, question, needs, uses, kernel?, ready, unmet: [{ known, column?,
/// words, fixes }] }] }`. The editor greys out an analysis that is not ready, with `unmet[].words`.
async fn list_analyses(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    let listed = tokio::task::spawn_blocking(move || Site::load(&dir).map(|site| site.analyses()).map_err(|e| e.to_string())).await;
    match listed {
        Ok(Ok(analyses)) => ([(header::CACHE_CONTROL, "no-store")], Json(json!({ "analyses": analyses }))).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `GET /api/data/media`: the site's pictures and video (#197), as `{ media: ["data/media/x.png"] }`.
async fn list_media(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    match tokio::task::spawn_blocking(move || mrs_site::media::list(&dir)).await {
        Ok(media) => Json(json!({ "media": media })).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `POST /api/data/media?name=Aerial.png`: keeps a picture or video under `data/media/` as it
/// came, for a slideshow's picture and video steps. Answers `{ path }`.
async fn save_media(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<SoundQuery>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "pictures and video are added from this computer only" }))).into_response();
    }
    let dir = state.site.dir.clone();
    match tokio::task::spawn_blocking(move || mrs_site::media::save(&dir, &query.name, &body)).await {
        Ok(Ok(path)) => Json(json!({ "path": path })).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

async fn place_site(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "the table can only be moved from this computer" }))).into_response();
    }
    let place: mrs_site::Place = match serde_json::from_slice(&body) {
        Ok(place) => place,
        Err(e) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": e.to_string() }))).into_response(),
    };
    match state.place_site(place).await {
        Ok(info) => Json(json!({ "site": info })).into_response(),
        Err(error) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
    }
}

async fn data_request(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<ImportQuery>,
    headers: HeaderMap,
    body: Bytes,
    write: bool,
) -> axum::response::Response {
    // The host listens on the network while presenting; only this computer may change the site.
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "data can only be added from this computer" }))).into_response();
    }
    let mut filename = headers.get("x-filename").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let mut body = body.to_vec();
    match query.source.as_deref() {
        None | Some("") | Some("file") => {}
        Some("osm") => {
            let target = match Target::parse(&query.target) {
                Ok(target) => target,
                Err(error) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response(),
            };
            match state.fetch_osm(&target).await {
                Ok(bytes) => (body, filename) = (bytes, "openstreetmap.geojson".into()),
                Err(report) => return (StatusCode::UNPROCESSABLE_ENTITY, Json(json!(report))).into_response(),
            }
        }
        Some("elevation") => {
            let target = match Target::parse(&query.target) {
                Ok(target) => target,
                Err(error) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response(),
            };
            match state.fetch_elevation(&target).await {
                Ok(bytes) => (body, filename) = (bytes, "free-elevation.tif".into()),
                Err(report) => return (StatusCode::UNPROCESSABLE_ENTITY, Json(json!(report))).into_response(),
            }
        }
        Some("wfs") => {
            let target = match Target::parse(&query.target) {
                Ok(target) => target,
                Err(error) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response(),
            };
            let (url, feature) = (query.url.as_deref().unwrap_or(""), query.feature.as_deref().unwrap_or(""));
            match data::wfs_for(&state.site.dir, &target, url, feature).await {
                Ok(bytes) => (body, filename) = (bytes, format!("{}.geojson", feature.rsplit(':').next().unwrap_or("features"))),
                Err(report) => return (StatusCode::UNPROCESSABLE_ENTITY, Json(json!(report))).into_response(),
            }
        }
        Some(other) => {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": format!("source must be osm, elevation or wfs, not '{other}'") })))
                .into_response()
        }
    }
    let crs = match query.crs.as_deref().map(|c| c.trim().trim_start_matches("EPSG:").trim_start_matches("epsg:").parse::<u32>()) {
        None => None,
        Some(Ok(code)) => Some(code),
        Some(Err(_)) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": "crs must look like EPSG:3006" }))).into_response(),
    };
    let options = Options {
        crop: flag(&query.crop),
        swap: flag(&query.swap),
        crs,
        flatten: flag(&query.flatten),
        layer: query.layer.clone(),
        variant: query.variant.clone(),
    };
    let free_elevation = query.source.as_deref() == Some("elevation");
    match state.import_data(&query.target, &filename, body, options, write).await.map(|mut report| {
        if free_elevation {
            data::elevation_note(&mut report);
        }
        report
    }) {
        Ok(report) if report.ok => (StatusCode::OK, Json(json!(report))).into_response(),
        Ok(report) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!(report))).into_response(),
        Err(error) => (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response(),
    }
}

/// `GET /api/services`: what each of the site's services is doing (#278).
async fn services_page(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(json!({ "services": state.services.statuses() }))
}

/// `GET /api/services/<id>/log`: the last lines the service wrote.
async fn service_log(State(state): State<Arc<AppState>>, axum::extract::Path(id): axum::extract::Path<String>) -> axum::response::Response {
    match state.services.log(&id) {
        Some(lines) => Json(json!({ "lines": lines })).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": format!("this table has no service '{id}'") }))).into_response(),
    }
}

#[derive(serde::Deserialize)]
struct KeptQuery {
    key: String,
}

/// `GET /api/services/<id>/kept?key=`: a value a layer kept for when the service cannot answer.
async fn service_kept(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(query): Query<KeptQuery>,
) -> axum::response::Response {
    if !state.services.knows(&id) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": format!("this table has no service '{id}'") }))).into_response();
    }
    match tokio::fs::read(state.services.kept_file(&id, &query.key)).await {
        Ok(body) => ([(header::CONTENT_TYPE, "application/json")], body).into_response(),
        Err(_) => (StatusCode::NOT_FOUND, Json(json!({ "error": "nothing kept under that key" }))).into_response(),
    }
}

/// `PUT /api/services/<id>/kept?key=`: keeps a JSON value, such as a finished job's result. From this computer only.
async fn keep_for_service(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(query): Query<KeptQuery>,
    body: Bytes,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    if !state.services.knows(&id) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": format!("this table has no service '{id}'") }))).into_response();
    }
    if serde_json::from_slice::<Value>(&body).is_err() {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "keep a JSON value" }))).into_response();
    }
    let file = state.services.kept_file(&id, &query.key);
    match write_cache(&file, &body, "application/json").await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

async fn write_cache(file: &std::path::Path, body: &[u8], kind: &str) -> std::io::Result<()> {
    let (file, body, kind) = (file.to_path_buf(), body.to_vec(), kind.to_string());
    tokio::task::spawn_blocking(move || {
        kept::replace(&file.with_extension("type"), kind.as_bytes())?;
        kept::replace(&file, &body)
    })
    .await
    .map_err(std::io::Error::other)?
}

async fn call_service_root(
    state: State<Arc<AppState>>,
    from: ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    method: axum::http::Method,
    uri: axum::http::Uri,
    body: Bytes,
) -> axum::response::Response {
    forward_to_service(state, from, headers, id, String::new(), method, uri, body).await
}

async fn call_service(
    state: State<Arc<AppState>>,
    from: ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path((id, path)): axum::extract::Path<(String, String)>,
    method: axum::http::Method,
    uri: axum::http::Uri,
    body: Bytes,
) -> axum::response::Response {
    forward_to_service(state, from, headers, id, path, method, uri, body).await
}

/// `/api/services/<id>/call/<path>`: forwards to the service, any method, from this computer only.
/// A good answer is kept; when the service is down or fails, the kept answer to the same
/// request is given instead, marked with `x-mrs-cached` (its time, in seconds since 1970).
#[allow(clippy::too_many_arguments)]
async fn forward_to_service(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    id: String,
    path: String,
    method: axum::http::Method,
    uri: axum::http::Uri,
    body: Bytes,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    if !state.services.knows(&id) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": format!("this table has no service '{id}'") }))).into_response();
    }
    let tail = match uri.query() {
        Some(q) => format!("/{path}?{q}"),
        None => format!("/{path}"),
    };
    let cache = state.services.cache_file(&id, method.as_str(), &tail, &body);
    let why = match state.services.address(&id) {
        Ok(address) => {
            let kind = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).map(str::to_string);
            let url = format!("{address}{tail}");
            let method = method.as_str().to_string();
            // Every view of the table runs the layer, so the same request comes from each of them:
            // the service is asked once, and they all get its answer (a job is started once).
            let answer = state.services.once(cache.clone(), ask_service(method, url, kind, body.clone())).await;
            match answer {
                Ok((status, kind, bytes)) => {
                    let status = StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY);
                    if status.is_success() {
                        if let Err(e) = write_cache(&cache, &bytes, &kind).await {
                            tracing::warn!("keeping an answer of service '{id}': {e}");
                        }
                    }
                    return (status, [(header::CONTENT_TYPE, kind)], bytes).into_response();
                }
                Err(why) => why,
            }
        }
        Err(services::Refusal::NotUp(service_state, message)) => {
            format!(
                "it is {}{}",
                serde_json::to_value(&service_state).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default(),
                message.map(|m| format!(": {m}")).unwrap_or_default()
            )
        }
        Err(services::Refusal::Unknown) => unreachable!("checked above"),
    };
    // The service cannot answer: the last answer to the same request, if there is one.
    if let Ok(body) = tokio::fs::read(&cache).await {
        let kind = tokio::fs::read_to_string(cache.with_extension("type")).await.unwrap_or_else(|_| "application/octet-stream".into());
        let when = std::fs::metadata(&cache)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        return ([(header::CONTENT_TYPE, kind), (header::HeaderName::from_static("x-mrs-cached"), when.to_string())], body).into_response();
    }
    (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": format!("service '{id}' cannot answer: {why}"), "service": id })))
        .into_response()
}

/// Whether `url` names this computer (127.0.0.1, ::1 or localhost).
fn on_this_computer(url: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(url) else { return false };
    let Some(host) = url.host_str() else { return false };
    let host = host.trim_start_matches('[').trim_end_matches(']');
    host.eq_ignore_ascii_case("localhost") || host.parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

/// One request to a service: its status, content type and body, or why it gave no usable answer
/// (it could not be reached, or it failed with a server error).
async fn ask_service(method: String, url: String, kind: Option<String>, body: Bytes) -> services::Answer {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    static DIRECT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    // Models take their time: a campus day is seconds, a year minutes. Jobs poll instead.
    let build = |direct: bool| {
        let builder = reqwest::Client::builder().timeout(std::time::Duration::from_secs(300));
        if direct { builder.no_proxy() } else { builder }.build().expect("an HTTP client")
    };
    // A service on this computer is never asked through a proxy the computer has set (#993);
    // one elsewhere goes the way the computer's other web requests go.
    let client = if on_this_computer(&url) { DIRECT.get_or_init(|| build(true)) } else { CLIENT.get_or_init(|| build(false)) };
    let method = reqwest::Method::from_bytes(method.as_bytes()).unwrap_or(reqwest::Method::GET);
    let mut request = client.request(method, url).body(body);
    if let Some(kind) = kind {
        request = request.header(reqwest::header::CONTENT_TYPE, kind);
    }
    let answer = request.send().await.map_err(|e| format!("it could not be reached: {}", e.without_url()))?;
    if answer.status().is_server_error() {
        return Err(format!("the service answered {}", answer.status()));
    }
    let status = answer.status().as_u16();
    let kind =
        answer.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("application/octet-stream").to_string();
    let bytes = answer.bytes().await.map_err(|e| format!("reading its answer: {}", e.without_url()))?;
    Ok((status, kind, bytes))
}

#[cfg(test)]
mod guard_tests {
    use super::*;

    #[test]
    fn only_this_computer_skips_the_proxy() {
        for here in ["http://127.0.0.1:8000/api", "http://localhost:5000", "http://LOCALHOST", "http://[::1]:80/x", "http://127.0.0.2"] {
            assert!(on_this_computer(here), "{here}");
        }
        for away in ["https://ecom.chalmers.se/api", "http://10.0.0.5:8000", "http://localhost.example.com", "not a url"] {
            assert!(!on_this_computer(away), "{away}");
        }
    }

    #[tokio::test]
    async fn a_feed_goes_gzipped_to_a_page_that_takes_it() {
        use std::io::Read;
        use tower::ServiceExt;
        let body = serde_json::to_vec(&json!({ "events": vec![json!({ "title": "Julkonsert", "place": "Konserthuset" }); 200] })).unwrap();
        let answer = body.clone();
        let app: Router = Router::new()
            .route("/api/feeds/{id}", get(move || async move { ([(header::CONTENT_TYPE, "application/json")], answer) }))
            .layer(axum::middleware::from_fn(gzip_feeds));
        let ask = |gzip: bool, path: &str| {
            let mut request = axum::http::Request::get(path);
            if gzip {
                request = request.header(header::ACCEPT_ENCODING, "gzip, deflate, br");
            }
            request.body(axum::body::Body::empty()).unwrap()
        };
        let packed = app.clone().oneshot(ask(true, "/api/feeds/events")).await.unwrap();
        assert_eq!(packed.headers()[header::CONTENT_ENCODING], "gzip");
        let bytes = axum::body::to_bytes(packed.into_body(), usize::MAX).await.unwrap();
        assert!(bytes.len() * 10 < body.len(), "{} bytes gzipped from {}", bytes.len(), body.len());
        let mut unpacked = Vec::new();
        flate2::read::GzDecoder::new(&bytes[..]).read_to_end(&mut unpacked).unwrap();
        assert_eq!(unpacked, body);
        // A page that does not take gzip gets it as it is.
        let plain = app.oneshot(ask(false, "/api/feeds/events")).await.unwrap();
        assert!(plain.headers().get(header::CONTENT_ENCODING).is_none());
        assert_eq!(axum::body::to_bytes(plain.into_body(), usize::MAX).await.unwrap(), body);
    }

    fn headers(host: &str, origin: Option<&str>) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, host.parse().unwrap());
        if let Some(origin) = origin {
            headers.insert(header::ORIGIN, origin.parse().unwrap());
        }
        headers
    }

    #[test]
    fn the_operator_is_this_computers_own_windows() {
        let here: SocketAddr = "127.0.0.1:50000".parse().unwrap();
        let network: SocketAddr = "192.168.1.20:50000".parse().unwrap();
        // The app's windows, the dev server's pages, and programs that send no Origin.
        assert!(operator(&here, &headers("127.0.0.1:4170", Some("http://127.0.0.1:4170"))));
        assert!(operator(&here, &headers("localhost:5173", Some("http://localhost:5173"))));
        assert!(operator(&here, &headers("[::1]:4170", Some("http://[::1]:4170"))));
        assert!(operator(&here, &headers("127.0.0.1:4170", None)));
        // A page from another site, a sandboxed page, and a name pointed at this computer.
        assert!(!operator(&here, &headers("127.0.0.1:4170", Some("http://elsewhere.example"))));
        assert!(!operator(&here, &headers("127.0.0.1:4170", Some("null"))));
        assert!(!operator(&here, &headers("elsewhere.example:4170", Some("http://elsewhere.example:4170"))));
        // Anything on the network, and what the relay and the join page carry in.
        assert!(!operator(&network, &headers("192.168.1.5:4170", Some("http://192.168.1.5:4170"))));
        assert!(!operator(&network, &headers("192.168.1.5:4170", None)));
        assert!(!operator(&relay::RELAYED, &headers("127.0.0.1:4170", None)));
    }

    #[test]
    fn screens_join_from_the_operator_only() {
        use hub::Role;
        for role in [Role::Table, Role::Tv, Role::Dev] {
            assert!(ws::may_join(role, true).is_ok());
            assert!(ws::may_join(role, false).is_err());
        }
        for role in [Role::Phone, Role::Guide] {
            assert!(ws::may_join(role, false).is_ok());
        }
    }

    #[test]
    fn a_visitor_is_served_the_tables_data_and_not_its_private_files() {
        for path in [
            "/site.json",
            "/SITE.JSON",
            "//site.json",
            "/./site.json",
            "/calibration.json",
            "/site-services.json",
            "/services/run.py",
            "/.mrstudio/history/r00000001.json",
            "/%2emrstudio/services/a/kept.json",
            "/.cache/maps/a.png",
            "/.git/config",
            "/.env",
            "/data/.hidden/a.json",
            "\\.MRStudio\\field\\a.jpg",
        ] {
            assert!(is_private_site_path(path), "{path}");
        }
        for path in ["/data/buildings.geojson", "/media/street.jpg", "/layers/mine/dist/index.js", "/data/site.json", "/sounds/a.b.mp3"] {
            assert!(!is_private_site_path(path), "{path}");
        }
    }
}
