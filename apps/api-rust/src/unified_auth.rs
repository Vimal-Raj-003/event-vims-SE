use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    Json,
};
use chrono::{Duration, Utc};
use jsonwebtoken::{encode, EncodingKey, Header};
use sqlx::Row;
use uuid::Uuid;

use crate::{
    auth::{JwtClaims, OrganiserApplicationRequest, UnifiedLoginRequest, UnifiedRegisterRequest, VerifyEmailOtpRequest},
    realtime::{emit_live, verify_bearer},
    AppState,
};

fn hash_token(token: &str) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex::encode(hasher.finalize())
}

fn normalize_mobile(raw: &str) -> Option<String> {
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

struct UserRecord {
    id: String,
    full_name: String,
    email: String,
    mobile: Option<String>,
    admin_login_id: Option<String>,
    password_hash: Option<String>,
    status: String,
    blocked_reason: Option<String>,
    email_verified: bool,
    can_attend: bool,
    can_organise: bool,
    is_admin: bool,
    default_portal: String,
    organiser_id: Option<String>,
    super_admin_id: Option<String>,
}

async fn fetch_user_by_identifier(
    state: &AppState,
    identifier: &str,
) -> Result<Option<UserRecord>, (StatusCode, Json<serde_json::Value>)> {
    let raw = identifier.trim();
    if raw.is_empty() {
        return Ok(None);
    }

    let row = if looks_like_admin_id(raw) {
        sqlx::query(
            r#"SELECT id, full_name, email, mobile, admin_login_id, password_hash,
                      status::text AS status, blocked_reason, (email_verified_at IS NOT NULL) AS email_verified,
                      can_attend, can_organise, is_admin, default_portal::text AS default_portal,
                      organiser_id, super_admin_id
               FROM users WHERE UPPER(admin_login_id) = UPPER($1) LIMIT 1"#,
        )
        .bind(raw)
        .fetch_optional(&state.pool)
        .await
    } else if raw.contains('@') {
        sqlx::query(
            r#"SELECT id, full_name, email, mobile, admin_login_id, password_hash,
                      status::text AS status, blocked_reason, (email_verified_at IS NOT NULL) AS email_verified,
                      can_attend, can_organise, is_admin, default_portal::text AS default_portal,
                      organiser_id, super_admin_id
               FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1"#,
        )
        .bind(raw)
        .fetch_optional(&state.pool)
        .await
    } else if let Some(norm) = normalize_mobile(raw) {
        sqlx::query(
            r#"SELECT id, full_name, email, mobile, admin_login_id, password_hash,
                      status::text AS status, blocked_reason, (email_verified_at IS NOT NULL) AS email_verified,
                      can_attend, can_organise, is_admin, default_portal::text AS default_portal,
                      organiser_id, super_admin_id
               FROM users WHERE mobile_normalized = $1 LIMIT 1"#,
        )
        .bind(norm)
        .fetch_optional(&state.pool)
        .await
    } else {
        return Ok(None);
    }
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("DB error: {e}") })),
        )
    })?;

    Ok(row.map(|r| UserRecord {
        id: r.get("id"),
        full_name: r.get("full_name"),
        email: r.get("email"),
        mobile: r.try_get("mobile").ok().flatten(),
        admin_login_id: r.try_get("admin_login_id").ok().flatten(),
        password_hash: r.try_get("password_hash").ok().flatten(),
        status: r.get("status"),
        blocked_reason: r.try_get("blocked_reason").ok().flatten(),
        email_verified: r.get("email_verified"),
        can_attend: r.get("can_attend"),
        can_organise: r.get("can_organise"),
        is_admin: r.get("is_admin"),
        default_portal: r.get("default_portal"),
        organiser_id: r.try_get("organiser_id").ok().flatten(),
        super_admin_id: r.try_get("super_admin_id").ok().flatten(),
    }))
}

async fn issue_unified_session(
    state: &AppState,
    user: &UserRecord,
) -> Result<serde_json::Value, (StatusCode, Json<serde_json::Value>)> {
    let primary_role = if user.is_admin {
        "super-admin"
    } else if user.can_organise {
        "organiser"
    } else {
        "attendee"
    };
    let redirect_to = if user.is_admin {
        "/admin/overview"
    } else if user.can_organise {
        "/dashboard"
    } else {
        "/home"
    };

    let att_row = sqlx::query(
        r#"SELECT id, event_id FROM attendees WHERE user_id = $1 OR LOWER(email) = LOWER($2)
           ORDER BY last_active_at DESC LIMIT 1"#,
    )
    .bind(&user.id)
    .bind(&user.email)
    .fetch_optional(&state.pool)
    .await
    .ok()
    .flatten();

    let attendee_id: Option<String> = att_row.as_ref().map(|r| r.get("id"));
    let event_id: Option<String> = att_row.as_ref().map(|r| r.get("event_id"));

    let sub = if user.is_admin {
        user.super_admin_id.clone().unwrap_or_else(|| user.id.clone())
    } else if user.can_organise {
        user.organiser_id.clone().unwrap_or_else(|| user.id.clone())
    } else {
        attendee_id.clone().unwrap_or_else(|| user.id.clone())
    };

    let access_exp = (Utc::now() + Duration::minutes(15)).timestamp() as usize;
    let refresh_exp = (Utc::now() + Duration::days(7)).timestamp() as usize;

    let access_claims = JwtClaims {
        sub: sub.clone(),
        user_id: Some(user.id.clone()),
        email: user.email.clone(),
        role: primary_role.to_string(),
        can_attend: user.can_attend,
        can_organise: user.can_organise,
        is_admin: user.is_admin,
        organiser_id: if user.can_organise { user.organiser_id.clone() } else { None },
        event_id: event_id.clone(),
        attendee_id: attendee_id.clone(),
        is_super_admin: user.is_admin,
        token_type: "access".to_string(),
        exp: access_exp,
    };

    let refresh_claims = JwtClaims {
        token_type: "refresh".to_string(),
        exp: refresh_exp,
        ..JwtClaims {
            sub: sub.clone(),
            user_id: Some(user.id.clone()),
            email: user.email.clone(),
            role: primary_role.to_string(),
            can_attend: user.can_attend,
            can_organise: user.can_organise,
            is_admin: user.is_admin,
            organiser_id: if user.can_organise { user.organiser_id.clone() } else { None },
            event_id: event_id.clone(),
            attendee_id: attendee_id.clone(),
            is_super_admin: user.is_admin,
            token_type: "refresh".to_string(),
            exp: refresh_exp,
        }
    };

    let access_token = encode(
        &Header::default(),
        &access_claims,
        &EncodingKey::from_secret(state.jwt_secret.as_bytes()),
    )
    .map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": "Token signing failed" })),
        )
    })?;

    let refresh_token = encode(
        &Header::default(),
        &refresh_claims,
        &EncodingKey::from_secret(state.jwt_refresh_secret.as_bytes()),
    )
    .map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": "Refresh token signing failed" })),
        )
    })?;

    let _ = sqlx::query(
        r#"INSERT INTO refresh_tokens (id, user_id, user_role, token_hash, expires_at, created_at)
           VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days', NOW())"#,
    )
    .bind(format!("rt_{}", Uuid::new_v4().simple()))
    .bind(&user.id)
    .bind(primary_role)
    .bind(hash_token(&refresh_token))
    .execute(&state.pool)
    .await;

    Ok(serde_json::json!({
        "engine": "rust-axum",
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "redirectTo": redirect_to,
        "user": {
            "id": sub,
            "userId": user.id,
            "email": user.email,
            "name": user.full_name,
            "mobile": user.mobile,
            "adminLoginId": user.admin_login_id,
            "role": primary_role,
            "defaultPortal": user.default_portal,
            "capabilities": {
                "attendee": user.can_attend,
                "organiser": user.can_organise,
                "admin": user.is_admin,
            },
            "status": user.status,
            "organiserId": if user.can_organise { &user.organiser_id } else { &None },
            "eventId": event_id,
            "attendeeId": attendee_id,
        }
    }))
}

pub async fn unified_login(
    State(state): State<AppState>,
    Json(body): Json<UnifiedLoginRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let Some(user) = fetch_user_by_identifier(&state, &body.identifier).await? else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Invalid credentials." })),
        ));
    };

    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        return Err((
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({
                "statusCode": 403,
                "code": if user.status == "BLOCKED" { "ACCOUNT_BLOCKED" } else { "ACCOUNT_SUSPENDED" },
                "message": user.blocked_reason.unwrap_or_else(|| "Your account is blocked or suspended.".to_string())
            })),
        ));
    }

    let Some(ref hash) = user.password_hash else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({
                "statusCode": 401,
                "code": "PASSWORD_NOT_SET",
                "email": user.email,
                "message": "Please set a password via Create Account or Forgot Password to claim your existing profile."
            })),
        ));
    };

    if !bcrypt::verify(&body.password, hash).unwrap_or(false) {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Invalid credentials." })),
        ));
    }

    if !user.email_verified && !user.is_admin {
        return Err((
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({
                "statusCode": 403,
                "code": "EMAIL_NOT_VERIFIED",
                "email": user.email,
                "message": "Please verify your email address with the 6-digit OTP before logging in."
            })),
        ));
    }

    let _ = sqlx::query("UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1")
        .bind(&user.id)
        .execute(&state.pool)
        .await;

    let session = issue_unified_session(&state, &user).await?;
    Ok(Json(session))
}

pub async fn unified_register(
    State(state): State<AppState>,
    Json(body): Json<UnifiedRegisterRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let email = body.email.trim().to_lowercase();
    let Some(mobile_norm) = normalize_mobile(&body.mobile) else {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "statusCode": 400, "message": "Please provide a valid mobile number." })),
        ));
    };

    if body.password.len() < 8 {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "statusCode": 400, "message": "Password must be at least 8 characters." })),
        ));
    }

    let existing = fetch_user_by_identifier(&state, &email).await?;
    if let Some(ref u) = existing {
        if u.password_hash.is_some() {
            return Err((
                StatusCode::CONFLICT,
                Json(serde_json::json!({ "statusCode": 409, "message": "An account with this email already exists." })),
            ));
        }
    }

    let hash = bcrypt::hash(&body.password, 12).map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": "Password hashing failed" })),
        )
    })?;

    let user_id = if let Some(u) = existing {
        sqlx::query(
            r#"UPDATE users SET full_name = $1, mobile = $2, mobile_normalized = $3,
               password_hash = $4, email_verified_at = NULL, updated_at = NOW() WHERE id = $5"#,
        )
        .bind(body.full_name.trim())
        .bind(body.mobile.trim())
        .bind(&mobile_norm)
        .bind(&hash)
        .bind(&u.id)
        .execute(&state.pool)
        .await
        .map_err(|e| {
            (
                StatusCode::CONFLICT,
                Json(serde_json::json!({ "statusCode": 409, "message": format!("Registration conflict: {e}") })),
            )
        })?;
        u.id
    } else {
        let new_id = format!("usr_{}", Uuid::new_v4().simple());
        sqlx::query(
            r#"INSERT INTO users (id, full_name, email, mobile, mobile_normalized, password_hash,
                 status, can_attend, can_organise, is_admin, default_portal, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE'::"AccountStatus", true, false, false, 'ATTENDEE'::"DefaultPortal", NOW(), NOW())"#,
        )
        .bind(&new_id)
        .bind(body.full_name.trim())
        .bind(&email)
        .bind(body.mobile.trim())
        .bind(&mobile_norm)
        .bind(&hash)
        .execute(&state.pool)
        .await
        .map_err(|e| {
            (
                StatusCode::CONFLICT,
                Json(serde_json::json!({ "statusCode": 409, "message": format!("Account conflict: {e}") })),
            )
        })?;
        new_id
    };

    // 6-digit OTP derived from random UUID bytes
    let otp_num = (u32::from_be_bytes(Uuid::new_v4().as_bytes()[0..4].try_into().unwrap()) % 900_000) + 100_000;
    let otp = format!("{otp_num:06}");
    let _ = sqlx::query(
        r#"INSERT INTO otp_verifications (id, email, otp_hash, purpose, expires_at, created_at)
           VALUES ($1, $2, $3, 'account_email_otp', NOW() + INTERVAL '10 minutes', NOW())"#,
    )
    .bind(format!("otp_{}", Uuid::new_v4().simple()))
    .bind(&email)
    .bind(hash_token(&otp))
    .execute(&state.pool)
    .await;

    Ok(Json(serde_json::json!({
        "engine": "rust-axum",
        "userId": user_id,
        "email": email,
        "requiresVerification": true,
        "message": "A 6-digit OTP has been generated for your email address.",
        "devOtp": otp
    })))
}

pub async fn unified_verify_email(
    State(state): State<AppState>,
    Json(body): Json<VerifyEmailOtpRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let email = body.email.trim().to_lowercase();
    let otp_hash = hash_token(body.otp.trim());

    let rec = sqlx::query(
        r#"SELECT id, otp_hash FROM otp_verifications
           WHERE email = $1 AND purpose = 'account_email_otp' AND used_at IS NULL AND expires_at > NOW()
           ORDER BY created_at DESC LIMIT 1"#,
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await
    .ok()
    .flatten();

    let Some(rec) = rec else {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "statusCode": 400, "message": "Invalid or expired 6-digit OTP." })),
        ));
    };

    let expected: String = rec.get("otp_hash");
    if expected != otp_hash {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "statusCode": 400, "message": "Invalid or expired 6-digit OTP." })),
        ));
    }

    let otp_id: String = rec.get("id");
    let _ = sqlx::query("UPDATE otp_verifications SET used_at = NOW() WHERE id = $1")
        .bind(&otp_id)
        .execute(&state.pool)
        .await;
    let _ = sqlx::query("UPDATE users SET email_verified_at = NOW(), last_login_at = NOW(), updated_at = NOW() WHERE LOWER(email) = $1")
        .bind(&email)
        .execute(&state.pool)
        .await;

    let Some(user) = fetch_user_by_identifier(&state, &email).await? else {
        return Err((
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "statusCode": 404, "message": "Account not found." })),
        ));
    };

    let session = issue_unified_session(&state, &user).await?;
    Ok(Json(session))
}

pub async fn unified_me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let claims = verify_bearer(&headers, None, &state.jwt_secret)?;
    let Some(user) = fetch_user_by_identifier(&state, &claims.email).await? else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Session invalid." })),
        ));
    };
    if user.status == "BLOCKED" || user.status == "SUSPENDED" {
        return Err((
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "statusCode": 403, "message": "Account is blocked or suspended." })),
        ));
    }
    let session = issue_unified_session(&state, &user).await?;
    Ok(Json(session))
}

pub async fn apply_organiser(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<OrganiserApplicationRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let claims = verify_bearer(&headers, None, &state.jwt_secret)?;
    let Some(user) = fetch_user_by_identifier(&state, &claims.email).await? else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "User not found." })),
        ));
    };
    if user.can_organise {
        return Err((
            StatusCode::CONFLICT,
            Json(serde_json::json!({ "statusCode": 409, "message": "You already have Organiser permissions." })),
        ));
    }

    let app_id = format!("orgapp_{}", Uuid::new_v4().simple());
    let contact_email = body.contact_email.unwrap_or_else(|| user.email.clone()).trim().to_lowercase();
    let contact_mobile = body.contact_mobile.or(user.mobile.clone()).unwrap_or_default();

    sqlx::query(
        r#"INSERT INTO organiser_applications (
             id, user_id, organisation, contact_email, contact_mobile, website_url, description,
             status, created_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING'::"ApplicationStatus", NOW(), NOW())"#,
    )
    .bind(&app_id)
    .bind(&user.id)
    .bind(body.organisation.trim())
    .bind(&contact_email)
    .bind(contact_mobile.trim())
    .bind(body.website_url.as_deref())
    .bind(body.description.as_deref())
    .execute(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("Submit failed: {e}") })),
        )
    })?;

    emit_live(
        &state,
        "admins",
        "organiser_application:created",
        serde_json::json!({ "applicationId": app_id, "userId": user.id, "organisation": body.organisation.trim() }),
    );

    Ok(Json(serde_json::json!({
        "engine": "rust-axum",
        "id": app_id,
        "status": "PENDING",
        "organisation": body.organisation.trim()
    })))
}
