//! What can be wrong with a table's data, layers, groups, Base, At rest, the controller's list
//! and labels, in the author's terms (docs/authoring-model.md, "Edge-case rules").

use std::collections::{BTreeMap, BTreeSet};

use super::{DataSource, GroupKind, Layer};
use crate::{is_instance_id, season_ok, Feed, FeedPaging, LayerButton, Site};

impl Site {
    /// Problems with the things of the authoring model.
    pub(crate) fn model_problems(&self) -> Vec<String> {
        let mut out = Vec::new();
        out.extend(self.data_problems());
        out.extend(self.layer_problems());
        out.extend(self.group_problems());
        out.extend(self.placement_problems());
        out
    }

    fn data_problems(&self) -> Vec<String> {
        let mut out = Vec::new();
        for (name, data) in &self.manifest.data {
            let at = format!("data.{name}");
            if name.is_empty()
                || name.len() > 40
                || !name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
            {
                out.push(format!("{at}: a name is lowercase letters, digits, dashes and underscores, up to 40"));
            }
            if let Some(problem) = data.problem() {
                out.push(format!("{at}: {problem}"));
            }
            if let Some(path) = &data.path {
                match self.resolve(path) {
                    None => out.push(format!("{at}.path: '{path}' must be a relative path inside the site folder")),
                    // Data that stays on another computer is not here, and that is fine.
                    Some(full) if !full.exists() && !data.local => out.push(format!("{at}.path: {path} does not exist")),
                    _ => {}
                }
            }
            let web = |url: &str| url.starts_with("https://") || url.starts_with("http://");
            if data.wms.as_ref().is_some_and(|w| !web(&w.url) || w.layers.trim().is_empty()) {
                out.push(format!("{at}.wms: a WMS needs an http(s) url and the names of its layers"));
            }
            if data.tiles.as_deref().is_some_and(|t| !web(t) || !["{z}", "{x}", "{y}"].iter().all(|p| t.contains(p))) {
                out.push(format!("{at}.tiles: an http(s) URL with {{z}}, {{x}} and {{y}}"));
            }
            if let (DataSource::Feed, Some(feed)) = (data.source, &data.feed) {
                out.extend(self.feed_problems(&at, feed));
            }
            out.extend(self.raster_problems(&at, data));
        }
        for (kind, id) in &self.manifest.known {
            match self.manifest.data.get(id) {
                None => out.push(format!("known.{}: '{id}' is not in the library", kind.id())),
                Some(d) if d.known != Some(*kind) => out.push(format!("known.{}: '{id}' is not known {}", kind.id(), kind.words())),
                _ => {}
            }
        }
        out
    }

    /// A GeoTIFF's `crs`, and a raw `.f32` terrain's `cells`.
    fn raster_problems(&self, at: &str, data: &super::Data) -> Vec<String> {
        let mut out = Vec::new();
        let path = data.path.as_deref().unwrap_or("");
        let geotiff = crate::is_geotiff(path);
        if let Some(crs) = data.crs.as_deref() {
            if crate::Crs::parse(crs).is_none() {
                out.push(format!("{at}.crs: '{crs}' is not supported; use one of {}", crate::Crs::SUPPORTED));
            } else if !geotiff {
                out.push(format!("{at}.crs is for a GeoTIFF that does not name its coordinate system"));
            }
        }
        let raw = data.known == Some(super::KnownKind::Terrain) && !geotiff && data.path.is_some();
        match (raw, data.cells) {
            (false, Some(_)) => out.push(format!("{at}.cells is for raw .f32 terrain; a GeoTIFF carries its own size")),
            (true, Some(super::Cells { columns: width, rows: height })) if width > 0 && height > 0 => {
                if let Some(full) = self.resolve(path).filter(|p| p.exists()) {
                    let expected = u64::from(width) * u64::from(height) * 4;
                    let actual = std::fs::metadata(&full).map(|m| m.len()).unwrap_or(0);
                    if actual != expected {
                        out.push(format!("{at}: {path} is {actual} bytes, {width}x{height} f32 needs {expected}"));
                    }
                }
            }
            (true, _) => out.push(format!("{at}: raw .f32 terrain needs its size in cells: {{ \"columns\", \"rows\" }}")),
            _ => {}
        }
        out
    }

    /// A web feed (#820).
    fn feed_problems(&self, data_at: &str, feed: &Feed) -> Vec<String> {
        let mut out = Vec::new();
        let at = format!("{data_at}.feed");
        if !is_instance_id(&feed.source) {
            out.push(format!("{at}.source: name a connection in Sources by its id"));
        }
        if feed.path.contains("://") && !(feed.path.starts_with("https://") || feed.path.starts_with("http://")) {
            out.push(format!("{at}.path: an address starts with http:// or https://"));
        }
        if feed.every_min.is_some_and(|m| !m.is_finite() || m < Feed::MIN_EVERY_MIN) {
            out.push(format!("{at}.every_min: at least {} minutes", Feed::MIN_EVERY_MIN));
        }
        if let Some(venues) = &feed.venues {
            match self.resolve(venues) {
                None => out.push(format!("{at}.venues: '{venues}' leaves the site folder")),
                Some(path) if !path.is_file() => out.push(format!("{at}.venues: '{venues}' does not exist")),
                Some(_) if !venues.to_ascii_lowercase().ends_with(".csv") => out.push(format!("{at}.venues: a venue list is a CSV file")),
                Some(_) => {}
            }
        }
        let colour_ok = |c: &str| {
            c.strip_prefix('@').is_some_and(|slot| !slot.is_empty() && slot.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-'))
                || (c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|ch| ch.is_ascii_hexdigit()))
        };
        let mut group_names = std::collections::BTreeSet::new();
        for (i, group) in feed.groups.iter().enumerate() {
            let g = format!("{at}.groups[{i}]");
            if group.name.trim().is_empty() {
                out.push(format!("{g}.name: a group needs a name"));
            } else if !group_names.insert(group.name.trim().to_lowercase()) {
                out.push(format!("{g}.name: '{}' is used twice", group.name));
            }
            if group.colour.as_deref().is_some_and(|c| !colour_ok(c)) {
                out.push(format!("{g}.colour: a palette slot such as @cat1, or #rrggbb"));
            }
            if let Some(season) = &group.season {
                if !season_ok(season) {
                    out.push(format!("{g}.season: MM-DD/MM-DD, such as 11-15/01-06"));
                }
            }
        }
        if feed.other_colour.as_deref().is_some_and(|c| !colour_ok(c)) {
            out.push(format!("{at}.other_colour: a palette slot such as @neutral, or #rrggbb"));
        }
        if let Some(mapping) = &feed.mapping {
            let picture = |f: &str| {
                f.to_ascii_lowercase().split(['.', '_']).any(|p| {
                    matches!(
                        p,
                        "image"
                            | "images"
                            | "img"
                            | "thumbnail"
                            | "thumb"
                            | "photo"
                            | "photos"
                            | "picture"
                            | "pictures"
                            | "bild"
                            | "bilder"
                    )
                })
            };
            if mapping.keep.iter().any(|f| picture(f)) {
                out.push(format!(
                    "{at}.mapping.keep: pictures from a feed are not kept on the table (their rights are the photographer's)"
                ));
            }
            if mapping.dates.is_some() && mapping.start.is_some() {
                out.push(format!("{at}.mapping: give either dates (a list) or start, not both"));
            }
        }
        if let Some(pages) = &feed.pages {
            if feed.list.is_none() {
                out.push(format!("{at}.pages: say where the list is (list) so pages can be joined"));
            }
            if pages.by == FeedPaging::Next && pages.next.is_none() {
                out.push(format!("{at}.pages.next: say where the next page's address is"));
            }
            if pages.by != FeedPaging::Next && pages.param.is_none() {
                out.push(format!("{at}.pages.param: name the query parameter for the page"));
            }
            if pages.max.is_some_and(|m| m == 0 || m > Feed::MAX_PAGES) {
                out.push(format!("{at}.pages.max: 1 to {}", Feed::MAX_PAGES));
            }
        }
        out
    }

    fn layer_problems(&self) -> Vec<String> {
        let mut out = Vec::new();
        let datasets = self.data();
        for (id, layer) in &self.manifest.layers {
            let at = format!("layer '{id}'");
            if !is_instance_id(id) {
                out.push(format!("{at}: an id is lowercase letters, digits and dashes, up to 40"));
            }
            if self.manifest.groups.contains_key(id) {
                out.push(format!("{at}: a group has this id too; every layer and group needs its own"));
            }
            if let Some(problem) = layer.card.problem() {
                out.push(format!("{at}: {problem}"));
            }
            match &layer.package {
                Some(package) if package.starts_with('.') => match self.resolve(&format!("{package}/layer.json")) {
                    None => out.push(format!("{at}: package '{package}' must be a relative path inside the site folder")),
                    Some(full) if !full.exists() => out.push(format!("{at}: package '{package}' has no layer.json")),
                    _ => {}
                },
                Some(_) if !layer.look.is_empty() || !layer.motion.is_empty() || !layer.interaction.is_empty() => {
                    out.push(format!("{at}: a layer is drawn by its package or by blocks, not both"));
                }
                _ => {}
            }
            for name in layer.data_ids() {
                if !datasets.contains_key(name) && !self.manifest.data.contains_key(name) {
                    out.push(format!("{at}: draws '{name}', which is not in the library"));
                }
            }
            if let Some(problem) = layer.sound.as_ref().and_then(|s| s.problem()) {
                out.push(format!("{at}: {problem}"));
            }
            // An analysis's settings are its data's, so every layer drawing it shows the same result.
            if let Some(analysis) = layer.package.as_deref().and_then(super::analysis::get) {
                for key in layer.settings.keys().filter(|k| analysis.settings.contains(k)) {
                    out.push(format!(
                        "{at}: '{key}' is a setting of the {} data it draws (data.<id>.analysis.settings), not of the layer",
                        analysis.name
                    ));
                }
            }
            out.extend(block_problems(&at, layer));
        }
        out
    }

    fn group_problems(&self) -> Vec<String> {
        let m = &self.manifest;
        let mut out = Vec::new();
        for (id, group) in &m.groups {
            let at = format!("group '{id}'");
            if !is_instance_id(id) {
                out.push(format!("{at}: an id is lowercase letters, digits and dashes, up to 40"));
            }
            if let Some(problem) = group.card.problem() {
                out.push(format!("{at}: {problem}"));
            }
            let (_, most) = group.kind.members();
            let count = group.members.len();
            // A slideshow with too few slides is flagged by the readiness check, not refused (rule 12).
            if (count == 0 && group.kind != GroupKind::Slideshow) || count > most {
                out.push(match group.kind {
                    GroupKind::Reveal => format!("{at}: a reveal holds one or two members"),
                    GroupKind::Set => format!("{at}: a set needs a main layer"),
                    GroupKind::Slideshow => format!("{at}: a slideshow needs members"),
                });
            }
            for member in &group.members {
                let r = &member.r#ref;
                match (m.layers.contains_key(r), m.groups.get(r)) {
                    (false, None) => out.push(format!("{at}: '{r}' is neither a layer nor a group")),
                    (_, Some(_)) if group.kind == GroupKind::Set => {
                        out.push(format!("{at}: a set holds layers only, and '{r}' is a group"))
                    }
                    (_, Some(inner)) if group.kind == GroupKind::Slideshow && inner.kind == GroupKind::Slideshow => {
                        out.push(format!("{at}: a slideshow cannot hold another slideshow ('{r}')"))
                    }
                    _ => {}
                }
                let place = &member.place;
                if place.opacity.is_some_and(|o| !(0.0..=1.0).contains(&o)) {
                    out.push(format!("{at}, '{r}': opacity is 0 to 1"));
                }
                if place.seconds.is_some_and(|s| !(s.is_finite() && s > 0.0)) {
                    out.push(format!("{at}, '{r}': seconds is a positive number"));
                }
                if place.transition_s.is_some_and(|s| !(s.is_finite() && (0.0..=10.0).contains(&s))) {
                    out.push(format!("{at}, '{r}': transition_s is 0 to 10 seconds"));
                }
                out.extend(place_problems(&format!("{at}, '{r}'"), place));
            }
            if group.kind == GroupKind::Reveal {
                if let Some(top) = group.settings.get("top") {
                    if !top.as_str().is_some_and(|t| group.members.iter().any(|m| m.r#ref == t)) {
                        out.push(format!("{at}: top names one of its members"));
                    }
                }
            }
            if self.contains(id, id, &mut BTreeSet::new()) {
                out.push(format!("{at}: contains itself"));
            }
        }
        out
    }

    /// Whether group `id` holds `wanted`, directly or inside a member group (rule 1).
    fn contains(&self, id: &str, wanted: &str, seen: &mut BTreeSet<String>) -> bool {
        if !seen.insert(id.to_string()) {
            return false;
        }
        let Some(group) = self.manifest.groups.get(id) else { return false };
        group.members.iter().any(|m| m.r#ref == wanted || self.contains(&m.r#ref, wanted, seen))
    }

    fn placement_problems(&self) -> Vec<String> {
        let m = &self.manifest;
        let mut out = Vec::new();
        for member in m.base.iter().chain(&m.at_rest) {
            out.extend(place_problems(&format!("'{}'", member.r#ref), &member.place));
        }
        for member in &m.base {
            if !m.layers.contains_key(&member.r#ref) {
                out.push(format!("base: '{}' is not a layer; Base holds layers only", member.r#ref));
            }
        }
        for member in &m.at_rest {
            if !m.layers.contains_key(&member.r#ref) && !m.groups.contains_key(&member.r#ref) {
                out.push(format!("at_rest: '{}' is neither a layer nor a group", member.r#ref));
            }
        }
        let mut seen = BTreeSet::new();
        for item in &m.top {
            if !m.layers.contains_key(&item.r#ref) && !m.groups.contains_key(&item.r#ref) {
                out.push(format!("top: '{}' is neither a layer nor a group", item.r#ref));
            }
            if !seen.insert(item.r#ref.as_str()) {
                out.push(format!("top: '{}' is in the controller's list twice", item.r#ref));
            }
            for label in &item.labels {
                if !m.labels.iter().any(|l| &l.name == label) {
                    out.push(format!("top: '{}' has the label '{label}', which is not in labels", item.r#ref));
                }
            }
        }
        let mut names = BTreeMap::new();
        for label in &m.labels {
            let length = label.name.trim().chars().count();
            if length == 0 || length > LayerButton::MAX_NAME {
                out.push(format!("labels: a label is a name of 1 to {} characters", LayerButton::MAX_NAME));
            }
            if names.insert(label.name.as_str(), ()).is_some() {
                out.push(format!("labels: '{}' is there twice", label.name));
            }
        }
        out
    }
}

/// A layer drawn by blocks: ids, data and what motion acts on.
/// The settings of a place that hold for every list: volume and the table time.
fn place_problems(at: &str, place: &super::Place) -> Vec<String> {
    let mut out = Vec::new();
    if place.volume.is_some_and(|v| !(0.0..=1.0).contains(&v)) {
        out.push(format!("{at}: volume is 0 to 1"));
    }
    if let Some(time) = &place.time {
        if time.hour.is_some_and(|h| !(0.0..=24.0).contains(&h)) {
            out.push(format!("{at}: the hour is 0 to 24"));
        }
        let date_ok = |d: &str| {
            d.len() == 10 && d.as_bytes().iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() })
        };
        if time.date.as_deref().is_some_and(|d| !date_ok(d)) {
            out.push(format!("{at}: the date is YYYY-MM-DD"));
        }
    }
    out
}

fn block_problems(at: &str, layer: &Layer) -> Vec<String> {
    let mut out = Vec::new();
    let sources: BTreeSet<&str> = layer.data_ids().map(String::as_str).collect();
    let look: BTreeSet<&str> = layer.look.iter().map(|b| b.id.as_str()).collect();
    let mut blocks = BTreeSet::new();
    for (stage, list) in [("look", &layer.look), ("motion", &layer.motion), ("interaction", &layer.interaction)] {
        for block in list {
            let at = format!("{at}, {stage} '{}'", block.id);
            if !is_instance_id(&block.id) || !blocks.insert(block.id.as_str()) {
                out.push(format!("{at}: each block needs its own id in lowercase letters, digits and dashes"));
            }
            if !is_instance_id(&block.block) {
                out.push(format!("{at}: block is a block name such as lines or glow"));
            }
            if let Some(data) = block.data.as_deref().filter(|d| !sources.contains(d)) {
                out.push(format!("{at}: reads data '{data}', which the layer does not list in draws or inputs"));
            }
            if let Some(on) = block.on.as_deref().filter(|on| !look.contains(on)) {
                out.push(format!("{at}: acts on '{on}', which is not one of its look blocks"));
            }
        }
    }
    if layer.controls.iter().any(|c| !c["id"].is_string() || !c["type"].is_string()) {
        out.push(format!("{at}: every control needs an id and a type, as in layer.json"));
    }
    let mut legend = BTreeSet::new();
    if layer.legend.iter().any(|item| !legend.insert(item.id.as_str()) || item.label.trim().is_empty()) {
        out.push(format!("{at}: every legend row needs its own id and a label"));
    }
    out
}
