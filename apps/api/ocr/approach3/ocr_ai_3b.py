"""
Approach 3 — Option 3B (OCR + AI):
Uses RapidOCR (PaddleOCR ONNX) to extract accurate raw text + layout coordinates
from each card, then passes that structured transcript to a local Ollama LLM
(e.g. `gemma4:e2b` or `gemma3:4b`) to organize into the unified 5-field Pydantic schema.

Benefits over Option 3A:
  - Preserves RapidOCR's exact digit accuracy (reduces phone number hallucination).
  - Skips heavy Vision Transformer encoding -> 2-3x faster & lower RAM on CPU laptops.
  - Preserves verbatim original OCR `raw_text` for verification.
"""

from __future__ import annotations

import sys
import time
from pathlib import Path
from typing import Any

import numpy as np

_OCR_ROOT = str(Path(__file__).resolve().parents[1])
if _OCR_ROOT not in sys.path:
    sys.path.insert(0, _OCR_ROOT)

from card_detector import (  # noqa: E402
    detect_visual_card_regions,
    encode_crop_preview,
    measure_blur_variance,
    run_ocr_with_orientation,
    sort_card_rects_reading_order,
    try_perspective_deskew,
)
from .ollama_client import (
    DEFAULT_OLLAMA_URL,
    call_ollama_structured,
    pick_best_local_model,
)
from .schema import UnifiedCardExtraction, UnifiedScanResponse
from .validators import validate_and_normalize_card

SYSTEM_PROMPT_3B = (
    "You organize raw OCR text from a single Indian visiting card into strict JSON. "
    "Never invent, guess, or fabricate any name, phone, email, company, or address "
    "that is not supported by the OCR lines provided."
)


def _format_ocr_transcript_with_layout(raw_results: list[Any]) -> tuple[str, str]:
    """
    Formats RapidOCR boxes into:
      1. Clean plain `raw_text` (for human verification).
      2. Layout-annotated transcript with approximate line height (helps LLM distinguish
         large person/company headers from smaller designations and address lines!).
    """
    rows: list[tuple[float, float, float, str, float]] = []
    for item in raw_results:
        pts, text, conf = item[0], str(item[1]).strip(), float(item[2])
        if not text:
            continue
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        x1, y1 = min(xs), min(ys)
        h = max(1.0, max(ys) - y1)
        rows.append((y1, x1, h, text, conf))

    rows.sort(key=lambda r: (r[0], r[1]))
    plain_lines = [r[3] for r in rows]
    annotated_lines = [
        f"[h={int(r[2])}px conf={int(r[4]*100)}%] {r[3]}" for r in rows
    ]
    return "\n".join(plain_lines), "\n".join(annotated_lines)


def extract_card_option_3b(
    ocr_engine: Any,
    card_bgr: np.ndarray,
    *,
    model: str | None = None,
    base_url: str = DEFAULT_OLLAMA_URL,
    timeout_sec: float = 60.0,
) -> tuple[UnifiedCardExtraction, str | None]:
    """Runs Option 3B (RapidOCR text extraction -> Local Gemma text structuring) on ONE card."""
    t0 = time.perf_counter()
    blur_var = measure_blur_variance(card_bgr)
    raw_results, _, oriented_orig, _ = run_ocr_with_orientation(
        ocr_engine,
        card_bgr,
        max_w=1200,
        sharpen=blur_var < 55.0,
        check_180=True,
    )
    plain_text, annotated_text = _format_ocr_transcript_with_layout(raw_results or [])
    crop_b64 = encode_crop_preview(oriented_orig)

    if not plain_text.strip():
        ms = int((time.perf_counter() - t0) * 1000)
        return (
            validate_and_normalize_card(
                person_name="-",
                business_name="-",
                phones=[],
                emails=[],
                address="-",
                raw_text="",
                pipeline="approach3_3b_ocr_ai",
                model_used=model or "none",
                extra_notes=["No readable OCR text detected on card."],
                processing_ms=ms,
                crop_preview=crop_b64,
            ),
            "No readable OCR text detected",
        )

    resolved_model, err = pick_best_local_model(
        requested_model=model,
        vision_required=False,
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
                raw_text=plain_text,
                pipeline="approach3_3b_ocr_ai",
                model_used=model or "unavailable",
                extra_notes=[err or "Ollama unavailable"],
                processing_ms=ms,
                crop_preview=crop_b64,
            ),
            err or "Ollama unavailable",
        )

    prompt = (
        "Organize the following OCR lines from ONE Indian business/visiting card into JSON.\n"
        "Rules:\n"
        "- Never invent missing fields. Use '-' when a field is not present.\n"
        "- person_name: Person's full name ONLY (never a job title like General Manager, Founder, CEO, "
        "Director, Proprietor, Head of Operation, nor a service/tagline). Use '-' if no person name exists.\n"
        "- business_name: Company/brand name (join brand and Pvt. Ltd./legal entity with ' / ' if both appear).\n"
        "- phones: Preserve ALL phone/mobile/landline numbers present in the OCR text.\n"
        "- emails: Preserve ALL email addresses present (repair obvious OCR '@' typo like 'gme...' only if clearly an email).\n"
        "- address: Combine postal address lines cleanly in natural reading order, or '-'.\n"
        "- designation: Job title if present, else '-'.\n"
        "- website: Website URL if present, else '-'.\n"
        "- raw_text: Leave empty (preserved separately).\n\n"
        f"OCR lines (sorted top-to-bottom with font height h):\n{annotated_text[:2000]}"
    )

    raw_out, call_err = call_ollama_structured(
        model=resolved_model,
        system_prompt=SYSTEM_PROMPT_3B,
        prompt=prompt,
        image_b64=None,  # Text-only pass -> skips ViT encoder, 2-3x faster & less RAM!
        base_url=base_url,
        timeout_sec=timeout_sec,
        num_predict=380,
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
                raw_text=plain_text,
                pipeline="approach3_3b_ocr_ai",
                model_used=f"rapidocr+{resolved_model}",
                extra_notes=[call_err or "AI structuring failed"],
                processing_ms=ms,
                crop_preview=crop_b64,
            ),
            call_err or "AI structuring failed",
        )

    unified = validate_and_normalize_card(
        person_name=raw_out.person_name,
        business_name=raw_out.business_name,
        phones=raw_out.phones,
        emails=raw_out.emails,
        address=raw_out.address,
        raw_text=plain_text,  # Always preserve exact original RapidOCR text!
        designation=raw_out.designation,
        website=raw_out.website,
        pipeline="approach3_3b_ocr_ai",
        model_used=f"rapidocr+{resolved_model}",
        processing_ms=ms,
        crop_preview=crop_b64,
    )
    return unified, None


def scan_cards_option_3b(
    ocr_engine: Any,
    img_bgr: np.ndarray,
    *,
    model: str | None = None,
    base_url: str = DEFAULT_OLLAMA_URL,
    timeout_per_card_sec: float = 60.0,
) -> UnifiedScanResponse:
    """Runs Option 3B (RapidOCR + Local Gemma text structuring) on a single or multi-card photo."""
    t0 = time.perf_counter()
    blur_var = measure_blur_variance(img_bgr)
    is_blurry = blur_var < 25.0

    resolved_model, err = pick_best_local_model(
        requested_model=model,
        vision_required=False,
        base_url=base_url,
    )
    if err or not resolved_model:
        return UnifiedScanResponse(
            pipeline="approach3_3b_ocr_ai",
            model_used=f"rapidocr+{model or 'unavailable'}",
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
        extracted, c_err = extract_card_option_3b(
            ocr_engine,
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
        pipeline="approach3_3b_ocr_ai",
        model_used=f"rapidocr+{resolved_model}",
        card_count=len(cards),
        blur_var=blur_var,
        is_blurry=is_blurry,
        processing_ms=int((time.perf_counter() - t0) * 1000),
        cards=cards,
        error=first_error if not cards else None,
    )
