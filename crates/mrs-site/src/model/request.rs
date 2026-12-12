//! One editing request as data (docs/contracts/session.md, Editing): a method name and its
//! parameters, applied with the verbs of `edit`. The host answers the editor's requests with it
//! and `mrstudio table edit` answers the command line's and the MCP server's (#1143), so every
//! way of editing a table reads a request the same way and makes the same change.

use std::path::Path;

use serde_json::{json, Map, Value};

use super::edit::*;
use super::{Card, GroupKind, Layer, Place};
use crate::{ButtonSide, Site, SiteManifest};

/// The requests that edit the table's things.
pub const METHODS: [&str; 16] = [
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

/// The request only `mrstudio table edit` takes: the table's own settings. The editor changes
/// those through the session's settings requests, which hold them while a table is open.
pub const TABLE_SET: &str = "table.set";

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

/// Makes the change `method` names on `model`. Gives the request's answer (the new id, when it
/// made something) and the change in words, for the history. Nothing is checked against the rest
/// of the site or written here.
pub fn apply(model: &mut SiteManifest, method: &str, p: &Value) -> Result<(Value, String), String> {
    let mut answer = json!({});
    let summary = match method {
        "layer.create" => {
            let layer: Layer = parse(p, "layer")?;
            let at: Option<At> = optional(p, "at")?;
            let place: Place = optional(p, "place")?.unwrap_or_default();
            // `like_labels: false` (several made in one trip): the neighbour's rail, not its labels.
            let like = p["like"].as_str().map(|r| Beside { r#ref: r, labels: p["like_labels"].as_bool() != Some(false) });
            let (id, summary) = layer_create(model, p["id"].as_str(), layer, at, place, like)?;
            // `side`: at the end of a rail picked by its heading in the tree.
            if let Some(side) = optional::<ButtonSide>(p, "side")? {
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
                    layer_update(model, id, &p["patch"])?;
                }
                format!("Changed {} layers", ids.len())
            }
            None => layer_update(model, text(p, "layer")?, &p["patch"])?,
        },
        "data.update" => data_update(model, text(p, "data")?, &p["patch"])?,
        "layer.remove" => layer_remove(model, text(p, "layer")?, p["everywhere"].as_bool() == Some(true))?,
        "group.make" => {
            let kind: GroupKind = parse(p, "kind")?;
            let members: Vec<String> = parse(p, "members")?;
            let at: Option<At> = optional(p, "at")?;
            let card: Card = optional(p, "card")?.unwrap_or_default();
            let settings: Map<String, Value> = optional(p, "settings")?.unwrap_or_default();
            // `places: "keep"`: the members stay where they are and the group goes to `at`, or nowhere yet.
            let make = if p["places"] == "keep" { group_new } else { group_make };
            let (id, summary) = make(model, kind, &members, p["id"].as_str(), at, card, settings)?;
            answer = json!({ "id": id });
            summary
        }
        "group.update" => {
            let settings = p.get("settings").filter(|v| !v.is_null());
            let card = p.get("card").filter(|v| !v.is_null());
            group_update(model, text(p, "group")?, settings, card, optional(p, "members")?)?
        }
        "group.convert" => group_convert(model, text(p, "group")?, parse(p, "kind")?)?,
        "group.ungroup" => group_ungroup(model, text(p, "group")?)?,
        "group.move" => {
            let from: Option<At> = optional(p, "from")?;
            let to: At = parse(p, "to")?;
            group_move(model, text(p, "ref")?, from.as_ref(), &to, p["reuse"].as_bool() == Some(true))?
        }
        "group.separate" => {
            let at: At = parse(p, "at")?;
            let (id, summary) = group_separate(model, text(p, "ref")?, &at)?;
            answer = json!({ "id": id });
            summary
        }
        "layer.duplicate" | "group.duplicate" => {
            let key = if method == "layer.duplicate" { "layer" } else { "group" };
            let at: Option<At> = optional(p, "at")?;
            let (id, summary) = duplicate(model, text(p, key)?, at.as_ref())?;
            answer = json!({ "id": id });
            summary
        }
        "group.remove" => group_remove(model, text(p, "group")?, p["everywhere"].as_bool() == Some(true), p["members"] == "keep")?,
        "place.set" => place_set(model, &parse(p, "at")?, &p["patch"])?,
        "place.remove" => place_remove(model, text(p, "ref")?, &parse(p, "at")?)?,
        "label.update" => {
            let side = match p.get("side") {
                None => None,
                Some(Value::Null) => Some(None),
                Some(v) => Some(Some(serde_json::from_value(v.clone()).map_err(|e| format!("side: {e}"))?)),
            };
            let order = p["order"].as_u64().map(|o| o as usize);
            label_update(model, text(p, "name")?, side, p["rename"].as_str(), order)?
        }
        "table.set" => table_set(model, &p["set"])?,
        other => return Err(format!("unknown method '{other}'")),
    };
    Ok((answer, summary))
}

/// The keys `table.set` leaves alone: what the table is, and its layers and where they sit, which
/// have requests of their own.
const NOT_SET: [&str; 7] = ["format", "id", "layers", "groups", "base", "at_rest", "top"];

/// `table.set`: the table's own settings by their site.json key. An object merges into the old
/// one a level deep (a `null` inside removes that part), anything else replaces, and `null`
/// removes the key. The whole table is checked afterwards, as after every request.
fn table_set(model: &mut SiteManifest, set: &Value) -> Result<String, String> {
    let set = set
        .as_object()
        .filter(|s| !s.is_empty())
        .ok_or("set is an object of settings, such as { \"branding\": { \"title\": \"Harbour 2040\" } }")?;
    if let Some(key) = set.keys().find(|k| NOT_SET.contains(&k.as_str())) {
        return Err(format!("'{key}' is not changed here"));
    }
    let mut table = serde_json::to_value(&*model).map_err(|e| e.to_string())?;
    let object = table.as_object_mut().ok_or("the table is not an object")?;
    for (key, value) in set {
        match (object.get_mut(key), value) {
            (_, Value::Null) => {
                object.remove(key);
            }
            (Some(Value::Object(old)), Value::Object(new)) => {
                for (k, v) in new {
                    // The base map's own `null`s mean "none" (no labels, no background), so they stay.
                    if v.is_null() && key != "basemap" {
                        old.remove(k);
                    } else {
                        old.insert(k.clone(), v.clone());
                    }
                }
            }
            _ => {
                object.insert(key.clone(), value.clone());
            }
        }
    }
    *model = serde_json::from_value(table).map_err(|e| e.to_string())?;
    let keys: Vec<&str> = set.keys().map(String::as_str).collect();
    Ok(format!("Changed {}", keys.join(", ")))
}

/// What a run of requests came to.
#[derive(Debug)]
pub struct Outcome {
    /// Each request's answer, in order.
    pub answers: Vec<Value>,
    /// Each request's change in words, in order.
    pub summaries: Vec<String>,
    /// site.json as it should now be written. None when the requests changed nothing.
    pub text: Option<String>,
}

/// Makes `requests` (each a method and its parameters) on `text`, read as `dir`'s site.json, as
/// one change: all of them or none. The result is checked with the app's own rules; a problem
/// the table already had is the table's and does not stop the change, a new one does. `Err`
/// holds what stopped it, in the user's terms. Nothing is written here.
pub fn run(dir: &Path, text: &str, requests: &[(String, Value)]) -> Result<Outcome, Vec<String>> {
    let site = Site::read_text(dir, text).map_err(|e| vec![e.to_string()])?;
    let before = site.problems();
    let mut model = site.manifest.clone();
    let mut answers = Vec::new();
    let mut summaries = Vec::new();
    for (n, (method, params)) in requests.iter().enumerate() {
        let (answer, summary) = apply(&mut model, method, params).map_err(|e| {
            let which = if requests.len() > 1 { format!("request {} ({method}): ", n + 1) } else { format!("{method}: ") };
            vec![format!("{which}{e}")]
        })?;
        answers.push(answer);
        summaries.push(summary);
    }
    let mut changes: Vec<(String, Option<Value>)> =
        Site::changed_keys(&site.manifest, &model).map_err(|e| vec![e])?.into_iter().map(|(k, v)| (k.to_string(), v)).collect();
    // `table.set` changes keys outside the layers and where they sit: those it named, when they differ.
    let whole = |m: &SiteManifest| serde_json::to_value(m).map_err(|e| vec![e.to_string()]);
    let (old, new) = (whole(&site.manifest)?, whole(&model)?);
    for (method, params) in requests {
        for (key, asked) in params["set"].as_object().into_iter().flatten().filter(|_| method == TABLE_SET) {
            if old.get(key) != new.get(key) && !changes.iter().any(|(k, _)| k == key) {
                // A key taken out leaves the file, even where the table reads it back as its default.
                changes.push((key.clone(), new.get(key).filter(|_| !asked.is_null()).cloned()));
            }
        }
    }
    if changes.is_empty() {
        return Ok(Outcome { answers, summaries, text: None });
    }
    // Only the keys that changed are rewritten: everything else stays as it was written.
    let mut document: Value = serde_json::from_str(text).map_err(|e| vec![e.to_string()])?;
    let object = document.as_object_mut().ok_or_else(|| vec!["site.json is not an object".to_string()])?;
    for (key, value) in changes {
        match value {
            Some(value) => object.insert(key, value),
            None => object.remove(&key),
        };
    }
    let text = serde_json::to_string_pretty(&document).map_err(|e| vec![e.to_string()])? + "\n";
    let after = match Site::check_text(dir, &text) {
        Ok(_) => Vec::new(),
        Err(problems) => problems,
    };
    let new: Vec<String> = after.into_iter().filter(|p| !before.contains(p)).collect();
    if !new.is_empty() {
        return Err(new);
    }
    Ok(Outcome { answers, summaries, text: Some(text) })
}

#[cfg(test)]
mod tests {
    use super::*;

    const TABLE: &str = r#"{
  "format": 4,
  "id": "request-test",
  "name": "Request test",
  "origin": { "lon": 11.97, "lat": 57.69 },
  "extent": { "width_m": 1000, "height_m": 600 },
  "scene": { "cell_m": 2 },
  "tv": { "kept": true, "an_order": ["z", "a"] },
  "layers": {
    "a": { "package": "trees", "card": { "name": "A" } },
    "b": { "package": "wind" }
  },
  "top": [{ "ref": "a" }, { "ref": "b" }]
}
"#;

    fn requests(list: Value) -> Vec<(String, Value)> {
        list.as_array().unwrap().iter().map(|r| (r["method"].as_str().unwrap().to_string(), r["params"].clone())).collect()
    }

    #[test]
    fn requests_are_one_change_and_leave_other_keys_alone() {
        let dir = std::env::temp_dir().join("mrs-request-test");
        let done = run(
            &dir,
            TABLE,
            &requests(json!([
                { "method": "layer.duplicate", "params": { "layer": "a" } },
                { "method": "group.make", "params": { "kind": "slideshow", "members": ["a", "b"], "id": "tour" } },
            ])),
        )
        .unwrap();
        assert_eq!(done.answers[1]["id"], "tour");
        let written: Value = serde_json::from_str(done.text.as_deref().unwrap()).unwrap();
        let copy = done.answers[0]["id"].as_str().unwrap();
        assert_eq!(written["layers"][copy]["card"]["name"], "A copy");
        assert_eq!(written["groups"]["tour"]["kind"], "slideshow");
        assert_eq!(written["tv"], json!({ "kept": true, "an_order": ["z", "a"] }), "a key no request touched stays as written");
        assert_eq!(done.summaries.len(), 2);
    }

    #[test]
    fn table_settings_merge_a_level_deep_and_leave_the_layers_alone() {
        let dir = std::env::temp_dir().join("mrs-request-test");
        let set = json!({ "name": "Renamed", "tv": { "kept": null, "theme": "dark" }, "branding": { "title": "Harbour" } });
        let done = run(&dir, TABLE, &requests(json!([{ "method": "table.set", "params": { "set": set } }]))).unwrap();
        let written: Value = serde_json::from_str(done.text.as_deref().unwrap()).unwrap();
        assert_eq!(written["name"], "Renamed");
        assert_eq!(written["tv"], json!({ "an_order": ["z", "a"], "theme": "dark" }));
        assert_eq!(written["branding"]["title"], "Harbour");
        assert_eq!(done.summaries[0], "Changed name, tv, branding");
        let gone = run(
            &dir,
            done.text.as_deref().unwrap(),
            &requests(json!([{ "method": "table.set", "params": { "set": { "branding": null } } }])),
        )
        .unwrap();
        assert!(!gone.text.unwrap().contains("branding"));
        for key in ["layers", "top", "id", "format"] {
            let refused = run(&dir, TABLE, &requests(json!([{ "method": "table.set", "params": { "set": { key: [] } } }]))).unwrap_err();
            assert!(refused[0].contains("is not changed here"), "{refused:?}");
        }
        let wrong = run(&dir, TABLE, &requests(json!([{ "method": "table.set", "params": { "set": { "extent": "wide" } } }]))).unwrap_err();
        assert!(!wrong.is_empty());
    }

    #[test]
    fn a_refused_request_stops_all_of_them() {
        let dir = std::env::temp_dir().join("mrs-request-test");
        let refused = run(
            &dir,
            TABLE,
            &requests(json!([
                { "method": "layer.remove", "params": { "layer": "b", "everywhere": true } },
                { "method": "layer.remove", "params": { "layer": "nobody", "everywhere": true } },
            ])),
        )
        .unwrap_err();
        assert!(refused[0].starts_with("request 2 (layer.remove): "), "{refused:?}");
        let unknown = run(&dir, TABLE, &requests(json!([{ "method": "layer.paint", "params": {} }]))).unwrap_err();
        assert_eq!(unknown, ["layer.paint: unknown method 'layer.paint'"]);
    }

    #[test]
    fn a_change_the_app_would_refuse_is_not_given_back() {
        let dir = std::env::temp_dir().join("mrs-request-test");
        // The verb itself takes it; the app's rules for the whole table do not.
        let patch = json!({ "draws": ["no-such-data"] });
        let refused =
            run(&dir, TABLE, &requests(json!([{ "method": "layer.update", "params": { "layer": "b", "patch": patch } }]))).unwrap_err();
        assert!(refused.iter().any(|p| p.contains("no-such-data")), "{refused:?}");
        let same = run(&dir, TABLE, &[]).unwrap();
        assert!(same.text.is_none(), "nothing asked, nothing to write");
    }
}
