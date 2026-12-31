use std::collections::HashSet;

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        FromRequestParts, Query, State,
    },
    http::{header::AUTHORIZATION, request::Parts},
    response::IntoResponse,
};
use serde::Deserialize;

use crate::{
    auth::verify_jwt,
    error::AppError,
    security::{ensure_account_active, resolve_allowed_channels},
    state::AppState,
};

#[derive(Deserialize, Default)]
pub struct WsAuthQuery {
    pub token: Option<String>,
}

/// Extractor that authenticates the WebSocket request BEFORE `WebSocketUpgrade`
/// so unauthenticated or blocked clients are rejected with 401/403 prior to upgrade.
pub struct WsAuth {
    pub allowed: HashSet<String>,
}

impl FromRequestParts<AppState> for WsAuth {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let query_token = Query::<WsAuthQuery>::from_request_parts(parts, state)
            .await
            .ok()
            .and_then(|q| q.0.token);

        let raw_token = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.strip_prefix("Bearer ").or_else(|| s.strip_prefix("bearer ")))
            .map(str::to_string)
            .or_else(|| query_token.map(|t| t.trim().to_string()))
            .filter(|t| !t.is_empty())
            .ok_or_else(|| {
                AppError::Unauthorized("Authentication token required for WebSocket".into())
            })?;

        let claims = verify_jwt(&raw_token, &state.config.jwt_secret)
            .map_err(|_| AppError::Unauthorized("Invalid or expired WebSocket token".into()))?;

        ensure_account_active(&state.db, &claims).await?;
        let allowed = resolve_allowed_channels(&state.db, &claims).await?;

        Ok(WsAuth { allowed })
    }
}

/// Authenticated WebSocket endpoint: validates JWT + live account status before upgrade,
/// and strictly filters every broadcast by verified user/organiser/event channels.
pub async fn ws_handler(
    auth: WsAuth,
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, state, auth.allowed))
}

async fn handle_socket(mut socket: WebSocket, state: AppState, allowed: HashSet<String>) {
    let mut rx = state.realtime_tx.subscribe();
    let _ = socket
        .send(Message::Text(
            serde_json::json!({ "type": "connected", "engine": "vims-rust-ws" })
                .to_string()
                .into(),
        ))
        .await;

    loop {
        tokio::select! {
            msg = rx.recv() => {
                match msg {
                    Ok(text) => {
                        let Ok(val) = serde_json::from_str::<serde_json::Value>(&text) else {
                            continue;
                        };
                        // Strict channel isolation: NEVER forward messages without an authorized channel
                        let Some(channel) = val.get("channel").and_then(|v| v.as_str()) else {
                            continue;
                        };
                        if !allowed.contains(channel) {
                            continue;
                        }
                        if socket.send(Message::Text(text.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(_) => break,
                }
            }
            incoming = socket.recv() => {
                match incoming {
                    Some(Ok(Message::Ping(p))) => {
                        let _ = socket.send(Message::Pong(p)).await;
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    _ => {}
                }
            }
        }
    }
}
