//! Pictures of the table kept while a session records, and served while it plays back (#523).
use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{ConnectInfo, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use serde_json::json;

use crate::{hub, AppState};

/// The largest picture a recording keeps of a view (#523).
const MAX_RECORDING_PICTURE: usize = 1024 * 1024;

#[derive(serde::Deserialize)]
pub(crate) struct PictureQuery {
    /// The view it shows: `table`.
    view: String,
    /// Taken at a chapter mark: kept even if one was kept a moment ago.
    #[serde(default)]
    chapter: bool,
}

/// `PUT /api/recording/picture?view=table` (#523): while a session records, the table keeps a
/// small picture of itself every 30 seconds and at each chapter, the ground truth for playback.
/// From this computer only, JPEG only; one that is not due is answered 204 and not kept.
pub(crate) async fn save(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(q): Query<PictureQuery>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "pictures are kept from this computer only" }))).into_response();
    }
    if !matches!(q.view.as_str(), "table" | "controller") {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "view is table or controller" }))).into_response();
    }
    if !body.starts_with(&[0xFF, 0xD8, 0xFF]) || body.len() > MAX_RECORDING_PICTURE {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "expected a JPEG picture under 1 MB" }))).into_response();
    }
    let Some((folder, t)) = state.hub.picture_to_keep(&q.view, q.chapter) else { return StatusCode::NO_CONTENT.into_response() };
    let view = q.view.clone();
    let kept = tokio::task::spawn_blocking(move || hub::feeds::keep_picture(&folder, t, &view, &body)).await;
    match kept {
        Ok(Ok(())) => Json(json!({ "t": t })).into_response(),
        _ => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": "the picture could not be kept" }))).into_response(),
    }
}

/// `GET /api/playback/picture/{file}` (#523): one of the pictures of the recording being played.
pub(crate) async fn played(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(file): axum::extract::Path<String>,
) -> axum::response::Response {
    let Some((folder, pictures)) = state.hub.playback_pictures() else { return StatusCode::NOT_FOUND.into_response() };
    if !pictures.iter().any(|p| p["file"] == file.as_str()) {
        return StatusCode::NOT_FOUND.into_response();
    }
    match tokio::fs::read(folder.join("pictures").join(&file)).await {
        Ok(bytes) => ([(axum::http::header::CONTENT_TYPE, "image/jpeg")], bytes).into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}
