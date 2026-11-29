//! `POST /api/data/osm` (#310): one OpenStreetMap fetch for several datasets, run as a job on
//! the host so no request has to stay open while Overpass is slow (#794).
//!
//! Overpass can take minutes when it is busy: the CLI got Lindholmen's water in 165 s. The app
//! window's web view gives up on a request long before the host gives up on Overpass, so the
//! editor asks with `wait=<seconds>`: each request waits at most that long and answers 202
//! `{ pending, words, seconds }` until the fetch is done, then 200 with the datasets. A request
//! that is dropped loses nothing: the next one joins the same fetch instead of asking Overpass
//! again (which would also take our second slot there). Without `wait` the request stays open
//! and sends a space every few seconds until the JSON follows (#706), as before.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::Bytes;
use axum::extract::{ConnectInfo, Query, State};
use axum::http::{header, StatusCode};
use axum::response::IntoResponse;
use axum::Json;
use mrs_site::import::Target;
use serde_json::{json, Value};
use std::net::SocketAddr;
use tokio::sync::watch;

use crate::AppState;

/// The fetches running now, or finished and not yet collected, by the datasets they ask for.
#[derive(Default)]
pub struct Jobs(parking_lot::Mutex<HashMap<String, Job>>);

struct Job {
    started: Instant,
    /// `None` while Overpass is being asked, then the answer.
    answer: watch::Receiver<Option<Value>>,
}

/// How long a finished answer waits to be collected before it is let go.
const UNCOLLECTED: Duration = Duration::from_secs(10 * 60);

/// The longest a request with `wait` stays open: well inside the minute a web view allows.
pub const MAX_WAIT: u64 = 25;

/// How often a request without `wait` sends a space to say it is still working (#706).
const KEEP_ALIVE: Duration = Duration::from_secs(5);

/// The name a set of datasets is fetched under: the same datasets, in any order, are one fetch.
fn key(targets: &[Target]) -> String {
    let mut names: Vec<String> = targets.iter().map(|t| format!("{t:?}")).collect();
    names.sort();
    names.join(",")
}

impl Jobs {
    /// The fetch for `targets`: the one already running, or a new one. When it started, and its answer.
    fn join(&self, state: &Arc<AppState>, targets: Vec<Target>) -> (String, Instant, watch::Receiver<Option<Value>>) {
        let key = key(&targets);
        let mut jobs = self.0.lock();
        jobs.retain(|_, job| job.answer.borrow().is_none() || job.started.elapsed() < UNCOLLECTED);
        if let Some(job) = jobs.get(&key) {
            return (key, job.started, job.answer.clone());
        }
        let (tell, answer) = watch::channel(None);
        let state = state.clone();
        tokio::spawn(async move {
            let datasets: Vec<Value> = state
                .fetch_osm_all(&targets)
                .await
                .into_iter()
                .map(|(target, result)| match result {
                    Ok(count) => json!({ "dataset": target.name(), "ok": true, "count": count }),
                    Err(report) => json!({ "dataset": target.name(), "ok": false, "report": report }),
                })
                .collect();
            let _ = tell.send(Some(json!({ "datasets": datasets })));
        });
        let started = Instant::now();
        jobs.insert(key.clone(), Job { started, answer: answer.clone() });
        (key, started, answer)
    }

    /// Lets a finished fetch go once its answer was given, so asking again asks afresh for what failed.
    fn collected(&self, key: &str) {
        let mut jobs = self.0.lock();
        if jobs.get(key).is_some_and(|job| job.answer.borrow().is_some()) {
            jobs.remove(key);
        }
    }
}

/// The answer, if it comes within `limit`.
async fn answer_within(answer: &mut watch::Receiver<Option<Value>>, limit: Duration) -> Option<Value> {
    match tokio::time::timeout(limit, answer.wait_for(Option::is_some)).await {
        Ok(Ok(value)) => value.clone(),
        // The fetch stopped without an answer (it panicked): say so rather than wait for ever.
        Ok(Err(_)) => Some(json!({ "error": "the OpenStreetMap fetch stopped without an answer" })),
        Err(_) => None,
    }
}

#[derive(serde::Deserialize)]
pub struct OsmAllQuery {
    /// Comma-separated import targets, such as `buildings,trees,walkways,data:roads`.
    targets: String,
    /// Seconds to wait for the answer before saying it is still coming (at most [`MAX_WAIT`]).
    wait: Option<u64>,
}

/// `POST /api/data/osm?targets=buildings,trees,walkways,data:roads[&wait=15]` (#310, #794): asks
/// OpenStreetMap once for every target and keeps each answer for the `source=osm` import that
/// follows, which then asks nothing more. Writes nothing. Answers `{ datasets: [{ dataset, ok,
/// count } | { dataset, ok: false, report }] }` (`dataset` as layers know it: `roads` for
/// `data:roads`), in the order asked; with `wait`, 202 `{ pending: true, words, seconds }` while
/// it is still being asked.
pub async fn post(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<OsmAllQuery>,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "data can only be added from this computer" }))).into_response();
    }
    let mut targets = Vec::new();
    for name in query.targets.split(',').map(str::trim).filter(|t| !t.is_empty()) {
        match Target::parse(name) {
            Ok(target) if !targets.contains(&target) => targets.push(target),
            Ok(_) => {}
            Err(error) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response(),
        }
    }
    if targets.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "targets must name at least one dataset" }))).into_response();
    }
    let (key, started, mut answer) = state.osm_jobs.join(&state, targets);
    let no_store = (header::CACHE_CONTROL, "no-store");
    if let Some(wait) = query.wait {
        let wait = Duration::from_secs(wait.min(MAX_WAIT));
        return match answer_within(&mut answer, wait).await {
            Some(value) => {
                state.osm_jobs.collected(&key);
                ([no_store], Json(value)).into_response()
            }
            None => (
                StatusCode::ACCEPTED,
                [no_store],
                Json(json!({ "pending": true, "words": state.osm_status(), "seconds": started.elapsed().as_secs() })),
            )
                .into_response(),
        };
    }
    // The old way (#706): the answer starts at once and a space goes out every few seconds until
    // the JSON follows (JSON allows leading spaces). The fetch goes on, and is kept, even if the
    // page goes away.
    let body = futures_util::stream::unfold(Some((state, key, answer)), |held| async move {
        let (state, key, mut answer) = held?;
        match answer_within(&mut answer, KEEP_ALIVE).await {
            Some(value) => {
                state.osm_jobs.collected(&key);
                Some((Ok::<_, std::convert::Infallible>(Bytes::from(value.to_string())), None))
            }
            None => Some((Ok(Bytes::from_static(b" ")), Some((state, key, answer)))),
        }
    });
    ([(header::CONTENT_TYPE, "application/json"), no_store], axum::body::Body::from_stream(body)).into_response()
}
