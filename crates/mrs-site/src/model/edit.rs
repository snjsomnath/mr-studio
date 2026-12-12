//! Editing the things of a table (docs/authoring-model.md, "The verbs"): each function is one
//! command of the editor and the MCP, one undo, applied to `site.json` format 4 as data. The host
//! checks the result with the rest of the site and saves it; nothing here touches a file.
//!
//! A place is named by `At`: the controller's list (`top`), Base, At rest or a group, and the
//! position in it. Everything is referenced by id, so moving an item moves its id, reusing it
//! puts its id in a second place, and making it separate copies it under a new id.

use serde::Deserialize;
use serde_json::{Map, Value};

use super::{Card, Data, Group, GroupKind, Layer, Member, Place, TopItem};
use crate::{is_instance_id, ButtonSide, SiteManifest};

/// The list a place is in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Slot {
    Top,
    Base,
    AtRest,
    Group(String),
}

/// A place: a list and the position in it. Without `index`, the end of the list (for adding),
/// or the first place that holds the item (for naming one).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct At {
    pub slot: Slot,
    pub index: Option<usize>,
}

impl<'de> Deserialize<'de> for At {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Raw {
            r#in: String,
            #[serde(default)]
            index: Option<usize>,
        }
        let raw = Raw::deserialize(d)?;
        let slot = match raw.r#in.as_str() {
            "top" => Slot::Top,
            "base" => Slot::Base,
            "at_rest" => Slot::AtRest,
            group => Slot::Group(group.to_string()),
        };
        Ok(At { slot, index: raw.index })
    }
}

impl At {
    pub fn new(slot: Slot) -> Self {
        Self { slot, index: None }
    }

    fn name(&self) -> String {
        match &self.slot {
            Slot::Top => "the controller's list".into(),
            Slot::Base => "Base".into(),
            Slot::AtRest => "At rest".into(),
            Slot::Group(id) => format!("'{id}'"),
        }
    }
}

type Done = Result<String, String>;

/// The refs of a list, in order.
fn refs(m: &SiteManifest, slot: &Slot) -> Result<Vec<String>, String> {
    Ok(match slot {
        Slot::Top => m.top.iter().map(|t| t.r#ref.clone()).collect(),
        Slot::Base => m.base.iter().map(|t| t.r#ref.clone()).collect(),
        Slot::AtRest => m.at_rest.iter().map(|t| t.r#ref.clone()).collect(),
        Slot::Group(id) => {
            m.groups.get(id).ok_or_else(|| format!("there is no group '{id}'"))?.members.iter().map(|t| t.r#ref.clone()).collect()
        }
    })
}

/// Where `r` sits in `at`'s list: `at.index` if it names `r`, else the first place holding it.
fn find(m: &SiteManifest, at: &At, r: &str) -> Result<usize, String> {
    let list = refs(m, &at.slot)?;
    match at.index {
        Some(i) if list.get(i).is_some_and(|x| x == r) => Ok(i),
        Some(i) => Err(format!("place {i} of {} does not hold '{r}'", at.name())),
        None => list.iter().position(|x| x == r).ok_or_else(|| format!("{} does not hold '{r}'", at.name())),
    }
}

/// Takes the entry at `index` out of a list, with its place.
fn take(m: &mut SiteManifest, slot: &Slot, index: usize) -> Result<Entry, String> {
    let gone = || format!("place {index} is empty");
    Ok(match slot {
        Slot::Top => (index < m.top.len()).then(|| Entry::Top(m.top.remove(index))).ok_or_else(gone)?,
        Slot::Base => (index < m.base.len()).then(|| Entry::Member(m.base.remove(index))).ok_or_else(gone)?,
        Slot::AtRest => (index < m.at_rest.len()).then(|| Entry::Member(m.at_rest.remove(index))).ok_or_else(gone)?,
        Slot::Group(id) => {
            let members = &mut m.groups.get_mut(id).ok_or_else(|| format!("there is no group '{id}'"))?.members;
            (index < members.len()).then(|| Entry::Member(members.remove(index))).ok_or_else(gone)?
        }
    })
}

/// Puts an entry into a list at `index` (the end without one). A top entry keeps its labels
/// only when it goes back to the top; a member keeps its place only inside groups and lists.
fn put(m: &mut SiteManifest, slot: &Slot, index: Option<usize>, entry: Entry) -> Result<(), String> {
    match slot {
        Slot::Top => {
            let item = match entry {
                Entry::Top(item) => item,
                Entry::Member(member) => TopItem::new(member.r#ref),
            };
            let at = index.unwrap_or(m.top.len()).min(m.top.len());
            m.top.insert(at, item);
        }
        Slot::Base | Slot::AtRest | Slot::Group(_) => {
            let member = match entry {
                Entry::Member(member) => member,
                Entry::Top(item) => Member::new(item.r#ref),
            };
            let list = match slot {
                Slot::Base => &mut m.base,
                Slot::AtRest => &mut m.at_rest,
                Slot::Group(id) => &mut m.groups.get_mut(id).ok_or_else(|| format!("there is no group '{id}'"))?.members,
                Slot::Top => unreachable!(),
            };
            let at = index.unwrap_or(list.len()).min(list.len());
            list.insert(at, member);
        }
    }
    Ok(())
}

enum Entry {
    Top(TopItem),
    Member(Member),
}

/// Every place an item sits, as `At` with an index.
pub fn places(m: &SiteManifest, r: &str) -> Vec<At> {
    let mut out = Vec::new();
    let mut slots = vec![Slot::Top, Slot::Base, Slot::AtRest];
    slots.extend(m.groups.keys().map(|id| Slot::Group(id.clone())));
    for slot in slots {
        for (i, x) in refs(m, &slot).unwrap_or_default().iter().enumerate() {
            if x == r {
                out.push(At { slot: slot.clone(), index: Some(i) });
            }
        }
    }
    out
}

/// A free id from `wanted`: itself, else `wanted-2`, `-3`…
pub fn free_id(m: &SiteManifest, wanted: &str) -> String {
    let base: String = wanted.chars().take(36).collect();
    let taken = |id: &str| m.layers.contains_key(id) || m.groups.contains_key(id);
    if !taken(wanted) {
        return wanted.to_string();
    }
    (2..).map(|n| format!("{base}-{n}")).find(|id| !taken(id)).expect("ids run out never")
}

fn name_of(m: &SiteManifest, r: &str) -> String {
    let card = m.layers.get(r).map(|l| &l.card).or_else(|| m.groups.get(r).map(|g| &g.card));
    card.and_then(|c| c.name.clone()).unwrap_or_else(|| r.to_string())
}

/// Merges a JSON patch into `value`: objects merge key by key, `null` removes a key, anything else replaces.
fn merge(value: &mut Value, patch: &Value) {
    match (value, patch) {
        (Value::Object(into), Value::Object(from)) => {
            for (k, v) in from {
                if v.is_null() {
                    into.remove(k);
                } else {
                    merge(into.entry(k.clone()).or_insert(Value::Null), v);
                }
            }
        }
        (slot, v) => *slot = v.clone(),
    }
}

fn patched<T: serde::Serialize + serde::de::DeserializeOwned>(value: &T, patch: &Value, what: &str) -> Result<T, String> {
    let mut json = serde_json::to_value(value).map_err(|e| e.to_string())?;
    merge(&mut json, patch);
    serde_json::from_value(json).map_err(|e| format!("{what}: {e}"))
}

/// The button of the controller's list a new layer is put beside (`layer.create`'s `like`).
#[derive(Debug, Clone, Copy)]
pub struct Beside<'a> {
    pub r#ref: &'a str,
    /// Whether it takes the neighbour's labels too. Layers made several in one trip take only
    /// its rail: they are often made into a slideshow or set next, which gets a label of its own.
    pub labels: bool,
}

impl<'a> Beside<'a> {
    pub fn of(r#ref: &'a str) -> Self {
        Self { r#ref, labels: true }
    }
}

/// `layer.create`: adds a layer to the library and, with `at`, places it there.
pub fn layer_create(
    m: &mut SiteManifest,
    id: Option<&str>,
    layer: Layer,
    at: Option<At>,
    place: Place,
    like: Option<Beside>,
) -> Result<(String, String), String> {
    let wanted = id
        .map(str::to_string)
        .or_else(|| layer.package.clone().map(|p| p.trim_start_matches("./layers/").to_string()))
        .unwrap_or_else(|| "layer".into());
    if id.is_some() && (m.layers.contains_key(&wanted) || m.groups.contains_key(&wanted)) {
        return Err(format!("'{wanted}' is taken"));
    }
    if !is_instance_id(&wanted) && id.is_some() {
        return Err("an id is lowercase letters, digits and dashes, up to 40".into());
    }
    let id = free_id(m, &wanted.chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == '-').collect::<String>());
    let name = layer.card.name.clone().unwrap_or_else(|| id.clone());
    let mut layer = layer;
    settings_to_data(m, &mut layer);
    m.layers.insert(id.clone(), layer);
    if let Some(at) = at {
        // Put beside a button of the controller's list (`like`), it takes that button's labels and
        // rail, as a new slide takes the place of the one picked: no labelling after adding.
        let neighbour =
            like.and_then(|b| m.top.iter().find(|t| t.r#ref == b.r#ref).map(|n| (n, b.labels))).filter(|_| at.slot == Slot::Top);
        let entry = match neighbour {
            Some((n, true)) => Entry::Top(TopItem { r#ref: id.clone(), labels: n.labels.clone(), side: n.side, hidden: false }),
            // Its rail only: a labelled neighbour's rail is its label's.
            Some((n, false)) => {
                let side = n.side.or_else(|| n.labels.iter().find_map(|l| m.labels.iter().find(|x| &x.name == l).and_then(|x| x.side)));
                Entry::Top(TopItem { r#ref: id.clone(), labels: Vec::new(), side, hidden: false })
            }
            None => Entry::Member(Member { r#ref: id.clone(), place }),
        };
        put(m, &at.slot, at.index, entry)?;
    }
    Ok((id, format!("Added {name}")))
}

/// A layer drawn by an analysis's package keeps none of the analysis's settings: they go to the
/// analysis data it draws (made when it draws none yet), so every layer drawing it follows them.
fn settings_to_data(m: &mut SiteManifest, layer: &mut Layer) {
    let Some(analysis) = layer.package.as_deref().and_then(super::analysis::get) else {
        return;
    };
    let target =
        layer.draws.iter().find(|d| m.data.get(*d).and_then(|d| d.analysis.as_ref()).is_some_and(|a| a.kind == analysis.kind)).cloned();
    match target {
        Some(id) => {
            let moved: Vec<(String, Value)> =
                analysis.settings.iter().filter_map(|k| layer.settings.remove(k).map(|v| (k.clone(), v))).collect();
            if let Some(a) = m.data.get_mut(&id).and_then(|d| d.analysis.as_mut()) {
                a.settings.extend(moved);
            }
        }
        None => analysis_data(&mut m.data, layer),
    }
}

/// `layer.update`: merges a partial layer into it.
pub fn layer_update(m: &mut SiteManifest, id: &str, patch: &Value) -> Done {
    let layer = m.layers.get(id).ok_or_else(|| format!("there is no layer '{id}'"))?;
    if !patch.is_object() {
        return Err("patch is part of a layer, such as { \"settings\": { \"hour\": 9 } }".into());
    }
    let mut next: Layer = patched(layer, patch, &format!("layer '{id}'"))?;
    let keys: Vec<&str> = patch.as_object().map(|o| o.keys().map(String::as_str).collect()).unwrap_or_default();
    settings_to_data(m, &mut next);
    m.layers.insert(id.to_string(), next);
    Ok(format!("Changed {} of {}", keys.join(", "), name_of(m, id)))
}

/// `data.update`: merges a partial dataset into it: its name, credit and licence, and an
/// analysis's settings (`{ "analysis": { "settings": { "mode": "day" } } }`). Where it comes from
/// (`source`, `path`, `feed`) is changed by bringing data in again, not here.
pub fn data_update(m: &mut SiteManifest, id: &str, patch: &Value) -> Done {
    let data = m.data.get(id).ok_or_else(|| format!("there is no data '{id}'"))?;
    let Some(object) = patch.as_object() else {
        return Err("patch is part of a dataset, such as { \"credit\": \"Lantmäteriet\" }".into());
    };
    if let Some(key) = object.keys().find(|k| !["name", "credit", "licence", "analysis", "expects"].contains(&k.as_str())) {
        return Err(format!("'{key}' of a dataset is not changed here; bring the data in again to change where it comes from"));
    }
    if object.get("analysis").is_some_and(|a| a.as_object().is_none_or(|a| a.keys().any(|k| k != "settings"))) {
        return Err("only an analysis's settings change, as { \"analysis\": { \"settings\": { … } } }".into());
    }
    if object.contains_key("analysis") && data.analysis.is_none() {
        return Err(format!("'{id}' is not made by an analysis"));
    }
    let next: Data = patched(data, patch, &format!("data '{id}'"))?;
    if let Some(problem) = next.problem() {
        return Err(problem.to_string());
    }
    let keys: Vec<&str> = object.keys().map(String::as_str).collect();
    let name = next.name.clone().unwrap_or_else(|| id.to_string());
    m.data.insert(id.to_string(), next);
    Ok(format!("Changed {} of {name}", keys.join(", ").replace("analysis", "the settings")))
}

/// `layer.remove`: takes it out of the library and every place. Refused while it is used in
/// more than one place, unless `everywhere`.
pub fn layer_remove(m: &mut SiteManifest, id: &str, everywhere: bool) -> Done {
    if !m.layers.contains_key(id) {
        return Err(format!("there is no layer '{id}'"));
    }
    let name = name_of(m, id);
    let at = places(m, id);
    if at.len() > 1 && !everywhere {
        let list: Vec<String> = at.iter().map(At::name).collect();
        return Err(format!(
            "{name} is used in {} places ({}); remove it everywhere, or take it out of one place",
            at.len(),
            list.join(", ")
        ));
    }
    remove_ref(m, id);
    m.layers.remove(id);
    Ok(format!("Removed {name}"))
}

fn remove_ref(m: &mut SiteManifest, r: &str) {
    m.top.retain(|t| t.r#ref != r);
    m.base.retain(|t| t.r#ref != r);
    m.at_rest.retain(|t| t.r#ref != r);
    for group in m.groups.values_mut() {
        group.members.retain(|t| t.r#ref != r);
    }
}

/// `group.make`: a group of `members`. They leave their places (their first place in `at`'s
/// list, or anywhere outside groups when `at` is absent), and the group takes the first one's place.
pub fn group_make(
    m: &mut SiteManifest,
    kind: GroupKind,
    members: &[String],
    id: Option<&str>,
    at: Option<At>,
    card: Card,
    settings: Map<String, Value>,
) -> Result<(String, String), String> {
    if members.is_empty() {
        return Err("a group needs members".into());
    }
    for r in members {
        if !m.layers.contains_key(r) && !m.groups.contains_key(r) {
            return Err(format!("'{r}' is neither a layer nor a group"));
        }
    }
    let (fewest, most) = kind.members();
    if members.len() < fewest.max(1) || members.len() > most {
        return Err(match kind {
            GroupKind::Reveal => "a reveal holds one or two members".into(),
            GroupKind::Slideshow => "a slideshow holds two or more members".into(),
            GroupKind::Set => "a set needs a main layer".into(),
        });
    }
    let wanted = id.map(str::to_string).unwrap_or_else(|| match kind {
        GroupKind::Set => format!("{}-set", members[0]),
        GroupKind::Reveal => format!("{}-reveal", members[0]),
        GroupKind::Slideshow => "slideshow".into(),
    });
    if id.is_some() && (m.layers.contains_key(&wanted) || m.groups.contains_key(&wanted)) {
        return Err(format!("'{wanted}' is taken"));
    }
    let gid = free_id(m, &wanted);
    // Where the group goes: the first member's place in the list named, else its first place outside groups.
    let slot = at.as_ref().map(|a| a.slot.clone());
    let mut taken_places: Vec<Member> = Vec::new();
    let mut first: Option<(Slot, usize, Option<TopItem>)> = None;
    for r in members {
        let found = places(m, r).into_iter().find(|p| match &slot {
            Some(s) => &p.slot == s,
            None => !matches!(p.slot, Slot::Group(_)),
        });
        let mut place = Place::default();
        if let Some(p) = found {
            let index = p.index.expect("places have indices");
            let entry = take(m, &p.slot, index)?;
            if let Entry::Member(member) = &entry {
                place = member.place.clone();
            }
            if first.is_none() {
                let top = match entry {
                    Entry::Top(item) => Some(item),
                    Entry::Member(_) => None,
                };
                first = Some((p.slot.clone(), index, top));
            } else if let Some((s, i, _)) = &mut first {
                // A member taken before the first one's place moves it up.
                if *s == p.slot && index < *i {
                    *i -= 1;
                }
            }
        }
        taken_places.push(Member { r#ref: r.clone(), place });
    }
    let name = card.name.clone().unwrap_or_else(|| name_of(m, &members[0]));
    m.groups.insert(gid.clone(), Group { kind, members: taken_places, settings, card });
    match (at, first) {
        (Some(at), first) if at.index.is_some() => {
            // The group takes the first member's place in the list, labels and side included.
            let entry = match first {
                Some((slot, _, Some(item))) if slot == at.slot => Entry::Top(TopItem { r#ref: gid.clone(), ..item }),
                _ => Entry::Member(Member::new(gid.clone())),
            };
            put(m, &at.slot, at.index, entry)?
        }
        (_, Some((slot, index, top))) => {
            let entry = match top {
                Some(item) => Entry::Top(TopItem { r#ref: gid.clone(), ..item }),
                None => Entry::Member(Member::new(gid.clone())),
            };
            put(m, &slot, Some(index), entry)?;
        }
        (Some(at), None) => put(m, &at.slot, None, Entry::Member(Member::new(gid.clone())))?,
        (None, None) => put(m, &Slot::Top, None, Entry::Member(Member::new(gid.clone())))?,
    }
    let what = match kind {
        GroupKind::Set => "a layer set",
        GroupKind::Reveal => "a reveal",
        GroupKind::Slideshow => "a slideshow",
    };
    Ok((gid, format!("Made {what} of {name}")))
}

/// `group.make` with `places: "keep"`: a group beside its members. They keep every place they
/// have; the group goes where `at` says, or into the library only. It may start with no members.
pub fn group_new(
    m: &mut SiteManifest,
    kind: GroupKind,
    members: &[String],
    id: Option<&str>,
    at: Option<At>,
    card: Card,
    settings: Map<String, Value>,
) -> Result<(String, String), String> {
    for r in members {
        if !m.layers.contains_key(r) && !m.groups.contains_key(r) {
            return Err(format!("'{r}' is neither a layer nor a group"));
        }
    }
    if members.len() > kind.members().1 {
        return Err("a reveal holds one or two members".into());
    }
    let wanted = id.unwrap_or("group");
    if id.is_some() && (m.layers.contains_key(wanted) || m.groups.contains_key(wanted)) {
        return Err(format!("'{wanted}' is taken"));
    }
    if id.is_some() && !is_instance_id(wanted) {
        return Err("an id is lowercase letters, digits and dashes, up to 40".into());
    }
    let gid = free_id(m, wanted);
    let name = card.name.clone().or_else(|| members.first().map(|r| name_of(m, r))).unwrap_or_else(|| gid.clone());
    let list = members.iter().map(|r| Member::new(r.clone())).collect();
    m.groups.insert(gid.clone(), Group { kind, members: list, settings, card });
    if let Some(at) = at {
        put(m, &at.slot, at.index, Entry::Member(Member::new(gid.clone())))?;
    }
    Ok((gid, format!("Made a group of {name}")))
}

/// `group.update`: the group's own settings and card, merged.
pub fn group_update(m: &mut SiteManifest, id: &str, settings: Option<&Value>, card: Option<&Value>, members: Option<Vec<Member>>) -> Done {
    let group = m.groups.get(id).ok_or_else(|| format!("there is no group '{id}'"))?;
    let mut next = group.clone();
    if let Some(members) = members {
        for member in &members {
            let r = &member.r#ref;
            if r == id || (!m.layers.contains_key(r) && !m.groups.contains_key(r)) {
                return Err(format!("'{r}' is neither a layer nor another group"));
            }
            if contains(m, r, id) {
                return Err(format!("'{r}' holds this group, so it cannot go inside it"));
            }
        }
        next.members = members;
    }
    if let Some(patch) = settings {
        let mut value = Value::Object(next.settings);
        merge(&mut value, patch);
        let Value::Object(map) = value else { return Err("settings is an object".into()) };
        next.settings = map;
    }
    if let Some(patch) = card {
        next.card = patched(&next.card, patch, &format!("group '{id}', card"))?;
    }
    m.groups.insert(id.to_string(), next);
    Ok(format!("Changed {}", name_of(m, id)))
}

/// `group.convert`: Change to…, keeping the members. A set keeps layers only; settings of the old
/// kind go.
pub fn group_convert(m: &mut SiteManifest, id: &str, kind: GroupKind) -> Done {
    let group = m.groups.get(id).ok_or_else(|| format!("there is no group '{id}'"))?;
    let (fewest, most) = kind.members();
    let n = group.members.len();
    if n < fewest || n > most {
        return Err(format!(
            "{} has {n} members; {}",
            name_of(m, id),
            match kind {
                GroupKind::Reveal => "a reveal holds one or two",
                GroupKind::Slideshow => "a slideshow holds two or more",
                GroupKind::Set => "a set needs at least one",
            }
        ));
    }
    if kind == GroupKind::Set && group.members.iter().any(|x| m.groups.contains_key(&x.r#ref)) {
        return Err("a set holds layers only; ungroup the groups inside it first".into());
    }
    let group = m.groups.get_mut(id).expect("checked");
    if group.kind != kind {
        group.kind = kind;
        group.settings.clear();
    }
    Ok(format!(
        "Changed {} to a {}",
        name_of(m, id),
        match kind {
            GroupKind::Set => "layer set",
            GroupKind::Reveal => "reveal",
            GroupKind::Slideshow => "slideshow",
        }
    ))
}

/// `group.ungroup`: the members take the group's places, in order, and the group goes.
pub fn group_ungroup(m: &mut SiteManifest, id: &str) -> Done {
    let group = m.groups.get(id).cloned().ok_or_else(|| format!("there is no group '{id}'"))?;
    let name = name_of(m, id);
    for at in places(m, id).into_iter().rev() {
        let index = at.index.expect("places have indices");
        let entry = take(m, &at.slot, index)?;
        for (n, member) in group.members.iter().enumerate() {
            let entry = match (&entry, &at.slot) {
                (Entry::Top(item), Slot::Top) => Entry::Top(TopItem { r#ref: member.r#ref.clone(), ..item.clone() }),
                _ => Entry::Member(Member::new(member.r#ref.clone())),
            };
            // Top lists an item once: one already there stays where it is.
            if at.slot == Slot::Top && m.top.iter().any(|t| t.r#ref == member.r#ref) {
                continue;
            }
            put(m, &at.slot, Some(index + n), entry)?;
        }
    }
    m.groups.remove(id);
    Ok(format!("Ungrouped {name}"))
}

/// `group.move`: moves an item from one place to another (a drag), or with `reuse` places it in
/// `to` as well (an Alt-drag). Inside the same list it reorders.
pub fn group_move(m: &mut SiteManifest, r: &str, from: Option<&At>, to: &At, reuse: bool) -> Done {
    if !m.layers.contains_key(r) && !m.groups.contains_key(r) {
        return Err(format!("'{r}' is neither a layer nor a group"));
    }
    let name = name_of(m, r);
    if let Slot::Group(g) = &to.slot {
        if g == r || contains(m, r, g) {
            return Err(format!("{name} cannot go inside itself"));
        }
    }
    if to.slot == Slot::Top && !matches!(from.map(|f| &f.slot), Some(Slot::Top)) && m.top.iter().any(|t| t.r#ref == r) {
        return Err(format!("{name} is already in the controller's list"));
    }
    let entry = match (from, reuse) {
        (Some(from), false) => {
            let index = find(m, from, r)?;
            let entry = take(m, &from.slot, index)?;
            // Moving down the same list: the gap left closes before the place it goes.
            let index_to = match to.index {
                Some(t) if from.slot == to.slot && t > index => Some(t - 1),
                other => other,
            };
            put(m, &to.slot, index_to, entry)?;
            return Ok(format!("Moved {name} to {}", to.name()));
        }
        (Some(from), true) => {
            find(m, from, r)?;
            Entry::Member(Member::new(r))
        }
        (None, _) => Entry::Member(Member::new(r)),
    };
    put(m, &to.slot, to.index, entry)?;
    Ok(if reuse { format!("Used {name} in {} too", to.name()) } else { format!("Placed {name} in {}", to.name()) })
}

/// Whether group `outer`'s members include `wanted`, directly or deeper.
fn contains(m: &SiteManifest, outer: &str, wanted: &str) -> bool {
    let mut stack = vec![outer.to_string()];
    let mut seen = std::collections::BTreeSet::new();
    while let Some(id) = stack.pop() {
        if !seen.insert(id.clone()) {
            continue;
        }
        if let Some(g) = m.groups.get(&id) {
            for member in &g.members {
                if member.r#ref == wanted {
                    return true;
                }
                stack.push(member.r#ref.clone());
            }
        }
    }
    false
}

/// `group.separate`: Make separate. The item at `at` becomes a copy of its own under a new id;
/// its other places keep the original. A group's copy shares its members.
pub fn group_separate(m: &mut SiteManifest, r: &str, at: &At) -> Result<(String, String), String> {
    let index = find(m, at, r)?;
    let name = name_of(m, r);
    let copy = free_id(m, r);
    if let Some(layer) = m.layers.get(r).cloned() {
        m.layers.insert(copy.clone(), layer);
    } else if let Some(group) = m.groups.get(r).cloned() {
        m.groups.insert(copy.clone(), group);
    } else {
        return Err(format!("'{r}' is neither a layer nor a group"));
    }
    match &at.slot {
        Slot::Top => m.top[index].r#ref = copy.clone(),
        Slot::Base => m.base[index].r#ref = copy.clone(),
        Slot::AtRest => m.at_rest[index].r#ref = copy.clone(),
        Slot::Group(g) => m.groups.get_mut(g).expect("found above").members[index].r#ref = copy.clone(),
    }
    Ok((copy, format!("Made {name} in {} separate", at.name())))
}

/// `place.remove`: takes an item out of one place. It stays in the library and its other places.
pub fn place_remove(m: &mut SiteManifest, r: &str, at: &At) -> Done {
    let index = find(m, at, r)?;
    let name = name_of(m, r);
    take(m, &at.slot, index)?;
    Ok(format!("Took {name} out of {}", at.name()))
}

/// `group.remove`: deletes a group from the library and every place. Its members go with it,
/// deeper ones too, unless something else still uses them. Refused while the group itself is
/// used in more than one place, unless `everywhere`. With `keep_members` only the group goes
/// and its members stay in the library.
pub fn group_remove(m: &mut SiteManifest, id: &str, everywhere: bool, keep_members: bool) -> Done {
    if !m.groups.contains_key(id) {
        return Err(format!("there is no group '{id}'"));
    }
    let name = name_of(m, id);
    let at = places(m, id);
    if at.len() > 1 && !everywhere {
        let list: Vec<String> = at.iter().map(At::name).collect();
        return Err(format!(
            "{name} is used in {} places ({}); remove it everywhere, or take it out of one place",
            at.len(),
            list.join(", ")
        ));
    }
    if keep_members {
        // Only the group goes: what it held stays in the library (`members: "keep"`).
        remove_ref(m, id);
        m.groups.remove(id);
        return Ok(format!("Removed {name}"));
    }
    let mut gone = vec![id.to_string()];
    let mut n = 0;
    while let Some(r) = gone.pop() {
        remove_ref(m, &r);
        let members = m.groups.remove(&r).map(|g| g.members).unwrap_or_default();
        m.layers.remove(&r);
        n += 1;
        for member in members {
            if places(m, &member.r#ref).is_empty() && !gone.contains(&member.r#ref) {
                gone.push(member.r#ref);
            }
        }
    }
    Ok(if n > 1 { format!("Removed {name} and what only it used") } else { format!("Removed {name}") })
}

/// `layer.duplicate` and `group.duplicate`: a deep copy under new ids, placed just after the
/// item's place in `at` (its first place without one). A group's copy holds copies of its
/// members, so editing the copy never changes the original.
pub fn duplicate(m: &mut SiteManifest, r: &str, at: Option<&At>) -> Result<(String, String), String> {
    if !m.layers.contains_key(r) && !m.groups.contains_key(r) {
        return Err(format!("'{r}' is neither a layer nor a group"));
    }
    let name = name_of(m, r);
    let copy = copy_deep(m, r, &mut std::collections::BTreeMap::new());
    if let Some(card_name) = m.layers.get(r).map(|l| &l.card).or_else(|| m.groups.get(r).map(|g| &g.card)).and_then(|c| c.name.clone()) {
        let named = format!("{card_name} copy");
        if let Some(l) = m.layers.get_mut(&copy) {
            l.card.name = Some(named);
        } else if let Some(g) = m.groups.get_mut(&copy) {
            g.card.name = Some(named);
        }
    }
    let place = match at {
        Some(at) => Some(At { slot: at.slot.clone(), index: Some(find(m, at, r)?) }),
        None => places(m, r).into_iter().next(),
    };
    if let Some(p) = place {
        let index = p.index.expect("places have indices");
        let entry = match &p.slot {
            Slot::Top => Entry::Top(TopItem { r#ref: copy.clone(), ..m.top[index].clone() }),
            Slot::Base => Entry::Member(Member { r#ref: copy.clone(), place: m.base[index].place.clone() }),
            Slot::AtRest => Entry::Member(Member { r#ref: copy.clone(), place: m.at_rest[index].place.clone() }),
            Slot::Group(g) => {
                let member = &m.groups[g].members[index];
                Entry::Member(Member { r#ref: copy.clone(), place: member.place.clone() })
            }
        };
        put(m, &p.slot, Some(index + 1), entry)?;
    }
    Ok((copy, format!("Duplicated {name}")))
}

/// Copies `r` and, for a group, its members under new ids; an item met twice is copied once.
fn copy_deep(m: &mut SiteManifest, r: &str, done: &mut std::collections::BTreeMap<String, String>) -> String {
    if let Some(copy) = done.get(r) {
        return copy.clone();
    }
    let copy = free_id(m, r);
    if let Some(layer) = m.layers.get(r).cloned() {
        m.layers.insert(copy.clone(), layer);
        done.insert(r.to_string(), copy.clone());
    } else if let Some(mut group) = m.groups.get(r).cloned() {
        // Hold the id while the members are copied.
        m.groups.insert(copy.clone(), Group { members: Vec::new(), ..group.clone() });
        done.insert(r.to_string(), copy.clone());
        for member in &mut group.members {
            member.r#ref = copy_deep(m, &member.r#ref, done);
        }
        m.groups.insert(copy.clone(), group);
    }
    copy
}

/// `place.set`: the settings of one place. A member's place is `on`, `opacity`, `volume`,
/// `seconds`, `transition`, `transition_s`, `then`, `time` and `switchable`; a `top` entry's is
/// `labels`, `side` and `hidden`.
pub fn place_set(m: &mut SiteManifest, at: &At, patch: &Value) -> Done {
    let index = at.index.ok_or("name the place by its index")?;
    if !patch.is_object() {
        return Err("patch is an object of the place's settings".into());
    }
    match &at.slot {
        Slot::Top => {
            let item = m.top.get(index).cloned().ok_or_else(|| format!("place {index} of the controller's list is empty"))?;
            let next: TopItem = patched(&item, patch, "the controller's list")?;
            if next.r#ref != item.r#ref {
                return Err("a place's settings never change what it shows".into());
            }
            for label in &next.labels {
                if !m.labels.iter().any(|l| &l.name == label) {
                    m.labels.push(super::Label { name: label.clone(), side: None });
                }
            }
            let name = name_of(m, &item.r#ref);
            m.top[index] = next;
            Ok(format!("Changed where {name} sits on the controller"))
        }
        slot => {
            let list = match slot {
                Slot::Base => &mut m.base,
                Slot::AtRest => &mut m.at_rest,
                Slot::Group(g) => &mut m.groups.get_mut(g).ok_or_else(|| format!("there is no group '{g}'"))?.members,
                Slot::Top => unreachable!(),
            };
            let member = list.get(index).cloned().ok_or_else(|| format!("place {index} of {} is empty", at.name()))?;
            let place: Place = patched(&member.place, patch, "place")?;
            list[index].place = place;
            let name = name_of(m, &member.r#ref);
            Ok(format!("Changed {name} in {}", at.name()))
        }
    }
}

/// `label.update`: a label's rail, and with `rename` its name on every item that carries it.
pub fn label_update(
    m: &mut SiteManifest,
    name: &str,
    side: Option<Option<ButtonSide>>,
    rename: Option<&str>,
    order: Option<usize>,
) -> Done {
    let mut at = m.labels.iter().position(|l| l.name == name).ok_or_else(|| format!("there is no label '{name}'"))?;
    if let Some(side) = side {
        m.labels[at].side = side;
    }
    if let Some(order) = order {
        // Its place among the labels: the order of the label groups on the rails.
        let label = m.labels.remove(at);
        at = order.min(m.labels.len());
        m.labels.insert(at, label);
    }
    if let Some(new) = rename {
        let new = new.trim();
        if new.is_empty() {
            return Err("a label needs a name".into());
        }
        if new != name && m.labels.iter().any(|l| l.name == new) {
            return Err(format!("there is a label '{new}' already"));
        }
        m.labels[at].name = new.to_string();
        for item in &mut m.top {
            for label in &mut item.labels {
                if label == name {
                    *label = new.to_string();
                }
            }
        }
    }
    Ok(format!("Changed the label {}", rename.unwrap_or(name)))
}

/// A layer drawn by an analysis's package (Sunlight, Wind…) draws that analysis's computed data:
/// the settings that make the result move from the layer to the data, so every layer drawing it
/// follows them. Layers with the same analysis settings draw the same data.
fn analysis_data(data: &mut std::collections::BTreeMap<String, crate::model::Data>, layer: &mut crate::model::Layer) {
    let Some(analysis) = layer.package.as_deref().and_then(crate::model::analysis::get) else {
        return;
    };
    if !layer.draws.is_empty() {
        return;
    }
    let settings: serde_json::Map<String, serde_json::Value> =
        analysis.settings.iter().filter_map(|k| layer.settings.remove(k).map(|v| (k.clone(), v))).collect();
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
            data.insert(id.clone(), Data { analysis: Some(made), ..crate::model::Data::empty(crate::model::DataSource::Analysis) });
            id
        }
    };
    layer.draws.push(id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn table() -> SiteManifest {
        let mut m: SiteManifest = serde_json::from_value(json!({
            "format": 4, "id": "t", "name": "t", "origin": { "lon": 11.97, "lat": 57.69 }, "extent": { "width_m": 100, "height_m": 60 }, "scene": { "cell_m": 1 },
            "layers": { "sun": { "package": "sunlight" }, "wind": { "package": "wind" }, "trees": { "package": "trees" }, "map": { "package": "basemap" } },
            "base": [{ "ref": "map" }],
            "top": [{ "ref": "sun" }, { "ref": "wind", "labels": ["Simulations"] }, { "ref": "trees" }],
            "labels": [{ "name": "Simulations", "side": "left" }]
        }))
        .unwrap();
        m.groups.clear();
        m
    }

    fn at(slot: &str, index: Option<usize>) -> At {
        serde_json::from_value(json!({ "in": slot, "index": index })).unwrap()
    }

    fn top(m: &SiteManifest) -> Vec<&str> {
        m.top.iter().map(|t| t.r#ref.as_str()).collect()
    }

    #[test]
    fn making_a_group_puts_it_where_the_first_member_was() {
        let mut m = table();
        let (id, said) =
            group_make(&mut m, GroupKind::Set, &["wind".into(), "trees".into()], None, None, Card::default(), Map::new()).unwrap();
        assert_eq!(id, "wind-set");
        assert_eq!(top(&m), ["sun", "wind-set"]);
        assert_eq!(m.top[1].labels, ["Simulations"], "the first member's label goes with the place");
        assert!(said.starts_with("Made a layer set"));
        // Change to a reveal, then ungroup: back where they were.
        group_convert(&mut m, &id, GroupKind::Reveal).unwrap();
        assert_eq!(m.groups[&id].kind, GroupKind::Reveal);
        group_ungroup(&mut m, &id).unwrap();
        assert_eq!(top(&m), ["sun", "wind", "trees"]);
        assert!(m.groups.is_empty());
    }

    #[test]
    fn a_group_made_from_the_editor_keeps_the_first_members_label() {
        // The editor names the place (the list and the first member's index): found re-walking Chalmers.
        let mut m = table();
        let (id, _) = group_make(
            &mut m,
            GroupKind::Set,
            &["wind".into(), "trees".into()],
            None,
            Some(at("top", Some(1))),
            Card::default(),
            Map::new(),
        )
        .unwrap();
        assert_eq!(top(&m), ["sun", id.as_str()]);
        assert_eq!(m.top[1].labels, ["Simulations"]);
    }

    #[test]
    fn a_group_refuses_counts_its_kind_cannot_hold() {
        let mut m = table();
        let three: Vec<String> = ["sun", "wind", "trees"].map(String::from).to_vec();
        assert!(group_make(&mut m, GroupKind::Reveal, &three, None, None, Card::default(), Map::new()).is_err());
        assert!(group_make(&mut m, GroupKind::Slideshow, &three[..1], None, None, Card::default(), Map::new()).is_err());
        let (id, _) = group_make(&mut m, GroupKind::Slideshow, &three, None, None, Card::default(), Map::new()).unwrap();
        assert!(group_convert(&mut m, &id, GroupKind::Reveal).is_err());
    }

    #[test]
    fn moving_reuses_and_never_nests_a_group_in_itself() {
        let mut m = table();
        let (show, _) =
            group_make(&mut m, GroupKind::Slideshow, &["sun".into(), "wind".into()], None, None, Card::default(), Map::new()).unwrap();
        // Alt-drag trees into the slideshow: it stays on the controller too.
        group_move(&mut m, "trees", Some(&at("top", None)), &at(&show, Some(0)), true).unwrap();
        assert_eq!(m.groups[&show].members.iter().map(|x| x.r#ref.as_str()).collect::<Vec<_>>(), ["trees", "sun", "wind"]);
        assert_eq!(places(&m, "trees").len(), 2);
        // Removing a reused layer asks first.
        assert!(layer_remove(&mut m, "trees", false).unwrap_err().contains("2 places"));
        // Make separate: the slideshow's trees become their own layer.
        let (copy, _) = group_separate(&mut m, "trees", &at(&show, None)).unwrap();
        assert_eq!(copy, "trees-2");
        assert_eq!(places(&m, "trees").len(), 1);
        // A group cannot go inside itself.
        assert!(group_move(&mut m, &show, Some(&at("top", None)), &at(&show, None), false).is_err());
        // Reorder inside a list.
        group_move(&mut m, "sun", Some(&at(&show, None)), &at(&show, Some(3)), false).unwrap();
        assert_eq!(m.groups[&show].members.last().unwrap().r#ref, "sun");
    }

    #[test]
    fn a_place_holds_only_the_settings_of_the_place() {
        let mut m = table();
        let (show, _) =
            group_make(&mut m, GroupKind::Slideshow, &["sun".into(), "wind".into()], None, None, Card::default(), Map::new()).unwrap();
        place_set(&mut m, &at(&show, Some(0)), &json!({ "seconds": 12, "time": { "hour": 9 }, "volume": 0.5 })).unwrap();
        let place = &m.groups[&show].members[0].place;
        assert_eq!((place.seconds, place.volume, place.time.as_ref().unwrap().hour), (Some(12.0), Some(0.5), Some(9.0)));
        assert!(place_set(&mut m, &at(&show, Some(0)), &json!({ "hour": 9 })).is_err(), "a layer's settings are not the place's");
        place_set(&mut m, &at("top", Some(0)), &json!({ "labels": ["Stories"], "hidden": true })).unwrap();
        assert!(m.labels.iter().any(|l| l.name == "Stories"), "a new label is added to the list");
        label_update(&mut m, "Stories", Some(Some(ButtonSide::Right)), Some("Tours"), None).unwrap();
        assert_eq!(m.top[0].labels, ["Tours"]);
        label_update(&mut m, "Tours", None, None, Some(0)).unwrap();
        assert_eq!(m.labels[0].name, "Tours", "order moves a label among the labels");
    }

    #[test]
    fn a_datasets_words_and_analysis_settings_change_but_not_its_source() {
        let mut m = table();
        m.data.insert(
            "sun".into(),
            Data {
                analysis: Some(super::super::data::Analysis { kind: "sunlight".into(), settings: Map::new() }),
                ..Data::empty(super::super::DataSource::Analysis)
            },
        );
        m.data.insert("trees".into(), Data::file("data/trees.geojson"));
        data_update(&mut m, "sun", &json!({ "name": "Sun at noon", "analysis": { "settings": { "mode": "day" } } })).unwrap();
        assert_eq!(m.data["sun"].analysis.as_ref().unwrap().settings["mode"], "day");
        data_update(&mut m, "sun", &json!({ "analysis": { "settings": { "mode": null } } })).unwrap();
        assert!(m.data["sun"].analysis.as_ref().unwrap().settings.is_empty(), "null takes a setting back");
        data_update(&mut m, "trees", &json!({ "credit": "Göteborgs Stad" })).unwrap();
        assert_eq!(m.data["trees"].credit.as_deref(), Some("Göteborgs Stad"));
        assert!(data_update(&mut m, "trees", &json!({ "path": "x.geojson" })).is_err(), "where it comes from is not changed here");
        assert!(data_update(&mut m, "trees", &json!({ "analysis": { "settings": {} } })).is_err(), "a file has no analysis");
        assert!(data_update(&mut m, "nope", &json!({})).is_err());
    }

    #[test]
    fn a_new_layer_beside_a_button_takes_its_labels_and_rail() {
        let mut m = table();
        let layer = || Layer { package: Some("stormwater".into()), ..Layer::default() };
        let (id, _) = layer_create(&mut m, None, layer(), Some(at("top", Some(2))), Place::default(), Some(Beside::of("wind"))).unwrap();
        assert_eq!(top(&m), ["sun", "wind", "stormwater", "trees"], "right after the button picked");
        assert_eq!(m.top[2].labels, ["Simulations"], "under the same label, with no labelling after");
        let (other, _) = layer_create(&mut m, None, layer(), Some(at("top", None)), Place::default(), None).unwrap();
        assert!(m.top.last().is_some_and(|t| t.r#ref == other && t.labels.is_empty()), "without a neighbour: the end, unlabelled");
        let (_, _) = layer_create(&mut m, None, layer(), Some(at("base", None)), Place::default(), Some(Beside::of("wind"))).unwrap();
        assert_eq!(m.base.len(), 2, "a neighbour on the controller's list means nothing in Base");
        assert_ne!(id, other);
        let only_rail = Some(Beside { r#ref: "wind", labels: false });
        let (third, _) = layer_create(&mut m, None, layer(), Some(at("top", Some(2))), Place::default(), only_rail).unwrap();
        let t = m.top.iter().find(|t| t.r#ref == third).unwrap();
        assert!(t.labels.is_empty(), "made several in one trip: no label, they are often grouped next");
        assert_eq!(t.side, Some(ButtonSide::Left), "but on the rail of the neighbour's label");
    }

    #[test]
    fn layers_are_created_updated_and_removed() {
        let mut m = table();
        let (id, _) = layer_create(
            &mut m,
            None,
            Layer { package: Some("stormwater".into()), ..Layer::default() },
            Some(at("top", Some(0))),
            Place::default(),
            None,
        )
        .unwrap();
        assert_eq!((id.as_str(), m.top[0].r#ref.as_str()), ("stormwater", "stormwater"));
        assert_eq!(m.layers[&id].draws, ["stormwater"], "an analysis's layer draws its computed data, made with it");
        layer_update(
            &mut m,
            &id,
            &json!({ "settings": { "rain": 40 }, "sound": { "play": { "file": "data/sounds/rain.mp3" }, "when": "value" } }),
        )
        .unwrap();
        assert!(!m.layers[&id].settings.contains_key("rain"), "the rain is the analysis's, not the layer's");
        assert_eq!(m.data["stormwater"].analysis.as_ref().unwrap().settings["rain"], 40);
        assert_eq!(m.layers[&id].params(&m.data)["rain"], 40, "the layer plays with its data's settings");
        assert!(m.layers[&id].sound.is_some());
        layer_update(&mut m, &id, &json!({ "sound": null })).unwrap();
        assert!(m.layers[&id].sound.is_none(), "null takes it away");
        layer_remove(&mut m, &id, false).unwrap();
        assert!(!m.layers.contains_key(&id) && !top(&m).contains(&"stormwater"));
    }

    #[test]
    fn removing_a_group_takes_what_only_it_used_and_duplicating_copies_deep() {
        let mut m = table();
        let (set, _) =
            group_make(&mut m, GroupKind::Set, &["wind".into(), "trees".into()], None, None, Card::default(), Map::new()).unwrap();
        group_move(&mut m, "trees", None, &at("at_rest", None), true).unwrap();
        // Duplicate: the copy holds copies of the members, right after the original.
        let (copy, _) = duplicate(&mut m, &set, None).unwrap();
        assert_eq!(top(&m), ["sun", "wind-set", copy.as_str()]);
        let members: Vec<&str> = m.groups[&copy].members.iter().map(|x| x.r#ref.as_str()).collect();
        assert_eq!(members, ["wind-2", "trees-2"]);
        // Remove the original set: wind goes, trees stays (At rest uses it).
        group_remove(&mut m, &set, false, false).unwrap();
        assert!(!m.layers.contains_key("wind"));
        assert!(m.layers.contains_key("trees"));
        assert!(!m.groups.contains_key(&set));
        // Remove the copy keeping its members: only the group goes.
        group_remove(&mut m, &copy, false, true).unwrap();
        assert!(!m.groups.contains_key(&copy));
        assert!(m.layers.contains_key("wind-2") && m.layers.contains_key("trees-2"));
        assert_eq!(top(&m), ["sun"]);
        // Take trees out of At rest: it stays in the library.
        place_remove(&mut m, "trees", &at("at_rest", None)).unwrap();
        assert!(m.at_rest.is_empty() && m.layers.contains_key("trees"));
    }

    #[test]
    fn a_group_made_with_its_members_staying_and_its_members_replaced() {
        let mut m = table();
        // Made beside its members: they keep their places, the group goes where `at` says.
        let members = ["sun".to_string(), "wind".to_string()];
        let (id, _) =
            group_new(&mut m, GroupKind::Slideshow, &members, Some("tour"), Some(at("top", None)), Card::default(), Map::new()).unwrap();
        assert_eq!(top(&m), ["sun", "wind", "trees", "tour"]);
        // Without a place it is in the library only, and may start empty.
        let (empty, _) = group_new(&mut m, GroupKind::Slideshow, &[], Some("later"), None, Card::default(), Map::new()).unwrap();
        assert!(m.groups[&empty].members.is_empty() && !top(&m).contains(&"later"));
        // Its members replaced, each with its place.
        let members: Vec<Member> =
            serde_json::from_value(json!([{ "ref": "trees", "place": { "seconds": 8 } }, { "ref": "sun" }])).unwrap();
        group_update(&mut m, &id, None, None, Some(members)).unwrap();
        let refs: Vec<&str> = m.groups[&id].members.iter().map(|x| x.r#ref.as_str()).collect();
        assert_eq!(refs, ["trees", "sun"]);
        assert_eq!(m.groups[&id].members[0].place.seconds, Some(8.0));
        // Never itself, something unknown, or a group that holds it.
        let bad = |r: &str| vec![Member::new(r.to_string())];
        assert!(group_update(&mut m, &id, None, None, Some(bad("tour"))).is_err());
        assert!(group_update(&mut m, &id, None, None, Some(bad("nobody"))).is_err());
        group_update(&mut m, "later", None, None, Some(bad("tour"))).unwrap();
        assert!(group_update(&mut m, &id, None, None, Some(bad("later"))).is_err());
    }
}
