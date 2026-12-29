import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import scan_card


def _box(text: str, x1: int, y1: int, x2: int, y2: int, conf: float = 0.96):
    return ([[x1, y1], [x2, y1], [x2, y2], [x1, y2]], text, conf)


class TestScanCardParser(unittest.TestCase):
    def test_honorific_person_and_legal_company(self):
        boxes = [
            _box("Dr. C.D.RAJAGANAPATHY", 180, 40, 560, 80),
            _box("General Manager", 180, 92, 420, 120),
            _box("VirtualMaze Softsys Pvt. Ltd.", 180, 150, 540, 182),
            _box("+91 98949 81481", 180, 260, 420, 290),
            _box("gm@virtualmaze.co.in", 180, 305, 450, 335),
        ]
        res = scan_card.parse_boxes(boxes, 700, 400)["fields"]
        self.assertEqual(f"{res['firstName']} {res['lastName']}".strip(), "Dr. C. D. Rajaganapathy")
        self.assertEqual(res["company"], "VirtualMaze Softsys Pvt. Ltd")
        self.assertEqual(res["phone"], "+919894981481")
        self.assertEqual(res["phones"], ["+919894981481"])

    def test_company_only_card_leaves_name_blank_and_skips_services(self):
        boxes = [
            _box("SHADOW MARKET", 40, 40, 420, 95),
            _box("Social Media Marketing", 40, 140, 360, 168),
            _box("SEO & Digital Marketing", 40, 175, 360, 202),
            _box("Website Development", 40, 210, 360, 238),
            _box("9952779992", 40, 280, 260, 310),
            _box("www.shadowmarket.ai", 40, 320, 340, 348),
        ]
        res = scan_card.parse_boxes(boxes, 700, 400)["fields"]
        self.assertEqual(res["firstName"], "")
        self.assertEqual(res["lastName"], "")
        self.assertEqual(res["company"], "Shadow Market")
        self.assertEqual(res["phone"], "9952779992")

    def test_multiple_phone_numbers_prioritize_mobile_and_return_all(self):
        boxes = [
            _box("R. Karthikeyan", 40, 40, 300, 80),
            _box("Managing Director", 40, 90, 280, 118),
            _box("Apex Precision Engineering Pvt. Ltd.", 40, 140, 560, 172),
            _box("Off: 044-2434 5678", 40, 210, 340, 240),
            _box("Mob: +91 98401 23456 / +91 98402 65432", 40, 250, 620, 280),
            _box("karthik@apexprecision.in", 40, 300, 360, 330),
        ]
        res = scan_card.parse_boxes(boxes, 700, 400)["fields"]
        self.assertEqual(f"{res['firstName']} {res['lastName']}".strip(), "R. Karthikeyan")
        self.assertEqual(res["phone"], "+919840123456")
        self.assertEqual(res["phones"], ["+919840123456", "+919840265432", "04424345678"])

    def test_fused_phone_and_email_untangled(self):
        boxes = [
            _box("S. Ramasubramanian", 30, 30, 340, 68),
            _box("Founder & CEO", 30, 76, 240, 102),
            _box("98426032611info@aulpha.com", 30, 140, 480, 170),
        ]
        res = scan_card.parse_boxes(boxes, 600, 300)["fields"]
        self.assertEqual(res["phone"], "9842603261")
        self.assertEqual(res["email"], "info@aulpha.com")
        self.assertEqual(res["company"], "Aulpha")

    def test_email_at_typo_does_not_override_legal_company(self):
        boxes = [
            _box("Dr. C.D.RAJAGANAPATHY", 40, 30, 380, 65),
            _box("General Manager", 40, 72, 260, 98),
            _box("VirtualMaze Softsys Pvt. Ltd.", 40, 120, 440, 150),
            _box("+91 98949 81481", 40, 170, 280, 196),
            _box("gmevirtualmaze.co.in", 40, 210, 310, 236),
        ]
        res = scan_card.parse_boxes(boxes, 600, 300)["fields"]
        self.assertIn("VirtualMaze", res["company"])
        self.assertNotIn("Gme", res["company"])

    def test_slogans_and_url_garbage_never_become_person_name(self):
        boxes = [
            _box("wrirw. agengn", 40, 30, 240, 56),
            _box("Rmb Madras", 40, 70, 220, 98),
            _box("The key to a greener planet is inyour hand", 40, 110, 540, 140),
            _box("AGS Consulting Engineers", 40, 160, 420, 190),
            _box("www.agsengineers.com", 40, 210, 320, 236),
        ]
        res = scan_card.parse_boxes(boxes, 600, 300)["fields"]
        self.assertEqual(res["firstName"], "")
        self.assertEqual(res["company"], "AGS Consulting Engineers")

    def test_multi_phone_single_card_never_false_splits(self):
        boxes = scan_card._build_card_boxes([
            _box("R. Karthikeyan", 40, 40, 300, 80),
            _box("Managing Director", 40, 90, 280, 118),
            _box("Apex Precision Engineering Pvt. Ltd.", 40, 140, 560, 172),
            _box("Off: 044-2434 5678", 40, 210, 340, 240),
            _box("Mob: +91 98401 23456 / +91 98402 65432", 40, 250, 620, 280),
            _box("karthik@apexprecision.in", 40, 300, 360, 330),
        ])
        tokens = scan_card._extract_contact_tokens(boxes)
        self.assertEqual(scan_card._count_contact_identities(tokens), 1)

    def test_fuzzy_garbled_designation_and_taglines_never_become_name(self):
        boxes = [
            _box("Faggro", 40, 30, 220, 75),
            _box("Agro Transit Refined", 40, 85, 320, 112),
            _box("SALES & MARKETING", 40, 125, 310, 152),
            _box("YOUR AGRI-MARKETPLACE COMES HANDY", 40, 310, 520, 340),
            _box("+91-88074 16878", 40, 190, 280, 220),
            _box("sales@faggro.com", 40, 240, 290, 268),
        ]
        res = scan_card.parse_boxes(boxes, 600, 400)["fields"]
        self.assertEqual(res["firstName"], "")
        self.assertEqual(res["company"], "Faggro")
        self.assertEqual(res["phone"], "+918807416878")

    def test_single_word_name_above_business_dev_executive(self):
        boxes = [
            _box("OFFICEOYE", 30, 80, 210, 120),
            _box("SREELESH", 280, 35, 450, 72),
            _box("Business Development Executive", 280, 78, 560, 102),
            _box("sreelesh@officeoye.com", 280, 230, 520, 256),
            _box("+91 73059 23336", 280, 265, 480, 292),
            _box("www.officeoye.com", 280, 300, 490, 326),
        ]
        res = scan_card.parse_boxes(boxes, 620, 360)["fields"]
        self.assertEqual(res["firstName"], "Sreelesh")
        self.assertEqual(res["company"], "Officeoye")
        self.assertEqual(res["phone"], "+917305923336")

    def test_acronym_company_and_extension_phone_strip(self):
        boxes = [
            _box("Dr. Ganesh Krish", 220, 30, 450, 62),
            _box("President", 280, 66, 390, 90),
            _box("Tamilnadu Association of Training and Placement Officers (TNATPO)", 40, 140, 580, 182),
            _box("+91 99622 44626 / 795", 40, 290, 310, 320),
            _box("www.tnatpo.org", 330, 290, 460, 320),
            _box("president@tnatpo.org", 470, 290, 610, 320),
        ]
        res = scan_card.parse_boxes(boxes, 640, 360)["fields"]
        self.assertEqual(f"{res['firstName']} {res['lastName']}".strip(), "Dr. Ganesh Krish")
        self.assertEqual(res["company"], "TNATPO")
        self.assertEqual(res["phone"], "+919962244626")

    def test_decision_engine_consensus_arbitration(self):
        from decision_engine import arbitrate_candidates

        c1 = {
            "source": "ocr", "confidence": 82, "qualityScore": 70, "rawText": "raw1",
            "fields": {
                "firstName": "Asok", "lastName": "Raaja D", "company": "DwarfEyeLabs",
                "phone": "+919894104077", "phones": ["+919894104077"],
                "email": "asokraaja@dwarfeye.ai", "websiteUrl": "https://www.dwarfeye.ai",
                "designation": "Founder", "city": "Chennai", "address": "", "industry": "Software", "services": [],
            },
        }
        c2 = {
            "source": "ocr", "confidence": 86, "qualityScore": 84, "rawText": "raw2",
            "fields": {
                "firstName": "Asok", "lastName": "Raaja D", "company": "DwarfEye Labs Private Limited",
                "phone": "+919894104077", "phones": ["+919894104077"],
                "email": "asokraaja@dwarfeye.ai", "websiteUrl": "https://www.dwarfeye.ai",
                "designation": "Founder & Managing Director", "city": "Chennai", "address": "", "industry": "Software", "services": [],
            },
        }
        merged = arbitrate_candidates([("en_v4", c1), ("ch_v4", c2)])["fields"]
        self.assertEqual(f"{merged['firstName']} {merged['lastName']}".strip(), "Asok Raaja D")
        self.assertEqual(merged["company"], "DwarfEye Labs Private Limited")
        self.assertEqual(merged["phone"], "+919894104077")


if __name__ == "__main__":
    unittest.main(verbosity=2)
