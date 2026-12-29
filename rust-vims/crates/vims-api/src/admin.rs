use axum::{
    extract::{Path, State},
    routing::{get, patch, post},
    Json, Router,
};
use chrono::NaiveDateTime;
use serde::Deserialize;
use sqlx::Row;

use crate::{
    auth::AuthUser,
    error::AppResult,
    state::AppState,
};
use vims_shared::generate_id;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/admin/overview", get(admin_overview))
        .route("/admin/events", get(admin_events))
        .route("/admin/events/{id}/approve", post(approve_event))
        .route("/admin/events/{id}/reject", post(reject_event))
        .route("/admin/organisers", get(admin_organisers))
        .route("/admin/organisers/{id}/status", patch(toggle_organiser_status))
        .route("/admin/audit-logs", get(admin_audit_logs))
}

async fn admin_overview(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let total_events: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM events WHERE status <> 'DELETED'")
        .fetch_one(&state.db)
        .await?;
    let pending_events: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM events WHERE status = 'PENDING_APPROVAL'")
        .fetch_one(&state.db)
        .await?;
    let total_organisers: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM organisers")
        .fetch_one(&state.db)
        .await?;
    let total_attendees: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM attendees")
        .fetch_one(&state.db)
        .await?;
    let total_connections: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM connection_requests WHERE status = 'ACCEPTED'")
        .fetch_one(&state.db)
        .await?;

    Ok(Json(serde_json::json!({
        "stats": {
            "totalEvents": total_events,
            "pendingApprovals": pending_events,
            "totalOrganisers": total_organisers,
            "totalAttendees": total_attendees,
            "totalConnections": total_connections,
        }
    })))
}

async fn admin_events(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let rows = sqlx::query(
        "SELECT e.id, e.slug, e.name, e.venue, e.start_at, e.end_at, e.status::text AS status,
                o.name AS organiser_name, o.organisation,
                (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count
         FROM events e
         JOIN organisers o ON o.id = e.organiser_id
         WHERE e.status <> 'DELETED'
         ORDER BY CASE WHEN e.status = 'PENDING_APPROVAL' THEN 0 ELSE 1 END, e.created_at DESC",
    )
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "slug": r.get::<String, _>("slug"),
                "name": r.get::<String, _>("name"),
                "venue": r.get::<String, _>("venue"),
                "startAt": r.get::<NaiveDateTime, _>("start_at"),
                "endAt": r.get::<NaiveDateTime, _>("end_at"),
                "status": r.get::<String, _>("status"),
                "organiserName": r.get::<String, _>("organiser_name"),
                "organisation": r.get::<String, _>("organisation"),
                "attendeeCount": r.get::<i64, _>("attendee_count"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data })))
}

async fn approve_event(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    sqlx::query(
        "UPDATE events SET status = 'PUBLISHED'::\"EventStatus\", reviewed_by_admin_id = $1, reviewed_at = NOW(), rejection_reason = NULL WHERE id = $2",
    )
    .bind(&user.sub)
    .bind(&id)
    .execute(&state.db)
    .await?;

    let _ = sqlx::query(
        "INSERT INTO audit_logs (id, actor_role, action, entity_type, entity_id, metadata, created_at)
         VALUES ($1, 'SUPER_ADMIN', 'EVENT_APPROVED', 'Event', $2, $3, NOW())",
    )
    .bind(generate_id("aud_"))
    .bind(&id)
    .bind(serde_json::json!({ "adminId": user.sub }))
    .execute(&state.db)
    .await;

    Ok(Json(serde_json::json!({ "id": id, "status": "PUBLISHED" })))
}

#[derive(Deserialize)]
struct RejectReq {
    reason: Option<String>,
}

async fn reject_event(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<RejectReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let reason = req.reason.unwrap_or_else(|| "Rejected by Super Admin".into());
    sqlx::query(
        "UPDATE events SET status = 'REJECTED'::\"EventStatus\", reviewed_by_admin_id = $1, reviewed_at = NOW(), rejection_reason = $2 WHERE id = $3",
    )
    .bind(&user.sub)
    .bind(&reason)
    .bind(&id)
    .execute(&state.db)
    .await?;

    let _ = sqlx::query(
        "INSERT INTO audit_logs (id, actor_role, action, entity_type, entity_id, metadata, created_at)
         VALUES ($1, 'SUPER_ADMIN', 'EVENT_REJECTED', 'Event', $2, $3, NOW())",
    )
    .bind(generate_id("aud_"))
    .bind(&id)
    .bind(serde_json::json!({ "adminId": user.sub, "reason": reason }))
    .execute(&state.db)
    .await;

    Ok(Json(serde_json::json!({ "id": id, "status": "REJECTED" })))
}

async fn admin_organisers(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let rows = sqlx::query(
        "SELECT o.id, o.name, o.organisation, o.email, o.mobile, o.status::text AS status,
                (SELECT COUNT(*) FROM events e WHERE e.organiser_id = o.id) AS event_count
         FROM organisers o ORDER BY o.created_at DESC",
    )
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "name": r.get::<String, _>("name"),
                "organisation": r.get::<String, _>("organisation"),
                "email": r.get::<String, _>("email"),
                "mobile": r.get::<String, _>("mobile"),
                "status": r.get::<String, _>("status"),
                "eventCount": r.get::<i64, _>("event_count"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize)]
struct StatusReq {
    status: String, // "ACTIVE" | "SUSPENDED"
}

async fn toggle_organiser_status(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<StatusReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let st = if req.status.eq_ignore_ascii_case("SUSPENDED") {
        "SUSPENDED"
    } else {
        "ACTIVE"
    };
    sqlx::query("UPDATE organisers SET status = $1::\"OrganiserStatus\", updated_at = NOW() WHERE id = $2")
        .bind(st)
        .bind(&id)
        .execute(&state.db)
        .await?;

    let _ = sqlx::query(
        "INSERT INTO audit_logs (id, actor_role, action, entity_type, entity_id, metadata, created_at)
         VALUES ($1, 'SUPER_ADMIN', 'ORGANISER_STATUS_CHANGED', 'Organiser', $2, $3, NOW())",
    )
    .bind(generate_id("aud_"))
    .bind(&id)
    .bind(serde_json::json!({ "adminId": user.sub, "status": st }))
    .execute(&state.db)
    .await;

    Ok(Json(serde_json::json!({ "id": id, "status": st })))
}

async fn admin_audit_logs(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let rows = sqlx::query(
        "SELECT id, actor_role, action, entity_type, entity_id, metadata, created_at
         FROM audit_logs ORDER BY created_at DESC LIMIT 50",
    )
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "actorRole": r.get::<Option<String>, _>("actor_role").unwrap_or_else(|| "SYSTEM".into()),
                "action": r.get::<String, _>("action"),
                "entityType": r.get::<String, _>("entity_type"),
                "entityId": r.get::<Option<String>, _>("entity_id").unwrap_or_default(),
                "metadata": r.get::<serde_json::Value, _>("metadata"),
                "createdAt": r.get::<NaiveDateTime, _>("created_at"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data })))
}
