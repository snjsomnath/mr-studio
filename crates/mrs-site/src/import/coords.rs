//! Coordinates (which system, and moving into the site's) and building heights. Part of [`crate::import`] (#542).

use super::*;

// ---- Coordinates -------------------------------------------------------------

pub(super) struct Choice {
    pub(super) crs: Crs,
    pub(super) code: String,
    pub(super) guessed: bool,
}

/// The file's own coordinate system when it names one we know, else the first of WGS84,
/// SWEREF99 TM, the SWEREF99 local zones and the site's UTM zone that puts most of the
/// data on or near the table.
pub(super) fn choose_crs(site: &Site, features: &[Value], declared: Option<&str>, swap: bool) -> Result<Choice, Issue> {
    let mut sample = Vec::new();
    for feature in features {
        collect_positions(&feature["geometry"]["coordinates"], &mut sample, 400);
        if sample.len() >= 400 {
            break;
        }
    }
    let sample: Vec<(f64, f64)> = sample.into_iter().map(|(x, y)| if swap { (y, x) } else { (x, y) }).collect();
    if let Some(name) = declared {
        let code = name.rsplit(['/', ':']).next().unwrap_or("");
        let code = if name.contains("CRS84") { "4326" } else { code };
        match code.parse::<u32>().ok().and_then(Crs::from_epsg) {
            Some(crs) => return Ok(Choice { crs, code: format!("EPSG:{code}"), guessed: false }),
            None => {
                return Err(Issue::new(
                    "coords.unsupported",
                    Severity::Blocker,
                    format!("The file is in {name}, which MR Studio can't convert yet. Export it as WGS84 (EPSG:4326) or SWEREF99 TM."),
                ))
            }
        }
    }
    let frame = Frame::new(site);
    let near = |crs: &Crs| -> f64 {
        let close = sample.iter().filter(|&&(x, y)| {
            let (lon, lat) = crs.inverse(x, y);
            lon.is_finite() && lat.is_finite() && frame.within(lon, lat, 20.0)
        });
        close.count() as f64 / sample.len().max(1) as f64
    };
    let geographic = sample.iter().all(|&(x, y)| x.abs() <= 180.0 && y.abs() <= 90.0);
    let utm_zone = ((site.manifest.origin.lon + 180.0) / 6.0).floor() as u32 + 1;
    let mut candidates = vec![4326, 3006];
    candidates.extend(3007..=3018);
    candidates.extend([32600 + utm_zone, 25800 + utm_zone]);
    for code in candidates {
        let crs = Crs::from_epsg(code).expect("known");
        if (crs == Crs::Geographic) != geographic {
            continue;
        }
        if near(&crs) >= 0.5 {
            return Ok(Choice { crs, code: format!("EPSG:{code}"), guessed: code != 4326 });
        }
    }
    if geographic {
        let swapped = sample.iter().filter(|&&(x, y)| frame.within(y, x, 20.0)).count();
        if !swap && swapped * 2 >= sample.len() {
            return Err(Issue::new(
                "coords.swapped",
                Severity::Blocker,
                "These positions land far from your table, but they would land on it with latitude and longitude swapped.",
            )
            .fix("swap"));
        }
        // On the map, but not near the table: say where, from the features themselves.
        return Ok(Choice { crs: Crs::Geographic, code: "EPSG:4326".into(), guessed: false });
    }
    Err(Issue::new(
        "coords.unknown",
        Severity::Blocker,
        "The coordinates are metres on a grid MR Studio could not place near your table. Export the file as WGS84 (EPSG:4326).",
    ))
}

pub(super) fn collect_positions(value: &Value, out: &mut Vec<(f64, f64)>, limit: usize) {
    let Some(list) = value.as_array() else { return };
    if let (Some(x), Some(y)) = (list.first().and_then(Value::as_f64), list.get(1).and_then(Value::as_f64)) {
        if out.len() < limit {
            out.push((x, y));
        }
        return;
    }
    for item in list {
        if out.len() >= limit {
            return;
        }
        collect_positions(item, out, limit);
    }
}

/// Rewrites every position in a GeoJSON coordinates array.
pub(super) fn map_positions(value: &mut Value, f: &dyn Fn(f64, f64) -> (f64, f64)) {
    let Some(list) = value.as_array_mut() else { return };
    if let (Some(x), Some(y)) = (list.first().and_then(Value::as_f64), list.get(1).and_then(Value::as_f64)) {
        let (x, y) = f(x, y);
        list.truncate(2);
        list[0] = json!(x);
        list[1] = json!(y);
        return;
    }
    for item in list {
        map_positions(item, f);
    }
}

/// The table's rectangle, for asking whether WGS84 positions land on it.
pub(super) struct Frame {
    pub(super) projection: Projection,
    pub(super) grid: mrs_engine::Grid,
    pub(super) origin: (f64, f64),
}

impl Frame {
    pub(super) fn new(site: &Site) -> Self {
        Self { projection: site.projection(), grid: site.grid(), origin: (site.manifest.origin.lon, site.manifest.origin.lat) }
    }

    /// Within `margin` extents of the table: 0 is on it, 1 is up to one table size around it.
    pub(super) fn within(&self, lon: f64, lat: f64, margin: f64) -> bool {
        let (east, north) = self.projection.to_local(lon, lat);
        let (col, row) = self.grid.local_to_cell(east, north);
        let (w, h) = (self.grid.width as f64, self.grid.height as f64);
        col >= -margin * w && col <= w * (1.0 + margin) && row >= -margin * h && row <= h * (1.0 + margin)
    }

    /// Whether any position of a geometry is within `margin` of the table, or, for an area
    /// that covers the whole table, whether the table's centre is inside it.
    pub(super) fn touches(&self, geometry: &Value, margin: f64) -> bool {
        let mut positions = Vec::new();
        collect_positions(&geometry["coordinates"], &mut positions, usize::MAX);
        positions.iter().any(|&(lon, lat)| self.within(lon, lat, margin))
            || (Shape::of(geometry["type"].as_str().unwrap_or("")) == Some(Shape::Area) && self.covers_centre(&geometry["coordinates"]))
    }

    /// True when an area (a Polygon's or MultiPolygon's rings, holes counted by the even-odd
    /// rule) covers the table's centre: a large area with no corner on the table (#600).
    pub(super) fn covers_centre(&self, coordinates: &Value) -> bool {
        fn rings<'a>(value: &'a Value, out: &mut Vec<&'a Vec<Value>>) {
            let Some(items) = value.as_array() else { return };
            if items.first().is_some_and(|p| p.get(0).is_some_and(Value::is_number)) {
                out.push(items);
            } else {
                items.iter().for_each(|v| rings(v, out));
            }
        }
        let mut all = Vec::new();
        rings(coordinates, &mut all);
        let (x, y) = self.origin;
        let mut inside = false;
        for ring in all {
            let ring: Vec<(f64, f64)> = ring.iter().filter_map(|p| Some((p.get(0)?.as_f64()?, p.get(1)?.as_f64()?))).collect();
            for (i, &(x1, y1)) in ring.iter().enumerate() {
                let (x2, y2) = ring[(i + 1) % ring.len()];
                if (y1 > y) != (y2 > y) && x < x1 + (y - y1) / (y2 - y1) * (x2 - x1) {
                    inside = !inside;
                }
            }
        }
        inside
    }

    /// "about 12 km north-east": how far the data's middle is from the table.
    pub(super) fn distance_words(&self, features: &[Value]) -> String {
        let mut positions = Vec::new();
        for f in features {
            collect_positions(&f["geometry"]["coordinates"], &mut positions, 2000);
        }
        let n = positions.len().max(1) as f64;
        let (lon, lat) = positions.iter().fold((0.0, 0.0), |(a, b), &(x, y)| (a + x / n, b + y / n));
        let (east, north) = self.projection.to_local(lon, lat);
        let km = (east * east + north * north).sqrt() / 1000.0;
        let bearing = east.atan2(north).to_degrees().rem_euclid(360.0);
        let direction = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"]
            [((bearing + 22.5) / 45.0) as usize % 8];
        if km >= 1000.0 {
            format!("about {:.0} km {direction}, so the file may be in another coordinate system", km)
        } else if km >= 10.0 {
            format!("about {km:.0} km {direction}")
        } else {
            format!("about {km:.1} km {direction}")
        }
    }
}

// ---- Heights -----------------------------------------------------------------

/// The properties of `features` that go by one of `names`, whatever their case
/// ("Höjd" for "höjd"), as they are spelled in the file and in the order of `names`.
pub(super) fn property_names(features: &[Value], names: &[&str]) -> Vec<String> {
    let mut keys = std::collections::BTreeSet::new();
    for feature in features {
        if let Some(properties) = feature["properties"].as_object() {
            keys.extend(properties.keys().cloned());
        }
    }
    names.iter().flat_map(|name| keys.iter().filter(|k| k.to_lowercase() == *name).cloned().collect::<Vec<_>>()).collect()
}

/// Finds the property that holds building heights; a building that has its height under
/// another name (`höjd` where most use `height`, #411) gets it copied to that property, and
/// one with only storeys gets `height` from those. Returns the property, how many had a
/// height, how many of those came from another name, and how many were estimated.
pub(super) fn building_heights(features: &mut [Value]) -> (String, usize, usize, usize) {
    let has = |f: &Value, p: &str| number(&f["properties"][p]).is_some_and(|h| h > 0.0);
    let heights = property_names(features, &["height", "height_m", "building:height", "höjd", "hojd", "höjd_m", "hojd_m"]);
    let property =
        heights.iter().max_by_key(|p| features.iter().filter(|f| has(f, p)).count()).filter(|p| features.iter().any(|f| has(f, p)));
    let property = property.cloned().unwrap_or_else(|| "height".to_string());
    let storeys = property_names(
        features,
        &["building:levels", "levels", "floors", "storeys", "vaningar", "våningar", "antal_vaningar", "antal_våningar"],
    );
    let (mut known, mut renamed, mut estimated) = (0, 0, 0);
    for feature in features.iter_mut() {
        if has(feature, &property) {
            known += 1;
            continue;
        }
        if let Some(h) = heights.iter().find_map(|p| number(&feature["properties"][p.as_str()]).filter(|h| *h > 0.0)) {
            feature["properties"][&property] = json!(h);
            known += 1;
            renamed += 1;
        } else if let Some(levels) = storeys.iter().find_map(|p| number(&feature["properties"][p.as_str()]).filter(|l| *l > 0.0)) {
            feature["properties"][&property] = json!(levels * METRES_PER_STOREY);
            estimated += 1;
        }
    }
    (property, known, renamed, estimated)
}

/// A number, or a string that holds one (OSM keeps heights as text: "12 m", "12,5").
pub(super) fn number(value: &Value) -> Option<f64> {
    match value {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().trim_end_matches('m').trim().replace(',', ".").parse().ok(),
        _ => None,
    }
    .filter(|n: &f64| n.is_finite())
}

pub(super) fn round7(v: f64) -> f64 {
    (v * 1e7).round() / 1e7
}

pub(super) fn capital(s: &str) -> String {
    let mut chars = s.chars();
    chars.next().map(|c| c.to_uppercase().collect::<String>() + chars.as_str()).unwrap_or_default()
}
