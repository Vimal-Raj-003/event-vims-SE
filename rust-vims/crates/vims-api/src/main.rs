mod admin;
mod attendees;
mod auth;
mod config;
mod contacts;
mod error;
mod organiser;
mod state;
mod ws;

use std::{net::SocketAddr, sync::Arc, time::Duration};
use axum::{extract::DefaultBodyLimit, routing::get, Json, Router};
use sqlx::postgres::PgPoolOptions;
use tokio::sync::broadcast;
use tower_http::{
    compression::CompressionLayer,
    cors::{Any, CorsLayer},
    trace::TraceLayer,
};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::{config::Config, state::AppState};

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "vims_api=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = Config::from_env();
    tracing::info!(
        "Starting VIMS Events 100% Full-Stack Rust server on {}:{}",
        cfg.host,
        cfg.port
    );

    let db = PgPoolOptions::new()
        .max_connections(15)
        .min_connections(2)
        .acquire_timeout(Duration::from_secs(5))
        .connect(&cfg.database_url)
        .await
        .expect("Failed to connect to PostgreSQL (check DATABASE_URL)");

    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(110))
        .build()
        .expect("Failed to build reqwest client");

    let (realtime_tx, _) = broadcast::channel::<String>(256);

    let state = AppState {
        db,
        config: Arc::new(cfg.clone()),
        http,
        realtime_tx,
    };

    let api_router = Router::new()
        .route(
            "/health",
            get(|| async {
                Json(serde_json::json!({
                    "status": "ok",
                    "engine": "vims-events-rust-axum-sqlx",
                    "ui": "vims-web-maud-rust"
                }))
            }),
        )
        .nest("/auth", auth::router())
        .merge(attendees::router())
        .merge(contacts::router())
        .merge(organiser::router())
        .merge(admin::router());

    let app = Router::new()
        .merge(vims_web::router())
        .nest("/api/v1", api_router)
        .route("/ws", get(ws::ws_handler))
        .layer(DefaultBodyLimit::max(10 * 1024 * 1024))
        .layer(CompressionLayer::new())
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let addr: SocketAddr = format!("{}:{}", cfg.host, cfg.port)
        .parse()
        .expect("Invalid bind address");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind TCP listener");

    tracing::info!("VIMS Rust Full-Stack App listening on http://{addr}");
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("Axum server exited unexpectedly");
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    tracing::info!("Shutting down VIMS Rust server gracefully...");
}
