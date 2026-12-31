use rand::Rng;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::OnceLock;

/// Generates a compact URL-safe unique ID compatible with existing Prisma CUID text columns.
pub fn generate_id(prefix: &str) -> String {
    const CHARSET: &[u8] = b"abcdefghijklmnopqrstuvwxyz0123456789";
    let mut rng = rand::rng();
    let suffix: String = (0..18)
        .map(|_| CHARSET[rng.random_range(0..CHARSET.len())] as char)
        .collect();
    format!("{prefix}{suffix}")
}

/// Validates leading magic bytes for JPEG, PNG, or WebP (never trusts client Content-Type).
pub fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() < 12 {
        return None;
    }
    if bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("image/jpeg");
    }
    if &bytes[0..4] == b"\x89PNG" {
        return Some("image/png");
    }
    if &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    None
}

/// Formats Indian mobile/landline phone numbers cleanly (`+91 XXXXX XXXXX`), preserving multiple numbers joined by ` / `.
pub fn format_display_phones(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "-" {
        return "-".to_string();
    }
    let mut seen = HashSet::new();
    let mut formatted = Vec::new();
    for seg in trimmed.split(['/', ',', ';', '\n']) {
        let part = seg.trim();
        if part.is_empty() {
            continue;
        }
        let digits: String = part.chars().filter(|c| c.is_ascii_digit()).collect();
        if digits.len() < 6 {
            continue;
        }
        let dedup_key = if digits.len() >= 10 {
            digits[digits.len() - 10..].to_string()
        } else {
            digits.clone()
        };
        if !seen.insert(dedup_key) {
            continue;
        }
        let clean = if digits.len() == 12
            && digits.starts_with("91")
            && matches!(digits.as_bytes()[2], b'6'..=b'9')
        {
            format!("+91 {} {}", &digits[2..7], &digits[7..])
        } else if digits.len() == 10 && matches!(digits.as_bytes()[0], b'6'..=b'9') {
            format!("+91 {} {}", &digits[0..5], &digits[5..])
        } else if digits.len() == 11 && digits.starts_with('0') && matches!(digits.as_bytes()[1], b'6'..=b'9') {
            format!("+91 {} {}", &digits[1..6], &digits[6..])
        } else {
            part.to_string()
        };
        formatted.push(clean);
    }
    if formatted.is_empty() {
        "-".to_string()
    } else {
        formatted.join(" / ")
    }
}

pub fn validate_emails(raw: &str) -> String {
    static EMAIL_RE: OnceLock<Regex> = OnceLock::new();
    let re = EMAIL_RE.get_or_init(|| {
        Regex::new(r"(?i)^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$").expect("valid email regex")
    });
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for seg in raw.split(['/', ',', ';', '\n', ' ']) {
        let candidate = seg.trim().trim_matches(|c: char| ".,;:<>()[]".contains(c));
        if re.is_match(candidate) {
            let low = candidate.to_lowercase();
            if seen.insert(low.clone()) {
                out.push(low);
            }
        }
    }
    if out.is_empty() {
        "-".to_string()
    } else {
        out.join(" / ")
    }
}

/// Formats phone contact display name as `Name (Company)` without duplicating `Company (Company)`.
pub fn format_phone_contact_name(name: &str, company: &str) -> String {
    let n = name.trim();
    let c = company.trim();
    let n_clean = if n == "-" { "" } else { n };
    let c_clean = if c == "-" { "" } else { c };

    if !n_clean.is_empty()
        && !c_clean.is_empty()
        && !n_clean.eq_ignore_ascii_case(c_clean)
        && !n_clean.to_lowercase().contains(&format!("({})", c_clean.to_lowercase()))
    {
        format!("{n_clean} ({c_clean})")
    } else if !n_clean.is_empty() {
        n_clean.to_string()
    } else if !c_clean.is_empty() {
        c_clean.to_string()
    } else {
        "Contact".to_string()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VCardEntry {
    pub name: String,
    #[serde(default)]
    pub company: String,
    #[serde(default)]
    pub phone: String,
}

fn escape_vcf(val: &str) -> String {
    val.replace('\\', "\\\\")
        .replace(['\r', '\n'], " ")
        .replace(';', "\\;")
        .replace(',', "\\,")
        .trim()
        .to_string()
}

/// Generates a clean RFC vCard 3.0 bundle (`Name (Company)` + separate callable TEL per number).
pub fn build_vcard_bundle(entries: &[VCardEntry]) -> String {
    entries
        .iter()
        .filter(|e| !e.name.trim().is_empty() || !e.company.trim().is_empty() || !e.phone.trim().is_empty())
        .map(|e| {
            let display = escape_vcf(&format_phone_contact_name(&e.name, &e.company));
            let mut lines = vec![
                "BEGIN:VCARD".to_string(),
                "VERSION:3.0".to_string(),
                format!("N:;{display};;;"),
                format!("FN:{display}"),
            ];
            let formatted = format_display_phones(&e.phone);
            if formatted != "-" {
                for num in formatted.split(" / ") {
                    let clean_tel: String = num
                        .chars()
                        .filter(|c| c.is_ascii_digit() || matches!(c, '+' | '-' | ' ' | '(' | ')'))
                        .collect();
                    if !clean_tel.trim().is_empty() {
                        lines.push(format!("TEL;TYPE=CELL,VOICE:{}", clean_tel.trim()));
                    }
                }
            }
            lines.push("END:VCARD".to_string());
            lines.join("\r\n")
        })
        .collect::<Vec<_>>()
        .join("\r\n")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedCardFields {
    #[serde(default)]
    pub first_name: String,
    #[serde(default)]
    pub last_name: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub phones: Vec<String>,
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
    #[serde(default)]
    pub linkedin_url: String,
    #[serde(default)]
    pub verification_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedCardItem {
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub confidence: i32,
    #[serde(default)]
    pub quality_score: i32,
    #[serde(default)]
    pub crop_preview: String,
    pub fields: ScannedCardFields,
    #[serde(default)]
    pub raw_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanCardResponse {
    pub source: String,
    pub confidence: i32,
    pub quality_score: i32,
    pub card_count: usize,
    #[serde(default)]
    pub is_blurry: bool,
    pub fields: ScannedCardFields,
    pub cards: Vec<ScannedCardItem>,
    #[serde(default)]
    pub raw_text: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_multiple_indian_phones_and_deduplicates() {
        let out = format_display_phones("9843922220 / +91 98438 22220 / 09843922220");
        assert_eq!(out, "+91 98439 22220 / +91 98438 22220");
    }

    #[test]
    fn vcard_uses_name_company_and_multiple_tels() {
        let vcf = build_vcard_bundle(&[
            VCardEntry {
                name: "Deepa M".into(),
                company: "Some More Foods".into(),
                phone: "9965104555 / 9840298421".into(),
            },
            VCardEntry {
                name: "Moto Spot".into(),
                company: "Moto Spot".into(),
                phone: "9159806000".into(),
            },
        ]);
        assert!(vcf.contains("FN:Deepa M (Some More Foods)"));
        assert!(vcf.contains("TEL;TYPE=CELL,VOICE:+91 99651 04555"));
        assert!(vcf.contains("TEL;TYPE=CELL,VOICE:+91 98402 98421"));
        assert!(vcf.contains("FN:Moto Spot"));
        assert!(!vcf.contains("Moto Spot (Moto Spot)"));
    }

    #[test]
    fn detects_magic_bytes() {
        assert_eq!(detect_image_mime(&[0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0]), Some("image/jpeg"));
        assert_eq!(detect_image_mime(b"\x89PNG\r\n\x1a\n0000"), Some("image/png"));
        assert_eq!(detect_image_mime(b"not an image at all"), None);
    }
}
