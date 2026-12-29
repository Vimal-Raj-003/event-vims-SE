use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use sqlx::Row;
use uuid::Uuid;

use crate::{
    realtime::{emit_live, require_organiser},
    AppState,
};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateEventBody {
    pub name: String,
    pub description: String,
    pub start_at: String,
    pub end_at: String,
    pub venue: String,
    pub venue_map_url: Option<String>,
    pub expected_count: Option<i32>,
    pub brand_primary: Option<String>,
    pub brand_secondary: Option<String>,
}

pub async fn create_event_request(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<CreateEventBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), (StatusCode, Json<serde_json::Value>)> {
    let claims = require_organiser(&headers, &state.jwt_secret)?;
    let organiser_id = claims.organiser_id.unwrap_or(claims.sub);

    let start_at = DateTime::parse_from_rfc3339(&body.start_at)
        .map(|d| d.with_timezone(&Utc))
        .map_err(|_| {
            (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "statusCode": 400, "message": "Invalid startAt ISO timestamp" })),
            )
        })?;
    let end_at = DateTime::parse_from_rfc3339(&body.end_at)
        .map(|d| d.with_timezone(&Utc))
        .map_err(|_| {
            (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "statusCode": 400, "message": "Invalid endAt ISO timestamp" })),
            )
        })?;

    let id = format!("evt_{}", Uuid::new_v4().simple());
    let short_hash = Uuid::new_v4().simple().to_string()[..8].to_string();
    let pending_slug = format!("pending-{}", Uuid::new_v4());
    let brand_primary = body.brand_primary.unwrap_or_else(|| "#0E1F3D".to_string());
    let brand_secondary = body.brand_secondary.unwrap_or_else(|| "#D4B483".to_string());

    sqlx::query(
        r#"INSERT INTO events (
             id, organiser_id, slug, short_hash, name, description, start_at, end_at,
             venue, venue_map_url, expected_count, brand_primary, brand_secondary,
             status, created_at, updated_at
           )
           VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8,
             $9, $10, $11, $12, $13,
             'PENDING_APPROVAL'::"EventStatus", NOW(), NOW()
           )"#,
    )
    .bind(&id)
    .bind(&organiser_id)
    .bind(&pending_slug)
    .bind(&short_hash)
    .bind(body.name.trim())
    .bind(body.description.trim())
    .bind(start_at)
    .bind(end_at)
    .bind(body.venue.trim())
    .bind(&body.venue_map_url)
    .bind(body.expected_count)
    .bind(&brand_primary)
    .bind(&brand_secondary)
    .execute(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("Create failed: {e}") })),
        )
    })?;

    let org_row = sqlx::query("SELECT name, organisation, email FROM organisers WHERE id = $1")
        .bind(&organiser_id)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten();

    let org_json = org_row.map(|o| {
        serde_json::json!({
            "name": o.get::<String, _>("name"),
            "organisation": o.get::<String, _>("organisation"),
            "email": o.get::<String, _>("email"),
        })
    });

    // Instant real-time broadcast to all connected Super Admin phones
    emit_live(
        &state,
        "admins",
        "event:requested",
        serde_json::json!({
            "eventId": id,
            "name": body.name.trim(),
            "venue": body.venue.trim(),
            "startAt": start_at,
            "expectedCount": body.expected_count,
            "status": "PENDING_APPROVAL",
            "organiser": org_json
        }),
    );

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "name": body.name.trim(),
            "description": body.description.trim(),
            "startAt": start_at,
            "endAt": end_at,
            "venue": body.venue.trim(),
            "expectedCount": body.expected_count,
            "shortHash": short_hash,
            "status": "PENDING_APPROVAL"
        })),
    ))
}

pub async fn list_organiser_events(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<serde_json::Value>>, (StatusCode, Json<serde_json::Value>)> {
    let claims = require_organiser(&headers, &state.jwt_secret)?;
    let organiser_id = claims.organiser_id.unwrap_or(claims.sub);

    let rows = sqlx::query(
        r#"SELECT e.id, e.name, e.description, e.slug, e.short_hash, e.venue,
                  e.start_at, e.end_at, e.status::text AS status, e.rejection_reason,
                  e.expected_count, e.qr_url,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count
           FROM events e
           WHERE e.organiser_id = $1 AND e.status <> 'DELETED'
           ORDER BY e.created_at DESC"#,
    )
    .bind(&organiser_id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("DB error: {e}") })),
        )
    })?;

    Ok(Json(
        rows.into_iter()
            .map(|r| {
                serde_json::json!({
                    "id": r.get::<String, _>("id"),
                    "name": r.get::<String, _>("name"),
                    "description": r.get::<String, _>("description"),
                    "slug": r.get::<String, _>("slug"),
                    "shortHash": r.get::<String, _>("short_hash"),
                    "venue": r.get::<String, _>("venue"),
                    "startAt": r.get::<DateTime<Utc>, _>("start_at"),
                    "endAt": r.get::<DateTime<Utc>, _>("end_at"),
                    "status": r.get::<String, _>("status"),
                    "rejectionReason": r.try_get::<Option<String>, _>("rejection_reason").ok().flatten(),
                    "expectedCount": r.try_get::<Option<i32>, _>("expected_count").ok().flatten(),
                    "qrUrl": r.try_get::<Option<String>, _>("qr_url").ok().flatten(),
                    "attendeeCount": r.get::<i64, _>("attendee_count")
                })
            })
            .collect(),
    ))
}

#[derive(Debug, Deserialize)]
pub struct PreviewQuery {
    pub category: Option<String>,
    pub search: Option<String>,
}

pub async fn resolve_qr(
    State(state): State<AppState>,
    Path(short_hash): Path<String>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let row = sqlx::query(
        r#"SELECT id, name, slug, description, venue, start_at, end_at, status::text AS status,
                  brand_primary, brand_secondary
           FROM events WHERE short_hash = $1"#,
    )
    .bind(&short_hash)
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
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "statusCode": 404, "message": "QR code is invalid or has expired" })),
        ));
    };

    let status: String = row.get("status");
    if status == "DELETED" {
        return Err((
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "statusCode": 404, "message": "QR code is invalid or has expired" })),
        ));
    }

    let id: String = row.get("id");
    let name: String = row.get("name");
    let registration_url = format!(
        "{}/auth/attendee/register?eventId={}&eventName={}",
        state.frontend_url, id, name
    );

    Ok(Json(serde_json::json!({
        "event": {
            "id": id,
            "name": name,
            "slug": row.get::<String, _>("slug"),
            "description": row.get::<String, _>("description"),
            "venue": row.get::<String, _>("venue"),
            "status": status,
            "brandPrimary": row.get::<String, _>("brand_primary"),
            "brandSecondary": row.get::<String, _>("brand_secondary")
        },
        "registrationUrl": registration_url
    })))
}

pub async fn preview_attendees(
    State(state): State<AppState>,
    Path(event_id): Path<String>,
    Query(q): Query<PreviewQuery>,
) -> Result<Json<Vec<serde_json::Value>>, (StatusCode, Json<serde_json::Value>)> {
    let rows = sqlx::query(
        r#"SELECT id, first_name, last_name, designation, company, industry, city,
                  phone, address, website_url, profile_completed
           FROM attendees
           WHERE event_id = $1 AND is_paused = false AND first_name <> ''
           LIMIT 60"#,
    )
    .bind(&event_id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("DB error: {e}") })),
        )
    })?;

    let cat_filter = q
        .category
        .as_deref()
        .filter(|c| !c.is_empty() && !c.eq_ignore_ascii_case("All"))
        .map(|c| c.to_lowercase());
    let search_filter = q
        .search
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty());

    let mut items: Vec<(i32, serde_json::Value)> = Vec::new();
    for r in rows {
        let first_name: String = r.get("first_name");
        let last_name: String = r.get("last_name");
        let designation: String = r.get("designation");
        let company: String = r.get("company");
        let industry: String = r.get("industry");
        let city: String = r.get("city");
        let phone: String = r.get("phone");
        let address: Option<String> = r.get("address");
        let website: Option<String> = r.get("website_url");
        let completed: bool = r.get("profile_completed");

        if let Some(ref cat) = cat_filter {
            if !industry.to_lowercase().contains(cat) && !designation.to_lowercase().contains(cat) {
                continue;
            }
        }
        let name = format!("{first_name} {last_name}").trim().to_string();
        if let Some(ref s) = search_filter {
            let hay = format!("{name} {company} {designation}").to_lowercase();
            if !hay.contains(s) {
                continue;
            }
        }

        let filled = [
            !first_name.is_empty(),
            !last_name.is_empty(),
            !designation.is_empty(),
            !company.is_empty(),
            !industry.is_empty(),
            !city.is_empty(),
            !phone.is_empty(),
            address.as_deref().map(|v| !v.is_empty()).unwrap_or(false)
                || website.as_deref().map(|v| !v.is_empty()).unwrap_or(false),
        ]
        .into_iter()
        .filter(|b| *b)
        .count();

        let completeness = ((filled as f64 / 8.0) * 100.0).round() as i32;
        let is_top_rated = completeness >= 85 || completed;

        // Privacy-first: phone, email, address are NEVER returned in public preview
        items.push((
            completeness,
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "name": name,
                "designation": designation,
                "company": company,
                "industry": industry,
                "city": city,
                "completeness": completeness,
                "isTopRated": is_top_rated
            }),
        ));
    }

    items.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(Json(items.into_iter().map(|(_, v)| v).collect()))
}
