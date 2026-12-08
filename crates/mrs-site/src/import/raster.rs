//! Terrain and value rasters (GeoTIFF). Part of [`crate::import`] (#542).

use super::*;

// ---- Terrain -----------------------------------------------------------------

/// A GeoTIFF of ground heights: read it as the bake would, and say how much of the table it covers.
pub(super) fn terrain(site: &Site, bytes: &[u8], crs: Option<u32>, flatten: bool) -> Prepared {
    let mut issues = Vec::new();
    let mut report = Report {
        ok: false,
        target: "terrain".into(),
        summary: String::new(),
        count: 0,
        inside: 0,
        outside: 0,
        crs: None,
        height_property: None,
        issues: Vec::new(),
        preview: None,
        path: None,
        layers: Vec::new(),
        reruns: Vec::new(),
    };
    let done = |mut report: Report, issues: Vec<Issue>, content: Option<Vec<u8>>, terrain_crs: Option<String>| {
        report.ok = content.is_some() && !issues.iter().any(|i| i.severity == Severity::Blocker);
        report.issues = issues;
        Prepared { target: Target::Terrain, report, content, terrain_crs, flatten, variant: None, file: None }
    };
    if !matches!(bytes, [0x49, 0x49, 0x2a, 0x00, ..] | [0x4d, 0x4d, 0x00, 0x2a, ..]) {
        issues.push(Issue::new("read.unknown", Severity::Blocker, "Terrain is a GeoTIFF of ground heights, and this file is not a TIFF."));
        report.summary = "Not a GeoTIFF.".into();
        return done(report, issues, None, None);
    }
    let named = match crs.map(|code| (code, Crs::from_epsg(code))) {
        Some((code, None)) => {
            let message = format!("EPSG:{code} can't be converted yet; use one of {}.", Crs::SUPPORTED);
            issues.push(Issue::new("coords.unsupported", Severity::Blocker, message));
            report.summary = "Unsupported coordinate system.".into();
            return done(report, issues, None, None);
        }
        Some((_, crs)) => crs,
        None => None,
    };
    // The reader works on a file; a scratch copy in the system's temporary folder.
    let scratch = std::env::temp_dir().join(format!("mrs-terrain-{}-{:p}.tif", std::process::id(), bytes.as_ptr()));
    if let Err(e) = std::fs::write(&scratch, bytes) {
        issues.push(Issue::new("read.io", Severity::Blocker, format!("The file could not be read: {e}.")));
        return done(report, issues, None, None);
    }
    let mut read = GeoRaster::read(&scratch, named).map(|raster| (raster, crs, false));
    // A file that only cites its system: try the ones a site's terrain comes in, and keep
    // the first that lands on the table.
    if matches!(&read, Err(e) if e.contains("coordinate system")) && named.is_none() {
        let utm_zone = ((site.manifest.origin.lon + 180.0) / 6.0).floor() as u32 + 1;
        let candidates = [3006].into_iter().chain(3007..=3018).chain([32600 + utm_zone, 25800 + utm_zone, 4326]);
        for code in candidates {
            if let Ok(raster) = GeoRaster::read(&scratch, Crs::from_epsg(code)) {
                if coverage(site, &raster).0 > 0 {
                    read = Ok((raster, Some(code), true));
                    break;
                }
            }
        }
    }
    let _ = std::fs::remove_file(&scratch);
    let (raster, crs, guessed) = match read {
        Ok(read) => read,
        Err(e) => {
            let (code, message) = if e.contains("coordinate system") {
                ("coords.unknown", "The GeoTIFF does not say which coordinate system it is in, and none that MR Studio knows puts it on your table. Choose its coordinate system.".to_string())
            } else {
                ("read.geotiff", format!("The GeoTIFF can't be read as ground heights: {e}."))
            };
            issues.push(Issue::new(code, Severity::Blocker, message));
            report.summary = "A GeoTIFF that can't be placed.".into();
            return done(report, issues, None, None);
        }
    };
    if guessed {
        let code = crs.expect("guessed");
        issues.push(Issue::new(
            "coords.projected",
            Severity::Note,
            format!("The file does not name its coordinate system. Read as EPSG:{code}, it lands on your table."),
        ));
    }
    let (covered, total, low, high) = coverage(site, &raster);
    report.count = 1;
    report.crs = Some(CrsReport { code: crs.map_or_else(|| "from the file".into(), |c| format!("EPSG:{c}")), guessed });
    if covered == 0 {
        issues.push(Issue::new(
            "extent.outside_all",
            Severity::Blocker,
            "The GeoTIFF does not cover any of your table. Check that it is the right area and coordinate system.",
        ));
        report.outside = 1;
        report.summary = format!("A {} x {} raster that misses the table.", raster.width, raster.height);
        return done(report, issues, None, None);
    }
    report.inside = 1;
    let share = covered as f64 / total as f64;
    if share < 0.99 {
        let message = format!("It covers about {:.0}% of the table; the rest is set to its lowest ground, {low:.0} m.", share * 100.0);
        issues.push(Issue::new("extent.partial", Severity::Warning, message));
    }
    if let Some(existing) = site.known_path(KnownKind::Terrain) {
        issues.push(Issue::new(
            "data.replaces",
            Severity::Note,
            format!("This replaces the table's terrain ({existing}). Undo brings it back."),
        ));
    }
    report.summary = format!("Ground from {low:.0} to {high:.0} m, covering {:.0}% of the table", (share * 100.0).min(100.0));
    // A surface model has the buildings in it: they would read as ground (#344).
    if let Some((raised, checked, median)) = raised_footprints(site, &raster) {
        if raised * 5 >= checked * 2 {
            let issue = if flatten {
                Issue::new(
                    "terrain.buildings",
                    Severity::Note,
                    format!("The buildings are raised in this terrain ({raised} of {checked} stand about {median:.0} m above the ground beside them). They will be set back to the ground when the table is built."),
                )
            } else {
                Issue::new(
                    "terrain.buildings",
                    Severity::Warning,
                    format!("This terrain has the buildings raised in it: {raised} of {checked} footprints stand about {median:.0} m above the ground beside them, so they would count as hills. Take them out to keep only the ground."),
                )
                .fix("flatten")
            };
            issues.push(issue);
        }
    }
    let terrain_crs = crs.map(|c| format!("EPSG:{c}"));
    done(report, issues, Some(bytes.to_vec()), terrain_crs)
}

/// A GeoTIFF of values kept as a named dataset (#601): soil depth, noise, a simulation. The host
/// samples it on the table's grid (`/api/data/field`) and the raster look colours it.
/// Reads a GeoTIFF of values. One that only cites its grid is tried in the systems a site's
/// rasters come in (SWEREF99 TM, its local zones, the site's UTM zone, WGS84), and the first
/// that lands on the table is kept: the code of the one guessed is returned with it.
pub(crate) fn read_on_table(site: &Site, path: &std::path::Path) -> Result<(GeoRaster, Option<u32>), String> {
    match GeoRaster::read(path, None) {
        Err(e) if e.contains("coordinate system") => {
            let utm_zone = ((site.manifest.origin.lon + 180.0) / 6.0).floor() as u32 + 1;
            let candidates = [3006].into_iter().chain(3007..=3018).chain([32600 + utm_zone, 25800 + utm_zone, 4326]);
            for code in candidates {
                if let Ok(raster) = GeoRaster::read(path, Crs::from_epsg(code)) {
                    if coverage(site, &raster).0 > 0 {
                        return Ok((raster, Some(code)));
                    }
                }
            }
            Err(e)
        }
        read => read.map(|raster| (raster, None)),
    }
}

pub(super) fn value_raster(site: &Site, target: &Target, bytes: &[u8]) -> Prepared {
    let mut report = Report::refused(target, "read.geotiff", "", "");
    report.issues.clear();
    let done = |mut report: Report, issues: Vec<Issue>, content: Option<Vec<u8>>| {
        report.ok = content.is_some() && !issues.iter().any(|i| i.severity == Severity::Blocker);
        report.issues = issues;
        let file = format!("data/{}.tif", target.name());
        Prepared { target: target.clone(), report, content, terrain_crs: None, flatten: false, variant: None, file: Some(file) }
    };
    let mut issues = Vec::new();
    let scratch = std::env::temp_dir().join(format!("mrs-raster-{}-{:p}.tif", std::process::id(), bytes.as_ptr()));
    if let Err(e) = std::fs::write(&scratch, bytes) {
        issues.push(Issue::new("read.io", Severity::Blocker, format!("The file could not be read: {e}.")));
        return done(report, issues, None);
    }
    let read = read_on_table(site, &scratch);
    let _ = std::fs::remove_file(&scratch);
    let raster = match read {
        Ok((raster, guessed)) => {
            if let Some(code) = guessed {
                let message =
                    format!("The GeoTIFF does not name its coordinate system; EPSG:{code} puts it on your table, so it is read in that.");
                issues.push(Issue::new("coords.guessed", Severity::Note, message));
            }
            raster
        }
        Err(e) => {
            let message = if e.contains("coordinate system") {
                "The GeoTIFF does not say which coordinate system it is in, and none that MR Studio knows puts it on your table. Save it again with its coordinate system (in QGIS: Export, Save as GeoTIFF).".to_string()
            } else {
                format!("The GeoTIFF can't be read: {e}.")
            };
            issues.push(Issue::new("coords.unknown", Severity::Blocker, message));
            report.summary = "A GeoTIFF that can't be placed.".into();
            return done(report, issues, None);
        }
    };
    let (covered, total, low, high) = coverage(site, &raster);
    report.count = 1;
    if covered == 0 {
        issues.push(Issue::new(
            "extent.outside_all",
            Severity::Blocker,
            "The GeoTIFF does not cover any of your table. Check that it is the right area.",
        ));
        report.outside = 1;
        report.summary = format!("A {} x {} raster that misses the table.", raster.width, raster.height);
        return done(report, issues, None);
    }
    report.inside = 1;
    let share = covered as f64 / total as f64;
    if share < 0.99 {
        let message = format!("It covers about {:.0}% of the table; the rest shows nothing.", share * 100.0);
        issues.push(Issue::new("extent.partial", Severity::Warning, message));
    }
    let number = |v: f32| if (high - low).abs() < 10.0 { format!("{v:.1}") } else { format!("{v:.0}") };
    issues.push(Issue::new(
        "raster.values",
        Severity::Note,
        "A layer drawn by blocks can colour it by value, and a slider can cut it away (Dig).",
    ));
    report.summary = format!(
        "A raster of values from {} to {} on the table, covering {:.0}% of it",
        number(low),
        number(high),
        (share * 100.0).min(100.0)
    );
    done(report, issues, Some(bytes.to_vec()))
}

/// How many of the table's footprints (up to 400) stand at least 3 m above the ground around
/// them in `raster`, of how many could be checked, and the median rise among those raised.
pub(super) fn raised_footprints(site: &Site, raster: &GeoRaster) -> Option<(usize, usize, f32)> {
    let buildings = site.known_path(KnownKind::Buildings)?;
    let features = crate::bake::features(&site.resolve(buildings)?).ok()?;
    let (mut raised, mut checked, mut rises) = (0, 0, Vec::new());
    for feature in features.iter().take(400) {
        for polygon in crate::bake::polygons(&feature["geometry"]) {
            let outer: Vec<(f64, f64)> = polygon
                .first()
                .and_then(Value::as_array)
                .map(|ring| ring.iter().filter_map(|p| Some((p.get(0)?.as_f64()?, p.get(1)?.as_f64()?))).collect())
                .unwrap_or_default();
            if outer.len() < 4 {
                continue;
            }
            let n = outer.len() as f64;
            let (lon, lat) = (outer.iter().map(|p| p.0).sum::<f64>() / n, outer.iter().map(|p| p.1).sum::<f64>() / n);
            let (w, s, e, north) = outer
                .iter()
                .fold((f64::MAX, f64::MAX, f64::MIN, f64::MIN), |(w, s, e, n), p| (w.min(p.0), s.min(p.1), e.max(p.0), n.max(p.1)));
            // 6 m beyond each side of the footprint's box.
            let (dx, dy) = (6.0 / (111_320.0 * lat.to_radians().cos()), 6.0 / 110_540.0);
            let around = [(w - dx, lat), (e + dx, lat), (lon, s - dy), (lon, north + dy)];
            let Some(inside) = raster.sample(lon, lat) else { continue };
            let Some(ground) = around.iter().filter_map(|(x, y)| raster.sample(*x, *y)).reduce(f32::min) else { continue };
            checked += 1;
            if inside - ground > 3.0 {
                raised += 1;
                rises.push(inside - ground);
            }
        }
    }
    if checked == 0 {
        return None;
    }
    rises.sort_by(f32::total_cmp);
    Some((raised, checked, rises.get(rises.len() / 2).copied().unwrap_or(0.0)))
}

/// Samples the table on a coarse grid, as the bake will at full resolution: how many
/// samples the raster covers, of how many, and the lowest and highest ground among them.
pub(super) fn coverage(site: &Site, raster: &GeoRaster) -> (usize, usize, f32, f32) {
    let (projection, grid) = (site.projection(), site.grid());
    let (columns, rows) = (48, 30);
    let (mut low, mut high, mut covered) = (f32::INFINITY, f32::NEG_INFINITY, 0);
    for r in 0..rows {
        for c in 0..columns {
            let col = (c as f64 + 0.5) / columns as f64 * grid.width as f64;
            let row = (r as f64 + 0.5) / rows as f64 * grid.height as f64;
            let (east, north) = grid.cell_to_local(col, row);
            let p = projection.to_lonlat(east, north);
            if let Some(z) = raster.sample(p.lon, p.lat) {
                covered += 1;
                low = low.min(z);
                high = high.max(z);
            }
        }
    }
    (covered, columns * rows, low, high)
}
