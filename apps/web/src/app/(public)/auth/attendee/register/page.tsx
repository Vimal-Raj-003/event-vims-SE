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
        localStorage.setItem(
          "vims:demo_profile",
          JSON.stringify({
            firstName: form.firstName.trim() || "Deeksha",
            lastName: form.lastName.trim() || "Prakash",
            email: demoUser.email,
            phone: form.phone.trim() || "+91 98401 23456",
            designation: form.designation.trim() || "Product Design Lead",
            company: form.company.trim() || "VIMS Enterprise Solutions",
            industry: form.industry.trim() || "Software",
            city: form.city.trim() || "Bengaluru",
            event: { id: "demo-event-2026", name: eventName },
            profileCompleted: true,
          }),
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
        targetCategory,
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

      {/* Event badge */}
      <div className="rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3 flex items-center justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
            Event Community
          </p>
          <p className="text-base font-extrabold text-foreground leading-tight">{eventName}</p>
        </div>
        <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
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
        <div className="rounded-2xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* ── STEP 1: CHOOSE SCAN VISITING CARD OR FORM FILL ────────────── */}
      {step === "choose" && (
        <div className="space-y-4">
          <div>
            <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
              How would you like to join?
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Scan your visiting card to auto-fill with OCR, or fill the form directly.
            </p>
          </div>

          {scanning ? (
            <div className="rounded-2xl border border-primary/25 bg-white p-6 text-center space-y-4 shadow-sm">
              {cardPreviewUrl && (
                <img
                  src={cardPreviewUrl}
                  alt="Visiting card preview"
                  className="mx-auto max-h-40 rounded-xl border border-border object-contain"
                />
              )}
              <div className="space-y-2">
                <p className="text-sm font-bold text-foreground">
                  Analysing visiting card with OCR… ({scanProgress}%)
                </p>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-300"
                    style={{ width: `${scanProgress}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Extracting name, phone, email, company, and designation
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Option 1: Scan Visiting Card (Google-Lens Live Back Camera) */}
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="w-full rounded-2xl border-2 border-primary bg-primary/5 p-5 text-left transition-all hover:bg-primary/10 active:scale-[0.99]"
              >
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-white text-xl shadow-md shadow-primary/30">
                    📸
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-base font-extrabold text-foreground">
                        Scan Visiting Card (Camera)
                      </p>
                      <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-white">
                        OCR Auto-Fill
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Opens your back camera to capture your card and auto-fill all details.
                    </p>
                  </div>
                </div>
              </button>

              {/* Upload Card from Gallery */}
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="w-full rounded-2xl border border-border bg-white px-4 py-3 text-center text-xs font-semibold text-primary hover:bg-muted/40 transition-colors"
              >
                🖼️ Or upload a visiting card image from gallery
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-border" />
                <span className="mx-3 text-xs font-medium text-muted-foreground">OR</span>
                <div className="flex-grow border-t border-border" />
              </div>

              {/* Option 2: Manual Form Fill */}
              <button
                type="button"
                onClick={() => setStep("form")}
                className="w-full rounded-2xl border border-border bg-white p-5 text-left transition-all hover:border-primary/50 hover:bg-muted/20 active:scale-[0.99]"
              >
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xl">
                    ✍️
                  </div>
                  <div className="flex-1">
                    <p className="text-base font-extrabold text-foreground">Fill Form Manually</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Enter your name, email, phone, and personal or business card details.
                    </p>
                  </div>
                </div>
              </button>
            </div>
          )}

          <p className="text-center text-xs text-muted-foreground">
            Already joined this event?{" "}
            <Link href="/auth/attendee/login" className="font-semibold text-primary hover:underline">
              Log in with OTP
            </Link>
          </p>
        </div>
      )}

      {/* ── STEP 2: AUTO-FILLED / MANUAL VISITING CARD FORM ────────────── */}
      {step === "form" && (
        <form onSubmit={handleFormNext} className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-extrabold text-foreground">Your Visiting Card Details</h1>
              <p className="text-xs text-muted-foreground">
                {scanConfidence !== null
                  ? scanSource === "ai_fallback"
                    ? `AI Vision fallback auto-filled (${scanConfidence}% confidence) — review & edit if needed`
                    : `Smart OCR auto-filled (${scanConfidence}% confidence) — review & edit if needed`
                  : "Complete all fields to rank as Top Rated in this event"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/10"
            >
              📸 Rescan
            </button>
          </div>

          {/* Profile completeness bar (Top Rated indicator) */}
          <div className="rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-foreground">Profile Completeness</span>
              <span className={`font-bold ${completeness >= 85 ? "text-emerald-600" : "text-primary"}`}>
                {completeness}% {completeness >= 85 ? "⭐ Top Rated" : ""}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full transition-all ${completeness >= 85 ? "bg-emerald-500" : "bg-primary"}`}
                style={{ width: `${completeness}%` }}
              />
            </div>
          </div>

          {/* Personal vs Business toggle */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/40 p-1">
            {(["Business", "Personal"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setProfileMode(m)}
                className={`rounded-lg py-2 text-xs font-bold transition-all ${
                  profileMode === m
                    ? "bg-white text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m} Details
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">First Name *</label>
              <input
                type="text"
                required
                autoComplete="given-name"
                value={form.firstName}
                onChange={(e) => setForm((p) => ({ ...p, firstName: e.target.value }))}
                placeholder="Ranjith"
                className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Last Name</label>
              <input
                type="text"
                autoComplete="family-name"
                value={form.lastName}
                onChange={(e) => setForm((p) => ({ ...p, lastName: e.target.value }))}
                placeholder="Kumar"
                className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Email *</label>
              <input
                type="email"
                required
                autoComplete="email"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                placeholder="you@company.com"
                className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Phone Number</label>
              <input
                type="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                placeholder="+91 98765 43210"
                className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Role / Designation</label>
              <input
                type="text"
                autoComplete="organization-title"
                value={form.designation}
                onChange={(e) => setForm((p) => ({ ...p, designation: e.target.value }))}
                placeholder="Software Developer"
                className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Company / Org</label>
              <input
                type="text"
                autoComplete="organization"
                value={form.company}
                onChange={(e) => setForm((p) => ({ ...p, company: e.target.value }))}
                placeholder="VIMS Tech"
                className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">Category / Field</label>
              <select
                value={form.industry}
                onChange={(e) => setForm((p) => ({ ...p, industry: e.target.value }))}
                className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm focus:border-primary focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">City / Location</label>
              <input
                type="text"
                autoComplete="address-level2"
                value={form.city}
                onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                placeholder="Chennai"
                className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1">
              Address / Website (unlocked only after connect)
            </label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
              placeholder="Office address or website"
              className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setStep("choose")}
              className="rounded-2xl border border-border px-4 py-3 text-sm font-semibold text-foreground hover:bg-muted"
            >
              Back
            </button>
            <button
              type="submit"
              className="flex-1 rounded-2xl bg-primary py-3 text-sm font-bold text-white shadow-lg shadow-primary/25 hover:brightness-110"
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
            <h1 className="text-xl font-extrabold text-foreground">
              Who do you want to connect with?
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Pick the people you want to meet in <strong>{eventName}</strong>. Phone & full card unlock only after they accept.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground mb-1.5">
              Select Category
            </label>
            <select
              value={targetCategory}
              onChange={(e) => setTargetCategory(e.target.value)}
              className="w-full rounded-2xl border border-border bg-white px-4 py-3 text-sm font-semibold focus:border-primary focus:outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Default-checked "Connect to all [Category]" checkbox */}
          <label className="flex items-start gap-3 rounded-2xl border-2 border-primary/30 bg-primary/5 p-4 cursor-pointer">
            <input
              type="checkbox"
              checked={connectToAll}
              onChange={(e) => setConnectToAll(e.target.checked)}
              className="mt-0.5 h-5 w-5 rounded border-primary text-primary focus:ring-primary"
            />
            <div>
              <p className="text-sm font-bold text-foreground">
                Connect to all {targetCategory}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Automatically send connection requests to everyone in {targetCategory} at this event. Uncheck to search by name or pick Top Rated profiles.
              </p>
            </div>
          </label>

          {/* When unchecked: Search by Name OR Pick Top Rated */}
          {!connectToAll && (
            <div className="space-y-3 rounded-2xl border border-border bg-white p-4">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search person by name or company…"
                className="w-full rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-sm focus:border-primary focus:bg-white focus:outline-none"
              />
              <div className="max-h-52 overflow-y-auto space-y-2">
                {loadingPreview ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">Loading attendees…</p>
                ) : previewList.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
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
                            ? "border-primary bg-primary/5"
                            : "border-border hover:bg-muted/30"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-sm font-bold text-foreground">{person.name}</p>
                            {person.isTopRated && (
                              <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                ⭐ Top Rated
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {person.designation || person.industry}
                            {person.company ? ` · ${person.company}` : ""}
                          </p>
                        </div>
                        <span
                          className={`ml-2 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                            checked
                              ? "border-primary bg-primary text-white"
                              : "border-border bg-white"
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

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setStep("form")}
              className="rounded-2xl border border-border px-4 py-3 text-sm font-semibold text-foreground hover:bg-muted"
            >
              Back
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleCompleteJoin}
              className="flex-1 rounded-2xl bg-primary py-3.5 text-sm font-bold text-white shadow-lg shadow-primary/25 hover:brightness-110 disabled:opacity-50"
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
