//! Finding site packages for the site picker.

use std::path::{Path, PathBuf};

use mrs_site::Site;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct SiteEntry {
    pub path: PathBuf,
    pub id: String,
    pub name: String,
    /// Where it was found: "built in", "sites folder" or "added".
    pub source: &'static str,
    /// Why it cannot run, if it cannot.
    pub problem: Option<String>,
    /// When its site.json last changed, in milliseconds since 1970: "Edited 10 minutes ago".
    pub edited: Option<u64>,
}

/// What Home shows on a table's card besides its name, found in the background (#131).
#[derive(Debug, Clone, Serialize)]
pub struct Details {
    /// The space the folder takes on disk, everything in it included.
    pub bytes: u64,
    /// The picture of the map from when the table was last left, as a `data:` URL.
    pub thumbnail: Option<String>,
    /// Until there is a picture, a drawing of its own streets and buildings (#709).
    pub sketch: Option<String>,
}

/// Where the editor keeps the picture of the map; the host writes it (`mrs_host::THUMBNAIL`).
pub const THUMBNAIL: &str = ".mrstudio/thumbnail.jpg";

pub fn details(path: &Path) -> Details {
    use base64::Engine as _;
    let thumbnail = std::fs::read(path.join(THUMBNAIL))
        .ok()
        .filter(|b| b.starts_with(&[0xFF, 0xD8]))
        .map(|bytes| format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)));
    let sketch = if thumbnail.is_none() { crate::sketch::sketch(path) } else { None };
    Details { bytes: folder_size(path), thumbnail, sketch }
}

/// A physical table's size, as a table's site.json gives it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct TableSize {
    pub width_cm: f64,
    pub height_cm: f64,
}

/// The sizes of these tables, in their order, each once (within half a centimetre), at most five.
pub fn table_sizes<'a>(tables: impl Iterator<Item = &'a Path>) -> Vec<TableSize> {
    let mut sizes: Vec<TableSize> = Vec::new();
    for path in tables {
        let Some(site) =
            std::fs::read_to_string(path.join("site.json")).ok().and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        else {
            continue;
        };
        let (Some(width_cm), Some(height_cm)) = (site["table"]["width_cm"].as_f64(), site["table"]["height_cm"].as_f64()) else { continue };
        if !(width_cm >= 10.0 && height_cm >= 10.0) {
            continue;
        }
        let size = TableSize { width_cm: (width_cm * 10.0).round() / 10.0, height_cm: (height_cm * 10.0).round() / 10.0 };
        if !sizes.iter().any(|s| (s.width_cm - size.width_cm).abs() < 0.6 && (s.height_cm - size.height_cm).abs() < 0.6) {
            sizes.push(size);
        }
        if sizes.len() == 5 {
            break;
        }
    }
    sizes
}

/// The bytes of every file under `path`. Links are not followed, so a link to a large
/// folder elsewhere is not counted, and cannot loop.
pub fn folder_size(path: &Path) -> u64 {
    let Ok(read) = std::fs::read_dir(path) else { return 0 };
    read.flatten()
        .map(|entry| match entry.file_type() {
            Ok(t) if t.is_dir() => folder_size(&entry.path()),
            Ok(t) if t.is_file() => entry.metadata().map(|m| m.len()).unwrap_or(0),
            _ => 0,
        })
        .sum()
}

fn edited(path: &Path) -> Option<u64> {
    let modified = std::fs::metadata(path.join("site.json")).ok()?.modified().ok()?;
    Some(modified.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64)
}

/// Moves a folder to the Trash or Recycle Bin. On macOS through the file manager API, which
/// asks for no permission (the default goes through Finder and would ask to control it).
pub fn move_to_trash(path: &Path) -> anyhow::Result<()> {
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        let mut context = trash::TrashContext::new();
        context.set_delete_method(DeleteMethod::NsFileManager);
        context.delete(path)?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        // Windows refuses while any file in the folder is open (0x80270021, a sharing
        // violation): often for a moment while the host lets go, or the virus scanner reads a
        // big file, so it is tried again before giving up (#814).
        let mut tries = 0;
        loop {
            match trash::delete(path) {
                Ok(()) => break,
                Err(e) if tries < 4 && in_use(&e) => {
                    tries += 1;
                    std::thread::sleep(std::time::Duration::from_millis(750));
                }
                Err(e) if in_use(&e) => anyhow::bail!(
                    "A file in this table is still open in another program, so Windows will not move it. Close any File Explorer window showing its folder and any program using one of its files, then delete it again."
                ),
                Err(e) => return Err(e.into()),
            }
        }
    }
    Ok(())
}

/// Whether the trash was refused because a file is in use: Windows' copy engine says
/// "access denied to the source" (0x80270021) or a sharing violation.
#[cfg(not(target_os = "macos"))]
fn in_use(e: &trash::Error) -> bool {
    let said = format!("{e:?}");
    said.contains("0x80270021") || said.contains("-2144927711") || said.to_ascii_lowercase().contains("sharing violation")
}

/// Every site the picker offers: the ones added by hand, the ones in each sites folder
/// (a folder of site packages), then the ones shipped inside the app. A folder is listed once.
pub fn discover(added: &[PathBuf], folders: &[PathBuf], built_in: &Path) -> Vec<SiteEntry> {
    let mut entries: Vec<SiteEntry> = Vec::new();
    let mut push = |path: PathBuf, source: &'static str| {
        let path = canonical(path);
        if !entries.iter().any(|e| e.path == path) {
            entries.push(describe(path, source));
        }
    };
    for path in added {
        push(path.clone(), "added");
    }
    for folder in folders {
        for path in packages_in(folder) {
            push(path, "sites folder");
        }
    }
    for path in packages_in(built_in) {
        push(path, "built in");
    }
    entries
}

fn packages_in(folder: &Path) -> Vec<PathBuf> {
    let Ok(read) = std::fs::read_dir(folder) else { return Vec::new() };
    let mut found: Vec<PathBuf> = read.flatten().map(|e| e.path()).filter(|p| p.join("site.json").is_file()).collect();
    found.sort();
    found
}

pub fn describe(path: PathBuf, source: &'static str) -> SiteEntry {
    let fallback = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let edited = edited(&path);
    match Site::load(&path) {
        Ok(site) => SiteEntry { id: site.manifest.id.clone(), name: site.manifest.name.clone(), path, source, problem: None, edited },
        Err(e) => SiteEntry { id: fallback.clone(), name: fallback, path, source, problem: Some(e.to_string()), edited },
    }
}

/// The one spelling of a folder's path that is stored and compared, so a folder reached
/// through a link (Documents kept in a cloud folder) is still the same site.
pub fn canonical(path: PathBuf) -> PathBuf {
    path.canonicalize().map(strip_verbatim).unwrap_or(path)
}

/// Windows canonical paths start with `\\?\`, which is noise in a picker and in a config file.
fn strip_verbatim(path: PathBuf) -> PathBuf {
    match path.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
        Some(plain) if !plain.starts_with("UNC") => PathBuf::from(plain),
        _ => path,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_sample_site_once_and_reports_a_broken_one() {
        let sites = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../sites");
        let broken = std::env::temp_dir().join(format!("mrs-broken-site-{}", std::process::id()));
        std::fs::create_dir_all(&broken).unwrap();
        std::fs::write(broken.join("site.json"), "{").unwrap();

        let found = discover(&[sites.join("sample"), broken.clone()], std::slice::from_ref(&sites), &sites);
        assert_eq!(found.iter().filter(|s| s.id == "sample").count(), 1);
        let sample = found.iter().find(|s| s.id == "sample").unwrap();
        assert_eq!((sample.name.as_str(), sample.source, &sample.problem), ("Sample district", "added", &None));
        assert!(found.iter().any(|s| s.problem.is_some()), "the broken site is listed with its problem");
        std::fs::remove_dir_all(&broken).unwrap();
    }

    #[test]
    fn table_sizes_come_newest_first_once_each() {
        let root = std::env::temp_dir().join(format!("mrs-table-sizes-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let make = |name: &str, json: &str| {
            let dir = root.join(name);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("site.json"), json).unwrap();
            dir
        };
        let a = make("a", r#"{"table":{"width_cm":100,"height_cm":60}}"#);
        let b = make("b", r#"{"table":{"width_cm":80,"height_cm":80.04}}"#);
        let c = make("c", r#"{"table":{"width_cm":100.2,"height_cm":59.9}}"#);
        let d = make("d", r#"{"name":"no table"}"#);
        let sizes = table_sizes([b.as_path(), a.as_path(), c.as_path(), d.as_path()].into_iter());
        assert_eq!(sizes, vec![TableSize { width_cm: 80.0, height_cm: 80.0 }, TableSize { width_cm: 100.0, height_cm: 60.0 }]);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_card_shows_the_folder_size_and_the_picture_from_the_last_visit() {
        let dir = std::env::temp_dir().join(format!("mrs-details-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("data")).unwrap();
        std::fs::write(dir.join("site.json"), "{}").unwrap();
        std::fs::write(dir.join("data/a.geojson"), vec![b' '; 1000]).unwrap();
        let before = details(&dir);
        assert_eq!((before.bytes, before.thumbnail), (1002, None));
        std::fs::create_dir_all(dir.join(".mrstudio")).unwrap();
        std::fs::write(dir.join(THUMBNAIL), [0xFF, 0xD8, 0xFF, 0xE0]).unwrap();
        let after = details(&dir);
        assert_eq!(after.bytes, 1006);
        assert_eq!(after.thumbnail.as_deref(), Some("data:image/jpeg;base64,/9j/4A=="));
        assert!(edited(&dir).is_some());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
