//! Site rasters laid on the table's grid (#196): a dataset that is a GeoTIFF, or a folder of
//! one GeoTIFF per hour, read in any supported coordinate system and sampled at every cell centre.
//!
//! The Chalmers demo's CoolPaths study writes its thermal comfort as `pet_08.tif` .. `pet_20.tif`
//! (EPSG:3006, 2 m). A site lists that folder as a dataset (`"pet": "data/pet"`) and a layer asks
//! for one hour of it: `GET /api/data/field?name=pet&hour=14`.
//!
//! Any other folder of GeoTIFFs is a stack of frames (#979): times, scenarios or heights, in
//! the order of their names (`coverage_01`, `coverage_02`, … or `a_today`, `b_upgrade`). A
//! custom layer's raster look plays through them: `GET /api/data/frames?name=x` lists them and
//! `GET /api/data/field?name=x&frame=2` gives one.

use std::path::{Path, PathBuf};

use mrs_engine::Grid;

use crate::geotiff::GeoRaster;
use crate::{Projection, Site};

/// One raster on the site grid, row 0 at the top. NaN where the raster has no data.
#[derive(Debug)]
pub struct GridField {
    pub width: u32,
    pub height: u32,
    pub data: Vec<f32>,
}

impl GridField {
    /// The smallest and largest value, ignoring cells without data. `(0, 0)` when it is all empty.
    pub fn range(&self) -> (f32, f32) {
        let (lo, hi) =
            self.data.iter().filter(|v| v.is_finite()).fold((f32::INFINITY, f32::NEG_INFINITY), |(lo, hi), &v| (lo.min(v), hi.max(v)));
        if lo.is_finite() {
            (lo, hi)
        } else {
            (0.0, 0.0)
        }
    }

    /// The field as a version 1 binary field frame with exact (f32) values; layout in docs/contracts/engine.md.
    pub fn to_frame(&self) -> Vec<u8> {
        let (min, max) = self.range();
        let mut out = Vec::with_capacity(40 + self.data.len() * 4);
        out.extend_from_slice(b"MRSF");
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // f32 values
        out.extend_from_slice(&0u32.to_le_bytes()); // stream: none, it is a file
        out.extend_from_slice(&0u32.to_le_bytes()); // field
        out.extend_from_slice(&self.width.to_le_bytes());
        out.extend_from_slice(&self.height.to_le_bytes());
        out.extend_from_slice(&1u32.to_le_bytes()); // revision
        out.extend_from_slice(&min.to_le_bytes());
        out.extend_from_slice(&max.to_le_bytes());
        out.extend_from_slice(&1f32.to_le_bytes()); // progress: complete
        for v in &self.data {
            out.extend_from_slice(&v.to_le_bytes());
        }
        out
    }
}

/// The file of a dataset for `hour`: the dataset itself when it is a file, or in a folder
/// `pet_14.tif`, `14.tif` (any name ending in the two-digit hour). `Ok(None)` when the folder has no file for that hour.
pub fn dataset_file(site: &Site, name: &str, hour: Option<u32>) -> Result<Option<PathBuf>, String> {
    let relative = site.data().get(name).cloned().ok_or_else(|| format!("the site has no '{name}' dataset"))?;
    let path = site.resolve(&relative).ok_or_else(|| format!("'{relative}' is outside the site folder"))?;
    if path.is_file() {
        return Ok(Some(path));
    }
    if !path.is_dir() {
        return Err(format!("'{relative}' does not exist"));
    }
    let Some(hour) = hour else { return Err(format!("'{relative}' is a folder of hourly rasters; ask for an hour")) };
    Ok(hourly_file(&path, hour))
}

fn hourly_file(dir: &Path, hour: u32) -> Option<PathBuf> {
    let suffix = format!("{hour:02}");
    let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| {
            let tif = is_tif(p);
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or_default();
            // `pet_14`, `pet-14`, `14`: the hour is the last two digits, not part of a longer number.
            let before = stem.len().checked_sub(3).and_then(|i| stem.as_bytes().get(i).copied());
            tif && stem.ends_with(&suffix) && before.is_none_or(|b| !b.is_ascii_digit())
        })
        .collect();
    found.sort();
    found.into_iter().next()
}

/// Whether a path is a GeoTIFF, by its extension.
fn is_tif(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("tif") || e.eq_ignore_ascii_case("tiff"))
}

/// A file name split into runs of digits and the rest, so `f2` sorts before `f10`.
fn natural_key(name: &str) -> Vec<(u8, u64, String)> {
    let mut out = Vec::new();
    let mut chars = name.chars().peekable();
    while let Some(&c) = chars.peek() {
        let digits = c.is_ascii_digit();
        let mut run = String::new();
        while let Some(&c) = chars.peek() {
            if c.is_ascii_digit() != digits {
                break;
            }
            run.push(c);
            chars.next();
        }
        out.push(if digits { (0, run.parse().unwrap_or(u64::MAX), run) } else { (1, 0, run.to_lowercase()) });
    }
    out
}

/// The frames of a dataset (#979): the GeoTIFFs of its folder in the natural order of their
/// names, or the dataset itself when it is one file.
pub fn frame_files(site: &Site, name: &str) -> Result<Vec<PathBuf>, String> {
    let relative = site.data().get(name).cloned().ok_or_else(|| format!("the site has no '{name}' dataset"))?;
    let path = site.resolve(&relative).ok_or_else(|| format!("'{relative}' is outside the site folder"))?;
    if path.is_file() {
        return Ok(vec![path]);
    }
    if !path.is_dir() {
        return Err(format!("'{relative}' does not exist"));
    }
    let mut found: Vec<PathBuf> = std::fs::read_dir(&path)
        .map_err(|e| format!("'{relative}': {e}"))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.is_file() && is_tif(p))
        .collect();
    found.sort_by_cached_key(|p| natural_key(p.file_stem().and_then(|s| s.to_str()).unwrap_or_default()));
    Ok(found)
}

/// What a frame is called on the controller: its file name without the extension, with `_`
/// and `-` as spaces and a number in front (the sort order) left out: `02_upgrade` is "upgrade".
pub fn frame_label(path: &Path) -> String {
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or_default();
    let trimmed = stem.trim_start_matches(|c: char| c.is_ascii_digit()).trim_start_matches(['_', '-', ' ', '.']);
    let label = if trimmed.is_empty() { stem } else { trimmed };
    label.replace(['_', '-'], " ")
}

/// What looks wrong with the site's rasters of values (#985), one sentence each: a GeoTIFF or a
/// frame that misses the table or covers little of it, one that holds a single value, a nodata
/// value that was not declared (-9999 shown as data), and frames of one stack on far apart ranges
/// (mixed units). Datasets that are not GeoTIFFs, and the scene's own rasters, are left alone.
pub fn check_rasters(site: &Site) -> Vec<String> {
    let mut out = Vec::new();
    for name in site.data().keys() {
        let Ok(files) = frame_files(site, name) else { continue };
        let files: Vec<PathBuf> = files.into_iter().filter(|p| is_tif(p)).take(48).collect();
        let mut ranges: Vec<(String, f32, f32)> = Vec::new();
        for path in &files {
            let file = path.file_name().and_then(|s| s.to_str()).unwrap_or_default().to_string();
            let what = if files.len() > 1 { format!("{name}: {file}") } else { name.clone() };
            let field = match read_file(site, name, path) {
                Ok(field) => field,
                Err(e) => {
                    out.push(format!("{what} could not be read: {e}"));
                    continue;
                }
            };
            let total = field.data.len().max(1);
            let finite: Vec<f32> = field.data.iter().copied().filter(|v| v.is_finite()).collect();
            let share = finite.len() as f64 / total as f64;
            if finite.is_empty() {
                out.push(format!("{what} has no values on the table: it is somewhere else, or all nodata"));
                continue;
            }
            if share < 0.5 {
                out.push(format!("{what} covers only {:.0}% of the table", share * 100.0));
            }
            let suspicious = finite.iter().filter(|v| **v <= -9998.0 || v.abs() >= 1e30).count();
            if suspicious > 0 {
                out.push(format!(
                    "{what} has {suspicious} cells of -9999 or similar: a nodata value the file does not declare, drawn as data"
                ));
            }
            let (lo, hi) = field.range();
            if (hi - lo).abs() < f32::EPSILON {
                out.push(format!("{what} holds one value ({lo}) everywhere"));
            }
            ranges.push((file, lo, hi));
        }
        // Frames of one stack share a colour scale: ranges that hardly overlap suggest mixed units.
        if ranges.len() > 1 {
            let spans: Vec<f32> = ranges.iter().map(|(_, lo, hi)| (hi - lo).max(1e-6)).collect();
            let widest = spans.iter().copied().fold(0.0_f32, f32::max);
            let odd = ranges.iter().zip(&spans).any(|((file, lo, hi), span)| {
                widest / span > 1000.0 || ranges.iter().all(|(other, olo, ohi)| other == file || *hi < *olo || *lo > *ohi)
            });
            if odd {
                let list: Vec<String> = ranges.iter().map(|(file, lo, hi)| format!("{file} {lo:.4} to {hi:.4}")).collect();
                out.push(format!(
                    "{name}: its frames run on far apart ranges ({}); check that every frame is in the same unit",
                    list.join(", ")
                ));
            }
        }
    }
    out
}

/// Samples a raster at the centre of every cell of `grid`.
pub fn on_grid(raster: &GeoRaster, grid: Grid, projection: &Projection) -> GridField {
    let width = grid.width as usize;
    let data = (0..width * grid.height as usize)
        .map(|i| {
            let (east, north) = grid.cell_to_local((i % width) as f64 + 0.5, (i / width) as f64 + 0.5);
            let p = projection.to_lonlat(east, north);
            raster.sample(p.lon, p.lat).unwrap_or(f32::NAN)
        })
        .collect();
    GridField { width: grid.width, height: grid.height, data }
}

/// Reads a dataset (for `hour`, when it is a folder of hourly rasters) onto the site grid.
pub fn read(site: &Site, name: &str, hour: Option<u32>) -> Result<Option<GridField>, String> {
    let Some(path) = dataset_file(site, name, hour)? else { return Ok(None) };
    read_file(site, name, &path).map(Some)
}

/// Reads frame `frame` of a dataset (#979) onto the site grid. `Ok(None)` past its last frame.
pub fn read_frame(site: &Site, name: &str, frame: u32) -> Result<Option<GridField>, String> {
    let Some(path) = frame_files(site, name)?.into_iter().nth(frame as usize) else { return Ok(None) };
    read_file(site, name, &path).map(Some)
}

/// Reads one GeoTIFF of a dataset onto the site grid.
pub fn read_file(site: &Site, name: &str, path: &Path) -> Result<GridField, String> {
    // The scene's rasters may name their coordinate system in site.json, for files that do not.
    let scene = &site.manifest.scene;
    let crs = match name {
        "water" => scene.water.as_ref().and_then(|w| w.crs.as_deref()),
        "terrain" => scene.terrain.as_ref().and_then(|t| t.crs.as_deref()),
        _ => None,
    }
    .and_then(crate::Crs::parse);
    // A dataset raster that only cites its grid is placed as it was when it was added (#601).
    let raster = match crs {
        Some(crs) => GeoRaster::read(path, Some(crs)),
        None => crate::import::read_on_table(site, path).map(|(raster, _)| raster),
    }
    .map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(on_grid(&raster, site.grid(), &site.projection()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Crs;
    use tiff::encoder::{colortype::Gray32Float, TiffEncoder};
    use tiff::tags::Tag;

    /// A 2 m SWEREF99 TM raster around (lon 12, lat 57) whose value is its column number, with
    /// one hole of no data (-9999), as the demo's `pet_HH.tif` files are written.
    fn sweref_tif(path: &Path) {
        tif_with(path, 0.0, 1.0, true);
    }

    /// A 400 m square GeoTIFF around the site, `shift_m` east of it, values times `scale`.
    fn tif_with(path: &Path, shift_m: f64, scale: f32, declared: bool) {
        let (x, y) = Crs::parse("EPSG:3006").unwrap().forward(12.0, 57.0);
        let (width, height) = (200u32, 200u32);
        let (left, top) = (x - 200.0 + shift_m, y + 200.0);
        let mut data: Vec<f32> = (0..width * height).map(|i| (i % width) as f32 * scale + 1.0).collect();
        data[(100 * width + 100) as usize] = -9999.0;
        let file = std::fs::File::create(path).unwrap();
        let mut encoder = TiffEncoder::new(file).unwrap();
        let mut image = encoder.new_image::<Gray32Float>(width, height).unwrap();
        image.encoder().write_tag(Tag::ModelPixelScaleTag, &[2.0, 2.0, 0.0][..]).unwrap();
        image.encoder().write_tag(Tag::ModelTiepointTag, &[0.0, 0.0, 0.0, left, top, 0.0][..]).unwrap();
        let keys: [u16; 16] = [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 3006];
        image.encoder().write_tag(Tag::GeoKeyDirectoryTag, &keys[..]).unwrap();
        if declared {
            image.encoder().write_tag(Tag::GdalNodata, "-9999").unwrap();
        } else {
            // A patch of nodata the file does not declare.
            for row in 80..120 {
                for col in 80..120 {
                    data[(row * width + col) as usize] = -9999.0;
                }
            }
        }
        image.write_data(&data).unwrap();
    }

    fn site(dir: &Path, data: &str) -> Site {
        // Each name names a file of the library.
        let files: std::collections::BTreeMap<String, String> = serde_json::from_str(data).unwrap();
        let data = serde_json::to_string(
            &files.iter().map(|(k, v)| (k.clone(), crate::model::Data::file(v.clone()))).collect::<std::collections::BTreeMap<_, _>>(),
        )
        .unwrap();
        let text = format!(
            r#"{{ "format": 4, "id": "t", "name": "T", "origin": {{ "lon": 12, "lat": 57 }},
                 "extent": {{ "width_m": 100, "height_m": 60 }}, "scene": {{ "cell_m": 2 }}, "data": {data} }}"#
        );
        Site { dir: dir.to_path_buf(), manifest: serde_json::from_str(&text).unwrap(), calibration: None }
    }

    #[test]
    fn an_hourly_folder_is_read_onto_the_grid() {
        let dir = std::env::temp_dir().join(format!("mrs-field-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("data/pet")).unwrap();
        sweref_tif(&dir.join("data/pet/pet_14.tif"));
        std::fs::write(dir.join("data/pet/pet_114.tif"), b"not this one").unwrap();
        let site = site(&dir, r#"{ "pet": "data/pet" }"#);

        let field = read(&site, "pet", Some(14)).unwrap().expect("14:00 is there");
        assert_eq!((field.width, field.height), (50, 30));
        // East is +column in the raster, so the values rise to the right across the table.
        let row = 15 * 50;
        assert!(field.data[row + 49] > field.data[row], "{} then {}", field.data[row], field.data[row + 49]);
        // 100 m wide at 2 m a pixel is about 50 columns of the source.
        let rise = field.data[row + 49] - field.data[row];
        assert!((rise - 49.0).abs() < 2.0, "rise {rise}");
        let (lo, hi) = field.range();
        assert!(lo > 50.0 && hi < 150.0);

        assert!(read(&site, "pet", Some(3)).unwrap().is_none(), "no file for 03:00");
        assert!(read(&site, "pet", None).is_err(), "a folder needs an hour");
        assert!(read(&site, "roads", Some(14)).is_err());

        let frame = field.to_frame();
        assert_eq!(&frame[0..4], b"MRSF");
        assert_eq!(frame.len(), 40 + 50 * 30 * 4);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_single_file_serves_every_hour() {
        let dir = std::env::temp_dir().join(format!("mrs-field-one-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("data")).unwrap();
        sweref_tif(&dir.join("data/utci.tif"));
        let site = site(&dir, r#"{ "comfort": "data/utci.tif" }"#);
        assert!(read(&site, "comfort", Some(3)).unwrap().is_some());
        assert!(read(&site, "comfort", None).unwrap().is_some());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_folder_of_rasters_is_a_stack_of_frames_in_name_order() {
        let dir = std::env::temp_dir().join(format!("mrs-field-frames-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("data/cov")).unwrap();
        for name in ["f10_late", "f2_mid", "f1_early"] {
            sweref_tif(&dir.join(format!("data/cov/{name}.tif")));
        }
        std::fs::write(dir.join("data/cov/notes.txt"), "not a frame").unwrap();
        let site = site(&dir, r#"{ "cov": "data/cov", "one": "data/cov/f1_early.tif" }"#);
        let frames = frame_files(&site, "cov").unwrap();
        let labels: Vec<String> = frames.iter().map(|p| frame_label(p)).collect();
        assert_eq!(labels, ["f1 early", "f2 mid", "f10 late"]);
        assert!(read_frame(&site, "cov", 2).unwrap().is_some());
        assert!(read_frame(&site, "cov", 3).unwrap().is_none(), "past the last frame");
        assert_eq!(frame_files(&site, "one").unwrap().len(), 1, "one file is one frame");
        assert_eq!(frame_label(Path::new("02_upgrade.tif")), "upgrade");
        assert_eq!(frame_label(Path::new("2026.tif")), "2026");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rasters_that_look_wrong_are_warned_about() {
        let dir = std::env::temp_dir().join(format!("mrs-field-check-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("data/cov")).unwrap();
        tif_with(&dir.join("data/cov/1_today.tif"), 0.0, 1.0, true);
        tif_with(&dir.join("data/cov/2_mm.tif"), 0.0, 10_000.0, true);
        tif_with(&dir.join("data/away.tif"), 5000.0, 1.0, true);
        tif_with(&dir.join("data/raw.tif"), 0.0, 1.0, false);
        tif_with(&dir.join("data/good.tif"), 0.0, 1.0, true);
        let site = site(
            &dir,
            r#"{ "cov": "data/cov", "away": "data/away.tif", "raw": "data/raw.tif", "good": "data/good.tif", "roads": "data/roads.geojson" }"#,
        );
        let warnings = check_rasters(&site);
        let about = |name: &str| warnings.iter().filter(|w| w.starts_with(name)).count();
        assert!(warnings.iter().any(|w| w.starts_with("away has no values")), "{warnings:?}");
        assert!(warnings.iter().any(|w| w.starts_with("raw has") && w.contains("-9999")), "{warnings:?}");
        assert!(warnings.iter().any(|w| w.starts_with("cov: its frames run on far apart ranges")), "{warnings:?}");
        assert_eq!(about("cov"), 1, "{warnings:?}");
        assert_eq!(about("good"), 0, "{warnings:?}");
        assert_eq!(about("roads"), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
