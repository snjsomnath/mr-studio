//! Web feeds (#820): how each is doing, its answer, and the answers kept for a table without a connection.

use crate::*;

/// A web feed's answer, gzipped for a page that takes it (#921): Göteborg & Co's events are a
/// few hundred kB of JSON that phones fetch over the room's Wi-Fi.
pub(crate) async fn gzip_feeds(request: axum::extract::Request, next: axum::middleware::Next) -> axum::response::Response {
    let takes_gzip = request.method() == axum::http::Method::GET
        && hub::feeds::is_feed(request.uri().path())
        && request.headers().get(header::ACCEPT_ENCODING).and_then(|v| v.to_str().ok()).is_some_and(|v| v.contains("gzip"));
    let response = next.run(request).await;
    if !takes_gzip || response.status() != StatusCode::OK || response.headers().contains_key(header::CONTENT_ENCODING) {
        return response;
    }
    let (mut parts, body) = response.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, 64 * 1024 * 1024).await else {
        return (StatusCode::BAD_GATEWAY, "the feed's answer was too large").into_response();
    };
    let packed = tokio::task::spawn_blocking(move || {
        use std::io::Write;
        let mut gz = flate2::write::GzEncoder::new(Vec::with_capacity(bytes.len() / 4), flate2::Compression::fast());
        gz.write_all(&bytes).and_then(|()| gz.finish()).map_err(|_| bytes)
    })
    .await;
    match packed {
        Ok(Ok(gzipped)) => {
            parts.headers.insert(header::CONTENT_ENCODING, header::HeaderValue::from_static("gzip"));
            parts.headers.insert(header::VARY, header::HeaderValue::from_static("accept-encoding"));
            parts.headers.remove(header::CONTENT_LENGTH);
            axum::response::Response::from_parts(parts, axum::body::Body::from(gzipped))
        }
        Ok(Err(bytes)) => axum::response::Response::from_parts(parts, axum::body::Body::from(bytes)),
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "could not pack the feed's answer").into_response(),
    }
}

/// What the outside answered, kept with a recording and given back in its playback (#523).
pub(crate) async fn feeds_kept(
    State(state): State<Arc<AppState>>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    let path = request.uri().path();
    if request.method() != axum::http::Method::GET || !hub::feeds::is_feed(path) {
        return next.run(request).await;
    }
    let url = request.uri().path_and_query().map_or_else(|| path.to_string(), |p| p.as_str().to_string());
    if let Some(played) = state.hub.feed_played(&url) {
        // A recording played back reaches nothing outside: what it kept, or nothing.
        let kept = match played {
            Some((status, kind, file)) => tokio::fs::read(&file).await.ok().map(|body| (status, kind, body)),
            None => None,
        };
        return match kept {
            Some((status, kind, body)) => (
                StatusCode::from_u16(status).unwrap_or(StatusCode::OK),
                [(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "no-store".to_string())],
                body,
            )
                .into_response(),
            None => (StatusCode::NOT_FOUND, "this recording has no answer kept for it").into_response(),
        };
    }
    let response = next.run(request).await;
    if !state.hub.is_recording() {
        return response;
    }
    let (parts, body) = response.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, 64 * 1024 * 1024).await else {
        return (StatusCode::BAD_GATEWAY, "the answer from outside was too large").into_response();
    };
    if let Some((folder, t)) = state.hub.feed_to_keep(bytes.len() as u64) {
        let kind = parts.headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
        let (status, body) = (parts.status.as_u16(), bytes.clone());
        tokio::task::spawn_blocking(move || hub::feeds::keep(&folder, t, &url, status, &kind, &body));
    }
    axum::response::Response::from_parts(parts, axum::body::Body::from(bytes))
}

/// `GET /api/feeds`: how each of the site's web feeds is doing (#820).
pub(crate) async fn feeds_page(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let feeds = state.hub.site().feeds;
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({ "feeds": state.feeds.list(&state.site.dir, &feeds, &state.sources) })))
        .into_response()
}

/// `GET /api/feeds/<id>`: a feed's last good answer, with when it was fetched (#820). Public data,
/// so phones may read it too. A recorded session keeps it and plays it back as it was.
pub(crate) async fn feed_answer(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    if !state.hub.site().feeds.contains_key(&id) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": format!("the table has no feed called '{id}'") }))).into_response();
    }
    let dir = state.site.dir.clone();
    let owned = id.clone();
    match tokio::task::spawn_blocking(move || datafeeds::kept(&dir, &owned)).await.ok().flatten() {
        Some((body, fetched, kind)) => (
            [
                (header::CONTENT_TYPE, kind),
                (header::CACHE_CONTROL, "no-store".to_string()),
                (header::HeaderName::from_static("x-feed-fetched"), fetched.to_string()),
            ],
            body,
        )
            .into_response(),
        None => {
            (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": format!("the '{id}' feed has not been fetched yet") }))).into_response()
        }
    }
}

/// `POST /api/feeds/<id>/refresh`: fetch a feed now, and say how it went.
pub(crate) async fn feed_refresh(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    let feeds = state.hub.site().feeds;
    if !feeds.contains_key(&id) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": format!("the table has no feed called '{id}'") }))).into_response();
    }
    state.feeds.run(&state.site.dir, &feeds, &state.sources, Some(&id)).await;
    let status = state.feeds.list(&state.site.dir, &feeds, &state.sources).into_iter().find(|s| s.id == id);
    ([(header::CACHE_CONTROL, "no-store")], Json(json!(status))).into_response()
}
