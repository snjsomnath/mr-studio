//! The things a table is made of, one module per concept of the authoring model
//! (docs/authoring-model.md): data, layers, groups (set, reveal, slideshow) and labels.
//! `site.json` format 4 holds each thing once, by id, and refers to it by id everywhere else.
//!
//! `placement` is the 3D model of the site (`scene.mesh`), not one of these concepts.

pub mod analysis;
mod check;
pub mod data;
pub mod edit;
pub mod group;
pub mod known;
pub mod label;
pub mod layer;
mod placement;
pub mod request;

pub use data::{Cells, ColumnExpects, ColumnKind, Data, DataSource, Expects, Height, Keep, STOREY_M};
pub use group::{Group, GroupKind, Member, Place, TableTime};
pub use known::{KnownKind, Needs, Unmet};
pub use label::{Label, TopItem};
pub use layer::{Card, Layer, Sound, SoundPlay, SoundWhen};
pub use placement::*;
