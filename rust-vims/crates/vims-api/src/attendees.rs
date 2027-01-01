use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::{get, patch, post},
    Json, Router,
};
use chrono::NaiveDateTime;
use qrcode::{render::svg, QrCode};
use serde::Deserialize;
use sqlx::Row;

use crate::{
    auth::AuthUser,
    error::{AppError, AppResult},
    security,
    state::AppState,
};
use vims_shared::generate_id;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/public/events", get(list_public_events))
        .route("/public/events/{slug}", get(get_public_event))
        .route("/qr/svg", get(generate_qr_svg))
        .route("/attendees/me", get(get_me).patch(update_me))
        .route("/attendees/me/history", get(get_my_history))
        .route("/events/{event_id}/register", post(register_for_event))
        .route("/events/{event_id}/attendees", get(list_event_attendees))
        .route("/connections", get(list_connections))
        .route("/connections/request", post(send_connection_request))
        .route("/connections/{id}/respond", patch(respond_connection_request))
        .route("/chat/{peer_id}/messages", get(list_chat_messages).post(send_chat_message))
        .route("/notifications", get(list_notifications))
}

#[derive(Deserialize, Default)]
struct PublicEventsQuery {
    search: Option<String>,
}

async fn list_public_events(
    State(state): State<AppState>,
    Query(q): Query<PublicEventsQuery>,
) -> AppResult<Json<serde_json::Value>> {
    let search = q.search.unwrap_or_default().trim().to_string();
    let like = format!("%{search}%");

    let rows = sqlx::query(
        r#"SELECT e.id, e.slug, e.name, e.description, e.start_at, e.end_at, e.venue,
                  e.status::text AS status, e.brand_primary, e.brand_secondary,
                  e.expected_count, e.registration_url,
                  o.name AS organiser_name, o.organisation AS organiser_org,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE e.status = 'PUBLISHED'
             AND e.end_at >= NOW()
             AND ($1 = '' OR e.name ILIKE $2 OR e.venue ILIKE $2 OR e.description ILIKE $2 OR o.organisation ILIKE $2)
           ORDER BY e.start_at ASC
           LIMIT 100"#,
    )
    .bind(&search)
    .bind(&like)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|row| {
            let att_count: i64 = row.get("attendee_count");
            let cap: Option<i32> = row.get("expected_count");
            let capacity = cap.filter(|&c| c > 0);
            let spots_remaining = capacity.map(|c| (c as i64 - att_count).max(0));
            let is_full = capacity.map(|c| att_count >= c as i64).unwrap_or(false);

            serde_json::json!({
                "id": row.get::<String, _>("id"),
                "slug": row.get::<String, _>("slug"),
                "name": row.get::<String, _>("name"),
                "description": row.get::<String, _>("description"),
                "startAt": row.get::<NaiveDateTime, _>("start_at"),
                "endAt": row.get::<NaiveDateTime, _>("end_at"),
                "venue": row.get::<String, _>("venue"),
                "status": row.get::<String, _>("status"),
                "brandPrimary": row.get::<String, _>("brand_primary"),
                "brandSecondary": row.get::<String, _>("brand_secondary"),
                "registrationUrl": row.get::<Option<String>, _>("registration_url"),
                "organiserName": row.get::<String, _>("organiser_name"),
                "organisation": row.get::<String, _>("organiser_org"),
                "attendeeCount": att_count,
                "capacity": capacity,
                "spotsRemaining": spots_remaining,
                "isFull": is_full,
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data, "total": data.len() })))
}

async fn get_public_event(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let row = sqlx::query(
        "SELECT e.id, e.slug, e.name, e.description, e.start_at, e.end_at, e.venue,
                e.status::text AS status, e.brand_primary, e.brand_secondary,
                e.expected_count, e.registration_url,
                o.name AS organiser_name, o.organisation AS organiser_org,
                (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count
         FROM events e
         JOIN organisers o ON o.id = e.organiser_id
         WHERE (e.slug = $1 OR e.id = $1) AND e.status = 'PUBLISHED'
         LIMIT 1",
    )
    .bind(slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let att_count: i64 = row.get("attendee_count");
    let cap: Option<i32> = row.get("expected_count");
    let capacity = cap.filter(|&c| c > 0);
    let spots_remaining = capacity.map(|c| (c as i64 - att_count).max(0));
    let is_full = capacity.map(|c| att_count >= c as i64).unwrap_or(false);

    Ok(Json(serde_json::json!({
        "id": row.get::<String, _>("id"),
        "slug": row.get::<String, _>("slug"),
        "name": row.get::<String, _>("name"),
        "description": row.get::<String, _>("description"),
        "startAt": row.get::<NaiveDateTime, _>("start_at"),
        "endAt": row.get::<NaiveDateTime, _>("end_at"),
        "venue": row.get::<String, _>("venue"),
        "status": row.get::<String, _>("status"),
        "brandPrimary": row.get::<String, _>("brand_primary"),
        "brandSecondary": row.get::<String, _>("brand_secondary"),
        "registrationUrl": row.get::<Option<String>, _>("registration_url"),
        "organiserName": row.get::<String, _>("organiser_name"),
        "organisation": row.get::<String, _>("organiser_org"),
        "attendeeCount": att_count,
        "capacity": capacity,
        "spotsRemaining": spots_remaining,
        "isFull": is_full,
    })))
}

async fn register_for_event(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id_or_slug): Path<String>,
) -> AppResult<(StatusCode, Json<serde_json::Value>)> {
    user.require_role("attendee")?;

    let ev = sqlx::query(
        r#"SELECT id, slug, name, end_at, expected_count,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = events.id) AS attendee_count
           FROM events
           WHERE (id = $1 OR slug = $1) AND status = 'PUBLISHED'
           LIMIT 1"#,
    )
    .bind(event_id_or_slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Published event not found.".into()))?;

    let event_id: String = ev.get("id");
    let event_slug: String = ev.get("slug");
    let event_name: String = ev.get("name");
    let end_at: NaiveDateTime = ev.get("end_at");
    if end_at < chrono::Utc::now().naive_utc() {
        return Err(AppError::BadRequest(
            "Registration is closed because this event has already ended.".into(),
        ));
    }

    let existing: Option<String> = sqlx::query_scalar(
        "SELECT id FROM attendees WHERE event_id = $1 AND (LOWER(email) = LOWER($2) OR ($3 <> '' AND user_id = $3)) LIMIT 1",
    )
    .bind(&event_id)
    .bind(&user.email)
    .bind(user.user_id.as_deref().unwrap_or(""))
    .fetch_optional(&state.db)
    .await?;
    if existing.is_some() {
        return Err(AppError::Conflict(
            "You are already registered for this event.".into(),
        ));
    }

    let att_count: i64 = ev.get("attendee_count");
    let capacity: Option<i32> = ev.get("expected_count");
    if let Some(cap) = capacity.filter(|&c| c > 0) {
        if att_count >= cap as i64 {
            return Err(AppError::Conflict(
                "This event has reached its maximum capacity.".into(),
            ));
        }
    }

    // Copy verified profile details from existing attendee profile (or fallback to users table)
    let source_att = sqlx::query(
        r#"SELECT user_id, first_name, last_name, email, phone, designation, company,
                  business_type, industry, city, address, website_url, linkedin_url
           FROM attendees
           WHERE id = $1 OR ($2 <> '' AND user_id = $2) OR LOWER(email) = LOWER($3)
           ORDER BY profile_completed DESC, last_active_at DESC
           LIMIT 1"#,
    )
    .bind(user.attendee_id.as_deref().unwrap_or(&user.sub))
    .bind(user.user_id.as_deref().unwrap_or(""))
    .bind(&user.email)
    .fetch_optional(&state.db)
    .await?;

    let (
        linked_user_id,
        first_name,
        last_name,
        email,
        phone,
        designation,
        company,
        business_type,
        industry,
        city,
        address,
        website_url,
        linkedin_url,
    ): (
        Option<String>,
        String,
        String,
        String,
        String,
        String,
        String,
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
    ) = if let Some(r) = source_att {
        (
            r.get::<Option<String>, _>("user_id")
                .or_else(|| user.user_id.clone()),
            r.get("first_name"),
            r.get("last_name"),
            r.get::<String, _>("email").to_lowercase(),
            r.get("phone"),
            r.get("designation"),
            r.get("company"),
            r.get("business_type"),
            r.get("industry"),
            r.get("city"),
            r.get("address"),
            r.get("website_url"),
            r.get("linkedin_url"),
        )
    } else {
        let urow = sqlx::query(
            "SELECT id, full_name, email, mobile FROM users WHERE id = $1 OR LOWER(email) = LOWER($2) LIMIT 1",
        )
        .bind(user.effective_user_id())
        .bind(&user.email)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Attendee account not found.".into()))?;
        let full_name: String = urow.get("full_name");
        let mut parts = full_name.splitn(2, ' ');
        (
            Some(urow.get("id")),
            parts.next().unwrap_or("Attendee").to_string(),
            parts.next().unwrap_or("").to_string(),
            urow.get::<String, _>("email").to_lowercase(),
            urow.get::<Option<String>, _>("mobile").unwrap_or_default(),
            String::new(),
            String::new(),
            "B2B".to_string(),
            "General".to_string(),
            String::new(),
            None,
            None,
            None,
        )
    };

    let att_id = generate_id("att_");
    sqlx::query(
        r#"INSERT INTO attendees (
            id, event_id, user_id, first_name, last_name, email, phone, designation, company,
            business_type, industry, city, address, website_url, linkedin_url,
            role, registered_at, last_active_at, is_paused, consent_given, consented_at,
            profile_completed, profile_completed_at
           ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            $10, $11, $12, $13, $14, $15,
            'ATTENDEE', NOW(), NOW(), false, true, NOW(), true, NOW()
           )"#,
    )
    .bind(&att_id)
    .bind(&event_id)
    .bind(&linked_user_id)
    .bind(&first_name)
    .bind(&last_name)
    .bind(&email)
    .bind(&phone)
    .bind(&designation)
    .bind(&company)
    .bind(&business_type)
    .bind(&industry)
    .bind(&city)
    .bind(&address)
    .bind(&website_url)
    .bind(&linkedin_url)
    .execute(&state.db)
    .await?;

    let _ = sqlx::query(
        r#"INSERT INTO notifications (id, attendee_id, event_type, title, body, is_read, related_entity_id, created_at)
           VALUES ($1, $2, 'REGISTRATION_CONFIRMED', $3, $4, false, $5, NOW())"#,
    )
    .bind(generate_id("ntf_"))
    .bind(&att_id)
    .bind(format!("Registered for {event_name}"))
    .bind("You are registered and can now browse the event community and connect with members.")
    .bind(&event_id)
    .execute(&state.db)
    .await;

    // Issue a refreshed JWT carrying the newly created attendeeId + eventId so immediate
    // post-registration profile updates, contact saves, and WebSocket joins have fresh claims.
    let now = chrono::Utc::now();
    let fresh_sub = if user.role.eq_ignore_ascii_case("attendee") {
        att_id.clone()
    } else {
        user.sub.clone()
    };
    let fresh_claims = crate::auth::JwtClaims {
        sub: fresh_sub,
        email: user.email.clone(),
        role: user.role.clone(),
        user_id: linked_user_id.clone().or_else(|| user.user_id.clone()),
        attendee_id: Some(att_id.clone()),
        event_id: Some(event_id.clone()),
        organiser_id: user.organiser_id.clone(),
        is_super_admin: user.is_super_admin,
        can_attend: true,
        can_organise: user.can_organise,
        is_admin: user.is_admin,
        exp: (now + chrono::Duration::hours(24)).timestamp() as usize,
        iat: now.timestamp() as usize,
    };
    let access_token = crate::auth::sign_claims(&state.config.jwt_secret, &fresh_claims)?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "registered": true,
            "attendeeId": att_id,
            "eventId": event_id,
            "slug": event_slug,
            "eventName": event_name,
            "accessToken": access_token,
            "message": format!("Registered for {event_name}!"),
        })),
    ))
}

#[derive(Deserialize)]
struct QrQuery {
    data: String,
}

async fn generate_qr_svg(Query(q): Query<QrQuery>) -> impl IntoResponse {
    let payload = if q.data.trim().is_empty() {
        "https://vims.events".to_string()
    } else {
        q.data.trim().to_string()
    };

    match QrCode::new(payload.as_bytes()) {
        Ok(code) => {
            let svg_xml = code
                .render::<svg::Color>()
                .min_dimensions(240, 240)
                .dark_color(svg::Color("#0E1F3D"))
                .light_color(svg::Color("#FFFFFF"))
                .build();
            (
                StatusCode::OK,
                [(header::CONTENT_TYPE, "image/svg+xml; charset=utf-8")],
                svg_xml,
            )
                .into_response()
        }
        Err(_) => (StatusCode::BAD_REQUEST, "Could not encode QR").into_response(),
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct GetMeQuery {
    #[serde(default)]
    event_id: Option<String>,
}

async fn get_me(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<GetMeQuery>,
) -> AppResult<Json<serde_json::Value>> {
    let lookup_id = user.attendee_id.as_deref().unwrap_or(&user.sub);
    let requested_ev = q
        .event_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let row = if let Some(target_ev) = requested_ev {
        let verified_att_id =
            crate::security::resolve_my_attendee_for_event(&state.db, &user, target_ev)
                .await?
                .ok_or_else(|| {
                    AppError::Forbidden("You are not registered for this event.".into())
                })?;
        sqlx::query(
            "SELECT a.id, a.event_id, a.first_name, a.last_name, a.email, a.phone, a.designation,
                    a.company, a.industry, a.city, a.address, a.website_url, a.linkedin_url,
                    a.is_paused, a.profile_completed, a.profile_view_count, a.card_share_count, a.qr_scan_count,
                    e.name AS event_name, e.slug AS event_slug, e.venue AS event_venue, e.start_at, e.end_at
             FROM attendees a
             JOIN events e ON e.id = a.event_id
             WHERE a.id = $1
             LIMIT 1",
        )
        .bind(&verified_att_id)
        .fetch_optional(&state.db)
        .await?
    } else {
        sqlx::query(
            "SELECT a.id, a.event_id, a.first_name, a.last_name, a.email, a.phone, a.designation,
                    a.company, a.industry, a.city, a.address, a.website_url, a.linkedin_url,
                    a.is_paused, a.profile_completed, a.profile_view_count, a.card_share_count, a.qr_scan_count,
                    e.name AS event_name, e.slug AS event_slug, e.venue AS event_venue, e.start_at, e.end_at
             FROM attendees a
             JOIN events e ON e.id = a.event_id
             WHERE a.id = $1
                OR ($2 <> '' AND a.user_id = $2)
                OR ($3 <> '' AND LOWER(a.email) = LOWER($3))
             ORDER BY CASE WHEN a.id = $1 THEN 0 WHEN ($4 <> '' AND a.event_id = $4) THEN 1 ELSE 2 END, a.last_active_at DESC
             LIMIT 1",
        )
        .bind(lookup_id)
        .bind(user.user_id.as_deref().unwrap_or(""))
        .bind(user.email.trim())
        .bind(user.event_id.as_deref().unwrap_or(""))
        .fetch_optional(&state.db)
        .await?
    };

    if let Some(row) = row {
        return Ok(Json(serde_json::json!({
            "id": row.get::<String, _>("id"),
            "eventId": row.get::<String, _>("event_id"),
            "firstName": row.get::<String, _>("first_name"),
            "lastName": row.get::<String, _>("last_name"),
            "email": row.get::<String, _>("email"),
            "phone": row.get::<String, _>("phone"),
            "designation": row.get::<String, _>("designation"),
            "company": row.get::<String, _>("company"),
            "industry": row.get::<String, _>("industry"),
            "city": row.get::<String, _>("city"),
            "address": row.get::<Option<String>, _>("address").unwrap_or_default(),
            "websiteUrl": row.get::<Option<String>, _>("website_url").unwrap_or_default(),
            "linkedinUrl": row.get::<Option<String>, _>("linkedin_url").unwrap_or_default(),
            "isPaused": row.get::<bool, _>("is_paused"),
            "profileCompleted": row.get::<bool, _>("profile_completed"),
            "stats": {
                "profileViews": row.get::<i32, _>("profile_view_count"),
                "cardShares": row.get::<i32, _>("card_share_count"),
                "qrScans": row.get::<i32, _>("qr_scan_count"),
            },
            "event": {
                "id": row.get::<String, _>("event_id"),
                "name": row.get::<String, _>("event_name"),
                "slug": row.get::<String, _>("event_slug"),
                "venue": row.get::<String, _>("event_venue"),
                "startAt": row.get::<NaiveDateTime, _>("start_at"),
                "endAt": row.get::<NaiveDateTime, _>("end_at"),
            }
        })));
    }

    // Fallback for eventless unified account (newly registered user who hasn't joined an event yet)
    let urow = sqlx::query(
        "SELECT id, full_name, email, mobile FROM users WHERE id = $1 OR LOWER(email) = LOWER($2) LIMIT 1",
    )
    .bind(user.effective_user_id())
    .bind(&user.email)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Profile not found".into()))?;

    let full_name: String = urow.get("full_name");
    let mut parts = full_name.splitn(2, ' ');
    let first = parts.next().unwrap_or("").to_string();
    let last = parts.next().unwrap_or("").to_string();

    Ok(Json(serde_json::json!({
        "id": urow.get::<String, _>("id"),
        "eventId": null,
        "firstName": first,
        "lastName": last,
        "email": urow.get::<String, _>("email"),
        "phone": urow.get::<Option<String>, _>("mobile").unwrap_or_default(),
        "designation": "",
        "company": "",
        "industry": "",
        "city": "",
        "address": "",
        "websiteUrl": "",
        "linkedinUrl": "",
        "isPaused": false,
        "profileCompleted": false,
        "stats": { "profileViews": 0, "cardShares": 0, "qrScans": 0 },
        "event": null,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateMeReq {
    #[serde(default)]
    event_id: Option<String>,
    first_name: Option<String>,
    last_name: Option<String>,
    phone: Option<String>,
    company: Option<String>,
    designation: Option<String>,
    industry: Option<String>,
    city: Option<String>,
    address: Option<String>,
    website_url: Option<String>,
    linkedin_url: Option<String>,
    is_paused: Option<bool>,
    #[serde(default)]
    connect_all: Option<bool>,
    #[serde(default)]
    connect_category: Option<String>,
}

async fn update_me(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<UpdateMeReq>,
) -> AppResult<Json<serde_json::Value>> {
    // Resolve the target attendee record strictly via server-side ownership.
    // Client-supplied attendeeId is never accepted; optional eventId is validated against membership.
    let lookup_id = user.attendee_id.as_deref().unwrap_or(&user.sub);
    let requested_ev = req
        .event_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let resolved_att: Option<(String, String)> = if let Some(target_ev) = requested_ev {
        let verified_att_id =
            crate::security::resolve_my_attendee_for_event(&state.db, &user, target_ev)
                .await?
                .ok_or_else(|| {
                    AppError::Forbidden("You are not registered for this event.".into())
                })?;
        Some((verified_att_id, target_ev.to_string()))
    } else {
        sqlx::query(
            "SELECT id, event_id FROM attendees
             WHERE id = $1
                OR ($2 <> '' AND user_id = $2)
                OR ($3 <> '' AND LOWER(email) = LOWER($3))
             ORDER BY CASE WHEN id = $1 THEN 0 WHEN ($4 <> '' AND event_id = $4) THEN 1 ELSE 2 END, last_active_at DESC
             LIMIT 1",
        )
        .bind(lookup_id)
        .bind(user.user_id.as_deref().unwrap_or(""))
        .bind(user.email.trim())
        .bind(user.event_id.as_deref().unwrap_or(""))
        .fetch_optional(&state.db)
        .await?
        .map(|r| (r.get::<String, _>("id"), r.get::<String, _>("event_id")))
    };

    let has_business_fields = req.company.is_some()
        || req.designation.is_some()
        || req.industry.is_some()
        || req.city.is_some()
        || req.address.is_some()
        || req.website_url.is_some()
        || req.linkedin_url.is_some()
        || req.is_paused.is_some();

    let new_name = match (&req.first_name, &req.last_name) {
        (Some(f), Some(l)) => Some(format!("{f} {l}").trim().to_string()),
        (Some(f), None) => Some(f.trim().to_string()),
        _ => None,
    };

    let (resolved_att_id, resolved_ev_id) = if let Some((att_id, ev_id)) = resolved_att {
        let updated = sqlx::query(
            "UPDATE attendees SET
                first_name = COALESCE($1, first_name),
                last_name = COALESCE($2, last_name),
                phone = COALESCE($3, phone),
                company = COALESCE($4, company),
                designation = COALESCE($5, designation),
                industry = COALESCE($6, industry),
                city = COALESCE($7, city),
                address = COALESCE($8, address),
                website_url = COALESCE($9, website_url),
                linkedin_url = COALESCE($10, linkedin_url),
                is_paused = COALESCE($11, is_paused),
                profile_completed = true,
                profile_completed_at = COALESCE(profile_completed_at, NOW()),
                last_active_at = NOW()
             WHERE id = $12",
        )
        .bind(&req.first_name)
        .bind(&req.last_name)
        .bind(&req.phone)
        .bind(&req.company)
        .bind(&req.designation)
        .bind(&req.industry)
        .bind(&req.city)
        .bind(&req.address)
        .bind(&req.website_url)
        .bind(&req.linkedin_url)
        .bind(req.is_paused)
        .bind(&att_id)
        .execute(&state.db)
        .await?;

        if updated.rows_affected() == 0 {
            return Err(AppError::NotFound(
                "Attendee profile record could not be updated.".into(),
            ));
        }

        if new_name.is_some() || req.phone.is_some() {
            let _ = sqlx::query(
                "UPDATE users SET full_name = COALESCE($1, full_name), mobile = COALESCE($2, mobile), updated_at = NOW()
                 WHERE id = $3 OR ($4 <> '' AND LOWER(email) = LOWER($4))",
            )
            .bind(&new_name)
            .bind(&req.phone)
            .bind(user.effective_user_id())
            .bind(user.email.trim())
            .execute(&state.db)
            .await;
        }

        (Some(att_id), Some(ev_id))
    } else {
        if has_business_fields {
            return Err(AppError::BadRequest(
                "Join an event first to save attendee business details.".into(),
            ));
        }
        let user_updated = sqlx::query(
            "UPDATE users SET full_name = COALESCE($1, full_name), mobile = COALESCE($2, mobile), updated_at = NOW()
             WHERE id = $3 OR ($4 <> '' AND LOWER(email) = LOWER($4))",
        )
        .bind(&new_name)
        .bind(&req.phone)
        .bind(user.effective_user_id())
        .bind(user.email.trim())
        .execute(&state.db)
        .await?;

        if user_updated.rows_affected() == 0 {
            return Err(AppError::NotFound("Profile not found.".into()));
        }
        (None, None)
    };

    let mut auto_connected = 0usize;
    if let (Some(att_id), Some(ev_id)) = (resolved_att_id.as_deref(), resolved_ev_id.as_deref()) {
        let connect_all = req.connect_all.unwrap_or(false);
        let target_cat = req
            .connect_category
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        if connect_all || target_cat.is_some() {
            let peers: Vec<String> = if connect_all {
                sqlx::query_scalar(
                    "SELECT id FROM attendees WHERE event_id = $1 AND id <> $2 LIMIT 50",
                )
                .bind(ev_id)
                .bind(att_id)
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
                .bind(ev_id)
                .bind(att_id)
                .bind(&pattern)
                .fetch_all(&state.db)
                .await
                .unwrap_or_default()
            };

            for peer_id in peers {
                let res = sqlx::query(
                    "INSERT INTO connection_requests (id, event_id, sender_id, receiver_id, status, created_at)
                     VALUES ($1, $2, $3, $4, 'PENDING', NOW())
                     ON CONFLICT (event_id, sender_id, receiver_id) DO NOTHING",
                )
                .bind(generate_id("cr_"))
                .bind(ev_id)
                .bind(att_id)
                .bind(&peer_id)
                .execute(&state.db)
                .await;
                if let Ok(r) = res {
                    auto_connected += r.rows_affected() as usize;
                }
            }
        }
    }

    Ok(Json(serde_json::json!({
        "updated": true,
        "attendeeId": resolved_att_id,
        "eventId": resolved_ev_id,
        "autoConnected": auto_connected
    })))
}

async fn get_my_history(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;

    let rows = sqlx::query(
        "SELECT a.id AS attendee_id, a.event_id, a.profile_view_count, a.card_share_count, a.qr_scan_count,
                e.name AS event_name, e.slug, e.venue, e.start_at, e.end_at, e.status::text AS status,
                (SELECT COUNT(*) FROM attendees a2 WHERE a2.event_id = e.id) AS member_count
         FROM attendees a
         JOIN events e ON e.id = a.event_id
         WHERE LOWER(a.email) = LOWER($1)
         ORDER BY e.start_at DESC",
    )
    .bind(&user.email)
    .fetch_all(&state.db)
    .await?;

    let current_event_id = user.event_id.clone().unwrap_or_default();
    let mut events = Vec::new();
    let mut att_ids = Vec::new();
    let mut total_views: i64 = 0;
    let mut total_shares: i64 = 0;
    let mut total_scans: i64 = 0;
    let mut past_count: usize = 0;

    for r in &rows {
        let eid: String = r.get("event_id");
        let aid: String = r.get("attendee_id");
        let is_live = eid == current_event_id;
        if !is_live {
            past_count += 1;
        }
        att_ids.push(aid);
        total_views += r.get::<i32, _>("profile_view_count") as i64;
        total_shares += r.get::<i32, _>("card_share_count") as i64;
        total_scans += r.get::<i32, _>("qr_scan_count") as i64;

        events.push(serde_json::json!({
            "eventId": eid,
            "name": r.get::<String, _>("event_name"),
            "slug": r.get::<String, _>("slug"),
            "venue": r.get::<String, _>("venue"),
            "startAt": r.get::<NaiveDateTime, _>("start_at"),
            "endAt": r.get::<NaiveDateTime, _>("end_at"),
            "status": r.get::<String, _>("status"),
            "isLive": is_live,
            "memberCount": r.get::<i64, _>("member_count"),
        }));
    }

    let conn_rows = sqlx::query(
        "SELECT cr.id, cr.event_id, cr.status::text AS status, e.name AS event_name,
                CASE WHEN cr.sender_id = ANY($1) THEN r_att.id ELSE s_att.id END AS peer_id,
                CASE WHEN cr.sender_id = ANY($1) THEN r_att.first_name ELSE s_att.first_name END AS first_name,
                CASE WHEN cr.sender_id = ANY($1) THEN r_att.last_name ELSE s_att.last_name END AS last_name,
                CASE WHEN cr.sender_id = ANY($1) THEN r_att.company ELSE s_att.company END AS company,
                CASE WHEN cr.sender_id = ANY($1) THEN r_att.designation ELSE s_att.designation END AS designation,
                CASE WHEN cr.sender_id = ANY($1) THEN r_att.phone ELSE s_att.phone END AS phone,
                CASE WHEN cr.sender_id = ANY($1) THEN r_att.email ELSE s_att.email END AS email,
                CASE WHEN cr.sender_id = ANY($1) THEN r_att.city ELSE s_att.city END AS city
         FROM connection_requests cr
         JOIN events e ON e.id = cr.event_id
         JOIN attendees s_att ON s_att.id = cr.sender_id
         JOIN attendees r_att ON r_att.id = cr.receiver_id
         WHERE (cr.sender_id = ANY($1) OR cr.receiver_id = ANY($1))
           AND cr.status = 'ACCEPTED'
         ORDER BY cr.created_at DESC",
    )
    .bind(&att_ids)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let connections: Vec<serde_json::Value> = conn_rows
        .iter()
        .map(|c| {
            let eid: String = c.get("event_id");
            serde_json::json!({
                "connectionId": c.get::<String, _>("id"),
                "eventId": eid,
                "eventName": c.get::<String, _>("event_name"),
                "isLiveEvent": eid == current_event_id,
                "peerId": c.get::<String, _>("peer_id"),
                "fullName": format!("{} {}", c.get::<String, _>("first_name"), c.get::<String, _>("last_name")).trim().to_string(),
                "company": c.get::<String, _>("company"),
                "designation": c.get::<String, _>("designation"),
                "phone": c.get::<String, _>("phone"),
                "email": c.get::<String, _>("email"),
                "city": c.get::<String, _>("city"),
            })
        })
        .collect();

    let announcements = sqlx::query(
        "SELECT id, title, body, sent_at FROM announcements
         WHERE event_id = $1 ORDER BY sent_at DESC LIMIT 6",
    )
    .bind(&current_event_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|a| {
        serde_json::json!({
            "id": a.get::<String, _>("id"),
            "title": a.get::<String, _>("title"),
            "body": a.get::<String, _>("body"),
            "sentAt": a.get::<NaiveDateTime, _>("sent_at"),
        })
    })
    .collect::<Vec<_>>();

    Ok(Json(serde_json::json!({
        "isReturningUser": past_count > 0,
        "lifetimeStats": {
            "totalEvents": events.len(),
            "pastEvents": past_count,
            "totalConnections": connections.len(),
            "totalProfileViews": total_views,
            "totalCardShares": total_shares,
            "totalQrScans": total_scans,
        },
        "events": events,
        "connections": connections,
        "liveAnnouncements": announcements,
    })))
}

#[derive(Deserialize)]
struct SearchQuery {
    q: Option<String>,
}

async fn list_event_attendees(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
    Query(query): Query<SearchQuery>,
) -> AppResult<Json<serde_json::Value>> {
    if !security::is_member_of_event(&state.db, &user, &event_id).await? {
        return Err(AppError::Forbidden(
            "Only verified attendees of this event can view its member directory.".into(),
        ));
    }

    let me_id = security::resolve_my_attendee_for_event(&state.db, &user, &event_id)
        .await?
        .unwrap_or_else(|| user.attendee_id.clone().unwrap_or_else(|| user.sub.clone()));
    let is_privileged = user.is_admin
        || user.is_super_admin
        || user.role.eq_ignore_ascii_case("super-admin")
        || security::assert_owns_event(&state.db, &user, &event_id)
            .await
            .is_ok();

    let search = format!("%{}%", query.q.unwrap_or_default().trim().to_lowercase());
    let rows = sqlx::query(
        "SELECT a.id, a.first_name, a.last_name, a.company, a.designation, a.industry, a.city, a.phone, a.email,
                (SELECT cr.status::text FROM connection_requests cr
                 WHERE cr.event_id = a.event_id
                   AND ((cr.sender_id = $2 AND cr.receiver_id = a.id) OR (cr.sender_id = a.id AND cr.receiver_id = $2))
                 ORDER BY CASE WHEN cr.status = 'ACCEPTED' THEN 0 ELSE 1 END, cr.created_at DESC
                 LIMIT 1) AS conn_status
         FROM attendees a
         WHERE a.event_id = $1 AND a.id <> $2 AND a.is_paused = false
           AND (LOWER(a.first_name || ' ' || a.last_name) LIKE $3 OR LOWER(a.company) LIKE $3 OR LOWER(a.designation) LIKE $3)
         ORDER BY a.profile_completed DESC, a.registered_at DESC
         LIMIT 100",
    )
    .bind(&event_id)
    .bind(&me_id)
    .bind(&search)
    .fetch_all(&state.db)
    .await?;

    let members: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let status = r
                .get::<Option<String>, _>("conn_status")
                .unwrap_or_else(|| "NONE".into());
            let unlocked = is_privileged || status == "ACCEPTED";
            if unlocked {
                serde_json::json!({
                    "id": r.get::<String, _>("id"),
                    "fullName": format!("{} {}", r.get::<String, _>("first_name"), r.get::<String, _>("last_name")).trim().to_string(),
                    "company": r.get::<String, _>("company"),
                    "designation": r.get::<String, _>("designation"),
                    "industry": r.get::<String, _>("industry"),
                    "city": r.get::<String, _>("city"),
                    "phone": r.get::<String, _>("phone"),
                    "email": r.get::<String, _>("email"),
                    "connectionStatus": status,
                })
            } else {
                // Privacy enforcement: BEFORE acceptance expose ONLY Name, Company, Designation
                serde_json::json!({
                    "id": r.get::<String, _>("id"),
                    "fullName": format!("{} {}", r.get::<String, _>("first_name"), r.get::<String, _>("last_name")).trim().to_string(),
                    "company": r.get::<String, _>("company"),
                    "designation": r.get::<String, _>("designation"),
                    "connectionStatus": status,
                })
            }
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": members, "total": members.len() })))
}

async fn list_connections(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let att_ids: Vec<String> = sqlx::query_scalar("SELECT id FROM attendees WHERE LOWER(email) = LOWER($1)")
        .bind(&user.email)
        .fetch_all(&state.db)
        .await?;

    let rows = sqlx::query(
        "SELECT cr.id, cr.event_id, cr.sender_id, cr.receiver_id, cr.status::text AS status, cr.created_at,
                e.name AS event_name,
                CASE WHEN cr.sender_id = ANY($1) THEN r.id ELSE s.id END AS peer_id,
                CASE WHEN cr.sender_id = ANY($1) THEN r.first_name ELSE s.first_name END AS first_name,
                CASE WHEN cr.sender_id = ANY($1) THEN r.last_name ELSE s.last_name END AS last_name,
                CASE WHEN cr.sender_id = ANY($1) THEN r.company ELSE s.company END AS company,
                CASE WHEN cr.sender_id = ANY($1) THEN r.designation ELSE s.designation END AS designation,
                CASE WHEN cr.sender_id = ANY($1) THEN r.phone ELSE s.phone END AS phone,
                CASE WHEN cr.sender_id = ANY($1) THEN r.email ELSE s.email END AS email,
                CASE WHEN cr.sender_id = ANY($1) THEN r.city ELSE s.city END AS city,
                CASE WHEN cr.sender_id = ANY($1) THEN r.industry ELSE s.industry END AS industry,
                CASE WHEN cr.sender_id = ANY($1) THEN r.address ELSE s.address END AS address,
                CASE WHEN cr.sender_id = ANY($1) THEN r.website_url ELSE s.website_url END AS website_url,
                CASE WHEN cr.sender_id = ANY($1) THEN r.linkedin_url ELSE s.linkedin_url END AS linkedin_url,
                (cr.receiver_id = ANY($1)) AS is_incoming
         FROM connection_requests cr
         JOIN events e ON e.id = cr.event_id
         JOIN attendees s ON s.id = cr.sender_id
         JOIN attendees r ON r.id = cr.receiver_id
         WHERE cr.sender_id = ANY($1) OR cr.receiver_id = ANY($1)
         ORDER BY cr.created_at DESC",
    )
    .bind(&att_ids)
    .fetch_all(&state.db)
    .await?;

    let current_event_id = user.event_id.clone().unwrap_or_default();
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let st: String = r.get("status");
            let unlocked = st == "ACCEPTED";
            let eid: String = r.get("event_id");
            if unlocked {
                serde_json::json!({
                    "id": r.get::<String, _>("id"),
                    "eventId": eid,
                    "eventName": r.get::<String, _>("event_name"),
                    "isLiveEvent": eid == current_event_id,
                    "status": st,
                    "isIncoming": r.get::<bool, _>("is_incoming"),
                    "peerId": r.get::<String, _>("peer_id"),
                    "fullName": format!("{} {}", r.get::<String, _>("first_name"), r.get::<String, _>("last_name")).trim().to_string(),
                    "company": r.get::<String, _>("company"),
                    "designation": r.get::<String, _>("designation"),
                    "phone": r.get::<String, _>("phone"),
                    "email": r.get::<String, _>("email"),
                    "city": r.get::<String, _>("city"),
                    "industry": r.get::<String, _>("industry"),
                    "address": r.get::<Option<String>, _>("address").unwrap_or_default(),
                    "websiteUrl": r.get::<Option<String>, _>("website_url").unwrap_or_default(),
                    "linkedinUrl": r.get::<Option<String>, _>("linkedin_url").unwrap_or_default(),
                })
            } else {
                // Privacy enforcement: BEFORE acceptance (PENDING/DECLINED/WITHDRAWN) expose ONLY Name, Company, Designation
                serde_json::json!({
                    "id": r.get::<String, _>("id"),
                    "eventId": eid,
                    "eventName": r.get::<String, _>("event_name"),
                    "isLiveEvent": eid == current_event_id,
                    "status": st,
                    "isIncoming": r.get::<bool, _>("is_incoming"),
                    "peerId": r.get::<String, _>("peer_id"),
                    "fullName": format!("{} {}", r.get::<String, _>("first_name"), r.get::<String, _>("last_name")).trim().to_string(),
                    "company": r.get::<String, _>("company"),
                    "designation": r.get::<String, _>("designation"),
                })
            }
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": items })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConnectReq {
    receiver_id: String,
    event_id: Option<String>,
}

async fn send_connection_request(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<ConnectReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let event_id = req
        .event_id
        .or(user.event_id.clone())
        .ok_or_else(|| AppError::BadRequest("eventId is required".into()))?;
    let me_id = security::resolve_my_attendee_for_event(&state.db, &user, &event_id)
        .await?
        .ok_or_else(|| {
            AppError::Forbidden("You must be registered in this event to send connection requests.".into())
        })?;
    let receiver_id = req.receiver_id.trim();
    if receiver_id.is_empty() || receiver_id == me_id {
        return Err(AppError::BadRequest("Invalid receiver for connection request.".into()));
    }
    let receiver_exists: Option<String> = sqlx::query_scalar(
        "SELECT id FROM attendees WHERE id = $1 AND event_id = $2 LIMIT 1",
    )
    .bind(receiver_id)
    .bind(&event_id)
    .fetch_optional(&state.db)
    .await?;
    if receiver_exists.is_none() {
        return Err(AppError::NotFound("Target attendee not found in this event.".into()));
    }

    let already_connected: Option<String> = sqlx::query_scalar(
        "SELECT id FROM connection_requests
         WHERE event_id = $1 AND status = 'ACCEPTED'
           AND ((sender_id = $2 AND receiver_id = $3) OR (sender_id = $3 AND receiver_id = $2))
         LIMIT 1",
    )
    .bind(&event_id)
    .bind(&me_id)
    .bind(receiver_id)
    .fetch_optional(&state.db)
    .await?;
    if already_connected.is_some() {
        return Err(AppError::Conflict("Already connected with this attendee.".into()));
    }

    let id = generate_id("conn_");
    sqlx::query(
        "INSERT INTO connection_requests (id, event_id, sender_id, receiver_id, status, created_at)
         VALUES ($1, $2, $3, $4, 'PENDING', NOW())
         ON CONFLICT (event_id, sender_id, receiver_id) DO NOTHING",
    )
    .bind(&id)
    .bind(&event_id)
    .bind(&me_id)
    .bind(receiver_id)
    .execute(&state.db)
    .await?;

    state.broadcast_event(serde_json::json!({
        "channel": format!("user:{receiver_id}"),
        "event": "connection:request",
        "payload": { "id": id, "eventId": event_id, "senderId": me_id, "receiverId": receiver_id }
    }));

    Ok(Json(serde_json::json!({ "sent": true, "id": id })))
}

#[derive(Deserialize)]
struct RespondReq {
    action: String, // "accept" | "decline" | "withdraw"
}

async fn respond_connection_request(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<RespondReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let action = req.action.trim().to_lowercase();
    let next_status = match action.as_str() {
        "accept" => "ACCEPTED",
        "decline" | "reject" => "DECLINED",
        "withdraw" | "cancel" => "WITHDRAWN",
        _ => return Err(AppError::BadRequest("Invalid connection action".into())),
    };

    let row = sqlx::query(
        "SELECT sender_id, receiver_id, status::text AS status FROM connection_requests WHERE id = $1 LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Connection request not found".into()))?;

    let sender_id: String = row.get("sender_id");
    let receiver_id: String = row.get("receiver_id");
    let current_status: String = row.get("status");

    if current_status != "PENDING" {
        return Err(AppError::BadRequest(format!(
            "Connection request is already {}.",
            current_status.to_lowercase()
        )));
    }

    let my_ids = security::resolve_my_attendee_ids(&state.db, &user).await?;
    if next_status == "WITHDRAWN" {
        if !my_ids.iter().any(|mid| mid == &sender_id) {
            return Err(AppError::Forbidden(
                "Only the sender can withdraw a pending connection request.".into(),
            ));
        }
    } else if !my_ids.iter().any(|mid| mid == &receiver_id) {
        return Err(AppError::Forbidden(
            "Only the recipient of a connection request can accept or decline it.".into(),
        ));
    }

    sqlx::query(
        "UPDATE connection_requests SET status = $1::\"ConnectionStatus\", responded_at = NOW() WHERE id = $2",
    )
    .bind(next_status)
    .bind(&id)
    .execute(&state.db)
    .await?;

    state.broadcast_event(serde_json::json!({
        "channel": format!("user:{sender_id}"),
        "event": "connection:updated",
        "payload": { "id": id, "status": next_status }
    }));

    Ok(Json(serde_json::json!({ "id": id, "status": next_status })))
}

async fn list_chat_messages(
    State(state): State<AppState>,
    user: AuthUser,
    Path(peer_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let my_ids = security::resolve_my_attendee_ids(&state.db, &user).await?;
    if !security::are_attendees_connected(&state.db, &my_ids, &peer_id).await? {
        return Err(AppError::Forbidden(
            "Private chat is only available after a connection request has been accepted.".into(),
        ));
    }

    let conv_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM conversations
         WHERE (participant_a_id = ANY($1) AND participant_b_id = $2)
            OR (participant_a_id = $2 AND participant_b_id = ANY($1))
         ORDER BY last_message_at DESC
         LIMIT 1",
    )
    .bind(&my_ids)
    .bind(&peer_id)
    .fetch_optional(&state.db)
    .await?;

    let Some(cid) = conv_id else {
        return Ok(Json(serde_json::json!({ "messages": [] })));
    };

    let msgs = sqlx::query(
        "SELECT id, sender_id, body, created_at FROM chat_messages
         WHERE conversation_id = $1 ORDER BY created_at ASC LIMIT 100",
    )
    .bind(&cid)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .map(|m| {
        let sid: String = m.get("sender_id");
        serde_json::json!({
            "id": m.get::<String, _>("id"),
            "senderId": sid,
            "isMe": my_ids.iter().any(|mid| mid == &sid),
            "body": m.get::<String, _>("body"),
            "createdAt": m.get::<NaiveDateTime, _>("created_at"),
        })
    })
    .collect::<Vec<_>>();

    Ok(Json(serde_json::json!({ "conversationId": cid, "messages": msgs })))
}

#[derive(Deserialize)]
struct SendMsgReq {
    body: String,
}

async fn send_chat_message(
    State(state): State<AppState>,
    user: AuthUser,
    Path(peer_id): Path<String>,
    Json(req): Json<SendMsgReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let text = req.body.trim();
    if text.is_empty() {
        return Err(AppError::BadRequest("Message body is required".into()));
    }
    if text.chars().count() > 2000 {
        return Err(AppError::BadRequest("Message must be 2000 characters or fewer.".into()));
    }

    let my_ids = security::resolve_my_attendee_ids(&state.db, &user).await?;
    if !security::are_attendees_connected(&state.db, &my_ids, &peer_id).await? {
        return Err(AppError::Forbidden(
            "Private chat is only available after a connection request has been accepted.".into(),
        ));
    }

    // Resolve the accepted connection's event_id and caller's matching attendee_id
    let conn_row = sqlx::query(
        "SELECT event_id, CASE WHEN sender_id = ANY($1) THEN sender_id ELSE receiver_id END AS me_id
         FROM connection_requests
         WHERE status = 'ACCEPTED'
           AND ((sender_id = ANY($1) AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = ANY($1)))
         LIMIT 1",
    )
    .bind(&my_ids)
    .bind(&peer_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::Forbidden("Accepted connection required to send messages.".into()))?;

    let event_id: String = conn_row.get("event_id");
    let me_id: String = conn_row.get("me_id");

    let (a, b) = if me_id < peer_id {
        (me_id.clone(), peer_id.clone())
    } else {
        (peer_id.clone(), me_id.clone())
    };

    let conv_id: String = match sqlx::query_scalar(
        "SELECT id FROM conversations
         WHERE (participant_a_id = $1 AND participant_b_id = $2)
            OR (participant_a_id = $2 AND participant_b_id = $1)
         LIMIT 1",
    )
    .bind(&a)
    .bind(&b)
    .fetch_optional(&state.db)
    .await?
    {
        Some(existing) => existing,
        None => {
            let new_cid = generate_id("conv_");
            sqlx::query(
                "INSERT INTO conversations (id, event_id, participant_a_id, participant_b_id, last_message_at, created_at)
                 VALUES ($1, $2, $3, $4, NOW(), NOW())",
            )
            .bind(&new_cid)
            .bind(&event_id)
            .bind(&a)
            .bind(&b)
            .execute(&state.db)
            .await?;
            new_cid
        }
    };

    let msg_id = generate_id("msg_");
    sqlx::query(
        "INSERT INTO chat_messages (id, conversation_id, sender_id, body, created_at)
         VALUES ($1, $2, $3, $4, NOW())",
    )
    .bind(&msg_id)
    .bind(&conv_id)
    .bind(&me_id)
    .bind(text)
    .execute(&state.db)
    .await?;

    let _ = sqlx::query("UPDATE conversations SET last_message_at = NOW() WHERE id = $1")
        .bind(&conv_id)
        .execute(&state.db)
        .await;

    state.broadcast_event(serde_json::json!({
        "channel": format!("user:{peer_id}"),
        "event": "chat:message",
        "type": "chat_message",
        "payload": {
            "id": msg_id,
            "conversationId": conv_id,
            "eventId": event_id,
            "senderId": me_id,
            "receiverId": peer_id,
            "body": text,
        }
    }));

    Ok(Json(serde_json::json!({ "id": msg_id, "conversationId": conv_id, "body": text })))
}

async fn list_notifications(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let my_ids: Vec<String> = sqlx::query_scalar(
        "SELECT id FROM attendees WHERE id = $1 OR user_id = $2 OR LOWER(email) = LOWER($3)",
    )
    .bind(user.attendee_id.as_deref().unwrap_or(&user.sub))
    .bind(user.effective_user_id())
    .bind(&user.email)
    .fetch_all(&state.db)
    .await
    .unwrap_or_else(|_| vec![user.sub.clone()]);

    let mut rows: Vec<serde_json::Value> = sqlx::query(
        r#"SELECT id, event_type, title, body, is_read, related_entity_id, created_at
           FROM notifications
           WHERE attendee_id = ANY($1)
           ORDER BY created_at DESC LIMIT 40"#,
    )
    .bind(&my_ids)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|r| {
        serde_json::json!({
            "id": r.get::<String, _>("id"),
            "eventType": r.get::<String, _>("event_type"),
            "title": r.get::<String, _>("title"),
            "body": r.get::<String, _>("body"),
            "isRead": r.get::<bool, _>("is_read"),
            "relatedEntityId": r.get::<Option<String>, _>("related_entity_id"),
            "createdAt": r.get::<NaiveDateTime, _>("created_at"),
        })
    })
    .collect();

    if rows.is_empty() {
        let event_id = user.event_id.clone().unwrap_or_default();
        if !event_id.is_empty() {
            rows = sqlx::query(
                "SELECT id, title, body, sent_at FROM announcements
                 WHERE event_id = $1 ORDER BY sent_at DESC LIMIT 20",
            )
            .bind(&event_id)
            .fetch_all(&state.db)
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|r| {
                serde_json::json!({
                    "id": r.get::<String, _>("id"),
                    "eventType": "ANNOUNCEMENT",
                    "title": r.get::<String, _>("title"),
                    "body": r.get::<String, _>("body"),
                    "isRead": false,
                    "relatedEntityId": event_id,
                    "createdAt": r.get::<NaiveDateTime, _>("sent_at"),
                })
            })
            .collect();
        }
    }

    let unread_count = rows
        .iter()
        .filter(|n| n.get("isRead").and_then(|v| v.as_bool()) == Some(false))
        .count();

    Ok(Json(serde_json::json!({
        "data": rows,
        "unreadCount": unread_count,
    })))
}
