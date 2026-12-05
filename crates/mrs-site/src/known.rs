//! Known data (docs/authoring-model.md, "Known data and analyses"): data that describes the place
//! itself, whose meaning the table knows. Each kind has one slot. Analyses and layers that read it
//! declare it in `needs`, and `Site::unmet` says what is missing and how to fix it.

use std::collections::BTreeMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::Site;

/// A kind of known data.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Known {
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

impl Known {
    pub const ALL: [Known; 7] =
        [Known::Buildings, Known::Terrain, Known::Trees, Known::Streets, Known::Walkways, Known::Water, Known::Table];

    /// Its word in site.json, layer.json and host requests.
    pub fn id(self) -> &'static str {
        match self {
            Known::Buildings => "buildings",
            Known::Terrain => "terrain",
            Known::Trees => "trees",
            Known::Streets => "streets",
            Known::Walkways => "walkways",
            Known::Water => "water",
            Known::Table => "table",
        }
    }

    pub fn parse(text: &str) -> Option<Known> {
        Known::ALL.into_iter().find(|k| k.id() == text)
    }

    /// What people call it, for "Needs …".
    pub fn words(self) -> &'static str {
        match self {
            Known::Buildings => "building footprints",
            Known::Terrain => "terrain",
            Known::Trees => "trees",
            Known::Streets => "streets",
            Known::Walkways => "walkways",
            Known::Water => "water",
            Known::Table => "the table's outline",
        }
    }

    /// The columns of this kind that a need may name, with what people call them.
    pub fn columns(self) -> &'static [(&'static str, &'static str)] {
        match self {
            Known::Buildings => &[("height", "building heights")],
            Known::Trees => &[("height", "tree heights")],
            _ => &[],
        }
    }
}

/// What an analysis or a layer needs: each kind of known data, with the columns it must have.
/// In JSON: `{ "buildings": ["height"], "walkways": [] }`.
pub type Needs = BTreeMap<Known, Vec<String>>;

/// One need a table does not meet yet.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Unmet {
    pub known: Known,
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
        let known = Known::parse(kind)
            .ok_or_else(|| format!("needs names '{kind}', which is not known data ({})", Known::ALL.map(Known::id).join(", ")))?;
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

fn fixes(known: Known, column: Option<&str>) -> Vec<&'static str> {
    match (known, column) {
        (Known::Buildings, Some("height")) => {
            vec!["Pick the column with heights", "Work them out from storeys", "Use OpenStreetMap levels", "Give every building one height"]
        }
        (Known::Trees, Some("height")) => vec!["Pick the column with heights", "Give every tree one height"],
        (Known::Buildings | Known::Trees | Known::Streets | Known::Walkways | Known::Water, None) => {
            vec!["Add a file", "Fetch from OpenStreetMap"]
        }
        _ => vec!["Add a file"],
    }
}

impl Site {
    /// The file that fills a kind of known data, relative to the site folder; `None` when the
    /// table has none. The table itself always has its outline and has no file.
    pub fn known_path(&self, known: Known) -> Option<String> {
        let scene = &self.manifest.scene;
        match known {
            Known::Buildings => scene.buildings.as_ref().map(|b| b.path.clone()),
            Known::Terrain => scene.terrain.as_ref().map(|t| t.path.clone()),
            Known::Trees => scene.trees.as_ref().map(|t| t.path.clone()),
            Known::Water => scene.water.as_ref().map(|w| w.path.clone()),
            Known::Streets | Known::Walkways => self.manifest.data.get(known.id()).cloned(),
            Known::Table => None,
        }
    }

    /// Whether the table has this kind of known data.
    pub fn has_known(&self, known: Known) -> bool {
        known == Known::Table || self.known_path(known).is_some_and(|p| self.dir.join(p).exists())
    }

    /// Whether the known data of a kind has a column. A 3D model of the site gives buildings their heights.
    fn has_column(&self, known: Known, column: &str) -> bool {
        let scene = &self.manifest.scene;
        let (path, property) = match (known, column) {
            (Known::Buildings, "height") if scene.mesh.is_some() => return true,
            (Known::Buildings, "height") => match &scene.buildings {
                Some(b) => (b.path.as_str(), b.height_property.as_str()),
                None => return false,
            },
            (Known::Trees, "height") => match &scene.trees {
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

    /// The needs this table does not meet, in the order of `Known`.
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
        assert_eq!(needs[&Known::Buildings], vec!["height".to_string()]);
        assert!(needs[&Known::Walkways].is_empty());
        assert!(parse_needs(&json!({ "roads": [] })).unwrap_err().contains("not known data"));
        assert!(parse_needs(&json!({ "walkways": ["height"] })).unwrap_err().contains("column 'height'"));
        assert!(parse_needs(&json!(null)).unwrap().is_empty());
    }
}
