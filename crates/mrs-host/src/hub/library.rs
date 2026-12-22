//! The table's library outside its layers: datasets leaving it, feeds and their venues, and the palette.

use super::*;

impl Hub {
    /// The requests that change the table's library and palette rather than its layers:
    /// `data.remove`, `feed.set`, `feed.venues` and `palette.set`. Each is written to site.json
    /// first and only then takes effect.
    pub(super) fn library(&self, inner: &mut Inner, method: &str, p: &Value, who: Who) -> Result<Value, String> {
        match method {
            "data.remove" => {
                // A dataset of the table's own (`data`), out of site.json (#52). Not while anything
                // on the table reads it: a layer that needs it, a setting that names it, a layer that draws it.
                let name = p["name"].as_str().filter(|n| !n.is_empty()).ok_or("missing name")?.to_string();
                let catalog = self.catalog();
                let mut users: Vec<String> = Vec::new();
                for instance in &inner.scene {
                    let Some(def) = catalog.get(instance.def) else { continue };
                    let needs = def.needs.keys().any(|k| k.id() == name);
                    let names = instance.state.params.values().any(|v| v.as_str() == Some(&name));
                    let draws =
                        def.manifest["recipe"]["data"].as_array().is_some_and(|d| d.iter().any(|v| v["dataset"].as_str() == Some(&name)));
                    if needs || names || draws {
                        let label = instance
                            .state
                            .button
                            .name
                            .clone()
                            .unwrap_or_else(|| def.manifest["name"].as_str().unwrap_or(&instance.id).to_string());
                        users.push(label);
                    }
                }
                if !users.is_empty() {
                    users.sort();
                    users.dedup();
                    return Err(format!(
                        "{} on the table use{} it; remove {} first",
                        users.join(", "),
                        if users.len() == 1 { "s" } else { "" },
                        if users.len() == 1 { "that" } else { "those" }
                    ));
                }
                let mut gone = false;
                self.saving(who, format!("Took the dataset {name} out of the table"), || {
                    gone = self.site.forget_data(&name)?;
                    Ok(())
                })?;
                if !gone {
                    return Err(format!("this table has no dataset '{name}' of its own"));
                }
                inner.model.data.remove(&name);
                let info = {
                    let mut info = self.info.write();
                    info.data.remove(&name);
                    info.clone()
                };
                self.emit("site.changed", json!({ "site": info }));
                Ok(json!({}))
            }
            // The name a picture, video or sound is shown by (#1202): its file keeps its own, so
            // every layer that shows it keeps working, and Undo takes the name back.
            "media.name" => {
                let path = p["path"].as_str().filter(|n| !n.is_empty()).ok_or("missing path")?.to_string();
                let name = p["name"].as_str().map(str::trim).filter(|n| !n.is_empty()).map(str::to_string);
                let file = path.rsplit('/').next().unwrap_or(&path).to_string();
                let summary = match &name {
                    Some(name) => format!("Named {file} {name}"),
                    None => format!("Took the name off {file}"),
                };
                let value = self.site.media_named(&path, name.as_deref())?;
                self.saving(who, summary, || self.site.save_keys(&[("media", value)]))?;
                Ok(json!({}))
            }
            "palette.set" => {
                let palette: Option<mrs_site::Palette> = match &p["palette"] {
                    Value::Null => None,
                    value => Some(serde_json::from_value(value.clone()).map_err(|e| format!("palette: {e}"))?),
                };
                if let Some((name, lo, hi)) = palette.as_ref().and_then(|p| p.variant_problems().into_iter().next()) {
                    return Err(format!("palette.{name}: a number from {lo} to {hi}"));
                }
                let value = palette.as_ref().map(serde_json::to_value).transpose().map_err(|e| format!("palette: {e}"))?;
                self.saving_later(who, "Changed the palette", vec![("palette", value)])?;
                self.info.write().palette = palette.clone();
                self.emit("palette.changed", json!({ "palette": palette }));
                Ok(json!({}))
            }
            // A dataset from a web feed (#820, #822): added, changed, or taken out with `feed: null`.
            "feed.set" => {
                let name = p["name"].as_str().ok_or("missing name")?.to_string();
                if !is_instance_id(&name) {
                    return Err("a feed's name is lowercase letters, digits and dashes".into());
                }
                let feed: Option<mrs_site::Feed> = match &p["feed"] {
                    Value::Null => None,
                    value => Some(serde_json::from_value(value.clone()).map_err(|e| format!("feed: {e}"))?),
                };
                let mut feeds = self.info.read().feeds.clone();
                if feed.is_none() && !feeds.contains_key(&name) {
                    return Err(format!("this table has no feed '{name}'"));
                }
                if feed.is_some() && !feeds.contains_key(&name) && self.info.read().data.contains_key(&name) {
                    return Err(format!("the table has a dataset '{name}' from a file; give the feed another name"));
                }
                let summary = match (&feed, feeds.contains_key(&name)) {
                    (None, _) => format!("Took the feed {name} out of the table"),
                    (Some(_), true) => format!("Changed the feed {name}"),
                    (Some(_), false) => format!("Added the feed {name}"),
                };
                match feed {
                    Some(feed) => feeds.insert(name.clone(), feed),
                    None => feeds.remove(&name),
                };
                let value = self.site.data_with_feeds(&feeds).map_err(|e| format!("feeds: {e}"))?;
                inner.model.data = data_of(&value);
                self.saving_later(who, summary, vec![("data", value)])?;
                let info = {
                    let mut info = self.info.write();
                    info.feeds = feeds;
                    info.clone()
                };
                // The editor keeps its place (the Data feed dialog stays open); the table and controller start again.
                self.emit("site.changed", json!({ "site": info, "feeds_only": true }));
                Ok(json!({}))
            }
            // A feed's venue list (#825): places for items that name a venue but give no coordinates.
            // Written to the feed's CSV (data/<feed>-venues.csv unless it names another) in one step
            // with the feed, so undo takes both back.
            "feed.venues" => {
                let name = p["name"].as_str().ok_or("missing name")?.to_string();
                let mut feeds = self.info.read().feeds.clone();
                let feed = feeds.get_mut(&name).ok_or_else(|| format!("this table has no feed '{name}'"))?;
                let list = p["venues"].as_array().ok_or("venues must be a list")?;
                let cell = |v: &str| if v.contains([',', '"', '\n']) { format!("\"{}\"", v.replace('"', "\"\"")) } else { v.to_string() };
                let mut csv = String::from("name,aliases,lon,lat\n");
                for v in list {
                    let venue = v["name"].as_str().map(str::trim).filter(|n| !n.is_empty()).ok_or("each venue needs a name")?;
                    let (lon, lat) = (v["lon"].as_f64().ok_or("each venue needs lon")?, v["lat"].as_f64().ok_or("each venue needs lat")?);
                    if !(-180.0..=180.0).contains(&lon) || !(-90.0..=90.0).contains(&lat) {
                        return Err(format!("{venue}: lon and lat must be a place on Earth"));
                    }
                    let aliases: Vec<&str> =
                        v["aliases"].as_array().map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
                    csv += &format!("{},{},{lon:.6},{lat:.6}\n", cell(venue), cell(&aliases.join("|")));
                }
                let relative = feed.venues.clone().unwrap_or_else(|| format!("data/{name}-venues.csv"));
                let path = self.site.resolve(&relative).ok_or("the venue list must be inside the table")?;
                feed.venues = Some(relative);
                let value = self.site.data_with_feeds(&feeds).map_err(|e| format!("feeds: {e}"))?;
                inner.model.data = data_of(&value);
                self.saving(who, format!("Placed the venues of the feed {name}"), || {
                    if let Some(dir) = path.parent() {
                        std::fs::create_dir_all(dir).map_err(|source| SiteError::Io { path: dir.to_path_buf(), source })?;
                    }
                    mrs_site::files::replace(&path, csv).map_err(|source| SiteError::Io { path: path.clone(), source })?;
                    self.site.save_keys(&[("data", value)])
                })?;
                let info = {
                    let mut info = self.info.write();
                    info.feeds = feeds;
                    info.clone()
                };
                self.emit("site.changed", json!({ "site": info, "feeds_only": true }));
                Ok(json!({ "venues": info.feeds[&name].venues }))
            }
            other => Err(format!("unknown method '{other}'")),
        }
    }
}

/// The library as a `data` key of site.json holds it.
fn data_of(value: &Option<Value>) -> std::collections::BTreeMap<String, mrs_site::model::Data> {
    value.clone().and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hub::test_support::*;

    #[test]
    fn a_layer_of_blocks_is_offered_placed_and_restyled_live() {
        let hub = scratch_hub("blocks");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        let mut events = hub.subscribe();
        let look =
            |colour: &str| json!([ { "id": "lines", "block": "lines", "data": "buildings", "props": { "color": colour, "width_mm": 2 } } ]);
        let walk = json!({ "card": { "name": "Heat walk", "icon": "route" }, "draws": ["buildings"], "look": look("@warm"),
            "controls": [ { "id": "width", "type": "range", "label": "Width", "min": 1, "max": 8, "step": 1, "default": 3, "bind": "look.lines.width_mm" } ] });
        assert_eq!(dev("layer.create", json!({ "id": "heat-walk", "layer": walk, "at": { "in": "top" } })).unwrap()["id"], "heat-walk");
        let offered = std::iter::from_fn(|| events.try_recv().ok())
            .map(|e| serde_json::from_str::<Value>(&e).unwrap())
            .find(|e| e["m"] == "catalog.changed")
            .expect("catalog.changed");
        assert_eq!(offered["p"]["manifest"]["recipe"]["look"][0]["props"]["color"], "@warm");
        assert!(hub.welcome(0)["manifests"].as_array().unwrap().iter().any(|m| m["id"] == "heat-walk"), "offered to new surfaces");
        assert_eq!(layer(&hub, "heat-walk")["top"], true);
        dev("layer.update", json!({ "layer": "heat-walk", "patch": { "settings": { "width": 6 } } })).unwrap();
        // Restyling keeps the layer on and the params its controls still take.
        dev("layer.update", json!({ "layer": "heat-walk", "patch": { "look": look("#ff8800") } })).unwrap();
        assert_eq!(layer(&hub, "heat-walk")["params"]["width"], 6.0);
        let saved = Site::load(&hub.site.dir).unwrap();
        assert_eq!(saved.manifest.layers["heat-walk"].look[0].props["color"], "#ff8800");
        dev("layer.remove", json!({ "layer": "heat-walk", "everywhere": true })).unwrap();
        assert!(!Site::load(&hub.site.dir).unwrap().manifest.layers.contains_key("heat-walk"));
        let missing =
            json!({ "card": { "name": "Bad" }, "draws": ["nothing"], "look": [ { "id": "l", "block": "points", "data": "nothing" } ] });
        assert!(dev("layer.create", json!({ "id": "bad", "layer": missing })).is_err());
    }

    #[test]
    fn a_picture_gets_a_name_of_its_own_and_keeps_its_file() {
        let hub = scratch_hub("media-name");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        let path = mrs_site::media::save(&hub.site.dir, "aerial-photo.png", &[0x89, b'P', b'N', b'G', 0, 0, 0, 0]).unwrap();
        dev("media.name", json!({ "path": path, "name": "Aerial 1990" })).unwrap();
        let site = Site::load(&hub.site.dir).unwrap();
        assert_eq!(site.manifest.media[&path].name, "Aerial 1990");
        let listed = mrs_site::library::list(&site);
        assert_eq!(listed.iter().find(|i| i.path == path).unwrap().title.as_deref(), Some("Aerial 1990"));
        assert!(hub.site.dir.join(&path).exists(), "the file keeps its name");
        dev("media.name", json!({ "path": path, "name": "" })).unwrap();
        assert!(Site::load(&hub.site.dir).unwrap().manifest.media.is_empty());
        assert!(dev("media.name", json!({ "path": "data/media/none.png", "name": "x" })).unwrap_err().contains("no picture"));
        assert!(hub.request(Role::Phone, 0, "media.name", &json!({ "path": path, "name": "x" })).is_err());
    }

    #[test]
    fn a_dataset_leaves_the_table_once_nothing_reads_it() {
        let hub = scratch_hub("data-remove");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        let refused = dev("data.remove", json!({ "name": "walkways" })).unwrap_err();
        assert!(refused.contains("Cool paths"), "{refused}");
        let coolpaths = hub.welcome(0)["state"]["scene"]
            .as_array()
            .unwrap()
            .iter()
            .find(|id| id.as_str().unwrap().starts_with("coolpaths"))
            .unwrap()
            .clone();
        dev("layer.remove", json!({ "layer": coolpaths })).unwrap();
        dev("data.remove", json!({ "name": "walkways" })).unwrap();
        assert!(!hub.site().data.contains_key("walkways"));
        assert!(!Site::load(&hub.site.dir).unwrap().manifest.data.contains_key("walkways"));
        assert!(hub.site.dir.join("data/walkways.geojson").exists(), "the file stays, for undo");
        assert!(dev("data.remove", json!({ "name": "walkways" })).unwrap_err().contains("no dataset"));
        assert!(hub.request(Role::Phone, 0, "data.remove", &json!({ "name": "streets" })).is_err());
    }

    #[test]
    fn the_palette_is_saved_and_sent() {
        let hub = scratch_hub("palette");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("palette.set", json!({ "palette": { "set": "night", "slots": { "accent": "#ff8800" } } })).unwrap();
        assert_eq!(hub.site().palette.unwrap().slots["accent"], "#ff8800");
        assert_eq!(Site::load(&hub.site.dir).unwrap().manifest.palette.unwrap().set.as_deref(), Some("night"));
        assert!(dev("palette.set", json!({ "palette": { "slots": { "accent": "orange" } } })).is_err());
        // The table style's variants (Design › Table styles) are kept within their limits.
        dev("palette.set", json!({ "palette": { "set": "quiet", "lines": 0.75, "pace": 0.7 } })).unwrap();
        assert!(dev("palette.set", json!({ "palette": { "glow": 5 } })).is_err());
        dev("palette.set", json!({ "palette": null })).unwrap();
        assert!(Site::load(&hub.site.dir).unwrap().manifest.palette.is_none());
    }

    #[test]
    fn a_feed_is_added_changed_and_taken_out() {
        let hub = scratch_hub("feed-set");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        let feed = json!({ "source": "goteborg-co", "path": "/v1/events", "list": "events",
            "mapping": { "title": "title.rendered", "dates": "information.dates", "lat": "lat", "lon": "lng", "keep": ["pricing.free"] } });
        dev("feed.set", json!({ "name": "events", "feed": feed })).unwrap();
        assert_eq!(hub.site().feeds["events"].mapping.as_ref().unwrap().title.as_deref(), Some("title.rendered"));
        let saved = Site::load(&hub.site.dir).unwrap();
        assert_eq!(saved.manifest.data["events"].feed.as_ref().unwrap().list.as_deref(), Some("events"));
        let pictures = json!({ "source": "goteborg-co", "mapping": { "keep": ["featured_image.url"] } });
        assert!(dev("feed.set", json!({ "name": "events", "feed": pictures })).unwrap_err().contains("pictures"));
        assert!(dev("feed.set", json!({ "name": "buildings", "feed": { "source": "x" } })).unwrap_err().contains("from a file"));
        // A category map (#826): groups in order, a seasonal one, colours as slots or hex.
        let groups = json!({ "source": "goteborg-co", "groups": [
            { "name": "Christmas", "colour": "@cat3", "match": ["Jul", "Christmas"], "season": "11-15/01-06" },
            { "name": "Music & stage", "colour": "#d04a7a", "match": ["Konsert", "Teater"] } ], "other_group": "Other" });
        dev("feed.set", json!({ "name": "events", "feed": groups })).unwrap();
        // A layer draws a feed by its name, like a dataset from a file.
        let layer =
            json!({ "card": { "name": "Events" }, "draws": ["events"], "look": [{ "id": "l", "block": "points", "data": "events" }] });
        dev("layer.create", json!({ "id": "events", "layer": layer })).unwrap();
        assert_eq!(hub.site().feeds["events"].groups[0].matches, vec!["Jul", "Christmas"]);
        let bad = json!({ "source": "goteborg-co", "groups": [{ "name": "A", "colour": "pink", "match": [], "season": "12-40/01-01" }, { "name": "a", "match": [] }] });
        let problem = dev("feed.set", json!({ "name": "events", "feed": bad })).unwrap_err();
        assert!(problem.contains("colour") && problem.contains("season") && problem.contains("twice"), "{problem}");
        assert!(hub.request(Role::Phone, 0, "feed.set", &json!({ "name": "x", "feed": { "source": "x" } })).is_err());
        // A feed a layer draws stays until the layer goes.
        assert!(dev("feed.set", json!({ "name": "events", "feed": null }))
            .unwrap_err()
            .contains("draws 'events', which is not in the library"));
        dev("layer.remove", json!({ "layer": "events", "everywhere": true })).unwrap();
        dev("feed.set", json!({ "name": "events", "feed": null })).unwrap();
        assert!(!Site::load(&hub.site.dir).unwrap().manifest.data.contains_key("events") && hub.site().feeds.is_empty());
        assert!(dev("feed.set", json!({ "name": "events", "feed": null })).is_err());
    }

    #[test]
    fn a_feeds_venues_are_written_with_it() {
        let hub = scratch_hub("feed-venues");
        let dev = |method: &str, p: Value| hub.request(Role::Dev, 0, method, &p);
        dev("feed.set", json!({ "name": "malmo", "feed": { "source": "malmo-stad" } })).unwrap();
        let venues = json!([{ "name": "Malmö Opera", "aliases": ["Malmö Opera, Stora scenen"], "lon": 13.0001, "lat": 55.5960 }, { "name": "Moriska \"Paviljongen\"", "lon": 12.99, "lat": 55.59 }]);
        assert_eq!(dev("feed.venues", json!({ "name": "malmo", "venues": venues })).unwrap()["venues"], "data/malmo-venues.csv");
        let csv = std::fs::read_to_string(hub.site.dir.join("data/malmo-venues.csv")).unwrap();
        assert_eq!(csv, "name,aliases,lon,lat\nMalmö Opera,\"Malmö Opera, Stora scenen\",13.000100,55.596000\n\"Moriska \"\"Paviljongen\"\"\",,12.990000,55.590000\n");
        assert_eq!(
            Site::load(&hub.site.dir).unwrap().manifest.data["malmo"].feed.as_ref().unwrap().venues.as_deref(),
            Some("data/malmo-venues.csv")
        );
        assert!(dev("feed.venues", json!({ "name": "malmo", "venues": [{ "name": "x", "lon": 200, "lat": 1 }] })).is_err());
        assert!(dev("feed.venues", json!({ "name": "other", "venues": [] })).is_err());
    }
}
