use axum::{extract::State, http::StatusCode, Json};
use chrono::{Duration, Utc};
use jsonwebtoken::{encode, EncodingKey, Header};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::Row;
use uuid::Uuid;

use crate::AppState;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JwtClaims {
    pub sub: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_id: Option<String>,
    pub email: String,
    pub role: String,
    #[serde(default = "default_true")]
    pub can_attend: bool,
    #[serde(default)]
    pub can_organise: bool,
    #[serde(default)]
    pub is_admin: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub organiser_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub event_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attendee_id: Option<String>,
    pub is_super_admin: bool,
    #[serde(rename = "type")]
    pub token_type: String,
    pub exp: usize,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnifiedLoginRequest {
    pub identifier: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnifiedRegisterRequest {
    pub full_name: String,
    pub email: String,
    pub mobile: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerifyEmailOtpRequest {
    pub email: String,
    pub otp: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganiserApplicationRequest {
    pub organisation: String,
    pub contact_email: Option<String>,
    pub contact_mobile: Option<String>,
    pub website_url: Option<String>,
    pub description: Option<String>,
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
    u.starts_with("VIMS-ADM-") && u[9..].chars().all(|c| c.is_ascii_digit()) && !u[9..].is_empty()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickOnboardRequest {
    pub event_id: String,
    pub email: String,
    pub first_name: String,
    pub last_name: Option<String>,
    pub phone: Option<String>,
    pub designation: Option<String>,
    pub company: Option<String>,
    pub industry: Option<String>,
    pub business_type: Option<String>,
    pub city: Option<String>,
    pub address: Option<String>,
    pub website_url: Option<String>,
    pub target_category: Option<String>,
    pub connect_to_all_category: Option<bool>,
    pub selected_attendee_ids: Option<Vec<String>>,
}

fn hash_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex::encode(hasher.finalize())
}

fn issue_tokens(
    state: &AppState,
    sub: &str,
    email: &str,
    role: &str,
    organiser_id: Option<String>,
    event_id: Option<String>,
    is_super_admin: bool,
) -> Result<(String, String), (StatusCode, Json<serde_json::Value>)> {
    let access_exp = (Utc::now() + Duration::minutes(15)).timestamp() as usize;
    let refresh_exp = (Utc::now() + Duration::days(7)).timestamp() as usize;

    let access_claims = JwtClaims {
        sub: sub.to_string(),
        user_id: None,
        email: email.to_string(),
        role: role.to_string(),
        can_attend: true,
        can_organise: organiser_id.is_some(),
        is_admin: is_super_admin,
        organiser_id: organiser_id.clone(),
        event_id: event_id.clone(),
        attendee_id: None,
        is_super_admin,
        token_type: "access".to_string(),
        exp: access_exp,
    };

    let refresh_claims = JwtClaims {
        sub: sub.to_string(),
        user_id: None,
        email: email.to_string(),
        role: role.to_string(),
        can_attend: true,
        can_organise: organiser_id.is_some(),
        is_admin: is_super_admin,
        organiser_id,
        event_id,
        attendee_id: None,
        is_super_admin,
        token_type: "refresh".to_string(),
        exp: refresh_exp,
    };

    let access = encode(
        &Header::default(),
        &access_claims,
        &EncodingKey::from_secret(state.jwt_secret.as_bytes()),
    )
    .map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": "Token generation failed" })),
        )
    })?;

    let refresh = encode(
        &Header::default(),
        &refresh_claims,
        &EncodingKey::from_secret(state.jwt_refresh_secret.as_bytes()),
    )
    .map_err(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": "Refresh token generation failed" })),
        )
    })?;

    Ok((access, refresh))
}

pub async fn organiser_login(
    State(state): State<AppState>,
    Json(body): Json<LoginRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let email = body.email.trim().to_lowercase();
    let row = sqlx::query(
        r#"SELECT id, email, name, organisation, password_hash, status::text AS status, email_verified_at
           FROM organisers WHERE email = $1"#,
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("DB error: {e}") })),
        )
    })?;

    let Some(row) = row else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Invalid email or password" })),
        ));
    };

    let password_hash: String = row.get("password_hash");
    let status: String = row.get("status");
    let verified: Option<chrono::NaiveDateTime> = row.try_get("email_verified_at").ok().flatten();

    if verified.is_none() {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Email not verified. Please verify your email first." })),
        ));
    }
    if status == "SUSPENDED" {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Account is suspended. Contact support." })),
        ));
    }
    if !bcrypt::verify(&body.password, &password_hash).unwrap_or(false) {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Invalid email or password" })),
        ));
    }

    let id: String = row.get("id");
    let name: String = row.get("name");
    let organisation: String = row.get("organisation");

    let (access_token, refresh_token) =
        issue_tokens(&state, &id, &email, "organiser", Some(id.clone()), None, false)?;

    let _ = sqlx::query(
        r#"INSERT INTO refresh_tokens (id, user_id, user_role, token_hash, expires_at, created_at)
           VALUES ($1, $2, 'organiser', $3, NOW() + INTERVAL '7 days', NOW())"#,
    )
    .bind(format!("rt_{}", Uuid::new_v4().simple()))
    .bind(&id)
    .bind(hash_token(&refresh_token))
    .execute(&state.pool)
    .await;

    Ok(Json(serde_json::json!({
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "user": {
            "id": id,
            "email": email,
            "name": name,
            "organisation": organisation,
            "role": "organiser"
        }
    })))
}

pub async fn super_admin_login(
    State(state): State<AppState>,
    Json(body): Json<LoginRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let email = body.email.trim().to_lowercase();
    let row = sqlx::query(
        r#"SELECT id, email, name, password_hash FROM super_admins WHERE email = $1"#,
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("DB error: {e}") })),
        )
    })?;

    let Some(row) = row else {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Invalid email or password" })),
        ));
    };

    let password_hash: String = row.get("password_hash");
    if !bcrypt::verify(&body.password, &password_hash).unwrap_or(false) {
        return Err((
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "statusCode": 401, "message": "Invalid email or password" })),
        ));
    }

    let id: String = row.get("id");
    let name: String = row.get("name");
    let (access_token, refresh_token) =
        issue_tokens(&state, &id, &email, "super-admin", None, None, true)?;

    Ok(Json(serde_json::json!({
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "user": { "id": id, "email": email, "name": name, "role": "super-admin" }
    })))
}

pub async fn quick_onboard_attendee(
    State(state): State<AppState>,
    Json(body): Json<QuickOnboardRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let event_row = sqlx::query(
        r#"SELECT id, name, status::text AS status FROM events WHERE id = $1"#,
    )
    .bind(&body.event_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("DB error: {e}") })),
        )
    })?;

    let Some(ev) = event_row else {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "statusCode": 400, "message": "Event not found or no longer active" })),
        ));
    };
    let ev_status: String = ev.get("status");
    let ev_name: String = ev.get("name");
    if ev_status == "DELETED" {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "statusCode": 400, "message": "Event not found or no longer active" })),
        ));
    }

    let email = body.email.trim().to_lowercase();
    let new_id = format!("att_{}", Uuid::new_v4().simple());
    let interested_in = serde_json::json!(body.target_category.as_ref().map(|c| vec![c]).unwrap_or_default());

    let att_row = sqlx::query(
        r#"INSERT INTO attendees (
             id, event_id, first_name, last_name, email, phone, designation, company,
             business_type, industry, city, address, website_url, interested_in,
             consent_given, consented_at, profile_completed, profile_completed_at, last_active_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, true, NOW(), true, NOW(), NOW())
           ON CONFLICT (event_id, email) DO UPDATE SET
             first_name = EXCLUDED.first_name,
             last_name = EXCLUDED.last_name,
             phone = EXCLUDED.phone,
             designation = EXCLUDED.designation,
             company = EXCLUDED.company,
             business_type = EXCLUDED.business_type,
             industry = EXCLUDED.industry,
             city = EXCLUDED.city,
             address = EXCLUDED.address,
             website_url = EXCLUDED.website_url,
             interested_in = EXCLUDED.interested_in,
             consent_given = true,
             profile_completed = true,
             last_active_at = NOW()
           RETURNING id, first_name, last_name, email"#,
    )
    .bind(&new_id)
    .bind(&body.event_id)
    .bind(body.first_name.trim())
    .bind(body.last_name.as_deref().unwrap_or("").trim())
    .bind(&email)
    .bind(body.phone.as_deref().unwrap_or("").trim())
    .bind(body.designation.as_deref().unwrap_or("").trim())
    .bind(body.company.as_deref().unwrap_or("").trim())
    .bind(body.business_type.as_deref().unwrap_or("Business").trim())
    .bind(body.industry.as_deref().unwrap_or("").trim())
    .bind(body.city.as_deref().unwrap_or("").trim())
    .bind(body.address.as_deref().map(|s| s.trim()).filter(|s| !s.is_empty()))
    .bind(body.website_url.as_deref().map(|s| s.trim()).filter(|s| !s.is_empty()))
    .bind(interested_in)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("Upsert failed: {e}") })),
        )
    })?;

    let attendee_id: String = att_row.get("id");
    let first_name: String = att_row.get("first_name");
    let last_name: String = att_row.get("last_name");

    // Event-scoped bulk or selected connection requests
    let mut target_ids: Vec<String> = Vec::new();
    if body.connect_to_all_category.unwrap_or(false) {
        if let Some(cat) = body.target_category.as_deref().filter(|c| !c.is_empty()) {
            let pattern = format!("%{}%", cat);
            let rows = sqlx::query(
                r#"SELECT id FROM attendees
                   WHERE event_id = $1 AND id <> $2 AND is_paused = false
                     AND (industry ILIKE $3 OR designation ILIKE $3)
                   LIMIT 100"#,
            )
            .bind(&body.event_id)
            .bind(&attendee_id)
            .bind(&pattern)
            .fetch_all(&state.pool)
            .await
            .unwrap_or_default();
            target_ids = rows.into_iter().map(|r| r.get("id")).collect();
        }
    } else if let Some(selected) = body.selected_attendee_ids {
        target_ids = selected.into_iter().filter(|id| id != &attendee_id).collect();
    }

    let mut sent_count = 0_i64;
    let msg = body
        .target_category
        .as_deref()
        .map(|c| format!("Hi! I'd love to connect around {c} at {ev_name}."))
        .unwrap_or_else(|| format!("Hi! I'd love to connect at {ev_name}."));

    for receiver_id in target_ids {
        let res = sqlx::query(
            r#"INSERT INTO connection_requests (id, event_id, sender_id, receiver_id, status, message, created_at)
               VALUES ($1, $2, $3, $4, 'PENDING'::"ConnectionStatus", $5, NOW())
               ON CONFLICT (event_id, sender_id, receiver_id) DO NOTHING"#,
        )
        .bind(format!("cr_{}", Uuid::new_v4().simple()))
        .bind(&body.event_id)
        .bind(&attendee_id)
        .bind(&receiver_id)
        .bind(&msg)
        .execute(&state.pool)
        .await;
        if let Ok(r) = res {
            sent_count += r.rows_affected() as i64;
        }
    }

    let (access_token, refresh_token) = issue_tokens(
        &state,
        &attendee_id,
        &email,
        "attendee",
        None,
        Some(body.event_id.clone()),
        false,
    )?;

    let full_name = format!("{first_name} {last_name}").trim().to_string();

    Ok(Json(serde_json::json!({
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "connectionsSentCount": sent_count,
        "user": {
            "id": attendee_id,
            "email": email,
            "name": if full_name.is_empty() { email } else { full_name },
            "role": "attendee",
            "eventId": body.event_id,
            "profileCompleted": true
        }
    })))
}
