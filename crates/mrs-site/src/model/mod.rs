//! The things a table is made of, one module per concept of the authoring model
//! (docs/authoring-model.md): data, layers, groups (set, reveal, slideshow) and labels.
//! `site.json` format 4 holds each thing once, by id, and refers to it by id everywhere else.
//!
//! `placement` is the 3D model of the site (`scene.mesh`), not one of these concepts.

mod check;
pub mod data;
pub mod edit;
pub mod group;
pub mod label;
pub mod layer;
mod placement;

pub use data::{Data, DataSource, KnownKind};
pub use group::{Group, GroupKind, Member, Place, TableTime};
pub use label::{Label, TopItem};
pub use layer::{Card, Layer, Sound, SoundPlay, SoundWhen};
pub use placement::*;
