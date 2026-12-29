use axum::{
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::sse::{Event, KeepAlive, Sse},
    Json,
};
use futures_util::stream::Stream;
use jsonwebtoken::{decode, DecodingKey, Validation};
use serde::Deserialize;
use std::{collections::HashSet, convert::Infallible, time::Duration};
use tokio_stream::{wrappers::BroadcastStream, StreamExt};

use crate::{auth::JwtClaims, AppState};

#[derive(Clone, Debug)]
pub struct LiveBroadcast {
    pub channel: String,
    pub event: String,
    pub payload: serde_json::Value,
}

#[derive(Debug, Deserialize)]
pub struct StreamQuery {
    pub token: Option<String>,
}

pub fn verify_bearer(
    headers: &HeaderMap,
    query_token: Option<&str>,
    jwt_secret: &str,
) -> Result<JwtClaims, (StatusCode, Json<serde_json::Value>)> {
    let raw = query_token
        .map(|s| s.to_string())
        .or_else(|| {
            headers
                .get("authorization")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.trim_start_matches("Bearer ").trim_start_matches("bearer ").to_string())
        })
        .unwrap_or_default();

    let token = raw.trim();
    if token.is_empty() {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Missing access token" })),
        ));
    }

    let decoded = decode::<JwtClaims>(
        token,
        &DecodingKey::from_secret(jwt_secret.as_bytes()),
        &Validation::default(),
    )
    .map_err(|_| {
        (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Invalid or expired token" })),
        )
    })?;

    Ok(decoded.claims)
}

pub fn require_organiser(
    headers: &HeaderMap,
    jwt_secret: &str,
) -> Result<JwtClaims, (StatusCode, Json<serde_json::Value>)> {
    let claims = verify_bearer(headers, None, jwt_secret)?;
    if claims.organiser_id.is_none() && claims.role != "organiser" && claims.role != "ORGANISER" {
        return Err((
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "statusCode": 403, "message": "Organiser role required" })),
        ));
    }
    Ok(claims)
}

pub fn require_super_admin(
    headers: &HeaderMap,
    jwt_secret: &str,
) -> Result<JwtClaims, (StatusCode, Json<serde_json::Value>)> {
    let claims = verify_bearer(headers, None, jwt_secret)?;
    if !claims.is_super_admin && claims.role != "super-admin" && claims.role != "SUPER_ADMIN" {
        return Err((
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "statusCode": 403, "message": "Super Admin role required" })),
        ));
    }
    Ok(claims)
}

pub fn emit_live(state: &AppState, channel: impl Into<String>, event: impl Into<String>, payload: serde_json::Value) {
    let _ = state.live_tx.send(LiveBroadcast {
        channel: channel.into(),
        event: event.into(),
        payload,
    });
}

/// Zero-overhead Axum SSE stream backed by `tokio::sync::broadcast`.
/// Delivers sub-millisecond live sync between Organiser & Super Admin phones.
pub async fn sse_stream(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<StreamQuery>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, (StatusCode, Json<serde_json::Value>)> {
    let user = verify_bearer(&headers, q.token.as_deref(), &state.jwt_secret)?;

    let mut allowed = HashSet::new();
    allowed.insert(format!("user:{}", user.sub));
    if let Some(ref org_id) = user.organiser_id {
        allowed.insert(format!("organiser:{org_id}"));
    }
    if let Some(ref ev_id) = user.event_id {
        allowed.insert(format!("event:{ev_id}"));
    }
    if user.is_super_admin || user.role == "super-admin" || user.role == "SUPER_ADMIN" {
        allowed.insert("admins".to_string());
    }

    let rx = state.live_tx.subscribe();
    let connected_payload = serde_json::json!({
        "ok": true,
        "engine": "rust-axum",
        "role": user.role,
        "channels": allowed.iter().cloned().collect::<Vec<_>>(),
    });

    let initial = tokio_stream::once(Ok::<Event, Infallible>(
        Event::default()
            .event("connected")
            .data(connected_payload.to_string()),
    ));

    let updates = BroadcastStream::new(rx).filter_map(move |msg| match msg {
        Ok(b) if allowed.contains(&b.channel) => Some(Ok::<Event, Infallible>(
            Event::default()
                .event(b.event)
                .data(b.payload.to_string()),
        )),
        _ => None,
    });

    Ok(Sse::new(initial.chain(updates)).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    ))
}
