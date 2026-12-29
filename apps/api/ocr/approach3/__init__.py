"""
VIMS Events — Approach 3 (Local Vision AI) Independent Visiting Card Extraction Package.

Provides two independently testable local pipelines sharing ONE unified 5-field
Pydantic v2 schema alongside the untouched RapidOCR baseline:
  - Option 3A (Direct Vision): cropped card image -> local Ollama VLM (gemma4:e2b / gemma3:4b / qwen2.5vl:3b)
  - Option 3B (OCR + AI):      RapidOCR extracted text + layout -> local Ollama text organizer
"""

from .adapter import (
    rapidocr_card_to_unified,
    rapidocr_response_to_unified,
    unified_to_scan_card_response,
)
from .ocr_ai_3b import extract_card_option_3b, scan_cards_option_3b
from .ollama_client import (
    DEFAULT_OLLAMA_URL,
    check_ollama_status,
    pick_best_local_model,
)
from .schema import UnifiedCardExtraction, UnifiedScanResponse
from .validators import validate_and_normalize_card
from .vision_3a import extract_card_option_3a, scan_cards_option_3a

__all__ = [
    "DEFAULT_OLLAMA_URL",
    "UnifiedCardExtraction",
    "UnifiedScanResponse",
    "check_ollama_status",
    "extract_card_option_3a",
    "extract_card_option_3b",
    "pick_best_local_model",
    "rapidocr_card_to_unified",
    "rapidocr_response_to_unified",
    "scan_cards_option_3a",
    "scan_cards_option_3b",
    "unified_to_scan_card_response",
    "validate_and_normalize_card",
]
