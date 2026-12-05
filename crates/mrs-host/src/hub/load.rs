//! Building the session from site.json format 4, and building it again when the file changes.

use super::*;

/// Where a layer or group sits in the controller's list, for its button.
fn top_button(model: &SiteManifest, id: &str, card: &mrs_site::model::Card) -> (LayerButton, bool) {
    let mut button = LayerButton {
        name: card.name.clone(),
        description: card.description.clone(),
        icon: card.icon.clone(),
        credit: card.credit.clone(),
        legend: card.legend,
        info: card.info.clone(),
        ..LayerButton::default()
    };
    let Some((order, item)) = model.top.iter().enumerate().find(|(_, t)| t.r#ref == id) else { return (button, false) };
    let label = item.labels.first();
    button.side = label.and_then(|name| model.labels.iter().find(|l| &l.name == name)).and_then(|l| l.side).or(item.side);
    button.group = label.cloned();
    button.order = Some((order + 1) as f64);
    button.hidden = item.hidden;
    (button, true)
}

/// The code a layer runs: its package, or the recipe player for one drawn by blocks.
fn used(id: &str, layer: &mrs_site::model::Layer) -> String {
    layer.package.clone().unwrap_or_else(|| format!("{}{id}", mrs_site::BLOCKS_PREFIX))
}

impl Hub {
    /// The session site.json format 4 stands for: every placed layer once, in drawing order
    /// (Base, At rest, then the controller's list with each group's members, a reveal's drawing
    /// over them), and one player per group.
    pub(super) fn build(catalog: &[LayerDef], model: &SiteManifest) -> anyhow::Result<(Vec<Instance>, Vec<GroupRun>)> {
        let mut b = Builder { catalog, model, scene: Vec::new(), groups: Vec::new() };
        for (list, rest) in [(&model.base, Rest::Base), (&model.at_rest, Rest::AtRest)] {
            for member in list {
                let on = member.place.on.unwrap_or(true);
                if model.groups.contains_key(&member.r#ref) {
                    b.group(&member.r#ref)?;
                    if let Some(g) = b.groups.iter_mut().find(|g| g.id == member.r#ref) {
                        g.state.active = on;
                    }
                    continue;
                }
                b.layer(&member.r#ref)?;
                let instance = b.scene.iter_mut().find(|i| i.id == member.r#ref).expect("just added");
                instance.state.rest = Some(rest);
                instance.saved.on = on;
                instance.state.active = on;
            }
        }
        for item in &model.top {
            if model.groups.contains_key(&item.r#ref) {
                b.group(&item.r#ref)?;
            } else {
                b.layer(&item.r#ref)?;
            }
        }
        // Groups only the library holds still play when the editor opens them.
        for id in model.groups.keys() {
            b.group(id)?;
        }
        if b.scene.len() > MAX_SCENE_LAYERS {
            anyhow::bail!(
                "a table places at most {MAX_SCENE_LAYERS} layers, slides and reveal sides included; this one places {}",
                b.scene.len()
            );
        }
        // Groups that start on (At rest's attract loop) open their members.
        Ok((b.scene, b.groups))
    }

    /// Takes site.json as it now is after a change: the layers, groups, palette and controller
    /// settings change live, and each surface hears only what changed. A layer or group whose
    /// entry did not change keeps what it is doing now. The caller re-bakes the ground and sends
    /// `site.changed` when keys beyond these changed.
    pub fn reload(&self, site: &Site, change: &Change) -> anyhow::Result<()> {
        let keys = &change.keys;
        let has = |k: &str| keys.iter().any(|x| x == k || x == "*");
        let mut inner = self.inner.lock();
        let info = site.info();
        *self.info.write() = info.clone();
        if has("palette") {
            self.emit("palette.changed", json!({ "palette": info.palette }));
        }
        if has("tv") {
            self.emit("site.tv", json!({ "tv": info.tv }));
        }
        if has("display") {
            self.emit("site.display", json!({ "display": info.display }));
        }
        if has("name") || has("timezone") || has("branding") {
            self.emit("site.settings", self.settings());
        }
        if mrs_site::SCENE_KEYS.iter().any(|k| has(k)) {
            self.play(&mut inner, site.manifest.clone())?;
        }
        Ok(())
    }

    /// Plays `model` from now on: the catalogue takes its layers drawn by blocks, the session is
    /// built again, and what did not change carries on as it was.
    pub(super) fn play(&self, inner: &mut Inner, model: SiteManifest) -> anyhow::Result<()> {
        let old_catalog = self.catalog();
        let mut next: Vec<LayerDef> = old_catalog.iter().filter(|d| !d.source.starts_with(mrs_site::BLOCKS_PREFIX)).cloned().collect();
        for id in model.layers.keys() {
            if let Some(recipe) = model.recipe(id) {
                next.push(crate::layers::custom_def(id, &recipe)?);
            }
        }
        let same_catalog = next.len() == old_catalog.len()
            && next.iter().zip(old_catalog.iter()).all(|(a, b)| a.source == b.source && a.manifest == b.manifest);
        let catalog = if same_catalog { old_catalog.clone() } else { Arc::new(next) };
        let (mut scene, mut groups) = Self::build(&catalog, &model)?;
        for instance in scene.iter_mut() {
            let same = inner.scene.iter().find(|old| {
                old.id == instance.id
                    && old_catalog[old.def].source == catalog[instance.def].source
                    && old_catalog[old.def].manifest == catalog[instance.def].manifest
                    && old.saved == instance.saved
                    && old.state.rest == instance.state.rest
                    && old.state.top == instance.state.top
            });
            if let Some(old) = same {
                let def = instance.def;
                *instance = old.clone();
                instance.def = def;
            } else if let Some(old) = inner.scene.iter().find(|old| {
                old.id == instance.id
                    && old_catalog[old.def].source == catalog[instance.def].source
                    && old.state.rest == instance.state.rest
            }) {
                // Its definition changed (a setting, its card, its look): it takes the new one and
                // keeps playing as it was, so editing an open layer leaves it open.
                let state = &mut instance.state;
                state.active = old.state.active;
                state.intensity = old.state.intensity;
                state.shared = old.state.shared.clone();
                state.by = old.state.by.clone();
                state.place = old.state.place.clone();
                state.step = old.state.step.clone();
                state.selection = old.state.selection.clone();
                state.health = old.state.health.clone();
                state.clock = old.state.clock;
            }
        }
        for run in groups.iter_mut() {
            // A group edited while it plays keeps playing, with its new members and settings.
            if let Some(old) = inner.groups.iter().find(|old| old.id == run.id && old.state.kind == run.state.kind) {
                let count = run.state.members.len();
                run.state.active = old.state.active;
                run.state.by = old.state.by.clone();
                run.state.on = old.state.on.clone();
                run.state.step = old.state.step.clone().filter(|_| count > 0).map(|mut step| {
                    step.count = count;
                    step.index = step.index.min(count - 1);
                    step
                });
            }
        }
        // Who shows a layer must still be there, and the layer takes its place's new settings.
        let ids: Vec<String> = groups.iter().map(|g| g.id.clone()).collect();
        for instance in &mut scene {
            if let Some(run) = instance.state.by.as_ref().and_then(|by| groups.iter().find(|g| &g.id == by)) {
                if let Some(k) = run.state.members.iter().position(|m| m == &instance.id) {
                    instance.state.place = run.state.places[k].clone();
                }
            }
            if instance.state.by.as_ref().is_some_and(|by| !ids.contains(by)) {
                instance.state.by = None;
                instance.state.place = Place::default();
                if instance.state.rest.is_none() {
                    instance.state.active = false;
                }
            }
        }
        if !Arc::ptr_eq(&catalog, &old_catalog) {
            *self.catalog.write() = catalog.clone();
            for old in old_catalog.iter().filter(|d| d.source.starts_with(mrs_site::BLOCKS_PREFIX)) {
                if !catalog.iter().any(|d| d.source == old.source) {
                    self.emit("catalog.removed", json!({ "id": old.id }));
                }
            }
            for def in catalog.iter().filter(|d| d.source.starts_with(mrs_site::BLOCKS_PREFIX)) {
                if !old_catalog.iter().any(|d| d.source == def.source && d.manifest == def.manifest) {
                    self.emit("catalog.changed", json!({ "manifest": def.manifest }));
                }
            }
        }
        inner.scene = scene;
        inner.groups = groups;
        inner.model = model;
        self.emit("state.scene", inner.played());
        Ok(())
    }

    /// Builds an instance. Settings that do not validate are left out with a warning: a
    /// hand-edited file should still start.
    pub(super) fn instance(catalog: &[LayerDef], def: usize, id: &str, saved: Saved) -> Instance {
        let layer = &catalog[def];
        let mut params = layer.defaults();
        match layer.validate(&saved.params, false) {
            Ok(overrides) => params.extend(overrides),
            Err(e) => tracing::warn!("site.json settings of '{id}' left out: {e}"),
        }
        let hide: Vec<String> = saved.hide.iter().filter(|h| layer.controls.iter().any(|c| &c.id == *h)).cloned().collect();
        let state = LayerState {
            layer: layer.id.clone(),
            active: false,
            intensity: 1.0,
            params,
            shared: Map::new(),
            button: saved.button.clone(),
            hide,
            by: None,
            place: Place::default(),
            rest: None,
            top: false,
            shape_of: None,
            covers_map: false,
            sound: None,
            step: None,
            selection: None,
            health: None,
            clock: None,
        };
        Instance { id: id.to_string(), def, saved, state }
    }
}

struct Builder<'a> {
    catalog: &'a [LayerDef],
    model: &'a SiteManifest,
    scene: Vec<Instance>,
    groups: Vec<GroupRun>,
}

impl Builder<'_> {
    fn def(&self, source: &str, id: &str) -> anyhow::Result<usize> {
        self.catalog
            .iter()
            .position(|d| d.source == source)
            .ok_or_else(|| anyhow::anyhow!("'{id}' uses the layer '{source}', which is not available"))
    }

    /// Adds layer `id` to the drawing order, once.
    fn layer(&mut self, id: &str) -> anyhow::Result<()> {
        if self.scene.iter().any(|i| i.id == id) {
            return Ok(());
        }
        let layer = self.model.layers.get(id).ok_or_else(|| anyhow::anyhow!("'{id}' is neither a layer nor a group"))?;
        let def = self.def(&used(id, layer), id)?;
        let (button, top) = top_button(self.model, id, &layer.card);
        let saved =
            Saved { params: mrs_site::model::Layer::params(layer, &self.model.data), hide: layer.hide_controls.clone(), button, on: false };
        let mut instance = Hub::instance(self.catalog, def, id, saved);
        instance.state.top = top;
        instance.state.covers_map = layer.covers_map;
        instance.state.sound = layer.sound.clone();
        self.scene.push(instance);
        Ok(())
    }

    /// Adds group `id` and its members, once.
    fn group(&mut self, id: &str) -> anyhow::Result<()> {
        if self.groups.iter().any(|g| g.id == id) {
            return Ok(());
        }
        let group = self.model.groups.get(id).ok_or_else(|| anyhow::anyhow!("there is no group '{id}'"))?;
        let (button, top) = top_button(self.model, id, &group.card);
        let state = GroupState {
            kind: group.kind,
            active: false,
            members: group.members.iter().map(|m| m.r#ref.clone()).collect(),
            places: group.members.iter().map(|m| m.place.clone()).collect(),
            settings: group.settings.clone(),
            button,
            notes: group.card.notes.clone(),
            by: None,
            top,
            step: None,
            on: Map::new(),
        };
        self.groups.push(GroupRun { id: id.to_string(), state });
        for member in &group.members {
            if self.model.groups.contains_key(&member.r#ref) {
                self.group(&member.r#ref)?;
            } else {
                self.layer(&member.r#ref)?;
            }
        }
        if group.kind == GroupKind::Reveal {
            // The reveal's line or lens, drawn over its members, by the group's id.
            let package = mrs_site::model::group::reveal_package(group);
            let def = self.def(package, id)?;
            // It is the reveal's button on the controller, so it carries the group's card.
            let (button, top) = top_button(self.model, id, &group.card);
            let saved = Saved { params: group.shape_settings(), hide: Vec::new(), button, on: false };
            let mut instance = Hub::instance(self.catalog, def, id, saved);
            instance.state.shape_of = Some(id.to_string());
            instance.state.top = top;
            self.scene.push(instance);
        }
        Ok(())
    }
}
