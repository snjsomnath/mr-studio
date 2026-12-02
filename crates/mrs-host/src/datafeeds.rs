//! Datasets from web feeds (#820): a site names them under `feeds` in site.json, each fetched
//! through a connection in Sources (which holds the server and any key), page by page, on a timer.
//! The last good answer is kept in `<site>/.mrstudio/feeds/<name>.json`, so a table that is
//! offline still shows it and says how old it is. Surfaces read it at `GET /api/feeds/<name>`,
//! which a recorded session keeps and plays back as it was (`hub::feeds::is_feed`).
//! Contract in docs/contracts/site.md, "Feeds".

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use mrs_site::{Feed, FeedMapping, FeedPaging};
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::Value;

use crate::sources::{Refusal, Sources};

/// Where the last good answers are kept, inside the site folder. Hidden, so a `.mrstable` leaves it out.
pub const DIR: &str = ".mrstudio/feeds";
/// How often the host looks for a feed that is due.
pub const EVERY: Duration = Duration::from_secs(30);
/// After a failed fetch, the wait before the next try, doubling up to the feed's own interval.
const RETRY: Duration = Duration::from_secs(60);
/// The most a feed's joined answer may weigh.
const MAX_BYTES: usize = 32 * 1024 * 1024;

/// How a feed is doing, for `GET /api/feeds` and the editor.
#[derive(Clone, Debug, Default, Serialize, PartialEq)]
pub struct FeedStatus {
    pub id: String,
    pub name: String,
    pub source: String,
    /// Seconds since 1970 of the answer kept now, if there is one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fetched: Option<u64>,
    /// Items in the kept answer's list, when the feed names one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub items: Option<usize>,
    pub pages: u32,
    /// Whether the last try worked.
    pub ok: bool,
    /// What went wrong on the last try, in words: "Add the Göteborg & Co source in Sources".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    /// The source is missing on this computer: the editor offers to add it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub needs_source: bool,
}

/// What a kept answer's side file says.
#[derive(Clone, Debug, Serialize, serde::Deserialize)]
struct Kept {
    fetched: u64,
    pages: u32,
    #[serde(default)]
    items: Option<usize>,
    #[serde(default)]
    content_type: String,
}

#[derive(Default)]
struct Due {
    next: Option<SystemTime>,
    failures: u32,
}

/// The host's feeds: when each is next due and how the last try went.
#[derive(Default)]
pub struct Feeds {
    due: Mutex<HashMap<String, Due>>,
    status: Mutex<BTreeMap<String, FeedStatus>>,
    running: tokio::sync::Mutex<()>,
}

fn now_s() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

pub fn file(site: &Path, id: &str) -> PathBuf {
    site.join(DIR).join(format!("{id}.json"))
}

fn side_file(site: &Path, id: &str) -> PathBuf {
    site.join(DIR).join(format!("{id}.meta.json"))
}

/// The kept answer and its side file, if any.
pub fn kept(site: &Path, id: &str) -> Option<(Vec<u8>, u64, String)> {
    let body = std::fs::read(file(site, id)).ok()?;
    let meta: Option<Kept> = std::fs::read_to_string(side_file(site, id)).ok().and_then(|t| serde_json::from_str(&t).ok());
    let (fetched, kind) = meta.map_or((0, String::new()), |m| (m.fetched, m.content_type));
    Some((body, fetched, if kind.is_empty() { "application/json".into() } else { kind }))
}

/// A value at dotted keys (`data.items`, `links.next`; a number picks from a list).
pub fn at<'a>(value: &'a Value, path: &str) -> Option<&'a Value> {
    path.split('.').filter(|p| !p.is_empty()).try_fold(value, |v, key| match v {
        Value::Array(list) => key.parse::<usize>().ok().and_then(|i| list.get(i)),
        _ => v.get(key),
    })
}

fn at_mut<'a>(value: &'a mut Value, path: &str) -> Option<&'a mut Value> {
    path.split('.').filter(|p| !p.is_empty()).try_fold(value, |v, key| match v {
        Value::Array(list) => key.parse::<usize>().ok().and_then(move |i| list.get_mut(i)),
        _ => v.get_mut(key),
    })
}

/// The feed's first address: the path on the connection's server.
pub fn address(base: &str, path: &str) -> Result<reqwest::Url, String> {
    if path.starts_with("http://") || path.starts_with("https://") {
        return reqwest::Url::parse(path).map_err(|e| e.to_string());
    }
    if path.is_empty() {
        return reqwest::Url::parse(base).map_err(|e| e.to_string());
    }
    // `/v1/events` is from the server's root when the connection's address has no path of its
    // own beyond it; `v1/events` is added to the connection's address.
    let base = reqwest::Url::parse(base).map_err(|e| e.to_string())?;
    if let Some(rest) = path.strip_prefix('/') {
        let mut root = base.clone();
        let prefix = base.path().trim_end_matches('/');
        let joined = if prefix.is_empty() || rest.starts_with(prefix.trim_start_matches('/')) {
            format!("/{rest}")
        } else {
            format!("{prefix}/{rest}")
        };
        let (p, q) = joined.split_once('?').map_or((joined.as_str(), None), |(p, q)| (p, Some(q)));
        root.set_path(p);
        root.set_query(q);
        return Ok(root);
    }
    let with_slash = if base.path().ends_with('/') { base } else { reqwest::Url::parse(&format!("{base}/")).map_err(|e| e.to_string())? };
    with_slash.join(path).map_err(|e| e.to_string())
}

/// The address of page `n` (0 for the first).
pub fn page_address(first: &reqwest::Url, feed: &Feed, n: u32) -> reqwest::Url {
    let Some(pages) = &feed.pages else { return first.clone() };
    let mut url = first.clone();
    let size = pages.size;
    let value = match pages.by {
        FeedPaging::Page => Some((n + 1).to_string()),
        FeedPaging::Offset => Some((n * size.unwrap_or(0)).to_string()),
        FeedPaging::Next => None,
    };
    let keep: Vec<(String, String)> = first
        .query_pairs()
        .filter(|(k, _)| Some(k.as_ref()) != pages.param.as_deref() && Some(k.as_ref()) != pages.size_param.as_deref())
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    {
        let mut query = url.query_pairs_mut();
        query.clear();
        for (k, v) in &keep {
            query.append_pair(k, v);
        }
        if let (Some(param), Some(value)) = (&pages.param, value) {
            query.append_pair(param, &value);
        }
        if let (Some(param), Some(size)) = (&pages.size_param, size) {
            query.append_pair(param, &size.to_string());
        }
    }
    if url.query() == Some("") {
        url.set_query(None);
    }
    url
}

/// Joins pages' lists into the first page's answer, in place.
pub fn join_pages(first: &mut Value, list: &str, more: Vec<Value>) -> usize {
    let mut extra: Vec<Value> = more;
    match at_mut(first, list) {
        Some(Value::Array(items)) => {
            items.append(&mut extra);
            items.len()
        }
        _ => 0,
    }
}

/// Field names that hold pictures, never kept from a feed (their rights are the photographer's);
/// the same words as the SDK's `PICTURE_FIELD`.
const PICTURE_WORDS: [&str; 15] = [
    "image",
    "images",
    "img",
    "thumbnail",
    "thumb",
    "photo",
    "photos",
    "picture",
    "pictures",
    "bild",
    "bilder",
    "media",
    "featured_media",
    "og_image",
    "_links",
];

fn is_picture_or_links(key: &str) -> bool {
    let key = key.to_ascii_lowercase();
    key == "_links" || key.split('_').any(|part| PICTURE_WORDS.contains(&part)) || PICTURE_WORDS.contains(&key.as_str())
}

/// The fields of an item that a mapping reads, as dotted paths (#921).
fn mapped_paths(mapping: &FeedMapping) -> Vec<String> {
    let roles = [
        &mapping.id,
        &mapping.title,
        &mapping.start,
        &mapping.end,
        &mapping.dates,
        &mapping.repeat,
        &mapping.lon,
        &mapping.lat,
        &mapping.place,
        &mapping.address,
        &mapping.category,
        &mapping.link,
        &mapping.free,
    ];
    let mut paths: Vec<String> = roles.into_iter().flatten().cloned().collect();
    // A repeat rule's exceptions sit beside it (`rrule` and `exdate`), read with it.
    if let Some(repeat) = &mapping.repeat {
        if repeat.to_ascii_lowercase().ends_with("rrule") {
            paths.push(format!("{}exdate", &repeat[..repeat.len() - 5]));
        }
    }
    paths.extend(mapping.keep.iter().cloned());
    paths.retain(|p| !p.is_empty());
    paths
}

/// Copies the value at a dotted path of `from` into the same place in `to`.
fn copy_path(from: &Value, to: &mut Value, path: &str) {
    // A key that holds a dot itself is copied whole.
    if let (Some(v), Value::Object(out)) = (from.get(path), &mut *to) {
        out.insert(path.to_string(), v.clone());
        return;
    }
    let keys: Vec<&str> = path.split('.').collect();
    let Some(v) = keys.iter().try_fold(from, |v, k| v.get(*k)) else { return };
    let mut at = to;
    for (i, key) in keys.iter().enumerate() {
        let Value::Object(out) = at else { return };
        if i + 1 == keys.len() {
            out.insert((*key).to_string(), v.clone());
            return;
        }
        at = out.entry((*key).to_string()).or_insert_with(|| Value::Object(Default::default()));
    }
}

/// What is left of a WordPress category (`wp:term`) once the table has what it reads: its name.
fn trim_terms(value: &mut Value) {
    match value {
        Value::Array(list) => list.iter_mut().for_each(trim_terms),
        Value::Object(term) if term.contains_key("name") => term.retain(|k, _| matches!(k.as_str(), "id" | "name" | "slug" | "taxonomy")),
        _ => {}
    }
}

/// Leaves out pictures and link lists anywhere in an item, and all but the name of a category.
fn trim_unread(value: &mut Value) {
    match value {
        Value::Object(fields) => {
            fields.retain(|k, _| !is_picture_or_links(k));
            for (key, v) in fields.iter_mut() {
                if key == "wp:term" {
                    trim_terms(v);
                } else {
                    trim_unread(v);
                }
            }
        }
        Value::Array(list) => {
            // A list of categories or tags ({ id, name, slug, description, count, … }): the table reads their names.
            for entry in list.iter_mut() {
                if entry.get("name").is_some_and(Value::is_string) && entry.get("slug").is_some() {
                    trim_terms(entry);
                } else {
                    trim_unread(entry);
                }
            }
        }
        _ => {}
    }
}

/// Keeps only what the table reads of a feed's answer (#921): the list of items, and of each item
/// the fields its mapping names. Without a mapping (it is guessed on the table), every field
/// stays but pictures, link lists and category details. Göteborg & Co's 3.6 MB answer is mostly
/// categories, pictures and page text the table never shows.
pub fn trim(answer: &mut Value, list: &str, mapping: Option<&FeedMapping>) {
    let paths = mapping.map(mapped_paths).unwrap_or_default();
    let Some(Value::Array(items)) = at_mut(answer, list) else { return };
    for item in items.iter_mut() {
        // GeoJSON features keep their shape; their columns are trimmed like any item's.
        let is_feature = item.get("type").and_then(Value::as_str) == Some("Feature");
        if !paths.is_empty() && !is_feature && item.is_object() {
            let mut kept = Value::Object(Default::default());
            for path in &paths {
                copy_path(item, &mut kept, path);
            }
            *item = kept;
        }
        trim_unread(item);
    }
    if paths.is_empty() {
        return;
    }
    // Only the list: the rest of the answer (map markers, paging) is not read.
    let items = std::mem::take(at_mut(answer, list).expect("the list was found above"));
    let mut lean = Value::Object(Default::default());
    let keys: Vec<&str> = list.split('.').filter(|k| !k.is_empty()).collect();
    if keys.is_empty() || keys.iter().any(|k| k.parse::<usize>().is_ok()) {
        *at_mut(answer, list).expect("the list was found above") = items;
        return;
    }
    let mut at = &mut lean;
    for key in &keys[..keys.len() - 1] {
        at = at.as_object_mut().expect("built as objects").entry((*key).to_string()).or_insert_with(|| Value::Object(Default::default()));
    }
    at.as_object_mut().expect("built as objects").insert(keys[keys.len() - 1].to_string(), items);
    *answer = lean;
}

impl Feeds {
    /// How each of the site's feeds is doing.
    pub fn list(&self, site_dir: &Path, feeds: &BTreeMap<String, Feed>, sources: &Sources) -> Vec<FeedStatus> {
        let status = self.status.lock();
        feeds
            .iter()
            .map(|(id, feed)| {
                let mut s = status.get(id).cloned().unwrap_or_else(|| {
                    let meta: Option<Kept> =
                        std::fs::read_to_string(side_file(site_dir, id)).ok().and_then(|t| serde_json::from_str(&t).ok());
                    FeedStatus {
                        ok: meta.is_some(),
                        fetched: meta.as_ref().map(|m| m.fetched),
                        items: meta.as_ref().and_then(|m| m.items),
                        pages: meta.as_ref().map_or(0, |m| m.pages),
                        ..Default::default()
                    }
                });
                s.id = id.clone();
                s.name = feed.name.clone().unwrap_or_else(|| id.clone());
                s.source = feed.source.clone();
                if sources.connection(&feed.source).is_none() {
                    s.needs_source = true;
                    s.ok = false;
                    s.message = Some(format!("Add the {} source in Sources", feed.source));
                }
                s
            })
            .collect()
    }

    /// Fetches every feed that is due (or `only` now, whether due or not). One run at a time.
    pub async fn run(&self, site_dir: &Path, feeds: &BTreeMap<String, Feed>, sources: &Sources, only: Option<&str>) {
        let _one = self.running.lock().await;
        let now = SystemTime::now();
        self.status.lock().retain(|id, _| feeds.contains_key(id));
        for (id, feed) in feeds {
            if only.is_some_and(|o| o != id) {
                continue;
            }
            let due = {
                let mut due = self.due.lock();
                let entry = due.entry(id.clone()).or_default();
                if entry.next.is_none() {
                    // On start, a kept answer younger than the interval waits out the rest of it.
                    let fresh = std::fs::metadata(file(site_dir, id)).and_then(|m| m.modified()).ok();
                    entry.next = Some(fresh.map_or(now, |at| at + Duration::from_secs_f64(feed.every_min() * 60.0)));
                }
                only.is_some() || entry.next.is_some_and(|next| next <= now)
            };
            if !due {
                continue;
            }
            let result = fetch(feed, sources).await;
            let mut status = FeedStatus { id: id.clone(), ..Default::default() };
            let every = Duration::from_secs_f64(feed.every_min() * 60.0);
            let wait = match result {
                Ok(answer) => {
                    match save(site_dir, id, &answer) {
                        Ok(()) => {
                            status.ok = true;
                            status.fetched = Some(answer.fetched);
                            status.items = answer.items;
                            status.pages = answer.pages;
                            if let Some(note) = answer.note {
                                status.message = Some(note);
                            }
                        }
                        Err(e) => status.message = Some(format!("fetched, but could not keep it: {e}")),
                    }
                    self.due.lock().entry(id.clone()).or_default().failures = 0;
                    every
                }
                Err(refusal) => {
                    tracing::warn!("feed {id}: {}", refusal.message);
                    status.needs_source = refusal.status == 404;
                    status.message =
                        Some(if status.needs_source { format!("Add the {} source in Sources", feed.source) } else { refusal.message });
                    let kept: Option<Kept> =
                        std::fs::read_to_string(side_file(site_dir, id)).ok().and_then(|t| serde_json::from_str(&t).ok());
                    status.fetched = kept.as_ref().map(|k| k.fetched);
                    status.items = kept.as_ref().and_then(|k| k.items);
                    let failures = {
                        let mut due = self.due.lock();
                        let entry = due.entry(id.clone()).or_default();
                        entry.failures += 1;
                        entry.failures
                    };
                    (RETRY * 2u32.saturating_pow(failures.saturating_sub(1).min(8))).min(every)
                }
            };
            self.due.lock().entry(id.clone()).or_default().next = Some(SystemTime::now() + wait);
            self.status.lock().insert(id.clone(), status);
        }
    }
}

/// One feed's joined answer.
pub struct Answer {
    pub body: Vec<u8>,
    pub content_type: String,
    pub pages: u32,
    pub items: Option<usize>,
    pub fetched: u64,
    /// A note for the status, such as "stopped at 50 pages".
    pub note: Option<String>,
}

/// Fetches a feed, every page, through its connection.
pub async fn fetch(feed: &Feed, sources: &Sources) -> Result<Answer, Refusal> {
    let connection =
        sources.connection(&feed.source).ok_or(Refusal { status: 404, message: format!("there is no source called '{}'", feed.source) })?;
    let first = address(&connection.url, &feed.path)
        .map_err(|e| Refusal { status: 400, message: format!("the feed's address is not a web address: {e}") })?;
    let get = |url: reqwest::Url| async move {
        let answer = sources.fetch(&feed.source, url).await?;
        let kind = answer.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
        let body = answer.bytes().await.map_err(|e| Refusal { status: 502, message: e.without_url().to_string() })?;
        Ok::<_, Refusal>((kind, body.to_vec()))
    };
    let (kind, body) = get(page_address(&first, feed, 0)).await?;
    let fetched = now_s();
    let (Some(pages), Some(list)) = (&feed.pages, feed.list.as_deref()) else {
        // A JSON answer with a list is trimmed to what the table reads (#921); any other is kept as it came.
        if let Some(list) = feed.list.as_deref() {
            if let Ok(mut value) = serde_json::from_slice::<Value>(&body) {
                if let Some(items) = at(&value, list).and_then(Value::as_array).map(Vec::len) {
                    trim(&mut value, list, feed.mapping.as_ref());
                    let body = serde_json::to_vec(&value).map_err(|e| Refusal { status: 500, message: e.to_string() })?;
                    return Ok(Answer { body, content_type: "application/json".into(), pages: 1, items: Some(items), fetched, note: None });
                }
            }
        }
        return Ok(Answer { body, content_type: kind, pages: 1, items: None, fetched, note: None });
    };
    let mut joined: Value = serde_json::from_slice(&body)
        .map_err(|_| Refusal { status: 502, message: "the feed's answer is not JSON, so its pages can't be joined".into() })?;
    let count = |v: &Value| at(v, list).and_then(Value::as_array).map_or(0, Vec::len);
    let max = pages.max.unwrap_or(Feed::MAX_PAGES).clamp(1, Feed::MAX_PAGES);
    let mut more = Vec::new();
    let mut weight = body.len();
    let mut n = 1;
    let mut last = joined.clone();
    let mut note = None;
    while n < max {
        let url = match pages.by {
            FeedPaging::Next => match pages.next.as_deref().and_then(|p| at(&last, p)).and_then(Value::as_str).filter(|s| !s.is_empty()) {
                Some(next) => match first.join(next) {
                    Ok(url) => url,
                    Err(_) => break,
                },
                None => break,
            },
            _ => {
                // A short page was the last one.
                if count(&last) == 0 || pages.size.is_some_and(|size| count(&last) < size as usize) {
                    break;
                }
                page_address(&first, feed, n)
            }
        };
        let (_, body) = get(url).await?;
        weight += body.len();
        if weight > MAX_BYTES {
            note = Some(format!("stopped at {n} pages: the feed is over {} MB", MAX_BYTES / 1024 / 1024));
            break;
        }
        let page: Value = serde_json::from_slice(&body)
            .map_err(|_| Refusal { status: 502, message: format!("page {} of the feed is not JSON", n + 1) })?;
        let items: Vec<Value> = at(&page, list).and_then(Value::as_array).cloned().unwrap_or_default();
        if items.is_empty() {
            break;
        }
        more.extend(items);
        last = page;
        n += 1;
    }
    if n == max && note.is_none() && count(&last) > 0 && pages.by != FeedPaging::Next {
        note = Some(format!("stopped at {max} pages"));
    }
    let items = Some(join_pages(&mut joined, list, more));
    trim(&mut joined, list, feed.mapping.as_ref());
    let body = serde_json::to_vec(&joined).map_err(|e| Refusal { status: 500, message: e.to_string() })?;
    Ok(Answer { body, content_type: "application/json".into(), pages: n, items, fetched, note })
}

/// Keeps an answer: the body and its side file, each replaced in one step.
fn save(site_dir: &Path, id: &str, answer: &Answer) -> std::io::Result<()> {
    crate::kept::replace(&file(site_dir, id), &answer.body)?;
    let meta = Kept { fetched: answer.fetched, pages: answer.pages, items: answer.items, content_type: answer.content_type.clone() };
    crate::kept::replace(&side_file(site_dir, id), &serde_json::to_vec(&meta).map_err(std::io::Error::other)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use mrs_site::FeedPages;
    use serde_json::json;

    fn feed(pages: Option<FeedPages>) -> Feed {
        Feed {
            name: None,
            source: "gbg".into(),
            path: "/v1/events?lang=en".into(),
            list: Some("events".into()),
            pages,
            every_min: None,
            preset: None,
            venues: None,
            groups: Vec::new(),
            credit: None,
            licence: None,
            other_group: None,
            other_colour: None,
            mapping: None,
        }
    }

    #[test]
    fn a_path_is_on_the_connections_server() {
        assert_eq!(
            address("https://api.goteborg.com", "/v1/events?lang=en").unwrap().as_str(),
            "https://api.goteborg.com/v1/events?lang=en"
        );
        assert_eq!(address("https://api.example.org/v2", "events").unwrap().as_str(), "https://api.example.org/v2/events");
        assert_eq!(address("https://api.example.org/v2", "/events").unwrap().as_str(), "https://api.example.org/v2/events");
        assert_eq!(address("https://api.example.org/v2", "/v2/events").unwrap().as_str(), "https://api.example.org/v2/events");
        assert_eq!(address("https://api.example.org/cal.ics", "").unwrap().as_str(), "https://api.example.org/cal.ics");
        assert_eq!(address("https://a.org", "https://a.org/x?y=1").unwrap().as_str(), "https://a.org/x?y=1");
    }

    #[test]
    fn pages_are_asked_for_by_number_or_offset() {
        let first = address("https://api.goteborg.com", "/v1/events?lang=en&page=7").unwrap();
        let by_page = feed(Some(FeedPages {
            by: FeedPaging::Page,
            param: Some("page".into()),
            size_param: Some("per_page".into()),
            size: Some(100),
            next: None,
            max: None,
        }));
        assert_eq!(page_address(&first, &by_page, 0).as_str(), "https://api.goteborg.com/v1/events?lang=en&page=1&per_page=100");
        assert_eq!(page_address(&first, &by_page, 2).as_str(), "https://api.goteborg.com/v1/events?lang=en&page=3&per_page=100");
        let by_offset = feed(Some(FeedPages {
            by: FeedPaging::Offset,
            param: Some("start".into()),
            size_param: None,
            size: Some(20),
            next: None,
            max: None,
        }));
        assert_eq!(page_address(&first, &by_offset, 3).as_str(), "https://api.goteborg.com/v1/events?lang=en&page=7&start=60");
        assert_eq!(page_address(&first, &feed(None), 3), first);
    }

    #[test]
    fn pages_lists_are_joined_into_the_first_answer() {
        let mut first = json!({ "events": [1, 2], "paging": { "total": 4 } });
        assert_eq!(join_pages(&mut first, "events", vec![json!(3), json!(4)]), 4);
        assert_eq!(first, json!({ "events": [1, 2, 3, 4], "paging": { "total": 4 } }));
        let mut nested = json!({ "data": { "items": [] } });
        assert_eq!(join_pages(&mut nested, "data.items", vec![json!("a")]), 1);
        assert_eq!(at(&json!({ "links": { "next": "/p2" } }), "links.next"), Some(&json!("/p2")));
        assert_eq!(at(&json!({ "a": [{ "b": 1 }] }), "a.0.b"), Some(&json!(1)));
    }

    /// One Göteborg & Co event as api.goteborg.com sends it (2026-11-30), cut down.
    fn goteborg() -> Value {
        json!({
            "events": [{
                "id": 101, "slug": "julkonsert", "title": { "rendered": "Julkonsert" }, "link": "https://www.goteborg.com/evenemang/julkonsert",
                "content": { "rendered": "<p>A long text the table never shows</p>" },
                "featured_image": { "url": "https://img.example/photo.jpg", "credit": "N.N." },
                "information": { "place": "Konserthuset", "dates": [{ "start": "2026-12-05 19:00", "end": "2026-12-05 21:00" }],
                    "contact": { "location": { "lat": 57.6967, "lng": 11.9792, "address": "Götaplatsen 8" }, "phone": "031-00 00 00" } },
                "pricing": { "free": false, "price": "300 kr" },
                "_links": { "self": [{ "href": "https://api.goteborg.com/x" }] },
                "_embedded": { "wp:term": [[{ "id": 7, "name": "Music & concerts", "slug": "music", "taxonomy": "category", "description": "long", "_links": {} }]] }
            }],
            "paging": { "total": 1 },
            "markers": { "type": "FeatureCollection", "features": [{ "properties": { "thumbnail": "x" } }] }
        })
    }

    #[test]
    fn a_feed_keeps_only_what_its_mapping_reads() {
        let mapping: FeedMapping = serde_json::from_value(json!({
            "id": "id", "title": "title.rendered", "dates": "information.dates", "lat": "information.contact.location.lat",
            "lon": "information.contact.location.lng", "place": "information.place", "address": "information.contact.location.address",
            "category": "_embedded.wp:term", "link": "link", "free": "pricing.free"
        }))
        .unwrap();
        let mut answer = goteborg();
        trim(&mut answer, "events", Some(&mapping));
        assert_eq!(
            answer,
            json!({ "events": [{
                "id": 101, "title": { "rendered": "Julkonsert" }, "link": "https://www.goteborg.com/evenemang/julkonsert",
                "information": { "place": "Konserthuset", "dates": [{ "start": "2026-12-05 19:00", "end": "2026-12-05 21:00" }],
                    "contact": { "location": { "lat": 57.6967, "lng": 11.9792, "address": "Götaplatsen 8" } } },
                "pricing": { "free": false },
                "_embedded": { "wp:term": [[{ "id": 7, "name": "Music & concerts", "slug": "music", "taxonomy": "category" }]] }
            }] })
        );
        // A list deeper in the answer stays where it was.
        let mut nested = json!({ "data": { "items": [{ "title": "A", "photo": "p.jpg", "x": 1 }] }, "meta": {} });
        trim(&mut nested, "data.items", Some(&serde_json::from_value(json!({ "title": "title" })).unwrap()));
        assert_eq!(nested, json!({ "data": { "items": [{ "title": "A" }] } }));
    }

    #[test]
    fn without_a_mapping_only_pictures_links_and_category_details_go() {
        let mut answer = goteborg();
        trim(&mut answer, "events", None);
        let event = &answer["events"][0];
        assert!(event.get("featured_image").is_none() && event.get("_links").is_none());
        assert_eq!(
            event["_embedded"]["wp:term"],
            json!([[{ "id": 7, "name": "Music & concerts", "slug": "music", "taxonomy": "category" }]])
        );
        assert_eq!(event["content"]["rendered"], "<p>A long text the table never shows</p>");
        assert_eq!(event["pricing"]["price"], "300 kr");
        let mut tagged = json!({ "items": [{ "categories": [{ "id": 3, "name": "Jul", "slug": "jul", "description": "long", "count": 40, "meta": {} }] }] });
        trim(&mut tagged, "items", None);
        assert_eq!(tagged["items"][0]["categories"], json!([{ "id": 3, "name": "Jul", "slug": "jul" }]));
        assert_eq!(answer["paging"], json!({ "total": 1 }), "the rest of the answer stays without a mapping");
    }

    #[test]
    fn an_answer_is_kept_and_read_back_with_its_age() {
        let dir = std::env::temp_dir().join(format!("mrs-datafeeds-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let answer = Answer {
            body: b"{\"events\":[1]}".to_vec(),
            content_type: "application/json".into(),
            pages: 1,
            items: Some(1),
            fetched: 1_800_000_000,
            note: None,
        };
        save(&dir, "events", &answer).unwrap();
        let (body, fetched, kind) = kept(&dir, "events").unwrap();
        assert_eq!((body.as_slice(), fetched, kind.as_str()), (b"{\"events\":[1]}".as_slice(), 1_800_000_000, "application/json"));
        assert!(kept(&dir, "other").is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_missing_source_says_to_add_it() {
        let sources = Sources::in_memory();
        let refusal = fetch(&feed(None), &sources).await.err().unwrap();
        assert_eq!(refusal.status, 404);
        let feeds = Feeds::default();
        let mut map = BTreeMap::new();
        map.insert("events".to_string(), feed(None));
        let dir = std::env::temp_dir().join(format!("mrs-datafeeds-missing-{}", std::process::id()));
        let list = feeds.list(&dir, &map, &sources);
        assert!(list[0].needs_source && list[0].message.as_deref() == Some("Add the gbg source in Sources"));
    }

    /// A feed server: `/v1/events?page=N` answers 2, 2 and 1 events, then none; `/down` fails.
    async fn server() -> String {
        use axum::extract::Query;
        let app = axum::Router::new()
            .route(
                "/v1/events",
                axum::routing::get(|Query(q): Query<HashMap<String, String>>| async move {
                    let page: usize = q.get("page").and_then(|p| p.parse().ok()).unwrap_or(1);
                    let sizes = [2, 2, 1];
                    let n = sizes.get(page - 1).copied().unwrap_or(0);
                    axum::Json(json!({ "events": (0..n).map(|i| json!({ "id": format!("{page}-{i}") })).collect::<Vec<_>>(), "paging": { "page": page } }))
                }),
            )
            .route("/down", axum::routing::get(|| async { (axum::http::StatusCode::INTERNAL_SERVER_ERROR, "no") }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        format!("http://{addr}")
    }

    fn connected(url: &str) -> Sources {
        let sources = Sources::in_memory();
        sources
            .save(crate::sources::Change {
                id: Some("gbg".into()),
                kind: Some(crate::sources::Kind::Feed),
                name: Some("Events".into()),
                url: Some(url.into()),
                ..Default::default()
            })
            .unwrap();
        sources
    }

    #[tokio::test]
    async fn every_page_is_fetched_and_joined() {
        let base = server().await;
        let sources = connected(&base);
        let paged = feed(Some(FeedPages {
            by: FeedPaging::Page,
            param: Some("page".into()),
            size_param: Some("per_page".into()),
            size: Some(2),
            next: None,
            max: None,
        }));
        let answer = fetch(&paged, &sources).await.unwrap();
        let body: Value = serde_json::from_slice(&answer.body).unwrap();
        let ids: Vec<&str> = body["events"].as_array().unwrap().iter().map(|e| e["id"].as_str().unwrap()).collect();
        assert_eq!(ids, ["1-0", "1-1", "2-0", "2-1", "3-0"], "a short page is the last");
        assert_eq!((answer.pages, answer.items), (3, Some(5)));
        let capped = feed(Some(FeedPages {
            by: FeedPaging::Page,
            param: Some("page".into()),
            size_param: None,
            size: None,
            next: None,
            max: Some(2),
        }));
        let answer = fetch(&capped, &sources).await.unwrap();
        assert_eq!((answer.pages, answer.items), (2, Some(4)));
        assert_eq!(answer.note.as_deref(), Some("stopped at 2 pages"));
    }

    #[tokio::test]
    async fn the_last_good_answer_stays_when_the_feed_is_down() {
        let base = server().await;
        let sources = connected(&base);
        let dir = std::env::temp_dir().join(format!("mrs-datafeeds-down-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let feeds = Feeds::default();
        let mut map = BTreeMap::new();
        map.insert("events".to_string(), feed(None));
        feeds.run(&dir, &map, &sources, Some("events")).await;
        let (good, fetched, _) = kept(&dir, "events").unwrap();
        assert!(fetched > 0);
        map.get_mut("events").unwrap().path = "/down".into();
        feeds.run(&dir, &map, &sources, Some("events")).await;
        let status = &feeds.list(&dir, &map, &sources)[0];
        assert!(!status.ok && status.fetched == Some(fetched), "{status:?}");
        assert_eq!(kept(&dir, "events").unwrap().0, good, "the kept copy is untouched");
        // Not due again until its interval has passed: a plain run fetches nothing.
        map.get_mut("events").unwrap().path = "/v1/events".into();
        feeds.run(&dir, &map, &sources, None).await;
        assert!(!feeds.list(&dir, &map, &sources)[0].ok);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
