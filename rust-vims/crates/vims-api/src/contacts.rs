use axum::{
    extract::{Form, Multipart, Path, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::{get, patch, post},
    Json, Router,
};
use base64::Engine;
use chrono::Utc;
use rust_xlsxwriter::{Color, Format, Workbook};
use serde::Deserialize;
use sqlx::Row;

use crate::{
    auth::AuthUser,
    error::{AppError, AppResult},
    state::AppState,
};
use vims_shared::{
    build_vcard_bundle, detect_image_mime, format_display_phones, generate_id, validate_emails,
    ScanCardResponse, ScannedCardFields, ScannedCardItem, VCardEntry,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/ocr/scan-card", post(scan_visiting_card))
        .route("/attendees/me/contacts", get(list_contacts).post(create_contact))
        .route(
            "/attendees/me/contacts/export",
            get(export_contacts_excel).post(export_session_cards_excel),
        )
        .route("/attendees/me/contacts/vcard", get(export_contacts_vcard))
        .route("/attendees/me/contacts/{id}", patch(update_contact).delete(delete_contact))
        .route("/vcard-bundle", post(serve_vcard_bundle))
}

async fn scan_visiting_card(
    State(state): State<AppState>,
    user: AuthUser,
    mut multipart: Multipart,
) -> AppResult<Json<serde_json::Value>> {
    state.rate_limiter.check(
        "ocr_scan",
        user.effective_user_id(),
        20,
        std::time::Duration::from_secs(300),
    )?;
    let mut img_bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Invalid multipart upload: {e}")))?
    {
        if field.name() == Some("image") || img_bytes.is_none() {
            let data = field
                .bytes()
                .await
                .map_err(|e| AppError::BadRequest(format!("Failed reading upload: {e}")))?;
            if !data.is_empty() {
                img_bytes = Some(data.to_vec());
                break;
            }
        }
    }

    let bytes = img_bytes.ok_or_else(|| AppError::BadRequest("Visiting card image is required".into()))?;
    if bytes.len() > 8 * 1024 * 1024 {
        return Err(AppError::BadRequest("Image must be 8 MB or smaller".into()));
    }
    let mime = detect_image_mime(&bytes)
        .ok_or_else(|| AppError::BadRequest("Only genuine JPEG, PNG, or WebP images are supported".into()))?;

    // Pure Rust-mediated Gemini Vision OCR (no Python/FastAPI sidecar — API key kept strictly on Rust server via x-goog-api-key header)
    let api_key = state.config.gemini_api_key.as_deref().ok_or_else(|| {
        AppError::Internal(
            "GEMINI_API_KEY is not configured on the Rust server. Please configure GEMINI_API_KEY to scan visiting cards."
                .into(),
        )
    })?;

    match call_gemini_multi_card(&state.http, api_key, &bytes, mime).await {
        Ok(gemini_res) => {
            tracing::info!("Gemini OCR extracted {} card(s)", gemini_res.cards.len());
            Ok(Json(serde_json::to_value(gemini_res).unwrap_or_default()))
        }
        Err(err) => {
            tracing::warn!("Gemini Vision OCR failed: {err}");
            Err(AppError::Internal(
                "Could not extract visiting card details right now. Please try a clearer photo or enter details manually."
                    .into(),
            ))
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeminiRawCard {
    #[serde(default)]
    person_name: Option<String>,
    #[serde(default)]
    business_name: Option<String>,
    #[serde(default)]
    phones: Option<Vec<String>>,
    #[serde(default)]
    emails: Option<Vec<String>>,
    #[serde(default)]
    address: Option<String>,
    #[serde(default)]
    designation: Option<String>,
    #[serde(default)]
    website: Option<String>,
    #[serde(default)]
    linkedin: Option<String>,
    #[serde(default)]
    verification_note: Option<String>,
}

#[derive(Deserialize)]
struct GeminiBatchPayload {
    #[serde(default)]
    cards: Vec<GeminiRawCard>,
}

/// Build the Gemini generateContent endpoint URL WITHOUT embedding the API key.
/// The API key MUST always be sent via the `x-goog-api-key` HTTP header.
pub(crate) fn gemini_endpoint_url(model_id: &str) -> String {
    format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent"
    )
}

/// Sanitize Gemini error messages so API keys, query strings, or card PII never enter logs.
pub(crate) fn sanitize_gemini_error(model_id: &str, status_or_kind: &str) -> String {
    let clean: String = status_or_kind
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == ' ' || *c == '-' || *c == '_')
        .take(48)
        .collect();
    format!("{model_id} ({clean})")
}

async fn call_gemini_multi_card(
    http: &reqwest::Client,
    api_key: &str,
    bytes: &[u8],
    mime: &str,
) -> Result<ScanCardResponse, String> {
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    let prompt = "Extract EVERY visible visiting/business card from this photo (including dark/black cards, sideways/rotated cards, and stylized logo cards) into strict JSON: \
        {\"cards\":[{\"personName\":\"\",\"businessName\":\"\",\"phones\":[],\"emails\":[],\"address\":\"\",\"designation\":\"\",\"website\":\"\",\"linkedin\":\"\",\"verificationNote\":\"\"}]}. \
        Rules: Never invent missing data (use empty string). Read stylized/logo company names (join brand and legal name with ' / ' if both appear). \
        Never put job titles (CEO, Founder, Director, Manager) in personName. Preserve ALL phone numbers (with +91/country code if shown), ALL emails, website URL, and LinkedIn URL if printed. \
        Join multi-line addresses cleanly with commas into address. \
        If no person name is printed, leave personName empty and put company in businessName.";

    let body = serde_json::json!({
        "contents": [{
            "parts": [
                { "inlineData": { "mimeType": mime, "data": b64 } },
                { "text": prompt }
            ]
        }],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.0
        }
    });

    let candidate_models = ["gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-flash-latest"];
    let mut text_out: Option<(String, String)> = None;
    let mut last_err = "No Gemini model succeeded".to_string();

    for model_id in candidate_models {
        let endpoint = gemini_endpoint_url(model_id);
        match http
            .post(&endpoint)
            .header("x-goog-api-key", api_key)
            .json(&body)
            .timeout(std::time::Duration::from_secs(45))
            .send()
            .await
        {
            Ok(res) if res.status().is_success() => {
                if let Ok(root) = res.json::<serde_json::Value>().await {
                    if let Some(txt) = root
                        .pointer("/candidates/0/content/parts/0/text")
                        .and_then(|v| v.as_str())
                    {
                        text_out = Some((model_id.to_string(), txt.to_string()));
                        break;
                    }
                }
            }
            Ok(res) => {
                last_err = sanitize_gemini_error(model_id, &format!("HTTP {}", res.status().as_u16()));
            }
            Err(e) => {
                let kind = if e.is_timeout() {
                    "timeout"
                } else if e.is_connect() {
                    "connect_error"
                } else {
                    "request_error"
                };
                last_err = sanitize_gemini_error(model_id, kind);
            }
        }
    }

    let (used_model, text) = text_out.ok_or(last_err)?;

    // Gemini 3.x may return {"cards":[...]}, [{"cards":[...]}], or directly [card1, card2, ...]
    let parsed_val: serde_json::Value =
        serde_json::from_str(text.trim()).map_err(|_| "Invalid Gemini JSON response".to_string())?;
    let raw_cards_val: Vec<serde_json::Value> = if let Some(arr) = parsed_val.get("cards").and_then(|v| v.as_array()) {
        arr.clone()
    } else if let Some(top_arr) = parsed_val.as_array() {
        let mut flat = Vec::new();
        for el in top_arr {
            if let Some(inner) = el.get("cards").and_then(|v| v.as_array()) {
                flat.extend(inner.iter().cloned());
            } else if el.is_object() {
                flat.push(el.clone());
            }
        }
        flat
    } else {
        vec![]
    };
    let parsed = GeminiBatchPayload {
        cards: raw_cards_val
            .into_iter()
            .filter_map(|v| serde_json::from_value::<GeminiRawCard>(v).ok())
            .collect(),
    };
    let mut items = Vec::new();
    for raw in parsed.cards {
        let raw_phones = raw.phones.unwrap_or_default();
        let raw_emails = raw.emails.unwrap_or_default();
        let raw_person = raw.person_name.unwrap_or_default();
        let raw_biz = raw.business_name.unwrap_or_default();
        let raw_addr = raw.address.unwrap_or_default();
        let raw_desig = raw.designation.unwrap_or_default();
        let raw_web = raw.website.unwrap_or_default();
        let raw_linkedin = raw.linkedin.unwrap_or_default();
        let raw_note = raw.verification_note.unwrap_or_default();

        let joined_phones = format_display_phones(&raw_phones.join(" / "));
        let phone_str = if joined_phones == "-" { String::new() } else { joined_phones };
        let phone_vec: Vec<String> = if phone_str.is_empty() {
            vec![]
        } else {
            phone_str.split(" / ").map(|s| s.to_string()).collect()
        };
        let joined_emails = validate_emails(&raw_emails.join(" / "));
        let email_str = if joined_emails == "-" { String::new() } else { joined_emails };

        let mut parts = raw_person.trim().splitn(2, ' ');
        let first_name = parts.next().unwrap_or("").trim().to_string();
        let last_name = parts.next().unwrap_or("").trim().to_string();
        let company = raw_biz.trim().to_string();
        let address = raw_addr.trim().to_string();

        if first_name.is_empty() && company.is_empty() && phone_str.is_empty() && email_str.is_empty() {
            continue;
        }

        items.push(ScannedCardItem {
            source: used_model.clone(),
            confidence: 97,
            quality_score: 97,
            crop_preview: String::new(),
            fields: ScannedCardFields {
                first_name,
                last_name,
                email: email_str,
                phone: phone_str,
                phones: phone_vec,
                designation: raw_desig.trim().to_string(),
                company,
                industry: "Other".into(),
                city: address.split(',').next_back().unwrap_or("").trim().to_string(),
                address,
                website_url: raw_web.trim().to_string(),
                linkedin_url: raw_linkedin.trim().to_string(),
                verification_note: raw_note.trim().to_string(),
            },
            raw_text: String::new(),
        });
    }

    let primary = items
        .first()
        .map(|c| c.fields.clone())
        .unwrap_or(ScannedCardFields {
            first_name: String::new(),
            last_name: String::new(),
            email: String::new(),
            phone: String::new(),
            phones: vec![],
            designation: String::new(),
            company: String::new(),
            industry: String::new(),
            city: String::new(),
            address: String::new(),
            website_url: String::new(),
            linkedin_url: String::new(),
            verification_note: String::new(),
        });

    Ok(ScanCardResponse {
        source: used_model,
        confidence: 97,
        quality_score: 97,
        card_count: items.len(),
        is_blurry: false,
        fields: primary,
        cards: items,
        raw_text: String::new(),
    })
}

async fn list_contacts(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let rows = sqlx::query(
        "SELECT id, full_name, designation, company, phone, email, city, industry, website_url, notes, source, created_at
         FROM saved_contacts WHERE attendee_id = $1 ORDER BY created_at DESC",
    )
    .bind(&user.sub)
    .fetch_all(&state.db)
    .await?;

    let data: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.get::<String, _>("id"),
                "fullName": r.get::<String, _>("full_name"),
                "designation": r.get::<String, _>("designation"),
                "company": r.get::<String, _>("company"),
                "phone": r.get::<String, _>("phone"),
                "email": r.get::<String, _>("email"),
                "city": r.get::<String, _>("city"),
                "industry": r.get::<String, _>("industry"),
                "websiteUrl": r.get::<Option<String>, _>("website_url"),
                "notes": r.get::<Option<String>, _>("notes"),
                "source": r.get::<String, _>("source"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "data": data, "total": data.len() })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveContactReq {
    full_name: Option<String>,
    designation: Option<String>,
    company: Option<String>,
    phone: Option<String>,
    email: Option<String>,
    city: Option<String>,
    industry: Option<String>,
    website_url: Option<String>,
    notes: Option<String>,
    source: Option<String>,
}

async fn create_contact(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<SaveContactReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    let event_id = user
        .event_id
        .clone()
        .ok_or_else(|| AppError::BadRequest("Missing eventId in token".into()))?;
    let id = generate_id("sc_");
    let company = req.company.unwrap_or_default().trim().to_string();
    let full_name = req
        .full_name
        .unwrap_or_default()
        .trim()
        .to_string();
    let resolved_name = if full_name.is_empty() {
        if company.is_empty() { "Contact".into() } else { company.clone() }
    } else {
        full_name
    };

    sqlx::query(
        "INSERT INTO saved_contacts (
            id, attendee_id, event_id, full_name, designation, company, phone, email, city,
            industry, website_url, notes, source, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW())",
    )
    .bind(&id)
    .bind(&user.sub)
    .bind(&event_id)
    .bind(&resolved_name)
    .bind(req.designation.unwrap_or_default().trim())
    .bind(&company)
    .bind(req.phone.unwrap_or_default().trim())
    .bind(req.email.unwrap_or_default().trim())
    .bind(req.city.unwrap_or_default().trim())
    .bind(req.industry.unwrap_or_default().trim())
    .bind(req.website_url.and_then(|s| if s.trim().is_empty() { None } else { Some(s.trim().to_string()) }))
    .bind(req.notes.and_then(|s| if s.trim().is_empty() { None } else { Some(s.trim().to_string()) }))
    .bind(req.source.unwrap_or_else(|| "ocr".into()))
    .execute(&state.db)
    .await?;

    Ok(Json(serde_json::json!({ "id": id, "fullName": resolved_name })))
}

async fn update_contact(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(req): Json<SaveContactReq>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    sqlx::query(
        "UPDATE saved_contacts SET
            full_name = COALESCE($1, full_name),
            designation = COALESCE($2, designation),
            company = COALESCE($3, company),
            phone = COALESCE($4, phone),
            email = COALESCE($5, email),
            city = COALESCE($6, city),
            website_url = COALESCE($7, website_url),
            notes = COALESCE($8, notes),
            updated_at = NOW()
         WHERE id = $9 AND attendee_id = $10",
    )
    .bind(req.full_name)
    .bind(req.designation)
    .bind(req.company)
    .bind(req.phone)
    .bind(req.email)
    .bind(req.city)
    .bind(req.website_url)
    .bind(req.notes)
    .bind(&id)
    .bind(&user.sub)
    .execute(&state.db)
    .await?;

    Ok(Json(serde_json::json!({ "id": id, "updated": true })))
}

async fn delete_contact(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    user.require_role("attendee")?;
    sqlx::query("DELETE FROM saved_contacts WHERE id = $1 AND attendee_id = $2")
        .bind(&id)
        .bind(&user.sub)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "deleted": true })))
}

struct ExportContactRow {
    full_name: String,
    company: String,
    phone: String,
    email: String,
    city: String,
    designation: String,
    website_url: Option<String>,
    notes: Option<String>,
}

/// Native Rust 2-Sheet `.xlsx` Export matching VIMS Business Cards + Read Me workbook!
async fn export_contacts_excel(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<impl IntoResponse> {
    user.require_role("attendee")?;
    let rows = sqlx::query(
        "SELECT full_name, company, phone, email, city, designation, website_url, notes
         FROM saved_contacts WHERE attendee_id = $1 ORDER BY created_at DESC",
    )
    .bind(&user.sub)
    .fetch_all(&state.db)
    .await?;

    let records: Vec<ExportContactRow> = rows
        .into_iter()
        .map(|r| ExportContactRow {
            full_name: r.get("full_name"),
            company: r.get("company"),
            phone: r.get("phone"),
            email: r.get("email"),
            city: r.get("city"),
            designation: r.get("designation"),
            website_url: r.get("website_url"),
            notes: r.get("notes"),
        })
        .collect();

    let buf = tokio::task::spawn_blocking(move || build_two_sheet_excel(&records))
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?
        .map_err(|e| AppError::Internal(format!("Excel generation failed: {e}")))?;

    let filename = format!("vims-visiting-cards-{}.xlsx", Utc::now().format("%Y-%m-%d"));
    Ok((
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string(),
            ),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{filename}\""),
            ),
        ],
        buf,
    ))
}

#[derive(Deserialize)]
struct ExportSessionCardInput {
    #[serde(alias = "fullName", default)]
    name: String,
    #[serde(default)]
    company: String,
    #[serde(default)]
    phone: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    address: String,
    #[serde(default)]
    city: String,
    #[serde(default)]
    designation: String,
    #[serde(alias = "websiteUrl", default)]
    website_url: Option<String>,
    #[serde(default)]
    notes: Option<String>,
}

#[derive(Deserialize)]
struct ExportSessionCardsPayload {
    cards: Vec<ExportSessionCardInput>,
}

/// Export ONLY the current session's scanned cards to a clean 2-sheet `.xlsx`
async fn export_session_cards_excel(
    user: AuthUser,
    Json(payload): Json<ExportSessionCardsPayload>,
) -> AppResult<impl IntoResponse> {
    user.require_role("attendee")?;
    let records: Vec<ExportContactRow> = payload
        .cards
        .into_iter()
        .map(|c| {
            let addr = c.address.trim().to_string();
            let notes = if !addr.is_empty() {
                Some(addr)
            } else {
                c.notes
            };
            ExportContactRow {
                full_name: c.name,
                company: c.company,
                phone: c.phone,
                email: c.email,
                city: c.city,
                designation: c.designation,
                website_url: c.website_url,
                notes,
            }
        })
        .collect();

    let buf = tokio::task::spawn_blocking(move || build_two_sheet_excel(&records))
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?
        .map_err(|e| AppError::Internal(format!("Excel generation failed: {e}")))?;

    let filename = format!("vims-visiting-cards-{}.xlsx", Utc::now().format("%Y-%m-%d"));
    Ok((
        StatusCode::OK,
        [
            (
                header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string(),
            ),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{filename}\""),
            ),
        ],
        buf,
    ))
}

fn build_two_sheet_excel(records: &[ExportContactRow]) -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
    let mut wb = Workbook::new();
    let header_fmt = Format::new()
        .set_bold()
        .set_font_color(Color::White)
        .set_background_color(Color::RGB(0x26364A));

    let sheet = wb.add_worksheet();
    sheet.set_name("Business Cards")?;
    sheet.set_freeze_panes(1, 0)?;

    let headers = [
        ("Name", 26.0),
        ("Contact", 32.0),
        ("Company Name", 34.0),
        ("Email", 34.0),
        ("Address", 46.0),
        ("Notes / Verification", 44.0),
    ];
    for (col, (title, width)) in headers.iter().enumerate() {
        sheet.write_string_with_format(0, col as u16, *title, &header_fmt)?;
        sheet.set_column_width(col as u16, *width)?;
    }

    for (idx, c) in records.iter().enumerate() {
        let row = (idx + 1) as u32;
        let raw_name = c.full_name.trim();
        let raw_company = c.company.trim();
        let is_company_only = raw_name.is_empty()
            || (!raw_company.is_empty() && raw_name.eq_ignore_ascii_case(raw_company));

        let display_name = if !raw_name.is_empty() {
            raw_name
        } else if !raw_company.is_empty() {
            raw_company
        } else {
            "-"
        };
        let display_company = if raw_company.is_empty() { "-" } else { raw_company };
        let display_contact = format_display_phones(&c.phone);
        let display_email = if c.email.trim().is_empty() { "-" } else { c.email.trim() };

        let raw_notes = c.notes.as_deref().unwrap_or("").trim();
        let (addr_part, verify_part) = match raw_notes.split_once(" | Verify: ") {
            Some((a, v)) => (a.trim(), v.trim()),
            None => (raw_notes, ""),
        };
        let display_address = if !addr_part.is_empty() {
            addr_part
        } else if !c.city.trim().is_empty() {
            c.city.trim()
        } else {
            "-"
        };

        let mut note_parts = Vec::new();
        if is_company_only && !raw_company.is_empty() {
            note_parts.push("Name field uses the company name because no person's name is printed.".to_string());
        }
        if raw_company.is_empty() {
            note_parts.push("Company name is not clearly printed on the card.".to_string());
        }
        if !c.designation.trim().is_empty() {
            note_parts.push(c.designation.trim().to_string());
        }
        if let Some(web) = &c.website_url {
            if !web.trim().is_empty() {
                note_parts.push(format!("Website: {}", web.trim()));
            }
        }
        if !verify_part.is_empty() {
            note_parts.push(verify_part.to_string());
        }
        let display_notes = if note_parts.is_empty() {
            "-".to_string()
        } else {
            note_parts.join("; ")
        };

        sheet.write_string(row, 0, display_name)?;
        sheet.write_string(row, 1, &display_contact)?;
        sheet.write_string(row, 2, display_company)?;
        sheet.write_string(row, 3, display_email)?;
        sheet.write_string(row, 4, display_address)?;
        sheet.write_string(row, 5, &display_notes)?;
    }

    if !records.is_empty() {
        sheet.autofilter(0, 0, records.len() as u32, 5)?;
    }

    let readme = wb.add_worksheet();
    readme.set_name("Read Me")?;
    readme.set_column_width(0, 84.0)?;
    readme.write_string_with_format(0, 0, "Extraction notes", &header_fmt)?;
    readme.write_string(
        2,
        0,
        &format!("{} business cards exported from VIMS Events.", records.len()),
    )?;
    readme.write_string(
        3,
        0,
        "A hyphen (-) means the detail is not available or is not printed/readable on the card.",
    )?;
    readme.write_string(
        4,
        0,
        "For cards without an individual's name, the company name is used in the Name column so the contact can still be saved.",
    )?;
    readme.write_string(
        5,
        0,
        "Please verify all contact details against the original cards before contacting anyone.",
    )?;

    wb.save_to_buffer()
}

async fn export_contacts_vcard(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<impl IntoResponse> {
    user.require_role("attendee")?;
    let rows = sqlx::query(
        "SELECT full_name, company, phone FROM saved_contacts WHERE attendee_id = $1 ORDER BY created_at DESC",
    )
    .bind(&user.sub)
    .fetch_all(&state.db)
    .await?;

    let entries: Vec<VCardEntry> = rows
        .into_iter()
        .map(|r| VCardEntry {
            name: r.get("full_name"),
            company: r.get("company"),
            phone: r.get("phone"),
        })
        .collect();

    let vcf = build_vcard_bundle(&entries);
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "text/vcard; charset=utf-8".to_string()),
            (
                header::CONTENT_DISPOSITION,
                "inline; filename=\"vims-contacts.vcf\"".to_string(),
            ),
        ],
        vcf,
    ))
}

#[derive(Deserialize)]
struct VCardForm {
    vcf: String,
    filename: Option<String>,
    mode: Option<String>,
}

async fn serve_vcard_bundle(
    _user: AuthUser,
    Form(form): Form<VCardForm>,
) -> AppResult<impl IntoResponse> {
    if form.vcf.len() > 2 * 1024 * 1024 {
        return Err(AppError::BadRequest("vCard payload too large".into()));
    }
    let clean_name: String = form
        .filename
        .unwrap_or_else(|| "vims-contacts.vcf".into())
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_')
        .take(80)
        .collect();
    let fname = if clean_name.is_empty() {
        "vims-contacts.vcf".to_string()
    } else if clean_name.ends_with(".vcf") {
        clean_name
    } else {
        format!("{clean_name}.vcf")
    };
    let disp = if form.mode.as_deref() == Some("attachment") {
        format!("attachment; filename=\"{fname}\"")
    } else {
        format!("inline; filename=\"{fname}\"")
    };
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "text/vcard; charset=utf-8".to_string()),
            (header::CONTENT_DISPOSITION, disp),
        ],
        form.vcf,
    ))
}
