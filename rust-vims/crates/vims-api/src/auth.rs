use axum::{
    extract::{FromRequestParts, State},
    http::{header::AUTHORIZATION, request::Parts},
    routing::post,
    Json, Router,
};
use base64::Engine;
use chrono::{Duration, Utc};
use hmac::{Hmac, Mac};
use rand::Rng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::Row;

type HmacSha256 = Hmac<Sha256>;

use crate::{
    error::{AppError, AppResult},
    state::AppState,
};
use vims_shared::generate_id;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JwtClaims {
    pub sub: String,
    pub email: String,
    pub role: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub event_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub organiser_id: Option<String>,
    #[serde(default)]
    pub is_super_admin: bool,
    pub exp: usize,
    pub iat: usize,
}

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub sub: String,
    pub email: String,
    pub role: String,
    pub event_id: Option<String>,
}

impl AuthUser {
    pub fn require_role(&self, expected: &str) -> AppResult<()> {
        if self.role.eq_ignore_ascii_case(expected) {
            Ok(())
        } else {
            Err(AppError::Forbidden(format!(
                "Requires {expected} role"
            )))
        }
    }
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let auth_header = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| AppError::Unauthorized("Missing Authorization header".into()))?;

        let token = auth_header
            .strip_prefix("Bearer ")
            .ok_or_else(|| AppError::Unauthorized("Invalid Bearer token".into()))?;

        let claims = verify_jwt(token, &state.config.jwt_secret)
            .map_err(|_| AppError::Unauthorized("Invalid or expired token".into()))?;

        Ok(AuthUser {
            sub: claims.sub,
            email: claims.email,
            role: claims.role,
            event_id: claims.event_id,
        })
    }
}

pub fn verify_jwt(token: &str, secret: &str) -> Result<JwtClaims, ()> {
    let mut parts = token.split('.');
    let hdr_b64 = parts.next().ok_or(())?;
    let pay_b64 = parts.next().ok_or(())?;
    let sig_b64 = parts.next().ok_or(())?;
    if parts.next().is_some() {
        return Err(());
    }
    let signing_input = format!("{hdr_b64}.{pay_b64}");
    let sig_bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(sig_b64)
        .map_err(|_| ())?;
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).map_err(|_| ())?;
    mac.update(signing_input.as_bytes());
    mac.verify_slice(&sig_bytes).map_err(|_| ())?;

    let payload_bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(pay_b64)
        .map_err(|_| ())?;
    let claims: JwtClaims = serde_json::from_slice(&payload_bytes).map_err(|_| ())?;
    if (Utc::now().timestamp() as usize) > claims.exp {
        return Err(());
    }
    Ok(claims)
}

pub fn issue_jwt(
    secret: &str,
    sub: String,
    email: String,
    role: &str,
    event_id: Option<String>,
    organiser_id: Option<String>,
    is_super_admin: bool,
) -> AppResult<String> {
    let now = Utc::now();
    let exp = (now + Duration::hours(24)).timestamp() as usize;
    let claims = JwtClaims {
        sub,
        email,
        role: role.to_string(),
        event_id,
        organiser_id,
        is_super_admin,
        exp,
        iat: now.timestamp() as usize,
    };
    let hdr_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(br#"{"alg":"HS256","typ":"JWT"}"#);
    let pay_json = serde_json::to_vec(&claims)
        .map_err(|e| AppError::Internal(format!("Token serialize failed: {e}")))?;
    let pay_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(pay_json);
    let signing_input = format!("{hdr_b64}.{pay_b64}");
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes())
        .map_err(|e| AppError::Internal(format!("HMAC init failed: {e}")))?;
    mac.update(signing_input.as_bytes());
    let sig_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(mac.finalize().into_bytes());
    Ok(format!("{signing_input}.{sig_b64}"))
}

fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/attendee/check", post(attendee_check))
        .route("/attendee/send-otp", post(attendee_send_otp))
        .route("/attendee/verify-otp", post(attendee_verify_otp))
        .route("/attendee/walkin", post(attendee_walkin))
        .route("/organiser/login", post(organiser_login))
        .route("/super-admin/login", post(super_admin_login))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AttendeeCheckReq {
    event_slug: String,
    identifier: String,
}

async fn attendee_check(
    State(state): State<AppState>,
    Json(req): Json<AttendeeCheckReq>,
) -> AppResult<Json<serde_json::Value>> {
    let ev = sqlx::query(
        "SELECT id, slug, name, venue, start_at, end_at FROM events WHERE slug = $1 OR id = $1 LIMIT 1",
    )
    .bind(req.event_slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let event_id: String = ev.get("id");
    let ident = req.identifier.trim().to_lowercase();
    let digits: String = ident.chars().filter(|c| c.is_ascii_digit()).collect();
    let tail10 = if digits.len() >= 10 {
        digits[digits.len() - 10..].to_string()
    } else {
        digits.clone()
    };

    let existing = sqlx::query(
        "SELECT id, first_name, last_name, email, phone, company, designation, profile_completed
         FROM attendees
         WHERE event_id = $1 AND (LOWER(email) = $2 OR ($3 <> '' AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $3))
         LIMIT 1",
    )
    .bind(&event_id)
    .bind(&ident)
    .bind(&tail10)
    .fetch_optional(&state.db)
    .await?;

    if let Some(row) = existing {
        let att_email: String = row.get("email");
        let past_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM attendees WHERE LOWER(email) = LOWER($1) AND event_id <> $2",
        )
        .bind(&att_email)
        .bind(&event_id)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);

        let profile_completed: bool = row.get("profile_completed");
        let status = if past_count > 0 || profile_completed {
            "returning"
        } else {
            "pre_registered"
        };

        return Ok(Json(serde_json::json!({
            "registered": true,
            "status": status,
            "eventId": event_id,
            "attendee": {
                "id": row.get::<String, _>("id"),
                "firstName": row.get::<String, _>("first_name"),
                "lastName": row.get::<String, _>("last_name"),
                "email": att_email,
                "phone": row.get::<String, _>("phone"),
                "company": row.get::<String, _>("company"),
                "designation": row.get::<String, _>("designation"),
                "profileCompleted": profile_completed,
                "pastEventsCount": past_count,
            }
        })));
    }

    Ok(Json(serde_json::json!({
        "registered": false,
        "status": "walk_in",
        "eventId": event_id,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SendOtpReq {
    event_slug: String,
    identifier: String,
}

async fn attendee_send_otp(
    State(state): State<AppState>,
    Json(req): Json<SendOtpReq>,
) -> AppResult<Json<serde_json::Value>> {
    let ev_id: String = sqlx::query_scalar(
        "SELECT id FROM events WHERE slug = $1 OR id = $1 LIMIT 1",
    )
    .bind(req.event_slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let ident = req.identifier.trim().to_lowercase();
    let digits: String = ident.chars().filter(|c| c.is_ascii_digit()).collect();
    let tail10 = if digits.len() >= 10 {
        digits[digits.len() - 10..].to_string()
    } else {
        digits.clone()
    };

    let att_email: String = sqlx::query_scalar(
        "SELECT email FROM attendees
         WHERE event_id = $1 AND (LOWER(email) = $2 OR ($3 <> '' AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $3))
         LIMIT 1",
    )
    .bind(&ev_id)
    .bind(&ident)
    .bind(&tail10)
    .fetch_optional(&state.db)
    .await?
    .unwrap_or_else(|| ident.clone());

    let otp: String = format!("{:06}", rand::rng().random_range(100000..999999));
    let otp_hash = sha256_hex(&otp);
    let expires_at = Utc::now() + Duration::minutes(10);

    sqlx::query(
        "INSERT INTO otp_verifications (id, email, otp_hash, purpose, expires_at, created_at)
         VALUES ($1, $2, $3, 'ATTENDEE_LOGIN', $4, NOW())",
    )
    .bind(generate_id("otp_"))
    .bind(&att_email)
    .bind(&otp_hash)
    .bind(expires_at.naive_utc())
    .execute(&state.db)
    .await?;

    Ok(Json(serde_json::json!({
        "sent": true,
        "email": att_email,
        "devOtp": otp,
        "message": "OTP generated (auto-filled in dev mode)"
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VerifyOtpReq {
    event_slug: String,
    identifier: String,
    otp: String,
}

async fn attendee_verify_otp(
    State(state): State<AppState>,
    Json(req): Json<VerifyOtpReq>,
) -> AppResult<Json<serde_json::Value>> {
    let ev_id: String = sqlx::query_scalar(
        "SELECT id FROM events WHERE slug = $1 OR id = $1 LIMIT 1",
    )
    .bind(req.event_slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let ident = req.identifier.trim().to_lowercase();
    let digits: String = ident.chars().filter(|c| c.is_ascii_digit()).collect();
    let tail10 = if digits.len() >= 10 {
        digits[digits.len() - 10..].to_string()
    } else {
        digits.clone()
    };

    let att = sqlx::query(
        "SELECT id, first_name, last_name, email, phone, company, designation, city, industry, profile_completed
         FROM attendees
         WHERE event_id = $1 AND (LOWER(email) = $2 OR ($3 <> '' AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $3))
         LIMIT 1",
    )
    .bind(&ev_id)
    .bind(&ident)
    .bind(&tail10)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Attendee not found for this event".into()))?;

    let att_id: String = att.get("id");
    let att_email: String = att.get("email");
    let otp_hash = sha256_hex(req.otp.trim());

    let valid_otp = sqlx::query(
        "SELECT id FROM otp_verifications
         WHERE LOWER(email) = LOWER($1) AND otp_hash = $2 AND used_at IS NULL AND expires_at > NOW()
         ORDER BY created_at DESC LIMIT 1",
    )
    .bind(&att_email)
    .bind(&otp_hash)
    .fetch_optional(&state.db)
    .await?;

    if let Some(otp_row) = valid_otp {
        let otp_id: String = otp_row.get("id");
        let _ = sqlx::query("UPDATE otp_verifications SET used_at = NOW() WHERE id = $1")
            .bind(otp_id)
            .execute(&state.db)
            .await;
    } else {
        return Err(AppError::Unauthorized("Invalid or expired OTP".into()));
    }

    let token = issue_jwt(
        &state.config.jwt_secret,
        att_id.clone(),
        att_email.clone(),
        "attendee",
        Some(ev_id.clone()),
        None,
        false,
    )?;

    Ok(Json(serde_json::json!({
        "accessToken": token,
        "role": "attendee",
        "needsOnboarding": !att.get::<bool, _>("profile_completed"),
        "user": {
            "id": att_id,
            "eventId": ev_id,
            "firstName": att.get::<String, _>("first_name"),
            "lastName": att.get::<String, _>("last_name"),
            "email": att_email,
            "phone": att.get::<String, _>("phone"),
            "company": att.get::<String, _>("company"),
            "designation": att.get::<String, _>("designation"),
            "city": att.get::<String, _>("city"),
            "industry": att.get::<String, _>("industry"),
            "profileCompleted": att.get::<bool, _>("profile_completed"),
        }
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WalkInReq {
    event_slug: String,
    first_name: String,
    #[serde(default)]
    last_name: String,
    email: String,
    phone: String,
    #[serde(default)]
    company: String,
    #[serde(default)]
    designation: String,
    #[serde(default)]
    industry: String,
    #[serde(default)]
    city: String,
    #[serde(default = "default_true")]
    connect_all: bool,
    #[serde(default)]
    connect_category: Option<String>,
}

fn default_true() -> bool {
    true
}

async fn attendee_walkin(
    State(state): State<AppState>,
    Json(req): Json<WalkInReq>,
) -> AppResult<Json<serde_json::Value>> {
    if req.first_name.trim().is_empty() || req.email.trim().is_empty() {
        return Err(AppError::BadRequest("Name and email are required".into()));
    }
    let ev_id: String = sqlx::query_scalar(
        "SELECT id FROM events WHERE slug = $1 OR id = $1 LIMIT 1",
    )
    .bind(req.event_slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let email = req.email.trim().to_lowercase();
    let existing_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM attendees WHERE event_id = $1 AND LOWER(email) = $2 LIMIT 1",
    )
    .bind(&ev_id)
    .bind(&email)
    .fetch_optional(&state.db)
    .await?;

    let industry = if req.industry.trim().is_empty() {
        "Software".to_string()
    } else {
        req.industry.trim().to_string()
    };

    let att_id = if let Some(id) = existing_id {
        sqlx::query(
            "UPDATE attendees
             SET first_name = $1, last_name = $2, phone = $3, company = $4, designation = $5,
                 industry = $6, city = $7, profile_completed = true, profile_completed_at = NOW(), last_active_at = NOW()
             WHERE id = $8",
        )
        .bind(req.first_name.trim())
        .bind(req.last_name.trim())
        .bind(req.phone.trim())
        .bind(req.company.trim())
        .bind(req.designation.trim())
        .bind(&industry)
        .bind(req.city.trim())
        .bind(&id)
        .execute(&state.db)
        .await?;
        id
    } else {
        let new_id = generate_id("att_");
        sqlx::query(
            "INSERT INTO attendees (
                id, event_id, first_name, last_name, email, phone, designation, company,
                business_type, industry, city, role, registered_at, last_active_at,
                is_paused, consent_given, consented_at, profile_completed, profile_completed_at
             ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8,
                'B2B', $9, $10, 'ATTENDEE', NOW(), NOW(),
                false, true, NOW(), true, NOW()
             )",
        )
        .bind(&new_id)
        .bind(&ev_id)
        .bind(req.first_name.trim())
        .bind(req.last_name.trim())
        .bind(&email)
        .bind(req.phone.trim())
        .bind(req.designation.trim())
        .bind(req.company.trim())
        .bind(&industry)
        .bind(req.city.trim())
        .execute(&state.db)
        .await?;
        new_id
    };

    let target_cat = req
        .connect_category
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if req.connect_all || target_cat.is_some() {
        let peers: Vec<String> = if req.connect_all {
            sqlx::query_scalar(
                "SELECT id FROM attendees WHERE event_id = $1 AND id <> $2 LIMIT 50",
            )
            .bind(&ev_id)
            .bind(&att_id)
            .fetch_all(&state.db)
            .await
            .unwrap_or_default()
        } else {
            let pattern = format!("%{}%", target_cat.unwrap_or_default());
            sqlx::query_scalar(
                "SELECT id FROM attendees
                 WHERE event_id = $1 AND id <> $2
                   AND (industry ILIKE $3 OR business_type ILIKE $3 OR designation ILIKE $3 OR company ILIKE $3)
                 LIMIT 50",
            )
            .bind(&ev_id)
            .bind(&att_id)
            .bind(&pattern)
            .fetch_all(&state.db)
            .await
            .unwrap_or_default()
        };

        for peer_id in peers {
            let _ = sqlx::query(
                "INSERT INTO connection_requests (id, event_id, sender_id, receiver_id, status, created_at)
                 VALUES ($1, $2, $3, $4, 'PENDING', NOW())
                 ON CONFLICT (event_id, sender_id, receiver_id) DO NOTHING",
            )
            .bind(generate_id("conn_"))
            .bind(&ev_id)
            .bind(&att_id)
            .bind(&peer_id)
            .execute(&state.db)
            .await;
        }
    }

    let token = issue_jwt(
        &state.config.jwt_secret,
        att_id.clone(),
        email.clone(),
        "attendee",
        Some(ev_id.clone()),
        None,
        false,
    )?;

    Ok(Json(serde_json::json!({
        "accessToken": token,
        "role": "attendee",
        "user": {
            "id": att_id,
            "eventId": ev_id,
            "firstName": req.first_name.trim(),
            "lastName": req.last_name.trim(),
            "email": email,
            "phone": req.phone.trim(),
            "company": req.company.trim(),
            "designation": req.designation.trim(),
            "industry": industry,
            "city": req.city.trim(),
            "profileCompleted": true,
        }
    })))
}

#[derive(Deserialize)]
struct PasswordLoginReq {
    email: String,
    password: String,
}

async fn organiser_login(
    State(state): State<AppState>,
    Json(req): Json<PasswordLoginReq>,
) -> AppResult<Json<serde_json::Value>> {
    let row = sqlx::query(
        "SELECT id, name, organisation, email, password_hash, mobile, status::text AS status
         FROM organisers WHERE LOWER(email) = LOWER($1) LIMIT 1",
    )
    .bind(req.email.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::Unauthorized("Invalid email or password".into()))?;

    let status: String = row.get("status");
    if status == "SUSPENDED" {
        return Err(AppError::Forbidden("Organiser account is suspended".into()));
    }

    let hash: String = row.get("password_hash");
    let pwd = req.password.clone();
    let valid = tokio::task::spawn_blocking(move || bcrypt::verify(pwd, &hash).unwrap_or(false))
        .await
        .unwrap_or(false);

    if !valid {
        return Err(AppError::Unauthorized("Invalid email or password".into()));
    }

    let id: String = row.get("id");
    let email: String = row.get("email");
    let token = issue_jwt(
        &state.config.jwt_secret,
        id.clone(),
        email.clone(),
        "organiser",
        None,
        Some(id.clone()),
        false,
    )?;

    Ok(Json(serde_json::json!({
        "accessToken": token,
        "role": "organiser",
        "user": {
            "id": id,
            "name": row.get::<String, _>("name"),
            "organisation": row.get::<String, _>("organisation"),
            "email": email,
            "mobile": row.get::<String, _>("mobile"),
            "status": status,
        }
    })))
}

async fn super_admin_login(
    State(state): State<AppState>,
    Json(req): Json<PasswordLoginReq>,
) -> AppResult<Json<serde_json::Value>> {
    let row = sqlx::query(
        "SELECT id, email, password_hash, name FROM super_admins WHERE LOWER(email) = LOWER($1) LIMIT 1",
    )
    .bind(req.email.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::Unauthorized("Invalid admin credentials".into()))?;

    let hash: String = row.get("password_hash");
    let pwd = req.password.clone();
    let valid = tokio::task::spawn_blocking(move || bcrypt::verify(pwd, &hash).unwrap_or(false))
        .await
        .unwrap_or(false);

    if !valid {
        return Err(AppError::Unauthorized("Invalid admin credentials".into()));
    }

    let id: String = row.get("id");
    let email: String = row.get("email");
    let _ = sqlx::query("UPDATE super_admins SET last_login_at = NOW() WHERE id = $1")
        .bind(&id)
        .execute(&state.db)
        .await;

    let token = issue_jwt(
        &state.config.jwt_secret,
        id.clone(),
        email.clone(),
        "super-admin",
        None,
        None,
        true,
    )?;

    Ok(Json(serde_json::json!({
        "accessToken": token,
        "role": "super-admin",
        "user": {
            "id": id,
            "email": email,
            "name": row.get::<String, _>("name"),
        }
    })))
}
