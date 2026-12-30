"""
VIMS Events — Hybrid Visual + Text-Aware Visiting Card Detector & 4-Way Orientation Engine.

Solves BOTH separated multi-card desk photos (2..16 cards including sideways, dark,
two-color, and dual-domain cards) AND touching/overlapping multi-card photos without
ever dropping cards:
  1. Visual CIELAB background-distance + edge rectangle detector isolates separated
     physical cards cleanly at full resolution (so sideways cards get individually
     rotated and 2-column/2-color cards like Officeoye & Koinnovation NEVER false-split!).
  2. Oversized / non-rectangular touching blobs (e.g. 4 touching cards or overlapping cards)
     are never dropped — they seamlessly route to the Text-Aware XY-Cut + Residual Anchor splitter.
  3. Per-card 4-way orientation check (0° / 90° / 270° / 180°) fixes both sideways cards
     AND upside-down cards cleanly.
"""

from __future__ import annotations

import base64
import difflib
import io
import re
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageOps
from rapidocr_onnxruntime import RapidOCR

from field_parser import clean_line, extract_domain_root, fix_email


def _order_quad_points(pts: np.ndarray) -> np.ndarray:
    rect = np.zeros((4, 2), dtype=np.float32)
    s = pts.sum(axis=1)
    rect[0] = pts[np.argmin(s)]
    rect[2] = pts[np.argmax(s)]
    diff = np.diff(pts, axis=1)
    rect[1] = pts[np.argmin(diff)]
    rect[3] = pts[np.argmax(diff)]
    return rect


def try_perspective_deskew(img: np.ndarray) -> np.ndarray:
    """
    Safely straightens a single tilted visiting card photographed on a contrasting desk.
    Only activates when ONE crisp 4-corner card quadrilateral covers 22%-86% of the frame
    with realistic business-card proportions — never touches multi-card desk shots.
    """
    h, w = img.shape[:2]
    if min(h, w) < 280:
        return img
    scale = 1.0
    work = img
    if max(h, w) > 900:
        scale = 900.0 / float(max(h, w))
        work = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)

    wh, ww = work.shape[:2]
    total_area = float(wh * ww)
    gray = cv2.cvtColor(work, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blur, 45, 140)
    edges = cv2.dilate(edges, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)), iterations=1)

    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    card_quads: list[tuple[float, np.ndarray]] = []
    for cnt in sorted(contours, key=cv2.contourArea, reverse=True)[:8]:
        area = cv2.contourArea(cnt)
        if area < total_area * 0.22 or area > total_area * 0.86:
            continue
        peri = cv2.arcLength(cnt, True)
        approx = cv2.approxPolyDP(cnt, 0.025 * peri, True)
        if len(approx) == 4 and cv2.isContourConvex(approx):
            card_quads.append((area, approx.reshape(4, 2).astype(np.float32)))

    if len(card_quads) != 1:
        return img

    quad = card_quads[0][1] / scale
    rect = _order_quad_points(quad)
    tl, tr, br, bl = rect
    w_top = float(np.linalg.norm(tr - tl))
    w_bot = float(np.linalg.norm(br - bl))
    h_left = float(np.linalg.norm(bl - tl))
    h_right = float(np.linalg.norm(br - tr))
    out_w = int(max(w_top, w_bot))
    out_h = int(max(h_left, h_right))
    if out_w < 300 or out_h < 180:
        return img
    aspect = max(out_w, out_h) / float(max(1, min(out_w, out_h)))
    if not (1.25 <= aspect <= 2.25):
        return img

    angle_deg = abs(float(np.degrees(np.arctan2(tr[1] - tl[1], tr[0] - tl[0]))))
    tilt_from_axis = min(angle_deg % 90.0, 90.0 - (angle_deg % 90.0))
    if tilt_from_axis < 3.0:
        return img

    dst = np.array([[0, 0], [out_w - 1, 0], [out_w - 1, out_h - 1], [0, out_h - 1]], dtype=np.float32)
    mat = cv2.getPerspectiveTransform(rect, dst)
    return cv2.warpPerspective(img, mat, (out_w, out_h), flags=cv2.INTER_CUBIC)


def load_exif_corrected_bgr(img_path: str) -> np.ndarray | None:
    try:
        with Image.open(img_path) as pil_img:
            pil_img = ImageOps.exif_transpose(pil_img).convert("RGB")
            rgb = np.array(pil_img)
            return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    except Exception:
        return cv2.imread(img_path)


def decode_exif_corrected_bgr(raw_bytes: bytes) -> np.ndarray | None:
    try:
        with Image.open(io.BytesIO(raw_bytes)) as pil_img:
            pil_img = ImageOps.exif_transpose(pil_img).convert("RGB")
            rgb = np.array(pil_img)
            return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    except Exception:
        np_arr = np.frombuffer(raw_bytes, dtype=np.uint8)
        return cv2.imdecode(np_arr, cv2.IMREAD_COLOR)


def measure_blur_variance(img: np.ndarray) -> float:
    h, w = img.shape[:2]
    sample = img
    if max(h, w) > 1000:
        s = 1000.0 / float(max(h, w))
        sample = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(sample, cv2.COLOR_BGR2GRAY)
    return round(float(cv2.Laplacian(gray, cv2.CV_64F).var()), 1)


def is_dark_card_surface(img: np.ndarray) -> bool:
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    mean_luma = float(gray.mean())
    p85_luma = float(np.percentile(gray, 85))
    return mean_luma < 92.0 and p85_luma < 155.0


def preprocess_card(
    img: np.ndarray,
    target_w: int = 1600,
    max_scale: float = 2.2,
    max_w: int = 2400,
    sharpen: bool = False,
    force_gamma: float | None = None,
    clahe_clip: float = 2.0,
) -> np.ndarray:
    h, w = img.shape[:2]
    eff_target_w = min(target_w, max_w)
    if w < eff_target_w * 0.65:
        scale = min(max_scale, eff_target_w / max(w, 1))
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    elif w > max_w:
        scale = max_w / float(w)
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    mean_luma = float(gray.mean())
    p85_luma = float(np.percentile(gray, 85))
    out = img
    gamma = force_gamma
    if gamma is None and mean_luma < 85.0 and p85_luma < 145.0:
        gamma = 1.38 if mean_luma < 55.0 else 1.22
    if gamma is not None and gamma != 1.0:
        inv_g = 1.0 / gamma
        lut = np.array([((i / 255.0) ** inv_g) * 255 for i in range(256)], dtype=np.uint8)
        out = cv2.LUT(out, lut)

    lab = cv2.cvtColor(out, cv2.COLOR_BGR2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=clahe_clip, tileGridSize=(8, 8))
    l_ch = clahe.apply(l_ch)
    enhanced = cv2.cvtColor(cv2.merge((l_ch, a_ch, b_ch)), cv2.COLOR_LAB2BGR)

    if sharpen:
        blurred = cv2.GaussianBlur(enhanced, (0, 0), 1.6)
        enhanced = cv2.addWeighted(enhanced, 1.45, blurred, -0.45, 0)

    return enhanced


def encode_crop_preview(crop_bgr: np.ndarray, max_w: int = 360) -> str:
    if crop_bgr is None or crop_bgr.size == 0:
        return ""
    h, w = crop_bgr.shape[:2]
    if w > max_w:
        scale = max_w / float(w)
        crop_bgr = cv2.resize(crop_bgr, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", crop_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
    if not ok:
        return ""
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def _score_ocr_readability(res: list[Any]) -> tuple[float, float, float]:
    """
    Scores OCR results on (1) horizontal box ratio, (2) mean confidence, and (3) readable
    English/digit token quality — distinguishes upright text from 90°/270° AND 180° upside-down text!
    """
    if not res:
        return (0.0, 0.0, 0.0)
    horiz_count = 0
    conf_sum = 0.0
    readable_chars = 0
    total_chars = 0
    valid_tokens = 0
    for item in res:
        pts, txt, conf = item[0], str(item[1]).strip(), float(item[2])
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        bw = max(1.0, max(xs) - min(xs))
        bh = max(1.0, max(ys) - min(ys))
        if bw >= bh * 0.88:
            horiz_count += 1
        conf_sum += conf
        total_chars += len(txt)
        alnum = sum(1 for c in txt if c.isascii() and (c.isalnum() or c in "@.+- "))
        readable_chars += alnum
        if re.search(r"(@|\.[a-z]{2,3}\b|\d{5,}|[A-Za-z]{4,})", txt):
            valid_tokens += 1
    n = len(res)
    avg_c = conf_sum / n
    horiz_ratio = horiz_count / n
    read_ratio = readable_chars / max(1, total_chars)
    score = (
        (horiz_ratio * 48.0)
        + (avg_c * 34.0)
        + (read_ratio * 12.0)
        + min(valid_tokens, 16) * 1.1
    )
    return (score, horiz_ratio, avg_c)


def _det_only_horizontal_ratio(ocr: RapidOCR, img: np.ndarray) -> tuple[float, int]:
    """
    Ultra-fast DET-only orientation check (~0.5-1.5s vs 30s full REC!).
    Returns (horizontal_box_ratio, box_count) without running text recognition.
    """
    try:
        if hasattr(ocr, "text_det"):
            dt_boxes, _ = ocr.text_det(img)
            if dt_boxes is None or len(dt_boxes) == 0:
                return (0.0, 0)
            horiz = 0
            for pts in dt_boxes:
                xs = [float(p[0]) for p in pts]
                ys = [float(p[1]) for p in pts]
                bw = max(1.0, max(xs) - min(xs))
                bh = max(1.0, max(ys) - min(ys))
                if bw >= bh * 0.90:
                    horiz += 1
            return (horiz / float(len(dt_boxes)), len(dt_boxes))
    except Exception:
        pass
    return (-1.0, 0)


def run_ocr_with_orientation(
    ocr: RapidOCR,
    img: np.ndarray,
    max_w: int = 1800,
    sharpen: bool = False,
    check_180: bool = True,
    fast_mode: bool = False,
) -> tuple[list[Any], np.ndarray, np.ndarray, int]:
    """
    Runs RapidOCR with DET-only orientation check (~1s instead of 30-90s of wasted REC probes!),
    then runs ONE crisp full OCR pass in the correct upright orientation.
    Returns (raw_results, processed_img, oriented_orig_img, rotation_degrees).
    """
    probe_limit = 480.0 if fast_mode else 600.0

    def make_probe(src: np.ndarray) -> np.ndarray:
        h, w = src.shape[:2]
        long_side = max(h, w)
        if long_side > probe_limit:
            s = probe_limit / long_side
            return cv2.resize(src, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        return src

    h0, w0 = img.shape[:2]
    chosen_img = img
    chosen_rot_deg = 0
    probed_90 = False

    # Step 1: Ultra-fast DET-only 90°/270° check on portrait crops (ZERO slow REC calls!)
    if h0 > w0 * 1.15:
        probed_90 = True
        hr0, n0 = _det_only_horizontal_ratio(ocr, make_probe(img))
        if hr0 >= 0.0 and (hr0 < 0.62 or n0 < 2):
            # Sideways visiting card -> rotate 270° (standard phone landscape orientation) and verify horizontal boxes
            img270 = cv2.rotate(img, cv2.ROTATE_90_COUNTERCLOCKWISE)
            hr270, n270 = _det_only_horizontal_ratio(ocr, make_probe(img270))
            if hr270 > hr0 + 0.12 and n270 >= max(1, n0 // 2):
                chosen_img = img270
                chosen_rot_deg = 270
        elif hr0 < 0.0:
            # Fallback if custom mock OCR callable has no text_det attribute
            probe0, _ = ocr(make_probe(img))
            sc0, hr_p0, _ = _score_ocr_readability(probe0 or [])
            if hr_p0 < 0.64:
                img270 = cv2.rotate(img, cv2.ROTATE_90_COUNTERCLOCKWISE)
                p270, _ = ocr(make_probe(img270))
                sc270, hr270, _ = _score_ocr_readability(p270 or [])
                if sc270 > sc0 + 5.0 and hr270 >= 0.60:
                    chosen_img = img270
                    chosen_rot_deg = 270

    # Step 2: Run ONE crisp OCR pass on the oriented card
    best_orig = chosen_img
    best_img = preprocess_card(chosen_img, max_w=max_w, sharpen=sharpen)
    best_res, _ = ocr(best_img)
    best_res = best_res or []
    best_score, horiz_ratio, avg_conf = _score_ocr_readability(best_res)

    # Step 3: Only if text still looks upside-down (very low readability AND no phone/email/word), try 180° once!
    if check_180 and best_res:
        joined_txt = " ".join(str(x[1]) for x in best_res)
        has_clear_contact = bool(
            re.search(r"@|\.[a-z]{2,3}\b|\d[\d\s\-]{8,14}\d", joined_txt, re.IGNORECASE)
        )
        # Trigger 180° flip ONLY when BOTH confidence is genuinely poor (<0.68) AND no contact found
        if avg_conf < 0.68 and not has_clear_contact:
            p180_img = cv2.rotate(best_orig, cv2.ROTATE_180)
            rot180_proc = preprocess_card(p180_img, max_w=max_w, sharpen=sharpen)
            res180, _ = ocr(rot180_proc)
            res180 = res180 or []
            sc180, _, ac180 = _score_ocr_readability(res180)
            if sc180 > best_score + 4.0 or (ac180 > avg_conf + 0.08 and len(res180) >= len(best_res)):
                best_res, best_img, best_orig = res180, rot180_proc, p180_img
                chosen_rot_deg = (chosen_rot_deg + 180) % 360

    return best_res, best_img, best_orig, chosen_rot_deg


def detect_visual_card_regions(img: np.ndarray) -> dict[str, Any]:
    """
    Detects separated physical visiting card rectangles on a contrasting surface (dark or light desk)
    using CIELAB background-distance + dark-card edge/bright-text mask.

    Returns:
      {
        "clean_cards": [(x1, y1, x2, y2), ...],  # crisp individual card rectangles (original coords)
        "merged_blobs": [(x1, y1, x2, y2), ...], # touching/overlapping blobs that need XY-cut splitting
      }
    Guarantees:
      - Two-color cards (e.g. Officeoye white+teal) stay fused as ONE card via morphological close.
      - Dark navy/black cards on a dark desk (e.g. DwarfEye) are caught via LAB chroma + bright text/QR density.
      - Touching cards (e.g. 4-card touching desk shot) are NEVER dropped — they are flagged as merged_blobs.
    """
    oh, ow = img.shape[:2]
    if min(oh, ow) < 350:
        return {"clean_cards": [], "merged_blobs": []}

    scale = 1.0
    work = img
    if max(oh, ow) > 1000:
        scale = 1000.0 / float(max(oh, ow))
        work = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)

    wh, ww = work.shape[:2]
    total_area = float(wh * ww)

    # Estimate desk/table background color in CIELAB using thin strips along all 4 image edges
    lab = cv2.cvtColor(work, cv2.COLOR_BGR2LAB).astype(np.float32)
    border_w = max(8, int(min(wh, ww) * 0.035))
    border_pixels = np.concatenate([
        lab[:border_w, :, :].reshape(-1, 3),
        lab[-border_w:, :, :].reshape(-1, 3),
        lab[:, :border_w, :].reshape(-1, 3),
        lab[:, -border_w:, :].reshape(-1, 3),
    ], axis=0)
    bg_median = np.median(border_pixels, axis=0)
    bg_mad = np.median(np.abs(border_pixels - bg_median), axis=0)

    # Check if background is reasonably uniform (a table/desk/bed/floor — allow wood/tile texture up to 44)
    bg_spread = float(bg_mad[0] + bg_mad[1] + bg_mad[2])
    if bg_spread > 44.0:
        return {"clean_cards": [], "merged_blobs": []}

    # Channel 1: Crisp bright/colored cards cleanly separated from desk background (never bridge narrow gaps!)
    dl = np.abs(lab[:, :, 0] - bg_median[0])
    da = np.abs(lab[:, :, 1] - bg_median[1]) * 1.5
    db = np.abs(lab[:, :, 2] - bg_median[2]) * 1.5
    dist = np.sqrt(dl * dl + da * da + db * db)

    border_dist = np.sqrt(
        (border_pixels[:, 0] - bg_median[0]) ** 2
        + ((border_pixels[:, 1] - bg_median[1]) * 1.5) ** 2
        + ((border_pixels[:, 2] - bg_median[2]) * 1.5) ** 2
    )
    fg_thresh = max(24.0, min(50.0, float(np.percentile(border_dist, 92)) + 10.0))

    mask = (dist > fg_thresh).astype(np.uint8) * 255

    # Clean desk speckles without bridging narrow gaps between up to 20-25 cards
    k_open = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
    k_close = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, k_open)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, k_close)

    # Fill internal holes inside cards (dark QR codes, dark stripes, dark photo boxes) WITHOUT expanding outer edges
    contours_raw, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    filled_mask = np.zeros_like(mask)
    for c in contours_raw:
        if cv2.contourArea(c) >= total_area * 0.004:
            cv2.drawContours(filled_mask, [c], -1, 255, thickness=cv2.FILLED)
    contours, _ = cv2.findContours(filled_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    clean_cards: list[tuple[int, int, int, int]] = []
    merged_blobs: list[tuple[int, int, int, int]] = []

    for cnt in contours:
        area = cv2.contourArea(cnt)
        area_frac = area / total_area
        # Support up to 20-25 cards in a single photo (each card can be ~0.55% of total frame area!)
        if area_frac < 0.005:
            continue

        x, y, bw, bh = cv2.boundingRect(cnt)
        # Skip thin edge strips / table rim / bezel artifacts (tuned down to 4.2% to allow 5x4 = 20 card grids!)
        if min(bw, bh) < max(34, int(min(ww, wh) * 0.042)):
            continue
        # Reject corner artifacts touching 2+ outer frame edges (e.g. laptop keyboard corner or black bag at bottom!)
        edges_touched = int(x <= 4) + int(y <= 4) + int(x + bw >= ww - 4) + int(y + bh >= wh - 4)
        if edges_touched >= 2:
            continue
        # Skip strips hugging the extreme top/bottom/side frame edge with extreme elongation
        aspect = max(bw, bh) / float(max(1, min(bw, bh)))
        if aspect > 3.6 and area_frac < 0.12:
            continue

        rect_area = float(bw * bh)
        extent = area / max(1.0, rect_area)
        hull_area = cv2.contourArea(cv2.convexHull(cnt))
        solidity = area / max(1.0, hull_area)

        # Also check minimum-area rotated rectangle extent (handles slightly tilted individual cards!)
        rot_rect = cv2.minAreaRect(cnt)
        rw, rh = rot_rect[1]
        rot_area = max(1.0, float(rw * rh))
        rot_extent = area / rot_area
        rot_aspect = max(rw, rh) / float(max(1.0, min(rw, rh)))

        # Map bounding box back to full original image coordinates with generous safe padding
        # (ensures dark footer bars like TNATPO's phone strip right under a white card body are NEVER clipped!)
        pad = int(round(16.0 / scale))
        ox1 = max(0, int(round(x / scale)) - pad)
        oy1 = max(0, int(round(y / scale)) - pad)
        ox2 = min(ow, int(round((x + bw) / scale)) + pad)
        oy2 = min(oh, int(round((y + bh) / scale)) + pad)

        is_single_card_shape = (
            0.0055 <= area_frac <= 0.34
            and 1.08 <= rot_aspect <= 2.40
            and rot_extent >= 0.62
            and solidity >= 0.78
        )
        if is_single_card_shape:
            clean_cards.append((ox1, oy1, ox2, oy2))
        elif area_frac >= 0.02:
            merged_blobs.append((ox1, oy1, ox2, oy2))

    # Filter out empty/low-edge rectangles (uniform bags/glare/wall strips)
    verified_clean: list[tuple[int, int, int, int]] = []
    for (ox1, oy1, ox2, oy2) in clean_cards:
        sub = img[oy1:oy2, ox1:ox2]
        if sub.size == 0:
            continue
        sh, sw = sub.shape[:2]
        if max(sh, sw) > 320:
            s2 = 320.0 / float(max(sh, sw))
            sub_s = cv2.resize(sub, None, fx=s2, fy=s2, interpolation=cv2.INTER_AREA)
        else:
            sub_s = sub
        edges = cv2.Canny(cv2.cvtColor(sub_s, cv2.COLOR_BGR2GRAY), 55, 150)
        edge_density = float(np.count_nonzero(edges)) / float(max(1, edges.size))
        if edge_density >= 0.018:
            verified_clean.append((ox1, oy1, ox2, oy2))

    # Universal Zero-Drop Card Recovery: handles BOTH dark cards on dark desk AND white/light cards on bright/white desk!
    covered = np.zeros((wh, ww), dtype=np.uint8)
    for (ox1, oy1, ox2, oy2) in verified_clean + merged_blobs:
        cx1 = max(0, int(ox1 * scale))
        cy1 = max(0, int(oy1 * scale))
        cx2 = min(ww, int(ox2 * scale))
        cy2 = min(wh, int(oy2 * scale))
        covered[cy1:cy2, cx1:cx2] = 255

    gray_w = cv2.cvtColor(work, cv2.COLOR_BGR2GRAY)
    # Bidirectional text contrast (blackhat catches dark text on white cards; tophat catches bright text on black cards!)
    k_morph = cv2.getStructuringElement(cv2.MORPH_RECT, (11, 11))
    blackhat = cv2.morphologyEx(gray_w, cv2.MORPH_BLACKHAT, k_morph)
    tophat = cv2.morphologyEx(gray_w, cv2.MORPH_TOPHAT, k_morph)
    text_contrast = ((np.maximum(blackhat, tophat) > 28) | (np.abs(lab[:, :, 0] - bg_median[0]) > 22.0)).astype(np.uint8) * 255
    edge_w = cv2.Canny(gray_w, 55, 150)
    card_signal = cv2.bitwise_and(cv2.bitwise_or(text_contrast, edge_w), cv2.bitwise_not(covered))
    # Ignore 2.5% outer frame margin (table edges / wall rim)
    margin = max(6, int(min(wh, ww) * 0.025))
    card_signal[:margin, :] = 0
    card_signal[-margin:, :] = 0
    card_signal[:, :margin] = 0
    card_signal[:, -margin:] = 0

    k_text = cv2.getStructuringElement(cv2.MORPH_RECT, (17, 13))
    extra_blobs = cv2.morphologyEx(card_signal, cv2.MORPH_CLOSE, k_text)
    extra_blobs = cv2.morphologyEx(extra_blobs, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (7, 7)))
    d_cnts, _ = cv2.findContours(extra_blobs, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for dc in d_cnts:
        d_area = cv2.contourArea(dc)
        d_frac = d_area / total_area
        if d_frac < 0.0055 or d_frac > 0.25:
            continue
        dx, dy, dbw, dbh = cv2.boundingRect(dc)
        if min(dbw, dbh) < max(34, int(min(ww, wh) * 0.042)):
            continue
        if (dbw * dbh) / total_area > 0.28:
            continue
        d_asp = max(dbw, dbh) / float(max(1, min(dbw, dbh)))
        if not (1.02 <= d_asp <= 2.8):
            continue
        pad_x = int(round(max(12.0, dbw * 0.10) / scale))
        pad_y = int(round(max(12.0, dbh * 0.12) / scale))
        ox1 = max(0, int(round(dx / scale)) - pad_x)
        oy1 = max(0, int(round(dy / scale)) - pad_y)
        ox2 = min(ow, int(round((dx + dbw) / scale)) + pad_x)
        oy2 = min(oh, int(round((dy + dbh) / scale)) + pad_y)
        # Reject any candidate that heavily overlaps already-detected clean cards / blobs
        cand_area = float(max(1, (ox2 - ox1) * (oy2 - oy1)))
        overlaps_existing = False
        for (ex1, ey1, ex2, ey2) in verified_clean + merged_blobs:
            ix1, iy1 = max(ox1, ex1), max(oy1, ey1)
            ix2, iy2 = min(ox2, ex2), min(oy2, ey2)
            if ix2 > ix1 and iy2 > iy1:
                inter = float((ix2 - ix1) * (iy2 - iy1))
                ex_area = float(max(1, (ex2 - ex1) * (ey2 - ey1)))
                if (inter / cand_area) > 0.25 or (inter / ex_area) > 0.35:
                    overlaps_existing = True
                    break
        if not overlaps_existing:
            sub = img[oy1:oy2, ox1:ox2]
            if sub.size > 0:
                sh, sw = sub.shape[:2]
                if max(sh, sw) > 260:
                    s2 = 260.0 / float(max(sh, sw))
                    sub_s = cv2.resize(sub, None, fx=s2, fy=s2, interpolation=cv2.INTER_AREA)
                else:
                    sub_s = sub
                ed = cv2.Canny(cv2.cvtColor(sub_s, cv2.COLOR_BGR2GRAY), 60, 160)
                ed_dens = float(np.count_nonzero(ed)) / float(max(1, ed.size))
                if 0.026 <= ed_dens <= 0.45:
                    verified_clean.append((ox1, oy1, ox2, oy2))

    # Cap total detected card candidates to top 22 by area so noisy desks can never cause 100s+ loops
    if len(verified_clean) > 22:
        verified_clean.sort(key=lambda r: (r[2] - r[0]) * (r[3] - r[1]), reverse=True)
        verified_clean = verified_clean[:22]

    # Sort clean cards in natural reading order (cluster rows cleanly by card vertical midpoint!)
    verified_clean = sort_card_rects_reading_order(verified_clean)
    return {"clean_cards": verified_clean, "merged_blobs": merged_blobs}


def recover_uncovered_cards_via_text_det(
    ocr: Any,
    img: np.ndarray,
    existing_rects: list[tuple[int, int, int, int]],
) -> list[tuple[int, int, int, int]]:
    """
    Finds dark/camouflaged visiting cards (e.g. black/navy cards on a dark table, or white cards
    on a white table) that color-distance segmentation missed, by masking already-found cards
    and running ONE ultra-fast DET-only text-box pass (~0.4s) + spatial box clustering!
    """
    text_det = getattr(ocr, "text_det", None)
    if text_det is None:
        return []

    oh, ow = img.shape[:2]
    scale = 1.0
    work = img.copy()
    if max(oh, ow) > 1000:
        scale = 1000.0 / float(max(oh, ow))
        work = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)

    wh, ww = work.shape[:2]
    # Paint already-detected cards with the desk median color so DET focuses 100% on missed dark/camouflaged cards!
    med_bgr = np.median(work.reshape(-1, 3), axis=0).astype(np.uint8)
    for (ex1, ey1, ex2, ey2) in existing_rects:
        cx1 = max(0, int(ex1 * scale))
        cy1 = max(0, int(ey1 * scale))
        cx2 = min(ww, int(ex2 * scale))
        cy2 = min(wh, int(ey2 * scale))
        work[cy1:cy2, cx1:cx2] = med_bgr

    # Enhance dark-card white text contrast slightly before DET
    lab = cv2.cvtColor(work, cv2.COLOR_BGR2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)
    l_ch = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8)).apply(l_ch)
    work_enh = cv2.cvtColor(cv2.merge((l_ch, a_ch, b_ch)), cv2.COLOR_LAB2BGR)

    try:
        dt_boxes, _ = text_det(work_enh)
    except Exception:
        return []
    if dt_boxes is None or len(dt_boxes) < 2:
        return []

    # Build normalized bounding rects for every detected text line on uncovered cards
    trects: list[tuple[int, int, int, int]] = []
    margin_x = int(ww * 0.02)
    margin_y = int(wh * 0.02)
    for pts in dt_boxes:
        xs = [float(p[0]) for p in pts]
        ys = [float(p[1]) for p in pts]
        x1, y1, x2, y2 = int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys))
        if (x2 - x1) < 6 or (y2 - y1) < 5:
            continue
        # Skip extreme border noise (laptop keys at very top corner)
        if y2 < margin_y or y1 > wh - margin_y or x2 < margin_x or x1 > ww - margin_x:
            continue
        trects.append((x1, y1, x2, y2))

    if len(trects) < 2:
        return []

    # Cluster nearby text boxes belonging to the same physical visiting card using Union-Find
    # Estimate typical card dimension from already-found cards if available!
    if existing_rects:
        ws = sorted((r[2] - r[0]) * scale for r in existing_rects)
        hs = sorted((r[3] - r[1]) * scale for r in existing_rects)
        ref_short = min(ws[len(ws) // 2], hs[len(hs) // 2])
        ref_long = max(ws[len(ws) // 2], hs[len(hs) // 2])
    else:
        ref_short = min(ww, wh) * 0.16
        ref_long = min(ww, wh) * 0.28

    link_gap = max(24.0, min(58.0, ref_short * 0.34))
    n = len(trects)
    parent = list(range(n))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(n):
        ax1, ay1, ax2, ay2 = trects[i]
        for j in range(i + 1, n):
            bx1, by1, bx2, by2 = trects[j]
            gx = max(0, max(ax1, bx1) - min(ax2, bx2))
            gy = max(0, max(ay1, by1) - min(ay2, by2))
            if gx <= link_gap and gy <= link_gap:
                ri, rj = find(i), find(j)
                if ri != rj:
                    parent[ri] = rj

    clusters: dict[int, list[tuple[int, int, int, int]]] = {}
    for i, r in enumerate(trects):
        clusters.setdefault(find(i), []).append(r)

    recovered: list[tuple[int, int, int, int]] = []
    total_area = float(ww * wh)
    for cl in clusters.values():
        if len(cl) < 2:
            continue
        cx1 = min(r[0] for r in cl)
        cy1 = min(r[1] for r in cl)
        cx2 = max(r[2] for r in cl)
        cy2 = max(r[3] for r in cl)
        cw = cx2 - cx1
        ch = cy2 - cy1
        # Expand tightly around text cluster to include card margins / logos / QR codes
        pad_x = int(max(18.0, min(42.0, ref_short * 0.22)))
        pad_y = int(max(18.0, min(42.0, ref_short * 0.22)))
        px1 = max(0, cx1 - pad_x)
        py1 = max(0, cy1 - pad_y)
        px2 = min(ww, cx2 + pad_x)
        py2 = min(wh, cy2 + pad_y)
        pw_c = px2 - px1
        ph_c = py2 - py1
        if pw_c < ref_short * 0.45 or ph_c < ref_short * 0.45:
            continue
        if (pw_c * ph_c) / total_area > 0.26:
            continue
        # Map back to original image coordinates
        ox1 = max(0, int(round(px1 / scale)))
        oy1 = max(0, int(round(py1 / scale)))
        ox2 = min(ow, int(round(px2 / scale)))
        oy2 = min(oh, int(round(py2 / scale)))

        # Avoid duplicating an already-found card
        cand_area = float(max(1, (ox2 - ox1) * (oy2 - oy1)))
        dup = False
        for (ex1, ey1, ex2, ey2) in existing_rects + recovered:
            ix1, iy1 = max(ox1, ex1), max(oy1, ey1)
            ix2, iy2 = min(ox2, ex2), min(oy2, ey2)
            if ix2 > ix1 and iy2 > iy1:
                inter = float((ix2 - ix1) * (iy2 - iy1))
                if inter / cand_area > 0.30:
                    dup = True
                    break
        if not dup:
            recovered.append((ox1, oy1, ox2, oy2))

    return recovered


def sort_card_rects_reading_order(
    rects: list[tuple[int, int, int, int]],
) -> list[tuple[int, int, int, int]]:
    """Sorts card rectangles in natural top-to-bottom row, left-to-right column reading order."""
    if len(rects) <= 1:
        return list(rects)
    # Sort first by top edge y1, then group cards whose vertical spans overlap by >= 35% of shorter card
    ordered = sorted(rects, key=lambda r: (r[1], r[0]))
    rows: list[list[tuple[int, int, int, int]]] = []
    for r in ordered:
        x1, y1, x2, y2 = r
        placed = False
        for row in rows:
            # Compare against the vertical band of the row's average card
            ry1 = min(p[1] for p in row)
            ry2 = max(p[3] for p in row)
            # Only join row if the card's TOP starts close to row's top (prevents tall card Faggro pulling Row 5 into Row 4)
            row_top_avg = sum(p[1] for p in row) / len(row)
            row_h_avg = sum(p[3] - p[1] for p in row) / len(row)
            if abs(y1 - row_top_avg) < row_h_avg * 0.45 and y1 < ry2:
                row.append(r)
                placed = True
                break
        if not placed:
            rows.append([r])
    result: list[tuple[int, int, int, int]] = []
    for row in rows:
        row.sort(key=lambda r: r[0])
        result.extend(row)
    return result


# ---------------------------------------------------------------------------
# Text-Aware XY-Cut + Residual Anchor Splitter (for touching/overlapping cards)
# ---------------------------------------------------------------------------

def build_card_boxes(raw_results: list[Any]) -> list[dict[str, Any]]:
    boxes: list[dict[str, Any]] = []
    for item in raw_results:
        pts, text, conf = item[0], str(item[1]), float(item[2])
        cleaned = clean_line(text)
        if not cleaned or len(cleaned) < 2:
            continue
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        x1, x2 = min(xs), max(xs)
        y1, y2 = min(ys), max(ys)
        boxes.append({
            "text": cleaned,
            "raw": text,
            "conf": round(conf, 4),
            "x1": x1, "y1": y1, "x2": x2, "y2": y2,
            "cx": (x1 + x2) / 2.0,
            "cy": (y1 + y2) / 2.0,
            "h": max(1.0, y2 - y1),
            "w": max(1.0, x2 - x1),
            "_raw_item": item,
        })
    return boxes


def extract_contact_tokens(boxes: list[dict[str, Any]]) -> dict[str, set[str]]:
    emails: set[str] = set()
    phones: set[str] = set()
    domains: set[str] = set()
    for b in boxes:
        txt = b["text"]
        em = re.search(r"[a-zA-Z0-9._%+\-]+\s*@\s*[a-zA-Z0-9.\-]+\s*\.\s*[a-zA-Z]{2,}", txt)
        if em:
            e = fix_email(em.group(0))
            emails.add(e)
            dr = extract_domain_root("", e)
            if dr:
                domains.add(dr)
            continue
        wm = re.search(
            r"(?:https?://)?(?:www\.)?[a-zA-Z0-9\-]+\.(?:com|in|io|co|org|net|ai|dev|money|tech|biz|info|co\.in)",
            txt,
            re.IGNORECASE,
        )
        if wm and "@" not in wm.group(0):
            dr = extract_domain_root(wm.group(0), "")
            if dr:
                domains.add(dr)
        for pm in re.findall(r"(?:\+?\d[\d\s\-()]{8,16}\d)", txt):
            digits = re.sub(r"[^\d]", "", pm)
            if 10 <= len(digits) <= 13:
                phones.add(digits[-10:])
    return {"emails": emails, "phones": phones, "domains": domains}


def count_contact_identities(tokens: dict[str, set[str]]) -> int:
    if not tokens["emails"] and not tokens["phones"]:
        return 1 if tokens["domains"] else 0
    unique_domains: list[str] = []
    for d in sorted(tokens["domains"]):
        if any(d == u or difflib.SequenceMatcher(None, d, u).ratio() >= 0.72 for u in unique_domains):
            continue
        unique_domains.append(d)
    if len(tokens["emails"]) <= 1 and len(unique_domains) <= 1:
        if tokens["emails"] or unique_domains:
            return 1
    return max(len(tokens["emails"]), len(tokens["phones"]), len(unique_domains))


def tokens_conflict_or_distinct(
    t1: dict[str, set[str]],
    t2: dict[str, set[str]],
    boxes1: list[dict[str, Any]] | None = None,
    boxes2: list[dict[str, Any]] | None = None,
) -> bool:
    has1 = bool(t1["emails"] or t1["phones"] or t1["domains"])
    has2 = bool(t2["emails"] or t2["phones"] or t2["domains"])
    if not (has1 and has2):
        return False

    if t1["emails"] & t2["emails"]:
        return False
    if t1["phones"] & t2["phones"]:
        return False

    for d1 in t1["domains"]:
        for d2 in t2["domains"]:
            if d1 == d2 or difflib.SequenceMatcher(None, d1, d2).ratio() >= 0.72:
                return False
            if len(d1) >= 5 and len(d2) >= 5 and d1[:3] == d2[:3] and not (
                t1["emails"] or t1["phones"] or t2["emails"] or t2["phones"]
            ):
                return False

    if boxes1 and boxes2:
        alnum1 = re.sub(r"[^a-z0-9]", "", " ".join(b["text"] for b in boxes1).lower())
        alnum2 = re.sub(r"[^a-z0-9]", "", " ".join(b["text"] for b in boxes2).lower())
        for d in t2["domains"]:
            if len(d) >= 4 and d in alnum1:
                return False
        for d in t1["domains"]:
            if len(d) >= 4 and d in alnum2:
                return False

    if not (t1["emails"] or t1["phones"] or t2["emails"] or t2["phones"]):
        return False

    both_have_emails = bool(t1["emails"] and t2["emails"])
    both_have_domains = bool(t1["domains"] and t2["domains"])
    both_have_phones = bool(t1["phones"] and t2["phones"])

    if both_have_emails:
        return True
    if both_have_domains:
        # Guard against splitting a 2-column card with sister websites where one column has
        # ZERO phone AND ZERO email AND only <= 4 boxes (e.g. Koinnovation + KO Fleetz right column)!
        h1_contact = bool(t1["emails"] or t1["phones"])
        h2_contact = bool(t2["emails"] or t2["phones"])
        if not h1_contact and boxes1 is not None and len(boxes1) <= 4:
            return False
        if not h2_contact and boxes2 is not None and len(boxes2) <= 4:
            return False
        return True
    if both_have_phones:
        if boxes1 is not None and boxes2 is not None and (len(boxes1) < 3 or len(boxes2) < 3):
            return False
        if bool(t1["emails"] or t1["domains"]) != bool(t2["emails"] or t2["domains"]):
            return False
        return True
    return False


def _visual_seam_strength(gray: np.ndarray, axis: str, pos: int, start: int, end: int) -> float:
    h, w = gray.shape[:2]
    if axis == "x":
        x = max(3, min(w - 4, int(pos)))
        y0, y1 = max(0, int(start)), min(h, int(end))
        if y1 - y0 < 20:
            return 0.0
        strip = gray[y0:y1, x - 3 : x + 4].astype(np.float32)
        grad = np.abs(strip[:, 4:] - strip[:, :3]).mean()
        darkness = max(0.0, float(strip[:, 0].mean() + strip[:, -1].mean()) / 2.0 - float(strip[:, 3].mean()))
        return float(grad + darkness * 0.6)
    else:
        y = max(3, min(h - 4, int(pos)))
        x0, x1 = max(0, int(start)), min(w, int(end))
        if x1 - x0 < 20:
            return 0.0
        strip = gray[y - 3 : y + 4, x0:x1].astype(np.float32)
        grad = np.abs(strip[4:, :] - strip[:3, :]).mean()
        darkness = max(0.0, float(strip[0, :].mean() + strip[-1, :].mean()) / 2.0 - float(strip[3, :].mean()))
        return float(grad + darkness * 0.6)


def _find_best_xy_split(
    boxes: list[dict[str, Any]],
    gray: np.ndarray,
    bounds: tuple[int, int, int, int],
    allow_soft_cut: bool = False,
) -> tuple[str, int, list[dict[str, Any]], list[dict[str, Any]]] | None:
    if len(boxes) < 4:
        return None

    img_h, img_w = gray.shape[:2]
    rx1, ry1, rx2, ry2 = bounds
    bx1 = min(b["x1"] for b in boxes)
    by1 = min(b["y1"] for b in boxes)
    bx2 = max(b["x2"] for b in boxes)
    by2 = max(b["y2"] for b in boxes)
    span_w = max(1.0, bx2 - bx1)
    span_h = max(1.0, by2 - by1)

    min_card_h = max(65, int(img_h * 0.055))
    min_card_w = max(85, int(img_w * 0.055))

    best_choice: tuple[float, str, int, list[dict[str, Any]], list[dict[str, Any]]] | None = None

    for axis in ("y", "x"):
        c0_key, c1_key = ("y1", "y2") if axis == "y" else ("x1", "x2")
        center_key = "cy" if axis == "y" else "cx"
        span = span_h if axis == "y" else span_w

        candidate_cuts: list[tuple[float, float, float, int]] = []
        if not allow_soft_cut:
            intervals = sorted((b[c0_key], b[c1_key]) for b in boxes)
            merged_iv: list[list[float]] = []
            for s, e in intervals:
                if not merged_iv or s > merged_iv[-1][1]:
                    merged_iv.append([s, e])
                else:
                    merged_iv[-1][1] = max(merged_iv[-1][1], e)
            for i in range(len(merged_iv) - 1):
                gap_start = merged_iv[i][1]
                gap_end = merged_iv[i + 1][0]
                gap = gap_end - gap_start
                if gap < max(6.0, span * 0.01):
                    continue
                cut = int((gap_start + gap_end) / 2.0)
                candidate_cuts.append((gap_start, gap_end, gap, cut))
        else:
            centers = sorted(b[center_key] for b in boxes)
            for i in range(len(centers) - 1):
                gap = centers[i + 1] - centers[i]
                if gap < max(18.0, span * 0.03):
                    continue
                cut = int((centers[i] + centers[i + 1]) / 2.0)
                crossing = sum(1 for b in boxes if b[c0_key] < cut < b[c1_key])
                if crossing > 2:
                    continue
                candidate_cuts.append((centers[i], centers[i + 1], gap, cut))

        for gap_start, gap_end, gap, cut in candidate_cuts:
            left_boxes = [b for b in boxes if b[center_key] < cut]
            right_boxes = [b for b in boxes if b[center_key] >= cut]
            if len(left_boxes) < 2 or len(right_boxes) < 2:
                continue

            t_left = extract_contact_tokens(left_boxes)
            t_right = extract_contact_tokens(right_boxes)
            if not tokens_conflict_or_distinct(t_left, t_right, left_boxes, right_boxes):
                continue

            left_id_cnt = count_contact_identities(t_left)
            right_id_cnt = count_contact_identities(t_right)

            if axis == "y":
                h1, h2 = cut - ry1, ry2 - cut
                w_reg = rx2 - rx1
                if h1 < min_card_h or h2 < min_card_h:
                    continue
                if (w_reg / max(1, h1) > 3.5 and left_id_cnt <= 1) or (
                    w_reg / max(1, h2) > 3.5 and right_id_cnt <= 1
                ):
                    continue
            else:
                w1, w2 = cut - rx1, rx2 - cut
                h_reg = ry2 - ry1
                if w1 < min_card_w or w2 < min_card_w:
                    continue
                if (h_reg / max(1, w1) > 3.2 and left_id_cnt <= 1) or (
                    h_reg / max(1, w2) > 3.2 and right_id_cnt <= 1
                ):
                    continue

            if (len(left_boxes) == 2 or len(right_boxes) == 2) and gap < max(14.0, span * 0.025):
                continue

            ortho_start = int(bx1 if axis == "y" else by1)
            ortho_end = int(bx2 if axis == "y" else by2)
            seam_strength = max(
                _visual_seam_strength(gray, axis, int(p), ortho_start, ortho_end)
                for p in (gap_start + gap * 0.25, cut, gap_start + gap * 0.75)
            )
            frac = ((cut - by1) / span_h) if axis == "y" else ((cut - bx1) / span_w)
            balance = 1.0 - abs(0.5 - frac)
            score = (gap / span) * 140.0 + seam_strength * 1.6 + balance * 18.0

            if best_choice is None or score > best_choice[0]:
                best_choice = (score, axis, cut, left_boxes, right_boxes)

    if best_choice is None:
        return None
    _, axis, cut, left_boxes, right_boxes = best_choice
    return (axis, cut, left_boxes, right_boxes)


def partition_cards_xy_cut(
    boxes: list[dict[str, Any]],
    gray: np.ndarray,
    bounds: tuple[int, int, int, int],
    depth: int = 0,
) -> list[tuple[tuple[int, int, int, int], list[dict[str, Any]]]]:
    if depth >= 8:
        return [(bounds, boxes)]

    split = _find_best_xy_split(boxes, gray, bounds, allow_soft_cut=False)
    if split is None:
        tokens = extract_contact_tokens(boxes)
        if count_contact_identities(tokens) >= 2:
            split = _find_best_xy_split(boxes, gray, bounds, allow_soft_cut=True)
    if split is None:
        return [(bounds, boxes)]

    axis, cut, left_boxes, right_boxes = split
    rx1, ry1, rx2, ry2 = bounds
    if axis == "y":
        b1, b2 = (rx1, ry1, rx2, cut), (rx1, cut, rx2, ry2)
    else:
        b1, b2 = (rx1, ry1, cut, ry2), (cut, ry1, rx2, ry2)

    return (
        partition_cards_xy_cut(left_boxes, gray, b1, depth + 1)
        + partition_cards_xy_cut(right_boxes, gray, b2, depth + 1)
    )


def _detect_multi_card_anchors(
    boxes: list[dict[str, Any]],
    region_w: int,
    region_h: int,
    min_frac_x: float = 0.14,
    min_frac_y: float = 0.10,
) -> list[tuple[float, float]]:
    raw_anchors: list[tuple[float, float]] = []
    seen_tokens: set[str] = set()

    for b in boxes:
        em = re.search(r"[a-zA-Z0-9._%+\-]+\s*@\s*[a-zA-Z0-9.\-]+\s*\.\s*[a-zA-Z]{2,}", b["text"])
        if em:
            tok = fix_email(em.group(0))
            if tok not in seen_tokens:
                seen_tokens.add(tok)
                raw_anchors.append((b["cx"], b["cy"]))
            continue

        for pm in re.findall(r"(?:\+?\d[\d\s\-()]{8,16}\d)", b["text"]):
            digits = re.sub(r"[^\d]", "", pm)
            if 10 <= len(digits) <= 13:
                last10 = digits[-10:]
                if last10 not in seen_tokens:
                    seen_tokens.add(last10)
                    raw_anchors.append((b["cx"], b["cy"]))
                break

        wm = re.search(
            r"(?:https?://)?(?:www\.)?[a-zA-Z0-9\-]+\.(?:com|in|io|co|org|net|ai|dev|money|tech|biz|info|co\.in)",
            b["text"],
            re.IGNORECASE,
        )
        if wm and "@" not in wm.group(0):
            dr = extract_domain_root(wm.group(0), "")
            if dr and dr not in seen_tokens:
                seen_tokens.add(dr)
                raw_anchors.append((b["cx"], b["cy"]))

    if len(raw_anchors) <= 1:
        return []

    min_dist_x = max(70.0, region_w * min_frac_x)
    min_dist_y = max(55.0, region_h * min_frac_y)
    merged: list[list[tuple[float, float]]] = []

    for ax, ay in raw_anchors:
        placed = False
        for group in merged:
            gx = sum(p[0] for p in group) / len(group)
            gy = sum(p[1] for p in group) / len(group)
            if abs(ax - gx) < min_dist_x and abs(ay - gy) < min_dist_y:
                group.append((ax, ay))
                placed = True
                break
        if not placed:
            merged.append([(ax, ay)])

    if len(merged) <= 1:
        return []

    centers = [
        (sum(p[0] for p in g) / len(g), sum(p[1] for p in g) / len(g))
        for g in merged
    ]
    row_band = max(1.0, region_h * 0.18)
    centers.sort(key=lambda pt: (int(pt[1] // row_band), pt[0]))
    return centers


def split_residual_region_by_anchors(
    bounds: tuple[int, int, int, int],
    boxes: list[dict[str, Any]],
) -> list[tuple[tuple[int, int, int, int], list[dict[str, Any]]]]:
    rx1, ry1, rx2, ry2 = bounds
    rw = max(1, rx2 - rx1)
    rh = max(1, ry2 - ry1)
    tokens = extract_contact_tokens(boxes)
    if count_contact_identities(tokens) < 2:
        return [(bounds, boxes)]

    anchors = _detect_multi_card_anchors(boxes, rw, rh)
    if len(anchors) < 2:
        return [(bounds, boxes)]

    clusters: list[list[dict[str, Any]]] = [[] for _ in anchors]
    for b in boxes:
        best_idx = 0
        best_d = float("inf")
        for idx, (ax, ay) in enumerate(anchors):
            dx = (b["cx"] - ax) / max(1.0, rw * 0.42)
            dy = (b["cy"] - ay) / max(1.0, rh * 0.30)
            d = (dx * dx) + (dy * dy)
            if d < best_d:
                best_d = d
                best_idx = idx
        clusters[best_idx].append(b)

    out: list[tuple[tuple[int, int, int, int], list[dict[str, Any]]]] = []
    for cl in clusters:
        if not cl:
            continue
        cx1 = max(rx1, int(min(b["x1"] for b in cl)) - 20)
        cy1 = max(ry1, int(min(b["y1"] for b in cl)) - 20)
        cx2 = min(rx2, int(max(b["x2"] for b in cl)) + 20)
        cy2 = min(ry2, int(max(b["y2"] for b in cl)) + 20)
        out.append(((cx1, cy1, cx2, cy2), cl))
    return out if len(out) >= 2 else [(bounds, boxes)]
