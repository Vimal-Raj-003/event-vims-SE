"""
Deterministic Post-Extraction Validators for Approach 3 & Unified RapidOCR Adapter.

Enforces all 8 VIMS extraction rules regardless of which model produced the raw output:
  1. Never invent missing information.
  2. Return "-" for unavailable fields.
  3. If person_name is unavailable, use business_name in person_name for contact-saving.
  4. Preserve multiple phone numbers (validated via `phonenumbers` when installed).
  5. Preserve company names read from logos.
  6. Never confuse designations/job titles with person names.
  7. Validate phone numbers and email addresses strictly.
  8. Preserve original extracted `raw_text` for verification.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path
from typing import Iterable

# Reuse existing battle-tested designation / slogan / email helpers without modifying them
_OCR_ROOT = str(Path(__file__).resolve().parents[1])
if _OCR_ROOT not in sys.path:
    sys.path.insert(0, _OCR_ROOT)

from field_parser import (  # noqa: E402
    SERVICE_RE,
    SLOGAN_RE,
    fix_email,
    is_fuzzy_designation,
    score_phone_candidate,
)
from .schema import PipelineKind, UnifiedCardExtraction

try:
    import phonenumbers as _phonenumbers  # type: ignore
except ImportError:
    _phonenumbers = None

EMPTY_SENTINELS = {
    "", "-", "--", "—", "n/a", "na", "none", "null", "nil", "unknown",
    "not available", "not printed", "not provided", "unavailable", "not specified",
}

EMAIL_STRICT_RE = re.compile(
    r"^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$"
)


def clean_scalar(value: str | None) -> str:
    if value is None:
        return "-"
    s = re.sub(r"\s+", " ", str(value)).strip()
    if s.lower() in EMPTY_SENTINELS:
        return "-"
    return s


def validate_and_format_phones(
    raw_phones: Iterable[str] | str | None,
    notes: list[str],
    default_region: str = "IN",
) -> list[str]:
    """
    Validates and normalizes all phone numbers using Google's `phonenumbers` library
    (with deterministic Indian mobile/landline fallback), preserving multiple unique numbers.
    """
    if not raw_phones:
        return []
    if isinstance(raw_phones, str):
        items = [seg.strip() for seg in re.split(r"[/|,;\n]+", raw_phones) if seg.strip()]
    else:
        items = []
        for entry in raw_phones:
            for seg in re.split(r"[/|,;\n]+", str(entry)):
                if seg.strip():
                    items.append(seg.strip())

    scored_results: list[tuple[int, str, str]] = []  # (priority, last10_key, formatted)
    seen_keys: set[str] = set()
    had_uncertain = False

    for raw in items:
        s = clean_scalar(raw)
        if s == "-":
            continue
        # Strip label prefixes like "Mob:", "Off:", "Ph:", "Tel:"
        s = re.sub(
            r"^(?:m|mob|mobile|ph|phone|tel|cell|off|office|direct|whatsapp)[\s.:/-]*",
            "",
            s,
            flags=re.IGNORECASE,
        ).strip()

        formatted = ""
        prio = 50
        key10 = ""

        # Primary: Google `phonenumbers` validation
        if _phonenumbers is not None:
            try:
                parsed = _phonenumbers.parse(s, default_region)
                if _phonenumbers.is_valid_number(parsed):
                    nsn = str(parsed.national_number)
                    cc = parsed.country_code
                    key10 = nsn[-10:] if len(nsn) >= 10 else nsn
                    if cc == 91 and len(nsn) == 10 and nsn[0] in "6789":
                        formatted = f"+91 {nsn[:5]} {nsn[5:]}"
                        prio = 110
                    else:
                        formatted = _phonenumbers.format_number(
                            parsed, _phonenumbers.PhoneNumberFormat.INTERNATIONAL
                        )
                        prio = 85 if cc != 91 else 60
                elif _phonenumbers.is_possible_number(parsed):
                    digits = re.sub(r"\D", "", s)
                    if 10 <= len(digits) <= 13:
                        sc = score_phone_candidate(s)
                        if sc:
                            prio, norm = sc
                            key10 = re.sub(r"\D", "", norm)[-10:]
                            formatted = _format_indian_display(norm)
                            had_uncertain = True
            except Exception:
                pass

        # Deterministic fallback when `phonenumbers` didn't match or isn't installed
        if not formatted:
            sc = score_phone_candidate(s)
            if sc:
                prio, norm = sc
                plain = re.sub(r"\D", "", norm)
                key10 = plain[-10:] if len(plain) >= 10 else plain
                formatted = _format_indian_display(norm)
            else:
                had_uncertain = True

        if formatted and key10 and key10 not in seen_keys:
            seen_keys.add(key10)
            scored_results.append((prio, key10, formatted))

    if had_uncertain and scored_results:
        _add_note(notes, "Verify phone digits before use.")
    elif had_uncertain and not scored_results:
        _add_note(notes, "Phone number looked incomplete or unreadable; verify against card.")

    scored_results.sort(key=lambda x: x[0], reverse=True)
    return [fmt for _, _, fmt in scored_results]


def _format_indian_display(norm_phone: str) -> str:
    digits = re.sub(r"\D", "", norm_phone)
    if len(digits) == 12 and digits.startswith("91") and digits[2] in "6789":
        return f"+91 {digits[2:7]} {digits[7:]}"
    if len(digits) == 10 and digits[0] in "6789":
        return f"+91 {digits[:5]} {digits[5:]}"
    if len(digits) == 12 and digits.startswith("91"):
        return f"+91 {digits[2:4]} {digits[4:8]} {digits[8:]}"
    return norm_phone


def validate_and_format_emails(
    raw_emails: Iterable[str] | str | None,
    notes: list[str],
) -> list[str]:
    if not raw_emails:
        return []
    if isinstance(raw_emails, str):
        items = [seg.strip() for seg in re.split(r"[/|,;\n]+", raw_emails) if seg.strip()]
    else:
        items = []
        for entry in raw_emails:
            for seg in re.split(r"[/|,;\n]+", str(entry)):
                if seg.strip():
                    items.append(seg.strip())

    valid: list[str] = []
    seen: set[str] = set()
    had_invalid = False
    for raw in items:
        s = clean_scalar(raw)
        if s == "-":
            continue
        cleaned = fix_email(s)
        if EMAIL_STRICT_RE.match(cleaned):
            if cleaned not in seen:
                seen.add(cleaned)
                valid.append(cleaned)
        else:
            had_invalid = True

    if had_invalid:
        _add_note(notes, "Verify email address spelling before sending.")
    return valid


def _add_note(notes: list[str], text: str) -> None:
    if text and text not in notes:
        notes.append(text)


def validate_and_normalize_card(
    *,
    person_name: str | None,
    business_name: str | None,
    phones: Iterable[str] | str | None,
    emails: Iterable[str] | str | None,
    address: str | None,
    raw_text: str | None,
    pipeline: PipelineKind,
    model_used: str,
    designation: str | None = None,
    website: str | None = None,
    extra_notes: list[str] | None = None,
    processing_ms: int = 0,
    crop_preview: str = "",
) -> UnifiedCardExtraction:
    notes: list[str] = list(extra_notes or [])

    clean_biz = clean_scalar(business_name)
    clean_desig = clean_scalar(designation)
    clean_web = clean_scalar(website)
    clean_addr = clean_scalar(address)
    clean_person = clean_scalar(person_name)
    clean_raw = (raw_text or "").strip()

    # Rule 6: Never confuse designations, slogans, or service bullets with person names
    if clean_person != "-":
        if is_fuzzy_designation(clean_person) or SLOGAN_RE.search(clean_person) or SERVICE_RE.search(clean_person):
            if clean_desig == "-" and is_fuzzy_designation(clean_person):
                clean_desig = clean_person
            _add_note(notes, "Removed job title/slogan mistakenly placed in person_name.")
            clean_person = "-"
        elif "@" in clean_person or re.search(r"\d{4,}", clean_person):
            clean_person = "-"

    # Rule 3: If person_name is unavailable, use business_name in person_name for contact-saving
    if clean_person == "-" and clean_biz != "-":
        clean_person = clean_biz
        _add_note(
            notes,
            "Name field uses the company name because no person's name is printed.",
        )

    # Rule 4 & 7: Strict phone & email validation preserving multiple entries
    valid_phones = validate_and_format_phones(phones, notes)
    valid_emails = validate_and_format_emails(emails, notes)

    phone_str = " / ".join(valid_phones) if valid_phones else "-"
    email_str = " / ".join(valid_emails) if valid_emails else "-"

    return UnifiedCardExtraction(
        person_name=clean_person,
        business_name=clean_biz,
        phone=phone_str,
        email=email_str,
        address=clean_addr,
        raw_text=clean_raw,
        phones=valid_phones,
        emails=valid_emails,
        designation=clean_desig,
        website=clean_web,
        pipeline=pipeline,
        model_used=model_used,
        verification_notes=notes,
        processing_ms=processing_ms,
        crop_preview=crop_preview,
    )
