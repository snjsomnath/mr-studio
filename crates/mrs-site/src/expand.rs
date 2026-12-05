//! Format 4 played by today's session model.
//!
//! The host's session, the runtime and the editor still work on the format 3 shape: a list of
//! instances, each with a button, items and steps, and recipes by id. Until the group player
//! (#1028) and the layer tree (#1029) replace them, `expand` turns the format 4 things into
//! that list. `crate::convert::layers` turns the list back into format 4 when the session
//! saves, so the file on disk is always format 4. This file goes when they land.
//!
//! The rules, so that converting what `expand` gives returns the same format 4:
//! - The first use of a layer is the instance with the layer's id; a later use is `<id>-2`, `-3`…
//! - A group is one instance with the group's id. A set is its first member's instance with
//!   the others as items; a reveal is a lens (shape `lens`) or swipe (shape `line`) instance with
//!   its members as items, `top` in stack 1; a slideshow is a slideshow instance whose steps show
//!   its members. A group inside a slideshow is a top-level instance the step points at.
//! - A layer drawn by blocks is a recipe under the layer's id (or the instance's, for a later
//!   use), and its datasets keep their data ids.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Map, Value};

use crate::model::{Data, DataSource, Group, GroupKind, Layer, Member};
use crate::{
    ButtonSide, CustomLayer, LayerButton, LayerItem, LayerRef, RecipeData, SequenceStep, SiteManifest, StepMode, Steps, CUSTOM_PREFIX,
};

/// What the session plays: instances in drawing order, and the recipes they use.
#[derive(Debug, Clone, Default)]
pub struct Plan {
    pub layers: Vec<LayerRef>,
    pub custom: BTreeMap<String, CustomLayer>,
}

/// The settings a slideshow group has itself; the rest belong to the slideshow package.
pub(crate) const SLIDESHOW_KEYS: [&str; 5] = ["advance", "loop", "transition", "transition_s", "then"];
/// The settings a reveal group has itself; the rest belong to the lens or swipe package.
pub(crate) const REVEAL_KEYS: [&str; 2] = ["shape", "top"];

struct Expander<'a> {
    m: &'a SiteManifest,
    /// How many instances each layer has so far.
    uses: BTreeMap<String, usize>,
    taken: BTreeSet<String>,
    plan: Plan,
    /// Groups that have their top-level instance already.
    placed: BTreeSet<String>,
}

impl SiteManifest {
    /// The instances the session plays, in drawing order: Base, At rest, the controller's list,
    /// then groups that only a slideshow shows.
    pub fn plan(&self) -> Result<Plan, String> {
        let mut e = Expander { m: self, uses: BTreeMap::new(), taken: BTreeSet::new(), plan: Plan::default(), placed: BTreeSet::new() };
        // Layers in Base, At rest and the controller's list keep their own ids; uses inside groups
        // come after them (`<id>-2`…), so converting the session back finds the same layers.
        let mut own = BTreeMap::new();
        for r in self.base.iter().chain(&self.at_rest).map(|m| &m.r#ref).chain(self.top.iter().map(|t| &t.r#ref)) {
            if self.layers.contains_key(r) && !own.contains_key(r) {
                own.insert(r.clone(), e.instance_id(r));
            }
        }
        let mut first = |e: &mut Expander, r: &str| own.remove(r).unwrap_or_else(|| e.instance_id(r));
        for (list, category) in [(&self.base, "base"), (&self.at_rest, "ambient")] {
            for member in list {
                let layer = self.layers.get(&member.r#ref).ok_or_else(|| {
                    format!(
                        "{}: '{}' is not a layer; Base and At rest hold layers",
                        if category == "base" { "base" } else { "at_rest" },
                        member.r#ref
                    )
                })?;
                let id = first(&mut e, &member.r#ref);
                let mut entry = e.layer_ref(&id, &member.r#ref, layer, Some(category))?;
                entry.active = member.place.on.unwrap_or(true);
                e.plan.layers.push(entry);
            }
        }
        for (order, item) in self.top.iter().enumerate() {
            let label = item.labels.first();
            let side = label.and_then(|name| self.labels.iter().find(|l| &l.name == name)).and_then(|l| l.side).or(item.side);
            let mut entry = if let Some(group) = self.groups.get(&item.r#ref) {
                e.placed.insert(item.r#ref.clone());
                e.group_ref(&item.r#ref, group)?
            } else {
                let layer = self.layers.get(&item.r#ref).ok_or_else(|| format!("top: '{}' is neither a layer nor a group", item.r#ref))?;
                let id = first(&mut e, &item.r#ref);
                e.layer_ref(&id, &item.r#ref, layer, None)?
            };
            entry.button.side = side;
            entry.button.group = label.cloned();
            entry.button.order = Some((order + 1) as f64);
            entry.button.hidden = item.hidden;
            e.plan.layers.push(entry);
        }
        // Groups a slideshow shows but the controller's list does not: hidden instances.
        loop {
            let wanted: Vec<String> = e
                .plan
                .layers
                .iter()
                .flat_map(|l| l.steps.iter().flat_map(|s| s.sequence.iter().map(|q| q.layer.clone())))
                .filter(|id| self.groups.contains_key(id) && !e.placed.contains(id))
                .collect();
            let Some(id) = wanted.into_iter().next() else { break };
            e.placed.insert(id.clone());
            let mut entry = e.group_ref(&id, &self.groups[&id])?;
            entry.button.hidden = true;
            e.plan.layers.push(entry);
        }
        // Layers drawn by blocks that nothing places stay offered to the editor as recipes.
        for (id, layer) in &self.layers {
            if layer.is_blocks() && !e.plan.custom.contains_key(id) && !e.uses.contains_key(id) {
                let recipe = e.recipe(layer, id, None)?;
                e.plan.custom.insert(id.clone(), recipe);
            }
        }
        Ok(e.plan)
    }
}

impl Expander<'_> {
    /// The instance id of the next use of layer `id`.
    fn instance_id(&mut self, id: &str) -> String {
        let n = self.uses.entry(id.to_string()).or_insert(0);
        *n += 1;
        let mut k = *n;
        loop {
            let candidate = if k == 1 { id.to_string() } else { format!("{}-{k}", truncate(id, 36)) };
            if self.m.groups.contains_key(&candidate) && candidate != id || !self.taken.insert(candidate.clone()) {
                k += 1;
                continue;
            }
            return candidate;
        }
    }

    /// One instance of a layer. `category` marks a recipe as Base or At rest.
    fn layer_ref(&mut self, instance: &str, id: &str, layer: &Layer, category: Option<&str>) -> Result<LayerRef, String> {
        let (used, mut button) = match &layer.package {
            Some(package) => (
                package.clone(),
                LayerButton {
                    name: layer.card.name.clone(),
                    description: layer.card.description.clone(),
                    icon: layer.card.icon.clone(),
                    ..LayerButton::default()
                },
            ),
            None => {
                let recipe = self.recipe(layer, instance, category)?;
                self.plan.custom.insert(instance.to_string(), recipe);
                (format!("{CUSTOM_PREFIX}{instance}"), LayerButton::default())
            }
        };
        let _ = id;
        button.credit = layer.card.credit.clone();
        button.legend = layer.card.legend;
        button.info = layer.card.info.clone();
        Ok(LayerRef {
            r#use: used,
            id: instance.to_string(),
            active: false,
            params: layer.settings.clone(),
            button,
            hide: layer.hide_controls.clone(),
            items: Vec::new(),
            steps: None,
        })
    }

    /// The recipe of a layer drawn by blocks.
    fn recipe(&self, layer: &Layer, id: &str, category: Option<&str>) -> Result<CustomLayer, String> {
        let mut data = Vec::new();
        for name in layer.data_ids() {
            let entry = match self.m.data.get(name) {
                Some(Data { source: DataSource::Service, wms: Some(wms), .. }) => {
                    RecipeData { id: name.clone(), dataset: None, path: None, wms: Some(wms.clone()), tiles: None }
                }
                Some(Data { source: DataSource::Service, tiles: Some(tiles), .. }) => {
                    RecipeData { id: name.clone(), dataset: None, path: None, wms: None, tiles: Some(tiles.clone()) }
                }
                _ => RecipeData { id: name.clone(), dataset: Some(name.clone()), path: None, wms: None, tiles: None },
            };
            data.push(entry);
        }
        Ok(CustomLayer {
            name: layer.card.name.clone().unwrap_or_else(|| id.to_string()),
            description: layer.card.description.clone(),
            icon: layer.card.icon.clone(),
            category: category.map(str::to_string),
            data,
            look: layer.look.clone(),
            motion: layer.motion.clone(),
            interaction: layer.interaction.clone(),
            enter: layer.enter,
            controls: layer.controls.clone(),
            legend: layer.legend.clone(),
            attract: layer.attract.clone(),
        })
    }

    /// An item of a set or reveal: one use of a layer.
    fn item(&mut self, member: &Member, group: &str) -> Result<LayerItem, String> {
        let layer = self.m.layers.get(&member.r#ref).ok_or_else(|| {
            format!("group '{group}': '{}' is a group; until the group player (#1028), a set or reveal holds layers only", member.r#ref)
        })?;
        let id = self.instance_id(&member.r#ref);
        let entry = self.layer_ref(&id, &member.r#ref, layer, None)?;
        let mut params = entry.params;
        if let Some(opacity) = member.place.opacity {
            params.insert("opacity".into(), opacity.into());
        }
        Ok(LayerItem { r#use: entry.r#use, id, active: member.place.on.unwrap_or(true), params, hide: entry.hide, stack: None })
    }

    /// The one instance of a group, with the group's id.
    fn group_ref(&mut self, id: &str, group: &Group) -> Result<LayerRef, String> {
        self.taken.insert(id.to_string());
        let mut button = LayerButton {
            name: group.card.name.clone(),
            description: group.card.description.clone(),
            icon: group.card.icon.clone(),
            credit: group.card.credit.clone(),
            legend: group.card.legend,
            info: group.card.info.clone(),
            ..LayerButton::default()
        };
        let entry = match group.kind {
            GroupKind::Set => {
                let (main, rest) = group.members.split_first().ok_or_else(|| format!("group '{id}': a set needs a main layer"))?;
                let layer = self.m.layers.get(&main.r#ref).ok_or_else(|| format!("group '{id}': a set's main member is a layer"))?;
                // The main layer's instance carries the group's id, so the session and the controller know it by it.
                self.uses.entry(main.r#ref.clone()).and_modify(|n| *n += 1).or_insert(1);
                let mut entry = self.layer_ref(id, &main.r#ref, layer, None)?;
                if layer.package.is_none() {
                    // The recipe is the main layer's; keep the group's words on the button.
                    button.name = button.name.or_else(|| layer.card.name.clone());
                }
                entry.items = group.members.iter().skip(1).map(|m| self.item(m, id)).collect::<Result<_, _>>()?;
                let _ = rest;
                entry
            }
            GroupKind::Reveal => {
                let shape = group.settings.get("shape").and_then(Value::as_str).unwrap_or("lens");
                let used = if shape == "line" { "swipe" } else { "lens" };
                let top = group.settings.get("top").and_then(Value::as_str);
                let params: Map<String, Value> = group
                    .settings
                    .iter()
                    .filter(|(k, _)| !REVEAL_KEYS.contains(&k.as_str()))
                    .map(|(k, v)| (k.clone(), v.clone()))
                    .collect();
                let mut items = Vec::new();
                for member in &group.members {
                    let mut item = self.item(member, id)?;
                    if top == Some(member.r#ref.as_str()) {
                        item.stack = Some(1);
                    }
                    items.push(item);
                }
                LayerRef {
                    r#use: used.into(),
                    id: id.into(),
                    active: false,
                    params,
                    button: LayerButton::default(),
                    hide: Vec::new(),
                    items,
                    steps: None,
                }
            }
            GroupKind::Slideshow => {
                let s = &group.settings;
                let params: Map<String, Value> =
                    s.iter().filter(|(k, _)| !SLIDESHOW_KEYS.contains(&k.as_str())).map(|(k, v)| (k.clone(), v.clone())).collect();
                fn parse<T: serde::de::DeserializeOwned>(s: &Map<String, Value>, id: &str, key: &str) -> Result<Option<T>, String> {
                    s.get(key).cloned().map(serde_json::from_value).transpose().map_err(|e| format!("group '{id}': settings.{key}: {e}"))
                }
                let mode = match s.get("advance").and_then(Value::as_str) {
                    None => None,
                    Some("tap") => Some(StepMode::Manual),
                    Some("timer") => Some(StepMode::Timed),
                    Some(other) => return Err(format!("group '{id}': settings.advance is tap or timer, not '{other}'")),
                };
                let mut steps = Steps {
                    mode,
                    r#loop: s.get("loop").and_then(Value::as_bool),
                    reveal: parse(s, id, "then")?,
                    transition: parse(s, id, "transition")?,
                    transition_s: s.get("transition_s").and_then(Value::as_f64),
                    sequence: Vec::new(),
                };
                let mut items = Vec::new();
                for member in &group.members {
                    let (shows, card) = if let Some(inner) = self.m.groups.get(&member.r#ref) {
                        if inner.kind == GroupKind::Slideshow {
                            return Err(format!("group '{id}': a slideshow cannot show another slideshow ('{}')", member.r#ref));
                        }
                        (member.r#ref.clone(), inner.card.clone())
                    } else {
                        let layer = self
                            .m
                            .layers
                            .get(&member.r#ref)
                            .ok_or_else(|| format!("group '{id}': '{}' is neither a layer nor a group", member.r#ref))?;
                        let item = self.item(&Member { r#ref: member.r#ref.clone(), place: Default::default() }, id)?;
                        let shows = item.id.clone();
                        items.push(item);
                        (shows, layer.card.clone())
                    };
                    steps.sequence.push(SequenceStep {
                        layer: shows,
                        params: Map::new(),
                        duration_s: member.place.seconds,
                        transition: member.place.transition,
                        transition_s: member.place.transition_s,
                        next: member.place.then,
                        title: card.name,
                        description: card.description,
                        source: card.source,
                        notes: card.notes,
                    });
                }
                LayerRef {
                    r#use: "slideshow".into(),
                    id: id.into(),
                    active: false,
                    params,
                    button: LayerButton::default(),
                    hide: Vec::new(),
                    items,
                    steps: Some(steps),
                }
            }
        };
        Ok(LayerRef { button: LayerButton { side: None::<ButtonSide>, ..button }, ..entry })
    }
}

fn truncate(id: &str, most: usize) -> &str {
    &id[..id.len().min(most)]
}
