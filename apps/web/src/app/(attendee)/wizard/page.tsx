"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiClient, setStoredTokens } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { showToast } from "@/hooks/use-toast";

const CATEGORY_OPTIONS = [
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

  // On-spot guests: Step 1 = Basic "Register for this Event" (Name, Email, Mobile)
  // Both Pre-Registered (after OTP) & Newly Registered (after Step 1) land on Step 2:
  // "Connect with your fellow businessmen" (Business Details / Visiting Card + Connect Checkbox or Multi-Category Dropdown)
  const [step, setStep] = useState<"basic-register" | "business-connect">(
    isOnSpot ? "basic-register" : "business-connect",
  );

  // Basic registration fields
  const [fullName, setFullName] = useState("");
  const [emailInput, setEmailInput] = useState(() =>
    queryIdentifier.includes("@") ? queryIdentifier : "",
  );
  const [phone, setPhone] = useState(() =>
    !queryIdentifier.includes("@") && queryIdentifier ? queryIdentifier : "",
  );

  // Business details fields
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [designation, setDesignation] = useState("");
  const [company, setCompany] = useState("");
  const [businessType, setBusinessType] = useState("Technology");
  const [industry, setIndustry] = useState("SaaS");
  const [city, setCity] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");

  // Manual Fill vs Upload / Scan Visiting Card
  const [fillMode, setFillMode] = useState<"manual" | "card">("manual");
  const [cardPreview, setCardPreview] = useState<string | null>(null);
  const [scanningCard, setScanningCard] = useState(false);
  const [scanMessage, setScanMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Connection preference: default ticked "Connect with all business persons" OR multi-category dropdown
  const [connectAllBusiness, setConnectAllBusiness] = useState(true);
  const [selectedCategories, setSelectedCategories] = useState<string[]>(["SaaS"]);
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setCategoryDropdownOpen(false);
      }
    }
    if (categoryDropdownOpen) {
      document.addEventListener("mousedown", onClickOutside);
      return () => document.removeEventListener("mousedown", onClickOutside);
    }
  }, [categoryDropdownOpen]);

  // Pre-fill existing details ONLY for already-registered users (who already verified OTP)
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
        if (p.firstName || p.lastName) {
          setFullName(`${p.firstName ?? ""} ${p.lastName ?? ""}`.trim());
        }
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

  function toggleCategory(cat: string) {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  }

  function handleBasicRegisterContinue(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const cleanedName = fullName.trim();
    if (!cleanedName) {
      setError("Please enter your full name.");
      return;
    }
    if (!email || !email.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (phone.replace(/\D/g, "").length < 8) {
      setError("Please enter a valid mobile number.");
      return;
    }

    const parts = cleanedName.split(/\s+/);
    setFirstName(parts[0] ?? cleanedName);
    setLastName(parts.slice(1).join(" "));
    showToast("Event registration saved! Now add your business details to connect.");
    setStep("business-connect");
  }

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
        if (f.email && isOnSpot && !emailInput) setEmailInput(f.email);
        if (f.phone && !phone) setPhone(f.phone);
        if (f.designation) setDesignation(f.designation);
        if (f.company) setCompany(f.company);
        if (f.city) setCity(f.city);
        if (f.websiteUrl) setWebsiteUrl(f.websiteUrl);
        if (f.industry) {
          const matched = CATEGORY_OPTIONS.find(
            (d) => d.toLowerCase() === f.industry!.toLowerCase(),
          );
          if (matched) setIndustry(matched);
        }
        setScanMessage("Details extracted from your visiting card! Review & connect below.");
        showToast("Visiting card scanned!");
      } else {
        setScanMessage("Card uploaded. Please complete any missing fields below.");
      }
      setFillMode("manual");
    } catch {
      setScanMessage("Could not auto-read card text. You can fill or edit details manually below.");
      setFillMode("manual");
    } finally {
      setScanningCard(false);
    }
  }

  async function handleConnectAndEnter(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const resolvedFirst = (firstName || fullName.split(/\s+/)[0] || "").trim();
    const resolvedLast = (lastName || fullName.split(/\s+/).slice(1).join(" ") || "").trim();

    if (!resolvedFirst) {
      setError("Please enter your name.");
      return;
    }
    if (!eventId || !email) {
      setError("Event session missing. Please scan the QR or sign in again.");
      router.replace("/auth/attendee/login");
      return;
    }
    if (!connectAllBusiness && selectedCategories.length === 0) {
      setError("Please select at least one category or check 'Connect with all business persons'.");
      return;
    }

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
        firstName: resolvedFirst,
        lastName: resolvedLast,
        phone: phone.trim(),
        designation: designation.trim(),
        company: company.trim(),
        businessType,
        industry,
        city: city.trim(),
        websiteUrl: websiteUrl.trim() || undefined,
        connectToAllCategory: true,
        targetCategory: connectAllBusiness ? "ALL" : selectedCategories[0],
        targetCategories: connectAllBusiness ? [] : selectedCategories,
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
          ? `Connected with ${sent} business member${sent === 1 ? "" : "s"}! Welcome to the event.`
          : "Welcome to the Attendee Portal!",
      );
      router.replace("/home");
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setError(axiosErr.response?.data?.message ?? "Failed to save & connect. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5 pb-6">
      {/* ─── STEP 1 (Non-Registered Only): Basic Event Registration ─── */}
      {step === "basic-register" ? (
        <>
          <div>
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 border border-amber-400/40 px-3 py-1">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              <span className="text-[11px] font-bold text-[#0E1F3D] dark:text-[#E6DEC8]">
                Not Registered Yet · Step 1 of 2
              </span>
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
              Register for this Event
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Enter your basic details to register{queryEventName ? ` for ${queryEventName}` : ""}. Next, you&apos;ll add your business card &amp; connect with attendees.
            </p>
          </div>

          {error && (
            <div className="rounded-2xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-xs font-medium text-destructive">
              {error}
            </div>
          )}

          <form onSubmit={handleBasicRegisterContinue} className="space-y-4">
            <div className="rounded-3xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] dark:border-white/10 p-5 space-y-4 shadow-sm">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0E1F3D]/70 dark:text-[#D4B483]">
                Basic Event Registration
              </p>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Full Name *</label>
                <input
                  type="text"
                  required
                  placeholder="Deeksha Prakash"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Email Address *</label>
                <input
                  type="email"
                  required
                  placeholder="you@company.com"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="w-full rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Mobile Number *</label>
                <input
                  type="tel"
                  required
                  placeholder="+91 98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full rounded-2xl bg-[#0E1F3D] py-3.5 text-sm font-bold text-[#F7F4EE] shadow-lg shadow-[#0A1628]/25 transition-all hover:bg-[#1B3B7A]"
            >
              Register for this Event →
            </button>
          </form>
        </>
      ) : (
        /* ─── STEP 2 (BOTH Pre-Registered & Newly Registered): Connect with your fellow businessmen ─── */
        <>
          <div>
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[#0D9488]/10 border border-[#0D9488]/30 px-3 py-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0D9488]" />
              <span className="text-[11px] font-bold text-[#0E1F3D] dark:text-[#5EEAD4]">
                {isOnSpot ? "Registered ✓ · Step 2 of 2" : "Verified Member ✓"}
              </span>
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
              Connect with your fellow businessmen
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Fill in your business details manually or scan/upload your visiting card, then choose who to connect with.
            </p>
          </div>

          {error && (
            <div className="rounded-2xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-xs font-medium text-destructive">
              {error}
            </div>
          )}

          {/* Toggle: Manual Fill vs Upload / Scan Visiting Card */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#EFE9DC] dark:bg-white/10 p-1">
              <button
                type="button"
                onClick={() => setFillMode("manual")}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all ${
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
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all ${
                  fillMode === "card"
                    ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                    : "text-[#0E1F3D]/70 dark:text-slate-300"
                }`}
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
                </svg>
                Scan / Upload Card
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
                    {scanningCard ? "Scanning visiting card…" : "Scan or upload your visiting card"}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Auto-fills your name, designation, company, phone &amp; city.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={scanningCard}
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-xl bg-[#0E1F3D] px-5 py-2.5 text-xs font-bold text-[#F7F4EE] hover:bg-[#1B3B7A] disabled:opacity-50"
                >
                  {scanningCard ? "Extracting details…" : "Open Camera / Upload Photo"}
                </button>
              </div>
            )}
          </div>

          <form onSubmit={handleConnectAndEnter} className="space-y-4">
            {/* Business Details Form */}
            <div className="rounded-3xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] dark:border-white/10 p-4 space-y-3 shadow-sm">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0E1F3D]/70 dark:text-[#D4B483]">
                Business Details
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">First Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="Deeksha"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Last Name</label>
                  <input
                    type="text"
                    placeholder="Prakash"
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
                    placeholder="Founder / Director"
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
                    placeholder="VIMS Enterprise"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Business Type</label>
                  <select
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  >
                    {BUSINESS_TYPES.map((bt) => (
                      <option key={bt} value={bt}>{bt}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Category / Domain *</label>
                  <select
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  >
                    {CATEGORY_OPTIONS.map((dom) => (
                      <option key={dom} value={dom}>{dom}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground">Mobile *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+91 98765 43210"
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
                    placeholder="Chennai"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Connect Preferences: Checkbox (Default Ticked) OR Multi-Category Dropdown */}
            <div className="rounded-3xl border border-[#D4B483]/50 bg-[#0E1F3D]/[0.03] dark:bg-white/5 p-4 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer rounded-2xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] p-3.5 transition-colors hover:border-[#0E1F3D]/40">
                <input
                  type="checkbox"
                  checked={connectAllBusiness}
                  onChange={(e) => setConnectAllBusiness(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-[#0E1F3D]"
                />
                <span className="text-sm font-bold text-foreground">
                  Connect with all business persons
                </span>
              </label>

              {!connectAllBusiness && (
                <div className="space-y-2" ref={dropdownRef}>
                  <label className="block text-xs font-bold text-foreground">
                    Connect specific
                  </label>

                  {/* Multi-Select Dropdown Trigger */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setCategoryDropdownOpen((v) => !v)}
                      className="flex w-full items-center justify-between rounded-xl border border-[#0E1F3D]/30 bg-white dark:bg-[#0D1829] px-3.5 py-2.5 text-left text-sm font-medium text-foreground"
                    >
                      <span className="truncate">
                        {selectedCategories.length === 0
                          ? "Select categories"
                          : selectedCategories.join(", ")}
                      </span>
                      <svg
                        className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                          categoryDropdownOpen ? "rotate-180" : ""
                        }`}
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>

                    {categoryDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full z-20 mt-1.5 max-h-52 overflow-y-auto rounded-2xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] p-2 shadow-xl space-y-1">
                        {CATEGORY_OPTIONS.map((cat) => {
                          const checked = selectedCategories.includes(cat);
                          return (
                            <label
                              key={cat}
                              className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                                checked
                                  ? "bg-[#0E1F3D]/10 text-[#0E1F3D] dark:text-[#E6DEC8]"
                                  : "hover:bg-muted/50 text-foreground"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCategory(cat)}
                                className="h-3.5 w-3.5 rounded accent-[#0E1F3D]"
                              />
                              <span>{cat}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => (isOnSpot ? setStep("basic-register") : router.back())}
                className="rounded-2xl border border-border bg-white dark:bg-[#0D1829] px-4 py-3.5 text-sm font-bold text-foreground"
              >
                ← Back
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 rounded-2xl bg-[#0E1F3D] py-3.5 text-sm font-bold text-[#F7F4EE] shadow-lg shadow-[#0A1628]/25 transition-all hover:bg-[#1B3B7A] active:scale-[0.99] disabled:opacity-50"
              >
                {submitting
                  ? "Connecting…"
                  : connectAllBusiness
                    ? "Connect All & Enter →"
                    : "Connect & Enter →"}
              </button>
            </div>
          </form>
        </>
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
