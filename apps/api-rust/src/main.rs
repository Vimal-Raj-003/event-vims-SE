mod admin;
mod auth;
mod events;
mod ocr;
mod realtime;
mod unified_auth;

use axum::{
    extract::State,
    http::StatusCode,
    routing::{get, patch, post},
    Json, Router,
};
use sqlx::{postgres::PgPoolOptions, PgPool};
use std::time::Instant;
use tokio::sync::broadcast;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;

use crate::realtime::LiveBroadcast;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub jwt_secret: String,
    pub jwt_refresh_secret: String,
    pub frontend_url: String,
    pub live_tx: broadcast::Sender<LiveBroadcast>,
}

async fn health(State(state): State<AppState>) -> (StatusCode, Json<serde_json::Value>) {
    let start = Instant::now();
    match sqlx::query_scalar::<_, i32>("SELECT 1").fetch_one(&state.pool).await {
        Ok(_) => (
            StatusCode::OK,
            Json(serde_json::json!({
                "status": "healthy",
                "engine": "rust-axum",
                "services": {
                    "database": {
                        "status": "connected",
                        "latencyMs": start.elapsed().as_millis()
                    }
                }
            })),
        ),
        Err(e) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(serde_json::json!({
                "status": "unhealthy",
                "error": e.to_string()
            })),
        ),
    }
}

#[tokio::main]
async fn main() {
    let _ = dotenvy::from_filename("../api/.env");
    let _ = dotenvy::dotenv();

    tracing_subscriber::fmt()
        .with_env_filter(std::env::var("LOG_LEVEL").unwrap_or_else(|_| "info".to_string()))
        .init();

    let database_url = std::env::var("DATABASE_URL")
        .unwrap_or_else(|_| "postgresql://postgres@127.0.0.1:5434/event_vims_se".to_string());
    let jwt_secret = std::env::var("JWT_SECRET")
        .unwrap_or_else(|_| "dev-secret-change-in-production-min-32-chars".to_string());
    let jwt_refresh_secret = std::env::var("JWT_REFRESH_SECRET")
        .unwrap_or_else(|_| "dev-refresh-secret-change-in-production-32".to_string());
    let frontend_url =
        std::env::var("FRONTEND_URL").unwrap_or_else(|_| "http://localhost:3001".to_string());
    let port: u16 = std::env::var("RUST_API_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4001);

    // High-throughput PostgreSQL pool for large event/attendee datasets
    let pool = PgPoolOptions::new()
        .max_connections(30)
        .connect(&database_url)
        .await
        .expect("Failed to connect to PostgreSQL (event_vims_se)");

    // Lock-free broadcast channel for instant Organiser <-> Super Admin live push
    let (live_tx, _) = broadcast::channel::<LiveBroadcast>(512);

    let state = AppState {
        pool,
        jwt_secret,
        jwt_refresh_secret,
        frontend_url,
        live_tx,
    };

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/api/v1/health", get(health))
        .route("/api/v1/realtime/stream", get(realtime::sse_stream))
        .route("/api/v1/ocr/scan-card", post(ocr::scan_card_handler))
        .route("/api/v1/qr/{short_hash}", get(events::resolve_qr))
        .route(
            "/api/v1/public/events/{event_id}/preview-attendees",
            get(events::preview_attendees),
        )
        // Unified Single Authentication & Organiser Application
        .route("/api/v1/auth/login", post(unified_auth::unified_login))
        .route("/api/v1/auth/register", post(unified_auth::unified_register))
        .route("/api/v1/auth/verify-email", post(unified_auth::unified_verify_email))
        .route("/api/v1/auth/me", get(unified_auth::unified_me))
        .route(
            "/api/v1/auth/organiser-application",
            post(unified_auth::apply_organiser),
        )
        .route("/api/v1/auth/organiser/login", post(auth::organiser_login))
        .route("/api/v1/auth/super-admin/login", post(auth::super_admin_login))
        .route(
            "/api/v1/auth/attendee/quick-onboard",
            post(auth::quick_onboard_attendee),
        )
        // Organiser event approval requests
        .route(
            "/api/v1/events",
            post(events::create_event_request).get(events::list_organiser_events),
        )
        // Super Admin live approval + QR endpoints
        .route("/api/v1/admin/analytics", get(admin::get_analytics))
        .route("/api/v1/admin/events", get(admin::list_events))
        .route("/api/v1/admin/events/pending", get(admin::list_pending_events))
        .route("/api/v1/admin/events/{event_id}/approve", patch(admin::approve_event))
        .route("/api/v1/admin/events/{event_id}/reject", patch(admin::reject_event))
        .route(
            "/api/v1/admin/events/{event_id}/qr",
            post(admin::generate_event_qr).get(admin::generate_event_qr),
        )
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let addr = format!("0.0.0.0:{port}");
    tracing::info!("VIMS Events Rust (Axum) API listening on http://{addr}/api/v1");
    let listener = tokio::net::TcpListener::bind(&addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
