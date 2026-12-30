"""
VIMS Events — Visiting Card OCR Entrypoint & Multi-Card Pipeline Orchestrator.

Modular architecture:
  - card_detector.py  : Hybrid Visual (LAB desk-gap rectangles) + Text-Aware XY-Cut
                        + Residual Anchor Splitter + 4-Way Orientation (0/90/180/270)
  - decision_engine.py: Local Multi-OCR Decision Engine (en_PP-OCRv4_rec primary +
                        ch_PP-OCRv4_rec secondary + en_PP-OCRv4_monkt_rec spacing
                        fallback + OpenCV dark/blurry variants + consensus voting)
  - field_parser.py   : Hardened Indian Visiting Card Name / Company / Phone parser

Maintains 100% backwards-compatible function exports for FastAPI sidecar, NestJS
fallback, and all existing unit tests.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR

# Ensure sibling modules resolve cleanly even when scan_card.py is loaded via importlib.spec_from_file_location
_THIS_DIR = str(Path(__file__).resolve().parent)
if _THIS_DIR not in sys.path:
    sys.path.insert(0, _THIS_DIR)

from card_detector import (  # noqa: E402
    build_card_boxes as _build_card_boxes,
    count_contact_identities as _count_contact_identities,
    decode_exif_corrected_bgr,
    detect_visual_card_regions,
    encode_crop_preview as _encode_crop_preview,
    extract_contact_tokens as _extract_contact_tokens,
    load_exif_corrected_bgr,
    measure_blur_variance,
    partition_cards_xy_cut as _partition_cards_xy_cut,
    preprocess_card,
    recover_uncovered_cards_via_text_det,
    run_ocr_with_orientation,
    sort_card_rects_reading_order,
    split_residual_region_by_anchors as _split_residual_region_by_anchors,
    tokens_conflict_or_distinct as _tokens_conflict_or_distinct,
    try_perspective_deskew,
)
from decision_engine import (  # noqa: E402
    OcrEngineBundle,
    ensure_bundle,
    scan_single_card_with_decision,
)
from field_parser import (  # noqa: E402
    ADDRESS_RE,
    COMPANY_RE,
    DESIGNATION_RE,
    GENERIC_EMAIL_DOMAINS,
    GENERIC_EMAIL_PREFIXES,
    HONORIFIC_RE,
    KNOWN_CITIES,
    NAME_STOPWORDS,
    SERVICE_RE,
    SLOGAN_RE,
    clean_line,
    extract_domain_root,
    fix_email,
    humanize_domain_with_ocr,
    infer_industry,
    parse_boxes,
)


def create_ocr_engine() -> OcrEngineBundle:
    """
    Creates the warm local Multi-OCR Engine Bundle:
      - Primary:   en_PP-OCRv4_rec_infer.onnx (fast English/Latin specialist)
      - Secondary: ch_PP-OCRv4_rec (built-in RapidOCR generalist, triggered by Decision Engine)
      - Spacing:   en_PP-OCRv4_monkt_rec.onnx (lazy-loaded on word-merge fallback)
    """
    return OcrEngineBundle(enable_multi_model=True)


def _scan_region_with_xy_cut(
    bundle: OcrEngineBundle,
    region_bgr: np.ndarray,
    blur_var: float,
    needs_sharpen: bool,
    allow_tile_rescue: bool = True,
) -> list[dict[str, Any]]:
    """
    Splits touching/overlapping cards inside a region using Text-Aware XY-Cut + Residual Anchors,
    then upgrades every individual cropped card through the Multi-OCR Decision Engine.
    Includes a 2x2 high-res tile rescue when a multi-card photo has text too small at 1024px!
    """
    raw_results, processed, oriented_orig, _ = run_ocr_with_orientation(
        bundle.primary, region_bgr, max_w=1800, sharpen=needs_sharpen, check_180=True
    )
    if not raw_results:
        # Rescue pass for wide multi-card photos on light/complex tables where 1024px shrinks text too small!
        rh, rw = region_bgr.shape[:2]
        if allow_tile_rescue and max(rh, rw) >= 1100:
            mid_y, mid_x = rh // 2, rw // 2
            pad_y, pad_x = int(rh * 0.08), int(rw * 0.08)
            tiles = [
                region_bgr[0 : min(rh, mid_y + pad_y), 0 : min(rw, mid_x + pad_x)],
                region_bgr[0 : min(rh, mid_y + pad_y), max(0, mid_x - pad_x) : rw],
                region_bgr[max(0, mid_y - pad_y) : rh, 0 : min(rw, mid_x + pad_x)],
                region_bgr[max(0, mid_y - pad_y) : rh, max(0, mid_x - pad_x) : rw],
            ]
            rescued: list[dict[str, Any]] = []
            seen_keys: set[str] = set()
            for tile in tiles:
                if tile.size == 0 or min(tile.shape[:2]) < 120:
                    continue
                sub = _scan_region_with_xy_cut(bundle, tile, blur_var, needs_sharpen, allow_tile_rescue=False)
                for c in sub:
                    cf = c.get("fields") or {}
                    p_digits = "".join(ch for ch in str(cf.get("phone", "")) if ch.isdigit())[-10:]
                    em = str(cf.get("email", "")).strip().lower()
                    key = f"p:{p_digits}" if len(p_digits) >= 10 else (f"e:{em}" if em else f"n:{cf.get('firstName','')}:{cf.get('company','')}")
                    if key in seen_keys:
                        continue
                    seen_keys.add(key)
                    rescued.append(c)
            if rescued:
                return rescued
        return []

    ph, pw = processed.shape[:2]
    oh, ow = oriented_orig.shape[:2]
    sx = ow / float(max(1, pw))
    sy = oh / float(max(1, ph))

    all_boxes = _build_card_boxes(raw_results)
    gray_proc = cv2.cvtColor(processed, cv2.COLOR_BGR2GRAY)

    xy_regions = _partition_cards_xy_cut(all_boxes, gray_proc, (0, 0, pw, ph))
    final_regions: list[tuple[tuple[int, int, int, int], list[dict[str, Any]]]] = []
    for bounds, cluster in xy_regions:
        final_regions.extend(_split_residual_region_by_anchors(bounds, cluster))

    if len(final_regions) < 2:
        card, card_orig = scan_single_card_with_decision(bundle, region_bgr, max_w=1200, allow_rotation=True)
        card["cropPreview"] = _encode_crop_preview(card_orig)
        return [card]

    row_band = max(1.0, ph * 0.16)
    final_regions.sort(key=lambda item: (int(((item[0][1] + item[0][3]) / 2.0) // row_band), item[0][0]))

    cards_out: list[dict[str, Any]] = []
    for (rx1, ry1, rx2, ry2), cluster in final_regions:
        if not cluster:
            continue
        cx1 = int(min(b["x1"] for b in cluster))
        cy1 = int(min(b["y1"] for b in cluster))
        cx2 = int(max(b["x2"] for b in cluster))
        cy2 = int(max(b["y2"] for b in cluster))
        pad_x = max(16, int((cx2 - cx1) * 0.08))
        pad_y = max(16, int((cy2 - cy1) * 0.10))
        crop_x1 = max(rx1, cx1 - pad_x)
        crop_y1 = max(ry1, cy1 - pad_y)
        crop_x2 = min(rx2, cx2 + pad_x)
        crop_y2 = min(ry2, cy2 + pad_y)

        ox1 = max(0, min(ow - 1, int(crop_x1 * sx)))
        oy1 = max(0, min(oh - 1, int(crop_y1 * sy)))
        ox2 = max(ox1 + 1, min(ow, int(crop_x2 * sx)))
        oy2 = max(oy1 + 1, min(oh, int(crop_y2 * sy)))
        orig_sub_crop = oriented_orig[oy1:oy2, ox1:ox2]

        parsed_cluster = parse_boxes([b["_raw_item"] for b in cluster], max(1, rx2 - rx1), max(1, ry2 - ry1))
        best_parsed = parsed_cluster
        thumb_src = orig_sub_crop

        if orig_sub_crop.size > 0 and min(orig_sub_crop.shape[:2]) >= 40:
            re_parsed, oriented_sub = scan_single_card_with_decision(
                bundle, orig_sub_crop, max_w=900, allow_rotation=True, fast_multi_card=True
            )
            thumb_src = oriented_sub
            re_f = re_parsed["fields"]
            cf = parsed_cluster["fields"]
            re_core = sum(1 for k in ("firstName", "company", "phone", "email") if re_f.get(k))
            cl_core = sum(1 for k in ("firstName", "company", "phone", "email") if cf.get(k))
            if re_core > cl_core or (re_core == cl_core and re_parsed["qualityScore"] >= parsed_cluster["qualityScore"] - 5):
                merged_fields = dict(re_f)
                if not merged_fields.get("firstName") and cf.get("firstName"):
                    merged_fields["firstName"] = cf["firstName"]
                    merged_fields["lastName"] = cf.get("lastName", "")
                for fk, fv in cf.items():
                    if fk in ("firstName", "lastName"):
                        continue
                    if not merged_fields.get(fk) and fv:
                        merged_fields[fk] = fv
                re_parsed["fields"] = merged_fields
                best_parsed = re_parsed
            else:
                merged_fields = dict(cf)
                if not merged_fields.get("firstName") and re_f.get("firstName"):
                    merged_fields["firstName"] = re_f["firstName"]
                    merged_fields["lastName"] = re_f.get("lastName", "")
                for fk, fv in re_f.items():
                    if fk in ("firstName", "lastName"):
                        continue
                    if not merged_fields.get(fk) and fv:
                        merged_fields[fk] = fv
                best_parsed = {**parsed_cluster, "fields": merged_fields}

        f = best_parsed["fields"]
        if f["firstName"] or f["company"] or f["phone"] or f["email"] or f["websiteUrl"]:
            best_parsed["cropPreview"] = _encode_crop_preview(thumb_src)
            cards_out.append(best_parsed)

    return cards_out


def scan_cards_from_image(ocr: RapidOCR | OcrEngineBundle, img: np.ndarray) -> dict[str, Any]:
    """
    Full VIMS Visiting Card Pipeline supporting 1 to 16+ visiting cards per photo:
      1. Hybrid Visual Card Detector isolates separated cards at FULL original resolution
         (handles sideways cards, dark cards, 2-color cards, and 2-column dual-domain cards
         with ZERO cross-card bleed and ZERO false splits!).
      2. Touching/overlapping card blobs automatically route to Text-Aware XY-Cut + Anchors.
      3. Every isolated card runs through the Local Multi-OCR Decision Engine
         (en_PP-OCRv4_rec + ch_PP-OCRv4_rec + en_PP-OCRv4_monkt_rec + OpenCV variants).
    """
    bundle = ensure_bundle(ocr)
    blur_var = measure_blur_variance(img)
    is_blurry = blur_var < 25.0
    needs_sharpen = blur_var < 55.0

    # Stage 1: Hybrid Visual Multi-Card Detection (fast <35ms OpenCV check)
    t_scan_start = time.perf_counter()
    MAX_BATCH_BUDGET_SEC = 90.0  # Safe ceiling under 110s Rust/Axios timeout so 11-20 cards all finish!

    visual = detect_visual_card_regions(img)
    clean_rects: list[tuple[int, int, int, int]] = list(visual["clean_cards"])
    merged_blobs: list[tuple[int, int, int, int]] = list(visual["merged_blobs"])

    # Stage 1B: Recover dark/camouflaged cards (e.g. black/navy cards on dark desk) via 1 fast text_det pass!
    if len(clean_rects) >= 1:
        extra_dark = recover_uncovered_cards_via_text_det(
            bundle.primary, img, clean_rects + merged_blobs
        )
        if extra_dark:
            clean_rects.extend(extra_dark)

    if len(clean_rects) >= 2:
        # Combine all visual items (individual rectangles + any residual touching blobs) in natural reading order
        tagged_regions: list[tuple[tuple[int, int, int, int], str]] = [
            (r, "single") for r in clean_rects
        ] + [(b, "blob") for b in merged_blobs[:3]]

        ordered_rects = sort_card_rects_reading_order([r for r, _ in tagged_regions])[:22]
        rect_kind = {r: kind for r, kind in tagged_regions}

        def _process_region(rect: tuple[int, int, int, int]) -> list[dict[str, Any]]:
            x1, y1, x2, y2 = rect
            crop = img[y1:y2, x1:x2]
            if crop.size == 0 or min(crop.shape[:2]) < 36:
                return []
            kind = rect_kind[rect]
            if kind == "single":
                card, oriented_crop = scan_single_card_with_decision(
                    bundle, crop, max_w=760, allow_rotation=True, fast_multi_card=True
                )
                f = card["fields"]
                if f["firstName"] or f["company"] or f["phone"] or f["email"] or f["websiteUrl"]:
                    card["cropPreview"] = _encode_crop_preview(oriented_crop)
                    return [card]
                return []
            return _scan_region_with_xy_cut(bundle, crop, blur_var, needs_sharpen, allow_tile_rescue=False)

        cards_out: list[dict[str, Any]] = []
        for rect in ordered_rects:
            if cards_out and (time.perf_counter() - t_scan_start) > MAX_BATCH_BUDGET_SEC:
                break
            cards_out.extend(_process_region(rect))

        if len(cards_out) >= 1:
            primary = cards_out[0]
            return {
                **primary,
                "blurVar": blur_var,
                "isBlurry": is_blurry,
                "cardCount": len(cards_out),
                "cards": cards_out,
            }

    # Stage 2: Touching/overlapping multi-card photo OR single card photo
    working_img = try_perspective_deskew(img)
    cards_out = _scan_region_with_xy_cut(bundle, working_img, blur_var, needs_sharpen)

    if not cards_out:
        empty = {
            "source": "ocr",
            "confidence": 0,
            "qualityScore": 0,
            "needsAiFallback": True,
            "fallbackReasons": ["no_text_detected"],
            "fields": {
                "firstName": "", "lastName": "", "email": "", "phone": "", "phones": [],
                "designation": "", "company": "", "industry": "Software",
                "city": "", "address": "", "websiteUrl": "", "services": [],
            },
            "rawText": "",
        }
        return {**empty, "blurVar": blur_var, "isBlurry": is_blurry, "cardCount": 0, "cards": [empty]}

    primary = cards_out[0]
    return {
        **primary,
        "blurVar": blur_var,
        "isBlurry": is_blurry,
        "cardCount": len(cards_out),
        "cards": cards_out,
    }


def main() -> None:
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Image path required"}))
        sys.exit(1)

    img_path = sys.argv[1]
    img = load_exif_corrected_bgr(img_path)
    if img is None:
        print(json.dumps({"error": "Unable to read image file"}))
        sys.exit(1)

    ocr = create_ocr_engine()
    output = scan_cards_from_image(ocr, img)
    print(json.dumps(output, ensure_ascii=False))


if __name__ == "__main__":
    main()
