//! Looking after the people in a recording (#530): who took part, taking one of them out on
//! request, keeping a recording longer with a reason, the checks before an export, and the
//! anonymised export for research.
//!
//! Everything here works on a finished recording's folder, never on one that is running.
use std::collections::BTreeMap;
use std::io::Write;
use std::path::Path;

use serde_json::{json, Value};

use super::recording::{day, text, unix_ms, write_json, Catalogue, KEEP_DAYS};

fn read_catalogue(folder: &Path) -> Result<Catalogue, String> {
    std::fs::read_to_string(folder.join("recording.json"))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .ok_or_else(|| "that folder is not a recording".to_string())
}

fn read_log(folder: &Path) -> Result<Vec<Value>, String> {
    let text = std::fs::read_to_string(folder.join("log.jsonl")).map_err(|e| format!("the recording's log could not be read: {e}"))?;
    Ok(text.lines().filter_map(|l| serde_json::from_str(l).ok()).collect())
}

/// Whether a log line is a field walk spot or one of its pieces: a photo or a sound.
fn is_field_media(line: &Value) -> bool {
    line["k"] == "request" && matches!(line["m"].as_str(), Some("field.add" | "field.part"))
}

/// The phones in a recording (#530), by seat: `{ slot, avatar, mood, items, media, joined }` in
/// seat order. `avatar` and `mood` make the fun name the phone showed ("Sunny Fox"), so the
/// organiser can ask which one someone was. `items` is every line the seat left; `media` how
/// many field walk spots (photos, sounds).
pub fn recording_seats(folder: &Path) -> Result<Vec<Value>, String> {
    struct Seat {
        items: usize,
        media: usize,
        joined: bool,
        avatar: Option<String>,
        mood: Option<String>,
    }
    let mut seats: BTreeMap<u64, Seat> = BTreeMap::new();
    // The seats the start snapshot lists, for phones that were there before recording began.
    let start: Value =
        std::fs::read_to_string(folder.join("start.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let listed = |slot: u64, key: &str| -> Option<String> {
        start["state"]["participants"].as_array()?.iter().find(|p| p["slot"].as_u64() == Some(slot))?[key].as_str().map(str::to_string)
    };
    for line in read_log(folder)? {
        let Some(slot) = line["slot"].as_u64() else { continue };
        let seat = seats.entry(slot).or_insert_with(|| Seat {
            items: 0,
            media: 0,
            joined: false,
            avatar: listed(slot, "avatar"),
            mood: listed(slot, "mood"),
        });
        seat.items += 1;
        if line["k"] == "request" && line["m"] == "field.add" {
            seat.media += 1;
        }
        if line["k"] == "join" {
            seat.joined = true;
        }
        if line["m"] == "participant.profile" {
            if let Some(a) = line["p"]["avatar"].as_str() {
                seat.avatar = Some(a.to_string());
            }
            if let Some(m) = line["p"]["mood"].as_str() {
                seat.mood = Some(m.to_string());
            }
        }
    }
    Ok(seats
        .into_iter()
        .map(|(slot, s)| {
            let i = slot as usize;
            let avatar = s.avatar.unwrap_or_else(|| super::AVATARS[i % super::AVATARS.len()].to_string());
            let mood = s.mood.unwrap_or_else(|| super::MOODS[i % super::MOODS.len()].to_string());
            json!({ "slot": slot, "avatar": avatar, "mood": mood, "items": s.items, "media": s.media, "joined": s.joined })
        })
        .collect())
}

/// Takes a participant out of a recording for good (#530): every line their seat left (what
/// they drew, voted, wrote, photographed and recorded, and their consent) goes, and the
/// checkpoints and pictures from their first line on, which could hold what they did; playback
/// replays from the checkpoint before instead. The catalogue notes the date and how many items, not what they were.
/// Returns how many items were removed.
pub fn remove_participant(folder: &Path, slot: u64) -> Result<usize, String> {
    let mut catalogue = read_catalogue(folder)?;
    if !catalogue.finished {
        return Err("stop the recording first".into());
    }
    let text = std::fs::read_to_string(folder.join("log.jsonl")).map_err(|e| format!("the recording's log could not be read: {e}"))?;
    let mut kept = String::new();
    let mut removed = 0;
    let mut first: Option<usize> = None;
    let mut first_t: Option<u64> = None;
    for (i, line) in text.lines().enumerate() {
        let parsed = serde_json::from_str::<Value>(line).ok();
        let theirs = parsed.as_ref().is_some_and(|l| l["slot"].as_u64() == Some(slot));
        if theirs {
            removed += 1;
            first.get_or_insert(i);
            first_t.get_or_insert(parsed.as_ref().and_then(|l| l["t"].as_u64()).unwrap_or(0));
        } else {
            kept.push_str(line);
            kept.push('\n');
        }
    }
    if removed == 0 {
        return Err(format!("nothing from seat {slot} is in this recording"));
    }
    let replace = |name: &str, content: &str| -> Result<(), String> {
        let partial = folder.join(format!("{name}.partial"));
        std::fs::write(&partial, content)
            .and_then(|_| std::fs::rename(&partial, folder.join(name)))
            .map_err(|e| format!("{name} could not be rewritten: {e}"))
    };
    replace("log.jsonl", &kept)?;
    // Checkpoints before their first line hold nothing of theirs, and their line counts stay right.
    let first = first.unwrap_or(0) as u64;
    let checkpoints = std::fs::read_to_string(folder.join("checkpoints.jsonl")).unwrap_or_default();
    let early: String = checkpoints
        .lines()
        .filter(|l| serde_json::from_str::<Value>(l).is_ok_and(|c| c["after"].as_u64().unwrap_or(u64::MAX) <= first))
        .map(|l| format!("{l}\n"))
        .collect();
    replace("checkpoints.jsonl", &early)?;
    // Pictures of the table from then on could show what they drew (#523): they go too.
    let first_t = first_t.unwrap_or(0);
    let pictures = super::feeds::pictures(folder);
    let (before, after): (Vec<Value>, Vec<Value>) = pictures.into_iter().partition(|p| p["t"].as_u64().unwrap_or(u64::MAX) < first_t);
    for picture in &after {
        if let Some(file) = picture["file"].as_str().filter(|f| !f.contains(['/', '\\']) && !f.starts_with('.')) {
            let _ = std::fs::remove_file(folder.join("pictures").join(file));
        }
    }
    if !after.is_empty() {
        replace("pictures.jsonl", &before.iter().map(|p| format!("{p}\n")).collect::<String>())?;
    }
    catalogue.events = catalogue.events.saturating_sub(removed as u64);
    catalogue.phones = recording_seats(folder)?.iter().filter(|s| s["joined"] == true).count();
    catalogue.removals.push(json!({ "date": day(unix_ms()), "items": removed }));
    write_json(&folder.join("recording.json"), &catalogue).map_err(|e| format!("the recording could not be saved: {e}"))?;
    Ok(removed)
}

/// Keeps a recording one more year (#530). A reason is required and is saved with the date.
pub fn keep_recording_longer(folder: &Path, reason: &str) -> Result<Catalogue, String> {
    let mut catalogue = read_catalogue(folder)?;
    let reason = text(&json!({ "reason": reason }), "reason", 400)?;
    if reason.is_empty() {
        return Err("say why it is kept longer".into());
    }
    let now = unix_ms();
    // A year from today, or from the day it was due if that is later.
    let from = if catalogue.keep_until.as_str() > day(now).as_str() { day_ms(&catalogue.keep_until).unwrap_or(now) } else { now };
    catalogue.keep_until = day(from + KEEP_DAYS * 86_400_000);
    catalogue.kept_longer.push(json!({ "date": day(now), "until": catalogue.keep_until, "reason": reason }));
    write_json(&folder.join("recording.json"), &catalogue).map_err(|e| format!("the recording could not be saved: {e}"))?;
    Ok(catalogue)
}

/// Unix milliseconds at the start of a `YYYY-MM-DD` day, in UTC.
fn day_ms(date: &str) -> Option<u64> {
    let mut parts = date.split('-').map(|p| p.parse::<i64>().ok());
    let (y, m, d) = (parts.next()??, parts.next()??, parts.next()??);
    // Howard Hinnant's days-from-civil.
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    u64::try_from(days).ok().map(|d| d * 86_400_000)
}

/// What the export dialog says before a recording leaves this computer (#530): how many field
/// walk spots (photos and sounds) it holds, and the table's files that are not to be shared.
pub fn export_checks(folder: &Path, table: &Path) -> Result<Value, String> {
    let media = read_log(folder)?.iter().filter(|l| l["k"] == "request" && l["m"] == "field.add").count();
    let restricted: Vec<String> = mrs_site::Site::load(table)
        .map(|site| mrs_site::restricted(&mrs_site::data_sources(&site)).into_iter().map(|s| s.file.clone()).collect())
        .unwrap_or_default();
    Ok(json!({ "media": media, "restricted": restricted }))
}

/// Writes a copy of the log without field walk photos and sounds, for an export that leaves
/// them out (#530). Returns the copy's path, in `scratch`.
pub fn log_without_media(folder: &Path, scratch: &Path) -> Result<std::path::PathBuf, String> {
    let text = std::fs::read_to_string(folder.join("log.jsonl")).map_err(|e| format!("the recording's log could not be read: {e}"))?;
    let kept: String =
        text.lines().filter(|l| !serde_json::from_str::<Value>(l).is_ok_and(|v| is_field_media(&v))).map(|l| format!("{l}\n")).collect();
    std::fs::create_dir_all(scratch).map_err(|e| e.to_string())?;
    let out = scratch.join("log.jsonl");
    std::fs::write(&out, kept).map_err(|e| e.to_string())?;
    Ok(out)
}

/// A value fit for a research export: numbers and yes/no as they are, short ids (`sunlight`,
/// `layer.on`) kept, and any other words left out unless `words` is on. Field walk pieces never
/// go in: their photos and sounds are left out, or written as files beside it.
fn plain(value: &Value, words: bool) -> Value {
    match value {
        Value::String(s) if words => Value::String(s.clone()),
        Value::String(s) if s.len() <= 40 && s.chars().all(|c| c.is_ascii_alphanumeric() || "_.:-/".contains(c)) => {
            Value::String(s.clone())
        }
        Value::String(_) => json!("[words left out]"),
        Value::Array(list) => Value::Array(list.iter().map(|v| plain(v, words)).collect()),
        Value::Object(map) => {
            Value::Object(map.iter().filter(|(k, _)| k.as_str() != "name").map(|(k, v)| (k.clone(), plain(v, words))).collect())
        }
        other => other.clone(),
    }
}

/// What a research export holds (#530).
#[derive(Debug, Clone, Copy, Default)]
pub struct ResearchExport {
    /// Free text people typed (words, notes) instead of "[words left out]".
    pub words: bool,
    /// Field walk spots: their place and kind, without the photo or sound itself.
    pub spots: bool,
}

/// An anonymised export for research and publication (#530), as a zip at `out`: `about.json`
/// (the session's purpose, day, length, chapters, how many took part, the notice version; no
/// facilitator or contact), `events.json` and `events.csv` (time in seconds from the start,
/// who as "Participant 1", "Participant 2" or "Operator", what, details). Seats become numbers
/// in the order they first appear. Typed names, devices and surfaces are never in it.
pub fn research_export(folder: &Path, out: &Path, options: ResearchExport) -> Result<usize, String> {
    let catalogue = read_catalogue(folder)?;
    let mut people: BTreeMap<u64, usize> = BTreeMap::new();
    let mut events = Vec::new();
    for line in read_log(folder)? {
        let k = line["k"].as_str().unwrap_or_default();
        if !matches!(k, "request" | "join" | "leave" | "chapter" | "consent") {
            continue;
        }
        if line["m"] == "field.part" || (line["m"] == "field.add" && !options.spots) {
            continue;
        }
        if line["m"] == "participant.profile" {
            continue;
        }
        let who = match line["slot"].as_u64() {
            Some(slot) => {
                let next = people.len() + 1;
                format!("Participant {}", *people.entry(slot).or_insert(next))
            }
            None if k == "chapter" => String::new(),
            None => "Operator".to_string(),
        };
        let what = match k {
            "request" => line["m"].as_str().unwrap_or_default().to_string(),
            other => other.to_string(),
        };
        let mut details = match k {
            "request" => plain(&line["p"], options.words),
            "consent" => json!({ "join": line["join"], "version": line["version"] }),
            "chapter" => plain(&json!({ "title": line["title"] }), options.words),
            _ => json!({}),
        };
        if line["m"] == "field.add" {
            // A spot's place and kind, never its photo or sound.
            if let Some(map) = details.as_object_mut() {
                map.retain(|k, _| matches!(k.as_str(), "id" | "kind" | "lon" | "lat"));
            }
        }
        let seconds = line["t"].as_u64().unwrap_or(0) as f64 / 1000.0;
        events.push(json!({ "t": seconds, "who": who, "what": what, "details": details }));
    }
    let about = json!({
        "format": 1,
        "kind": "MR Studio recorded session, anonymised for research",
        "purpose": catalogue.purpose,
        "date": catalogue.date,
        "length_s": catalogue.length as f64 / 1000.0,
        "chapters": catalogue.chapters.iter().map(|c| json!({ "t": c.t as f64 / 1000.0, "title": if options.words { json!(c.title) } else { Value::Null } })).collect::<Vec<_>>(),
        "participants": people.len(),
        "consent_version": catalogue.consent_version,
        "words": options.words,
        "spots": options.spots,
        "removals": catalogue.removals.len(),
    });
    let mut csv = String::from("t,who,what,details\n");
    for e in &events {
        let quote = |s: &str| format!("\"{}\"", s.replace('"', "\"\""));
        csv.push_str(&format!(
            "{},{},{},{}\n",
            e["t"],
            quote(e["who"].as_str().unwrap_or_default()),
            quote(e["what"].as_str().unwrap_or_default()),
            quote(&e["details"].to_string())
        ));
    }
    let partial = out.with_extension("zip.partial");
    let written = (|| -> Result<(), Box<dyn std::error::Error>> {
        let mut zip = zip::ZipWriter::new(std::fs::File::create(&partial)?);
        let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (name, body) in [
            ("about.json", serde_json::to_string_pretty(&about)? + "\n"),
            ("events.json", serde_json::to_string_pretty(&events)? + "\n"),
            ("events.csv", csv),
        ] {
            zip.start_file(name, options)?;
            zip.write_all(body.as_bytes())?;
        }
        zip.finish()?.sync_all()?;
        Ok(())
    })();
    if let Err(e) = written {
        let _ = std::fs::remove_file(&partial);
        return Err(format!("the research export could not be written: {e}"));
    }
    std::fs::rename(&partial, out).map_err(|e| format!("the research export could not be written: {e}"))?;
    Ok(events.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days_round_trip() {
        for ms in [0u64, 1_700_000_000_000, 1_764_000_000_000] {
            let d = day(ms);
            assert_eq!(day(day_ms(&d).unwrap()), d);
        }
        assert_eq!(day_ms("1970-01-02"), Some(86_400_000));
    }

    #[test]
    fn research_values_leave_words_out_but_keep_ids_and_numbers() {
        let p = json!({ "layer": "sunlight", "value": 3, "text": "Meet me by the old oak, Anna", "name": "Anna", "on": true });
        let cleaned = plain(&p, false);
        assert_eq!(cleaned["layer"], "sunlight");
        assert_eq!(cleaned["value"], 3);
        assert_eq!(cleaned["on"], true);
        assert_eq!(cleaned["text"], "[words left out]");
        assert!(cleaned.get("name").is_none(), "a typed name never goes in");
        assert_eq!(plain(&p, true)["text"], "Meet me by the old oak, Anna");
    }
}
