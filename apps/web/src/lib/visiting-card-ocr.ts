export interface ParsedCardFields {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  designation: string;
  company: string;
  industry: string;
  city: string;
  address: string;
  websiteUrl: string;
}

export interface OcrScanResult {
  fields: ParsedCardFields;
  rawText: string;
  confidence: number;
}

const DESIGNATION_KEYWORDS =
  /\b(ceo|cto|cfo|coo|founder|co-founder|director|manager|developer|engineer|architect|designer|consultant|executive|lead|head|vp|vice president|president|partner|specialist|analyst|coordinator|officer|creator|marketer|sales|marketing|hr|admin|owner|proprietor)\b/i;

const COMPANY_KEYWORDS =
  /\b(pvt|ltd|limited|llp|inc|corp|corporation|technologies|technology|tech|solutions|systems|services|enterprise|enterprises|studio|studios|labs|group|industries|logistics|consulting|agency|media|digital|soft|software|networks|ventures|global|india)\b/i;

const ADDRESS_KEYWORDS =
  /\b(road|rd|street|st|avenue|ave|lane|floor|flr|nagar|colony|layout|cross|main|phase|sector|block|tower|plaza|complex|park|building|bldg|pin|\d{6})\b/i;

const KNOWN_CITIES = [
  "Chennai",
  "Bengaluru",
  "Bangalore",
  "Mumbai",
  "Delhi",
  "New Delhi",
  "Hyderabad",
  "Pune",
  "Kolkata",
  "Coimbatore",
  "Madurai",
  "Trichy",
  "Salem",
  "Kochi",
  "Ahmedabad",
  "Jaipur",
  "Noida",
  "Gurugram",
  "Gurgaon",
  "Singapore",
  "Dubai",
  "London",
];

function inferIndustry(text: string): string {
  const t = text.toLowerCase();
  if (/(software|developer|engineer|tech|saas|cloud|ai|it |cyber|data|web|app)/.test(t)) return "Software";
  if (/(logistic|freight|cargo|supply chain|transport|shipping|warehouse)/.test(t)) return "Logistics";
  if (/(content|creator|media|youtube|video|podcast|influencer|studio|creative)/.test(t)) return "Content Creator";
  if (/(sales|business dev|bdm|account exec|revenue|growth)/.test(t)) return "Sales & Executive";
  if (/(finance|bank|invest|audit|ca |tax|fintech|wealth)/.test(t)) return "Finance";
  if (/(health|medical|pharma|hospital|clinic|doctor|biotech)/.test(t)) return "Healthcare";
  if (/(manufactur|factory|textile|auto|industrial|machinery)/.test(t)) return "Manufacturing";
  if (/(market|brand|seo|advertis|pr |digital)/.test(t)) return "Marketing";
  if (/(consult|advis|strategy|legal|law)/.test(t)) return "Consulting";
  return "";
}

export function parseVisitingCardText(rawText: string): ParsedCardFields {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/[|•·]+/g, " ").replace(/\s+/g, " ").trim())
    .filter((l) => l.length >= 2);

  // Email
  const emailMatch = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const email = emailMatch ? emailMatch[0].toLowerCase() : "";

  // Website (avoid matching email domain)
  const textWithoutEmail = email ? rawText.replace(email, " ") : rawText;
  const webMatch = textWithoutEmail.match(
    /(?:https?:\/\/)?(?:www\.)?[a-zA-Z0-9-]+\.(?:com|in|io|co|org|net|ai|dev|co\.in)(?:\/[^\s]*)?/i,
  );
  const websiteUrl = webMatch
    ? webMatch[0].startsWith("http")
      ? webMatch[0]
      : `https://${webMatch[0]}`
    : "";

  // Phone (prefer Indian/international mobile patterns)
  const phoneMatches = rawText.match(/(?:\+?\d[\d\s\-()]{8,16}\d)/g) ?? [];
  const bestPhone =
    phoneMatches
      .map((p) => p.replace(/[^\d+]/g, ""))
      .find((digits) => digits.replace(/\+/g, "").length >= 10 && digits.replace(/\+/g, "").length <= 13) ?? "";

  // Designation
  const designationLine =
    lines.find(
      (l) =>
        DESIGNATION_KEYWORDS.test(l) &&
        !l.includes("@") &&
        !/\d{6,}/.test(l) &&
        l.length <= 60,
    ) ?? "";

  // Company
  const companyLine =
    lines.find(
      (l) =>
        COMPANY_KEYWORDS.test(l) &&
        l !== designationLine &&
        !l.includes("@") &&
        !/https?:\/\//i.test(l) &&
        l.length <= 70,
    ) ?? "";

  // City
  const city = KNOWN_CITIES.find((c) => new RegExp(`\\b${c}\\b`, "i").test(rawText)) ?? "";

  // Address
  const addressLines = lines.filter(
    (l) =>
      ADDRESS_KEYWORDS.test(l) &&
      !l.includes("@") &&
      l !== companyLine &&
      l !== designationLine,
  );
  const address = addressLines.slice(0, 2).join(", ");

  // Person name: clean alpha line (2-4 words) that isn't email/web/phone/company/designation/address
  const nameCandidate =
    lines.find((l) => {
      if (l === designationLine || l === companyLine) return false;
      if (l.includes("@") || /www\.|http/i.test(l) || /\d/.test(l)) return false;
      if (ADDRESS_KEYWORDS.test(l)) return false;
      const words = l.split(" ").filter((w) => /^[a-zA-Z.]+$/.test(w));
      return words.length >= 1 && words.length <= 4 && l.length >= 3 && l.length <= 40;
    }) ?? "";

  const nameParts = nameCandidate.split(" ").filter(Boolean);
  const firstName = nameParts[0] ?? "";
  const lastName = nameParts.slice(1).join(" ");

  const industry = inferIndustry(`${designationLine} ${companyLine} ${rawText}`);

  return {
    firstName,
    lastName,
    email,
    phone: bestPhone,
    designation: designationLine,
    company: companyLine,
    industry,
    city,
    address,
    websiteUrl,
  };
}

export async function scanVisitingCardImage(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<OcrScanResult> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, {
    logger: (m: { status?: string; progress?: number }) => {
      if (m.status === "recognizing text" && typeof m.progress === "number") {
        onProgress?.(Math.min(99, Math.round(25 + m.progress * 74)));
      } else if (m.status === "loading tesseract core" || m.status === "loading language traineddata") {
        onProgress?.(15);
      }
    },
  });

  try {
    const {
      data: { text, confidence },
    } = await worker.recognize(file);
    onProgress?.(100);
    return {
      fields: parseVisitingCardText(text),
      rawText: text,
      confidence: Math.round(confidence),
    };
  } finally {
    await worker.terminate();
  }
}
