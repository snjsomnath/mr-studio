//! Recorded sessions (#520): while recording is on, the host keeps a log of the session.
//!
//! A recording is a folder in the app's own data folder, never in the table's folder:
//!
//! - `recording.json`: the catalogue (name, date, facilitator, purpose, notes, tags,
//!   chapters) and what made it (app and layer versions, the table's id and name).
//! - `start.json`: the start snapshot (#521): `site.json` as it was and the whole session
//!   state every surface was sent.
//! - `log.jsonl`: one line per timed event, appended as it happens, so a crash loses at
//!   most the line being written.
//! - `checkpoints.jsonl` (#524): the session state about once a minute and at each chapter
//!   mark, with how many log lines came before it. Seeking starts from the nearest one and
//!   replays only the lines after it.
//!
//! The format is in `docs/contracts/recording.md`. Every request a surface sends passes
//! through the hub, so the log taps that: a new layer or request is recorded with no code of
//! its own.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Deserialize;

use super::*;

/// The version of the files in a recording folder.
pub const RECORDING_FORMAT: u32 = 1;

/// A recording stops by itself after this long (#522) and says so.
pub const MAX_RECORDING: Duration = Duration::from_secs(8 * 60 * 60);

/// How often a checkpoint of the session state is written while requests come in (#524).
pub const CHECKPOINT_EVERY: Duration = Duration::from_secs(60);

/// How often the table keeps a picture of itself while recording (#523); also at each chapter.
pub const PICTURE_EVERY: Duration = Duration::from_secs(30);

/// How long a recording is kept before Home asks what to do with it (#530): one year.
pub const KEEP_DAYS: u64 = 365;

/// The version of the wording phones agree to (#530). Raise it whenever the notice's standard
/// words change, so a recording says which words its participants saw.
pub const CONSENT_VERSION: u32 = 1;

/// Requests that only read, or that are about recording itself: not in the log.
const NOT_LOGGED: &[&str] = &["site.sources", "history.list", "phones.log"];

/// What the controller shows while a recording runs: the red dot and the time (#522).
#[derive(Debug, Clone, Serialize, JsonSchema)]
pub struct RecordingInfo {
    pub id: String,
    pub name: String,
    /// When it started, Unix milliseconds.
    pub started: u64,
    pub chapters: Vec<Chapter>,
    /// Whether phones are asked first (#530): each phone sees the notice and picks Join or Just
    /// watch, and nothing from it is kept until it picks Join.
    pub consent: bool,
    /// The organiser's own words for the notice, shown under the standard ones. Empty: none.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub notice: String,
    /// Who is responsible and how to reach them (#530), shown on the notice.
    pub contact: String,
    /// The day the recording will be kept until, `YYYY-MM-DD`.
    pub keep_until: String,
    /// The version of the notice's standard words (#530).
    pub consent_version: u32,
    /// Whether the names people type are kept (#530): the notice says so.
    pub keep_names: bool,
}

/// A chapter mark: milliseconds since the start, and an optional title.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
pub struct Chapter {
    pub t: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

/// `recording.json`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Catalogue {
    pub format: u32,
    pub id: String,
    pub name: String,
    /// The day of the session, `YYYY-MM-DD`.
    pub date: String,
    #[serde(default)]
    pub facilitator: String,
    #[serde(default)]
    pub purpose: String,
    /// Context notes from the start, and the wrap-up notes after.
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub chapters: Vec<Chapter>,
    /// Whether the names visitors type are kept (#530). Off by default: the log knows a phone
    /// only by its seat (animal, mood, colour).
    #[serde(default)]
    pub keep_names: bool,
    /// Whether phones were asked before anything from them was kept (#530).
    #[serde(default)]
    pub consent: bool,
    /// The organiser's own words shown to phones with the notice.
    #[serde(default)]
    pub notice: String,
    /// The responsible organiser and how to reach them, shown on the notice (#530).
    #[serde(default)]
    pub contact: String,
    /// The version of the notice's standard words the phones saw (#530). 0: before versions.
    #[serde(default)]
    pub consent_version: u32,
    /// Kept until this day, `YYYY-MM-DD` (#530). After it Home asks to delete it, keep it one
    /// more year with a reason, or export it for research and delete it. Empty: never set.
    #[serde(default)]
    pub keep_until: String,
    /// Each time it was kept longer: `{ date, until, reason }`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub kept_longer: Vec<Value>,
    /// Each participant taken out on request: `{ date, items }`, never what was removed.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub removals: Vec<Value>,
    /// Unix milliseconds.
    pub started: u64,
    /// Length in milliseconds; 0 while it runs.
    #[serde(default)]
    pub length: u64,
    /// Events in the log.
    #[serde(default)]
    pub events: u64,
    /// How many phones took part (picked Join, or joined when phones were not asked).
    #[serde(default)]
    pub phones: usize,
    /// False until it is stopped. A recording left unfinished by a crash is offered to keep.
    #[serde(default)]
    pub finished: bool,
    /// True once the wrap-up is saved.
    #[serde(default)]
    pub wrapped: bool,
    pub table: Value,
    pub app_version: String,
    /// Each layer package's version, by id.
    pub layers: Map<String, Value>,
}

pub(super) struct Recording {
    dir: PathBuf,
    started: Instant,
    log: std::fs::File,
    checkpoints: std::fs::File,
    /// The seats (slots) that picked Join on the notice (#530). Only these are in the log.
    joined: std::collections::HashSet<usize>,
    /// The seats seen joining, for the library's count of phones (#525).
    seen: std::collections::HashSet<usize>,
    /// When the last checkpoint was written, in ms from the start (#524).
    last_checkpoint: u64,
    catalogue: Catalogue,
    /// Set when writing the log failed: the recording stops at the next request.
    failed: Option<String>,
    /// Bytes of outside answers kept so far (#523).
    pub(super) feed_bytes: u64,
    /// When the last picture of each view was kept, in ms from the start (#523).
    pub(super) last_picture: std::collections::HashMap<String, u64>,
}

impl Recording {
    fn ms(&self) -> u64 {
        self.started.elapsed().as_millis() as u64
    }

    pub(super) fn now_ms(&self) -> u64 {
        self.ms()
    }

    pub(super) fn dir(&self) -> &std::path::Path {
        &self.dir
    }

    fn write(&mut self, mut line: Value) {
        line["t"] = json!(self.ms());
        if line["k"] == "join" {
            if let Some(slot) = line["slot"].as_u64() {
                self.seen.insert(slot as usize);
                self.catalogue.phones = self.seen.len();
            }
        }
        let text = line.to_string() + "\n";
        if let Err(e) = self.log.write_all(text.as_bytes()) {
            self.failed.get_or_insert_with(|| format!("the session log could not be written: {e}"));
            return;
        }
        self.catalogue.events += 1;
    }

    /// Appends the session state as it is now after `events` log lines (#524).
    fn checkpoint(&mut self, state: Value) {
        let t = self.ms();
        let line = json!({ "t": t, "after": self.catalogue.events, "state": state }).to_string() + "\n";
        if let Err(e) = self.checkpoints.write_all(line.as_bytes()) {
            self.failed.get_or_insert_with(|| format!("a checkpoint could not be written: {e}"));
        }
        self.last_checkpoint = t;
    }

    fn checkpoint_due(&self) -> bool {
        self.ms().saturating_sub(self.last_checkpoint) >= CHECKPOINT_EVERY.as_millis() as u64
    }

    fn info(&self) -> RecordingInfo {
        RecordingInfo {
            id: self.catalogue.id.clone(),
            name: self.catalogue.name.clone(),
            started: self.catalogue.started,
            chapters: self.catalogue.chapters.clone(),
            consent: self.catalogue.consent,
            notice: self.catalogue.notice.clone(),
            contact: self.catalogue.contact.clone(),
            keep_until: self.catalogue.keep_until.clone(),
            consent_version: self.catalogue.consent_version,
            keep_names: self.catalogue.keep_names,
        }
    }

    /// Whether what this seat sends may be kept (#530).
    fn keeps(&self, slot: Option<usize>) -> bool {
        !self.catalogue.consent || slot.is_some_and(|slot| self.joined.contains(&slot))
    }
}

/// The phones in a snapshot or checkpoint: without the names they typed unless the organiser
/// keeps names (#530).
fn seats(inner: &Inner, keep_names: bool) -> Value {
    let mut list = inner.participants();
    if !keep_names {
        list.iter_mut().for_each(|p| p.name = None);
    }
    json!(list)
}

pub(super) fn unix_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// `YYYY-MM-DD` for Unix milliseconds, in UTC.
pub(super) fn day(ms: u64) -> String {
    let days = (ms / 86_400_000) as i64;
    // Howard Hinnant's civil-from-days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Where recordings are kept when nothing else is set: `MRS_RECORDINGS_DIR`, or a
/// `recordings` folder in the desktop app's data folder, the same one Home reads (#525).
pub fn default_recordings_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("MRS_RECORDINGS_DIR") {
        return PathBuf::from(dir);
    }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    let data = if cfg!(target_os = "macos") {
        home.join("Library/Application Support")
    } else if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| home.join("AppData/Roaming"))
    } else {
        std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".local/share"))
    };
    data.join("app.mrstudio.studio").join("recordings")
}

pub(super) fn text(p: &Value, key: &str, max: usize) -> Result<String, String> {
    match &p[key] {
        Value::Null => Ok(String::new()),
        Value::String(s) if s.chars().count() <= max => Ok(s.trim().to_string()),
        Value::String(_) => Err(format!("{key} is longer than {max} characters")),
        _ => Err(format!("{key} is text")),
    }
}

/// This computer's host details (#839), in the recordings folder: never in a table, so a shared
/// table carries nobody's contact.
const HOST_FILE: &str = "host.json";

/// Who is responsible for this computer's recordings and how to reach them, and the organiser's
/// own words on the phones' notice (#530, #839). Set in Settings › This computer › Recording.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct HostDetails {
    #[serde(default)]
    pub contact: String,
    #[serde(default)]
    pub notice: String,
}

/// This computer's host details, or None before any are set.
pub fn host_details(dir: &Path) -> Option<HostDetails> {
    let text = std::fs::read_to_string(dir.join(HOST_FILE)).ok()?;
    serde_json::from_str::<HostDetails>(&text).ok().filter(|d| !d.contact.trim().is_empty() || !d.notice.trim().is_empty())
}

/// Saves them; both empty forgets them.
pub fn save_host_details(dir: &Path, details: &HostDetails) -> Result<(), String> {
    let details = HostDetails {
        contact: details.contact.trim().chars().take(200).collect(),
        notice: details.notice.trim().chars().take(600).collect(),
    };
    let file = dir.join(HOST_FILE);
    if details.contact.is_empty() && details.notice.is_empty() {
        return match std::fs::remove_file(&file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("the host details could not be removed: {e}")),
            _ => Ok(()),
        };
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("the host details could not be saved: {e}"))?;
    write_json(&file, &details).map_err(|e| format!("the host details could not be saved: {e}"))
}

pub(super) fn write_json(path: &Path, value: &impl Serialize) -> std::io::Result<()> {
    let text = serde_json::to_string_pretty(value).map_err(std::io::Error::other)? + "\n";
    let partial = path.with_extension("json.partial");
    std::fs::write(&partial, text)?;
    std::fs::rename(partial, path)
}

/// Every recording in `dir`, newest first (#525).
pub fn list_recordings(dir: &Path) -> Vec<Catalogue> {
    let mut list: Vec<Catalogue> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| std::fs::read_to_string(entry.path().join("recording.json")).ok())
        .filter_map(|text| serde_json::from_str(&text).ok())
        .collect();
    list.sort_by_key(|c| std::cmp::Reverse(c.started));
    list
}

impl Hub {
    pub(super) fn recordings_dir(&self) -> PathBuf {
        self.options.recordings_dir.clone().unwrap_or_else(default_recordings_dir)
    }

    /// The recording running now, for the controller's red dot.
    pub fn recording(&self) -> Option<RecordingInfo> {
        self.recording.lock().as_ref().map(Recording::info)
    }

    /// Writes a request to the log, while the hub's lock is held so the log keeps the order
    /// the requests were handled in.
    pub(super) fn record_request(&self, inner: &Inner, role: Role, surface: u64, method: &str, p: &Value) {
        if NOT_LOGGED.contains(&method) || method.starts_with("recording.") {
            return;
        }
        let due = {
            let mut recording = self.recording.lock();
            let Some(recording) = recording.as_mut() else { return };
            let slot = inner.seats.iter().find(|s| s.participant.surface == surface).map(|s| s.participant.slot);
            if matches!(role, Role::Phone) && !recording.keeps(slot) {
                // A phone that has not picked Join leaves nothing in the log (#530).
                return;
            }
            let mut p = p.clone();
            if !recording.catalogue.keep_names && method == "participant.profile" {
                // A phone is known by its seat only, unless the organiser keeps names (#530).
                if let Some(p) = p.as_object_mut() {
                    p.remove("name");
                }
            }
            recording.write(json!({ "k": "request", "role": role.name(), "surface": surface, "slot": slot, "m": method, "p": p }));
            recording.checkpoint_due()
        };
        if due {
            self.write_checkpoint(inner);
        }
    }

    /// The state a checkpoint keeps (#524): what the start snapshot keeps, less the site.
    fn checkpoint_state(&self, inner: &Inner) -> Value {
        // session() takes the recording lock itself, so this runs before it is taken.
        let mut session = self.session();
        session.recording = None;
        let keep = self.recording.lock().as_ref().is_some_and(|r| r.catalogue.keep_names);
        json!({ "session": session, "scene": inner.order(), "layers": inner.layers(), "groups": inner.groups(), "participants": seats(inner, keep) })
    }

    /// Writes a checkpoint now, while the hub's lock is held so it falls between two log lines.
    fn write_checkpoint(&self, inner: &Inner) {
        let state = self.checkpoint_state(inner);
        if let Some(recording) = self.recording.lock().as_mut() {
            recording.checkpoint(state);
        }
    }

    /// Puts a hub's layers and session back as a checkpoint has them (#524): which layers are
    /// on, their order, params, shared values, steps, picks and play heads, and the language,
    /// sound and ribbon. The layers themselves come from the hub's own site, so a layer the
    /// checkpoint names and the site no longer has is left out.
    pub fn restore(&self, state: &Value) {
        let mut inner = self.inner.lock();
        let order: Vec<&str> = state["scene"].as_array().map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
        inner.scene.sort_by_key(|i| order.iter().position(|id| *id == i.id).unwrap_or(usize::MAX));
        for instance in inner.scene.iter_mut() {
            let Some(saved) = state["layers"].get(&instance.id) else { continue };
            let s = &mut instance.state;
            s.active = saved["active"].as_bool().unwrap_or(s.active);
            s.intensity = saved["intensity"].as_f64().unwrap_or(s.intensity);
            if let Some(params) = saved["params"].as_object() {
                s.params = params.clone();
            }
            s.shared = saved["shared"].as_object().cloned().unwrap_or_default();
            s.step = serde_json::from_value(saved["step"].clone()).unwrap_or(None);
            s.by = saved["by"].as_str().map(str::to_string);
            s.selection = saved.get("selection").filter(|v| !v.is_null()).cloned();
            s.clock = serde_json::from_value(saved["clock"].clone()).unwrap_or(None);
        }
        for run in inner.groups.iter_mut() {
            let Some(saved) = state["groups"].get(&run.id) else { continue };
            let s = &mut run.state;
            s.active = saved["active"].as_bool().unwrap_or(s.active);
            s.by = saved["by"].as_str().map(str::to_string);
            s.on = saved["on"].as_object().cloned().unwrap_or_default();
            s.step = saved.get("step").filter(|v| !v.is_null()).map(|step| GroupStep {
                index: step["index"].as_u64().unwrap_or(0) as usize,
                count: step["count"].as_u64().unwrap_or(0) as usize,
                own: serde_json::from_value(step["own"].clone()).unwrap_or(None),
                // A checkpoint stands still: playback moves it on by its log.
                playing: false,
                titles: serde_json::from_value(step["titles"].clone()).unwrap_or_default(),
                due: None,
            });
        }
        let session = &state["session"];
        if let Some(language) = session["language"].as_str() {
            *self.language.write() = language.to_string();
        }
        if let Some(sound) = session["sound"].as_bool() {
            *self.sound.write() = sound;
        }
        *self.ribbon.write() = session["ribbon"].as_str().map(str::to_string);
        *self.page.write() = session["page"].as_str().map(str::to_string);
        if let Some(seed) = session["seed"].as_u64() {
            *self.seed.write() = seed as u32;
        }
        self.emit("state.scene", inner.played());
        drop(inner);
        if state.get("participants").is_some() {
            self.restore_seats(&state["participants"]);
        }
        self.emit("session.changed", json!({ "session": self.session() }));
    }

    /// Writes a phone joining or leaving to the log.
    pub(super) fn record_phone(&self, what: &str, surface: u64, slot: Option<usize>) {
        if let Some(recording) = self.recording.lock().as_mut() {
            if recording.keeps(slot) {
                recording.write(json!({ "k": what, "role": "phone", "surface": surface, "slot": slot }));
            }
        }
    }

    /// Whether a phone must answer the recording notice before it may change anything (#530).
    pub(super) fn awaits_consent(&self, inner: &Inner, surface: u64) -> bool {
        let recording = self.recording.lock();
        let Some(recording) = recording.as_ref() else { return false };
        let slot = inner.seats.iter().find(|s| s.participant.surface == surface).map(|s| s.participant.slot);
        slot.is_some() && !recording.keeps(slot)
    }

    /// A phone's answer to the notice (#530): Join keeps what it sends from now on; Just watch
    /// gives up its seat and it looks around, as a phone at a full table does (#462).
    fn consent(&self, surface: u64, p: &Value) -> Result<Value, String> {
        let join = p["join"].as_bool().ok_or("say join: true or false")?;
        let mut inner = self.inner.lock();
        let slot = inner.seats.iter().find(|s| s.participant.surface == surface).map(|s| s.participant.slot);
        {
            let mut recording = self.recording.lock();
            let recording = recording.as_mut().ok_or("nothing is being recorded")?;
            // A record of consent (#530): which seat answered what, to which words. Just watch
            // leaves only this line: nothing the phone does is kept.
            let version = recording.catalogue.consent_version;
            recording.write(json!({ "k": "consent", "slot": slot, "join": join, "version": version }));
            if join {
                let slot = slot.ok_or("this phone has no seat")?;
                if recording.joined.insert(slot) {
                    recording.write(json!({ "k": "join", "role": "phone", "surface": surface, "slot": slot }));
                }
                return Ok(json!({ "joined": true }));
            }
        }
        if let Some(at) = inner.seats.iter().position(|s| s.participant.surface == surface) {
            // The connection stays open: only the seat goes.
            inner.seats.remove(at);
            let now = Instant::now();
            inner.watching.push(Watcher { surface, allowance: self.options.phone_requests_per_second as f64, refilled: now });
            self.emit("state.participants", json!({ "participants": inner.participants() }));
        }
        Ok(json!({ "watching": true }))
    }

    /// Stops a recording that ran too long or whose log cannot be written, and says why.
    pub(super) fn recording_limits(&self) {
        let why = {
            let recording = self.recording.lock();
            match recording.as_ref() {
                Some(r) if r.failed.is_some() => r.failed.clone(),
                Some(r) if r.started.elapsed() >= MAX_RECORDING => Some("the recording reached 8 hours and stopped by itself".to_string()),
                _ => None,
            }
        };
        if let Some(why) = why {
            tracing::warn!("{why}");
            let _ = self.stop_recording();
            self.emit("recording.stopped", json!({ "why": why }));
        }
    }

    /// `recording.*` requests (#521, #522). Only the operator's screens record.
    pub(super) fn recording_request(&self, role: Role, surface: u64, method: &str, p: &Value) -> Result<Value, String> {
        if method == "recording.consent" {
            if role != Role::Phone {
                return Err("only a phone answers the recording notice".into());
            }
            return self.consent(surface, p);
        }
        if !matches!(role, Role::Tv | Role::Dev | Role::Guide) {
            return Err("only the operator records a session".into());
        }
        match method {
            "recording.start" => self.start_recording(p),
            "recording.chapter" => {
                let title = text(p, "title", 80)?;
                let inner = self.inner.lock();
                let state = self.checkpoint_state(&inner);
                let info = {
                    let mut recording = self.recording.lock();
                    let recording = recording.as_mut().ok_or("nothing is being recorded")?;
                    let chapter = Chapter { t: recording.ms(), title: (!title.is_empty()).then_some(title) };
                    recording.catalogue.chapters.push(chapter.clone());
                    recording.write(json!({ "k": "chapter", "title": chapter.title }));
                    // Each chapter is a place to jump to, so it gets a checkpoint (#524).
                    recording.checkpoint(state);
                    recording.info()
                };
                drop(inner);
                self.emit("session.changed", json!({ "session": self.session() }));
                Ok(json!({ "recording": info }))
            }
            "recording.stop" => {
                let catalogue = self.stop_recording()?;
                Ok(json!({ "recording": catalogue }))
            }
            "recording.wrapup" => self.wrap_up(p),
            "recording.list" => Ok(json!({ "recordings": list_recordings(&self.recordings_dir()) })),
            "recording.status" => Ok(json!({ "recording": self.recording() })),
            "recording.host" => self.host_details(p),
            other => Err(format!("unknown method '{other}'")),
        }
    }

    /// `recording.host` (#839): this computer's host details (who is responsible and how to
    /// reach them, the notice for phones), or `{ set: { contact, notice } }` to change them.
    /// Their home is Settings › This computer › Recording; a browser has no Settings window.
    fn host_details(&self, p: &Value) -> Result<Value, String> {
        let dir = self.recordings_dir();
        if let Some(set) = p.get("set") {
            let details = HostDetails { contact: text(set, "contact", 200)?, notice: text(set, "notice", 600)? };
            save_host_details(&dir, &details)?;
        }
        Ok(json!({ "host": host_details(&dir) }))
    }

    fn start_recording(&self, p: &Value) -> Result<Value, String> {
        let name = text(p, "name", 120)?;
        let keep_names = p["keep_names"].as_bool().unwrap_or(false);
        // Phones are always asked first (#530): nothing from a phone is kept without its yes.
        if p["consent"] == false {
            return Err("phones are always asked before they are recorded".into());
        }
        let consent = true;
        // Who is responsible and the notice come from this computer's host details (#839), unless
        // the request says them itself (the command line, the MCP, tests).
        let host = host_details(&self.recordings_dir()).unwrap_or_default();
        let notice = if p.get("notice").is_some() { text(p, "notice", 600)? } else { host.notice };
        let contact = if p.get("contact").is_some() { text(p, "contact", 200)? } else { host.contact };
        // The notice must say who is responsible and how to reach them (#530).
        if contact.is_empty() {
            return Err("add who is responsible for recordings and how to reach them in Settings › This computer › Recording".into());
        }
        let (facilitator, purpose, notes) = (text(p, "facilitator", 120)?, text(p, "purpose", 400)?, text(p, "notes", 4000)?);
        let started = unix_ms();
        let date = match text(p, "date", 10)? {
            d if d.is_empty() => day(started),
            d if d.len() == 10 && d.as_bytes()[4] == b'-' && d.as_bytes()[7] == b'-' => d,
            _ => return Err("date is YYYY-MM-DD".into()),
        };
        let info = self.info.read().clone();
        let name = if name.is_empty() { format!("{} {date}", info.name) } else { name };
        let site_json: Value = std::fs::read_to_string(self.site.dir.join("site.json"))
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .ok_or("site.json could not be read for the recording")?;
        let layers: Map<String, Value> = self
            .catalog()
            .iter()
            .map(|d| (d.manifest["id"].as_str().unwrap_or_default().to_string(), d.manifest["version"].clone()))
            .collect();

        // The snapshot and the switch happen under the hub's lock, so no request falls between.
        let inner = self.inner.lock();
        let mut session = self.session();
        session.recording = None;
        let mut recording = self.recording.lock();
        if recording.is_some() {
            return Err("a recording is already running; stop it first".into());
        }
        let id = format!("{}-{:06x}", date, random_u64() % 0x100_0000);
        let dir = self.recordings_dir().join(&id);
        let io = |e: std::io::Error| format!("the recording could not be started in {}: {e}", dir.display());
        std::fs::create_dir_all(&dir).map_err(io)?;
        let start = json!({
            "format": RECORDING_FORMAT,
            "site": site_json,
            "state": {
                "protocol": PROTOCOL,
                "session": session,
                "site": info,
                "participants": seats(&inner, keep_names),
            },
        });
        let mut start = start;
        if let (Some(state), Value::Object(played)) = (start["state"].as_object_mut(), inner.played()) {
            state.extend(played);
        }
        write_json(&dir.join("start.json"), &start).map_err(io)?;
        let catalogue = Catalogue {
            format: RECORDING_FORMAT,
            id: id.clone(),
            name,
            date,
            facilitator,
            purpose,
            notes,
            tags: Vec::new(),
            chapters: Vec::new(),
            keep_names,
            consent,
            notice,
            contact,
            consent_version: CONSENT_VERSION,
            keep_until: day(started + KEEP_DAYS * 86_400_000),
            kept_longer: Vec::new(),
            removals: Vec::new(),
            started,
            length: 0,
            events: 0,
            phones: 0,
            finished: false,
            wrapped: false,
            table: json!({ "id": info.id, "name": info.name }),
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            layers,
        };
        write_json(&dir.join("recording.json"), &catalogue).map_err(io)?;
        let open = |name: &str| std::fs::OpenOptions::new().create(true).append(true).open(dir.join(name));
        let log = open("log.jsonl").map_err(io)?;
        let checkpoints = open("checkpoints.jsonl").map_err(io)?;
        let joined = std::collections::HashSet::new();
        let new = Recording {
            dir,
            started: Instant::now(),
            log,
            checkpoints,
            joined,
            seen: std::collections::HashSet::new(),
            last_checkpoint: 0,
            catalogue,
            failed: None,
            feed_bytes: 0,
            last_picture: std::collections::HashMap::new(),
        };
        let info = new.info();
        *recording = Some(new);
        drop(recording);
        drop(inner);
        self.emit("session.changed", json!({ "session": self.session() }));
        Ok(json!({ "recording": info }))
    }

    /// Stops the recording and keeps it, unfinished until the wrap-up is saved.
    pub fn stop_recording(&self) -> Result<Catalogue, String> {
        let mut recording = self.recording.lock().take().ok_or("nothing is being recorded")?;
        recording.write(json!({ "k": "stop" }));
        recording.catalogue.length = recording.ms();
        recording.catalogue.finished = true;
        let _ = recording.log.flush();
        write_json(&recording.dir.join("recording.json"), &recording.catalogue)
            .map_err(|e| format!("the recording could not be saved: {e}"))?;
        self.emit("session.changed", json!({ "session": self.session() }));
        Ok(recording.catalogue)
    }

    /// `recording.wrapup`: the notes, tags and chapters after a recording stopped, or
    /// `discard: true` to delete it (#522).
    fn wrap_up(&self, p: &Value) -> Result<Value, String> {
        let id = p["id"].as_str().ok_or("say which recording: id")?;
        if self.recording.lock().as_ref().is_some_and(|r| r.catalogue.id == id) {
            return Err("stop the recording first".into());
        }
        let dir = self.recordings_dir();
        if p["discard"] == true {
            let folder = recording_folder(&dir, id)?;
            std::fs::remove_dir_all(&folder).map_err(|e| format!("the recording could not be deleted: {e}"))?;
            return Ok(json!({ "discarded": id }));
        }
        let catalogue = edit_recording(&dir, id, p, true)?;
        Ok(json!({ "recording": catalogue }))
    }
}

/// The folder of recording `id` in `dir`, refusing ids that would reach outside it.
pub fn recording_folder(dir: &Path, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || id.contains(['/', '\\']) || id.starts_with('.') {
        return Err("not a recording".into());
    }
    let folder = dir.join(id);
    if !folder.join("recording.json").is_file() {
        return Err(format!("no recording '{id}'"));
    }
    Ok(folder)
}

/// Changes a recording's catalogue (#522, #525): any of `name`, `facilitator`, `purpose`,
/// `notes`, `tags` and `chapters` in `p`. `wrapped` marks the wrap-up as saved. The catalogue
/// is the only part of a recording that changes after it is made.
pub fn edit_recording(dir: &Path, id: &str, p: &Value, wrapped: bool) -> Result<Catalogue, String> {
    let file = recording_folder(dir, id)?.join("recording.json");
    let mut catalogue: Catalogue =
        std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).ok_or_else(|| format!("no recording '{id}'"))?;
    if !p["name"].is_null() {
        let name = text(p, "name", 120)?;
        if !name.is_empty() {
            catalogue.name = name;
        }
    }
    if !p["facilitator"].is_null() {
        catalogue.facilitator = text(p, "facilitator", 120)?;
    }
    if !p["purpose"].is_null() {
        catalogue.purpose = text(p, "purpose", 400)?;
    }
    if !p["notes"].is_null() {
        catalogue.notes = text(p, "notes", 8000)?;
    }
    if let Some(tags) = p.get("tags").filter(|t| !t.is_null()) {
        let tags: Vec<String> = serde_json::from_value(tags.clone()).map_err(|_| "tags is a list of words".to_string())?;
        catalogue.tags = tags.into_iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).take(20).collect();
    }
    if let Some(chapters) = p.get("chapters").filter(|c| !c.is_null()) {
        let chapters: Vec<Chapter> =
            serde_json::from_value(chapters.clone()).map_err(|_| "chapters is a list of { t, title }".to_string())?;
        catalogue.chapters = chapters.into_iter().filter(|c| catalogue.length == 0 || c.t <= catalogue.length).collect();
        catalogue.chapters.sort_by_key(|c| c.t);
    }
    if wrapped {
        catalogue.finished = true;
        catalogue.wrapped = true;
    }
    write_json(&file, &catalogue).map_err(|e| format!("the recording could not be saved: {e}"))?;
    Ok(catalogue)
}

/// Replays a recording's log onto a hub started from its snapshot, as far as `until`
/// milliseconds (#521, #524). Requests that failed when they were recorded fail the same way
/// again, which changes nothing. Returns how many requests were replayed.
pub fn replay(hub: &Hub, log: &str, until: Option<u64>) -> usize {
    let mut replayed = 0;
    for line in log.lines() {
        let Ok(event) = serde_json::from_str::<Value>(line) else { continue };
        if until.is_some_and(|until| event["t"].as_u64().unwrap_or(0) > until) {
            break;
        }
        super::playback::REPLAY_AT.with(|r| r.set(event["t"].as_u64()));
        if event["k"] == "join" || event["k"] == "leave" {
            hub.replay_seat(&event);
            continue;
        }
        if event["k"] != "request" {
            continue;
        }
        let (Some(role), Some(method)) = (event["role"].as_str().and_then(Role::parse), event["m"].as_str()) else { continue };
        let _ = hub.request(role, event["surface"].as_u64().unwrap_or(0), method, &event["p"]);
        replayed += 1;
    }
    super::playback::REPLAY_AT.with(|r| r.set(None));
    replayed
}

/// Shows a recording at `until` milliseconds on a hub opened on its table (#524): puts back
/// the nearest checkpoint at or before that time (the start snapshot when there is none) and
/// replays only the log lines after it. Works forwards and backwards. A line an older or newer
/// app cannot make sense of fails and changes nothing, and the next checkpoint puts the state
/// right again. Returns how many requests were replayed.
pub fn seek(hub: &Hub, folder: &Path, until: u64) -> Result<usize, String> {
    let read = |name: &str| std::fs::read_to_string(folder.join(name)).map_err(|e| format!("{name} could not be read: {e}"));
    let start: Value = serde_json::from_str(&read("start.json")?).map_err(|e| format!("start.json: {e}"))?;
    let checkpoints = read("checkpoints.jsonl").unwrap_or_default();
    let nearest = checkpoints
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .take_while(|c| c["t"].as_u64().unwrap_or(u64::MAX) <= until)
        .last();
    let (state, after) = match &nearest {
        Some(c) => (&c["state"], c["after"].as_u64().unwrap_or(0) as usize),
        None => (&start["state"], 0),
    };
    hub.restore(state);
    let log = read("log.jsonl")?;
    let rest: String = log.lines().skip(after).map(|l| format!("{l}\n")).collect();
    Ok(replay(hub, &rest, Some(until)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hub::test_support::*;

    /// Who is responsible for a test recording (#530).
    const C: &str = "Test organiser, test@example.org";

    fn scratch_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mrs-recordings-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn days_are_written_as_dates() {
        assert_eq!(day(0), "1970-01-01");
        assert_eq!(day(1_795_788_000_000), "2026-11-27");
        assert_eq!(day(951_782_400_000), "2000-02-29");
    }

    #[test]
    fn a_recorded_session_rebuilds_its_final_state() {
        // #521's done-when: a controller and two phones, then the log alone rebuilds the state.
        let dir = scratch_dir("rebuild");
        let mut hub = scratch_hub("recording");
        hub.options.recordings_dir = Some(dir.clone());
        let code = hub.session().code;
        let phone_a = hub.join(Role::Phone, Some(&code), None).unwrap().surface;

        assert!(hub.request(Role::Phone, phone_a, "recording.start", &json!({})).is_err(), "phones do not record");
        let started =
            hub.request(Role::Tv, 1, "recording.start", &json!({ "facilitator": "Sanjay", "purpose": "Test", "contact": C })).unwrap();
        let id = started["recording"]["id"].as_str().unwrap().to_string();
        assert!(hub.session().recording.is_some(), "the controller shows the red dot");
        assert!(hub.request(Role::Tv, 1, "recording.start", &json!({})).is_err(), "one at a time");

        let phone_b = hub.join(Role::Phone, Some(&code), None).unwrap().surface;
        for phone in [phone_a, phone_b] {
            hub.request(Role::Phone, phone, "recording.consent", &json!({ "join": true })).unwrap();
        }
        hub.request(Role::Tv, 1, "layer.activate", &json!({ "layer": "sunlight", "active": true })).unwrap();
        hub.request(Role::Tv, 1, "layer.set", &json!({ "layer": "sunlight", "params": { "hour": 9.5 } })).unwrap();
        hub.request(Role::Tv, 1, "recording.chapter", &json!({ "title": "Morning" })).unwrap();
        hub.request(Role::Phone, phone_a, "layer.activate", &json!({ "layer": "trees", "active": true })).unwrap();
        let _ = hub.request(Role::Phone, phone_b, "layer.set", &json!({ "layer": "sunlight", "params": { "hour": 17 } }));
        assert!(hub.request(Role::Tv, 1, "layer.set", &json!({ "layer": "ghost", "params": {} })).is_err());
        hub.request(Role::Tv, 1, "session.language", &json!({ "language": "en" })).unwrap();
        hub.leave(phone_b);
        let stopped = hub.request(Role::Tv, 1, "recording.stop", &json!({})).unwrap();
        assert!(hub.session().recording.is_none());
        assert_eq!(stopped["recording"]["chapters"][0]["title"], "Morning");
        assert!(stopped["recording"]["events"].as_u64().unwrap() >= 8, "{stopped}");

        // A fresh hub on the snapshot's site, with the log replayed, ends where the session did.
        let folder = dir.join(&id);
        let start: Value = serde_json::from_str(&std::fs::read_to_string(folder.join("start.json")).unwrap()).unwrap();
        assert!(start["state"]["layers"]["sunlight"].is_object(), "the snapshot holds the session state");
        assert_eq!(start["site"]["id"], "sample");
        let log = std::fs::read_to_string(folder.join("log.jsonl")).unwrap();
        assert!(log.lines().any(|l| l.contains("\"k\":\"join\"")), "joins are logged");
        assert!(log.lines().any(|l| l.contains("\"k\":\"leave\"")), "leaves are logged");
        let again = scratch_hub_with("recording-again", |dir| {
            std::fs::write(dir.join("site.json"), serde_json::to_string_pretty(&start["site"]).unwrap()).unwrap();
        });
        // The phones come back as the log says, in the same seats.
        let code = again.session().code;
        let (a, b) =
            (again.join(Role::Phone, Some(&code), None).unwrap().surface, again.join(Role::Phone, Some(&code), None).unwrap().surface);
        assert_eq!((a, b), (phone_a, phone_b));
        assert!(replay(&again, &log, None) >= 6);
        assert_eq!(again.welcome(0)["state"]["layers"], hub.welcome(0)["state"]["layers"]);
        assert_eq!(again.welcome(0)["state"]["scene"], hub.welcome(0)["state"]["scene"]);

        // The wrap-up: notes, tags, a renamed chapter. Then it is in the list.
        let wrapped = hub
            .request(
                Role::Tv,
                1,
                "recording.wrapup",
                &json!({ "id": id, "notes": "Went well", "tags": ["workshop", " "], "chapters": [{ "t": 5, "title": "Start" }] }),
            )
            .unwrap();
        assert_eq!(wrapped["recording"]["tags"], json!(["workshop"]));
        assert_eq!(wrapped["recording"]["wrapped"], true);
        let list = hub.request(Role::Dev, 0, "recording.list", &json!({})).unwrap();
        assert_eq!(list["recordings"][0]["id"], id.as_str());
        assert_eq!(list["recordings"][0]["facilitator"], "Sanjay");
        assert!(hub.request(Role::Tv, 1, "recording.wrapup", &json!({ "id": "../x" })).is_err());
        // Home's Edit details (#525) changes the catalogue only; the phones taking part are counted.
        let edited = edit_recording(&dir, &id, &json!({ "facilitator": "Guide", "tags": ["open day"], "chapters": null }), false).unwrap();
        assert_eq!(
            (edited.facilitator.as_str(), edited.tags.clone(), edited.chapters.len()),
            ("Guide", vec!["open day".to_string()], wrapped["recording"]["chapters"].as_array().unwrap().len())
        );
        assert_eq!(edited.phones, 2, "two phones joined");
        assert!(edit_recording(&dir, "../etc", &json!({}), false).is_err());
        hub.request(Role::Tv, 1, "recording.wrapup", &json!({ "id": id, "discard": true })).unwrap();
        assert!(!folder.exists());
    }

    #[test]
    fn seeking_to_a_checkpoint_shows_what_replaying_everything_shows() {
        // #524's done-when: the state at each checkpoint, reached by seeking forwards and
        // backwards, equals the state from replaying every event from the start to that time.
        let dir = scratch_dir("seek");
        let mut hub = scratch_hub("seek");
        hub.options.recordings_dir = Some(dir.clone());
        let tv = |method: &str, p: Value| {
            std::thread::sleep(Duration::from_millis(3));
            hub.request(Role::Tv, 1, method, &p).unwrap()
        };
        let id = tv("recording.start", json!({ "contact": C }))["recording"]["id"].as_str().unwrap().to_string();
        tv("layer.activate", json!({ "layer": "sunlight", "active": true }));
        tv("layer.set", json!({ "layer": "sunlight", "params": { "hour": 9.5 } }));
        tv("recording.chapter", json!({ "title": "Morning" }));
        tv("layer.set", json!({ "layer": "sunlight", "params": { "hour": 12 } }));
        tv("layer.activate", json!({ "layer": "trees", "active": false }));
        tv("session.language", json!({ "language": "sv" }));
        tv("recording.chapter", json!({ "title": "Noon" }));
        tv("layer.set", json!({ "layer": "sunlight", "params": { "hour": 17 } }));
        tv("layer.activate", json!({ "layer": "sunlight", "active": false }));
        let end = tv("recording.stop", json!({}))["recording"]["length"].as_u64().unwrap();
        let folder = dir.join(&id);
        let checkpoints: Vec<Value> =
            std::fs::read_to_string(folder.join("checkpoints.jsonl")).unwrap().lines().map(|l| serde_json::from_str(l).unwrap()).collect();
        assert_eq!(checkpoints.len(), 2, "one at each chapter");
        let log = std::fs::read_to_string(folder.join("log.jsonl")).unwrap();
        let start: Value = serde_json::from_str(&std::fs::read_to_string(folder.join("start.json")).unwrap()).unwrap();
        let site = |dir: &std::path::Path| std::fs::write(dir.join("site.json"), start["site"].to_string()).unwrap();
        let state = |hub: &Hub| {
            let w = hub.welcome(0)["state"].clone();
            (w["scene"].clone(), w["layers"].clone(), w["session"]["language"].clone())
        };

        let player = scratch_hub_with("seek-player", site);
        let mut times: Vec<u64> = checkpoints.iter().map(|c| c["t"].as_u64().unwrap()).collect();
        times.extend([end, 1, times[0] - 1, times[1], times[0], 0]);
        for (n, t) in times.into_iter().enumerate() {
            let replayed = seek(&player, &folder, t).unwrap();
            let fresh = scratch_hub_with(&format!("seek-fresh-{n}"), site);
            let everything = replay(&fresh, &log, Some(t));
            assert!(replayed <= everything, "a checkpoint saves replaying");
            assert_eq!(state(&player), state(&fresh), "at {t} ms");
        }
        assert_eq!(state(&player).2, "en", "back at the start");
        seek(&player, &folder, checkpoints[1]["t"].as_u64().unwrap()).unwrap();
        assert_eq!(state(&player).2, "sv");
        assert_eq!(layer_of(&player, "trees")["active"], false);
    }

    #[test]
    fn a_recording_knows_phones_by_their_seat_unless_names_are_kept() {
        // #530: the names visitors type are left out of the log and the snapshots by default.
        for keep in [false, true] {
            let dir = scratch_dir(&format!("names-{keep}"));
            let mut hub = scratch_hub(&format!("names-{keep}"));
            hub.options.recordings_dir = Some(dir.clone());
            let code = hub.session().code;
            let early = hub.join(Role::Phone, Some(&code), None).unwrap().surface;
            hub.request(Role::Phone, early, "participant.profile", &json!({ "name": "Ada Lovelace" })).unwrap();
            let id = hub.request(Role::Tv, 1, "recording.start", &json!({ "keep_names": keep, "contact": C })).unwrap()["recording"]["id"]
                .as_str()
                .unwrap()
                .to_string();
            hub.request(Role::Phone, early, "recording.consent", &json!({ "join": true })).unwrap();
            hub.request(Role::Phone, early, "participant.profile", &json!({ "name": "Grace Hopper", "avatar": "whale" })).unwrap();
            hub.request(Role::Tv, 1, "recording.chapter", &json!({})).unwrap();
            hub.request(Role::Tv, 1, "recording.stop", &json!({})).unwrap();
            let folder = dir.join(&id);
            let all: String = ["start.json", "log.jsonl", "checkpoints.jsonl", "recording.json"]
                .iter()
                .map(|f| std::fs::read_to_string(folder.join(f)).unwrap())
                .collect();
            assert_eq!(all.contains("Ada Lovelace"), keep, "the start snapshot");
            assert_eq!(all.contains("Grace Hopper"), keep, "the log and the checkpoint");
            assert!(all.contains("whale"), "the seat itself is kept");
        }
    }

    #[test]
    fn a_phone_is_asked_first_and_just_watching_leaves_nothing_in_the_log() {
        // #530: while recording, a phone changes nothing and is not logged until it picks Join;
        // Just watch frees its seat and it only looks around.
        let dir = scratch_dir("consent");
        let mut hub = scratch_hub("consent");
        hub.options.recordings_dir = Some(dir.clone());
        let code = hub.session().code;
        let started =
            hub.request(Role::Tv, 1, "recording.start", &json!({ "notice": "Workshop for the new square", "contact": C })).unwrap();
        assert_eq!(started["recording"]["consent"], true, "asked by default");
        assert_eq!(hub.session().recording.unwrap().notice, "Workshop for the new square");
        let id = started["recording"]["id"].as_str().unwrap().to_string();
        let (joins, watches) =
            (hub.join(Role::Phone, Some(&code), None).unwrap().surface, hub.join(Role::Phone, Some(&code), None).unwrap().surface);
        let on = |phone: u64| hub.request(Role::Phone, phone, "layer.activate", &json!({ "layer": "trees", "active": false }));
        assert!(on(joins).unwrap_err().contains("answer the notice"));
        assert!(hub.request(Role::Tv, 1, "recording.consent", &json!({ "join": true })).is_err(), "phones only");

        hub.request(Role::Phone, joins, "recording.consent", &json!({ "join": true })).unwrap();
        on(joins).unwrap();
        let answer = hub.request(Role::Phone, watches, "recording.consent", &json!({ "join": false })).unwrap();
        assert_eq!(answer["watching"], true);
        assert_eq!(hub.welcome(0)["state"]["participants"].as_array().unwrap().len(), 1, "the watcher gave up its seat");
        assert!(on(watches).is_err(), "a watcher changes nothing");
        assert_eq!(hub.welcome(watches)["watching"], true);
        hub.request(Role::Tv, 1, "recording.stop", &json!({})).unwrap();

        let log = std::fs::read_to_string(dir.join(&id).join("log.jsonl")).unwrap();
        let phone_lines: Vec<&str> = log.lines().filter(|l| l.contains("\"role\":\"phone\"")).collect();
        assert_eq!(phone_lines.len(), 2, "the Join and the one change: {phone_lines:?}");
        assert!(phone_lines.iter().all(|l| l.contains(&format!("\"surface\":{joins}"))), "nothing from the watcher");

        // A record of consent: each answer, to which words, and nothing else from the watcher.
        let consents: Vec<Value> = log.lines().map(|l| serde_json::from_str::<Value>(l).unwrap()).filter(|l| l["k"] == "consent").collect();
        assert_eq!(consents.len(), 2);
        assert!(consents.iter().all(|c| c["version"] == CONSENT_VERSION && c.get("surface").is_none()));
        assert_eq!(consents.iter().filter(|c| c["join"] == false).count(), 1);

        // Phones are always asked, and a recording says who is responsible (#530).
        assert!(hub
            .request(Role::Tv, 1, "recording.start", &json!({ "consent": false, "contact": C }))
            .unwrap_err()
            .contains("always asked"));
        assert!(hub.request(Role::Tv, 1, "recording.start", &json!({})).unwrap_err().contains("responsible"));
        let catalogue: Catalogue = serde_json::from_str(&std::fs::read_to_string(dir.join(&id).join("recording.json")).unwrap()).unwrap();
        assert_eq!(catalogue.contact, C);
        assert_eq!(catalogue.keep_until, day(catalogue.started + KEEP_DAYS * 86_400_000), "kept one year");
    }

    #[test]
    fn pictures_are_kept_every_half_minute_and_at_chapters() {
        // #523: the host decides which pictures it keeps, so two tables never double them.
        let dir = scratch_dir("pictures");
        let mut hub = scratch_hub("pictures");
        hub.options.recordings_dir = Some(dir.clone());
        assert!(hub.picture_to_keep("table", false).is_none(), "nothing is kept while nothing records");
        hub.request(Role::Tv, 1, "recording.start", &json!({ "contact": C })).unwrap();
        let (folder, t) = hub.picture_to_keep("table", false).expect("the first one is always kept");
        assert!(hub.picture_to_keep("table", false).is_none(), "the next is due in 30 seconds");
        assert!(hub.picture_to_keep("table", true).is_none(), "a chapter right after one is not kept twice");
        assert!(hub.picture_to_keep("controller", false).is_some(), "each view has its own");
        super::super::feeds::keep_picture(&folder, t, "table", &[0xFF, 0xD8, 0xFF, 0]).unwrap();
        let kept = super::super::feeds::pictures(&folder);
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0]["file"], format!("{t}-table.jpg"));
        assert!(folder.join("pictures").join(format!("{t}-table.jpg")).is_file());
        hub.request(Role::Tv, 1, "recording.stop", &json!({})).unwrap();
    }

    #[test]
    fn a_participant_can_be_taken_out_and_research_exports_are_anonymous() {
        // #530: Remove this participant, keep longer with a reason, and the research export.
        let dir = scratch_dir("privacy");
        let mut hub = scratch_hub("privacy");
        hub.options.recordings_dir = Some(dir.clone());
        let code = hub.session().code;
        let id = hub.request(Role::Tv, 1, "recording.start", &json!({ "contact": C, "keep_names": true })).unwrap()["recording"]["id"]
            .as_str()
            .unwrap()
            .to_string();
        let (a, b) = (hub.join(Role::Phone, Some(&code), None).unwrap().surface, hub.join(Role::Phone, Some(&code), None).unwrap().surface);
        for phone in [a, b] {
            hub.request(Role::Phone, phone, "recording.consent", &json!({ "join": true })).unwrap();
        }
        hub.request(Role::Phone, a, "participant.profile", &json!({ "name": "Ada Lovelace" })).unwrap();
        hub.request(Role::Phone, a, "layer.activate", &json!({ "layer": "trees", "active": false })).unwrap();
        hub.request(Role::Tv, 1, "recording.chapter", &json!({ "title": "Trees" })).unwrap();
        hub.request(Role::Phone, b, "layer.activate", &json!({ "layer": "trees", "active": true })).unwrap();
        hub.request(Role::Tv, 1, "recording.stop", &json!({})).unwrap();
        let folder = dir.join(&id);
        let seats = super::super::recording_seats(&folder).unwrap();
        assert_eq!(seats.len(), 2);
        let log = std::fs::read_to_string(folder.join("log.jsonl")).unwrap();
        let slot_a = log.lines().map(|l| serde_json::from_str::<Value>(l).unwrap()).find(|l| l["m"] == "participant.profile").unwrap()
            ["slot"]
            .as_u64()
            .unwrap();
        // A picture kept after they joined could show what they did, so it goes with them (#523).
        super::super::feeds::keep_picture(&folder, 9_000_000, "table", &[0xFF, 0xD8, 0xFF, 0]).unwrap();
        let research = folder.with_extension("zip");
        super::super::research_export(&folder, &research, super::super::ResearchExport::default()).unwrap();
        let removed = super::super::remove_participant(&folder, slot_a).unwrap();
        assert!(removed >= 3, "consent, join, profile and the change: {removed}");
        let all: String =
            ["log.jsonl", "checkpoints.jsonl", "recording.json"].iter().map(|f| std::fs::read_to_string(folder.join(f)).unwrap()).collect();
        assert!(!all.contains("Ada Lovelace"), "their name is gone even though names were kept");
        assert!(!all.contains(&format!("\"slot\":{slot_a},")), "nothing of theirs is left");
        let catalogue: Catalogue = serde_json::from_str(&std::fs::read_to_string(folder.join("recording.json")).unwrap()).unwrap();
        assert!(!folder.join("pictures/9000000-table.jpg").exists());
        assert!(super::super::feeds::pictures(&folder).is_empty());
        assert_eq!(catalogue.removals.len(), 1);
        assert_eq!(catalogue.phones, 1);
        // Playback still works from what is left.
        let start: Value = serde_json::from_str(&std::fs::read_to_string(folder.join("start.json")).unwrap()).unwrap();
        let player = scratch_hub_with("privacy-player", |d: &std::path::Path| {
            std::fs::write(d.join("site.json"), start["site"].to_string()).unwrap()
        });
        seek(&player, &folder, catalogue.length).unwrap();
        assert_eq!(layer_of(&player, "trees")["active"], true, "the other phone's change is still there");

        // The research export: numbered participants, no names, no contact, no facilitator.
        let zip = std::fs::read(&research).unwrap();
        let text = String::from_utf8_lossy(&zip);
        assert!(!text.contains("Ada") && !text.contains("example.org"));
        let mut archive = zip::ZipArchive::new(std::fs::File::open(&research).unwrap()).unwrap();
        let mut events = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("events.csv").unwrap(), &mut events).unwrap();
        assert!(events.contains("\"Participant 1\"") && events.contains("\"Participant 2\""), "{events}");
        assert!(!events.contains("participant.profile"));

        // Kept longer only with a reason, which is saved.
        assert!(super::super::keep_recording_longer(&folder, " ").is_err());
        let longer = super::super::keep_recording_longer(&folder, "Paper under review").unwrap();
        assert!(longer.keep_until > catalogue.keep_until);
        assert_eq!(longer.kept_longer[0]["reason"], "Paper under review");
    }

    #[test]
    fn a_recording_takes_this_computers_host_details() {
        // #839: one home for who is responsible, kept beside the recordings, never in the table.
        let dir = scratch_dir("host");
        let mut hub = scratch_hub("recording-host");
        hub.options.recordings_dir = Some(dir.clone());
        assert_eq!(hub.request(Role::Dev, 1, "recording.host", &json!({})).unwrap()["host"], Value::Null);
        let refused = hub.request(Role::Dev, 1, "recording.start", &json!({ "facilitator": "Sanjay" })).unwrap_err();
        assert!(refused.contains("Settings"), "{refused}");
        let set = json!({ "set": { "contact": C, "notice": "For a study of the square" } });
        hub.request(Role::Dev, 1, "recording.host", &set).unwrap();
        assert!(hub.request(Role::Phone, 1, "recording.host", &json!({})).is_err(), "phones do not read them");
        let started = hub.request(Role::Guide, 1, "recording.start", &json!({ "facilitator": "Sanjay" })).unwrap();
        let id = started["recording"]["id"].as_str().unwrap().to_string();
        hub.request(Role::Dev, 1, "recording.stop", &json!({})).unwrap();
        let catalogue: Value = serde_json::from_str(&std::fs::read_to_string(dir.join(&id).join("recording.json")).unwrap()).unwrap();
        assert_eq!((catalogue["contact"].as_str(), catalogue["notice"].as_str()), (Some(C), Some("For a study of the square")));
        assert_eq!(list_recordings(&dir).len(), 1, "the details are not a recording");
        save_host_details(&dir, &HostDetails::default()).unwrap();
        assert_eq!(host_details(&dir), None, "both empty forgets them");
    }

    fn layer_of(hub: &Hub, id: &str) -> Value {
        hub.welcome(0)["state"]["layers"][id].clone()
    }
}
