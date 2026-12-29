use axum::{
    extract::{Path, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use chrono::{NaiveDateTime, Utc};
use rust_xlsxwriter::{Color, Format, Workbook};
use serde::Deserialize;
use sqlx::Row;

use crate::{
    auth::AuthUser,
    error::{AppError, AppResult},
    state::AppState,
};
use vims_shared::generate_id;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/organiser/overview", get(organiser_overview))
        .route("/organiser/events", get(list_organiser_events).post(create_event))
        .route("/organiser/events/{id}/members", get(list_event_members))
        .route("/organiser/events/{id}/export", get(export_event_members_excel))
        .route("/organiser/announcements", get(list_announcements).post(broadcast_announcement))
}

async fn organiser_overview(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;

    let org = sqlx::query(
        "SELECT id, name, organisation, email, mobile FROM organisers WHERE id = $1 LIMIT 1",
    )
    .bind(&user.sub)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Organiser not found".into()))?;

    let events = sqlx::query(
        "SELECT e.id, e.slug, e.name, e.venue, e.start_at, e.end_at, e.status::text AS status,
                (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count,
                (SELECT COUNT(*) FROM connection_requests cr WHERE cr.event_id = e.id AND cr.status = 'ACCEPTED') AS connection_count
         FROM events e
         WHERE e.organiser_id = $1 AND e.status <> 'DELETED'
         ORDER BY e.start_at DESC",
    )
    .bind(&user.sub)
    .fetch_all(&state.db)
    .await?;

    let mut total_attendees: i64 = 0;
    let mut total_connections: i64 = 0;
    let mut live_events: i64 = 0;

    let event_list: Vec<serde_json::Value> = events
        .into_iter()
        .map(|e| {
            let ac: i64 = e.get("attendee_count");
            let cc: i64 = e.get("connection_count");
            let st: String = e.get("status");
            total_attendees += ac;
            total_connections += cc;
            if st == "PUBLISHED" {
                live_events += 1;
            }
            serde_json::json!({
                "id": e.get::<String, _>("id"),
                "slug": e.get::<String, _>("slug"),
                "name": e.get::<String, _>("name"),
                "venue": e.get::<String, _>("venue"),
                "startAt": e.get::<NaiveDateTime, _>("start_at"),
                "endAt": e.get::<NaiveDateTime, _>("end_at"),
                "status": st,
                "attendeeCount": ac,
                "connectionCount": cc,
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "organiser": {
            "id": org.get::<String, _>("id"),
            "name": org.get::<String, _>("name"),
            "organisation": org.get::<String, _>("organisation"),
            "email": org.get::<String, _>("email"),
            "mobile": org.get::<String, _>("mobile"),
        },
        "stats": {
            "totalEvents": event_list.len(),
            "liveEvents": live_events,
            "totalAttendees": total_attendees,
            "totalConnections": total_connections,
        },
        "events": event_list,
    })))
}

async fn list_organiser_events(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    let rows = sqlx::query(
        "SELECT e.id, e.slug, e.name, e.description, e.venue, e.start_at, e.end_at, e.status::text AS status,
                (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count
         FROM events e
         WHERE e.organiser_id = $1 AND e.status <> 'DELETED'
         ORDER BY e.start_at DESC",
    )
    .bind(&user.sub)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "slug": r.get::<String, _>("slug"),
                "name": r.get::<String, _>("name"),
                "description": r.get::<String, _>("description"),
                "venue": r.get::<String, _>("venue"),
                "startAt": r.get::<NaiveDateTime, _>("start_at"),
                "endAt": r.get::<NaiveDateTime, _>("end_at"),
                "status": r.get::<String, _>("status"),
                "attendeeCount": r.get::<i64, _>("attendee_count"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateEventReq {
    name: String,
    #[serde(default)]
    description: String,
    venue: String,
    start_at: String,
    end_at: String,
    expected_count: Option<i32>,
}

async fn create_event(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<CreateEventReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    if req.name.trim().is_empty() || req.venue.trim().is_empty() {
        return Err(AppError::BadRequest("Event name and venue are required".into()));
    }

    let parse_dt = |raw: &str| -> NaiveDateTime {
        chrono::DateTime::parse_from_rfc3339(raw)
            .map(|d| d.naive_utc())
            .or_else(|_| NaiveDateTime::parse_from_str(raw, "%Y-%m-%dT%H:%M"))
            .or_else(|_| NaiveDateTime::parse_from_str(raw, "%Y-%m-%d %H:%M:%S"))
            .unwrap_or_else(|_| Utc::now().naive_utc())
    };

    let start_dt = parse_dt(&req.start_at);
    let end_dt = parse_dt(&req.end_at);

    let id = generate_id("evt_");
    let slug_base: String = req
        .name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let short_hash = &generate_id("")[..8];
    let slug = format!(
        "{}-{}",
        slug_base.trim_matches('-').chars().take(32).collect::<String>(),
        short_hash
    );

    sqlx::query(
        "INSERT INTO events (
            id, organiser_id, slug, short_hash, name, description, start_at, end_at, venue,
            expected_count, status, created_at, updated_at
         ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING_APPROVAL'::\"EventStatus\", NOW(), NOW()
         )",
    )
    .bind(&id)
    .bind(&user.sub)
    .bind(&slug)
    .bind(short_hash)
    .bind(req.name.trim())
    .bind(req.description.trim().chars().take(500).collect::<String>())
    .bind(start_dt)
    .bind(end_dt)
    .bind(req.venue.trim())
    .bind(req.expected_count)
    .execute(&state.db)
    .await?;

    Ok(Json(serde_json::json!({
        "id": id,
        "slug": slug,
        "name": req.name.trim(),
        "venue": req.venue.trim(),
        "status": "PENDING_APPROVAL",
    })))
}

async fn list_event_members(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    let rows = sqlx::query(
        "SELECT id, first_name, last_name, email, phone, company, designation, industry, city, registered_at
         FROM attendees WHERE event_id = $1 ORDER BY registered_at DESC",
    )
    .bind(&event_id)
    .fetch_all(&state.db)
    .await?;

    let members: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "fullName": format!("{} {}", r.get::<String, _>("first_name"), r.get::<String, _>("last_name")).trim().to_string(),
                "email": r.get::<String, _>("email"),
                "phone": r.get::<String, _>("phone"),
                "company": r.get::<String, _>("company"),
                "designation": r.get::<String, _>("designation"),
                "industry": r.get::<String, _>("industry"),
                "city": r.get::<String, _>("city"),
                "registeredAt": r.get::<NaiveDateTime, _>("registered_at"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": members, "total": members.len() })))
}

async fn export_event_members_excel(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<impl IntoResponse> {
    user.require_role("organiser")?;
    let rows = sqlx::query(
        "SELECT first_name, last_name, email, phone, company, designation, industry, city
         FROM attendees WHERE event_id = $1 ORDER BY registered_at DESC",
    )
    .bind(&event_id)
    .fetch_all(&state.db)
    .await?;

    let items: Vec<(String, String, String, String, String, String, String)> = rows
        .into_iter()
        .map(|r| {
            (
                format!("{} {}", r.get::<String, _>("first_name"), r.get::<String, _>("last_name"))
                    .trim()
                    .to_string(),
                r.get("company"),
                r.get("designation"),
                r.get("phone"),
                r.get("email"),
                r.get("industry"),
                r.get("city"),
            )
        })
        .collect();

    let buf = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
        let mut wb = Workbook::new();
        let hdr = Format::new()
            .set_bold()
            .set_font_color(Color::White)
            .set_background_color(Color::RGB(0x0E1F3D));
        let ws = wb.add_worksheet();
        ws.set_name("Event Members")?;
        ws.set_freeze_panes(1, 0)?;
        for (c, (t, w)) in [
            ("Name", 24.0),
            ("Company", 26.0),
            ("Designation", 24.0),
            ("Phone", 20.0),
            ("Email", 28.0),
            ("Industry", 18.0),
            ("City", 18.0),
        ]
        .iter()
        .enumerate()
        {
            ws.write_string_with_format(0, c as u16, *t, &hdr)?;
            ws.set_column_width(c as u16, *w)?;
        }
        for (i, row) in items.iter().enumerate() {
            let r = (i + 1) as u32;
            ws.write_string(r, 0, &row.0)?;
            ws.write_string(r, 1, &row.1)?;
            ws.write_string(r, 2, &row.2)?;
            ws.write_string(r, 3, &row.3)?;
            ws.write_string(r, 4, &row.4)?;
            ws.write_string(r, 5, &row.5)?;
            ws.write_string(r, 6, &row.6)?;
        }
        wb.save_to_buffer()
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
    .map_err(|e| AppError::Internal(e.to_string()))?;

    Ok((
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string(),
            ),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"event-members-{event_id}.xlsx\""),
            ),
        ],
        buf,
    ))
}

async fn list_announcements(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    let rows = sqlx::query(
        "SELECT a.id, a.event_id, e.name AS event_name, a.title, a.body, a.sent_at, a.recipient_count
         FROM announcements a
         JOIN events e ON e.id = a.event_id
         WHERE a.organiser_id = $1
         ORDER BY a.sent_at DESC LIMIT 30",
    )
    .bind(&user.sub)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "eventId": r.get::<String, _>("event_id"),
                "eventName": r.get::<String, _>("event_name"),
                "title": r.get::<String, _>("title"),
                "body": r.get::<String, _>("body"),
                "sentAt": r.get::<NaiveDateTime, _>("sent_at"),
                "recipientCount": r.get::<i32, _>("recipient_count"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BroadcastReq {
    event_id: String,
    title: String,
    body: String,
}

async fn broadcast_announcement(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<BroadcastReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    if req.title.trim().is_empty() || req.body.trim().is_empty() {
        return Err(AppError::BadRequest("Title and message are required".into()));
    }

    let recipient_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM attendees WHERE event_id = $1")
        .bind(&req.event_id)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);

    let id = generate_id("ann_");
    sqlx::query(
        "INSERT INTO announcements (id, event_id, organiser_id, title, body, sent_at, recipient_count, opened_count)
         VALUES ($1, $2, $3, $4, $5, NOW(), $6, 0)",
    )
    .bind(&id)
    .bind(&req.event_id)
    .bind(&user.sub)
    .bind(req.title.trim())
    .bind(req.body.trim().chars().take(500).collect::<String>())
    .bind(recipient_count as i32)
    .execute(&state.db)
    .await?;

    state.broadcast_event(serde_json::json!({
        "type": "announcement",
        "id": id,
        "eventId": req.event_id,
        "title": req.title.trim(),
        "body": req.body.trim(),
    }));

    Ok(Json(serde_json::json!({
        "id": id,
        "sent": true,
        "recipientCount": recipient_count,
    })))
}
