//! Which site format a table is in. This build reads format 4 only (docs/authoring-model.md).

use serde_json::Value;

use crate::FORMAT;

/// Says why a table cannot be read, unless it is format 4.
pub fn check_format(document: &Value) -> Result<(), String> {
    let format = document.get("format").and_then(Value::as_u64).ok_or("site.json needs a whole number as \"format\"")?;
    match format {
        f if f == FORMAT as u64 => Ok(()),
        f if f > FORMAT as u64 => Err(format!(
            "this table was saved by a newer MR Studio (site format {f}); this version reads format {FORMAT}. Update MR Studio to open it."
        )),
        f => Err(format!(
            "this table is in site format {f}, and MR Studio reads format {FORMAT} only. Convert it once with MR Studio 0.88, the last version that converts: mrstudio convert <table folder>"
        )),
    }
}
