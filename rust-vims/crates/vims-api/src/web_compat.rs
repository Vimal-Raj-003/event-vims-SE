use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse,
    },
    routing::{get, patch, post},
    Json, Router,
};
use chrono::{NaiveDateTime, Utc};
use serde::Deserialize;
use sqlx::Row;
use std::{convert::Infallible, time::Duration};
use tokio_stream::{wrappers::BroadcastStream, Stream, StreamExt};

use crate::{
    auth::{verify_jwt, AuthUser},
    error::{AppError, AppResult},
    security,
    state::AppState,
};
use vims_shared::generate_id;

pub fn router() -> Router<AppState> {
    Router::new()
        // Realtime SSE stream
        .route("/realtime/stream", get(sse_stream))
        // Public stats, QR resolution & preview
        .route("/public/stats", get(public_stats))
        .route("/public/events/active", get(public_events_active))
        .route("/public/events/by-slug/{slug}", get(public_event_by_slug))
        .route("/qr/{short_hash}", get(resolve_qr))
        .route(
            "/public/events/{event_id}/preview-attendees",
            get(preview_attendees),
        )
        // WhatsApp-style Chat Inbox & Event Chat Messages
        .route("/chat/inbox", get(chat_inbox))
        .route(
            "/events/{event_id}/chat/{peer_id}/messages",
            get(get_event_chat_messages).post(send_event_chat_message),
        )
        // Notification unread count & mark-as-read
        .route("/notifications/unread-count", get(unread_notifications_count))
        .route("/notifications/{id}/read", patch(mark_notification_read))
        .route("/notifications/read-all", patch(mark_all_notifications_read))
        // Attendee profile extras & compliance (works for both event-bound & eventless users!)
        .route("/attendees/me/card", get(get_my_card))
        .route("/attendees/me/analytics", get(get_my_analytics))
        .route("/attendees/me/profile-status", get(get_profile_status))
        .route("/attendees/me/wizard-step", patch(update_wizard_step))
        .route("/attendees/me/card/shared", post(record_card_share))
        .route("/attendees/me/request-deletion", post(request_deletion))
        .route("/attendees/me/data-export", get(export_my_data))
        .route("/attendees/{id}/profile", get(get_attendee_profile))
        .route("/attendees/{id}/view", post(record_profile_view))
        .route("/attendees/{id}/vcard", get(download_attendee_vcard))
        // Event & Organiser Web Compat routes
        .route("/events", get(list_my_events).post(create_event_web))
        .route("/events/{event_id}", get(get_event_by_id).patch(update_event_web))
        .route("/events/{event_id}/submit-approval", post(submit_event_approval))
        .route(
            "/events/{event_id}/announcements",
            get(list_event_announcements).post(create_event_announcement),
        )
        .route(
            "/events/{event_id}/connections",
            get(list_event_connections).post(create_event_connection),
        )
        .route(
            "/events/{event_id}/connections/requests",
            get(list_event_connection_requests),
        )
        .route(
            "/events/{event_id}/connections/{cid}/{action}",
            patch(act_on_event_connection),
        )
        .route("/events/{event_id}/suggestions", get(event_suggestions))
        .route("/events/{event_id}/activities", get(event_activities))
        .route("/events/{event_id}/invite-attendee", post(invite_attendee))
        .route("/events/{event_id}/export", get(crate::organiser::export_event_members_excel))
        .route("/events/{event_id}/attendees/import-template", get(download_import_template))
        .route("/organisers/me", get(get_organiser_me).patch(update_organiser_me))
}

// ── Realtime SSE Stream ─────────────────────────────────────────────────────

#[derive(Deserialize)]
struct StreamQuery {
    token: Option<String>,
}

async fn sse_stream(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<StreamQuery>,
) -> AppResult<Sse<impl Stream<Item = Result<Event, Infallible>>>> {
    let raw = q
        .token
        .or_else(|| {
            headers
                .get("authorization")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.trim_start_matches("Bearer ").trim_start_matches("bearer ").to_string())
        })
        .unwrap_or_default();

    let claims = verify_jwt(raw.trim(), &state.config.jwt_secret)
        .map_err(|_| AppError::Unauthorized("Invalid SSE token".into()))?;
    security::ensure_account_active(&state.db, &claims).await?;
    let allowed = security::resolve_allowed_channels(&state.db, &claims).await?;

    let rx = state.realtime_tx.subscribe();
    let initial = tokio_stream::once(Ok::<Event, Infallible>(
        Event::default()
            .event("connected")
            .data(serde_json::json!({ "ok": true, "engine": "rust-axum" }).to_string()),
    ));

    let updates = BroadcastStream::new(rx).filter_map(move |msg| {
        let Ok(raw_json) = msg else { return None };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw_json) else {
            return None;
        };
        // Strict channel allowlist: never forward messages missing a channel or targeting other users/events
        let channel = val.get("channel").and_then(|v| v.as_str())?;
        if !allowed.contains(channel) {
            return None;
        }
        let ev_name = val
            .get("event")
            .and_then(|v| v.as_str())
            .unwrap_or("message")
            .to_string();
        let payload = val.get("payload").cloned().unwrap_or(val);
        Some(Ok(Event::default().event(ev_name).data(payload.to_string())))
    });

    Ok(Sse::new(initial.chain(updates)).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(20))
            .text("ping"),
    ))
}

// ── Public Stats & QR ───────────────────────────────────────────────────────

async fn public_stats(State(state): State<AppState>) -> AppResult<Json<serde_json::Value>> {
    let events: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM events WHERE status = 'PUBLISHED'")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let attendees: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM attendees")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let connections: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM connection_requests WHERE status = 'ACCEPTED'",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let organisers: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM organisers")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);

    Ok(Json(serde_json::json!({
        "events": events,
        "liveEvents": events,
        "attendees": attendees,
        "connections": connections,
        "organisers": organisers,
    })))
}

fn compute_event_bucket(start_at: NaiveDateTime, end_at: NaiveDateTime) -> &'static str {
    let now = Utc::now().naive_utc();
    if end_at < now {
        "PAST"
    } else if start_at > now {
        "UPCOMING"
    } else {
        "LIVE"
    }
}

async fn public_events_active(State(state): State<AppState>) -> AppResult<Json<serde_json::Value>> {
    let rows = sqlx::query(
        r#"SELECT e.id, e.slug, e.name, e.description, e.venue, e.start_at, e.end_at,
                  e.registration_url, o.organisation,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE e.status = 'PUBLISHED'
           ORDER BY (NOW() BETWEEN e.start_at AND e.end_at) DESC, e.start_at DESC
           LIMIT 50"#,
    )
    .fetch_all(&state.db)
    .await?;

    let list: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let start_at: NaiveDateTime = r.get("start_at");
            let end_at: NaiveDateTime = r.get("end_at");
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "slug": r.get::<String, _>("slug"),
                "name": r.get::<String, _>("name"),
                "description": r.get::<String, _>("description"),
                "venue": r.get::<String, _>("venue"),
                "startAt": start_at,
                "endAt": end_at,
                "bucket": compute_event_bucket(start_at, end_at),
                "organisation": r.get::<String, _>("organisation"),
                "registrationUrl": r.get::<Option<String>, _>("registration_url"),
                "attendeeCount": r.get::<i64, _>("attendee_count"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!(list)))
}

async fn public_event_by_slug(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let r = sqlx::query(
        r#"SELECT e.id, e.slug, e.name, e.description, e.venue, e.start_at, e.end_at,
                  e.registration_url, o.organisation,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE (e.slug = $1 OR e.short_hash = $1 OR e.id = $1) AND e.status = 'PUBLISHED'
           LIMIT 1"#,
    )
    .bind(slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Published event not found".into()))?;

    let start_at: NaiveDateTime = r.get("start_at");
    let end_at: NaiveDateTime = r.get("end_at");
    Ok(Json(serde_json::json!({
        "id": r.get::<String, _>("id"),
        "slug": r.get::<String, _>("slug"),
        "name": r.get::<String, _>("name"),
        "description": r.get::<String, _>("description"),
        "venue": r.get::<String, _>("venue"),
        "startAt": start_at,
        "endAt": end_at,
        "bucket": compute_event_bucket(start_at, end_at),
        "organisation": r.get::<String, _>("organisation"),
        "registrationUrl": r.get::<Option<String>, _>("registration_url"),
        "attendeeCount": r.get::<i64, _>("attendee_count"),
    })))
}

async fn download_import_template(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<impl IntoResponse> {
    security::assert_owns_event(&state.db, &user, &event_id).await?;
    let buf = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
        let mut wb = rust_xlsxwriter::Workbook::new();
        let hdr = rust_xlsxwriter::Format::new()
            .set_bold()
            .set_font_color(rust_xlsxwriter::Color::White)
            .set_background_color(rust_xlsxwriter::Color::RGB(0x0E1F3D));
        let ws = wb.add_worksheet();
        ws.set_name("Attendees")?;
        let cols = [
            ("First Name", 18.0),
            ("Last Name", 18.0),
            ("Email", 28.0),
            ("Phone", 18.0),
            ("Company", 24.0),
            ("Designation", 22.0),
            ("Industry", 18.0),
            ("City", 16.0),
            ("Category", 16.0),
        ];
        for (idx, (name, width)) in cols.iter().enumerate() {
            ws.write_string_with_format(0, idx as u16, *name, &hdr)?;
            ws.set_column_width(idx as u16, *width)?;
        }
        ws.write_string(1, 0, "Aarav")?;
        ws.write_string(1, 1, "Sharma")?;
        ws.write_string(1, 2, "aarav@example.com")?;
        ws.write_string(1, 3, "+919876543210")?;
        ws.write_string(1, 4, "Acme Tech")?;
        ws.write_string(1, 5, "Founder")?;
        ws.write_string(1, 6, "SaaS & Cloud")?;
        ws.write_string(1, 7, "Chennai")?;
        ws.write_string(1, 8, "Attendee")?;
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
                "attachment; filename=\"attendees-import-template.xlsx\"".to_string(),
            ),
        ],
        buf,
    ))
}

async fn resolve_qr(
    State(state): State<AppState>,
    Path(short_hash): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let row = sqlx::query(
        r#"SELECT e.id, e.slug, e.short_hash, e.name, e.description, e.venue, e.start_at, e.end_at,
                  e.status::text AS status, e.brand_primary, e.brand_secondary,
                  o.name AS org_name, o.organisation
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE (e.short_hash = $1 OR e.slug = $1 OR e.id = $1) AND e.status = 'PUBLISHED'
           LIMIT 1"#,
    )
    .bind(short_hash.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event QR not found".into()))?;

    let slug: String = row.get("slug");
    Ok(Json(serde_json::json!({
        "id": row.get::<String, _>("id"),
        "slug": slug,
        "shortHash": row.get::<String, _>("short_hash"),
        "name": row.get::<String, _>("name"),
        "description": row.get::<String, _>("description"),
        "venue": row.get::<String, _>("venue"),
        "startAt": row.get::<NaiveDateTime, _>("start_at"),
        "endAt": row.get::<NaiveDateTime, _>("end_at"),
        "status": row.get::<String, _>("status"),
        "brandPrimary": row.get::<String, _>("brand_primary"),
        "brandSecondary": row.get::<String, _>("brand_secondary"),
        "organiser": {
            "name": row.get::<String, _>("org_name"),
            "organisation": row.get::<String, _>("organisation"),
        },
        "checkinPath": format!("/e/{slug}/checkin"),
    })))
}

async fn preview_attendees(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(event_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let ev_row = sqlx::query(
        "SELECT id, organiser_id, owner_user_id FROM events WHERE id = $1 AND status = 'PUBLISHED' LIMIT 1",
    )
    .bind(&event_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Published event not found".into()))?;

    let attendee_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM attendees WHERE event_id = $1 AND is_paused = false",
    )
    .bind(&event_id)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    // M-03: Unauthenticated callers receive aggregate count ONLY (prevents public attendee enumeration).
    let Some(auth_hdr) = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return Ok(Json(serde_json::json!({
            "eventId": event_id,
            "attendeeCount": attendee_count,
            "requiresMembership": true,
            "data": [],
        })));
    };

    let token = auth_hdr
        .strip_prefix("Bearer ")
        .or_else(|| auth_hdr.strip_prefix("bearer "))
        .ok_or_else(|| AppError::Unauthorized("Invalid Bearer token".into()))?;
    let claims = verify_jwt(token, &state.config.jwt_secret)
        .map_err(|_| AppError::Unauthorized("Invalid or expired token".into()))?;
    security::ensure_account_active(&state.db, &claims).await?;

    let user = AuthUser {
        sub: claims.sub,
        email: claims.email,
        role: claims.role,
        user_id: claims.user_id,
        attendee_id: claims.attendee_id,
        event_id: claims.event_id,
        organiser_id: claims.organiser_id,
        is_super_admin: claims.is_super_admin,
        can_organise: claims.can_organise,
        is_admin: claims.is_admin,
    };

    let ev_org_id: String = ev_row.get("organiser_id");
    let ev_owner_uid: Option<String> = ev_row.get("owner_user_id");

    let is_admin = user.is_admin
        || user.is_super_admin
        || user.role.eq_ignore_ascii_case("super-admin")
        || user.role.eq_ignore_ascii_case("super_admin");
    let is_owner = user.effective_organiser_id() == Some(ev_org_id.as_str())
        || ev_owner_uid.as_deref() == Some(user.effective_user_id());

    let is_member = if is_admin || is_owner {
        true
    } else {
        let member_row: Option<String> = sqlx::query_scalar(
            "SELECT id FROM attendees
             WHERE event_id = $1
               AND (id = $2 OR ($3 <> '' AND user_id = $3) OR ($4 <> '' AND LOWER(email) = LOWER($4)))
             LIMIT 1",
        )
        .bind(&event_id)
        .bind(user.attendee_id.as_deref().unwrap_or(&user.sub))
        .bind(user.effective_user_id())
        .bind(user.email.trim())
        .fetch_optional(&state.db)
        .await?;
        member_row.is_some()
    };

    if !is_member {
        return Err(AppError::Forbidden(
            "Only registered members or authorised organisers of this event can view attendees."
                .into(),
        ));
    }

    let rows = sqlx::query(
        r#"SELECT id, first_name, last_name, company, designation, role::text AS role
           FROM attendees WHERE event_id = $1 AND is_paused = false
           ORDER BY registered_at DESC LIMIT 24"#,
    )
    .bind(&event_id)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "firstName": r.get::<String, _>("first_name"),
                "lastName": r.get::<String, _>("last_name"),
                "company": r.get::<String, _>("company"),
                "designation": r.get::<String, _>("designation"),
                "role": r.get::<String, _>("role"),
            })
        })
        .collect();
    Ok(Json(serde_json::json!({
        "eventId": event_id,
        "attendeeCount": attendee_count,
        "data": data,
    })))
}

// ── Helper: Resolve Attendee IDs for Current User ───────────────────────────

async fn my_attendee_ids(state: &AppState, user: &AuthUser) -> Vec<String> {
    let rows = sqlx::query(
        "SELECT id FROM attendees WHERE id = $1 OR user_id = $2 OR LOWER(email) = LOWER($3)",
    )
    .bind(user.attendee_id.as_deref().unwrap_or(&user.sub))
    .bind(user.effective_user_id())
    .bind(&user.email)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let mut ids: Vec<String> = rows.into_iter().map(|r| r.get::<String, _>("id")).collect();
    if ids.is_empty() {
        ids.push(user.sub.clone());
    }
    ids
}

async fn resolve_my_attendee_for_event(
    state: &AppState,
    user: &AuthUser,
    event_id: &str,
) -> Option<String> {
    sqlx::query_scalar::<_, String>(
        r#"SELECT id FROM attendees
           WHERE event_id = $1
             AND (id = $2 OR user_id = $3 OR LOWER(email) = LOWER($4))
           LIMIT 1"#,
    )
    .bind(event_id)
    .bind(user.attendee_id.as_deref().unwrap_or(&user.sub))
    .bind(user.effective_user_id())
    .bind(&user.email)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
}

// ── WhatsApp-Style Chat Inbox & Messaging ───────────────────────────────────

async fn chat_inbox(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let my_ids = my_attendee_ids(&state, &user).await;

    let rows = sqlx::query(
        r#"SELECT c.id AS conv_id, c.event_id, c.participant_a_id, c.participant_b_id, c.last_message_at,
                  e.name AS event_name,
                  CASE WHEN c.participant_a_id = ANY($1) THEN c.participant_b_id ELSE c.participant_a_id END AS peer_id,
                  CASE WHEN c.participant_a_id = ANY($1) THEN c.participant_a_id ELSE c.participant_b_id END AS me_id,
                  p.first_name AS peer_first, p.last_name AS peer_last, p.company AS peer_company,
                  p.designation AS peer_designation, p.last_active_at AS peer_last_active,
                  (SELECT m.body FROM chat_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_body,
                  (SELECT m.sender_id FROM chat_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_sender_id,
                  (SELECT m.created_at FROM chat_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_created_at,
                  (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = c.id AND NOT (m.sender_id = ANY($1)) AND m.read_at IS NULL) AS unread_count
           FROM conversations c
           JOIN events e ON e.id = c.event_id
           JOIN attendees p ON p.id = (CASE WHEN c.participant_a_id = ANY($1) THEN c.participant_b_id ELSE c.participant_a_id END)
           WHERE c.participant_a_id = ANY($1) OR c.participant_b_id = ANY($1)
           ORDER BY c.last_message_at DESC
           LIMIT 100"#,
    )
    .bind(&my_ids)
    .fetch_all(&state.db)
    .await?;

    let mut total_unread: i64 = 0;
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let unread: i64 = r.get("unread_count");
            total_unread += unread;
            let me_id: String = r.get("me_id");
            let last_sender: Option<String> = r.get("last_sender_id");
            let last_active: NaiveDateTime = r.get("peer_last_active");
            let online = (Utc::now().naive_utc() - last_active).num_minutes() < 5;
            let p_first: String = r.get("peer_first");
            let p_last: String = r.get("peer_last");
            serde_json::json!({
                "conversationId": r.get::<String, _>("conv_id"),
                "eventId": r.get::<String, _>("event_id"),
                "eventName": r.get::<String, _>("event_name"),
                "meId": me_id,
                "peer": {
                    "id": r.get::<String, _>("peer_id"),
                    "firstName": p_first,
                    "lastName": p_last,
                    "fullName": format!("{p_first} {p_last}").trim(),
                    "company": r.get::<String, _>("peer_company"),
                    "designation": r.get::<String, _>("peer_designation"),
                    "online": online,
                    "lastActiveAt": last_active,
                },
                "lastMessage": r.get::<Option<String>, _>("last_body").map(|body| serde_json::json!({
                    "body": body,
                    "isMine": last_sender.as_deref() == Some(me_id.as_str()),
                    "createdAt": r.get::<Option<NaiveDateTime>, _>("last_created_at"),
                })),
                "unreadCount": unread,
                "lastMessageAt": r.get::<NaiveDateTime, _>("last_message_at"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "data": items,
        "totalUnread": total_unread,
    })))
}

async fn get_event_chat_messages(
    State(state): State<AppState>,
    user: AuthUser,
    Path((event_id, peer_id)): Path<(String, String)>,
) -> AppResult<Json<serde_json::Value>> {
    let my_ids = security::resolve_my_attendee_ids(&state.db, &user).await?;
    if !security::are_attendees_connected(&state.db, &my_ids, &peer_id).await? {
        return Err(AppError::Forbidden(
            "Private chat is only available after a connection request has been accepted.".into(),
        ));
    }
    let me_id = resolve_my_attendee_for_event(&state, &user, &event_id)
        .await
        .ok_or_else(|| AppError::Forbidden("You are not a member of this event.".into()))?;
    let (a, b) = if me_id < peer_id {
        (me_id.clone(), peer_id.clone())
    } else {
        (peer_id.clone(), me_id.clone())
    };

    let conv = sqlx::query(
        "SELECT id FROM conversations WHERE event_id = $1 AND participant_a_id = $2 AND participant_b_id = $3 LIMIT 1",
    )
    .bind(&event_id)
    .bind(&a)
    .bind(&b)
    .fetch_optional(&state.db)
    .await?;

    let Some(c) = conv else {
        return Ok(Json(serde_json::json!({ "conversationId": null, "messages": [], "data": [] })));
    };
    let conv_id: String = c.get("id");

    // Mark incoming messages as read
    let _ = sqlx::query(
        "UPDATE chat_messages SET read_at = NOW() WHERE conversation_id = $1 AND sender_id = $2 AND read_at IS NULL",
    )
    .bind(&conv_id)
    .bind(&peer_id)
    .execute(&state.db)
    .await;

    let rows = sqlx::query(
        "SELECT id, sender_id, body, read_at, created_at FROM chat_messages WHERE conversation_id = $1 ORDER BY created_at ASC LIMIT 200",
    )
    .bind(&conv_id)
    .fetch_all(&state.db)
    .await?;

    let msgs: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let sid: String = r.get("sender_id");
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "conversationId": conv_id,
                "senderId": sid,
                "isMine": sid == me_id,
                "body": r.get::<String, _>("body"),
                "readAt": r.get::<Option<NaiveDateTime>, _>("read_at"),
                "createdAt": r.get::<NaiveDateTime, _>("created_at"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "conversationId": conv_id,
        "messages": msgs,
        "data": msgs,
    })))
}

#[derive(Deserialize)]
struct SendChatBody {
    body: String,
}

async fn send_event_chat_message(
    State(state): State<AppState>,
    user: AuthUser,
    Path((event_id, peer_id)): Path<(String, String)>,
    Json(req): Json<SendChatBody>,
) -> AppResult<Json<serde_json::Value>> {
    let text = req.body.trim();
    if text.is_empty() {
        return Err(AppError::BadRequest("Message cannot be empty.".into()));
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
    let me_id = resolve_my_attendee_for_event(&state, &user, &event_id)
        .await
        .ok_or_else(|| AppError::Forbidden("You are not a member of this event.".into()))?;
    let (a, b) = if me_id < peer_id {
        (me_id.clone(), peer_id.clone())
    } else {
        (peer_id.clone(), me_id.clone())
    };

    let conv_id: String = match sqlx::query_scalar::<_, String>(
        "SELECT id FROM conversations WHERE event_id = $1 AND participant_a_id = $2 AND participant_b_id = $3 LIMIT 1",
    )
    .bind(&event_id)
    .bind(&a)
    .bind(&b)
    .fetch_optional(&state.db)
    .await?
    {
        Some(id) => id,
        None => {
            let cid = generate_id("conv_");
            sqlx::query(
                "INSERT INTO conversations (id, event_id, participant_a_id, participant_b_id, last_message_at, created_at) VALUES ($1, $2, $3, $4, NOW(), NOW())",
            )
            .bind(&cid)
            .bind(&event_id)
            .bind(&a)
            .bind(&b)
            .execute(&state.db)
            .await?;
            cid
        }
    };

    let msg_id = generate_id("msg_");
    sqlx::query(
        "INSERT INTO chat_messages (id, conversation_id, sender_id, body, created_at) VALUES ($1, $2, $3, $4, NOW())",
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

    // Sender display name for persistent offline/online notification
    let sender_name: String = sqlx::query_scalar(
        "SELECT TRIM(first_name || ' ' || last_name) FROM attendees WHERE id = $1 LIMIT 1",
    )
    .bind(&me_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
    .unwrap_or_else(|| "New Message".to_string());

    let preview: String = text.chars().take(120).collect();
    let _ = sqlx::query(
        r#"INSERT INTO notifications (id, attendee_id, event_type, title, body, is_read, related_entity_id, created_at)
           VALUES ($1, $2, 'CHAT_MESSAGE', $3, $4, false, $5, NOW())"#,
    )
    .bind(generate_id("ntf_"))
    .bind(&peer_id)
    .bind(format!("Message from {sender_name}"))
    .bind(&preview)
    .bind(format!("{event_id}|{me_id}"))
    .execute(&state.db)
    .await;

    let msg_json = serde_json::json!({
        "id": msg_id,
        "conversationId": conv_id,
        "eventId": event_id,
        "senderId": me_id,
        "senderName": sender_name,
        "body": text,
        "isMine": true,
        "readAt": null,
        "createdAt": Utc::now().naive_utc(),
    });

    state.broadcast_event(serde_json::json!({
        "channel": format!("user:{peer_id}"),
        "event": "chat:message",
        "payload": msg_json,
    }));

    Ok(Json(msg_json))
}

// ── Notifications ───────────────────────────────────────────────────────────

async fn unread_notifications_count(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let ids = my_attendee_ids(&state, &user).await;
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM notifications WHERE attendee_id = ANY($1) AND is_read = false",
    )
    .bind(&ids)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    Ok(Json(serde_json::json!({ "unreadCount": count, "count": count })))
}

async fn mark_notification_read(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let ids = my_attendee_ids(&state, &user).await;
    sqlx::query("UPDATE notifications SET is_read = true WHERE id = $1 AND attendee_id = ANY($2)")
        .bind(&id)
        .bind(&ids)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "id": id, "isRead": true })))
}

async fn mark_all_notifications_read(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let ids = my_attendee_ids(&state, &user).await;
    sqlx::query("UPDATE notifications SET is_read = true WHERE attendee_id = ANY($1) AND is_read = false")
        .bind(&ids)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

// ── Attendee Card / Analytics / Profile / Compliance ────────────────────────

async fn get_my_card(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let ids = my_attendee_ids(&state, &user).await;
    let row = sqlx::query(
        r#"SELECT a.id, a.event_id, a.first_name, a.last_name, a.email, a.phone, a.designation,
                  a.company, a.business_type, a.industry, a.city, a.address, a.website_url,
                  a.linkedin_url, a.twitter_handle, a.is_paused, a.role::text AS role,
                  e.name AS event_name
           FROM attendees a
           LEFT JOIN events e ON e.id = a.event_id
           WHERE a.id = ANY($1)
           ORDER BY a.last_active_at DESC
           LIMIT 1"#,
    )
    .bind(&ids)
    .fetch_optional(&state.db)
    .await?;

    if let Some(r) = row {
        return Ok(Json(serde_json::json!({
            "id": r.get::<String, _>("id"),
            "eventId": r.get::<String, _>("event_id"),
            "firstName": r.get::<String, _>("first_name"),
            "lastName": r.get::<String, _>("last_name"),
            "email": r.get::<String, _>("email"),
            "phone": r.get::<String, _>("phone"),
            "designation": r.get::<String, _>("designation"),
            "company": r.get::<String, _>("company"),
            "businessType": r.get::<String, _>("business_type"),
            "industry": r.get::<String, _>("industry"),
            "city": r.get::<String, _>("city"),
            "address": r.get::<Option<String>, _>("address").unwrap_or_default(),
            "websiteUrl": r.get::<Option<String>, _>("website_url").unwrap_or_default(),
            "linkedinUrl": r.get::<Option<String>, _>("linkedin_url").unwrap_or_default(),
            "twitterHandle": r.get::<Option<String>, _>("twitter_handle").unwrap_or_default(),
            "isPaused": r.get::<bool, _>("is_paused"),
            "role": r.get::<String, _>("role"),
            "eventName": r.get::<Option<String>, _>("event_name"),
        })));
    }

    let urow = sqlx::query("SELECT id, full_name, email, mobile FROM users WHERE id = $1 OR LOWER(email) = LOWER($2) LIMIT 1")
        .bind(user.effective_user_id())
        .bind(&user.email)
        .fetch_optional(&state.db)
        .await?;
    let full_name: String = urow.as_ref().map(|r| r.get("full_name")).unwrap_or_else(|| "VIMS Member".into());
    let mut parts = full_name.splitn(2, ' ');
    Ok(Json(serde_json::json!({
        "id": user.effective_user_id(),
        "eventId": null,
        "firstName": parts.next().unwrap_or(""),
        "lastName": parts.next().unwrap_or(""),
        "email": user.email,
        "phone": urow.as_ref().and_then(|r| r.get::<Option<String>, _>("mobile")).unwrap_or_default(),
        "designation": "",
        "company": "",
        "industry": "",
        "city": "",
        "isPaused": false,
        "role": "ATTENDEE",
    })))
}

async fn get_my_analytics(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let ids = my_attendee_ids(&state, &user).await;
    let views: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(profile_view_count), 0) FROM attendees WHERE id = ANY($1)",
    )
    .bind(&ids)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let shares: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(card_share_count), 0) FROM attendees WHERE id = ANY($1)",
    )
    .bind(&ids)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let connections: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM connection_requests WHERE (sender_id = ANY($1) OR receiver_id = ANY($1)) AND status = 'ACCEPTED'",
    )
    .bind(&ids)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    Ok(Json(serde_json::json!({
        "profileViews": views,
        "cardShares": shares,
        "connections": connections,
    })))
}

async fn get_profile_status(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let ids = my_attendee_ids(&state, &user).await;
    let completed: bool = sqlx::query_scalar(
        "SELECT COALESCE(BOOL_OR(profile_completed), false) FROM attendees WHERE id = ANY($1)",
    )
    .bind(&ids)
    .fetch_one(&state.db)
    .await
    .unwrap_or(false);
    Ok(Json(serde_json::json!({ "profileCompleted": completed, "completed": completed })))
}

async fn update_wizard_step(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<serde_json::Value>,
) -> AppResult<Json<serde_json::Value>> {
    let lookup_id = user.attendee_id.as_deref().unwrap_or(&user.sub);
    let _ = sqlx::query(
        r#"UPDATE attendees
           SET first_name = COALESCE($1, first_name),
               last_name = COALESCE($2, last_name),
               company = COALESCE($3, company),
               designation = COALESCE($4, designation),
               industry = COALESCE($5, industry),
               city = COALESCE($6, city),
               profile_completed = true,
               profile_completed_at = COALESCE(profile_completed_at, NOW()),
               last_active_at = NOW()
           WHERE id = $7"#,
    )
    .bind(body.get("firstName").and_then(|v| v.as_str()))
    .bind(body.get("lastName").and_then(|v| v.as_str()))
    .bind(body.get("company").and_then(|v| v.as_str()))
    .bind(body.get("designation").and_then(|v| v.as_str()))
    .bind(body.get("industry").and_then(|v| v.as_str()))
    .bind(body.get("city").and_then(|v| v.as_str()))
    .bind(lookup_id)
    .execute(&state.db)
    .await;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn record_card_share(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let lookup_id = user.attendee_id.as_deref().unwrap_or(&user.sub);
    let _ = sqlx::query("UPDATE attendees SET card_share_count = card_share_count + 1 WHERE id = $1")
        .bind(lookup_id)
        .execute(&state.db)
        .await;
    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Deserialize, Default)]
struct DeletionReqBody {
    reason: Option<String>,
}

async fn request_deletion(
    State(state): State<AppState>,
    user: AuthUser,
    body: Option<Json<DeletionReqBody>>,
) -> AppResult<Json<serde_json::Value>> {
    let reason = body.and_then(|b| b.0.reason);
    let id = generate_id("del_");
    sqlx::query(
        r#"INSERT INTO data_deletion_requests (id, requester_email, event_id, reason, status, requested_at)
           VALUES ($1, $2, $3, $4, 'PENDING'::"DeletionRequestStatus", NOW())"#,
    )
    .bind(&id)
    .bind(&user.email)
    .bind(&user.event_id)
    .bind(&reason)
    .execute(&state.db)
    .await?;

    state.broadcast_event(serde_json::json!({
        "channel": "admins",
        "event": "event:requested",
        "payload": { "name": format!("Data Deletion Request: {}", user.email) }
    }));

    Ok(Json(serde_json::json!({
        "id": id,
        "status": "PENDING",
        "message": "Your deletion request has been submitted to VIMS Admin."
    })))
}

async fn export_my_data(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let ids = my_attendee_ids(&state, &user).await;
    let user_row = sqlx::query(
        "SELECT id, full_name, email, mobile, created_at FROM users WHERE id = $1 OR LOWER(email) = LOWER($2) LIMIT 1",
    )
    .bind(user.effective_user_id())
    .bind(&user.email)
    .fetch_optional(&state.db)
    .await?;

    let contacts = sqlx::query(
        "SELECT full_name, company, designation, email, phone, city FROM saved_contacts WHERE attendee_id = ANY($1) ORDER BY created_at DESC",
    )
    .bind(&ids)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let contact_list: Vec<serde_json::Value> = contacts
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "fullName": r.get::<String, _>("full_name"),
                "company": r.get::<String, _>("company"),
                "designation": r.get::<String, _>("designation"),
                "email": r.get::<String, _>("email"),
                "phone": r.get::<String, _>("phone"),
                "city": r.get::<String, _>("city"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "exportedAt": Utc::now().to_rfc3339(),
        "account": user_row.map(|r| serde_json::json!({
            "id": r.get::<String, _>("id"),
            "fullName": r.get::<String, _>("full_name"),
            "email": r.get::<String, _>("email"),
            "mobile": r.get::<Option<String>, _>("mobile"),
            "createdAt": r.get::<NaiveDateTime, _>("created_at"),
        })),
        "savedContacts": contact_list,
    })))
}

async fn get_attendee_profile(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let row = sqlx::query(
        r#"SELECT id, event_id, first_name, last_name, email, phone, designation, company,
                  business_type, industry, city, address, website_url, linkedin_url, role::text AS role
           FROM attendees WHERE id = $1 LIMIT 1"#,
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Attendee not found".into()))?;

    let target_event_id: String = row.get("event_id");
    let my_ids = security::resolve_my_attendee_ids(&state.db, &user).await?;
    let is_self = my_ids.iter().any(|mid| mid == &id);
    let is_privileged = user.is_admin
        || user.is_super_admin
        || user.role.eq_ignore_ascii_case("super-admin")
        || security::assert_owns_event(&state.db, &user, &target_event_id)
            .await
            .is_ok();

    if !is_self && !is_privileged && !security::is_member_of_event(&state.db, &user, &target_event_id).await? {
        return Err(AppError::Forbidden(
            "You do not have permission to view this attendee's profile.".into(),
        ));
    }

    let is_connected = is_self
        || is_privileged
        || security::are_attendees_connected(&state.db, &my_ids, &id).await?;

    if is_connected {
        Ok(Json(serde_json::json!({
            "id": row.get::<String, _>("id"),
            "eventId": target_event_id,
            "firstName": row.get::<String, _>("first_name"),
            "lastName": row.get::<String, _>("last_name"),
            "email": row.get::<String, _>("email"),
            "phone": row.get::<String, _>("phone"),
            "designation": row.get::<String, _>("designation"),
            "company": row.get::<String, _>("company"),
            "businessType": row.get::<String, _>("business_type"),
            "industry": row.get::<String, _>("industry"),
            "city": row.get::<String, _>("city"),
            "address": row.get::<Option<String>, _>("address"),
            "websiteUrl": row.get::<Option<String>, _>("website_url"),
            "linkedinUrl": row.get::<Option<String>, _>("linkedin_url"),
            "role": row.get::<String, _>("role"),
            "connectionStatus": if is_self { "SELF" } else { "ACCEPTED" },
        })))
    } else {
        // Privacy enforcement: BEFORE acceptance expose ONLY Name, Company, Designation
        Ok(Json(serde_json::json!({
            "id": row.get::<String, _>("id"),
            "eventId": target_event_id,
            "firstName": row.get::<String, _>("first_name"),
            "lastName": row.get::<String, _>("last_name"),
            "designation": row.get::<String, _>("designation"),
            "company": row.get::<String, _>("company"),
            "role": row.get::<String, _>("role"),
            "connectionStatus": "NOT_CONNECTED",
        })))
    }
}

async fn record_profile_view(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let _ = sqlx::query("UPDATE attendees SET profile_view_count = profile_view_count + 1 WHERE id = $1")
        .bind(&id)
        .execute(&state.db)
        .await;
    if let (Some(ev_id), Some(viewer_id)) = (user.event_id.as_deref(), user.attendee_id.as_deref()) {
        let _ = sqlx::query(
            "INSERT INTO profile_views (id, viewer_id, viewed_id, event_id, created_at) VALUES ($1, $2, $3, $4, NOW())",
        )
        .bind(generate_id("pv_"))
        .bind(viewer_id)
        .bind(&id)
        .bind(ev_id)
        .execute(&state.db)
        .await;
    }
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn download_attendee_vcard(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<impl IntoResponse> {
    let r = sqlx::query(
        "SELECT event_id, first_name, last_name, email, phone, company, designation, city FROM attendees WHERE id = $1 LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Attendee not found".into()))?;

    let target_event_id: String = r.get("event_id");
    let my_ids = security::resolve_my_attendee_ids(&state.db, &user).await?;
    let is_self = my_ids.iter().any(|mid| mid == &id);
    let is_privileged = user.is_admin
        || user.is_super_admin
        || user.role.eq_ignore_ascii_case("super-admin")
        || security::assert_owns_event(&state.db, &user, &target_event_id)
            .await
            .is_ok();
    let is_connected = is_self
        || is_privileged
        || security::are_attendees_connected(&state.db, &my_ids, &id).await?;
    if !is_connected {
        return Err(AppError::Forbidden(
            "Contact details and vCard download require an accepted connection.".into(),
        ));
    }

    let clean = |s: &str| s.replace(['\r', '\n'], " ").trim().to_string();
    let first = clean(&r.get::<String, _>("first_name"));
    let last = clean(&r.get::<String, _>("last_name"));
    let company = clean(&r.get::<String, _>("company"));
    let designation = clean(&r.get::<String, _>("designation"));
    let phone = clean(&r.get::<String, _>("phone"));
    let email = clean(&r.get::<String, _>("email"));
    let vcf = format!(
        "BEGIN:VCARD\r\nVERSION:3.0\r\nN:{last};{first};;;\r\nFN:{first} {last}\r\nORG:{company}\r\nTITLE:{designation}\r\nTEL;TYPE=CELL:{phone}\r\nEMAIL:{email}\r\nEND:VCARD\r\n"
    );

    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "text/vcard; charset=utf-8"),
            (header::CONTENT_DISPOSITION, "attachment; filename=\"contact.vcf\""),
        ],
        vcf,
    ))
}

// ── Organiser & Event Web Compat Routes ─────────────────────────────────────

async fn list_my_events(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    let org_id = user.effective_organiser_id();
    let uid = user.effective_user_id();

    let rows = sqlx::query(
        r#"SELECT e.id, e.slug, e.short_hash, e.name, e.description, e.venue, e.start_at, e.end_at,
                  e.expected_count, e.status::text AS status, e.rejection_reason, e.qr_url,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count,
                  (SELECT COUNT(*) FROM connection_requests cr WHERE cr.event_id = e.id AND cr.status = 'ACCEPTED') AS connection_count
           FROM events e
           WHERE e.status <> 'DELETED'
             AND (e.owner_user_id = $1 OR ($2 IS NOT NULL AND e.organiser_id = $2))
           ORDER BY e.created_at DESC"#,
    )
    .bind(uid)
    .bind(org_id)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let ac: i64 = r.get("attendee_count");
            let cc: i64 = r.get("connection_count");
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
                "status": r.get::<String, _>("status"),
                "rejectionReason": r.get::<Option<String>, _>("rejection_reason"),
                "qrUrl": r.get::<Option<String>, _>("qr_url"),
                "attendeeCount": ac,
                "connectionCount": cc,
                "_count": { "attendees": ac, "connections": cc },
            })
        })
        .collect();
    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateEventWebReq {
    name: String,
    description: Option<String>,
    venue: String,
    start_at: String,
    end_at: Option<String>,
    expected_count: Option<i32>,
    brand_primary: Option<String>,
    brand_secondary: Option<String>,
}

async fn create_event_web(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<CreateEventWebReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    let org_id = user
        .effective_organiser_id()
        .ok_or_else(|| AppError::Forbidden("Organiser account required".into()))?
        .to_string();

    let start_at = chrono::DateTime::parse_from_rfc3339(&req.start_at)
        .map(|d| d.naive_utc())
        .or_else(|_| NaiveDateTime::parse_from_str(&req.start_at, "%Y-%m-%dT%H:%M"))
        .unwrap_or_else(|_| Utc::now().naive_utc());
    let end_at = req
        .end_at
        .as_deref()
        .and_then(|s| {
            chrono::DateTime::parse_from_rfc3339(s)
                .map(|d| d.naive_utc())
                .or_else(|_| NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M"))
                .ok()
        })
        .unwrap_or_else(|| start_at + chrono::Duration::hours(8));

    let id = generate_id("evt_");
    let raw_hash = generate_id("");
    let short_hash = &raw_hash[..8.min(raw_hash.len())];
    let slug_base: String = req
        .name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .trim_matches('-')
        .to_string();
    let slug = format!(
        "{}-{}",
        if slug_base.is_empty() { "event" } else { &slug_base },
        short_hash
    );

    sqlx::query(
        r#"INSERT INTO events
            (id, organiser_id, owner_user_id, slug, short_hash, name, description, start_at, end_at, venue,
             expected_count, brand_primary, brand_secondary, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PENDING_APPROVAL'::"EventStatus", NOW(), NOW())"#,
    )
    .bind(&id)
    .bind(&org_id)
    .bind(user.user_id.as_deref())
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
    .execute(&state.db)
    .await?;

    state.broadcast_event(serde_json::json!({
        "channel": "admins",
        "event": "event:requested",
        "payload": { "eventId": id, "name": req.name, "venue": req.venue }
    }));

    Ok(Json(serde_json::json!({
        "id": id,
        "slug": slug,
        "shortHash": short_hash,
        "name": req.name,
        "venue": req.venue,
        "startAt": start_at,
        "endAt": end_at,
        "status": "PENDING_APPROVAL",
    })))
}

async fn get_event_by_id(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let r = sqlx::query(
        r#"SELECT e.id, e.slug, e.short_hash, e.name, e.description, e.venue, e.start_at, e.end_at,
                  e.expected_count, e.registration_url, e.rejection_reason,
                  e.status::text AS status, e.brand_primary, e.brand_secondary, e.qr_url,
                  o.id AS org_id, o.name AS org_name, o.organisation,
                  (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count,
                  (SELECT COUNT(*) FROM connection_requests cr WHERE cr.event_id = e.id AND cr.status = 'ACCEPTED') AS connection_count
           FROM events e
           JOIN organisers o ON o.id = e.organiser_id
           WHERE (e.id = $1 OR e.slug = $1) AND e.status <> 'DELETED' LIMIT 1"#,
    )
    .bind(&event_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let ev_id: String = r.get("id");
    let status: String = r.get("status");
    if status != "PUBLISHED" && !security::is_member_of_event(&state.db, &user, &ev_id).await? {
        return Err(AppError::Forbidden("You do not have permission to view this event.".into()));
    }

    let ac: i64 = r.get("attendee_count");
    let cc: i64 = r.get("connection_count");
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
        "rejectionReason": r.get::<Option<String>, _>("rejection_reason"),
        "status": r.get::<String, _>("status"),
        "brandPrimary": r.get::<String, _>("brand_primary"),
        "brandSecondary": r.get::<String, _>("brand_secondary"),
        "qrUrl": r.get::<Option<String>, _>("qr_url"),
        "attendeeCount": ac,
        "connectionCount": cc,
        "organiser": {
            "id": r.get::<String, _>("org_id"),
            "name": r.get::<String, _>("org_name"),
            "organisation": r.get::<String, _>("organisation"),
        },
        "_count": { "attendees": ac, "connections": cc },
    })))
}

fn parse_event_datetime(raw: &str) -> Result<NaiveDateTime, AppError> {
    let trimmed = raw.trim();
    chrono::DateTime::parse_from_rfc3339(trimmed)
        .map(|d| d.naive_utc())
        .or_else(|_| NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M:%S%.f"))
        .or_else(|_| NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M:%S"))
        .or_else(|_| NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M"))
        .or_else(|_| NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S"))
        .map_err(|_| AppError::BadRequest("Invalid event date/time format.".into()))
}

async fn update_event_web(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
    Json(body): Json<serde_json::Value>,
) -> AppResult<Json<serde_json::Value>> {
    security::assert_owns_event(&state.db, &user, &event_id).await?;

    let existing = sqlx::query(
        "SELECT start_at, end_at, expected_count, registration_url FROM events WHERE id = $1 LIMIT 1",
    )
    .bind(&event_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let cur_start: NaiveDateTime = existing.get("start_at");
    let cur_end: NaiveDateTime = existing.get("end_at");
    let mut next_expected: Option<i32> = existing.get("expected_count");
    let mut next_reg_url: Option<String> = existing.get("registration_url");

    let name_opt = if let Some(val) = body.get("name") {
        let s = val.as_str().unwrap_or("").trim();
        if s.chars().count() < 2 || s.chars().count() > 160 {
            return Err(AppError::BadRequest(
                "Event name must be between 2 and 160 characters.".into(),
            ));
        }
        Some(s.to_string())
    } else {
        None
    };

    let venue_opt = if let Some(val) = body.get("venue") {
        let s = val.as_str().unwrap_or("").trim();
        if s.chars().count() < 2 || s.chars().count() > 240 {
            return Err(AppError::BadRequest(
                "Event venue must be between 2 and 240 characters.".into(),
            ));
        }
        Some(s.to_string())
    } else {
        None
    };

    let desc_opt = if let Some(val) = body.get("description") {
        let s = val.as_str().unwrap_or("").trim();
        if s.chars().count() > 500 {
            return Err(AppError::BadRequest(
                "Event description must be 500 characters or fewer.".into(),
            ));
        }
        Some(s.to_string())
    } else {
        None
    };

    let start_opt = if let Some(val) = body.get("startAt").filter(|v| !v.is_null()) {
        let raw = val
            .as_str()
            .ok_or_else(|| AppError::BadRequest("Invalid startAt value.".into()))?;
        Some(parse_event_datetime(raw)?)
    } else {
        None
    };

    let end_opt = if let Some(val) = body.get("endAt").filter(|v| !v.is_null()) {
        let raw = val
            .as_str()
            .ok_or_else(|| AppError::BadRequest("Invalid endAt value.".into()))?;
        Some(parse_event_datetime(raw)?)
    } else {
        None
    };

    let eff_start = start_opt.unwrap_or(cur_start);
    let eff_end = end_opt.unwrap_or(cur_end);
    if eff_end <= eff_start {
        return Err(AppError::BadRequest(
            "Event end date/time must be after start date/time.".into(),
        ));
    }

    if let Some(val) = body.get("expectedCount") {
        if val.is_null() {
            next_expected = None;
        } else if let Some(n) = val.as_i64() {
            if !(1..=100_000).contains(&n) {
                return Err(AppError::BadRequest(
                    "Expected capacity must be between 1 and 100,000.".into(),
                ));
            }
            next_expected = Some(n as i32);
        } else {
            return Err(AppError::BadRequest(
                "Expected capacity must be a valid whole number.".into(),
            ));
        }
    }

    if let Some(val) = body.get("registrationUrl") {
        if val.is_null() {
            next_reg_url = None;
        } else if let Some(raw) = val.as_str() {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                next_reg_url = None;
            } else if (!trimmed.starts_with("https://") && !trimmed.starts_with("http://"))
                || trimmed.len() > 500
            {
                return Err(AppError::BadRequest(
                    "External registration URL must start with http:// or https://.".into(),
                ));
            } else {
                next_reg_url = Some(trimmed.to_string());
            }
        } else {
            return Err(AppError::BadRequest("Invalid registrationUrl.".into()));
        }
    }

    // Preserve existing status, organiser_id, slug, qr_url, attendees, and connections untouched.
    sqlx::query(
        r#"UPDATE events
           SET name = COALESCE($1, name),
               description = COALESCE($2, description),
               venue = COALESCE($3, venue),
               start_at = $4,
               end_at = $5,
               expected_count = $6,
               registration_url = $7,
               updated_at = NOW()
           WHERE id = $8"#,
    )
    .bind(name_opt.as_deref())
    .bind(desc_opt.as_deref())
    .bind(venue_opt.as_deref())
    .bind(eff_start)
    .bind(eff_end)
    .bind(next_expected)
    .bind(next_reg_url.as_deref())
    .bind(&event_id)
    .execute(&state.db)
    .await?;

    get_event_by_id(State(state), user, Path(event_id)).await
}

async fn submit_event_approval(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    security::assert_owns_event(&state.db, &user, &event_id).await?;
    let row = sqlx::query(
        "UPDATE events SET status = 'PENDING_APPROVAL'::\"EventStatus\", updated_at = NOW() WHERE id = $1 RETURNING id, name, venue",
    )
    .bind(&event_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

    let name: String = row.get("name");
    let venue: String = row.get("venue");
    state.broadcast_event(serde_json::json!({
        "channel": "admins",
        "event": "event:requested",
        "payload": { "eventId": event_id, "name": name, "venue": venue }
    }));

    Ok(Json(serde_json::json!({ "id": event_id, "status": "PENDING_APPROVAL" })))
}

async fn list_event_announcements(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    if !security::is_member_of_event(&state.db, &user, &event_id).await? {
        return Err(AppError::Forbidden(
            "Only event members or the organiser can view event announcements.".into(),
        ));
    }
    let rows = sqlx::query(
        "SELECT id, title, body, link_url, sent_at, recipient_count FROM announcements WHERE event_id = $1 ORDER BY sent_at DESC LIMIT 50",
    )
    .bind(&event_id)
    .fetch_all(&state.db)
    .await?;
    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "title": r.get::<String, _>("title"),
                "body": r.get::<String, _>("body"),
                "linkUrl": r.get::<Option<String>, _>("link_url"),
                "sentAt": r.get::<NaiveDateTime, _>("sent_at"),
                "recipientCount": r.get::<i32, _>("recipient_count"),
            })
        })
        .collect();
    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AnnouncementReq {
    title: String,
    body: String,
    link_url: Option<String>,
}

async fn create_event_announcement(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
    Json(req): Json<AnnouncementReq>,
) -> AppResult<Json<serde_json::Value>> {
    security::assert_owns_event(&state.db, &user, &event_id).await?;
    let org_id = user.effective_organiser_id().unwrap_or(&user.sub);
    let id = generate_id("ann_");
    let att_ids: Vec<String> = sqlx::query_scalar("SELECT id FROM attendees WHERE event_id = $1")
        .bind(&event_id)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();

    sqlx::query(
        "INSERT INTO announcements (id, event_id, organiser_id, title, body, link_url, sent_at, recipient_count) VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7)",
    )
    .bind(&id)
    .bind(&event_id)
    .bind(org_id)
    .bind(req.title.trim())
    .bind(req.body.trim())
    .bind(&req.link_url)
    .bind(att_ids.len() as i32)
    .execute(&state.db)
    .await?;

    for aid in &att_ids {
        let _ = sqlx::query(
            "INSERT INTO notifications (id, attendee_id, event_type, title, body, is_read, related_entity_id, created_at) VALUES ($1, $2, 'ANNOUNCEMENT', $3, $4, false, $5, NOW())",
        )
        .bind(generate_id("ntf_"))
        .bind(aid)
        .bind(req.title.trim())
        .bind(req.body.trim())
        .bind(&event_id)
        .execute(&state.db)
        .await;
    }

    state.broadcast_event(serde_json::json!({
        "channel": format!("event:{event_id}"),
        "event": "announcement",
        "payload": {
            "id": id,
            "eventId": event_id,
            "title": req.title.trim(),
            "body": req.body.trim(),
        }
    }));

    Ok(Json(serde_json::json!({ "id": id, "recipientCount": att_ids.len() })))
}

async fn list_event_connections(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let me_id = resolve_my_attendee_for_event(&state, &user, &event_id)
        .await
        .ok_or_else(|| AppError::Forbidden("You are not a member of this event.".into()))?;
    let rows = sqlx::query(
        r#"SELECT cr.id, cr.status::text AS status, cr.sender_id, cr.receiver_id, cr.message, cr.created_at,
                  p.id AS peer_id, p.first_name, p.last_name, p.email, p.phone, p.company, p.designation, p.industry, p.city
           FROM connection_requests cr
           JOIN attendees p ON p.id = (CASE WHEN cr.sender_id = $2 THEN cr.receiver_id ELSE cr.sender_id END)
           WHERE cr.event_id = $1 AND (cr.sender_id = $2 OR cr.receiver_id = $2)
           ORDER BY cr.created_at DESC"#,
    )
    .bind(&event_id)
    .bind(&me_id)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let status: String = r.get("status");
            let unlocked = status == "ACCEPTED";
            let attendee = if unlocked {
                serde_json::json!({
                    "id": r.get::<String, _>("peer_id"),
                    "firstName": r.get::<String, _>("first_name"),
                    "lastName": r.get::<String, _>("last_name"),
                    "email": r.get::<String, _>("email"),
                    "phone": r.get::<String, _>("phone"),
                    "company": r.get::<String, _>("company"),
                    "designation": r.get::<String, _>("designation"),
                    "industry": r.get::<String, _>("industry"),
                    "city": r.get::<String, _>("city"),
                })
            } else {
                serde_json::json!({
                    "id": r.get::<String, _>("peer_id"),
                    "firstName": r.get::<String, _>("first_name"),
                    "lastName": r.get::<String, _>("last_name"),
                    "company": r.get::<String, _>("company"),
                    "designation": r.get::<String, _>("designation"),
                })
            };
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "status": status,
                "senderId": r.get::<String, _>("sender_id"),
                "receiverId": r.get::<String, _>("receiver_id"),
                "message": r.get::<Option<String>, _>("message"),
                "createdAt": r.get::<NaiveDateTime, _>("created_at"),
                "attendee": attendee,
            })
        })
        .collect();
    Ok(Json(serde_json::json!({ "data": data })))
}

async fn list_event_connection_requests(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    list_event_connections(State(state), user, Path(event_id)).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateConnReq {
    receiver_id: String,
    message: Option<String>,
}

async fn create_event_connection(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
    Json(req): Json<CreateConnReq>,
) -> AppResult<Json<serde_json::Value>> {
    let me_id = resolve_my_attendee_for_event(&state, &user, &event_id)
        .await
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

    let id = generate_id("conn_");
    sqlx::query(
        r#"INSERT INTO connection_requests (id, event_id, sender_id, receiver_id, status, message, created_at)
           VALUES ($1, $2, $3, $4, 'PENDING'::"ConnectionStatus", $5, NOW())
           ON CONFLICT (event_id, sender_id, receiver_id) DO NOTHING"#,
    )
    .bind(&id)
    .bind(&event_id)
    .bind(&me_id)
    .bind(receiver_id)
    .bind(&req.message)
    .execute(&state.db)
    .await?;

    state.broadcast_event(serde_json::json!({
        "channel": format!("user:{receiver_id}"),
        "event": "connection:request",
        "payload": { "id": id, "eventId": event_id, "senderId": me_id, "receiverId": receiver_id }
    }));

    Ok(Json(serde_json::json!({ "id": id, "status": "PENDING" })))
}

async fn act_on_event_connection(
    State(state): State<AppState>,
    user: AuthUser,
    Path((event_id, cid, action)): Path<(String, String, String)>,
) -> AppResult<Json<serde_json::Value>> {
    let st = match action.to_lowercase().as_str() {
        "accept" => "ACCEPTED",
        "decline" | "reject" => "DECLINED",
        "withdraw" => "WITHDRAWN",
        _ => return Err(AppError::BadRequest("Invalid connection action".into())),
    };

    let row = sqlx::query(
        "SELECT sender_id, receiver_id, status::text AS status FROM connection_requests WHERE id = $1 AND event_id = $2 LIMIT 1",
    )
    .bind(&cid)
    .bind(&event_id)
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
    if st == "WITHDRAWN" {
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
    .bind(st)
    .bind(&cid)
    .execute(&state.db)
    .await?;

    state.broadcast_event(serde_json::json!({
        "channel": format!("user:{sender_id}"),
        "event": "connection:updated",
        "payload": { "id": cid, "eventId": event_id, "status": st }
    }));

    Ok(Json(serde_json::json!({ "id": cid, "status": st })))
}

async fn event_suggestions(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    if !security::is_member_of_event(&state.db, &user, &event_id).await? {
        return Err(AppError::Forbidden(
            "Only verified attendees of this event can view networking suggestions.".into(),
        ));
    }
    let me_id = resolve_my_attendee_for_event(&state, &user, &event_id)
        .await
        .unwrap_or_default();
    let rows = sqlx::query(
        r#"SELECT id, first_name, last_name, company, designation, role::text AS role
           FROM attendees WHERE event_id = $1 AND id <> $2 AND is_paused = false
           ORDER BY last_active_at DESC LIMIT 12"#,
    )
    .bind(&event_id)
    .bind(&me_id)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "firstName": r.get::<String, _>("first_name"),
                "lastName": r.get::<String, _>("last_name"),
                "company": r.get::<String, _>("company"),
                "designation": r.get::<String, _>("designation"),
                "role": r.get::<String, _>("role"),
                "score": 85,
            })
        })
        .collect();
    Ok(Json(serde_json::json!({ "data": data })))
}

async fn event_activities(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    if !security::is_member_of_event(&state.db, &user, &event_id).await? {
        return Err(AppError::Forbidden(
            "Only event members or the organiser can view event activity.".into(),
        ));
    }
    let rows = sqlx::query(
        r#"SELECT a.id, a.type, a.metadata, a.created_at, att.first_name, att.last_name, att.company
           FROM activities a
           JOIN attendees att ON att.id = a.attendee_id
           WHERE a.event_id = $1
           ORDER BY a.created_at DESC LIMIT 30"#,
    )
    .bind(&event_id)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "type": r.get::<String, _>("type"),
                "metadata": r.get::<serde_json::Value, _>("metadata"),
                "createdAt": r.get::<NaiveDateTime, _>("created_at"),
                "attendee": {
                    "firstName": r.get::<String, _>("first_name"),
                    "lastName": r.get::<String, _>("last_name"),
                    "company": r.get::<String, _>("company"),
                }
            })
        })
        .collect();
    Ok(Json(serde_json::json!({ "data": data })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InviteAttendeeReq {
    first_name: String,
    last_name: Option<String>,
    email: String,
    phone: Option<String>,
    company: Option<String>,
    designation: Option<String>,
    city: Option<String>,
}

async fn invite_attendee(
    State(state): State<AppState>,
    user: AuthUser,
    Path(event_id): Path<String>,
    Json(req): Json<InviteAttendeeReq>,
) -> AppResult<Json<serde_json::Value>> {
    security::assert_owns_event(&state.db, &user, &event_id).await?;
    let id = generate_id("att_");
    let email = req.email.trim().to_lowercase();
    sqlx::query(
        r#"INSERT INTO attendees
            (id, event_id, first_name, last_name, email, phone, designation, company, business_type, industry, city, registered_at, last_active_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Services', 'General', $9, NOW(), NOW())
           ON CONFLICT (event_id, email) DO NOTHING"#,
    )
    .bind(&id)
    .bind(&event_id)
    .bind(req.first_name.trim())
    .bind(req.last_name.unwrap_or_default().trim())
    .bind(&email)
    .bind(req.phone.unwrap_or_default().trim())
    .bind(req.designation.unwrap_or_else(|| "Guest".into()).trim())
    .bind(req.company.unwrap_or_else(|| "Independent".into()).trim())
    .bind(req.city.unwrap_or_else(|| "Chennai".into()).trim())
    .execute(&state.db)
    .await?;
    Ok(Json(serde_json::json!({ "id": id, "email": email, "invited": true })))
}

async fn get_organiser_me(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    let org_id = user.effective_organiser_id().unwrap_or(&user.sub);
    let r = sqlx::query(
        "SELECT id, name, organisation, email, mobile, status::text AS status FROM organisers WHERE id = $1 LIMIT 1",
    )
    .bind(org_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Organiser profile not found".into()))?;
    Ok(Json(serde_json::json!({
        "id": r.get::<String, _>("id"),
        "name": r.get::<String, _>("name"),
        "organisation": r.get::<String, _>("organisation"),
        "email": r.get::<String, _>("email"),
        "mobile": r.get::<String, _>("mobile"),
        "status": r.get::<String, _>("status"),
    })))
}

async fn update_organiser_me(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<serde_json::Value>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("organiser")?;
    let org_id = user.effective_organiser_id().unwrap_or(&user.sub);
    sqlx::query(
        r#"UPDATE organisers
           SET name = COALESCE($1, name),
               organisation = COALESCE($2, organisation),
               mobile = COALESCE($3, mobile),
               updated_at = NOW()
           WHERE id = $4"#,
    )
    .bind(body.get("name").and_then(|v| v.as_str()))
    .bind(body.get("organisation").and_then(|v| v.as_str()))
    .bind(body.get("mobile").and_then(|v| v.as_str()))
    .bind(org_id)
    .execute(&state.db)
    .await?;
    get_organiser_me(State(state), user).await
}
