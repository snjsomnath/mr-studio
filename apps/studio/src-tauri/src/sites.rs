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
    /// The name in its site.json when this computer shows another (#1048): a table that follows
    /// a git repository, renamed on Home. `name` is then the one this computer shows.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub published_name: Option<String>,
    /// It follows a git repository (#570): Rename on Home names it on this computer only.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub repository: bool,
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
    let repository = path.join(".git").exists();
    match Site::load(&path) {
        Ok(site) => SiteEntry {
            id: site.manifest.id.clone(),
            name: site.manifest.name.clone(),
            path,
            source,
            problem: None,
            edited,
            published_name: None,
            repository,
        },
        Err(e) => SiteEntry {
            id: fallback.clone(),
            name: fallback,
            path,
            source,
            problem: Some(e.to_string()),
            edited,
            published_name: None,
            repository,
        },
    }
}

/// The names this computer gives tables (#1048, `Settings::names`) in place of their own, which
/// stay as `published_name`. A name that is the same as the table's own is no rename.
pub fn local_names(entries: &mut [SiteEntry], names: &std::collections::BTreeMap<PathBuf, String>) {
    for entry in entries.iter_mut().filter(|e| e.problem.is_none()) {
        if let Some(name) = names.get(&entry.path).map(|n| n.trim()).filter(|n| !n.is_empty() && *n != entry.name) {
            entry.published_name = Some(std::mem::replace(&mut entry.name, name.to_string()));
        }
    }
}

/// Where a rename from Home goes (#1048).
#[derive(Debug, PartialEq)]
pub enum Renamed {
    /// Into the table's own site.json: a table of this computer's own.
    Own,
    /// Only into this computer's list of names: a table that follows a git repository, whose
    /// site.json belongs to everyone who gets it.
    HereOnly,
}

/// Renames a table: in its site.json, or, for a table that follows a repository, only in `names`.
/// Clearing the name, or giving its own back, takes a local name away again.
pub fn rename(
    path: &Path,
    name: &str,
    follows_repository: bool,
    names: &mut std::collections::BTreeMap<PathBuf, String>,
) -> anyhow::Result<Renamed> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    let file = path.join("site.json");
    let mut site: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(&file).map_err(|_| anyhow::anyhow!("{} is not a table folder (it has no site.json).", path.display()))?,
    )?;
    let own = site["name"].as_str().unwrap_or_default().trim().to_string();
    if follows_repository {
        if name.is_empty() || name == own {
            names.remove(path);
        } else {
            anyhow::ensure!(name.chars().count() <= 80, "Keep the name under 80 letters.");
            names.insert(path.to_path_buf(), name);
        }
        return Ok(Renamed::HereOnly);
    }
    anyhow::ensure!(!name.is_empty(), "Give the table a name.");
    anyhow::ensure!(name.chars().count() <= 80, "Keep the name under 80 letters.");
    names.remove(path);
    if name != own {
        site["name"] = name.into();
        std::fs::write(&file, serde_json::to_string_pretty(&site)? + "\n")?;
    }
    Ok(Renamed::Own)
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
    fn a_repository_table_is_renamed_here_only_and_its_own_table_in_site_json() {
        let root = std::env::temp_dir().join(format!("mrs-rename-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let json = "{\n  \"format\": 4,\n  \"id\": \"chalmers\",\n  \"name\": \"Chalmers\"\n}\n";
        std::fs::write(root.join("site.json"), json).unwrap();
        let mut names = std::collections::BTreeMap::new();

        // Following a repository: site.json is left as it is, the name is kept here.
        assert_eq!(rename(&root, "  Chalmers   (ECOM) ", true, &mut names).unwrap(), Renamed::HereOnly);
        assert_eq!(std::fs::read_to_string(root.join("site.json")).unwrap(), json);
        assert_eq!(names.get(&root).map(String::as_str), Some("Chalmers (ECOM)"));
        let mut entries = vec![SiteEntry {
            path: root.clone(),
            id: "chalmers".into(),
            name: "Chalmers".into(),
            source: "sites folder",
            problem: None,
            edited: None,
            published_name: None,
            repository: true,
        }];
        local_names(&mut entries, &names);
        assert_eq!((entries[0].name.as_str(), entries[0].published_name.as_deref()), ("Chalmers (ECOM)", Some("Chalmers")));
        // Its own name again, or none, takes the local name away.
        rename(&root, "Chalmers", true, &mut names).unwrap();
        assert!(names.is_empty());
        rename(&root, "Other", true, &mut names).unwrap();
        rename(&root, "", true, &mut names).unwrap();
        assert!(names.is_empty());

        // A table of its own: the name goes into site.json, keys kept in their order.
        names.insert(root.clone(), "stale".into());
        assert_eq!(rename(&root, "Campus 2030", false, &mut names).unwrap(), Renamed::Own);
        assert!(names.is_empty());
        assert_eq!(std::fs::read_to_string(root.join("site.json")).unwrap(), json.replace("\"Chalmers\"", "\"Campus 2030\""));
        assert!(rename(&root, "  ", false, &mut names).is_err());
        assert!(rename(&root.join("missing"), "X", false, &mut names).is_err());
        std::fs::remove_dir_all(&root).unwrap();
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
