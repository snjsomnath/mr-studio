//! Data: material in the table's library (docs/authoring-model.md, "Data"). Never drawn by
//! itself; a layer draws it by id.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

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
    /// For `analysis`: the calculation that makes it and its settings.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub analysis: Option<Analysis>,
    /// Who made it, shown by every layer that draws it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credit: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub licence: Option<String>,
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

/// The kinds of known data: the place itself, with one slot each in the library.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum KnownKind {
    Buildings,
    Terrain,
    Trees,
    Streets,
    Walkways,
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
            analysis: None,
            credit: None,
            licence: None,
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
            _ => None,
        }
    }
}
