"""Unit tests for Approach 3 independent pipeline, unified Pydantic schema, and all 8 extraction rules."""

import sys
import unittest
from pathlib import Path

OCR_ROOT = Path(__file__).resolve().parents[1]
if str(OCR_ROOT) not in sys.path:
    sys.path.insert(0, str(OCR_ROOT))

from approach3.adapter import rapidocr_card_to_unified, unified_to_scan_card_response
from approach3.schema import UnifiedCardExtraction, UnifiedScanResponse
from approach3.validators import validate_and_normalize_card


class TestApproach3UnifiedPipeline(unittest.TestCase):
    def test_unavailable_fields_return_hyphen_never_invented(self):
        card = validate_and_normalize_card(
            person_name="N/A",
            business_name="None",
            phones=[],
            emails=["unknown"],
            address="",
            raw_text="blank card",
            pipeline="approach3_3a_vision",
            model_used="gemma4:e2b",
        )
        self.assertEqual(card.person_name, "-")
        self.assertEqual(card.business_name, "-")
        self.assertEqual(card.phone, "-")
        self.assertEqual(card.email, "-")
        self.assertEqual(card.address, "-")
        self.assertEqual(card.raw_text, "blank card")

    def test_company_only_card_uses_business_name_in_person_name(self):
        card = validate_and_normalize_card(
            person_name="-",
            business_name="Moto Spot",
            phones=["915 980 6000"],
            emails=[],
            address="Cuddalore Main Road, Keezh Bhuvanagiri",
            raw_text="MOTO SPOT\n915 980 6000",
            pipeline="approach3_3a_vision",
            model_used="gemma4:e2b",
        )
        self.assertEqual(card.person_name, "Moto Spot")
        self.assertEqual(card.business_name, "Moto Spot")
        self.assertEqual(card.phone, "+91 91598 06000")
        self.assertEqual(card.email, "-")
        self.assertTrue(any("company name" in n.lower() for n in card.verification_notes))

    def test_designation_never_confused_with_person_name(self):
        card = validate_and_normalize_card(
            person_name="General Manager",
            business_name="VirtualMaze Softsys Pvt. Ltd.",
            phones=["+91 98949 81481"],
            emails=["gm@virtualmaze.co.in"],
            address="#8/25, Kambar Street, Alandur, Chennai - 600016",
            raw_text="General Manager\nVirtualMaze Softsys Pvt. Ltd.",
            pipeline="approach3_3b_ocr_ai",
            model_used="rapidocr+gemma4:e2b",
        )
        # Designation was stripped and moved to designation; company-only rule populates person_name cleanly
        self.assertNotEqual(card.person_name, "General Manager")
        self.assertEqual(card.designation, "General Manager")
        self.assertEqual(card.person_name, "VirtualMaze Softsys Pvt. Ltd.")

    def test_multiple_phones_and_emails_preserved_and_validated(self):
        card = validate_and_normalize_card(
            person_name="RS Mani",
            business_name="adcom consultancy",
            phones=["+91 98402 98421", "+91 44 4864 2002", "9840298421"],  # duplicate mobile deduped!
            emails=["rsmaniem@gmail.com", "rsmani@adcomconsultancy.com", "not-an-email"],
            address="-",
            raw_text="rs mani\nadcom consultancy",
            pipeline="approach3_3a_vision",
            model_used="gemma4:e2b",
        )
        self.assertEqual(len(card.phones), 2)
        self.assertIn("+91 98402 98421", card.phone)
        self.assertIn(" / ", card.phone)
        self.assertEqual(card.emails, ["rsmaniem@gmail.com", "rsmani@adcomconsultancy.com"])
        self.assertEqual(card.email, "rsmaniem@gmail.com / rsmani@adcomconsultancy.com")
        self.assertTrue(any("email" in n.lower() for n in card.verification_notes))

    def test_rapidocr_baseline_and_approach3_share_identical_schema(self):
        rapid_sample = {
            "fields": {
                "firstName": "Srinivasan",
                "lastName": "R",
                "company": "ABS HVMS",
                "phone": "+919843922220",
                "phones": ["+919843922220", "+919843822220"],
                "email": "srinivasan@abshvms.com",
                "address": "Second Floor, Green Square, Alandur, Chennai - 600016",
                "designation": "Lead Sales & Support",
                "websiteUrl": "https://www.abshvms.com",
            },
            "rawText": "SRINIVASAN R\nABS HVMS",
            "decisionMeta": {"modelsUsed": ["en_PP-OCRv4_rec"]},
        }
        u = rapidocr_card_to_unified(rapid_sample)
        self.assertIsInstance(u, UnifiedCardExtraction)
        self.assertEqual(u.person_name, "Srinivasan R")
        self.assertEqual(u.business_name, "ABS HVMS")
        self.assertEqual(u.phone, "+91 98439 22220 / +91 98438 22220")
        self.assertEqual(u.email, "srinivasan@abshvms.com")
        self.assertEqual(u.pipeline, "rapidocr")

        legacy = unified_to_scan_card_response(
            UnifiedScanResponse(pipeline="rapidocr", model_used="en_PP-OCRv4_rec", card_count=1, cards=[u])
        )
        self.assertEqual(legacy["cardCount"], 1)
        self.assertEqual(legacy["fields"]["company"], "ABS HVMS")
        self.assertEqual(legacy["unifiedResponse"]["cards"][0]["person_name"], "Srinivasan R")


if __name__ == "__main__":
    unittest.main(verbosity=2)
