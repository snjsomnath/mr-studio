//! Drawings for Drawing panels and the table's own pictograms, added from where they are used
//! (#763): the "+" beside the point marks and in the Drawing panel's file choice.
use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{ConnectInfo, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use serde_json::json;

use crate::AppState;

#[derive(serde::Deserialize)]
pub(crate) struct DrawingQuery {
    /// The file's own name; the saved name is made safe from it.
    name: String,
    /// A pictogram for point marks (`data/media/icons/`) rather than a panel drawing.
    #[serde(default)]
    icon: bool,
}

/// `POST /api/data/drawing?name=bench.svg&icon=true`: keeps an SVG drawing under `data/media/`,
/// or a pictogram under `data/media/icons/`. From this computer only. Answers `{ path }`.
pub(crate) async fn save(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<DrawingQuery>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "drawings are added from this computer only" }))).into_response();
    }
    let dir = state.site.dir.clone();
    match tokio::task::spawn_blocking(move || mrs_site::media::save_drawing(&dir, &query.name, &body, query.icon)).await {
        Ok(Ok(path)) => Json(json!({ "path": path })).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}
