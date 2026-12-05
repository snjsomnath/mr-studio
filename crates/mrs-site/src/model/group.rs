//! Groups: layer sets and arrangements (docs/authoring-model.md, "Layer set", "Arrangement").
//! A set shows its members together; a reveal shows one through another; a slideshow plays
//! them one after another. One player plays all three kinds.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::layer::Card;
use crate::{Reveal, StepTransition};

/// `groups.<id>` in site.json.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Group {
    pub kind: GroupKind,
    pub members: Vec<Member>,
    /// The kind's settings. Slideshow: `advance` (`tap` or `timer`), `loop`, `transition`,
    /// `transition_s`, `then` (`stop` or `then-next`). Reveal: `shape` (`lens` or `line`),
    /// `top` (the member shown on top, by ref) and the drawing settings of that shape. Set: none.
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub settings: Map<String, Value>,
    #[serde(default, skip_serializing_if = "Card::is_empty")]
    pub card: Card,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum GroupKind {
    /// A main layer (the first member) with supporting layers drawn under it.
    Set,
    /// One or two members; with two, one is shown through the other by a line or a lens.
    Reveal,
    /// Two or more members, one after another.
    Slideshow,
}

/// A place in a group, Base or At rest: what it shows, and the settings of the place.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Member {
    /// A layer id or a group id.
    pub r#ref: String,
    #[serde(default, skip_serializing_if = "Place::is_empty")]
    pub place: Place,
}

/// Settings that belong to where an item sits, never to the item.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Place {
    /// In a set, Base or At rest: whether it starts on. Default on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<bool>,
    /// In a set: how opaque a supporting layer is, 0 to 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opacity: Option<f64>,
    /// In a slideshow: how long it stays up when the slideshow runs on a timer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seconds: Option<f64>,
    /// In a slideshow: how it comes in, unless the slideshow says otherwise.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition: Option<StepTransition>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition_s: Option<f64>,
    /// In a slideshow: what Next does after its own steps, unless the slideshow says otherwise.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub then: Option<Reveal>,
}

impl Place {
    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

impl Member {
    pub fn new(r#ref: impl Into<String>) -> Self {
        Self { r#ref: r#ref.into(), place: Place::default() }
    }
}

impl GroupKind {
    /// The fewest and most members a group of this kind holds.
    pub fn members(self) -> (usize, usize) {
        match self {
            GroupKind::Set => (1, usize::MAX),
            GroupKind::Reveal => (1, 2),
            GroupKind::Slideshow => (2, usize::MAX),
        }
    }
}
