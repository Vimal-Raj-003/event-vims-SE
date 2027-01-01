use axum::{
    extract::State,
    http::HeaderMap,
    routing::{get, post},
    Json, Router,
};
use chrono::{Duration, Utc};
use rand::Rng;
use serde::Deserialize;
use sqlx::Row;

pub(crate) use crate::mail::dispatch_otp;
use crate::{
    auth::{sha256_hex, sign_claims, verify_jwt, AuthUser, JwtClaims},
    error::{AppError, AppResult},
    state::AppState,
};
use vims_shared::generate_id;

pub fn router() -> Router<AppState> {
    Router::new()
        // Unified Single Login, Mobile/Email OTP Login, Registration & Session
        .route("/login", post(unified_login))
        .route("/login-otp/request", post(request_login_otp))
        .route("/login-otp/verify", post(verify_login_otp))
        .route("/register", post(unified_register))
        .route("/verify-email", post(unified_verify_email))
        .route("/resend-otp", post(unified_resend_otp))
        .route("/forgot-password", post(forgot_password))
        .route("/reset-password", post(reset_password))
        .route("/refresh", post(refresh_token))
        .route("/logout", post(logout))
        .route("/me", get(unified_me))
        .route("/switch-portal", post(switch_portal))
        .route("/events/{event_id}/join", post(join_event_authenticated))
        .route(
            "/organiser-application",
            get(get_my_organiser_application).post(apply_organiser),
        )
        // Legacy Next.js Attendee & Organiser Auth endpoints
        .route("/attendee/check-registration", post(legacy_check_registration))
        .route("/attendee/request-otp", post(legacy_attendee_request_otp))
        .route("/attendee/quick-onboard", post(legacy_quick_onboard))
        .route("/organiser/forgot-password", post(forgot_password))
        .route("/organiser/reset-password", post(reset_password))
        .route("/organiser/resend-verification", post(unified_resend_otp))
}

pub fn normalize_mobile(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with('[') {
        return None;
    }
    let digits: String = trimmed.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() < 8 || digits.len() > 15 {
        return None;
    }
    if trimmed.starts_with('+') {
        return Some(format!("+{digits}"));
    }
    if digits.len() == 10 {
        return Some(format!("+91{digits}"));
    }
    if digits.len() == 11 && digits.starts_with('0') {
        return Some(format!("+91{}", &digits[1..]));
    }
    if digits.len() == 12 && digits.starts_with("91") {
        return Some(format!("+{digits}"));
    }
    Some(format!("+{digits}"))
}

fn looks_like_admin_id(raw: &str) -> bool {
    let u = raw.trim().to_uppercase();
    u.starts_with("VIMS-ADM-") && !u[9..].is_empty() && u[9..].chars().all(|c| c.is_ascii_digit())
}

fn random_6digit_otp() -> String {
    let code: u32 = rand::rng().random_range(100_000..=999_999);
    code.to_string()
}

pub(crate) fn mask_email_pub(email: &str) -> String {
    mask_email(email)
}

fn mask_email(email: &str) -> String {
    let parts: Vec<&str> = email.split('@').collect();
    if parts.len() != 2 {
        return email.to_string();
    }
    let local = parts[0];
    let domain = parts[1];
    let visible = local.chars().take(2).collect::<String>();
    format!("{visible}***@{domain}")
}

#[derive(Debug, Clone)]
pub struct UserRecord {
    pub id: String,
    pub full_name: String,
    pub email: String,
    pub mobile: Option<String>,
    pub admin_login_id: Option<String>,
    pub password_hash: Option<String>,
    pub status: String,
    pub blocked_reason: Option<String>,
    pub email_verified: bool,
    pub can_attend: bool,
    pub can_organise: bool,
    pub is_admin: bool,
    pub default_portal: String,
    pub organiser_id: Option<String>,
    pub super_admin_id: Option<String>,
}

fn row_to_user(r: sqlx::postgres::PgRow) -> UserRecord {
    UserRecord {
        id: r.get("id"),
        full_name: r.get("full_name"),
        email: r.get("email"),
        mobile: r.get("mobile"),
        admin_login_id: r.get("admin_login_id"),
        password_hash: r.get("password_hash"),
        status: r.get("status"),
        blocked_reason: r.get("blocked_reason"),
        email_verified: r.get("email_verified"),
        can_attend: r.get("can_attend"),
        can_organise: r.get("can_organise"),
        is_admin: r.get("is_admin"),
        default_portal: r.get("default_portal"),
        organiser_id: r.get("organiser_id"),
        super_admin_id: r.get("super_admin_id"),
    }
}

const USER_SELECT_COLS: &str = r#"
    id, full_name, email, mobile, admin_login_id, password_hash,
    status::text AS status, blocked_reason, (email_verified_at IS NOT NULL) AS email_verified,
    can_attend, can_organise, is_admin, default_portal::text AS default_portal,
    organiser_id, super_admin_id
"#;

pub async fn fetch_user_by_id(state: &AppState, user_id: &str) -> AppResult<Option<UserRecord>> {
    let sql = format!("SELECT {USER_SELECT_COLS} FROM users WHERE id = $1 LIMIT 1");
    let row = sqlx::query(&sql)
        .bind(user_id)
        .fetch_optional(&state.db)
        .await?;
    Ok(row.map(row_to_user))
}

pub async fn fetch_user_by_identifier(
    state: &AppState,
    identifier: &str,
) -> AppResult<Option<UserRecord>> {
    let raw = identifier.trim();
    if raw.is_empty() {
        return Ok(None);
    }

    let row = if looks_like_admin_id(raw) {
        let sql = format!(
            "SELECT {USER_SELECT_COLS} FROM users WHERE UPPER(admin_login_id) = UPPER($1) LIMIT 1"
        );
        sqlx::query(&sql).bind(raw).fetch_optional(&state.db).await?
    } else if raw.contains('@') {
        let sql = format!(
            "SELECT {USER_SELECT_COLS} FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1"
        );
        sqlx::query(&sql).bind(raw).fetch_optional(&state.db).await?
    } else if let Some(norm) = normalize_mobile(raw) {
        let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
        let tail10 = if digits.len() >= 10 {
            digits[digits.len() - 10..].to_string()
        } else {
            digits
        };
        let sql = format!(
            "SELECT {USER_SELECT_COLS} FROM users
             WHERE mobile_normalized = $1
                OR ($2 <> '' AND RIGHT(REGEXP_REPLACE(COALESCE(mobile,''), '[^0-9]', '', 'g'), 10) = $2)
             LIMIT 1"
        );
        sqlx::query(&sql)
            .bind(norm)
            .bind(tail10)
            .fetch_optional(&state.db)
            .await?
    } else {
        None
    };

    Ok(row.map(row_to_user))
}

fn portal_for_user(u: &UserRecord) -> (&'static str, &'static str) {
    if u.is_admin {
        ("super-admin", "/admin/overview")
    } else if u.can_organise {
        ("organiser", "/dashboard")
    } else {
        ("attendee", "/home")
    }
}

async fn latest_attendee_for_user(
    state: &AppState,
    user: &UserRecord,
) -> Option<(String, String)> {
    let row = sqlx::query(
        r#"SELECT id, event_id FROM attendees
           WHERE user_id = $1 OR LOWER(email) = LOWER($2)
           ORDER BY last_active_at DESC
           LIMIT 1"#,
    )
    .bind(&user.id)
    .bind(&user.email)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()?;
    Some((row.get("id"), row.get("event_id")))
}

async fn latest_org_app(state: &AppState, user_id: &str) -> Option<serde_json::Value> {
    let row = sqlx::query(
        r#"SELECT id, organisation, contact_email, contact_mobile, website_url, description,
                  status::text AS status, rejection_reason, created_at, reviewed_at
           FROM organiser_applications
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT 1"#,
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()?;

    Some(serde_json::json!({
        "id": row.get::<String, _>("id"),
        "organisation": row.get::<String, _>("organisation"),
        "organisationName": row.get::<String, _>("organisation"),
        "contactEmail": row.get::<String, _>("contact_email"),
        "contactMobile": row.get::<String, _>("contact_mobile"),
        "websiteUrl": row.get::<Option<String>, _>("website_url"),
        "description": row.get::<Option<String>, _>("description"),
        "status": row.get::<String, _>("status"),
        "rejectionReason": row.get::<Option<String>, _>("rejection_reason"),
    }))
}

async fn build_session_response(
    state: &AppState,
    user: &UserRecord,
    override_event_id: Option<String>,
) -> AppResult<serde_json::Value> {
    let (legacy_role, redirect_to) = portal_for_user(user);
    let latest_att = latest_attendee_for_user(state, user).await;
    let attendee_id = latest_att.as_ref().map(|(aid, _)| aid.clone());
    let event_id = override_event_id.or_else(|| latest_att.as_ref().map(|(_, eid)| eid.clone()));

    let sub = if user.is_admin {
        user.super_admin_id.clone().unwrap_or_else(|| user.id.clone())
    } else if user.can_organise {
        user.organiser_id.clone().unwrap_or_else(|| user.id.clone())
    } else {
        attendee_id.clone().unwrap_or_else(|| user.id.clone())
    };

    let now = Utc::now();
    let access_claims = JwtClaims {
        sub: sub.clone(),
        email: user.email.clone(),
        role: legacy_role.to_string(),
        user_id: Some(user.id.clone()),
        attendee_id: attendee_id.clone(),
        event_id: event_id.clone(),
        organiser_id: user.organiser_id.clone(),
        is_super_admin: user.is_admin,
        can_attend: user.can_attend,
        can_organise: user.can_organise,
        is_admin: user.is_admin,
        exp: (now + Duration::hours(24)).timestamp() as usize,
        iat: now.timestamp() as usize,
    };
    let access_token = sign_claims(&state.config.jwt_secret, &access_claims)?;

    let refresh_raw = format!("{}.{}", generate_id("rt_"), generate_id("sec_"));
    let refresh_hash = sha256_hex(&refresh_raw);
    let refresh_exp = (now + Duration::days(30)).naive_utc();
    let _ = sqlx::query(
        r#"INSERT INTO refresh_tokens (id, user_id, user_role, token_hash, expires_at, created_at)
           VALUES ($1, $2, $3, $4, $5, NOW())"#,
    )
    .bind(generate_id("rtk_"))
    .bind(&user.id)
    .bind(legacy_role)
    .bind(&refresh_hash)
    .bind(refresh_exp)
    .execute(&state.db)
    .await;

    let _ = sqlx::query("UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1")
        .bind(&user.id)
        .execute(&state.db)
        .await;

    let org_app = latest_org_app(state, &user.id).await;

    Ok(serde_json::json!({
        "accessToken": access_token,
        "refreshToken": refresh_raw,
        "redirectTo": redirect_to,
        "destination": redirect_to,
        "user": {
            "id": sub,
            "userId": user.id,
            "name": user.full_name,
            "fullName": user.full_name,
            "email": user.email,
            "mobile": user.mobile,
            "adminLoginId": user.admin_login_id,
            "role": legacy_role,
            "status": user.status,
            "emailVerified": user.email_verified,
            "defaultPortal": user.default_portal,
            "organiserId": user.organiser_id,
            "superAdminId": user.super_admin_id,
            "attendeeId": attendee_id,
            "eventId": event_id,
            "activeEventId": event_id,
            "capabilities": {
                "attendee": user.can_attend,
                "organiser": user.can_organise,
                "admin": user.is_admin,
            },
            "organiserApplication": org_app,
        }
    }))
}

pub(crate) async fn store_otp_hashed(
    state: &AppState,
    email_key: &str,
    purpose: &str,
    otp: &str,
) -> AppResult<()> {
    store_otp(state, email_key, purpose, otp).await
}

async fn store_otp(state: &AppState, email_key: &str, purpose: &str, otp: &str) -> AppResult<()> {
    let norm_email = email_key.trim().to_lowercase();
    // Invalidate any prior unused OTPs for the same (email, purpose)
    let _ = sqlx::query(
        "UPDATE otp_verifications SET used_at = NOW()
         WHERE LOWER(email) = LOWER($1) AND purpose = $2 AND used_at IS NULL",
    )
    .bind(&norm_email)
    .bind(purpose)
    .execute(&state.db)
    .await;

    let hash = sha256_hex(otp);
    let expires = (Utc::now() + Duration::minutes(10)).naive_utc();
    sqlx::query(
        r#"INSERT INTO otp_verifications (id, email, otp_hash, purpose, attempts, expires_at, created_at)
           VALUES ($1, $2, $3, $4, 0, $5, NOW())"#,
    )
    .bind(generate_id("otp_"))
    .bind(&norm_email)
    .bind(hash)
    .bind(purpose)
    .bind(expires)
    .execute(&state.db)
    .await?;
    Ok(())
}

const MAX_OTP_ATTEMPTS: i32 = 5;

pub(crate) async fn verify_stored_otp(
    state: &AppState,
    email_key: &str,
    purpose: &str,
    otp: &str,
) -> AppResult<bool> {
    let latest = sqlx::query(
        r#"SELECT id, otp_hash, attempts FROM otp_verifications
           WHERE LOWER(email) = LOWER($1)
             AND purpose = $2
             AND used_at IS NULL
             AND expires_at > NOW()
           ORDER BY created_at DESC
           LIMIT 1"#,
    )
    .bind(email_key.trim())
    .bind(purpose)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = latest else {
        return Ok(false);
    };

    let id: String = r.get("id");
    let stored_hash: String = r.get("otp_hash");
    let attempts: i32 = r.get("attempts");

    if attempts >= MAX_OTP_ATTEMPTS {
        let _ = sqlx::query("UPDATE otp_verifications SET used_at = NOW() WHERE id = $1")
            .bind(&id)
            .execute(&state.db)
            .await;
        return Err(AppError::TooManyRequests(
            "Maximum OTP verification attempts reached. Please request a new code.".into(),
        ));
    }

    let provided_hash = sha256_hex(otp.trim());
    if provided_hash == stored_hash {
        let _ = sqlx::query("UPDATE otp_verifications SET used_at = NOW() WHERE id = $1")
            .bind(&id)
            .execute(&state.db)
            .await;
        return Ok(true);
    }

    let next_attempts = attempts + 1;
    if next_attempts >= MAX_OTP_ATTEMPTS {
        let _ = sqlx::query(
            "UPDATE otp_verifications SET attempts = $1, used_at = NOW() WHERE id = $2",
        )
        .bind(next_attempts)
        .bind(&id)
        .execute(&state.db)
        .await;
        return Err(AppError::TooManyRequests(
            "Maximum OTP verification attempts reached. Please request a new code.".into(),
        ));
    } else {
        let _ = sqlx::query("UPDATE otp_verifications SET attempts = $1 WHERE id = $2")
            .bind(next_attempts)
            .bind(&id)
            .execute(&state.db)
            .await;
    }
    Ok(false)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UnifiedLoginReq {
    identifier: Option<String>,
    email: Option<String>,
    password: String,
    event_id: Option<String>,
}

async fn unified_login(
    State(state): State<AppState>,
    Json(req): Json<UnifiedLoginReq>,
) -> AppResult<Json<serde_json::Value>> {
    let ident = req
        .identifier
        .or(req.email)
        .unwrap_or_default()
        .trim()
        .to_string();
    if ident.is_empty() || req.password.is_empty() {
        return Err(AppError::BadRequest(
            "Email, mobile number, or Admin ID and password are required.".into(),
        ));
    }
    state
        .rate_limiter
        .check("login", &ident, 10, std::time::Duration::from_secs(300))?;

    let user = fetch_user_by_identifier(&state, &ident)
        .await?
        .ok_or_else(|| AppError::Unauthorized("Invalid credentials.".into()))?;

    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        let reason = user
            .blocked_reason
            .clone()
            .unwrap_or_else(|| "Please contact VIMS Admin support.".to_string());
        return Err(AppError::Forbidden(format!(
            "Account is {}. {}",
            user.status.to_lowercase(),
            reason
        )));
    }

    let stored_hash = user.password_hash.as_deref().ok_or_else(|| {
        AppError::Unauthorized(
            "This account uses OTP login. Switch to 'Login with OTP' or reset your password.".into(),
        )
    })?.to_string();

    let pwd = req.password.clone();
    let valid = tokio::task::spawn_blocking(move || bcrypt::verify(&pwd, &stored_hash).unwrap_or(false))
        .await
        .unwrap_or(false);
    if !valid {
        return Err(AppError::Unauthorized("Invalid credentials.".into()));
    }

    if !user.email_verified && !user.is_admin {
        let otp = random_6digit_otp();
        store_otp(&state, &user.email, "VERIFY_EMAIL", &otp).await?;
        let delivery = dispatch_otp(
            &state,
            Some(&user.email),
            user.mobile.as_deref(),
            &otp,
            "Please verify your email address to activate your VConnect account.",
        )
        .await;
        return Ok(Json(serde_json::json!({
            "requiresEmailVerification": true,
            "maskedEmail": mask_email(&user.email),
            "emailDelivered": delivery.email_delivered,
            "smsDelivered": delivery.sms_delivered,
            "message": "Please verify your email with the 6-digit OTP we just sent.",
        })));
    }

    let payload = build_session_response(&state, &user, req.event_id).await?;
    let (portal_name, _) = portal_for_user(&user);
    record_login_activity(
        &state,
        Some(&user.id),
        &user.full_name,
        &user.email,
        user.mobile.as_deref().unwrap_or(""),
        portal_name,
        "LOGIN",
        None,
    )
    .await;
    Ok(Json(payload))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RequestLoginOtpReq {
    identifier: String,
}

async fn request_login_otp(
    State(state): State<AppState>,
    Json(req): Json<RequestLoginOtpReq>,
) -> AppResult<Json<serde_json::Value>> {
    let ident = req.identifier.trim();
    if ident.is_empty() {
        return Err(AppError::BadRequest(
            "Please enter your registered email or mobile number.".into(),
        ));
    }
    state
        .rate_limiter
        .check("otp_send", ident, 5, std::time::Duration::from_secs(300))?;
    state.rate_limiter.check_cooldown(
        "otp_send_cd",
        ident,
        std::time::Duration::from_secs(60),
    )?;

    let user = fetch_user_by_identifier(&state, ident)
        .await?
        .ok_or_else(|| {
            AppError::NotFound("No VIMS account found for that email or mobile number.".into())
        })?;

    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        return Err(AppError::Forbidden(format!(
            "Account is {}. Please contact support.",
            user.status.to_lowercase()
        )));
    }

    let otp = random_6digit_otp();
    store_otp(&state, &user.email, "LOGIN_OTP", &otp).await?;

    let delivery = dispatch_otp(
        &state,
        Some(&user.email),
        user.mobile.as_deref(),
        &otp,
        "Use this 6-digit one-time code to sign in to VConnect.",
    )
    .await;

    let mut channels = Vec::new();
    if delivery.sms_delivered {
        channels.push("SMS");
    }
    if delivery.email_delivered {
        channels.push("Email");
    }

    let msg = if delivery.sms_delivered && delivery.email_delivered {
        format!(
            "6-digit OTP sent to your mobile via SMS and email ({}).",
            mask_email(&user.email)
        )
    } else if delivery.sms_delivered {
        "6-digit OTP sent to your mobile number via SMS.".to_string()
    } else if delivery.email_delivered {
        format!(
            "6-digit OTP sent to your registered email ({}).",
            mask_email(&user.email)
        )
    } else {
        "6-digit OTP generated (SMS/Email gateway not configured on this server).".to_string()
    };

    Ok(Json(serde_json::json!({
        "sent": true,
        "message": msg,
        "maskedEmail": mask_email(&user.email),
        "smsDelivered": delivery.sms_delivered,
        "emailDelivered": delivery.email_delivered,
        "smsConfigured": state.config.is_sms_configured(),
        "channels": channels,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VerifyLoginOtpReq {
    identifier: String,
    otp: String,
    event_id: Option<String>,
}

async fn verify_login_otp(
    State(state): State<AppState>,
    Json(req): Json<VerifyLoginOtpReq>,
) -> AppResult<Json<serde_json::Value>> {
    state.rate_limiter.check(
        "otp_verify",
        req.identifier.trim(),
        10,
        std::time::Duration::from_secs(300),
    )?;
    let user = fetch_user_by_identifier(&state, &req.identifier)
        .await?
        .ok_or_else(|| AppError::Unauthorized("Invalid login identifier.".into()))?;

    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        return Err(AppError::Forbidden(format!(
            "Account is {}. Please contact support.",
            user.status.to_lowercase()
        )));
    }

    let ok = verify_stored_otp(&state, &user.email, "LOGIN_OTP", &req.otp).await?;
    if !ok {
        return Err(AppError::Unauthorized("Invalid or expired 6-digit OTP.".into()));
    }

    if !user.email_verified {
        let _ = sqlx::query(
            "UPDATE users SET email_verified_at = NOW(), updated_at = NOW() WHERE id = $1",
        )
        .bind(&user.id)
        .execute(&state.db)
        .await;
    }

    let refreshed = fetch_user_by_id(&state, &user.id).await?.unwrap_or(user);
    let payload = build_session_response(&state, &refreshed, req.event_id).await?;
    let (portal_name, _) = portal_for_user(&refreshed);
    record_login_activity(
        &state,
        Some(&refreshed.id),
        &refreshed.full_name,
        &refreshed.email,
        refreshed.mobile.as_deref().unwrap_or(""),
        portal_name,
        "OTP_LOGIN",
        None,
    )
    .await;
    Ok(Json(payload))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UnifiedRegisterReq {
    full_name: String,
    email: String,
    mobile: String,
    password: String,
    confirm_password: Option<String>,
}

async fn unified_register(
    State(state): State<AppState>,
    Json(req): Json<UnifiedRegisterReq>,
) -> AppResult<Json<serde_json::Value>> {
    let full_name = req.full_name.trim();
    let email = req.email.trim().to_lowercase();
    let mobile = req.mobile.trim();
    if full_name.len() < 2 {
        return Err(AppError::BadRequest("Please enter your full name.".into()));
    }
    if !email.contains('@') {
        return Err(AppError::BadRequest("Please enter a valid email address.".into()));
    }
    if req.password.len() < 8 {
        return Err(AppError::BadRequest(
            "Password must be at least 8 characters.".into(),
        ));
    }
    if let Some(ref cp) = req.confirm_password {
        if cp != &req.password {
            return Err(AppError::BadRequest("Passwords do not match.".into()));
        }
    }

    let mobile_norm = normalize_mobile(mobile)
        .ok_or_else(|| AppError::BadRequest("Please enter a valid mobile number.".into()))?;

    state
        .rate_limiter
        .check("register", &email, 5, std::time::Duration::from_secs(300))?;

    let existing_email: Option<String> =
        sqlx::query_scalar("SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1")
            .bind(&email)
            .fetch_optional(&state.db)
            .await?;
    if existing_email.is_some() {
        return Err(AppError::Conflict(
            "An account with this email already exists. Please log in instead.".into(),
        ));
    }

    let existing_org_email: Option<String> =
        sqlx::query_scalar("SELECT id FROM organisers WHERE LOWER(email) = LOWER($1) LIMIT 1")
            .bind(&email)
            .fetch_optional(&state.db)
            .await?;
    if existing_org_email.is_some() {
        return Err(AppError::Conflict(
            "An organiser account with this email already exists. Please log in instead.".into(),
        ));
    }

    let existing_mobile: Option<String> =
        sqlx::query_scalar("SELECT id FROM users WHERE mobile_normalized = $1 LIMIT 1")
            .bind(&mobile_norm)
            .fetch_optional(&state.db)
            .await?;
    if existing_mobile.is_some() {
        return Err(AppError::Conflict(
            "An account with this mobile number already exists. Please log in instead.".into(),
        ));
    }

    let pwd = req.password.clone();
    let pw_hash = tokio::task::spawn_blocking(move || bcrypt::hash(&pwd, 12))
        .await
        .map_err(|e| AppError::Internal(format!("Hash join failed: {e}")))?
        .map_err(|e| AppError::Internal(format!("Password hash failed: {e}")))?;

    let user_id = generate_id("usr_");
    sqlx::query(
        r#"INSERT INTO users
            (id, full_name, email, mobile, mobile_normalized, password_hash,
             status, can_attend, can_organise, is_admin, default_portal, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE'::"AccountStatus", true, false, false, 'ATTENDEE'::"DefaultPortal", NOW(), NOW())"#,
    )
    .bind(&user_id)
    .bind(full_name)
    .bind(&email)
    .bind(mobile)
    .bind(&mobile_norm)
    .bind(&pw_hash)
    .execute(&state.db)
    .await?;

    let otp = random_6digit_otp();
    store_otp(&state, &email, "VERIFY_EMAIL", &otp).await?;

    let delivery = dispatch_otp(
        &state,
        Some(&email),
        Some(mobile),
        &otp,
        "Welcome to VConnect! Enter this 6-digit code to verify your email and activate your account.",
    )
    .await;

    Ok(Json(serde_json::json!({
        "userId": user_id,
        "maskedEmail": mask_email(&email),
        "requiresEmailVerification": true,
        "emailDelivered": delivery.email_delivered,
        "smsDelivered": delivery.sms_delivered,
        "message": if delivery.email_delivered {
            format!("Verification OTP sent to {}. Check your inbox!", mask_email(&email))
        } else {
            "Account created. Enter the 6-digit verification code.".to_string()
        },
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VerifyEmailReq {
    email: String,
    otp: String,
    event_id: Option<String>,
}

async fn unified_verify_email(
    State(state): State<AppState>,
    Json(req): Json<VerifyEmailReq>,
) -> AppResult<Json<serde_json::Value>> {
    let email = req.email.trim().to_lowercase();
    state
        .rate_limiter
        .check("otp_verify", &email, 10, std::time::Duration::from_secs(300))?;
    let ok = verify_stored_otp(&state, &email, "VERIFY_EMAIL", &req.otp).await?;
    if !ok {
        return Err(AppError::Unauthorized("Invalid or expired verification code.".into()));
    }

    sqlx::query("UPDATE users SET email_verified_at = NOW(), updated_at = NOW() WHERE LOWER(email) = LOWER($1)")
        .bind(&email)
        .execute(&state.db)
        .await?;

    let user = fetch_user_by_identifier(&state, &email)
        .await?
        .ok_or_else(|| AppError::NotFound("Account not found.".into()))?;

    let payload = build_session_response(&state, &user, req.event_id).await?;
    let (portal_name, _) = portal_for_user(&user);
    record_login_activity(
        &state,
        Some(&user.id),
        &user.full_name,
        &user.email,
        user.mobile.as_deref().unwrap_or(""),
        portal_name,
        "SIGNUP",
        None,
    )
    .await;
    Ok(Json(payload))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResendOtpReq {
    email: String,
    purpose: Option<String>,
}

async fn unified_resend_otp(
    State(state): State<AppState>,
    Json(req): Json<ResendOtpReq>,
) -> AppResult<Json<serde_json::Value>> {
    let email = req.email.trim().to_lowercase();
    if email.is_empty() || !email.contains('@') {
        return Err(AppError::BadRequest("Valid email address is required.".into()));
    }
    state
        .rate_limiter
        .check("otp_send", &email, 5, std::time::Duration::from_secs(300))?;
    state.rate_limiter.check_cooldown(
        "otp_send_cd",
        &email,
        std::time::Duration::from_secs(60),
    )?;

    let raw_purpose = req.purpose.unwrap_or_else(|| "VERIFY_EMAIL".to_string());
    let purpose = match raw_purpose.trim().to_uppercase().as_str() {
        "VERIFY_EMAIL" | "LOGIN_OTP" | "PASSWORD_RESET" | "ATTENDEE_OTP" | "ATTENDEE_LOGIN" => {
            raw_purpose.trim().to_uppercase()
        }
        _ => "VERIFY_EMAIL".to_string(),
    };
    let user = fetch_user_by_identifier(&state, &email).await?;
    if let Some(ref u) = user {
        if u.status == "BLOCKED" || u.status == "SUSPENDED" {
            return Err(AppError::Forbidden("Account is suspended or blocked.".into()));
        }
    }
    let otp = random_6digit_otp();
    store_otp(&state, &email, &purpose, &otp).await?;
    let delivery = dispatch_otp(
        &state,
        Some(&email),
        user.as_ref().and_then(|u| u.mobile.as_deref()),
        &otp,
        "Here is your fresh 6-digit VConnect verification code.",
    )
    .await;

    Ok(Json(serde_json::json!({
        "sent": true,
        "emailDelivered": delivery.email_delivered,
        "smsDelivered": delivery.sms_delivered,
        "message": "A new 6-digit verification code has been sent.",
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ForgotPasswordReq {
    identifier: Option<String>,
    email: Option<String>,
}

async fn forgot_password(
    State(state): State<AppState>,
    Json(req): Json<ForgotPasswordReq>,
) -> AppResult<Json<serde_json::Value>> {
    let ident = req.identifier.or(req.email).unwrap_or_default();
    let ident_trim = ident.trim();
    if !ident_trim.is_empty() {
        state.rate_limiter.check(
            "otp_send",
            ident_trim,
            5,
            std::time::Duration::from_secs(300),
        )?;
        state.rate_limiter.check_cooldown(
            "otp_send_cd",
            ident_trim,
            std::time::Duration::from_secs(60),
        )?;
    }
    let Some(user) = fetch_user_by_identifier(&state, ident_trim).await? else {
        return Ok(Json(serde_json::json!({
            "sent": true,
            "message": "If an account exists, a password reset OTP has been sent."
        })));
    };
    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        return Ok(Json(serde_json::json!({
            "sent": true,
            "message": "If an account exists, a password reset OTP has been sent."
        })));
    }

    let otp = random_6digit_otp();
    store_otp(&state, &user.email, "PASSWORD_RESET", &otp).await?;
    let delivery = dispatch_otp(
        &state,
        Some(&user.email),
        user.mobile.as_deref(),
        &otp,
        "Use this 6-digit code to reset your VConnect password.",
    )
    .await;

    Ok(Json(serde_json::json!({
        "sent": true,
        "maskedEmail": mask_email(&user.email),
        "emailDelivered": delivery.email_delivered,
        "smsDelivered": delivery.sms_delivered,
        "message": format!("Password reset OTP sent to {}.", mask_email(&user.email)),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResetPasswordReq {
    identifier: Option<String>,
    email: Option<String>,
    otp: String,
    new_password: Option<String>,
    password: Option<String>,
}

async fn reset_password(
    State(state): State<AppState>,
    Json(req): Json<ResetPasswordReq>,
) -> AppResult<Json<serde_json::Value>> {
    let ident = req.identifier.or(req.email).unwrap_or_default();
    let new_pw = req.new_password.or(req.password).unwrap_or_default();
    if new_pw.len() < 8 {
        return Err(AppError::BadRequest(
            "New password must be at least 8 characters.".into(),
        ));
    }
    state
        .rate_limiter
        .check("otp_verify", ident.trim(), 10, std::time::Duration::from_secs(300))?;

    let user = fetch_user_by_identifier(&state, &ident)
        .await?
        .ok_or_else(|| AppError::NotFound("Account not found.".into()))?;

    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        return Err(AppError::Forbidden(
            "This account has been suspended or blocked.".into(),
        ));
    }

    let ok = verify_stored_otp(&state, &user.email, "PASSWORD_RESET", &req.otp).await?;
    if !ok {
        return Err(AppError::Unauthorized("Invalid or expired reset code.".into()));
    }

    let pw_clone = new_pw.clone();
    let pw_hash = tokio::task::spawn_blocking(move || bcrypt::hash(&pw_clone, 12))
        .await
        .map_err(|e| AppError::Internal(format!("Hash join failed: {e}")))?
        .map_err(|e| AppError::Internal(format!("Hash failed: {e}")))?;

    sqlx::query("UPDATE users SET password_hash = $1, email_verified_at = COALESCE(email_verified_at, NOW()), updated_at = NOW() WHERE id = $2")
        .bind(&pw_hash)
        .bind(&user.id)
        .execute(&state.db)
        .await?;

    if let Some(ref org_id) = user.organiser_id {
        let _ = sqlx::query("UPDATE organisers SET password_hash = $1, updated_at = NOW() WHERE id = $2")
            .bind(&pw_hash)
            .bind(org_id)
            .execute(&state.db)
            .await;
    }
    if let Some(ref sa_id) = user.super_admin_id {
        let _ = sqlx::query("UPDATE super_admins SET password_hash = $1, updated_at = NOW() WHERE id = $2")
            .bind(&pw_hash)
            .bind(sa_id)
            .execute(&state.db)
            .await;
    }
    // Revoke all existing refresh tokens after password reset
    let _ = sqlx::query(
        "UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(&user.id)
    .execute(&state.db)
    .await;

    Ok(Json(serde_json::json!({
        "reset": true,
        "message": "Password updated successfully. You can now log in."
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RefreshReq {
    refresh_token: String,
}

async fn refresh_token(
    State(state): State<AppState>,
    Json(req): Json<RefreshReq>,
) -> AppResult<Json<serde_json::Value>> {
    let hash = sha256_hex(req.refresh_token.trim());
    let row = sqlx::query(
        r#"SELECT id, user_id FROM refresh_tokens
           WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()
           LIMIT 1"#,
    )
    .bind(&hash)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::Unauthorized("Session expired. Please log in again.".into()))?;

    let token_id: String = row.get("id");
    let user_id: String = row.get("user_id");
    let _ = sqlx::query("UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1")
        .bind(token_id)
        .execute(&state.db)
        .await;

    let user = fetch_user_by_id(&state, &user_id)
        .await?
        .ok_or_else(|| AppError::Unauthorized("Account not found.".into()))?;

    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        return Err(AppError::Forbidden("Account is blocked or suspended.".into()));
    }

    let payload = build_session_response(&state, &user, None).await?;
    Ok(Json(payload))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct LogoutReq {
    refresh_token: Option<String>,
}

async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Option<Json<LogoutReq>>,
) -> AppResult<Json<serde_json::Value>> {
    if let Some(Json(req)) = body {
        if let Some(rt) = req.refresh_token {
            let hash = sha256_hex(rt.trim());
            let _ = sqlx::query("UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1")
                .bind(hash)
                .execute(&state.db)
                .await;
        }
    }
    if let Some(auth_hdr) = headers.get("authorization").and_then(|v| v.to_str().ok()) {
        let token = auth_hdr
            .strip_prefix("Bearer ")
            .or_else(|| auth_hdr.strip_prefix("bearer "))
            .unwrap_or("");
        if let Ok(claims) = verify_jwt(token, &state.config.jwt_secret) {
            let uid = claims.user_id.as_deref().unwrap_or(&claims.sub);
            let _ = sqlx::query("UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL")
                .bind(uid)
                .execute(&state.db)
                .await;
        }
    }
    Ok(Json(serde_json::json!({ "loggedOut": true })))
}

async fn unified_me(
    State(state): State<AppState>,
    auth: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let user = match fetch_user_by_id(&state, auth.effective_user_id()).await? {
        Some(u) => u,
        None => fetch_user_by_identifier(&state, &auth.email)
            .await?
            .ok_or_else(|| AppError::Unauthorized("User account not found.".into()))?,
    };

    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        return Err(AppError::Forbidden(format!(
            "Account is {}. Please contact VIMS Admin.",
            user.status.to_lowercase()
        )));
    }

    let (legacy_role, redirect_to) = portal_for_user(&user);
    let latest_att = latest_attendee_for_user(&state, &user).await;
    let org_app = latest_org_app(&state, &user.id).await;

    let active_event_id = auth
        .event_id
        .or_else(|| latest_att.as_ref().map(|(_, e)| e.clone()));
    let att_id = latest_att.as_ref().map(|(a, _)| a.clone());
    let user_obj = serde_json::json!({
        "id": auth.sub,
        "userId": user.id,
        "name": user.full_name,
        "fullName": user.full_name,
        "email": user.email,
        "mobile": user.mobile,
        "adminLoginId": user.admin_login_id,
        "role": legacy_role,
        "status": user.status,
        "emailVerified": user.email_verified,
        "defaultPortal": user.default_portal,
        "organiserId": user.organiser_id,
        "superAdminId": user.super_admin_id,
        "attendeeId": att_id,
        "eventId": active_event_id,
        "activeEventId": active_event_id,
        "capabilities": {
            "attendee": user.can_attend,
            "organiser": user.can_organise,
            "admin": user.is_admin,
        },
        "organiserApplication": org_app,
    });

    Ok(Json(serde_json::json!({
        "id": auth.sub,
        "userId": user.id,
        "name": user.full_name,
        "fullName": user.full_name,
        "email": user.email,
        "mobile": user.mobile,
        "adminLoginId": user.admin_login_id,
        "role": legacy_role,
        "status": user.status,
        "emailVerified": user.email_verified,
        "defaultPortal": user.default_portal,
        "redirectTo": redirect_to,
        "organiserId": user.organiser_id,
        "superAdminId": user.super_admin_id,
        "attendeeId": att_id,
        "activeEventId": active_event_id,
        "capabilities": {
            "attendee": user.can_attend,
            "organiser": user.can_organise,
            "admin": user.is_admin,
        },
        "organiserApplication": org_app,
        "user": user_obj,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacyCheckRegReq {
    event_id: String,
    identifier: String,
}

async fn legacy_check_registration(
    State(state): State<AppState>,
    Json(req): Json<LegacyCheckRegReq>,
) -> AppResult<Json<serde_json::Value>> {
    let ident = req.identifier.trim().to_lowercase();
    if ident.is_empty() {
        return Err(AppError::BadRequest("Email or mobile is required.".into()));
    }
    state
        .rate_limiter
        .check("attendee_check", &ident, 20, std::time::Duration::from_secs(300))?;

    let ev = sqlx::query(
        "SELECT id, name FROM events WHERE (id = $1 OR slug = $1) AND status = 'PUBLISHED' LIMIT 1",
    )
    .bind(req.event_id.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Published event not found.".into()))?;
    let ev_id: String = ev.get("id");
    let ev_name: String = ev.get("name");

    let digits: String = ident.chars().filter(|c| c.is_ascii_digit()).collect();
    let tail10 = if digits.len() >= 10 {
        digits[digits.len() - 10..].to_string()
    } else {
        digits
    };

    let existing = sqlx::query(
        "SELECT profile_completed FROM attendees
         WHERE event_id = $1
           AND (LOWER(email) = $2 OR ($3 <> '' AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $3))
         LIMIT 1",
    )
    .bind(&ev_id)
    .bind(&ident)
    .bind(&tail10)
    .fetch_optional(&state.db)
    .await?;

    if let Some(r) = existing {
        return Ok(Json(serde_json::json!({
            "registered": true,
            "event": { "id": ev_id, "name": ev_name },
            "attendee": {
                "email": if ident.contains('@') { ident } else { String::new() },
                "profileCompleted": r.get::<bool, _>("profile_completed"),
            }
        })));
    }

    Ok(Json(serde_json::json!({
        "registered": false,
        "event": { "id": ev_id, "name": ev_name },
    })))
}

async fn join_event_authenticated(
    State(state): State<AppState>,
    auth: AuthUser,
    axum::extract::Path(event_id_or_slug): axum::extract::Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let user = ensure_unified_user_for_auth(&state, &auth).await?;
    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        return Err(AppError::Forbidden("Account is suspended or blocked.".into()));
    }

    let ev = sqlx::query(
        r#"SELECT id, name, slug, expected_count,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = events.id) AS att_count
           FROM events
           WHERE (id = $1 OR slug = $1) AND status = 'PUBLISHED'
           LIMIT 1"#,
    )
    .bind(event_id_or_slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Published event not found.".into()))?;

    let ev_id: String = ev.get("id");
    let ev_name: String = ev.get("name");
    let ev_slug: String = ev.get("slug");

    let existing = sqlx::query(
        "SELECT id, profile_completed FROM attendees
         WHERE event_id = $1 AND (user_id = $2 OR LOWER(email) = LOWER($3))
         LIMIT 1",
    )
    .bind(&ev_id)
    .bind(&user.id)
    .bind(&user.email)
    .fetch_optional(&state.db)
    .await?;

    let (att_id, profile_completed) = if let Some(row) = existing {
        let aid: String = row.get("id");
        let _ = sqlx::query("UPDATE attendees SET user_id = COALESCE(user_id, $1), last_active_at = NOW() WHERE id = $2")
            .bind(&user.id)
            .bind(&aid)
            .execute(&state.db)
            .await;
        (aid, row.get::<bool, _>("profile_completed"))
    } else {
        let att_count: i64 = ev.get("att_count");
        let cap: Option<i32> = ev.get("expected_count");
        if let Some(c) = cap.filter(|&n| n > 0) {
            if att_count >= c as i64 {
                return Err(AppError::Conflict("This event has reached its maximum capacity.".into()));
            }
        }
        let mut parts = user.full_name.trim().splitn(2, ' ');
        let first = parts.next().unwrap_or("Attendee").to_string();
        let last = parts.next().unwrap_or("").to_string();
        let aid = generate_id("att_");
        sqlx::query(
            r#"INSERT INTO attendees
                (id, event_id, user_id, first_name, last_name, email, phone, designation, company,
                 business_type, industry, city, role, registered_at, last_active_at,
                 is_paused, consent_given, consented_at, profile_completed, profile_completed_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, 'Attendee', 'Independent',
                       'B2B', 'General', '', 'ATTENDEE', NOW(), NOW(),
                       false, true, NOW(), true, NOW())"#,
        )
        .bind(&aid)
        .bind(&ev_id)
        .bind(&user.id)
        .bind(&first)
        .bind(&last)
        .bind(&user.email)
        .bind(user.mobile.as_deref().unwrap_or(""))
        .execute(&state.db)
        .await?;
        (aid, true)
    };

    let mut session = build_session_response(&state, &user, Some(ev_id.clone())).await?;
    record_login_activity(
        &state,
        Some(&user.id),
        &user.full_name,
        &user.email,
        user.mobile.as_deref().unwrap_or(""),
        "attendee",
        "EVENT_QR_JOIN",
        Some(&ev_slug),
    )
    .await;

    if let Some(obj) = session.as_object_mut() {
        obj.insert("attendeeId".into(), serde_json::json!(att_id));
        obj.insert("eventId".into(), serde_json::json!(ev_id));
        obj.insert("eventName".into(), serde_json::json!(ev_name));
        obj.insert("profileCompleted".into(), serde_json::json!(profile_completed));
    }
    Ok(Json(session))
}

async fn get_my_organiser_application(
    State(state): State<AppState>,
    auth: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let user = match fetch_user_by_id(&state, auth.effective_user_id()).await? {
        Some(u) => u,
        None => fetch_user_by_identifier(&state, &auth.email)
            .await?
            .ok_or_else(|| AppError::Unauthorized("Account not found.".into()))?,
    };
    let app = latest_org_app(&state, &user.id).await;
    Ok(Json(serde_json::json!({
        "canOrganise": user.can_organise,
        "application": app,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApplyOrganiserReq {
    organisation: Option<String>,
    organisation_name: Option<String>,
    contact_email: Option<String>,
    contact_mobile: Option<String>,
    website_url: Option<String>,
    website: Option<String>,
    description: Option<String>,
    notes: Option<String>,
}

async fn apply_organiser(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<ApplyOrganiserReq>,
) -> AppResult<Json<serde_json::Value>> {
    let user = match fetch_user_by_id(&state, auth.effective_user_id()).await? {
        Some(u) => u,
        None => fetch_user_by_identifier(&state, &auth.email)
            .await?
            .ok_or_else(|| AppError::Unauthorized("Account not found.".into()))?,
    };

    if user.can_organise {
        return Ok(Json(serde_json::json!({
            "status": "APPROVED",
            "message": "Your account already has Organiser access!"
        })));
    }

    if !user.email_verified {
        return Err(AppError::Forbidden(
            "Please verify your email address with the 6-digit OTP before applying as an organiser."
                .into(),
        ));
    }

    let org_name = req
        .organisation
        .or(req.organisation_name)
        .unwrap_or_default()
        .trim()
        .to_string();
    if org_name.len() < 2 {
        return Err(AppError::BadRequest("Organisation name is required.".into()));
    }

    let contact_email = req
        .contact_email
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| user.email.clone());
    let contact_mobile = req
        .contact_mobile
        .filter(|s| !s.trim().is_empty())
        .or_else(|| user.mobile.clone())
        .unwrap_or_else(|| "+910000000000".to_string());
    let website = req.website_url.or(req.website);
    let desc = req.description.or(req.notes);

    // Approved product rule: Organiser account creation requires Email OTP verification ONLY
    // (no Super Admin approval gate for organiser accounts; ONLY Event Publishing requires Super Admin approval).
    let pw_hash: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id = $1 LIMIT 1")
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?
        .unwrap_or_default();

    let mut tx = state.db.begin().await?;

    let existing_org_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM organisers WHERE user_id = $1 OR LOWER(email) = LOWER($2) LIMIT 1",
    )
    .bind(&user.id)
    .bind(&user.email)
    .fetch_optional(&mut *tx)
    .await?;

    let org_id = if let Some(oid) = existing_org_id {
        sqlx::query(
            r#"UPDATE organisers
               SET user_id = $1,
                   name = $2,
                   organisation = $3,
                   mobile = $4,
                   status = 'ACTIVE'::"OrganiserStatus",
                   email_verified_at = COALESCE(email_verified_at, NOW()),
                   updated_at = NOW()
               WHERE id = $5"#,
        )
        .bind(&user.id)
        .bind(&user.full_name)
        .bind(&org_name)
        .bind(&contact_mobile)
        .bind(&oid)
        .execute(&mut *tx)
        .await?;
        oid
    } else {
        let oid = generate_id("org_");
        sqlx::query(
            r#"INSERT INTO organisers
                (id, user_id, name, organisation, email, password_hash, mobile, status, email_verified_at, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE'::"OrganiserStatus", NOW(), NOW(), NOW())"#,
        )
        .bind(&oid)
        .bind(&user.id)
        .bind(&user.full_name)
        .bind(&org_name)
        .bind(&user.email)
        .bind(&pw_hash)
        .bind(&contact_mobile)
        .execute(&mut *tx)
        .await?;
        oid
    };

    sqlx::query(
        r#"UPDATE users
           SET can_attend = true,
               can_organise = true,
               organiser_id = $1,
               default_portal = CASE WHEN is_admin THEN 'ADMIN'::"DefaultPortal" ELSE 'ORGANISER'::"DefaultPortal" END,
               updated_at = NOW()
           WHERE id = $2"#,
    )
    .bind(&org_id)
    .bind(&user.id)
    .execute(&mut *tx)
    .await?;

    // Record an auto-approved application entry for audit traceability.
    let app_id = generate_id("orgapp_");
    let _ = sqlx::query(
        r#"INSERT INTO organiser_applications
            (id, user_id, organisation, contact_email, contact_mobile, website_url, description, status, reviewed_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'APPROVED'::"ApplicationStatus", NOW(), NOW(), NOW())"#,
    )
    .bind(&app_id)
    .bind(&user.id)
    .bind(&org_name)
    .bind(&contact_email)
    .bind(&contact_mobile)
    .bind(&website)
    .bind(&desc)
    .execute(&mut *tx)
    .await;

    tx.commit().await?;

    let refreshed = fetch_user_by_id(&state, &user.id).await?.unwrap_or(user);
    let mut session = build_session_response(&state, &refreshed, None).await?;
    record_login_activity(
        &state,
        Some(&refreshed.id),
        &refreshed.full_name,
        &refreshed.email,
        refreshed.mobile.as_deref().unwrap_or(""),
        "organiser",
        "ORGANISER_ACTIVATED",
        None,
    )
    .await;
    if let Some(obj) = session.as_object_mut() {
        obj.insert("id".into(), serde_json::json!(app_id));
        obj.insert("organiserId".into(), serde_json::json!(org_id));
        obj.insert("status".into(), serde_json::json!("APPROVED"));
        obj.insert("organisation".into(), serde_json::json!(org_name));
        obj.insert(
            "message".into(),
            serde_json::json!(
                "Organiser account activated! You can now create events (each event requires Super Admin approval before publishing)."
            ),
        );
    }

    Ok(Json(session))
}

// ── Legacy Next.js Attendee QR Check-in OTP + Quick Onboard ─────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacyRequestOtpReq {
    event_id: String,
    email: Option<String>,
    phone: Option<String>,
    identifier: Option<String>,
}

async fn legacy_attendee_request_otp(
    State(state): State<AppState>,
    Json(req): Json<LegacyRequestOtpReq>,
) -> AppResult<Json<serde_json::Value>> {
    let raw_ident = req
        .identifier
        .or(req.email)
        .or(req.phone)
        .unwrap_or_default()
        .trim()
        .to_string();
    if raw_ident.is_empty() {
        return Err(AppError::BadRequest("Email or mobile number is required.".into()));
    }
    state
        .rate_limiter
        .check("otp_send", &raw_ident, 5, std::time::Duration::from_secs(300))?;
    state.rate_limiter.check_cooldown(
        "otp_send_cd",
        &raw_ident,
        std::time::Duration::from_secs(60),
    )?;

    let ev_ok: Option<String> = sqlx::query_scalar(
        "SELECT id FROM events WHERE id = $1 AND status = 'PUBLISHED' LIMIT 1",
    )
    .bind(&req.event_id)
    .fetch_optional(&state.db)
    .await?;
    if ev_ok.is_none() {
        return Err(AppError::NotFound("Published event not found.".into()));
    }

    if let Some(u) = fetch_user_by_identifier(&state, &raw_ident).await? {
        if u.status == "BLOCKED" || u.status == "SUSPENDED" {
            return Err(AppError::Forbidden(
                "This account has been suspended or blocked.".into(),
            ));
        }
    }

    let digits: String = raw_ident.chars().filter(|c| c.is_ascii_digit()).collect();
    let tail10 = if digits.len() >= 10 {
        digits[digits.len() - 10..].to_string()
    } else {
        digits
    };

    let att = sqlx::query(
        r#"SELECT id, first_name, last_name, email, phone
           FROM attendees
           WHERE event_id = $1
             AND (LOWER(email) = LOWER($2)
                  OR ($3 <> '' AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = $3))
           LIMIT 1"#,
    )
    .bind(&req.event_id)
    .bind(&raw_ident)
    .bind(&tail10)
    .fetch_optional(&state.db)
    .await?;

    let (target_email, target_phone, exists) = if let Some(row) = att {
        (
            row.get::<String, _>("email"),
            Some(row.get::<String, _>("phone")),
            true,
        )
    } else if raw_ident.contains('@') {
        (raw_ident.to_lowercase(), None, false)
    } else {
        let user = fetch_user_by_identifier(&state, &raw_ident).await?;
        if let Some(u) = user {
            (u.email, u.mobile.or(Some(raw_ident.clone())), true)
        } else {
            (raw_ident.clone(), Some(raw_ident.clone()), false)
        }
    };

    let otp = random_6digit_otp();
    store_otp(&state, &target_email, "ATTENDEE_OTP", &otp).await?;
    let delivery = dispatch_otp(
        &state,
        if target_email.contains('@') {
            Some(target_email.as_str())
        } else {
            None
        },
        target_phone.as_deref(),
        &otp,
        "Enter this 6-digit code to check in to your VIMS Event.",
    )
    .await;

    Ok(Json(serde_json::json!({
        "sent": true,
        "registered": exists,
        "maskedEmail": mask_email(&target_email),
        "emailDelivered": delivery.email_delivered,
        "smsDelivered": delivery.sms_delivered,
        "message": if delivery.sms_delivered {
            "OTP sent to your mobile via SMS.".to_string()
        } else if delivery.email_delivered {
            format!("OTP sent to {}.", mask_email(&target_email))
        } else {
            "OTP generated.".to_string()
        },
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct QuickOnboardReq {
    event_id: String,
    first_name: String,
    last_name: Option<String>,
    email: String,
    otp: Option<String>,
    phone: Option<String>,
    company: Option<String>,
    designation: Option<String>,
    business_type: Option<String>,
    industry: Option<String>,
    city: Option<String>,
}

async fn legacy_quick_onboard(
    State(state): State<AppState>,
    Json(req): Json<QuickOnboardReq>,
) -> AppResult<Json<serde_json::Value>> {
    let email = req.email.trim().to_lowercase();
    if email.is_empty() || !email.contains('@') {
        return Err(AppError::BadRequest("Valid email is required.".into()));
    }
    state
        .rate_limiter
        .check("otp_verify", &email, 10, std::time::Duration::from_secs(300))?;

    // Require verified OTP before onboarding
    let otp = req
        .otp
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::Unauthorized("OTP verification is required for onboarding.".into())
        })?;
    let otp_ok = verify_stored_otp(&state, &email, "ATTENDEE_OTP", otp).await?
        || verify_stored_otp(&state, &email, "ATTENDEE_LOGIN", otp).await?;
    if !otp_ok {
        return Err(AppError::Unauthorized("Invalid or expired OTP.".into()));
    }

    // Require published event
    let ev_ok: Option<String> = sqlx::query_scalar(
        "SELECT id FROM events WHERE id = $1 AND status = 'PUBLISHED' LIMIT 1",
    )
    .bind(&req.event_id)
    .fetch_optional(&state.db)
    .await?;
    if ev_ok.is_none() {
        return Err(AppError::NotFound("Published event not found.".into()));
    }

    // Never overwrite or hijack an existing attendee account
    let existing: Option<String> = sqlx::query_scalar(
        "SELECT id FROM attendees WHERE event_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1",
    )
    .bind(&req.event_id)
    .bind(&email)
    .fetch_optional(&state.db)
    .await?;
    if existing.is_some() {
        return Err(AppError::Conflict(
            "An attendee with this email is already registered for this event. Please sign in with OTP."
                .into(),
        ));
    }

    let linked_user = fetch_user_by_identifier(&state, &email).await?;
    if let Some(ref u) = linked_user {
        if u.status == "BLOCKED" || u.status == "SUSPENDED" {
            return Err(AppError::Forbidden("This account has been suspended or blocked.".into()));
        }
    }
    let user_id = linked_user.as_ref().map(|u| u.id.clone());

    let att_id = generate_id("att_");
    sqlx::query(
        r#"INSERT INTO attendees
            (id, event_id, user_id, first_name, last_name, email, phone, designation, company,
             business_type, industry, city, consent_given, consented_at, profile_completed,
             registered_at, last_active_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, true, NOW(), true, NOW(), NOW())"#,
    )
    .bind(&att_id)
    .bind(&req.event_id)
    .bind(&user_id)
    .bind(req.first_name.trim())
    .bind(req.last_name.unwrap_or_default().trim())
    .bind(&email)
    .bind(req.phone.unwrap_or_default().trim())
    .bind(req.designation.unwrap_or_else(|| "Attendee".into()).trim())
    .bind(req.company.unwrap_or_else(|| "Independent".into()).trim())
    .bind(req.business_type.unwrap_or_else(|| "Services".into()).trim())
    .bind(req.industry.unwrap_or_else(|| "Technology".into()).trim())
    .bind(req.city.unwrap_or_else(|| "Chennai".into()).trim())
    .execute(&state.db)
    .await?;

    let now = Utc::now();
    let claims = JwtClaims {
        sub: att_id.clone(),
        email: email.clone(),
        role: "attendee".to_string(),
        user_id: user_id.clone(),
        attendee_id: Some(att_id.clone()),
        event_id: Some(req.event_id.clone()),
        organiser_id: None,
        is_super_admin: false,
        can_attend: true,
        can_organise: false,
        is_admin: false,
        exp: (now + Duration::hours(24)).timestamp() as usize,
        iat: now.timestamp() as usize,
    };
    let access_token = sign_claims(&state.config.jwt_secret, &claims)?;
    let refresh_token = generate_id("rt_");

    Ok(Json(serde_json::json!({
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "user": {
            "id": att_id,
            "userId": user_id,
            "name": req.first_name.trim(),
            "email": email,
            "role": "attendee",
            "eventId": req.event_id,
        }
    })))
}

// ── Live Login Activity Table & Helper ───────────────────────────────────────

pub async fn ensure_login_activity_table(db: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    sqlx::query(
        r#"CREATE TABLE IF NOT EXISTS login_activity (
            id TEXT PRIMARY KEY,
            user_id TEXT,
            full_name TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            mobile TEXT NOT NULL DEFAULT '',
            portal TEXT NOT NULL,
            action TEXT NOT NULL,
            event_slug TEXT,
            created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )"#,
    )
    .execute(db)
    .await?;
    let _ = sqlx::query(
        "CREATE INDEX IF NOT EXISTS idx_login_activity_created_at ON login_activity (created_at DESC)",
    )
    .execute(db)
    .await;
    Ok(())
}

/// Securely bootstrap or rotate the Super Admin account from VPS/GitHub Secret env vars
/// (`SUPER_ADMIN_EMAIL` & `SUPER_ADMIN_PASSWORD`). Never logs passwords.
pub async fn sync_super_admin_from_env(
    db: &sqlx::PgPool,
    email: &str,
    plain_password: &str,
) -> Result<(), sqlx::Error> {
    let norm_email = email.trim().to_lowercase();
    if norm_email.is_empty() || !norm_email.contains('@') || plain_password.len() < 8 {
        return Ok(());
    }

    let pwd = plain_password.to_string();
    let pw_hash = match tokio::task::spawn_blocking(move || bcrypt::hash(&pwd, 12)).await {
        Ok(Ok(h)) => h,
        _ => return Ok(()),
    };

    let mut tx = db.begin().await?;

    let existing_user_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1",
    )
    .bind(&norm_email)
    .fetch_optional(&mut *tx)
    .await?;

    let user_id = if let Some(uid) = existing_user_id {
        sqlx::query(
            r#"UPDATE users
               SET password_hash = $1,
                   status = 'ACTIVE'::"AccountStatus",
                   email_verified_at = COALESCE(email_verified_at, NOW()),
                   can_attend = true,
                   can_organise = true,
                   is_admin = true,
                   default_portal = 'ADMIN'::"DefaultPortal",
                   updated_at = NOW()
               WHERE id = $2"#,
        )
        .bind(&pw_hash)
        .bind(&uid)
        .execute(&mut *tx)
        .await?;
        uid
    } else {
        let uid = generate_id("usr_");
        sqlx::query(
            r#"INSERT INTO users
                (id, full_name, email, password_hash, status, email_verified_at,
                 can_attend, can_organise, is_admin, default_portal, created_at, updated_at)
               VALUES ($1, 'VIMS Super Admin', $2, $3, 'ACTIVE'::"AccountStatus", NOW(),
                       true, true, true, 'ADMIN'::"DefaultPortal", NOW(), NOW())"#,
        )
        .bind(&uid)
        .bind(&norm_email)
        .bind(&pw_hash)
        .execute(&mut *tx)
        .await?;
        uid
    };

    let existing_sa_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM super_admins WHERE LOWER(email) = LOWER($1) LIMIT 1",
    )
    .bind(&norm_email)
    .fetch_optional(&mut *tx)
    .await?;

    let sa_id = if let Some(sid) = existing_sa_id {
        sqlx::query(
            "UPDATE super_admins SET user_id = $1, password_hash = $2, updated_at = NOW() WHERE id = $3",
        )
        .bind(&user_id)
        .bind(&pw_hash)
        .bind(&sid)
        .execute(&mut *tx)
        .await?;
        sid
    } else {
        let sid = generate_id("adm_");
        sqlx::query(
            r#"INSERT INTO super_admins (id, user_id, email, password_hash, name, created_at, updated_at)
               VALUES ($1, $2, $3, $4, 'VIMS Super Admin', NOW(), NOW())"#,
        )
        .bind(&sid)
        .bind(&user_id)
        .bind(&norm_email)
        .bind(&pw_hash)
        .execute(&mut *tx)
        .await?;
        sid
    };

    sqlx::query("UPDATE users SET super_admin_id = $1, updated_at = NOW() WHERE id = $2")
        .bind(&sa_id)
        .bind(&user_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    tracing::info!(email = %norm_email, "Synced Super Admin account from environment secret");
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub async fn record_login_activity(
    state: &AppState,
    user_id: Option<&str>,
    full_name: &str,
    email: &str,
    mobile: &str,
    portal: &str,
    action: &str,
    event_slug: Option<&str>,
) {
    let norm_portal = match portal.trim().to_lowercase().as_str() {
        "super-admin" | "super_admin" | "admin" => "super_admin",
        "organiser" | "organizer" => "organiser",
        _ => "attendee",
    };
    let id = generate_id("lgn_");
    let res = sqlx::query(
        r#"INSERT INTO login_activity
            (id, user_id, full_name, email, mobile, portal, action, event_slug, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())"#,
    )
    .bind(&id)
    .bind(user_id)
    .bind(full_name.trim())
    .bind(email.trim().to_lowercase())
    .bind(mobile.trim())
    .bind(norm_portal)
    .bind(action.trim())
    .bind(event_slug)
    .execute(&state.db)
    .await;

    if res.is_err() && ensure_login_activity_table(&state.db).await.is_ok() {
        let _ = sqlx::query(
            r#"INSERT INTO login_activity
                (id, user_id, full_name, email, mobile, portal, action, event_slug, created_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())"#,
        )
        .bind(&id)
        .bind(user_id)
        .bind(full_name.trim())
        .bind(email.trim().to_lowercase())
        .bind(mobile.trim())
        .bind(norm_portal)
        .bind(action.trim())
        .bind(event_slug)
        .execute(&state.db)
        .await;
    }

    let _ = state.realtime_tx.send(
        serde_json::json!({
            "type": "LOGIN_ACTIVITY",
            "id": id,
            "fullName": full_name.trim(),
            "email": email.trim().to_lowercase(),
            "portal": norm_portal,
            "action": action.trim(),
            "createdAt": Utc::now().to_rfc3339(),
        })
        .to_string(),
    );
}

// ── Same-Email Profile Mode Switch (Attendee <-> Organiser) ──────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SwitchPortalReq {
    portal: String,
    organisation: Option<String>,
}

async fn ensure_unified_user_for_auth(state: &AppState, auth: &AuthUser) -> AppResult<UserRecord> {
    if let Some(u) = fetch_user_by_id(state, auth.effective_user_id()).await? {
        return Ok(u);
    }
    if !auth.email.trim().is_empty() {
        if let Some(u) = fetch_user_by_identifier(state, &auth.email).await? {
            return Ok(u);
        }
    }

    let email = auth.email.trim().to_lowercase();
    if email.is_empty() {
        return Err(AppError::BadRequest(
            "An email address is required to switch profile mode.".into(),
        ));
    }

    let org_row = sqlx::query(
        "SELECT id, name, mobile, password_hash FROM organisers WHERE LOWER(email) = LOWER($1) LIMIT 1",
    )
    .bind(&email)
    .fetch_optional(&state.db)
    .await?;

    let att_row = sqlx::query(
        "SELECT first_name, last_name, phone FROM attendees WHERE LOWER(email) = LOWER($1) ORDER BY last_active_at DESC LIMIT 1",
    )
    .bind(&email)
    .fetch_optional(&state.db)
    .await?;

    let (full_name, mobile, pw_hash, org_id, can_org) = if let Some(o) = org_row {
        (
            o.get::<String, _>("name"),
            Some(o.get::<String, _>("mobile")),
            Some(o.get::<String, _>("password_hash")),
            Some(o.get::<String, _>("id")),
            true,
        )
    } else if let Some(a) = att_row {
        let fnm = format!(
            "{} {}",
            a.get::<String, _>("first_name"),
            a.get::<String, _>("last_name")
        )
        .trim()
        .to_string();
        let ph: String = a.get("phone");
        (
            if fnm.is_empty() {
                email.split('@').next().unwrap_or("Member").to_string()
            } else {
                fnm
            },
            if ph.trim().is_empty() { None } else { Some(ph) },
            None,
            None,
            false,
        )
    } else {
        (
            email.split('@').next().unwrap_or("Member").to_string(),
            None,
            None,
            None,
            false,
        )
    };

    let mobile_norm = mobile.as_deref().and_then(normalize_mobile);
    let uid = generate_id("usr_");
    let default_portal = if can_org { "ORGANISER" } else { "ATTENDEE" };

    sqlx::query(
        r#"INSERT INTO users
            (id, full_name, email, mobile, mobile_normalized, password_hash,
             status, email_verified_at, can_attend, can_organise, is_admin,
             default_portal, organiser_id, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE'::"AccountStatus", NOW(), true, $7, false, $8::"DefaultPortal", $9, NOW(), NOW())"#,
    )
    .bind(&uid)
    .bind(&full_name)
    .bind(&email)
    .bind(&mobile)
    .bind(&mobile_norm)
    .bind(&pw_hash)
    .bind(can_org)
    .bind(default_portal)
    .bind(&org_id)
    .execute(&state.db)
    .await?;

    if let Some(ref oid) = org_id {
        let _ = sqlx::query("UPDATE organisers SET user_id = $1 WHERE id = $2 AND user_id IS NULL")
            .bind(&uid)
            .bind(oid)
            .execute(&state.db)
            .await;
    }
    let _ = sqlx::query(
        "UPDATE attendees SET user_id = $1 WHERE LOWER(email) = LOWER($2) AND user_id IS NULL",
    )
    .bind(&uid)
    .bind(&email)
    .execute(&state.db)
    .await;

    fetch_user_by_id(state, &uid)
        .await?
        .ok_or_else(|| AppError::Internal("Could not create unified user profile.".into()))
}

async fn switch_portal(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(req): Json<SwitchPortalReq>,
) -> AppResult<Json<serde_json::Value>> {
    // M-05: Strict per-authenticated-user rate limit (15 requests / 5 minutes).
    // Keyed strictly on verified JWT identity (cannot be bypassed by client-supplied fields).
    state.rate_limiter.check(
        "switch_portal",
        auth.effective_user_id(),
        15,
        std::time::Duration::from_secs(300),
    )?;

    let target = req.portal.trim().to_lowercase();
    if target != "organiser" && target != "attendee" {
        return Err(AppError::BadRequest(
            "portal must be 'organiser' or 'attendee'.".into(),
        ));
    }

    let user = ensure_unified_user_for_auth(&state, &auth).await?;
    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        return Err(AppError::Forbidden(
            "Your account is suspended or blocked.".into(),
        ));
    }

    if target == "organiser" {
        let existing_org = sqlx::query(
            "SELECT id, name, organisation, email, mobile, status::text AS status
             FROM organisers
             WHERE ($1 <> '' AND id = $1) OR user_id = $2 OR LOWER(email) = LOWER($3)
             LIMIT 1",
        )
        .bind(user.organiser_id.as_deref().unwrap_or(""))
        .bind(&user.id)
        .bind(&user.email)
        .fetch_optional(&state.db)
        .await?;

        let (org_id, org_name, org_org, org_mobile) = if let Some(r) = existing_org {
            let st: String = r.get("status");
            if st == "SUSPENDED" {
                return Err(AppError::Forbidden("Organiser profile is suspended.".into()));
            }
            let oid: String = r.get("id");
            let _ = sqlx::query(
                "UPDATE users SET can_organise = true, can_attend = true, organiser_id = $1, updated_at = NOW() WHERE id = $2",
            )
            .bind(&oid)
            .bind(&user.id)
            .execute(&state.db)
            .await;
            let _ = sqlx::query("UPDATE organisers SET user_id = $1 WHERE id = $2 AND user_id IS NULL")
                .bind(&user.id)
                .bind(&oid)
                .execute(&state.db)
                .await;
            (
                oid,
                r.get::<String, _>("name"),
                r.get::<String, _>("organisation"),
                r.get::<String, _>("mobile"),
            )
        } else {
            let provided_org = req.organisation.unwrap_or_default().trim().to_string();
            if provided_org.len() < 2 {
                return Ok(Json(serde_json::json!({
                    "needsOrganiserSetup": true,
                    "email": user.email,
                    "name": user.full_name,
                    "message": "Enter your organisation name to enable Organiser mode on your same email."
                })));
            }

            let pw_hash = match user.password_hash.clone().filter(|s| !s.is_empty()) {
                Some(h) => h,
                None => {
                    let seed = generate_id("orgpw_");
                    tokio::task::spawn_blocking(move || bcrypt::hash(&seed, 10).unwrap_or_default())
                        .await
                        .unwrap_or_default()
                }
            };
            let mob = user
                .mobile
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "+910000000000".to_string());
            let oid = generate_id("org_");
            sqlx::query(
                r#"INSERT INTO organisers
                    (id, user_id, name, organisation, email, password_hash, mobile, status, email_verified_at, created_at, updated_at)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE'::"OrganiserStatus", NOW(), NOW(), NOW())"#,
            )
            .bind(&oid)
            .bind(&user.id)
            .bind(&user.full_name)
            .bind(&provided_org)
            .bind(&user.email)
            .bind(&pw_hash)
            .bind(&mob)
            .execute(&state.db)
            .await?;

            sqlx::query(
                "UPDATE users SET can_attend = true, can_organise = true, organiser_id = $1, email_verified_at = COALESCE(email_verified_at, NOW()), updated_at = NOW() WHERE id = $2",
            )
            .bind(&oid)
            .bind(&user.id)
            .execute(&state.db)
            .await?;

            (oid, user.full_name.clone(), provided_org, mob)
        };

        let now = Utc::now();
        let claims = JwtClaims {
            sub: org_id.clone(),
            email: user.email.clone(),
            role: "organiser".to_string(),
            user_id: Some(user.id.clone()),
            attendee_id: auth.attendee_id.clone(),
            event_id: auth.event_id.clone(),
            organiser_id: Some(org_id.clone()),
            is_super_admin: user.is_admin,
            can_attend: true,
            can_organise: true,
            is_admin: user.is_admin,
            exp: (now + Duration::hours(24)).timestamp() as usize,
            iat: now.timestamp() as usize,
        };
        let token = sign_claims(&state.config.jwt_secret, &claims)?;

        record_login_activity(
            &state,
            Some(&user.id),
            &org_name,
            &user.email,
            &org_mobile,
            "organiser",
            "SWITCH_PORTAL",
            None,
        )
        .await;

        return Ok(Json(serde_json::json!({
            "accessToken": token,
            "role": "organiser",
            "user": {
                "id": org_id,
                "userId": user.id,
                "name": org_name,
                "organisation": org_org,
                "email": user.email,
                "mobile": org_mobile,
                "canAttend": true,
                "canOrganise": true,
            }
        })));
    }

    let latest_att = latest_attendee_for_user(&state, &user).await;
    let att_id = latest_att.as_ref().map(|(a, _)| a.clone());
    let ev_id = latest_att.as_ref().map(|(_, e)| e.clone());
    let sub = att_id.clone().unwrap_or_else(|| user.id.clone());

    let now = Utc::now();
    let claims = JwtClaims {
        sub: sub.clone(),
        email: user.email.clone(),
        role: "attendee".to_string(),
        user_id: Some(user.id.clone()),
        attendee_id: att_id.clone(),
        event_id: ev_id.clone(),
        organiser_id: user.organiser_id.clone(),
        is_super_admin: user.is_admin,
        can_attend: true,
        can_organise: user.can_organise,
        is_admin: user.is_admin,
        exp: (now + Duration::hours(24)).timestamp() as usize,
        iat: now.timestamp() as usize,
    };
    let token = sign_claims(&state.config.jwt_secret, &claims)?;

    record_login_activity(
        &state,
        Some(&user.id),
        &user.full_name,
        &user.email,
        user.mobile.as_deref().unwrap_or(""),
        "attendee",
        "SWITCH_PORTAL",
        None,
    )
    .await;

    Ok(Json(serde_json::json!({
        "accessToken": token,
        "role": "attendee",
        "user": {
            "id": sub,
            "userId": user.id,
            "name": user.full_name,
            "email": user.email,
            "mobile": user.mobile,
            "eventId": ev_id,
            "canAttend": true,
            "canOrganise": user.can_organise,
        }
    })))
}
