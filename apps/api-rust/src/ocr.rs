use axum::{
    extract::{Multipart, State},
    http::StatusCode,
    Json,
};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tokio::process::Command;
use uuid::Uuid;

use crate::AppState;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CardFields {
    #[serde(default)]
    pub first_name: String,
    #[serde(default)]
    pub last_name: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub designation: String,
    #[serde(default)]
    pub company: String,
    #[serde(default)]
    pub industry: String,
    #[serde(default)]
    pub city: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub website_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanCardResponse {
    pub source: String,
    pub confidence: i32,
    pub quality_score: i32,
    pub needs_ai_fallback: bool,
    pub fallback_reasons: Vec<String>,
    pub fields: CardFields,
    pub raw_text: String,
}

pub async fn scan_card_handler(
    State(_state): State<AppState>,
    mut multipart: Multipart,
) -> Result<Json<ScanCardResponse>, (StatusCode, Json<serde_json::Value>)> {
    let mut image_bytes: Option<Vec<u8>> = None;
    let mut mime_type = String::from("image/jpeg");

    while let Ok(Some(field)) = multipart.next_field().await {
        if field.name() == Some("image") {
            if let Some(ct) = field.content_type() {
                mime_type = ct.to_string();
            }
            let bytes = field.bytes().await.map_err(|e| {
                (
                    StatusCode::BAD_REQUEST,
                    Json(serde_json::json!({ "statusCode": 400, "message": format!("Invalid upload: {e}") })),
                )
            })?;
            image_bytes = Some(bytes.to_vec());
            break;
        }
    }

    let bytes = image_bytes.ok_or_else(|| {
        (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "statusCode": 400, "message": "Visiting card image is required" })),
        )
    })?;

    let ext = match mime_type.as_str() {
        "image/png" => "png",
        "image/webp" => "webp",
        _ => "jpg",
    };

    let tmp_path = std::env::temp_dir().join(format!("vims-rust-card-{}.{}", Uuid::new_v4(), ext));
    tokio::fs::write(&tmp_path, &bytes).await.map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "statusCode": 500, "message": format!("Temp write failed: {e}") })),
        )
    })?;

    let ocr_res = run_rapid_ocr(&tmp_path).await;
    // DPDP privacy-first: immediately remove temporary visiting card image
    let _ = tokio::fs::remove_file(&tmp_path).await;

    Ok(Json(ocr_res))
}

async fn run_rapid_ocr(image_path: &PathBuf) -> ScanCardResponse {
    // Reuse shared Python RapidOCR + OpenCV Card Knowledge script
    let candidates = [
        (
            PathBuf::from("../api/.ocr-venv/Scripts/python.exe"),
            PathBuf::from("../api/ocr/scan_card.py"),
        ),
        (
            PathBuf::from("../api/.ocr-venv/bin/python"),
            PathBuf::from("../api/ocr/scan_card.py"),
        ),
        (
            PathBuf::from("python"),
            PathBuf::from("../api/ocr/scan_card.py"),
        ),
    ];

    let (py_bin, script_path) = candidates
        .into_iter()
        .find(|(py, _)| py == &PathBuf::from("python") || py.exists())
        .unwrap_or((PathBuf::from("python"), PathBuf::from("../api/ocr/scan_card.py")));

    let output = Command::new(&py_bin)
        .arg(&script_path)
        .arg(image_path)
        .env("PYTHONIOENCODING", "utf-8")
        .output()
        .await;

    match output {
        Ok(out) if out.status.success() => {
            let stdout = String::from_utf8_lossy(&out.stdout);
            if let Ok(parsed) = serde_json::from_str::<ScanCardResponse>(stdout.trim()) {
                return parsed;
            }
        }
        Ok(out) => {
            tracing::warn!("RapidOCR stderr: {}", String::from_utf8_lossy(&out.stderr));
        }
        Err(err) => {
            tracing::error!("Failed to invoke RapidOCR: {err}");
        }
    }

    ScanCardResponse {
        source: "ocr".to_string(),
        confidence: 0,
        quality_score: 0,
        needs_ai_fallback: true,
        fallback_reasons: vec!["ocr_engine_error".to_string()],
        fields: CardFields {
            industry: "Software".to_string(),
            ..Default::default()
        },
        raw_text: String::new(),
    }
}
