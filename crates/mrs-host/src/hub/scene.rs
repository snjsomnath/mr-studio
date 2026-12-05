//! Tests of the session as site.json format 4 plays it: entities, actions, Reset, phones
//! switching, Base and At rest, cards, and the editing commands.

#[cfg(test)]
mod tests {
    use super::super::*;
    use crate::hub::test_support::*;

    /// A scratch hub with a site layer package `id` written into it first.
    fn hub_with_package(name: &str, id: &str, manifest: Value) -> Hub {
        scratch_hub_with(name, |dir| {
            let package = dir.join("layers").join(id);
            std::fs::create_dir_all(&package).unwrap();
            std::fs::write(package.join("layer.json"), manifest.to_string()).unwrap();
        })
    }

    #[test]
    fn an_entity_is_picked_changed_reset_and_saved() {
        let manifest = json!({ "api": 1, "id": "members", "name": "Members", "needs": { "buildings": [] },
            "entities": [{ "id": "buildings", "dataset": "buildings", "key": "id", "group": "kind", "controls": [
                { "id": "in", "type": "toggle", "label": "In", "default": false, "phone": true },
                { "id": "pv", "type": "range", "label": "PV", "min": 0, "max": 80, "step": 5, "default": 0 }
            ] }] });
        let hub = hub_with_package("entities", "members", manifest);
        let dir = hub.site.dir.clone();
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("layer.create", json!({ "id": "members", "layer": { "package": "./layers/members" }, "at": { "in": "top" } })).unwrap();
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
        let phone = |p: Value| hub.request(Role::Phone, 7, "layer.entity", &p);
        assert!(phone(json!({ "layer": "members", "set": "buildings", "id": "5", "values": { "pv": 10 } })).is_err());
        phone(json!({ "layer": "members", "set": "buildings", "id": "5", "values": { "in": true } })).unwrap();
        // Reset puts one back; back to its defaults, it has no values of its own.
        dev("layer.entity", json!({ "layer": "members", "set": "buildings", "ids": ["4", "5"], "reset": true })).unwrap();
        dev("layer.entity", json!({ "layer": "members", "set": "buildings", "ids": ["3"], "values": { "in": false } })).unwrap();
        assert_eq!(layer(&hub, "members")["params"]["entities"], json!({ "buildings": { "3": { "pv": 40.0 } } }));

        // Kept in site.json from the editor, with a step in the history to undo.
        let entities = layer(&hub, "members")["params"]["entities"].clone();
        dev("layer.update", json!({ "layer": "members", "patch": { "settings": { "entities": entities } } })).unwrap();
        assert_eq!(saved_site(&dir)["layers"]["members"]["settings"]["entities"]["buildings"]["3"]["pv"], json!(40.0));
        assert_eq!(hub.history_list()["revisions"][0]["summary"], json!("Changed settings of members"));

        // A visitor's changes since then go with Reset, and so does the pick.
        dev("layer.entity", json!({ "layer": "members", "set": "buildings", "ids": ["9"], "values": { "pv": 80 } })).unwrap();
        dev("layers.reset", json!({})).unwrap();
        assert_eq!(layer(&hub, "members")["params"]["entities"], json!({ "buildings": { "3": { "pv": 40.0 } } }));
        assert!(layer(&hub, "members").get("selection").is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_controller_stage_presses_named_actions_and_sends_tools() {
        let manifest = json!({ "api": 1, "id": "planner", "name": "Planner", "stage": "custom",
            "tools": [{ "id": "route", "type": "line" }], "actions": [{ "id": "travel", "label": "Travel" }] });
        let hub = hub_with_package("stage", "planner", manifest);
        let dir = hub.site.dir.clone();
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("layer.create", json!({ "id": "planner", "layer": { "package": "./layers/planner" }, "at": { "in": "top" } })).unwrap();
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
        hub.request(Role::Tv, 0, "layers.reset", &json!({})).unwrap();
        let sun = layer(&hub, "sunlight");
        assert_eq!((sun["active"].clone(), sun["params"]["hour"].as_f64()), (json!(false), Some(15.0)));
        assert_eq!(layer(&hub, "trees")["active"], true, "At rest comes back");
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
        // While a slideshow plays, phones leave the layers alone.
        dev("group.make", json!({ "kind": "slideshow", "members": ["sunlight", "mobility"], "id": "tour" })).unwrap();
        dev("group.activate", json!({ "group": "tour", "active": true })).unwrap();
        let refused = phone("layer.activate", json!({ "layer": "wind", "active": true })).unwrap_err();
        assert!(refused.contains("slideshow"), "{refused}");
    }

    #[test]
    fn base_and_at_rest_are_lists_and_a_layer_is_drawn_once() {
        let hub = scratch_hub("rest");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        assert_eq!(layer(&hub, "basemap")["rest"], "base");
        assert_eq!(layer(&hub, "trees")["rest"], "at_rest");
        assert_eq!(layer(&hub, "wind")["rest"], Value::Null, "the controller's layers start closed");
        assert_eq!(layer(&hub, "wind")["top"], true);
        // Something opens: At rest steps aside, Base stays.
        dev("layer.activate", json!({ "layer": "wind", "active": true })).unwrap();
        assert_eq!(layer(&hub, "basemap")["active"], true);
        // Alt-drag wind into At rest too: still one layer, now part of the map at rest.
        dev("group.move", json!({ "ref": "wind", "from": { "in": "top" }, "to": { "in": "at_rest" }, "reuse": true })).unwrap();
        let scene = hub.welcome(0)["state"]["scene"].clone();
        assert_eq!(scene.as_array().unwrap().iter().filter(|x| *x == "wind").count(), 1, "{scene}");
        assert_eq!(layer(&hub, "wind")["rest"], "at_rest");
        // Taken out of At rest again: a layer of the controller.
        dev("place.remove", json!({ "ref": "wind", "at": { "in": "at_rest" } })).unwrap();
        assert_eq!(layer(&hub, "wind")["rest"], Value::Null);
        assert!(saved_site(&hub.site.dir)["at_rest"].as_array().unwrap().iter().all(|m| m["ref"] != "wind"));
    }

    #[test]
    fn a_card_carries_a_credit_line_a_legend_setting_and_how_it_works() {
        let hub = scratch_hub("credit-659");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        let card = |patch: Value| dev("layer.update", json!({ "layer": "wind", "patch": { "card": patch } }));
        card(json!({ "credit": "Data by SMHI", "legend": "compact" })).unwrap();
        assert_eq!(layer(&hub, "wind")["button"]["credit"], "Data by SMHI");
        assert_eq!(layer(&hub, "wind")["button"]["legend"], "compact");
        assert!(card(json!({ "legend": "tiny" })).is_err());
        assert!(card(json!({ "credit": "x".repeat(201) })).is_err());
        card(json!({ "credit": null, "legend": null })).unwrap();
        assert_eq!(layer(&hub, "wind")["button"]["credit"], Value::Null);
        // How this works, written in the editor (#1024).
        let info = json!([{ "title": "What you are seeing", "text": "Air" }, { "title": "Built on", "text": "doi:10.1/x" }]);
        card(json!({ "info": info })).unwrap();
        assert_eq!(layer(&hub, "wind")["button"]["info"][1]["title"], "Built on");
        assert!(card(json!({ "info": [{ "title": "", "text": "x" }] })).is_err());
        assert!(card(json!({ "info": [{ "text": "x" }] })).is_err());
        card(json!({ "info": null })).unwrap();
        assert_eq!(layer(&hub, "wind")["button"]["info"], Value::Null);
    }

    #[test]
    fn a_reveal_draws_over_its_members_and_skips_one_that_is_off() {
        let hub = scratch_hub("reveal");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("group.make", json!({ "kind": "reveal", "members": ["wind", "mobility"], "id": "glass", "settings": { "shape": "lens" }, "card": { "name": "X-ray" } }))
            .unwrap();
        assert_eq!(layer(&hub, "glass")["button"]["name"], "X-ray", "the drawing is the reveal's button, with its card");
        let scene: Vec<String> = serde_json::from_value(hub.welcome(0)["state"]["scene"].clone()).unwrap();
        let at = |id: &str| scene.iter().position(|x| x == id).unwrap();
        assert!(at("glass") > at("wind") && at("glass") > at("mobility"), "the drawing goes over its members: {scene:?}");
        assert_eq!(layer(&hub, "glass")["shape_of"], "glass");
        assert!(dev("layer.activate", json!({ "layer": "glass", "active": true })).is_err(), "a reveal opens as a group");
        dev("place.set", json!({ "at": { "in": "glass", "index": 1 }, "patch": { "on": false } })).unwrap();
        dev("group.activate", json!({ "group": "glass", "active": true })).unwrap();
        assert_eq!(layer(&hub, "glass")["active"], true);
        assert_eq!(layer(&hub, "wind")["by"], "glass");
        assert_eq!(layer(&hub, "mobility")["active"], false, "off in its place");
        // The live settings of a reveal are its drawing's.
        dev("group.set", json!({ "group": "glass", "settings": { "size": 30 } })).unwrap();
        dev("group.activate", json!({ "group": "glass", "active": false })).unwrap();
        assert_eq!(layer(&hub, "wind")["active"], false);
    }

    #[test]
    fn a_reveal_shown_as_a_slide_opens_its_members_and_closes_them_on_next() {
        // The reveal's drawing is in the scene under the group's own id, so a slide that names it
        // must open the group, not only the drawing (the Chalmers showcase's X-ray drew an empty glass).
        let hub = scratch_hub("reveal-slide");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("group.make", json!({ "kind": "reveal", "members": ["wind"], "id": "glass", "settings": { "shape": "lens" } })).unwrap();
        dev("group.make", json!({ "kind": "slideshow", "members": ["glass", "mobility"], "id": "story" })).unwrap();
        dev("group.activate", json!({ "group": "story", "active": true })).unwrap();
        assert_eq!(group(&hub, "glass")["active"], true);
        assert_eq!(layer(&hub, "glass")["active"], true, "the drawing");
        assert_eq!((layer(&hub, "wind")["active"].clone(), layer(&hub, "wind")["by"].clone()), (json!(true), json!("glass")));
        dev("group.step", json!({ "group": "story", "to": "next" })).unwrap();
        assert_eq!(group(&hub, "glass")["active"], false);
        assert_eq!(layer(&hub, "wind")["active"], false);
        assert_eq!(layer(&hub, "mobility")["active"], true);
    }

    #[test]
    fn a_set_opens_its_layers_and_the_guide_switches_the_others() {
        let hub = scratch_hub("set");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("group.make", json!({ "kind": "set", "members": ["wind", "mobility", "isovist"], "id": "air" })).unwrap();
        dev("place.set", json!({ "at": { "in": "air", "index": 2 }, "patch": { "on": false, "switchable": true, "opacity": 0.5 } }))
            .unwrap();
        dev("group.activate", json!({ "group": "air", "active": true })).unwrap();
        assert_eq!(layer(&hub, "wind")["active"], true);
        assert_eq!(layer(&hub, "mobility")["active"], true);
        assert_eq!(layer(&hub, "isovist")["active"], false, "starts off");
        dev("group.switch", json!({ "group": "air", "ref": "isovist", "on": true })).unwrap();
        assert_eq!(layer(&hub, "isovist")["active"], true);
        assert_eq!(layer(&hub, "isovist")["place"]["opacity"], 0.5);
        assert!(dev("group.switch", json!({ "group": "air", "ref": "wind", "on": false })).is_err(), "the main layer stays");
        dev("group.activate", json!({ "group": "air", "active": false })).unwrap();
        assert_eq!(layer(&hub, "isovist")["active"], false);
        assert_eq!(group(&hub, "air")["on"], Value::Null, "switches go when it closes");
    }

    #[test]
    fn editing_an_open_layer_or_its_place_leaves_it_open_with_the_new_settings() {
        let hub = scratch_hub("edit-open");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("layer.activate", json!({ "layer": "wind", "active": true })).unwrap();
        dev("layer.update", json!({ "layer": "wind", "patch": { "card": { "name": "Breeze" } } })).unwrap();
        assert_eq!(layer(&hub, "wind")["active"], true, "a card edit keeps it open");
        assert_eq!(layer(&hub, "wind")["button"]["name"], "Breeze");
        dev("group.make", json!({ "kind": "set", "members": ["wind", "mobility"], "id": "air" })).unwrap();
        dev("group.activate", json!({ "group": "air", "active": true })).unwrap();
        dev("place.set", json!({ "at": { "in": "air", "index": 1 }, "patch": { "opacity": 0.4 } })).unwrap();
        assert_eq!(layer(&hub, "mobility")["active"], true);
        assert_eq!(layer(&hub, "mobility")["place"]["opacity"], 0.4, "the place's new opacity reaches the open layer");
    }

    #[test]
    fn the_table_starts_and_resets_with_nothing_of_the_controller_open() {
        let hub = scratch_hub("rest-419");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("layer.activate", json!({ "layer": "wind", "active": true })).unwrap();
        dev("layers.reset", json!({})).unwrap();
        assert_eq!(layer(&hub, "wind")["active"], false);
        assert_eq!(layer(&hub, "basemap")["active"], true);
        assert_eq!(layer(&hub, "sketch")["active"], true, "At rest comes back");
    }

    #[test]
    fn editing_commands_change_site_json_and_the_session_plays_it() {
        let hub = scratch_hub("edits");
        let dir = hub.site.dir.clone();
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        // A layer reused in a slideshow is one layer: opening the slideshow shows it.
        dev("group.make", json!({ "kind": "slideshow", "members": ["sunlight", "wind"], "id": "story" })).unwrap();
        dev("group.move", json!({ "ref": "trees", "from": { "in": "at_rest" }, "to": { "in": "story", "index": 0 }, "reuse": true }))
            .unwrap();
        assert_eq!(saved_site(&dir)["groups"]["story"]["members"][0]["ref"], "trees");
        // Duplicate it: a copy with copies of its members, right after it.
        let copy = dev("group.duplicate", json!({ "group": "story" })).unwrap()["id"].as_str().unwrap().to_string();
        let saved = saved_site(&dir);
        assert_eq!(saved["groups"][&copy]["card"]["name"], Value::Null, "an unnamed group's copy stays unnamed");
        assert_eq!(saved["groups"][&copy]["members"].as_array().unwrap().len(), 3);
        // Remove the copy: its copied layers go with it.
        dev("group.remove", json!({ "group": copy })).unwrap();
        assert_eq!(saved_site(&dir)["layers"].as_object().unwrap().len(), saved["layers"].as_object().unwrap().len() - 3);
        // Undo brings it back, through the same play.
        let change = hub.history().lock().undo().unwrap();
        hub.reload(&Site::load(&dir).unwrap(), &change).unwrap();
        assert!(group(&hub, &copy).is_object());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
