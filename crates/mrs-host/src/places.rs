//! Finding a place by its name or address (`GET /api/places?q=`), for the new-table page and
//! Name and place (change 1 of the editor redesign): an author types "Järntorget, Göteborg"
//! instead of pasting coordinates. Asks OpenStreetMap's Nominatim, one search per press of
//! Find or Enter (never per keystroke, as its usage policy asks), naming the app as it asks.

use axum::extract::Query;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use serde_json::{json, Value};

const AGENT: &str = concat!("MR Studio/", env!("CARGO_PKG_VERSION"), " (+https://github.com/snjsomnath/mr-studio)");

/// The search service; `MRS_GEOCODER_URL` replaces it in tests.
fn service() -> String {
    std::env::var("MRS_GEOCODER_URL").unwrap_or_else(|_| "https://nominatim.openstreetmap.org/search".into())
}

#[derive(serde::Deserialize)]
pub(crate) struct Search {
    q: String,
}

/// One place of Nominatim's answer, as the editor wants it; None for one without a position.
pub(crate) fn place(found: &Value) -> Option<Value> {
    let lat: f64 = found["lat"].as_str()?.parse().ok()?;
    let lon: f64 = found["lon"].as_str()?.parse().ok()?;
    let name = found["display_name"].as_str()?.to_string();
    let short = found["name"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| name.split(',').next().unwrap_or("").trim().to_string());
    Some(json!({ "name": name, "short": short, "lat": lat, "lon": lon }))
}

pub(crate) async fn search(Query(query): Query<Search>) -> axum::response::Response {
    let q = query.q.trim();
    if q.is_empty() || q.len() > 200 {
        return (StatusCode::BAD_REQUEST, Json(json!({ "error": "Give a place name or an address." }))).into_response();
    }
    let client = match reqwest::Client::builder().user_agent(AGENT).timeout(std::time::Duration::from_secs(15)).build() {
        Ok(client) => client,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e.to_string() }))).into_response(),
    };
    let answer = client.get(service()).query(&[("q", q), ("format", "jsonv2"), ("limit", "5")]).send().await;
    let offline = |detail: String| {
        tracing::warn!("place search failed: {detail}");
        (StatusCode::BAD_GATEWAY, Json(json!({ "error": "The place search could not be reached. Check the internet connection." })))
            .into_response()
    };
    let response = match answer {
        Ok(response) if response.status().is_success() => response,
        Ok(response) => return offline(format!("answered {}", response.status())),
        Err(e) => return offline(e.to_string()),
    };
    match response.json::<Value>().await {
        Ok(Value::Array(found)) => Json(json!({ "places": found.iter().filter_map(place).collect::<Vec<_>>() })).into_response(),
        Ok(_) => offline("not a list".into()),
        Err(e) => offline(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_found_place_gives_its_position_and_a_short_name() {
        let found =
            json!({ "lat": "57.6994", "lon": "11.9529", "name": "Järntorget", "display_name": "Järntorget, Haga, Göteborg, Sverige" });
        assert_eq!(
            place(&found),
            Some(json!({ "name": "Järntorget, Haga, Göteborg, Sverige", "short": "Järntorget", "lat": 57.6994, "lon": 11.9529 }))
        );
        let unnamed = json!({ "lat": "1", "lon": "2", "name": "", "display_name": "Storgatan 3, Lund" });
        assert_eq!(place(&unnamed).unwrap()["short"], "Storgatan 3");
        assert_eq!(place(&json!({ "display_name": "Nowhere" })), None);
    }
}
