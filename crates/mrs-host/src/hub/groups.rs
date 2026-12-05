//! The group player (docs/authoring-model.md, "Arrangement", "Layer set"): one player for
//! every kind of group. A set shows its members together, a reveal shows them through its line
//! or lens, and a slideshow shows one member at a time, walking a member's own steps before Next
//! moves on. A member shows with the settings of its place. A layer is drawn once: one that is
//! already on at rest stays as it is when a group shows it.

use super::*;

impl Inner {
    /// Something other than Base and At rest is open.
    pub(super) fn anything_open(&self) -> bool {
        self.scene.iter().any(|i| i.state.active && i.state.rest.is_none() && i.state.shape_of.is_none())
            || self.groups.iter().any(|g| g.state.active && g.state.by.is_none() && !self.at_rest_group(&g.id))
    }

    fn at_rest_group(&self, id: &str) -> bool {
        self.model.at_rest.iter().any(|m| m.r#ref == id)
    }
}

impl Hub {
    /// Turns a layer on, shown by `by` (a group) with the settings of its place, or on its own.
    fn open_layer(&self, inner: &mut Inner, at: usize, by: Option<&str>, place: &Place) {
        let instance = &mut inner.scene[at];
        instance.state.by = by.map(str::to_string);
        instance.state.place = place.clone();
        let was = instance.state.active;
        instance.state.active = true;
        // A layer whose steps are the phases of its drawing (the Masterplan) has them from the
        // moment it turns on, so Next, phones and the MCP can step it before any table window
        // reports them, and without one (#421).
        if !was || instance.state.step.is_none() {
            let steps = self.drawing_steps(&inner.scene[at]);
            if steps.is_some() || !was {
                inner.scene[at].state.step = steps;
            }
        }
        self.emit_layer(&inner.scene[at].id, &inner.scene[at].state);
        self.mirror(inner, at, Instant::now());
    }

    /// Turns a layer off, or hands one at rest back to rest, with its own settings again.
    fn close_layer(&self, inner: &mut Inner, at: usize) {
        let catalog = self.catalog();
        let instance = &mut inner.scene[at];
        let shown = instance.state.by.take().is_some();
        instance.state.place = Place::default();
        if shown {
            // The table time a slide set goes with it.
            let mut params = catalog[instance.def].defaults();
            params.extend(catalog[instance.def].validate(&instance.saved.params, false).unwrap_or_default());
            instance.state.params = params;
        }
        if instance.state.rest.is_none() || !instance.saved.on {
            instance.state.active = false;
            instance.state.step = None;
            instance.state.selection = None;
            instance.state.health = None;
            instance.state.clock = None;
        }
        self.emit_layer(&instance.id, &instance.state);
    }

    /// `layer.activate`: a layer opened or closed from its own button. Opened while a group
    /// shows it, it leaves the group.
    pub(super) fn switch_layer(&self, inner: &mut Inner, at: usize, active: bool) {
        if active {
            // Opened from its own button, a layer a group shows leaves the group, with its own settings back.
            if inner.scene[at].state.by.is_some() {
                let def = &self.catalog()[inner.scene[at].def];
                let mut params = def.defaults();
                params.extend(def.validate(&inner.scene[at].saved.params, false).unwrap_or_default());
                inner.scene[at].state.params = params;
            }
            self.open_layer(inner, at, None, &Place::default());
        } else {
            self.close_layer(inner, at);
            // Closed by a person, a layer of At rest goes off too, until Reset.
            if inner.scene[at].state.active {
                let instance = &mut inner.scene[at];
                instance.state.active = false;
                instance.state.step = None;
                self.emit_layer(&instance.id, &instance.state);
            }
        }
    }

    /// `group.activate`, and a group shown by a slideshow (`by`).
    pub(super) fn open_group(&self, inner: &mut Inner, g: usize, by: Option<&str>) {
        let id = inner.groups[g].id.clone();
        inner.groups[g].state.active = true;
        inner.groups[g].state.by = by.map(str::to_string);
        match inner.groups[g].state.kind {
            GroupKind::Set => {
                for k in 0..inner.groups[g].state.members.len() {
                    if self.member_on(&inner.groups[g], k) {
                        self.show_member(inner, g, k);
                    }
                }
            }
            GroupKind::Reveal => {
                if let Ok(at) = inner.position(&id) {
                    self.open_layer(inner, at, Some(&id), &Place::default());
                }
                for k in 0..inner.groups[g].state.members.len() {
                    if inner.groups[g].state.places[k].on != Some(false) {
                        self.show_member(inner, g, k);
                    }
                }
            }
            GroupKind::Slideshow => {
                let count = inner.groups[g].state.members.len();
                let timed = inner.groups[g].state.settings.get("advance").and_then(Value::as_str) == Some("timer");
                let first = slide_from(&inner.groups[g], 0, true);
                inner.groups[g].state.step =
                    Some(GroupStep { index: first.unwrap_or(0), count, own: None, playing: timed, titles: Vec::new(), due: None });
                if let Some(first) = first {
                    self.show_member(inner, g, first);
                }
                self.plan_group(inner, g, Instant::now());
            }
        }
        self.emit_group(&id, &inner.groups[g].state);
    }

    /// Closes a group and every member it shows.
    pub(super) fn close_group(&self, inner: &mut Inner, g: usize) {
        let id = inner.groups[g].id.clone();
        for k in 0..inner.groups[g].state.members.len() {
            self.hide_member(inner, g, k);
        }
        if inner.groups[g].state.kind == GroupKind::Reveal {
            if let Ok(at) = inner.position(&id) {
                self.close_layer(inner, at);
            }
        }
        let run = &mut inner.groups[g];
        run.state.active = false;
        run.state.by = None;
        run.state.step = None;
        run.state.on.clear();
        self.emit_group(&id, &inner.groups[g].state);
    }

    /// Whether member `k` of a set is on: the main layer always, the others as switched live or as their place starts them.
    fn member_on(&self, run: &GroupRun, k: usize) -> bool {
        if k == 0 || run.state.kind != GroupKind::Set {
            return true;
        }
        let r = &run.state.members[k];
        run.state.on.get(r).and_then(Value::as_bool).unwrap_or(run.state.places[k].on.unwrap_or(true))
    }

    /// Shows member `k` of group `g`: a layer with the settings of its place, or a group opened by it.
    fn show_member(&self, inner: &mut Inner, g: usize, k: usize) {
        let gid = inner.groups[g].id.clone();
        let r = inner.groups[g].state.members[k].clone();
        let place = inner.groups[g].state.places[k].clone();
        // A group first: a reveal's drawing is in the scene under the group's own id.
        if let Ok(inner_g) = inner.group(&r) {
            self.open_group(inner, inner_g, Some(&gid));
            if let Some(time) = &place.time {
                let refs = self.layers_of(inner, inner_g);
                for at in refs {
                    self.set_time(inner, at, time);
                }
            }
        } else if let Ok(at) = inner.position(&r) {
            let instance = &inner.scene[at];
            // Drawn once: a layer on at rest is not taken over; one open on its own joins the group.
            if instance.state.active && instance.state.by.as_deref() != Some(gid.as_str()) && instance.state.rest.is_some() {
                return;
            }
            self.open_layer(inner, at, Some(&gid), &place);
            if let Some(time) = &place.time {
                self.set_time(inner, at, time);
            }
        }
    }

    /// Hides member `k` of group `g`, if `g` shows it.
    fn hide_member(&self, inner: &mut Inner, g: usize, k: usize) {
        let gid = inner.groups[g].id.clone();
        let r = inner.groups[g].state.members[k].clone();
        if let Ok(other) = inner.group(&r) {
            if inner.groups[other].state.by.as_deref() == Some(gid.as_str()) {
                self.close_group(inner, other);
            }
        } else if let Ok(at) = inner.position(&r) {
            if inner.scene[at].state.by.as_deref() == Some(gid.as_str()) {
                self.close_layer(inner, at);
            }
        }
    }

    /// The layers a group shows, deep, by position in the scene.
    fn layers_of(&self, inner: &Inner, g: usize) -> Vec<usize> {
        let mut out = Vec::new();
        for r in &inner.groups[g].state.members {
            if let Ok(other) = inner.group(r) {
                out.extend(self.layers_of(inner, other));
            } else if let Ok(at) = inner.position(r) {
                out.push(at);
            }
        }
        out
    }

    /// The table time a place sets as it comes in: the date and hour of every clock the layer has.
    fn set_time(&self, inner: &mut Inner, at: usize, time: &mrs_site::model::TableTime) {
        let catalog = self.catalog();
        let controls = catalog[inner.scene[at].def].manifest["controls"].as_array().cloned().unwrap_or_default();
        let mut changed = false;
        for control in &controls {
            let (Some(id), Some(clock)) = (control["id"].as_str(), control["clock"].as_str()) else { continue };
            let value = match clock {
                "hour" => time.hour.map(|h| json!(h)),
                "date" => time.date.clone().map(|d| json!(d)),
                _ => None,
            };
            if let Some(value) = value {
                inner.scene[at].state.params.insert(id.to_string(), value);
                changed = true;
            }
        }
        if changed {
            self.emit_layer(&inner.scene[at].id, &inner.scene[at].state);
        }
    }

    /// `group.switch`: a supporting member of an open set turned on or off live.
    pub(super) fn switch_member(&self, inner: &mut Inner, g: usize, r: &str, on: bool, phone: bool) -> Result<(), String> {
        let run = &inner.groups[g];
        if run.state.kind != GroupKind::Set {
            return Err(format!("'{}' is not a layer set", run.id));
        }
        let k = run.state.members.iter().position(|m| m == r).ok_or_else(|| format!("'{r}' is not in '{}'", run.id))?;
        if k == 0 {
            return Err("the main layer of a set stays on while the set is open".into());
        }
        if phone && !run.state.places[k].switchable {
            return Err(format!("'{r}' is switched from the controller only"));
        }
        inner.groups[g].state.on.insert(r.to_string(), json!(on));
        if inner.groups[g].state.active {
            if on {
                self.show_member(inner, g, k);
            } else {
                self.hide_member(inner, g, k);
            }
        }
        let id = inner.groups[g].id.clone();
        self.emit_group(&id, &inner.groups[g].state);
        Ok(())
    }

    /// Moves a slideshow (`group.step`): Next walks the showing member's own steps first, then
    /// moves on unless its place, or the slideshow, says to stop there.
    pub(super) fn group_step(&self, inner: &mut Inner, g: usize, to: StepTo, now: Instant) -> Result<(), String> {
        let id = inner.groups[g].id.clone();
        if inner.groups[g].state.kind != GroupKind::Slideshow {
            return Err(format!("'{id}' is not a slideshow"));
        }
        let Some(state) = inner.groups[g].state.step.clone() else {
            return Err(format!("'{id}' is closed; open it first"));
        };
        if state.count == 0 {
            return Err(format!("'{id}' has no slides"));
        }
        let looping = inner.groups[g].state.settings.get("loop").and_then(Value::as_bool).unwrap_or(true);
        let showing =
            inner.groups[g].state.members.get(state.index).filter(|r| inner.group(r).is_err()).and_then(|r| inner.position(r).ok());
        let own = showing.and_then(|at| inner.scene[at].state.step.as_ref().map(|s| (at, s.index, s.count)));
        let then: Reveal = inner.groups[g].state.places[state.index]
            .then
            .or_else(|| inner.groups[g].state.settings.get("then").and_then(|v| serde_json::from_value(v.clone()).ok()))
            .unwrap_or(Reveal::ThenNext);
        let target = match to {
            StepTo::Next | StepTo::Auto => match own {
                Some((at, index, count)) if index < count => {
                    self.set_own(inner, at, index + 1, now);
                    None
                }
                Some((_, _, count)) if count > 0 && then == Reveal::Stop && to == StepTo::Next => None,
                _ => Some(state.index + 1),
            },
            StepTo::Skip => Some(state.index + 1),
            StepTo::Previous => Some(if state.index == 0 {
                if looping {
                    state.count - 1
                } else {
                    0
                }
            } else {
                state.index - 1
            }),
            StepTo::First => Some(0),
            StepTo::All => {
                if let Some((at, _, count)) = own {
                    self.set_own(inner, at, count, now);
                }
                None
            }
            StepTo::At(n) if n >= state.count => return Err(format!("'{id}' has {} slides", state.count)),
            StepTo::At(n) => Some(n),
        };
        match target {
            Some(n) if n >= state.count && !looping => {
                // The end: a playing slideshow stops there.
                if let Some(step) = inner.groups[g].state.step.as_mut() {
                    step.playing = false;
                    step.due = None;
                }
                self.emit_group(&id, &inner.groups[g].state);
            }
            Some(n) => {
                // A slide whose place is off is passed over, in the direction of travel.
                let forward = !matches!(to, StepTo::Previous);
                let start = if n >= state.count { n % state.count } else { n };
                match slide_from(&inner.groups[g], start, forward) {
                    Some(k) if forward && k < start && !looping && !matches!(to, StepTo::At(_) | StepTo::First) => {
                        if let Some(step) = inner.groups[g].state.step.as_mut() {
                            step.playing = false;
                            step.due = None;
                        }
                        self.emit_group(&id, &inner.groups[g].state);
                    }
                    Some(k) => self.show_slide(inner, g, k, now),
                    None => {}
                }
            }
            None => {}
        }
        Ok(())
    }

    /// Shows slide `to` of slideshow `g`: the member before it goes, and it comes in with its place.
    fn show_slide(&self, inner: &mut Inner, g: usize, to: usize, now: Instant) {
        let id = inner.groups[g].id.clone();
        if let Some(from) = inner.groups[g].state.step.as_ref().map(|s| s.index) {
            if from != to {
                self.hide_member(inner, g, from);
            }
        }
        if let Some(step) = inner.groups[g].state.step.as_mut() {
            step.index = to;
            step.own = None;
            step.titles.clear();
        }
        self.show_member(inner, g, to);
        self.plan_group(inner, g, now);
        self.emit_group(&id, &inner.groups[g].state);
    }

    /// `group.play`: a slideshow on its timer, or held.
    pub(super) fn play_group(&self, inner: &mut Inner, g: usize, playing: bool) -> Result<(), String> {
        let id = inner.groups[g].id.clone();
        let step = inner.groups[g].state.step.as_mut().ok_or_else(|| format!("'{id}' is not a slideshow that is open"))?;
        step.playing = playing;
        self.plan_group(inner, g, Instant::now());
        self.emit_group(&id, &inner.groups[g].state);
        Ok(())
    }

    /// When a playing slideshow moves on: the showing member's next own step after a short
    /// pause, otherwise the next slide after its place's seconds.
    fn plan_group(&self, inner: &mut Inner, g: usize, now: Instant) {
        let run = &inner.groups[g];
        let Some(step) = run.state.step.as_ref() else { return };
        let seconds =
            run.state.places.get(step.index).and_then(|p| p.seconds).filter(|s| s.is_finite() && *s > 0.0).unwrap_or(SLIDE_SECONDS);
        let left = step.own.is_some_and(|own| own.index < own.count);
        let wait = if left { OWN_STEP_SECONDS } else { seconds };
        let playing = step.playing;
        if let Some(step) = inner.groups[g].state.step.as_mut() {
            step.due = playing.then(|| now + Duration::from_secs_f64(wait));
        }
    }

    /// Copies the own steps of a layer a slideshow shows into the slideshow, for the controller.
    pub(super) fn mirror(&self, inner: &mut Inner, at: usize, now: Instant) {
        let Some(by) = inner.scene[at].state.by.clone() else { return };
        let Ok(g) = inner.group(&by) else { return };
        let showing = inner.groups[g].state.step.as_ref().and_then(|s| inner.groups[g].state.members.get(s.index)).cloned();
        if showing.as_deref() != Some(inner.scene[at].id.as_str()) {
            return;
        }
        let own = inner.scene[at].state.step.as_ref().map(|s| OwnSteps { index: s.index, count: s.count });
        let titles = inner.scene[at].state.step.as_ref().map(|s| s.titles.clone()).unwrap_or_default();
        if let Some(step) = inner.groups[g].state.step.as_mut() {
            step.own = own;
            step.titles = titles;
        }
        self.plan_group(inner, g, now);
        self.emit_group(&by, &inner.groups[g].state);
    }

    /// Puts the table back the way site.json starts it (the controller's Reset view, #198):
    /// what was opened closes, Base and At rest come back on, and every layer has its saved
    /// settings again. Live changes made in the editor are not saved, so they go too.
    pub(super) fn reset(&self, inner: &mut Inner) {
        // Back home, the controller's pages follow the table again (#677).
        if self.page.write().take().is_some() {
            self.emit("session.changed", json!({ "session": self.session() }));
        }
        for g in 0..inner.groups.len() {
            if inner.groups[g].state.active && inner.groups[g].state.by.is_none() && !inner.at_rest_group(&inner.groups[g].id.clone()) {
                self.close_group(inner, g);
            }
        }
        for at in 0..inner.scene.len() {
            if inner.scene[at].state.active && inner.scene[at].state.rest.is_none() {
                self.close_layer(inner, at);
            }
        }
        let catalog = self.catalog();
        for instance in inner.scene.iter_mut() {
            let mut params = catalog[instance.def].defaults();
            params.extend(catalog[instance.def].validate(&instance.saved.params, false).unwrap_or_default());
            let on = instance.state.rest.is_some() && instance.saved.on;
            if instance.state.params != params
                || instance.state.selection.is_some()
                || instance.state.active != on
                || instance.state.by.is_some()
            {
                instance.state.params = params;
                instance.state.selection = None;
                instance.state.by = None;
                instance.state.place = Place::default();
                instance.state.active = on;
                self.emit_layer(&instance.id, &instance.state);
            }
        }
        self.open_at_rest(inner);
    }

    /// Opens the groups At rest starts on (an attract loop).
    pub(super) fn open_at_rest(&self, inner: &mut Inner) {
        let wanted: Vec<String> = inner.model.at_rest.iter().filter(|m| m.place.on.unwrap_or(true)).map(|m| m.r#ref.clone()).collect();
        for r in wanted {
            if let Ok(g) = inner.group(&r) {
                if !inner.groups[g].state.active {
                    self.open_group(inner, g, None);
                }
            }
        }
    }

    /// Whether a visitor's phone may open or close this item now (#335): the table allows it
    /// (`tv.phone_switch`, default true), a layer's package does (`phone_switch` in layer.json),
    /// and no slideshow is running.
    pub(super) fn phone_may_switch(&self, inner: &Inner, layer: Option<usize>) -> Result<(), String> {
        let tv_allows = self.info.read().tv.as_ref().is_none_or(|tv| tv["phone_switch"].as_bool() != Some(false));
        if !tv_allows {
            return Err("this table does not let phones turn layers on or off".into());
        }
        if let Some(at) = layer {
            if !self.catalog()[inner.scene[at].def].phone_switch {
                return Err(format!("'{}' is turned on and off from the controller only", inner.scene[at].id));
            }
        }
        if inner.groups.iter().any(|g| g.state.active && g.state.kind == GroupKind::Slideshow && !inner.at_rest_group(&g.id)) {
            return Err("a slideshow is running; phones can switch layers again when it ends".into());
        }
        Ok(())
    }
}

/// The first slide of `run` from `start` whose place is on, going forward or back, round the
/// end; none when every slide is off.
fn slide_from(run: &GroupRun, start: usize, forward: bool) -> Option<usize> {
    let count = run.state.members.len();
    (0..count)
        .map(|n| if forward { (start + n) % count } else { (start + count - n) % count })
        .find(|&k| run.state.places[k].on != Some(false))
}
