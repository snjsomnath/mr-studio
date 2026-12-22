//! MR Studio site packages: `site.json`, validation and scene baking.
//! Contract in `docs/contracts/site.md`.

pub mod autosave;
pub mod bake;
pub mod create;
mod crs;
mod data_licences;
pub mod datacheck;
pub mod detail;
pub mod elevation;
pub mod field;
pub mod files;
pub mod format;
mod geotiff;
mod gisfile;
pub mod history;
pub mod import;
pub mod library;
mod manifest;
pub mod media;
mod mesh;
pub mod model;
pub mod osm;
pub mod package;
pub mod plan;
pub mod programs;
mod projection;
pub mod session_file;
pub mod sound;
pub mod starter;
pub mod surfaces;
mod twin;
pub mod version;
pub mod video;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path, PathBuf};

use mrs_engine::{Grid, SceneData};
use serde::Serialize;
use thiserror::Error;

pub use bake::BakeStats;
pub use crs::Crs;
pub use data_licences::{attributions, data_sources, restricted, share_of, stays_here, DataLicence, DataSource, Share};
pub use manifest::*;
pub use projection::Projection;

/// The site format this build reads.
pub const FORMAT: u32 = 4;

/// The keys of site.json that hold the things of the authoring model: what the session plays.
pub const SCENE_KEYS: [&str; 7] = ["data", "layers", "groups", "base", "at_rest", "top", "labels"];

#[derive(Debug, Error)]
pub enum SiteError {
    #[error("{path}: {source}")]
    Io { path: PathBuf, source: std::io::Error },
    #[error("{path}: {message}")]
    Parse { path: PathBuf, message: String },
    #[error("site is not valid:\n  {}", .0.join("\n  "))]
    Invalid(Vec<String>),
    /// The table was changed by a newer MR Studio and does not open in this one (#509).
    #[error("{}\n(What this version could not read: {reason})", version::update_message(.needed))]
    Newer { needed: String, reason: String },
}

/// A loaded site package.
#[derive(Debug, Clone)]
pub struct Site {
    pub dir: PathBuf,
    pub manifest: SiteManifest,
    /// From `calibration.json`, when the site has one.
    pub calibration: Option<Calibration>,
}

/// Where a table is and how much ground it covers: what `Site::place` writes.
#[derive(Debug, Clone, serde::Deserialize)]
pub struct Place {
    /// A new name, or `None` to keep it.
    #[serde(default)]
    pub name: Option<String>,
    pub origin: LonLat,
    pub extent: Extent,
    /// The physical table's width in centimetres, or `None` to keep it. Its height follows the
    /// ground's shape; together with the extent it sets the model scale (1 : extent / table).
    #[serde(default)]
    pub table_width_cm: Option<f64>,
    /// The side of one square 3D-printed tile in centimetres: `None` keeps it, 0 means the
    /// table is not printed in tiles.
    #[serde(default)]
    pub tile_cm: Option<f64>,
    /// How fine the analysis grid is (#513): `None` keeps the table's choice. The cell size
    /// follows the ground at that detail whenever the ground changes size.
    #[serde(default)]
    pub detail: Option<detail::Detail>,
}

/// What surfaces need to know about the site.
#[derive(Debug, Clone, Serialize, schemars::JsonSchema)]
pub struct SiteInfo {
    pub id: String,
    pub name: String,
    pub origin: LonLat,
    pub extent: Extent,
    pub grid: Grid,
    /// Extent corners in WGS84 `[lon, lat]`: top left, top right, bottom right, bottom left.
    pub corners: [[f64; 2]; 4],
    pub timezone: Option<String>,
    pub table: Option<Table>,
    pub basemap: Basemap,
    pub branding: Branding,
    /// The calibrated table view, when the site has a `calibration.json`.
    pub calibration: Option<TableCalibration>,
    /// Datasets layers may read, by name, as site-relative paths served under `/site/`.
    /// Holds the scene's `buildings` and `trees` and everything in the manifest's `data`.
    pub data: BTreeMap<String, String>,
    /// Datasets from web feeds (#820), by name, served at `/api/feeds/<name>` as last fetched.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub feeds: BTreeMap<String, Feed>,
    /// The site's TV dashboard settings (theme, pages), as written. Validated on the TV by `@mrstudio/dashboard`.
    pub tv: Option<serde_json::Value>,
    /// How the table's surfaces render (#134), as written: `quality` is `draft`, `good` or `best`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display: Option<serde_json::Value>,
    /// The table's palette (#93), as written. Surfaces resolve it against the SDK's sets.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub palette: Option<Palette>,
    /// The 3D model of the site (`scene.mesh`), for the editor to place it again.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mesh: Option<MeshInfo>,
    /// The credit lines the table's data asks for (#731), each once: the controller's Credits
    /// page shows them. From the files' own `source` and `data_licences`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attributions: Vec<String>,
}

/// `scene.mesh` as written, and whether the footprints are still raised beside it.
#[derive(Debug, Clone, Serialize, schemars::JsonSchema)]
pub struct MeshInfo {
    #[serde(flatten)]
    pub mesh: Mesh,
    pub extrude: bool,
}

impl Site {
    pub fn load(dir: impl AsRef<Path>) -> Result<Self, SiteError> {
        let dir = dir.as_ref();
        Self::read(dir).map_err(|e| match (&e, version::needs_newer(dir)) {
            // Whatever it tripped over, the answer is the same: this app is too old for it.
            (SiteError::Parse { .. } | SiteError::Invalid(_), Some(needed)) => SiteError::Newer { needed, reason: e.to_string() },
            _ => e,
        })
    }

    /// Opens a table for something that reads only part of it (a starter pack, #1075). Files that
    /// are missing on this computer (restricted data kept elsewhere, a service's folder) do not
    /// stop it: they come back as notes, in the words `problems` uses. Anything else wrong with
    /// the table still refuses it.
    pub fn load_partial(dir: impl AsRef<Path>) -> Result<(Self, Vec<String>), SiteError> {
        let dir = dir.as_ref();
        match Self::load(dir) {
            Ok(site) => Ok((site, Vec::new())),
            Err(SiteError::Invalid(problems)) => {
                let (missing, rest): (Vec<String>, Vec<String>) = problems.into_iter().partition(|p| p.ends_with("does not exist"));
                if !rest.is_empty() || missing.is_empty() {
                    return Err(SiteError::Invalid(missing.into_iter().chain(rest).collect()));
                }
                Ok((Self::unchecked(dir)?, missing))
            }
            Err(e) => Err(e),
        }
    }

    fn read(dir: &Path) -> Result<Self, SiteError> {
        let site = Self::unchecked(dir)?;
        let problems = site.problems();
        if problems.is_empty() {
            Ok(site)
        } else {
            Err(SiteError::Invalid(problems))
        }
    }

    /// The table as written, before `problems` has looked at it.
    fn unchecked(dir: &Path) -> Result<Self, SiteError> {
        let path = dir.join("site.json");
        let text = std::fs::read_to_string(&path).map_err(|source| SiteError::Io { path: path.clone(), source })?;
        Self::from_text(dir, &text)
    }

    /// `text` read as `dir`'s site.json, before `problems` has looked at it: for a tool that makes
    /// a change and must tell the table's own problems from the change's (`model::request::run`).
    pub fn read_text(dir: impl AsRef<Path>, text: &str) -> Result<Self, SiteError> {
        Self::from_text(dir.as_ref(), text)
    }

    /// `text` read as `dir`'s site.json, with the folder's calibration, before any check of what it says.
    fn from_text(dir: &Path, text: &str) -> Result<Self, SiteError> {
        let dir = dir.to_path_buf();
        let path = dir.join("site.json");
        // Format 4 only: an older table is refused, saying how to convert it (`format::check_format`).
        let parse = |message: String| SiteError::Parse { path: path.clone(), message };
        let document: serde_json::Value = serde_json::from_str(text).map_err(|e| parse(e.to_string()))?;
        format::check_format(&document).map_err(parse)?;
        let manifest: SiteManifest = serde_json::from_value(document).map_err(|e| parse(e.to_string()))?;
        let path = dir.join("calibration.json");
        let calibration = match std::fs::read_to_string(&path) {
            Ok(text) => Some(serde_json::from_str(&text).map_err(|e| SiteError::Parse { path: path.clone(), message: e.to_string() })?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(source) => return Err(SiteError::Io { path, source }),
        };
        Ok(Self { dir, manifest, calibration })
    }

    /// What the app would refuse in `text` as `dir`'s site.json, without writing it (#1118): the
    /// same reading and the same rules as `Site::load`, so the MCP server can check a change
    /// before it writes instead of keeping its own copy of the rules. `Ok` when the app would
    /// open it; the problems in the user's terms otherwise.
    pub fn check_text(dir: impl AsRef<Path>, text: &str) -> Result<Self, Vec<String>> {
        let site = Self::from_text(dir.as_ref(), text).map_err(|e| match e {
            SiteError::Parse { path, message } => {
                vec![format!("{}: {message}", path.file_name().map_or("site.json".into(), |n| n.to_string_lossy()))]
            }
            other => vec![other.to_string()],
        })?;
        let problems = site.problems();
        if problems.is_empty() {
            Ok(site)
        } else {
            Err(problems)
        }
    }

    /// Everything wrong with the manifest, in the user's terms. Empty when valid.
    pub fn problems(&self) -> Vec<String> {
        let m = &self.manifest;
        let mut out = Vec::new();
        if m.format != FORMAT {
            out.push(format!("format is {}, this app reads format {FORMAT}", m.format));
        }
        if m.id.is_empty() || !m.id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') {
            out.push("id must be lowercase letters, digits and dashes".into());
        }
        if !(-180.0..=180.0).contains(&m.origin.lon) || !(-85.0..=85.0).contains(&m.origin.lat) {
            out.push("origin must be a WGS84 lon/lat".into());
        }
        if !(m.extent.width_m > 0.0 && m.extent.height_m > 0.0) {
            out.push("extent width_m and height_m must be positive".into());
        }
        if !(m.scene.cell_m > 0.0) {
            out.push("scene.cell_m must be positive".into());
        } else {
            let cells = (m.extent.width_m / m.scene.cell_m) * (m.extent.height_m / m.scene.cell_m);
            if cells > 64e6 {
                out.push(format!(
                    "the ground would be worked out on {:.0} million squares of {} m, more than a computer holds; choose a coarser Analysis detail in Name and place (scene.cell_m in site.json), or show less ground",
                    cells / 1e6,
                    m.scene.cell_m
                ));
            }
        }
        if let Some(table) = &m.table {
            let (site_aspect, table_aspect) = (m.extent.width_m / m.extent.height_m, table.width_cm / table.height_cm);
            if (site_aspect / table_aspect - 1.0).abs() > 0.02 {
                out.push(format!("extent aspect {site_aspect:.3} does not match the table's {table_aspect:.3}"));
            }
        }
        let check = |out: &mut Vec<String>, label: &str, path: &str| match self.resolve(path) {
            None => out.push(format!("{label}: '{path}' must be a relative path inside the site folder")),
            Some(full) if !full.exists() => out.push(format!("{label}: '{path}' does not exist")),
            _ => {}
        };
        crate::surfaces::check(self, &mut out);
        if let Some(c) = &m.scene.context {
            check(&mut out, "scene.context.path", &c.path);
            if !(c.reach_m > 0.0 && c.reach_m <= manifest::CONTEXT_REACH_MAX_M) {
                out.push(format!("scene.context.reach_m must be above 0 and at most {} m", manifest::CONTEXT_REACH_MAX_M));
            }
        }
        if let Some(mesh) = &m.scene.mesh {
            check(&mut out, "scene.mesh.path", &mesh.path);
            if mesh::Format::of(&mesh.path).is_none() {
                out.push("scene.mesh.path: a mesh is an STL, OBJ or GLB file".into());
            }
            if !(mesh.unit_m > 0.0) || !mesh.unit_m.is_finite() {
                out.push("scene.mesh.unit_m must be positive".into());
            }
            if !(-180.0..=180.0).contains(&mesh.anchor.lon) || !(-85.0..=85.0).contains(&mesh.anchor.lat) {
                out.push("scene.mesh.anchor must be a WGS84 lon/lat".into());
            }
            if !mesh.bearing_deg.is_finite() || !mesh.base_m.is_finite() || !(mesh.ground_tolerance_m >= 0.0) {
                out.push("scene.mesh: bearing_deg and base_m must be numbers, ground_tolerance_m zero or more".into());
            }
        }
        if let Some(c) = self.calibration.and_then(|c| c.table) {
            let window_ok = c.window.is_none_or(|w| w.width_px > 0.0 && w.height_px > 0.0);
            if !(-180.0..=180.0).contains(&c.center.lon)
                || !(-85.0..=85.0).contains(&c.center.lat)
                || !(0.0..=24.0).contains(&c.zoom)
                || !c.bearing.is_finite()
                || !window_ok
            {
                out.push("calibration.json: needs a WGS84 center, a zoom from 0 to 24, a bearing and a positive window size".into());
            }
        }
        out.extend(self.scene_problems());
        if let Some(table) = &m.table {
            if let Some(glow) = table.glow {
                if !(0.0..=1.0).contains(&glow.strength) {
                    out.push("table.glow.strength: a number from 0 to 1".into());
                }
            }
            for (side, ribbon) in table.ribbons.sides() {
                if let Some(Ribbon::Size(RibbonSize { cm })) = ribbon {
                    if !(cm.is_finite() && cm > 0.0) {
                        out.push(format!("table.ribbons.{side}: cm must be a positive number of centimetres"));
                    }
                }
            }
        }
        if let Some(palette) = &m.palette {
            if palette.set.as_deref().is_some_and(|set| !is_instance_id(set)) {
                out.push("palette.set: a palette set is a name in lowercase letters, digits and dashes".into());
            }
            for (slot, colour) in &palette.slots {
                if !is_instance_id(slot) || !Palette::is_colour(colour) {
                    out.push(format!(
                        "palette.slots.{slot}: a slot is a name in lowercase letters, digits and dashes holding a colour as #rrggbb"
                    ));
                }
            }
            for (name, lo, hi) in palette.variant_problems() {
                out.push(format!("palette.{name}: a number from {lo} to {hi}"));
            }
        }
        out.extend(self.model_problems());
        out.extend(self.service_problems());
        out
    }

    /// The outside services under `services` (#278).
    fn service_problems(&self) -> Vec<String> {
        let mut out = Vec::new();
        let mut seen = BTreeSet::new();
        for service in &self.manifest.services {
            let at = format!("services.{}", service.id);
            if !is_instance_id(&service.id) {
                out.push(format!("{at}: an id is lowercase letters, digits and dashes"));
            }
            if !seen.insert(service.id.as_str()) {
                out.push(format!("{at}: another service has this id"));
            }
            match (&service.run, &service.url) {
                (Some(_), Some(_)) | (None, None) => out.push(format!("{at}: give either run or url")),
                (None, Some(url)) => {
                    if !(url.starts_with("http://") || url.starts_with("https://")) {
                        out.push(format!("{at}.url: an address starts with http:// or https://"));
                    }
                }
                (Some(run), None) => {
                    match self.resolve(&run.cwd) {
                        Some(dir) if dir.is_dir() => {}
                        Some(_) => out.push(format!("{at}.run.cwd: '{}' does not exist", run.cwd)),
                        None => out.push(format!("{at}.run.cwd: '{}' leaves the site folder", run.cwd)),
                    }
                    if run.command.is_empty() {
                        out.push(format!("{at}.run.command: name the program to start"));
                    }
                    for (variable, source) in &run.secrets {
                        if variable.is_empty()
                            || !variable.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
                            || variable.starts_with(|c: char| c.is_ascii_digit())
                        {
                            out.push(format!("{at}.run.secrets.{variable}: an environment variable is letters, digits and _"));
                        }
                        if run.env.contains_key(variable) {
                            out.push(format!("{at}.run.secrets.{variable}: is also in env; a key comes from one place"));
                        }
                        let id = source.strip_suffix(".user").unwrap_or(source);
                        if !crate::is_instance_id(id) {
                            out.push(format!("{at}.run.secrets.{variable}: '{source}' names a source by its id (lowercase letters, digits and dashes), or '<id>.user'"));
                        }
                    }
                    for (name, path) in [("venv", &run.venv), ("requirements", &run.requirements)] {
                        if path
                            .as_deref()
                            .is_some_and(|p| Path::new(p).components().any(|c| !matches!(c, Component::Normal(_) | Component::CurDir)))
                        {
                            out.push(format!("{at}.run.{name}: stays inside the service's folder"));
                        }
                    }
                }
            }
            if service.health.as_deref().is_some_and(|h| !h.starts_with('/')) {
                out.push(format!("{at}.health: a path starts with /"));
            }
        }
        out
    }

    /// The code each layer and reveal runs, with its id (see `SiteManifest::uses`).
    pub fn uses(&self) -> Vec<(String, String)> {
        self.manifest.uses()
    }

    /// The scene's problems that are not the authoring model's: none left (see `model::check`).
    fn scene_problems(&self) -> Vec<String> {
        Vec::new()
    }

    /// Resolves a site-relative path, refusing anything that leaves the site folder.
    pub fn resolve(&self, relative: &str) -> Option<PathBuf> {
        let path = Path::new(relative);
        let inside = path.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
        inside.then(|| self.dir.join(path))
    }

    pub fn grid(&self) -> Grid {
        let m = &self.manifest;
        Grid {
            width: ((m.extent.width_m / m.scene.cell_m).round() as u32).max(1),
            height: ((m.extent.height_m / m.scene.cell_m).round() as u32).max(1),
            cell_m: m.scene.cell_m as f32,
            rotation_deg: m.extent.rotation_deg as f32,
        }
    }

    pub fn projection(&self) -> Projection {
        Projection::new(self.manifest.origin)
    }

    pub fn info(&self) -> SiteInfo {
        let m = &self.manifest;
        let grid = self.grid();
        let projection = self.projection();
        let (w, h) = (grid.width as f64, grid.height as f64);
        let corners = [(0.0, 0.0), (w, 0.0), (w, h), (0.0, h)].map(|(col, row)| {
            let (east, north) = grid.cell_to_local(col, row);
            let p = projection.to_lonlat(east, north);
            [p.lon, p.lat]
        });
        SiteInfo {
            id: m.id.clone(),
            name: m.name.clone(),
            origin: m.origin,
            extent: m.extent,
            grid,
            corners,
            timezone: m.timezone.clone(),
            table: m.table,
            basemap: m.basemap.clone(),
            branding: m.branding.clone(),
            calibration: self.calibration.and_then(|c| c.table),
            data: self.data(),
            feeds: m.data.iter().filter_map(|(id, d)| d.feed.clone().map(|f| (id.clone(), f))).collect(),
            tv: m.tv.clone(),
            display: m.display.clone(),
            palette: m.palette.clone(),
            mesh: m.scene.mesh.clone().map(|mesh| MeshInfo { mesh, extrude: m.scene.buildings.extrude }),
            attributions: attributions(&data_sources(self)),
        }
    }

    /// The datasets layers may read: the library's files, the wind's context, and known data by its kind.
    pub fn data(&self) -> BTreeMap<String, String> {
        let m = &self.manifest;
        let mut data = BTreeMap::new();
        if let Some(c) = &m.scene.context {
            data.insert("context".to_string(), c.path.clone());
        }
        data.extend(
            m.data
                .iter()
                .filter_map(|(id, d)| (d.source == model::DataSource::File).then(|| d.path.clone().map(|p| (id.clone(), p))).flatten()),
        );
        // Known data is also found by its kind, whatever its id: the version in use.
        for kind in model::KnownKind::ALL {
            if let Some(path) = self.known_path(kind) {
                data.insert(kind.id().to_string(), path.to_string());
            }
        }
        data
    }

    /// The keys of site.json that hold the table's things (`SCENE_KEYS`), as `manifest` has them.
    pub fn model_keys(manifest: &SiteManifest) -> Result<Vec<(&'static str, Option<serde_json::Value>)>, String> {
        let value = serde_json::to_value(manifest).map_err(|e| e.to_string())?;
        Ok(SCENE_KEYS
            .iter()
            .map(|key| {
                let v = value.get(*key).cloned().filter(|v| !v.is_null() && v != &serde_json::json!({}) && v != &serde_json::json!([]));
                (*key, v)
            })
            .collect())
    }

    /// The keys of `model_keys` whose value differs between `before` and `after`: what an edit
    /// changed, so a save never writes back a key it did not touch.
    pub fn changed_keys(before: &SiteManifest, after: &SiteManifest) -> Result<Vec<(&'static str, Option<serde_json::Value>)>, String> {
        let old = Self::model_keys(before)?;
        Ok(Self::model_keys(after)?.into_iter().zip(old).filter(|(new, old)| new.1 != old.1).map(|(new, _)| new).collect())
    }

    /// The library (`data`) as site.json has it now, with its web feeds replaced by `feeds` (#820).
    pub fn data_with_feeds(&self, feeds: &BTreeMap<String, Feed>) -> Result<Option<serde_json::Value>, SiteError> {
        let manifest: SiteManifest = serde_json::from_value(self.read_document()?).map_err(|e| self.parse_error(e))?;
        let mut data = manifest.data;
        data.retain(|_, d| d.source != model::DataSource::Feed);
        for (name, feed) in feeds {
            data.insert(name.clone(), model::Data { feed: Some(feed.clone()), ..model::Data::empty(model::DataSource::Feed) });
        }
        (!data.is_empty()).then(|| serde_json::to_value(&data)).transpose().map_err(|e| self.parse_error(e))
    }

    /// Rewrites the `tv` settings of `site.json` (theme, rail style, About page…) and leaves every
    /// other key as it was written. `null` removes them. The TV checks what is inside.
    pub fn save_tv(&self, tv: serde_json::Value) -> Result<(), SiteError> {
        self.save_key("tv", (!tv.is_null()).then_some(tv))
    }

    /// Rewrites the `display` settings of `site.json` (#134) and leaves every other key as it was written.
    /// `null` removes them.
    pub fn save_display(&self, display: serde_json::Value) -> Result<(), SiteError> {
        self.save_key("display", (!display.is_null()).then_some(display))
    }

    /// Saves the table's palette (none removes it), leaving everything else as written.
    pub fn save_palette(&self, palette: Option<&Palette>) -> Result<(), SiteError> {
        let value = palette.map(serde_json::to_value).transpose().map_err(|e| self.parse_error(e))?;
        self.save_key("palette", value)
    }

    /// Saves the table settings (#73) that are not the place: `name`, `timezone` and `branding`,
    /// leaving everything else as written. Each is checked by the caller.
    pub fn save_settings(&self, name: &str, timezone: Option<&str>, branding: &Branding) -> Result<(), SiteError> {
        let branding = serde_json::to_value(branding).map_err(|e| self.parse_error(e))?;
        self.save_keys(&[
            ("name", Some(serde_json::json!(name))),
            ("timezone", timezone.map(|t| serde_json::json!(t))),
            ("branding", Some(branding)),
        ])
    }

    /// Saves the physical table (`table` in site.json): its size, tiles, front edge and ribbons.
    pub fn save_table(&self, table: &Table) -> Result<(), SiteError> {
        let value = serde_json::to_value(table).map_err(|e| self.parse_error(e))?;
        self.save_key("table", Some(value))
    }

    /// Takes a dataset out of site.json's `data` (#52). The file stays in the site folder, so an
    /// undo brings it back. False when site.json has no such dataset.
    pub fn forget_data(&self, name: &str) -> Result<bool, SiteError> {
        let document = self.read_document()?;
        let mut data = document.get("data").and_then(serde_json::Value::as_object).cloned().unwrap_or_default();
        if data.remove(name).is_none() {
            return Ok(false);
        }
        self.save_key("data", (!data.is_empty()).then(|| serde_json::Value::Object(data)))?;
        Ok(true)
    }

    fn parse_error(&self, e: serde_json::Error) -> SiteError {
        SiteError::Parse { path: self.dir.join("site.json"), message: e.to_string() }
    }

    fn read_document(&self) -> Result<serde_json::Value, SiteError> {
        let path = self.dir.join("site.json");
        let text = std::fs::read_to_string(&path).map_err(|source| SiteError::Io { path: path.clone(), source })?;
        serde_json::from_str(&text).map_err(|e| self.parse_error(e))
    }

    /// Rewrites one top-level key of site.json (`None` removes it), checking that the
    /// result still loads, and replaces the file in one step.
    fn save_key(&self, key: &str, replacement: Option<serde_json::Value>) -> Result<(), SiteError> {
        self.save_keys(&[(key, replacement)])
    }

    /// Rewrites several top-level keys of site.json as one change.
    pub fn save_keys(&self, changes: &[(&str, Option<serde_json::Value>)]) -> Result<(), SiteError> {
        let value = self.with_keys(changes)?;
        let path = self.dir.join("site.json");
        let text = serde_json::to_string_pretty(&value).map_err(|e| self.parse_error(e))? + "\n";
        files::replace(&path, text).map_err(|source| SiteError::Io { path: path.clone(), source })
    }

    /// site.json's `media` with the name of the picture, video or sound at `path` set, or taken
    /// away with `None` or an empty name (#1202). Refused for a file the table does not have.
    pub fn media_named(&self, path: &str, name: Option<&str>) -> Result<Option<serde_json::Value>, String> {
        let path = path.trim_start_matches("./");
        let known = media::list(&self.dir).into_iter().chain(sound::list(&self.dir)).any(|p| p == path);
        if !known {
            return Err(format!("this table has no picture, video or sound '{path}'"));
        }
        let document = self.read_document().map_err(|e| e.to_string())?;
        let mut names: BTreeMap<String, MediaName> =
            document.get("media").cloned().map(serde_json::from_value).transpose().map_err(|e| format!("media: {e}"))?.unwrap_or_default();
        match name.map(str::trim).filter(|n| !n.is_empty()) {
            Some(name) => names.insert(path.to_string(), MediaName { name: name.chars().take(120).collect() }),
            None => names.remove(path),
        };
        Ok((!names.is_empty()).then(|| serde_json::to_value(&names).expect("names")))
    }

    /// Whether site.json would still load with these keys rewritten (#536), without writing
    /// it: the host checks a change at once and writes it a moment later.
    pub fn check_keys(&self, changes: &[(&str, Option<serde_json::Value>)]) -> Result<(), SiteError> {
        self.with_keys(changes).map(|_| ())
    }

    /// site.json with these keys rewritten, checked.
    fn with_keys(&self, changes: &[(&str, Option<serde_json::Value>)]) -> Result<serde_json::Value, SiteError> {
        let path = self.dir.join("site.json");
        let mut value = self.read_document()?;
        let object =
            value.as_object_mut().ok_or_else(|| SiteError::Parse { path: path.clone(), message: "site.json is not an object".into() })?;
        for (key, replacement) in changes {
            match replacement {
                Some(replacement) => {
                    object.insert(key.to_string(), replacement.clone());
                }
                None => {
                    object.remove(*key);
                }
            }
        }
        // What is written must load again.
        let manifest: SiteManifest = serde_json::from_value(value.clone()).map_err(|e| self.parse_error(e))?;
        let problems = Site { dir: self.dir.clone(), manifest, calibration: self.calibration }.problems();
        if !problems.is_empty() {
            return Err(SiteError::Invalid(problems));
        }
        Ok(value)
    }

    /// Renames the table, moves it, resizes or turns it: rewrites `name`, `origin` and `extent`
    /// of `site.json` (and the table's height, so its shape follows) and returns the site as
    /// it now loads. Data in WGS84 or on a national grid stays where it is in the world, so the
    /// next bake shows whatever the new extent covers. A raw height grid is tied to the old
    /// extent, so a table with one cannot move or change size.
    pub fn place(&self, place: &Place) -> Result<Site, SiteError> {
        let invalid = |message: &str| SiteError::Invalid(vec![message.to_string()]);
        let name = place.name.as_deref().map(str::trim);
        if name.is_some_and(|n| n.is_empty() || n.chars().count() > 60) {
            return Err(invalid("the name needs between 1 and 60 characters"));
        }
        let LonLat { lon, lat } = place.origin;
        if !(lon.is_finite() && lat.is_finite() && (-180.0..=180.0).contains(&lon) && (-85.0..=85.0).contains(&lat)) {
            return Err(invalid("the place needs a latitude between -85 and 85 and a longitude between -180 and 180"));
        }
        let Extent { width_m, height_m, rotation_deg } = place.extent;
        if !(width_m.is_finite() && height_m.is_finite() && (10.0..=50_000.0).contains(&width_m) && (10.0..=50_000.0).contains(&height_m)) {
            return Err(invalid("the width and the height must each be between 10 m and 50 km"));
        }
        if !rotation_deg.is_finite() {
            return Err(invalid("the rotation must be a number of degrees"));
        }
        if place.table_width_cm.is_some_and(|w| !(w.is_finite() && (10.0..=2000.0).contains(&w))) {
            return Err(invalid("the table must be between 10 cm and 20 m wide"));
        }
        if place.tile_cm.is_some_and(|t| !(t.is_finite() && (0.0..=2000.0).contains(&t))) {
            return Err(invalid("a tile must be between 0 and 20 m on a side"));
        }
        let rotation_deg = rotation_deg.rem_euclid(360.0);
        let m = &self.manifest;
        let moved = m.origin != place.origin
            || m.extent.width_m != width_m
            || m.extent.height_m != height_m
            || m.extent.rotation_deg != rotation_deg;
        // The analysis grid follows the ground (#513): a resized table keeps its detail, not its cell.
        let resized = m.extent.width_m != width_m || m.extent.height_m != height_m;
        let cell_m = if resized || place.detail.is_some() {
            let level = place.detail.unwrap_or_else(|| detail::detail_of(m.extent.width_m, m.extent.height_m, m.scene.cell_m));
            detail::cell_for(width_m, height_m, level)
        } else {
            m.scene.cell_m
        };
        let moved = moved || cell_m != m.scene.cell_m;
        let raw_terrain = self.known_path(model::KnownKind::Terrain).is_some_and(|path| !is_geotiff(path));
        if moved && raw_terrain {
            return Err(invalid(
                "the ground of this table is a height grid made for its current place and size, so the table cannot move; bring in the ground as a GeoTIFF first",
            ));
        }

        let path = self.dir.join("site.json");
        let io = |source| SiteError::Io { path: path.clone(), source };
        let parse = |message: String| SiteError::Parse { path: path.clone(), message };
        let text = std::fs::read_to_string(&path).map_err(io)?;
        let mut value: serde_json::Value = serde_json::from_str(&text).map_err(|e| parse(e.to_string()))?;
        format::check_format(&value).map_err(parse)?;
        if let Some(name) = name {
            value["name"] = name.into();
        }
        value["origin"] = serde_json::json!({ "lon": lon, "lat": lat });
        value["extent"] = serde_json::json!({ "width_m": width_m, "height_m": height_m, "rotation_deg": rotation_deg });
        if cell_m != m.scene.cell_m {
            // A whole number of metres is written as one.
            value["scene"]["cell_m"] = if cell_m.fract() == 0.0 { (cell_m as u64).into() } else { cell_m.into() };
        }
        // The physical table keeps its width unless a new one is given; its height follows the ground's shape.
        if let Some(width_cm) = place.table_width_cm {
            if !value["table"].is_object() {
                value["table"] = serde_json::json!({});
            }
            value["table"]["width_cm"] = width_cm.into();
        }
        if let Some(width_cm) = value["table"]["width_cm"].as_f64() {
            value["table"]["height_cm"] = ((width_cm * height_m / width_m * 100.0).round() / 100.0).into();
        }
        if let (Some(tile_cm), Some(table)) = (place.tile_cm, value["table"].as_object_mut()) {
            if tile_cm > 0.0 {
                table.insert("tile_cm".into(), tile_cm.into());
            } else {
                table.remove("tile_cm");
            }
        }
        let manifest: SiteManifest = serde_json::from_value(value.clone()).map_err(|e| parse(e.to_string()))?;
        let problems = Site { dir: self.dir.clone(), manifest, calibration: self.calibration }.problems();
        if !problems.is_empty() {
            return Err(SiteError::Invalid(problems));
        }
        let text = serde_json::to_string_pretty(&value).map_err(|e| parse(e.to_string()))? + "\n";
        files::replace(&path, text).map_err(io)?;
        Site::load(&self.dir)
    }

    /// Builds the engine scene from the site's sources.
    pub fn bake(&self) -> Result<(SceneData, BakeStats), SiteError> {
        bake::bake(self)
    }
}

/// The JSON Schema of `site.json` (#537), written from the types the app reads it into, so the
/// MCP server and anyone else check a site against the same shape. Checked in as
/// `docs/contracts/site.schema.json`; a test fails when that file is out of date.
pub fn site_schema() -> serde_json::Value {
    let mut schema = serde_json::to_value(schemars::schema_for!(SiteManifest)).unwrap_or_default();
    if let Some(object) = schema.as_object_mut() {
        object.insert("$id".into(), "https://github.com/snjsomnath/mr-studio/blob/main/docs/contracts/site.schema.json".into());
        object.insert("title".into(), "MR Studio site.json".into());
    }
    schema
}

/// A season `MM-DD/MM-DD` with real months and days (#826).
pub(crate) fn season_ok(season: &str) -> bool {
    let day = |md: &str| -> bool {
        let Some((m, d)) = md.split_once('-') else { return false };
        let (Ok(m), Ok(d)) = (m.parse::<u32>(), d.parse::<u32>()) else { return false };
        md.len() == 5 && (1..=12).contains(&m) && (1..=31).contains(&d)
    };
    season.split_once('/').is_some_and(|(a, b)| day(a) && day(b))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Site {
        Site::load(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sites/sample")).unwrap()
    }

    fn package(name: &str) -> model::Layer {
        model::Layer { package: Some(name.into()), ..Default::default() }
    }

    fn problems_with(site: &Site, needle: &str) -> bool {
        site.problems().iter().any(|p| p.contains(needle))
    }

    #[test]
    fn check_text_answers_as_opening_would() {
        // The MCP server asks this before it writes (#1118): the same answer as Site::load, for text not yet saved.
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sites/sample");
        let text = std::fs::read_to_string(dir.join("site.json")).unwrap();
        assert!(Site::check_text(&dir, &text).is_ok());

        // Sunlight's day on the layer, as the MCP once wrote it: the app refuses it.
        let mut json: serde_json::Value = serde_json::from_str(&text).unwrap();
        let layers = json["layers"].as_object_mut().unwrap();
        layers.insert("sun-x".into(), serde_json::json!({ "package": "sunlight", "settings": { "date": "2026-12-21" } }));
        let problems = Site::check_text(&dir, &json.to_string()).expect_err("refused");
        assert!(problems.iter().any(|p| p.contains("'date' is a setting of the")), "{problems:?}");

        let broken = Site::check_text(&dir, "{").expect_err("refused");
        assert!(broken[0].starts_with("site.json:"), "{broken:?}");
    }

    #[test]
    fn the_site_template_is_a_valid_table() {
        // A team's repository starts from templates/site (#86): it must open and validate as it is.
        let site = Site::load(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../templates/site")).unwrap();
        assert!(site.problems().is_empty(), "{:?}", site.problems());
        assert_eq!(site.manifest.format, FORMAT, "raise the template's format with the core's");
    }

    #[test]
    fn an_older_format_is_refused_and_says_how_to_convert_it() {
        let dir = std::env::temp_dir().join(format!("mrs-site-format-3-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("site.json"), r#"{ "format": 3, "id": "t", "name": "T" }"#).unwrap();
        let refused = Site::load(&dir).unwrap_err().to_string();
        assert!(refused.contains("MR Studio 0.88") && refused.contains("mrstudio convert"), "{refused}");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn layers_and_groups_have_ids_of_their_own_and_refer_to_what_exists() {
        let mut site = sample();
        let m = &mut site.manifest;
        m.layers.insert("Rush Hour".into(), package("cars"));
        assert!(problems_with(&site, "layer 'Rush Hour': an id is lowercase"), "{:?}", site.problems());
        site.manifest.layers.remove("Rush Hour");
        site.manifest.top.push(model::TopItem::new("nowhere"));
        assert!(problems_with(&site, "top: 'nowhere' is neither"), "{:?}", site.problems());
        site.manifest.top.pop();
        site.manifest.top.push(site.manifest.top[0].clone());
        assert!(problems_with(&site, "in the controller's list twice"));
        site.manifest.top.pop();
        let mut tagged = site.manifest.top[0].clone();
        tagged.labels = vec!["Nowhere".into()];
        site.manifest.top[0] = tagged;
        assert!(problems_with(&site, "the label 'Nowhere', which is not in labels"));
    }

    #[test]
    fn groups_hold_what_their_kind_allows() {
        use model::{Group, GroupKind, Member};
        let mut site = sample();
        let group = |kind, members: &[&str]| Group {
            kind,
            members: members.iter().map(|m| Member::new(*m)).collect(),
            settings: Default::default(),
            card: Default::default(),
        };
        site.manifest.layers.insert("sun".into(), package("sunlight"));
        site.manifest.layers.insert("shade-trees".into(), package("trees"));
        site.manifest.groups.insert("sun-set".into(), group(GroupKind::Set, &["sun", "shade-trees"]));
        site.manifest.groups.insert("tour".into(), group(GroupKind::Slideshow, &["sun-set", "sun"]));
        site.manifest.top.push(model::TopItem::new("tour"));
        assert!(site.problems().is_empty(), "{:?}", site.problems());

        site.manifest.groups.insert("peek".into(), group(GroupKind::Reveal, &["sun", "shade-trees", "sun"]));
        assert!(problems_with(&site, "a reveal holds one or two members"));
        site.manifest.groups.insert("peek".into(), group(GroupKind::Set, &["sun", "tour"]));
        assert!(problems_with(&site, "a set holds layers only"));
        site.manifest.groups.insert("peek".into(), group(GroupKind::Slideshow, &["tour", "sun"]));
        assert!(problems_with(&site, "a slideshow cannot hold another slideshow"));
        site.manifest.groups.insert("peek".into(), group(GroupKind::Reveal, &["peek"]));
        assert!(problems_with(&site, "group 'peek': contains itself"), "{:?}", site.problems());
        site.manifest.groups.remove("peek");
        site.manifest.base.push(Member::new("tour"));
        assert!(problems_with(&site, "Base holds layers only"));
    }

    #[test]
    fn a_layer_drawn_by_blocks_is_checked() {
        let mut site = sample();
        let layer: model::Layer = serde_json::from_value(serde_json::json!({
            "draws": ["walkways"],
            "look": [{ "id": "lines", "block": "lines", "data": "walkways", "props": { "color": "#ff8800", "width": 3 } }],
            "motion": [{ "id": "glow", "block": "glow", "on": "lines" }],
            "interaction": [{ "id": "tap", "block": "tap-info", "data": "walkways" }],
            "enter": "fade",
            "controls": [{ "id": "width", "type": "range", "label": "Width", "min": 1, "max": 8, "step": 1, "default": 3, "bind": "look.lines.width" }],
            "legend": [{ "id": "hot", "label": "Hot", "color": "#ff4400", "shape": "line" }],
            "card": { "name": "Heat walk", "icon": "route" }
        }))
        .unwrap();
        site.manifest.layers.insert("heat-walk".into(), layer.clone());
        assert!(site.problems().is_empty(), "{:?}", site.problems());

        let mut bad = layer;
        bad.draws = vec!["nowhere".into()];
        bad.motion[0].on = Some("walkways".into());
        bad.look[0].data = Some("nope".into());
        site.manifest.layers.insert("heat-walk".into(), bad);
        assert!(problems_with(&site, "draws 'nowhere', which is not in the library"), "{:?}", site.problems());
        assert!(problems_with(&site, "acts on 'walkways'"));
        assert!(problems_with(&site, "reads data 'nope'"));
    }

    #[test]
    fn buttons_and_ribbons_are_checked() {
        let mut site = sample();
        site.manifest.labels.push(model::Label { name: " ".into(), side: None });
        assert!(problems_with(&site, "a label is a name"));
        site.manifest.labels.pop();
        assert!(site.problems().is_empty(), "{:?}", site.problems());
        let table: Table = serde_json::from_value(serde_json::json!({
            "width_cm": 100, "height_cm": 60, "front": "left", "ribbons": { "bottom": { "cm": 9 }, "top": "auto", "left": "off" }
        }))
        .unwrap();
        assert_eq!(table.front, Some(TableSide::Left));
        assert!(serde_json::from_value::<Table>(serde_json::json!({ "width_cm": 1, "height_cm": 1, "front": "near" })).is_err());
        assert_eq!(table.ribbons.bottom, Some(Ribbon::Size(RibbonSize { cm: 9.0 })));
        assert_eq!(table.ribbons.top, Some(Ribbon::Mode(RibbonMode::Auto)));
        assert!(
            serde_json::from_value::<Table>(serde_json::json!({ "width_cm": 1, "height_cm": 1, "ribbons": { "top": "wide" } })).is_err()
        );
        site.manifest.table =
            Some(Table { ribbons: Ribbons { bottom: Some(Ribbon::Size(RibbonSize { cm: -1.0 })), ..table.ribbons }, ..table });
        assert!(problems_with(&site, "table.ribbons.bottom"));
    }

    #[test]
    fn datasets_are_named_and_checked() {
        let mut site = sample();
        let data = site.info().data;
        assert_eq!(data["buildings"], "data/buildings.geojson");
        assert_eq!(data["trees"], "data/trees.geojson");
        assert_eq!(data["streets"], "data/streets.geojson");
        site.manifest.data.insert("streets".into(), model::Data::file("../elsewhere.geojson"));
        assert!(site.problems().iter().any(|p| p.starts_with("data.streets")));
    }

    fn site(data: &str) -> Site {
        let text = format!(
            r#"{{ "format": 4, "id": "t", "name": "T", "origin": {{ "lon": 12, "lat": 57 }},
                 "extent": {{ "width_m": 100, "height_m": 100 }}, "scene": {{ "cell_m": 1 }}, "data": {data} }}"#
        );
        // The crate's own folder stands in for a site folder: Cargo.toml exists in it.
        Site { dir: PathBuf::from(env!("CARGO_MANIFEST_DIR")), manifest: serde_json::from_str(&text).unwrap(), calibration: None }
    }

    #[test]
    fn datasets_are_named_files_inside_the_site() {
        let good = site(r#"{ "walkways": { "source": "file", "path": "Cargo.toml" } }"#);
        assert_eq!(good.problems(), Vec::<String>::new());
        assert_eq!(good.info().data["walkways"], "Cargo.toml");

        let file = |path: &str| format!(r#"{{ "source": "file", "path": "{path}" }}"#);
        let problems = site(&format!(
            r#"{{ "walkways": {}, "trips": {}, "Bad Name": {} }}"#,
            file("missing.geojson"),
            file("../outside.json"),
            file("Cargo.toml")
        ))
        .problems();
        assert_eq!(problems.len(), 3, "{problems:?}");
        assert!(problems.iter().any(|p| p.contains("data.walkways") && p.contains("does not exist")));
        assert!(problems.iter().any(|p| p.contains("data.trips") && p.contains("inside the site folder")));
        assert!(problems.iter().any(|p| p.contains("data.Bad Name")));
    }

    #[test]
    fn calibration_file_may_hold_only_a_projector() {
        // The host writes the model surface's projector calibration into the same file.
        let only_projector: Calibration = serde_json::from_str(r#"{ "projector": { "version": 1 } }"#).unwrap();
        assert_eq!(only_projector.table, None);
        let both: Calibration =
            serde_json::from_str(r#"{ "table": { "center": { "lon": 12, "lat": 57 }, "zoom": 16, "bearing": 0 }, "projector": null }"#)
                .unwrap();
        assert_eq!(both.table.map(|t| t.zoom), Some(16.0));
    }
}
