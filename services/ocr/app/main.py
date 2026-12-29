"""
VIMS Events — Persistent Python FastAPI Visiting Card OCR Sidecar.

Keeps RapidOCR (PaddleOCR ONNX weights) warm in memory as a singleton so
visiting card scans run in ~250-600ms instead of cold-spawning Python on
every HTTP request. Never stores raw card images on disk (DPDP-friendly).
"""

from __future__ import annotations

import importlib.util
import sys
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from rapidocr_onnxruntime import RapidOCR
from starlette.concurrency import run_in_threadpool

app = FastAPI(title="VIMS Events OCR Sidecar", version="1.0.0")

# Load shared OpenCV preprocessing & Indian business card parser from scan_card.py
_SCRIPT_CANDIDATES = [
    Path(__file__).resolve().parents[1] / "scan_card.py",
    Path(__file__).resolve().parents[3] / "apps" / "api" / "ocr" / "scan_card.py",
]

_parser_module: Any = None
_approach3_pkg: Any = None
for _candidate in _SCRIPT_CANDIDATES:
    if _candidate.exists():
        _ocr_dir = str(_candidate.parent)
        if _ocr_dir not in sys.path:
            sys.path.insert(0, _ocr_dir)
        spec = importlib.util.spec_from_file_location("vims_scan_card", _candidate)
        if spec and spec.loader:
            mod = importlib.util.module_from_spec(spec)
            sys.modules["vims_scan_card"] = mod
            spec.loader.exec_module(mod)
            _parser_module = mod
        try:
            import approach3 as _a3  # type: ignore

            _approach3_pkg = _a3
        except Exception:
            _approach3_pkg = None
        break

# Warm singleton Local Multi-OCR Engine Bundle (en_PP-OCRv4_rec + ch_PP-OCRv4_rec + spacing fallback)
_ocr_engine: Any = None


def get_ocr_engine() -> Any:
    global _ocr_engine
    if _ocr_engine is None:
        if _parser_module and hasattr(_parser_module, "create_ocr_engine"):
            _ocr_engine = _parser_module.create_ocr_engine()
        else:
            _ocr_engine = RapidOCR(use_cls=False, det_limit_side_len=1024)
    return _ocr_engine


def _detect_magic_mime(data: bytes) -> str | None:
    if len(data) < 12:
        return None
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:4] == b"\x89PNG":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


@app.on_event("startup")
def warm_model() -> None:
    get_ocr_engine()


@app.get("/health")
def health() -> dict[str, Any]:
    models = (
        _ocr_engine.loaded_models()
        if _ocr_engine is not None and hasattr(_ocr_engine, "loaded_models")
        else ["rapidocr-default"]
    )
    ollama_info = (
        _approach3_pkg.check_ollama_status()
        if _approach3_pkg is not None
        else {"available": False, "models": []}
    )
    return {
        "status": "healthy",
        "engine": "fastapi-rapidocr-multi-model-decision",
        "modelLoaded": _ocr_engine is not None,
        "loadedModels": models,
        "parserLoaded": _parser_module is not None,
        "approach3Loaded": _approach3_pkg is not None,
        "ollamaAvailable": ollama_info.get("available", False),
        "ollamaModels": ollama_info.get("models", []),
    }


def _try_decode_qr_bgr(img: np.ndarray) -> str:
    """Robust multi-scale, multi-contrast OpenCV QR decoder for iPhone/Android photos."""
    detector = cv2.QRCodeDetector()

    def attempt(frame: np.ndarray) -> str:
        try:
            data, _, _ = detector.detectAndDecode(frame)
            if data and data.strip():
                return data.strip()
            ok, decoded_list, _, _ = detector.detectAndDecodeMulti(frame)
            if ok and decoded_list:
                for item in decoded_list:
                    if item and item.strip():
                        return item.strip()
        except Exception:
            pass
        return ""

    # 1. Try normalized resolution (~1200px) & original
    h, w = img.shape[:2]
    candidates: list[np.ndarray] = []
    if max(h, w) > 1400:
        s = 1200.0 / float(max(h, w))
        candidates.append(cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA))
    candidates.append(img)

    # 2. Try grayscale + CLAHE + adaptive threshold + Otsu threshold (handles screen glare & low light!)
    base = candidates[0]
    gray = cv2.cvtColor(base, cv2.COLOR_BGR2GRAY)
    clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8)).apply(gray)
    _, otsu = cv2.threshold(clahe, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    adapt = cv2.adaptiveThreshold(
        clahe, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 8
    )
    candidates.extend([gray, clahe, otsu, adapt])

    # 3. Try center-cropped zoom (when user photographed a QR from a distance)
    bh, bw = base.shape[:2]
    center = base[int(bh * 0.15) : int(bh * 0.85), int(bw * 0.15) : int(bw * 0.85)]
    if center.size > 0:
        candidates.append(center)
        candidates.append(cv2.cvtColor(center, cv2.COLOR_BGR2GRAY))

    for frame in candidates:
        res = attempt(frame)
        if res:
            return res
    return ""


@app.post("/decode-qr")
async def decode_qr(image: UploadFile = File(...)) -> dict[str, Any]:
    raw = await image.read()
    if not raw or len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Valid image up to 10 MB is required")

    if _parser_module and hasattr(_parser_module, "decode_exif_corrected_bgr"):
        img = _parser_module.decode_exif_corrected_bgr(raw)
    else:
        np_arr = np.frombuffer(raw, dtype=np.uint8)
        img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Unable to decode image")

    decoded = _try_decode_qr_bgr(img)
    return {"found": bool(decoded), "data": decoded}


@app.post("/scan-card")
async def scan_card(image: UploadFile = File(...)) -> dict[str, Any]:
    raw = await image.read()
    if not raw or len(raw) > 8 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Valid image up to 8 MB is required")

    if not _detect_magic_mime(raw):
        raise HTTPException(status_code=400, detail="Only genuine JPEG, PNG, or WebP images are supported")

    if _parser_module and hasattr(_parser_module, "decode_exif_corrected_bgr"):
        img = _parser_module.decode_exif_corrected_bgr(raw)
    else:
        np_arr = np.frombuffer(raw, dtype=np.uint8)
        img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Unable to decode image bytes")

    if _parser_module and hasattr(_parser_module, "scan_cards_from_image"):
        t0 = time.perf_counter()
        result = await run_in_threadpool(_parser_module.scan_cards_from_image, get_ocr_engine(), img)
        dt = time.perf_counter() - t0
        ih, iw = img.shape[:2]
        print(f"[OCR] /scan-card img={iw}x{ih} cards={result.get('cardCount', 1)} time={dt:.2f}s", flush=True)
        return result

    processed = _parser_module.preprocess_card(img) if _parser_module else img
    raw_results, _ = get_ocr_engine()(processed)

    if not raw_results:
        return {
            "source": "ocr",
            "confidence": 0,
            "qualityScore": 0,
            "needsAiFallback": True,
            "fallbackReasons": ["no_text_detected"],
            "fields": {
                "firstName": "",
                "lastName": "",
                "email": "",
                "phone": "",
                "designation": "",
                "company": "",
                "industry": "Software",
                "city": "",
                "address": "",
                "websiteUrl": "",
            },
            "rawText": "",
        }

    h, w = processed.shape[:2]
    if _parser_module:
        return _parser_module.parse_boxes(raw_results, w, h)

    text_lines = [str(item[1]) for item in raw_results if len(item) >= 2]
    return {
        "source": "ocr",
        "confidence": 70,
        "qualityScore": 50,
        "needsAiFallback": True,
        "fallbackReasons": ["parser_module_missing"],
        "fields": {
            "firstName": "",
            "lastName": "",
            "email": "",
            "phone": "",
            "designation": "",
            "company": "",
            "industry": "Software",
            "city": "",
            "address": "",
            "websiteUrl": "",
        },
        "rawText": "\n".join(text_lines),
    }


@app.post("/scan-card/approach3")
async def scan_card_approach3(
    image: UploadFile = File(...),
    mode: str = Query(
        default="3a",
        description="Extraction pipeline: '3a' (Direct Vision), '3b' (OCR + AI), or 'rapidocr' (unified baseline)",
    ),
    model: str | None = Query(
        default=None,
        description="Optional local Ollama model override (e.g. gemma4:e2b, gemma3:4b, qwen2.5vl:3b)",
    ),
    legacy_format: bool = Query(
        default=False,
        description="If true, also wraps output in legacy VIMS ScanCardResponse shape",
    ),
) -> dict[str, Any]:
    """
    Independent Approach 3 (Local Vision AI) endpoint sharing the exact unified 5-field
    Pydantic schema (`person_name`, `business_name`, `phone`, `email`, `address`, `raw_text`).
    Leaves baseline `POST /scan-card` (RapidOCR) completely untouched!
    """
    if _approach3_pkg is None:
        raise HTTPException(status_code=503, detail="Approach 3 package is not loaded")

    raw = await image.read()
    if not raw or len(raw) > 8 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Valid image up to 8 MB is required")

    if not _detect_magic_mime(raw):
        raise HTTPException(status_code=400, detail="Only genuine JPEG, PNG, or WebP images are supported")

    if _parser_module and hasattr(_parser_module, "decode_exif_corrected_bgr"):
        img = _parser_module.decode_exif_corrected_bgr(raw)
    else:
        np_arr = np.frombuffer(raw, dtype=np.uint8)
        img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Unable to decode image bytes")

    selected = mode.strip().lower()
    if selected in ("3a", "direct", "vision", "vision_3a"):
        unified = _approach3_pkg.scan_cards_option_3a(img, model=model)
    elif selected in ("3b", "ocr_ai", "ocr+ai", "ocr_ai_3b"):
        unified = _approach3_pkg.scan_cards_option_3b(get_ocr_engine(), img, model=model)
    elif selected in ("rapidocr", "baseline"):
        import time

        t0 = time.perf_counter()
        rapid_raw = _parser_module.scan_cards_from_image(get_ocr_engine(), img)
        ms = int((time.perf_counter() - t0) * 1000)
        unified = _approach3_pkg.rapidocr_response_to_unified(rapid_raw, processing_ms=ms)
    else:
        raise HTTPException(
            status_code=400,
            detail="Invalid mode. Use '3a' (Direct Vision), '3b' (OCR + AI), or 'rapidocr' (baseline).",
        )

    if legacy_format:
        return _approach3_pkg.unified_to_scan_card_response(unified)
    return unified.model_dump()
