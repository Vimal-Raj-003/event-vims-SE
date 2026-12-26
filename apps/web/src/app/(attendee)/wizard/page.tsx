"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiClient, setStoredTokens } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { showToast } from "@/hooks/use-toast";

const DOMAIN_OPTIONS = [
  "SaaS",
  "IT Services",
  "FinTech",
  "HealthTech",
  "EdTech",
  "AI/ML",
  "Design",
  "Logistics",
  "LegalTech",
  "Marketing",
  "Consulting",
  "Manufacturing",
  "Venture Capital",
];

const BUSINESS_TYPES = [
  "Technology",
  "Finance",
  "Healthcare",
  "Education",
  "Creative",
  "Consulting",
  "Logistics",
  "Manufacturing",
  "Legal",
  "Services",
];

function WizardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, activeEventId, login, setActiveEvent, setProfileCompleted } = useAuthStore();

  const isOnSpot = searchParams.get("mode") === "onspot";
  const queryEventId = searchParams.get("eventId") ?? "";
  const queryEventName = searchParams.get("eventName") ?? "";
  const queryIdentifier = searchParams.get("identifier") ?? "";

  // On-spot guests go through Step 1 (Event Registration) -> Step 2 (Connect Preferences)
  // Pre-registered guests see their confirmed details + Connect Preferences in one clean step
  const [onSpotStep, setOnSpotStep] = useState<1 | 2>(1);
  const [fillMode, setFillMode] = useState<"manual" | "card">("manual");
  const [cardPreview, setCardPreview] = useState<string | null>(null);
  const [scanningCard, setScanningCard] = useState(false);
  const [scanMessage, setScanMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [emailInput, setEmailInput] = useState(() =>
    queryIdentifier.includes("@") ? queryIdentifier : "",
  );
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState(() =>
    !queryIdentifier.includes("@") && queryIdentifier ? queryIdentifier : "",
  );
  const [designation, setDesignation] = useState("");
  const [company, setCompany] = useState("");
  const [businessType, setBusinessType] = useState("Technology");
  const [industry, setIndustry] = useState("SaaS");
  const [city, setCity] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");

  // Networking connection choice right inside the onboarding form
  const [connectAllDepartments, setConnectAllDepartments] = useState(true);
  const [selectedDomain, setSelectedDomain] = useState("SaaS");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isOnSpot) return;
    let cancelled = false;
    apiClient
      .get<Record<string, string | undefined>>("/attendees/me")
      .then(({ data: p }) => {
        if (cancelled || !p) return;
        if (p.email) setEmailInput(p.email);
        if (p.firstName) setFirstName(p.firstName);
        if (p.lastName) setLastName(p.lastName);
        if (p.phone) setPhone(p.phone);
        if (p.designation) setDesignation(p.designation);
        if (p.company) setCompany(p.company);
        if (p.businessType) setBusinessType(p.businessType);
        if (p.industry) setIndustry(p.industry);
        if (p.city) setCity(p.city);
        if (p.websiteUrl) setWebsiteUrl(p.websiteUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOnSpot]);

  const eventId = queryEventId || activeEventId || user?.eventId || "";
  const email = (isOnSpot ? emailInput : user?.email || emailInput).trim();

  async function handleCardUpload(file: File) {
    setError("");
    setScanMessage("");
    setCardPreview(URL.createObjectURL(file));
    setScanningCard(true);
    try {
      const formData = new FormData();
      formData.append("image", file);
      const { data } = await apiClient.post<{
        fields?: {
          firstName?: string;
          lastName?: string;
          email?: string;
          phone?: string;
          designation?: string;
          company?: string;
          industry?: string;
          city?: string;
          websiteUrl?: string;
        };
      }>("/ocr/scan-card", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 30000,
      });

      const f = data?.fields;
      if (f) {
        if (f.firstName) setFirstName(f.firstName);
        if (f.lastName) setLastName(f.lastName);
        if (f.email && isOnSpot) setEmailInput(f.email);
        if (f.phone) setPhone(f.phone);
        if (f.designation) setDesignation(f.designation);
        if (f.company) setCompany(f.company);
        if (f.city) setCity(f.city);
        if (f.websiteUrl) setWebsiteUrl(f.websiteUrl);
        if (f.industry) {
          const matchedDom = DOMAIN_OPTIONS.find(
            (d) => d.toLowerCase() === f.industry!.toLowerCase(),
          );
          if (matchedDom) setIndustry(matchedDom);
        }
        setScanMessage("Details extracted from visiting card! Review below.");
        showToast("Visiting card scanned & details filled!");
      } else {
        setScanMessage("Card uploaded. Please verify or complete any missing fields below.");
      }
      setFillMode("manual");
    } catch {
      setScanMessage("Could not auto-read card text. You can fill or edit the details manually below.");
      setFillMode("manual");
    } finally {
      setScanningCard(false);
    }
  }

  const renderFillModeToggle = () => (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#EFE9DC] dark:bg-white/10 p-1">
        <button
          type="button"
          onClick={() => setFillMode("manual")}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition-all ${
            fillMode === "manual"
              ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
              : "text-[#0E1F3D]/70 dark:text-slate-300"
          }`}
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
          </svg>
          Manual Fill
        </button>
        <button
          type="button"
          onClick={() => setFillMode("card")}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition-all ${
            fillMode === "card"
              ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
              : "text-[#0E1F3D]/70 dark:text-slate-300"
          }`}
        >
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
          </svg>
          Upload Visiting Card
        </button>
      </div>

      {scanMessage && (
        <div className="rounded-xl border border-[#0D9488]/30 bg-[#0D9488]/10 px-3.5 py-2 text-xs font-semibold text-[#0E1F3D] dark:text-[#5EEAD4]">
          {scanMessage}
        </div>
      )}

      {fillMode === "card" && (
        <div className="rounded-3xl border-2 border-dashed border-[#D4B483] bg-white dark:bg-[#0D1829] p-5 text-center space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleCardUpload(f);
            }}
          />
          {cardPreview ? (
            <img
              src={cardPreview}
              alt="Visiting card preview"
              className="mx-auto max-h-40 rounded-2xl object-contain border border-[#DFD7C4]"
            />
          ) : (
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0E1F3D] text-[#E6DEC8]">
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
              </svg>
            </div>
          )}
          <div>
            <p className="text-sm font-bold text-foreground">
              {scanningCard ? "Scanning visiting card…" : "Upload or capture your visiting card"}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              We&apos;ll automatically extract your name, company, role, phone &amp; email.
            </p>
          </div>
          <button
            type="button"
            disabled={scanningCard}
            onClick={() => fileInputRef.current?.click()}
            className="rounded-xl bg-[#0E1F3D] px-5 py-2.5 text-xs font-bold text-[#F7F4EE] hover:bg-[#1B3B7A] disabled:opacity-50"
          >
            {scanningCard ? "Extracting details…" : "Choose Photo / Open Camera"}
          </button>
        </div>
      )}
    </div>
  );

  function handleOnSpotContinue(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!email || !email.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!firstName.trim() || !phone.trim() || !company.trim() || !designation.trim() || !city.trim()) {
      setError("Please fill all required event registration fields.");
      return;
    }
    setOnSpotStep(2);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!firstName.trim()) {
      setError("Please enter your first name.");
      return;
    }
    if (!eventId || !email) {
      setError("Event or email missing. Please sign in again.");
      router.replace("/auth/attendee/login");
      return;
    }

    setError("");
    setSubmitting(true);
    try {
      const { data } = await apiClient.post<{
        accessToken: string;
        refreshToken: string;
        connectionsSentCount?: number;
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
        email,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
        designation: designation.trim(),
        company: company.trim(),
        businessType,
        industry,
        city: city.trim(),
        websiteUrl: websiteUrl.trim() || undefined,
        connectToAllCategory: true,
        targetCategory: connectAllDepartments ? "ALL" : selectedDomain,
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
      setActiveEvent(data.user.eventId);
      setProfileCompleted(true);

      const sent = data.connectionsSentCount ?? 0;
      showToast(
        sent > 0
          ? `Connected with ${sent} member${sent === 1 ? "" : "s"}! Welcome to the event.`
          : "Welcome to the event portal!",
      );
      router.replace("/home");
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setError(axiosErr.response?.data?.message ?? "Failed to complete registration. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5 pb-6">
      <div>
        <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[#0E1F3D]/10 border border-[#D4B483]/40 px-3 py-1">
          <span className={`h-1.5 w-1.5 rounded-full ${isOnSpot ? "bg-amber-500" : "bg-[#0D9488]"}`} />
          <span className="text-[11px] font-bold text-[#0E1F3D] dark:text-[#E6DEC8]">
            {isOnSpot
              ? `On-Spot Event Registration · Step ${onSpotStep} of 2`
              : "Pre-Registered Member ✓"}
          </span>
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
          {isOnSpot
            ? onSpotStep === 1
              ? "Register for this event"
              : "Connect with event members"
            : "Confirm & Connect"}
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          {isOnSpot
            ? onSpotStep === 1
              ? `You weren't on the pre-registered list${queryEventName ? ` for ${queryEventName}` : ""}. Register on the spot first, then connect with attendees.`
              : "Choose whether to connect with all departments or a particular domain before entering the portal."
            : "Your event registration is verified! Confirm your business details and choose who to connect with."}
        </p>
      </div>

      {error && (
        <div className="rounded-2xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-xs font-medium text-destructive">
          {error}
        </div>
      )}

      {/* ON-SPOT STEP 1: Registration Form Only */}
      {isOnSpot && onSpotStep === 1 ? (
        <form onSubmit={handleOnSpotContinue} className="space-y-4">
          {renderFillModeToggle()}

          <div className="rounded-3xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] dark:border-white/10 p-4 space-y-3.5 shadow-sm">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#0E1F3D]/70 dark:text-[#D4B483]">
              Step 1 · Event Registration &amp; Business Details
            </p>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Email Address *</label>
              <input
                type="email"
                required
                placeholder="you@company.com"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">First Name *</label>
                <input
                  type="text"
                  required
                  placeholder="Deeksha"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Last Name</label>
                <input
                  type="text"
                  placeholder="Prakash"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">Mobile Number *</label>
              <input
                type="tel"
                required
                placeholder="+91 98765 43210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Designation / Role *</label>
                <input
                  type="text"
                  required
                  placeholder="Founder / CTO"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Company *</label>
                <input
                  type="text"
                  required
                  placeholder="VIMS Enterprise"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Business Type</label>
                <select
                  value={businessType}
                  onChange={(e) => setBusinessType(e.target.value)}
                  className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                >
                  {BUSINESS_TYPES.map((bt) => (
                    <option key={bt} value={bt}>{bt}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Your Domain *</label>
                <select
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                >
                  {DOMAIN_OPTIONS.map((dom) => (
                    <option key={dom} value={dom}>{dom}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-foreground">City *</label>
              <input
                type="text"
                required
                placeholder="Chennai"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full rounded-2xl bg-[#0E1F3D] py-3.5 text-sm font-bold text-[#F7F4EE] shadow-lg shadow-[#0A1628]/25 transition-all hover:bg-[#1B3B7A]"
          >
            Continue to Connect →
          </button>
        </form>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Show compact Business Details card for Pre-Registered users */}
          {!isOnSpot && (
            <>
              {renderFillModeToggle()}
              <div className="rounded-3xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] dark:border-white/10 p-4 space-y-3 shadow-sm">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0E1F3D]/70 dark:text-[#D4B483]">
                Your Registered Business Details
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">First Name *</label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Last Name</label>
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Designation *</label>
                  <input
                    type="text"
                    required
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Company *</label>
                  <input
                    type="text"
                    required
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Mobile *</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">City *</label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>
            </>
          )}

          {/* Connect Preferences Card — Connect All Departments OR Particular Domain Dropdown */}
          <div className="rounded-3xl border border-[#D4B483]/50 bg-[#0E1F3D]/[0.03] dark:bg-white/5 p-4 space-y-3.5">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#0E1F3D] dark:text-[#D4B483]">
              {isOnSpot ? "Step 2 · Connect With Event Members" : "Auto-Connect With Event Members"}
            </p>

            <label className="flex items-start gap-3 cursor-pointer rounded-2xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] p-3.5 transition-colors hover:border-[#0E1F3D]/40">
              <input
                type="checkbox"
                checked={connectAllDepartments}
                onChange={(e) => setConnectAllDepartments(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border accent-[#0E1F3D]"
              />
              <div className="flex-1">
                <p className="text-sm font-bold text-foreground">Connect all departments</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Send connection requests to all active members in this event group.
                </p>
              </div>
            </label>

            {!connectAllDepartments && (
              <div className="space-y-1.5 pt-1">
                <label className="block text-xs font-semibold text-foreground">
                  Select particular domain / department
                </label>
                <select
                  value={selectedDomain}
                  onChange={(e) => setSelectedDomain(e.target.value)}
                  className="w-full rounded-xl border border-[#0E1F3D]/30 bg-white dark:bg-[#0D1829] px-3.5 py-2.5 text-sm font-medium text-foreground focus:border-[#0E1F3D] focus:outline-none"
                >
                  {DOMAIN_OPTIONS.map((dom) => (
                    <option key={dom} value={dom}>
                      {dom}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-muted-foreground">
                  Connect only with members in <strong>{selectedDomain}</strong>.
                </p>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            {isOnSpot && (
              <button
                type="button"
                onClick={() => setOnSpotStep(1)}
                className="rounded-2xl border border-border bg-white px-4 py-3.5 text-sm font-bold text-foreground"
              >
                ← Back
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 rounded-2xl bg-[#0E1F3D] py-3.5 text-sm font-bold text-[#F7F4EE] shadow-lg shadow-[#0A1628]/25 transition-all hover:bg-[#1B3B7A] active:scale-[0.99] disabled:opacity-50"
            >
              {submitting
                ? "Connecting & Entering…"
                : connectAllDepartments
                  ? isOnSpot
                    ? "Register, Connect All & Enter →"
                    : "Connect All & Enter Portal →"
                  : isOnSpot
                    ? `Register, Connect ${selectedDomain} & Enter →`
                    : `Connect ${selectedDomain} & Enter Portal →`}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default function WizardPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-sm text-muted-foreground">Loading…</div>}>
      <WizardContent />
    </Suspense>
  );
}
