//! Trips and tables of values by place. Part of [`crate::import`] (#542).

use super::*;

// ---- Trips -------------------------------------------------------------------

pub(super) fn trips(site: &Site, target: &Target, text: &str, mut issues: Vec<Issue>) -> Prepared {
    let mut report = Report {
        ok: false,
        target: target.name().to_string(),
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
    let value: Value = match serde_json::from_str(text) {
        Ok(value) => value,
        Err(e) => {
            issues.push(Issue::new(
                "read.json",
                Severity::Blocker,
                format!("Trips are a JSON file, and this one breaks off at line {}.", e.line()),
            ));
            report.summary = "Not a trips file.".into();
            report.issues = issues;
            return Prepared {
                target: target.clone(),
                report,
                content: None,
                terrain_crs: None,
                flatten: false,
                variant: None,
                file: None,
            };
        }
    };
    let Some(list) = value["trips"].as_array() else {
        issues.push(Issue::new(
            "trips.format",
            Severity::Blocker,
            "A trips file has a \"trips\" list; see the mobility layer's README for the format.",
        ));
        report.summary = "Not a trips file.".into();
        report.issues = issues;
        return Prepared { target: target.clone(), report, content: None, terrain_crs: None, flatten: false, variant: None, file: None };
    };
    let frame = Frame::new(site);
    let mut broken = 0;
    for trip in list {
        let legs = trip["legs"].as_array().map(Vec::as_slice).unwrap_or(&[]);
        let good = !legs.is_empty()
            && legs.iter().all(|leg| {
                number(&leg["start"]).is_some()
                    && number(&leg["duration"]).is_some_and(|d| d >= 0.0)
                    && leg["coordinates"].as_array().is_some_and(|c| c.len() >= 2)
            });
        if !good {
            broken += 1;
            continue;
        }
        let on_table = legs.iter().any(|leg| frame.touches(&json!({ "type": "LineString", "coordinates": leg["coordinates"] }), 0.0));
        if on_table {
            report.inside += 1;
        } else {
            report.outside += 1;
        }
    }
    report.count = list.len();
    if broken > 0 {
        let message = format!("{broken} trips have no legs, or legs without a start, a duration and two positions.");
        issues.push(Issue::new("trips.legs", if broken == list.len() { Severity::Blocker } else { Severity::Warning }, message));
    }
    if list.len() > broken && report.inside == 0 {
        issues.push(Issue::new(
            "extent.outside_all",
            Severity::Blocker,
            "None of the trips cross your table. Positions are [longitude, latitude].",
        ));
    } else if report.outside > 0 {
        issues.push(Issue::new("extent.outside_some", Severity::Warning, format!("{} trips never cross the table.", report.outside)));
    }
    if list.is_empty() {
        issues.push(Issue::new("read.empty", Severity::Blocker, "The trips list is empty."));
    }
    if let Some(existing) = site.data().get("trips") {
        issues.push(Issue::new(
            "data.replaces",
            Severity::Note,
            format!("This replaces the table's trips ({existing}). Undo brings them back."),
        ));
    }
    let groups: std::collections::BTreeSet<&str> = list.iter().filter_map(|t| t["group"].as_str()).collect();
    report.summary = format!("{} trips in {} groups", list.len(), groups.len().max(1));
    report.crs = Some(CrsReport { code: "EPSG:4326".into(), guessed: false });
    report.ok = !issues.iter().any(|i| i.severity == Severity::Blocker);
    report.issues = issues;
    let content = report.ok.then(|| json_file(&value));
    Prepared { target: target.clone(), report, content, terrain_crs: None, flatten: false, variant: None, file: None }
}

// ---- Tables -------------------------------------------------------------------

/// A CSV without map positions, kept as a table: place motions join it to places by name
/// or id (activity through the day, flows and links between places). Saved as a comma CSV in
/// UTF-8, with decimal commas read as points, so every reader sees the same numbers.
pub(super) fn table(site: &Site, target: &Target, text: &str, mut issues: Vec<Issue>) -> Prepared {
    let text = text.trim_start_matches('\u{feff}');
    let first = text.lines().next().unwrap_or("");
    let separator = [',', ';', '\t', '|'].into_iter().max_by_key(|s| first.matches(*s).count()).unwrap_or(',');
    let mut rows = parse_csv(text, separator);
    rows.retain(|row| row.iter().any(|cell| !cell.trim().is_empty()));
    let header: Vec<String> = if rows.is_empty() { Vec::new() } else { rows.remove(0).into_iter().map(|h| h.trim().to_string()).collect() };
    let decimal_comma = separator != ',';
    let mut comma_used = false;
    let cell = |raw: &str, comma_used: &mut bool| -> String {
        let raw = raw.trim();
        if decimal_comma && raw.contains(',') && !raw.contains('.') {
            let swapped = raw.replace(',', ".");
            if swapped.parse::<f64>().is_ok() {
                *comma_used = true;
                return swapped;
            }
        }
        raw.to_string()
    };
    let quote = |value: &str| {
        if value.contains([',', '"', '\n', '\r']) {
            format!("\"{}\"", value.replace('"', "\"\""))
        } else {
            value.to_string()
        }
    };
    let mut out = header.iter().map(|h| quote(h)).collect::<Vec<_>>().join(",");
    out.push('\n');
    for row in &rows {
        let line = (0..header.len())
            .map(|i| quote(&cell(row.get(i).map(String::as_str).unwrap_or(""), &mut comma_used)))
            .collect::<Vec<_>>()
            .join(",");
        out.push_str(&line);
        out.push('\n');
    }
    let shown = header.iter().take(6).map(|h| h.as_str()).collect::<Vec<_>>().join(", ");
    let more = if header.len() > 6 { format!(" and {} more", header.len() - 6) } else { String::new() };
    issues.push(Issue::new(
        "table.no_positions",
        Severity::Note,
        "It has no map positions, so it is kept as a table. Place motions use tables like this for activity through the day, and for flows and links between places, by place name or id.",
    ));
    if comma_used {
        issues.push(Issue::new("read.decimal_comma", Severity::Note, "Numbers use a comma for decimals (12,5), and were read that way."));
    }
    if rows.is_empty() {
        issues.push(Issue::new("read.empty", Severity::Blocker, "The table has column names but no rows."));
    }
    if let Some(existing) = site.data().get(target.name()) {
        issues.push(Issue::new(
            "data.replaces",
            Severity::Note,
            format!("This replaces the table's {} ({existing}). Undo brings them back.", target.name()),
        ));
    }
    let ok = !issues.iter().any(|i| i.severity == Severity::Blocker);
    let report = Report {
        ok,
        target: target.name().to_string(),
        summary: format!("A table of {} rows: {shown}{more}", rows.len()),
        count: rows.len(),
        inside: 0,
        outside: 0,
        crs: None,
        height_property: None,
        issues,
        preview: None,
        path: None,
        layers: Vec::new(),
        reruns: Vec::new(),
    };
    let content = ok.then(|| out.into_bytes());
    Prepared {
        target: target.clone(),
        report,
        content,
        terrain_crs: None,
        flatten: false,
        variant: None,
        file: Some(format!("data/{}.csv", target.name())),
    }
}
