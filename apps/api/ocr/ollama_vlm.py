"""
VIMS Events — Optional Local Ollama Vision-Language Fallback (100% Free, Local, DPDP-Safe).

Auto-detects a locally running Ollama daemon (`http://127.0.0.1:11434`) and uses an
already-installed lightweight Vision model (e.g. `qwen2.5vl:3b`, `gemma4:e2b`, `gemma3:4b`)
ONLY when the fast RapidOCR Decision Gate flags a hard/dark/stylized/incomplete card.

Gracefully disables itself in <150ms when Ollama is not running (e.g. small CPU cloud servers)
so production deployment never depends on Ollama being installed.
"""

from __future__ import annotations

import base64
import json
import os
import re
import time
import urllib.error
import urllib.request
from typing import Any

import cv2
import numpy as np

from field_parser import fix_email, score_phone_candidate

OLLAMA_URL = os.environ.get("VIMS_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
OLLAMA_ENABLED = os.environ.get("VIMS_ENABLE_OLLAMA_VLM", "true").lower() not in ("0", "false", "no")
PREFERRED_VISION_MODELS = (
    "qwen2.5vl:3b",
    "qwen2.5vl:7b",
    "qwen2.5vl",
    "gemma4:e2b",
    "gemma4:e4b",
    "gemma3:4b",
    "gemma3:12b",
    "minicpm-v",
    "llama3.2-vision",
)

_cached_model: str | None = None
_cached_check_ts: float = 0.0
_CHECK_TTL_SEC = 60.0

CARD_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "company": {"type": "string"},
        "phones": {"type": "array", "items": {"type": "string"}},
        "emails": {"type": "array", "items": {"type": "string"}},
        "address": {"type": "string"},
        "designation": {"type": "string"},
        "website": {"type": "string"},
        "isCompanyOnly": {"type": "boolean"},
        "verificationNote": {"type": "string"},
    },
    "required": ["name", "company", "phones", "emails", "address", "designation", "website", "isCompanyOnly", "verificationNote"],
}


def detect_available_vision_model(force: bool = False) -> str | None:
    """Checks local Ollama `/api/tags` (<150ms) and picks the best installed local VLM."""
    global _cached_model, _cached_check_ts
    if not OLLAMA_ENABLED:
        return None
    now = time.monotonic()
    if not force and (now - _cached_check_ts) < _CHECK_TTL_SEC:
        return _cached_model

    _cached_check_ts = now
    env_override = os.environ.get("VIMS_OLLAMA_MODEL", "").strip()
    try:
        req = urllib.request.Request(f"{OLLAMA_URL}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=0.35) as resp:
            if resp.status != 200:
                _cached_model = None
                return None
            payload = json.loads(resp.read().decode("utf-8"))
    except Exception:
        _cached_model = None
        return None

    installed = [str(m.get("name", "")).strip() for m in payload.get("models", []) if m.get("name")]
    if not installed:
        _cached_model = None
        return None

    if env_override:
        for name in installed:
            if name == env_override or name.startswith(env_override):
                _cached_model = name
                return _cached_model

    for pref in PREFERRED_VISION_MODELS:
        for name in installed:
            if name.lower() == pref or name.lower().startswith(f"{pref}:") or pref in name.lower():
                _cached_model = name
                return _cached_model

    _cached_model = None
    return None


def _encode_card_jpeg_b64(card_bgr: np.ndarray, max_dim: int = 768) -> str:
    h, w = card_bgr.shape[:2]
    if max(h, w) > max_dim:
        s = max_dim / float(max(h, w))
        card_bgr = cv2.resize(card_bgr, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", card_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
    if not ok:
        return ""
    return base64.b64encode(buf.tobytes()).decode("ascii")


def extract_card_with_ollama_vlm(
    card_bgr: np.ndarray,
    ocr_raw_text: str = "",
    timeout_sec: float = 22.0,
) -> dict[str, Any] | None:
    """
    Calls local Ollama Vision AI (`gemma4:e2b` / `qwen2.5vl:3b`) on ONE cropped visiting card
    with strict JSON schema enforcement + OCR hint to produce clean structured fields.
    Returns a parsed-card-compatible dict or None on timeout/unavailability.
    """
    model = detect_available_vision_model()
    if not model:
        return None

    img_b64 = _encode_card_jpeg_b64(card_bgr, max_dim=768)
    if not img_b64:
        return None

    prompt = (
        "Extract exact contact details from this single Indian business/visiting card image into JSON.\n"
        "Rules:\n"
        "- Never invent or guess missing values; use empty string \"\" or [] if not printed.\n"
        "- name: Person's full name ONLY (leave \"\" if this is a company-only card with no person name, and set isCompanyOnly=true).\n"
        "- company: Brand and/or legal company name (if both brand and Pvt. Ltd. name appear, join with ' / ').\n"
        "- phones: All phone/mobile/landline numbers printed on the card.\n"
        "- emails: All email addresses printed on the card.\n"
        "- address: Full clean postal address if printed.\n"
        "- designation: Job title/role if printed.\n"
        "- website: Website URL if printed.\n"
        "- verificationNote: Short note ONLY if any digit/email looks blurry or uncertain, else \"\".\n"
    )
    if ocr_raw_text.strip():
        prompt += f"\nFast OCR text hint (cross-check against image pixels):\n{ocr_raw_text[:800]}"

    body = json.dumps({
        "model": model,
        "stream": False,
        "format": CARD_JSON_SCHEMA,
        "options": {"temperature": 0.0, "num_predict": 320},
        "messages": [
            {
                "role": "user",
                "content": prompt,
                "images": [img_b64],
            }
        ],
    }).encode("utf-8")

    try:
        req = urllib.request.Request(
            f"{OLLAMA_URL}/api/chat",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            if resp.status != 200:
                return None
            data = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None

    content = str(data.get("message", {}).get("content", "")).strip()
    if not content:
        return None

    try:
        parsed_json = json.loads(content)
    except Exception:
        m = re.search(r"\{.*\}", content, re.DOTALL)
        if not m:
            return None
        try:
            parsed_json = json.loads(m.group(0))
        except Exception:
            return None

    raw_name = str(parsed_json.get("name") or "").strip()
    is_comp_only = bool(parsed_json.get("isCompanyOnly"))
    if is_comp_only:
        raw_name = ""

    parts = raw_name.split()
    first_name = parts[0] if parts else ""
    last_name = " ".join(parts[1:]) if len(parts) > 1 else ""

    raw_phones = parsed_json.get("phones") or []
    if isinstance(raw_phones, str):
        raw_phones = [raw_phones]
    valid_phones: list[tuple[int, str]] = []
    seen_p10: set[str] = set()
    for rp in raw_phones:
        scored = score_phone_candidate(str(rp))
        if scored:
            p10 = re.sub(r"\D", "", scored[1])[-10:]
            if p10 and p10 not in seen_p10:
                seen_p10.add(p10)
                valid_phones.append(scored)
    valid_phones.sort(key=lambda x: x[0], reverse=True)
    all_phones = [p for _, p in valid_phones]

    raw_emails = parsed_json.get("emails") or []
    if isinstance(raw_emails, str):
        raw_emails = [raw_emails]
    clean_emails = [
        fix_email(str(e))
        for e in raw_emails
        if "@" in str(e) and "." in str(e).split("@")[-1]
    ]
    clean_emails = list(dict.fromkeys(clean_emails))

    company = str(parsed_json.get("company") or "").strip()
    address = str(parsed_json.get("address") or "").strip()
    designation = str(parsed_json.get("designation") or "").strip()
    website = str(parsed_json.get("website") or "").strip()
    verify_note = str(parsed_json.get("verificationNote") or "").strip()

    return {
        "source": "ocr",
        "vlmModel": model,
        "confidence": 88,
        "qualityScore": 88,
        "needsAiFallback": False,
        "fallbackReasons": [],
        "fields": {
            "firstName": first_name,
            "lastName": last_name,
            "email": " / ".join(clean_emails),
            "emails": clean_emails,
            "phone": all_phones[0] if all_phones else "",
            "phones": all_phones,
            "designation": designation,
            "company": company,
            "industry": "Software",
            "city": address.split(",")[-1].strip() if address else "",
            "address": address,
            "websiteUrl": website,
            "verificationNote": verify_note,
            "services": [],
        },
        "rawText": ocr_raw_text,
    }
