"""
Adapters guaranteeing 100% identical unified 5-field Pydantic output schema across
BOTH the untouched RapidOCR baseline AND Approach 3 (Option 3A & Option 3B), plus
conversion back to the existing VIMS `ScanCardResponse` shape when needed.
"""

from __future__ import annotations

from typing import Any

from .schema import UnifiedCardExtraction, UnifiedScanResponse
from .validators import validate_and_normalize_card


def rapidocr_card_to_unified(
    card_dict: dict[str, Any],
    processing_ms: int = 0,
) -> UnifiedCardExtraction:
    """Converts one card dict from untouched RapidOCR `scan_card.py` into `UnifiedCardExtraction`."""
    f = card_dict.get("fields") or {}
    person = f"{f.get('firstName', '')} {f.get('lastName', '')}".strip()
    phones = f.get("phones") or ([f["phone"]] if f.get("phone") else [])
    emails = f.get("emails") or ([f["email"]] if f.get("email") else [])
    address = (f.get("address") or f.get("city") or "").strip()
    models_used = (card_dict.get("decisionMeta") or {}).get("modelsUsed") or ["rapidocr"]
    extra_notes = [f["verificationNote"]] if f.get("verificationNote") else []

    return validate_and_normalize_card(
        person_name=person,
        business_name=f.get("company", ""),
        phones=phones,
        emails=emails,
        address=address,
        raw_text=card_dict.get("rawText", ""),
        designation=f.get("designation", ""),
        website=f.get("websiteUrl", ""),
        pipeline="rapidocr",
        model_used="+".join(str(m) for m in models_used),
        extra_notes=extra_notes,
        processing_ms=processing_ms,
        crop_preview=card_dict.get("cropPreview", ""),
    )


def rapidocr_response_to_unified(
    rapid_res: dict[str, Any],
    processing_ms: int = 0,
) -> UnifiedScanResponse:
    """Converts a full RapidOCR `scan_cards_from_image()` response into `UnifiedScanResponse`."""
    raw_cards = rapid_res.get("cards") or ([rapid_res] if rapid_res.get("fields") else [])
    unified_cards = [rapidocr_card_to_unified(c) for c in raw_cards]
    model_used = unified_cards[0].model_used if unified_cards else "rapidocr"
    return UnifiedScanResponse(
        pipeline="rapidocr",
        model_used=model_used,
        card_count=len(unified_cards),
        blur_var=float(rapid_res.get("blurVar") or 0.0),
        is_blurry=bool(rapid_res.get("isBlurry") or False),
        processing_ms=processing_ms,
        cards=unified_cards,
    )


def unified_to_scan_card_response(unified: UnifiedScanResponse) -> dict[str, Any]:
    """
    Converts `UnifiedScanResponse` into the legacy VIMS `ScanCardResponse` shape
    so existing frontend/NestJS consumers can optionally render Approach 3 results
    without changing NestJS backend architecture!
    """
    def map_one(c: UnifiedCardExtraction) -> dict[str, Any]:
        # If person_name fell back to business_name on company-only card, keep firstName clean for phone saving
        name_val = "" if c.person_name == "-" else c.person_name
        parts = name_val.split()
        first_name = parts[0] if parts else ""
        last_name = " ".join(parts[1:]) if len(parts) > 1 else ""
        return {
            "source": "ocr",
            "confidence": 90 if c.phone != "-" or c.business_name != "-" else 40,
            "qualityScore": 90 if c.phone != "-" and c.business_name != "-" else 60,
            "needsAiFallback": False,
            "fallbackReasons": [],
            "cropPreview": c.crop_preview,
            "fields": {
                "firstName": first_name,
                "lastName": last_name,
                "email": "" if c.email == "-" else c.email,
                "emails": c.emails,
                "phone": c.phones[0] if c.phones else ("" if c.phone == "-" else c.phone),
                "phones": c.phones,
                "designation": "" if c.designation == "-" else c.designation,
                "company": "" if c.business_name == "-" else c.business_name,
                "industry": "Software",
                "city": "" if c.address == "-" else c.address.split(",")[-1].strip(),
                "address": "" if c.address == "-" else c.address,
                "websiteUrl": "" if c.website == "-" else c.website,
                "verificationNote": "; ".join(c.verification_notes),
                "services": [],
            },
            "rawText": c.raw_text,
            "unified": c.model_dump(),
        }

    mapped_cards = [map_one(c) for c in unified.cards]
    primary = mapped_cards[0] if mapped_cards else {
        "source": "ocr",
        "confidence": 0,
        "qualityScore": 0,
        "needsAiFallback": True,
        "fallbackReasons": [unified.error or "no_cards_extracted"],
        "cropPreview": "",
        "fields": {
            "firstName": "", "lastName": "", "email": "", "phone": "", "phones": [],
            "designation": "", "company": "", "industry": "Software",
            "city": "", "address": "", "websiteUrl": "", "services": [],
        },
        "rawText": "",
    }
    return {
        **primary,
        "blurVar": unified.blur_var,
        "isBlurry": unified.is_blurry,
        "cardCount": len(mapped_cards),
        "cards": mapped_cards,
        "unifiedResponse": unified.model_dump(),
    }
