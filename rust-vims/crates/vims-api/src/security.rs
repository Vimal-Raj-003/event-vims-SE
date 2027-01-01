use std::{
    borrow::Cow,
    collections::{HashMap, HashSet, VecDeque},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::{
    body::Body,
    extract::State,
    http::{header, HeaderName, HeaderValue, Method, Request},
    middleware::Next,
    response::Response,
};
use sqlx::{PgPool, Row};
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::{
    auth::{AuthUser, JwtClaims},
    config::Config,
    error::{AppError, AppResult},
    state::AppState,
};

/// Sliding-window in-memory rate limiter keyed by `(bucket, identifier)`.
#[derive(Clone, Default)]
pub struct RateLimiter {
    buckets: Arc<Mutex<HashMap<String, VecDeque<Instant>>>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self::default()
    }

    /// Enforce at most `max_requests` within `window` for `(bucket, key)`.
    pub fn check(
        &self,
        bucket: &str,
        key: &str,
        max_requests: usize,
        window: Duration,
    ) -> AppResult<()> {
        let norm_key = format!("{}:{}", bucket, key.trim().to_lowercase());
        let now = Instant::now();
        let mut map = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
        let queue = map.entry(norm_key).or_default();
        while let Some(&front) = queue.front() {
            if now.duration_since(front) >= window {
                queue.pop_front();
            } else {
                break;
            }
        }
        if queue.len() >= max_requests {
            return Err(AppError::TooManyRequests(
                "Too many requests. Please wait a moment and try again.".into(),
            ));
        }
        queue.push_back(now);
        Ok(())
    }

    /// Enforce a minimum cooldown between repeated requests (e.g., 60s OTP resend).
    pub fn check_cooldown(&self, bucket: &str, key: &str, cooldown: Duration) -> AppResult<()> {
        let norm_key = format!("{}:{}", bucket, key.trim().to_lowercase());
        let now = Instant::now();
        let mut map = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
        let queue = map.entry(norm_key).or_default();
        if let Some(&last) = queue.back() {
            let elapsed = now.duration_since(last);
            if elapsed < cooldown {
                let remaining = (cooldown - elapsed).as_secs().max(1);
                return Err(AppError::TooManyRequests(format!(
                    "Please wait {remaining}s before requesting another code."
                )));
            }
        }
        queue.clear();
        queue.push_back(now);
        Ok(())
    }
}

/// Verify the authenticated account is still ACTIVE in PostgreSQL (not BLOCKED or SUSPENDED).
pub async fn ensure_account_active(db: &PgPool, claims: &JwtClaims) -> AppResult<()> {
    // 1. Check unified `users` table by user_id or email
    let user_status: Option<String> = if let Some(ref uid) = claims.user_id {
        sqlx::query_scalar("SELECT status::text FROM users WHERE id = $1 LIMIT 1")
            .bind(uid)
            .fetch_optional(db)
            .await?
    } else if !claims.email.trim().is_empty() {
        sqlx::query_scalar("SELECT status::text FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1")
            .bind(claims.email.trim())
            .fetch_optional(db)
            .await?
    } else {
        None
    };

    if let Some(st) = user_status {
        if st.eq_ignore_ascii_case("BLOCKED") || st.eq_ignore_ascii_case("SUSPENDED") {
            return Err(AppError::Forbidden(
                "This account has been suspended or blocked. Please contact support.".into(),
            ));
        }
    }

    // 2. Check `organisers` table when token carries organiser privileges
    let org_id = claims.organiser_id.as_deref().or_else(|| {
        if claims.role.eq_ignore_ascii_case("organiser") {
            Some(claims.sub.as_str())
        } else {
            None
        }
    });
    if let Some(oid) = org_id {
        let org_status: Option<String> =
            sqlx::query_scalar("SELECT status::text FROM organisers WHERE id = $1 LIMIT 1")
                .bind(oid)
                .fetch_optional(db)
                .await?;
        if let Some(st) = org_status {
            if st.eq_ignore_ascii_case("SUSPENDED") {
                return Err(AppError::Forbidden(
                    "Organiser account is suspended. Please contact support.".into(),
                ));
            }
        }
    }

    Ok(())
}

/// Central event ownership check (IDOR protection) for all organiser event mutations & exports.
/// Super Admins pass; organisers must own the non-deleted event.
pub async fn assert_owns_event(db: &PgPool, user: &AuthUser, event_id: &str) -> AppResult<()> {
    user.require_role("organiser")?;

    let row = sqlx::query(
        "SELECT id, organiser_id, owner_user_id, status::text AS status FROM events WHERE id = $1 LIMIT 1",
    )
    .bind(event_id)
    .fetch_optional(db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let status: String = row.get("status");
    if status == "DELETED" {
        return Err(AppError::NotFound("Event not found".into()));
    }

    if user.is_admin || user.is_super_admin || user.role.eq_ignore_ascii_case("super-admin") {
        return Ok(());
    }

    let ev_org_id: String = row.get("organiser_id");
    let ev_owner_uid: Option<String> = row.get("owner_user_id");

    let owns_by_org = user
        .effective_organiser_id()
        .map(|oid| oid == ev_org_id)
        .unwrap_or(false);
    let owns_by_user = ev_owner_uid
        .as_deref()
        .map(|uid| uid == user.effective_user_id())
        .unwrap_or(false);

    if !owns_by_org && !owns_by_user {
        return Err(AppError::Forbidden(
            "You do not have permission to access or modify this event.".into(),
        ));
    }

    Ok(())
}

/// Resolve all `attendees.id` rows belonging to the authenticated caller across events.
pub async fn resolve_my_attendee_ids(db: &PgPool, user: &AuthUser) -> AppResult<Vec<String>> {
    let ids: Vec<String> = sqlx::query_scalar(
        "SELECT id FROM attendees
         WHERE id = $1
            OR ($2 <> '' AND user_id = $2)
            OR ($3 <> '' AND LOWER(email) = LOWER($3))",
    )
    .bind(user.attendee_id.as_deref().unwrap_or(&user.sub))
    .bind(user.user_id.as_deref().unwrap_or(""))
    .bind(user.email.trim())
    .fetch_all(db)
    .await?;
    Ok(ids)
}

/// Resolve the caller's specific `attendees.id` for a given `event_id`.
pub async fn resolve_my_attendee_for_event(
    db: &PgPool,
    user: &AuthUser,
    event_id: &str,
) -> AppResult<Option<String>> {
    let att_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM attendees
         WHERE event_id = $1
           AND (id = $2 OR ($3 <> '' AND user_id = $3) OR ($4 <> '' AND LOWER(email) = LOWER($4)))
         LIMIT 1",
    )
    .bind(event_id)
    .bind(user.attendee_id.as_deref().unwrap_or(&user.sub))
    .bind(user.user_id.as_deref().unwrap_or(""))
    .bind(user.email.trim())
    .fetch_optional(db)
    .await?;
    Ok(att_id)
}

/// Verify whether caller is a verified member, event owner, or admin for `event_id`.
pub async fn is_member_of_event(db: &PgPool, user: &AuthUser, event_id: &str) -> AppResult<bool> {
    if user.is_admin || user.is_super_admin || user.role.eq_ignore_ascii_case("super-admin") {
        return Ok(true);
    }
    if resolve_my_attendee_for_event(db, user, event_id)
        .await?
        .is_some()
    {
        return Ok(true);
    }
    if let Some(oid) = user.effective_organiser_id() {
        let owns: Option<String> = sqlx::query_scalar(
            "SELECT id FROM events WHERE id = $1 AND organiser_id = $2 AND status <> 'DELETED' LIMIT 1",
        )
        .bind(event_id)
        .bind(oid)
        .fetch_optional(db)
        .await?;
        if owns.is_some() {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Verify whether ANY of `my_ids` has an `ACCEPTED` connection with `peer_id` (or with any attendee row sharing peer's email).
pub async fn are_attendees_connected(
    db: &PgPool,
    my_ids: &[String],
    peer_id: &str,
) -> AppResult<bool> {
    if my_ids.is_empty() {
        return Ok(false);
    }
    if my_ids.iter().any(|id| id == peer_id) {
        return Ok(true);
    }
    let connected: Option<String> = sqlx::query_scalar(
        "SELECT id FROM connection_requests
         WHERE status = 'ACCEPTED'
           AND ((sender_id = ANY($1) AND receiver_id = $2)
             OR (sender_id = $2 AND receiver_id = ANY($1)))
         LIMIT 1",
    )
    .bind(my_ids)
    .bind(peer_id)
    .fetch_optional(db)
    .await?;
    Ok(connected.is_some())
}

/// Build the full set of allowed realtime channels (WS & SSE) for a verified JWT.
pub async fn resolve_allowed_channels(
    db: &PgPool,
    claims: &JwtClaims,
) -> AppResult<HashSet<String>> {
    let mut allowed = HashSet::new();
    allowed.insert(format!("user:{}", claims.sub));
    if let Some(ref uid) = claims.user_id {
        allowed.insert(format!("user:{uid}"));
    }
    if let Some(ref aid) = claims.attendee_id {
        allowed.insert(format!("user:{aid}"));
    }

    // Add all attendee IDs and joined event channels from PostgreSQL
    let att_rows = sqlx::query(
        "SELECT id, event_id FROM attendees
         WHERE id = $1
            OR ($2 <> '' AND user_id = $2)
            OR ($3 <> '' AND LOWER(email) = LOWER($3))",
    )
    .bind(claims.attendee_id.as_deref().unwrap_or(&claims.sub))
    .bind(claims.user_id.as_deref().unwrap_or(""))
    .bind(claims.email.trim())
    .fetch_all(db)
    .await
    .unwrap_or_default();

    for r in att_rows {
        let aid: String = r.get("id");
        let eid: String = r.get("event_id");
        allowed.insert(format!("user:{aid}"));
        allowed.insert(format!("event:{eid}"));
    }

    let org_id = claims.organiser_id.as_deref().or_else(|| {
        if claims.role.eq_ignore_ascii_case("organiser") {
            Some(claims.sub.as_str())
        } else {
            None
        }
    });
    if let Some(oid) = org_id {
        allowed.insert(format!("organiser:{oid}"));
        let org_events: Vec<String> = sqlx::query_scalar(
            "SELECT id FROM events WHERE organiser_id = $1 AND status <> 'DELETED'",
        )
        .bind(oid)
        .fetch_all(db)
        .await
        .unwrap_or_default();
        for eid in org_events {
            allowed.insert(format!("event:{eid}"));
        }
    }

    if claims.is_admin || claims.is_super_admin || claims.role.eq_ignore_ascii_case("super-admin") {
        allowed.insert("admins".to_string());
    }

    Ok(allowed)
}

/// Environment-based CORS layer (strict in production, supports localhost/LAN/dev tunnels in development).
pub fn build_cors_layer(cfg: &Config) -> CorsLayer {
    let exact_origins: HashSet<String> = cfg
        .allowed_origins
        .iter()
        .map(|s| s.trim().trim_end_matches('/').to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    let is_prod = cfg.is_production();

    let origin_predicate = AllowOrigin::predicate(move |origin: &HeaderValue, _req_parts| {
        let Ok(raw) = origin.to_str() else {
            return false;
        };
        let norm = raw.trim().trim_end_matches('/').to_lowercase();
        if exact_origins.contains(&norm) {
            return true;
        }
        if !is_prod {
            // Allow local dev & LAN Flutter/Web origins and temporary test tunnels in non-production
            if norm.starts_with("http://localhost:")
                || norm.starts_with("http://127.0.0.1:")
                || norm.starts_with("http://192.168.")
                || norm.starts_with("http://10.")
                || norm.ends_with(".free.pinggy.net")
                || norm.ends_with(".run.pinggy-free.link")
                || norm.ends_with(".trycloudflare.com")
            {
                return true;
            }
        }
        false
    });

    CorsLayer::new()
        .allow_origin(origin_predicate)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PATCH,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::ACCEPT,
            header::ORIGIN,
        ])
        .allow_credentials(true)
}

/// M-01: Consistent HTTP security headers for both `/api/*` and `vims-web` HTML routes.
/// - Emits HSTS ONLY in production over HTTPS (`x-forwarded-proto: https` or `https://` `FRONTEND_URL`).
/// - Uses a strict `default-src 'none'` CSP for API JSON endpoints and a tailored CSP for `vims-web` HTML pages.
pub async fn security_headers_middleware(
    State(state): State<AppState>,
    req: Request<Body>,
    next: Next,
) -> Response {
    let is_api = req.uri().path().starts_with("/api/");
    let is_https = req
        .headers()
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .map(|raw| {
            raw.split(',')
                .next()
                .unwrap_or("")
                .trim()
                .eq_ignore_ascii_case("https")
        })
        .unwrap_or(false)
        || state.config.frontend_url.starts_with("https://");
    let emit_hsts = state.config.is_production() && is_https;

    let mut res = next.run(req).await;
    let headers = res.headers_mut();

    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("strict-origin-when-cross-origin"),
    );
    headers.insert(
        HeaderName::from_static("permissions-policy"),
        HeaderValue::from_static("camera=(self), microphone=(), geolocation=(), payment=()"),
    );

    let csp = if is_api {
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    } else {
        // vims-web uses inline <style>/<script> in layout.rs; non-self script/object/frame sources remain blocked.
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    };
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(csp),
    );

    if emit_hsts {
        headers.insert(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000; includeSubDomains"),
        );
    }

    res
}

/// M-02: Neutralises spreadsheet formula injection (CSV/Excel DDE & formula evaluation).
/// Prefixes any cell starting with `=`, `+`, `-`, `@`, `\t`, `\r` (or leading whitespace
/// followed by `=`, `+`, `-`, `@`) with a single quote (`'`), while preserving a plain
/// single placeholder hyphen (`"-"`) and normal text unchanged.
pub fn sanitize_excel_cell(value: &str) -> Cow<'_, str> {
    if value.is_empty() || value == "-" {
        return Cow::Borrowed(value);
    }
    let first = value.chars().next();
    let starts_dangerous = matches!(first, Some('=' | '+' | '-' | '@' | '\t' | '\r'));
    let trimmed_starts_dangerous = if !starts_dangerous {
        let trimmed = value.trim_start_matches([' ', '\t', '\r', '\n']);
        !trimmed.is_empty()
            && trimmed != "-"
            && matches!(trimmed.chars().next(), Some('=' | '+' | '-' | '@'))
    } else {
        false
    };

    if starts_dangerous || trimmed_starts_dangerous {
        let mut out = String::with_capacity(value.len() + 1);
        out.push('\'');
        out.push_str(value);
        Cow::Owned(out)
    } else {
        Cow::Borrowed(value)
    }
}

#[cfg(test)]
mod excel_formula_tests {
    use super::sanitize_excel_cell;

    #[test]
    fn m02_neutralises_all_dangerous_formula_prefixes() {
        let cases = [
            ("=CMD|' /C calc'!A0", "'=CMD|' /C calc'!A0"),
            ("=HYPERLINK(\"http://evil.test\",\"Click\")", "'=HYPERLINK(\"http://evil.test\",\"Click\")"),
            ("+1+1", "'+1+1"),
            ("+91 98765 43210", "'+91 98765 43210"),
            ("-2+3+cmd|' /C calc'!A0", "'-2+3+cmd|' /C calc'!A0"),
            ("@SUM(1+1)*cmd|' /C calc'!A0", "'@SUM(1+1)*cmd|' /C calc'!A0"),
            ("\t=1+1", "'\t=1+1"),
            ("\r=1+1", "'\r=1+1"),
            ("  =1+1", "'  =1+1"),
            (" \t@SUM(A1:A2)", "' \t@SUM(A1:A2)"),
        ];
        for (input, expected) in cases {
            assert_eq!(sanitize_excel_cell(input).as_ref(), expected, "Failed for input: {input:?}");
        }
    }

    #[test]
    fn m02_preserves_normal_values_and_single_hyphen_placeholder() {
        for safe in [
            "",
            "-",
            "Priya Sharma",
            "Acme Tech Pvt. Ltd.",
            "priya@acmetech.com",
            "9876543210",
            "12 Anna Salai, Chennai - 600002",
            "VP - Engineering",
            "hello@world.com",
        ] {
            assert_eq!(sanitize_excel_cell(safe).as_ref(), safe, "Unexpectedly mutated safe value: {safe:?}");
        }
    }
}
