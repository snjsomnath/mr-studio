//! A site's services (#278): what each is doing, and calls passed on to them.

use crate::*;

/// `GET /api/services`: what each of the site's services is doing (#278).
pub(crate) async fn services_page(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(json!({ "services": state.services.statuses() }))
}

/// `GET /api/services/<id>/log`: the last lines the service wrote.
pub(crate) async fn service_log(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    match state.services.log(&id) {
        Some(lines) => Json(json!({ "lines": lines })).into_response(),
        None => (StatusCode::NOT_FOUND, Json(json!({ "error": format!("this table has no service '{id}'") }))).into_response(),
    }
}

#[derive(serde::Deserialize)]
pub(crate) struct KeptQuery {
    key: String,
}

/// `GET /api/services/<id>/kept?key=`: a value a layer kept for when the service cannot answer.
pub(crate) async fn service_kept(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(query): Query<KeptQuery>,
) -> axum::response::Response {
    if !state.services.knows(&id) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": format!("this table has no service '{id}'") }))).into_response();
    }
    match tokio::fs::read(state.services.kept_file(&id, &query.key)).await {
        Ok(body) => ([(header::CONTENT_TYPE, "application/json")], body).into_response(),
        Err(_) => (StatusCode::NOT_FOUND, Json(json!({ "error": "nothing kept under that key" }))).into_response(),
    }
}

/// `PUT /api/services/<id>/kept?key=`: keeps a JSON value, such as a finished job's result. From this computer only.
pub(crate) async fn keep_for_service(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(query): Query<KeptQuery>,
    body: Bytes,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    if !state.services.knows(&id) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": format!("this table has no service '{id}'") }))).into_response();
    }
    if serde_json::from_slice::<Value>(&body).is_err() {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "keep a JSON value" }))).into_response();
    }
    let file = state.services.kept_file(&id, &query.key);
    match write_cache(&file, &body, "application/json").await {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

pub(crate) async fn write_cache(file: &std::path::Path, body: &[u8], kind: &str) -> std::io::Result<()> {
    let (file, body, kind) = (file.to_path_buf(), body.to_vec(), kind.to_string());
    tokio::task::spawn_blocking(move || {
        kept::replace(&file.with_extension("type"), kind.as_bytes())?;
        kept::replace(&file, &body)
    })
    .await
    .map_err(std::io::Error::other)?
}

pub(crate) async fn call_service_root(
    state: State<Arc<AppState>>,
    from: ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path(id): axum::extract::Path<String>,
    method: axum::http::Method,
    uri: axum::http::Uri,
    body: Bytes,
) -> axum::response::Response {
    forward_to_service(state, from, headers, id, String::new(), method, uri, body).await
}

pub(crate) async fn call_service(
    state: State<Arc<AppState>>,
    from: ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    axum::extract::Path((id, path)): axum::extract::Path<(String, String)>,
    method: axum::http::Method,
    uri: axum::http::Uri,
    body: Bytes,
) -> axum::response::Response {
    forward_to_service(state, from, headers, id, path, method, uri, body).await
}

/// `/api/services/<id>/call/<path>`: forwards to the service, any method, from this computer only.
/// A good answer is kept; when the service is down or fails, the kept answer to the same
/// request is given instead, marked with `x-mrs-cached` (its time, in seconds since 1970).
#[allow(clippy::too_many_arguments)]
pub(crate) async fn forward_to_service(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    id: String,
    path: String,
    method: axum::http::Method,
    uri: axum::http::Uri,
    body: Bytes,
) -> axum::response::Response {
    if let Err(no) = local(&from, &headers) {
        return *no;
    }
    if !state.services.knows(&id) {
        return (StatusCode::NOT_FOUND, Json(json!({ "error": format!("this table has no service '{id}'") }))).into_response();
    }
    let tail = match uri.query() {
        Some(q) => format!("/{path}?{q}"),
        None => format!("/{path}"),
    };
    let cache = state.services.cache_file(&id, method.as_str(), &tail, &body);
    let why = match state.services.address(&id) {
        Ok(address) => {
            let kind = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).map(str::to_string);
            let url = format!("{address}{tail}");
            let method = method.as_str().to_string();
            // Every view of the table runs the layer, so the same request comes from each of them:
            // the service is asked once, and they all get its answer (a job is started once).
            let answer = state.services.once(cache.clone(), ask_service(method, url, kind, body.clone())).await;
            match answer {
                Ok((status, kind, bytes)) => {
                    let status = StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY);
                    if status.is_success() {
                        if let Err(e) = write_cache(&cache, &bytes, &kind).await {
                            tracing::warn!("keeping an answer of service '{id}': {e}");
                        }
                    }
                    return (status, [(header::CONTENT_TYPE, kind)], bytes).into_response();
                }
                Err(why) => why,
            }
        }
        Err(services::Refusal::NotUp(service_state, message)) => {
            format!(
                "it is {}{}",
                serde_json::to_value(&service_state).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default(),
                message.map(|m| format!(": {m}")).unwrap_or_default()
            )
        }
        Err(services::Refusal::Unknown) => unreachable!("checked above"),
    };
    // The service cannot answer: the last answer to the same request, if there is one.
    if let Ok(body) = tokio::fs::read(&cache).await {
        let kind = tokio::fs::read_to_string(cache.with_extension("type")).await.unwrap_or_else(|_| "application/octet-stream".into());
        let when = std::fs::metadata(&cache)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        return ([(header::CONTENT_TYPE, kind), (header::HeaderName::from_static("x-mrs-cached"), when.to_string())], body).into_response();
    }
    (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": format!("service '{id}' cannot answer: {why}"), "service": id })))
        .into_response()
}

/// Whether `url` names this computer (127.0.0.1, ::1 or localhost).
pub(crate) fn on_this_computer(url: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(url) else { return false };
    let Some(host) = url.host_str() else { return false };
    let host = host.trim_start_matches('[').trim_end_matches(']');
    host.eq_ignore_ascii_case("localhost") || host.parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

/// One request to a service: its status, content type and body, or why it gave no usable answer
/// (it could not be reached, or it failed with a server error).
pub(crate) async fn ask_service(method: String, url: String, kind: Option<String>, body: Bytes) -> services::Answer {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    static DIRECT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    // Models take their time: a campus day is seconds, a year minutes. Jobs poll instead.
    let build = |direct: bool| {
        let builder = reqwest::Client::builder().timeout(std::time::Duration::from_secs(300));
        if direct { builder.no_proxy() } else { builder }.build().expect("an HTTP client")
    };
    // A service on this computer is never asked through a proxy the computer has set (#993);
    // one elsewhere goes the way the computer's other web requests go.
    let client = if on_this_computer(&url) { DIRECT.get_or_init(|| build(true)) } else { CLIENT.get_or_init(|| build(false)) };
    let method = reqwest::Method::from_bytes(method.as_bytes()).unwrap_or(reqwest::Method::GET);
    let mut request = client.request(method, url).body(body);
    if let Some(kind) = kind {
        request = request.header(reqwest::header::CONTENT_TYPE, kind);
    }
    let answer = request.send().await.map_err(|e| format!("it could not be reached: {}", e.without_url()))?;
    if answer.status().is_server_error() {
        return Err(format!("the service answered {}", answer.status()));
    }
    let status = answer.status().as_u16();
    let kind =
        answer.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("application/octet-stream").to_string();
    let bytes = answer.bytes().await.map_err(|e| format!("reading its answer: {}", e.without_url()))?;
    Ok((status, kind, bytes))
}
