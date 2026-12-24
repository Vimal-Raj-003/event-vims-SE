import json
import re
import sys
from typing import Any

import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR

DESIGNATION_RE = re.compile(
    r"\b(ceo|cto|cfo|coo|founder|co-founder|co founder|managing director|director|manager|"
    r"software developer|full stack developer|web developer|mobile developer|developer|"
    r"software engineer|engineer|architect|designer|consultant|executive|team lead|tech lead|"
    r"lead|head|vp|vice president|president|partner|specialist|analyst|coordinator|officer|"
    r"creator|marketer|sales|marketing|hr|admin|owner|proprietor|doctor|advocate|professor)\b",
    re.IGNORECASE,
)

COMPANY_RE = re.compile(
    r"\b(enterprise|enterprises|pvt\.?|ltd\.?|limited|llp|inc\.?|corp\.?|corporation|"
    r"technologies|technology|tech|solutions|systems|services|studio|studios|labs|group|"
    r"industries|logistics|consulting|agency|media|digital|software|networks|ventures|"
    r"global|associates|traders|exports|imports|hospital|clinic|academy|institute)\b",
    re.IGNORECASE,
)

SLOGAN_RE = re.compile(
    r"\b(innovate|build|grow|inspire|create|deliver|excellence|trusted|quality|since\s+\d{4})\b",
    re.IGNORECASE,
)

ADDRESS_RE = re.compile(
    r"\b(road|rd\.?|street|st\.?|avenue|ave\.?|lane|floor|flr|nagar|colony|layout|cross|"
    r"main|phase|sector|block|tower|plaza|complex|park|building|bldg|pin|tamil\s*nadu|"
    r"karnataka|maharashtra|telangana|kerala|andhra|gujarat|delhi|india|\d{6})\b",
    re.IGNORECASE,
)

KNOWN_CITIES = [
    "Chennai", "Bengaluru", "Bangalore", "Mumbai", "New Delhi", "Delhi",
    "Hyderabad", "Pune", "Kolkata", "Coimbatore", "Madurai", "Trichy",
    "Tiruchirappalli", "Salem", "Erode", "Tiruppur", "Vellore", "Kochi",
    "Thiruvananthapuram", "Ahmedabad", "Surat", "Jaipur", "Noida", "Gurugram",
    "Gurgaon", "Chandigarh", "Indore", "Nagpur", "Visakhapatnam", "Singapore",
    "Dubai", "London",
]


def preprocess_card(img: np.ndarray) -> np.ndarray:
    h, w = img.shape[:2]
    # Normalize resolution for crisp text recognition
    target_w = 1600
    if w < 1000:
        scale = min(2.2, target_w / max(w, 1))
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    elif w > 2400:
        scale = 2000 / w
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)

    # Gentle CLAHE contrast boost on luminance channel (helps glare/shadow on phone photos)
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
    l_ch = clahe.apply(l_ch)
    enhanced = cv2.cvtColor(cv2.merge((l_ch, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
    return enhanced


def clean_line(text: str) -> str:
    # Remove leading/trailing stray icon symbols from OCR
    cleaned = re.sub(r"^[\s\[\(\{<•·|®©™«»\-_=:;]+", "", text.strip())
    cleaned = re.sub(r"[\s•·|®©™«»_=]+$", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def fix_email(raw: str) -> str:
    e = raw.strip().lower().replace(" ", "")
    e = re.sub(r"@gmai[1l]\.com$", "@gmail.com", e)
    e = re.sub(r"@gmial\.com$", "@gmail.com", e)
    e = re.sub(r"@yah00\.com$", "@yahoo.com", e)
    e = re.sub(r"@out1ook\.com$", "@outlook.com", e)
    return e


def infer_industry(text: str) -> str:
    t = text.lower()
    if re.search(r"(software|developer|engineer|tech|saas|cloud|\bai\b|cyber|data|web|app)", t):
        return "Software"
    if re.search(r"(logistic|freight|cargo|supply chain|transport|shipping|warehouse)", t):
        return "Logistics"
    if re.search(r"(content|creator|media|youtube|video|podcast|influencer|studio|creative)", t):
        return "Content Creator"
    if re.search(r"(sales|business dev|bdm|account exec|revenue|growth)", t):
        return "Sales & Executive"
    if re.search(r"(finance|bank|invest|audit|tax|fintech|wealth)", t):
        return "Finance"
    if re.search(r"(health|medical|pharma|hospital|clinic|doctor|biotech)", t):
        return "Healthcare"
    if re.search(r"(manufactur|factory|textile|auto|industrial|machinery)", t):
        return "Manufacturing"
    if re.search(r"(market|brand|seo|advertis|digital)", t):
        return "Marketing"
    if re.search(r"(consult|advis|strategy|legal|law)", t):
        return "Consulting"
    return "Software"


def parse_boxes(raw_results: list[Any], img_w: int, img_h: int) -> dict[str, Any]:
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
        })

    # Sort top-to-bottom
    boxes.sort(key=lambda b: (b["y1"], b["x1"]))
    all_text = "\n".join(b["text"] for b in boxes)

    # 1. Email
    email = ""
    email_box = None
    for b in boxes:
        m = re.search(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}", b["text"])
        if m:
            email = fix_email(m.group(0))
            email_box = b
            break

    # 2. Website
    website = ""
    website_box = None
    for b in boxes:
        if b is email_box:
            continue
        t = b["text"].replace(email, "") if email else b["text"]
        m = re.search(
            r"(?:https?://)?(?:www\.)?[a-zA-Z0-9\-]+\.(?:com|in|io|co|org|net|ai|dev|co\.in)(?:/[^\s]*)?",
            t,
            re.IGNORECASE,
        )
        if m and "@" not in m.group(0):
            w_val = m.group(0)
            website = w_val if w_val.startswith("http") else f"https://{w_val}"
            website_box = b
            break

    # 3. Phone
    phone = ""
    phone_box = None
    for b in boxes:
        if b in (email_box, website_box):
            continue
        # Ignore 6-digit PIN codes
        matches = re.findall(r"(?:\+?\d[\d\s\-()]{8,16}\d)", b["text"])
        for m in matches:
            digits = re.sub(r"[^\d+]", "", m)
            plain_len = len(digits.replace("+", ""))
            if 10 <= plain_len <= 13:
                phone = digits
                phone_box = b
                break
        if phone:
            break

    # 4. Designation
    designation = ""
    designation_box = None
    for b in boxes:
        if b in (email_box, website_box, phone_box):
            continue
        if DESIGNATION_RE.search(b["text"]) and len(b["text"]) <= 60:
            designation = b["text"].rstrip(",.")
            designation_box = b
            break

    # 5. Company
    company = ""
    company_boxes: list[dict[str, Any]] = []
    # Prefer a full multi-word company line (e.g. "Vims Enterprise")
    for b in boxes:
        if b in (email_box, website_box, phone_box, designation_box):
            continue
        if COMPANY_RE.search(b["text"]) and not SLOGAN_RE.search(b["text"]):
            company_boxes.append(b)

    multi_word_company = [b for b in company_boxes if len(b["text"].split()) >= 2]
    if multi_word_company:
        # Prefer one on the contact side or clean title-case
        company = multi_word_company[0]["text"].rstrip(",.")
    elif company_boxes:
        # Check if a logo word sits directly above "ENTERPRISE"
        cb = company_boxes[0]
        above = [
            b for b in boxes
            if b is not cb
            and b not in (email_box, website_box, phone_box, designation_box)
            and abs(b["cx"] - cb["cx"]) < img_w * 0.25
            and 0 < (cb["y1"] - b["y1"]) < cb["h"] * 3.5
            and not SLOGAN_RE.search(b["text"])
        ]
        if above:
            company = f"{above[0]['text']} {cb['text']}".title().rstrip(",.")
        else:
            company = cb["text"].rstrip(",.")

    # 6. City & Address
    city = ""
    for c in KNOWN_CITIES:
        if re.search(rf"\b{re.escape(c)}\b", all_text, re.IGNORECASE):
            city = c
            break

    address_parts: list[str] = []
    for b in boxes:
        if b in (email_box, website_box, phone_box, designation_box):
            continue
        if ADDRESS_RE.search(b["text"]) or (city and city.lower() in b["text"].lower()):
            address_parts.append(b["text"].rstrip(","))
    # If company line is right above address line on contact side, include it in address
    address = ", ".join(dict.fromkeys(address_parts))

    # 7. Person Name (Spatial knowledge: largest font height near designation / contact side!)
    excluded = {id(b) for b in [email_box, website_box, phone_box, designation_box] if b}
    name_candidates: list[tuple[float, dict[str, Any]]] = []
    for b in boxes:
        if id(b) in excluded:
            continue
        txt = b["text"].rstrip(",.")
        if COMPANY_RE.search(txt) or SLOGAN_RE.search(txt) or ADDRESS_RE.search(txt):
            continue
        if re.search(r"[@\d/\\]", txt):
            continue
        words = [w for w in txt.split() if re.match(r"^[A-Za-z][A-Za-z.\']*$", w)]
        if not (1 <= len(words) <= 4) or len(txt) < 3 or len(txt) > 40:
            continue
        # Score: font height + proximity above designation + not ALL-CAPS logo word
        score = b["h"] * 1.5
        if designation_box is not None:
            same_col = abs(b["cx"] - designation_box["cx"]) < img_w * 0.35
            just_above = 0 < (designation_box["y1"] - b["y1"]) < designation_box["h"] * 4.0
            if same_col and just_above:
                score += 200.0
        if txt.isupper() and len(words) == 1:
            # Single ALL-CAPS word is usually a brand logo (e.g., "VIMS")
            score -= 120.0
        name_candidates.append((score, b))

    name_candidates.sort(key=lambda pair: pair[0], reverse=True)
    full_name = name_candidates[0][1]["text"].rstrip(",.") if name_candidates else ""
    name_parts = full_name.split()
    first_name = name_parts[0] if name_parts else ""
    last_name = " ".join(name_parts[1:]) if len(name_parts) > 1 else ""

    industry = infer_industry(f"{designation} {company} {all_text}")

    # 8. Decision Gate (Confidence + Field Quality)
    avg_conf = sum(b["conf"] for b in boxes) / len(boxes) if boxes else 0.0
    reasons: list[str] = []
    if avg_conf < 0.80:
        reasons.append(f"low_ocr_confidence ({round(avg_conf * 100)}%)")
    if not first_name or not re.match(r"^[A-Za-z]{2,}", first_name):
        reasons.append("missing_or_noisy_name")
    if not email or "@" not in email:
        reasons.append("missing_email")
    if not phone:
        reasons.append("missing_phone")

    quality_score = round(
        (avg_conf * 40)
        + (20 if first_name else 0)
        + (20 if email else 0)
        + (10 if phone else 0)
        + (10 if (designation or company) else 0)
    )

    return {
        "source": "ocr",
        "confidence": round(avg_conf * 100),
        "qualityScore": quality_score,
        "needsAiFallback": len(reasons) > 0,
        "fallbackReasons": reasons,
        "fields": {
            "firstName": first_name,
            "lastName": last_name,
            "email": email,
            "phone": phone,
            "designation": designation,
            "company": company,
            "industry": industry,
            "city": city,
            "address": address,
            "websiteUrl": website,
        },
        "rawText": all_text,
    }


def main() -> None:
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Image path required"}))
        sys.exit(1)

    img_path = sys.argv[1]
    img = cv2.imread(img_path)
    if img is None:
        print(json.dumps({"error": "Unable to read image file"}))
        sys.exit(1)

    processed = preprocess_card(img)
    ocr = RapidOCR()
    raw_results, _ = ocr(processed)
    if not raw_results:
        print(json.dumps({
            "source": "ocr",
            "confidence": 0,
            "qualityScore": 0,
            "needsAiFallback": True,
            "fallbackReasons": ["no_text_detected"],
            "fields": {
                "firstName": "", "lastName": "", "email": "", "phone": "",
                "designation": "", "company": "", "industry": "Software",
                "city": "", "address": "", "websiteUrl": "",
            },
            "rawText": "",
        }))
        return

    h, w = processed.shape[:2]
    output = parse_boxes(raw_results, w, h)
    print(json.dumps(output, ensure_ascii=False))


if __name__ == "__main__":
    main()
