"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { apiClient, setStoredTokens } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { scanVisitingCardImage, type ParsedCardFields } from "@/lib/visiting-card-ocr";
import { VisitingCardScanner } from "@/components/auth/VisitingCardScanner";

const CATEGORIES = [
  "Software",
  "Logistics",
  "Content Creator",
  "Sales & Executive",
  "Marketing",
  "Finance",
  "Healthcare",
  "Manufacturing",
  "Consulting",
  "Other",
];

type Step = "choose" | "form" | "connect";

interface PreviewAttendee {
  id: string;
  name: string;
  designation: string;
  company: string;
  industry: string;
  city: string;
  completeness: number;
  isTopRated: boolean;
}

function AttendeeRegisterContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  const setProfileCompleted = useAuthStore((s) => s.setProfileCompleted);

  const eventId = searchParams.get("eventId") ?? "";
  const eventName = searchParams.get("eventName") ?? "this event";

  const [step, setStep] = useState<Step>("choose");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanConfidence, setScanConfidence] = useState<number | null>(null);
  const [scanSource, setScanSource] = useState<"ocr" | "ai_fallback" | null>(null);
  const [cardPreviewUrl, setCardPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [profileMode, setProfileMode] = useState<"Business" | "Personal">("Business");
  const [form, setForm] = useState<ParsedCardFields>({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    designation: "",
    company: "",
    industry: "Software",
    city: "",
    address: "",
    websiteUrl: "",
  });

  // Step 3: "Who do you want to connect with?"
  const [targetCategory, setTargetCategory] = useState("Software");
  const [connectToAll, setConnectToAll] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [previewList, setPreviewList] = useState<PreviewAttendee[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const completeness = useMemo(() => {
    const checks = [
      form.firstName,
      form.lastName,
      form.email,
      form.phone,
      form.designation,
      form.company,
      form.industry,
      form.city,
      form.address || form.websiteUrl,
    ];
    const filled = checks.filter((v) => v.trim().length > 0).length;
    return Math.round((filled / checks.length) * 100);
  }, [form]);

  // Fetch event-scoped Top Rated / searchable attendees when Connect-to-all is unchecked
  useEffect(() => {
    if (step !== "connect" || connectToAll || !eventId) return;
    let active = true;
    setLoadingPreview(true);
    const params = new URLSearchParams();
    if (targetCategory) params.set("category", targetCategory);
    if (searchQuery.trim()) params.set("search", searchQuery.trim());

    apiClient
      .get<PreviewAttendee[]>(`/public/events/${eventId}/preview-attendees?${params.toString()}`)
      .then(({ data }) => {
        if (active) setPreviewList(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (active) setPreviewList([]);
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });

    return () => {
      active = false;
    };
  }, [step, connectToAll, eventId, targetCategory, searchQuery]);

  async function handleCardFile(file: File | undefined) {
    if (!file) return;
    setScannerOpen(false);
    setError("");
    setScanning(true);
    setScanProgress(20);
    setCardPreviewUrl(URL.createObjectURL(file));

    try {
      // Primary: Backend RapidOCR + OpenCV + Card Knowledge Engine (with automatic AI fallback if OCR fails)
      const formData = new FormData();
      formData.append("image", file);
      setScanProgress(55);

      const { data } = await apiClient.post<{
        source: "ocr" | "ai_fallback";
        confidence: number;
        fields: ParsedCardFields;
      }>("/ocr/scan-card", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 35_000,
      });

      setScanProgress(100);
      setScanConfidence(data.confidence);
      setScanSource(data.source);
      setForm((prev) => ({
        firstName: data.fields.firstName || prev.firstName,
        lastName: data.fields.lastName || prev.lastName,
        email: data.fields.email || prev.email,
        phone: data.fields.phone || prev.phone,
        designation: data.fields.designation || prev.designation,
        company: data.fields.company || prev.company,
        industry: data.fields.industry || prev.industry || "Software",
        city: data.fields.city || prev.city,
        address: data.fields.address || prev.address,
        websiteUrl: data.fields.websiteUrl || prev.websiteUrl,
      }));
      if (data.fields.industry) {
        setTargetCategory(data.fields.industry);
      }
      setStep("form");
    } catch {
      // Secondary fallback: Browser OCR if backend OCR is unreachable
      try {
        const result = await scanVisitingCardImage(file, setScanProgress);
        setScanConfidence(result.confidence);
        setScanSource("ocr");
        setForm((prev) => ({
          firstName: result.fields.firstName || prev.firstName,
          lastName: result.fields.lastName || prev.lastName,
          email: result.fields.email || prev.email,
          phone: result.fields.phone || prev.phone,
          designation: result.fields.designation || prev.designation,
          company: result.fields.company || prev.company,
          industry: result.fields.industry || prev.industry || "Software",
          city: result.fields.city || prev.city,
          address: result.fields.address || prev.address,
          websiteUrl: result.fields.websiteUrl || prev.websiteUrl,
        }));
        if (result.fields.industry) {
          setTargetCategory(result.fields.industry);
        }
        setStep("form");
      } catch {
        setError("Could not read the visiting card clearly. You can fill the form manually below.");
        setStep("form");
      }
    } finally {
      setScanning(false);
    }
  }

  function handleFormNext(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.firstName.trim() || !form.email.trim()) {
      setError("Please enter your name and email address.");
      return;
    }
    setStep("connect");
  }

  function toggleAttendee(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleCompleteJoin() {
    setError("");
    setSubmitting(true);

    // Frontend design preview mode (no backend required for demo-event-2026)
    if (eventId === "demo-event-2026") {
      const fullName = `${form.firstName.trim()} ${form.lastName.trim()}`.trim() || "Deeksha Prakash";
      const demoUser = {
        id: "demo-attendee-1",
        email: form.email.trim() || "deeksha.prakash@vims.events",
        name: fullName,
        role: "attendee" as const,
        eventId: "demo-event-2026",
      };
      try {
        const profileObj = {
          id: `demo-att-${Date.now()}`,
          firstName: form.firstName.trim() || "Deeksha",
          lastName: form.lastName.trim() || "Prakash",
          email: demoUser.email,
          phone: form.phone.trim() || "+91 98401 23456",
          designation: form.designation.trim() || "Product Design Lead",
          company: form.company.trim() || "VIMS Enterprise Solutions",
          industry: form.industry.trim() || "Software",
          businessType: profileMode,
          city: form.city.trim() || "Bengaluru",
          event: { id: "demo-event-2026", name: eventName },
          profileCompleted: true,
          registeredAt: new Date().toISOString(),
          isPaused: false,
          role: "ATTENDEE",
        };
        localStorage.setItem("vims:demo_profile", JSON.stringify(profileObj));

        // Also push to Organiser's demo attendee list so Organiser sees every registered person immediately
        const existingRaw = localStorage.getItem("vims:demo_event_attendees");
        const existing = existingRaw ? (JSON.parse(existingRaw) as unknown[]) : [];
        localStorage.setItem(
          "vims:demo_event_attendees",
          JSON.stringify([profileObj, ...existing.slice(0, 49)]),
        );
      } catch {
        // ignore storage errors
      }
      setStoredTokens({ accessToken: "demo-access-token", refreshToken: "demo-refresh-token" });
      login(demoUser, "demo-access-token", "demo-refresh-token");
      setProfileCompleted(true);
      setSubmitting(false);
      router.replace("/home");
      return;
    }

    try {
      const { data } = await apiClient.post<{
        accessToken: string;
        refreshToken: string;
        connectionsSentCount: number;
        user: {
          id: string;
          email: string;
          name: string;
          role: "attendee";
          eventId: string;
          profileCompleted: boolean;
        };
      }>("/auth/attendee/quick-onboard", {
        eventId,
        email: form.email.trim(),
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim(),
        designation: form.designation.trim(),
        company: form.company.trim(),
        industry: form.industry.trim(),
        businessType: profileMode,
        city: form.city.trim(),
        address: form.address.trim(),
        websiteUrl: form.websiteUrl.trim(),
        targetCategory: connectToAll ? "ALL" : targetCategory,
        connectToAllCategory: connectToAll,
        selectedAttendeeIds: connectToAll ? [] : selectedIds,
      });

      setStoredTokens({ accessToken: data.accessToken, refreshToken: data.refreshToken });
      login(
        {
          id: data.user.id,
          email: data.user.email,
          name: data.user.name,
          role: "attendee",
          eventId: data.user.eventId,
        },
        data.accessToken,
        data.refreshToken,
      );
      setProfileCompleted(true);
      router.replace("/home");
    } catch (err: unknown) {
      const axiosErr = err as {
        code?: string;
        response?: { data?: { message?: string | string[] } };
      };
      if (axiosErr.code === "ERR_NETWORK" || axiosErr.code === "ECONNREFUSED") {
        setError("Cannot connect to the server. Please ensure the API is running.");
      } else {
        const msg = axiosErr.response?.data?.message;
        const fallback = "Could not complete registration. Please try again.";
        setError(Array.isArray(msg) ? (msg[0] ?? fallback) : (msg ?? fallback));
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!eventId) {
    return (
      <div className="w-full max-w-md space-y-4 text-center">
        <h1 className="text-2xl font-bold text-foreground">Scan Event QR Code</h1>
        <p className="text-sm text-muted-foreground">
          Please scan the unique event QR code provided by your organiser to join this event community.
        </p>
        <Link
          href="/auth/attendee/login"
          className="inline-block rounded-2xl bg-primary px-6 py-3 text-sm font-bold text-white"
        >
          Go to Attendee Login
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md space-y-5">
      {/* Live Google-Lens style visiting card camera modal */}
      {scannerOpen && (
        <VisitingCardScanner
          onCapture={(file) => handleCardFile(file)}
          onCancel={() => setScannerOpen(false)}
          onFallbackUpload={() => {
            setScannerOpen(false);
            galleryInputRef.current?.click();
          }}
        />
      )}

      {/* Event badge — Editorial Midnight Navy */}
      <div className="rounded-3xl vims-navy-card border border-[#E6DEC8]/25 px-5 py-4 text-white shadow-lg shadow-[#0A1628]/15 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C69B6D]">
            Registering For
          </p>
          <p className="mt-0.5 text-base font-extrabold text-white leading-snug truncate">
            {eventName}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-[#E6DEC8] px-3 py-1 text-[11px] font-extrabold text-[#0A1628]">
          Step {step === "choose" ? 1 : step === "form" ? 2 : 3} / 3
        </span>
      </div>

      {/* Hidden camera & gallery inputs (back camera via capture="environment") */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => handleCardFile(e.target.files?.[0])}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleCardFile(e.target.files?.[0])}
      />

      {error && (
        <div className="rounded-2xl border border-[#BE123C]/25 bg-[#BE123C]/5 px-4 py-3 text-sm font-medium text-[#BE123C]">
          {error}
        </div>
      )}

      {/* ── STEP 1: CHOOSE SCAN VISITING CARD OR FORM FILL ────────────── */}
      {step === "choose" && (
        <div className="space-y-4">
          <div>
            <h1 className="text-2xl font-extrabold text-[#0A1628] tracking-tight">
              How would you like to join?
            </h1>
            <p className="mt-1 text-sm text-[#0E1F3D]/65">
              Scan your visiting card to auto-fill with OCR, or enter your details manually.
            </p>
          </div>

          {scanning ? (
            <div className="rounded-3xl border border-[#E6DEC8] bg-white p-6 text-center space-y-4 shadow-sm">
              {cardPreviewUrl && (
                <img
                  src={cardPreviewUrl}
                  alt="Visiting card preview"
                  className="mx-auto max-h-40 rounded-2xl border border-[#E6DEC8] object-contain"
                />
              )}
              <div className="space-y-2">
                <p className="text-sm font-bold text-[#0A1628]">
                  Reading visiting card with OCR… ({scanProgress}%)
                </p>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFE9DC]">
                  <div
                    className="h-full rounded-full bg-[#0E1F3D] transition-all duration-300"
                    style={{ width: `${scanProgress}%` }}
                  />
                </div>
                <p className="text-xs text-[#0E1F3D]/60">
                  Extracting name, phone, email, company, and designation
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Option 1: Scan Visiting Card (Camera) */}
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="group w-full rounded-3xl border-2 border-[#0E1F3D] bg-white p-5 text-left shadow-sm transition-all hover:shadow-md hover:-translate-y-0.5 active:scale-[0.99]"
              >
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0E1F3D] text-[#E6DEC8] shadow-md">
                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
                    </svg>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-base font-extrabold text-[#0A1628]">
                        Scan Visiting Card
                      </p>
                      <span className="rounded-full bg-[#EFE9DC] border border-[#DFD7C4] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F]">
                        OCR Auto-Fill
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#0E1F3D]/65 leading-relaxed">
                      Capture your business card with your camera to auto-fill your profile in seconds.
                    </p>
                  </div>
                </div>
              </button>

              {/* Upload Card from Gallery */}
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#DFD7C4] bg-white px-4 py-3 text-xs font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
              >
                <svg className="h-4 w-4 text-[#9A6B3F]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
                </svg>
                Upload visiting card image from gallery
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[#E6DEC8]" />
                <span className="mx-3 text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F]/70">
                  or
                </span>
                <div className="flex-grow border-t border-[#E6DEC8]" />
              </div>

              {/* Option 2: Manual Form Fill */}
              <button
                type="button"
                onClick={() => setStep("form")}
                className="w-full rounded-3xl border border-[#E6DEC8] bg-white p-5 text-left shadow-sm transition-all hover:border-[#C8B99B] hover:shadow-md active:scale-[0.99]"
              >
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#EFE9DC] text-[#0E1F3D]">
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
                    </svg>
                  </div>
                  <div className="flex-1">
                    <p className="text-base font-extrabold text-[#0A1628]">Fill Details Manually</p>
                    <p className="mt-1 text-xs text-[#0E1F3D]/65 leading-relaxed">
                      Enter your name, email, phone, role, and company details directly.
                    </p>
                  </div>
                </div>
              </button>
            </div>
          )}

          <p className="text-center text-xs text-[#0E1F3D]/60">
            Already joined this event?{" "}
            <Link href="/auth/attendee/login" className="font-bold text-[#1B3B7A] hover:underline">
              Log in with OTP
            </Link>
          </p>
        </div>
      )}

      {/* ── STEP 2: AUTO-FILLED / MANUAL VISITING CARD FORM ────────────── */}
      {step === "form" && (
        <form onSubmit={handleFormNext} className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-extrabold text-[#0A1628] tracking-tight">
                Your Details
              </h1>
              <p className="mt-0.5 text-xs text-[#0E1F3D]/65 leading-relaxed">
                {scanConfidence !== null
                  ? scanSource === "ai_fallback"
                    ? `AI Vision auto-filled (${scanConfidence}% match) — review & edit below`
                    : `OCR auto-filled (${scanConfidence}% match) — review & edit below`
                  : "Review or fill your details to create your event profile."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#DFD7C4] bg-white px-3 py-2 text-xs font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors shadow-sm"
            >
              <svg className="h-3.5 w-3.5 text-[#9A6B3F]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
              </svg>
              Rescan
            </button>
          </div>

          {/* Profile completeness bar */}
          <div className="rounded-2xl border border-[#E6DEC8] bg-white px-4 py-3 space-y-2 shadow-sm">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#0A1628]">Profile Completeness</span>
              <span className={`font-extrabold ${completeness >= 85 ? "text-[#0F766E]" : "text-[#9A6B3F]"}`}>
                {completeness}% {completeness >= 85 ? "· Top Rated" : ""}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFE9DC]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  completeness >= 85 ? "bg-[#0F766E]" : "bg-[#0E1F3D]"
                }`}
                style={{ width: `${completeness}%` }}
              />
            </div>
          </div>

          {/* Business vs Personal toggle */}
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#DFD7C4] bg-[#EFE9DC] p-1">
            {(["Business", "Personal"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setProfileMode(m)}
                className={`rounded-xl py-2 text-xs font-bold transition-all ${
                  profileMode === m
                    ? "bg-[#0E1F3D] text-[#E6DEC8] shadow-sm"
                    : "text-[#0E1F3D]/70 hover:text-[#0A1628]"
                }`}
              >
                {m} Details
              </button>
            ))}
          </div>

          {/* Crisp Form Card */}
          <div className="rounded-3xl border border-[#E6DEC8] bg-white p-5 shadow-sm space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#9A6B3F] mb-1">
                  First Name *
                </label>
                <input
                  type="text"
                  required
                  autoComplete="given-name"
                  value={form.firstName}
                  onChange={(e) => setForm((p) => ({ ...p, firstName: e.target.value }))}
                  placeholder="Deeksha"
                  className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#9A6B3F] mb-1">
                  Last Name
                </label>
                <input
                  type="text"
                  autoComplete="family-name"
                  value={form.lastName}
                  onChange={(e) => setForm((p) => ({ ...p, lastName: e.target.value }))}
                  placeholder="Prakash"
                  className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#9A6B3F] mb-1">
                  Email *
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={form.email}
                  onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="you@company.com"
                  className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#9A6B3F] mb-1">
                  Phone Number
                </label>
                <input
                  type="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="+91 98401 23456"
                  className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#9A6B3F] mb-1">
                  Role / Designation
                </label>
                <input
                  type="text"
                  autoComplete="organization-title"
                  value={form.designation}
                  onChange={(e) => setForm((p) => ({ ...p, designation: e.target.value }))}
                  placeholder="Product Designer"
                  className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#9A6B3F] mb-1">
                  Company / Org
                </label>
                <input
                  type="text"
                  autoComplete="organization"
                  value={form.company}
                  onChange={(e) => setForm((p) => ({ ...p, company: e.target.value }))}
                  placeholder="VIMS Enterprise"
                  className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#9A6B3F] mb-1">
                  Category / Field
                </label>
                <select
                  value={form.industry}
                  onChange={(e) => setForm((p) => ({ ...p, industry: e.target.value }))}
                  className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2.5 text-sm text-[#0A1628] focus:border-[#0E1F3D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#9A6B3F] mb-1">
                  City / Location
                </label>
                <input
                  type="text"
                  autoComplete="address-level2"
                  value={form.city}
                  onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                  placeholder="Bengaluru"
                  className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#9A6B3F] mb-1">
                Address / Website{" "}
                <span className="normal-case font-medium text-[#0E1F3D]/50">
                  (shared after connect)
                </span>
              </label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                placeholder="Office address or website URL"
                className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
              />
            </div>
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setStep("choose")}
              className="rounded-xl border border-[#DFD7C4] bg-white px-5 py-3 text-sm font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
            >
              Back
            </button>
            <button
              type="submit"
              className="flex-1 btn-navy py-3 text-sm font-extrabold"
            >
              Next: Who to Connect →
            </button>
          </div>
        </form>
      )}

      {/* ── STEP 3: WHO YOU WANT TO CONNECT + CONNECT TO ALL CHECKBOX ─── */}
      {step === "connect" && (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-extrabold text-[#0A1628] tracking-tight">
              Who do you want to connect with?
            </h1>
            <p className="mt-1 text-xs text-[#0E1F3D]/65 leading-relaxed">
              Pick the people you want to meet in <strong className="text-[#0A1628]">{eventName}</strong>. Phone &amp; full card unlock only after they accept.
            </p>
          </div>

          <div className="rounded-3xl border border-[#E6DEC8] bg-white p-5 shadow-sm space-y-4">
            {/* Default-checked: Connect to all categories & business persons */}
            <label className="flex items-start gap-3 rounded-2xl border-2 border-[#0E1F3D]/25 bg-[#F7F4EE] p-4 cursor-pointer transition-colors hover:border-[#0E1F3D]/45">
              <input
                type="checkbox"
                checked={connectToAll}
                onChange={(e) => setConnectToAll(e.target.checked)}
                className="mt-0.5 h-5 w-5 rounded border-[#0E1F3D] accent-[#0E1F3D]"
              />
              <div>
                <p className="text-sm font-extrabold text-[#0A1628]">
                  Connect to all categories &amp; business persons
                </p>
                <p className="text-xs text-[#0E1F3D]/65 mt-0.5 leading-relaxed">
                  Automatically connect with business persons across all occupations at this event — or choose a specific occupation below.
                </p>
              </div>
            </label>

            {/* Always-visible Specific Occupation / Category dropdown */}
            <div className="space-y-4 pt-1">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#9A6B3F] mb-1.5">
                  Or Select a Specific Occupation / Category
                </label>
                <select
                  value={connectToAll ? "__ALL__" : targetCategory}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "__ALL__") {
                      setConnectToAll(true);
                    } else {
                      setConnectToAll(false);
                      setTargetCategory(val);
                    }
                  }}
                  className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-4 py-3 text-sm font-bold text-[#0A1628] focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                >
                  <option value="__ALL__">All Occupations &amp; Categories</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              {!connectToAll && (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`Search people in ${targetCategory} by name or company…`}
                    className="w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3.5 py-2.5 text-sm text-[#0A1628] focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                  <div className="max-h-52 overflow-y-auto space-y-2">
                    {loadingPreview ? (
                      <p className="py-4 text-center text-xs text-[#0E1F3D]/55">Loading attendees…</p>
                    ) : previewList.length === 0 ? (
                      <p className="py-4 text-center text-xs text-[#0E1F3D]/55">
                        No matching attendees in {targetCategory} yet — you&apos;ll be among the first!
                      </p>
                    ) : (
                      previewList.map((person) => {
                        const checked = selectedIds.includes(person.id);
                        return (
                          <button
                            key={person.id}
                            type="button"
                            onClick={() => toggleAttendee(person.id)}
                            className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition-all ${
                              checked
                                ? "border-[#0E1F3D] bg-[#F7F4EE]"
                                : "border-[#E6DEC8] hover:bg-[#F7F4EE]/60"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate text-sm font-bold text-[#0A1628]">{person.name}</p>
                                {person.isTopRated && (
                                  <span className="shrink-0 rounded-full bg-[#EFE9DC] px-2 py-0.5 text-[10px] font-bold text-[#9A6B3F]">
                                    Top Rated
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-xs text-[#0E1F3D]/65">
                                {person.designation || person.industry}
                                {person.company ? ` · ${person.company}` : ""}
                              </p>
                            </div>
                            <span
                              className={`ml-2 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                                checked
                                  ? "border-[#0E1F3D] bg-[#0E1F3D] text-[#E6DEC8]"
                                  : "border-[#DFD7C4] bg-white"
                              }`}
                            >
                              {checked ? "✓" : ""}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setStep("form")}
              className="rounded-xl border border-[#DFD7C4] bg-white px-5 py-3 text-sm font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
            >
              Back
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleCompleteJoin}
              className="flex-1 btn-navy py-3.5 text-sm font-extrabold disabled:opacity-50"
            >
              {submitting ? "Creating Profile & Connecting…" : "Create Profile & Enter Event →"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function AttendeeRegisterFallback() {
  return (
    <div className="w-full max-w-md py-12 text-center text-sm text-muted-foreground">
      Loading event community…
    </div>
  );
}

export default function AttendeeRegisterPage() {
  return (
    <Suspense fallback={<AttendeeRegisterFallback />}>
      <AttendeeRegisterContent />
    </Suspense>
  );
}
