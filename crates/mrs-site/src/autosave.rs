//! AutoSave on or off (#931), as in Word.
//!
//! With AutoSave on (the default) every change is saved as it is made, and there is nothing
//! to keep here. With it off the table still changes live, so the projector and the
//! controller follow the editor, and its files are still written as now: nothing is held
//! only in memory, so a crash loses nothing. What AutoSave off adds is a *save point*: the
//! table's own files as they were last saved, kept in `.mrstudio/autosave.json` on this
//! computer (never published or exported). Save moves the save point to now; Discard puts
//! the files back to it. Data files added since the save point are moved to
//! `.mrstudio/discarded/<time>/`, not deleted, and an undo of the discard puts back
//! the ones the version it brings back names.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::history::same;

/// Where the save point is kept. No file means AutoSave is on.
pub const FILE: &str = ".mrstudio/autosave.json";
/// Where Discard moves data files added since the save point.
pub const DISCARDED: &str = ".mrstudio/discarded";
/// The table's own files the save point keeps whole: what the editor changes.
const KEPT: [&str; 2] = ["site.json", crate::version::FILE];
/// The folder whose new files Discard moves aside: everything an import, a picture or a sound adds.
const DATA: &str = "data";

/// The save point.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Point {
    /// When it was made, in seconds since 1970, UTC.
    at: u64,
    /// The text of each kept file then; a file that was not there is left out.
    texts: BTreeMap<String, String>,
    /// The files under `data/` then, relative to the table, with `/`.
    data: BTreeSet<String>,
}

/// Where the table stands, as the editor and Home show it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct State {
    /// Every change is saved as it is made.
    pub autosave: bool,
    /// AutoSave is off and the table differs from its save point.
    pub unsaved: bool,
    /// When the save point was made (seconds since 1970, UTC), while AutoSave is off.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub saved_at: Option<u64>,
}

/// What Discard did.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Discarded {
    /// Data files added since the save point, now in `.mrstudio/discarded/<time>/`.
    pub moved: Vec<String>,
    /// Where they went, relative to the table, when any did.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
}

/// Seconds since 1970, UTC.
pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn read(dir: &Path) -> Option<Point> {
    serde_json::from_str(&std::fs::read_to_string(dir.join(FILE)).ok()?).ok()
}

/// The files under `data/`, relative to the table.
fn data_files(dir: &Path) -> BTreeSet<String> {
    fn walk(root: &Path, at: &Path, into: &mut BTreeSet<String>) {
        let Ok(entries) = std::fs::read_dir(at) else { return };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                walk(root, &path, into);
            } else if let Ok(relative) = path.strip_prefix(root) {
                into.insert(relative.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/"));
            }
        }
    }
    let mut files = BTreeSet::new();
    walk(dir, &dir.join(DATA), &mut files);
    files
}

/// The table's files as they are now.
fn point_now(dir: &Path) -> Point {
    let texts = KEPT.iter().filter_map(|name| Some((name.to_string(), std::fs::read_to_string(dir.join(name)).ok()?))).collect();
    Point { at: now(), texts, data: data_files(dir) }
}

fn write(dir: &Path, point: &Point) -> Result<(), String> {
    let path = dir.join(FILE);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("could not keep the save point: {e}"))?;
    }
    let text = serde_json::to_string(point).map_err(|e| e.to_string())?;
    crate::files::replace(&path, text).map_err(|e| format!("could not keep the save point: {e}"))
}

/// Whether the table's kept files differ from the save point. The spacing of site.json does not count.
fn differs(dir: &Path, point: &Point) -> bool {
    KEPT.iter().any(|name| {
        let now = std::fs::read_to_string(dir.join(name)).ok();
        match (point.texts.get(*name), now) {
            (Some(saved), Some(now)) => !same(saved, &now),
            (None, None) => false,
            // mrstudio.version appearing on the first change is not a change of its own.
            (None, Some(_)) => *name == "site.json",
            (Some(_), None) => true,
        }
    })
}

/// Where the table stands.
pub fn state(dir: &Path) -> State {
    match read(dir) {
        None => State { autosave: true, unsaved: false, saved_at: None },
        Some(point) => State { autosave: false, unsaved: differs(dir, &point), saved_at: Some(point.at) },
    }
}

/// Whether AutoSave is off and the table has changes that are not saved.
pub fn unsaved(dir: &Path) -> bool {
    read(dir).is_some_and(|point| differs(dir, &point))
}

/// Turns AutoSave on or off. Turning it off keeps the table as it is now as the save point;
/// turning it on saves, as Word does: the changes made since stay and the save point goes.
pub fn set(dir: &Path, on: bool) -> Result<State, String> {
    if on {
        match std::fs::remove_file(dir.join(FILE)) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("could not turn AutoSave on: {e}")),
        }
    } else if read(dir).is_none() {
        write(dir, &point_now(dir))?;
    }
    Ok(state(dir))
}

/// Save: the table as it is now becomes the save point. Nothing to do while AutoSave is on.
pub fn save(dir: &Path) -> Result<State, String> {
    if read(dir).is_some() {
        write(dir, &point_now(dir))?;
    }
    Ok(state(dir))
}

/// After something outside the editor made the table's files what they should be saved as
/// (an Update from the repository, taking the repository's version, a publish): the save
/// point follows, if AutoSave is off.
pub fn follow(dir: &Path) {
    if read(dir).is_some() {
        let _ = write(dir, &point_now(dir));
    }
}

/// The text site.json had at the save point, while AutoSave is off.
pub fn saved_site_json(dir: &Path) -> Option<String> {
    read(dir)?.texts.get("site.json").cloned()
}

/// Discard: puts the table's files back to the save point, and moves data files added since
/// to `.mrstudio/discarded/<time>/`. The caller records site.json's change in the history,
/// so Discard is one step that Undo can take back.
pub fn discard(dir: &Path) -> Result<Discarded, String> {
    let point = read(dir).ok_or("AutoSave is on, so there is no saved version to go back to")?;
    // A kept file that was not there at the save point (mrstudio.version, only a note of the
    // app that last saved) is left as it is; site.json is always there.
    for name in KEPT {
        let path = dir.join(name);
        if let Some(text) = point.texts.get(name) {
            let now = std::fs::read_to_string(&path).ok();
            if now.as_deref() != Some(text.as_str()) {
                crate::files::replace(&path, text).map_err(|e| format!("could not put back {name}: {e}"))?;
            }
        }
    }
    let added: Vec<String> = data_files(dir).difference(&point.data).cloned().collect();
    let mut discarded = Discarded::default();
    if !added.is_empty() {
        let folder = format!("{DISCARDED}/{}", stamp(now()));
        for file in added {
            let from = dir.join(&file);
            let to: PathBuf = dir.join(&folder).join(&file);
            if let Some(parent) = to.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            // A file the table still has open (Windows) stays where it is; it is harmless there.
            if std::fs::rename(&from, &to).is_ok() {
                discarded.moved.push(file);
            }
        }
        if !discarded.moved.is_empty() {
            discarded.folder = Some(folder);
        }
    }
    Ok(discarded)
}

/// After an undo, a redo or a restore: data files the version now in place names that Discard
/// moved aside are put back where they were, so a discarded version comes back whole. The
/// newest discarded copy wins. Answers the files put back.
pub fn bring_back(dir: &Path, site_json: &str) -> Vec<String> {
    fn named(value: &serde_json::Value, into: &mut BTreeSet<String>) {
        match value {
            serde_json::Value::String(s) if s.starts_with("data/") && !s.contains("..") => {
                into.insert(s.clone());
            }
            serde_json::Value::Array(items) => items.iter().for_each(|v| named(v, into)),
            serde_json::Value::Object(map) => map.values().for_each(|v| named(v, into)),
            _ => {}
        }
    }
    let Ok(value) = serde_json::from_str::<serde_json::Value>(site_json) else { return Vec::new() };
    let mut wanted = BTreeSet::new();
    named(&value, &mut wanted);
    let missing: Vec<String> = wanted.into_iter().filter(|f| !dir.join(f).exists()).collect();
    if missing.is_empty() {
        return Vec::new();
    }
    let mut folders: Vec<PathBuf> =
        std::fs::read_dir(dir.join(DISCARDED)).map(|e| e.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect()).unwrap_or_default();
    folders.sort();
    folders.reverse();
    let mut back = Vec::new();
    for file in missing {
        let Some(from) = folders.iter().map(|f| f.join(&file)).find(|p| p.is_file()) else { continue };
        let to = dir.join(&file);
        if let Some(parent) = to.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if std::fs::rename(&from, &to).is_ok() {
            back.push(file);
        }
    }
    back
}

/// "2026-12-02 18-45-03" in UTC, for a folder name that sorts by time on every system.
pub fn stamp(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let rest = secs % 86_400;
    // Howard Hinnant's days-to-civil.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02} {:02}-{:02}-{:02}", rest / 3600, rest / 60 % 60, rest % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mrs-autosave-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("data")).unwrap();
        std::fs::write(dir.join("site.json"), "{\n  \"name\": \"A\"\n}\n").unwrap();
        std::fs::write(dir.join("data/buildings.geojson"), "{}").unwrap();
        dir
    }

    #[test]
    fn autosave_is_on_until_turned_off_and_turning_it_on_saves() {
        let dir = table("on");
        assert_eq!(state(&dir), State { autosave: true, unsaved: false, saved_at: None });
        std::fs::write(dir.join("site.json"), "{\"name\": \"B\"}").unwrap();
        assert!(!unsaved(&dir), "with AutoSave on every change is saved");
        let off = set(&dir, false).unwrap();
        assert!(!off.autosave && !off.unsaved && off.saved_at.is_some());
        std::fs::write(dir.join("site.json"), "{\"name\": \"C\"}").unwrap();
        assert!(state(&dir).unsaved);
        assert!(set(&dir, true).unwrap().autosave);
        assert!(!dir.join(FILE).exists());
        assert_eq!(std::fs::read_to_string(dir.join("site.json")).unwrap(), "{\"name\": \"C\"}", "turning it on keeps the changes");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn save_moves_the_save_point_and_spacing_is_not_a_change() {
        let dir = table("save");
        set(&dir, false).unwrap();
        std::fs::write(dir.join("site.json"), "{\"name\":\"A\"}").unwrap();
        assert!(!unsaved(&dir), "the same JSON spaced differently is not a change");
        std::fs::write(dir.join("site.json"), "{\"name\":\"B\"}").unwrap();
        assert!(unsaved(&dir));
        save(&dir).unwrap();
        assert!(!unsaved(&dir));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn discard_puts_the_table_back_byte_for_byte_and_moves_new_data_aside() {
        let dir = table("discard");
        let saved = std::fs::read_to_string(dir.join("site.json")).unwrap();
        set(&dir, false).unwrap();
        std::fs::write(dir.join("site.json"), "{\"name\":\"B\",\"data\":{\"trees\":\"data/trees.geojson\"}}").unwrap();
        std::fs::create_dir_all(dir.join("data/media")).unwrap();
        std::fs::write(dir.join("data/trees.geojson"), "{}").unwrap();
        std::fs::write(dir.join("data/media/photo.png"), "png").unwrap();
        let done = discard(&dir).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("site.json")).unwrap(), saved, "git sees the file as it was");
        assert_eq!(done.moved, ["data/media/photo.png", "data/trees.geojson"]);
        let folder = dir.join(done.folder.unwrap());
        assert!(folder.join("data/trees.geojson").is_file() && folder.join("data/media/photo.png").is_file());
        assert!(dir.join("data/buildings.geojson").is_file(), "files from before the save point stay");
        assert!(!dir.join("data/trees.geojson").exists());
        assert!(!unsaved(&dir));
        assert!(!state(&dir).autosave, "AutoSave stays off");
        // Undo of the discard names the trees again: they come back from the discarded folder.
        let back = bring_back(&dir, "{\"name\":\"B\",\"data\":{\"trees\":\"data/trees.geojson\"}}");
        assert_eq!(back, ["data/trees.geojson"]);
        assert!(dir.join("data/trees.geojson").is_file() && !folder.join("data/trees.geojson").exists());
        assert!(bring_back(&dir, "{\"x\":\"data/nowhere.tif\"}").is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn discard_needs_autosave_off_and_follow_moves_the_save_point() {
        let dir = table("follow");
        assert!(discard(&dir).is_err());
        follow(&dir);
        assert!(!dir.join(FILE).exists(), "follow never turns AutoSave off");
        set(&dir, false).unwrap();
        std::fs::write(dir.join("site.json"), "{\"name\":\"From the repository\"}").unwrap();
        follow(&dir);
        assert!(!unsaved(&dir));
        assert_eq!(saved_site_json(&dir).as_deref(), Some("{\"name\":\"From the repository\"}"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn folder_names_sort_by_time() {
        assert_eq!(stamp(0), "1970-01-01 00-00-00");
        assert_eq!(stamp(1_764_701_103), "2025-12-02 18-45-03");
    }
}
