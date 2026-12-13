//! The table's own files: the field walk, bringing data in, pictures of layers, sounds, media, the library.

use crate::*;

/// `GET /api/field`: the field walk's spots (#445), for the table and the controller on this computer.
pub(crate) async fn field_list(State(state): State<Arc<AppState>>, ConnectInfo(from): ConnectInfo<SocketAddr>) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "the field walk is shown on this computer only" }))).into_response();
    }
    ([(header::CACHE_CONTROL, "no-store")], Json(state.field.list())).into_response()
}

/// `GET /api/field/<file>`: one spot's photo or sound.
pub(crate) async fn field_file(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    axum::extract::Path(file): axum::extract::Path<String>,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "the field walk is shown on this computer only" }))).into_response();
    }
    let Some(path) = state.field.file(&file) else { return StatusCode::NOT_FOUND.into_response() };
    match tokio::fs::read(path).await {
        Ok(bytes) => {
            ([(header::CONTENT_TYPE, field::content_type(&file)), (header::CACHE_CONTROL, "max-age=86400")], bytes).into_response()
        }
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

#[derive(serde::Deserialize)]
pub(crate) struct ImportQuery {
    target: String,
    #[serde(default)]
    crop: Option<String>,
    #[serde(default)]
    swap: Option<String>,
    /// `1`: the terrain has the buildings raised in it; set them back to the ground (#344).
    #[serde(default)]
    flatten: Option<String>,
    /// `EPSG:3006`, for a terrain GeoTIFF that does not say.
    #[serde(default)]
    crs: Option<String>,
    /// Which layer of a zipped shapefile or GeoPackage to read (#600).
    #[serde(default)]
    layer: Option<String>,
    /// For known data: bring it in as another version (`2035`) beside the one in use.
    #[serde(default)]
    variant: Option<String>,
    /// `osm`: fetch the data from OpenStreetMap instead of reading the body; `elevation`: free
    /// elevation for the ground; `wfs`: features from a web feature service (#1097).
    #[serde(default)]
    source: Option<String>,
    /// With `source=wfs`: the service address and the feature type to fetch.
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    feature: Option<String>,
}

pub(crate) fn flag(value: &Option<String>) -> bool {
    value.as_deref().is_some_and(|v| v == "1" || v == "true")
}

/// `POST /api/data/inspect?target=buildings`, the file as the body: what it is and where it lands. Writes nothing.
pub(crate) async fn inspect_data(
    state: State<Arc<AppState>>,
    from: ConnectInfo<SocketAddr>,
    query: Query<ImportQuery>,
    headers: HeaderMap,
    body: Bytes,
) -> axum::response::Response {
    data_request(state, from, query, headers, body, false).await
}

/// `POST /api/data/import?target=buildings[&crop=1][&swap=1]`: the same, then saves it and rebuilds the scene.
pub(crate) async fn import_data(
    state: State<Arc<AppState>>,
    from: ConnectInfo<SocketAddr>,
    query: Query<ImportQuery>,
    headers: HeaderMap,
    body: Bytes,
) -> axum::response::Response {
    data_request(state, from, query, headers, body, true).await
}

/// `POST /api/site/place`, `{ name?, origin: { lon, lat }, extent: { width_m, height_m, rotation_deg } }`:
/// renames, moves, resizes or turns the table. Answers with the site as surfaces see it.
/// Where Home finds the picture of a table: the map as it was when the table was last left
/// (#131). Kept with the app's own files in the table folder, out of exports and copies.
pub const THUMBNAIL: &str = ".mrstudio/thumbnail.jpg";

/// Stores the editor's picture of the map, sent when the table is left.
pub(crate) async fn save_thumbnail(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "the picture of the table is kept from this computer only" })))
            .into_response();
    }
    if body.len() > 4 * 1024 * 1024 || !body.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "expected a JPEG picture under 4 MB" }))).into_response();
    }
    let path = state.site.dir.join(THUMBNAIL);
    let written = tokio::task::spawn_blocking(move || -> std::io::Result<()> {
        std::fs::create_dir_all(path.parent().expect("in a folder"))?;
        let partial = path.with_extension("jpg.part");
        std::fs::write(&partial, &body)?;
        std::fs::rename(&partial, &path)
    })
    .await;
    match written {
        Ok(Ok(())) => StatusCode::NO_CONTENT.into_response(),
        Ok(Err(e)) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// Largest picture a layer may send for its controller.
pub(crate) const MAX_VIEW_BYTES: usize = 3 * 1024 * 1024;

/// `PUT /api/layers/<id>/view`: the table sends a picture for the layer's controller (#351), a
/// JPEG or WebP. Kept in memory, the latest only. From this computer only, as the table runs here.
pub(crate) async fn save_layer_view(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    axum::extract::Path(id): axum::extract::Path<String>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "a layer's view is sent from this computer only" }))).into_response();
    }
    let kind = if body.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if body.len() > 12 && &body[0..4] == b"RIFF" && &body[8..12] == b"WEBP" {
        "image/webp"
    } else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "expected a JPEG or WebP picture" }))).into_response();
    };
    if body.len() > MAX_VIEW_BYTES || id.len() > 128 {
        return (StatusCode::PAYLOAD_TOO_LARGE, Json(json!({ "error": "the picture is too large" }))).into_response();
    }
    let mut views = state.views.lock();
    // A few layers at most; a table that keeps sending under new names cannot grow this without end.
    if !views.contains_key(&id) && views.len() >= 32 {
        views.clear();
    }
    let revision = views.get(&id).map_or(0, |v| v.revision) + 1;
    views.insert(id, LayerView { revision, kind, bytes: body });
    Json(json!({ "revision": revision })).into_response()
}

#[derive(serde::Deserialize)]
pub(crate) struct ViewQuery {
    /// The revision the controller already has: an answer of 204 means nothing newer.
    #[serde(default)]
    after: Option<u64>,
}

/// `GET /api/layers/<id>/view?after=N`: the latest picture the layer's table sent, with its
/// revision in `X-Revision`; 204 when there is none newer than `after`.
pub(crate) async fn layer_view(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
    Query(query): Query<ViewQuery>,
) -> axum::response::Response {
    let views = state.views.lock();
    match views.get(&id) {
        Some(view) if query.after.is_none_or(|after| view.revision > after) => (
            [
                (header::CONTENT_TYPE, view.kind.to_string()),
                (header::CACHE_CONTROL, "no-store".to_string()),
                (header::HeaderName::from_static("x-revision"), view.revision.to_string()),
            ],
            view.bytes.clone(),
        )
            .into_response(),
        _ => StatusCode::NO_CONTENT.into_response(),
    }
}

#[derive(serde::Deserialize)]
pub(crate) struct FieldQuery {
    /// The dataset's name in site.json `data`.
    name: String,
    /// For a folder of hourly rasters, the hour (0 to 23).
    #[serde(default)]
    hour: Option<u32>,
    /// For a stack of frames (#979), the frame from 0, in the order of the folder's names.
    #[serde(default)]
    frame: Option<u32>,
}

#[derive(serde::Deserialize)]
pub(crate) struct FramesQuery {
    name: String,
}

/// `GET /api/data/frames?name=coverage` (#979): the frames of a raster dataset, `{ frames: [{ label }] }`,
/// in the order `frame=` counts them. One file is one frame.
pub(crate) async fn data_frames(
    State(state): State<Arc<AppState>>,
    Query(FramesQuery { name }): Query<FramesQuery>,
) -> axum::response::Response {
    let read = {
        let dir = state.site.dir.clone();
        tokio::task::spawn_blocking(move || {
            let site = mrs_site::Site::load(&dir).map_err(|e| e.to_string())?;
            mrs_site::field::frame_files(&site, &name)
        })
        .await
    };
    match read {
        Ok(Ok(files)) => {
            let frames: Vec<Value> = files.iter().map(|p| json!({ "label": mrs_site::field::frame_label(p) })).collect();
            ([(header::CACHE_CONTROL, "no-cache")], Json(json!({ "frames": frames }))).into_response()
        }
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `GET /api/data/field?name=pet&hour=14`: a raster dataset sampled on the site grid, as a binary
/// field frame of f32 values (NaN where it has no data). 404 when a folder of hourly rasters has
/// none for that hour, so a layer can fall back to what it works out itself (#196). The frame is
/// kept until the raster or site.json changes (#534, `rasters`).
pub(crate) async fn data_field(State(state): State<Arc<AppState>>, Query(query): Query<FieldQuery>) -> axum::response::Response {
    let FieldQuery { name, hour, frame } = query;
    // Kept once read (#534): the same hour asked for again opens nothing.
    let read = {
        let state = state.clone();
        tokio::task::spawn_blocking(move || match frame {
            Some(frame) => state.rasters.frame_at(&state.site.dir, &name, frame),
            None => state.rasters.frame(&state.site.dir, &name, hour),
        })
        .await
    };
    match read {
        Ok(Ok(Some(frame))) => {
            ([(header::CONTENT_TYPE, "application/octet-stream"), (header::CACHE_CONTROL, "no-cache")], frame).into_response()
        }
        Ok(Ok(None)) => (StatusCode::NOT_FOUND, Json(json!({ "error": "no raster for that hour" }))).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

#[derive(serde::Deserialize)]
pub(crate) struct SoundQuery {
    /// The file's own name; the saved name is made safe from it.
    name: String,
}

#[derive(serde::Deserialize)]
pub(crate) struct StarterQuery {
    /// Comma-separated features and apps, as `mrs_site::starter` names them.
    #[serde(default)]
    features: Option<String>,
    #[serde(default)]
    apps: Option<String>,
    #[serde(default)]
    canvas: Option<String>,
    #[serde(default)]
    ppc: Option<f64>,
    /// `json` (the default): the preview drawing and what the pack would hold; `zip`: the pack.
    #[serde(default, rename = "as")]
    answer: Option<String>,
}

impl StarterQuery {
    fn options(&self) -> Result<mrs_site::starter::Options, String> {
        let mut options = mrs_site::starter::Options::default();
        let list = |text: &str| Value::from(text.split(',').map(str::trim).filter(|s| !s.is_empty()).collect::<Vec<_>>());
        if let Some(f) = &self.features {
            options.features = serde_json::from_value(list(f)).map_err(|e| format!("features: {e}"))?;
        }
        if let Some(a) = &self.apps {
            options.apps = serde_json::from_value(list(a)).map_err(|e| format!("apps: {e}"))?;
        }
        if let Some(c) = &self.canvas {
            options.canvas = serde_json::from_value(Value::from(c.as_str())).map_err(|e| format!("canvas: {e}"))?;
        }
        if let Some(p) = self.ppc.filter(|p| p.is_finite()) {
            options.px_per_cm = p;
        }
        Ok(options)
    }
}

/// `GET /api/starter` (#450): a starter pack of the table, read fresh from its folder. With
/// `as=zip` the pack itself, otherwise `{ svg, notes, picture, canvas, projection, files }`
/// for the editor's preview. From this computer only.
pub(crate) async fn starter_pack(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<StarterQuery>,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "starter packs are made on this computer only" }))).into_response();
    }
    let options = match query.options() {
        Ok(o) => o,
        Err(e) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": e }))).into_response(),
    };
    let dir = state.site.dir.clone();
    let zip = query.answer.as_deref() == Some("zip");
    let made = tokio::task::spawn_blocking(move || -> Result<axum::response::Response, String> {
        let site = Site::load(&dir).map_err(|e| e.to_string())?;
        use mrs_site::starter;
        if zip {
            let out = std::env::temp_dir().join(format!("mrs-starter-{}-{}.zip", std::process::id(), site.manifest.id));
            starter::write(&site, &options, &out)?;
            let bytes = std::fs::read(&out).map_err(|e| e.to_string())?;
            let _ = std::fs::remove_file(&out);
            let name = format!("{} starter pack.zip", mrs_site::package::folder_name(&site.manifest.name));
            let disposition = format!("attachment; filename=\"{}\"", name.replace('"', ""));
            return Ok(([(header::CONTENT_TYPE, "application/zip".to_string()), (header::CONTENT_DISPOSITION, disposition)], bytes)
                .into_response());
        }
        let sheet = starter::sheet(&site, &options);
        let (pw, ph, ppc) = starter::picture_size(&sheet, options.px_per_cm);
        Ok(Json(json!({
            "svg": starter::svg(&sheet),
            "notes": sheet.notes,
            "table_cm": [sheet.table_cm.0, sheet.table_cm.1],
            "canvas": sheet.canvas,
            "picture": { "width_px": pw, "height_px": ph, "px_per_cm": ppc },
            "projection": sheet.projection,
            "features": sheet.groups.iter().map(|g| json!({ "id": g.feature.id(), "count": g.shapes.len() })).collect::<Vec<_>>(),
        }))
        .into_response())
    })
    .await;
    match made {
        Ok(Ok(response)) => response,
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `GET /api/data/sounds`: the site's sound files (#150), as `{ sounds: ["data/sounds/x.mp3"] }`.
pub(crate) async fn list_sounds(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    match tokio::task::spawn_blocking(move || mrs_site::sound::list(&dir)).await {
        Ok(sounds) => Json(json!({ "sounds": sounds })).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `POST /api/data/sounds?name=Blackbird.mp3`: keeps a WAV, MP3, OGG or M4A file under
/// `data/sounds/` as it came, for points that name it in a column. Answers `{ path }`.
pub(crate) async fn save_sound(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<SoundQuery>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "sounds are added from this computer only" }))).into_response();
    }
    let dir = state.site.dir.clone();
    match tokio::task::spawn_blocking(move || mrs_site::sound::save(&dir, &query.name, &body)).await {
        Ok(Ok(path)) => Json(json!({ "path": path })).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `GET /api/media`: everything the table has to show (#306), as `{ items: [{ kind, name?, path, bytes?, missing?,
/// known?, variant?, in_use?, local? }] }`: its datasets (known data first), pictures, video, sounds and 3D model. Online sources are `GET /api/sources`.
pub(crate) async fn list_library(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    let listed =
        tokio::task::spawn_blocking(move || Site::load(&dir).map(|site| mrs_site::library::list(&site)).map_err(|e| e.to_string())).await;
    match listed {
        Ok(Ok(items)) => ([(header::CACHE_CONTROL, "no-store")], Json(json!({ "items": items }))).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `GET /api/analyses`: every analysis the app runs, with whether this table has the known data it
/// needs: `{ analyses: [{ kind, name, question, needs, uses, kernel?, ready, unmet: [{ known, column?,
/// words, fixes }] }] }`. The editor greys out an analysis that is not ready, with `unmet[].words`.
pub(crate) async fn list_analyses(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    let listed = tokio::task::spawn_blocking(move || Site::load(&dir).map(|site| site.analyses()).map_err(|e| e.to_string())).await;
    match listed {
        Ok(Ok(analyses)) => ([(header::CACHE_CONTROL, "no-store")], Json(json!({ "analyses": analyses }))).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `GET /api/data/media`: the site's pictures and video (#197), as `{ media: ["data/media/x.png"] }`.
pub(crate) async fn list_media(State(state): State<Arc<AppState>>) -> axum::response::Response {
    let dir = state.site.dir.clone();
    match tokio::task::spawn_blocking(move || mrs_site::media::list(&dir)).await {
        Ok(media) => Json(json!({ "media": media })).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

/// `POST /api/data/media?name=Aerial.png`: keeps a picture or video under `data/media/` as it
/// came, for a slideshow's picture and video steps. Answers `{ path }`.
pub(crate) async fn save_media(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<SoundQuery>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "pictures and video are added from this computer only" }))).into_response();
    }
    let dir = state.site.dir.clone();
    match tokio::task::spawn_blocking(move || mrs_site::media::save(&dir, &query.name, &body)).await {
        Ok(Ok(path)) => Json(json!({ "path": path })).into_response(),
        Ok(Err(error)) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    }
}

pub(crate) async fn place_site(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    body: Bytes,
) -> axum::response::Response {
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "the table can only be moved from this computer" }))).into_response();
    }
    let place: mrs_site::Place = match serde_json::from_slice(&body) {
        Ok(place) => place,
        Err(e) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": e.to_string() }))).into_response(),
    };
    match state.place_site(place).await {
        Ok(info) => Json(json!({ "site": info })).into_response(),
        Err(error) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!({ "error": error }))).into_response(),
    }
}

pub(crate) async fn data_request(
    State(state): State<Arc<AppState>>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<ImportQuery>,
    headers: HeaderMap,
    body: Bytes,
    write: bool,
) -> axum::response::Response {
    // The host listens on the network while presenting; only this computer may change the site.
    if !from.ip().is_loopback() {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "data can only be added from this computer" }))).into_response();
    }
    let mut filename = headers.get("x-filename").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let mut body = body.to_vec();
    match query.source.as_deref() {
        None | Some("") | Some("file") => {}
        Some("osm") => {
            let target = match Target::parse(&query.target) {
                Ok(target) => target,
                Err(error) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response(),
            };
            match state.fetch_osm(&target).await {
                Ok(bytes) => (body, filename) = (bytes, "openstreetmap.geojson".into()),
                Err(report) => return (StatusCode::UNPROCESSABLE_ENTITY, Json(json!(report))).into_response(),
            }
        }
        Some("elevation") => {
            let target = match Target::parse(&query.target) {
                Ok(target) => target,
                Err(error) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response(),
            };
            match state.fetch_elevation(&target).await {
                Ok(bytes) => (body, filename) = (bytes, "free-elevation.tif".into()),
                Err(report) => return (StatusCode::UNPROCESSABLE_ENTITY, Json(json!(report))).into_response(),
            }
        }
        Some("wfs") => {
            let target = match Target::parse(&query.target) {
                Ok(target) => target,
                Err(error) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response(),
            };
            let (url, feature) = (query.url.as_deref().unwrap_or(""), query.feature.as_deref().unwrap_or(""));
            match data::wfs_for(&state.site.dir, &target, url, feature).await {
                Ok(bytes) => (body, filename) = (bytes, format!("{}.geojson", feature.rsplit(':').next().unwrap_or("features"))),
                Err(report) => return (StatusCode::UNPROCESSABLE_ENTITY, Json(json!(report))).into_response(),
            }
        }
        Some(other) => {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": format!("source must be osm, elevation or wfs, not '{other}'") })))
                .into_response()
        }
    }
    let crs = match query.crs.as_deref().map(|c| c.trim().trim_start_matches("EPSG:").trim_start_matches("epsg:").parse::<u32>()) {
        None => None,
        Some(Ok(code)) => Some(code),
        Some(Err(_)) => return (StatusCode::BAD_REQUEST, Json(json!({ "error": "crs must look like EPSG:3006" }))).into_response(),
    };
    let options = Options {
        crop: flag(&query.crop),
        swap: flag(&query.swap),
        crs,
        flatten: flag(&query.flatten),
        layer: query.layer.clone(),
        variant: query.variant.clone(),
    };
    let free_elevation = query.source.as_deref() == Some("elevation");
    match state.import_data(&query.target, &filename, body, options, write).await.map(|mut report| {
        if free_elevation {
            data::elevation_note(&mut report);
        }
        report
    }) {
        Ok(report) if report.ok => (StatusCode::OK, Json(json!(report))).into_response(),
        Ok(report) => (StatusCode::UNPROCESSABLE_ENTITY, Json(json!(report))).into_response(),
        Err(error) => (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response(),
    }
}
