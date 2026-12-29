"""
Local Ollama HTTP client for Approach 3 (100% Free, Local/Offline, Zero Paid APIs).

Uses Python stdlib `urllib.request` so no extra HTTP dependency is required.
Supports both:
  - Direct Vision requests (Option 3A: cropped card image -> multimodal VLM)
  - Structured Text requests (Option 3B: OCR transcript -> local LLM organizer)
"""

from __future__ import annotations

import base64
import json
import os
import re
import urllib.error
import urllib.request
from typing import Any

import cv2
import numpy as np

from .schema import RawModelCardOutput

DEFAULT_OLLAMA_URL = os.environ.get("VIMS_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")

# Priority order safe for 8 GB RAM laptops first, scaling cleanly to 7B/12B if installed on larger servers
PREFERRED_VISION_MODELS = (
    "gemma4:e2b",
    "gemma3:4b",
    "qwen2.5vl:3b",
    "qwen2.5vl:7b",
    "gemma3:12b",
    "gemma4:e4b",
)

PREFERRED_TEXT_MODELS = (
    "gemma3:1b",
    "qwen2.5:1.5b",
    "qwen2.5:3b",
    "gemma4:e2b",
    "gemma3:4b",
    "qwen2.5vl:3b",
)


def check_ollama_status(base_url: str = DEFAULT_OLLAMA_URL, timeout_sec: float = 2.5) -> dict[str, Any]:
    """Probes local Ollama `/api/tags` and returns availability + installed model names."""
    try:
        req = urllib.request.Request(f"{base_url.rstrip('/')}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            if resp.status != 200:
                return {"available": False, "models": [], "error": f"HTTP {resp.status}"}
            payload = json.loads(resp.read().decode("utf-8"))
        models = [str(m.get("name", "")).strip() for m in payload.get("models", []) if m.get("name")]
        return {"available": True, "models": models, "error": None}
    except Exception as exc:
        return {"available": False, "models": [], "error": str(exc)}


def pick_best_local_model(
    *,
    requested_model: str | None = None,
    vision_required: bool = True,
    base_url: str = DEFAULT_OLLAMA_URL,
) -> tuple[str | None, str | None]:
    """
    Resolves the best available local Ollama model.
    Returns (model_name, error_message).
    """
    status = check_ollama_status(base_url=base_url)
    if not status["available"]:
        return None, (
            f"Local Ollama service is not running at {base_url}. "
            "Start Ollama (`ollama serve` or open Ollama app) to run Approach 3."
        )

    installed: list[str] = status["models"]
    if not installed:
        return None, "Ollama is running, but no local models are installed yet."

    explicit = (requested_model or os.environ.get("APPROACH3_OLLAMA_MODEL", "")).strip()
    if explicit:
        for name in installed:
            if name.lower() == explicit.lower() or name.lower().startswith(f"{explicit.lower()}:"):
                return name, None
        return None, f"Requested Ollama model '{explicit}' is not installed. Installed: {', '.join(installed)}"

    priority = PREFERRED_VISION_MODELS if vision_required else PREFERRED_TEXT_MODELS
    for pref in priority:
        for name in installed:
            if name.lower() == pref or name.lower().startswith(f"{pref}:"):
                return name, None

    return installed[0], None


def encode_card_jpeg_b64(card_bgr: np.ndarray, max_dim: int = 800, quality: int = 88) -> str:
    h, w = card_bgr.shape[:2]
    if max(h, w) > max_dim:
        s = max_dim / float(max(h, w))
        card_bgr = cv2.resize(card_bgr, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", card_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        return ""
    return base64.b64encode(buf.tobytes()).decode("ascii")


def call_ollama_structured(
    *,
    model: str,
    prompt: str,
    system_prompt: str,
    image_b64: str | None = None,
    base_url: str = DEFAULT_OLLAMA_URL,
    timeout_sec: float = 90.0,
    num_predict: int = 512,
) -> tuple[RawModelCardOutput | None, str | None]:
    """
    Calls local Ollama `/api/chat` with strict Pydantic JSON schema enforcement
    (`format=RawModelCardOutput.model_json_schema()`) and `temperature=0.0`.
    """
    user_msg: dict[str, Any] = {"role": "user", "content": prompt}
    if image_b64:
        user_msg["images"] = [image_b64]

    payload: dict[str, Any] = {
        "model": model,
        "stream": False,
        "format": RawModelCardOutput.model_json_schema(),
        "keep_alive": "5m",
        "options": {
            "temperature": 0.0,
            "num_ctx": 2048,
            "num_predict": num_predict,
        },
        "messages": [
            {"role": "system", "content": system_prompt},
            user_msg,
        ],
    }
    if any(k in model.lower() for k in ("gemma4", "qwen3", "deepseek-r1", "qwq")):
        payload["think"] = False
    raw_body = json.dumps(payload).encode("utf-8")

    try:
        req = urllib.request.Request(
            f"{base_url.rstrip('/')}/api/chat",
            data=raw_body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            if resp.status != 200:
                return None, f"Ollama HTTP {resp.status}"
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.URLError as exc:
        return None, f"Ollama connection error: {exc}"
    except Exception as exc:
        return None, f"Ollama request error: {exc}"

    content = str(data.get("message", {}).get("content", "")).strip()
    if not content:
        return None, "Ollama returned an empty response"

    try:
        return RawModelCardOutput.model_validate_json(content), None
    except Exception:
        m = re.search(r"\{.*\}", content, re.DOTALL)
        if not m:
            return None, "Ollama response did not contain valid JSON"
        try:
            return RawModelCardOutput.model_validate_json(m.group(0)), None
        except Exception as exc:
            return None, f"Ollama JSON validation failed: {exc}"
