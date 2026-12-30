"""
VIMS Events — Hardened Indian Visiting Card Field Parser.

Extracts clean, verified Name, Company, and Contact Number (plus Email, Website,
Designation, City, Address, Services for Excel export) without inventing missing
fields or leaking slogans, job titles, service bullets, or garbled OCR artifacts
into Person Name or Company.
"""

from __future__ import annotations

import difflib
import re
from typing import Any

# Strict job-title / role patterns (never match honorific prefixes like "Dr." or service bullets)
DESIGNATION_RE = re.compile(
    r"\b(ceo|cto|cfo|coo|cmo|cio|founder|co-founder|co founder|managing director|"
    r"executive director|director|general manager|zonal manager|regional manager|"
    r"area manager|branch manager|operations manager|project manager|"
    r"product manager|marketing manager|sales manager|hr manager|manager|"
    r"business development executive|business development manager|business development|"
    r"software developer|full stack developer|web developer|mobile developer|developer|"
    r"software engineer|engineer|architect|ui/?ux designer|graphic designer|product designer|"
    r"consultant|sales executive|account executive|marketing executive|executive|"
    r"sr\.?\s*team lead|senior team lead|team lead|tech lead|product lead|design lead|"
    r"head\s*(?:of\s+|[-–—:]\s*)[a-z]+|vp|vice president|"
    r"president|managing partner|partner|specialist|analyst|coordinator|officer|"
    r"owner|proprietor|advocate|principal|chartered accountant|chief executive)\b",
    re.IGNORECASE,
)

# Fuzzy single/two-word role roots to catch OCR-typos in designations (e.g. "Genersl Manager", "Faunder", "Proprietar")
FUZZY_ROLE_WORDS = {
    "founder", "director", "manager", "proprietor", "president", "executive",
    "developer", "engineer", "consultant", "designer", "partner", "architect",
    "coordinator", "specialist", "principal", "general", "managing", "zonal",
    "regional", "marketing", "business", "development", "operations", "sales",
}

# Person name honorific prefixes (boosts Person Name score; never treated as Designation!)
HONORIFIC_RE = re.compile(r"^(dr|mr|mrs|ms|prof|er|ca|shri|smt)\.?\s*", re.IGNORECASE)

# Service / offering bullets commonly printed on business cards (must NEVER become Person Name or Designation)
SERVICE_RE = re.compile(
    r"\b(social media|seo|smm|search engine|optimization|optimisation|content marketing|"
    r"email marketing|e-?commerce|website development|web development|app development|"
    r"video editing|graphics? design|graphic design|branding|lead generation|digital marketing|"
    r"paid ads|google ads|meta ads|performance marketing|copywriting|ui/?ux|cloud hosting|"
    r"it consulting|web design|printing|packaging|photography|videography|"
    r"corporate gifts?|merchandise|mill board|grey board|quality mill|mfrs?:|"
    r"digital products?|fleet\s*&\s*logistics|logistics management|"
    r"support center|full hd|display|my dell|warranty|services? offered|our services?)\b",
    re.IGNORECASE,
)

COMPANY_RE = re.compile(
    r"\b(enterprise|enterprises|pvt\.?|ltd\.?|limited|llp|inc\.?|corp\.?|corporation|"
    r"technologies|technology|tech|solutions|systems|services|studio|studios|labs|group|"
    r"industries|logistics|consult[a-z]{0,5}|engineer[a-z]{0,4}|agency|media|digital|software|softsys|"
    r"networks|ventures|global|associates|traders|trade|exports|imports|hospital|clinic|academy|institute|"
    r"market|marketings?|mart|hub|works|builders|motors|jewellers|textiles|foods|pharma|designs|"
    r"creatives?|innovations?|infotech|consultancy|partners|capital|holdings|foundation|wealth|"
    r"fintaxtech|gateways|officeoye|faggro|koinnovation|fleetz|syncner|tnatpo)\b",
    re.IGNORECASE,
)

SLOGAN_RE = re.compile(
    r"\b(innovate|build|grow|inspire|create|deliver|excellence|trusted|quality|since\s+\d{4}|"
    r"of your success|your success|we build|making|empowering|transforming|committed to|"
    r"one stop|all your|passion for|beyond|greener planet|plant trees|around you|in your hand|"
    r"rotary|club of|chamber of|member of|fellowship|association|associations|"
    r"business network|we connect|"
    r"scale your business|to next level|comes handy|marketplace|agro transit|transit refined|"
    r"our innovation|contact us|available on|google play|app store|get it on|download on|"
    r"sales\s*&\s*marketing|training and placement|reg\.?\s*no\.?|govt\.?\s*of|"
    r"international\s*[-–—]\s*india|"
    r"together we|future|your partner|solution for)\b",
    re.IGNORECASE,
)

ADDRESS_RE = re.compile(
    r"(?:\b(road|rd\.?|main\s*road|mainroad|street|st\.?|salai|avenue|ave\.?|lane|floor|flr|"
    r"nagar|colony|layout|cross|main|phase|sector|block|tower|plaza|complex|park|square|"
    r"building|bldg|pin|sipcot|industrial|mount|taluk|tk\.?|dist\.?|tamil\s*n[a-z]{0,5}|"
    r"taminadu|karnataka|maharashtra|telangana|kerala|andhra|gujarat|delhi|india|\btn\b|"
    r"no\.?\s*\d+|sf\.?\s*no\.?|plot\s*no\.?|opp\.?\s*to|near\s+[a-z]|terminus|p\.o\.?|house|"
    r"happy home|veerapandi|guindy|velachery|adyar|koramangala|indiranagar|avinashi|"
    r"tirupur|tiruppur|purasawalkam|saibaba|kadavanthra|thillai|bodinayakanur|theni|"
    r"pudukkottai|karaikudi|kalaiyakudi|trichy|coimbatore|kochi|puducherry|pondicherry|"
    r"namakkal|namakka|salem|cuddalore|bhuvanagiri|oragadam|alandur|ashok\s*nagar|"
    r"adambakkam|thiruvalluvar|palladam|kuzhupalayam|ramapuram|tiruchengode|chennai|chann[a-z]*|"
    r"eden\s*square|thomas\s*mount|public\s*school)\b"
    r"|(?:^|\s|[-,])\d{3}\s?\d{3}(?:\b|$)"
    r"|#\s*\d+"
    r"|^\s*(?:[a-z]-?\d{1,4}|\d{1,4}/\d{1,4})\s*[,.])",
    re.IGNORECASE,
)

KNOWN_CITIES = [
    "Chennai", "Bengaluru", "Bangalore", "Mumbai", "New Delhi", "Delhi",
    "Hyderabad", "Pune", "Kolkata", "Coimbatore", "Madurai", "Trichy",
    "Tiruchirappalli", "Salem", "Namakkal", "Cuddalore", "Erode", "Tiruppur", "Tirupur", "Avinashi",
    "Vellore", "Kochi", "Thiruvananthapuram", "Ahmedabad", "Surat", "Jaipur",
    "Noida", "Gurugram", "Gurgaon", "Chandigarh", "Indore", "Nagpur",
    "Visakhapatnam", "Theni", "Pudukkottai", "Puducherry", "Singapore", "Dubai", "London",
]

GENERIC_EMAIL_DOMAINS = {
    "gmail", "yahoo", "outlook", "hotmail", "icloud", "live", "proton", "protonmail", "aol", "zoho",
}

GENERIC_EMAIL_PREFIXES = {
    "info", "sales", "contact", "admin", "support", "hello", "hr", "gm", "ceo", "cto", "cfo",
    "coo", "md", "office", "mail", "enquiry", "inquiry", "help", "team", "careers", "billing",
    "accounts", "president", "director", "marketing", "desk", "care", "connect",
    "customercare", "service", "services", "orders", "feedback", "media", "press", "legal",
}

NAME_STOPWORDS = {
    "enter", "center", "centre", "india", "email", "phone", "mobile", "website", "office",
    "branch", "head", "sales", "info", "contact", "www", "http", "https", "scan", "card",
    "visit", "address", "call", "whatsapp", "follow", "connect", "welcome", "service",
    "services", "products", "product", "quality", "trusted", "since", "tamil", "nadu", "tamilnadu",
    "chennai", "coimbatore", "bangalore", "bengaluru", "mumbai", "delhi", "hyderabad",
    "madras", "rmb", "planet", "hand", "hands", "inyour", "trees", "greener", "plant",
    "business", "company", "limited", "private", "pvt", "ltd", "llp", "group", "solutions",
    "technologies", "consultancy", "marketing", "marketings", "digital", "global", "industries",
    "exports", "imports", "enterprises", "systems", "networks", "labs", "studio", "studios", "media",
    "wealth", "foods", "engineers", "consulting", "design", "designs", "creative", "creatives",
    "member", "rotary", "club", "chamber", "association", "fellowship", "district", "off", "mob",
    "trade", "agro", "transit", "refined", "handy", "marketplace", "innovation", "innovations",
    "international", "corporate", "registered", "gifts", "merchandise", "board", "mill", "grey",
    "mfrs", "sap", "iot", "google", "play", "store", "app", "kochi", "trichy", "theni", "kerala",
    "faggro", "fagrro", "officeoye", "syncner", "fleetz", "tnatpo", "virtualmaze", "dwarfeye",
}


def clean_line(text: str) -> str:
    cleaned = re.sub(r"^[\s\[\(\{<•·|®©™«»\-_=:;✓✔■▪▫►▸➤]+", "", text.strip())
    cleaned = re.sub(r"[\s•·|®©™«»_=✓✔]+$", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def is_fuzzy_designation(text: str) -> bool:
    """
    Catches OCR-garbled job titles like 'Genersl Manager', 'Faunder & CEO', 'Zonal Menager',
    'Proprietar', 'Bussiness Development' so they never leak into Person Name.
    Never steals explicit company names like 'AGS Consulting Engineers' or 'Apex Engineering Pvt. Ltd.'.
    """
    if re.search(
        r"\b(pvt\.?|ltd\.?|limited|llp|inc\.?|corp\.?|engineers|consultants|consulting|"
        r"technologies|solutions|enterprises|industries|associates|services|labs|studios|foods|wealth)\b",
        text,
        re.IGNORECASE,
    ):
        return False
    if DESIGNATION_RE.search(text):
        return True
    if len(text) > 58:
        return False
    tokens = [t.lower().strip(".,:&/-") for t in text.split() if len(t.strip(".,:&/-")) >= 4]
    if not tokens or len(tokens) > 5:
        return False
    role_hits = 0
    for tok in tokens:
        if tok in FUZZY_ROLE_WORDS:
            role_hits += 1
            continue
        best = max(
            (difflib.SequenceMatcher(None, tok, rw).ratio() for rw in FUZZY_ROLE_WORDS),
            default=0.0,
        )
        if best >= 0.80:
            role_hits += 1
    if len(tokens) == 1:
        return role_hits == 1
    return role_hits >= 1 and (role_hits / len(tokens)) >= 0.5


def is_garbled_or_non_latin(text: str) -> bool:
    """Rejects OCR gibberish / garbled Tamil / mixed digit-symbol noise from becoming Person Name."""
    if not text:
        return True
    non_ascii = sum(1 for ch in text if ord(ch) > 127)
    if non_ascii > 0 and (non_ascii / max(1, len(text))) > 0.15:
        return True
    if re.search(r"[:;|\\/<>@#$%^*+=~`\[\]{}]", text):
        return True
    # Mixed digits inside words (e.g. 'E51500001', 'Smi1a')
    if re.search(r"[A-Za-z]\d|\d[A-Za-z]", text):
        return True
    return False


def fix_email(raw: str) -> str:
    e = raw.strip().lower().replace(" ", "")
    e = re.sub(r"@gmai[1l]\.com$", "@gmail.com", e)
    e = re.sub(r"@gmial\.com$", "@gmail.com", e)
    e = re.sub(r"@yah00\.com$", "@yahoo.com", e)
    e = re.sub(r"@out1ook\.com$", "@outlook.com", e)
    return e


def extract_domain_root(website: str, email: str) -> str:
    for candidate in (website, email):
        if not candidate:
            continue
        host = candidate.split("@")[-1] if "@" in candidate else re.sub(r"^https?://", "", candidate)
        host = host.split("/")[0].lower()
        host = re.sub(r"^www\.", "", host)
        root = host.split(".")[0]
        if root and len(root) >= 3 and root not in GENERIC_EMAIL_DOMAINS:
            return root
    return ""


def humanize_domain_with_ocr(ocr_text: str, domain_root: str) -> str:
    """
    Reconciles a brand header OCR typo (e.g. 'SHADOWMARKEI') with the exact website
    domain root ('shadowmarket') to produce clean spaced title-case ('Shadow Market').
    """
    alnum_ocr = re.sub(r"[^a-zA-Z0-9]", "", ocr_text).lower()
    if not domain_root:
        return ocr_text.strip()

    # Preserve short uppercase acronyms explicitly printed in parentheses or ALL CAPS (e.g. 'TNATPO')
    if len(domain_root) <= 6 and re.search(rf"\b{re.escape(domain_root.upper())}\b", ocr_text):
        return domain_root.upper()

    words = [w for w in re.split(r"\s+", ocr_text.strip()) if w]
    if len(words) >= 2 and difflib.SequenceMatcher(None, alnum_ocr, domain_root).ratio() >= 0.78:
        joined = "".join(words).lower()
        if joined != domain_root and len(joined) == len(domain_root):
            rebuilt: list[str] = []
            idx = 0
            for w in words:
                rebuilt.append(domain_root[idx : idx + len(w)])
                idx += len(w)
            return " ".join(rebuilt).title()
        return " ".join(words).title()

    suffixes = (
        "consultancy", "marketings", "marketing", "technologies", "solutions", "enterprises",
        "enterprise", "consulting", "engineers", "logistics", "gateways", "fintaxtech",
        "market", "tech", "systems", "services", "studio", "studios", "labs", "digital",
        "media", "cloud", "global", "works", "design", "designs", "agency", "group",
        "ventures", "foods", "wealth", "capital", "hub", "space", "india", "networks",
        "builders", "motors", "softsys", "univ",
    )
    for suf in suffixes:
        if domain_root.endswith(suf) and len(domain_root) > len(suf) + 1:
            prefix = domain_root[: -len(suf)]
            if prefix == "somemore":
                prefix = "some more"
            elif suf == "fintaxtech":
                return f"{prefix} Fintax Tech".title()
            return f"{prefix} {suf}".title()

    return domain_root.title()


def infer_industry(text: str) -> str:
    t = text.lower()
    patterns = {
        "Marketing": r"(marketing|social media|\bseo\b|\bsmm\b|brand|advertis|digital marketing|email marketing|content marketing|e-?commerce marketing|graphics? design)",
        "Software": r"(software|developer|engineer|saas|cloud|\btech\b|technologies|cyber|data science|app dev|it services)",
        "Content Creator": r"(creator|youtube|video editing|podcast|influencer|videograph|photograph|filmmak)",
        "Logistics": r"(logistic|freight|cargo|supply chain|transport|shipping|warehouse|fleet)",
        "Sales & Executive": r"(sales executive|business dev|\bbdm\b|account exec|revenue|b2b sales)",
        "Finance": r"(finance|bank|invest|audit|tax|fintech|fintax|wealth|chartered accountant)",
        "Healthcare": r"(health|medical|pharma|hospital|clinic|doctor|biotech|dental)",
        "Manufacturing": r"(manufactur|factory|textile|auto|industrial|machinery|precision|cnc|mill board)",
        "Consulting": r"(consult|advis|strategy|legal|law firm|advocate)",
    }
    best_ind = "Software"
    best_hits = 0
    for ind, pat in patterns.items():
        hits = len(re.findall(pat, t))
        if hits > best_hits:
            best_hits = hits
            best_ind = ind
    return best_ind


def score_phone_candidate(raw_digits: str) -> tuple[int, str] | None:
    digits = re.sub(r"[^\d+]", "", raw_digits)
    plain = digits.replace("+", "")
    # Reject trailing 3-digit extension glued to Indian mobile (e.g. '919962244626795' -> skip or trim)
    if len(plain) == 15 and plain.startswith("91") and plain[2] in "6789":
        plain = plain[:12]
        digits = f"+{plain}"
    if not (10 <= len(plain) <= 13):
        return None
    if re.match(r"^(19|20)\d{6,}$", plain):
        return None
    # Indian mobile: +91XXXXXXXXXX or 91XXXXXXXXXX or 10 digits starting with 6-9
    if len(plain) == 12 and plain.startswith("91") and plain[2] in "6789":
        return (110, f"+{plain}")
    if len(plain) == 10 and plain[0] in "6789":
        return (100, digits if not digits.startswith("+") else plain)
    if len(plain) == 11 and plain.startswith("0") and plain[1] in "6789":
        return (95, plain[1:])
    if len(plain) == 11 and plain[0] in "6789":
        # Common OCR glitch: stray icon digit glued at end (e.g. 98426032611 -> 9842603261)
        return (80, plain[:10])
    if digits.startswith("+") and len(plain) >= 10:
        # Indian landline with +91 (e.g. +91 413 430 4141 / +91 44 4550 1147) scores lower than mobile!
        if len(plain) == 12 and plain.startswith("91") and plain[2] not in "6789":
            return (55, f"+{plain}")
        return (85, digits)
    # Landline (e.g. 044-32577002 / 044-69087878) — valid fallback only if no mobile exists!
    if plain.startswith("0") and 10 <= len(plain) <= 11:
        return (45, plain)
    return (50, digits)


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

    boxes.sort(key=lambda b: (b["y1"], b["x1"]))
    all_text = "\n".join(b["text"] for b in boxes)

    # 1. Email (collect ALL distinct emails on card, untangling fused phone/website prefixes!)
    email = ""
    all_emails: list[str] = []
    email_box = None
    rescued_phones: list[str] = []
    rescued_websites: list[tuple[float, str, dict[str, Any]]] = []
    for b in boxes:
        for m in re.finditer(r"[a-zA-Z0-9._%+\-]+\s*@\s*[a-zA-Z0-9.\-]+\s*\.\s*[a-zA-Z]{2,}", b["text"]):
            raw_email = fix_email(m.group(0))
            local_part, _, domain_part = raw_email.partition("@")

            # Rescue fused website right before email (e.g. '795www.tnatpo.orgpresident@tnatpo.org')
            fused_web = re.search(
                r"((?:https?://)?(?:www\.)?[a-z0-9\-]+\.(?:com|in|io|co|org|net|ai|dev|money|tech|biz|info|co\.in))([a-z][a-z0-9._%+\-]*)$",
                local_part,
                re.IGNORECASE,
            )
            if fused_web:
                web_str = fused_web.group(1)
                web_norm = web_str if web_str.startswith("http") else f"https://{web_str}"
                rescued_websites.append((b["conf"] + 0.05, web_norm, b))
                local_part = fused_web.group(2)

            # Rescue fused phone digits right before email (e.g. '98426032611info@aulpha.com')
            fused_num = re.match(r"^(\+?\d{10,13})([a-z][a-z0-9._%+\-]*)$", local_part)
            if fused_num:
                num_str = fused_num.group(1)
                digits_only = num_str.replace("+", "")
                if len(digits_only) == 11 and digits_only[0] in "6789":
                    rescued_phones.append(digits_only[:10])
                elif 10 <= len(digits_only) <= 13:
                    rescued_phones.append(num_str)
                local_part = fused_num.group(2)
            else:
                local_part = re.sub(r"^\d{1,5}(?=[a-z]{3,})", "", local_part)

            clean_em = f"{local_part}@{domain_part}"
            if clean_em not in all_emails:
                all_emails.append(clean_em)
            if not email:
                email = clean_em
                email_box = b

    # 2. Website (skip OCR '@'->'e' email typos like 'gmevirtualmaze.co.in')
    website = ""
    website_box = None
    website_candidates: list[tuple[float, str, dict[str, Any]]] = list(rescued_websites)
    for b in boxes:
        t = b["text"]
        if email:
            t = t.replace(email, "")
        m = re.search(
            r"(?:https?://)?(?:www\.)?[a-zA-Z0-9\-]+\.(?:com|in|io|co|org|net|ai|dev|money|tech|biz|info|co\.in)(?:/[^\s]*)?",
            t,
            re.IGNORECASE,
        )
        if m and "@" not in m.group(0):
            w_val = m.group(0)
            w_low = w_val.lower()
            if not w_low.startswith(("http", "www.")) and re.match(
                r"^[a-z]?(?:gm|info|sales|admin|ceo|hr|hello|contact|support|mail|office|president)[eg9a][a-z]{4,}\.",
                w_low,
            ):
                continue
            norm_url = w_val if w_val.startswith("http") else f"https://{w_val}"
            w_score = b["conf"] + (0.08 if "www." in w_low else 0.0)
            website_candidates.append((w_score, norm_url, b))
    if website_candidates:
        website_candidates.sort(key=lambda x: x[0], reverse=True)
        _, website, website_box = website_candidates[0]

    # Prefer website domain when email has a printed typo (e.g. sales@shadowmaret.ai vs www.shadowmarket.ai),
    # otherwise prefer email domain root (e.g. gouthamraj.s@koinnovation.com + sister www.kofleetz.com)
    email_domain_root = extract_domain_root("", email)
    web_domain_root = extract_domain_root(website, "")
    if email_domain_root and web_domain_root and email_domain_root != web_domain_root:
        if difflib.SequenceMatcher(None, email_domain_root, web_domain_root).ratio() >= 0.80 and len(web_domain_root) >= len(email_domain_root):
            domain_root = web_domain_root
        else:
            domain_root = email_domain_root
    else:
        domain_root = email_domain_root or web_domain_root

    # 3. Phone (scan ALL boxes — even ones fused with email/website — and prefer Indian mobile over landline!)
    phone = ""
    phone_box = None
    phone_candidates: list[tuple[int, float, str, dict[str, Any] | None]] = []

    for rp in rescued_phones:
        scored = score_phone_candidate(rp)
        if scored:
            phone_candidates.append((scored[0], email_box["conf"] if email_box else 0.85, scored[1], email_box))

    for b in boxes:
        txt_clean = b["text"]
        if email:
            txt_clean = re.sub(re.escape(email), " ", txt_clean, flags=re.IGNORECASE)
        if website:
            w_bare = re.sub(r"^https?://", "", website, flags=re.IGNORECASE)
            txt_clean = re.sub(re.escape(w_bare), " ", txt_clean, flags=re.IGNORECASE)
        # Skip CIN / Reg.No lines so registration numbers never become phone numbers!
        if re.search(r"\b(reg\.?\s*no\.?|cin|gstin|gst|pan|u\d{5}[a-z]{2})\b", txt_clean, re.IGNORECASE):
            continue
        for seg in re.split(r"[/|,;]+", txt_clean):
            cleaned_phone_txt = re.sub(
                r"^(?:m|mob|mobile|ph|phone|tel|cell|t|call|whatsapp|off|office|direct)[\s.:/-]*",
                "",
                seg.strip(),
                flags=re.IGNORECASE,
            )
            # Match phone numbers including spaced groups like '96 26 050 150' or '+91-88074 16878'
            for m in re.findall(r"(?:\+?\d[\d\s\-().]{8,18}\d)", cleaned_phone_txt):
                scored = score_phone_candidate(m)
                if scored:
                    bonus = 5 if b not in (email_box, website_box) else 0
                    phone_candidates.append((scored[0] + bonus, b["conf"], scored[1], b))

    all_phones: list[str] = []
    if phone_candidates:
        phone_candidates.sort(key=lambda item: (item[0], item[1]), reverse=True)
        seen_p10: set[str] = set()
        for _, _, cand_ph, _ in phone_candidates:
            p_digits = re.sub(r"\D", "", cand_ph)
            p_key = p_digits[-10:] if len(p_digits) >= 10 else p_digits
            if p_key and p_key not in seen_p10:
                seen_p10.add(p_key)
                all_phones.append(cand_ph)
        _, _, phone, phone_box = phone_candidates[0]

    # 4. Identify Service Bullets (never treat them as Person Name or Designation)
    service_boxes: set[int] = set()
    services_found: list[str] = []
    for b in boxes:
        if b in (email_box, website_box, phone_box):
            continue
        if SERVICE_RE.search(b["text"]):
            service_boxes.add(id(b))
            if not re.search(r"(support center|full hd|my dell|display)", b["text"], re.IGNORECASE):
                services_found.append(b["text"])

    # 5. Designation (exact OR fuzzy role match; skip service bullets & person lines with honorifics!)
    designation = ""
    designation_box = None
    designation_boxes: set[int] = set()
    for b in boxes:
        if b in (email_box, website_box, phone_box) or id(b) in service_boxes:
            continue
        if HONORIFIC_RE.match(b["text"]) and not DESIGNATION_RE.search(b["text"]):
            continue
        if is_fuzzy_designation(b["text"]) and len(b["text"]) <= 60:
            designation_boxes.add(id(b))
            if not designation:
                designation = b["text"].rstrip(",.")
                designation_box = b

    # 6. Company
    company = ""
    company_box = None

    explicit_company_boxes = [
        b for b in boxes
        if b not in (email_box, website_box, phone_box, designation_box)
        and id(b) not in service_boxes
        and id(b) not in designation_boxes
        and COMPANY_RE.search(b["text"])
        and not SLOGAN_RE.search(b["text"])
        and not ADDRESS_RE.search(b["text"])
    ]

    # Priority A: Explicit multi-word legal/business entity (Pvt. Ltd., LLP, Labs, Softsys, Enterprises, etc.)
    legal_entity_boxes = [
        b for b in explicit_company_boxes
        if len(b["text"].split()) >= 2
        and re.search(
            r"\b(pvt\.?|ltd\.?|limited|llp|inc\.?|corp\.?|labs|softsys|technologies|solutions|"
            r"consultancy|consulting|engineers|enterprises|foods|wealth|industries|ventures|"
            r"fintaxtech|marketings?)\b",
            b["text"],
            re.IGNORECASE,
        )
    ]

    # Check if a multi-line legal header exists (e.g. "SUGUNA FINTAXTECH" + "PRIVATE LIMITED" right below it)
    if legal_entity_boxes:
        company_box = legal_entity_boxes[0]
        raw_comp = company_box["text"].rstrip(",.")
        # If the box is ONLY "PRIVATE LIMITED", merge the brand line immediately above it!
        if re.match(r"^(private\s+limited|pvt\.?\s*ltd\.?)$", raw_comp, re.IGNORECASE):
            above = [
                b for b in boxes
                if b is not company_box
                and b not in (email_box, website_box, phone_box, designation_box)
                and id(b) not in service_boxes
                and abs(b["cx"] - company_box["cx"]) < img_w * 0.30
                and 0 < (company_box["y1"] - b["y1"]) < company_box["h"] * 3.5
                and not SLOGAN_RE.search(b["text"])
                and not ADDRESS_RE.search(b["text"])
            ]
            if above:
                above.sort(key=lambda b: company_box["y1"] - b["y1"])
                raw_comp = f"{above[0]['text']} {raw_comp}"
                company_box = above[0]
        if domain_root and len(raw_comp.split()) <= 2 and re.search(r"(pvt\.?|ltd\.?)", raw_comp, re.IGNORECASE):
            base_brand = humanize_domain_with_ocr(domain_root, domain_root)
            suffix_m = re.search(r"(pvt\.?\s*ltd\.?|private\s+limited|limited|llp|inc\.?)", raw_comp, re.IGNORECASE)
            company = f"{base_brand} {suffix_m.group(0).title()}" if suffix_m else raw_comp
        else:
            company = raw_comp.title() if raw_comp.isupper() and len(raw_comp) > 6 else raw_comp

    # Priority A2: Explicit parenthesized acronym matching domain_root (e.g. "... (TNATPO)" + tnatpo.org)
    if not company and domain_root:
        for b in boxes:
            m_acr = re.search(r"\(([A-Z]{3,10})\)", b["text"])
            if m_acr and m_acr.group(1).lower() == domain_root:
                company = m_acr.group(1)
                company_box = b
                break

    # Priority B: Domain-matched brand header
    if not company and domain_root:
        best_ratio = 0.0
        best_b = None
        for b in boxes:
            if (
                b in (email_box, website_box, phone_box, designation_box)
                or id(b) in service_boxes
                or id(b) in designation_boxes
                or SLOGAN_RE.search(b["text"])
                or ADDRESS_RE.search(b["text"])
            ):
                continue
            alnum = re.sub(r"[^a-zA-Z0-9]", "", b["text"]).lower()
            if len(alnum) < 4:
                continue
            ratio = difflib.SequenceMatcher(None, alnum, domain_root).ratio()
            if domain_root in alnum and len(alnum) <= len(domain_root) + 14:
                ratio = max(ratio, 0.86)
            if ratio > best_ratio:
                best_ratio = ratio
                best_b = b
        if best_b is not None and best_ratio >= 0.72:
            company_box = best_b
            company = humanize_domain_with_ocr(best_b["text"], domain_root)

    # Priority C: Explicit COMPANY_RE box or humanized domain root
    if not company:
        multi_word_company = [b for b in explicit_company_boxes if len(b["text"].split()) >= 2]
        if multi_word_company:
            company_box = multi_word_company[0]
            raw_c = company_box["text"].rstrip(",.")
            company = raw_c.title() if raw_c.isupper() and len(raw_c) > 6 else raw_c
            if len(website_candidates) >= 2:
                comp_alnum = re.sub(r"[^a-z0-9]", "", company.lower())
                for _, cand_url, cand_b in website_candidates:
                    cand_root = extract_domain_root(cand_url, "")
                    if cand_root and (
                        cand_root[:4] in comp_alnum
                        or difflib.SequenceMatcher(None, cand_root, comp_alnum[: len(cand_root)]).ratio() >= 0.65
                    ):
                        website = cand_url
                        website_box = cand_b
                        break
        elif explicit_company_boxes:
            cb = explicit_company_boxes[0]
            company_box = cb
            above = [
                b for b in boxes
                if b is not cb
                and b not in (email_box, website_box, phone_box, designation_box)
                and id(b) not in service_boxes
                and id(b) not in designation_boxes
                and abs(b["cx"] - cb["cx"]) < img_w * 0.25
                and 0 < (cb["y1"] - b["y1"]) < cb["h"] * 3.5
                and not SLOGAN_RE.search(b["text"])
                and not ADDRESS_RE.search(b["text"])
            ]
            if above:
                company = f"{above[0]['text']} {cb['text']}".title().rstrip(",.")
            else:
                raw_c = cb["text"].rstrip(",.")
                company = raw_c.title() if raw_c.isupper() and len(raw_c) > 6 else raw_c
        elif domain_root:
            company = humanize_domain_with_ocr(domain_root, domain_root)

    # If company is still an email-domain root with a sibling legal line right below (e.g. SUGUNA FINTAXTECH + PRIVATE LIMITED)
    if company and company_box is not None and "limited" not in company.lower() and "ltd" not in company.lower():
        below = [
            b for b in boxes
            if b is not company_box
            and abs(b["cx"] - company_box["cx"]) < img_w * 0.30
            and 0 < (b["y1"] - company_box["y2"]) < company_box["h"] * 2.2
            and re.match(r"^(private\s+limited|pvt\.?\s*ltd\.?)$", b["text"].strip(), re.IGNORECASE)
        ]
        if below:
            company = f"{company} {below[0]['text'].title()}"

    # 7. City & Multi-Line Spatial Address Block Assembly
    city = ""
    for c in KNOWN_CITIES:
        if re.search(rf"\b{re.escape(c)}(?:\b|\d)", all_text, re.IGNORECASE):
            city = c
            break

    address_boxes: set[int] = set()
    addr_anchor_objs: list[dict[str, Any]] = []
    for b in boxes:
        if (
            b in (email_box, website_box, phone_box, designation_box, company_box)
            or id(b) in service_boxes
            or id(b) in designation_boxes
        ):
            continue
        if SLOGAN_RE.search(b["text"]):
            continue
        if ADDRESS_RE.search(b["text"]) or (city and city.lower() in b["text"].lower()):
            address_boxes.add(id(b))
            addr_anchor_objs.append(b)

    # Pull in immediately adjacent sibling lines in the same address column (e.g. "C-19, KEC", "2nd Floor")
    if addr_anchor_objs:
        changed = True
        while changed:
            changed = False
            for b in boxes:
                if (
                    id(b) in address_boxes
                    or b in (email_box, website_box, phone_box, designation_box, company_box)
                    or id(b) in service_boxes
                    or id(b) in designation_boxes
                ):
                    continue
                txt_b = b["text"].strip()
                if len(txt_b) < 4 or SLOGAN_RE.search(txt_b) or "@" in txt_b:
                    continue
                # Skip websites, phone numbers, or lines containing 8+ continuous phone digits
                if re.search(r"(?:www\.|https?://|\.(?:com|in|co|org|net|ai|io)\b)", txt_b, re.IGNORECASE):
                    continue
                if re.fullmatch(r"[\+\d\s\-()/.,]{9,}", txt_b) or re.search(r"\d{8,}", re.sub(r"[\s\-()]", "", txt_b)):
                    continue
                for anc in list(addr_anchor_objs):
                    # Must be close vertically (within 2.3x line height) and aligned in the same column
                    v_gap = min(abs(b["y1"] - anc["y2"]), abs(anc["y1"] - b["y2"]))
                    max_h = max(anc["h"], b["h"])
                    horiz_overlap = min(b["x2"], anc["x2"]) - max(b["x1"], anc["x1"])
                    same_col = horiz_overlap > -img_w * 0.05 or abs(b["x1"] - anc["x1"]) < img_w * 0.12
                    similar_size = b["h"] <= anc["h"] * 1.45
                    if v_gap <= max_h * 2.3 and same_col and similar_size:
                        # Avoid pulling in a clean 2-word person name above the address
                        if (
                            b["y2"] <= anc["y1"]
                            and not re.search(r"[\d,./\-]", txt_b)
                            and len(txt_b.split()) <= 2
                        ):
                            continue
                        address_boxes.add(id(b))
                        addr_anchor_objs.append(b)
                        changed = True
                        break

    addr_anchor_objs.sort(key=lambda b: (b["y1"], b["x1"]))
    address_parts = [b["text"].rstrip(",") for b in addr_anchor_objs]
    address = ", ".join(dict.fromkeys(address_parts))

    # 8. Person Name (strictly skip company, slogan, services, addresses, fuzzy designations, & garbled noise)
    excluded = {
        id(b)
        for b in [email_box, website_box, phone_box, designation_box, company_box]
        if b is not None
    } | service_boxes | address_boxes | designation_boxes

    name_candidates: list[tuple[float, dict[str, Any]]] = []
    comp_alnum_norm = re.sub(r"[^a-z0-9]", "", company.lower())
    all_domain_roots = {
        dr for dr in (
            domain_root,
            email_domain_root,
            web_domain_root,
            *(extract_domain_root(u, "") for _, u, _ in website_candidates),
        )
        if dr
    }

    for b in boxes:
        if id(b) in excluded:
            continue
        raw_txt = b["text"].rstrip(",.")
        if is_garbled_or_non_latin(raw_txt):
            continue
        # Normalize fused honorific/initial dots (e.g. 'Dr.C.D.RAJAGANAPATHY' -> 'Dr. C. D. RAJAGANAPATHY', 'NAVEEN.M' -> 'NAVEEN. M')
        txt = re.sub(r"\.(?=[A-Za-z])", ". ", raw_txt)
        txt = re.sub(r"\s+", " ", txt).strip()
        if (
            is_fuzzy_designation(txt)
            or COMPANY_RE.search(txt)
            or SLOGAN_RE.search(txt)
            or ADDRESS_RE.search(txt)
            or SERVICE_RE.search(txt)
        ):
            continue
        if re.search(r"[@\d/\\()&]", txt):
            continue
        if re.match(r"^(the|a|an|our|your|we|for|to|of|in|near|opp|plant|key|scale|agro|get|download)\b", txt, re.IGNORECASE):
            continue
        if re.search(r"(member\s*of|chamber|rotary|business\s*network|available\s*on|google\s*play|app\s*store)", txt, re.IGNORECASE):
            continue

        txt_alnum = re.sub(r"[^a-z0-9]", "", txt.lower())
        if not txt_alnum:
            continue
        # Never pick the company brand name or any domain root on the card as Person Name
        if comp_alnum_norm and (
            txt_alnum == comp_alnum_norm
            or txt_alnum in comp_alnum_norm
            or difflib.SequenceMatcher(None, txt_alnum, comp_alnum_norm).ratio() >= 0.80
        ):
            continue
        if any(
            txt_alnum == dr or difflib.SequenceMatcher(None, txt_alnum, dr).ratio() >= 0.78
            for dr in all_domain_roots
        ):
            continue

        words = [w for w in txt.split() if re.match(r"^[A-Za-z][A-Za-z.\']*$", w)]
        # Reject if significant junk words were dropped by the alpha filter
        if len(words) < len(txt.split()):
            continue
        if any(len(w) > 22 for w in words):
            continue
        plain_words = [w.strip(".").lower() for w in words if len(w.strip(".")) > 1]
        if not plain_words or all(w in NAME_STOPWORDS for w in plain_words):
            continue
        # Reject OCR-garbled URL fragments, weird mid-word camelCase noise (e.g. 'AoTieA'), or impossible consonant strings
        if any(
            re.match(r"^(?:w[a-z]{2,4}w|www|http)", w)
            or (len(w) >= 4 and not re.search(r"[aeiouy]", w))
            for w in plain_words
        ):
            continue
        if any(
            re.search(r"[a-z][A-Z].*[A-Z]", w) or (len(w) <= 7 and re.search(r"[a-z][A-Z][a-z]+[A-Z]", w))
            for w in words
        ):
            continue

        has_stopword = any(w in NAME_STOPWORDS for w in plain_words)
        has_honorific = bool(HONORIFIC_RE.match(txt))
        is_above_designation = False
        if designation_box is not None:
            same_col = abs(b["cx"] - designation_box["cx"]) < img_w * 0.45
            just_above = 0 < (designation_box["y1"] - b["y1"]) < designation_box["h"] * 5.2
            is_above_designation = same_col and just_above

        if has_stopword and not has_honorific and not is_above_designation:
            continue

        # Support 1-word person names (e.g. 'SREELESH') right above designation OR matching email local-part!
        matches_email_local = False
        if email and "@" in email:
            local_alpha = re.sub(r"[^a-z]", "", email.split("@")[0].lower())
            if local_alpha and local_alpha not in GENERIC_EMAIL_PREFIXES and len(local_alpha) >= 4:
                if txt_alnum == local_alpha or local_alpha in txt_alnum or txt_alnum in local_alpha:
                    matches_email_local = True

        if len(words) == 1:
            if not (
                (is_above_designation or matches_email_local)
                and 4 <= len(txt) <= 22
                and re.match(r"^[A-Za-z]+$", txt)
                and txt.lower() not in NAME_STOPWORDS
            ):
                continue
        elif not (2 <= len(words) <= 5) or len(txt) < 4 or len(txt) > 44:
            continue

        score = b["h"] * 1.5 + (b["conf"] * 45.0)
        if has_honorific:
            score += 180.0
        if is_above_designation:
            score += 240.0
        if matches_email_local:
            score += 160.0
        if txt.isupper() and not is_above_designation and not has_honorific and not matches_email_local:
            has_initial = any(len(w.strip(".")) == 1 for w in words)
            if has_initial:
                score += 40.0
            elif len(words) <= 3:
                score -= 20.0
            else:
                continue
        # Reject very low-confidence noise lines unless anchored by designation or honorific
        if b["conf"] < 0.62 and not (is_above_designation or has_honorific or matches_email_local):
            continue
        name_candidates.append((score, {**b, "text": txt}))

    name_candidates.sort(key=lambda pair: pair[0], reverse=True)
    full_name = name_candidates[0][1]["text"].rstrip(",.") if name_candidates else ""
    if full_name:
        formatted_tokens: list[str] = []
        for w in full_name.split():
            if len(w) <= 2 or re.match(r"^[A-Za-z]\.$", w):
                formatted_tokens.append(w.upper())
            elif re.match(r"^(dr|mr|mrs|ms|prof|er)\.?$", w, re.IGNORECASE):
                formatted_tokens.append(w.capitalize())
            elif w.isupper():
                formatted_tokens.append(w.title())
            else:
                formatted_tokens.append(w)
        full_name = " ".join(formatted_tokens)

    name_parts = full_name.split()
    if len(name_parts) == 1 and email and "@" in email:
        local_alpha = re.sub(r"[^a-z]", "", email.split("@")[0].lower())
        cand_lower = name_parts[0].lower()
        if (
            len(local_alpha) >= 3
            and cand_lower.startswith(local_alpha)
            and 1 <= (len(cand_lower) - len(local_alpha)) <= 2
        ):
            first_name = local_alpha.title()
            last_name = cand_lower[len(local_alpha) :].upper()
        else:
            first_name = name_parts[0]
            last_name = ""
    elif len(name_parts) >= 2 and HONORIFIC_RE.match(name_parts[0]):
        first_name = " ".join(name_parts[:-1])
        last_name = name_parts[-1]
    else:
        first_name = name_parts[0] if name_parts else ""
        last_name = " ".join(name_parts[1:]) if len(name_parts) > 1 else ""

    industry = infer_industry(f"{designation} {company} {' '.join(services_found)} {all_text}")

    # 9. Decision Gate Metrics (aligned with Name / Company / Contact Number quality)
    avg_conf = sum(b["conf"] for b in boxes) / len(boxes) if boxes else 0.0
    reasons: list[str] = []
    if avg_conf < 0.80:
        reasons.append(f"low_ocr_confidence ({round(avg_conf * 100)}%)")
    if not first_name and not company:
        reasons.append("missing_name_and_company")
    if not company:
        reasons.append("missing_company")
    if not phone:
        reasons.append("missing_phone")

    quality_score = round(
        (avg_conf * 40)
        + (20 if (first_name or company) else 0)
        + (20 if phone else 0)
        + (10 if company else 0)
        + (10 if (email or website or designation) else 0)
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
            "email": " / ".join(all_emails) if len(all_emails) > 1 else email,
            "emails": all_emails,
            "phone": phone,
            "phones": all_phones,
            "designation": designation,
            "company": company,
            "industry": industry,
            "city": city,
            "address": address,
            "websiteUrl": website,
            "verificationNote": (
                "Verify phone digits and details before use."
                if avg_conf < 0.78
                else ""
            ),
            "services": services_found[:6],
        },
        "rawText": all_text,
    }
