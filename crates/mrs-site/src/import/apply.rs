//! Writing what `inspect` prepared into the site: data files beside their older versions, and site.json pointed at them. Part of [`crate::import`] (#542).

use super::*;

/// Writes a prepared import into the site and returns the site as it now loads.
/// The data file and `site.json` are each replaced in one step; if the new manifest
/// does not load, the old one is put back.
pub fn apply(site: &Site, mut prepared: Prepared) -> Result<(Site, Report), SiteError> {
    let content = match (&prepared.content, prepared.report.ok) {
        (Some(content), true) => content,
        _ => return Err(SiteError::Invalid(prepared.report.issues.iter().map(|i| i.message.clone()).collect())),
    };
    // Known data goes to the dataset in use for its kind, or to a new one for a new version.
    let known_id = prepared.target.known().map(|kind| match &prepared.variant {
        Some(variant) => format!("{}-{}", kind.id(), variant_id(variant)),
        None => site.known_entry(kind).map_or_else(|| kind.id().to_string(), |(id, _)| id.to_string()),
    });
    let relative = match (&prepared.file, &prepared.variant, &known_id) {
        (Some(file), _, _) => file.clone(),
        (None, Some(_), Some(id)) => {
            let usual = prepared.target.path();
            let extension = usual.rsplit_once('.').map_or("geojson", |(_, e)| e);
            format!("data/{id}.{extension}")
        }
        _ => prepared.target.path(),
    };
    let file = site.dir.join(&relative);
    let io = |path: &Path| {
        let path = path.to_path_buf();
        move |source| SiteError::Io { path, source }
    };
    std::fs::create_dir_all(file.parent().expect("inside data/")).map_err(io(&file))?;
    // An import never writes over a file that holds something else (#512): the earlier data
    // stays under its own name, so Undo and the version history, which put site.json back,
    // bring the earlier data back with it.
    let relative = beside(&site.dir, &relative, content);
    let file = site.dir.join(&relative);
    let fresh = !file.exists();
    if fresh {
        crate::files::replace(&file, content).map_err(io(&file))?;
    }

    let manifest_path = site.dir.join("site.json");
    let before = std::fs::read_to_string(&manifest_path).map_err(io(&manifest_path))?;
    let parse = |e: serde_json::Error| SiteError::Parse { path: manifest_path.clone(), message: e.to_string() };
    let mut document: Value = serde_json::from_str(&before).map_err(parse)?;
    let at = Pointing {
        known_id: known_id.as_deref(),
        variant: prepared.variant.as_deref(),
        height_property: prepared.report.height_property.as_deref(),
        terrain_crs: prepared.terrain_crs.as_deref(),
    };
    point_at(&mut document, &prepared.target, &relative, at);
    if prepared.target == Target::Terrain && prepared.flatten {
        if !document["scene"]["terrain"].is_object() {
            document["scene"]["terrain"] = json!({});
        }
        document["scene"]["terrain"]["flatten_buildings"] = json!(true);
    }
    if let Target::Data(name) = &prepared.target {
        if marks_water_features(content) {
            add_surface_source(site, &mut document, name);
            prepared.report.issues.push(Issue::new(
                "surfaces.added",
                Severity::Note,
                "Stormwater treats the rain gardens and drains in it as such.",
            ));
        }
    }
    let after = serde_json::to_string_pretty(&document).map_err(parse)? + "\n";
    write_atomically(&manifest_path, &after)?;
    match Site::load(&site.dir) {
        Ok(updated) => {
            forget_old_versions(&site.dir, &relative, &[before.as_str(), after.as_str()]);
            prepared.report.path = Some(relative);
            prepared.report.reruns = prepared.target.known().map(crate::model::analysis::reading).unwrap_or_default();
            Ok((updated, prepared.report))
        }
        Err(e) => {
            // A refused import changes nothing: the manifest is put back and the new file goes.
            write_atomically(&manifest_path, &before)?;
            if fresh {
                let _ = std::fs::remove_file(&file);
            }
            Err(e)
        }
    }
}

/// How many earlier versions of a data file are kept beside it, for Undo.
pub const KEPT_VERSIONS: usize = 3;

/// `data/buildings.geojson` as (`data/buildings`, `geojson`), and `data/buildings.v3.geojson`
/// as the same with version 3. The first file of a name is version 1.
pub(crate) fn version_of(relative: &str) -> (String, String, u32) {
    let (stem, extension) = relative.rsplit_once('.').unwrap_or((relative, ""));
    match stem.rsplit_once(".v").and_then(|(base, n)| n.parse::<u32>().ok().filter(|n| *n >= 2).map(|n| (base, n))) {
        Some((base, n)) => (base.to_string(), extension.to_string(), n),
        None => (stem.to_string(), extension.to_string(), 1),
    }
}

/// Every version of `relative` in the site folder, as (version, path relative to the site).
pub(super) fn versions(site_dir: &Path, relative: &str) -> Vec<(u32, String)> {
    let (base, extension, _) = version_of(relative);
    let folder = Path::new(&base).parent().map(|p| p.to_string_lossy().replace('\\', "/")).unwrap_or_default();
    let Ok(entries) = std::fs::read_dir(site_dir.join(&folder)) else { return Vec::new() };
    let mut found: Vec<(u32, String)> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().to_str().map(|name| if folder.is_empty() { name.to_string() } else { format!("{folder}/{name}") }))
        .filter_map(|path| {
            let (b, e, n) = version_of(&path);
            (b == base && e == extension).then_some((n, path))
        })
        .collect();
    found.sort();
    found
}

/// Where new `content` for `relative` is saved: the name itself while it is free, the version
/// that already holds exactly this content, or else the next version (`buildings.v2.geojson`).
pub(super) fn beside(site_dir: &Path, relative: &str, content: &[u8]) -> String {
    let existing = versions(site_dir, relative);
    if existing.is_empty() {
        return relative.to_string();
    }
    let same = |path: &String| {
        let file = site_dir.join(path);
        std::fs::metadata(&file).is_ok_and(|m| m.len() == content.len() as u64) && std::fs::read(&file).is_ok_and(|b| b == content)
    };
    if let Some((_, path)) = existing.iter().find(|(_, path)| same(path)) {
        return path.clone();
    }
    let (base, extension, _) = version_of(relative);
    let next = existing.iter().map(|(n, _)| *n).max().unwrap_or(1) + 1;
    if extension.is_empty() {
        format!("{base}.v{next}")
    } else {
        format!("{base}.v{next}.{extension}")
    }
}

/// Removes versions of `current` that nothing needs any more: all but the newest
/// [`KEPT_VERSIONS`] earlier ones, never one that `manifests` (site.json before and after) name.
pub(super) fn forget_old_versions(site_dir: &Path, current: &str, manifests: &[&str]) {
    let mut earlier: Vec<(u32, String)> = versions(site_dir, current).into_iter().filter(|(_, path)| path != current).collect();
    earlier.sort_by_key(|b| std::cmp::Reverse(b.0));
    for (_, path) in earlier.into_iter().skip(KEPT_VERSIONS) {
        if !manifests.iter().any(|text| text.contains(&format!("\"{path}\""))) {
            let _ = std::fs::remove_file(site_dir.join(path));
        }
    }
}

pub(crate) fn write_atomically(path: &Path, text: &str) -> Result<(), SiteError> {
    crate::files::replace(path, text).map_err(|source| SiteError::Io { path: path.to_path_buf(), source })
}

/// Whether a GeoJSON dataset marks rain gardens or drains by its `kind` (#625, #628): a field
/// walk saved as data, or a gully map. Stormwater then reads it under `scene.surfaces`.
pub(super) fn marks_water_features(content: &[u8]) -> bool {
    let Ok(document) = serde_json::from_slice::<Value>(content) else { return false };
    document["features"].as_array().is_some_and(|features| {
        features.iter().any(|f| {
            f["properties"]["kind"]
                .as_str()
                .and_then(crate::surfaces::kind)
                .is_some_and(|s| matches!(s, mrs_engine::Surface::RainGarden | mrs_engine::Surface::Drain))
        })
    })
}

/// Lists dataset `name` under `scene.surfaces` as `kind` classes, once. A site that left
/// `surfaces` out reads its roads and paths by default; those are written out so they stay.
pub(super) fn add_surface_source(site: &Site, document: &mut Value, name: &str) {
    if !document["scene"]["surfaces"].is_array() {
        let defaults = crate::surfaces::sources(site);
        document["scene"]["surfaces"] = serde_json::to_value(defaults).unwrap_or_else(|_| json!([]));
    }
    let list = document["scene"]["surfaces"].as_array_mut().expect("array");
    if !list.iter().any(|s| s["data"] == name) {
        list.push(json!({ "data": name, "classes": "kind" }));
    }
}

/// What `point_at` writes beside the path.
#[derive(Default, Clone, Copy)]
pub(super) struct Pointing<'a> {
    /// The library's dataset known data goes to.
    pub known_id: Option<&'a str>,
    /// The version it is, for a new version of known data.
    pub variant: Option<&'a str>,
    /// Buildings and trees: the column with their heights.
    pub height_property: Option<&'a str>,
    /// Terrain: the coordinate system the author named.
    pub terrain_crs: Option<&'a str>,
}

/// Points the manifest at the imported file: a dataset of the library, keeping what it
/// already says (a name, a credit, one height for all), now from this file.
pub(super) fn point_at(document: &mut Value, target: &Target, path: &str, at: Pointing) {
    if let Target::Context = target {
        // A reach already set stays.
        let reach = document["scene"]["context"]["reach_m"].clone();
        document["scene"]["context"] = json!({ "path": path });
        if !reach.is_null() {
            document["scene"]["context"]["reach_m"] = reach;
        }
        return;
    }
    if !document["data"].is_object() {
        document["data"] = json!({});
    }
    let id = at.known_id.unwrap_or(target.name()).to_string();
    let entry = &mut document["data"][&id];
    if !entry.is_object() {
        *entry = json!({});
    }
    let entry = entry.as_object_mut().expect("object");
    entry.insert("source".into(), json!("file"));
    entry.insert("path".into(), json!(path));
    if let Some(kind) = target.known() {
        entry.insert("known".into(), json!(kind.id()));
    }
    if let Some(variant) = at.variant {
        entry.insert("variant".into(), json!(variant));
    }
    if let Some(property) = at.height_property {
        // The file now has each one's height in this column (storeys were worked out on the way in).
        let mut height = entry.get("height").and_then(Value::as_object).cloned().unwrap_or_default();
        height.remove("storeys");
        height.insert("column".into(), json!(property));
        entry.insert("height".into(), Value::Object(height));
    }
    match target {
        // A GeoTIFF carries its own size and place, so the raw format's size and the old file's
        // `crs` go; `crs` is written only when the author had to name it.
        Target::Terrain => {
            entry.remove("cells");
            entry.remove("crs");
            if let Some(code) = at.terrain_crs {
                entry.insert("crs".into(), json!(code));
            }
        }
        // A mask's `crs` belonged to the old file.
        Target::Water => {
            entry.remove("crs");
        }
        _ => {}
    }
}
