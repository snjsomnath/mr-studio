//! Checks on what the table's GeoJSON and CSV datasets hold (#985): data never arrives perfect.
//! Without a contract: columns empty in every row, numbers written as text, ids that repeat, and
//! dates that do not read. With a dataset's `expects` (its data contract, docs/contracts/site.md):
//! missing columns with "did you mean", values of the wrong kind, out of range or not allowed, ids
//! that match nothing in the dataset they refer to, and a raster's values outside its range.
//! Each finding has a stable code and one sentence; `mrstudio validate` prints them as warnings
//! and `check_table` lifts them, so the editor, the MCP and the command line say the same thing.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde_json::Value;

use crate::model::{ColumnExpects, ColumnKind, DataSource, Expects};
use crate::Site;

/// One thing that looks wrong with a dataset.
#[derive(Debug, Clone, PartialEq)]
pub struct Finding {
    /// Stable, for tests and assistants: `expects.column_missing`.
    pub code: &'static str,
    /// One plain sentence for a person, naming the dataset.
    pub message: String,
}

impl Finding {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self { code, message: message.into() }
    }
}

/// A cell of a table, as read.
#[derive(Debug, Clone, PartialEq)]
enum Cell {
    Empty,
    Number(f64),
    /// A number written as text (`"12.5"` in GeoJSON).
    NumberText(f64),
    Text(String),
    /// A list, an object or a boolean: left to the layers.
    Other,
}

impl Cell {
    fn number(&self) -> Option<f64> {
        match self {
            Cell::Number(n) | Cell::NumberText(n) => Some(*n),
            _ => None,
        }
    }

    /// The value as an id or a category: numbers without a trailing `.0`.
    fn key(&self) -> Option<String> {
        match self {
            Cell::Number(n) | Cell::NumberText(n) if n.fract() == 0.0 && n.abs() < 1e15 => Some(format!("{}", *n as i64)),
            Cell::Number(n) | Cell::NumberText(n) => Some(n.to_string()),
            Cell::Text(s) => Some(s.clone()),
            _ => None,
        }
    }
}

/// A table of rows: its columns in the order first seen, and each row's cells by column.
#[derive(Debug, Default)]
struct Table {
    columns: Vec<String>,
    rows: Vec<BTreeMap<String, Cell>>,
}

impl Table {
    fn column<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a Cell> + 'a {
        self.rows.iter().map(move |row| row.get(name).unwrap_or(&Cell::Empty))
    }
}

/// Every finding for the site's GeoJSON, CSV and GeoTIFF datasets.
pub fn check_data(site: &Site) -> Vec<Finding> {
    let mut out = Vec::new();
    let mut tables: BTreeMap<String, Option<Table>> = BTreeMap::new();
    let datasets: Vec<(&String, &crate::model::Data)> =
        site.manifest.data.iter().filter(|(_, d)| d.source == DataSource::File && d.path.is_some()).collect();
    for (id, data) in &datasets {
        let path = data.path.as_deref().unwrap_or_default();
        let table = site.resolve(path).filter(|p| p.is_file()).and_then(|p| read_table(&p));
        tables.insert((*id).clone(), table);
    }
    for (id, data) in &datasets {
        let name = data.name.clone().unwrap_or_else(|| (*id).clone());
        if let Some(Some(table)) = tables.get(*id) {
            out.extend(check_table(&name, table, data.expects.as_ref()));
            if let Some(expects) = &data.expects {
                out.extend(check_matches(&name, table, expects, &tables));
            }
        } else if let Some(expects) = data.expects.as_ref().filter(|e| e.min.is_some() || e.max.is_some()) {
            out.extend(check_raster_range(site, id, &name, expects));
        }
    }
    out
}

/// A GeoJSON's properties or a CSV's rows; None for any other file, or one that does not read.
fn read_table(path: &Path) -> Option<Table> {
    let lower = path.to_string_lossy().to_ascii_lowercase();
    let bytes = std::fs::read(path).ok()?;
    if lower.ends_with(".geojson") || lower.ends_with(".json") {
        let value: Value = serde_json::from_slice(&bytes).ok()?;
        let features = value["features"].as_array()?;
        let mut table = Table::default();
        let mut seen = BTreeSet::new();
        for feature in features {
            let mut row = BTreeMap::new();
            for (key, value) in feature["properties"].as_object().into_iter().flatten() {
                if seen.insert(key.clone()) {
                    table.columns.push(key.clone());
                }
                row.insert(key.clone(), json_cell(value));
            }
            table.rows.push(row);
        }
        Some(table)
    } else if lower.ends_with(".csv") || lower.ends_with(".tsv") || lower.ends_with(".txt") {
        let (text, _) = crate::import::decode_text(&bytes).ok()?;
        let first = text.lines().next().unwrap_or("");
        let separator = [',', ';', '\t', '|'].into_iter().max_by_key(|s| first.matches(*s).count()).unwrap_or(',');
        let mut rows = crate::import::csv_rows(&text, separator).into_iter();
        let columns: Vec<String> = rows.next()?.into_iter().map(|h| h.trim().to_string()).collect();
        let comma = separator != ',';
        let rows = rows
            .map(|row| {
                columns
                    .iter()
                    .enumerate()
                    .filter(|(_, c)| !c.is_empty())
                    .map(|(i, c)| (c.clone(), text_cell(row.get(i).map(|s| s.trim()).unwrap_or(""), comma, false)))
                    .collect()
            })
            .collect();
        Some(Table { columns: columns.into_iter().filter(|c| !c.is_empty()).collect(), rows })
    } else {
        None
    }
}

fn json_cell(value: &Value) -> Cell {
    match value {
        Value::Null => Cell::Empty,
        Value::Number(n) => n.as_f64().map_or(Cell::Other, Cell::Number),
        Value::String(s) => text_cell(s.trim(), false, true),
        _ => Cell::Other,
    }
}

/// A cell written as text. `decimal_comma`: `12,5` is a number. `quoted`: a number here was written as text.
fn text_cell(raw: &str, decimal_comma: bool, quoted: bool) -> Cell {
    if raw.is_empty() {
        return Cell::Empty;
    }
    let number = if decimal_comma && raw.contains(',') && !raw.contains('.') {
        raw.replace(',', ".").parse::<f64>().ok()
    } else {
        raw.parse::<f64>().ok()
    };
    match number {
        // `inf` and `NaN` read as numbers in Rust, but nobody writes them as such.
        Some(n) if n.is_finite() && raw.chars().any(|c| c.is_ascii_digit()) => {
            if quoted {
                Cell::NumberText(n)
            } else {
                Cell::Number(n)
            }
        }
        _ => Cell::Text(raw.to_string()),
    }
}

/// The checks on one table, with and without a contract.
fn check_table(name: &str, table: &Table, expects: Option<&Expects>) -> Vec<Finding> {
    let mut out = Vec::new();
    if table.rows.is_empty() {
        return out;
    }
    let declared = |column: &str| expects.and_then(|e| e.columns.get(column));
    for column in &table.columns {
        let cells: Vec<&Cell> = table.column(column).collect();
        let filled: Vec<&&Cell> = cells.iter().filter(|c| **c != &Cell::Empty).collect();
        if filled.is_empty() {
            out.push(Finding::new("columns.empty", format!("{name}: the column '{column}' is empty in every row")));
            continue;
        }
        let as_text = filled.iter().filter(|c| matches!(c, Cell::NumberText(_))).count();
        // Whole numbers as text are often names (a tram line "6", a postcode): only measures with decimals are warned about.
        let measure = filled.iter().any(|c| matches!(c, Cell::NumberText(n) if n.fract() != 0.0));
        let wanted = declared(column).and_then(|c| c.kind);
        if as_text >= 3 && as_text == filled.len() && measure && wanted != Some(ColumnKind::Text) {
            out.push(Finding::new(
                "columns.numbers_as_text",
                format!("{name}: '{column}' holds numbers written as text (\"12.5\"), so a colour scale or a size by it may not work; write them as numbers"),
            ));
        }
        if column.eq_ignore_ascii_case("id") {
            let mut seen = BTreeSet::new();
            let repeats: Vec<String> = filled.iter().filter_map(|c| c.key()).filter(|k| !seen.insert(k.clone())).collect();
            if let Some(first) = repeats.first() {
                out.push(Finding::new(
                    "ids.duplicate",
                    format!("{name}: {} an id that another row has (first '{first}')", count(repeats.len(), "row repeats", "rows repeat")),
                ));
            }
        }
        if wanted.is_none() && looks_like_time(column) {
            let unread: Vec<&str> = filled
                .iter()
                .filter_map(|c| if let Cell::Text(s) = c { (!reads_as_time(s)).then_some(s.as_str()) } else { None })
                .collect();
            if let Some(first) = unread.first() {
                out.push(Finding::new(
                    "time.unread",
                    format!("{name}: {} of '{column}' {} not a date or time that can be read (first '{first}'); write them as 2026-12-04 or 2026-12-04T10:30", count(unread.len(), "value", "values"), be(unread.len())),
                ));
            }
        }
    }
    let Some(expects) = expects else { return out };
    for (column, want) in &expects.columns {
        if !table.columns.contains(column) {
            if !want.optional {
                let hint = did_you_mean(column, &table.columns).map(|c| format!("; it has '{c}'")).unwrap_or_default();
                out.push(Finding::new("expects.column_missing", format!("{name} has no column '{column}'{hint}")));
            }
            continue;
        }
        out.extend(check_column(name, column, want, table.column(column).collect()));
    }
    out
}

fn unit(want: &ColumnExpects) -> String {
    want.unit.as_deref().map(|u| format!(" {u}")).unwrap_or_default()
}

/// A declared column's values against its contract.
fn check_column(name: &str, column: &str, want: &ColumnExpects, cells: Vec<&Cell>) -> Vec<Finding> {
    let mut out = Vec::new();
    let filled: Vec<&Cell> = cells.into_iter().filter(|c| **c != Cell::Empty).collect();
    match want.kind {
        Some(ColumnKind::Number) => {
            let text: Vec<&str> = filled.iter().filter_map(|c| if let Cell::Text(s) = c { Some(s.as_str()) } else { None }).collect();
            if let Some(first) = text.first() {
                out.push(Finding::new(
                    "expects.not_number",
                    format!(
                        "{name}: {} of '{column}' {} not a number (first '{first}')",
                        count(text.len(), "value", "values"),
                        be(text.len())
                    ),
                ));
            }
        }
        Some(ColumnKind::Time) => {
            let unread: Vec<String> = filled
                .iter()
                .filter_map(|c| match c {
                    Cell::Text(s) if !reads_as_time(s) => Some(s.clone()),
                    Cell::Number(_) | Cell::NumberText(_) => None,
                    _ => None,
                })
                .collect();
            if let Some(first) = unread.first() {
                out.push(Finding::new(
                    "expects.not_time",
                    format!(
                        "{name}: {} of '{column}' {} not a date or time that can be read (first '{first}')",
                        count(unread.len(), "value", "values"),
                        be(unread.len())
                    ),
                ));
            }
        }
        Some(ColumnKind::Text) | None => {}
    }
    if want.min.is_some() || want.max.is_some() {
        let (lo, hi) = (want.min.unwrap_or(f64::NEG_INFINITY), want.max.unwrap_or(f64::INFINITY));
        let outside: Vec<f64> = filled.iter().filter_map(|c| c.number()).filter(|n| *n < lo || *n > hi).collect();
        if let Some(first) = outside.first() {
            let range = match (want.min, want.max) {
                (Some(a), Some(b)) => format!("{a} to {b}"),
                (Some(a), None) => format!("at least {a}"),
                (None, Some(b)) => format!("at most {b}"),
                (None, None) => unreachable!(),
            };
            out.push(Finding::new(
                "expects.out_of_range",
                format!(
                    "{name}: {} of '{column}' {} outside {range}{} (first {first}); check the unit",
                    count(outside.len(), "value", "values"),
                    be(outside.len()),
                    unit(want)
                ),
            ));
        }
    }
    if !want.values.is_empty() {
        let mut odd: BTreeSet<String> = BTreeSet::new();
        for key in filled.iter().filter_map(|c| c.key()) {
            if !want.values.contains(&key) {
                odd.insert(key);
            }
        }
        if !odd.is_empty() {
            let list: Vec<String> = odd.iter().take(3).map(|v| format!("'{v}'")).collect();
            out.push(Finding::new(
                "expects.value_not_allowed",
                format!(
                    "{name}: '{column}' has values that are not among {} ({}{})",
                    want.values.join(", "),
                    list.join(", "),
                    if odd.len() > 3 { ", …" } else { "" }
                ),
            ));
        }
    }
    out
}

/// Ids that must be found in another dataset's column (`matches: antennas.id`).
fn check_matches(name: &str, table: &Table, expects: &Expects, tables: &BTreeMap<String, Option<Table>>) -> Vec<Finding> {
    let mut out = Vec::new();
    for (column, want) in &expects.columns {
        let Some(target) = &want.matches else { continue };
        if !table.columns.contains(column) {
            continue;
        }
        let Some((other, other_column)) = target.split_once('.') else {
            out.push(Finding::new(
                "expects.matches_bad",
                format!("{name}: '{column}' matches '{target}', which is not written as <dataset>.<column>"),
            ));
            continue;
        };
        let Some(Some(other_table)) = tables.get(other) else {
            out.push(Finding::new(
                "expects.matches_bad",
                format!("{name}: '{column}' should match ids in '{other}', which is not a GeoJSON or CSV dataset of this table"),
            ));
            continue;
        };
        if !other_table.columns.iter().any(|c| c == other_column) {
            let hint = did_you_mean(other_column, &other_table.columns).map(|c| format!("; it has '{c}'")).unwrap_or_default();
            out.push(Finding::new(
                "expects.matches_bad",
                format!("{name}: '{column}' should match '{other_column}' in {other}, which has no such column{hint}"),
            ));
            continue;
        }
        let known: BTreeSet<String> = other_table.column(other_column).filter_map(Cell::key).collect();
        let missing: Vec<String> = table.column(column).filter_map(Cell::key).filter(|k| !known.contains(k)).collect();
        if let Some(first) = missing.first() {
            out.push(Finding::new(
                "expects.unmatched",
                format!(
                    "{name}: {} of '{column}' {} no '{other_column}' in {other} (first '{first}')",
                    count(missing.len(), "value", "values"),
                    if missing.len() == 1 { "matches" } else { "match" }
                ),
            ));
        }
    }
    out
}

/// A GeoTIFF's or a folder of frames' values against the contract's range.
fn check_raster_range(site: &Site, id: &str, name: &str, expects: &Expects) -> Vec<Finding> {
    let mut out = Vec::new();
    let Ok(files) = crate::field::frame_files(site, id) else { return out };
    let (lo, hi) = (expects.min.unwrap_or(f64::NEG_INFINITY), expects.max.unwrap_or(f64::INFINITY));
    let unit = expects.unit.as_deref().map(|u| format!(" {u}")).unwrap_or_default();
    for path in files.iter().take(48) {
        let Ok(field) = crate::field::read_file(site, id, path) else { continue };
        let outside: Vec<f32> = field.data.iter().copied().filter(|v| v.is_finite() && ((*v as f64) < lo || (*v as f64) > hi)).collect();
        if outside.is_empty() {
            continue;
        }
        let what = if files.len() > 1 {
            format!("{name}: {}", path.file_name().and_then(|s| s.to_str()).unwrap_or_default())
        } else {
            name.to_string()
        };
        let (min, max) = outside.iter().fold((f32::INFINITY, f32::NEG_INFINITY), |(a, b), v| (a.min(*v), b.max(*v)));
        out.push(Finding::new(
            "expects.raster_out_of_range",
            format!(
                "{what} has {} outside {}{unit} ({min} to {max}); check the unit",
                count(outside.len(), "cell", "cells"),
                match (expects.min, expects.max) {
                    (Some(a), Some(b)) => format!("{a} to {b}"),
                    (Some(a), None) => format!("at least {a}"),
                    (None, Some(b)) => format!("at most {b}"),
                    (None, None) => String::new(),
                }
            ),
        ));
    }
    out
}

/// `n` and the words for one or for many: "1 value is", "3 values are".
fn count(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

fn be(n: usize) -> &'static str {
    if n == 1 {
        "is"
    } else {
        "are"
    }
}

/// A column whose name says it holds dates or times.
fn looks_like_time(column: &str) -> bool {
    let c = column.to_lowercase();
    ["time", "date", "datetime", "timestamp", "datum", "tid", "tidpunkt"].contains(&c.as_str())
        || ["_at", "_time", "_date", "_datum", "_tid"].iter().any(|s| c.ends_with(s))
}

/// An ISO 8601 date or date and time, or a time of day.
pub(crate) fn reads_as_time(text: &str) -> bool {
    let s = text.trim();
    let digits = |s: &str, n: usize| s.len() == n && s.bytes().all(|b| b.is_ascii_digit());
    let time_of_day = |t: &str| {
        let t = t.trim_end_matches('Z');
        let t = match t.rfind(['+', '-']) {
            Some(i) if i >= 5 => &t[..i],
            _ => t,
        };
        let t = t.split('.').next().unwrap_or(t);
        let parts: Vec<&str> = t.split(':').collect();
        (parts.len() == 2 || parts.len() == 3)
            && parts.iter().all(|p| digits(p, 2))
            && parts[0].parse::<u32>().is_ok_and(|h| h < 24)
            && parts[1].parse::<u32>().is_ok_and(|m| m < 60)
            && parts.get(2).is_none_or(|s| s.parse::<u32>().is_ok_and(|s| s < 61))
    };
    let date = |d: &str| {
        let parts: Vec<&str> = d.split('-').collect();
        parts.len() == 3
            && digits(parts[0], 4)
            && digits(parts[1], 2)
            && digits(parts[2], 2)
            && parts[1].parse::<u32>().is_ok_and(|m| (1..=12).contains(&m))
            && parts[2].parse::<u32>().is_ok_and(|d| (1..=31).contains(&d))
    };
    match s.split_once(['T', ' ']) {
        Some((d, t)) => date(d) && time_of_day(t),
        None => date(s) || time_of_day(s),
    }
}

/// The column a miswritten name was probably meant to be: the same letters ignoring case,
/// `_`, `-`, spaces and Swedish å/ä/ö, or one or two letters off.
fn did_you_mean<'a>(wanted: &str, columns: &'a [String]) -> Option<&'a str> {
    let fold = |s: &str| -> String {
        s.to_lowercase()
            .chars()
            .filter(|c| !matches!(c, '_' | '-' | ' '))
            .map(|c| match c {
                'å' | 'ä' => 'a',
                'ö' => 'o',
                c => c,
            })
            .collect()
    };
    let target = fold(wanted);
    if let Some(same) = columns.iter().find(|c| fold(c) == target) {
        return Some(same);
    }
    let limit = if target.chars().count() > 5 { 2 } else { 1 };
    columns
        .iter()
        .map(|c| (edit_distance(&fold(c), &target), c))
        .filter(|(d, _)| *d <= limit)
        .min_by_key(|(d, _)| *d)
        .map(|(_, c)| c.as_str())
        .or_else(|| {
            columns.iter().find(|c| target.len() >= 4 && (fold(c).starts_with(&target) || target.starts_with(&fold(c)))).map(String::as_str)
        })
}

fn edit_distance(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let mut previous: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut current = vec![i + 1];
        for (j, cb) in b.iter().enumerate() {
            current.push((previous[j] + usize::from(ca != cb)).min(previous[j + 1] + 1).min(current[j] + 1));
        }
        previous = current;
    }
    previous[b.len()]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Data;
    use serde_json::json;

    fn copy_tree(from: &Path, to: &Path) {
        std::fs::create_dir_all(to).unwrap();
        for entry in std::fs::read_dir(from).unwrap() {
            let entry = entry.unwrap();
            let target = to.join(entry.file_name());
            if entry.file_type().unwrap().is_dir() {
                copy_tree(&entry.path(), &target);
            } else {
                std::fs::copy(entry.path(), target).unwrap();
            }
        }
    }

    /// A copy of the sample table with `files` written into its data folder and `data` added to its library.
    fn site_with(name: &str, files: &[(&str, String)], data: Value) -> (std::path::PathBuf, Site) {
        let dir = std::env::temp_dir().join(format!("mrs-datacheck-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        copy_tree(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sites/sample"), &dir);
        for (path, text) in files {
            std::fs::write(dir.join("data").join(path), text).unwrap();
        }
        let site_json = dir.join("site.json");
        let mut manifest: Value = serde_json::from_str(&std::fs::read_to_string(&site_json).unwrap()).unwrap();
        for (id, entry) in data.as_object().unwrap() {
            let _: Data = serde_json::from_value(entry.clone()).expect("a valid dataset");
            manifest["data"][id] = entry.clone();
        }
        std::fs::write(&site_json, serde_json::to_string_pretty(&manifest).unwrap()).unwrap();
        let site = Site::load(&dir).unwrap();
        (dir, site)
    }

    fn codes(findings: &[Finding]) -> Vec<&'static str> {
        findings.iter().map(|f| f.code).collect()
    }

    fn points(rows: &[Value]) -> String {
        let features: Vec<Value> = rows
            .iter()
            .enumerate()
            .map(|(i, p)| json!({ "type": "Feature", "properties": p, "geometry": { "type": "Point", "coordinates": [11.97 + i as f64 * 1e-4, 57.69] } }))
            .collect();
        json!({ "type": "FeatureCollection", "features": features }).to_string()
    }

    #[test]
    fn the_sample_table_has_nothing_to_warn_about() {
        let site = Site::load(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sites/sample")).unwrap();
        assert_eq!(check_data(&site), Vec::<Finding>::new());
    }

    #[test]
    fn a_handover_contract_says_what_is_missing_or_wrong() {
        // As the 6G kit (#978): antennas with ids, rays that name their antenna and carry a power.
        let antennas = points(&[
            json!({ "id": "A1", "kind": "macro" }),
            json!({ "id": "A2", "kind": "small" }),
            json!({ "id": "A2", "kind": "pico" }),
        ]);
        let rays = points(&[
            json!({ "tx": "A1", "power": -60.5, "band": "n78", "measured_at": "2026-12-04T10:30" }),
            json!({ "tx": "A9", "power": 12, "band": "n78", "measured_at": "yesterday" }),
            json!({ "tx": "A2", "power": "strong", "band": "x1", "measured_at": "2026-12-04" }),
        ]);
        let (_dir, site) = site_with(
            "contract",
            &[("antennas.geojson", antennas), ("rays.geojson", rays)],
            json!({
                "antennas": { "source": "file", "path": "data/antennas.geojson", "expects": { "columns": {
                    "id": { "type": "text" }, "kind": { "values": ["macro", "small"] }
                } } },
                "rays": { "source": "file", "path": "data/rays.geojson", "expects": { "columns": {
                    "power_dbm": { "type": "number", "unit": "dBm", "min": -150, "max": 0 },
                    "power": { "type": "number", "unit": "dBm", "min": -150, "max": 0 },
                    "tx": { "matches": "antennas.id" },
                    "band": { "values": ["n78", "n258"] },
                    "measured_at": { "type": "time" },
                    "note": { "optional": true }
                } } }
            }),
        );
        let found = check_data(&site);
        let say = |code: &str| found.iter().filter(|f| f.code == code).map(|f| f.message.as_str()).collect::<Vec<_>>().join(" | ");
        assert!(say("ids.duplicate").contains("antennas: 1 row repeats an id") && say("ids.duplicate").contains("'A2'"), "{found:?}");
        assert!(
            say("expects.value_not_allowed").contains("antennas: 'kind' has values that are not among macro, small ('pico')"),
            "{found:?}"
        );
        assert_eq!(say("expects.column_missing"), "rays has no column 'power_dbm'; it has 'power'");
        assert!(say("expects.not_number").contains("'strong'"), "{found:?}");
        assert!(say("expects.out_of_range").contains("1 value of 'power' is outside -150 to 0 dBm (first 12)"), "{found:?}");
        assert!(
            say("expects.value_not_allowed").contains("rays: 'band'") && say("expects.value_not_allowed").contains("'x1'"),
            "{found:?}"
        );
        assert!(say("expects.not_time").contains("'yesterday'"), "{found:?}");
        assert_eq!(say("expects.unmatched"), "rays: 1 value of 'tx' matches no 'id' in antennas (first 'A9')");
        assert!(!codes(&found).contains(&"time.unread"), "a declared time column is said once: {found:?}");
    }

    #[test]
    fn data_without_a_contract_gets_the_plain_checks() {
        let geojson = points(&[
            json!({ "id": 1, "height": "12.5", "empty": null, "date": "2026-12-04" }),
            json!({ "id": 2, "height": "8", "empty": "", "line": "6", "date": "4/12/2026" }),
            json!({ "id": 1, "height": "20", "date": "2026-12-05 08:15" }),
        ]);
        // A CSV with a decimal comma: numbers there are not "written as text".
        let csv = "lat;lon;namn;värde;tid\n57,69;11,97;a;1,5;10:30\n57,691;11,971;b;2,5;25:00\n57,692;11,972;c;3;11:00\n".to_string();
        let (_dir, site) = site_with(
            "plain",
            &[("plain.geojson", geojson), ("plain.csv", csv)],
            json!({
                "plain": { "source": "file", "path": "data/plain.geojson" },
                "table": { "source": "file", "path": "data/plain.csv", "expects": { "columns": { "varde": {} } } }
            }),
        );
        let found = check_data(&site);
        let messages: Vec<&str> = found.iter().map(|f| f.message.as_str()).collect();
        assert!(messages.contains(&"plain: the column 'empty' is empty in every row"), "{messages:?}");
        assert!(messages.iter().any(|m| m.starts_with("plain: 'height' holds numbers written as text")), "{messages:?}");
        assert!(!messages.iter().any(|m| m.contains("'line'")), "whole numbers as text are names: {messages:?}");
        assert!(messages.iter().any(|m| m.starts_with("plain: 1 row repeats an id") && m.contains("'1'")), "{messages:?}");
        assert!(
            messages.iter().any(|m| m.starts_with("plain: 1 value of 'date' is not a date") && m.contains("'4/12/2026'")),
            "{messages:?}"
        );
        assert!(messages.iter().any(|m| m.starts_with("table: 1 value of 'tid'") && m.contains("'25:00'")), "{messages:?}");
        // å/ä/ö and case are folded for "did you mean".
        assert!(messages.contains(&"table has no column 'varde'; it has 'värde'"), "{messages:?}");
        assert!(!messages.iter().any(|m| m.contains("'värde' holds numbers written as text")), "{messages:?}");
    }

    #[test]
    fn a_raster_contract_warns_about_values_outside_its_range() {
        let site = Site::load(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sites/sample")).unwrap();
        let tif = site
            .manifest
            .data
            .iter()
            .find(|(_, d)| d.path.as_deref().is_some_and(|p| p.ends_with(".tif") && !p.contains("terrain")))
            .map(|(id, _)| id.clone());
        let Some(id) = tif else { return };
        let mut expects =
            Expects { unit: Some("dBm".into()), max: Some(f64::MIN_POSITIVE), min: Some(-f64::MIN_POSITIVE), ..Expects::default() };
        let found = check_raster_range(&site, &id, &id, &expects);
        assert_eq!(codes(&found), ["expects.raster_out_of_range"], "{found:?}");
        assert!(found[0].message.contains("dBm"), "{found:?}");
        expects.min = None;
        expects.max = None;
        assert!(check_raster_range(&site, &id, &id, &expects).is_empty());
    }

    #[test]
    fn times_and_names() {
        for good in ["2026-12-04", "2026-12-04T10:30", "2026-12-04T10:30:15.5Z", "2026-12-04 10:30+01:00", "10:30", "23:59:59"] {
            assert!(reads_as_time(good), "{good}");
        }
        for bad in ["yesterday", "4/12/2026", "2026-13-01", "25:00", "10.30", "2026-12-04T"] {
            assert!(!reads_as_time(bad), "{bad}");
        }
        let columns: Vec<String> = ["land_use", "Height", "power"].iter().map(|s| s.to_string()).collect();
        assert_eq!(did_you_mean("landuse", &columns), Some("land_use"));
        assert_eq!(did_you_mean("height", &columns), Some("Height"));
        assert_eq!(did_you_mean("power_dbm", &columns), Some("power"));
        assert_eq!(did_you_mean("speed", &columns), None);
    }
}
