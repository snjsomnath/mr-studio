//! The editing requests (docs/contracts/session.md, Editing): each changes the table's things as
//! site.json format 4 has them (`mrs_site::model::edit`), is checked with the rest of the site,
//! saved as one step of the history, and then played as it is.

use mrs_site::model::request;

use super::*;

/// The requests that edit the table's things.
pub(super) const EDITING: [&str; 16] = request::METHODS;

impl Hub {
    /// Handles one editing request: the change, its check, its save, then the session plays it.
    pub(super) fn edit(&self, inner: &mut Inner, method: &str, p: &Value, who: Who) -> Result<Value, String> {
        if method == "layer.create" {
            // A layer package this app does not have, or whose known data the table lacks.
            if let Some(package) = p["layer"]["package"].as_str() {
                let catalog = self.catalog();
                let def = catalog.iter().find(|d| d.source == package).ok_or_else(|| format!("there is no layer package '{package}'"))?;
                if let Some(known) = def.missing_known(&self.info.read().data) {
                    return Err(format!("the layer needs {}, which this table does not have yet", known.words()));
                }
            }
        }
        let mut model = inner.model.clone();
        let (answer, summary) = request::apply(&mut model, method, p)?;
        let changes = Site::changed_keys(&inner.model, &model)?;
        self.saving_later(who, summary, changes)?;
        self.play(inner, model).map_err(|e| format!("{e:#}"))?;
        Ok(answer)
    }
}
