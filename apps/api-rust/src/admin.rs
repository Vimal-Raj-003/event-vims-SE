use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use chrono::{DateTime, Utc};
use qrcode::{render::svg, QrCode};
use serde::Deserialize;
use sqlx::Row;
use uuid::Uuid;

use crate::{
    realtime::{emit_live, require_super_admin},
    AppState,
};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListEventsQuery {
    pub page: Option<i64>,
    pub page_size: Option<i64>,
    pub status: Option<String>,
    pub search: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct RejectEventBody {
    pub reason: String,
}

fn slugify(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_dash = false;
    for c in input.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    out.trim_matches('-').to_string()
}

fn render_qr_svg(url: &str) -> String {
    QrCode::new(url.as_bytes())
        .map(|code| {
            code.render::<svg::Color>()
                .min_dimensions(320, 320)
                .dark_color(svg::Color("#0A1628"))
                .light_color(svg::Color("#FFFFFF"))
                .build()
        })
        .unwrap_or_default()
}

pub async fn get_analytics(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let _ = require_super_admin(&headers, &state.jwt_secret)?;

    let row = sqlx::query(
        r#"SELECT
            (SELECT COUNT(*) FROM organisers) AS total_organisers,
            (SELECT COUNT(*) FROM organisers WHERE status = 'ACTIVE') AS active_organisers,
            (SELECT COUNT(*) FROM events WHERE status <> 'DELETED') AS total_events,
            (SELECT COUNT(*) FROM events WHERE status = 'PUBLISHED') AS published_events,
            (SELECT COUNT(*) FROM events WHERE status = 'DRAFT') AS draft_events,
            (SELECT COUNT(*) FROM events WHERE status = 'PENDING_APPROVAL') AS pending_events,
            (SELECT COUNT(*) FROM attendees) AS total_attendees,
            (SELECT COUNT(*) FROM connection_requests WHERE status = 'ACCEPTED') AS total_connections"#,
    )
    .fetch_one(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("DB error: {e}") })),
        )
    })?;

    Ok(Json(serde_json::json!({
        "engine": "rust-axum",
        "totalOrganisers": row.get::<i64, _>("total_organisers"),
        "activeOrganisers": row.get::<i64, _>("active_organisers"),
        "totalEvents": row.get::<i64, _>("total_events"),
        "publishedEvents": row.get::<i64, _>("published_events"),
        "draftEvents": row.get::<i64, _>("draft_events"),
        "pendingEvents": row.get::<i64, _>("pending_events"),
        "totalAttendees": row.get::<i64, _>("total_attendees"),
        "totalConnections": row.get::<i64, _>("total_connections")
    })))
}

pub async fn list_pending_events(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ListEventsQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let mut pending_q = q;
    pending_q.status = Some("PENDING_APPROVAL".to_string());
    list_events(State(state), headers, Query(pending_q)).await
}

pub async fn list_events(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<ListEventsQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let _ = require_super_admin(&headers, &state.jwt_secret)?;
    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(20).clamp(1, 100);
    let offset = (page - 1) * page_size;
    let status_filter = q.status.filter(|s| !s.trim().is_empty());
    let search_pattern = q
        .search
        .filter(|s| !s.trim().is_empty())
        .map(|s| format!("%{}%", s.trim()));

    let rows = sqlx::query(
        r#"SELECT e.id, e.name, e.slug, e.description, e.venue, e.start_at, e.end_at,
                  e.expected_count, e.status::text AS status, e.rejection_reason, e.created_at,
                  o.id AS org_id, o.name AS org_name, o.organisation AS org_company, o.email AS org_email,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE ($1::text IS NULL OR e.status::text = $1)
             AND ($2::text IS NULL OR e.name ILIKE $2 OR e.venue ILIKE $2 OR e.description ILIKE $2)
           ORDER BY e.created_at DESC
           LIMIT $3 OFFSET $4"#,
    )
    .bind(&status_filter)
    .bind(&search_pattern)
    .bind(page_size)
    .bind(offset)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("DB error: {e}") })),
        )
    })?;

    let total: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM events e
           WHERE ($1::text IS NULL OR e.status::text = $1)
             AND ($2::text IS NULL OR e.name ILIKE $2 OR e.venue ILIKE $2 OR e.description ILIKE $2)"#,
    )
    .bind(&status_filter)
    .bind(&search_pattern)
    .fetch_one(&state.pool)
    .await
    .unwrap_or(0);

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "name": r.get::<String, _>("name"),
                "slug": r.get::<String, _>("slug"),
                "description": r.get::<String, _>("description"),
                "venue": r.get::<String, _>("venue"),
                "startAt": r.get::<DateTime<Utc>, _>("start_at"),
                "endAt": r.get::<DateTime<Utc>, _>("end_at"),
                "expectedCount": r.try_get::<Option<i32>, _>("expected_count").ok().flatten(),
                "status": r.get::<String, _>("status"),
                "rejectionReason": r.try_get::<Option<String>, _>("rejection_reason").ok().flatten(),
                "createdAt": r.get::<DateTime<Utc>, _>("created_at"),
                "attendeeCount": r.get::<i64, _>("attendee_count"),
                "organiser": {
                    "id": r.get::<String, _>("org_id"),
                    "name": r.get::<String, _>("org_name"),
                    "organisation": r.get::<String, _>("org_company"),
                    "email": r.get::<String, _>("org_email"),
                }
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "data": data,
        "meta": {
            "page": page,
            "pageSize": page_size,
            "totalItems": total,
            "totalPages": ((total as f64) / (page_size as f64)).ceil() as i64
        }
    })))
}

pub async fn approve_event(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(event_id): Path<String>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let admin = require_super_admin(&headers, &state.jwt_secret)?;

    let row = sqlx::query(
        r#"SELECT id, organiser_id, name, slug, short_hash, venue, start_at, end_at, status::text AS status
           FROM events WHERE id = $1"#,
    )
    .bind(&event_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("DB error: {e}") })),
        )
    })?;

    let Some(ev) = row else {
        return Err((
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "statusCode": 404, "message": "Event not found" })),
        ));
    };

    let current_slug: String = ev.get("slug");
    let name: String = ev.get("name");
    let organiser_id: String = ev.get("organiser_id");
    let venue: String = ev.get("venue");
    let start_at: DateTime<Utc> = ev.get("start_at");
    let end_at: DateTime<Utc> = ev.get("end_at");
    let short_hash: String = ev.get("short_hash");

    let mut slug = if current_slug.starts_with("draft-") || current_slug.starts_with("pending-") {
        let base = slugify(&name);
        if base.is_empty() { event_id.clone() } else { base }
    } else {
        current_slug.clone()
    };

    if slug != current_slug {
        let base = slug.clone();
        let mut n = 1_u32;
        while sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM events WHERE slug = $1")
            .bind(&slug)
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0)
            > 0
        {
            slug = format!("{base}-{n}");
            n += 1;
        }
    }

    let checkin_path = format!("/e/{slug}");
    let invite_path = format!("/invite/{slug}");
    let qr_url = format!("{}{}", state.frontend_url.trim_end_matches('/'), checkin_path);

    let mut tx = state.pool.begin().await.map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("TX error: {e}") })),
        )
    })?;

    sqlx::query(
        r#"UPDATE events
           SET slug = $1, qr_url = $2, status = 'PUBLISHED'::"EventStatus",
               rejection_reason = NULL, reviewed_by_admin_id = $3, reviewed_at = NOW(), updated_at = NOW()
           WHERE id = $4"#,
    )
    .bind(&slug)
    .bind(&qr_url)
    .bind(&admin.sub)
    .bind(&event_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("Approve failed: {e}") })),
        )
    })?;

    let _ = sqlx::query(
        r#"INSERT INTO event_rules (id, event_id, max_connections_per_attendee, show_address_after_accept, allow_vcard_download)
           VALUES ($1, $2, '50', true, true)
           ON CONFLICT (event_id) DO NOTHING"#,
    )
    .bind(format!("er_{}", Uuid::new_v4().simple()))
    .bind(&event_id)
    .execute(&mut *tx)
    .await;

    let _ = sqlx::query(
        r#"INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, metadata, created_at)
           VALUES ($1, NULL, 'SUPER_ADMIN', 'approve_event', 'event', $2, $3, NOW())"#,
    )
    .bind(format!("aud_{}", Uuid::new_v4().simple()))
    .bind(&event_id)
    .bind(serde_json::json!({ "adminId": admin.sub, "eventName": name, "slug": slug, "engine": "rust-axum" }))
    .execute(&mut *tx)
    .await;

    tx.commit().await.map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("Commit failed: {e}") })),
        )
    })?;

    let payload = serde_json::json!({
        "eventId": event_id,
        "name": name,
        "slug": slug,
        "shortHash": short_hash,
        "qrUrl": qr_url,
        "status": "PUBLISHED"
    });
    emit_live(&state, format!("organiser:{organiser_id}"), "event:approved", payload.clone());
    emit_live(&state, "admins", "event:approved", payload);

    Ok(Json(serde_json::json!({
        "id": event_id,
        "name": name,
        "slug": slug,
        "shortHash": short_hash,
        "venue": venue,
        "startAt": start_at,
        "endAt": end_at,
        "status": "PUBLISHED",
        "qrUrl": qr_url,
        "checkinPath": checkin_path,
        "invitePath": invite_path,
        "qrSvg": render_qr_svg(&qr_url)
    })))
}

pub async fn reject_event(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(event_id): Path<String>,
    Json(body): Json<RejectEventBody>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let admin = require_super_admin(&headers, &state.jwt_secret)?;
    let reason = body.reason.trim();
    let reason_final = if reason.is_empty() {
        "Declined by Super Admin."
    } else {
        reason
    };

    let row = sqlx::query(
        r#"UPDATE events
           SET status = 'REJECTED'::"EventStatus", rejection_reason = $1,
               reviewed_by_admin_id = $2, reviewed_at = NOW(), updated_at = NOW()
           WHERE id = $3 AND status <> 'DELETED'
           RETURNING id, organiser_id, name, status::text AS status, rejection_reason"#,
    )
    .bind(reason_final)
    .bind(&admin.sub)
    .bind(&event_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("Reject failed: {e}") })),
        )
    })?;

    let Some(updated) = row else {
        return Err((
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "statusCode": 404, "message": "Event not found" })),
        ));
    };

    let organiser_id: String = updated.get("organiser_id");
    let name: String = updated.get("name");
    let payload = serde_json::json!({
        "eventId": event_id,
        "name": name,
        "status": "REJECTED",
        "reason": reason_final
    });
    emit_live(&state, format!("organiser:{organiser_id}"), "event:rejected", payload.clone());
    emit_live(&state, "admins", "event:rejected", payload);

    Ok(Json(serde_json::json!({
        "id": event_id,
        "name": name,
        "status": "REJECTED",
        "rejectionReason": reason_final
    })))
}

pub async fn generate_event_qr(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(event_id): Path<String>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let _ = require_super_admin(&headers, &state.jwt_secret)?;

    let row = sqlx::query(
        r#"SELECT id, name, slug, short_hash, venue, start_at, end_at, status::text AS status
           FROM events WHERE id = $1"#,
    )
    .bind(&event_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("DB error: {e}") })),
        )
    })?;

    let Some(ev) = row else {
        return Err((
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "statusCode": 404, "message": "Event not found" })),
        ));
    };

    let status: String = ev.get("status");
    if status != "PUBLISHED" {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "statusCode": 400, "message": "Event must be approved first" })),
        ));
    }

    let slug: String = ev.get("slug");
    let checkin_path = format!("/e/{slug}");
    let invite_path = format!("/invite/{slug}");
    let qr_url = format!("{}{}", state.frontend_url.trim_end_matches('/'), checkin_path);

    Ok(Json(serde_json::json!({
        "id": ev.get::<String, _>("id"),
        "name": ev.get::<String, _>("name"),
        "slug": slug,
        "shortHash": ev.get::<String, _>("short_hash"),
        "venue": ev.get::<String, _>("venue"),
        "startAt": ev.get::<DateTime<Utc>, _>("start_at"),
        "endAt": ev.get::<DateTime<Utc>, _>("end_at"),
        "status": status,
        "qrUrl": qr_url,
        "checkinPath": checkin_path,
        "invitePath": invite_path,
        "qrSvg": render_qr_svg(&qr_url)
    })))
}
