//! The one Overpass client on this computer (#1192). The app's host, the `mrstudio` command line
//! and the MCP servers built on it all ask OpenStreetMap through here, and they share one shelf on
//! disk (the app's settings folder, `overpass/`):
//!
//! - `turn.lock`: only one of them asks at a time. Overpass bans an address that runs several
//!   queries at once ("one user, one script"); before #1192 each program asked on its own.
//! - `servers.json`: how long each server is left alone, how often it failed in a row, and how
//!   many queries it got today. A restart no longer forgets that a server asked us to wait.
//! - `answers/`: every answer, by query, for [`KEEP_DAYS`] days. Reopening a table, trying again,
//!   a test run or a CLI call asks nothing new; the map changes little in a week.
//!
//! What gets an address banned (overpass.ch, "Banned from overpass-api.de"): asking again after
//! 429 or 406, many bad requests, several queries at once. So: 429, 502, 503 and 504 rest the
//! server 30 s, doubling each time in a row (or its `Retry-After`, if longer); 400 is never asked
//! again; 403 and 406 (we are blocked there) rest it a day; a refused or timed-out connection,
//! which is what a ban looks like from here, rests it 5 minutes, doubling. When every server rests
//! longer than [`WAIT_AT_MOST`], the fetch stops at once and says when to try again.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use mrs_site::osm;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Where OpenStreetMap is asked, in turn, each host once. The main server, overpass-api.de, is
/// not first (#803): the OSM wiki calls it overloaded and asks for alternatives where possible.
/// VK Maps' mirror says it has no request limits and was the fastest in a real Chalmers test
/// (2026-11-29: about 30 s a dataset, against 90-110 s with 502 retries on the main server),
/// so it comes first. overpass.private.coffee also says it has no rate limit, but it did not
/// answer at all that day, so it comes last. (#424: `overpass.kumi.systems` redirects to
/// `overpass.private.coffee`.) `MRS_OVERPASS_URL` replaces the list (a mirror of your own, or a
/// test); several can be given, separated by commas.
const URLS: [&str; 3] = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
];

/// Tries for each part before a fetch gives up, across the servers.
const TRIES: u32 = 4;
/// How long a server may take to accept the connection.
const CONNECT: Duration = Duration::from_secs(10);
/// How long a server may take to start its answer (#603): it may queue a query 15 s for a free
/// slot and then run it for the query's own limit. Hanging up sooner does not stop the work, which
/// keeps holding one of our slots there, so the next try was refused with 429 by our own query.
const FIRST_BYTE: Duration = Duration::from_secs(osm::QUERY_SECONDS + 20);
/// How long the rest of the answer may take once it has started.
const BODY: Duration = Duration::from_secs(osm::QUERY_SECONDS + 30);
/// The longest wait for a free slot that a server's `/api/status` announces before it is asked.
const SLOT_WAIT: u64 = 60;
/// The longest a fetch waits for a resting server before it gives up and says when to try again.
pub const WAIT_AT_MOST: Duration = Duration::from_secs(90);
/// The most queries one server gets from this computer in a day. The main server's guideline for
/// regular use is about 100 a day; a table is a few parts, so this is never reached by a person.
pub const DAILY: u32 = 150;
/// How long an answer is kept on disk.
pub const KEEP_DAYS: u64 = 7;
/// A turn older than this was left by a program that stopped mid-query: the longest query is a
/// slot wait, the first byte and the body, well under this.
const STALE_TURN: Duration = Duration::from_secs(5 * 60);
/// How long a program waits for another one's turn before it gives up.
const TURN_WAIT: Duration = Duration::from_secs(5 * 60);
/// Who is asking, with where to find us, as the Overpass operators ask of every app (#603).
const AGENT: &str = concat!("MR Studio/", env!("CARGO_PKG_VERSION"), " (+https://github.com/snjsomnath/mr-studio)");
/// How many times a part that is too big for its declared budget is cut in quarters (1.2 km,
/// 600 m, 300 m a side).
const HALVINGS: u32 = 2;

/// What a server did with one query, for how long it is then left alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// It answered.
    Answered,
    /// 400: our query is wrong. Not the server's fault, so no rest, but never asked again.
    Wrong,
    /// 429: we asked too often. With its `Retry-After`, in seconds.
    TooMany(Option<u64>),
    /// 502, 503, 504, or any other answer that was not a refusal.
    Busy(Option<u64>),
    /// 403 or 406: this address or this app is blocked there.
    Blocked,
    /// The connection was refused or not accepted in time: down, or a ban.
    Unreachable,
    /// Connected, but no answer started within [`FIRST_BYTE`].
    Silent,
}

/// How long a server is left alone after `outcome`, when it already failed `strikes` times in a row.
pub fn rest_for(outcome: Outcome, strikes: u32) -> Duration {
    let doubled = |first: u64, most: u64| Duration::from_secs(first.saturating_mul(1 << strikes.min(16)).min(most));
    match outcome {
        Outcome::Answered | Outcome::Wrong => Duration::ZERO,
        Outcome::TooMany(after) | Outcome::Busy(after) => doubled(30, 30 * 60).max(Duration::from_secs(after.unwrap_or(0))),
        Outcome::Blocked => Duration::from_secs(24 * 3600),
        Outcome::Unreachable => doubled(5 * 60, 24 * 3600),
        Outcome::Silent => doubled(10 * 60, 24 * 3600),
    }
}

/// The shelf the programs on this computer share: `MRS_OVERPASS_DIR`, else `overpass/` in the
/// app's settings folder, so the app, the CLI and the MCP servers find the same one.
pub fn shelf() -> PathBuf {
    if let Some(dir) = std::env::var_os("MRS_OVERPASS_DIR") {
        return PathBuf::from(dir);
    }
    crate::sources::app_config_dir().unwrap_or_else(|| std::env::temp_dir().join("mrstudio")).join("overpass")
}

fn now_unix() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// One server's record on the shelf.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
struct Record {
    /// Unix seconds until which it is left alone.
    #[serde(default)]
    rest_until: u64,
    /// Failures in a row, for the doubling.
    #[serde(default)]
    strikes: u32,
    /// Why it rests, in words.
    #[serde(default)]
    why: String,
    /// The day (unix days) `asked` counts.
    #[serde(default)]
    day: u64,
    /// Queries it got that day.
    #[serde(default)]
    asked: u32,
}

/// Every server's record, by host (`servers.json`).
type Records = std::collections::BTreeMap<String, Record>;

fn read_records(dir: &Path) -> Records {
    std::fs::read(dir.join("servers.json")).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
}

fn write_records(dir: &Path, records: &Records) {
    let _ = std::fs::create_dir_all(dir);
    let tmp = dir.join("servers.json.tmp");
    if std::fs::write(&tmp, serde_json::to_vec_pretty(records).expect("json")).is_ok() {
        let _ = std::fs::rename(tmp, dir.join("servers.json"));
    }
}

/// A stable name for a query on disk (FNV-1a, 64 bits): the same query in every program and version.
fn query_name(query: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in query.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

/// The kept answer to `query`, if it is younger than [`KEEP_DAYS`].
fn kept(dir: &Path, query: &str) -> Option<Value> {
    let bytes = std::fs::read(dir.join("answers").join(format!("{}.json", query_name(query)))).ok()?;
    let kept: Value = serde_json::from_slice(&bytes).ok()?;
    let fresh = kept["fetched"].as_u64().is_some_and(|at| now_unix().saturating_sub(at) < KEEP_DAYS * 86_400);
    (fresh && kept["query"].as_str() == Some(query)).then(|| kept["answer"].clone())
}

/// Keeps `answer` to `query`, and lets go of answers older than [`KEEP_DAYS`].
fn keep(dir: &Path, query: &str, answer: &Value) {
    let answers = dir.join("answers");
    let _ = std::fs::create_dir_all(&answers);
    let kept = serde_json::json!({ "query": query, "fetched": now_unix(), "answer": answer });
    let _ = std::fs::write(answers.join(format!("{}.json", query_name(query))), kept.to_string());
    let old = Duration::from_secs(KEEP_DAYS * 86_400);
    for entry in std::fs::read_dir(&answers).into_iter().flatten().flatten() {
        if entry.metadata().and_then(|m| m.modified()).is_ok_and(|at| at.elapsed().is_ok_and(|age| age > old)) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// One query at a time inside this program.
static IN_PROCESS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// This program's turn to ask Overpass, across every program on the computer; given back on drop.
struct Turn {
    file: PathBuf,
    _inside: tokio::sync::MutexGuard<'static, ()>,
}

impl Drop for Turn {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.file);
    }
}

impl Turn {
    /// Waits for the turn: first inside this program, then on the shelf's `turn.lock`.
    async fn take(dir: &Path, say: &(dyn Fn(String) + Send + Sync)) -> Result<Turn, String> {
        let inside = IN_PROCESS.lock().await;
        let _ = std::fs::create_dir_all(dir);
        let file = dir.join("turn.lock");
        let started = tokio::time::Instant::now();
        let mut said = false;
        loop {
            match std::fs::OpenOptions::new().write(true).create_new(true).open(&file) {
                Ok(mut f) => {
                    use std::io::Write;
                    let _ = write!(f, "{}", std::process::id());
                    return Ok(Turn { file, _inside: inside });
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    let stale =
                        std::fs::metadata(&file).and_then(|m| m.modified()).is_ok_and(|at| at.elapsed().is_ok_and(|age| age > STALE_TURN));
                    if stale {
                        let _ = std::fs::remove_file(&file);
                        continue;
                    }
                    if started.elapsed() > TURN_WAIT {
                        return Err("another MR Studio program kept asking OpenStreetMap for over 5 minutes".into());
                    }
                    if !said {
                        say("Waiting while another MR Studio window or command asks OpenStreetMap".into());
                        said = true;
                    }
                    tokio::time::sleep(Duration::from_millis(500)).await;
                }
                // A shelf we cannot write to: ask anyway, one at a time inside this program.
                Err(_) => return Ok(Turn { file: dir.join(format!("turn-unwritable-{}", std::process::id())), _inside: inside }),
            }
        }
    }
}

/// The Overpass servers to ask, each host once.
fn urls() -> Vec<String> {
    let listed: Vec<String> = match std::env::var("MRS_OVERPASS_URL") {
        Ok(urls) => urls.split(',').map(|u| u.trim().to_string()).filter(|u| !u.is_empty()).collect(),
        Err(_) => URLS.iter().map(|u| u.to_string()).collect(),
    };
    let mut hosts = Vec::new();
    let mut urls = Vec::new();
    for url in listed {
        let host = server_name(&url);
        if !hosts.contains(&host) {
            hosts.push(host);
            urls.push(url);
        }
    }
    urls
}

/// The name a person knows a server by: its host, with the port when it is not the usual one.
fn server_name(url: &str) -> String {
    let Ok(parsed) = reqwest::Url::parse(url) else { return url.to_string() };
    match (parsed.host_str(), parsed.port()) {
        (Some(host), Some(port)) => format!("{host}:{port}"),
        (Some(host), None) => host.to_string(),
        _ => url.to_string(),
    }
}

/// Asks OpenStreetMap for everything `query_for` asks within `bounds`, in tiles no wider than
/// `osm::TILE_M` (#424) so the main server does not refuse a whole table, and merges the
/// answers. `say` hears which part is being asked and where, in words for the import dialog.
pub async fn ask(
    query_for: &(dyn Fn([f64; 4]) -> String + Sync),
    bounds: [f64; 4],
    say: &(dyn Fn(String) + Send + Sync),
) -> Result<Value, String> {
    ask_servers(&shelf(), urls(), query_for, bounds, say).await
}

/// `ask` on the servers `urls`, sharing the shelf `dir`.
async fn ask_servers(
    dir: &Path,
    urls: Vec<String>,
    query_for: &(dyn Fn([f64; 4]) -> String + Sync),
    bounds: [f64; 4],
    say: &(dyn Fn(String) + Send + Sync),
) -> Result<Value, String> {
    if urls.is_empty() {
        return Err("no Overpass server is set".into());
    }
    let client = reqwest::Client::builder().user_agent(AGENT).connect_timeout(CONNECT).build().map_err(|e| e.to_string())?;
    // Parts still to ask, with how many times each was halved; the first is asked first.
    let mut todo: std::collections::VecDeque<([f64; 4], u32)> = osm::tiles(bounds, osm::TILE_M).into_iter().map(|t| (t, 0)).collect();
    let mut merged = osm::Merge::default();
    let mut servers = Servers { dir: dir.to_path_buf(), urls, current: 0 };
    let mut done = 0;
    while let Some((tile, halved)) = todo.pop_front() {
        let query = query_for(tile);
        let answer = match kept(dir, &query) {
            Some(answer) => answer,
            None => {
                let total = done + 1 + todo.len();
                let part = if total > 1 { format!(", part {} of {total}", done + 1) } else { String::new() };
                match ask_one(&client, &mut servers, &query, &|words| say(format!("{words}{part}"))).await {
                    Ok(answer) => {
                        keep(dir, &query, &answer);
                        answer
                    }
                    // Too much for the budget the query declared (#603 follow-up): ask for each
                    // quarter on its own, so every part stays small enough for a busy server.
                    Err(Failure::TooBig(why)) if halved < HALVINGS => {
                        tracing::info!("OpenStreetMap: {why}; asking for the part in quarters");
                        for quarter in osm::quarters(tile).into_iter().rev() {
                            todo.push_front((quarter, halved + 1));
                        }
                        continue;
                    }
                    Err(Failure::TooBig(why) | Failure::Down(why)) => return Err(why),
                }
            }
        };
        done += 1;
        merged.add(answer);
    }
    Ok(merged.answer())
}

/// Why one Overpass query gave no answer.
#[derive(Debug)]
enum Failure {
    /// The server ran it and stopped: the query needed more time or memory than it declared.
    TooBig(String),
    /// No server answered it, or one said the query itself is wrong (400): asked no more.
    Down(String),
}

/// The error Overpass puts in a successful answer when it stopped a query part-way (#603
/// follow-up): `"remark": "runtime error: Query run out of memory ..."` or `"... timed out ..."`.
/// The elements are then missing or cut short, so the answer must not be used.
pub fn runtime_error(answer: &Value) -> Option<String> {
    let remark = answer.get("remark")?.as_str()?;
    remark.contains("runtime error").then(|| remark.trim().to_string())
}

/// The servers of one fetch; how long each rests is on the shelf, shared with other programs.
struct Servers {
    dir: PathBuf,
    urls: Vec<String>,
    /// The server that answered last: the next part starts there, so a silent one costs once.
    current: usize,
}

impl Servers {
    /// The next server to ask, from the current one on: the first that neither rests nor had its
    /// day's queries, else the one that rests the shortest, with how long it still rests and why.
    /// `None` when every server had its day's queries.
    fn next(&self, records: &Records) -> Option<(usize, Duration, String)> {
        let (now, today) = (now_unix(), now_unix() / 86_400);
        let order: Vec<usize> = (0..self.urls.len()).map(|k| (self.current + k) % self.urls.len()).collect();
        let record = |i: usize| records.get(&server_name(&self.urls[i])).cloned().unwrap_or_default();
        let open: Vec<usize> = order.into_iter().filter(|&i| !(record(i).day == today && record(i).asked >= DAILY)).collect();
        let index = open
            .iter()
            .copied()
            .find(|&i| record(i).rest_until <= now)
            .or_else(|| open.iter().copied().min_by_key(|&i| record(i).rest_until))?;
        let r = record(index);
        Some((index, Duration::from_secs(r.rest_until.saturating_sub(now)), r.why))
    }

    /// Writes down what server `index` did with a query: its rest, its strikes, its day's count.
    /// Returns how long it now rests.
    fn note(&self, records: &mut Records, index: usize, outcome: Outcome, why: &str) -> Duration {
        let record = records.entry(server_name(&self.urls[index])).or_default();
        let today = now_unix() / 86_400;
        if record.day != today {
            (record.day, record.asked) = (today, 0);
        }
        if outcome != Outcome::Unreachable {
            record.asked += 1;
        }
        let rest = rest_for(outcome, record.strikes);
        match outcome {
            Outcome::Answered => (record.strikes, record.rest_until, record.why) = (0, 0, String::new()),
            Outcome::Wrong => {}
            _ => {
                record.rest_until = record.rest_until.max(now_unix() + rest.as_secs());
                record.strikes = record.strikes.saturating_add(1);
                record.why = why.to_string();
            }
        }
        write_records(&self.dir, records);
        rest
    }
}

/// How long a server's `/api/status` text says to wait for one of our slots, in seconds: none
/// when a slot is free or there is no limit, else the soonest "in N seconds".
pub fn slot_wait(status: &str) -> Option<u64> {
    if status.lines().any(|l| l.trim() == "Rate limit: 0") {
        return None;
    }
    if status.lines().any(|l| l.trim_end().ends_with("slots available now.") && !l.trim_start().starts_with("0 ")) {
        return None;
    }
    status
        .lines()
        .filter(|l| l.starts_with("Slot available after:"))
        .filter_map(|l| l.rsplit_once(", in ").and_then(|(_, rest)| rest.split_whitespace().next()?.parse::<i64>().ok()))
        .min()
        .map(|seconds| seconds.max(0) as u64)
}

/// Waits for a free slot when the server says when one frees (#603), instead of asking blind and
/// getting 429. A server without the status page, or one that does not answer it, is just asked.
async fn wait_for_slot(client: &reqwest::Client, url: &str, server: &str, plain: &str, say: &(dyn Fn(String) + Send + Sync)) {
    let Some(status_url) = url.strip_suffix("/interpreter").map(|base| format!("{base}/status")) else { return };
    let ask = client.get(&status_url).timeout(Duration::from_secs(5)).send();
    let Ok(Ok(response)) = tokio::time::timeout(Duration::from_secs(6), ask).await else { return };
    if !response.status().is_success() {
        return;
    }
    let Ok(text) = response.text().await else { return };
    if let Some(seconds) = slot_wait(&text) {
        let seconds = seconds.min(SLOT_WAIT) + 1;
        say(format!("Waiting for a free turn at {plain} ({seconds} s)"));
        tracing::info!("OpenStreetMap: {server} has no free slot for us, waiting {seconds} s");
        tokio::time::sleep(Duration::from_secs(seconds)).await;
    }
}

/// "in 3 min", "in 2 h".
fn in_words(rest: Duration) -> String {
    let minutes = rest.as_secs().div_ceil(60);
    if minutes >= 120 {
        format!("in {} h", minutes.div_ceil(60))
    } else {
        format!("in {minutes} min")
    }
}

/// The seconds a `Retry-After` header asks for.
fn retry_after(response: &reqwest::Response) -> Option<u64> {
    response.headers().get(reqwest::header::RETRY_AFTER)?.to_str().ok()?.trim().parse::<u64>().ok()
}

/// One Overpass query, tried on the servers in turn, one query at a time on this computer. A
/// server that fails rests (see [`rest_for`]) and the next one is asked meanwhile. Returns the
/// answer; the server that gave it becomes the current one.
async fn ask_one(
    client: &reqwest::Client,
    servers: &mut Servers,
    query: &str,
    say: &(dyn Fn(String) + Send + Sync),
) -> Result<Value, Failure> {
    let _turn = Turn::take(&servers.dir, say).await.map_err(Failure::Down)?;
    let mut last = String::new();
    for attempt in 0..TRIES {
        // Read afresh on every try: another program may have written since.
        let mut records = read_records(&servers.dir);
        let Some((index, resting, why)) = servers.next(&records) else {
            return Err(Failure::Down(format!(
                "every OpenStreetMap server had its {DAILY} queries from this computer today; try again tomorrow"
            )));
        };
        let url = servers.urls[index].clone();
        let server = server_name(&url);
        // People see the service, not the host (#712): the main server is "OpenStreetMap", the others its mirrors.
        let plain = if index == 0 { "OpenStreetMap" } else { "an OpenStreetMap mirror" };
        let again = if attempt > 0 { format!(", try {} of {TRIES}", attempt + 1) } else { String::new() };
        if resting > WAIT_AT_MOST {
            let because = if why.is_empty() { last.clone() } else { why };
            return Err(Failure::Down(format!(
                "every OpenStreetMap server asked us to wait; try again {} (last: {because})",
                in_words(resting)
            )));
        }
        if !resting.is_zero() {
            say(format!("OpenStreetMap is busy; asking again in {} s{again}", resting.as_secs().max(1)));
            tokio::time::sleep(resting).await;
        }
        wait_for_slot(client, &url, &server, plain, say).await;
        say(format!("Asking {plain}{again}"));
        let (outcome, words) = match tokio::time::timeout(FIRST_BYTE, client.post(&url).form(&[("data", query)]).send()).await {
            Err(_) => (Outcome::Silent, format!("{server} did not answer within {} s", FIRST_BYTE.as_secs())),
            Ok(Err(e)) if e.is_connect() || e.is_timeout() => {
                (Outcome::Unreachable, format!("{server} did not take the connection (down, or this address is blocked there): {e}"))
            }
            Ok(Err(e)) => (Outcome::Busy(None), format!("{server}: {e}")),
            Ok(Ok(response)) if response.status().is_success() => match tokio::time::timeout(BODY, response.json::<Value>()).await {
                Ok(Ok(value)) => {
                    servers.note(&mut records, index, Outcome::Answered, "");
                    servers.current = index;
                    if let Some(error) = runtime_error(&value) {
                        return Err(Failure::TooBig(format!("{server} stopped the query: {error}")));
                    }
                    return Ok(value);
                }
                Ok(Err(e)) => (Outcome::Busy(None), format!("{server}: {e}")),
                Err(_) => (Outcome::Busy(None), format!("{server} stopped part-way through its answer")),
            },
            Ok(Ok(response)) => {
                let status = response.status().as_u16();
                match status {
                    // The query itself is wrong: asking again, anywhere, only adds bad requests.
                    400 => {
                        let text = response.text().await.unwrap_or_default();
                        let detail: String = text.chars().take(300).collect();
                        servers.note(&mut records, index, Outcome::Wrong, "");
                        return Err(Failure::Down(format!("{server} answered 400, the query is wrong: {detail}")));
                    }
                    429 => (Outcome::TooMany(retry_after(&response)), format!("{server} answered 429: we asked too often")),
                    403 | 406 => (Outcome::Blocked, format!("{server} answered {status}: it blocks this address or app")),
                    _ => (Outcome::Busy(retry_after(&response)), format!("{server} answered {status}")),
                }
            }
        };
        let rest = servers.note(&mut records, index, outcome, &words);
        last = format!("{words}; left alone {}", in_words(rest).trim_start_matches("in "));
        tracing::info!("OpenStreetMap try {} of {TRIES} failed: {last}", attempt + 1);
    }
    Err(Failure::Down(last))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
    use std::sync::Arc;

    /// An empty shelf of its own for one test.
    fn shelf_for(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mrs-overpass-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn a_free_slot_means_no_wait() {
        let status = "Connected as: 1\nCurrent time: 2026-11-26T15:00:00Z\nRate limit: 2\n2 slots available now.\nCurrently running queries (pid, space limit, time limit, start time):\n";
        assert_eq!(slot_wait(status), None);
        assert_eq!(slot_wait("Rate limit: 0\nCurrently running queries:\n"), None);
    }

    #[test]
    fn a_busy_server_says_when_a_slot_frees() {
        let status = "Rate limit: 2\nSlot available after: 2026-11-26T15:00:12Z, in 12 seconds.\nSlot available after: 2026-11-26T15:00:40Z, in 40 seconds.\nCurrently running queries (pid, space limit, time limit, start time):\n";
        assert_eq!(slot_wait(status), Some(12));
        assert_eq!(slot_wait("Rate limit: 2\n1 slots available now.\nSlot available after: x, in 9 seconds.\n"), None);
        assert_eq!(slot_wait("not a status page"), None);
    }

    #[test]
    fn rests_double_and_honour_retry_after() {
        assert_eq!(rest_for(Outcome::TooMany(None), 0), Duration::from_secs(30), "at least 30 s after a 429");
        assert_eq!(rest_for(Outcome::TooMany(None), 2), Duration::from_secs(120));
        assert_eq!(rest_for(Outcome::TooMany(Some(300)), 0), Duration::from_secs(300), "a longer Retry-After wins");
        assert_eq!(rest_for(Outcome::Busy(None), 0), Duration::from_secs(30), "502/503/504 rest like 429");
        assert_eq!(rest_for(Outcome::Busy(None), 40), Duration::from_secs(30 * 60), "capped");
        assert_eq!(rest_for(Outcome::Blocked, 0), Duration::from_secs(24 * 3600));
        assert_eq!(rest_for(Outcome::Unreachable, 1), Duration::from_secs(10 * 60));
        assert_eq!(rest_for(Outcome::Answered, 5), Duration::ZERO);
    }

    #[test]
    fn query_names_are_stable() {
        assert_eq!(query_name(""), "cbf29ce484222325");
        assert_eq!(query_name("a"), "af63dc4c8601ec8c");
    }

    #[test]
    fn a_refusing_server_rests_on_the_shelf_and_the_next_is_asked() {
        let dir = shelf_for("next");
        let servers =
            Servers { dir: dir.clone(), urls: vec!["http://a/api/interpreter".into(), "http://b/api/interpreter".into()], current: 0 };
        let mut records = read_records(&dir);
        assert_eq!(servers.next(&records).unwrap().0, 0);
        servers.note(&mut records, 0, Outcome::TooMany(None), "429");
        assert_eq!(servers.next(&read_records(&dir)).unwrap().0, 1, "another program reading the shelf skips it too");
        servers.note(&mut records, 1, Outcome::Busy(None), "502");
        servers.note(&mut records, 1, Outcome::Busy(None), "502");
        let (index, wait, _) = servers.next(&read_records(&dir)).unwrap();
        assert_eq!(index, 0, "the one that rests the shortest");
        assert!(wait > Duration::from_secs(25) && wait <= Duration::from_secs(30));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_server_that_had_its_day_is_not_asked() {
        let dir = shelf_for("daily");
        let servers = Servers { dir: dir.clone(), urls: vec!["http://a/api/interpreter".into()], current: 0 };
        let mut records = Records::new();
        records.insert("a".into(), Record { day: now_unix() / 86_400, asked: DAILY, ..Default::default() });
        assert!(servers.next(&records).is_none());
        records.get_mut("a").unwrap().day -= 1;
        assert!(servers.next(&records).is_some(), "a new day, a new count");
    }

    /// A stand-in Overpass server: its status page says `status`, and each query gets `code`
    /// with `body`. Returns its interpreter URL and how many queries it got.
    async fn stand_in(status: &'static str, code: u16, body: Value) -> (String, Arc<AtomicUsize>) {
        let asked = Arc::new(AtomicUsize::new(0));
        let count = asked.clone();
        let app = axum::Router::new().route("/api/status", axum::routing::get(move || async move { status })).route(
            "/api/interpreter",
            axum::routing::post(move || {
                let (count, body) = (count.clone(), body.clone());
                async move {
                    count.fetch_add(1, SeqCst);
                    (axum::http::StatusCode::from_u16(code).unwrap(), axum::Json(body))
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/api/interpreter", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (url, asked)
    }

    const FREE: &str = "Rate limit: 2\n2 slots available now.\n";
    const BOUNDS: [f64; 4] = [57.700, 11.970, 57.701, 11.971];

    fn query_for(b: [f64; 4]) -> String {
        format!("[out:json];node({:.6},{:.6},{:.6},{:.6});out;", b[0], b[1], b[2], b[3])
    }

    #[tokio::test]
    async fn too_many_requests_moves_on_and_the_rest_outlives_the_program() {
        let dir = shelf_for("429");
        let (refusing, refused) = stand_in(FREE, 429, serde_json::json!({})).await;
        let (answering, answered) = stand_in(FREE, 200, serde_json::json!({ "elements": [] })).await;
        let started = std::time::Instant::now();
        for k in 0..3 {
            let bounds = [BOUNDS[0] + k as f64 * 0.01, BOUNDS[1], BOUNDS[2] + k as f64 * 0.01, BOUNDS[3]];
            ask_servers(&dir, vec![refusing.clone(), answering.clone()], &query_for, bounds, &|_| {}).await.unwrap();
        }
        assert!(started.elapsed() < Duration::from_secs(10), "no wait while another server is free");
        assert_eq!((refused.load(SeqCst), answered.load(SeqCst)), (1, 3), "the refusing server is asked once, then rests");
        let records = read_records(&dir);
        let rest = records[&server_name(&refusing)].rest_until;
        assert!(rest >= now_unix() + 25, "the rest is on the shelf for the next program");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn answers_are_kept_on_disk_and_not_asked_again() {
        let dir = shelf_for("kept");
        let (url, asked) =
            stand_in(FREE, 200, serde_json::json!({ "elements": [{ "type": "node", "id": 1, "lat": 0.0, "lon": 0.0 }] })).await;
        let first = ask_servers(&dir, vec![url.clone()], &query_for, BOUNDS, &|_| {}).await.unwrap();
        let again = ask_servers(&dir, vec![url], &query_for, BOUNDS, &|_| {}).await.unwrap();
        assert_eq!(first, again);
        assert_eq!(asked.load(SeqCst), 1, "a restart, a retry or another program reads the kept answer");
        assert!(!dir.join("turn.lock").exists(), "the turn is given back");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn a_wrong_query_is_never_asked_again() {
        let dir = shelf_for("400");
        let (first, first_asked) = stand_in(FREE, 400, serde_json::json!({})).await;
        let (second, second_asked) = stand_in(FREE, 200, serde_json::json!({ "elements": [] })).await;
        let error = ask_servers(&dir, vec![first, second], &query_for, BOUNDS, &|_| {}).await.unwrap_err();
        assert!(error.contains("400"), "{error}");
        assert_eq!((first_asked.load(SeqCst), second_asked.load(SeqCst)), (1, 0));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn a_blocked_or_resting_computer_stops_at_once_and_says_when() {
        let dir = shelf_for("blocked");
        let (url, asked) = stand_in(FREE, 406, serde_json::json!({})).await;
        let started = std::time::Instant::now();
        let error = ask_servers(&dir, vec![url.clone()], &query_for, BOUNDS, &|_| {}).await.unwrap_err();
        assert!(error.contains("try again in 24 h"), "{error}");
        assert_eq!(asked.load(SeqCst), 1, "406 is not asked again");
        let error = ask_servers(&dir, vec![url], &query_for, BOUNDS, &|_| {}).await.unwrap_err();
        assert!(error.contains("406"), "says why: {error}");
        assert_eq!(asked.load(SeqCst), 1, "a later fetch does not ask either");
        assert!(started.elapsed() < Duration::from_secs(5));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn a_refused_connection_rests_the_server() {
        let dir = shelf_for("refused");
        // A port nothing listens on.
        let closed = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            format!("http://{}/api/interpreter", listener.local_addr().unwrap())
        };
        let (url, asked) = stand_in(FREE, 200, serde_json::json!({ "elements": [] })).await;
        ask_servers(&dir, vec![closed.clone(), url], &query_for, BOUNDS, &|_| {}).await.unwrap();
        assert_eq!(asked.load(SeqCst), 1);
        let record = &read_records(&dir)[&server_name(&closed)];
        assert!(record.rest_until >= now_unix() + 4 * 60, "{record:?}");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn another_program_holding_the_turn_is_waited_for() {
        let dir = shelf_for("turn");
        std::fs::create_dir_all(&dir).unwrap();
        let lock = dir.join("turn.lock");
        std::fs::write(&lock, "1").unwrap();
        let (url, asked) = stand_in(FREE, 200, serde_json::json!({ "elements": [] })).await;
        let said = parking_lot::Mutex::new(Vec::new());
        // The other program finishes once this one has said it waits for it.
        let say = |words: String| {
            if words.starts_with("Waiting while another MR Studio") {
                assert_eq!(asked.load(SeqCst), 0, "nothing asked while the other program holds the turn");
                let _ = std::fs::remove_file(&lock);
            }
            said.lock().push(words);
        };
        ask_servers(&dir, vec![url], &query_for, BOUNDS, &say).await.unwrap();
        assert_eq!(asked.load(SeqCst), 1);
        assert!(said.lock().iter().any(|w| w.starts_with("Waiting while another MR Studio")), "{:?}", said.lock());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn a_server_with_no_free_slot_is_waited_for() {
        let dir = shelf_for("slot");
        let (url, asked) = stand_in(
            "Rate limit: 2\nSlot available after: 2026-11-26T15:00:01Z, in 1 seconds.\n",
            200,
            serde_json::json!({ "elements": [] }),
        )
        .await;
        let said = parking_lot::Mutex::new(Vec::new());
        let started = std::time::Instant::now();
        ask_servers(&dir, vec![url], &query_for, BOUNDS, &|w| said.lock().push(w)).await.unwrap();
        assert!(started.elapsed() >= Duration::from_secs(2), "waited for the slot");
        assert_eq!(asked.load(SeqCst), 1);
        assert!(said.lock().iter().any(|w| w.starts_with("Waiting for a free turn at OpenStreetMap (2 s)")), "{:?}", said.lock());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_query_stopped_part_way_is_not_an_answer() {
        let stopped = serde_json::json!({ "remark": "runtime error: Query run out of memory using about 64 MB of RAM.", "elements": [] });
        assert!(runtime_error(&stopped).unwrap().contains("out of memory"));
        assert_eq!(runtime_error(&serde_json::json!({ "elements": [] })), None);
        assert_eq!(runtime_error(&serde_json::json!({ "remark": "runtime remark: Timeout is 60 seconds.", "elements": [] })), None);
    }

    #[tokio::test]
    async fn a_part_too_big_for_its_budget_is_asked_in_quarters() {
        let dir = shelf_for("quarters");
        // Runs out of memory for anything wider than 0.005 degrees; answers smaller parts with one
        // node each, whose id says which part asked.
        let asked = Arc::new(AtomicUsize::new(0));
        let count = asked.clone();
        let app = axum::Router::new().route(
            "/api/interpreter",
            axum::routing::post(move |body: String| {
                let count = count.clone();
                async move {
                    let n = count.fetch_add(1, SeqCst) as i64;
                    let query = body.replace("%28", "(").replace("%29", ")").replace("%2C", ",");
                    let inside = query.split_once('(').and_then(|(_, rest)| rest.split_once(')')).map(|(b, _)| b.to_string()).unwrap_or_default();
                    let b: Vec<f64> = inside.split(',').filter_map(|v| v.parse().ok()).collect();
                    if b.len() == 4 && b[3] - b[1] > 0.005 {
                        return axum::Json(serde_json::json!({ "remark": "runtime error: Query run out of memory using about 64 MB of RAM.", "elements": [] }));
                    }
                    axum::Json(serde_json::json!({ "elements": [{ "type": "node", "id": n, "lat": 0.0, "lon": 0.0 }] }))
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/api/interpreter", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        // About 550 m a side: one tile, too big; its quarters (about 0.004 degrees wide) fit.
        let bounds = [57.700, 11.970, 57.705, 11.979];
        let answer = ask_servers(&dir, vec![url], &query_for, bounds, &|_| {}).await.unwrap();
        assert_eq!(answer["elements"].as_array().unwrap().len(), 4, "{answer}");
        assert_eq!(asked.load(SeqCst), 5, "the whole part once, then each quarter");
        let _ = std::fs::remove_dir_all(dir);
    }
}
