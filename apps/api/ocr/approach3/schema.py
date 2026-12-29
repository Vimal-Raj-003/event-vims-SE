"""
Unified 5-Field Pydantic v2 Schema shared by BOTH RapidOCR baseline and Approach 3 (3A & 3B).

Required fields:
  - person_name   (uses business_name when no person name is printed; never a designation)
  - business_name (company / logo name, or "-")
  - phone         (validated; preserves multiple numbers joined by " / ", or "-")
  - email         (validated; preserves multiple emails joined by " / ", or "-")
  - address       (full postal address, or "-")
  - raw_text      (preserved original extracted text for human verification)
"""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


PipelineKind = Literal[
    "rapidocr",
    "approach3_3a_vision",
    "approach3_3b_ocr_ai",
]


class RawModelCardOutput(BaseModel):
    """Strict JSON schema passed to local Ollama `format` parameter."""

    model_config = ConfigDict(extra="ignore")

    person_name: str = Field(
        default="-",
        description="Person's full name ONLY (never job title/designation). Use '-' if no person name is printed.",
    )
    business_name: str = Field(
        default="-",
        description="Company or brand name (including from logo; join brand and legal entity with ' / ' if both appear). Use '-' if unavailable.",
    )
    phones: list[str] = Field(
        default_factory=list,
        description="All phone/mobile/landline numbers printed on the card. Empty list if none.",
    )
    emails: list[str] = Field(
        default_factory=list,
        description="All email addresses printed on the card. Empty list if none.",
    )
    address: str = Field(
        default="-",
        description="Full postal address printed on the card, or '-' if unavailable.",
    )
    designation: str = Field(
        default="-",
        description="Job title/role printed on the card (kept separate from person_name), or '-'.",
    )
    website: str = Field(
        default="-",
        description="Website URL printed on the card, or '-'.",
    )
    raw_text: str = Field(
        default="",
        description="All visible text transcribed verbatim from the visiting card for verification.",
    )


class UnifiedCardExtraction(BaseModel):
    """Canonical validated output schema shared identically across RapidOCR, Option 3A, and Option 3B."""

    model_config = ConfigDict(extra="ignore")

    person_name: str = "-"
    business_name: str = "-"
    phone: str = "-"
    email: str = "-"
    address: str = "-"
    raw_text: str = ""
    phones: list[str] = Field(default_factory=list)
    emails: list[str] = Field(default_factory=list)
    designation: str = "-"
    website: str = "-"
    pipeline: PipelineKind = "rapidocr"
    model_used: str = ""
    verification_notes: list[str] = Field(default_factory=list)
    processing_ms: int = 0
    crop_preview: str = ""


class UnifiedScanResponse(BaseModel):
    """Unified multi-card response envelope returned by Approach 3 & RapidOCR baseline adapters."""

    model_config = ConfigDict(extra="ignore")

    pipeline: PipelineKind
    model_used: str
    card_count: int
    blur_var: float = 0.0
    is_blurry: bool = False
    processing_ms: int = 0
    cards: list[UnifiedCardExtraction] = Field(default_factory=list)
    error: str | None = None
