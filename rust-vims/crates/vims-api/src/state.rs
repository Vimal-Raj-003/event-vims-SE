use std::sync::Arc;
use sqlx::PgPool;
use tokio::sync::broadcast;

use crate::{config::Config, security::RateLimiter};

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub config: Arc<Config>,
    pub http: reqwest::Client,
    pub realtime_tx: broadcast::Sender<String>,
    pub rate_limiter: RateLimiter,
}

impl AppState {
    pub fn broadcast_event(&self, payload: serde_json::Value) {
        let _ = self.realtime_tx.send(payload.to_string());
    }
}
