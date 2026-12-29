"""
Approach 3 — Option 3A (Direct Vision):
Passes cropped, EXIF-corrected visiting card image(s) directly to a local
multimodal Vision AI model via Ollama (`gemma4:e2b`, `gemma3:4b`, `qwen2.5vl:3b`)
and enforces the unified 5-field Pydantic schema + deterministic validators.
"""

from __future__ import annotations

import sys
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np

_OCR_ROOT = str(Path(__file__).resolve().parents[1])
if _OCR_ROOT not in sys.path:
    sys.path.insert(0, _OCR_ROOT)

from card_detector import (  # noqa: E402
    detect_visual_card_regions,
    encode_crop_preview,
    measure_blur_variance,
    sort_card_rects_reading_order,
    try_perspective_deskew,
)
from .ollama_client import (
    DEFAULT_OLLAMA_URL,
    call_ollama_structured,
    encode_card_jpeg_b64,
    pick_best_local_model,
)
from .schema import UnifiedCardExtraction, UnifiedScanResponse
from .validators import validate_and_normalize_card

SYSTEM_PROMPT_3A = (
    "You are an accurate visiting card extractor for Indian business cards. "
    "Output ONLY raw JSON matching the required schema. Never invent, guess, or "
    "hallucinate any detail not visibly printed on the card."
)

USER_PROMPT_3A = (
    "Read this single business/visiting card image carefully (even if rotated sideways or dark).\n"
    "Extract ONLY what is visibly printed:\n"
    "1. person_name: Individual's full name ONLY. Never put a job title/designation (like Director, "
    "General Manager, Founder, Proprietor) here. Use '-' if no individual's name is printed.\n"
    "2. business_name: Company or brand name, reading stylized logos too when legible. If both a brand "
    "and legal entity appear (e.g., FactreeHub and MAAS Factree Solutions Private Limited), join them "
    "with ' / '. Use '-' if unavailable.\n"
    "3. phones: List EVERY phone, mobile, and landline number printed on the card verbatim.\n"
    "4. emails: List EVERY email address printed on the card verbatim.\n"
    "5. address: Full clean postal address printed on the card, or '-'.\n"
    "6. designation: Job title/role if printed, else '-'.\n"
    "7. website: Website URL if printed, else '-'.\n"
    "8. raw_text: Transcribe all legible text visible on the card separated by newlines for verification."
)


def extract_card_option_3a(
    card_bgr: np.ndarray,
    *,
    model: str | None = None,
    base_url: str = DEFAULT_OLLAMA_URL,
    timeout_sec: float = 90.0,
) -> tuple[UnifiedCardExtraction, str | None]:
    """Runs Option 3A (Direct Vision) on ONE cropped visiting card image."""
    t0 = time.perf_counter()
    resolved_model, err = pick_best_local_model(
        requested_model=model,
        vision_required=True,
        base_url=base_url,
    )
    if err or not resolved_model:
        ms = int((time.perf_counter() - t0) * 1000)
        return (
            validate_and_normalize_card(
                person_name="-",
                business_name="-",
                phones=[],
                emails=[],
                address="-",
                raw_text="",
                pipeline="approach3_3a_vision",
                model_used=model or "unavailable",
                extra_notes=[err or "Ollama unavailable"],
                processing_ms=ms,
                crop_preview=encode_crop_preview(card_bgr),
            ),
            err or "Ollama unavailable",
        )

    img_b64 = encode_card_jpeg_b64(card_bgr, max_dim=512, quality=85)
    raw_out, call_err = call_ollama_structured(
        model=resolved_model,
        system_prompt=SYSTEM_PROMPT_3A,
        prompt=USER_PROMPT_3A,
        image_b64=img_b64,
        base_url=base_url,
        timeout_sec=timeout_sec,
    )
    ms = int((time.perf_counter() - t0) * 1000)
    if call_err or raw_out is None:
        return (
            validate_and_normalize_card(
                person_name="-",
                business_name="-",
                phones=[],
                emails=[],
                address="-",
                raw_text="",
                pipeline="approach3_3a_vision",
                model_used=resolved_model,
                extra_notes=[call_err or "Vision extraction failed"],
                processing_ms=ms,
                crop_preview=encode_crop_preview(card_bgr),
            ),
            call_err or "Vision extraction failed",
        )

    unified = validate_and_normalize_card(
        person_name=raw_out.person_name,
        business_name=raw_out.business_name,
        phones=raw_out.phones,
        emails=raw_out.emails,
        address=raw_out.address,
        raw_text=raw_out.raw_text,
        designation=raw_out.designation,
        website=raw_out.website,
        pipeline="approach3_3a_vision",
        model_used=resolved_model,
        processing_ms=ms,
        crop_preview=encode_crop_preview(card_bgr),
    )
    return unified, None


def scan_cards_option_3a(
    img_bgr: np.ndarray,
    *,
    model: str | None = None,
    base_url: str = DEFAULT_OLLAMA_URL,
    timeout_per_card_sec: float = 90.0,
) -> UnifiedScanResponse:
    """
    Runs Option 3A (Direct Vision) on a single-card or multi-card photo.
    Uses shared OpenCV visual card cropping for multi-card shots and perspective deskew for single cards.
    """
    t0 = time.perf_counter()
    blur_var = measure_blur_variance(img_bgr)
    is_blurry = blur_var < 25.0

    resolved_model, err = pick_best_local_model(
        requested_model=model,
        vision_required=True,
        base_url=base_url,
    )
    if err or not resolved_model:
        return UnifiedScanResponse(
            pipeline="approach3_3a_vision",
            model_used=model or "unavailable",
            card_count=0,
            blur_var=blur_var,
            is_blurry=is_blurry,
            processing_ms=int((time.perf_counter() - t0) * 1000),
            cards=[],
            error=err or "Ollama unavailable",
        )

    visual = detect_visual_card_regions(img_bgr)
    clean_rects: list[tuple[int, int, int, int]] = visual["clean_cards"]

    crops: list[np.ndarray] = []
    if len(clean_rects) >= 2:
        for (x1, y1, x2, y2) in sort_card_rects_reading_order(clean_rects):
            c = img_bgr[y1:y2, x1:x2]
            if c.size > 0 and min(c.shape[:2]) >= 45:
                crops.append(c)
    else:
        crops.append(try_perspective_deskew(img_bgr))

    cards: list[UnifiedCardExtraction] = []
    first_error: str | None = None
    for crop in crops:
        extracted, c_err = extract_card_option_3a(
            crop,
            model=resolved_model,
            base_url=base_url,
            timeout_sec=timeout_per_card_sec,
        )
        if c_err and not first_error:
            first_error = c_err
        if any(
            v != "-"
            for v in (
                extracted.person_name,
                extracted.business_name,
                extracted.phone,
                extracted.email,
                extracted.address,
            )
        ):
            cards.append(extracted)

    return UnifiedScanResponse(
        pipeline="approach3_3a_vision",
        model_used=resolved_model,
        card_count=len(cards),
        blur_var=blur_var,
        is_blurry=is_blurry,
        processing_ms=int((time.perf_counter() - t0) * 1000),
        cards=cards,
        error=first_error if not cards else None,
    )
