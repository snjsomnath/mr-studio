//! Layer: one thing drawn on the table, data + look + motion + interaction
//! (docs/authoring-model.md, "Layer"). It exists once; groups, Base, At rest and the
//! controller's list refer to it by id.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::{Attract, InfoBox, LegendItem, LegendMode, RecipeBlock, Transition};

/// `layers.<id>` in site.json. Its look is made by code (`package`: a core layer or a
/// layer package in the site) or by blocks (`look`, `motion`, `interaction`), never both.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Layer {
    /// The code behind its look: a core layer id (`sunlight`) or a path to a layer package
    /// in the site (`./layers/ecom`). Without it, the blocks draw it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package: Option<String>,
    /// The package's settings, as its layer.json declares them (today's controls' values).
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub settings: Map<String, Value>,
    /// The datasets it draws, by data id. They move and are controlled together.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub draws: Vec<String>,
    /// Datasets it only reads (lookups such as well logs behind tap info), by data id.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub inputs: Vec<String>,
    /// How each dataset is drawn (2D only). A block's `data` names a data id.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub look: Vec<RecipeBlock>,
    /// What moves: reveals, pulses, particles, attractors, time.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub motion: Vec<RecipeBlock>,
    /// What a visitor can do: tap, step, pointer.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub interaction: Vec<RecipeBlock>,
    /// Controls, as in layer.json; a control's `bind` names the block prop it drives.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub controls: Vec<Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub legend: Vec<LegendItem>,
    /// How it comes onto the table and leaves it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enter: Option<Transition>,
    /// The effect behind it on the controller's attract loop.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attract: Option<Attract>,
    /// Ids of its controls that the controller and phones do not show. The editor still does.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hide_controls: Vec<String>,
    /// It covers the whole table (a picture, a video, an aerial photo): Base hides under it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub covers_map: bool,
    /// What it plays: its Sound tab (docs/authoring-model.md, Sound).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sound: Option<Sound>,
    #[serde(default, skip_serializing_if = "Card::is_empty")]
    pub card: Card,
}

impl Layer {
    /// The values its package starts from: the settings of the analyses it draws (kept on that
    /// data, so every layer drawing it follows them), then its own settings.
    pub fn params(&self, data: &std::collections::BTreeMap<String, super::Data>) -> Map<String, Value> {
        let mut params = Map::new();
        for id in &self.draws {
            if let Some(analysis) = data.get(id).and_then(|d| d.analysis.as_ref()) {
                params.extend(analysis.settings.clone());
            }
        }
        params.extend(self.settings.clone());
        params
    }
}

/// A layer's sound. The table plays a file itself; a column or built-in is played by the layer's code.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Sound {
    pub play: SoundPlay,
    /// When it plays. Default `showing`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub when: Option<SoundWhen>,
    /// 0 to 1. Default 0.6.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(range(min = 0.0, max = 1.0))]
    pub volume: Option<f64>,
    /// For point sounds: how far from a point it is heard, in metres.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reach_m: Option<f64>,
}

/// What a layer plays: a sound file (a path in the table, `data/sounds/…`), a column of the data
/// it draws naming a file per feature, or a built-in sound of its package.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, rename_all = "lowercase")]
pub enum SoundPlay {
    File(String),
    Column(String),
    Builtin(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum SoundWhen {
    /// Loops while the layer shows.
    Showing,
    /// Loops while it shows, as loud as the layer's values say (the wind's speed, the rain).
    Value,
    /// A feature's sound plays on a motion event.
    Motion,
    /// A feature's sound plays when it is tapped.
    Tap,
}

impl Sound {
    /// What is wrong with it, in the author's terms.
    pub fn problem(&self) -> Option<String> {
        if self.volume.is_some_and(|v| !(0.0..=1.0).contains(&v)) {
            return Some("a sound's volume is between 0 and 1".into());
        }
        if self.reach_m.is_some_and(|r| !(r > 0.0 && r.is_finite())) {
            return Some("a sound's reach is a positive number of metres".into());
        }
        let text = match &self.play {
            SoundPlay::File(t) | SoundPlay::Column(t) | SoundPlay::Builtin(t) => t,
        };
        if text.trim().is_empty() {
            return Some("a sound names what it plays".into());
        }
        if let SoundPlay::File(file) = &self.play {
            if file.starts_with('/') || file.contains("..") || file.contains("://") {
                return Some("a sound file is a path inside the table folder".into());
            }
        }
        None
    }
}

/// What people read about a layer or a group. Where the item sits decides how it is used:
/// at the top level it is the controller button; inside a slideshow, the slide's title,
/// caption and source; inside a set or reveal, the name on the visitor's switch.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Card {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1, max = 80))]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// An icon name from the editor's set, such as `sun` or `route`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(regex(pattern = r"^[a-z0-9-]{1,40}$"))]
    pub icon: Option<String>,
    /// Who made what it shows, one line under its name (#659).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(length(max = 200))]
    pub credit: Option<String>,
    /// Where what it shows comes from, as a slide's source line.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// What the guide says about it (#98): the guide's phone and the editor only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    /// How the controller shows its legend (#660). Without it, `auto`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub legend: Option<LegendMode>,
    /// "How this works" (#1024): boxes of a heading and text, such as "What you are seeing" or
    /// "Built on". When there are any, they replace the package's own.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[schemars(length(max = 6))]
    pub info: Vec<InfoBox>,
}

impl Card {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    /// What is wrong with it, in the author's terms.
    pub const MAX_NAME: usize = 80;
    pub const MAX_CREDIT: usize = 200;

    pub fn problem(&self) -> Option<String> {
        let length = |text: &Option<String>| text.as_deref().map_or(0, |t| t.chars().count());
        if self.name.as_deref().is_some_and(|n| n.trim().is_empty()) {
            return Some("a name cannot be blank".into());
        }
        if length(&self.name) > Self::MAX_NAME {
            return Some(format!("a name is at most {} characters", Self::MAX_NAME));
        }
        if length(&self.credit) > Self::MAX_CREDIT {
            return Some(format!("a credit line is at most {} characters", Self::MAX_CREDIT));
        }
        if self.icon.as_deref().is_some_and(|icon| !crate::is_instance_id(icon)) {
            return Some("an icon is a name in lowercase letters, digits and dashes".into());
        }
        use crate::LayerButton as B;
        if length(&self.description) > B::MAX_DESCRIPTION {
            return Some(format!("a description is at most {} characters", B::MAX_DESCRIPTION));
        }
        if self.info.len() > B::MAX_INFO {
            return Some(format!("How this works has at most {} boxes", B::MAX_INFO));
        }
        for info in &self.info {
            let title = info.title.trim().chars().count();
            if title == 0 || title > B::MAX_INFO_TITLE {
                return Some(format!("a How this works heading is 1 to {} characters", B::MAX_INFO_TITLE));
            }
            let text = info.text.trim().chars().count();
            if text == 0 || text > B::MAX_INFO_TEXT {
                return Some(format!("a How this works box holds 1 to {} characters", B::MAX_INFO_TEXT));
            }
        }
        None
    }
}

impl Layer {
    /// Whether blocks draw it rather than a package.
    pub fn is_blocks(&self) -> bool {
        self.package.is_none()
    }

    /// The data ids its blocks name, in order, drawn first.
    pub fn data_ids(&self) -> impl Iterator<Item = &String> {
        self.draws.iter().chain(&self.inputs)
    }
}

impl crate::SiteManifest {
    /// What a layer drawn by blocks hands the recipe player: its blocks and the data they read.
    /// Data that is a map service is read from the service; anything else by its data id.
    pub fn recipe(&self, id: &str) -> Option<crate::CustomLayer> {
        use super::{Data, DataSource};
        let layer = self.layers.get(id).filter(|l| l.is_blocks())?;
        let data = layer
            .data_ids()
            .map(|name| match self.data.get(name) {
                Some(Data { source: DataSource::Service, wms: Some(wms), .. }) => {
                    crate::RecipeData { id: name.clone(), dataset: None, path: None, wms: Some(wms.clone()), tiles: None }
                }
                Some(Data { source: DataSource::Service, tiles: Some(tiles), .. }) => {
                    crate::RecipeData { id: name.clone(), dataset: None, path: None, wms: None, tiles: Some(tiles.clone()) }
                }
                _ => crate::RecipeData { id: name.clone(), dataset: Some(name.clone()), path: None, wms: None, tiles: None },
            })
            .collect();
        Some(crate::CustomLayer {
            name: layer.card.name.clone().unwrap_or_else(|| id.to_string()),
            description: layer.card.description.clone(),
            icon: layer.card.icon.clone(),
            category: None,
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

    /// The code each layer runs, by layer id: its package, or the recipe player for one drawn by
    /// blocks (`custom:<id>`). Then the drawing of each reveal, by group id: `lens` or `swipe`.
    pub fn uses(&self) -> Vec<(String, String)> {
        let mut out: Vec<(String, String)> = self
            .layers
            .iter()
            .map(|(id, layer)| (layer.package.clone().unwrap_or_else(|| format!("{}{id}", crate::CUSTOM_PREFIX)), id.clone()))
            .collect();
        for (id, group) in &self.groups {
            if group.kind == super::GroupKind::Reveal {
                out.push((super::group::reveal_package(group).to_string(), id.clone()));
            }
        }
        out
    }
}
