//! Reading a file's text: its encoding, GeoJSON and other vector files, and CSV. Part of [`crate::import`] (#542).

use super::*;

// ---- Reading -----------------------------------------------------------------

/// The file as text. Not UTF-8 is read as Windows-1252, which Swedish exports often are.
/// Binary files are named, so the refusal can say what they look like.
pub(super) fn decode(bytes: &[u8]) -> Result<(String, bool), &'static str> {
    let kind = match bytes {
        [0x50, 0x4b, 0x03, 0x04, ..] => Some("a zip archive (a shapefile or an Excel workbook?)"),
        [0x25, 0x50, 0x44, 0x46, ..] => Some("a PDF"),
        [0x49, 0x49, 0x2a, 0x00, ..] | [0x4d, 0x4d, 0x00, 0x2a, ..] => Some("a TIFF image"),
        [0x89, 0x50, 0x4e, 0x47, ..] => Some("a PNG image"),
        [0xff, 0xd8, 0xff, ..] => Some("a JPEG image"),
        [0xd0, 0xcf, 0x11, 0xe0, ..] => Some("an old Office document"),
        b"SQLite format 3\0" => Some("a GeoPackage or SQLite database"),
        _ if bytes.starts_with(b"SQLite format 3") => Some("a GeoPackage or SQLite database"),
        _ => None,
    };
    if let Some(kind) = kind {
        return Err(kind);
    }
    if bytes.iter().take(4096).filter(|&&b| b == 0).count() > 0 {
        return Err("a binary file");
    }
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    match std::str::from_utf8(bytes) {
        Ok(text) => Ok((text.to_string(), false)),
        Err(_) => Ok((bytes.iter().map(|&b| windows_1252(b)).collect(), true)),
    }
}

pub(crate) fn windows_1252(b: u8) -> char {
    const HIGH: [char; 32] = [
        '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž', '\u{8f}', '\u{90}', '‘', '’', '“', '”', '•',
        '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9d}', 'ž', 'Ÿ',
    ];
    match b {
        0x80..=0x9f => HIGH[(b - 0x80) as usize],
        _ => b as char,
    }
}

/// Features as GeoJSON objects in the file's own coordinates, and the system the file names.
pub(super) fn read_features(text: &str, filename: &str, issues: &mut Vec<Issue>) -> Result<(Vec<Value>, Option<String>), Issue> {
    let trimmed = text.trim_start();
    if trimmed.starts_with('{') || trimmed.starts_with('[') {
        let value: Value = serde_json::from_str(text).map_err(|e| {
            Issue::new("read.json", Severity::Blocker, format!("The file starts like JSON but breaks off at line {}: {e}.", e.line()))
        })?;
        let declared = value["crs"]["properties"]["name"].as_str().map(String::from);
        let features = match value["type"].as_str() {
            Some("FeatureCollection") => value["features"].as_array().cloned().unwrap_or_default(),
            Some("Feature") => vec![value],
            Some(t) if Shape::of(t).is_some() || t == "GeometryCollection" => {
                vec![json!({ "type": "Feature", "properties": {}, "geometry": value })]
            }
            _ if value.is_array() => {
                return Err(Issue::new(
                    "read.records",
                    Severity::Blocker,
                    "This is a JSON list without map positions. Save it as CSV with latitude and longitude columns, or as GeoJSON.",
                ))
            }
            _ => {
                return Err(Issue::new(
                    "read.json_not_geojson",
                    Severity::Blocker,
                    "This JSON is not GeoJSON: it has no \"type\": \"FeatureCollection\".",
                ))
            }
        };
        let total = features.len();
        let features: Vec<Value> = features
            .into_iter()
            .filter(|f| f["geometry"]["type"].is_string() && f["geometry"]["coordinates"].is_array())
            .map(|mut f| {
                if !f["properties"].is_object() {
                    f["properties"] = json!({});
                }
                json!({ "type": "Feature", "properties": f["properties"].take(), "geometry": f["geometry"].take() })
            })
            .collect();
        if features.len() < total {
            let message = format!("{} entries had no geometry and were left out.", total - features.len());
            issues.push(Issue::new("geom.none", Severity::Warning, message));
        }
        return Ok((features, declared));
    }
    let lower = filename.to_ascii_lowercase();
    if lower.ends_with(".kml") || lower.ends_with(".gpx") || trimmed.starts_with('<') {
        return Err(Issue::new("read.xml", Severity::Blocker, "KML, GPX and other XML files can't be read yet. Export GeoJSON instead."));
    }
    read_csv(text, issues).map(|f| (f, None))
}

/// A CSV with position columns, as point features.
pub(super) fn read_csv(text: &str, issues: &mut Vec<Issue>) -> Result<Vec<Value>, Issue> {
    let first = text.lines().next().unwrap_or("");
    let separator = [',', ';', '\t', '|'].into_iter().max_by_key(|s| first.matches(*s).count()).unwrap_or(',');
    if first.matches(separator).count() == 0 {
        return Err(Issue::new(
            "read.unknown",
            Severity::Blocker,
            "This file is neither GeoJSON nor a table with columns. Use GeoJSON or CSV.",
        ));
    }
    let mut rows = parse_csv(text, separator).into_iter();
    let header: Vec<String> = rows.next().unwrap_or_default().into_iter().map(|h| h.trim().to_string()).collect();
    let find = |names: &[&str]| header.iter().position(|h| names.contains(&h.to_lowercase().as_str()));
    let lat = find(&["lat", "latitude", "latitud", "y", "northing", "n", "north", "y_coord", "ycoord"]);
    let lon = find(&["lon", "lng", "long", "longitude", "longitud", "x", "easting", "e", "east", "x_coord", "xcoord"]);
    let (Some(lat), Some(lon)) = (lat, lon) else {
        let columns = header.iter().take(8).map(|h| format!("'{h}'")).collect::<Vec<_>>().join(", ");
        return Err(Issue::new(
            "pos.none",
            Severity::Blocker,
            format!("No position columns were found among {columns}. Name them lat and lon (or x and y)."),
        ));
    };
    let decimal_comma = separator != ',';
    let mut comma_used = false;
    let mut skipped = 0;
    let mut features = Vec::new();
    for row in rows {
        let cell = |i: usize| row.get(i).map(|s| s.trim()).unwrap_or("");
        let parse = |s: &str, comma_used: &mut bool| -> Option<f64> {
            if decimal_comma && s.contains(',') && !s.contains('.') {
                *comma_used = true;
                s.replace(',', ".").parse().ok()
            } else {
                s.parse().ok()
            }
        };
        let (Some(y), Some(x)) = (parse(cell(lat), &mut comma_used), parse(cell(lon), &mut comma_used)) else {
            skipped += 1;
            continue;
        };
        let mut properties = Map::new();
        for (i, name) in header.iter().enumerate() {
            if i == lat || i == lon || name.is_empty() {
                continue;
            }
            let raw = cell(i);
            let value = match parse(raw, &mut comma_used) {
                Some(n) if n.is_finite() => json!(n),
                _ if raw.is_empty() => continue,
                _ => json!(raw),
            };
            properties.insert(name.clone(), value);
        }
        features.push(json!({ "type": "Feature", "properties": properties, "geometry": { "type": "Point", "coordinates": [x, y] } }));
    }
    if comma_used {
        issues.push(Issue::new("read.decimal_comma", Severity::Note, "Numbers use a comma for decimals (12,5), and were read that way."));
    }
    if skipped > 0 {
        issues.push(Issue::new("pos.missing", Severity::Warning, format!("{skipped} rows had no usable position and were left out.")));
    }
    Ok(features)
}

/// Rows of fields. Handles quotes, doubled quotes and both line endings.
pub(super) fn parse_csv(text: &str, separator: char) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let (mut row, mut cell, mut quoted) = (Vec::new(), String::new(), false);
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if quoted {
            match c {
                '"' if chars.peek() == Some(&'"') => {
                    cell.push('"');
                    chars.next();
                }
                '"' => quoted = false,
                _ => cell.push(c),
            }
        } else if c == '"' {
            quoted = true;
        } else if c == separator {
            row.push(std::mem::take(&mut cell));
        } else if c == '\n' || c == '\r' {
            if c == '\r' && chars.peek() == Some(&'\n') {
                chars.next();
            }
            row.push(std::mem::take(&mut cell));
            if row.iter().any(|v| !v.is_empty()) {
                rows.push(std::mem::take(&mut row));
            }
            row.clear();
        } else {
            cell.push(c);
        }
    }
    row.push(cell);
    if row.iter().any(|v| !v.is_empty()) {
        rows.push(row);
    }
    rows
}
