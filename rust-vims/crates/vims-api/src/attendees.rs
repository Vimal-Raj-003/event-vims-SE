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
    state::AppState,
};
use vims_shared::generate_id;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/public/events/{slug}", get(get_public_event))
        .route("/qr/svg", get(generate_qr_svg))
        .route("/attendees/me", get(get_me).patch(update_me))
        .route("/attendees/me/history", get(get_my_history))
        .route("/events/{event_id}/attendees", get(list_event_attendees))
        .route("/connections", get(list_connections))
        .route("/connections/request", post(send_connection_request))
        .route("/connections/{id}/respond", patch(respond_connection_request))
        .route("/chat/{peer_id}/messages", get(list_chat_messages).post(send_chat_message))
        .route("/notifications", get(list_notifications))
}

async fn get_public_event(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let row = sqlx::query(
        "SELECT e.id, e.slug, e.name, e.description, e.start_at, e.end_at, e.venue,
                e.status::text AS status, e.brand_primary, e.brand_secondary,
                o.name AS organiser_name, o.organisation AS organiser_org,
                (SELECT COUNT(*) FROM attendees a WHERE a.event_id = e.id) AS attendee_count
         FROM events e
         JOIN organisers o ON o.id = e.organiser_id
         WHERE e.slug = $1 OR e.id = $1
         LIMIT 1",
    )
    .bind(slug.trim())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Event not found".into()))?;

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
        "organiserName": row.get::<String, _>("organiser_name"),
        "organisation": row.get::<String, _>("organiser_org"),
        "attendeeCount": row.get::<i64, _>("attendee_count"),
    })))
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

async fn get_me(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let row = sqlx::query(
        "SELECT a.id, a.event_id, a.first_name, a.last_name, a.email, a.phone, a.designation,
                a.company, a.industry, a.city, a.address, a.website_url, a.linkedin_url,
                a.profile_completed, a.profile_view_count, a.card_share_count, a.qr_scan_count,
                e.name AS event_name, e.slug AS event_slug, e.venue AS event_venue, e.start_at, e.end_at
         FROM attendees a
         JOIN events e ON e.id = a.event_id
         WHERE a.id = $1 LIMIT 1",
    )
    .bind(&user.sub)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("Attendee profile not found".into()))?;

    Ok(Json(serde_json::json!({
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
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateMeReq {
    first_name: Option<String>,
    last_name: Option<String>,
    phone: Option<String>,
    company: Option<String>,
    designation: Option<String>,
    industry: Option<String>,
    city: Option<String>,
    address: Option<String>,
    website_url: Option<String>,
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
    user.require_role("attendee")?;
    sqlx::query(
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
            profile_completed = true,
            profile_completed_at = COALESCE(profile_completed_at, NOW()),
            last_active_at = NOW()
         WHERE id = $10",
    )
    .bind(req.first_name)
    .bind(req.last_name)
    .bind(req.phone)
    .bind(req.company)
    .bind(req.designation)
    .bind(req.industry)
    .bind(req.city)
    .bind(req.address)
    .bind(req.website_url)
    .bind(&user.sub)
    .execute(&state.db)
    .await?;

    let mut auto_connected = 0usize;
    if let Some(ev_id) = user.event_id.as_deref() {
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
                .bind(&user.sub)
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
                .bind(&user.sub)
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
                .bind(&user.sub)
                .bind(&peer_id)
                .execute(&state.db)
                .await;
                if let Ok(r) = res {
                    auto_connected += r.rows_affected() as usize;
                }
            }
        }
    }

    Ok(Json(serde_json::json!({ "updated": true, "autoConnected": auto_connected })))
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
    let search = format!("%{}%", query.q.unwrap_or_default().trim().to_lowercase());
    let rows = sqlx::query(
        "SELECT a.id, a.first_name, a.last_name, a.company, a.designation, a.industry, a.city, a.phone, a.email,
                (SELECT cr.status::text FROM connection_requests cr
                 WHERE cr.event_id = a.event_id
                   AND ((cr.sender_id = $2 AND cr.receiver_id = a.id) OR (cr.sender_id = a.id AND cr.receiver_id = $2))
                 LIMIT 1) AS conn_status
         FROM attendees a
         WHERE a.event_id = $1 AND a.id <> $2
           AND (LOWER(a.first_name || ' ' || a.last_name) LIKE $3 OR LOWER(a.company) LIKE $3 OR LOWER(a.industry) LIKE $3)
         ORDER BY a.profile_completed DESC, a.registered_at DESC
         LIMIT 100",
    )
    .bind(&event_id)
    .bind(&user.sub)
    .bind(&search)
    .fetch_all(&state.db)
    .await?;

    let members: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let status = r.get::<Option<String>, _>("conn_status").unwrap_or_else(|| "NONE".into());
            let unlocked = status == "ACCEPTED";
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "fullName": format!("{} {}", r.get::<String, _>("first_name"), r.get::<String, _>("last_name")).trim().to_string(),
                "company": r.get::<String, _>("company"),
                "designation": r.get::<String, _>("designation"),
                "industry": r.get::<String, _>("industry"),
                "city": r.get::<String, _>("city"),
                "phone": if unlocked { r.get::<String, _>("phone") } else { String::new() },
                "email": if unlocked { r.get::<String, _>("email") } else { String::new() },
                "connectionStatus": status,
            })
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
                "phone": if unlocked { r.get::<String, _>("phone") } else { String::new() },
                "email": if unlocked { r.get::<String, _>("email") } else { String::new() },
                "city": r.get::<String, _>("city"),
            })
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
        .or(user.event_id)
        .ok_or_else(|| AppError::BadRequest("eventId is required".into()))?;

    let id = generate_id("conn_");
    sqlx::query(
        "INSERT INTO connection_requests (id, event_id, sender_id, receiver_id, status, created_at)
         VALUES ($1, $2, $3, $4, 'PENDING', NOW())
         ON CONFLICT (event_id, sender_id, receiver_id) DO NOTHING",
    )
    .bind(&id)
    .bind(&event_id)
    .bind(&user.sub)
    .bind(req.receiver_id.trim())
    .execute(&state.db)
    .await?;

    Ok(Json(serde_json::json!({ "sent": true, "id": id })))
}

#[derive(Deserialize)]
struct RespondReq {
    action: String, // "accept" | "decline"
}

async fn respond_connection_request(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<RespondReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let next_status = if req.action.eq_ignore_ascii_case("accept") {
        "ACCEPTED"
    } else {
        "DECLINED"
    };
    sqlx::query(
        "UPDATE connection_requests SET status = $1::\"ConnectionStatus\", responded_at = NOW() WHERE id = $2",
    )
    .bind(next_status)
    .bind(&id)
    .execute(&state.db)
    .await?;

    Ok(Json(serde_json::json!({ "id": id, "status": next_status })))
}

async fn list_chat_messages(
    State(state): State<AppState>,
    user: AuthUser,
    Path(peer_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let conv_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM conversations
         WHERE (participant_a_id = $1 AND participant_b_id = $2)
            OR (participant_a_id = $2 AND participant_b_id = $1)
         LIMIT 1",
    )
    .bind(&user.sub)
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
        serde_json::json!({
            "id": m.get::<String, _>("id"),
            "senderId": m.get::<String, _>("sender_id"),
            "isMe": m.get::<String, _>("sender_id") == user.sub,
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
    let event_id = user
        .event_id
        .clone()
        .ok_or_else(|| AppError::BadRequest("Missing eventId".into()))?;

    let (a, b) = if user.sub < peer_id {
        (user.sub.clone(), peer_id.clone())
    } else {
        (peer_id.clone(), user.sub.clone())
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
    .bind(&user.sub)
    .bind(text)
    .execute(&state.db)
    .await?;

    let _ = sqlx::query("UPDATE conversations SET last_message_at = NOW() WHERE id = $1")
        .bind(&conv_id)
        .execute(&state.db)
        .await;

    state.broadcast_event(serde_json::json!({
        "type": "chat_message",
        "conversationId": conv_id,
        "senderId": user.sub,
        "receiverId": peer_id,
        "body": text,
    }));

    Ok(Json(serde_json::json!({ "id": msg_id, "conversationId": conv_id, "body": text })))
}

async fn list_notifications(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let event_id = user.event_id.clone().unwrap_or_default();
    let rows = sqlx::query(
        "SELECT id, title, body, sent_at FROM announcements
         WHERE event_id = $1 ORDER BY sent_at DESC LIMIT 20",
    )
    .bind(&event_id)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .map(|r| {
        serde_json::json!({
            "id": r.get::<String, _>("id"),
            "title": r.get::<String, _>("title"),
            "body": r.get::<String, _>("body"),
            "createdAt": r.get::<NaiveDateTime, _>("sent_at"),
        })
    })
    .collect::<Vec<_>>();

    Ok(Json(serde_json::json!({ "data": rows })))
}
