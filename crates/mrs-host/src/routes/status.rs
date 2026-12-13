//! What the table is and how it is doing: info, diagnostics, performance, what is kept, the model.

use crate::*;

/// `GET /api/info`: the table and its engine. The session, with the code phones join with, is
/// told to this computer only (#504): a phone has the code from the QR code it scanned.
pub(crate) async fn info(State(state): State<Arc<AppState>>, ConnectInfo(from): ConnectInfo<SocketAddr>) -> Json<Value> {
    let engine = state.engine.info().await.map(|i| json!(i)).unwrap_or(Value::Null);
    let session = if from.ip().is_loopback() { json!(state.hub.session()) } else { Value::Null };
    Json(json!({ "site": state.hub.site(), "engine": engine, "session": session }))
}

#[derive(serde::Deserialize)]
pub(crate) struct DiagnosticsQuery {
    #[serde(default)]
    format: Option<String>,
}

/// How the running table is doing (#260): JSON, or plain text with `?format=text`.
/// How fast the table and controller windows draw, and their costliest layers (#262), for the
/// editor's slow-table warning.
pub(crate) async fn performance_page(State(state): State<Arc<AppState>>) -> axum::response::Response {
    ([(header::CACHE_CONTROL, "no-store")], Json(json!({ "windows": state.health.windows() }))).into_response()
}

pub(crate) async fn diagnostics_page(
    State(state): State<Arc<AppState>>,
    Query(query): Query<DiagnosticsQuery>,
) -> axum::response::Response {
    let report = diagnostics::report(&state).await;
    if query.format.as_deref() == Some("text") {
        return ([(header::CONTENT_TYPE, "text/plain; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], diagnostics::text(&report))
            .into_response();
    }
    ([(header::CACHE_CONTROL, "no-store")], Json(report)).into_response()
}

/// `GET /api/kept`: how much the table keeps for offline use (#516).
pub(crate) async fn kept_page(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    let kept = tokio::task::spawn_blocking(move || kept::measure(&dir)).await.unwrap_or_default();
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({
            "maps": kept.maps, "services": kept.services, "feeds": kept.feeds, "files": kept.files,
            "words": kept::words(kept.total()),
            "limits": { "maps": kept::MAPS_LIMIT, "service": kept::SERVICE_LIMIT, "service_answers": kept::SERVICE_ANSWERS },
        })),
    )
        .into_response()
}

/// `POST /api/kept/clear`: removes the kept tiles, map pictures and service answers (#516).
/// The table fetches them again as it shows them.
pub(crate) async fn kept_clear(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    let removed = tokio::task::spawn_blocking(move || kept::clear(&dir)).await.unwrap_or_default();
    state.health.note(format!("Cleared what the table kept for offline use: {} files, {}.", removed.files, kept::words(removed.bytes)));
    Json(json!({ "removed": removed.files, "bytes": removed.bytes, "words": kept::words(removed.bytes) })).into_response()
}

/// The digital twin mesh. Layout in `docs/contracts/model.md`.
pub(crate) async fn model(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    ([(header::CONTENT_TYPE, "application/octet-stream"), (header::CACHE_CONTROL, "no-cache")], state.twin.read().clone())
}
