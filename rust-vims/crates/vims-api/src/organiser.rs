use axum::{
    extract::{Path, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::{get, patch, post},
    Json, Router,
};
use chrono::{NaiveDateTime, Utc};
use rust_xlsxwriter::{Color, Format, Workbook};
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
        .route("/organiser/overview", get(organiser_overview))
        .route("/organiser/analytics", get(organiser_analytics))
        .route("/organiser/events", get(list_organiser_events).post(create_event))
        .route("/organiser/events/{id}/members", get(list_event_members))
        .route(
            "/organiser/events/{id}/members/{attendee_id}/checkin",
            patch(toggle_member_checkin),
        )
        .route("/organiser/events/{id}/members/import", post(import_event_members))
        .route("/organiser/events/{id}/export", get(export_event_members_excel))
        .route("/organiser/announcements", get(list_announcements).post(broadcast_announcement))
}

async fn organiser_overview(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    let org_id = user.effective_organiser_id().unwrap_or(&user.sub);

    let org = sqlx::query(
        "SELECT id, name, organisation, email, mobile FROM organisers WHERE id = $1 LIMIT 1",
    )
    .bind(org_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Organiser not found".into()))?;

    let events = sqlx::query(
        "SELECT e.id, e.slug, e.name, e.description, e.venue, e.start_at, e.end_at,
                e.expected_count, e.registration_url, e.rejection_reason, e.status::text AS status,
                (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count,
                (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id AND a.profile_completed = true) AS checked_in_count,
                (SELECT COUNT(*) FROM connection_requests cr WHERE cr.event_id = e.id AND cr.status = 'ACCEPTED') AS connection_count
         FROM events e
         WHERE e.organiser_id = $1 AND e.status <> 'DELETED'
         ORDER BY e.start_at DESC",
    )
    .bind(org_id)
    .fetch_all(&state.db)
    .await?;

    let mut total_attendees: i64 = 0;
    let mut total_checked_in: i64 = 0;
    let mut total_connections: i64 = 0;
    let mut live_events: i64 = 0;

    let event_list: Vec<serde_json::Value> = events
        .into_iter()
        .map(|e| {
            let ac: i64 = e.get("attendee_count");
            let ci: i64 = e.get("checked_in_count");
            let cc: i64 = e.get("connection_count");
            let st: String = e.get("status");
            total_attendees += ac;
            total_checked_in += ci;
            total_connections += cc;
            if st == "PUBLISHED" {
                live_events += 1;
            }
            serde_json::json!({
                "id": e.get::<String, _>("id"),
                "slug": e.get::<String, _>("slug"),
                "name": e.get::<String, _>("name"),
                "description": e.get::<String, _>("description"),
                "venue": e.get::<String, _>("venue"),
                "startAt": e.get::<NaiveDateTime, _>("start_at"),
                "endAt": e.get::<NaiveDateTime, _>("end_at"),
                "expectedCount": e.get::<Option<i32>, _>("expected_count"),
                "registrationUrl": e.get::<Option<String>, _>("registration_url"),
                "rejectionReason": e.get::<Option<String>, _>("rejection_reason"),
                "status": st,
                "attendeeCount": ac,
                "checkedInCount": ci,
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
            "totalCheckedIn": total_checked_in,
            "totalConnections": total_connections,
        },
        "events": event_list,
    })))
}

async fn organiser_analytics(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    let org_id = user.effective_organiser_id().unwrap_or(&user.sub);
    let now = Utc::now().naive_utc();

    let ev_rows = sqlx::query(
        r#"SELECT e.id, e.name, e.status::text AS status, e.start_at, e.end_at,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS registered,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id AND a.profile_completed = true) AS checked_in,
                  (SELECT COUNT(*) FROM connection_requests cr WHERE cr.event_id = e.id AND cr.status = 'ACCEPTED') AS connections
           FROM events e
           WHERE e.organiser_id = $1 AND e.status <> 'DELETED'
           ORDER BY e.start_at DESC"#,
    )
    .bind(org_id)
    .fetch_all(&state.db)
    .await?;

    let mut live_events = 0i64;
    let mut upcoming_events = 0i64;
    let mut past_events = 0i64;
    let mut pending_events = 0i64;
    let mut rejected_events = 0i64;
    let mut total_registered = 0i64;
    let mut total_checked_in = 0i64;
    let mut total_connections = 0i64;

    let mut event_perf = Vec::new();
    for r in &ev_rows {
        let st: String = r.get("status");
        let start_at: NaiveDateTime = r.get("start_at");
        let end_at: NaiveDateTime = r.get("end_at");
        let reg: i64 = r.get("registered");
        let ci: i64 = r.get("checked_in");
        let conn: i64 = r.get("connections");
        total_registered += reg;
        total_checked_in += ci;
        total_connections += conn;

        match st.as_str() {
            "PENDING_APPROVAL" => pending_events += 1,
            "REJECTED" => rejected_events += 1,
            "PUBLISHED" => {
                if end_at < now {
                    past_events += 1;
                } else if start_at > now {
                    upcoming_events += 1;
                } else {
                    live_events += 1;
                }
            }
            "COMPLETED" | "ARCHIVED" => past_events += 1,
            _ => {}
        }

        let att_pct = if reg > 0 { ((ci as f64 / reg as f64) * 100.0).round() as i64 } else { 0 };
        event_perf.push(serde_json::json!({
            "id": r.get::<String, _>("id"),
            "name": r.get::<String, _>("name"),
            "status": st,
            "startAt": start_at,
            "registered": reg,
            "checkedIn": ci,
            "attendancePct": att_pct,
            "connections": conn,
        }));
    }

    let top_companies: Vec<serde_json::Value> = sqlx::query(
        r#"SELECT TRIM(a.company) AS label, COUNT(*) AS cnt
           FROM attendees a
           JOIN events e ON e.id = a.event_id
           WHERE e.organiser_id = $1 AND e.status <> 'DELETED'
             AND TRIM(COALESCE(a.company, '')) <> '' AND TRIM(a.company) <> '-'
           GROUP BY TRIM(a.company)
           ORDER BY cnt DESC LIMIT 8"#,
    )
    .bind(org_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|r| serde_json::json!({ "label": r.get::<String, _>("label"), "count": r.get::<i64, _>("cnt") }))
    .collect();

    let top_designations: Vec<serde_json::Value> = sqlx::query(
        r#"SELECT TRIM(a.designation) AS label, COUNT(*) AS cnt
           FROM attendees a
           JOIN events e ON e.id = a.event_id
           WHERE e.organiser_id = $1 AND e.status <> 'DELETED'
             AND TRIM(COALESCE(a.designation, '')) <> '' AND TRIM(a.designation) <> '-'
           GROUP BY TRIM(a.designation)
           ORDER BY cnt DESC LIMIT 8"#,
    )
    .bind(org_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|r| serde_json::json!({ "label": r.get::<String, _>("label"), "count": r.get::<i64, _>("cnt") }))
    .collect();

    let reg_trend: Vec<serde_json::Value> = sqlx::query(
        r#"SELECT TO_CHAR(a.registered_at, 'YYYY-MM-DD') AS day, COUNT(*) AS cnt
           FROM attendees a
           JOIN events e ON e.id = a.event_id
           WHERE e.organiser_id = $1 AND e.status <> 'DELETED'
           GROUP BY day
           ORDER BY day DESC LIMIT 14"#,
    )
    .bind(org_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default()
    .into_iter()
    .rev()
    .map(|r| serde_json::json!({ "day": r.get::<String, _>("day"), "count": r.get::<i64, _>("cnt") }))
    .collect();

    let attendance_rate = if total_registered > 0 {
        ((total_checked_in as f64 / total_registered as f64) * 100.0).round() as i64
    } else {
        0
    };

    Ok(Json(serde_json::json!({
        "summary": {
            "totalEvents": ev_rows.len(),
            "liveEvents": live_events,
            "upcomingEvents": upcoming_events,
            "pastEvents": past_events,
            "pendingEvents": pending_events,
            "rejectedEvents": rejected_events,
            "totalRegistered": total_registered,
            "totalCheckedIn": total_checked_in,
            "attendanceRate": attendance_rate,
            "totalConnections": total_connections,
        },
        "eventPerformance": event_perf,
        "topCompanies": top_companies,
        "topDesignations": top_designations,
        "registrationTrend": reg_trend,
    })))
}

async fn list_organiser_events(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    let org_id = user.effective_organiser_id().unwrap_or(&user.sub);
    let rows = sqlx::query(
        "SELECT e.id, e.slug, e.name, e.description, e.venue, e.start_at, e.end_at, e.status::text AS status,
                (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count
         FROM events e
         WHERE e.organiser_id = $1 AND e.status <> 'DELETED'
         ORDER BY e.start_at DESC",
    )
    .bind(org_id)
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
    registration_url: Option<String>,
}

async fn create_event(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<CreateEventReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    let name = req.name.trim();
    let venue = req.venue.trim();
    if name.len() < 2 || venue.len() < 2 {
        return Err(AppError::BadRequest(
            "Event name and venue must each be at least 2 characters.".into(),
        ));
    }
    let clean_reg_url = req
        .registration_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    if let Some(ref url) = clean_reg_url {
        if !url.starts_with("http://") && !url.starts_with("https://") {
            return Err(AppError::BadRequest(
                "External registration URL must start with http:// or https://".into(),
            ));
        }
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
    if end_dt < start_dt {
        return Err(AppError::BadRequest(
            "Event end date/time cannot be earlier than start date/time.".into(),
        ));
    }

    let id = generate_id("evt_");
    let slug_base: String = name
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

    let org_id = user.effective_organiser_id().unwrap_or(&user.sub);
    sqlx::query(
        "INSERT INTO events (
            id, organiser_id, owner_user_id, slug, short_hash, name, description, start_at, end_at, venue,
            expected_count, registration_url, status, created_at, updated_at
         ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'PENDING_APPROVAL'::\"EventStatus\", NOW(), NOW()
         )",
    )
    .bind(&id)
    .bind(org_id)
    .bind(user.user_id.as_deref())
    .bind(&slug)
    .bind(short_hash)
    .bind(name)
    .bind(req.description.trim().chars().take(500).collect::<String>())
    .bind(start_dt)
    .bind(end_dt)
    .bind(venue)
    .bind(req.expected_count)
    .bind(&clean_reg_url)
    .execute(&state.db)
    .await?;

    state.broadcast_event(serde_json::json!({
        "channel": "admins",
        "event": "event:requested",
        "payload": { "eventId": id, "name": name, "venue": venue, "status": "PENDING_APPROVAL" }
    }));

    Ok(Json(serde_json::json!({
        "id": id,
        "slug": slug,
        "name": name,
        "venue": venue,
        "registrationUrl": clean_reg_url,
        "status": "PENDING_APPROVAL",
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckInToggleReq {
    checked_in: bool,
}

async fn toggle_member_checkin(
    State(state): State<AppState>,
    user: AuthUser,
    Path((event_id, attendee_id)): Path<(String, String)>,
    Json(req): Json<CheckInToggleReq>,
) -> AppResult<Json<serde_json::Value>> {
    security::assert_owns_event(&state.db, &user, &event_id).await?;
    let res = sqlx::query(
        r#"UPDATE attendees
           SET profile_completed = $1,
               profile_completed_at = CASE WHEN $1 THEN COALESCE(profile_completed_at, NOW()) ELSE NULL END,
               last_active_at = NOW()
           WHERE id = $2 AND event_id = $3"#,
    )
    .bind(req.checked_in)
    .bind(&attendee_id)
    .bind(&event_id)
    .execute(&state.db)
    .await?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Attendee not found in this event.".into()));
    }

    Ok(Json(serde_json::json!({
        "id": attendee_id,
        "eventId": event_id,
        "checkedIn": req.checked_in,
    })))
}

async fn list_event_members(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    security::assert_owns_event(&state.db, &user, &event_id).await?;
    let rows = sqlx::query(
        "SELECT id, first_name, last_name, email, phone, company, designation, industry, city,
                registered_at, profile_completed, role::text AS role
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
                "profileCompleted": r.get::<bool, _>("profile_completed"),
                "role": r.get::<String, _>("role"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": members, "total": members.len() })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportMemberItem {
    #[serde(default)]
    first_name: String,
    #[serde(default)]
    last_name: String,
    #[serde(default)]
    full_name: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    phone: String,
    #[serde(default)]
    designation: String,
    #[serde(default)]
    company: String,
    #[serde(default)]
    industry: String,
    #[serde(default)]
    business_type: String,
    #[serde(default)]
    city: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    linkedin_url: String,
    #[serde(default)]
    website_url: String,
}

#[derive(Deserialize)]
struct ImportMembersReq {
    members: Vec<ImportMemberItem>,
}

async fn import_event_members(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
    Json(req): Json<ImportMembersReq>,
) -> AppResult<Json<serde_json::Value>> {
    security::assert_owns_event(&state.db, &user, &event_id).await?;

    let mut added: usize = 0;
    let mut skipped: usize = 0;

    for m in req.members {
        let email = m.email.trim().to_lowercase();
        if email.is_empty() || !email.contains('@') {
            skipped += 1;
            continue;
        }

        let (first_name, last_name) = if !m.first_name.trim().is_empty() {
            (m.first_name.trim().to_string(), m.last_name.trim().to_string())
        } else {
            let parts: Vec<&str> = m.full_name.trim().split_whitespace().collect();
            if parts.is_empty() {
                (email.split('@').next().unwrap_or("Attendee").to_string(), String::new())
            } else if parts.len() == 1 {
                (parts[0].to_string(), String::new())
            } else {
                (parts[0].to_string(), parts[1..].join(" "))
            }
        };

        let role_str = match m.category.trim().to_lowercase().as_str() {
            "sponsor" => "SPONSOR",
            "key speaker" | "key_speaker" | "speaker" => "KEY_SPEAKER",
            "key organizer" | "key organiser" | "key_organizer" | "organizer" | "organiser" => "KEY_ORGANIZER",
            _ => "ATTENDEE",
        };

        let phone = m.phone.trim();
        let designation = if m.designation.trim().is_empty() { "Member" } else { m.designation.trim() };
        let company = if m.company.trim().is_empty() { "-" } else { m.company.trim() };
        let industry = if m.industry.trim().is_empty() { "General" } else { m.industry.trim() };
        let business_type = if m.business_type.trim().is_empty() { "B2B" } else { m.business_type.trim() };
        let city = if m.city.trim().is_empty() { "-" } else { m.city.trim() };
        let linkedin = if m.linkedin_url.trim().is_empty() { None } else { Some(m.linkedin_url.trim().to_string()) };
        let website = if m.website_url.trim().is_empty() { None } else { Some(m.website_url.trim().to_string()) };

        let id = generate_id("att_");
        let res = sqlx::query(
            "INSERT INTO attendees (
                id, event_id, first_name, last_name, email, phone, designation, company,
                business_type, industry, city, linkedin_url, website_url,
                role, profile_completed, consent_given, registered_at, last_active_at
             ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8,
                $9, $10, $11, $12, $13,
                $14::\"AttendeeRole\", FALSE, TRUE, NOW(), NOW()
             )
             ON CONFLICT (event_id, email) DO NOTHING",
        )
        .bind(&id)
        .bind(&event_id)
        .bind(&first_name)
        .bind(&last_name)
        .bind(&email)
        .bind(phone)
        .bind(designation)
        .bind(company)
        .bind(business_type)
        .bind(industry)
        .bind(city)
        .bind(&linkedin)
        .bind(&website)
        .bind(role_str)
        .execute(&state.db)
        .await?;

        if res.rows_affected() > 0 {
            added += 1;
        } else {
            skipped += 1;
        }
    }

    let total: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM attendees WHERE event_id = $1")
        .bind(&event_id)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);

    Ok(Json(serde_json::json!({
        "added": added,
        "skipped": skipped,
        "total": total,
    })))
}

pub(crate) async fn export_event_members_excel(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<impl IntoResponse> {
    security::assert_owns_event(&state.db, &user, &event_id).await?;
    let rows = sqlx::query(
        "SELECT first_name, last_name, email, phone, company, designation, industry, city,
                profile_completed, role::text AS role, registered_at
         FROM attendees WHERE event_id = $1 ORDER BY registered_at DESC",
    )
    .bind(&event_id)
    .fetch_all(&state.db)
    .await?;

    let items: Vec<(String, String, String, String, String, String, String, String, String, String)> = rows
        .into_iter()
        .map(|r| {
            let checked = if r.get::<bool, _>("profile_completed") {
                "Checked-In".to_string()
            } else {
                "Pre-Registered".to_string()
            };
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
                r.get("role"),
                checked,
                r.get::<NaiveDateTime, _>("registered_at")
                    .format("%Y-%m-%d %H:%M")
                    .to_string(),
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
            ("Role", 14.0),
            ("Check-In Status", 16.0),
            ("Registered At", 20.0),
        ]
        .iter()
        .enumerate()
        {
            ws.write_string_with_format(0, c as u16, *t, &hdr)?;
            ws.set_column_width(c as u16, *w)?;
        }
        for (i, row) in items.iter().enumerate() {
            let r = (i + 1) as u32;
            ws.write_string(r, 0, crate::security::sanitize_excel_cell(&row.0).as_ref())?;
            ws.write_string(r, 1, crate::security::sanitize_excel_cell(&row.1).as_ref())?;
            ws.write_string(r, 2, crate::security::sanitize_excel_cell(&row.2).as_ref())?;
            ws.write_string(r, 3, crate::security::sanitize_excel_cell(&row.3).as_ref())?;
            ws.write_string(r, 4, crate::security::sanitize_excel_cell(&row.4).as_ref())?;
            ws.write_string(r, 5, crate::security::sanitize_excel_cell(&row.5).as_ref())?;
            ws.write_string(r, 6, crate::security::sanitize_excel_cell(&row.6).as_ref())?;
            ws.write_string(r, 7, crate::security::sanitize_excel_cell(&row.7).as_ref())?;
            ws.write_string(r, 8, crate::security::sanitize_excel_cell(&row.8).as_ref())?;
            ws.write_string(r, 9, crate::security::sanitize_excel_cell(&row.9).as_ref())?;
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
    let org_id = user.effective_organiser_id().unwrap_or(&user.sub);
    let rows = sqlx::query(
        "SELECT a.id, a.event_id, e.name AS event_name, a.title, a.body, a.sent_at, a.recipient_count
         FROM announcements a
         JOIN events e ON e.id = a.event_id
         WHERE a.organiser_id = $1
         ORDER BY a.sent_at DESC LIMIT 30",
    )
    .bind(org_id)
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
    security::assert_owns_event(&state.db, &user, &req.event_id).await?;
    if req.title.trim().is_empty() || req.body.trim().is_empty() {
        return Err(AppError::BadRequest("Title and message are required".into()));
    }
    let org_id = user.effective_organiser_id().unwrap_or(&user.sub);

    let att_ids: Vec<String> = sqlx::query_scalar("SELECT id FROM attendees WHERE event_id = $1")
        .bind(&req.event_id)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();
    let recipient_count = att_ids.len() as i64;

    let id = generate_id("ann_");
    let body_trimmed: String = req.body.trim().chars().take(500).collect();
    sqlx::query(
        "INSERT INTO announcements (id, event_id, organiser_id, title, body, sent_at, recipient_count, opened_count)
         VALUES ($1, $2, $3, $4, $5, NOW(), $6, 0)",
    )
    .bind(&id)
    .bind(&req.event_id)
    .bind(org_id)
    .bind(req.title.trim())
    .bind(&body_trimmed)
    .bind(recipient_count as i32)
    .execute(&state.db)
    .await?;

    for aid in &att_ids {
        let _ = sqlx::query(
            "INSERT INTO notifications (id, attendee_id, event_type, title, body, is_read, related_entity_id, created_at)
             VALUES ($1, $2, 'ANNOUNCEMENT', $3, $4, false, $5, NOW())",
        )
        .bind(generate_id("ntf_"))
        .bind(aid)
        .bind(req.title.trim())
        .bind(&body_trimmed)
        .bind(&req.event_id)
        .execute(&state.db)
        .await;
    }

    state.broadcast_event(serde_json::json!({
        "channel": format!("event:{}", req.event_id),
        "event": "announcement",
        "type": "announcement",
        "payload": {
            "id": id,
            "eventId": req.event_id,
            "title": req.title.trim(),
            "body": body_trimmed,
        }
    }));

    Ok(Json(serde_json::json!({
        "id": id,
        "sent": true,
        "recipientCount": recipient_count,
    })))
}
