//! Maps and sources: base map tiles, WMS, the sources page, signed tiles and addresses, live transit.

use crate::*;

/// `GET /api/basemap/<service>/<z>/<x>/<y>`: a base map tile, kept in the site folder so the
/// table shows its map again without a connection (#37). From this computer only, since it writes to disk.
pub(crate) async fn basemap_tile(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    axum::extract::Path((service, z, x, y)): axum::extract::Path<(String, u32, u32, String)>,
) -> axum::response::Response {
    let Ok(y) = y.split('.').next().unwrap_or("").parse::<u32>() else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "no such tile" }))).into_response();
    };
    // Phones get the tiles around the table for their map (#335), and nothing further afield.
    if !from.ip().is_loopback() && !basemap::near(&state.hub.site().corners, z, x, y) {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "phones get the base map around the table only" }))).into_response();
    }
    match basemap::tile(&state.site.dir, &service, z, x, y).await {
        Ok(bytes) => {
            let kind = basemap::content_type(&bytes);
            ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "max-age=86400")], bytes).into_response()
        }
        Err(why) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": why }))).into_response(),
    }
}

pub(crate) fn refused(refusal: sources::Refusal) -> axum::response::Response {
    (StatusCode::from_u16(refusal.status).unwrap_or(StatusCode::BAD_GATEWAY), Json(json!({ "error": refusal.message }))).into_response()
}

pub(crate) async fn wms_map(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(query): Query<wms::WmsQuery>,
) -> axum::response::Response {
    if query.source.as_deref().is_some_and(|s| !s.is_empty()) {
        if let Err(no) = local(&from, &headers) {
            return *no;
        }
    }
    wms::get_map(&state.site.dir, &state.sources, query).await
}

/// `GET /api/wms/legend`, the query of `/api/wms`: the map's legend as JSON (#1194).
pub(crate) async fn wms_legend(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(query): Query<wms::WmsQuery>,
) -> axum::response::Response {
    if query.source.as_deref().is_some_and(|s| !s.is_empty()) {
        if let Err(no) = local(&from, &headers) {
            return *no;
        }
    }
    wms::get_legend(&state.site.dir, &state.sources, query).await
}

/// `GET /api/wms/layers?url=…[&service=arcgis][&source=<id>]`: the layers a service offers, as
/// `{ layers: [{ name, title }] }` (#306). From this computer only, since it reaches out to any address.
pub(crate) async fn wms_layers(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(query): Query<wms::LayersQuery>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    match wms::layers(&state.sources, query).await {
        Ok(layers) => Json(json!({ "layers": layers })).into_response(),
        Err((status, error)) => (status, Json(json!({ "error": error }))).into_response(),
    }
}

/// `GET /api/sources`: the connections (never their keys) and the kinds that can be added.
pub(crate) async fn sources_page(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    Json(state.sources.page()).into_response()
}

/// `POST /api/sources`, a change (`sources::Change`): adds or edits one, and stores its key in the keychain.
pub(crate) async fn save_source(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Bytes,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    let change: sources::Change = match serde_json::from_slice(&body) {
        Ok(change) => change,
        Err(e) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": e.to_string() }))).into_response(),
    };
    let sources = state.sources.clone();
    match tokio::task::spawn_blocking(move || sources.save(change)).await {
        Ok(Ok(view)) => Json(json!(view)).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

pub(crate) async fn remove_source(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    let sources = state.sources.clone();
    match tokio::task::spawn_blocking(move || sources.remove(&id)).await {
        Ok(Ok(())) => StatusCode::NO_CONTENT.into_response(),
        Ok(Err(error)) => (StatusCode::NOT_FOUND, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

pub(crate) async fn test_source(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    match state.sources.test(&id).await {
        Ok(status) => Json(json!(status)).into_response(),
        Err(error) => (StatusCode::NOT_FOUND, Json(json!({ "error": error }))).into_response(),
    }
}

/// Passes a signed answer on: its type and body, and nothing that names the address.
pub(crate) async fn pass_on(state: &AppState, id: &str, url: reqwest::Url) -> axum::response::Response {
    match state.sources.fetch(id, url).await {
        Ok(answer) => {
            let kind = answer
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("application/octet-stream")
                .to_string();
            match answer.bytes().await {
                Ok(body) => ([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "max-age=300".to_string())], body).into_response(),
                Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": e.without_url().to_string() }))).into_response(),
            }
        }
        Err(refusal) => refused(refusal),
    }
}

/// `GET /api/sources/<id>/tile/<z>/<x>/<y>`: one map tile from a tile source, signed.
pub(crate) async fn source_tile(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path((id, z, x, y)): axum::extract::Path<(String, u32, u32, String)>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    // Map libraries ask for `…/{y}.png` or `…/{y}@2x`; the source's own address decides.
    let Ok(y) = y.split(['.', '@']).next().unwrap_or("").parse::<u32>() else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "no such tile" }))).into_response();
    };
    match state.sources.tile_url(&id, z, x, y) {
        Ok(url) => pass_on(&state, &id, url).await,
        Err(refusal) => refused(refusal),
    }
}

#[derive(serde::Deserialize)]
pub(crate) struct ProxyQuery {
    url: String,
}

/// `GET /api/sources/<id>/proxy?url=…`: any address on the source's own server, signed.
pub(crate) async fn source_proxy(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(query): Query<ProxyQuery>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    match reqwest::Url::parse(&query.url) {
        Ok(url) => pass_on(&state, &id, url).await,
        Err(_) => (StatusCode::BAD_REQUEST, Json(json!({ "error": "url must be a web address" }))).into_response(),
    }
}

#[derive(serde::Deserialize)]
pub(crate) struct TransitQuery {
    bbox: String,
}

/// `GET /api/transit/<id>/vehicles?bbox=w,s,e,n`: live vehicles from a transit source.
pub(crate) async fn transit_vehicles(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(query): Query<TransitQuery>,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    match transit::vehicles(&state.sources, &state.transit, &id, &query.bbox).await {
        Ok(value) => ([(header::CACHE_CONTROL, "no-store")], Json(value)).into_response(),
        Err(refusal) => refused(refusal),
    }
}
