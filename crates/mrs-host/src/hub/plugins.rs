//! Plugins installed while the table is open (#946): a site layer package that arrives in the
//! table's `layers/` folder joins the catalogue at once, so the composer offers it without the
//! table opening again.

use super::*;

impl Hub {
    /// Puts a site layer package's definition in the catalogue, in place of an earlier one from
    /// the same folder. Layers on the table that use it keep the params its controls still take.
    pub fn plugin_installed(&self, def: LayerDef) -> Result<(), String> {
        let mut inner = self.inner.lock();
        let catalog = self.catalog();
        if let Some(other) = catalog.iter().find(|d| d.id == def.id && d.source != def.source) {
            return Err(format!("'{}' is the id of another layer ({}); the plugin needs another id", def.id, other.source));
        }
        let manifest = def.manifest.clone();
        let source = def.source.clone();
        let mut next = (*catalog).clone();
        let at = match next.iter().position(|d| d.source == source) {
            Some(at) => {
                next[at] = def;
                at
            }
            None => {
                next.push(def);
                next.len() - 1
            }
        };
        let next = Arc::new(next);
        *self.catalog.write() = next.clone();
        self.emit("catalog.changed", json!({ "manifest": manifest }));
        for instance in inner.scene.iter_mut().filter(|i| i.def == at) {
            let mut params = next[at].defaults();
            let kept: Map<String, Value> =
                instance.state.params.iter().filter(|(k, _)| next[at].control(k).is_some()).map(|(k, v)| (k.clone(), v.clone())).collect();
            if let Ok(clean) = next[at].validate(&kept, false) {
                params.extend(clean);
            }
            instance.state.params = params;
            self.emit_layer(&instance.id, &instance.state);
        }
        Ok(())
    }

    /// Whether a layer on the table uses the package at `source`, by its instance id.
    pub fn plugin_used_by(&self, source: &str) -> Option<String> {
        let inner = self.inner.lock();
        let catalog = self.catalog();
        inner.scene.iter().find(|i| catalog[i.def].source == source).map(|i| i.id.clone())
    }

    /// Takes a removed package's definition out of the catalogue. The caller has checked that
    /// nothing on the table uses it.
    pub fn plugin_removed(&self, source: &str) {
        let mut inner = self.inner.lock();
        let catalog = self.catalog();
        let Some(at) = catalog.iter().position(|d| d.source == source) else { return };
        if inner.scene.iter().any(|i| i.def == at) {
            return;
        }
        let id = catalog[at].id.clone();
        let mut next = (*catalog).clone();
        next.remove(at);
        for instance in &mut inner.scene {
            if instance.def > at {
                instance.def -= 1;
            }
        }
        *self.catalog.write() = Arc::new(next);
        self.emit("catalog.removed", json!({ "id": id }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_installed_plugin_joins_the_catalogue_and_leaves_it() {
        let hub = test_support::hub(SessionOptions::default());
        let before = hub.catalog().len();
        let mut def = LayerDef::parse(json!({ "api": 1, "id": "weather-game", "name": "Weather" })).unwrap();
        def.source = "./layers/weather-game".into();
        hub.plugin_installed(def.clone()).unwrap();
        assert_eq!(hub.catalog().len(), before + 1);
        // Installing it again replaces it.
        hub.plugin_installed(def).unwrap();
        assert_eq!(hub.catalog().len(), before + 1);
        assert!(hub.plugin_used_by("./layers/weather-game").is_none());
        hub.plugin_removed("./layers/weather-game");
        assert_eq!(hub.catalog().len(), before);
        // A plugin may not take a core layer's id.
        let mut clash = LayerDef::parse(json!({ "api": 1, "id": "sunlight", "name": "Sun" })).unwrap();
        clash.source = "./layers/sunlight".into();
        assert!(hub.plugin_installed(clash).is_err());
    }
}
