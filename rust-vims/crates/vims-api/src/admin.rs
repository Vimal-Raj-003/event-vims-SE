use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::{get, patch, post},
    Json, Router,
};
use base64::Engine;
use chrono::{NaiveDateTime, Utc};
use qrcode::{render::svg, QrCode};
use rust_xlsxwriter::{Color, Format, Workbook};
use serde::Deserialize;
use sqlx::Row;

use crate::{
    auth::AuthUser,
    error::{AppError, AppResult},
    state::AppState,
    unified_auth::normalize_mobile,
};
use vims_shared::generate_id;

pub fn router() -> Router<AppState> {
    Router::new()
        // Analytics, Overview & Notifications
        .route("/admin/overview", get(admin_overview))
        .route("/admin/analytics", get(admin_analytics))
        .route("/admin/notifications", get(admin_notifications))
        // Events CRUD, Approvals, Attendees & QR
        .route("/admin/events", get(admin_events).post(admin_create_event))
        .route("/admin/events/pending", get(admin_events_pending))
        .route(
            "/admin/events/{id}",
            get(admin_get_event)
                .patch(admin_update_event)
                .delete(archive_event),
        )
        .route("/admin/events/{id}/attendees", post(admin_create_attendee))
        .route("/admin/events/{id}/approve", patch(approve_event).post(approve_event))
        .route("/admin/events/{id}/reject", patch(reject_event).post(reject_event))
        .route("/admin/events/{id}/archive", patch(archive_event))
        .route("/admin/events/{id}/qr", post(generate_event_qr))
        // Super Admin Broadcast Announcements
        .route("/admin/announcements", post(admin_broadcast_announcement))
        // Organisers CRUD & Status
        .route("/admin/organisers", get(admin_organisers).post(admin_create_organiser))
        .route(
            "/admin/organisers/{id}",
            patch(update_organiser).delete(delete_organiser),
        )
        .route("/admin/organisers/{id}/status", patch(toggle_organiser_status))
        .route("/admin/organisers/{id}/suspend", patch(suspend_organiser))
        .route("/admin/organisers/{id}/activate", patch(activate_organiser))
        .route("/admin/organisers/{id}/restore", patch(activate_organiser))
        // Attendees CRUD & Controls
        .route("/admin/attendees", get(admin_attendees))
        .route(
            "/admin/attendees/{id}",
            patch(update_attendee).delete(delete_attendee),
        )
        .route("/admin/attendees/{id}/pause", patch(toggle_attendee_pause))
        .route("/admin/attendees/{id}/role", patch(update_attendee_role))
        // Unified Users Management
        .route("/admin/users", get(admin_users))
        .route("/admin/users/{id}/block", patch(block_user))
        .route("/admin/users/{id}/unblock", patch(unblock_user))
        .route("/admin/users/{id}/status", patch(set_user_status))
        // Organiser Applications
        .route("/admin/organiser-applications", get(admin_organiser_applications))
        .route(
            "/admin/organiser-applications/{id}/approve",
            patch(approve_organiser_application),
        )
        .route(
            "/admin/organiser-applications/{id}/reject",
            patch(reject_organiser_application),
        )
        // Admin Accounts
        .route("/admin/admins", get(list_admins).post(create_admin))
        .route("/admin/admins/{id}/status", patch(update_admin_status))
        // Deletion Requests
        .route("/admin/deletion-requests", get(list_deletion_requests))
        .route(
            "/admin/deletion-requests/{id}/approve",
            patch(approve_deletion_request),
        )
        .route(
            "/admin/deletion-requests/{id}/reject",
            patch(reject_deletion_request),
        )
        // Support Tickets
        .route("/admin/support-tickets", get(list_support_tickets))
        .route("/admin/support-tickets/{id}", patch(update_support_ticket))
        // Platform Settings
        .route("/admin/settings", get(get_settings).patch(update_settings))
        // Audit Logs & Live Logins / DB Changes
        .route("/admin/audit-log", get(admin_audit_logs))
        .route("/admin/audit-logs", get(admin_audit_logs))
        .route("/admin/live-logins", get(admin_live_logins))
        // Excel Exports (.xlsx)
        .route("/admin/export/events", get(export_events_xlsx))
        .route("/admin/export/attendees", get(export_attendees_xlsx))
        .route("/admin/export/organisers", get(export_organisers_xlsx))
        .route("/admin/export/event/{id}", get(export_specific_event_xlsx))
}

fn qr_svg_data_url(payload: &str) -> String {
    match QrCode::new(payload.as_bytes()) {
        Ok(code) => {
            let xml = code
                .render::<svg::Color>()
                .min_dimensions(280, 280)
                .dark_color(svg::Color("#0E1F3D"))
                .light_color(svg::Color("#FFFFFF"))
                .build();
            let b64 = base64::engine::general_purpose::STANDARD.encode(xml.as_bytes());
            format!("data:image/svg+xml;base64,{b64}")
        }
        Err(_) => String::new(),
    }
}

async fn write_audit(
    state: &AppState,
    admin_id: &str,
    action: &str,
    entity_type: &str,
    entity_id: Option<&str>,
    metadata: serde_json::Value,
) {
    let _ = sqlx::query(
        r#"INSERT INTO audit_logs (id, actor_role, action, entity_type, entity_id, metadata, created_at)
           VALUES ($1, 'SUPER_ADMIN', $2, $3, $4, $5, NOW())"#,
    )
    .bind(generate_id("aud_"))
    .bind(action)
    .bind(entity_type)
    .bind(entity_id)
    .bind(serde_json::json!({ "adminId": admin_id, "details": metadata }))
    .execute(&state.db)
    .await;
}

// ── Overview & Analytics ────────────────────────────────────────────────────

async fn admin_overview(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let total_events: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM events WHERE status <> 'DELETED'")
            .fetch_one(&state.db)
            .await?;
    let pending_events: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM events WHERE status = 'PENDING_APPROVAL'")
            .fetch_one(&state.db)
            .await?;
    let total_organisers: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM organisers")
        .fetch_one(&state.db)
        .await?;
    let total_attendees: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM attendees")
        .fetch_one(&state.db)
        .await?;
    let total_connections: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM connection_requests WHERE status = 'ACCEPTED'",
    )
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

async fn admin_analytics(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;

    let total_users: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let blocked_users: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE status IN ('BLOCKED','SUSPENDED')")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let pending_org_apps: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM organiser_applications WHERE status = 'PENDING'",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let total_organisers: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM organisers")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let active_organisers: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM organisers WHERE status = 'ACTIVE'")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let total_events: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM events WHERE status <> 'DELETED'")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let published_events: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM events WHERE status = 'PUBLISHED'")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let draft_events: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM events WHERE status = 'DRAFT'")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let pending_events: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM events WHERE status = 'PENDING_APPROVAL'")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let total_attendees: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM attendees")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let total_connections: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM connection_requests WHERE status = 'ACCEPTED'",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let pending_deletions: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM data_deletion_requests WHERE status = 'PENDING'",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let open_tickets: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM support_tickets WHERE status IN ('OPEN','IN_PROGRESS')",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let rejected_events: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM events WHERE status = 'REJECTED'")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let upcoming_events: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM events WHERE status = 'PUBLISHED' AND start_at > NOW()",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let past_events: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM events WHERE status = 'PUBLISHED' AND end_at < NOW()",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let total_checked_in: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM attendees WHERE profile_completed = true")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let active_users = (total_users - blocked_users).max(0);
    let reg_trend: Vec<serde_json::Value> = sqlx::query(
        "SELECT TO_CHAR(registered_at, 'YYYY-MM-DD') AS day, COUNT(*) AS cnt
         FROM attendees GROUP BY day ORDER BY day DESC LIMIT 14",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .rev()
    .map(|r| serde_json::json!({ "day": r.get::<String, _>("day"), "count": r.get::<i64, _>("cnt") }))
    .collect();

    let org_growth_trend: Vec<serde_json::Value> = sqlx::query(
        "SELECT TO_CHAR(created_at, 'YYYY-MM-DD') AS day, COUNT(*) AS cnt
         FROM organisers GROUP BY day ORDER BY day DESC LIMIT 14",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .rev()
    .map(|r| serde_json::json!({ "day": r.get::<String, _>("day"), "count": r.get::<i64, _>("cnt") }))
    .collect();

    let connection_trend: Vec<serde_json::Value> = sqlx::query(
        "SELECT TO_CHAR(created_at, 'YYYY-MM-DD') AS day, COUNT(*) AS cnt
         FROM connection_requests WHERE status = 'ACCEPTED' GROUP BY day ORDER BY day DESC LIMIT 14",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .rev()
    .map(|r| serde_json::json!({ "day": r.get::<String, _>("day"), "count": r.get::<i64, _>("cnt") }))
    .collect();

    let live_events: Vec<serde_json::Value> = sqlx::query(
        r#"SELECT e.id, e.slug, e.name, e.venue, e.start_at, e.end_at, e.expected_count,
                  (NOW() BETWEEN e.start_at AND e.end_at) AS is_happening_now,
                  o.id AS organiser_id, o.name AS organiser_name, o.organisation,
                  o.email AS organiser_email, o.mobile AS organiser_mobile,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id AND a.profile_completed = true) AS checked_in_count,
                  (SELECT COUNT(*) FROM connection_requests c WHERE c.event_id = e.id AND c.status = 'ACCEPTED') AS connection_count
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE e.status = 'PUBLISHED'
           ORDER BY (NOW() BETWEEN e.start_at AND e.end_at) DESC, e.start_at DESC
           LIMIT 20"#,
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|r| {
        serde_json::json!({
            "id": r.get::<String, _>("id"),
            "slug": r.get::<String, _>("slug"),
            "name": r.get::<String, _>("name"),
            "venue": r.get::<String, _>("venue"),
            "startAt": r.get::<NaiveDateTime, _>("start_at"),
            "endAt": r.get::<NaiveDateTime, _>("end_at"),
            "expectedCount": r.get::<Option<i32>, _>("expected_count"),
            "isHappeningNow": r.get::<bool, _>("is_happening_now"),
            "organiserId": r.get::<String, _>("organiser_id"),
            "organiserName": r.get::<String, _>("organiser_name"),
            "organisation": r.get::<String, _>("organisation"),
            "organiserEmail": r.get::<String, _>("organiser_email"),
            "organiserMobile": r.get::<String, _>("organiser_mobile"),
            "attendeeCount": r.get::<i64, _>("attendee_count"),
            "checkedInCount": r.get::<i64, _>("checked_in_count"),
            "connectionCount": r.get::<i64, _>("connection_count"),
        })
    })
    .collect();

    let organiser_stats: Vec<serde_json::Value> = sqlx::query(
        r#"SELECT o.id, o.name, o.organisation, o.email, o.status::text AS status,
                  (SELECT COUNT(*) FROM events e WHERE e.organiser_id = o.id AND e.status <> 'DELETED') AS event_count,
                  (SELECT COUNT(*) FROM events e WHERE e.organiser_id = o.id AND e.status = 'PUBLISHED') AS live_event_count,
                  (SELECT COUNT(*) FROM attendees a JOIN events e ON e.id = a.event_id WHERE e.organiser_id = o.id AND e.status <> 'DELETED') AS attendee_count,
                  (SELECT COUNT(*) FROM connection_requests c JOIN events e ON e.id = c.event_id WHERE e.organiser_id = o.id AND c.status = 'ACCEPTED') AS connection_count
           FROM organisers o
           ORDER BY attendee_count DESC, event_count DESC
           LIMIT 12"#,
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|r| {
        serde_json::json!({
            "id": r.get::<String, _>("id"),
            "name": r.get::<String, _>("name"),
            "organisation": r.get::<String, _>("organisation"),
            "email": r.get::<String, _>("email"),
            "status": r.get::<String, _>("status"),
            "eventCount": r.get::<i64, _>("event_count"),
            "liveEventCount": r.get::<i64, _>("live_event_count"),
            "attendeeCount": r.get::<i64, _>("attendee_count"),
            "connectionCount": r.get::<i64, _>("connection_count"),
        })
    })
    .collect();

    let attendee_by_event: Vec<serde_json::Value> = sqlx::query(
        r#"SELECT e.id, e.name, e.status::text AS status, e.expected_count, o.organisation,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id AND a.profile_completed = true) AS checked_in_count,
                  (SELECT COUNT(*) FROM connection_requests c WHERE c.event_id = e.id AND c.status = 'ACCEPTED') AS connection_count
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE e.status <> 'DELETED'
           ORDER BY attendee_count DESC, e.created_at DESC
           LIMIT 10"#,
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|r| {
        serde_json::json!({
            "id": r.get::<String, _>("id"),
            "name": r.get::<String, _>("name"),
            "status": r.get::<String, _>("status"),
            "organisation": r.get::<String, _>("organisation"),
            "expectedCount": r.get::<Option<i32>, _>("expected_count"),
            "attendeeCount": r.get::<i64, _>("attendee_count"),
            "checkedInCount": r.get::<i64, _>("checked_in_count"),
            "connectionCount": r.get::<i64, _>("connection_count"),
        })
    })
    .collect();

    let attendee_industries: Vec<serde_json::Value> = sqlx::query(
        r#"SELECT COALESCE(NULLIF(TRIM(industry), ''), 'Other') AS ind, COUNT(*) AS cnt
           FROM attendees
           GROUP BY ind
           ORDER BY cnt DESC
           LIMIT 8"#,
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|r| serde_json::json!({ "industry": r.get::<String, _>("ind"), "count": r.get::<i64, _>("cnt") }))
    .collect();

    let total_announcements: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM announcements")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let suspended_organisers = (total_organisers - active_organisers).max(0);
    let total_pending_notifications =
        pending_events + pending_org_apps + pending_deletions + open_tickets;

    Ok(Json(serde_json::json!({
        "totalUsers": total_users,
        "activeUsers": active_users,
        "blockedUsers": blocked_users,
        "pendingOrganiserApplications": pending_org_apps,
        "totalOrganisers": total_organisers,
        "activeOrganisers": active_organisers,
        "suspendedOrganisers": suspended_organisers,
        "totalEvents": total_events,
        "publishedEvents": published_events,
        "activeEvents": published_events,
        "upcomingEvents": upcoming_events,
        "pastEvents": past_events,
        "rejectedEvents": rejected_events,
        "draftEvents": draft_events,
        "pendingEvents": pending_events,
        "totalAttendees": total_attendees,
        "totalCheckedIn": total_checked_in,
        "totalConnections": total_connections,
        "totalAnnouncements": total_announcements,
        "pendingDeletionRequests": pending_deletions,
        "openSupportTickets": open_tickets,
        "totalPendingNotifications": total_pending_notifications,
        "eventsByStatus": {
            "published": published_events,
            "pending": pending_events,
            "draft": draft_events,
            "rejected": rejected_events,
        },
        "registrationTrend": reg_trend,
        "organiserGrowthTrend": org_growth_trend,
        "connectionTrend": connection_trend,
        "liveEvents": live_events,
        "organiserStats": organiser_stats,
        "attendeeByEvent": attendee_by_event,
        "attendeeIndustryBreakdown": attendee_industries,
    })))
}

async fn admin_notifications(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;

    let ev_rows = sqlx::query(
        r#"SELECT e.id, e.name, e.venue, e.description, e.start_at, e.end_at, e.expected_count, e.created_at,
                  o.name AS org_name, o.organisation, o.email AS org_email
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE e.status = 'PENDING_APPROVAL'
           ORDER BY e.created_at DESC
           LIMIT 50"#,
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let app_rows = sqlx::query(
        r#"SELECT oa.id, oa.organisation, oa.contact_email, oa.contact_mobile, oa.created_at,
                  u.full_name
           FROM organiser_applications oa
           JOIN users u ON u.id = oa.user_id
           WHERE oa.status = 'PENDING'
           ORDER BY oa.created_at DESC
           LIMIT 30"#,
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let del_rows = sqlx::query(
        r#"SELECT d.id, d.requester_email, d.reason, d.requested_at, e.name AS event_name
           FROM data_deletion_requests d
           LEFT JOIN events e ON e.id = d.event_id
           WHERE d.status = 'PENDING'
           ORDER BY d.requested_at DESC
           LIMIT 20"#,
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let tkt_rows = sqlx::query(
        r#"SELECT t.id, t.subject, t.priority::text AS priority, t.status::text AS status, t.created_at,
                  o.organisation
           FROM support_tickets t
           JOIN organisers o ON o.id = t.organiser_id
           WHERE t.status IN ('OPEN', 'IN_PROGRESS')
           ORDER BY t.created_at DESC
           LIMIT 20"#,
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut items: Vec<serde_json::Value> = Vec::new();
    for r in &ev_rows {
        items.push(serde_json::json!({
            "type": "event_request",
            "id": r.get::<String, _>("id"),
            "title": format!("Event Approval Request: {}", r.get::<String, _>("name")),
            "eventName": r.get::<String, _>("name"),
            "organiserName": r.get::<String, _>("org_name"),
            "organisation": r.get::<String, _>("organisation"),
            "organiserEmail": r.get::<String, _>("org_email"),
            "venue": r.get::<String, _>("venue"),
            "description": r.get::<String, _>("description"),
            "expectedCount": r.get::<Option<i32>, _>("expected_count"),
            "startAt": r.get::<NaiveDateTime, _>("start_at"),
            "createdAt": r.get::<NaiveDateTime, _>("created_at"),
        }));
    }
    for r in &app_rows {
        items.push(serde_json::json!({
            "type": "organiser_application",
            "id": r.get::<String, _>("id"),
            "title": format!("Organiser Sign-Up Request: {}", r.get::<String, _>("organisation")),
            "applicantName": r.get::<String, _>("full_name"),
            "organisation": r.get::<String, _>("organisation"),
            "contactEmail": r.get::<String, _>("contact_email"),
            "contactMobile": r.get::<String, _>("contact_mobile"),
            "createdAt": r.get::<NaiveDateTime, _>("created_at"),
        }));
    }
    for r in &del_rows {
        items.push(serde_json::json!({
            "type": "deletion_request",
            "id": r.get::<String, _>("id"),
            "title": format!("DPDP Deletion Request: {}", r.get::<String, _>("requester_email")),
            "requesterEmail": r.get::<String, _>("requester_email"),
            "eventName": r.get::<Option<String>, _>("event_name"),
            "reason": r.get::<Option<String>, _>("reason"),
            "createdAt": r.get::<NaiveDateTime, _>("requested_at"),
        }));
    }
    for r in &tkt_rows {
        items.push(serde_json::json!({
            "type": "support_ticket",
            "id": r.get::<String, _>("id"),
            "title": format!("Support Ticket ({}): {}", r.get::<String, _>("priority"), r.get::<String, _>("subject")),
            "subject": r.get::<String, _>("subject"),
            "organisation": r.get::<String, _>("organisation"),
            "priority": r.get::<String, _>("priority"),
            "status": r.get::<String, _>("status"),
            "createdAt": r.get::<NaiveDateTime, _>("created_at"),
        }));
    }

    Ok(Json(serde_json::json!({
        "counts": {
            "eventRequests": ev_rows.len(),
            "organiserApplications": app_rows.len(),
            "deletionRequests": del_rows.len(),
            "supportTickets": tkt_rows.len(),
            "total": items.len(),
        },
        "data": items,
    })))
}

// ── Events ──────────────────────────────────────────────────────────────────

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ListEventsQuery {
    status: Option<String>,
    search: Option<String>,
    page: Option<i64>,
    page_size: Option<i64>,
}

async fn query_admin_events(
    state: &AppState,
    status_filter: Option<String>,
    search: Option<String>,
    page: i64,
    page_size: i64,
) -> AppResult<serde_json::Value> {
    let offset = (page.max(1) - 1) * page_size.clamp(1, 200);
    let limit = page_size.clamp(1, 200);
    let st = status_filter.unwrap_or_default().trim().to_uppercase();
    let q = search.unwrap_or_default().trim().to_string();
    let like = format!("%{q}%");

    let rows = sqlx::query(
        r#"SELECT e.id, e.slug, e.short_hash, e.name, e.description, e.venue,
                  e.start_at, e.end_at, e.expected_count, e.registration_url, e.status::text AS status,
                  e.rejection_reason, e.qr_url,
                  (NOW() BETWEEN e.start_at AND e.end_at AND e.status = 'PUBLISHED') AS is_happening_now,
                  o.id AS organiser_id, o.name AS organiser_name, o.organisation,
                  o.email AS organiser_email, o.mobile AS organiser_mobile,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id AND a.profile_completed = true) AS checked_in_count,
                  (SELECT COUNT(*) FROM connection_requests c WHERE c.event_id = e.id AND c.status = 'ACCEPTED') AS connection_count
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE e.status <> 'DELETED'
             AND ($1 = '' OR e.status::text = $1)
             AND ($2 = '' OR e.name ILIKE $3 OR e.venue ILIKE $3 OR o.organisation ILIKE $3 OR o.name ILIKE $3)
           ORDER BY CASE WHEN e.status = 'PENDING_APPROVAL' THEN 0 ELSE 1 END, e.created_at DESC
           LIMIT $4 OFFSET $5"#,
    )
    .bind(&st)
    .bind(&q)
    .bind(&like)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let total: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*)
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE e.status <> 'DELETED'
             AND ($1 = '' OR e.status::text = $1)
             AND ($2 = '' OR e.name ILIKE $3 OR e.venue ILIKE $3 OR o.organisation ILIKE $3 OR o.name ILIKE $3)"#,
    )
    .bind(&st)
    .bind(&q)
    .bind(&like)
    .fetch_one(&state.db)
    .await
    .unwrap_or(rows.len() as i64);

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let ac: i64 = r.get("attendee_count");
            let ci: i64 = r.get("checked_in_count");
            let cc: i64 = r.get("connection_count");
            let org_name: String = r.get("organiser_name");
            let org_org: String = r.get("organisation");
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "slug": r.get::<String, _>("slug"),
                "shortHash": r.get::<String, _>("short_hash"),
                "name": r.get::<String, _>("name"),
                "description": r.get::<String, _>("description"),
                "venue": r.get::<String, _>("venue"),
                "startAt": r.get::<NaiveDateTime, _>("start_at"),
                "endAt": r.get::<NaiveDateTime, _>("end_at"),
                "expectedCount": r.get::<Option<i32>, _>("expected_count"),
                "registrationUrl": r.get::<Option<String>, _>("registration_url"),
                "status": r.get::<String, _>("status"),
                "isHappeningNow": r.get::<bool, _>("is_happening_now"),
                "rejectionReason": r.get::<Option<String>, _>("rejection_reason"),
                "qrUrl": r.get::<Option<String>, _>("qr_url"),
                "attendeeCount": ac,
                "checkedInCount": ci,
                "connectionCount": cc,
                "organiserId": r.get::<String, _>("organiser_id"),
                "organiserName": org_name,
                "organisation": org_org,
                "organiserEmail": r.get::<String, _>("organiser_email"),
                "organiserMobile": r.get::<String, _>("organiser_mobile"),
                "organiser": {
                    "id": r.get::<String, _>("organiser_id"),
                    "name": org_name,
                    "organisation": org_org,
                    "email": r.get::<String, _>("organiser_email"),
                    "mobile": r.get::<String, _>("organiser_mobile"),
                },
                "_count": { "attendees": ac, "connections": cc },
            })
        })
        .collect();

    Ok(serde_json::json!({
        "data": data,
        "meta": {
            "page": page.max(1),
            "pageSize": limit,
            "totalItems": total,
            "totalPages": ((total as f64) / (limit as f64)).ceil() as i64,
        }
    }))
}

async fn admin_events(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListEventsQuery>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let res = query_admin_events(
        &state,
        q.status,
        q.search,
        q.page.unwrap_or(1),
        q.page_size.unwrap_or(50),
    )
    .await?;
    Ok(Json(res))
}

async fn admin_events_pending(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListEventsQuery>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let res = query_admin_events(
        &state,
        Some("PENDING_APPROVAL".to_string()),
        q.search,
        q.page.unwrap_or(1),
        q.page_size.unwrap_or(50),
    )
    .await?;
    Ok(Json(res))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdminCreateEventReq {
    name: String,
    description: Option<String>,
    venue: String,
    start_at: String,
    end_at: Option<String>,
    organiser_id: Option<String>,
    expected_count: Option<i32>,
    brand_primary: Option<String>,
    brand_secondary: Option<String>,
}

fn parse_dt(raw: &str) -> NaiveDateTime {
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(raw) {
        return dt.naive_utc();
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(raw, "%Y-%m-%dT%H:%M") {
        return dt;
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(raw, "%Y-%m-%dT%H:%M:%S") {
        return dt;
    }
    Utc::now().naive_utc()
}

async fn admin_create_event(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<AdminCreateEventReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let org_id = match req.organiser_id.filter(|s| !s.trim().is_empty()) {
        Some(id) => id,
        None => sqlx::query_scalar::<_, String>(
            "SELECT id FROM organisers ORDER BY created_at ASC LIMIT 1",
        )
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::BadRequest("No organiser exists yet to assign this event.".into()))?,
    };

    let start_at = parse_dt(&req.start_at);
    let end_at = req
        .end_at
        .as_deref()
        .map(parse_dt)
        .unwrap_or_else(|| start_at + chrono::Duration::hours(8));
    let id = generate_id("evt_");
    let slug_base: String = req
        .name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .trim_matches('-')
        .to_string();
    let short_hash = &generate_id("")[..8.min(generate_id("").len())];
    let slug = format!(
        "{}-{}",
        if slug_base.is_empty() { "event" } else { &slug_base },
        short_hash
    );
    let checkin_path = format!("/e/{slug}/checkin");
    let invite_path = format!("/e/{slug}");
    let qr_url = format!("{}{}", state.config.frontend_url, checkin_path);

    sqlx::query(
        r#"INSERT INTO events
            (id, organiser_id, slug, short_hash, name, description, start_at, end_at, venue,
             expected_count, brand_primary, brand_secondary, qr_url, status, reviewed_by_admin_id,
             reviewed_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PUBLISHED'::"EventStatus", $14, NOW(), NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(&org_id)
    .bind(&slug)
    .bind(short_hash)
    .bind(req.name.trim())
    .bind(req.description.unwrap_or_else(|| req.name.clone()))
    .bind(start_at)
    .bind(end_at)
    .bind(req.venue.trim())
    .bind(req.expected_count)
    .bind(req.brand_primary.unwrap_or_else(|| "#0E1F3D".into()))
    .bind(req.brand_secondary.unwrap_or_else(|| "#0D9488".into()))
    .bind(&qr_url)
    .bind(&user.sub)
    .execute(&state.db)
    .await?;

    write_audit(&state, &user.sub, "create_event", "event", Some(&id), serde_json::json!({ "name": req.name })).await;

    Ok(Json(serde_json::json!({
        "id": id,
        "slug": slug,
        "shortHash": short_hash,
        "name": req.name,
        "venue": req.venue,
        "startAt": start_at,
        "status": "PUBLISHED",
        "qrUrl": qr_url,
        "checkinPath": checkin_path,
        "invitePath": invite_path,
        "qrDataUrl": qr_svg_data_url(&qr_url),
    })))
}

async fn admin_get_event(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let r = sqlx::query(
        r#"SELECT e.id, e.slug, e.short_hash, e.name, e.description, e.venue,
                  e.start_at, e.end_at, e.expected_count, e.registration_url, e.status::text AS status,
                  e.rejection_reason, e.qr_url,
                  o.id AS organiser_id, o.name AS organiser_name, o.organisation,
                  o.email AS organiser_email, o.mobile AS organiser_mobile,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id AND a.profile_completed = true) AS checked_in_count,
                  (SELECT COUNT(*) FROM connection_requests c WHERE c.event_id = e.id AND c.status = 'ACCEPTED') AS connection_count
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE e.id = $1 LIMIT 1"#,
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    Ok(Json(serde_json::json!({
        "id": r.get::<String, _>("id"),
        "slug": r.get::<String, _>("slug"),
        "shortHash": r.get::<String, _>("short_hash"),
        "name": r.get::<String, _>("name"),
        "description": r.get::<String, _>("description"),
        "venue": r.get::<String, _>("venue"),
        "startAt": r.get::<NaiveDateTime, _>("start_at"),
        "endAt": r.get::<NaiveDateTime, _>("end_at"),
        "expectedCount": r.get::<Option<i32>, _>("expected_count"),
        "registrationUrl": r.get::<Option<String>, _>("registration_url"),
        "status": r.get::<String, _>("status"),
        "rejectionReason": r.get::<Option<String>, _>("rejection_reason"),
        "qrUrl": r.get::<Option<String>, _>("qr_url"),
        "attendeeCount": r.get::<i64, _>("attendee_count"),
        "checkedInCount": r.get::<i64, _>("checked_in_count"),
        "connectionCount": r.get::<i64, _>("connection_count"),
        "organiserId": r.get::<String, _>("organiser_id"),
        "organiserName": r.get::<String, _>("organiser_name"),
        "organisation": r.get::<String, _>("organisation"),
        "organiserEmail": r.get::<String, _>("organiser_email"),
        "organiserMobile": r.get::<String, _>("organiser_mobile"),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdminUpdateEventReq {
    name: Option<String>,
    description: Option<String>,
    venue: Option<String>,
    start_at: Option<String>,
    end_at: Option<String>,
    expected_count: Option<i32>,
    registration_url: Option<String>,
    status: Option<String>,
    organiser_id: Option<String>,
}

async fn admin_update_event(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<AdminUpdateEventReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let start_dt = req.start_at.as_deref().filter(|s| !s.trim().is_empty()).map(parse_dt);
    let end_dt = req.end_at.as_deref().filter(|s| !s.trim().is_empty()).map(parse_dt);
    let clean_status: Option<String> = req.status.as_deref().and_then(|s| {
        match s.trim().to_uppercase().as_str() {
            "DRAFT" => Some("DRAFT".to_string()),
            "PENDING_APPROVAL" => Some("PENDING_APPROVAL".to_string()),
            "PUBLISHED" => Some("PUBLISHED".to_string()),
            "REJECTED" => Some("REJECTED".to_string()),
            "DELETED" => Some("DELETED".to_string()),
            _ => None,
        }
    });

    let row = sqlx::query(
        r#"UPDATE events
           SET name = COALESCE($1, name),
               description = COALESCE($2, description),
               venue = COALESCE($3, venue),
               start_at = COALESCE($4, start_at),
               end_at = COALESCE($5, end_at),
               expected_count = COALESCE($6, expected_count),
               registration_url = COALESCE($7, registration_url),
               status = COALESCE($8::"EventStatus", status),
               organiser_id = COALESCE($9, organiser_id),
               updated_at = NOW()
           WHERE id = $10
           RETURNING id, slug, name, description, venue, start_at, end_at, expected_count, status::text AS status, organiser_id"#,
    )
    .bind(req.name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(req.description.as_deref().map(str::trim))
    .bind(req.venue.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(start_dt)
    .bind(end_dt)
    .bind(req.expected_count)
    .bind(req.registration_url.as_deref().map(str::trim))
    .bind(clean_status.as_deref())
    .bind(req.organiser_id.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    write_audit(
        &state,
        &user.sub,
        "update_event",
        "event",
        Some(&id),
        serde_json::json!({ "name": row.get::<String, _>("name"), "status": row.get::<String, _>("status") }),
    )
    .await;

    Ok(Json(serde_json::json!({
        "id": row.get::<String, _>("id"),
        "slug": row.get::<String, _>("slug"),
        "name": row.get::<String, _>("name"),
        "description": row.get::<String, _>("description"),
        "venue": row.get::<String, _>("venue"),
        "startAt": row.get::<NaiveDateTime, _>("start_at"),
        "endAt": row.get::<NaiveDateTime, _>("end_at"),
        "expectedCount": row.get::<Option<i32>, _>("expected_count"),
        "status": row.get::<String, _>("status"),
        "organiserId": row.get::<String, _>("organiser_id"),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdminCreateAttendeeReq {
    first_name: String,
    last_name: Option<String>,
    email: String,
    phone: Option<String>,
    company: Option<String>,
    designation: Option<String>,
    industry: Option<String>,
    business_type: Option<String>,
    city: Option<String>,
    role: Option<String>,
}

async fn admin_create_attendee(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
    Json(req): Json<AdminCreateAttendeeReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let email = req.email.trim().to_lowercase();
    if req.first_name.trim().is_empty() || !email.contains('@') {
        return Err(AppError::BadRequest("First name and valid email are required.".into()));
    }
    let ev_exists: Option<String> = sqlx::query_scalar("SELECT id FROM events WHERE id = $1 LIMIT 1")
        .bind(&event_id)
        .fetch_optional(&state.db)
        .await?;
    if ev_exists.is_none() {
        return Err(AppError::NotFound("Event not found.".into()));
    }

    let id = generate_id("att_");
    let role = match req.role.as_deref().unwrap_or("ATTENDEE").trim().to_uppercase().as_str() {
        "SPEAKER" => "SPEAKER",
        "VIP" => "VIP",
        "SPONSOR" => "SPONSOR",
        "EXHIBITOR" => "EXHIBITOR",
        _ => "ATTENDEE",
    };

    sqlx::query(
        r#"INSERT INTO attendees
            (id, event_id, first_name, last_name, email, phone, designation, company,
             business_type, industry, city, role, consent_given, consented_at, profile_completed,
             registered_at, last_active_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::"AttendeeRole", true, NOW(), true, NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(&event_id)
    .bind(req.first_name.trim())
    .bind(req.last_name.as_deref().unwrap_or("").trim())
    .bind(&email)
    .bind(req.phone.as_deref().unwrap_or("").trim())
    .bind(req.designation.as_deref().unwrap_or("Participant").trim())
    .bind(req.company.as_deref().unwrap_or("Independent").trim())
    .bind(req.business_type.as_deref().unwrap_or("General").trim())
    .bind(req.industry.as_deref().unwrap_or("Technology").trim())
    .bind(req.city.as_deref().unwrap_or("India").trim())
    .bind(role)
    .execute(&state.db)
    .await
    .map_err(|e| AppError::Conflict(format!("Could not add attendee (maybe duplicate email for this event): {e}")))?;

    write_audit(&state, &user.sub, "create_attendee", "attendee", Some(&id), serde_json::json!({ "eventId": event_id, "email": email })).await;
    Ok(Json(serde_json::json!({
        "id": id,
        "eventId": event_id,
        "email": email,
        "firstName": req.first_name.trim(),
        "role": role,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdminBroadcastReq {
    event_id: String,
    title: String,
    body: String,
}

async fn admin_broadcast_announcement(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<AdminBroadcastReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    if req.title.trim().is_empty() || req.body.trim().is_empty() {
        return Err(AppError::BadRequest("Title and message body are required.".into()));
    }
    let row = sqlx::query(
        "SELECT organiser_id, (SELECT COUNT(*) FROM attendees WHERE event_id = $1) AS cnt FROM events WHERE id = $1 LIMIT 1",
    )
    .bind(&req.event_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found.".into()))?;
    let org_id: String = row.get("organiser_id");
    let cnt: i64 = row.get("cnt");
    let ann_id = generate_id("ann_");

    sqlx::query(
        r#"INSERT INTO announcements (id, event_id, organiser_id, title, body, sent_at, recipient_count, opened_count)
           VALUES ($1, $2, $3, $4, $5, NOW(), $6, 0)"#,
    )
    .bind(&ann_id)
    .bind(&req.event_id)
    .bind(&org_id)
    .bind(req.title.trim())
    .bind(req.body.trim())
    .bind(cnt as i32)
    .execute(&state.db)
    .await?;

    state.broadcast_event(serde_json::json!({
        "channel": format!("event:{}", req.event_id),
        "event": "announcement",
        "payload": {
            "id": ann_id,
            "eventId": req.event_id,
            "title": req.title.trim(),
            "body": req.body.trim(),
            "fromAdmin": true,
        }
    }));

    write_audit(&state, &user.sub, "broadcast_announcement", "event", Some(&req.event_id), serde_json::json!({ "title": req.title.trim() })).await;
    Ok(Json(serde_json::json!({
        "id": ann_id,
        "eventId": req.event_id,
        "recipientCount": cnt,
        "message": "Announcement broadcast sent to event attendees.",
    })))
}

async fn approve_event(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let row = sqlx::query(
        r#"UPDATE events
           SET status = 'PUBLISHED'::"EventStatus",
               reviewed_by_admin_id = $1,
               reviewed_at = NOW(),
               rejection_reason = NULL,
               updated_at = NOW()
           WHERE id = $2
           RETURNING id, slug, short_hash, name, venue, start_at, organiser_id"#,
    )
    .bind(&user.sub)
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let slug: String = row.get("slug");
    let short_hash: String = row.get("short_hash");
    let name: String = row.get("name");
    let venue: String = row.get("venue");
    let start_at: NaiveDateTime = row.get("start_at");
    let organiser_id: String = row.get("organiser_id");

    let checkin_path = format!("/e/{slug}/checkin");
    let invite_path = format!("/e/{slug}");
    let qr_url = format!("{}{}", state.config.frontend_url, checkin_path);
    let _ = sqlx::query("UPDATE events SET qr_url = $1 WHERE id = $2")
        .bind(&qr_url)
        .bind(&id)
        .execute(&state.db)
        .await;

    write_audit(&state, &user.sub, "approve_event", "event", Some(&id), serde_json::json!({ "name": name })).await;

    state.broadcast_event(serde_json::json!({
        "channel": format!("organiser:{organiser_id}"),
        "event": "event:approved",
        "payload": { "eventId": id, "name": name, "slug": slug, "status": "PUBLISHED" }
    }));
    state.broadcast_event(serde_json::json!({
        "channel": "admins",
        "event": "event:approved",
        "payload": { "eventId": id, "name": name, "slug": slug, "status": "PUBLISHED" }
    }));

    Ok(Json(serde_json::json!({
        "id": id,
        "slug": slug,
        "shortHash": short_hash,
        "name": name,
        "venue": venue,
        "startAt": start_at,
        "status": "PUBLISHED",
        "qrUrl": qr_url,
        "checkinPath": checkin_path,
        "invitePath": invite_path,
        "qrDataUrl": qr_svg_data_url(&qr_url),
    })))
}

#[derive(Deserialize, Default)]
struct RejectBody {
    reason: Option<String>,
}

async fn reject_event(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    body: Option<Json<RejectBody>>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let reason = body
        .and_then(|b| b.0.reason)
        .map(|s| s.trim().to_string())
        .filter(|s| s.chars().count() >= 3)
        .ok_or_else(|| {
            AppError::BadRequest(
                "A rejection reason (at least 3 characters) is required to reject an event.".into(),
            )
        })?;

    let row = sqlx::query(
        r#"UPDATE events
           SET status = 'REJECTED'::"EventStatus",
               reviewed_by_admin_id = $1,
               reviewed_at = NOW(),
               rejection_reason = $2,
               updated_at = NOW()
           WHERE id = $3
           RETURNING id, name, organiser_id"#,
    )
    .bind(&user.sub)
    .bind(&reason)
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let organiser_id: String = row.get("organiser_id");
    let name: String = row.get("name");
    write_audit(&state, &user.sub, "reject_event", "event", Some(&id), serde_json::json!({ "reason": reason })).await;

    state.broadcast_event(serde_json::json!({
        "channel": format!("organiser:{organiser_id}"),
        "event": "event:rejected",
        "payload": { "eventId": id, "name": name, "reason": reason, "status": "REJECTED" }
    }));
    state.broadcast_event(serde_json::json!({
        "channel": "admins",
        "event": "event:rejected",
        "payload": { "eventId": id, "name": name, "reason": reason, "status": "REJECTED" }
    }));

    Ok(Json(serde_json::json!({ "id": id, "status": "REJECTED", "reason": reason })))
}

async fn archive_event(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let res = sqlx::query(
        "UPDATE events SET status = 'DELETED'::\"EventStatus\", updated_at = NOW() WHERE id = $1 AND status <> 'DELETED'",
    )
    .bind(&id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Event not found or already archived.".into()));
    }
    write_audit(&state, &user.sub, "archive_event", "event", Some(&id), serde_json::json!({})).await;
    Ok(Json(serde_json::json!({ "id": id, "status": "DELETED" })))
}

async fn generate_event_qr(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let row = sqlx::query(
        "SELECT id, slug, short_hash, name, venue, start_at, status::text AS status FROM events WHERE id = $1 LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let slug: String = row.get("slug");
    let checkin_path = format!("/e/{slug}/checkin");
    let invite_path = format!("/e/{slug}");
    let qr_url = format!("{}{}", state.config.frontend_url, checkin_path);

    Ok(Json(serde_json::json!({
        "id": row.get::<String, _>("id"),
        "slug": slug,
        "shortHash": row.get::<String, _>("short_hash"),
        "name": row.get::<String, _>("name"),
        "venue": row.get::<String, _>("venue"),
        "startAt": row.get::<NaiveDateTime, _>("start_at"),
        "status": row.get::<String, _>("status"),
        "qrUrl": qr_url,
        "checkinPath": checkin_path,
        "invitePath": invite_path,
        "qrDataUrl": qr_svg_data_url(&qr_url),
    })))
}

// ── Organisers CRUD ─────────────────────────────────────────────────────────

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct SearchPageQuery {
    search: Option<String>,
    status: Option<String>,
    role: Option<String>,
    event_id: Option<String>,
    page: Option<i64>,
    page_size: Option<i64>,
}

async fn admin_organisers(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<SearchPageQuery>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let limit = q.page_size.unwrap_or(50).clamp(1, 200);
    let offset = (q.page.unwrap_or(1).max(1) - 1) * limit;
    let search = q.search.unwrap_or_default().trim().to_string();
    let like = format!("%{search}%");

    let rows = sqlx::query(
        r#"SELECT o.id, o.name, o.organisation, o.email, o.mobile, o.status::text AS status, o.created_at,
                  (SELECT COUNT(*) FROM events e WHERE e.organiser_id = o.id AND e.status <> 'DELETED') AS event_count
           FROM organisers o
           WHERE ($1 = '' OR o.name ILIKE $2 OR o.organisation ILIKE $2 OR o.email ILIKE $2 OR o.mobile ILIKE $2)
           ORDER BY o.created_at DESC
           LIMIT $3 OFFSET $4"#,
    )
    .bind(&search)
    .bind(&like)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let ec: i64 = r.get("event_count");
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "name": r.get::<String, _>("name"),
                "organisation": r.get::<String, _>("organisation"),
                "email": r.get::<String, _>("email"),
                "mobile": r.get::<String, _>("mobile"),
                "status": r.get::<String, _>("status"),
                "eventCount": ec,
                "_count": { "events": ec },
                "createdAt": r.get::<NaiveDateTime, _>("created_at"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateOrganiserReq {
    name: String,
    organisation: String,
    email: String,
    mobile: Option<String>,
    password: String,
}

async fn admin_create_organiser(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<CreateOrganiserReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let name = req.name.trim().to_string();
    let org = req.organisation.trim().to_string();
    let email = req.email.trim().to_lowercase();
    let mobile = req.mobile.unwrap_or_else(|| "+919000000000".to_string()).trim().to_string();
    if name.is_empty() || org.is_empty() || !email.contains('@') {
        return Err(AppError::BadRequest("Name, organisation, and valid email are required.".into()));
    }
    if req.password.len() < 8 {
        return Err(AppError::BadRequest("Password must be at least 8 characters.".into()));
    }

    let existing_org: Option<String> =
        sqlx::query_scalar("SELECT id FROM organisers WHERE LOWER(email) = LOWER($1) LIMIT 1")
            .bind(&email)
            .fetch_optional(&state.db)
            .await?;
    if existing_org.is_some() {
        return Err(AppError::Conflict("An organiser with this email already exists.".into()));
    }

    let pwd = req.password.clone();
    let pw_hash = tokio::task::spawn_blocking(move || bcrypt::hash(&pwd, 12))
        .await
        .map_err(|e| AppError::Internal(format!("Hash join failed: {e}")))?
        .map_err(|e| AppError::Internal(format!("Hash failed: {e}")))?;

    let org_id = generate_id("org_");
    let mobile_norm = normalize_mobile(&mobile);

    let mut tx = state.db.begin().await?;
    let existing_user: Option<String> =
        sqlx::query_scalar("SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1")
            .bind(&email)
            .fetch_optional(&mut *tx)
            .await?;

    let user_id = if let Some(uid) = existing_user {
        uid
    } else {
        let uid = generate_id("usr_");
        sqlx::query(
            r#"INSERT INTO users
                (id, full_name, email, mobile, mobile_normalized, password_hash,
                 status, email_verified_at, can_attend, can_organise, is_admin, default_portal, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE'::"AccountStatus", NOW(), true, true, false, 'ORGANISER'::"DefaultPortal", NOW(), NOW())"#,
        )
        .bind(&uid)
        .bind(&name)
        .bind(&email)
        .bind(&mobile)
        .bind(&mobile_norm)
        .bind(&pw_hash)
        .execute(&mut *tx)
        .await?;
        uid
    };

    sqlx::query(
        r#"INSERT INTO organisers
            (id, user_id, name, organisation, email, password_hash, mobile, status, email_verified_at, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE'::"OrganiserStatus", NOW(), NOW(), NOW())"#,
    )
    .bind(&org_id)
    .bind(&user_id)
    .bind(&name)
    .bind(&org)
    .bind(&email)
    .bind(&pw_hash)
    .bind(&mobile)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        r#"UPDATE users
           SET can_attend = true, can_organise = true, organiser_id = $1,
               password_hash = COALESCE(password_hash, $2),
               default_portal = CASE WHEN is_admin THEN 'ADMIN'::"DefaultPortal" ELSE 'ORGANISER'::"DefaultPortal" END,
               updated_at = NOW()
           WHERE id = $3"#,
    )
    .bind(&org_id)
    .bind(&pw_hash)
    .bind(&user_id)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    write_audit(&state, &user.sub, "create_organiser", "organiser", Some(&org_id), serde_json::json!({ "email": email, "organisation": org })).await;

    Ok(Json(serde_json::json!({
        "id": org_id,
        "userId": user_id,
        "name": name,
        "organisation": org,
        "email": email,
        "mobile": mobile,
        "status": "ACTIVE",
        "eventCount": 0,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateOrganiserReq {
    name: Option<String>,
    organisation: Option<String>,
    email: Option<String>,
    mobile: Option<String>,
}

async fn update_organiser(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<UpdateOrganiserReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let row = sqlx::query(
        r#"UPDATE organisers
           SET name = COALESCE($1, name),
               organisation = COALESCE($2, organisation),
               email = COALESCE($3, email),
               mobile = COALESCE($4, mobile),
               updated_at = NOW()
           WHERE id = $5
           RETURNING id, name, organisation, email, mobile, status::text AS status"#,
    )
    .bind(req.name.as_deref().map(str::trim))
    .bind(req.organisation.as_deref().map(str::trim))
    .bind(req.email.as_deref().map(|s| s.trim().to_lowercase()))
    .bind(req.mobile.as_deref().map(str::trim))
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Organiser not found".into()))?;

    let _ = sqlx::query(
        "UPDATE users SET full_name = COALESCE($1, full_name), mobile = COALESCE($2, mobile), updated_at = NOW() WHERE organiser_id = $3",
    )
    .bind(req.name.as_deref().map(str::trim))
    .bind(req.mobile.as_deref().map(str::trim))
    .bind(&id)
    .execute(&state.db)
    .await;

    write_audit(&state, &user.sub, "update_organiser_data", "organiser", Some(&id), serde_json::json!({})).await;

    Ok(Json(serde_json::json!({
        "id": row.get::<String, _>("id"),
        "name": row.get::<String, _>("name"),
        "organisation": row.get::<String, _>("organisation"),
        "email": row.get::<String, _>("email"),
        "mobile": row.get::<String, _>("mobile"),
        "status": row.get::<String, _>("status"),
    })))
}

#[derive(Deserialize, Default)]
struct DeleteConfirm {
    confirm: Option<bool>,
    reason: Option<String>,
}

async fn delete_organiser(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Query(q): Query<DeleteConfirm>,
    body: Option<Json<DeleteConfirm>>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let confirmed = q.confirm.unwrap_or(false)
        || body.as_ref().and_then(|b| b.0.confirm).unwrap_or(false);
    if !confirmed {
        return Err(AppError::BadRequest(
            "Permanent organiser deletion requires explicit confirmation (confirm=true).".into(),
        ));
    }
    let reason = body
        .and_then(|b| b.0.reason)
        .or(q.reason)
        .unwrap_or_default()
        .trim()
        .to_string();

    let exists: Option<String> =
        sqlx::query_scalar("SELECT id FROM organisers WHERE id = $1 LIMIT 1")
            .bind(&id)
            .fetch_optional(&state.db)
            .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("Organiser not found.".into()));
    }

    let event_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM events WHERE organiser_id = $1 AND status <> 'DELETED'",
    )
    .bind(&id)
    .fetch_one(&state.db)
    .await?;

    if event_count > 0 {
        return Err(AppError::BadRequest(format!(
            "This organiser owns {event_count} active event(s). Archive their events or suspend the organiser instead."
        )));
    }

    let mut tx = state.db.begin().await?;
    let deleted_event_ids: Vec<String> = sqlx::query_scalar(
        "SELECT id FROM events WHERE organiser_id = $1 AND status = 'DELETED'",
    )
    .bind(&id)
    .fetch_all(&mut *tx)
    .await?;

    if !deleted_event_ids.is_empty() {
        let deleted_att_ids: Vec<String> = sqlx::query_scalar(
            "SELECT id FROM attendees WHERE event_id = ANY($1)",
        )
        .bind(&deleted_event_ids)
        .fetch_all(&mut *tx)
        .await?;

        if !deleted_att_ids.is_empty() {
            sqlx::query("DELETE FROM chat_messages WHERE sender_id = ANY($1)")
                .bind(&deleted_att_ids)
                .execute(&mut *tx)
                .await?;
            sqlx::query("DELETE FROM notifications WHERE attendee_id = ANY($1)")
                .bind(&deleted_att_ids)
                .execute(&mut *tx)
                .await?;
            sqlx::query("DELETE FROM saved_contacts WHERE attendee_id = ANY($1)")
                .bind(&deleted_att_ids)
                .execute(&mut *tx)
                .await?;
        }

        sqlx::query("DELETE FROM chat_messages WHERE conversation_id IN (SELECT id FROM conversations WHERE event_id = ANY($1))")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM conversations WHERE event_id = ANY($1)")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM saved_contacts WHERE event_id = ANY($1)")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM connection_notes WHERE event_id = ANY($1)")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM connection_requests WHERE event_id = ANY($1)")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM profile_views WHERE event_id = ANY($1)")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM match_scores WHERE event_id = ANY($1)")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM activities WHERE event_id = ANY($1)")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE data_deletion_requests SET event_id = NULL WHERE event_id = ANY($1)")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM announcements WHERE event_id = ANY($1)")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM attendees WHERE event_id = ANY($1)")
            .bind(&deleted_event_ids)
            .execute(&mut *tx)
            .await?;
    }

    sqlx::query(
        r#"UPDATE users
           SET can_organise = false,
               organiser_id = NULL,
               default_portal = CASE WHEN is_admin THEN 'ADMIN'::"DefaultPortal" ELSE 'ATTENDEE'::"DefaultPortal" END,
               updated_at = NOW()
           WHERE organiser_id = $1"#,
    )
    .bind(&id)
    .execute(&mut *tx)
    .await?;
    sqlx::query("UPDATE audit_logs SET actor_id = NULL WHERE actor_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM support_tickets WHERE organiser_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM announcements WHERE organiser_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM events WHERE organiser_id = $1 AND status = 'DELETED'")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    let del_res = sqlx::query("DELETE FROM organisers WHERE id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    if del_res.rows_affected() == 0 {
        return Err(AppError::NotFound("Organiser could not be removed.".into()));
    }
    tx.commit().await?;

    write_audit(&state, &user.sub, "delete_organiser", "organiser", Some(&id), serde_json::json!({ "reason": reason })).await;
    Ok(Json(serde_json::json!({ "deletedId": id, "message": "Organiser removed successfully." })))
}

#[derive(Deserialize)]
struct ToggleOrgStatus {
    status: String,
}

async fn set_org_status(state: &AppState, admin_id: &str, id: &str, status: &str) -> AppResult<Json<serde_json::Value>> {
    let st = if status.eq_ignore_ascii_case("SUSPENDED") {
        "SUSPENDED"
    } else {
        "ACTIVE"
    };
    let res = sqlx::query(
        "UPDATE organisers SET status = $1::\"OrganiserStatus\", updated_at = NOW() WHERE id = $2",
    )
    .bind(st)
    .bind(id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Organiser not found.".into()));
    }
    // Keep linked unified `users` status in sync and revoke refresh tokens on suspend
    let user_status = if st == "SUSPENDED" { "SUSPENDED" } else { "ACTIVE" };
    let _ = sqlx::query(
        "UPDATE users SET status = $1::\"AccountStatus\", updated_at = NOW() WHERE organiser_id = $2",
    )
    .bind(user_status)
    .bind(id)
    .execute(&state.db)
    .await;
    if st == "SUSPENDED" {
        let _ = sqlx::query(
            "UPDATE refresh_tokens SET revoked_at = NOW()
             WHERE user_id IN (SELECT id FROM users WHERE organiser_id = $1) AND revoked_at IS NULL",
        )
        .bind(id)
        .execute(&state.db)
        .await;
    }
    write_audit(state, admin_id, "organiser_status_change", "organiser", Some(id), serde_json::json!({ "status": st })).await;
    Ok(Json(serde_json::json!({ "id": id, "status": st })))
}

async fn toggle_organiser_status(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<ToggleOrgStatus>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    set_org_status(&state, &user.sub, &id, &req.status).await
}

async fn suspend_organiser(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    set_org_status(&state, &user.sub, &id, "SUSPENDED").await
}

async fn activate_organiser(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    set_org_status(&state, &user.sub, &id, "ACTIVE").await
}

// ── Attendees CRUD ──────────────────────────────────────────────────────────

async fn admin_attendees(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<SearchPageQuery>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let limit = q.page_size.unwrap_or(60).clamp(1, 200);
    let offset = (q.page.unwrap_or(1).max(1) - 1) * limit;
    let search = q.search.unwrap_or_default().trim().to_string();
    let like = format!("%{search}%");
    let event_id = q.event_id.unwrap_or_default().trim().to_string();

    let rows = sqlx::query(
        r#"SELECT a.id, a.first_name, a.last_name, a.email, a.phone, a.company, a.designation,
                  a.industry, a.city, a.role::text AS role, a.is_paused, a.registered_at,
                  e.id AS event_id, e.name AS event_name
           FROM attendees a
           JOIN events e ON e.id = a.event_id
           WHERE ($1 = '' OR a.event_id = $1)
             AND ($2 = '' OR a.first_name ILIKE $3 OR a.last_name ILIKE $3 OR a.email ILIKE $3 OR a.phone ILIKE $3 OR a.company ILIKE $3 OR a.city ILIKE $3)
           ORDER BY a.registered_at DESC
           LIMIT $4 OFFSET $5"#,
    )
    .bind(&event_id)
    .bind(&search)
    .bind(&like)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let first: String = r.get("first_name");
            let last: String = r.get("last_name");
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "firstName": first,
                "lastName": last,
                "fullName": format!("{first} {last}").trim(),
                "email": r.get::<String, _>("email"),
                "phone": r.get::<String, _>("phone"),
                "company": r.get::<String, _>("company"),
                "designation": r.get::<String, _>("designation"),
                "industry": r.get::<String, _>("industry"),
                "city": r.get::<String, _>("city"),
                "role": r.get::<String, _>("role"),
                "isPaused": r.get::<bool, _>("is_paused"),
                "eventId": r.get::<String, _>("event_id"),
                "eventName": r.get::<String, _>("event_name"),
                "registeredAt": r.get::<NaiveDateTime, _>("registered_at"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateAttendeeReq {
    first_name: Option<String>,
    last_name: Option<String>,
    email: Option<String>,
    phone: Option<String>,
    company: Option<String>,
    designation: Option<String>,
    industry: Option<String>,
    city: Option<String>,
    role: Option<String>,
    is_paused: Option<bool>,
}

async fn update_attendee(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<UpdateAttendeeReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let row = sqlx::query(
        r#"UPDATE attendees
           SET first_name = COALESCE($1, first_name),
               last_name = COALESCE($2, last_name),
               email = COALESCE($3, email),
               phone = COALESCE($4, phone),
               company = COALESCE($5, company),
               designation = COALESCE($6, designation),
               industry = COALESCE($7, industry),
               city = COALESCE($8, city),
               role = COALESCE($9::"AttendeeRole", role),
               is_paused = COALESCE($10, is_paused)
           WHERE id = $11
           RETURNING id, first_name, last_name, email, phone, company, designation, industry, city, role::text AS role, is_paused"#,
    )
    .bind(req.first_name.as_deref().map(str::trim))
    .bind(req.last_name.as_deref().map(str::trim))
    .bind(req.email.as_deref().map(|s| s.trim().to_lowercase()))
    .bind(req.phone.as_deref().map(str::trim))
    .bind(req.company.as_deref().map(str::trim))
    .bind(req.designation.as_deref().map(str::trim))
    .bind(req.industry.as_deref().map(str::trim))
    .bind(req.city.as_deref().map(str::trim))
    .bind(req.role.as_deref())
    .bind(req.is_paused)
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Attendee not found".into()))?;

    write_audit(&state, &user.sub, "update_attendee_data", "attendee", Some(&id), serde_json::json!({})).await;
    Ok(Json(serde_json::json!({
        "id": row.get::<String, _>("id"),
        "firstName": row.get::<String, _>("first_name"),
        "lastName": row.get::<String, _>("last_name"),
        "email": row.get::<String, _>("email"),
        "phone": row.get::<String, _>("phone"),
        "company": row.get::<String, _>("company"),
        "designation": row.get::<String, _>("designation"),
        "industry": row.get::<String, _>("industry"),
        "city": row.get::<String, _>("city"),
        "role": row.get::<String, _>("role"),
        "isPaused": row.get::<bool, _>("is_paused"),
    })))
}

async fn delete_attendee(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM connection_requests WHERE sender_id = $1 OR receiver_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM chat_messages WHERE sender_id = $1 OR conversation_id IN (SELECT id FROM conversations WHERE participant_a_id = $1 OR participant_b_id = $1)")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM conversations WHERE participant_a_id = $1 OR participant_b_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM notifications WHERE attendee_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM saved_contacts WHERE attendee_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM profile_views WHERE viewer_id = $1 OR viewed_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM connection_notes WHERE author_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM match_scores WHERE attendee_id = $1 OR target_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM activities WHERE attendee_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    let res = sqlx::query("DELETE FROM attendees WHERE id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Attendee not found.".into()));
    }
    tx.commit().await?;

    write_audit(&state, &user.sub, "delete_attendee", "attendee", Some(&id), serde_json::json!({})).await;
    Ok(Json(serde_json::json!({ "deletedId": id, "message": "Attendee removed successfully." })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PauseReq {
    is_paused: bool,
}

async fn toggle_attendee_pause(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<PauseReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    sqlx::query("UPDATE attendees SET is_paused = $1 WHERE id = $2")
        .bind(req.is_paused)
        .bind(&id)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "id": id, "isPaused": req.is_paused })))
}

#[derive(Deserialize)]
struct RoleReq {
    role: String,
}

async fn update_attendee_role(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<RoleReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    sqlx::query("UPDATE attendees SET role = $1::\"AttendeeRole\" WHERE id = $2")
        .bind(&req.role)
        .bind(&id)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "id": id, "role": req.role })))
}

// ── Unified Users ───────────────────────────────────────────────────────────

async fn admin_users(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<SearchPageQuery>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let limit = q.page_size.unwrap_or(100).clamp(1, 200);
    let offset = (q.page.unwrap_or(1).max(1) - 1) * limit;
    let search = q.search.unwrap_or_default().trim().to_string();
    let like = format!("%{search}%");
    let status_filter = q.status.unwrap_or_default().trim().to_uppercase();
    let role_filter = q.role.unwrap_or_default().trim().to_lowercase();

    let rows = sqlx::query(
        r#"SELECT u.id, u.full_name, u.email, u.mobile, u.admin_login_id, u.status::text AS status,
                  u.blocked_reason, u.can_attend, u.can_organise, u.is_admin,
                  (u.email_verified_at IS NOT NULL) AS email_verified,
                  u.last_login_at, u.created_at,
                  (SELECT COUNT(*) FROM events e WHERE e.owner_user_id = u.id OR (u.organiser_id IS NOT NULL AND e.organiser_id = u.organiser_id)) AS events_owned,
                  (SELECT COUNT(*) FROM attendees a WHERE a.user_id = u.id OR LOWER(a.email) = LOWER(u.email)) AS events_attended
           FROM users u
           WHERE ($1 = '' OR u.full_name ILIKE $2 OR u.email ILIKE $2 OR COALESCE(u.mobile,'') ILIKE $2 OR COALESCE(u.admin_login_id,'') ILIKE $2)
             AND ($3 = '' OR u.status::text = $3)
             AND ($4 = ''
                  OR ($4 = 'admin' AND u.is_admin = true)
                  OR ($4 = 'organiser' AND u.can_organise = true)
                  OR ($4 = 'attendee' AND u.can_attend = true AND u.can_organise = false AND u.is_admin = false))
           ORDER BY u.created_at DESC
           LIMIT $5 OFFSET $6"#,
    )
    .bind(&search)
    .bind(&like)
    .bind(&status_filter)
    .bind(&role_filter)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "fullName": r.get::<String, _>("full_name"),
                "email": r.get::<String, _>("email"),
                "mobile": r.get::<Option<String>, _>("mobile"),
                "adminLoginId": r.get::<Option<String>, _>("admin_login_id"),
                "status": r.get::<String, _>("status"),
                "blockedReason": r.get::<Option<String>, _>("blocked_reason"),
                "emailVerified": r.get::<bool, _>("email_verified"),
                "capabilities": {
                    "attendee": r.get::<bool, _>("can_attend"),
                    "organiser": r.get::<bool, _>("can_organise"),
                    "admin": r.get::<bool, _>("is_admin"),
                },
                "eventsOwned": r.get::<i64, _>("events_owned"),
                "eventsAttended": r.get::<i64, _>("events_attended"),
                "lastLoginAt": r.get::<Option<NaiveDateTime>, _>("last_login_at"),
                "createdAt": r.get::<NaiveDateTime, _>("created_at"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize, Default)]
struct BlockUserReq {
    reason: Option<String>,
}

#[derive(Deserialize)]
struct SetUserStatusReq {
    status: String,
    reason: Option<String>,
}

async fn apply_user_account_status(
    state: &AppState,
    admin: &AuthUser,
    target_id: &str,
    next_status: &str,
    reason: Option<String>,
) -> AppResult<Json<serde_json::Value>> {
    let normalized = match next_status.trim().to_uppercase().as_str() {
        "ACTIVE" => "ACTIVE",
        "SUSPENDED" => "SUSPENDED",
        "BLOCKED" => "BLOCKED",
        _ => {
            return Err(AppError::BadRequest(
                "Invalid account status. Use ACTIVE, SUSPENDED, or BLOCKED.".into(),
            ));
        }
    };

    let target_email: Option<String> =
        sqlx::query_scalar("SELECT email FROM users WHERE id = $1 LIMIT 1")
            .bind(target_id)
            .fetch_optional(&state.db)
            .await?;
    let Some(t_email) = target_email else {
        return Err(AppError::NotFound("User not found.".into()));
    };

    // Prevent administrator from blocking or suspending their own account (by ID or email)
    if normalized != "ACTIVE"
        && (target_id == admin.effective_user_id()
            || target_id == admin.sub
            || t_email.eq_ignore_ascii_case(admin.email.trim()))
    {
        return Err(AppError::BadRequest(
            "You cannot block or suspend your own admin account.".into(),
        ));
    }

    let clean_reason: Option<String> = if normalized == "ACTIVE" {
        None
    } else {
        Some(
            reason
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    if normalized == "SUSPENDED" {
                        "Suspended by Admin".to_string()
                    } else {
                        "Blocked by Admin".to_string()
                    }
                }),
        )
    };

    sqlx::query(
        "UPDATE users SET status = $1::\"AccountStatus\", blocked_reason = $2, updated_at = NOW() WHERE id = $3",
    )
    .bind(normalized)
    .bind(clean_reason.as_deref())
    .bind(target_id)
    .execute(&state.db)
    .await?;

    let org_status = if normalized == "ACTIVE" {
        "ACTIVE"
    } else {
        "SUSPENDED"
    };
    let _ = sqlx::query(
        "UPDATE organisers SET status = $1::\"OrganiserStatus\", updated_at = NOW()
         WHERE user_id = $2 OR id = (SELECT organiser_id FROM users WHERE id = $2)",
    )
    .bind(org_status)
    .bind(target_id)
    .execute(&state.db)
    .await;

    if normalized != "ACTIVE" {
        let _ = sqlx::query(
            "UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL",
        )
        .bind(target_id)
        .execute(&state.db)
        .await;
    }

    let audit_action = match normalized {
        "BLOCKED" => "block_user",
        "SUSPENDED" => "suspend_user",
        _ => "unblock_user",
    };
    write_audit(
        state,
        &admin.sub,
        audit_action,
        "user",
        Some(target_id),
        serde_json::json!({ "status": normalized, "reason": clean_reason }),
    )
    .await;

    Ok(Json(serde_json::json!({
        "id": target_id,
        "status": normalized,
        "reason": clean_reason,
    })))
}

async fn block_user(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    body: Option<Json<BlockUserReq>>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let reason = body.and_then(|b| b.0.reason);
    apply_user_account_status(&state, &user, &id, "BLOCKED", reason).await
}

async fn unblock_user(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    apply_user_account_status(&state, &user, &id, "ACTIVE", None).await
}

async fn set_user_status(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<SetUserStatusReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    apply_user_account_status(&state, &user, &id, &req.status, req.reason).await
}

// ── Organiser Applications ──────────────────────────────────────────────────

async fn admin_organiser_applications(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<SearchPageQuery>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let st = q.status.unwrap_or_default().trim().to_uppercase();
    let rows = sqlx::query(
        r#"SELECT oa.id, oa.user_id, oa.organisation, oa.contact_email, oa.contact_mobile,
                  oa.website_url, oa.description, oa.status::text AS status,
                  oa.rejection_reason, oa.created_at, oa.reviewed_at,
                  u.full_name, u.email AS user_email
           FROM organiser_applications oa
           JOIN users u ON u.id = oa.user_id
           WHERE ($1 = '' OR oa.status::text = $1)
           ORDER BY oa.created_at DESC
           LIMIT 100"#,
    )
    .bind(&st)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let org: String = r.get("organisation");
            let full_name: String = r.get("full_name");
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "userId": r.get::<String, _>("user_id"),
                "organisation": org,
                "organisationName": org,
                "contactName": full_name,
                "contactEmail": r.get::<String, _>("contact_email"),
                "contactMobile": r.get::<String, _>("contact_mobile"),
                "website": r.get::<Option<String>, _>("website_url"),
                "websiteUrl": r.get::<Option<String>, _>("website_url"),
                "notes": r.get::<Option<String>, _>("description"),
                "description": r.get::<Option<String>, _>("description"),
                "status": r.get::<String, _>("status"),
                "rejectionReason": r.get::<Option<String>, _>("rejection_reason"),
                "createdAt": r.get::<NaiveDateTime, _>("created_at"),
                "user": {
                    "fullName": full_name,
                    "email": r.get::<String, _>("user_email"),
                }
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data })))
}

async fn approve_organiser_application(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;

    let app = sqlx::query(
        r#"SELECT oa.id, oa.user_id, oa.organisation, oa.contact_email, oa.contact_mobile,
                  oa.status::text AS app_status,
                  u.full_name, u.email AS user_email, u.password_hash, u.organiser_id
           FROM organiser_applications oa
           JOIN users u ON u.id = oa.user_id
           WHERE oa.id = $1 LIMIT 1"#,
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Organiser application not found".into()))?;

    let app_status: String = app.get("app_status");
    if app_status != "PENDING" {
        return Err(AppError::Conflict(format!(
            "Organiser application is already {}.",
            app_status.to_lowercase()
        )));
    }

    let user_id: String = app.get("user_id");
    let full_name: String = app.get("full_name");
    let org_name: String = app.get("organisation");
    let user_email: String = app.get("user_email");
    let contact_mobile: String = app.get("contact_mobile");
    let pw_hash: String = match app.get::<Option<String>, _>("password_hash") {
        Some(h) if !h.trim().is_empty() => h,
        _ => {
            let random_secret = format!("{}{}", generate_id("rnd_"), generate_id("pwd_"));
            tokio::task::spawn_blocking(move || bcrypt::hash(&random_secret, 12))
                .await
                .map_err(|e| AppError::Internal(format!("Hash join failed: {e}")))?
                .map_err(|e| AppError::Internal(format!("Hash failed: {e}")))?
        }
    };

    let mut tx = state.db.begin().await?;

    let existing_org_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM organisers WHERE user_id = $1 OR LOWER(email) = LOWER($2) LIMIT 1",
    )
    .bind(&user_id)
    .bind(&user_email)
    .fetch_optional(&mut *tx)
    .await?;

    let org_id = if let Some(oid) = existing_org_id {
        sqlx::query(
            "UPDATE organisers SET user_id = $1, organisation = $2, status = 'ACTIVE'::\"OrganiserStatus\", updated_at = NOW() WHERE id = $3",
        )
        .bind(&user_id)
        .bind(&org_name)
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
        .bind(&user_id)
        .bind(&full_name)
        .bind(&org_name)
        .bind(&user_email)
        .bind(&pw_hash)
        .bind(&contact_mobile)
        .execute(&mut *tx)
        .await?;
        oid
    };

    // Grant organiser capability WHILE keeping can_attend = true!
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
    .bind(&user_id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        r#"UPDATE organiser_applications
           SET status = 'APPROVED'::"ApplicationStatus",
               reviewed_by_user_id = $1,
               reviewed_at = NOW(),
               rejection_reason = NULL,
               updated_at = NOW()
           WHERE id = $2"#,
    )
    .bind(user.effective_user_id())
    .bind(&id)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    write_audit(&state, &user.sub, "approve_organiser_application", "organiser_application", Some(&id), serde_json::json!({ "organiserId": org_id, "organisation": org_name })).await;

    Ok(Json(serde_json::json!({
        "id": id,
        "status": "APPROVED",
        "organiserId": org_id,
        "message": format!("{full_name} ({org_name}) approved as Organiser!")
    })))
}

async fn reject_organiser_application(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    body: Option<Json<RejectBody>>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let reason = body
        .and_then(|b| b.0.reason)
        .map(|s| s.trim().to_string())
        .filter(|s| s.chars().count() >= 3)
        .ok_or_else(|| {
            AppError::BadRequest(
                "A rejection reason (at least 3 characters) is required.".into(),
            )
        })?;

    let app_status: Option<String> = sqlx::query_scalar(
        "SELECT status::text FROM organiser_applications WHERE id = $1 LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?;
    let Some(cur_status) = app_status else {
        return Err(AppError::NotFound("Organiser application not found.".into()));
    };
    if cur_status != "PENDING" {
        return Err(AppError::Conflict(format!(
            "Organiser application is already {}.",
            cur_status.to_lowercase()
        )));
    }

    let res = sqlx::query(
        r#"UPDATE organiser_applications
           SET status = 'REJECTED'::"ApplicationStatus",
               reviewed_by_user_id = $1,
               reviewed_at = NOW(),
               rejection_reason = $2,
               updated_at = NOW()
           WHERE id = $3 AND status = 'PENDING'"#,
    )
    .bind(user.effective_user_id())
    .bind(&reason)
    .bind(&id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Organiser application not found.".into()));
    }

    write_audit(&state, &user.sub, "reject_organiser_application", "organiser_application", Some(&id), serde_json::json!({ "reason": reason })).await;
    Ok(Json(serde_json::json!({ "id": id, "status": "REJECTED", "reason": reason })))
}

// ── Admin Accounts ──────────────────────────────────────────────────────────

async fn list_admins(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let rows = sqlx::query(
        r#"SELECT id, full_name, email, mobile, admin_login_id, status::text AS status, last_login_at, created_at
           FROM users WHERE is_admin = true ORDER BY created_at ASC"#,
    )
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "userId": r.get::<String, _>("id"),
                "fullName": r.get::<String, _>("full_name"),
                "email": r.get::<String, _>("email"),
                "mobile": r.get::<Option<String>, _>("mobile"),
                "adminLoginId": r.get::<Option<String>, _>("admin_login_id"),
                "status": r.get::<String, _>("status"),
                "lastLoginAt": r.get::<Option<NaiveDateTime>, _>("last_login_at"),
                "createdAt": r.get::<NaiveDateTime, _>("created_at"),
            })
        })
        .collect();
    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateAdminReq {
    full_name: String,
    email: String,
    mobile: Option<String>,
    admin_login_id: Option<String>,
    password: String,
}

async fn create_admin(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<CreateAdminReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    if req.password.len() < 8 {
        return Err(AppError::BadRequest("Admin password must be at least 8 characters.".into()));
    }
    let email = req.email.trim().to_lowercase();
    let pwd = req.password.clone();
    let pw_hash = tokio::task::spawn_blocking(move || bcrypt::hash(&pwd, 12))
        .await
        .map_err(|e| AppError::Internal(format!("Hash join failed: {e}")))?
        .map_err(|e| AppError::Internal(format!("Hash failed: {e}")))?;
    let sa_id = generate_id("sa_");
    let user_id = generate_id("usr_");
    let admin_login_id = req
        .admin_login_id
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.trim().to_uppercase())
        .unwrap_or_else(|| format!("VIMS-ADM-{:03}", rand::random::<u16>() % 900 + 100));
    let mobile_norm = req.mobile.as_deref().and_then(normalize_mobile);

    let mut tx = state.db.begin().await?;
    sqlx::query(
        r#"INSERT INTO super_admins (id, email, admin_login_id, user_id, password_hash, name, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())"#,
    )
    .bind(&sa_id)
    .bind(&email)
    .bind(&admin_login_id)
    .bind(&user_id)
    .bind(&pw_hash)
    .bind(req.full_name.trim())
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        r#"INSERT INTO users
            (id, full_name, email, mobile, mobile_normalized, admin_login_id, password_hash,
             status, email_verified_at, can_attend, can_organise, is_admin, default_portal, super_admin_id, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE'::"AccountStatus", NOW(), true, true, true, 'ADMIN'::"DefaultPortal", $8, NOW(), NOW())"#,
    )
    .bind(&user_id)
    .bind(req.full_name.trim())
    .bind(&email)
    .bind(req.mobile.as_deref())
    .bind(&mobile_norm)
    .bind(&admin_login_id)
    .bind(&pw_hash)
    .bind(&sa_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    write_audit(&state, &user.sub, "create_admin", "user", Some(&user_id), serde_json::json!({ "email": email, "adminLoginId": admin_login_id })).await;

    Ok(Json(serde_json::json!({
        "userId": user_id,
        "adminLoginId": admin_login_id,
        "email": email,
        "fullName": req.full_name.trim(),
        "status": "ACTIVE",
    })))
}

#[derive(Deserialize)]
struct AdminStatusReq {
    status: String,
}

async fn update_admin_status(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<AdminStatusReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    if id == user.effective_user_id() || id == user.sub {
        return Err(AppError::BadRequest("You cannot change your own admin status.".into()));
    }
    let st = if req.status.eq_ignore_ascii_case("ACTIVE") {
        "ACTIVE"
    } else {
        "BLOCKED"
    };
    let res = sqlx::query(
        "UPDATE users SET status = $1::\"AccountStatus\", updated_at = NOW() WHERE id = $2",
    )
    .bind(st)
    .bind(&id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Admin account not found.".into()));
    }
    if st != "ACTIVE" {
        let _ = sqlx::query("UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL")
            .bind(&id)
            .execute(&state.db)
            .await;
    }
    write_audit(&state, &user.sub, "update_admin_status", "user", Some(&id), serde_json::json!({ "status": st })).await;
    Ok(Json(serde_json::json!({ "userId": id, "status": st })))
}

// ── Deletion Requests ───────────────────────────────────────────────────────

async fn list_deletion_requests(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let rows = sqlx::query(
        r#"SELECT d.id, d.requester_email, d.event_id, d.reason, d.status::text AS status, d.requested_at,
                  e.name AS event_name
           FROM data_deletion_requests d
           LEFT JOIN events e ON e.id = d.event_id
           WHERE d.status = 'PENDING'
           ORDER BY d.requested_at DESC
           LIMIT 100"#,
    )
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let ev_name: Option<String> = r.get("event_name");
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "requesterEmail": r.get::<String, _>("requester_email"),
                "eventId": r.get::<Option<String>, _>("event_id"),
                "reason": r.get::<Option<String>, _>("reason"),
                "status": r.get::<String, _>("status"),
                "requestedAt": r.get::<NaiveDateTime, _>("requested_at"),
                "event": ev_name.map(|n| serde_json::json!({ "name": n })),
            })
        })
        .collect();
    Ok(Json(serde_json::json!({ "data": data })))
}

async fn approve_deletion_request(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let res = sqlx::query(
        r#"UPDATE data_deletion_requests
           SET status = 'COMPLETED'::"DeletionRequestStatus", processed_at = NOW(), processed_by = $1
           WHERE id = $2"#,
    )
    .bind(&user.sub)
    .bind(&id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Deletion request not found.".into()));
    }
    write_audit(&state, &user.sub, "approve_deletion_request", "deletion_request", Some(&id), serde_json::json!({})).await;
    Ok(Json(serde_json::json!({ "id": id, "status": "COMPLETED" })))
}

async fn reject_deletion_request(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let res = sqlx::query(
        r#"UPDATE data_deletion_requests
           SET status = 'REJECTED'::"DeletionRequestStatus", processed_at = NOW(), processed_by = $1
           WHERE id = $2"#,
    )
    .bind(&user.sub)
    .bind(&id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Deletion request not found.".into()));
    }
    write_audit(&state, &user.sub, "reject_deletion_request", "deletion_request", Some(&id), serde_json::json!({})).await;
    Ok(Json(serde_json::json!({ "id": id, "status": "REJECTED" })))
}

// ── Support Tickets ─────────────────────────────────────────────────────────

async fn list_support_tickets(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let rows = sqlx::query(
        r#"SELECT t.id, t.subject, t.description, t.category::text AS category,
                  t.status::text AS status, t.priority::text AS priority, t.admin_note, t.created_at,
                  o.name AS org_name, o.organisation, o.email AS org_email
           FROM support_tickets t
           JOIN organisers o ON o.id = t.organiser_id
           ORDER BY t.created_at DESC
           LIMIT 100"#,
    )
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "subject": r.get::<String, _>("subject"),
                "description": r.get::<String, _>("description"),
                "category": r.get::<String, _>("category"),
                "status": r.get::<String, _>("status"),
                "priority": r.get::<String, _>("priority"),
                "adminNote": r.get::<Option<String>, _>("admin_note"),
                "createdAt": r.get::<NaiveDateTime, _>("created_at"),
                "organiser": {
                    "name": r.get::<String, _>("org_name"),
                    "organisation": r.get::<String, _>("organisation"),
                    "email": r.get::<String, _>("org_email"),
                }
            })
        })
        .collect();
    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateTicketReq {
    status: Option<String>,
    admin_note: Option<String>,
}

async fn update_support_ticket(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<UpdateTicketReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    sqlx::query(
        r#"UPDATE support_tickets
           SET status = COALESCE($1::"TicketStatus", status),
               admin_note = COALESCE($2, admin_note),
               resolved_at = CASE WHEN $1 IN ('RESOLVED','CLOSED') THEN NOW() ELSE resolved_at END,
               updated_at = NOW()
           WHERE id = $3"#,
    )
    .bind(req.status.as_deref())
    .bind(req.admin_note.as_deref())
    .bind(&id)
    .execute(&state.db)
    .await?;
    Ok(Json(serde_json::json!({ "id": id, "updated": true })))
}

// ── Platform Settings ───────────────────────────────────────────────────────

async fn get_settings(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let row = sqlx::query(
        r#"SELECT platform_name, support_email, retention_months, allow_organiser_self_signup,
                  card_to_card_qr_enabled, cross_event_networking_enabled, multi_language_enabled
           FROM platform_settings WHERE id = 'default' LIMIT 1"#,
    )
    .fetch_optional(&state.db)
    .await?;

    if let Some(r) = row {
        return Ok(Json(serde_json::json!({
            "platformName": r.get::<String, _>("platform_name"),
            "supportEmail": r.get::<String, _>("support_email"),
            "retentionMonths": r.get::<i32, _>("retention_months"),
            "allowOrganiserSelfSignup": r.get::<bool, _>("allow_organiser_self_signup"),
            "cardToCardQrEnabled": r.get::<bool, _>("card_to_card_qr_enabled"),
            "crossEventNetworkingEnabled": r.get::<bool, _>("cross_event_networking_enabled"),
            "multiLanguageEnabled": r.get::<bool, _>("multi_language_enabled"),
        })));
    }

    Ok(Json(serde_json::json!({
        "platformName": "VConnect",
        "supportEmail": "admin@vims.events",
        "retentionMonths": 12,
        "allowOrganiserSelfSignup": true,
        "cardToCardQrEnabled": false,
        "crossEventNetworkingEnabled": false,
        "multiLanguageEnabled": false,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateSettingsReq {
    platform_name: Option<String>,
    support_email: Option<String>,
    retention_months: Option<i32>,
    allow_organiser_self_signup: Option<bool>,
    card_to_card_qr_enabled: Option<bool>,
    cross_event_networking_enabled: Option<bool>,
    multi_language_enabled: Option<bool>,
}

async fn update_settings(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<UpdateSettingsReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    sqlx::query(
        r#"INSERT INTO platform_settings
            (id, platform_name, support_email, retention_months, allow_organiser_self_signup,
             card_to_card_qr_enabled, cross_event_networking_enabled, multi_language_enabled,
             updated_by_admin_id, created_at, updated_at)
           VALUES ('default', COALESCE($1,'VConnect'), COALESCE($2,'admin@vims.events'),
                   COALESCE($3,12), COALESCE($4,true), COALESCE($5,false), COALESCE($6,false),
                   COALESCE($7,false), $8, NOW(), NOW())
           ON CONFLICT (id) DO UPDATE SET
             platform_name = COALESCE($1, platform_settings.platform_name),
             support_email = COALESCE($2, platform_settings.support_email),
             retention_months = COALESCE($3, platform_settings.retention_months),
             allow_organiser_self_signup = COALESCE($4, platform_settings.allow_organiser_self_signup),
             card_to_card_qr_enabled = COALESCE($5, platform_settings.card_to_card_qr_enabled),
             cross_event_networking_enabled = COALESCE($6, platform_settings.cross_event_networking_enabled),
             multi_language_enabled = COALESCE($7, platform_settings.multi_language_enabled),
             updated_by_admin_id = $8,
             updated_at = NOW()"#,
    )
    .bind(req.platform_name.as_deref())
    .bind(req.support_email.as_deref())
    .bind(req.retention_months)
    .bind(req.allow_organiser_self_signup)
    .bind(req.card_to_card_qr_enabled)
    .bind(req.cross_event_networking_enabled)
    .bind(req.multi_language_enabled)
    .bind(&user.sub)
    .execute(&state.db)
    .await?;

    get_settings(State(state), user).await
}

// ── Audit Logs ──────────────────────────────────────────────────────────────

async fn admin_audit_logs(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let rows = sqlx::query(
        r#"SELECT id, actor_role, action, entity_type, entity_id, metadata, ip, created_at
           FROM audit_logs ORDER BY created_at DESC LIMIT 100"#,
    )
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "actorRole": r.get::<Option<String>, _>("actor_role"),
                "action": r.get::<String, _>("action"),
                "entityType": r.get::<String, _>("entity_type"),
                "entityId": r.get::<Option<String>, _>("entity_id"),
                "metadata": r.get::<serde_json::Value, _>("metadata"),
                "ip": r.get::<Option<String>, _>("ip"),
                "createdAt": r.get::<NaiveDateTime, _>("created_at"),
            })
        })
        .collect();
    Ok(Json(serde_json::json!({ "data": data })))
}

// ── Excel Exports (.xlsx via rust_xlsxwriter) ───────────────────────────────

async fn export_events_xlsx(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<impl IntoResponse> {
    user.require_role("super-admin")?;
    let rows = sqlx::query(
        r#"SELECT e.name, e.venue, e.start_at, e.end_at, e.status::text AS status,
                  o.name AS org_name, o.organisation,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS att_count
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE e.status <> 'DELETED'
           ORDER BY e.start_at DESC"#,
    )
    .fetch_all(&state.db)
    .await?;

    let records: Vec<(String, String, String, String, String, String, i64)> = rows
        .into_iter()
        .map(|r| {
            (
                r.get("name"),
                r.get("organisation"),
                r.get("org_name"),
                r.get("venue"),
                r.get::<NaiveDateTime, _>("start_at")
                    .format("%Y-%m-%d %H:%M")
                    .to_string(),
                r.get("status"),
                r.get("att_count"),
            )
        })
        .collect();

    let bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut wb = Workbook::new();
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Events");
        let hdr_fmt = Format::new()
            .set_bold()
            .set_background_color(Color::RGB(0x0E1F3D))
            .set_font_color(Color::White);
        let headers = [
            "Event Name",
            "Organisation",
            "Organiser",
            "Venue",
            "Start Date",
            "Status",
            "Attendees",
        ];
        for (c, h) in headers.iter().enumerate() {
            let _ = ws.write_string_with_format(0, c as u16, *h, &hdr_fmt);
        }
        for (i, rec) in records.iter().enumerate() {
            let r = (i + 1) as u32;
            let _ = ws.write_string(r, 0, crate::security::sanitize_excel_cell(&rec.0).as_ref());
            let _ = ws.write_string(r, 1, crate::security::sanitize_excel_cell(&rec.1).as_ref());
            let _ = ws.write_string(r, 2, crate::security::sanitize_excel_cell(&rec.2).as_ref());
            let _ = ws.write_string(r, 3, crate::security::sanitize_excel_cell(&rec.3).as_ref());
            let _ = ws.write_string(r, 4, crate::security::sanitize_excel_cell(&rec.4).as_ref());
            let _ = ws.write_string(r, 5, crate::security::sanitize_excel_cell(&rec.5).as_ref());
            let _ = ws.write_number(r, 6, rec.6 as f64);
        }
        wb.save_to_buffer().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
    .map_err(AppError::Internal)?;

    Ok((
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            ),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"vims-events.xlsx\"",
            ),
        ],
        bytes,
    ))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ExportAttendeesQuery {
    event_id: Option<String>,
}

async fn export_attendees_xlsx(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ExportAttendeesQuery>,
) -> AppResult<impl IntoResponse> {
    user.require_role("super-admin")?;
    let ev_filter = q.event_id.unwrap_or_default().trim().to_string();
    let rows = sqlx::query(
        r#"SELECT a.first_name, a.last_name, a.email, a.phone, a.company, a.designation,
                  a.industry, a.city, a.role::text AS role, e.name AS event_name
           FROM attendees a
           JOIN events e ON e.id = a.event_id
           WHERE ($1 = '' OR a.event_id = $1)
           ORDER BY a.registered_at DESC"#,
    )
    .bind(&ev_filter)
    .fetch_all(&state.db)
    .await?;

    let records: Vec<(String, String, String, String, String, String, String, String, String)> =
        rows.into_iter()
            .map(|r| {
                let first: String = r.get("first_name");
                let last: String = r.get("last_name");
                (
                    format!("{first} {last}").trim().to_string(),
                    r.get("email"),
                    r.get("phone"),
                    r.get("company"),
                    r.get("designation"),
                    r.get("industry"),
                    r.get("city"),
                    r.get("role"),
                    r.get("event_name"),
                )
            })
            .collect();

    let bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut wb = Workbook::new();
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Attendees");
        let hdr_fmt = Format::new()
            .set_bold()
            .set_background_color(Color::RGB(0x0E1F3D))
            .set_font_color(Color::White);
        let headers = [
            "Full Name",
            "Email",
            "Phone",
            "Company",
            "Designation",
            "Industry",
            "City",
            "Role",
            "Event",
        ];
        for (c, h) in headers.iter().enumerate() {
            let _ = ws.write_string_with_format(0, c as u16, *h, &hdr_fmt);
        }
        for (i, rec) in records.iter().enumerate() {
            let r = (i + 1) as u32;
            let _ = ws.write_string(r, 0, crate::security::sanitize_excel_cell(&rec.0).as_ref());
            let _ = ws.write_string(r, 1, crate::security::sanitize_excel_cell(&rec.1).as_ref());
            let _ = ws.write_string(r, 2, crate::security::sanitize_excel_cell(&rec.2).as_ref());
            let _ = ws.write_string(r, 3, crate::security::sanitize_excel_cell(&rec.3).as_ref());
            let _ = ws.write_string(r, 4, crate::security::sanitize_excel_cell(&rec.4).as_ref());
            let _ = ws.write_string(r, 5, crate::security::sanitize_excel_cell(&rec.5).as_ref());
            let _ = ws.write_string(r, 6, crate::security::sanitize_excel_cell(&rec.6).as_ref());
            let _ = ws.write_string(r, 7, crate::security::sanitize_excel_cell(&rec.7).as_ref());
            let _ = ws.write_string(r, 8, crate::security::sanitize_excel_cell(&rec.8).as_ref());
        }
        wb.save_to_buffer().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
    .map_err(AppError::Internal)?;

    Ok((
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            ),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"vims-attendees.xlsx\"",
            ),
        ],
        bytes,
    ))
}

async fn export_organisers_xlsx(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<impl IntoResponse> {
    user.require_role("super-admin")?;
    let rows = sqlx::query(
        r#"SELECT o.name, o.organisation, o.email, o.mobile, o.status::text AS status, o.created_at,
                  (SELECT COUNT(*) FROM events e WHERE e.organiser_id = o.id AND e.status <> 'DELETED') AS total_events,
                  (SELECT COUNT(*) FROM events e WHERE e.organiser_id = o.id AND e.status = 'PUBLISHED') AS live_events,
                  (SELECT COUNT(*) FROM attendees a JOIN events e ON e.id = a.event_id WHERE e.organiser_id = o.id AND e.status <> 'DELETED') AS total_attendees,
                  (SELECT COUNT(*) FROM connection_requests c JOIN events e ON e.id = c.event_id WHERE e.organiser_id = o.id AND c.status = 'ACCEPTED') AS total_connections
           FROM organisers o
           ORDER BY o.created_at DESC"#,
    )
    .fetch_all(&state.db)
    .await?;

    let records: Vec<(String, String, String, String, String, i64, i64, i64, i64, String)> = rows
        .into_iter()
        .map(|r| {
            (
                r.get("name"),
                r.get("organisation"),
                r.get("email"),
                r.get("mobile"),
                r.get("status"),
                r.get("total_events"),
                r.get("live_events"),
                r.get("total_attendees"),
                r.get("total_connections"),
                r.get::<NaiveDateTime, _>("created_at")
                    .format("%Y-%m-%d %H:%M")
                    .to_string(),
            )
        })
        .collect();

    let bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut wb = Workbook::new();
        let ws = wb.add_worksheet();
        let _ = ws.set_name("Organisers");
        let hdr_fmt = Format::new()
            .set_bold()
            .set_background_color(Color::RGB(0x0E1F3D))
            .set_font_color(Color::White);
        let headers = [
            "Organiser Name",
            "Organisation",
            "Email",
            "Mobile",
            "Status",
            "Total Events",
            "Live Events",
            "Total Attendees",
            "Accepted Connections",
            "Joined At",
        ];
        for (c, h) in headers.iter().enumerate() {
            let _ = ws.write_string_with_format(0, c as u16, *h, &hdr_fmt);
        }
        for (i, rec) in records.iter().enumerate() {
            let r = (i + 1) as u32;
            let _ = ws.write_string(r, 0, crate::security::sanitize_excel_cell(&rec.0).as_ref());
            let _ = ws.write_string(r, 1, crate::security::sanitize_excel_cell(&rec.1).as_ref());
            let _ = ws.write_string(r, 2, crate::security::sanitize_excel_cell(&rec.2).as_ref());
            let _ = ws.write_string(r, 3, crate::security::sanitize_excel_cell(&rec.3).as_ref());
            let _ = ws.write_string(r, 4, crate::security::sanitize_excel_cell(&rec.4).as_ref());
            let _ = ws.write_number(r, 5, rec.5 as f64);
            let _ = ws.write_number(r, 6, rec.6 as f64);
            let _ = ws.write_number(r, 7, rec.7 as f64);
            let _ = ws.write_number(r, 8, rec.8 as f64);
            let _ = ws.write_string(r, 9, crate::security::sanitize_excel_cell(&rec.9).as_ref());
        }
        wb.save_to_buffer().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
    .map_err(AppError::Internal)?;

    Ok((
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            ),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"vims-organisers.xlsx\"",
            ),
        ],
        bytes,
    ))
}

async fn export_specific_event_xlsx(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<impl IntoResponse> {
    user.require_role("super-admin")?;

    let ev_row = sqlx::query(
        r#"SELECT e.id, e.slug, e.name, e.description, e.venue, e.start_at, e.end_at,
                  e.expected_count, e.status::text AS status,
                  o.name AS org_name, o.organisation, o.email AS org_email,
                  o.mobile AS org_mobile, o.status::text AS org_status
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE e.id = $1 LIMIT 1"#,
    )
    .bind(&event_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found.".into()))?;

    let att_rows = sqlx::query(
        r#"SELECT first_name, last_name, email, phone, company, designation,
                  business_type, industry, city, role::text AS role,
                  profile_completed, is_paused, registered_at
           FROM attendees
           WHERE event_id = $1
           ORDER BY registered_at DESC"#,
    )
    .bind(&event_id)
    .fetch_all(&state.db)
    .await?;

    let conn_rows = sqlx::query(
        r#"SELECT CONCAT(s.first_name, ' ', s.last_name) AS sender_name, s.email AS sender_email,
                  CONCAT(rv.first_name, ' ', rv.last_name) AS receiver_name, rv.email AS receiver_email,
                  c.status::text AS status, COALESCE(c.message, '') AS message, c.created_at
           FROM connection_requests c
           JOIN attendees s ON s.id = c.sender_id
           JOIN attendees rv ON rv.id = c.receiver_id
           WHERE c.event_id = $1
           ORDER BY c.created_at DESC"#,
    )
    .bind(&event_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let slug: String = ev_row.get("slug");
    let safe_slug: String = slug
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '-' })
        .collect();
    let total_att = att_rows.len();
    let checked_in = att_rows
        .iter()
        .filter(|r| r.get::<bool, _>("profile_completed"))
        .count();
    let accepted_conns = conn_rows
        .iter()
        .filter(|r| r.get::<String, _>("status") == "ACCEPTED")
        .count();

    let summary_rows: Vec<(String, String)> = vec![
        ("Event Name".into(), ev_row.get("name")),
        ("Event Slug".into(), slug.clone()),
        ("Status".into(), ev_row.get("status")),
        ("Venue".into(), ev_row.get("venue")),
        ("Description".into(), ev_row.get("description")),
        (
            "Start Date".into(),
            ev_row
                .get::<NaiveDateTime, _>("start_at")
                .format("%Y-%m-%d %H:%M")
                .to_string(),
        ),
        (
            "End Date".into(),
            ev_row
                .get::<NaiveDateTime, _>("end_at")
                .format("%Y-%m-%d %H:%M")
                .to_string(),
        ),
        (
            "Expected Capacity".into(),
            ev_row
                .get::<Option<i32>, _>("expected_count")
                .map(|v| v.to_string())
                .unwrap_or_else(|| "N/A".into()),
        ),
        ("Registered Attendees".into(), total_att.to_string()),
        ("Checked-In Attendees".into(), checked_in.to_string()),
        (
            "Check-In Rate".into(),
            if total_att > 0 {
                format!("{:.1}%", (checked_in as f64 / total_att as f64) * 100.0)
            } else {
                "0%".into()
            },
        ),
        ("Accepted Connections".into(), accepted_conns.to_string()),
        ("".into(), "".into()),
        ("Organiser Name".into(), ev_row.get("org_name")),
        ("Organisation".into(), ev_row.get("organisation")),
        ("Organiser Email".into(), ev_row.get("org_email")),
        ("Organiser Mobile".into(), ev_row.get("org_mobile")),
        ("Organiser Status".into(), ev_row.get("org_status")),
    ];

    let attendees_data: Vec<Vec<String>> = att_rows
        .into_iter()
        .map(|r| {
            let first: String = r.get("first_name");
            let last: String = r.get("last_name");
            vec![
                format!("{first} {last}").trim().to_string(),
                r.get("email"),
                r.get("phone"),
                r.get("company"),
                r.get("designation"),
                r.get("business_type"),
                r.get("industry"),
                r.get("city"),
                r.get("role"),
                if r.get::<bool, _>("profile_completed") {
                    "Yes".into()
                } else {
                    "No".into()
                },
                if r.get::<bool, _>("is_paused") {
                    "Paused".into()
                } else {
                    "Active".into()
                },
                r.get::<NaiveDateTime, _>("registered_at")
                    .format("%Y-%m-%d %H:%M")
                    .to_string(),
            ]
        })
        .collect();

    let conns_data: Vec<Vec<String>> = conn_rows
        .into_iter()
        .map(|r| {
            vec![
                r.get::<String, _>("sender_name").trim().to_string(),
                r.get("sender_email"),
                r.get::<String, _>("receiver_name").trim().to_string(),
                r.get("receiver_email"),
                r.get("status"),
                r.get("message"),
                r.get::<NaiveDateTime, _>("created_at")
                    .format("%Y-%m-%d %H:%M")
                    .to_string(),
            ]
        })
        .collect();

    let bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut wb = Workbook::new();
        let hdr_fmt = Format::new()
            .set_bold()
            .set_background_color(Color::RGB(0x0E1F3D))
            .set_font_color(Color::White);
        let key_fmt = Format::new().set_bold();

        // Sheet 1: Event & Organiser Details
        let ws1 = wb.add_worksheet();
        let _ = ws1.set_name("Event & Organiser");
        let _ = ws1.write_string_with_format(0, 0, "Field", &hdr_fmt);
        let _ = ws1.write_string_with_format(0, 1, "Value", &hdr_fmt);
        for (i, (k, v)) in summary_rows.iter().enumerate() {
            let r = (i + 1) as u32;
            let _ = ws1.write_string_with_format(r, 0, k, &key_fmt);
            let _ = ws1.write_string(r, 1, crate::security::sanitize_excel_cell(v).as_ref());
        }

        // Sheet 2: Attendees
        let ws2 = wb.add_worksheet();
        let _ = ws2.set_name("Attendees");
        let att_headers = [
            "Full Name",
            "Email",
            "Phone",
            "Company",
            "Designation",
            "Business Type",
            "Industry",
            "City",
            "Role",
            "Checked In",
            "Status",
            "Registered At",
        ];
        for (c, h) in att_headers.iter().enumerate() {
            let _ = ws2.write_string_with_format(0, c as u16, *h, &hdr_fmt);
        }
        for (i, row) in attendees_data.iter().enumerate() {
            let r = (i + 1) as u32;
            for (c, val) in row.iter().enumerate() {
                let _ = ws2.write_string(r, c as u16, crate::security::sanitize_excel_cell(val).as_ref());
            }
        }

        // Sheet 3: Connections
        let ws3 = wb.add_worksheet();
        let _ = ws3.set_name("Connections");
        let conn_headers = [
            "Sender Name",
            "Sender Email",
            "Receiver Name",
            "Receiver Email",
            "Status",
            "Message",
            "Created At",
        ];
        for (c, h) in conn_headers.iter().enumerate() {
            let _ = ws3.write_string_with_format(0, c as u16, *h, &hdr_fmt);
        }
        for (i, row) in conns_data.iter().enumerate() {
            let r = (i + 1) as u32;
            for (c, val) in row.iter().enumerate() {
                let _ = ws3.write_string(r, c as u16, crate::security::sanitize_excel_cell(val).as_ref());
            }
        }

        wb.save_to_buffer().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
    .map_err(AppError::Internal)?;

    let disp = format!("attachment; filename=\"vims-event-{safe_slug}-report.xlsx\"");
    Ok((
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string(),
            ),
            (header::CONTENT_DISPOSITION, disp),
        ],
        bytes,
    ))
}

async fn admin_live_logins(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("super-admin")?;
    let _ = crate::unified_auth::ensure_login_activity_table(&state.db).await;

    let counts_row = sqlx::query(
        r#"SELECT
            (SELECT COUNT(*) FROM users) AS total_users,
            (SELECT COUNT(*) FROM organisers) AS total_organisers,
            (SELECT COUNT(*) FROM attendees) AS total_attendees,
            (SELECT COUNT(*) FROM events) AS total_events,
            (SELECT COUNT(*) FROM events WHERE status = 'PUBLISHED') AS published_events,
            (SELECT COUNT(*) FROM events WHERE status = 'PENDING_APPROVAL') AS pending_events,
            (SELECT COUNT(*) FROM connection_requests) AS total_connections,
            (SELECT COUNT(*) FROM chat_messages) AS total_messages,
            (SELECT COUNT(*) FROM login_activity) AS total_logins,
            (SELECT COUNT(*) FROM login_activity WHERE created_at >= CURRENT_DATE) AS today_logins"#,
    )
    .fetch_one(&state.db)
    .await?;

    let login_rows = sqlx::query(
        r#"SELECT id, user_id, full_name, email, mobile, portal, action, event_slug, created_at
           FROM login_activity
           ORDER BY created_at DESC
           LIMIT 100"#,
    )
    .fetch_all(&state.db)
    .await?;

    let logins: Vec<serde_json::Value> = login_rows
        .iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "userId": r.get::<Option<String>, _>("user_id"),
                "fullName": r.get::<String, _>("full_name"),
                "email": r.get::<String, _>("email"),
                "mobile": r.get::<String, _>("mobile"),
                "portal": r.get::<String, _>("portal"),
                "action": r.get::<String, _>("action"),
                "eventSlug": r.get::<Option<String>, _>("event_slug"),
                "createdAt": r.get::<NaiveDateTime, _>("created_at").and_utc().to_rfc3339(),
            })
        })
        .collect();

    let change_rows = sqlx::query(
        r#"SELECT table_name, action_label, title, detail, portal, ts FROM (
            SELECT 'login_activity' AS table_name,
                   action AS action_label,
                   COALESCE(NULLIF(full_name, ''), email) AS title,
                   email || ' · ' || portal AS detail,
                   portal,
                   created_at AS ts
            FROM login_activity
            UNION ALL
            SELECT 'users' AS table_name,
                   'USER_' || status::text AS action_label,
                   full_name AS title,
                   email || ' · ' || default_portal::text AS detail,
                   LOWER(default_portal::text) AS portal,
                   updated_at AS ts
            FROM users
            UNION ALL
            SELECT 'events' AS table_name,
                   'EVENT_' || status::text AS action_label,
                   name AS title,
                   venue || ' (' || status::text || ')' AS detail,
                   'organiser' AS portal,
                   updated_at AS ts
            FROM events
            UNION ALL
            SELECT 'attendees' AS table_name,
                   'ATTENDEE_JOINED' AS action_label,
                   TRIM(first_name || ' ' || last_name) AS title,
                   email || ' · ' || COALESCE(NULLIF(company, ''), 'Attendee') AS detail,
                   'attendee' AS portal,
                   registered_at AS ts
            FROM attendees
            UNION ALL
            SELECT 'connection_requests' AS table_name,
                   'CONNECTION_' || status::text AS action_label,
                   'Connection ' || status::text AS title,
                   'Request ID ' || id AS detail,
                   'attendee' AS portal,
                   created_at AS ts
            FROM connection_requests
            UNION ALL
            SELECT 'announcements' AS table_name,
                   'ANNOUNCEMENT' AS action_label,
                   title AS title,
                   LEFT(body, 90) AS detail,
                   'organiser' AS portal,
                   sent_at AS ts
            FROM announcements
        ) changes
        ORDER BY ts DESC
        LIMIT 80"#,
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let recent_db_changes: Vec<serde_json::Value> = change_rows
        .iter()
        .map(|r| {
            serde_json::json!({
                "table": r.get::<String, _>("table_name"),
                "action": r.get::<String, _>("action_label"),
                "title": r.get::<String, _>("title"),
                "detail": r.get::<String, _>("detail"),
                "portal": r.get::<String, _>("portal"),
                "createdAt": r.get::<NaiveDateTime, _>("ts").and_utc().to_rfc3339(),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "serverTime": Utc::now().to_rfc3339(),
        "dbCounts": {
            "users": counts_row.get::<i64, _>("total_users"),
            "organisers": counts_row.get::<i64, _>("total_organisers"),
            "attendees": counts_row.get::<i64, _>("total_attendees"),
            "events": counts_row.get::<i64, _>("total_events"),
            "publishedEvents": counts_row.get::<i64, _>("published_events"),
            "pendingEvents": counts_row.get::<i64, _>("pending_events"),
            "connections": counts_row.get::<i64, _>("total_connections"),
            "messages": counts_row.get::<i64, _>("total_messages"),
            "totalLogins": counts_row.get::<i64, _>("total_logins"),
            "todayLogins": counts_row.get::<i64, _>("today_logins"),
        },
        "logins": logins,
        "recentDbChanges": recent_db_changes,
    })))
}
