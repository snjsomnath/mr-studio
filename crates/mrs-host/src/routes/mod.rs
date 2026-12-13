//! The host's routes by area (#1145). `router` in the crate root says which address reaches which.

pub(crate) mod feeds;
pub(crate) mod maps;
pub(crate) mod service_calls;
pub(crate) mod status;
pub(crate) mod table_data;

pub(crate) use feeds::*;
pub(crate) use maps::*;
pub(crate) use service_calls::*;
pub(crate) use status::*;
pub(crate) use table_data::*;
