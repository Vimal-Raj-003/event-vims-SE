use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use sqlx::Row;

use crate::AppState;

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
