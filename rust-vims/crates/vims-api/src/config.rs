use std::{collections::HashMap, env, fs, path::Path};

#[derive(Debug, Clone)]
pub struct Config {
    pub app_env: String,
    pub database_url: String,
    pub jwt_secret: String,
    pub jwt_refresh_secret: String,
    pub port: u16,
    pub host: String,
    pub frontend_url: String,
    pub allowed_origins: Vec<String>,
    pub ocr_service_url: String,
    pub gemini_api_key: Option<String>,
    // Email (SMTP)
    pub mail_host: Option<String>,
    pub mail_port: u16,
    pub mail_user: Option<String>,
    pub mail_password: Option<String>,
    pub mail_use_ssl: bool,
    pub mail_from: String,
    // SMS (Twilio / Fast2SMS / MSG91)
    pub twilio_account_sid: Option<String>,
    pub twilio_auth_token: Option<String>,
    pub twilio_from_number: Option<String>,
    pub fast2sms_api_key: Option<String>,
    pub msg91_auth_key: Option<String>,
    pub msg91_template_id: Option<String>,
}

/// Resilient `.env` line parser that handles unquoted values containing spaces
/// (e.g. `EMAIL_FROM_NAME=VIMS Events`), CRLF line endings, UTF-8 BOM, and surrounding quotes.
pub(crate) fn parse_dotenv_lines(content: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let stripped = content.strip_prefix('\u{feff}').unwrap_or(content);
    for raw_line in stripped.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let line = line.strip_prefix("export ").map(str::trim).unwrap_or(line);
        let Some((raw_k, raw_v)) = line.split_once('=') else {
            continue;
        };
        let key = raw_k.trim();
        if key.is_empty()
            || !key
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_')
        {
            continue;
        }
        let val = raw_v.trim();
        let unquoted = if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
            || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
        {
            val[1..val.len() - 1].to_string()
        } else {
            // Strip inline comment only when preceded by whitespace (e.g. `FOO=bar # comment`)
            match val.find(" #") {
                Some(idx) => val[..idx].trim().to_string(),
                None => val.to_string(),
            }
        };
        out.insert(key.to_string(), unquoted);
    }
    out
}

/// Load key=value entries from a `.env` file into process environment ONLY when a key
/// is not already set to a non-empty value (so earlier files and shell env win).
fn load_env_file_fallback(path: &str) {
    let p = Path::new(path);
    if !p.is_file() {
        return;
    }
    let Ok(content) = fs::read_to_string(p) else {
        return;
    };
    for (k, v) in parse_dotenv_lines(&content) {
        if v.trim().is_empty() {
            continue;
        }
        let already_set = env::var(&k)
            .ok()
            .map(|existing| !existing.trim().is_empty())
            .unwrap_or(false);
        if !already_set {
            // SAFETY: called single-threaded at process/config initialization before spawning workers
            #[allow(unused_unsafe)]
            unsafe {
                env::set_var(&k, &v);
            }
        }
    }
}

fn non_empty_env(key: &str) -> Option<String> {
    env::var(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

impl Config {
    pub fn from_env() -> Self {
        // Load local rust-vims/.env first, then backfill missing keys (MAIL_*, SMS, GEMINI_API_KEY, etc.)
        // from apps/api/.env using resilient parsing so unquoted spaces (e.g. EMAIL_FROM_NAME=VIMS Events)
        // never abort loading of subsequent MAIL_* variables.
        let _ = dotenvy::dotenv();
        for candidate in [
            ".env",
            "../../.env",
            "../apps/api/.env",
            "apps/api/.env",
            "../../../apps/api/.env",
        ] {
            let _ = dotenvy::from_path(candidate);
            load_env_file_fallback(candidate);
        }

        let app_env = non_empty_env("APP_ENV")
            .or_else(|| non_empty_env("NODE_ENV"))
            .unwrap_or_else(|| "development".to_string())
            .to_lowercase();
        let is_prod = app_env == "production";

        let database_url = non_empty_env("DATABASE_URL")
            .expect("DATABASE_URL environment variable is required");
        let jwt_secret = non_empty_env("JWT_SECRET")
            .expect("JWT_SECRET environment variable is required (no hardcoded fallback allowed)");
        if jwt_secret.len() < 32 {
            panic!("JWT_SECRET must be at least 32 characters long");
        }
        if is_prod && jwt_secret.to_lowercase().contains("change-me") {
            panic!("Refusing to start in production with a placeholder JWT_SECRET");
        }
        let jwt_refresh_secret = non_empty_env("JWT_REFRESH_SECRET")
            .unwrap_or_else(|| format!("{jwt_secret}-refresh"));
        let port = env::var("RUST_PORT")
            .or_else(|_| env::var("PORT_RUST"))
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(3002);
        let host = env::var("RUST_HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let frontend_url = env::var("FRONTEND_URL")
            .or_else(|_| env::var("APP_URL"))
            .unwrap_or_else(|_| "http://localhost:3003".to_string())
            .trim_end_matches('/')
            .to_string();

        let mut allowed_origins: Vec<String> = non_empty_env("ALLOWED_ORIGINS")
            .or_else(|| non_empty_env("CORS_ORIGIN"))
            .map(|raw| {
                raw.split(',')
                    .map(|s| s.trim().trim_end_matches('/').to_string())
                    .filter(|s| !s.is_empty() && s != "*")
                    .collect()
            })
            .unwrap_or_default();
        if !allowed_origins.iter().any(|o| o.eq_ignore_ascii_case(&frontend_url)) {
            allowed_origins.push(frontend_url.clone());
        }

        let ocr_service_url = env::var("OCR_SERVICE_URL")
            .unwrap_or_else(|_| "http://127.0.0.1:8001".to_string())
            .trim_end_matches('/')
            .to_string();
        let gemini_api_key = non_empty_env("GEMINI_API_KEY");

        let mail_host = non_empty_env("MAIL_HOST").or_else(|| non_empty_env("MAIL_SERVER"));
        let mail_port = env::var("MAIL_PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(465);
        let mail_user = non_empty_env("MAIL_USER").or_else(|| non_empty_env("MAIL_USERNAME"));
        let mail_password = non_empty_env("MAIL_PASSWORD");
        let mail_use_ssl = env::var("MAIL_USE_SSL")
            .map(|v| matches!(v.trim().to_lowercase().as_str(), "true" | "1" | "yes"))
            .unwrap_or(mail_port == 465);
        let mail_from_name = non_empty_env("EMAIL_FROM_NAME")
            .or_else(|| non_empty_env("MAIL_FROM_NAME"));
        let mail_from = non_empty_env("MAIL_FROM")
            .or_else(|| {
                non_empty_env("EMAIL_FROM_ADDRESS").map(|addr| {
                    if addr.contains('<') {
                        addr
                    } else if let Some(ref name) = mail_from_name {
                        format!("{name} <{addr}>")
                    } else {
                        addr
                    }
                })
            })
            .or_else(|| mail_user.as_ref().map(|u| format!("VIMS Events <{u}>")))
            .unwrap_or_else(|| "VIMS Events <noreply@vims.events>".to_string());

        Self {
            app_env,
            database_url,
            jwt_secret,
            jwt_refresh_secret,
            port,
            host,
            frontend_url,
            allowed_origins,
            ocr_service_url,
            gemini_api_key,
            mail_host,
            mail_port,
            mail_user,
            mail_password,
            mail_use_ssl,
            mail_from,
            twilio_account_sid: non_empty_env("TWILIO_ACCOUNT_SID"),
            twilio_auth_token: non_empty_env("TWILIO_AUTH_TOKEN"),
            twilio_from_number: non_empty_env("TWILIO_FROM_NUMBER"),
            fast2sms_api_key: non_empty_env("FAST2SMS_API_KEY"),
            msg91_auth_key: non_empty_env("MSG91_AUTH_KEY"),
            msg91_template_id: non_empty_env("MSG91_TEMPLATE_ID"),
        }
    }

    pub fn is_production(&self) -> bool {
        self.app_env == "production"
    }

    pub fn is_email_configured(&self) -> bool {
        self.mail_host.is_some() && self.mail_user.is_some() && self.mail_password.is_some()
    }

    pub fn is_sms_configured(&self) -> bool {
        (self.twilio_account_sid.is_some()
            && self.twilio_auth_token.is_some()
            && self.twilio_from_number.is_some())
            || self.fast2sms_api_key.is_some()
            || (self.msg91_auth_key.is_some() && self.msg91_template_id.is_some())
    }
}
