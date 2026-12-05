//! Tests of the scene as the session plays it: entities, actions, Reset, phones switching,
//! At rest and buttons.

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hub::test_support::*;

    #[test]
    fn an_entity_is_picked_changed_reset_and_saved() {
        let hub = scratch_hub("entities");
        let dir = hub.site.dir.clone();
        // A site layer with buildings to pick, added to the scene.
        let package = dir.join("layers/members");
        std::fs::create_dir_all(&package).unwrap();
        let manifest = json!({ "api": 1, "id": "members", "name": "Members", "requires": { "data": ["buildings"] },
            "entities": [{ "id": "buildings", "dataset": "buildings", "key": "id", "group": "kind", "controls": [
                { "id": "in", "type": "toggle", "label": "In", "default": false, "phone": true },
                { "id": "pv", "type": "range", "label": "PV", "min": 0, "max": 80, "step": 5, "default": 0 }
            ] }] });
        std::fs::write(package.join("layer.json"), manifest.to_string()).unwrap();
        let site = Site::load(&dir).unwrap();
        let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
        let catalog = crate::layers::load_catalog(&site, &root.join("packages/layers"), true).unwrap();
        let hub = Hub::new(&site, catalog, 4170, None, SessionOptions::default()).unwrap();
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("scene.add", json!({ "use": "./layers/members" })).unwrap();
        dev("layer.activate", json!({ "layer": "members", "active": true })).unwrap();

        // Picked on the table, the same for everyone.
        dev("layer.select", json!({ "layer": "members", "set": "buildings", "id": "3" })).unwrap();
        assert_eq!(layer(&hub, "members")["selection"], json!({ "set": "buildings", "id": "3" }));
        assert!(dev("layer.select", json!({ "layer": "members", "set": "trees", "id": "3" })).is_err());

        // Changed on the controller, two at once for a group, checked like controls.
        dev("layer.entity", json!({ "layer": "members", "set": "buildings", "ids": ["3"], "values": { "pv": 42 } })).unwrap();
        dev("layer.entity", json!({ "layer": "members", "set": "buildings", "ids": ["3", "4"], "values": { "in": true } })).unwrap();
        assert_eq!(
            layer(&hub, "members")["params"]["entities"],
            json!({ "buildings": { "3": { "pv": 40.0, "in": true }, "4": { "in": true } } })
        );
        assert!(dev("layer.entity", json!({ "layer": "members", "set": "buildings", "ids": ["3"], "values": { "pv": "lots" } })).is_err());
        // A phone may change only what is marked for phones.
        assert!(hub
            .request(Role::Phone, 7, "layer.entity", &json!({ "layer": "members", "set": "buildings", "id": "5", "values": { "pv": 10 } }))
            .is_err());
        hub.request(
            Role::Phone,
            7,
            "layer.entity",
            &json!({ "layer": "members", "set": "buildings", "id": "5", "values": { "in": true } }),
        )
        .unwrap();
        // Reset puts one back; back to its defaults, it has no values of its own.
        dev("layer.entity", json!({ "layer": "members", "set": "buildings", "ids": ["4", "5"], "reset": true })).unwrap();
        dev("layer.entity", json!({ "layer": "members", "set": "buildings", "ids": ["3"], "values": { "in": false } })).unwrap();
        assert_eq!(layer(&hub, "members")["params"]["entities"], json!({ "buildings": { "3": { "pv": 40.0 } } }));

        // Kept in site.json from the editor, with a step in the history to undo.
        let entities = layer(&hub, "members")["params"]["entities"].clone();
        dev("scene.set", json!({ "layer": "members", "params": { "entities": entities } })).unwrap();
        let saved = saved_session(&dir);
        let entry = saved["layers"].as_array().unwrap().iter().find(|l| l["use"] == "./layers/members").unwrap().clone();
        assert_eq!(entry["params"]["entities"]["buildings"]["3"]["pv"], json!(40.0));
        assert_eq!(hub.history_list()["revisions"][0]["summary"], json!("Changed Members: entities"));

        // A visitor's changes since then go with Reset, and so does the pick.
        dev("layer.entity", json!({ "layer": "members", "set": "buildings", "ids": ["9"], "values": { "pv": 80 } })).unwrap();
        dev("layers.reset", json!({})).unwrap();
        assert_eq!(layer(&hub, "members")["params"]["entities"], json!({ "buildings": { "3": { "pv": 40.0 } } }));
        assert!(layer(&hub, "members").get("selection").is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_controller_stage_presses_named_actions_and_sends_tools() {
        let hub = scratch_hub("stage");
        let dir = hub.site.dir.clone();
        let package = dir.join("layers/planner");
        std::fs::create_dir_all(&package).unwrap();
        let manifest = json!({ "api": 1, "id": "planner", "name": "Planner", "stage": "custom",
            "tools": [{ "id": "route", "type": "line" }], "actions": [{ "id": "travel", "label": "Travel" }] });
        std::fs::write(package.join("layer.json"), manifest.to_string()).unwrap();
        let site = Site::load(&dir).unwrap();
        let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
        let catalog = crate::layers::load_catalog(&site, &root.join("packages/layers"), true).unwrap();
        let hub = Hub::new(&site, catalog, 4170, None, SessionOptions::default()).unwrap();
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("scene.add", json!({ "use": "./layers/planner" })).unwrap();
        hub.request(Role::Tv, 3, "layer.activate", &json!({ "layer": "planner", "active": true })).unwrap();
        let mut events = hub.subscribe();
        // The controller's stage sends a route and presses an action with no button of its own.
        let route = json!({ "type": "LineString", "coordinates": [[11.97, 57.70], [11.971, 57.701]] });
        hub.request(Role::Tv, 3, "tool.input", &json!({ "layer": "planner", "tool": "route", "geometry": route })).unwrap();
        hub.request(Role::Tv, 3, "layer.action", &json!({ "layer": "planner", "action": "travel" })).unwrap();
        let sent: Vec<Value> = std::iter::from_fn(|| events.try_recv().ok()).map(|e| serde_json::from_str(&e).unwrap()).collect();
        assert!(sent.iter().any(|e| e["m"] == "tool.input" && e["p"]["from"] == 3), "{sent:?}");
        assert!(sent.iter().any(|e| e["m"] == "layer.action" && e["p"]["action"] == "travel"));
        // Not from a phone, and not an action the layer does not name.
        assert!(hub.request(Role::Phone, 7, "layer.action", &json!({ "layer": "planner", "action": "travel" })).is_err());
        assert!(dev("layer.action", json!({ "layer": "planner", "action": "fly" })).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reset_puts_the_table_back_the_way_it_starts() {
        let hub = scratch_hub("reset");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("layer.activate", json!({ "layer": "sunlight", "active": true })).unwrap();
        dev("layer.set", json!({ "layer": "sunlight", "params": { "hour": 9 } })).unwrap();
        dev("layer.activate", json!({ "layer": "trees", "active": false })).unwrap();
        hub.request(Role::Tv, 0, "layers.reset", &json!({})).unwrap();
        let sun = layer(&hub, "sunlight");
        assert_eq!((sun["active"].clone(), sun["params"]["hour"].clone()), (json!(false), json!(15)));
        assert_eq!(layer(&hub, "trees")["active"], true, "the map at rest comes back");
        assert!(hub.request(Role::Phone, 0, "layers.reset", &json!({})).is_err(), "not from a phone");
    }

    #[test]
    fn phones_switch_layers_unless_the_table_a_layer_or_a_tour_holds_them_back() {
        let hub = scratch_hub("phone-switch");
        let phone = |method: &str, p: Value| hub.request(Role::Phone, 3, method, &p);
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        // A visitor turns Wind on and uses its primary control, which phones get by default (#335).
        phone("layer.activate", json!({ "layer": "wind", "active": true })).unwrap();
        assert_eq!(layer(&hub, "wind")["active"], true);
        phone("layer.set", json!({ "layer": "wind", "params": { "style": "particles" } })).unwrap();
        // The rest of the map stays out of reach, and so does Reset.
        assert!(phone("layers.reset", json!({})).is_err());
        // The table can turn phone switching off.
        dev("site.tv", json!({ "tv": { "phone_switch": false } })).unwrap();
        assert!(phone("layer.activate", json!({ "layer": "wind", "active": false })).is_err());
        dev("site.tv", json!({ "tv": { "phone_switch": null } })).unwrap();
        phone("layer.activate", json!({ "layer": "wind", "active": false })).unwrap();
        // While a slideshow shows its steps, phones leave the layers alone.
        dev(
            "scene.set",
            json!({ "layer": "slideshow", "steps": { "mode": "manual", "sequence": [{ "layer": "sunlight", "title": "Sun" }] } }),
        )
        .unwrap();
        dev("layer.activate", json!({ "layer": "slideshow", "active": true })).unwrap();
        let refused = phone("layer.activate", json!({ "layer": "wind", "active": true })).unwrap_err();
        assert!(refused.contains("slideshow"), "{refused}");
    }

    #[test]
    fn a_layer_on_at_start_without_a_button_is_part_of_the_map_at_rest() {
        let hub = scratch_hub("rest");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        // The sample's wind starts off: it is a button layer.
        assert_eq!(layer(&hub, "wind")["rest"], Value::Null);
        dev("scene.add", json!({ "use": "wind", "id": "breeze", "active": true })).unwrap();
        assert_eq!(layer(&hub, "breeze")["rest"], true, "on at start and no button: the map at rest (#204)");
        dev("scene.set", json!({ "layer": "breeze", "button": { "name": "Breeze" } })).unwrap();
        assert_eq!(layer(&hub, "breeze")["rest"], Value::Null, "a button makes it a layer of the controller");
        dev("scene.set", json!({ "layer": "breeze", "button": { "name": null }, "active": false })).unwrap();
        assert_eq!(layer(&hub, "breeze")["rest"], Value::Null, "off at start: still a layer to open");
        // An item comes on with its layer, never at rest.
        dev("scene.add", json!({ "use": "trees", "parent": "slideshow", "id": "slide-trees" })).unwrap();
        assert_eq!(layer(&hub, "slide-trees")["rest"], Value::Null);
    }

    #[test]
    fn a_button_carries_a_credit_line_and_a_legend_setting() {
        let hub = scratch_hub("credit-659");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("scene.set", json!({ "layer": "wind", "button": { "credit": "Data by SMHI", "legend": "compact" } })).unwrap();
        assert_eq!(layer(&hub, "wind")["button"]["credit"], "Data by SMHI");
        assert_eq!(layer(&hub, "wind")["button"]["legend"], "compact");
        assert!(dev("scene.set", json!({ "layer": "wind", "button": { "legend": "tiny" } })).is_err());
        assert!(dev("scene.set", json!({ "layer": "wind", "button": { "credit": "x".repeat(201) } })).is_err());
        dev("scene.set", json!({ "layer": "wind", "button": { "credit": null, "legend": null } })).unwrap();
        assert_eq!(layer(&hub, "wind")["button"]["credit"], Value::Null);
        // How this works, written in the editor (#1024).
        let info = json!([{ "title": "What you are seeing", "text": "Air" }, { "title": "Built on", "text": "doi:10.1/x" }]);
        dev("scene.set", json!({ "layer": "wind", "button": { "info": info } })).unwrap();
        assert_eq!(layer(&hub, "wind")["button"]["info"][1]["title"], "Built on");
        assert!(dev("scene.set", json!({ "layer": "wind", "button": { "info": [{ "title": "", "text": "x" }] } })).is_err());
        assert!(dev("scene.set", json!({ "layer": "wind", "button": { "info": [{ "text": "x" }] } })).is_err());
        dev("scene.set", json!({ "layer": "wind", "button": { "info": null } })).unwrap();
        assert_eq!(layer(&hub, "wind")["button"]["info"], Value::Null);
    }

    #[test]
    fn items_of_a_revealing_layer_go_in_a_stack() {
        let hub = scratch_hub("stacks-606");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("scene.add", json!({ "use": "lens", "id": "glass", "button": { "name": "Glass" } })).unwrap();
        dev("scene.add", json!({ "use": "trees", "parent": "glass", "id": "surface", "stack": 1 })).unwrap();
        dev("scene.add", json!({ "use": "wind", "parent": "glass", "id": "under" })).unwrap();
        assert_eq!(layer(&hub, "surface")["stack"], 1);
        assert_eq!(layer(&hub, "under")["stack"], Value::Null, "underneath is the default");
        let saved = || saved_session(&hub.site.dir);
        let items = |site: Value| site["layers"].as_array().unwrap().iter().find(|l| l["id"] == "glass").unwrap()["items"].clone();
        assert_eq!(items(saved())[0]["stack"], 1);
        // Moved underneath, and the surface again; a layer of the scene has no stack.
        dev("scene.set", json!({ "layer": "surface", "stack": 2 })).unwrap();
        assert_eq!(items(saved())[0].get("stack"), None);
        dev("scene.set", json!({ "layer": "under", "stack": 1 })).unwrap();
        assert_eq!(layer(&hub, "under")["stack"], 1);
        assert!(dev("scene.set", json!({ "layer": "glass", "stack": 1 })).is_err());
        assert!(dev("scene.set", json!({ "layer": "under", "stack": 3 })).is_err());
    }

    #[test]
    fn a_table_starts_and_resets_with_no_button_layer_open() {
        let hub = scratch_hub("rest-419");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        // Saved on, with a button: offered on the controller, not opened (#419).
        dev("scene.add", json!({ "use": "wind", "id": "gust", "button": { "name": "Gust" }, "active": true })).unwrap();
        assert_eq!(layer(&hub, "gust")["active"], false);
        // Added from the editor with a button: not saved on.
        dev("scene.add", json!({ "use": "mapdata", "id": "roads-map", "button": { "side": "right" } })).unwrap();
        let saved = saved_session(&hub.site.dir);
        let entry = saved["layers"].as_array().unwrap().iter().find(|l| l["id"] == "roads-map").unwrap().clone();
        assert_eq!(entry["active"], false, "{entry}");
        // Opened, then Reset (or Present): closed again; the map at rest stays.
        dev("layer.activate", json!({ "layer": "gust", "active": true })).unwrap();
        dev("layers.reset", json!({})).unwrap();
        assert_eq!(layer(&hub, "gust")["active"], false);
        assert_eq!(layer(&hub, "basemap")["active"], true);
        assert_eq!(layer(&hub, "sketch")["active"], true, "on at start with no button: map at rest");
    }
}
