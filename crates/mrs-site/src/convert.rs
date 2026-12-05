//! `mrstudio convert`: turns a table written for an older site format into format 4.
//!
//! The host reads format 4 only and refuses anything older with a message that names this
//! command (`check_format`). Converting is a separate step, never part of loading. It runs the
//! old steps up to format 3, then `document` turns the format 3 scene (a list of instances with
//! buttons, items and steps, and recipes under `custom`) into the things of the authoring model
//! (docs/authoring-model.md): data, layers, groups, Base, At rest, the controller's list and
//! labels. The original is kept beside the table as `site.format-<n>.json`.
//!
//! This file reads format 3, so it names format 3's words; scripts/retired-words.json allows it.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde::Serialize;
use serde_json::{Map, Value};

use crate::model::{Card, Data, DataSource, Group, GroupKind, KnownKind, Label, Layer, Member, Place, TopItem};
use crate::{
    CustomLayer, LayerButton, LayerItem, LayerRef, RecipeBlock, RecipeData, SequenceStep, SiteError, StepMode, CUSTOM_PREFIX, FORMAT,
};

/// Says why a table cannot be read, unless it is format 4.
pub fn check_format(document: &Value) -> Result<(), String> {
    let format = document.get("format").and_then(Value::as_u64).ok_or("site.json needs a whole number as \"format\"")?;
    match format {
        f if f == FORMAT as u64 => Ok(()),
        f if f > FORMAT as u64 => Err(format!(
            "this table was saved by a newer MR Studio (site format {f}); this version reads format {FORMAT}. Update MR Studio to open it."
        )),
        f => Err(format!(
            "this table is in site format {f}, and MR Studio reads format {FORMAT} only. Convert it once with: mrstudio convert <table folder>"
        )),
    }
}

/// Where a layer package says it belongs (`category` in layer.json: `base`, `ambient`…), by `use`.
pub type Category<'a> = &'a dyn Fn(&str) -> Option<String>;

/// The categories of the core layers in `core` and the table's own packages.
pub fn categories(core: Option<&Path>, site: &Path) -> impl Fn(&str) -> Option<String> {
    let core = core.map(Path::to_path_buf);
    let site = site.to_path_buf();
    move |used: &str| {
        let file = if used.starts_with('.') { site.join(used).join("layer.json") } else { core.as_ref()?.join(used).join("layer.json") };
        let text = std::fs::read_to_string(file).ok()?;
        let manifest: Value = serde_json::from_str(&text).ok()?;
        manifest["category"].as_str().map(str::to_string)
    }
}

/// What converting did.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Report {
    pub from: u32,
    /// Lines for the person whose table it is: what moved where, and what was copied.
    pub notes: Vec<String>,
}

/// Converts the `site.json` of a table folder on disk, keeping the original beside it.
/// `Ok(None)` when it is format 4 already, and then nothing is written.
pub fn site(dir: &Path, category: Category) -> Result<Option<Report>, SiteError> {
    let path = dir.join("site.json");
    let io = |source| SiteError::Io { path: path.clone(), source };
    let text = std::fs::read_to_string(&path).map_err(io)?;
    let parse = |message: String| SiteError::Parse { path: path.clone(), message };
    let mut doc: Value = serde_json::from_str(&text).map_err(|e| parse(e.to_string()))?;
    let Some(report) = document(&mut doc, category).map_err(parse)? else { return Ok(None) };
    let backup = dir.join(format!("site.format-{}.json", report.from));
    if !backup.exists() {
        crate::files::replace(&backup, &text).map_err(|source| SiteError::Io { path: backup.clone(), source })?;
    }
    let written = serde_json::to_string_pretty(&doc).map_err(|e| parse(e.to_string()))? + "\n";
    // In one step (#515): a crash half way leaves the table as it was.
    crate::files::replace(&path, written).map_err(io)?;
    Ok(Some(report))
}

/// Converts a parsed `site.json` to format 4 in place. `Ok(None)` when it already is.
pub fn document(doc: &mut Value, category: Category) -> Result<Option<Report>, String> {
    let object = doc.as_object_mut().ok_or("site.json must be an object")?;
    let from = object.get("format").and_then(Value::as_u64).ok_or("site.json needs a whole number as \"format\"")?;
    let from = u32::try_from(from).map_err(|_| "\"format\" is not a format number".to_string())?;
    if from > FORMAT {
        return Err(format!("this table was saved by a newer MR Studio (site format {from}); this version reads format {FORMAT}."));
    }
    if from == 0 {
        return Err("\"format\" starts at 1".into());
    }
    if from == FORMAT {
        return Ok(None);
    }
    let mut notes = Vec::new();
    for format in from..3 {
        let step = STEPS.iter().find(|s| s.from == format).ok_or_else(|| format!("no step from site format {format} is known"))?;
        (step.apply)(object).map_err(|e| format!("converting from site format {format}: {e}"))?;
        notes.push(step.summary.to_string());
    }
    notes.extend(leave_out_retired(doc));
    let object = doc.as_object_mut().ok_or("site.json must be an object")?;

    // Streets are known data called `streets` (#1027); format 3 called them `roads`.
    streets_not_roads(object);

    // The library: files by name, then web feeds. Streets and walkways are known data.
    let mut data: BTreeMap<String, Data> = BTreeMap::new();
    if let Some(files) = object.remove("data") {
        let files: BTreeMap<String, String> = serde_json::from_value(files).map_err(|e| format!("data: {e}"))?;
        data.extend(files.into_iter().map(|(name, path)| {
            let known = KnownKind::parse(&name).filter(|k| matches!(k, KnownKind::Streets | KnownKind::Walkways));
            (name, Data { known, ..Data::file(path) })
        }));
    }
    if known_from_scene(object, &mut data)? {
        notes.push("the scene's buildings, terrain, trees and water are known data in the library".into());
    }
    if let Some(feeds) = object.remove("feeds") {
        let feeds: BTreeMap<String, crate::Feed> = serde_json::from_value(feeds).map_err(|e| format!("feeds: {e}"))?;
        for (name, feed) in feeds {
            if data.contains_key(&name) {
                return Err(format!("feeds.{name}: a file dataset has this name too"));
            }
            data.insert(name, Data { feed: Some(feed), ..Data::empty(DataSource::Feed) });
        }
    }
    let scene: Vec<LayerRef> = match object.remove("layers") {
        Some(layers) => serde_json::from_value(layers).map_err(|e| format!("layers: {e}"))?,
        None => Vec::new(),
    };
    let custom: BTreeMap<String, CustomLayer> = match object.remove("custom") {
        Some(custom) => serde_json::from_value(custom).map_err(|e| format!("custom: {e}"))?,
        None => BTreeMap::new(),
    };
    let parts = layers(&scene, &custom, &mut data, category)?;
    notes.extend(parts.notes.iter().cloned());

    // Format 4's keys go where format 3's were, so the file still reads top to bottom: the
    // library and the scene where `basemap` is (at the end without one).
    let mut rest: Vec<(String, Value)> = std::mem::take(object).into_iter().collect();
    if !rest.iter().any(|(k, _)| k == "basemap") {
        rest.push(("basemap".into(), Value::Null));
    }
    for (key, value) in rest {
        if key == "basemap" {
            if !data.is_empty() {
                object.insert("data".into(), serde_json::to_value(&data).map_err(|e| e.to_string())?);
            }
            if !value.is_null() {
                object.insert(key, value);
            }
            parts.insert_into(object)?;
        } else {
            object.insert(key, value);
        }
    }
    // The opening's music is part of the table's mix now (`table.sound.intro`).
    if let Some(table) = object.get_mut("table").and_then(Value::as_object_mut) {
        if let Some(intro) = table.remove("intro_sound") {
            table.entry("sound").or_insert_with(|| Value::Object(Map::new())).as_object_mut().map(|mix| mix.insert("intro".into(), intro));
        }
    }
    object.insert("format".into(), FORMAT.into());
    Ok(Some(Report { from, notes }))
}

/// Moves the files of format 3's `scene.buildings`, `terrain`, `trees` and `water` into the
/// library as known data (#1027), with their heights and coordinate systems; the scene keeps
/// only how they are baked. True when there was any.
fn known_from_scene(object: &mut Map<String, Value>, data: &mut BTreeMap<String, Data>) -> Result<bool, String> {
    let Some(scene) = object.get_mut("scene").and_then(Value::as_object_mut) else { return Ok(false) };
    let mut moved = false;
    for kind in [KnownKind::Buildings, KnownKind::Terrain, KnownKind::Trees, KnownKind::Water] {
        let Some(Value::Object(mut old)) = scene.remove(kind.id()) else { continue };
        let path = old.remove("path").and_then(|p| p.as_str().map(str::to_string)).ok_or(format!("scene.{}: needs a path", kind.id()))?;
        let mut entry = Data { known: Some(kind), ..Data::file(path.clone()) };
        let text = |v: Option<Value>| v.and_then(|v| v.as_str().map(str::to_string));
        let number = |v: Option<Value>| v.and_then(|v| v.as_f64());
        entry.crs = text(old.remove("crs"));
        if matches!(kind, KnownKind::Buildings | KnownKind::Trees) {
            let column = text(old.remove("height_property")).unwrap_or_else(|| "height".into());
            let metres = number(old.remove("default_height_m")).filter(|m| *m != kind.usual_height_m());
            entry.height = Some(crate::model::Height { column: Some(column), storeys: None, metres });
        }
        if kind == KnownKind::Terrain {
            if let (Some(w), Some(h)) = (number(old.remove("width")), number(old.remove("height"))) {
                entry.cells = Some(crate::model::Cells { columns: w as u32, rows: h as u32 });
            }
        }
        // What is left is how the scene bakes it: extrude, crown_radius_m, flatten_buildings.
        if !old.is_empty() {
            scene.insert(kind.id().into(), Value::Object(old));
        }
        let id = match data.get(kind.id()) {
            None => kind.id().to_string(),
            Some(d) if d.path.as_deref() == Some(path.as_str()) => kind.id().to_string(),
            Some(_) => format!("scene-{}", kind.id()),
        };
        data.insert(id, entry);
        moved = true;
    }
    Ok(moved)
}

/// Renames format 3's `roads` dataset to `streets`, with every place that names it as a dataset:
/// `dataset`, `network` and `streets` values in the scene and recipes, and the scene's surface
/// sources. (A recipe's own `data` ids are its own and stay.) A table that already has `streets` keeps both as they are.
fn streets_not_roads(object: &mut Map<String, Value>) {
    let Some(data) = object.get_mut("data").and_then(Value::as_object_mut) else { return };
    if data.contains_key("streets") {
        return;
    }
    let Some(path) = data.remove("roads") else { return };
    data.insert("streets".into(), path);
    fn rename(value: &mut Value) {
        match value {
            Value::Object(map) => {
                for (key, v) in map.iter_mut() {
                    if matches!(key.as_str(), "dataset" | "network" | "streets") && v.as_str() == Some("roads") {
                        *v = Value::String("streets".into());
                    } else {
                        rename(v);
                    }
                }
            }
            Value::Array(list) => list.iter_mut().for_each(rename),
            _ => {}
        }
    }
    for key in ["layers", "custom"] {
        if let Some(v) = object.get_mut(key) {
            rename(v);
        }
    }
    if let Some(surfaces) = object.get_mut("scene").and_then(|s| s.get_mut("surfaces")).and_then(Value::as_array_mut) {
        for source in surfaces.iter_mut().filter(|s| s["data"] == "roads") {
            source["data"] = Value::String("streets".into());
        }
    }
}

/// The format 4 scene made from a format 3 one.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Parts {
    pub layers: BTreeMap<String, Layer>,
    pub groups: BTreeMap<String, Group>,
    pub base: Vec<Member>,
    pub at_rest: Vec<Member>,
    pub top: Vec<TopItem>,
    pub labels: Vec<Label>,
    pub notes: Vec<String>,
}

fn to_json<T: Serialize>(value: &T) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|e| e.to_string())
}

impl Parts {
    /// Writes the scene's keys into a site.json object, leaving out empty ones.
    pub fn insert_into(&self, object: &mut Map<String, Value>) -> Result<(), String> {
        let entries = [
            ("layers", to_json(&self.layers)?, self.layers.is_empty()),
            ("groups", to_json(&self.groups)?, self.groups.is_empty()),
            ("base", to_json(&self.base)?, self.base.is_empty()),
            ("at_rest", to_json(&self.at_rest)?, self.at_rest.is_empty()),
            ("top", to_json(&self.top)?, self.top.is_empty()),
            ("labels", to_json(&self.labels)?, self.labels.is_empty()),
        ];
        for (key, value, empty) in entries {
            if empty {
                object.remove(key);
            } else {
                object.insert(key.into(), value);
            }
        }
        Ok(())
    }
}

/// Where an instance is shown, which decides what its card says.
#[derive(Clone, Copy)]
enum Context<'a> {
    /// On the controller: the card is its button.
    Button(&'a LayerButton),
    /// As a slide: the card is the step's title, description, source and notes.
    Slide(&'a SequenceStep),
    /// Inside a set or reveal, or in Base or At rest: the recipe's words, if any.
    Inside,
}

struct Converter<'a> {
    scene: &'a [LayerRef],
    custom: &'a BTreeMap<String, CustomLayer>,
    data: &'a mut BTreeMap<String, Data>,
    out: Parts,
    /// Ids that groups of the scene keep: their instance ids.
    reserved: BTreeSet<String>,
    /// The canonical text of every layer and group defined so far, to reuse identical ones.
    known: BTreeMap<String, String>,
    /// Every id given so far.
    taken: BTreeSet<String>,
    /// While set, a layer gets an id of its own even when an identical one exists: each
    /// top-level instance (Base, At rest, the controller's list) is a layer of its own.
    own: bool,
}

/// The layer a recipe of the layer builder makes (drawn by blocks), with the datasets it named
/// inline (a path, a WMS, tiles) added to `data`.
pub fn recipe_layer(recipe: &CustomLayer, id: &str, data: &mut BTreeMap<String, Data>) -> Result<Layer, String> {
    let empty = BTreeMap::new();
    let mut c = Converter {
        scene: &[],
        custom: &empty,
        data,
        out: Parts::default(),
        reserved: BTreeSet::new(),
        known: BTreeMap::new(),
        taken: BTreeSet::new(),
        own: false,
    };
    let mut layer = Layer::default();
    c.blocks(&mut layer, recipe, id)?;
    layer.card = card(Context::Button(&LayerButton::default()), Some(recipe));
    Ok(layer)
}

/// Turns a format 3 scene (instances and recipes) into format 4's layers and groups.
/// Datasets that recipes named inline (a path, a WMS, tiles) go into `data`.
pub fn layers(
    scene: &[LayerRef],
    custom: &BTreeMap<String, CustomLayer>,
    data: &mut BTreeMap<String, Data>,
    category: Category,
) -> Result<Parts, String> {
    let reserved: BTreeSet<String> = scene.iter().filter(|l| kind(l).is_some()).map(|l| l.id.clone()).collect();
    let mut c =
        Converter { scene, custom, data, out: Parts::default(), reserved, known: BTreeMap::new(), taken: BTreeSet::new(), own: false };
    let shown: BTreeSet<&str> =
        scene.iter().flat_map(|l| l.steps.iter().flat_map(|s| s.sequence.iter().map(|q| q.layer.as_str()))).collect();
    let class = |l: &LayerRef| match l.r#use.strip_prefix(CUSTOM_PREFIX) {
        Some(recipe) => custom.get(recipe).and_then(|r| r.category.clone()),
        None => category(&l.r#use),
    };

    let mut top: Vec<(f64, usize, &LayerRef)> = Vec::new();
    for (at, instance) in scene.iter().enumerate() {
        let class = class(instance);
        if class.as_deref() == Some("base") && kind(instance).is_none() {
            let id = c.own_layer(instance, Context::Button(&instance.button))?;
            c.out.base.push(member(id, instance.active));
        } else if kind(instance).is_none() && (class.as_deref() == Some("ambient") || (instance.active && instance.button.is_empty())) {
            let id = c.own_layer(instance, Context::Button(&instance.button))?;
            c.out.at_rest.push(member(id, instance.active));
        } else if instance.button.hidden && shown.contains(instance.id.as_str()) {
            // Only a slideshow shows it: it is defined with the slideshow.
        } else {
            if instance.active && kind(instance).is_none() {
                c.out.notes.push(format!("'{}' started open; a table now starts with nothing open", instance.id));
            }
            // The controller's order (packages/runtime/src/controls.ts): by button order, then
            // the last of the file first.
            top.push((instance.button.order.unwrap_or(f64::INFINITY), scene.len() - at, instance));
        }
    }
    top.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    // Buttons of one label stay together, where the label's first button is.
    let label_of = |l: &LayerRef| l.button.group.as_deref().map(str::trim).filter(|g| !g.is_empty()).map(str::to_string);
    let mut runs: Vec<Vec<&LayerRef>> = Vec::new();
    let mut by_label: BTreeMap<String, usize> = BTreeMap::new();
    for (_, _, instance) in &top {
        match label_of(instance) {
            Some(label) => match by_label.get(&label) {
                Some(&run) => runs[run].push(instance),
                None => {
                    by_label.insert(label, runs.len());
                    runs.push(vec![instance]);
                }
            },
            None => runs.push(vec![instance]),
        }
    }
    // The controller's layers first, each its own, so the layers inside groups can reuse them.
    let mut defined: BTreeMap<&str, String> = BTreeMap::new();
    for instance in runs.iter().flatten().filter(|i| kind(i).is_none()) {
        defined.insert(instance.id.as_str(), c.own_layer(instance, Context::Button(&instance.button))?);
    }
    for instance in runs.into_iter().flatten() {
        let r#ref = match defined.get(instance.id.as_str()) {
            Some(id) => id.clone(),
            None => c.place(instance, Context::Button(&instance.button))?,
        };
        let mut item = TopItem::new(r#ref);
        item.hidden = instance.button.hidden;
        match label_of(instance) {
            Some(name) => {
                match c.out.labels.iter_mut().find(|l| l.name == name) {
                    Some(existing) if existing.side.is_none() => existing.side = instance.button.side,
                    Some(existing) if instance.button.side.is_some() && instance.button.side != existing.side => {
                        c.out.notes.push(format!("'{}' sat on the other rail from the rest of {name}; it now sits with them", instance.id));
                    }
                    Some(_) => {}
                    None => c.out.labels.push(Label { name: name.clone(), side: instance.button.side }),
                }
                item.labels.push(name);
            }
            None => item.side = instance.button.side,
        }
        c.out.top.push(item);
    }
    // Recipes nothing uses stay among the layers.
    let used: BTreeSet<&str> = scene
        .iter()
        .flat_map(|l| std::iter::once(l.r#use.as_str()).chain(l.items.iter().map(|i| i.r#use.as_str())))
        .filter_map(|u| u.strip_prefix(CUSTOM_PREFIX))
        .collect();
    for id in custom.keys().filter(|id| !used.contains(id.as_str())) {
        let instance = LayerRef {
            r#use: format!("{CUSTOM_PREFIX}{id}"),
            id: id.clone(),
            active: false,
            params: Map::new(),
            button: LayerButton::default(),
            hide: Vec::new(),
            items: Vec::new(),
            steps: None,
        };
        c.layer(&instance, Context::Inside)?;
    }
    Ok(c.out)
}

/// The kind of group a format 3 instance becomes, or none for a plain layer.
fn kind(instance: &LayerRef) -> Option<GroupKind> {
    if instance.r#use == "slideshow" || instance.steps.as_ref().is_some_and(|s| !s.sequence.is_empty()) {
        Some(GroupKind::Slideshow)
    } else if instance.items.is_empty() {
        None
    } else if instance.r#use == "lens" || instance.r#use == "swipe" {
        Some(GroupKind::Reveal)
    } else {
        Some(GroupKind::Set)
    }
}

fn member(r#ref: String, on: bool) -> Member {
    Member { r#ref, place: Place { on: (!on).then_some(false), ..Place::default() } }
}

fn some(text: &Option<String>) -> Option<String> {
    text.clone().filter(|t| !t.trim().is_empty())
}

impl Converter<'_> {
    /// Defines what a top-level instance is, and gives its id.
    fn place(&mut self, instance: &LayerRef, context: Context) -> Result<String, String> {
        match kind(instance) {
            Some(kind) => self.group(instance, kind, context),
            None => self.layer(instance, context),
        }
    }

    /// The id of an identical thing defined already, or a free id close to `wanted`.
    fn id_for(&mut self, canonical: String, wanted: &str, group: bool) -> (String, bool) {
        if let Some(id) = self.known.get(&canonical).filter(|_| !self.own) {
            return (id.clone(), false);
        }
        let taken = |c: &Self, id: &str| c.taken.contains(id) || (!group && c.reserved.contains(id));
        let mut id = wanted.to_string();
        let mut n = 2;
        while taken(self, &id) {
            id = format!("{}-{n}", &wanted[..wanted.len().min(36)]);
            n += 1;
        }
        self.known.entry(canonical).or_insert_with(|| id.clone());
        self.taken.insert(id.clone());
        (id, true)
    }

    /// Defines a top-level instance as a layer of its own, with the instance's id.
    fn own_layer(&mut self, instance: &LayerRef, context: Context) -> Result<String, String> {
        self.own = true;
        let id = self.layer_as(instance, context, &instance.id.clone(), &Map::new(), false);
        self.own = false;
        id
    }

    /// Defines a layer from an instance (an item is an instance without a button).
    fn layer(&mut self, instance: &LayerRef, context: Context) -> Result<String, String> {
        self.layer_as(instance, context, &instance.id.clone(), &Map::new(), true)
    }

    /// `by_recipe`: a layer drawn by blocks is named after its recipe rather than the instance.
    fn layer_as(
        &mut self,
        instance: &LayerRef,
        context: Context,
        wanted: &str,
        extra: &Map<String, Value>,
        by_recipe: bool,
    ) -> Result<String, String> {
        let mut layer = Layer { settings: instance.params.clone(), hide_controls: instance.hide.clone(), ..Layer::default() };
        layer.settings.extend(extra.clone());
        let mut wanted = wanted.to_string();
        let recipe = match instance.r#use.strip_prefix(CUSTOM_PREFIX) {
            Some(id) => {
                let recipe = self
                    .custom
                    .get(id)
                    .ok_or_else(|| format!("'{}' uses the custom layer '{id}', which is not under \"custom\"", instance.id))?;
                if by_recipe && wanted == instance.id {
                    wanted = id.to_string();
                }
                self.blocks(&mut layer, recipe, id)?;
                Some(recipe)
            }
            None => {
                layer.package = Some(instance.r#use.clone());
                layer.sound = sound_of(&instance.r#use, &mut layer.settings);
                analysis_data(self.data, &mut layer);
                None
            }
        };
        layer.card = card(context, recipe);
        let canonical = format!("L{}", serde_json::to_string(&layer).map_err(|e| e.to_string())?);
        let (id, new) = self.id_for(canonical, &wanted, false);
        if new {
            self.out.layers.insert(id.clone(), layer);
        }
        Ok(id)
    }

    /// A recipe's blocks, with its datasets in the library by data id.
    fn blocks(&mut self, layer: &mut Layer, recipe: &CustomLayer, recipe_id: &str) -> Result<(), String> {
        let mut ids: BTreeMap<String, String> = BTreeMap::new();
        let mut order = Vec::new();
        for entry in &recipe.data {
            let id = self.dataset(entry, recipe_id)?;
            ids.insert(entry.id.clone(), id.clone());
            order.push(id);
        }
        let rename = |blocks: &[RecipeBlock]| -> Vec<RecipeBlock> {
            blocks
                .iter()
                .cloned()
                .map(|mut b| {
                    b.data = b.data.map(|d| ids.get(&d).cloned().unwrap_or(d));
                    b
                })
                .collect()
        };
        layer.look = rename(&recipe.look);
        layer.motion = rename(&recipe.motion);
        layer.interaction = rename(&recipe.interaction);
        let named: BTreeSet<String> =
            layer.look.iter().chain(&layer.motion).chain(&layer.interaction).filter_map(|b| b.data.clone()).collect();
        for id in order {
            let list = if named.contains(&id) { &mut layer.draws } else { &mut layer.inputs };
            if !list.contains(&id) {
                list.push(id);
            }
        }
        layer.controls = recipe.controls.clone();
        layer.legend = recipe.legend.clone();
        layer.enter = recipe.enter;
        layer.attract = recipe.attract.clone();
        Ok(())
    }

    /// The library id of one source of a recipe, adding it to the library when it was inline.
    fn dataset(&mut self, entry: &RecipeData, recipe: &str) -> Result<String, String> {
        if let Some(name) = &entry.dataset {
            return Ok(name.clone());
        }
        let wanted = match &entry.path {
            Some(path) => Data::file(path.clone()),
            None => Data { wms: entry.wms.clone(), tiles: entry.tiles.clone(), ..Data::empty(DataSource::Service) },
        };
        if let Some((id, _)) = self.data.iter().find(|(_, d)| **d == wanted) {
            return Ok(id.clone());
        }
        let mut id = entry.id.clone();
        if self.data.contains_key(&id) {
            id = format!("{recipe}-{}", entry.id);
        }
        if self.data.contains_key(&id) {
            return Err(format!("custom layer '{recipe}': data '{}' has a name the library uses already", entry.id));
        }
        self.data.insert(id.clone(), wanted);
        Ok(id)
    }

    /// Defines a group from an instance with items or steps.
    fn group(&mut self, instance: &LayerRef, kind: GroupKind, context: Context) -> Result<String, String> {
        let gid = instance.id.clone();
        let mut group = Group { kind, members: Vec::new(), settings: Map::new(), card: card(context, None) };
        match kind {
            GroupKind::Set => {
                // The instance itself is the main layer; its button belongs to the set.
                let main = LayerRef { button: LayerButton::default(), items: Vec::new(), steps: None, ..instance.clone() };
                let main = self.layer_as(&main, Context::Inside, &format!("{}-main", &gid[..gid.len().min(35)]), &Map::new(), false)?;
                group.members.push(Member::new(main));
                for item in &instance.items {
                    let id = self.layer(&item_ref(item), Context::Inside)?;
                    group.members.push(member(id, item.active));
                }
            }
            GroupKind::Reveal => {
                group.settings = instance.params.clone();
                group.settings.insert("shape".into(), if instance.r#use == "swipe" { "line" } else { "lens" }.into());
                let mut top = None;
                for item in &instance.items {
                    let id = self.layer(&item_ref(item), Context::Inside)?;
                    if item.stack == Some(1) {
                        if top.is_some() {
                            self.out.notes.push(format!("'{gid}': two items were on top; the first stays on top"));
                        } else {
                            top = Some(id.clone());
                        }
                    }
                    group.members.push(member(id, item.active));
                }
                if let Some(top) = top {
                    group.settings.insert("top".into(), top.into());
                }
            }
            GroupKind::Slideshow => {
                let steps = instance.steps.clone().unwrap_or_default();
                group.settings = instance.params.clone();
                if let Some(mode) = steps.mode {
                    group.settings.insert("advance".into(), if mode == StepMode::Timed { "timer" } else { "tap" }.into());
                }
                if let Some(r#loop) = steps.r#loop {
                    group.settings.insert("loop".into(), r#loop.into());
                }
                if let Some(then) = steps.reveal {
                    group.settings.insert("then".into(), to_json(&then)?);
                }
                if let Some(transition) = steps.transition {
                    group.settings.insert("transition".into(), to_json(&transition)?);
                }
                if let Some(s) = steps.transition_s {
                    group.settings.insert("transition_s".into(), s.into());
                }
                let shown: BTreeSet<&str> = steps.sequence.iter().map(|q| q.layer.as_str()).collect();
                for item in instance.items.iter().filter(|i| !shown.contains(i.id.as_str())) {
                    self.out.notes.push(format!("'{gid}': item '{}' was in no step and is left out", item.id));
                }
                for (n, step) in steps.sequence.iter().enumerate() {
                    let target = match instance.items.iter().find(|i| i.id == step.layer) {
                        Some(item) => item_ref(item),
                        None => self
                            .scene
                            .iter()
                            .find(|l| l.id == step.layer)
                            .cloned()
                            .ok_or_else(|| format!("'{gid}', step {}: shows '{}', which is not in the table", n + 1, step.layer))?,
                    };
                    let r#ref = match self::kind(&target) {
                        Some(GroupKind::Slideshow) => {
                            return Err(format!("'{gid}', step {}: a slideshow cannot show another slideshow", n + 1))
                        }
                        Some(inner) => {
                            if step.params.is_empty() {
                                self.group(&target, inner, Context::Slide(step))?
                            } else {
                                // The step's own settings go on the group's main layer: a group of its own.
                                let mut changed = target.clone();
                                changed.params.extend(step.params.clone());
                                let id = self.group(&changed, inner, Context::Slide(step))?;
                                self.out.notes.push(format!(
                                    "'{gid}', step {}: its own settings for '{}' became the group '{id}'",
                                    n + 1,
                                    target.id
                                ));
                                id
                            }
                        }
                        None => {
                            let wanted = if step.params.is_empty() {
                                target.id.clone()
                            } else {
                                format!("{}-{}", &target.id[..target.id.len().min(36)], n + 1)
                            };
                            let id = self.layer_as(&target, Context::Slide(step), &wanted, &step.params, true)?;
                            if !step.params.is_empty() {
                                self.out.notes.push(format!(
                                    "'{gid}', step {}: its own settings for '{}' became the layer '{id}'",
                                    n + 1,
                                    target.id
                                ));
                            }
                            id
                        }
                    };
                    let place = Place {
                        seconds: step.duration_s,
                        transition: step.transition,
                        transition_s: step.transition_s,
                        then: step.next,
                        ..Place::default()
                    };
                    group.members.push(Member { r#ref, place });
                }
            }
        }
        let canonical = format!("G{}", serde_json::to_string(&group).map_err(|e| e.to_string())?);
        let (id, new) = self.id_for(canonical, &gid, true);
        if new {
            self.out.groups.insert(id.clone(), group);
        }
        Ok(id)
    }
}

/// An item as an instance without a button.
fn item_ref(item: &LayerItem) -> LayerRef {
    LayerRef {
        r#use: item.r#use.clone(),
        id: item.id.clone(),
        active: item.active,
        params: item.params.clone(),
        button: LayerButton::default(),
        hide: item.hide.clone(),
        items: Vec::new(),
        steps: None,
    }
}

/// What a layer's or group's card says where it is shown.
fn card(context: Context, recipe: Option<&CustomLayer>) -> Card {
    let recipe_name = recipe.map(|r| r.name.clone()).filter(|n| !n.trim().is_empty());
    let recipe_description = recipe.and_then(|r| some(&r.description));
    let recipe_icon = recipe.and_then(|r| r.icon.clone());
    match context {
        Context::Button(button) => Card {
            name: some(&button.name).or(recipe_name),
            description: some(&button.description).or(recipe_description),
            icon: button.icon.clone().or(recipe_icon),
            credit: some(&button.credit),
            source: None,
            notes: None,
            legend: button.legend,
            info: button.info.clone(),
        },
        Context::Slide(step) => Card {
            name: some(&step.title),
            description: some(&step.description),
            icon: recipe_icon,
            credit: None,
            source: some(&step.source),
            notes: some(&step.notes),
            legend: None,
            info: Vec::new(),
        },
        Context::Inside => Card { name: recipe_name, description: recipe_description, icon: recipe_icon, ..Card::default() },
    }
}

/// One format change. `apply` turns a document of format `from` into format `from + 1`;
/// it does not touch `format` itself.
struct Step {
    from: u32,
    /// What changed, for the person whose file is being upgraded.
    summary: &'static str,
    apply: fn(&mut Map<String, Value>) -> Result<(), String>,
}

/// The steps from format 1 to format 3, in order. Format 3 to 4 is `document`.
const STEPS: &[Step] = &[
    Step { from: 1, summary: "the base map is now a layer, drawn first", apply: basemap_becomes_a_layer },
    Step { from: 2, summary: "every layer in the scene now has its own id", apply: every_layer_has_an_id },
];

/// Format 1 drew the ground, streets and building footprints by itself, under every
/// layer. Format 2 draws only what `layers` lists, so the base map joins the list at
/// the bottom unless the site already has one.
fn basemap_becomes_a_layer(site: &mut Map<String, Value>) -> Result<(), String> {
    let layers = site.entry("layers").or_insert_with(|| Value::Array(Vec::new()));
    let layers = layers.as_array_mut().ok_or("\"layers\" is not a list")?;
    if !layers.iter().any(|layer| layer["use"] == "basemap") {
        layers.insert(0, serde_json::json!({ "use": "basemap", "active": true }));
    }
    Ok(())
}

/// Format 3 lets a layer own items, a sequence refer to layers and a scene use custom
/// layers, all by instance id. Format 2 left the id out when it was the layer's own, so the
/// upgrade writes it into every entry: the id format 2 used, which is what the session's
/// state and the editor already call it.
fn every_layer_has_an_id(site: &mut Map<String, Value>) -> Result<(), String> {
    let Some(layers) = site.get_mut("layers") else { return Ok(()) };
    let layers = layers.as_array_mut().ok_or("\"layers\" is not a list")?;
    for layer in layers {
        let entry = layer.as_object_mut().ok_or("a layer entry is not an object")?;
        if entry.get("id").is_some_and(|id| !id.is_null()) {
            continue;
        }
        let used = entry.get("use").and_then(Value::as_str).ok_or("a layer entry has no \"use\"")?;
        let id = crate::LayerRef::default_id(used).to_string();
        // Keep "use" first and "id" second, so the file still reads well.
        let rest: Vec<(String, Value)> = std::mem::take(entry).into_iter().collect();
        for (key, value) in rest.iter().filter(|(key, _)| key == "use") {
            entry.insert(key.clone(), value.clone());
        }
        entry.insert("id".into(), id.into());
        for (key, value) in rest.into_iter().filter(|(key, _)| key != "use" && key != "id") {
            entry.insert(key, value);
        }
    }
    Ok(())
}

/// Core layers that were removed from MR Studio. A table that still uses one opens without
/// it, instead of being refused: the layer and the sequence steps that show it are left out
/// as the site is read (#739). Saving the table then drops them for good.
const RETIRED_LAYERS: &[(&str, &str)] = &[("blocks-demo", "the building blocks demo, removed in #739")];

/// Leaves out the layers of `RETIRED_LAYERS` and the steps that show them. Gives a line per
/// layer left out, for the log; empty when the site uses none of them.
fn leave_out_retired(document: &mut Value) -> Vec<String> {
    let Some(layers) = document.get_mut("layers").and_then(Value::as_array_mut) else { return Vec::new() };
    let retired = |used: &Value| RETIRED_LAYERS.iter().find(|(id, _)| used == *id).map(|(_, why)| *why);
    let mut gone = Vec::new();
    let mut said = Vec::new();
    layers.retain(|layer| match retired(&layer["use"]) {
        Some(why) => {
            gone.push(layer["id"].as_str().unwrap_or_default().to_string());
            said.push(format!("layer '{}' is left out: it used {why}", layer["id"].as_str().unwrap_or("?")));
            false
        }
        None => true,
    });
    for layer in layers.iter_mut() {
        if let Some(items) = layer.get_mut("items").and_then(Value::as_array_mut) {
            items.retain(|item| match retired(&item["use"]) {
                Some(why) => {
                    gone.push(item["id"].as_str().unwrap_or_default().to_string());
                    said.push(format!("item '{}' is left out: it used {why}", item["id"].as_str().unwrap_or("?")));
                    false
                }
                None => true,
            });
        }
        if let Some(sequence) = layer.pointer_mut("/steps/sequence").and_then(Value::as_array_mut) {
            sequence.retain(|step| !step["layer"].as_str().is_some_and(|l| gone.iter().any(|g| g == l)));
        }
    }
    said
}

/// A layer drawn by an analysis's package (Sunlight, Wind…) draws that analysis's computed data:
/// the settings that make the result move from the layer to the data, so every layer drawing it
/// follows them. Layers with the same analysis settings draw the same data.
pub fn analysis_data(data: &mut BTreeMap<String, Data>, layer: &mut Layer) {
    let Some(analysis) = layer.package.as_deref().and_then(crate::model::analysis::get) else {
        return;
    };
    if !layer.draws.is_empty() {
        return;
    }
    let settings: Map<String, Value> = analysis.settings.iter().filter_map(|k| layer.settings.remove(k).map(|v| (k.clone(), v))).collect();
    let same = data.iter().find(|(_, d)| d.analysis.as_ref().is_some_and(|a| a.kind == analysis.kind && a.settings == settings));
    let id = match same {
        Some((id, _)) => id.clone(),
        None => {
            let mut id = analysis.kind.clone();
            let mut n = 2;
            while data.contains_key(&id) {
                id = format!("{}-{n}", analysis.kind);
                n += 1;
            }
            let made = crate::model::data::Analysis { kind: analysis.kind.clone(), settings };
            data.insert(id.clone(), Data { analysis: Some(made), ..Data::empty(crate::model::DataSource::Analysis) });
            id
        }
    };
    layer.draws.push(id);
}

/// The sound a layer's package played from its own settings (`sound` and `soundVolume`, #998),
/// as its Sound tab has it now; those settings are taken out. The wind and the rain play as loud
/// as their values say; the street life plays while it shows.
fn sound_of(package: &str, settings: &mut Map<String, Value>) -> Option<crate::model::Sound> {
    if !matches!(package, "wind" | "stormwater" | "street-life") {
        return None;
    }
    let file = settings.remove("sound").and_then(|v| v.as_str().map(str::to_string)).filter(|f| !f.trim().is_empty());
    let volume = settings.remove("soundVolume").and_then(|v| v.as_f64());
    let when = (package != "street-life").then_some(crate::model::SoundWhen::Value);
    file.map(|file| crate::model::Sound { play: crate::model::SoundPlay::File(file), when, volume, reach_m: None })
}
