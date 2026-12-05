//! Labels and the controller's list (docs/authoring-model.md, "Labels"). A label sorts
//! top-level items into groups of buttons on a rail; it never changes how anything plays.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::ButtonSide;

/// One entry of `labels` in site.json.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Label {
    #[schemars(length(min = 1, max = 40))]
    pub name: String,
    /// The rail its buttons sit on. Without it, the controller shares the rails out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side: Option<ButtonSide>,
}

/// One entry of `top`, the controller's list, in rail order.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TopItem {
    /// A layer id or a group id.
    pub r#ref: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub labels: Vec<String>,
    /// For an item with no label: the rail it sits on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side: Option<ButtonSide>,
    /// Kept off the controller and phones without taking it out of the table (#58).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
}

impl TopItem {
    pub fn new(r#ref: impl Into<String>) -> Self {
        Self { r#ref: r#ref.into(), labels: Vec::new(), side: None, hidden: false }
    }
}
