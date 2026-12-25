mod auth;
mod events;
mod ocr;

use axum::{
    extract::State,
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use sqlx::{postgres::PgPoolOptions, PgPool};
use std::time::Instant;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub jwt_secret: String,
    pub jwt_refresh_secret: String,
    pub frontend_url: String,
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
        std::env::var("FRONTEND_URL").unwrap_or_else(|_| "http://localhost:3000".to_string());
    let port: u16 = std::env::var("RUST_API_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4001);

    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(&database_url)
        .await
        .expect("Failed to connect to PostgreSQL (event_vims_se)");

    let state = AppState {
        pool,
        jwt_secret,
        jwt_refresh_secret,
        frontend_url,
    };

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/api/v1/health", get(health))
        .route("/api/v1/ocr/scan-card", post(ocr::scan_card_handler))
        .route("/api/v1/qr/{short_hash}", get(events::resolve_qr))
        .route(
            "/api/v1/public/events/{event_id}/preview-attendees",
            get(events::preview_attendees),
        )
        .route("/api/v1/auth/organiser/login", post(auth::organiser_login))
        .route("/api/v1/auth/super-admin/login", post(auth::super_admin_login))
        .route(
            "/api/v1/auth/attendee/quick-onboard",
            post(auth::quick_onboard_attendee),
        )
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let addr = format!("0.0.0.0:{port}");
    tracing::info!("VIMS Events Rust (Axum) API listening on http://{addr}/api/v1");
    let listener = tokio::net::TcpListener::bind(&addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
