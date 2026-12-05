//! KnownKind data (docs/authoring-model.md, "KnownKind data and analyses"): data that describes the place
//! itself, whose meaning the table knows. Each kind has one slot. Analyses and layers that read it
//! declare it in `needs`, and `Site::unmet` says what is missing and how to fix it.

use std::collections::BTreeMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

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
    /// The file that fills a kind of known data, relative to the site folder; `None` when the
    /// table has none. The table itself always has its outline and has no file.
    pub fn known_path(&self, known: KnownKind) -> Option<String> {
        let scene = &self.manifest.scene;
        match known {
            KnownKind::Buildings => scene.buildings.as_ref().map(|b| b.path.clone()),
            KnownKind::Terrain => scene.terrain.as_ref().map(|t| t.path.clone()),
            KnownKind::Trees => scene.trees.as_ref().map(|t| t.path.clone()),
            KnownKind::Water => scene.water.as_ref().map(|w| w.path.clone()),
            KnownKind::Streets | KnownKind::Walkways => self.known_data(known).and_then(|d| d.path.clone()),
            KnownKind::Table => None,
        }
    }

    /// The library's dataset of a kind of known data: the one marked `known`, else the one with
    /// the kind's id.
    pub fn known_data(&self, known: KnownKind) -> Option<&super::Data> {
        let data = &self.manifest.data;
        data.values().find(|d| d.known == Some(known)).or_else(|| data.get(known.id()))
    }

    /// Whether the table has this kind of known data.
    pub fn has_known(&self, known: KnownKind) -> bool {
        known == KnownKind::Table || self.known_path(known).is_some_and(|p| self.dir.join(p).exists())
    }

    /// Whether the known data of a kind has a column. A 3D model of the site gives buildings their heights.
    fn has_column(&self, known: KnownKind, column: &str) -> bool {
        let scene = &self.manifest.scene;
        let (path, property) = match (known, column) {
            (KnownKind::Buildings, "height") if scene.mesh.is_some() => return true,
            (KnownKind::Buildings, "height") => match &scene.buildings {
                Some(b) => (b.path.as_str(), b.height_property.as_str()),
                None => return false,
            },
            (KnownKind::Trees, "height") => match &scene.trees {
                Some(t) => (t.path.as_str(), t.height_property.as_str()),
                None => return false,
            },
            _ => return false,
        };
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
