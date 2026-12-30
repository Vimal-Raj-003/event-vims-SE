use std::env;

#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub jwt_secret: String,
    pub port: u16,
    pub host: String,
    pub ocr_service_url: String,
    pub gemini_api_key: Option<String>,
}

impl Config {
    pub fn from_env() -> Self {
        // Load local .env and also pull any missing keys (like GEMINI_API_KEY) from apps/api/.env
        let _ = dotenvy::dotenv();
        if env::var("DATABASE_URL").is_err() || env::var("GEMINI_API_KEY").is_err() {
            let _ = dotenvy::from_path("../apps/api/.env");
            let _ = dotenvy::from_path("apps/api/.env");
        }

        let database_url = env::var("DATABASE_URL")
            .unwrap_or_else(|_| "postgresql://postgres:postgres@127.0.0.1:5434/event_vims_se".to_string());
        let jwt_secret = env::var("JWT_SECRET")
            .unwrap_or_else(|_| "vims-events-rust-dev-secret-change-in-prod".to_string());
        let port = env::var("RUST_PORT")
            .or_else(|_| env::var("PORT_RUST"))
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(3002);
        let host = env::var("RUST_HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let ocr_service_url = env::var("OCR_SERVICE_URL")
            .unwrap_or_else(|_| "http://127.0.0.1:8001".to_string())
            .trim_end_matches('/')
            .to_string();
        let gemini_api_key = env::var("GEMINI_API_KEY")
            .ok()
            .map(|k| k.trim().to_string())
            .filter(|k| !k.is_empty());

        Self {
            database_url,
            jwt_secret,
            port,
            host,
            ocr_service_url,
            gemini_api_key,
        }
    }
}
