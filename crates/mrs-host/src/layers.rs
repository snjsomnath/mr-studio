//! Layer manifests and the validation of params against their controls.
//! Contract in `docs/contracts/layer.md`.

use std::path::Path;

use anyhow::{anyhow, bail, Context as _};
use mrs_site::model::known::{KnownKind, Needs};
use mrs_site::Site;
use serde_json::{Map, Value};

pub const LAYER_API: u64 = 1;
/// Palette groups a layer may put itself in with `category`.
pub const CATEGORIES: [&str; 4] = ["base", "ambient", "analysis", "media"];

#[derive(Debug, Clone)]
pub enum ControlKind {
    Range {
        min: f64,
        max: f64,
        step: f64,
    },
    Select {
        options: Vec<Value>,
    },
    Toggle,
    Date,
    /// A year, month, day or hour (#678), as `2024`, `2024-03`, `2024-03-15` or `2024-03-15T14`,
    /// kept between `min` and `max` (same-length periods sort as text).
    Period {
        unit: PeriodUnit,
        min: Option<String>,
        max: Option<String>,
    },
    Color,
    Text,
    Action,
}

/// How long one step of a period control is (#678).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PeriodUnit {
    Year,
    Month,
    Day,
    Hour,
}

impl PeriodUnit {
    fn parse(name: Option<&str>) -> Option<Self> {
        Some(match name? {
            "year" => Self::Year,
            "month" => Self::Month,
            "day" => Self::Day,
            "hour" => Self::Hour,
            _ => return None,
        })
    }

    fn form(self) -> &'static str {
        match self {
            Self::Year => "YYYY",
            Self::Month => "YYYY-MM",
            Self::Day => "YYYY-MM-DD",
            Self::Hour => "YYYY-MM-DDTHH",
        }
    }

    /// Whether a text is a real period of this unit.
    pub fn holds(self, s: &str) -> bool {
        let b = s.as_bytes();
        let len = match self {
            Self::Year => 4,
            Self::Month => 7,
            Self::Day => 10,
            Self::Hour => 13,
        };
        let digits = |r: std::ops::Range<usize>| b[r].iter().all(u8::is_ascii_digit);
        if b.len() != len || !digits(0..4) {
            return false;
        }
        if len >= 7 && !(b[4] == b'-' && digits(5..7) && (1..=12).contains(&s[5..7].parse::<u32>().unwrap_or(0))) {
            return false;
        }
        if len >= 10 {
            let (year, month): (u32, u32) = (s[0..4].parse().unwrap_or(0), s[5..7].parse().unwrap_or(0));
            let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
            let days = match month {
                2 if leap => 29,
                2 => 28,
                4 | 6 | 9 | 11 => 30,
                _ => 31,
            };
            if !(b[7] == b'-' && digits(8..10) && (1..=days).contains(&s[8..10].parse::<u32>().unwrap_or(0))) {
                return false;
            }
        }
        len != 13 || (b[10] == b'T' && digits(11..13) && s[11..13].parse::<u32>().unwrap_or(99) < 24)
    }
}

#[derive(Debug, Clone)]
pub struct Control {
    pub id: String,
    pub kind: ControlKind,
    /// Phone participants may change it.
    pub phone: bool,
    pub default: Value,
    /// An action pressed with a few words typed first (#462): at most this many characters.
    pub words: Option<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolKind {
    Point,
    Line,
    Polygon,
}

/// A spatial input the layer accepts.
#[derive(Debug, Clone)]
pub struct Tool {
    pub id: String,
    pub kind: ToolKind,
}

#[derive(Debug, Clone)]
pub struct LayerDef {
    pub id: String,
    /// What a `layers[].use` in site.json says to get this layer: its id for a core
    /// layer, a relative path for a site-only one.
    pub source: String,
    /// The manifest as written, sent to surfaces.
    pub manifest: Value,
    pub controls: Vec<Control>,
    pub tools: Vec<Tool>,
    /// Things a visitor picks and changes one by one (#279), from `entities`.
    pub entity_sets: Vec<EntitySet>,
    /// Named actions without a button (#283), pressed from a layer's stage, hero or panels.
    pub actions: Vec<String>,
    /// Visitors' phones may turn the layer on and off (#335). `phone_switch: false` in
    /// layer.json holds a heavy or private layer back. Default true.
    pub phone_switch: bool,
    /// The known data it needs (docs/authoring-model.md): its own `needs`, plus the needs of the
    /// analysis it draws (`analysis`).
    pub needs: Needs,
}

/// The most voices a layer's sound bed has (#282): a bed is a few slow layers, never a band.
pub const MOST_VOICES: usize = 4;

/// A layer's `sound` (#282): up to four voices, each `noise`, `hum` or `tone` with its own id.
/// What each voice's values mean is checked where it plays (`@mrstudio/sdk` voices.ts).
fn check_voices(sound: &Value) -> anyhow::Result<()> {
    let list = match sound {
        Value::Null => return Ok(()),
        Value::Array(list) => list,
        _ => bail!("sound is a list of voices"),
    };
    if list.len() > MOST_VOICES {
        bail!("sound has at most {MOST_VOICES} voices");
    }
    let mut ids = std::collections::HashSet::new();
    for voice in list {
        let id = voice["id"].as_str().filter(|id| is_entity_id(id) && !id.is_empty()).ok_or_else(|| anyhow!("every voice needs an id"))?;
        if !ids.insert(id) {
            bail!("two voices are called '{id}'");
        }
        if !matches!(voice["kind"].as_str(), Some("noise" | "hum" | "tone")) {
            bail!("voice '{id}' has kind noise, hum or tone");
        }
    }
    Ok(())
}

/// The param that holds every entity's changed values: `entities[set][entity][control]`.
pub const ENTITIES: &str = "entities";
/// The most entities a layer keeps values for, and the longest entity id.
pub const MOST_ENTITIES: usize = 10_000;
const LONGEST_ENTITY_ID: usize = 200;

/// A set of entities (#279): the controls each of its entities has.
#[derive(Debug, Clone)]
pub struct EntitySet {
    pub id: String,
    pub controls: Vec<Control>,
}

impl EntitySet {
    /// Checks values for one entity, as `LayerDef::validate` does for a layer's params.
    pub fn validate(&self, values: &Map<String, Value>, phone: bool) -> Result<Map<String, Value>, String> {
        let mut out = Map::new();
        for (key, value) in values {
            let control =
                self.controls.iter().find(|c| &c.id == key).ok_or_else(|| format!("'{}' entities have no control '{key}'", self.id))?;
            if phone && !control.phone {
                return Err(format!("'{key}' cannot be changed from a phone"));
            }
            out.insert(key.clone(), control.validate(value).map_err(|e| format!("{key}: {e}"))?);
        }
        Ok(out)
    }

    /// Drops values that are the control's default, so only real changes are kept and marked.
    pub fn changed_only(&self, values: &mut Map<String, Value>) {
        values.retain(|key, value| self.controls.iter().find(|c| &c.id == key).is_none_or(|c| &c.default != value));
    }
}

/// Whether a string can name an entity: not empty, at most 200 characters.
pub fn is_entity_id(id: &str) -> bool {
    !id.is_empty() && id.chars().count() <= LONGEST_ENTITY_ID
}

impl LayerDef {
    pub fn parse(manifest: Value) -> anyhow::Result<Self> {
        let api = manifest["api"].as_u64().ok_or_else(|| anyhow!("missing api"))?;
        if api != LAYER_API {
            bail!("layer api is {api}, this app supports {LAYER_API}");
        }
        let id = manifest["id"].as_str().ok_or_else(|| anyhow!("missing id"))?.to_string();
        match &manifest["requires"]["app"] {
            Value::Null => {}
            Value::String(version) if mrs_site::version::parse(version).is_some() => {}
            other => bail!("requires.app is {other}; write the oldest MR Studio it runs in, such as \">=0.50\""),
        }
        if !mrs_site::is_instance_id(&id) {
            bail!("id '{id}' must be lowercase letters, digits and dashes");
        }
        match &manifest["category"] {
            Value::Null => {}
            Value::String(c) if CATEGORIES.contains(&c.as_str()) => {}
            other => bail!("category {other} is not one of {}", CATEGORIES.join(", ")),
        }
        let mut controls = Vec::new();
        for c in manifest["controls"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
            controls.push(Control::parse(c)?);
        }
        let mut entity_sets: Vec<EntitySet> = Vec::new();
        for e in manifest["entities"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
            let sid = e["id"]
                .as_str()
                .filter(|s| mrs_site::is_instance_id(s))
                .ok_or_else(|| anyhow!("an entity set needs an id of lowercase letters, digits and dashes"))?;
            if entity_sets.iter().any(|s| s.id == sid) {
                bail!("two entity sets are called '{sid}'");
            }
            for field in ["dataset", "key"] {
                if e[field].as_str().is_none_or(str::is_empty) {
                    bail!("entity set '{sid}' needs a {field}");
                }
            }
            let mut set = EntitySet { id: sid.to_string(), controls: Vec::new() };
            for c in e["controls"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
                let control = Control::parse(c).map_err(|err| anyhow!("entity set '{sid}': {err}"))?;
                if matches!(control.kind, ControlKind::Action) {
                    bail!("entity set '{sid}': '{}' is an action; entities have values only", control.id);
                }
                if set.controls.iter().any(|other| other.id == control.id) {
                    bail!("entity set '{sid}' has two controls called '{}'", control.id);
                }
                set.controls.push(control);
            }
            // A set with facts only (a custom layer's "tap to read", #38) is read on the controller, not changed.
            let facts = e["facts"].as_array().is_some_and(|f| !f.is_empty());
            if set.controls.is_empty() && !facts {
                bail!("entity set '{sid}' has no controls and no facts");
            }
            entity_sets.push(set);
        }
        let mut actions: Vec<String> = Vec::new();
        for a in manifest["actions"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
            let aid = a["id"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| anyhow!("a named action has no id"))?;
            if actions.iter().any(|other| other == aid) || controls.iter().any(|c| c.id == aid) {
                bail!("action '{aid}' is named twice");
            }
            actions.push(aid.to_string());
        }
        // Editor dialogs (#644) hold controls and actions the layer has.
        for d in manifest["dialogs"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
            let did = d["id"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| anyhow!("a dialog has no id"))?;
            if d["label"].as_str().is_none_or(str::is_empty) {
                bail!("dialog '{did}' needs a label");
            }
            for c in d["controls"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
                let cid = c.as_str().unwrap_or_default();
                if !controls.iter().any(|x| x.id == cid) {
                    bail!("dialog '{did}' lists '{cid}', which is not one of the layer's controls");
                }
            }
            for a in d["actions"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
                let aid = a.as_str().unwrap_or_default();
                if !actions.iter().any(|x| x == aid) {
                    bail!("dialog '{did}' lists the action '{aid}', which the layer does not have");
                }
            }
        }
        check_voices(&manifest["sound"])?;
        match &manifest["stage"] {
            Value::Null => {}
            Value::String(s) if s == "custom" => {}
            // A layout of panels (#357): the dashboard checks each panel as it does a TV page's.
            Value::Object(layout) => {
                // A map stage (#374) fills the centre with a map; its panels sit along its edge.
                let map = match layout.get("map") {
                    None => false,
                    Some(Value::Object(_)) => true,
                    Some(_) => bail!("a stage map is an object of map props"),
                };
                let empty = Vec::new();
                let panels = match layout.get("panels") {
                    None if map => &empty,
                    other => other.and_then(Value::as_array).ok_or_else(|| anyhow!("a stage layout has a list of panels"))?,
                };
                if panels.is_empty() && !map {
                    bail!("a stage layout has at least one panel");
                }
                if map && panels.len() > 4 {
                    bail!("a map stage holds at most 4 panels");
                }
                let mut ids = std::collections::HashSet::new();
                for panel in panels {
                    let pid = panel["id"].as_str().filter(|s| !s.is_empty()).ok_or_else(|| anyhow!("every stage panel needs an id"))?;
                    if !ids.insert(pid) {
                        bail!("two stage panels are called '{pid}'");
                    }
                    if panel["widget"].as_str().is_none() {
                        bail!("stage panel '{pid}' needs a widget");
                    }
                }
                if !matches!(layout.get("controls"), None | Some(Value::Bool(_))) {
                    bail!("stage controls is true or false");
                }
            }
            other => bail!("stage {other} is \"custom\" or a layout of panels"),
        }
        if !entity_sets.is_empty() && controls.iter().any(|c| c.id == ENTITIES) {
            bail!("a layer with entities cannot have a control called '{ENTITIES}'");
        }
        let mut tools = Vec::new();
        for t in manifest["tools"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
            let tid = t["id"].as_str().ok_or_else(|| anyhow!("a tool has no id"))?.to_string();
            let kind = match t["type"].as_str() {
                Some("point") => ToolKind::Point,
                Some("line") => ToolKind::Line,
                Some("polygon") => ToolKind::Polygon,
                other => bail!("tool '{tid}' has unknown type {other:?}"),
            };
            tools.push(Tool { id: tid, kind });
        }
        let phone_switch = manifest["phone_switch"].as_bool().unwrap_or(true);
        for retired in ["data", "kernels"] {
            if !manifest["requires"][retired].is_null() {
                bail!("requires.{retired} is gone: name the known data the layer needs in \"needs\", or the analysis it draws in \"analysis\"");
            }
        }
        let mut needs = mrs_site::model::known::parse_needs(&manifest["needs"]).map_err(|e| anyhow!(e))?;
        match &manifest["analysis"] {
            Value::Null => {}
            Value::String(kind) => {
                let analysis =
                    mrs_site::model::analysis::get(kind).ok_or_else(|| anyhow!("analysis '{kind}' is not an analysis this app runs"))?;
                for (known, columns) in &analysis.needs {
                    let list = needs.entry(*known).or_default();
                    list.extend(columns.iter().filter(|c| !list.contains(c)).cloned().collect::<Vec<_>>());
                }
            }
            other => bail!("analysis is {other}; write the kind of analysis the layer draws, such as \"sunlight\""),
        }
        // Surfaces read one list: the analysis's needs are written into the manifest they get.
        let mut manifest = manifest;
        if !needs.is_empty() {
            manifest["needs"] = serde_json::to_value(&needs)?;
        }
        Ok(Self { source: id.clone(), id, manifest, controls, tools, entity_sets, actions, phone_switch, needs })
    }

    pub fn tool(&self, id: &str) -> Option<&Tool> {
        self.tools.iter().find(|t| t.id == id)
    }

    pub fn entity_set(&self, id: &str) -> Option<&EntitySet> {
        self.entity_sets.iter().find(|s| s.id == id)
    }

    /// Checks a whole `entities` param: known sets, entity ids, and each value against its control.
    pub fn validate_entities(&self, value: &Value, phone: bool) -> Result<Value, String> {
        let sets = value.as_object().ok_or("entities must be an object of sets")?;
        let mut out = Map::new();
        let mut count = 0;
        for (sid, entities) in sets {
            let set = self.entity_set(sid).ok_or_else(|| format!("layer '{}' has no entity set '{sid}'", self.id))?;
            let entities = entities.as_object().ok_or_else(|| format!("entities.{sid} must be an object of entities"))?;
            let mut clean = Map::new();
            for (id, values) in entities {
                if !is_entity_id(id) {
                    return Err(format!("entities.{sid}: '{id}' is not an entity id"));
                }
                let mut values =
                    set.validate(values.as_object().ok_or_else(|| format!("entities.{sid}.{id} must be an object"))?, phone)?;
                set.changed_only(&mut values);
                if !values.is_empty() {
                    clean.insert(id.clone(), Value::Object(values));
                }
            }
            count += clean.len();
            if !clean.is_empty() {
                out.insert(sid.clone(), Value::Object(clean));
            }
        }
        if count > MOST_ENTITIES {
            return Err(format!("at most {MOST_ENTITIES} entities can have their own values"));
        }
        Ok(Value::Object(out))
    }

    pub fn control(&self, id: &str) -> Option<&Control> {
        self.controls.iter().find(|c| c.id == id)
    }

    /// The first kind of known data in `needs` that the table's datasets (`Site::data`) lack.
    pub fn missing_known(&self, data: &std::collections::BTreeMap<String, String>) -> Option<KnownKind> {
        self.needs.keys().copied().find(|k| *k != KnownKind::Table && !data.contains_key(k.id()))
    }

    pub fn defaults(&self) -> Map<String, Value> {
        self.controls.iter().filter(|c| !matches!(c.kind, ControlKind::Action)).map(|c| (c.id.clone(), c.default.clone())).collect()
    }

    /// Validates a patch. Returns the cleaned values, or the first problem.
    pub fn validate(&self, patch: &Map<String, Value>, phone: bool) -> Result<Map<String, Value>, String> {
        let mut out = Map::new();
        for (key, value) in patch {
            if key == ENTITIES && !self.entity_sets.is_empty() {
                if phone {
                    return Err("phones change entities one at a time".into());
                }
                out.insert(key.clone(), self.validate_entities(value, false)?);
                continue;
            }
            let control = self.control(key).ok_or_else(|| format!("layer '{}' has no control '{key}'", self.id))?;
            if matches!(control.kind, ControlKind::Action) {
                return Err(format!("'{key}' is an action, not a value"));
            }
            if phone && !control.phone {
                return Err(format!("'{key}' cannot be changed from a phone"));
            }
            out.insert(key.clone(), control.validate(value).map_err(|e| format!("{key}: {e}"))?);
        }
        Ok(out)
    }
}

impl Control {
    /// Reads one control of a layer.json: its id, type, phone flag and checked default.
    pub fn parse(c: &Value) -> anyhow::Result<Self> {
        let cid = c["id"].as_str().ok_or_else(|| anyhow!("a control has no id"))?.to_string();
        let num = |key: &str| c[key].as_f64().ok_or_else(|| anyhow!("control '{cid}' needs a numeric {key}"));
        let kind = match c["type"].as_str() {
            Some("range") => {
                let (min, max) = (num("min")?, num("max")?);
                let step = c["step"].as_f64().unwrap_or(0.0);
                if !(max > min) || step < 0.0 {
                    bail!("control '{cid}' has an empty range");
                }
                ControlKind::Range { min, max, step }
            }
            Some("select") => {
                let options: Vec<Value> = c["options"]
                    .as_array()
                    .map(|o| o.iter().map(|o| o.get("value").cloned().unwrap_or_else(|| o.clone())).collect())
                    .unwrap_or_default();
                if options.is_empty() {
                    bail!("control '{cid}' has no options");
                }
                ControlKind::Select { options }
            }
            Some("toggle") => ControlKind::Toggle,
            Some("date") => ControlKind::Date,
            Some("period") => {
                let unit = PeriodUnit::parse(c["unit"].as_str())
                    .ok_or_else(|| anyhow!("control '{cid}' needs a unit: year, month, day or hour"))?;
                let bound = |key: &str| -> anyhow::Result<Option<String>> {
                    match &c[key] {
                        Value::Null => Ok(None),
                        Value::String(s) if unit.holds(s) => Ok(Some(s.clone())),
                        _ => bail!("control '{cid}' {key} must be a {} period", unit.form()),
                    }
                };
                let (min, max) = (bound("min")?, bound("max")?);
                if let (Some(a), Some(b)) = (&min, &max) {
                    if a > b {
                        bail!("control '{cid}' has min after max");
                    }
                }
                ControlKind::Period { unit, min, max }
            }
            Some("color") => ControlKind::Color,
            Some("text") => ControlKind::Text,
            Some("action") => ControlKind::Action,
            other => bail!("control '{cid}' has unknown type {other:?}"),
        };
        // Phones get a layer's primary controls unless the layer says otherwise (#335).
        let phone = c["phone"].as_bool().unwrap_or(c["tier"] == "primary");
        let words = matches!(kind, ControlKind::Action)
            .then(|| c.get("words").filter(|w| w.is_object()).map(|w| w["max"].as_u64().unwrap_or(120).clamp(1, 280) as usize))
            .flatten();
        let mut control = Control { id: cid.clone(), kind, phone, default: Value::Null, words };
        if !matches!(control.kind, ControlKind::Action) {
            control.default = control.validate(&c["default"]).map_err(|e| anyhow!("control '{cid}' default: {e}"))?;
        }
        Ok(control)
    }

    /// Returns the value as it will be stored: clamped, snapped and type-checked.
    pub fn validate(&self, value: &Value) -> Result<Value, String> {
        match &self.kind {
            ControlKind::Range { min, max, step } => {
                let v = value.as_f64().filter(|v| v.is_finite()).ok_or("must be a number")?;
                let mut v = v.clamp(*min, *max);
                if *step > 0.0 {
                    v = (min + ((v - min) / step).round() * step).clamp(*min, *max);
                    // Remove binary noise such as 0.30000000000000004.
                    v = (v * 1e9).round() / 1e9;
                }
                Ok(Value::from(v))
            }
            ControlKind::Select { options } => {
                options.contains(value).then(|| value.clone()).ok_or_else(|| "is not one of the options".to_string())
            }
            ControlKind::Toggle => value.as_bool().map(Value::from).ok_or_else(|| "must be true or false".to_string()),
            ControlKind::Date => {
                let s = value.as_str().ok_or("must be a YYYY-MM-DD string")?;
                let b = s.as_bytes();
                let digits = |r: std::ops::Range<usize>| b[r].iter().all(u8::is_ascii_digit);
                let ok = b.len() == 10 && b[4] == b'-' && b[7] == b'-' && digits(0..4) && digits(5..7) && digits(8..10);
                let month: u32 = if ok { s[5..7].parse().unwrap_or(0) } else { 0 };
                let day: u32 = if ok { s[8..10].parse().unwrap_or(0) } else { 0 };
                if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
                    return Err("must be a YYYY-MM-DD date".into());
                }
                Ok(value.clone())
            }
            ControlKind::Period { unit, min, max } => {
                let s = value.as_str().filter(|s| unit.holds(s)).ok_or_else(|| format!("must be a {} period", unit.form()))?;
                let mut s = s.to_string();
                if let Some(min) = min.as_ref().filter(|min| s < **min) {
                    s = min.clone();
                }
                if let Some(max) = max.as_ref().filter(|max| s > **max) {
                    s = max.clone();
                }
                Ok(Value::from(s))
            }
            ControlKind::Color => {
                let s = value.as_str().ok_or("must be a #rrggbb string")?;
                let ok = s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit());
                ok.then(|| value.clone()).ok_or_else(|| "must be a #rrggbb colour".to_string())
            }
            ControlKind::Text => {
                let s = value.as_str().ok_or("must be text")?;
                (s.chars().count() <= 500).then(|| value.clone()).ok_or_else(|| "is longer than 500 characters".to_string())
            }
            ControlKind::Action => Err("is an action".into()),
        }
    }
}

fn read_manifest(dir: &Path) -> anyhow::Result<LayerDef> {
    let path = dir.join("layer.json");
    let text = std::fs::read_to_string(&path).with_context(|| format!("reading {}", path.display()))?;
    let mut value: Value = serde_json::from_str(&text).with_context(|| format!("parsing {}", path.display()))?;
    let locales = read_locales(dir)?;
    if !locales.is_empty() {
        value["locales"] = Value::Object(locales);
    }
    LayerDef::parse(value).with_context(|| format!("in {}", path.display()))
}

/// A layer package's words in other languages (#80): `locales/sv.json` and so on, sent to
/// surfaces in the manifest as `locales: { sv: {...} }`. What a file holds is in
/// docs/contracts/layer.md, Languages.
fn read_locales(dir: &Path) -> anyhow::Result<Map<String, Value>> {
    let mut locales = Map::new();
    for language in mrs_site::LANGUAGES {
        let path = dir.join("locales").join(format!("{language}.json"));
        if !path.is_file() {
            continue;
        }
        let text = std::fs::read_to_string(&path).with_context(|| format!("reading {}", path.display()))?;
        let words: Value = serde_json::from_str(&text).with_context(|| format!("parsing {}", path.display()))?;
        if !words.is_object() {
            bail!("{} must hold an object", path.display());
        }
        locales.insert(language.to_string(), words);
    }
    Ok(locales)
}

/// Loads the layer catalogue: every core layer package, then the site-only layers the
/// site lists. A broken core layer the site does not use is skipped with a warning.
/// The layer.json a custom layer stands for: its words, controls, legend and attract effect,
/// with the recipe itself under `custom` for the runtime to draw.
fn custom_manifest(id: &str, recipe: &mrs_site::CustomLayer) -> Value {
    let mut manifest = serde_json::json!({
        "api": LAYER_API,
        "id": id,
        "name": recipe.name,
        "description": recipe.description.clone().unwrap_or_default(),
        "category": recipe.category.clone().unwrap_or_else(|| "analysis".into()),
        "controls": recipe.controls,
        "custom": recipe,
    });
    if let Some(icon) = &recipe.icon {
        manifest["icon"] = icon.clone().into();
    }
    if !recipe.legend.is_empty() {
        manifest["legend"] = serde_json::to_value(&recipe.legend).unwrap_or_default();
    }
    if let Some(attract) = &recipe.attract {
        manifest["attract"] = serde_json::to_value(attract).unwrap_or_default();
    }
    // Points with sounds (#150) can be played on demand: a tap on the table or a phone's map
    // (the `sound` tool), a card on the controller (the same tool, at the point), or a step of
    // a presentation that names the sound (the `play` param).
    if recipe.motion.iter().any(|m| m.block == "sound") {
        manifest["tools"] = serde_json::json!([{ "id": "sound", "type": "point", "label": "Play a sound" }]);
        let taken = recipe.controls.iter().any(|c| c.get("id").and_then(Value::as_str) == Some("play"));
        if !taken {
            if let Some(controls) = manifest["controls"].as_array_mut() {
                controls.push(serde_json::json!({
                    "id": "play", "type": "text", "label": "Play a sound (its name)", "default": "", "tier": "more"
                }));
            }
        }
    }
    // Tap to read (#38): a tap on a feature of the layer picks it, and the controller shows its
    // name and facts. It is an entity set with facts and no controls, so picking, the list on the
    // controller and the mark on the table are the ones entities already have (#279).
    let mut sets = Vec::new();
    for block in recipe.interaction.iter().filter(|b| b.block == "tap-info") {
        let Some(dataset) = block.data.as_deref().and_then(|d| recipe.data.iter().find(|r| r.id == d)).and_then(|r| r.dataset.clone())
        else {
            continue;
        };
        let props = &block.props;
        let text = |key: &str| props.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string);
        let facts: Vec<Value> = props.get("facts").and_then(Value::as_array).cloned().unwrap_or_default();
        let mut set = serde_json::json!({
            "id": block.id,
            "dataset": dataset,
            "key": text("key").unwrap_or_else(|| "#".into()),
            "controls": [],
            "facts": facts,
        });
        if let Some(label) = text("label") {
            set["label"] = label.into();
        }
        if let Some(name) = text("name") {
            set["name"] = name.into();
        }
        // A headline (#1045): one fact read big on the card, coloured as the look it is tapped on
        // colours the feature, so the badge matches the table.
        if let Some(headline) = props.get("headline").filter(|h| h.get("column").and_then(Value::as_str).is_some_and(|c| !c.is_empty())) {
            let mut headline = headline.clone();
            let look = block
                .on
                .as_deref()
                .and_then(|on| recipe.look.iter().find(|l| l.id == on))
                .or_else(|| recipe.look.iter().find(|l| l.data.is_some() && l.data == block.data));
            if let Some(colour) = look.and_then(|l| l.props.get("color")).filter(|_| headline.get("colour").is_none()) {
                headline["colour"] = colour.clone();
            }
            set["headline"] = headline;
        }
        // A log of layers from another dataset (#602): `log.data` names a recipe data entry.
        if let Some(log) = props.get("log").and_then(Value::as_object) {
            let dataset = log
                .get("data")
                .and_then(Value::as_str)
                .and_then(|d| recipe.data.iter().find(|r| r.id == d))
                .and_then(|r| r.dataset.clone());
            let column = |key: &str| log.get(key).and_then(Value::as_str).filter(|s| !s.is_empty());
            if let (Some(dataset), Some(key), Some(from), Some(to), Some(material)) =
                (dataset, column("key"), column("from"), column("to"), column("material"))
            {
                let mut out = serde_json::json!({ "dataset": dataset, "key": key, "from": from, "to": to, "material": material });
                for extra in ["note", "unit", "title"] {
                    if let Some(value) = column(extra) {
                        out[extra] = value.into();
                    }
                }
                set["log"] = out;
            }
        }
        if set["facts"].as_array().is_none_or(Vec::is_empty) {
            // Without facts the name alone is read; the set still needs something to show.
            set["facts"] = serde_json::json!([set["label"].as_str().unwrap_or("#")]);
        }
        sets.push(set);
    }
    if !sets.is_empty() {
        manifest["entities"] = Value::Array(sets);
    }
    // Through time (#95): the controller shows the year or date on show, and can pause the sweep
    // and put it at a moment: `time_play`, and `time_at` as a share of the span in %.
    if recipe.motion.iter().any(|m| m.block == "timeline") {
        let taken = |id: &str| recipe.controls.iter().any(|c| c.get("id").and_then(Value::as_str) == Some(id));
        // A timeline over things that start and end (#828): its period, for the Shows choice.
        let events = recipe
            .motion
            .iter()
            .filter(|m| m.block == "timeline")
            .find(|m| m.props.get("end_column").and_then(Value::as_str).is_some_and(|c| !c.is_empty()))
            .map(|m| m.props.get("period").and_then(Value::as_str).unwrap_or("next7").to_string());
        if let Some(controls) = manifest["controls"].as_array_mut() {
            if !taken("time_play") {
                let mut play =
                    serde_json::json!({ "id": "time_play", "type": "toggle", "label": "Play", "default": true, "tier": "primary" });
                // Over events the guide plays the time strip; a phone lists its own stretch instead (#921).
                if events.is_some() {
                    play["phone"] = Value::Bool(false);
                }
                controls.push(play);
            }
            if !taken("time_at") {
                // The slider reads the year or column it lands on (#408), and with a series of
                // columns it moves from one to the next rather than through every percent.
                let columns = recipe
                    .motion
                    .iter()
                    .filter(|m| m.block == "timeline")
                    .filter_map(|m| m.props.get("series").and_then(Value::as_array).map(Vec::len))
                    .max()
                    .unwrap_or(0);
                let step = if columns >= 2 { 100.0 / (columns - 1) as f64 } else { 1.0 };
                if events.is_some() {
                    // Things that start and end (#829): a time strip with items per hour, which
                    // the guide scrubs and visitors' phones only follow.
                    controls.push(serde_json::json!({
                        "id": "time_at", "type": "range", "label": "When", "min": 0, "max": 100, "step": 0.1, "default": 0, "unit": "%",
                        "shows": "time_label", "bars": "time_bars", "tier": "primary", "phone": false
                    }));
                } else {
                    controls.push(serde_json::json!({
                        "id": "time_at", "type": "range", "label": "When", "min": 0, "max": 100, "step": step, "default": 100, "unit": "%",
                        "shows": "time_label", "tier": "primary", "visibleWhen": { "time_play": false }
                    }));
                }
            }
            if let Some(period) = events.clone().filter(|_| !taken("time_period")) {
                // Show (#917): Now is live; each stretch plays at a pace that fits it.
                let mut options = vec![
                    serde_json::json!({ "value": "now", "label": "Now" }),
                    serde_json::json!({ "value": "tonight", "label": "Tonight" }),
                    serde_json::json!({ "value": "weekend", "label": "This weekend" }),
                    serde_json::json!({ "value": "next7", "label": "Next 7 days" }),
                ];
                // The layer's own period, when it is another (its dates, the next hours, everything).
                let own = match period.as_str() {
                    "tonight" | "weekend" | "next7" => None,
                    "custom" => Some("Its dates"),
                    "rolling" => Some("The next hours"),
                    "all" => Some("Everything"),
                    _ => None,
                };
                if let Some(label) = own {
                    options.push(serde_json::json!({ "value": period, "label": label }));
                }
                let default =
                    if own.is_some() || matches!(period.as_str(), "tonight" | "weekend" | "next7") { period } else { "next7".to_string() };
                controls.push(serde_json::json!({
                    "id": "time_period", "type": "select", "label": "Show", "default": default, "tier": "primary", "phone": false, "options": options
                }));
            }
            if events.is_some() && !taken("time_speed") {
                // The pace follows Show (#917); a Present step can still set one.
                controls.push(serde_json::json!({
                    "id": "time_speed", "type": "select", "label": "Pace", "default": 0, "tier": "state", "phone": false,
                    "options": [
                        { "value": 0, "label": "Fits the stretch" },
                        { "value": 1, "label": "Live" },
                        { "value": 900, "label": "15 min/s" },
                        { "value": 3600, "label": "1 h/s" },
                        { "value": 10800, "label": "3 h/s" }
                    ]
                }));
            }
        }
        if manifest["panels"].is_null() {
            let now = |id: &str, ribbon: bool| {
                serde_json::json!({ "id": id, "widget": "stat", "size": "tile", "title": "Now showing", "ribbon": ribbon,
                    "props": { "value": { "bind": "shared.time_label" } } })
            };
            let mut panels = vec![now("ribbon-time", true)];
            if events.is_none() {
                panels.insert(0, now("time", false));
            } else {
                // What is on (#832): how many at the play head (its time under the number), and by kind, for the TV.
                panels.push(serde_json::json!({ "id": "on-now", "widget": "stat", "size": "tile", "title": "On now",
                    "props": { "value": { "bind": "shared.on_total" }, "caption": { "bind": "shared.time_label" } } }));
                panels.push(serde_json::json!({ "id": "on-by-kind", "widget": "bars", "size": "wide", "title": "On now by kind",
                    "props": { "items": { "bind": "shared.on_groups" } } }));
            }
            manifest["panels"] = Value::Array(panels);
        }
    }
    // A network of flows (#280) plays its series on one shared play head that the controller
    // can pause and scrub: `network_play` and `network_at` (a share of the series, in %).
    if recipe.motion.iter().any(|m| m.block == "network") {
        let taken = |id: &str| recipe.controls.iter().any(|c| c.get("id").and_then(Value::as_str) == Some(id));
        // One play head (#969): beside a timeline (not over events) the network follows the
        // timeline's Play and When, so the controller shows one of each.
        let timelines: Vec<_> = recipe.motion.iter().filter(|m| m.block == "timeline").collect();
        let one_clock = !timelines.is_empty()
            && !timelines.iter().any(|m| m.props.get("end_column").and_then(Value::as_str).is_some_and(|c| !c.is_empty()));
        let mut extra = Vec::new();
        if !one_clock && !taken("network_play") {
            extra.push(serde_json::json!({ "id": "network_play", "type": "toggle", "label": "Play", "default": true, "tier": "primary" }));
        }
        if !one_clock && !taken("network_at") {
            extra.push(serde_json::json!({
                "id": "network_at", "type": "range", "label": "Time", "min": 0, "max": 100, "step": 1, "default": 0, "unit": "%", "shows": "network_time", "tier": "primary"
            }));
        }
        if let Some(controls) = manifest["controls"].as_array_mut() {
            controls.extend(extra);
        }
        // A series that announces changes (#338) puts its words on the controller, never on the table.
        let announces = recipe
            .motion
            .iter()
            .any(|m| m.block == "network" && m.props.get("note").and_then(Value::as_str).is_some_and(|n| !n.trim().is_empty()));
        if announces {
            let note = serde_json::json!({ "id": "network-note", "widget": "text", "size": "wide", "title": "What changed",
                "props": { "body": { "bind": "shared.network_note" } } });
            match manifest["panels"].as_array_mut() {
                Some(panels) if !panels.iter().any(|p| p["id"] == "network-note") => panels.push(note),
                None => manifest["panels"] = serde_json::json!([note]),
                _ => {}
            }
        }
    }
    manifest
}

/// The folder of a site that holds its own layer packages (#277).
pub const SITE_LAYERS: &str = "layers";
/// Where a site layer's built code is, inside its package. `mrstudio layer build` writes it.
pub const SITE_LAYER_MODULE: &str = "dist/index.js";
/// A plain package's hand-written ES module (#680): no build step and no Node. It reads the SDK
/// from `globalThis.MRStudio.sdk`. A built `dist/index.js` wins when both are there.
pub const PLAIN_LAYER_MODULE: &str = "index.js";

/// The module a site layer package runs, relative to its folder: built, else plain, else none.
pub fn layer_module(dir: &Path) -> Option<&'static str> {
    [SITE_LAYER_MODULE, PLAIN_LAYER_MODULE].into_iter().find(|m| dir.join(m).is_file())
}

/// `./layers/x` and `layers/x/` name the same folder.
fn same_path(a: &str, b: &str) -> bool {
    let tidy = |p: &str| p.trim_start_matches("./").trim_end_matches('/').to_string();
    tidy(a) == tidy(b)
}

/// The address a surface imports a site layer's code from: its built module under the site's
/// `/site` route, with the file's time so a rebuilt layer is not served from a browser's cache.
/// None when the package has not been built: its manifest still loads, and it draws nothing.
pub fn module_url(source: &str, dir: &Path) -> Option<String> {
    let module = layer_module(dir)?;
    let modified = std::fs::metadata(dir.join(module)).ok()?.modified().ok()?;
    let stamp = modified.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let path = source.trim_start_matches("./").trim_end_matches('/');
    Some(format!("/site/{path}/{module}?v={stamp}"))
}

/// The catalogue entry for a custom layer saved in the site.
pub fn custom_def(id: &str, recipe: &mrs_site::CustomLayer) -> anyhow::Result<LayerDef> {
    let mut def = LayerDef::parse(custom_manifest(id, recipe)).map_err(|e| anyhow!("custom layer '{id}': {e:#}"))?;
    def.source = format!("{}{id}", mrs_site::CUSTOM_PREFIX);
    Ok(def)
}

/// With `code` false the site's own layers are offered without their code (#506): each
/// manifest says `held`, and the table reports the layer as not running.
pub fn load_catalog(site: &Site, core_layers: &Path, code: bool) -> anyhow::Result<Vec<LayerDef>> {
    let mut defs: Vec<LayerDef> = Vec::new();
    let mut folders: Vec<_> = match std::fs::read_dir(core_layers) {
        Ok(entries) => entries.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.join("layer.json").is_file()).collect(),
        Err(e) => bail!("reading the layers folder {}: {e}", core_layers.display()),
    };
    folders.sort();
    for dir in folders {
        let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or_default().to_string();
        let used = site.uses().iter().any(|(used, _)| *used == name);
        let def = read_manifest(&dir).and_then(|def| {
            if def.id != name {
                bail!("{} declares id '{}', expected '{name}'", dir.display(), def.id);
            }
            Ok(def)
        });
        match def {
            Ok(def) => defs.push(def),
            Err(e) if used => return Err(e),
            Err(e) => tracing::warn!("layer '{name}' is left out of the palette: {e:#}"),
        }
    }
    // The site's custom layers: recipes that the runtime draws from the blocks they list.
    for id in site.manifest.layers.keys() {
        let Some(recipe) = site.manifest.recipe(id) else { continue };
        let recipe = &recipe;
        if defs.iter().any(|d| &d.id == id) {
            bail!("the custom layer '{id}' has the id of a core layer; give it another id");
        }
        defs.push(custom_def(id, recipe)?);
    }
    // The site's own layer packages (#277): those the scene uses, and every folder in `layers/`,
    // so the composer's palette offers them too. One that the scene does not use and that does
    // not load is left out with a warning, as a core layer is.
    let mut site_layers: Vec<(String, bool)> =
        site.uses().iter().filter(|(used, _)| used.starts_with('.')).map(|(used, _)| (used.to_string(), true)).collect();
    if let Ok(entries) = std::fs::read_dir(site.dir.join(SITE_LAYERS)) {
        let mut found: Vec<String> = entries
            .filter_map(|e| e.ok())
            .filter(|e| e.path().join("layer.json").is_file())
            .filter_map(|e| e.file_name().to_str().map(|name| format!("./{SITE_LAYERS}/{name}")))
            .collect();
        found.sort();
        for used in found {
            if !site_layers.iter().any(|(known, _)| same_path(known, &used)) {
                site_layers.push((used, false));
            }
        }
    }
    for (used, in_scene) in &site_layers {
        if defs.iter().any(|d| same_path(&d.source, used)) {
            continue;
        }
        let def = site.resolve(used).ok_or_else(|| anyhow!("layer path '{used}' leaves the site folder")).and_then(|dir| {
            let mut def = read_manifest(&dir)?;
            if defs.iter().any(|d| d.id == def.id) {
                bail!("{} declares id '{}', which another layer already uses", dir.display(), def.id);
            }
            def.source = used.to_string();
            if let Some(needs) = def.manifest["requires"]["app"].as_str().filter(|v| mrs_site::version::is_newer(v)) {
                // Built for a newer MR Studio (#509): listed without its code, and it says so.
                def.manifest["needs_app"] = Value::String(mrs_site::version::short(needs));
                def.manifest["this_app"] = Value::String(mrs_site::version::short(mrs_site::version::THIS));
            } else if let Some(module) = module_url(used, &dir) {
                if code {
                    def.manifest["module"] = Value::String(module);
                } else {
                    def.manifest["held"] = Value::Bool(true);
                }
            }
            Ok(def)
        });
        match def {
            Ok(def) => defs.push(def),
            Err(e) if *in_scene => return Err(e),
            Err(e) => tracing::warn!("site layer '{used}' is left out of the palette: {e:#}"),
        }
    }
    for (used, _) in site.uses() {
        if used.starts_with('.') {
            continue;
        } else if !defs.iter().any(|d| d.source == used) {
            bail!("site.json uses layer '{used}', which is not in {}", core_layers.display());
        }
    }
    // A layer the site uses should find the datasets it requires. A table that lacks one still
    // opens: the layer shows nothing, and the editor offers to bring the data in. (Adding such a
    // layer is refused in the scene instead.)
    let data = site.data();
    for (used, _) in site.uses() {
        let Some(def) = defs.iter().find(|d| d.source == used) else { continue };
        if let Some(known) = def.missing_known(&data) {
            tracing::warn!("layer '{}' needs {}, which this site does not have yet", def.id, known.words());
        }
        // A layer that calls a service the site does not declare (#278) still starts; its calls are refused.
        for wanted in def.manifest["requires"]["services"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
            let wanted = wanted.as_str().unwrap_or_default();
            if !site.manifest.services.iter().any(|s| s.id == wanted) {
                tracing::warn!("layer '{}' needs the service '{wanted}', which this site does not have under \"services\"", def.id);
            }
        }
    }
    Ok(defs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn def() -> LayerDef {
        LayerDef::parse(json!({
            "api": 1, "id": "t", "name": "T",
            "controls": [
                { "id": "hour", "type": "range", "label": "Hour", "min": 0, "max": 24, "step": 0.25, "default": 12, "phone": true },
                { "id": "mode", "type": "select", "label": "Mode", "default": "a", "options": [{ "value": "a", "label": "A" }, { "value": "b", "label": "B" }] },
                { "id": "on", "type": "toggle", "label": "On", "default": false },
                { "id": "date", "type": "date", "label": "Date", "default": "2026-06-21" },
                { "id": "go", "type": "action", "label": "Go" }
            ]
        }))
        .unwrap()
    }

    #[test]
    fn phones_get_primary_controls_unless_told_otherwise() {
        let def = LayerDef::parse(json!({
            "api": 1, "id": "t", "name": "T", "phone_switch": false,
            "controls": [
                { "id": "a", "type": "toggle", "label": "A", "default": false, "tier": "primary" },
                { "id": "b", "type": "toggle", "label": "B", "default": false, "tier": "primary", "phone": false },
                { "id": "c", "type": "toggle", "label": "C", "default": false, "tier": "more", "phone": true },
                { "id": "d", "type": "toggle", "label": "D", "default": false }
            ]
        }))
        .unwrap();
        let phone: Vec<bool> = def.controls.iter().map(|c| c.phone).collect();
        assert_eq!(phone, [true, false, true, false]);
        assert!(!def.phone_switch);
        assert!(
            super::LayerDef::parse(json!({ "api": 1, "id": "u", "name": "U" })).unwrap().phone_switch,
            "phones may switch it by default"
        );
    }

    fn patch(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn clamps_snaps_and_rejects() {
        let d = def();
        assert_eq!(d.defaults().len(), 4);
        assert_eq!(d.validate(&patch(json!({ "hour": 30 })), false).unwrap()["hour"], json!(24.0));
        assert_eq!(d.validate(&patch(json!({ "hour": 7.6 })), false).unwrap()["hour"], json!(7.5));
        assert!(d.validate(&patch(json!({ "hour": "7" })), false).is_err());
        assert!(d.validate(&patch(json!({ "mode": "c" })), false).is_err());
        assert!(d.validate(&patch(json!({ "nope": 1 })), false).is_err());
        assert!(d.validate(&patch(json!({ "go": true })), false).is_err());
        assert!(d.validate(&patch(json!({ "date": "21 June" })), false).is_err());
        assert!(d.validate(&patch(json!({ "date": "2026-12-01" })), false).is_ok());
    }

    #[test]
    fn a_period_is_a_real_year_month_day_or_hour_kept_in_bounds() {
        let d = LayerDef::parse(json!({
            "api": 1, "id": "t", "name": "T",
            "controls": [
                { "id": "month", "type": "period", "unit": "month", "label": "Month", "default": "2024-03", "min": "2023-01", "max": "2024-12" },
                { "id": "hour", "type": "period", "unit": "hour", "label": "Hour", "default": "2024-02-29T23" }
            ]
        }))
        .unwrap();
        let month = |v: Value| d.validate(&patch(json!({ "month": v })), false).map(|p| p["month"].clone());
        assert_eq!(month(json!("2024-06")).unwrap(), json!("2024-06"));
        assert_eq!(month(json!("2030-01")).unwrap(), json!("2024-12"), "kept to max");
        assert_eq!(month(json!("2019-05")).unwrap(), json!("2023-01"), "kept to min");
        assert!(month(json!("2024-13")).is_err());
        assert!(month(json!("2024-03-01")).is_err(), "a day is not a month");
        assert!(d.validate(&patch(json!({ "hour": "2023-02-29T10" })), false).is_err(), "2023 has no 29 February");
        assert!(d.validate(&patch(json!({ "hour": "2024-02-29T24" })), false).is_err());
        let bad = |c: Value| LayerDef::parse(json!({ "api": 1, "id": "t", "name": "T", "controls": [c] })).is_err();
        assert!(bad(json!({ "id": "p", "type": "period", "label": "P", "default": "2024" })), "a unit is needed");
        assert!(bad(json!({ "id": "p", "type": "period", "unit": "week", "label": "P", "default": "2024" })));
        assert!(bad(json!({ "id": "p", "type": "period", "unit": "year", "label": "P", "default": "2024", "min": "2025", "max": "2020" })));
    }

    #[test]
    fn phones_only_change_phone_controls() {
        let d = def();
        assert!(d.validate(&patch(json!({ "hour": 9 })), true).is_ok());
        assert!(d.validate(&patch(json!({ "mode": "b" })), true).is_err());
    }

    #[test]
    fn every_core_layer_speaks_swedish() {
        let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let site = Site::load(repo.join("sites/sample")).unwrap();
        let catalog = load_catalog(&site, &repo.join("packages/layers"), true).unwrap();
        for def in catalog.iter().filter(|d| !d.source.starts_with(mrs_site::CUSTOM_PREFIX)) {
            let words = &def.manifest["locales"]["sv"];
            let name = def.manifest["name"].as_str().unwrap();
            assert!(words[name].is_string(), "{} has no Swedish name", def.id);
            // Every control's label and choices have a translation (#80).
            for control in def.manifest["controls"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
                let label = control["label"].as_str().unwrap_or_default();
                assert!(words[label].is_string(), "{}: '{label}' has no Swedish", def.id);
                for option in control["options"].as_array().map(Vec::as_slice).unwrap_or(&[]) {
                    let text = option["label"].as_str().unwrap_or_default();
                    assert!(text.ends_with("m/s") || words[text].is_string(), "{}: '{text}' has no Swedish", def.id);
                }
            }
        }
        let sunlight = catalog.iter().find(|d| d.id == "sunlight").unwrap();
        assert_eq!(sunlight.manifest["locales"]["sv"]["Sunlight"], "Solljus");
    }

    #[test]
    fn a_table_missing_a_layers_data_still_opens() {
        let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let mut site = Site::load(repo.join("sites/sample")).unwrap();
        assert!(site.manifest.layers.values().any(|l| l.package.as_deref() == Some("cars")));
        let catalog = load_catalog(&site, &repo.join("packages/layers"), true).unwrap();
        // Traffic needs streets; without them the table opens, and Traffic says what it lacks.
        site.manifest.data.remove("streets");
        let data = site.data();
        assert!(load_catalog(&site, &repo.join("packages/layers"), true).is_ok());
        let cars = catalog.iter().find(|d| d.id == "cars").unwrap();
        assert_eq!(cars.missing_known(&data), Some(KnownKind::Streets));
        // A layer that draws an analysis needs what the analysis needs.
        let coolpaths = catalog.iter().find(|d| d.id == "coolpaths").unwrap();
        assert_eq!(coolpaths.needs[&KnownKind::Buildings], vec!["height".to_string()]);
        assert!(coolpaths.needs.contains_key(&KnownKind::Walkways));
        assert!(LayerDef::parse(json!({ "api": 1, "id": "t", "requires": { "data": ["streets"] } }))
            .unwrap_err()
            .to_string()
            .contains("needs"));
        assert!(LayerDef::parse(json!({ "api": 1, "id": "t", "analysis": "rainbow" })).is_err());
        assert!(LayerDef::parse(json!({ "api": 1, "id": "t", "needs": { "roads": [] } })).is_err());
    }

    #[test]
    fn site_layers_are_found_and_carry_their_built_module() {
        let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let tmp = std::env::temp_dir().join(format!("mrs-site-layers-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let package = |name: &str, manifest: Value| {
            let dir = tmp.join(SITE_LAYERS).join(name);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("layer.json"), manifest.to_string()).unwrap();
            dir
        };
        let built = package("rings", json!({ "api": 1, "id": "rings", "name": "Rings" }));
        std::fs::create_dir_all(built.join("dist")).unwrap();
        std::fs::write(built.join(SITE_LAYER_MODULE), "export default {}").unwrap();
        package("unbuilt", json!({ "api": 1, "id": "unbuilt", "name": "Unbuilt" }));
        // A plain package (#680): a hand-written index.js, no build.
        let plain = package("plain", json!({ "api": 1, "id": "plain", "name": "Plain" }));
        std::fs::write(plain.join(PLAIN_LAYER_MODULE), "export default {}").unwrap();
        // Broken and not in the scene: left out of the palette, the table still opens.
        package("broken", json!({ "api": 9, "id": "broken" }));
        // The sample site, looked for in another folder: only its layers come from there.
        let mut site = Site::load(repo.join("sites/sample")).unwrap();
        site.dir = tmp.clone();
        let catalog = load_catalog(&site, &repo.join("packages/layers"), true).unwrap();
        let rings = catalog.iter().find(|d| d.id == "rings").unwrap();
        assert_eq!(rings.source, "./layers/rings");
        let module = rings.manifest["module"].as_str().unwrap();
        assert!(module.starts_with("/site/layers/rings/dist/index.js?v="), "{module}");
        let plain = catalog.iter().find(|d| d.id == "plain").unwrap();
        assert!(plain.manifest["module"].as_str().unwrap().starts_with("/site/layers/plain/index.js?v="));
        let unbuilt = catalog.iter().find(|d| d.id == "unbuilt").unwrap();
        assert!(unbuilt.manifest.get("module").is_none());
        assert!(!catalog.iter().any(|d| d.id == "broken"));
        // A table opened without its programs (#506): the layer is offered, its code is not.
        let held = load_catalog(&site, &repo.join("packages/layers"), false).unwrap();
        let rings = held.iter().find(|d| d.id == "rings").unwrap();
        assert!(rings.manifest.get("module").is_none());
        assert_eq!(rings.manifest["held"], true);
        assert!(held.iter().find(|d| d.id == "unbuilt").unwrap().manifest.get("held").is_none());
        // Built for a newer MR Studio (#509): offered without its code, with the version it needs.
        let later = package("later", json!({ "api": 1, "id": "later", "name": "Later", "requires": { "app": ">=999.4" } }));
        std::fs::create_dir_all(later.join("dist")).unwrap();
        std::fs::write(later.join(SITE_LAYER_MODULE), "export default {}").unwrap();
        let catalog = load_catalog(&site, &repo.join("packages/layers"), true).unwrap();
        let later = catalog.iter().find(|d| d.id == "later").unwrap();
        assert!(later.manifest.get("module").is_none());
        assert_eq!(later.manifest["needs_app"], "999.4");
        assert!(LayerDef::parse(json!({ "api": 1, "id": "t", "requires": { "app": "soon" } })).is_err());
        assert!(LayerDef::parse(json!({ "api": 1, "id": "t", "requires": { "app": ">=0.1" } })).is_ok());
        // In the scene, named either way, it is the same layer, listed once.
        let package_layer = |path: &str| mrs_site::model::Layer { package: Some(path.into()), ..Default::default() };
        site.manifest.layers.insert("rings".into(), package_layer("./layers/rings"));
        site.manifest.top.push(mrs_site::model::TopItem::new("rings"));
        let catalog = load_catalog(&site, &repo.join("packages/layers"), true).unwrap();
        assert_eq!(catalog.iter().filter(|d| d.id == "rings").count(), 1);
        // A broken layer the scene uses stops the table, with the reason.
        site.manifest.layers.insert("broken".into(), package_layer("./layers/broken"));
        site.manifest.top.push(mrs_site::model::TopItem::new("broken"));
        assert!(load_catalog(&site, &repo.join("packages/layers"), true).is_err());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    fn with_entities() -> LayerDef {
        LayerDef::parse(json!({
            "api": 1, "id": "e", "name": "E",
            "entities": [{ "id": "members", "dataset": "buildings", "key": "id", "controls": [
                { "id": "in", "type": "toggle", "label": "In", "default": false, "phone": true },
                { "id": "pv", "type": "range", "label": "PV", "min": 0, "max": 80, "step": 5, "default": 0 }
            ] }]
        }))
        .unwrap()
    }

    #[test]
    fn entity_values_are_checked_and_only_changes_kept() {
        let d = with_entities();
        assert!(d.defaults().is_empty(), "no entity has values of its own yet");
        let clean =
            d.validate(&patch(json!({ "entities": { "members": { "3": { "pv": 33, "in": false }, "4": { "pv": 0 } } } })), false).unwrap();
        // Snapped like a layer control; defaults are dropped, and an entity left with none goes.
        assert_eq!(clean["entities"], json!({ "members": { "3": { "pv": 35.0 } } }));
        assert!(d.validate(&patch(json!({ "entities": { "other": {} } })), false).is_err());
        assert!(d.validate(&patch(json!({ "entities": { "members": { "3": { "nope": 1 } } } })), false).is_err());
        assert!(d.validate(&patch(json!({ "entities": { "members": { "": { "pv": 5 } } } })), false).is_err());
        assert!(d.validate(&patch(json!({ "entities": {} })), true).is_err(), "phones go one entity at a time");
        let set = d.entity_set("members").unwrap();
        assert!(set.validate(&patch(json!({ "in": true })), true).is_ok());
        assert!(set.validate(&patch(json!({ "pv": 10 })), true).is_err());
    }

    #[test]
    fn bad_entity_sets_are_refused() {
        let layer = |sets: Value| LayerDef::parse(json!({ "api": 1, "id": "e", "name": "E", "entities": sets }));
        let toggle = json!({ "id": "in", "type": "toggle", "label": "In", "default": false });
        assert!(layer(json!([{ "id": "a", "dataset": "b", "key": "id", "controls": [toggle] }])).is_ok());
        assert!(layer(json!([{ "id": "a", "dataset": "b", "key": "id", "controls": [] }])).is_err());
        assert!(layer(json!([{ "id": "a", "key": "id", "controls": [toggle] }])).is_err());
        assert!(layer(json!([{ "id": "a", "dataset": "b", "key": "id", "controls": [{ "id": "go", "type": "action", "label": "Go" }] }]))
            .is_err());
        assert!(layer(json!([{ "id": "a", "dataset": "b", "key": "id", "controls": [toggle] }, { "id": "a", "dataset": "b", "key": "id", "controls": [toggle] }])).is_err());
    }

    #[test]
    fn named_actions_and_a_custom_stage_are_checked() {
        let layer = |extra: Value| {
            let mut m = json!({ "api": 1, "id": "s", "name": "S", "controls": [{ "id": "go", "type": "action", "label": "Go" }] });
            m.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            LayerDef::parse(m)
        };
        assert_eq!(layer(json!({ "stage": "custom", "actions": [{ "id": "travel" }] })).unwrap().actions, vec!["travel"]);
        assert!(layer(json!({ "stage": "big" })).is_err());
        // A layout of panels (#357).
        assert!(layer(json!({ "stage": { "panels": [{ "id": "map", "widget": "map", "size": "block" }] } })).is_ok());
        assert!(layer(json!({ "stage": { "panels": [] } })).is_err());
        assert!(layer(json!({ "stage": { "map": { "entities": "zones" } } })).is_ok());
        assert!(layer(json!({ "stage": { "map": "yes" } })).is_err());
        let five: Vec<Value> = (0..5).map(|i| json!({ "id": format!("p{i}"), "widget": "stat", "size": "chip" })).collect();
        assert!(layer(json!({ "stage": { "map": {}, "panels": five } })).is_err());
        assert!(layer(json!({ "stage": { "panels": [{ "id": "a", "widget": "map" }, { "id": "a", "widget": "stat" }] } })).is_err());
        assert!(layer(json!({ "stage": { "panels": [{ "id": "a" }] } })).is_err());
        assert!(layer(json!({ "stage": { "panels": [{ "id": "a", "widget": "map" }], "controls": "yes" } })).is_err());
        assert!(layer(json!({ "actions": [{ "id": "go" }] })).is_err(), "already an action control");
        assert!(layer(json!({ "actions": [{ "label": "No id" }] })).is_err());
    }

    #[test]
    fn sound_voices_are_checked() {
        let layer = |extra: Value| {
            let mut m = json!({ "api": 1, "id": "t" });
            m.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            LayerDef::parse(m)
        };
        assert!(layer(json!({ "sound": [{ "id": "grid", "kind": "noise" }, { "id": "hum", "kind": "hum" }] })).is_ok());
        assert!(layer(json!({ "sound": { "id": "grid" } })).is_err());
        assert!(layer(json!({ "sound": [{ "id": "a", "kind": "drum" }] })).is_err());
        assert!(layer(json!({ "sound": [{ "id": "a", "kind": "tone" }, { "id": "a", "kind": "hum" }] })).is_err());
        let five: Vec<Value> = (0..5).map(|i| json!({ "id": format!("v{i}"), "kind": "tone" })).collect();
        assert!(layer(json!({ "sound": five })).is_err());
    }

    #[test]
    fn bad_manifests_are_refused() {
        assert!(LayerDef::parse(json!({ "api": 2, "id": "t" })).is_err());
        assert!(LayerDef::parse(json!({ "api": 1, "id": "t", "category": "ambient" })).is_ok());
        assert!(LayerDef::parse(json!({ "api": 1, "id": "t", "category": "misc" })).is_err());
        assert!(LayerDef::parse(json!({ "api": 1, "id": "Bad Id" })).is_err());
        assert!(LayerDef::parse(json!({ "api": 1, "id": "t", "tools": [{ "id": "x", "type": "circle" }] })).is_err());
        let ok = LayerDef::parse(json!({ "api": 1, "id": "t", "tools": [{ "id": "x", "type": "line" }] })).unwrap();
        assert_eq!(ok.tool("x").unwrap().kind, ToolKind::Line);
        assert!(LayerDef::parse(
            json!({ "api": 1, "id": "t", "controls": [{ "id": "x", "type": "range", "min": 1, "max": 1, "default": 1 }] })
        )
        .is_err());
        assert!(LayerDef::parse(
            json!({ "api": 1, "id": "t", "controls": [{ "id": "x", "type": "select", "options": [{ "value": "a" }], "default": "b" }] })
        )
        .is_err());
        // A dialog (#644) holds the layer's own controls and actions only.
        let with = |dialog: Value| {
            LayerDef::parse(
                json!({ "api": 1, "id": "t", "controls": [{ "id": "x", "type": "toggle", "default": true }], "actions": [{ "id": "go" }], "dialogs": [dialog] }),
            )
        };
        assert!(with(json!({ "id": "d", "label": "Design", "controls": ["x"], "actions": ["go"] })).is_ok());
        assert!(with(json!({ "id": "d", "label": "Design", "controls": ["y"] })).is_err());
        assert!(with(json!({ "id": "d", "label": "Design", "actions": ["stop"] })).is_err());
        assert!(with(json!({ "id": "d", "controls": ["x"] })).is_err());
    }

    #[test]
    fn custom_layers_with_sounds_can_be_played_on_demand() {
        let recipe: mrs_site::CustomLayer = serde_json::from_value(json!({
            "name": "Birds",
            "data": [{ "id": "birds", "dataset": "birds" }],
            "look": [{ "id": "dots", "block": "points", "data": "birds" }],
            "motion": [{ "id": "dots-sound", "block": "sound", "on": "dots", "props": { "column": "sound" } }]
        }))
        .unwrap();
        let def = custom_def("birds", &recipe).unwrap();
        assert_eq!(def.tool("sound").unwrap().kind, ToolKind::Point);
        assert_eq!(def.validate(&patch(json!({ "play": "Blackbird" })), false).unwrap()["play"], json!("Blackbird"));
        let silent: mrs_site::CustomLayer = serde_json::from_value(json!({ "name": "Dots" })).unwrap();
        let def = custom_def("dots", &silent).unwrap();
        assert!(def.tool("sound").is_none());
        assert!(def.validate(&patch(json!({ "play": "x" })), false).is_err());
    }

    #[test]
    fn custom_layers_through_time_can_be_held_and_say_when() {
        let recipe: mrs_site::CustomLayer = serde_json::from_value(json!({
            "name": "Growth",
            "data": [{ "id": "data", "dataset": "zones" }],
            "look": [{ "id": "look", "block": "fill", "data": "data" }],
            "motion": [{ "id": "look-timeline", "block": "timeline", "on": "look", "props": { "series": ["pop_2000", "pop_2010", "pop_2020"] } }]
        }))
        .unwrap();
        let def = custom_def("growth", &recipe).unwrap();
        // Three columns: the slider stops at 0, 50 and 100 % and reads the year it lands on (#408).
        let checked = def.validate(&patch(json!({ "time_play": false, "time_at": 30 })), false).unwrap();
        assert_eq!(checked["time_at"], json!(50.0));
        let at = def.manifest["controls"].as_array().unwrap().iter().find(|c| c["id"] == "time_at").unwrap();
        assert_eq!(at["shows"], json!("time_label"));
        assert_eq!(def.manifest["panels"][0]["props"]["value"]["bind"], json!("shared.time_label"));
        let plain: mrs_site::CustomLayer = serde_json::from_value(json!({ "name": "Dots" })).unwrap();
        assert!(custom_def("dots", &plain).unwrap().validate(&patch(json!({ "time_at": 1 })), false).is_err());
        // Things that start and end (#829): a time strip the guide scrubs, the period and the pace.
        let events: mrs_site::CustomLayer = serde_json::from_value(json!({
            "name": "Events",
            "data": [{ "id": "data", "dataset": "events" }],
            "look": [{ "id": "look", "block": "points", "data": "data" }],
            "motion": [{ "id": "t", "block": "timeline", "on": "look", "props": { "column": "start", "end_column": "end", "period": "custom" } }]
        }))
        .unwrap();
        let def = custom_def("events", &events).unwrap();
        let control = |id: &str| def.manifest["controls"].as_array().unwrap().iter().find(|c| c["id"] == id).unwrap().clone();
        assert_eq!(control("time_at")["bars"], json!("time_bars"));
        assert_eq!(control("time_at")["phone"], json!(false));
        assert_eq!(control("time_play")["phone"], json!(false), "a phone lists its own stretch instead (#921)");
        assert_eq!(control("time_period")["default"], json!("custom"));
        // What is on (#832): the TV's count and its split by kind.
        let panels = def.manifest["panels"].as_array().unwrap();
        assert!(panels.iter().any(|p| p["props"]["value"]["bind"] == json!("shared.on_total")));
        assert!(panels.iter().any(|p| p["widget"] == json!("bars") && p["props"]["items"]["bind"] == json!("shared.on_groups")));
        // Show (#917): Now, three stretches and the layer's own dates; the pace follows it.
        assert_eq!(control("time_period")["options"].as_array().unwrap().len(), 5);
        assert_eq!(control("time_period")["options"][0]["value"], json!("now"));
        assert_eq!(control("time_speed")["tier"], json!("state"));
        assert_eq!(control("time_speed")["default"], json!(0));
        let checked = def.validate(&patch(json!({ "time_period": "weekend", "time_speed": 3600, "time_at": 12.5 })), false).unwrap();
        assert_eq!(checked["time_at"], json!(12.5));
        assert!(def.validate(&patch(json!({ "time_at": 40 })), true).is_err(), "a visitor's phone only follows");
    }

    #[test]
    fn custom_layers_tap_to_read() {
        let recipe: mrs_site::CustomLayer = serde_json::from_value(json!({
            "name": "Zones",
            "data": [{ "id": "data", "dataset": "zones" }, { "id": "file", "path": "data/x.geojson" }],
            "look": [{ "id": "look", "block": "fill", "data": "data" }, { "id": "look-2", "block": "fill", "data": "file" }],
            "interaction": [
                { "id": "tap", "block": "tap-info", "data": "data", "props": { "label": "name", "facts": ["use", "population"], "name": "Zone" } },
                { "id": "tap-2", "block": "tap-info", "data": "file" }
            ]
        }))
        .unwrap();
        let def = custom_def("zones", &recipe).unwrap();
        // Only a named dataset can be picked: entities load by dataset name.
        assert_eq!(def.entity_sets.len(), 1);
        let set = &def.manifest["entities"][0];
        assert_eq!(set["dataset"], json!("zones"));
        assert_eq!(set["key"], json!("#"));
        assert_eq!(set["label"], json!("name"));
        assert_eq!(set["facts"], json!(["use", "population"]));
        assert_eq!(set["name"], json!("Zone"));
        // A headline (#1045) takes the colour of the look it is tapped on; compare rides on its fact.
        let epc: mrs_site::CustomLayer = serde_json::from_value(json!({
            "name": "EPC",
            "data": [{ "id": "epc", "dataset": "epc" }],
            "look": [{ "id": "fill", "block": "fill", "data": "epc", "props": { "color": { "by": "energy_class", "kind": "category", "scheme": "epc" } } }],
            "interaction": [{ "id": "tap", "block": "tap-info", "data": "epc", "on": "fill", "props": {
                "headline": { "column": "energy_class", "label": "Energy class" },
                "facts": [{ "column": "energy_performance", "unit": "kWh/m²", "compare": true }] } }]
        }))
        .unwrap();
        let set = &custom_def("epc", &epc).unwrap().manifest["entities"][0];
        assert_eq!(set["headline"]["colour"]["scheme"], json!("epc"));
        assert_eq!(set["facts"][0]["compare"], json!(true));
        // A log of layers from another dataset (#602) names that dataset, not the recipe's data id.
        let wells: mrs_site::CustomLayer = serde_json::from_value(json!({
            "name": "Wells",
            "data": [{ "id": "wells", "dataset": "wells" }, { "id": "logs", "dataset": "well-logs" }],
            "look": [{ "id": "dots", "block": "points", "data": "wells" }],
            "interaction": [{ "id": "tap", "block": "tap-info", "data": "wells", "props": { "key": "ID",
                "log": { "data": "logs", "key": "ID", "from": "top", "to": "bottom", "material": "what", "note": "" } } }]
        }))
        .unwrap();
        let set = &custom_def("wells", &wells).unwrap().manifest["entities"][0];
        assert_eq!(set["log"], json!({ "dataset": "well-logs", "key": "ID", "from": "top", "to": "bottom", "material": "what" }));
        // A set with neither controls nor facts is still refused in layer.json.
        let bare = json!({ "api": LAYER_API, "id": "x", "name": "X", "entities": [{ "id": "s", "dataset": "d", "key": "id" }] });
        assert!(LayerDef::parse(bare).is_err());
    }

    #[test]
    fn custom_networks_can_be_paused_and_scrubbed() {
        let recipe: mrs_site::CustomLayer = serde_json::from_value(json!({
            "name": "Energy",
            "data": [{ "id": "nodes", "dataset": "nodes" }],
            "look": [{ "id": "dots", "block": "points", "data": "nodes" }],
            "motion": [{ "id": "dots-network", "block": "network", "on": "dots", "props": { "links": "links" } }]
        }))
        .unwrap();
        let def = custom_def("energy", &recipe).unwrap();
        let checked = def.validate(&patch(json!({ "network_at": 40, "network_play": false })), false).unwrap();
        assert_eq!(checked["network_at"], json!(40.0));
        assert_eq!(checked["network_play"], json!(false));
        assert_eq!(def.validate(&patch(json!({ "network_at": 140 })), false).unwrap()["network_at"], json!(100.0));
        // The Time slider reads the step's own time, which the layer publishes (#338).
        let time = def.manifest["controls"].as_array().unwrap().iter().find(|c| c["id"] == "network_at").unwrap();
        assert_eq!(time["shows"], json!("network_time"));
        let plain: mrs_site::CustomLayer = serde_json::from_value(json!({ "name": "Dots" })).unwrap();
        assert!(custom_def("dots", &plain).unwrap().validate(&patch(json!({ "network_at": 1 })), false).is_err());
        // Only a network that announces changes gets the controller's words for them (#338).
        assert!(def.manifest["panels"].as_array().is_none_or(|p| !p.iter().any(|p| p["id"] == "network-note")));
        let mut announcing = recipe.clone();
        announcing.motion[0].props.insert("note".into(), json!("note"));
        let def = custom_def("energy", &announcing).unwrap();
        let panel = def.manifest["panels"].as_array().unwrap().iter().find(|p| p["id"] == "network-note").unwrap();
        assert_eq!(panel["props"]["body"]["bind"], json!("shared.network_note"));
    }

    #[test]
    fn a_network_beside_a_timeline_has_one_play_and_time() {
        // #969: buildings shaded by the hour and the flows between them share one play head.
        let recipe: mrs_site::CustomLayer = serde_json::from_value(json!({
            "name": "Energy",
            "data": [{ "id": "nodes", "dataset": "nodes" }, { "id": "roofs", "dataset": "roofs" }],
            "look": [{ "id": "dots", "block": "points", "data": "nodes" }, { "id": "roofs", "block": "fill", "data": "roofs" }],
            "motion": [
                { "id": "dots-network", "block": "network", "on": "dots", "props": { "links": "links" } },
                { "id": "roofs-time", "block": "timeline", "on": "roofs", "props": { "series": ["h0", "h1", "h2"] } }
            ]
        }))
        .unwrap();
        let def = custom_def("energy", &recipe).unwrap();
        let ids: Vec<&str> = def.manifest["controls"].as_array().unwrap().iter().filter_map(|c| c["id"].as_str()).collect();
        assert!(ids.contains(&"time_play") && ids.contains(&"time_at"), "{ids:?}");
        assert!(!ids.contains(&"network_play") && !ids.contains(&"network_at"), "{ids:?}");
        // Over events the timeline keeps its own strip, so the network keeps its own play head.
        let mut events = recipe.clone();
        events.motion[1].props.insert("end_column".into(), json!("end"));
        let def = custom_def("energy", &events).unwrap();
        assert!(def.manifest["controls"].as_array().unwrap().iter().any(|c| c["id"] == "network_play"));
    }
}
