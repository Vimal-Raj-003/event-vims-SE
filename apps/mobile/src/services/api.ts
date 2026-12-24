import AsyncStorage from "@react-native-async-storage/async-storage";

const DEFAULT_API_BASE = "https://se.vimsenterprise.com/api/v1";
const API_URL_KEY = "vims:mobile:apiUrl";
const SESSION_KEY = "vims:mobile:session";

export interface MobileSession {
  accessToken: string;
  refreshToken: string;
  eventId: string;
  eventName: string;
  user: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    designation?: string;
    company?: string;
    industry?: string;
    city?: string;
    completeness: number;
  };
  connectionsSentCount: number;
}

export interface CardFields {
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

export interface OcrScanResponse {
  source: "ocr" | "ai_fallback";
  confidence: number;
  qualityScore: number;
  fields: CardFields;
}

export interface PreviewAttendee {
  id: string;
  name: string;
  designation: string;
  company: string;
  industry: string;
  city: string;
  completeness: number;
  isTopRated: boolean;
}

export async function getApiBaseUrl(): Promise<string> {
  const saved = await AsyncStorage.getItem(API_URL_KEY);
  return saved?.trim() || DEFAULT_API_BASE;
}

export async function setApiBaseUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(API_URL_KEY, url.trim().replace(/\/+$/, ""));
}

export async function getSession(): Promise<MobileSession | null> {
  const raw = await AsyncStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MobileSession;
  } catch {
    return null;
  }
}

export async function saveSession(session: MobileSession): Promise<void> {
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export async function clearSession(): Promise<void> {
  await AsyncStorage.removeItem(SESSION_KEY);
}

export async function scanVisitingCard(imageUri: string): Promise<OcrScanResponse> {
  const baseUrl = await getApiBaseUrl();
  const formData = new FormData();
  formData.append("image", {
    uri: imageUri,
    name: "visiting-card.jpg",
    type: "image/jpeg",
  } as unknown as Blob);

  const res = await fetch(`${baseUrl}/ocr/scan-card`, {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    throw new Error(`OCR scan failed (${res.status})`);
  }
  return (await res.json()) as OcrScanResponse;
}

export async function fetchPreviewAttendees(
  eventId: string,
  category?: string,
  search?: string,
): Promise<PreviewAttendee[]> {
  const baseUrl = await getApiBaseUrl();
  const params = new URLSearchParams();
  if (category && category !== "All") params.set("category", category);
  if (search?.trim()) params.set("search", search.trim());

  const res = await fetch(
    `${baseUrl}/public/events/${encodeURIComponent(eventId)}/preview-attendees?${params.toString()}`,
  );
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) ? (data as PreviewAttendee[]) : [];
}

export async function quickOnboardAttendee(payload: {
  eventId: string;
  email: string;
  firstName: string;
  lastName?: string;
  phone?: string;
  designation?: string;
  company?: string;
  industry?: string;
  businessType?: string;
  city?: string;
  address?: string;
  websiteUrl?: string;
  targetCategory?: string;
  connectToAllCategory?: boolean;
  selectedAttendeeIds?: string[];
}): Promise<{
  accessToken: string;
  refreshToken: string;
  connectionsSentCount: number;
  user: { id: string; email: string; name: string; eventId: string };
}> {
  const baseUrl = await getApiBaseUrl();
  const res = await fetch(`${baseUrl}/auth/attendee/quick-onboard`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    const msg = Array.isArray(data?.message) ? data.message[0] : data?.message;
    throw new Error(msg || "Registration failed");
  }
  return data;
}
