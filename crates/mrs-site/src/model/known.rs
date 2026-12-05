//! Known data (docs/authoring-model.md, "Known data and analyses"): data that describes the place
//! itself, whose meaning the table knows. Each kind has one slot. Analyses and layers that read it
//! declare it in `needs`, and `Site::unmet` says what is missing and how to fix it.

use std::collections::BTreeMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use super::{Data, Height};
use crate::Site;

/// A kind of known data.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum KnownKind {
    /// Building footprints, with heights: they cast shadows, block wind and views.
    Buildings,
    /// Ground elevation.
    Terrain,
    /// Tree points with heights and crowns.
    Trees,
    /// The street network (lines).
    Streets,
    /// Paths people walk (lines).
    Walkways,
    /// Rivers, lakes and the sea.
    Water,
    /// The table itself: its outline and extent. Every table has it.
    Table,
}

impl KnownKind {
    pub const ALL: [KnownKind; 7] = [
        KnownKind::Buildings,
        KnownKind::Terrain,
        KnownKind::Trees,
        KnownKind::Streets,
        KnownKind::Walkways,
        KnownKind::Water,
        KnownKind::Table,
    ];

    /// Its word in site.json, layer.json and host requests.
    pub fn id(self) -> &'static str {
        match self {
            KnownKind::Buildings => "buildings",
            KnownKind::Terrain => "terrain",
            KnownKind::Trees => "trees",
            KnownKind::Streets => "streets",
            KnownKind::Walkways => "walkways",
            KnownKind::Water => "water",
            KnownKind::Table => "table",
        }
    }

    pub fn parse(text: &str) -> Option<KnownKind> {
        KnownKind::ALL.into_iter().find(|k| k.id() == text)
    }

    /// What people call it, for "Needs …".
    pub fn words(self) -> &'static str {
        match self {
            KnownKind::Buildings => "building footprints",
            KnownKind::Terrain => "terrain",
            KnownKind::Trees => "trees",
            KnownKind::Streets => "streets",
            KnownKind::Walkways => "walkways",
            KnownKind::Water => "water",
            KnownKind::Table => "the table's outline",
        }
    }

    /// The height of one without a height of its own, when its `height` gives none.
    pub fn usual_height_m(self) -> f64 {
        match self {
            KnownKind::Trees => 8.0,
            _ => 12.0,
        }
    }

    /// The columns of this kind that a need may name, with what people call them.
    pub fn columns(self) -> &'static [(&'static str, &'static str)] {
        match self {
            KnownKind::Buildings => &[("height", "building heights")],
            KnownKind::Trees => &[("height", "tree heights")],
            _ => &[],
        }
    }
}

/// What an analysis or a layer needs: each kind of known data, with the columns it must have.
/// In JSON: `{ "buildings": ["height"], "walkways": [] }`.
pub type Needs = BTreeMap<KnownKind, Vec<String>>;

/// One need a table does not meet yet.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Unmet {
    pub known: KnownKind,
    /// The column that is missing, when the data itself is there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub column: Option<String>,
    /// "Needs building footprints", "Needs building heights".
    pub words: String,
    /// Ways to meet it, in the editor's words.
    pub fixes: Vec<&'static str>,
}

/// Checks a `needs` object from a manifest: known kinds and the columns each kind has.
pub fn parse_needs(value: &serde_json::Value) -> Result<Needs, String> {
    let mut out = Needs::new();
    let Some(map) = value.as_object() else {
        return if value.is_null() {
            Ok(out)
        } else {
            Err("needs is an object of known data kinds, such as { \"buildings\": [\"height\"] }".into())
        };
    };
    for (kind, columns) in map {
        let known = KnownKind::parse(kind)
            .ok_or_else(|| format!("needs names '{kind}', which is not known data ({})", KnownKind::ALL.map(KnownKind::id).join(", ")))?;
        let mut list = Vec::new();
        for c in columns.as_array().ok_or_else(|| format!("needs.{kind} is a list of columns"))? {
            let c = c.as_str().ok_or_else(|| format!("needs.{kind} is a list of columns"))?;
            if !known.columns().iter().any(|(id, _)| *id == c) {
                return Err(format!("needs.{kind} names the column '{c}', which {} do not have", known.words()));
            }
            list.push(c.to_string());
        }
        out.insert(known, list);
    }
    Ok(out)
}

fn fixes(known: KnownKind, column: Option<&str>) -> Vec<&'static str> {
    match (known, column) {
        (KnownKind::Buildings, Some("height")) => {
            vec!["Pick the column with heights", "Work them out from storeys", "Use OpenStreetMap levels", "Give every building one height"]
        }
        (KnownKind::Trees, Some("height")) => vec!["Pick the column with heights", "Give every tree one height"],
        (KnownKind::Buildings | KnownKind::Trees | KnownKind::Streets | KnownKind::Walkways | KnownKind::Water, None) => {
            vec!["Add a file", "Fetch from OpenStreetMap"]
        }
        _ => vec!["Add a file"],
    }
}

impl Site {
    /// The library's dataset in use for a kind of known data, with its id: the one the site's
    /// `known` picks, else the only one of the kind, else the one without a variant, else the
    /// one with the kind's id.
    pub fn known_entry(&self, known: KnownKind) -> Option<(&str, &Data)> {
        let data = &self.manifest.data;
        if let Some(id) = self.manifest.known.get(&known) {
            return data.get_key_value(id).map(|(id, d)| (id.as_str(), d));
        }
        let mut of_kind = data.iter().filter(|(_, d)| d.known == Some(known));
        let first = of_kind.clone().next();
        let plain = of_kind.find(|(_, d)| d.variant.is_none());
        plain.or(first).map(|(id, d)| (id.as_str(), d))
    }

    /// Every dataset of a kind of known data, the one in use first: Buildings today, Buildings 2035.
    pub fn known_versions(&self, known: KnownKind) -> Vec<(&str, &Data)> {
        let used = self.known_entry(known).map(|(id, _)| id);
        let mut out: Vec<(&str, &Data)> =
            self.manifest.data.iter().filter(|(_, d)| d.known == Some(known)).map(|(id, d)| (id.as_str(), d)).collect();
        out.sort_by_key(|(id, _)| Some(*id) != used);
        out
    }

    /// The file that fills a kind of known data, relative to the site folder; `None` when the
    /// table has none. The table itself always has its outline and has no file.
    pub fn known_path(&self, known: KnownKind) -> Option<&str> {
        // Data that stayed on the computer it came from is not here: the table goes without it.
        self.known_entry(known).and_then(|(_, d)| d.path.as_deref().filter(|p| !d.local || self.dir.join(p).exists()))
    }

    /// The dataset in use for a kind of known data.
    pub fn known_data(&self, known: KnownKind) -> Option<&Data> {
        self.known_entry(known).map(|(_, d)| d)
    }

    /// Where the known buildings' or trees' heights come from.
    pub fn known_height(&self, known: KnownKind) -> Height {
        self.known_data(known).and_then(|d| d.height.clone()).unwrap_or_default()
    }

    /// Whether the table has this kind of known data.
    pub fn has_known(&self, known: KnownKind) -> bool {
        known == KnownKind::Table || self.known_path(known).is_some_and(|p| self.dir.join(p).exists())
    }

    /// Whether the known data of a kind has a column. A 3D model of the site gives buildings
    /// their heights, and so does one height for every building.
    fn has_column(&self, known: KnownKind, column: &str) -> bool {
        if !matches!((known, column), (KnownKind::Buildings | KnownKind::Trees, "height")) {
            return false;
        }
        if known == KnownKind::Buildings && self.manifest.scene.mesh.is_some() {
            return true;
        }
        let height = self.known_height(known);
        if height.metres.is_some() {
            return true;
        }
        let (Some(path), Some(property)) = (self.known_path(known), height.read_column()) else { return false };
        let Ok(text) = std::fs::read_to_string(self.dir.join(path)) else { return false };
        let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) else { return false };
        json["features"].as_array().is_some_and(|features| {
            features
                .iter()
                .any(|f| f["properties"][property].as_f64().or_else(|| f["properties"][property].as_str()?.parse().ok()).is_some())
        })
    }

    /// The needs this table does not meet, in the order of `KnownKind`.
    pub fn unmet(&self, needs: &Needs) -> Vec<Unmet> {
        let mut out = Vec::new();
        for (&known, columns) in needs {
            if !self.has_known(known) {
                out.push(Unmet { known, column: None, words: format!("Needs {}", known.words()), fixes: fixes(known, None) });
                continue;
            }
            for column in columns {
                if !self.has_column(known, column) {
                    let words = known.columns().iter().find(|(id, _)| id == column).map_or(column.as_str(), |(_, w)| *w);
                    out.push(Unmet {
                        known,
                        column: Some(column.clone()),
                        words: format!("Needs {words}"),
                        fixes: fixes(known, Some(column)),
                    });
                }
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn needs_parse_known_kinds_and_their_columns() {
        let needs = parse_needs(&json!({ "buildings": ["height"], "walkways": [] })).unwrap();
        assert_eq!(needs[&KnownKind::Buildings], vec!["height".to_string()]);
        assert!(needs[&KnownKind::Walkways].is_empty());
        assert!(parse_needs(&json!({ "roads": [] })).unwrap_err().contains("not known data"));
        assert!(parse_needs(&json!({ "walkways": ["height"] })).unwrap_err().contains("column 'height'"));
        assert!(parse_needs(&json!(null)).unwrap().is_empty());
    }
}
