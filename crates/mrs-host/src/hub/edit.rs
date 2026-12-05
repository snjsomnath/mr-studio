//! The editing requests (docs/contracts/session.md, Editing): each changes the table's things as
//! site.json format 4 has them (`mrs_site::model::edit`), is checked with the rest of the site,
//! saved as one step of the history, and then played as it is.

use mrs_site::model::edit::{self, At};
use mrs_site::model::{Card, GroupKind, Layer, Place};

use super::*;

/// The requests that edit the table's things.
pub(super) const EDITING: [&str; 16] = [
    "layer.create",
    "layer.update",
    "data.update",
    "layer.remove",
    "layer.duplicate",
    "group.make",
    "group.update",
    "group.convert",
    "group.ungroup",
    "group.move",
    "group.separate",
    "group.remove",
    "group.duplicate",
    "place.set",
    "place.remove",
    "label.update",
];

fn parse<T: serde::de::DeserializeOwned>(p: &Value, key: &str) -> Result<T, String> {
    serde_json::from_value(p[key].clone()).map_err(|e| format!("{key}: {e}"))
}

fn optional<T: serde::de::DeserializeOwned>(p: &Value, key: &str) -> Result<Option<T>, String> {
    match &p[key] {
        Value::Null => Ok(None),
        v => serde_json::from_value(v.clone()).map(Some).map_err(|e| format!("{key}: {e}")),
    }
}

fn text<'a>(p: &'a Value, key: &str) -> Result<&'a str, String> {
    p[key].as_str().ok_or_else(|| format!("missing {key}"))
}

impl Hub {
    /// Handles one editing request: the change, its check, its save, then the session plays it.
    pub(super) fn edit(&self, inner: &mut Inner, method: &str, p: &Value, who: Who) -> Result<Value, String> {
        let mut model = inner.model.clone();
        let mut answer = json!({});
        let summary = match method {
            "layer.create" => {
                let layer: Layer = parse(p, "layer")?;
                if let Some(package) = &layer.package {
                    let catalog = self.catalog();
                    let def =
                        catalog.iter().find(|d| &d.source == package).ok_or_else(|| format!("there is no layer package '{package}'"))?;
                    if let Some(known) = def.missing_known(&self.info.read().data) {
                        return Err(format!("the layer needs {}, which this table does not have yet", known.words()));
                    }
                }
                let at: Option<At> = optional(p, "at")?;
                let place: Place = optional(p, "place")?.unwrap_or_default();
                // `like_labels: false` (several made in one trip): the neighbour's rail, not its labels.
                let like = p["like"].as_str().map(|r| edit::Beside { r#ref: r, labels: p["like_labels"].as_bool() != Some(false) });
                let (id, summary) = edit::layer_create(&mut model, p["id"].as_str(), layer, at, place, like)?;
                // `side`: at the end of a rail picked by its heading in the tree.
                if let Some(side) = optional::<mrs_site::ButtonSide>(p, "side")? {
                    if let Some(t) = model.top.iter_mut().find(|t| t.r#ref == id) {
                        t.side = Some(side);
                    }
                }
                answer = json!({ "id": id });
                summary
            }
            "layer.update" => match p["layers"].as_array() {
                // Several picked, one change (Format pane with several layers, Paste look): one undo.
                Some(ids) => {
                    let ids: Vec<&str> = ids.iter().filter_map(Value::as_str).collect();
                    if ids.is_empty() {
                        return Err("layers names no layer".into());
                    }
                    for id in &ids {
                        edit::layer_update(&mut model, id, &p["patch"])?;
                    }
                    format!("Changed {} layers", ids.len())
                }
                None => edit::layer_update(&mut model, text(p, "layer")?, &p["patch"])?,
            },
            "data.update" => edit::data_update(&mut model, text(p, "data")?, &p["patch"])?,
            "layer.remove" => edit::layer_remove(&mut model, text(p, "layer")?, p["everywhere"].as_bool() == Some(true))?,
            "group.make" => {
                let kind: GroupKind = parse(p, "kind")?;
                let members: Vec<String> = parse(p, "members")?;
                let at: Option<At> = optional(p, "at")?;
                let card: Card = optional(p, "card")?.unwrap_or_default();
                let settings: Map<String, Value> = optional(p, "settings")?.unwrap_or_default();
                let (id, summary) = edit::group_make(&mut model, kind, &members, p["id"].as_str(), at, card, settings)?;
                answer = json!({ "id": id });
                summary
            }
            "group.update" => {
                let settings = p.get("settings").filter(|v| !v.is_null());
                let card = p.get("card").filter(|v| !v.is_null());
                edit::group_update(&mut model, text(p, "group")?, settings, card)?
            }
            "group.convert" => edit::group_convert(&mut model, text(p, "group")?, parse(p, "kind")?)?,
            "group.ungroup" => edit::group_ungroup(&mut model, text(p, "group")?)?,
            "group.move" => {
                let from: Option<At> = optional(p, "from")?;
                let to: At = parse(p, "to")?;
                edit::group_move(&mut model, text(p, "ref")?, from.as_ref(), &to, p["reuse"].as_bool() == Some(true))?
            }
            "group.separate" => {
                let at: At = parse(p, "at")?;
                let (id, summary) = edit::group_separate(&mut model, text(p, "ref")?, &at)?;
                answer = json!({ "id": id });
                summary
            }
            "layer.duplicate" | "group.duplicate" => {
                let key = if method == "layer.duplicate" { "layer" } else { "group" };
                let at: Option<At> = optional(p, "at")?;
                let (id, summary) = edit::duplicate(&mut model, text(p, key)?, at.as_ref())?;
                answer = json!({ "id": id });
                summary
            }
            "group.remove" => edit::group_remove(&mut model, text(p, "group")?, p["everywhere"].as_bool() == Some(true))?,
            "place.set" => edit::place_set(&mut model, &parse(p, "at")?, &p["patch"])?,
            "place.remove" => edit::place_remove(&mut model, text(p, "ref")?, &parse(p, "at")?)?,
            "label.update" => {
                let side = match p.get("side") {
                    None => None,
                    Some(Value::Null) => Some(None),
                    Some(v) => Some(Some(serde_json::from_value(v.clone()).map_err(|e| format!("side: {e}"))?)),
                };
                let order = p["order"].as_u64().map(|o| o as usize);
                edit::label_update(&mut model, text(p, "name")?, side, p["rename"].as_str(), order)?
            }
            other => return Err(format!("unknown method '{other}'")),
        };
        let changes = Site::changed_keys(&inner.model, &model)?;
        self.saving_later(who, summary, changes)?;
        self.play(inner, model).map_err(|e| format!("{e:#}"))?;
        Ok(answer)
    }
}
