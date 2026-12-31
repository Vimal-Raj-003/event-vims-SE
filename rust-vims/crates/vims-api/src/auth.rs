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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attendee_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub organiser_id: Option<String>,
    #[serde(default)]
    pub is_super_admin: bool,
    #[serde(default)]
    pub can_attend: bool,
    #[serde(default)]
    pub can_organise: bool,
    #[serde(default)]
    pub is_admin: bool,
    pub exp: usize,
    pub iat: usize,
}

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub sub: String,
    pub email: String,
    pub role: String,
    pub user_id: Option<String>,
    pub attendee_id: Option<String>,
    pub event_id: Option<String>,
    pub organiser_id: Option<String>,
    pub is_super_admin: bool,
    pub can_organise: bool,
    pub is_admin: bool,
}

impl AuthUser {
    pub fn require_role(&self, expected: &str) -> AppResult<()> {
        let exp_lc = expected.to_lowercase();
        let role_lc = self.role.to_lowercase();
        let ok = match exp_lc.as_str() {
            "super-admin" | "super_admin" | "admin" => {
                self.is_admin
                    || self.is_super_admin
                    || role_lc == "super-admin"
                    || role_lc == "super_admin"
                    || role_lc == "admin"
            }
            "organiser" => {
                self.can_organise
                    || self.organiser_id.is_some()
                    || role_lc == "organiser"
                    || self.is_admin
                    || self.is_super_admin
            }
            _ => role_lc == exp_lc,
        };
        if ok {
            Ok(())
        } else {
            Err(AppError::Forbidden(format!(
                "Requires {expected} role"
            )))
        }
    }

    pub fn effective_user_id(&self) -> &str {
        self.user_id.as_deref().unwrap_or(&self.sub)
    }

    pub fn effective_organiser_id(&self) -> Option<&str> {
        self.organiser_id.as_deref().or_else(|| {
            if self.role.eq_ignore_ascii_case("organiser") {
                Some(self.sub.as_str())
            } else {
                None
            }
        })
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
            .or_else(|| auth_header.strip_prefix("bearer "))
            .ok_or_else(|| AppError::Unauthorized("Invalid Bearer token".into()))?;

        let claims = verify_jwt(token, &state.config.jwt_secret)
            .map_err(|_| AppError::Unauthorized("Invalid or expired token".into()))?;

        crate::security::ensure_account_active(&state.db, &claims).await?;

        Ok(AuthUser {
            sub: claims.sub,
            email: claims.email,
            role: claims.role,
            user_id: claims.user_id,
            attendee_id: claims.attendee_id,
            event_id: claims.event_id,
            organiser_id: claims.organiser_id,
            is_super_admin: claims.is_super_admin,
            can_organise: claims.can_organise,
            is_admin: claims.is_admin,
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

pub fn sign_claims(secret: &str, claims: &JwtClaims) -> AppResult<String> {
    let hdr_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(br#"{"alg":"HS256","typ":"JWT"}"#);
    let pay_json = serde_json::to_vec(claims)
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

#[allow(dead_code)]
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
        user_id: None,
        attendee_id: None,
        event_id,
        organiser_id: organiser_id.clone(),
        is_super_admin,
        can_attend: true,
        can_organise: organiser_id.is_some() || role.eq_ignore_ascii_case("organiser"),
        is_admin: is_super_admin || role.eq_ignore_ascii_case("super-admin"),
        exp,
        iat: now.timestamp() as usize,
    };
    sign_claims(secret, &claims)
}

pub fn sha256_hex(input: &str) -> String {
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
        .route("/attendee/walk-in", post(attendee_walkin))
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
    let ident = req.identifier.trim().to_lowercase();
    if ident.is_empty() {
        return Err(AppError::BadRequest("Email or mobile is required".into()));
    }
    state.rate_limiter.check(
        "attendee_check",
        &ident,
        20,
        std::time::Duration::from_secs(300),
    )?;

    let ev = sqlx::query(
        "SELECT id FROM events WHERE (slug = $1 OR id = $1) AND status = 'PUBLISHED' LIMIT 1",
    )
    .bind(req.event_slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Published event not found".into()))?;

    let event_id: String = ev.get("id");
    let digits: String = ident.chars().filter(|c| c.is_ascii_digit()).collect();
    let tail10 = if digits.len() >= 10 {
        digits[digits.len() - 10..].to_string()
    } else {
        digits.clone()
    };

    let existing = sqlx::query(
        "SELECT email, profile_completed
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

        // Do NOT disclose attendee PII (email/phone/name/company) before OTP verification
        return Ok(Json(serde_json::json!({
            "registered": true,
            "status": status,
            "eventId": event_id,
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
    #[serde(default)]
    identifier: Option<String>,
    #[serde(default)]
    mobile: Option<String>,
    #[serde(default)]
    email: Option<String>,
}

async fn attendee_send_otp(
    State(state): State<AppState>,
    Json(req): Json<SendOtpReq>,
) -> AppResult<Json<serde_json::Value>> {
    let raw_ident_owned = req
        .identifier
        .or(req.mobile)
        .or(req.email)
        .unwrap_or_default();
    let raw_ident = raw_ident_owned.trim();
    let ident = raw_ident.to_lowercase();
    if ident.is_empty() {
        return Err(AppError::BadRequest(
            "Mobile number or email is required.".into(),
        ));
    }

    let normalized_mobile = crate::unified_auth::normalize_mobile(raw_ident);
    let is_email = ident.contains('@');
    if !is_email && normalized_mobile.is_none() {
        return Err(AppError::BadRequest(
            "Please enter a valid 10-digit mobile number (with country code) or email address."
                .into(),
        ));
    }

    let canonical_key = if let Some(ref mob) = normalized_mobile {
        mob.clone()
    } else {
        ident.clone()
    };

    state.rate_limiter.check(
        "otp_send",
        &canonical_key,
        5,
        std::time::Duration::from_secs(300),
    )?;
    state.rate_limiter.check_cooldown(
        "otp_send_cd",
        &canonical_key,
        std::time::Duration::from_secs(60),
    )?;

    let ev_row = sqlx::query(
        "SELECT id, end_at FROM events WHERE (slug = $1 OR id = $1) AND status = 'PUBLISHED' LIMIT 1",
    )
    .bind(req.event_slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Published event not found".into()))?;
    let ev_id: String = ev_row.get("id");

    let digits: String = ident.chars().filter(|c| c.is_ascii_digit()).collect();
    let tail10 = if digits.len() >= 10 {
        digits[digits.len() - 10..].to_string()
    } else {
        digits.clone()
    };

    let att_row = sqlx::query(
        "SELECT email, phone FROM attendees
         WHERE event_id = $1 AND (LOWER(email) = $2 OR ($3 <> '' AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $3))
         LIMIT 1",
    )
    .bind(&ev_id)
    .bind(&ident)
    .bind(&tail10)
    .fetch_optional(&state.db)
    .await?;

    let (otp_storage_key, dispatch_email, dispatch_phone, masked_contact) = if let Some(row) = att_row {
        let a_email = row.get::<String, _>("email").to_lowercase();
        let a_phone = row.get::<String, _>("phone");
        let phone_opt = if !a_phone.trim().is_empty() {
            Some(a_phone)
        } else {
            normalized_mobile.clone()
        };
        let email_opt = if a_email.contains('@') {
            Some(a_email.clone())
        } else if is_email {
            Some(ident.clone())
        } else {
            None
        };
        let key = if normalized_mobile.is_some() {
            canonical_key.clone()
        } else {
            a_email.clone()
        };
        let masked = if let Some(ref mob) = normalized_mobile {
            let last4 = if mob.len() >= 4 { &mob[mob.len() - 4..] } else { mob.as_str() };
            format!("******{last4}")
        } else {
            crate::unified_auth::mask_email_pub(&a_email)
        };
        (key, email_opt, phone_opt, masked)
    } else if let Some(ref mob) = normalized_mobile {
        let last4 = if mob.len() >= 4 { &mob[mob.len() - 4..] } else { mob.as_str() };
        (mob.clone(), None, Some(mob.clone()), format!("******{last4}"))
    } else {
        (
            ident.clone(),
            Some(ident.clone()),
            None,
            crate::unified_auth::mask_email_pub(&ident),
        )
    };

    // Block suspended/blocked accounts before issuing OTP (without leaking user existence details)
    let blocked: Option<String> = sqlx::query_scalar(
        "SELECT status::text FROM users
         WHERE ($1 <> '' AND LOWER(email) = LOWER($1))
            OR ($2 <> '' AND (mobile_normalized = $2 OR RIGHT(REGEXP_REPLACE(COALESCE(mobile,''), '[^0-9]', '', 'g'), 10) = $3))
         LIMIT 1",
    )
    .bind(dispatch_email.as_deref().unwrap_or(""))
    .bind(normalized_mobile.as_deref().unwrap_or(""))
    .bind(&tail10)
    .fetch_optional(&state.db)
    .await?;
    if let Some(st) = blocked {
        if st.eq_ignore_ascii_case("BLOCKED") || st.eq_ignore_ascii_case("SUSPENDED") {
            return Err(AppError::Forbidden(
                "This account has been suspended or blocked.".into(),
            ));
        }
    }

    let otp: String = format!("{:06}", rand::rng().random_range(100000..=999999));
    crate::unified_auth::store_otp_hashed(&state, &otp_storage_key, "ATTENDEE_LOGIN", &otp).await?;

    let delivery = crate::unified_auth::dispatch_otp(
        &state,
        dispatch_email.as_deref(),
        dispatch_phone.as_deref(),
        &otp,
        "Enter this 6-digit code to verify your identity for VIMS Events.",
    )
    .await;

    let msg = if delivery.sms_delivered && delivery.email_delivered {
        format!("A 6-digit OTP has been sent via SMS and email ({masked_contact}).")
    } else if delivery.sms_delivered {
        format!("A 6-digit SMS OTP has been sent to {masked_contact}.")
    } else if delivery.email_delivered {
        format!("A 6-digit verification code has been sent to {masked_contact}.")
    } else {
        "Verification code generated. Configure MSG91 SMS or SMTP credentials on the server to deliver OTPs."
            .to_string()
    };

    Ok(Json(serde_json::json!({
        "sent": true,
        "maskedEmail": masked_contact,
        "maskedContact": masked_contact,
        "emailDelivered": delivery.email_delivered,
        "smsDelivered": delivery.sms_delivered,
        "smsConfigured": state.config.is_sms_configured(),
        "message": msg,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VerifyOtpReq {
    event_slug: String,
    #[serde(default)]
    identifier: Option<String>,
    #[serde(default)]
    mobile: Option<String>,
    #[serde(default)]
    email: Option<String>,
    otp: String,
}

async fn attendee_verify_otp(
    State(state): State<AppState>,
    Json(req): Json<VerifyOtpReq>,
) -> AppResult<Json<serde_json::Value>> {
    let raw_ident_owned = req
        .identifier
        .or(req.mobile)
        .or(req.email)
        .unwrap_or_default();
    let raw_ident = raw_ident_owned.trim();
    let ident = raw_ident.to_lowercase();
    if ident.is_empty() || req.otp.trim().is_empty() {
        return Err(AppError::BadRequest("Identifier and OTP are required".into()));
    }
    let normalized_mobile = crate::unified_auth::normalize_mobile(raw_ident);
    let canonical_key = normalized_mobile.clone().unwrap_or_else(|| ident.clone());
    state.rate_limiter.check(
        "otp_verify",
        &canonical_key,
        10,
        std::time::Duration::from_secs(300),
    )?;

    let ev_row = sqlx::query(
        "SELECT id, name, slug, expected_count,
                (SELECT COUNT(*) FROM attendees a WHERE a.event_id = events.id) AS att_count
         FROM events WHERE (slug = $1 OR id = $1) AND status = 'PUBLISHED' LIMIT 1",
    )
    .bind(req.event_slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Published event not found".into()))?;
    let ev_id: String = ev_row.get("id");
    let ev_name: String = ev_row.get("name");

    let digits: String = ident.chars().filter(|c| c.is_ascii_digit()).collect();
    let tail10 = if digits.len() >= 10 {
        digits[digits.len() - 10..].to_string()
    } else {
        digits.clone()
    };

    let att = sqlx::query(
        "SELECT id, user_id, first_name, last_name, email, phone, company, designation, city, industry, address, website_url, linkedin_url, profile_completed
         FROM attendees
         WHERE event_id = $1 AND (LOWER(email) = $2 OR ($3 <> '' AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $3))
         LIMIT 1",
    )
    .bind(&ev_id)
    .bind(&ident)
    .bind(&tail10)
    .fetch_optional(&state.db)
    .await?;

    // Determine OTP key (canonical mobile or attendee email) and verify OTP FIRST!
    let otp_key = if normalized_mobile.is_some() {
        canonical_key.clone()
    } else if let Some(ref a) = att {
        a.get::<String, _>("email").to_lowercase()
    } else {
        ident.clone()
    };

    let mut ok =
        crate::unified_auth::verify_stored_otp(&state, &otp_key, "ATTENDEE_LOGIN", &req.otp)
            .await?;
    if !ok {
        if let Some(ref a) = att {
            let att_em = a.get::<String, _>("email").to_lowercase();
            if !att_em.is_empty() && att_em != otp_key {
                ok = crate::unified_auth::verify_stored_otp(
                    &state,
                    &att_em,
                    "ATTENDEE_LOGIN",
                    &req.otp,
                )
                .await?;
            }
        }
    }
    if !ok {
        return Err(AppError::Unauthorized("Invalid or expired OTP".into()));
    }

    // PATH A: ALREADY REGISTERED FOR THIS SPECIFIC EVENT
    if let Some(att) = att {
        let att_id: String = att.get("id");
        let att_user_id: Option<String> = att.get("user_id");
        let att_email: String = att.get("email");

        let user_status: Option<String> = sqlx::query_scalar(
            "SELECT status::text FROM users WHERE ($1 <> '' AND id = $1) OR LOWER(email) = LOWER($2) LIMIT 1",
        )
        .bind(att_user_id.as_deref().unwrap_or(""))
        .bind(&att_email)
        .fetch_optional(&state.db)
        .await?;
        if let Some(st) = user_status {
            if st.eq_ignore_ascii_case("BLOCKED") || st.eq_ignore_ascii_case("SUSPENDED") {
                return Err(AppError::Forbidden(
                    "This account has been suspended or blocked.".into(),
                ));
            }
        }

        let now = Utc::now();
        let claims = JwtClaims {
            sub: att_id.clone(),
            email: att_email.clone(),
            role: "attendee".to_string(),
            user_id: att_user_id,
            attendee_id: Some(att_id.clone()),
            event_id: Some(ev_id.clone()),
            organiser_id: None,
            is_super_admin: false,
            can_attend: true,
            can_organise: false,
            is_admin: false,
            exp: (now + Duration::hours(24)).timestamp() as usize,
            iat: now.timestamp() as usize,
        };
        let token = sign_claims(&state.config.jwt_secret, &claims)?;
        let full_name = format!(
            "{} {}",
            att.get::<String, _>("first_name"),
            att.get::<String, _>("last_name")
        );
        crate::unified_auth::record_login_activity(
            &state,
            claims.user_id.as_deref(),
            full_name.trim(),
            &att_email,
            &att.get::<String, _>("phone"),
            "attendee",
            "EVENT_QR_OTP",
            Some(req.event_slug.trim()),
        )
        .await;

        return Ok(Json(serde_json::json!({
            "verified": true,
            "registered": true,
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
                "address": att.get::<Option<String>, _>("address").unwrap_or_default(),
                "websiteUrl": att.get::<Option<String>, _>("website_url").unwrap_or_default(),
                "linkedinUrl": att.get::<Option<String>, _>("linkedin_url").unwrap_or_default(),
                "profileCompleted": att.get::<bool, _>("profile_completed"),
            }
        })));
    }

    // PATH B: NOT REGISTERED FOR THIS SPECIFIC EVENT -> check capacity & issue short-lived walkInToken
    let att_count: i64 = ev_row.get("att_count");
    let capacity: Option<i32> = ev_row.get("expected_count");
    if let Some(cap) = capacity.filter(|&c| c > 0) {
        if att_count >= cap as i64 {
            return Err(AppError::Conflict(
                "This event has reached its maximum capacity.".into(),
            ));
        }
    }

    let now = Utc::now();
    let walkin_claims = JwtClaims {
        sub: canonical_key.clone(),
        email: if ident.contains('@') { ident.clone() } else { String::new() },
        role: "walkin_verified".to_string(),
        user_id: None,
        attendee_id: None,
        event_id: Some(ev_id.clone()),
        organiser_id: None,
        is_super_admin: false,
        can_attend: true,
        can_organise: false,
        is_admin: false,
        exp: (now + Duration::minutes(30)).timestamp() as usize,
        iat: now.timestamp() as usize,
    };
    let walkin_token = sign_claims(&state.config.jwt_secret, &walkin_claims)?;

    Ok(Json(serde_json::json!({
        "verified": true,
        "registered": false,
        "eventId": ev_id,
        "eventName": ev_name,
        "verifiedMobile": normalized_mobile.unwrap_or_default(),
        "verifiedEmail": if ident.contains('@') { ident } else { String::new() },
        "walkInToken": walkin_token,
        "message": "OTP verified. You are not registered for this event yet — please complete event registration."
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WalkInReq {
    event_slug: String,
    first_name: String,
    #[serde(default)]
    last_name: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    phone: String,
    #[serde(default)]
    otp: Option<String>,
    #[serde(default)]
    walk_in_token: Option<String>,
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
    if req.first_name.trim().is_empty() {
        return Err(AppError::BadRequest("Name is required".into()));
    }
    let normalized_phone = crate::unified_auth::normalize_mobile(&req.phone);
    let mut email = req.email.trim().to_lowercase();
    if email.is_empty() {
        if let Some(ref mob) = normalized_phone {
            let digits: String = mob.chars().filter(|c| c.is_ascii_digit()).collect();
            email = format!("mobile.{digits}@attendee.vims.events");
        } else {
            return Err(AppError::BadRequest(
                "Valid mobile number or email address is required.".into(),
            ));
        }
    } else if !email.contains('@') {
        return Err(AppError::BadRequest("Valid email address is required".into()));
    }

    let ev_row = sqlx::query(
        "SELECT id, expected_count, (SELECT COUNT(*) FROM attendees a WHERE a.event_id = events.id) AS att_count
         FROM events WHERE (slug = $1 OR id = $1) AND status = 'PUBLISHED' LIMIT 1",
    )
    .bind(req.event_slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Published event not found".into()))?;
    let ev_id: String = ev_row.get("id");

    // Enforce OTP verification via either pre-verified walkInToken (from /verify-otp) OR fresh OTP
    let verified_via_token = if let Some(tok) = req.walk_in_token.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        match verify_jwt(tok, &state.config.jwt_secret) {
            Ok(c) if c.role == "walkin_verified" && c.event_id.as_deref() == Some(ev_id.as_str()) => true,
            _ => {
                return Err(AppError::Unauthorized(
                    "Verification session expired. Please verify your OTP again.".into(),
                ));
            }
        }
    } else {
        false
    };

    if !verified_via_token {
        let rate_key = normalized_phone.clone().unwrap_or_else(|| email.clone());
        state
            .rate_limiter
            .check("otp_verify", &rate_key, 10, std::time::Duration::from_secs(300))?;

        let otp = req
            .otp
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                AppError::Unauthorized(
                    "OTP verification is required before completing attendee registration.".into(),
                )
            })?;

        let otp_valid =
            crate::unified_auth::verify_stored_otp(&state, &email, "ATTENDEE_LOGIN", otp).await?
                || crate::unified_auth::verify_stored_otp(&state, &email, "ATTENDEE_OTP", otp).await?
                || match normalized_phone.as_deref() {
                    Some(mob) => {
                        crate::unified_auth::verify_stored_otp(&state, mob, "ATTENDEE_LOGIN", otp)
                            .await?
                    }
                    None => false,
                };
        if !otp_valid {
            return Err(AppError::Unauthorized("Invalid or expired OTP.".into()));
        }
    }

    // Prevent overwriting an existing attendee account in this event (by email OR mobile)
    let phone_digits: String = req.phone.chars().filter(|c| c.is_ascii_digit()).collect();
    let tail10 = if phone_digits.len() >= 10 {
        phone_digits[phone_digits.len() - 10..].to_string()
    } else {
        String::new()
    };
    let existing_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM attendees
         WHERE event_id = $1
           AND (LOWER(email) = $2 OR ($3 <> '' AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $3))
         LIMIT 1",
    )
    .bind(&ev_id)
    .bind(&email)
    .bind(&tail10)
    .fetch_optional(&state.db)
    .await?;
    if existing_id.is_some() {
        return Err(AppError::Conflict(
            "An attendee with this mobile number or email is already registered for this event. Please sign in with OTP."
                .into(),
        ));
    }

    // Enforce event capacity when configured
    let att_count: i64 = ev_row.get("att_count");
    let capacity: Option<i32> = ev_row.get("expected_count");
    if let Some(cap) = capacity.filter(|&c| c > 0) {
        if att_count >= cap as i64 {
            return Err(AppError::Conflict(
                "This event has reached its maximum capacity.".into(),
            ));
        }
    }

    // Reject blocked/suspended platform users
    let user_row = sqlx::query(
        "SELECT id, status::text AS status FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1",
    )
    .bind(&email)
    .fetch_optional(&state.db)
    .await?;
    let linked_user_id = if let Some(u) = user_row {
        let st: String = u.get("status");
        if st.eq_ignore_ascii_case("BLOCKED") || st.eq_ignore_ascii_case("SUSPENDED") {
            return Err(AppError::Forbidden(
                "This account has been suspended or blocked.".into(),
            ));
        }
        Some(u.get::<String, _>("id"))
    } else {
        None
    };

    let industry = if req.industry.trim().is_empty() {
        "Software".to_string()
    } else {
        req.industry.trim().to_string()
    };

    let att_id = generate_id("att_");
    sqlx::query(
        "INSERT INTO attendees (
            id, event_id, user_id, first_name, last_name, email, phone, designation, company,
            business_type, industry, city, role, registered_at, last_active_at,
            is_paused, consent_given, consented_at, profile_completed, profile_completed_at
         ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            'B2B', $10, $11, 'ATTENDEE', NOW(), NOW(),
            false, true, NOW(), true, NOW()
         )",
    )
    .bind(&att_id)
    .bind(&ev_id)
    .bind(&linked_user_id)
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

    let target_cat = req
        .connect_category
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if req.connect_all || target_cat.is_some() {
        let peers: Vec<String> = if req.connect_all {
            sqlx::query_scalar(
                "SELECT id FROM attendees WHERE event_id = $1 AND id <> $2 AND is_paused = false LIMIT 50",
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
                 WHERE event_id = $1 AND id <> $2 AND is_paused = false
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

    let now = Utc::now();
    let claims = JwtClaims {
        sub: att_id.clone(),
        email: email.clone(),
        role: "attendee".to_string(),
        user_id: linked_user_id,
        attendee_id: Some(att_id.clone()),
        event_id: Some(ev_id.clone()),
        organiser_id: None,
        is_super_admin: false,
        can_attend: true,
        can_organise: false,
        is_admin: false,
        exp: (now + Duration::hours(24)).timestamp() as usize,
        iat: now.timestamp() as usize,
    };
    let token = sign_claims(&state.config.jwt_secret, &claims)?;
    let full_name = format!("{} {}", req.first_name.trim(), req.last_name.trim());
    crate::unified_auth::record_login_activity(
        &state,
        claims.user_id.as_deref(),
        full_name.trim(),
        &email,
        req.phone.trim(),
        "attendee",
        "EVENT_WALKIN",
        Some(req.event_slug.trim()),
    )
    .await;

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
    let email_key = req.email.trim().to_lowercase();
    state
        .rate_limiter
        .check("login", &email_key, 10, std::time::Duration::from_secs(300))?;

    let org_row = sqlx::query(
        "SELECT o.id, o.user_id, o.name, o.organisation, o.email, o.password_hash, o.mobile,
                o.status::text AS status, u.status::text AS user_status
         FROM organisers o
         LEFT JOIN users u ON u.id = o.user_id OR LOWER(u.email) = LOWER(o.email)
         WHERE LOWER(o.email) = LOWER($1) LIMIT 1",
    )
    .bind(req.email.trim())
    .fetch_optional(&state.db)
    .await?;

    let Some(row) = org_row else {
        // Check if this is a registered user with a pending/rejected organiser application
        // ONLY disclose status after verifying their password so account existence is never leaked.
        let pending_user = sqlx::query(
            r#"SELECT u.id, u.password_hash, u.status::text AS user_status,
                      (u.email_verified_at IS NOT NULL) AS email_verified,
                      (SELECT oa.status::text FROM organiser_applications oa
                       WHERE oa.user_id = u.id ORDER BY oa.created_at DESC LIMIT 1) AS app_status,
                      (SELECT oa.rejection_reason FROM organiser_applications oa
                       WHERE oa.user_id = u.id ORDER BY oa.created_at DESC LIMIT 1) AS app_reason
               FROM users u
               WHERE LOWER(u.email) = LOWER($1) LIMIT 1"#,
        )
        .bind(req.email.trim())
        .fetch_optional(&state.db)
        .await?;

        if let Some(u) = pending_user {
            let hash: String = u.get::<Option<String>, _>("password_hash").unwrap_or_default();
            if !hash.is_empty() {
                let pwd = req.password.clone();
                let valid =
                    tokio::task::spawn_blocking(move || bcrypt::verify(pwd, &hash).unwrap_or(false))
                        .await
                        .unwrap_or(false);
                if valid {
                    let u_status: String = u.get("user_status");
                    if u_status == "BLOCKED" || u_status == "SUSPENDED" {
                        return Err(AppError::Forbidden(
                            "Your account has been suspended or blocked.".into(),
                        ));
                    }
                    let email_verified: bool = u.get("email_verified");
                    if !email_verified {
                        return Err(AppError::Forbidden(
                            "Please verify your email with the 6-digit OTP before logging in."
                                .into(),
                        ));
                    }
                    let app_status: Option<String> = u.get("app_status");
                    match app_status.as_deref() {
                        Some("PENDING") => {
                            return Err(AppError::Forbidden(
                                "Your organiser application is pending Super Admin approval. You can log in once approved."
                                    .into(),
                            ));
                        }
                        Some("REJECTED") => {
                            let reason = u
                                .get::<Option<String>, _>("app_reason")
                                .filter(|s| !s.trim().is_empty())
                                .map(|r| format!(" Reason: {r}"))
                                .unwrap_or_default();
                            return Err(AppError::Forbidden(format!(
                                "Your organiser application was declined.{reason}"
                            )));
                        }
                        _ => {
                            return Err(AppError::Forbidden(
                                "This account does not have Organiser access yet. Please apply as an organiser."
                                    .into(),
                            ));
                        }
                    }
                }
            }
        }
        return Err(AppError::Unauthorized("Invalid email or password".into()));
    };

    let status: String = row.get("status");
    let user_status: Option<String> = row.get("user_status");
    if status == "SUSPENDED"
        || matches!(user_status.as_deref(), Some("BLOCKED") | Some("SUSPENDED"))
    {
        return Err(AppError::Forbidden("Organiser account is suspended or blocked".into()));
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
    let user_id: Option<String> = row.get("user_id");
    let email: String = row.get("email");
    let now = Utc::now();
    let claims = JwtClaims {
        sub: id.clone(),
        email: email.clone(),
        role: "organiser".to_string(),
        user_id,
        attendee_id: None,
        event_id: None,
        organiser_id: Some(id.clone()),
        is_super_admin: false,
        can_attend: true,
        can_organise: true,
        is_admin: false,
        exp: (now + Duration::hours(24)).timestamp() as usize,
        iat: now.timestamp() as usize,
    };
    let token = sign_claims(&state.config.jwt_secret, &claims)?;
    let org_name: String = row.get("name");
    let org_mobile: String = row.get("mobile");
    crate::unified_auth::record_login_activity(
        &state,
        claims.user_id.as_deref(),
        &org_name,
        &email,
        &org_mobile,
        "organiser",
        "LOGIN",
        None,
    )
    .await;

    Ok(Json(serde_json::json!({
        "accessToken": token,
        "role": "organiser",
        "user": {
            "id": id,
            "name": org_name,
            "organisation": row.get::<String, _>("organisation"),
            "email": email,
            "mobile": org_mobile,
            "status": status,
        }
    })))
}

async fn super_admin_login(
    State(state): State<AppState>,
    Json(req): Json<PasswordLoginReq>,
) -> AppResult<Json<serde_json::Value>> {
    let email_key = req.email.trim().to_lowercase();
    state
        .rate_limiter
        .check("login", &email_key, 10, std::time::Duration::from_secs(300))?;

    let row = sqlx::query(
        "SELECT sa.id, sa.user_id, sa.email, sa.password_hash, sa.name, u.status::text AS user_status
         FROM super_admins sa
         LEFT JOIN users u ON u.id = sa.user_id OR LOWER(u.email) = LOWER(sa.email)
         WHERE LOWER(sa.email) = LOWER($1) LIMIT 1",
    )
    .bind(req.email.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::Unauthorized("Invalid admin credentials".into()))?;

    let user_status: Option<String> = row.get("user_status");
    if matches!(user_status.as_deref(), Some("BLOCKED") | Some("SUSPENDED")) {
        return Err(AppError::Forbidden("Admin account is blocked or suspended".into()));
    }

    let hash: String = row.get("password_hash");
    let pwd = req.password.clone();
    let valid = tokio::task::spawn_blocking(move || bcrypt::verify(pwd, &hash).unwrap_or(false))
        .await
        .unwrap_or(false);

    if !valid {
        return Err(AppError::Unauthorized("Invalid admin credentials".into()));
    }

    let id: String = row.get("id");
    let user_id: Option<String> = row.get("user_id");
    let email: String = row.get("email");
    let _ = sqlx::query("UPDATE super_admins SET last_login_at = NOW() WHERE id = $1")
        .bind(&id)
        .execute(&state.db)
        .await;

    let now = Utc::now();
    let claims = JwtClaims {
        sub: id.clone(),
        email: email.clone(),
        role: "super-admin".to_string(),
        user_id,
        attendee_id: None,
        event_id: None,
        organiser_id: None,
        is_super_admin: true,
        can_attend: true,
        can_organise: true,
        is_admin: true,
        exp: (now + Duration::hours(24)).timestamp() as usize,
        iat: now.timestamp() as usize,
    };
    let token = sign_claims(&state.config.jwt_secret, &claims)?;
    let sa_name: String = row.get("name");
    crate::unified_auth::record_login_activity(
        &state,
        claims.user_id.as_deref(),
        &sa_name,
        &email,
        "",
        "super_admin",
        "LOGIN",
        None,
    )
    .await;

    Ok(Json(serde_json::json!({
        "accessToken": token,
        "role": "super-admin",
        "user": {
            "id": id,
            "email": email,
            "name": sa_name,
        }
    })))
}
