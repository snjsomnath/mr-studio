//! Data: material in the table's library (docs/authoring-model.md, "Data"). Never drawn by
//! itself; a layer draws it by id.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::KnownKind;
use crate::{Feed, Wms};

/// One dataset of the library, `data.<id>` in site.json.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Data {
    /// Its name for people. Default: its id.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub source: DataSource,
    /// For `file`: the path in the site folder (GeoJSON, GeoTIFF, CSV, SVG, a picture, a video, a sound).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// For `feed`: the web feed the host fetches on a timer (#820).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub feed: Option<Feed>,
    /// For `service`: a WMS map.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wms: Option<Wms>,
    /// For `service`: an XYZ tile URL template with `{z}`, `{x}` and `{y}`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tiles: Option<String>,
    /// Which kind of known data it is, when the table knows what its content means.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub known: Option<KnownKind>,
    /// For known data with more than one version: which one this is, such as `2035`. The
    /// site's `known` picks the version in use.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant: Option<String>,
    /// For known buildings and trees: where each one's height comes from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<Height>,
    /// `EPSG:<code>` of a GeoTIFF that does not name its coordinate system itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crs: Option<String>,
    /// For raw little-endian f32 terrain (`.f32`): its columns and rows, covering the extent,
    /// row 0 at the top. A GeoTIFF carries its own size and place.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cells: Option<Cells>,
    /// It stays on this computer: never in a shared table, a copy or a recording's export.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub local: bool,
    /// For `visitors`: how long what visitors make is kept. Default `always`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keep: Option<Keep>,
    /// For `analysis`: the calculation that makes it and its settings.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub analysis: Option<Analysis>,
    /// Who made it, shown by every layer that draws it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub licence: Option<String>,
    /// What the data is expected to hold (#985): the columns a handover promises, their kind,
    /// unit, range and allowed values, ids that must match another dataset, and for a GeoTIFF or a
    /// folder of frames the range of its values. `mrstudio validate` and `check_table` warn about
    /// every miss; the table still opens.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expects: Option<Expects>,
}

/// A dataset's data contract (#985): what a handover says it holds.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Expects {
    /// For GeoJSON and CSV: the columns, by name.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub columns: std::collections::BTreeMap<String, ColumnExpects>,
    /// For a GeoTIFF or a folder of frames: the unit of its values, as people write it (`dBm`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    /// For a GeoTIFF or a folder of frames: the lowest and highest plausible value.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
}

/// One column of a data contract. Every column is required unless `optional`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ColumnExpects {
    /// What its values are. Numbers written as text are warned about under `number`.
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub kind: Option<ColumnKind>,
    /// Its unit, as people write it (`dBm`, `m`); said in the warnings.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
    /// The lowest and highest plausible value.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    /// The only values it may hold.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub values: Vec<String>,
    /// Every value is an id in another dataset's column, as `<dataset>.<column>`: `antennas.id`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub matches: Option<String>,
    /// It may be missing from the file.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub optional: bool,
}

/// What a column's values are.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum ColumnKind {
    Number,
    Text,
    /// A date or time: ISO 8601 (`2026-12-04`, `2026-12-04T10:30`), or a time of day (`10:30`).
    Time,
}

/// Where a dataset comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum DataSource {
    File,
    Feed,
    Service,
    Visitors,
    Analysis,
}

/// Where each building's or tree's height comes from. With none of the three, a column named
/// `height`, else the kind's usual height (12 m a building, 8 m a tree).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Height {
    /// The column with each one's height in metres.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub column: Option<String>,
    /// Or the column with each building's storeys (OpenStreetMap's `building:levels`), at
    /// [`STOREY_M`] each.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub storeys: Option<String>,
    /// The height, in metres, of one that has none in its column, or of every one when there is no column.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metres: Option<f64>,
}

/// The size of a raw grid of values.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Cells {
    pub columns: u32,
    pub rows: u32,
}

/// How tall a storey is, for heights worked out from storeys.
pub const STOREY_M: f64 = 3.0;

impl Height {
    /// The column read for heights, if any: `column`, else `storeys`, else `height` unless one
    /// height was given for all.
    pub fn read_column(&self) -> Option<&str> {
        self.column.as_deref().or(self.storeys.as_deref()).or(if self.metres.is_some() { None } else { Some("height") })
    }

    /// One feature's height in metres from its own column, if it has one there.
    pub fn read(&self, properties: &Value) -> Option<f64> {
        let number = |v: &Value| v.as_f64().or_else(|| v.as_str()?.trim().parse().ok()).filter(|h: &f64| h.is_finite() && *h > 0.0);
        match (&self.column, &self.storeys) {
            (Some(c), _) => number(&properties[c]),
            (None, Some(s)) => number(&properties[s]).map(|n| n * STOREY_M),
            (None, None) if self.metres.is_none() => number(&properties["height"]),
            _ => None,
        }
    }

    /// One feature's height in metres: its own, else the one given for all, else `usual`.
    pub fn of(&self, properties: &Value, usual: f64) -> f64 {
        self.read(properties).or(self.metres).unwrap_or(usual)
    }
}

/// How long visitor data is kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Keep {
    /// Until the table goes back to rest (the idle reset), so the next visitors start clean.
    Visit,
    /// Until someone clears it.
    Always,
}

/// A calculation the engine runs on known data (sunlight, wind, stormwater).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Analysis {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub settings: Map<String, Value>,
}

impl Data {
    /// A file in the site folder.
    pub fn file(path: impl Into<String>) -> Self {
        Self { source: DataSource::File, path: Some(path.into()), ..Self::empty(DataSource::File) }
    }

    pub fn empty(source: DataSource) -> Self {
        Self {
            name: None,
            source,
            path: None,
            feed: None,
            wms: None,
            tiles: None,
            known: None,
            variant: None,
            height: None,
            crs: None,
            cells: None,
            local: false,
            keep: None,
            analysis: None,
            credit: None,
            licence: None,
            expects: None,
        }
    }

    /// What is wrong with it, in the author's terms.
    pub fn problem(&self) -> Option<&'static str> {
        let has = |b: bool| b as u8;
        match self.source {
            DataSource::File if self.path.is_none() => Some("a file dataset needs a path"),
            DataSource::Feed if self.feed.is_none() => Some("a feed dataset needs a feed"),
            DataSource::Service if has(self.wms.is_some()) + has(self.tiles.is_some()) != 1 => {
                Some("a service dataset needs one of wms and tiles")
            }
            DataSource::Analysis if self.analysis.is_none() => Some("an analysis dataset needs an analysis"),
            _ if self.keep.is_some() && self.source != DataSource::Visitors => Some("keep is for data visitors make"),
            _ if self.variant.is_some() && self.known.is_none() => Some("a variant is a version of known data; say which kind with known"),
            _ if self.height.is_some() && !matches!(self.known, Some(KnownKind::Buildings | KnownKind::Trees)) => {
                Some("height is for known buildings and trees")
            }
            _ if self.analysis.as_ref().is_some_and(|a| super::analysis::get(&a.kind).is_none()) => {
                Some("its analysis is not one this app runs (sunlight, wind, stormwater, coolpaths, isovist)")
            }
            _ => None,
        }
    }
}
