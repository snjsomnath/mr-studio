//! Videos (#194) and plan drawings (#193). Part of [`crate::import`] (#542).

use super::*;

// ---- Videos (#194) -----------------------------------------------------------------

/// A video for a layer to play, such as a walk along a path: `data/<name>.mp4`, `.mov` or `.webm`.
pub(super) fn video(target: &Target, bytes: &[u8], found: crate::video::Video) -> Prepared {
    let Target::Data(name) = target else {
        let message = format!("A video can't be {}. Add it as a dataset of its own, such as \"walk\".", target.noun().1);
        return Prepared {
            target: target.clone(),
            report: Report::refused(target, "video.target", message, "A video, not data."),
            content: None,
            terrain_crs: None,
            flatten: false,
            variant: None,
            file: None,
        };
    };
    let mut issues = Vec::new();
    let kind = match found.format {
        "mp4" => "An MP4 video",
        "mov" => "A QuickTime video",
        _ => "A WebM video",
    };
    let mut words = vec![kind.to_string()];
    match found.duration_s {
        Some(d) => words.push(crate::video::length_words(d)),
        None => issues.push(Issue::new(
            "video.length",
            Severity::Warning,
            "The file does not say how long it is; a path is paced to the video once it plays.",
        )),
    }
    if let Some((w, h)) = found.size.filter(|(w, h)| *w > 0 && *h > 0) {
        words.push(format!("{w} by {h}"));
    }
    if found.format != "mp4" {
        issues.push(Issue::new(
            "video.format",
            Severity::Note,
            "MP4 (H.264) plays everywhere; some screens can't play other kinds of video.",
        ));
    }
    issues.push(Issue::new(
        "video.walk",
        Severity::Note,
        "Shown as a Video walk: the video plays on the controller while the walker moves along the path it was filmed on.",
    ));
    let mb = bytes.len() as f64 / 1e6;
    if mb > 100.0 {
        issues.push(Issue::new("video.large", Severity::Warning, format!("The video is {mb:.0} MB; the table file grows by as much.")));
    }
    Prepared {
        target: target.clone(),
        report: Report {
            ok: true,
            target: name.clone(),
            summary: words.join(", "),
            count: 1,
            inside: 1,
            outside: 0,
            crs: None,
            height_property: None,
            issues,
            preview: None,
            path: None,
            layers: Vec::new(),
            reruns: Vec::new(),
        },
        content: Some(bytes.to_vec()),
        terrain_crs: None,
        flatten: false,
        variant: None,
        file: Some(format!("data/{name}.{}", found.format)),
    }
}

// ---- Plan drawings (#193) -------------------------------------------------------

/// An SVG file, by its name or its first element.
pub(super) fn is_drawing(filename: &str, text: &str) -> bool {
    let start = text.trim_start();
    filename.to_ascii_lowercase().ends_with(".svg")
        || start.starts_with("<svg")
        || (start.starts_with("<?xml") && start.get(..2048).unwrap_or(start).contains("<svg"))
}

/// A plan drawing over the table, whose groups a table reveals one at a time: `data/<name>.svg`.
pub(super) fn drawing(site: &Site, target: &Target, text: &str, mut issues: Vec<Issue>) -> Prepared {
    let refused = |issues: Vec<Issue>, summary: &str| Prepared {
        target: target.clone(),
        report: Report { issues, ..Report::refused(target, "", "", summary) },
        content: None,
        terrain_crs: None,
        flatten: false,
        variant: None,
        file: None,
    };
    let Target::Data(name) = target else {
        let message = format!("A drawing can't be {}. Add it as a dataset of its own, such as \"masterplan\".", target.noun().1);
        return refused(vec![Issue::new("plan.target", Severity::Blocker, message)], "A drawing, not data.");
    };
    let plan = match crate::plan::read(text) {
        Ok(plan) => plan,
        Err(message) => {
            issues.push(Issue::new("plan.unreadable", Severity::Blocker, message));
            return refused(issues, "Not a drawing MR Studio can show.");
        }
    };
    let (w, h) = plan.size;
    let (tw, th) = (site.manifest.extent.width_m, site.manifest.extent.height_m);
    let off = ((w / h) / (tw / th) - 1.0).abs();
    if off > 0.03 {
        let message = format!(
            "The drawing is {} by {} and the table {} by {} m, a different shape, so it is stretched {} to cover the table.",
            w.round(),
            h.round(),
            tw.round(),
            th.round(),
            if w / h > tw / th { "taller" } else { "wider" }
        );
        issues.push(Issue::new("plan.shape", Severity::Warning, message));
    }
    if !plan.removed.is_empty() {
        let message = format!("Taken out so the drawing can only draw: {}.", plan.removed.join(", "));
        issues.push(Issue::new("plan.cleaned", Severity::Note, message));
    }
    issues.push(Issue::new(
        "plan.cover",
        Severity::Note,
        "The drawing covers the whole table, its top along the table's top. Each group is a phase that Next reveals.",
    ));
    let names: Vec<&str> = plan.phases.iter().map(|p| p.name.as_str()).collect();
    let count = plan.phases.len();
    let summary = format!("A plan in {count} {}: {}", if count == 1 { "phase" } else { "phases" }, names.join(", "));
    Prepared {
        target: target.clone(),
        report: Report {
            ok: true,
            target: name.clone(),
            summary,
            count,
            inside: count,
            outside: 0,
            crs: None,
            height_property: None,
            issues,
            preview: None,
            path: None,
            layers: Vec::new(),
            reruns: Vec::new(),
        },
        content: Some(plan.svg.into_bytes()),
        terrain_crs: None,
        flatten: false,
        variant: None,
        file: Some(format!("data/{name}.svg")),
    }
}
