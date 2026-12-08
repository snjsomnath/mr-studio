//! Plugins (#946): a site layer package (#277, #680) packed as one file, `<id>.mrsplugin`, that a
//! table installs into its `layers/` folder. Nothing about the layer changes: a plugin is a way
//! to hand a layer package to a table without copying folders or using git.
//!
//! The file is a zip with `layer.json` at its root (or inside one top folder, as a zip of the
//! folder comes out) and the package's files beside it. Installing writes it to
//! `<table>/layers/<id>/`, through a hidden folder that is renamed into place, so a table never
//! sees half a plugin.

use std::fs::File;
use std::io::{self, Cursor, Read, Seek, Write};
use std::path::{Path, PathBuf};

use serde_json::Value;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::package::left_behind;

/// The file extension of a packed plugin.
pub const EXTENSION: &str = "mrsplugin";
/// The site folder plugins (and every site layer package) live in.
pub const FOLDER: &str = "layers";
/// What a plugin may unpack to: its code, words, pictures and a little data.
pub const MAX_BYTES: u64 = 50 * 1024 * 1024;
const MAX_FILES: usize = 2000;

#[derive(Debug, thiserror::Error)]
pub enum PluginError {
    #[error("{0}")]
    Refused(String),
    #[error(transparent)]
    Io(#[from] io::Error),
    #[error("it is not a plugin file ({0})")]
    Zip(#[from] zip::result::ZipError),
}

fn refused(why: impl Into<String>) -> PluginError {
    PluginError::Refused(why.into())
}

/// What a plugin says about itself, from its layer.json.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct About {
    pub id: String,
    pub name: String,
    pub version: Option<String>,
    pub description: Option<String>,
    /// Whether it carries code (a built `dist/index.js` or a plain `index.js`).
    pub code: bool,
}

impl About {
    fn read(layer_json: &[u8], code: bool) -> Result<Self, PluginError> {
        let manifest: Value = serde_json::from_slice(layer_json).map_err(|e| refused(format!("its layer.json is not valid JSON: {e}")))?;
        let id = manifest["id"].as_str().unwrap_or_default().to_string();
        if !crate::is_instance_id(&id) {
            return Err(refused("its layer.json has no valid id (lowercase letters, digits and dashes)"));
        }
        let text = |key: &str| manifest[key].as_str().map(str::to_string).filter(|s| !s.is_empty());
        Ok(Self { name: text("name").unwrap_or_else(|| id.clone()), id, version: text("version"), description: text("description"), code })
    }

    /// The installed package in `dir`, if it is one.
    pub fn of(dir: &Path) -> Option<Self> {
        let json = std::fs::read(dir.join("layer.json")).ok()?;
        let code = dir.join("dist/index.js").is_file() || dir.join("index.js").is_file();
        Self::read(&json, code).ok()
    }
}

/// Packs the layer package in `dir` into a plugin file's bytes: every file but build tools,
/// sources of a built package's bundle stay in (they are small and make it readable), hidden
/// files and secrets are left out as an export leaves them.
pub fn pack(dir: &Path) -> Result<(About, Vec<u8>), PluginError> {
    let about = About::of(dir).ok_or_else(|| refused(format!("{} has no valid layer.json", dir.display())))?;
    let mut files = Vec::new();
    collect(dir, Path::new(""), &mut files)?;
    let mut total = 0u64;
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for relative in &files {
        let bytes = std::fs::read(dir.join(relative))?;
        total += bytes.len() as u64;
        if total > MAX_BYTES {
            return Err(refused("the package is larger than 50 MB; keep big data in the table, not the plugin"));
        }
        let name = relative.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/");
        zip.start_file(name, options)?;
        zip.write_all(&bytes)?;
    }
    Ok((about, zip.finish()?.into_inner()))
}

fn collect(root: &Path, relative: &Path, out: &mut Vec<PathBuf>) -> io::Result<()> {
    let mut entries: Vec<_> = std::fs::read_dir(root.join(relative))?.filter_map(Result::ok).collect();
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let name = entry.file_name().to_string_lossy().to_string();
        if left_behind(&name) || name.ends_with(&format!(".{EXTENSION}")) {
            continue;
        }
        let kind = entry.file_type()?;
        let path = relative.join(&name);
        if kind.is_dir() {
            collect(root, &path, out)?;
        } else if kind.is_file() {
            out.push(path);
        }
    }
    Ok(())
}

/// Reads what a plugin file holds without installing it.
pub fn inspect(bytes: &[u8]) -> Result<About, PluginError> {
    let mut zip = ZipArchive::new(Cursor::new(bytes))?;
    let prefix = root_of(&mut zip)?;
    let json = read_entry(&mut zip, &format!("{prefix}layer.json"))?;
    let code = (0..zip.len()).any(|i| {
        zip.by_index(i)
            .ok()
            .and_then(|e| e.name().ok().map(|n| n.to_string()))
            .is_some_and(|n| n == format!("{prefix}dist/index.js") || n == format!("{prefix}index.js"))
    });
    About::read(&json, code)
}

/// Installs a plugin file into the table at `site_dir`. With `replace` an installed package of
/// the same id is swapped for it; without, installing over one is refused.
pub fn install(bytes: &[u8], site_dir: &Path, replace: bool) -> Result<About, PluginError> {
    let about = inspect(bytes)?;
    let layers = site_dir.join(FOLDER);
    std::fs::create_dir_all(&layers)?;
    let target = layers.join(&about.id);
    if target.exists() && !replace {
        return Err(refused(format!("this table already has '{}'; install it again to replace it", about.id)));
    }
    let staging = layers.join(format!(".{}.installing", about.id));
    let _ = std::fs::remove_dir_all(&staging);
    let unpacked = (|| {
        let mut zip = ZipArchive::new(Cursor::new(bytes))?;
        let prefix = root_of(&mut zip)?;
        unpack(&mut zip, &prefix, &staging)
    })();
    if let Err(e) = unpacked {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(e);
    }
    if target.exists() {
        let old = layers.join(format!(".{}.replaced", about.id));
        let _ = std::fs::remove_dir_all(&old);
        std::fs::rename(&target, &old)?;
        std::fs::rename(&staging, &target)?;
        let _ = std::fs::remove_dir_all(&old);
    } else {
        std::fs::rename(&staging, &target)?;
    }
    Ok(about)
}

/// Removes an installed package from the table.
pub fn remove(site_dir: &Path, id: &str) -> Result<(), PluginError> {
    if !crate::is_instance_id(id) {
        return Err(refused("not a plugin id"));
    }
    let dir = site_dir.join(FOLDER).join(id);
    if !dir.join("layer.json").is_file() {
        return Err(refused(format!("this table has no plugin '{id}'")));
    }
    std::fs::remove_dir_all(dir)?;
    Ok(())
}

/// The table's layer packages, plugins or written there by hand.
pub fn list(site_dir: &Path) -> Vec<About> {
    let Ok(entries) = std::fs::read_dir(site_dir.join(FOLDER)) else { return Vec::new() };
    let mut found: Vec<About> = entries
        .filter_map(Result::ok)
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .filter_map(|e| About::of(&e.path()))
        .collect();
    found.sort_by(|a, b| a.id.cmp(&b.id));
    found
}

/// Where layer.json sits: at the root, or in the one folder everything is in.
fn root_of<R: Read + Seek>(zip: &mut ZipArchive<R>) -> Result<String, PluginError> {
    let names: Vec<String> =
        (0..zip.len()).filter_map(|i| zip.by_index(i).ok().and_then(|e| e.name().ok().map(|n| n.to_string()))).collect();
    if names.iter().any(|n| n == "layer.json") {
        return Ok(String::new());
    }
    let top: Vec<&str> = names.iter().filter_map(|n| n.split_once('/').map(|(top, _)| top)).collect();
    if let Some(first) = top.first() {
        if top.iter().all(|t| t == first)
            && names.iter().all(|n| n.starts_with(&format!("{first}/")))
            && names.iter().any(|n| *n == format!("{first}/layer.json"))
        {
            return Ok(format!("{first}/"));
        }
    }
    Err(refused("it has no layer.json at its root"))
}

fn read_entry<R: Read + Seek>(zip: &mut ZipArchive<R>, name: &str) -> Result<Vec<u8>, PluginError> {
    let mut entry = zip.by_name(name)?;
    if entry.size() > 1024 * 1024 {
        return Err(refused("its layer.json is larger than 1 MB"));
    }
    let mut out = Vec::new();
    entry.read_to_end(&mut out)?;
    Ok(out)
}

fn unpack<R: Read + Seek>(zip: &mut ZipArchive<R>, prefix: &str, to: &Path) -> Result<(), PluginError> {
    std::fs::create_dir_all(to)?;
    let mut total = 0u64;
    let mut files = 0usize;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i)?;
        let Some(enclosed) = entry.enclosed_name() else {
            return Err(refused(format!("it names a file outside its folder ({})", entry.name().unwrap_or_default())));
        };
        let Ok(relative) = enclosed.strip_prefix(prefix.trim_end_matches('/')) else { continue };
        let relative = relative.to_path_buf();
        if relative.as_os_str().is_empty() || entry.is_symlink() {
            continue;
        }
        if relative.components().any(|c| left_behind(&c.as_os_str().to_string_lossy())) {
            continue;
        }
        let path = to.join(&relative);
        if entry.is_dir() {
            std::fs::create_dir_all(&path)?;
            continue;
        }
        files += 1;
        total += entry.size();
        if files > MAX_FILES {
            return Err(refused("it holds more than 2000 files"));
        }
        if total > MAX_BYTES {
            return Err(refused("it unpacks to more than 50 MB"));
        }
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let size = entry.size();
        let mut out = File::create(&path)?;
        let copied = io::copy(&mut (&mut entry).take(size), &mut out)?;
        if copied != size {
            return Err(refused(format!("{} is cut short", relative.display())));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mrs-plugin-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn package(dir: &Path, id: &str) {
        std::fs::create_dir_all(dir.join("locales")).unwrap();
        std::fs::write(dir.join("layer.json"), format!(r#"{{ "api": 1, "id": "{id}", "name": "Game", "version": "1.2.0" }}"#)).unwrap();
        std::fs::write(dir.join("index.js"), "export default {};").unwrap();
        std::fs::write(dir.join("locales/sv.json"), "{}").unwrap();
        std::fs::create_dir_all(dir.join("node_modules/x")).unwrap();
        std::fs::write(dir.join("node_modules/x/a.js"), "x").unwrap();
        std::fs::write(dir.join(".env"), "SECRET=1").unwrap();
    }

    #[test]
    fn a_packed_plugin_installs_into_the_tables_layers_folder() {
        let tmp = scratch("round");
        let src = tmp.join("src");
        package(&src, "weather");
        let (about, bytes) = pack(&src).unwrap();
        assert_eq!(about.id, "weather");
        assert_eq!(about.version.as_deref(), Some("1.2.0"));
        assert_eq!(inspect(&bytes).unwrap(), about);

        let site = tmp.join("site");
        let installed = install(&bytes, &site, false).unwrap();
        assert!(installed.code);
        let dir = site.join("layers/weather");
        assert!(dir.join("index.js").is_file() && dir.join("locales/sv.json").is_file());
        assert!(!dir.join("node_modules").exists() && !dir.join(".env").exists(), "build tools and secrets stay behind");
        assert_eq!(list(&site), vec![installed]);

        // Installing again is refused unless it replaces.
        assert!(matches!(install(&bytes, &site, false), Err(PluginError::Refused(_))));
        std::fs::write(dir.join("stale.js"), "old").unwrap();
        install(&bytes, &site, true).unwrap();
        assert!(!dir.join("stale.js").exists(), "a replaced plugin leaves nothing of the old one");
        assert!(std::fs::read_dir(site.join("layers")).unwrap().count() == 1, "no staging folders are left");

        remove(&site, "weather").unwrap();
        assert!(list(&site).is_empty());
    }

    #[test]
    fn a_zip_of_the_folder_itself_installs_too() {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("weather/layer.json", SimpleFileOptions::default()).unwrap();
        zip.write_all(br#"{ "api": 1, "id": "weather" }"#).unwrap();
        zip.start_file("weather/index.js", SimpleFileOptions::default()).unwrap();
        zip.write_all(b"export default {};").unwrap();
        let bytes = zip.finish().unwrap().into_inner();
        let tmp = scratch("folder");
        let about = install(&bytes, &tmp, false).unwrap();
        assert_eq!(about.name, "weather");
        assert!(tmp.join("layers/weather/index.js").is_file());
    }

    #[test]
    fn files_outside_the_folder_and_bad_ids_are_refused() {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("layer.json", SimpleFileOptions::default()).unwrap();
        zip.write_all(br#"{ "api": 1, "id": "ok" }"#).unwrap();
        zip.start_file("../escape.js", SimpleFileOptions::default()).unwrap();
        zip.write_all(b"x").unwrap();
        let bytes = zip.finish().unwrap().into_inner();
        let tmp = scratch("escape");
        assert!(matches!(install(&bytes, &tmp, false), Err(PluginError::Refused(_))));
        assert!(!tmp.join("layers/ok").exists());

        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("layer.json", SimpleFileOptions::default()).unwrap();
        zip.write_all(br#"{ "api": 1, "id": "../Bad" }"#).unwrap();
        assert!(inspect(&zip.finish().unwrap().into_inner()).is_err());
        assert!(inspect(b"not a zip").is_err());
    }
}
