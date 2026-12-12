//! Bringing a file into a site: buildings, trees, walkways, trips or any named dataset.
//!
//! `inspect` reads a file, works out what it is and where it lands, and reports in the
//! author's terms without writing anything. `apply` writes what `inspect` prepared into
//! the site's `data/` folder and points `site.json` at it. The host re-bakes afterwards.
//!
//! Every problem is an [`Issue`]: a stable code, a severity and one plain sentence. Only
//! a blocker stops an import; warnings and notes travel with the report.

use std::collections::BTreeMap;
use std::path::Path;

use serde::Serialize;
use serde_json::{json, Map, Value};

use crate::geotiff::GeoRaster;
use crate::model::KnownKind;
use crate::osm;
use crate::{Crs, Projection, Site, SiteError};

mod apply;
mod coords;
mod media;
mod raster;
mod read;
mod tables;

/// A file's bytes as text, as Add data reads them (UTF-8, else Windows-1252). For the data checks (#985).
pub(crate) fn decode_text(bytes: &[u8]) -> Result<(String, bool), &'static str> {
    read::decode(bytes)
}

/// A CSV's rows of fields, as Add data reads them. For the data checks (#985).
pub(crate) fn csv_rows(text: &str, separator: char) -> Vec<Vec<String>> {
    read::parse_csv(text, separator)
}
#[cfg(test)]
mod tests;

pub use apply::*;
use coords::*;
use media::*;
pub(crate) use raster::*;
pub(crate) use read::*;
use tables::*;

/// The most features a report's preview carries. The import itself keeps them all.
pub const PREVIEW_LIMIT: usize = 5000;
/// Features further than this share of the extent outside it are dropped by `crop`.
const CROP_MARGIN: f64 = 0.1;
/// Used when a building has a number of storeys but no height.
const METRES_PER_STOREY: f64 = crate::model::STOREY_M;

/// Where an imported file goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    /// Footprint polygons, raised into the scene: known `buildings`.
    Buildings,
    /// Tree points: known `trees`.
    Trees,
    /// Water areas (a river, a lake, the sea): known `water` (#343).
    Water,
    /// Footprints around the table that only shape the wind: `scene.context` (#488).
    Context,
    /// The street network: the `streets` dataset (traffic, street glow, street life).
    Streets,
    /// Paths people walk: the `walkways` dataset (cool paths).
    Walkways,
    /// The mobility layer's `trips.json`: the `trips` dataset.
    Trips,
    /// Ground elevation as a GeoTIFF: known `terrain`.
    Terrain,
    /// Any other GeoJSON dataset, by name.
    Data(String),
}

impl Target {
    /// `buildings`, `trees`, `streets`, `walkways`, `trips`, or `data:<name>`.
    pub fn parse(text: &str) -> Result<Self, String> {
        Ok(match text {
            "buildings" => Self::Buildings,
            "trees" => Self::Trees,
            "water" => Self::Water,
            "context" => Self::Context,
            "streets" => Self::Streets,
            "walkways" => Self::Walkways,
            "trips" => Self::Trips,
            "terrain" => Self::Terrain,
            other => {
                let name = other.strip_prefix("data:").ok_or_else(|| {
                    format!(
                        "'{other}' is not something a table can take; use buildings, trees, water, context, streets, walkways, trips, terrain or data:<name>"
                    )
                })?;
                if name.is_empty() || !name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-') {
                    return Err("a dataset name is lowercase letters, digits, dashes and underscores".into());
                }
                match name {
                    "buildings" => Self::Buildings,
                    "trees" => Self::Trees,
                    "water" => Self::Water,
                    "context" => Self::Context,
                    "streets" => Self::Streets,
                    "walkways" => Self::Walkways,
                    "trips" => Self::Trips,
                    "terrain" => Self::Terrain,
                    _ => Self::Data(name.to_string()),
                }
            }
        })
    }

    /// The dataset name layers know it by.
    pub fn name(&self) -> &str {
        match self {
            Self::Buildings => "buildings",
            Self::Trees => "trees",
            Self::Water => "water",
            Self::Context => "context",
            Self::Streets => "streets",
            Self::Walkways => "walkways",
            Self::Trips => "trips",
            Self::Terrain => "terrain",
            Self::Data(name) => name,
        }
    }

    /// The kind of known data it fills, if it is known data.
    pub fn known(&self) -> Option<crate::model::KnownKind> {
        use crate::model::KnownKind as Known;
        match self {
            Self::Buildings => Some(Known::Buildings),
            Self::Trees => Some(Known::Trees),
            Self::Water => Some(Known::Water),
            Self::Streets => Some(Known::Streets),
            Self::Walkways => Some(Known::Walkways),
            Self::Terrain => Some(Known::Terrain),
            Self::Context | Self::Trips | Self::Data(_) => None,
        }
    }

    /// The file it is saved as, relative to the site folder.
    pub fn path(&self) -> String {
        match self {
            Self::Trips => "data/trips.json".into(),
            Self::Terrain => "data/terrain.tif".into(),
            other => format!("data/{}.geojson", other.name()),
        }
    }

    /// Words for one item, singular and plural.
    fn noun(&self) -> (&'static str, &'static str) {
        match self {
            Self::Buildings => ("building", "buildings"),
            Self::Trees => ("tree", "trees"),
            Self::Water => ("water area", "water areas"),
            Self::Context => ("building around the table", "buildings around the table"),
            Self::Streets => ("street", "streets"),
            Self::Walkways => ("path", "paths"),
            Self::Trips => ("trip", "trips"),
            Self::Terrain => ("terrain", "terrain"),
            Self::Data(_) => ("feature", "features"),
        }
    }

    /// The geometry kind it needs, if any.
    fn shape(&self) -> Option<Shape> {
        match self {
            Self::Buildings | Self::Water | Self::Context => Some(Shape::Area),
            Self::Trees => Some(Shape::Point),
            Self::Streets | Self::Walkways => Some(Shape::Line),
            Self::Trips | Self::Terrain | Self::Data(_) => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Shape {
    Point,
    Line,
    Area,
}

impl Shape {
    fn of(geometry_type: &str) -> Option<Self> {
        match geometry_type {
            "Point" | "MultiPoint" => Some(Self::Point),
            "LineString" | "MultiLineString" => Some(Self::Line),
            "Polygon" | "MultiPolygon" => Some(Self::Area),
            _ => None,
        }
    }

    fn words(self) -> &'static str {
        match self {
            Self::Point => "points",
            Self::Line => "lines",
            Self::Area => "areas",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Blocker,
    Warning,
    Note,
}

#[derive(Debug, Clone, Serialize)]
pub struct Issue {
    /// Stable, for tests and assistants: `coords.swapped`.
    pub code: &'static str,
    pub severity: Severity,
    /// One plain sentence for a person.
    pub message: String,
    /// The option that applies the recommended fix, when there is one: `swap`, `crop`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<&'static str>,
}

impl Issue {
    fn new(code: &'static str, severity: Severity, message: impl Into<String>) -> Self {
        Self { code, severity, message: message.into(), fix: None }
    }

    fn fix(mut self, option: &'static str) -> Self {
        self.fix = Some(option);
        self
    }
}

/// Which coordinate system the file was read in.
#[derive(Debug, Clone, Serialize)]
pub struct CrsReport {
    /// `EPSG:4326`, `EPSG:3006`, ...
    pub code: String,
    /// True when the file did not say, and the system was chosen because it puts the data on the table.
    pub guessed: bool,
}

/// What `inspect` found, and after `apply`, what was written.
#[derive(Debug, Clone, Serialize)]
pub struct Report {
    /// False when a blocker stops the import.
    pub ok: bool,
    pub target: String,
    /// One sentence: "788 buildings, 702 with a height".
    pub summary: String,
    /// Items read from the file.
    pub count: usize,
    /// Items on the table.
    pub inside: usize,
    /// Items off the table.
    pub outside: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crs: Option<CrsReport>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height_property: Option<String>,
    pub issues: Vec<Issue>,
    /// What will be written, in WGS84, at most `PREVIEW_LIMIT` features. Not for trips.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<Value>,
    /// Where it was saved, after `apply`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// The layers of a zipped shapefile or GeoPackage (#600), for the author to choose from.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub layers: Vec<LayerChoice>,
    /// The analyses that read this known data, by name: they run again on it once it is saved.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub reruns: Vec<&'static str>,
}

/// One layer of a file that holds several (#600).
#[derive(Debug, Clone, Serialize)]
pub struct LayerChoice {
    /// The name to pass back as the `layer` option.
    pub name: String,
    /// Places, lines and areas in it.
    pub count: usize,
    /// How many of them are on the table.
    pub on_table: usize,
    /// `points`, `lines`, `areas`, or `mixed`; `none` when it is empty.
    pub shape: &'static str,
    /// True for the layer this report is about.
    pub chosen: bool,
}

impl Report {
    /// Adds a note, such as the credit for data fetched on the author's behalf.
    pub fn note(&mut self, code: &'static str, message: impl Into<String>) {
        self.issues.push(Issue::new(code, Severity::Note, message));
    }

    /// A report that stops before reading anything: one blocker, nothing counted.
    pub fn refused(target: &Target, code: &'static str, message: impl Into<String>, summary: impl Into<String>) -> Self {
        Self {
            ok: false,
            target: target.name().to_string(),
            summary: summary.into(),
            count: 0,
            inside: 0,
            outside: 0,
            crs: None,
            height_property: None,
            issues: vec![Issue::new(code, Severity::Blocker, message)],
            preview: None,
            path: None,
            layers: Vec::new(),
            reruns: Vec::new(),
        }
    }
}

/// Choices the author made after a first look.
#[derive(Debug, Clone, Default)]
pub struct Options {
    /// Which layer of a zipped shapefile or GeoPackage to read (#600); the first on the table when not given.
    pub layer: Option<String>,
    /// Leave out what lies well outside the table.
    pub crop: bool,
    /// Read the first coordinate as latitude.
    pub swap: bool,
    /// The EPSG code of a terrain GeoTIFF that does not name its coordinate system.
    pub crs: Option<u32>,
    /// A terrain with the buildings raised in it: set the ground under the footprints back (#344).
    pub flatten: bool,
    /// For known data: bring it in as another version of it (`2035`), beside the one in use,
    /// which stays in use.
    pub variant: Option<String>,
}

/// A file read and checked, ready for `apply`.
#[derive(Debug, Clone)]
pub struct Prepared {
    pub target: Target,
    pub report: Report,
    /// The file to write, when the report is ok.
    content: Option<Vec<u8>>,
    /// For terrain: the coordinate system the author named, written beside the path.
    terrain_crs: Option<String>,
    /// For terrain: take the buildings out of it when baking (#344).
    flatten: bool,
    /// For known data: the version it becomes (`Options::variant`).
    variant: Option<String>,
    /// Where it is saved, when not where the target usually goes: a table without positions is a CSV.
    file: Option<String>,
}

/// Reads and checks `bytes` (a file called `filename`) as `target` for `site`. Writes nothing.
pub fn inspect(site: &Site, target: &Target, filename: &str, bytes: &[u8], options: Options) -> Prepared {
    let mut layers = Vec::new();
    let variant = options.variant.clone().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let mut prepared = inspect_file(site, target, filename, bytes, options, &mut layers);
    prepared.report.layers = layers;
    if let Some(variant) = variant {
        let refused = match target.known() {
            None => Some("Only known data (buildings, trees, terrain, water, streets, walkways) comes in versions.".to_string()),
            Some(_) if variant_id(&variant).is_empty() => Some("A version's name needs a letter or a digit, such as 2035.".to_string()),
            Some(_) => None,
        };
        if let Some(message) = refused {
            prepared.report.issues.push(Issue::new("variant.refused", Severity::Blocker, message));
            prepared.report.ok = false;
        }
        // Kept beside the data in use, it replaces nothing.
        prepared.report.issues.retain(|i| i.code != "data.replaces");
        prepared.variant = Some(variant);
    }
    prepared
}

/// A version's name as part of a dataset id: `Plan 2035` is `plan-2035`.
pub(crate) fn variant_id(variant: &str) -> String {
    let mut out = String::new();
    for c in variant.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    out.trim_end_matches('-').chars().take(30).collect()
}

/// `inspect`, noting the layers of a file that holds several in `layer_choices`.
fn inspect_file(
    site: &Site,
    target: &Target,
    filename: &str,
    bytes: &[u8],
    options: Options,
    layer_choices: &mut Vec<LayerChoice>,
) -> Prepared {
    let mut issues = Vec::new();
    let (singular, plural) = target.noun();
    let refuse = |issues: Vec<Issue>, summary: String| Prepared {
        target: target.clone(),
        report: Report {
            ok: false,
            target: target.name().to_string(),
            summary,
            count: 0,
            inside: 0,
            outside: 0,
            crs: None,
            height_property: None,
            issues,
            preview: None,
            path: None,
            layers: Vec::new(),
            reruns: Vec::new(),
        },
        content: None,
        terrain_crs: None,
        flatten: false,
        variant: None,
        file: None,
    };

    if *target == Target::Terrain {
        return terrain(site, bytes, options.crs, options.flatten);
    }

    if let Some(found) = crate::video::sniff(bytes) {
        return video(target, bytes, found);
    }

    // A GeoTIFF of values for a named dataset (#601): kept as it is, sampled on the grid by the host.
    if matches!(target, Target::Data(_)) && matches!(bytes, [0x49, 0x49, 0x2a, 0x00, ..] | [0x4d, 0x4d, 0x00, 0x2a, ..]) {
        return value_raster(site, target, bytes);
    }

    // A zipped shapefile or a GeoPackage (#600): one of its layers, read as GeoJSON.
    let gis_text = if crate::gisfile::sniff(bytes).is_some() {
        let layers = match crate::gisfile::read(bytes) {
            Ok(layers) => layers,
            Err(e) => {
                let message = format!("This file can't be read: {e}. Use a zipped shapefile, a GeoPackage, GeoJSON or CSV.");
                return refuse(vec![Issue::new("read.gis", Severity::Blocker, message)], "Not a file MR Studio can read.".into());
            }
        };
        let frame = Frame::new(site);
        // How many of a layer's features are on the table, read in the layer's own system.
        let on_table = |layer: &crate::gisfile::Layer| -> usize {
            if let Some(raster) = &layer.raster {
                return usize::from(value_raster(site, target, raster).report.inside > 0);
            }
            let Ok(choice) = choose_crs(site, &layer.features, layer.crs.as_deref(), false) else { return 0 };
            layer
                .features
                .iter()
                .filter(|f| {
                    let mut geometry = f["geometry"].clone();
                    map_positions(&mut geometry["coordinates"], &|x, y| choice.crs.inverse(x, y));
                    frame.touches(&geometry, 0.0)
                })
                .count()
        };
        let suits = |layer: &crate::gisfile::Layer| match target.shape() {
            _ if layer.raster.is_some() => false,
            Some(shape) => layer.features.iter().any(|f| f["geometry"]["type"].as_str().and_then(Shape::of) == Some(shape)),
            None => true,
        };
        let on: Vec<usize> = layers.iter().map(on_table).collect();
        let index = match &options.layer {
            Some(name) => match layers.iter().position(|l| &l.name == name) {
                Some(i) => i,
                None => {
                    let names = layers.iter().map(|l| l.name.as_str()).collect::<Vec<_>>().join(", ");
                    let message = format!("The file has no layer called {name}. Its layers are {names}.");
                    return refuse(vec![Issue::new("read.layer", Severity::Blocker, message)], "No such layer in the file.".into());
                }
            },
            // The layer of the right shape with the most on the table; the first on a tie.
            None => {
                let counts: Vec<usize> = layers.iter().zip(&on).map(|(l, &n)| if suits(l) { n } else { 0 }).collect();
                let best = counts.iter().copied().max().unwrap_or(0);
                if best > 0 {
                    counts.iter().position(|&c| c == best).unwrap_or(0)
                } else {
                    layers
                        .iter()
                        .position(|l| !l.features.is_empty() && suits(l))
                        .or_else(|| layers.iter().position(|l| !l.features.is_empty()))
                        .unwrap_or(0)
                }
            }
        };
        if layers.len() > 1 {
            *layer_choices = layers
                .iter()
                .enumerate()
                .map(|(i, l)| {
                    let mut kinds: Vec<&'static str> =
                        l.features.iter().filter_map(|f| f["geometry"]["type"].as_str().and_then(Shape::of)).map(Shape::words).collect();
                    kinds.sort_unstable();
                    kinds.dedup();
                    let shape = match kinds.as_slice() {
                        _ if l.raster.is_some() => "raster",
                        [] => "none",
                        [one] => one,
                        _ => "mixed",
                    };
                    LayerChoice { name: l.name.clone(), count: l.features.len(), on_table: on[i], shape, chosen: i == index }
                })
                .collect();
            let others = layers.len() - 1;
            let message =
                format!("The file has {} layers. Reading \"{}\"; choose another below ({others} more).", layers.len(), layers[index].name);
            issues.push(Issue::new("read.layers", Severity::Note, message));
        }
        let layer = layers.into_iter().nth(index).expect("chosen");
        if let Some(raster) = &layer.raster {
            if !matches!(target, Target::Data(_)) {
                let message =
                    format!("{} is a raster. A raster of values can only be a dataset of its own, such as data:soil-depth.", layer.name);
                return refuse(vec![Issue::new("read.raster", Severity::Blocker, message)], "A raster, not places, lines or areas.".into());
            }
            let mut prepared = value_raster(site, target, raster);
            prepared.report.issues.splice(0..0, issues);
            return prepared;
        }
        let mut collection = json!({ "type": "FeatureCollection", "features": layer.features });
        if let Some(code) = layer.crs {
            collection["crs"] = json!({ "type": "name", "properties": { "name": code } });
        }
        Some(serde_json::to_string(&collection).expect("json"))
    } else {
        None
    };

    let text = match gis_text.map(|t| Ok((t, false))).unwrap_or_else(|| decode(bytes)) {
        Ok((text, recoded)) => {
            if recoded {
                issues.push(Issue::new(
                    "read.encoding",
                    Severity::Note,
                    "Letters like å and ö were not in UTF-8, so the file was read as Windows-1252.",
                ));
            }
            text
        }
        Err(kind) => {
            let message = format!("This file can't be read as data. It looks like {kind}. Use GeoJSON or CSV.");
            return refuse(vec![Issue::new("read.unknown", Severity::Blocker, message)], "Not a file MR Studio can read.".into());
        }
    };

    if *target == Target::Trips {
        return trips(site, target, &text, issues);
    }

    if is_drawing(filename, &text) {
        return drawing(site, target, &text, issues);
    }

    // Features in the file's own coordinates.
    let (mut features, declared) = match read_features(&text, filename, &mut issues) {
        Ok(read) => read,
        // A named dataset may be a plain table (activity, flows, links for place motions, #160).
        Err(issue) if issue.code == "pos.none" && matches!(target, Target::Data(_)) => return table(site, target, &text, issues),
        Err(issue) => return refuse(vec![issue], "Not a file MR Studio can read.".into()),
    };
    if features.is_empty() {
        issues.push(Issue::new("read.empty", Severity::Blocker, "The file holds no places, lines or areas."));
        return refuse(issues, format!("No {plural} in the file."));
    }

    // The geometry the target needs.
    if let Some(shape) = target.shape() {
        let before = features.len();
        let mut others: BTreeMap<&'static str, usize> = BTreeMap::new();
        features.retain(|f| {
            let kind = f["geometry"]["type"].as_str().and_then(Shape::of);
            if kind == Some(shape) {
                return true;
            }
            *others.entry(kind.map_or("other shapes", Shape::words)).or_default() += 1;
            false
        });
        if features.is_empty() {
            let found = others.iter().map(|(k, n)| format!("{n} {k}")).collect::<Vec<_>>().join(" and ");
            let message = format!("{} need {}, and this file has {found}.", capital(plural), shape.words());
            issues.push(Issue::new("geom.wrong", Severity::Blocker, message));
            return refuse(issues, format!("No {plural} in the file."));
        }
        if features.len() < before {
            let left = others.iter().map(|(k, n)| format!("{n} {k}")).collect::<Vec<_>>().join(" and ");
            issues.push(Issue::new("geom.mixed", Severity::Warning, format!("The file also has {left}, which were left out.")));
        }
    }

    // Coordinates: the file's own system, else the one that puts it on the table.
    let crs = match choose_crs(site, &features, declared.as_deref(), options.swap) {
        Ok(choice) => choice,
        Err(issue) => {
            issues.push(issue);
            return refuse(issues, format!("{} {plural} that don't land on this table.", features.len()));
        }
    };
    if crs.guessed && crs.crs != Crs::Geographic {
        issues.push(Issue::new(
            "coords.projected",
            Severity::Note,
            format!("Coordinates are metres on a national grid. Read as {}, they land on your table.", crs.code),
        ));
    }
    if options.swap {
        issues.push(Issue::new("coords.swapped", Severity::Note, "Latitude and longitude were swapped, as asked."));
    }
    for feature in &mut features {
        let geometry = &mut feature["geometry"];
        map_positions(&mut geometry["coordinates"], &|x, y| {
            let (x, y) = if options.swap { (y, x) } else { (x, y) };
            let (lon, lat) = crs.crs.inverse(x, y);
            (round7(lon), round7(lat))
        });
    }

    // Where it lands. The preview is taken before any crop, so the editor can draw
    // what lies off the table against the table's outline.
    let preview = preview_of(&features);
    let frame = Frame::new(site);
    // Buildings around the table may all lie off it (#488), but not further than the table is wide.
    let reach = if *target == Target::Context { 1.0 } else { 0.0 };
    let inside = features.iter().filter(|f| frame.touches(&f["geometry"], reach)).count();
    let count = features.len();
    let outside = count - inside;
    if inside == 0 {
        let away = frame.distance_words(&features);
        let message = format!("None of the {count} {plural} are on your table. They are {away}.");
        issues.push(Issue::new("extent.outside_all", Severity::Blocker, message));
        let mut refused = refuse(issues, format!("{count} {plural}, none on the table."));
        (refused.report.count, refused.report.outside) = (count, count);
        refused.report.crs = Some(CrsReport { code: crs.code, guessed: crs.guessed });
        refused.report.preview = Some(preview);
        return refused;
    }
    if options.crop {
        let before = features.len();
        features.retain(|f| frame.touches(&f["geometry"], CROP_MARGIN));
        let dropped = before - features.len();
        if dropped > 0 {
            issues.push(Issue::new("extent.cropped", Severity::Note, format!("{dropped} {plural} well outside the table were left out.")));
        }
    } else if outside > 0 && *target != Target::Context {
        // Buildings around the table are meant to lie outside it (#488).
        let message = format!("{outside} of {count} {plural} are outside the table.");
        issues.push(Issue::new("extent.outside_some", Severity::Warning, message).fix("crop"));
    }

    // Heights, for what the scene raises.
    let mut height_property = None;
    let mut summary = format!("{} {}", count, if count == 1 { singular } else { plural });
    match target {
        Target::Buildings => {
            let (property, known, renamed, estimated) = building_heights(&mut features);
            if renamed > 0 {
                issues.push(Issue::new(
                    "height.renamed",
                    Severity::Note,
                    format!("{renamed} {plural} had their height under another name than \"{property}\"; it was copied over."),
                ));
            }
            if estimated > 0 {
                issues.push(Issue::new(
                    "height.estimated",
                    Severity::Note,
                    format!("{estimated} {plural} had storeys but no height; each storey counts as {METRES_PER_STOREY} m."),
                ));
            }
            let unknown = features.len() - known - estimated;
            if unknown > 0 {
                let default = site.known_height(KnownKind::Buildings).metres.unwrap_or(KnownKind::Buildings.usual_height_m());
                issues.push(Issue::new(
                    "height.missing",
                    Severity::Note,
                    format!("{unknown} {plural} have no height and will stand {default} m tall."),
                ));
            }
            summary = format!("{summary}, {} with a height", known + estimated);
            height_property = Some(property);
        }
        Target::Trees => {
            let names = property_names(&features, &["height", "height_m", "höjd", "hojd", "höjd_m", "hojd_m", "trädhöjd", "tradhojd", "h"]);
            let property = names.iter().find(|p| features.iter().any(|f| number(&f["properties"][p.as_str()]).is_some_and(|h| h > 0.0)));
            let known =
                property.map_or(0, |p| features.iter().filter(|f| number(&f["properties"][p.as_str()]).is_some_and(|h| h > 0.0)).count());
            if known < features.len() {
                let default = site.known_height(KnownKind::Trees).metres.unwrap_or(KnownKind::Trees.usual_height_m());
                let message = format!("{} {plural} have no height and will stand {default} m tall.", features.len() - known);
                issues.push(Issue::new("height.missing", Severity::Note, message));
            }
            summary = format!("{summary}, {known} with a height");
            height_property = Some(property.cloned().unwrap_or_else(|| "height".to_string()));
        }
        _ => {}
    }
    if outside > 0 {
        summary = format!("{summary}; {inside} on the table");
    }
    if let Some(existing) = site.data().get(target.name()) {
        issues.push(Issue::new(
            "data.replaces",
            Severity::Note,
            format!("This replaces the table's {} ({existing}). Undo brings them back.", target.name()),
        ));
    }

    let mut collection = json!({ "type": "FeatureCollection", "features": features });
    if let Some(source) = source_of(&text) {
        if source["name"] == "OpenStreetMap" {
            let message = format!("From OpenStreetMap ({}, ODbL). Show this credit wherever the table is shown.", osm::ATTRIBUTION);
            issues.push(Issue::new("source.osm", Severity::Note, message));
        }
        collection["source"] = source;
    }
    let content = json_file(&collection);
    Prepared {
        target: target.clone(),
        report: Report {
            ok: !issues.iter().any(|i| i.severity == Severity::Blocker),
            target: target.name().to_string(),
            summary,
            count,
            inside,
            outside,
            crs: Some(CrsReport { code: crs.code, guessed: crs.guessed }),
            height_property,
            issues,
            preview: Some(preview),
            path: None,
            layers: Vec::new(),
            reruns: Vec::new(),
        },
        content: Some(content),
        terrain_crs: None,
        flatten: false,
        variant: None,
        file: None,
    }
}

/// The first features, in file order, for the editor to draw.
fn preview_of(features: &[Value]) -> Value {
    json!({ "type": "FeatureCollection", "features": features.iter().take(PREVIEW_LIMIT).cloned().collect::<Vec<_>>() })
}

/// A GeoJSON file's top-level `source` member (where the data came from), kept on import.
fn source_of(text: &str) -> Option<Value> {
    if !text.contains("\"source\"") {
        return None;
    }
    let value: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    value.get("source").filter(|s| s.is_object()).cloned()
}

/// Compact JSON with a final newline.
fn json_file(value: &Value) -> Vec<u8> {
    let mut bytes = serde_json::to_vec(value).expect("json");
    bytes.push(b'\n');
    bytes
}
