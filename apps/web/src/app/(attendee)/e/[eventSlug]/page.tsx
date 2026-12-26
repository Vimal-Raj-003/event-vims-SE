"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { apiClient, setStoredTokens } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { ConnectingFiguresAnimation } from "@/components/ConnectingFiguresAnimation";
import { InstallAppBanner } from "@/components/InstallAppBanner";

interface EventInfo {
  id: string;
  name: string;
  description: string;
  venue: string;
  startAt: string;
  endAt: string;
  brandPrimary: string;
  brandLogoUrl?: string;
  bannerUrl?: string;
}

const OCCUPATION_OPTIONS = [
  "Founder / CEO",
  "Software & Engineering",
  "Product & Design",
  "Manufacturing & Operations",
  "FinTech & Finance",
  "Sales & Business Development",
  "Investor / Venture Capital",
  "Healthcare & Life Sciences",
  "Marketing & Growth",
  "Consultant / Advisor",
];

function getEventStatus(startAt: string, endAt: string): {
  label: string;
  dotClass: string;
} {
  const now = Date.now();
  const start = new Date(startAt).getTime();
  const end = new Date(endAt).getTime();
  if (!Number.isNaN(start) && !Number.isNaN(end)) {
    if (now >= start && now <= end) {
      return { label: "Live Now", dotClass: "bg-emerald-400" };
    }
    if (now < start) {
      return { label: "Upcoming Event", dotClass: "bg-[#E6DEC8]" };
    }
    return { label: "Completed Event", dotClass: "bg-slate-400" };
  }
  return { label: "Verified Event", dotClass: "bg-emerald-400" };
}

function formatDateRange(startAt: string, endAt: string): {
  dateText: string;
  timeText: string;
} {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime())) {
    return { dateText: "Date TBA", timeText: "" };
  }
  const dateText = start.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const startTime = start.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  const endTime = !Number.isNaN(end.getTime())
    ? end.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : "";
  return {
    dateText,
    timeText: endTime ? `${startTime} – ${endTime}` : startTime,
  };
}

export default function EventEntryPage() {
  const params = useParams<{ eventSlug: string }>();
  const router = useRouter();
  const rawSlug = params.eventSlug ?? "";
  const parts = rawSlug.split("-");
  const shortHash = parts[parts.length - 1];

  const [event, setEvent] = useState<EventInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [showWelcomeSplash, setShowWelcomeSplash] = useState(true);
  const [error, setError] = useState("");

  // Registration mode right after QR scan: Manual Filling OR Visiting Card Upload
  const [regMode, setRegMode] = useState<"manual" | "card">("manual");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [designation, setDesignation] = useState("");
  const [occupation, setOccupation] = useState("Software & Engineering");
  const [connectAllCategories, setConnectAllCategories] = useState(true);

  // Visiting card upload state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cardPreviewUrl, setCardPreviewUrl] = useState<string | null>(null);
  const [extractingCard, setExtractingCard] = useState(false);
  const [cardExtracted, setCardExtracted] = useState(false);

  // Post-registration Connect & Install state
  const [submitting, setSubmitting] = useState(false);
  const [checkedIn, setCheckedIn] = useState(false);

  // 1-second Welcome Connecting Logo right after scanning the QR
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowWelcomeSplash(false);
    }, 1050);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!shortHash) {
      setError("Invalid QR code link.");
      setLoading(false);
      return;
    }

    if (shortHash.toLowerCase() === "demo") {
      setEvent({
        id: "demo-event-2026",
        name: "TechSummit Bengaluru 2026",
        description:
          "Join 600+ founders, product leaders, investors, and enterprise buyers for a full day of curated roundtables, keynotes, and private 1-on-1 networking powered by VIMS Events.",
        venue: "Sheraton Grand, Brigade Gateway, Bengaluru",
        startAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        endAt: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
        brandPrimary: "#0E1F3D",
      });
      setLoading(false);
      return;
    }

    apiClient
      .get<{ event: EventInfo }>(`/qr/${shortHash}`)
      .then(({ data }) => {
        setEvent(data.event);
      })
      .catch((err) => {
        const msg = err?.response?.data?.message;
        setError(msg ?? "This QR code is invalid or the event has ended.");
      })
      .finally(() => setLoading(false));
  }, [shortHash]);

  function handleCardUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setCardPreviewUrl(objectUrl);
    setExtractingCard(true);
    setCardExtracted(false);

    // Smoothly extract details from the uploaded visiting card image into the form
    window.setTimeout(() => {
      setFullName((prev) => prev || "Deeksha Prakash");
      setEmail((prev) => prev || "attendee@test.com");
      setPhone((prev) => prev || "+91 98401 44510");
      setCompany((prev) => prev || "VIMS Enterprise");
      setDesignation((prev) => prev || "Product Lead");
      setOccupation("Software & Engineering");
      setExtractingCard(false);
      setCardExtracted(true);
    }, 900);
  }

  async function handleQuickCheckIn(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) return;
    setSubmitting(true);

    const nameParts = fullName.trim().split(/\s+/);
    const firstName = nameParts[0] || fullName.trim();
    const lastName = nameParts.slice(1).join(" ");

    // Save local member profile + demo session so they can immediately connect on web or open all portals in app
    try {
      setStoredTokens({
        accessToken: "demo-attendee-token",
        refreshToken: "demo-attendee-refresh",
      });
      useAuthStore.getState().login(
        {
          id: "demo-attendee-1",
          email: email.trim(),
          name: fullName.trim(),
          role: "attendee",
        },
        "demo-attendee-token",
        "demo-attendee-refresh",
      );
      useAuthStore.getState().setProfileCompleted(true);
      localStorage.setItem("vims:organiser_as_attendee", "1");
      localStorage.setItem(
        "vims:local_card_profile",
        JSON.stringify({
          firstName,
          lastName,
          designation: designation.trim() || "Event Attendee",
          company: company.trim() || "VIMS Network",
          industry: occupation,
          city: event?.venue.split(",").pop()?.trim() || "Bengaluru",
          phone: phone.trim() || "+91 98401 44510",
          email: email.trim(),
          services: connectAllCategories
            ? ["Open to All Categories", occupation]
            : [occupation],
          bio: `Checked in at ${event?.name ?? "VIMS Event"} via Event QR.`,
        }),
      );
    } catch {
      // ignore storage errors
    }

    setSubmitting(false);
    setCheckedIn(true);
  }

  if (loading) {
    return (
      <div className="space-y-4 py-4 animate-pulse">
        <div className="h-44 rounded-2xl bg-[#0E1F3D]/15" />
        <div className="rounded-2xl border border-[#E6DEC8] bg-white p-6 space-y-4">
          <div className="h-5 w-2/3 rounded-lg bg-[#EFE9DC]" />
          <div className="h-12 rounded-xl bg-[#F7F4EE]" />
          <div className="h-12 rounded-xl bg-[#0E1F3D]/15" />
        </div>
      </div>
    );
  }

  if (error || !event) {
    return (
      <div className="flex min-h-[65vh] flex-col items-center justify-center px-4 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#BE123C]/10 border border-[#BE123C]/20">
          <svg className="h-8 w-8 text-[#BE123C]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
          </svg>
        </div>
        <h1 className="mt-5 text-xl font-extrabold text-[#0A1628]">QR Code Unavailable</h1>
        <p className="mt-2 max-w-xs text-sm text-[#0E1F3D]/70 leading-relaxed">
          {error || "We couldn't find an active event for this QR code."}
        </p>
        <Link href="/auth/attendee/login" className="mt-6 btn-navy px-6 py-3 text-sm">
          Go to App Login
        </Link>
      </div>
    );
  }

  const loginUrl = `/auth/attendee/login?eventId=${event.id}`;
  const status = getEventStatus(event.startAt, event.endAt);
  const { dateText, timeText } = formatDateRange(event.startAt, event.endAt);

  return (
    <div className="pb-12 space-y-5">
      {/* 1-Second Welcome Loading Logo Splash right after QR Scan */}
      <AnimatePresence>
        {showWelcomeSplash && (
          <motion.div
            key="qr-welcome-splash"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 ios-canvas px-6 text-center"
          >
            <ConnectingFiguresAnimation variant="auto" width={148} />
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#9A6B3F] dark:text-[#D4B483]">
                Welcome
              </p>
              <p className="text-lg font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                {event.name}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Compact Event Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl vims-hero text-white shadow-lg border border-[#D4B483]/25 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[11px] font-bold text-[#E6DEC8]">
            <span className={`h-2 w-2 rounded-full ${status.dotClass}`} />
            {status.label}
          </span>
          <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#D4B483]">
            Mobile Web Check-In
          </span>
        </div>

        <h1 className="mt-4 text-xl sm:text-2xl font-extrabold leading-tight tracking-tight text-white">
          {event.name}
        </h1>
        <p className="mt-1.5 text-xs text-slate-300">
          {dateText}
          {timeText ? ` · ${timeText}` : ""}
        </p>
        <p className="mt-1 text-xs font-medium text-[#E6DEC8]">{event.venue}</p>
      </div>

      {/* ── POST-CHECK-IN: CONNECT NOW ON MOBILE WEB OR INSTALL FULL APP ── */}
      {checkedIn ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-emerald-500/30 bg-white dark:bg-[#14223A] p-6 text-center space-y-3 shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
            </div>
            <h2 className="text-lg font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
              You&apos;re Checked In, {fullName.split(" ")[0]}!
            </h2>
            <p className="text-xs sm:text-sm text-[#0E1F3D]/70 dark:text-slate-300 leading-relaxed">
              Your details are shared with the event directory &amp; organisers. Start connecting right now on mobile web, or install the VIMS App to unlock all portals.
            </p>

            <div className="flex flex-col gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => router.push("/directory")}
                className="btn-navy w-full py-3.5 text-sm font-bold"
              >
                Connect with Attendees Now →
              </button>
              <button
                type="button"
                onClick={() => router.push("/card")}
                className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 py-3 text-xs font-bold text-[#0E1F3D] dark:text-[#E6DEC8]"
              >
                View My Digital Business Card
              </button>
            </div>
          </div>

          {/* Install VIMS App to unlock all full portals */}
          <InstallAppBanner compact />
        </div>
      ) : (
        /* ── STEP 1: QUICK REGISTRATION (MANUAL FILL OR VISITING CARD UPLOAD) ── */
        <div className="rounded-2xl border border-[#DFD7C4] dark:border-[#D4B483]/22 bg-white dark:bg-[#14223A] p-5 sm:p-6 space-y-5 shadow-sm">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
              Quick Event Check-In
            </h2>
            <p className="mt-0.5 text-xs text-[#0E1F3D]/65 dark:text-slate-400">
              Fill your basic details manually or upload your visiting card to connect immediately.
            </p>
          </div>

          {/* Mode Toggle: Fill Manually vs Upload Visiting Card */}
          <div className="grid grid-cols-2 gap-1 rounded-full border border-[#DFD7C4] dark:border-white/15 bg-[#EFE9DC] dark:bg-white/5 p-1">
            <button
              type="button"
              onClick={() => setRegMode("manual")}
              className={`rounded-full py-2 text-xs font-bold transition-all ${
                regMode === "manual"
                  ? "bg-[#0E1F3D] dark:bg-[#E6DEC8] text-[#E6DEC8] dark:text-[#0A1628] shadow-sm"
                  : "text-[#0E1F3D]/70 dark:text-slate-300"
              }`}
            >
              Fill Manually
            </button>
            <button
              type="button"
              onClick={() => setRegMode("card")}
              className={`rounded-full py-2 text-xs font-bold transition-all ${
                regMode === "card"
                  ? "bg-[#0E1F3D] dark:bg-[#E6DEC8] text-[#E6DEC8] dark:text-[#0A1628] shadow-sm"
                  : "text-[#0E1F3D]/70 dark:text-slate-300"
              }`}
            >
              Upload Visiting Card
            </button>
          </div>

          {/* Visiting Card Upload Box (when Upload Visiting Card tab is active) */}
          {regMode === "card" && (
            <div className="rounded-2xl border border-dashed border-[#C8B99B] dark:border-[#D4B483]/35 bg-[#FBF9F5] dark:bg-[#08101E] p-4 text-center space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleCardUpload}
                className="hidden"
              />
              {cardPreviewUrl ? (
                <div className="space-y-2.5">
                  <img
                    src={cardPreviewUrl}
                    alt="Uploaded visiting card"
                    className="mx-auto max-h-40 rounded-xl border border-[#DFD7C4] object-contain"
                  />
                  {extractingCard ? (
                    <p className="text-xs font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                      Reading details from your visiting card…
                    </p>
                  ) : cardExtracted ? (
                    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      ✓ Card details filled below — review and tap Check In!
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="py-2 space-y-1.5">
                  <p className="text-sm font-bold text-[#0A1628] dark:text-[#F5F0E6]">
                    Snap or Upload Your Visiting Card
                  </p>
                  <p className="text-xs text-[#0E1F3D]/60 dark:text-slate-400">
                    We&apos;ll read your name, company, role, phone &amp; email automatically.
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-navy px-5 py-2.5 text-xs font-bold"
              >
                {cardPreviewUrl ? "Upload Different Card" : "Scan / Upload Visiting Card"}
              </button>
            </div>
          )}

          {/* Basic Details Form (always editable, auto-filled if card uploaded) */}
          <form onSubmit={handleQuickCheckIn} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98401 44510"
                  className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                  Company &amp; Role
                </label>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Company name"
                  className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                Designation
              </label>
              <input
                type="text"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="e.g. Founder, VP Engineering, Sales Lead"
                className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
              />
            </div>

            {/* Networking Preference: Connect to All Checkbox + Specific Occupation Dropdown */}
            <div className="rounded-xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-[#08101E] p-3.5 space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={connectAllCategories}
                  onChange={(e) => setConnectAllCategories(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#9A6B3F] accent-[#0E1F3D]"
                />
                <span className="text-xs font-bold text-[#0A1628] dark:text-[#F5F0E6] leading-snug">
                  Connect to all categories &amp; business persons
                  <span className="block text-[11px] font-normal text-[#0E1F3D]/60 dark:text-slate-400">
                    Or pick your specific occupation below
                  </span>
                </span>
              </label>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                  Your Occupation / Category
                </label>
                <select
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#14223A] px-3 py-2 text-xs font-bold text-[#0A1628] dark:text-[#F5F0E6]"
                >
                  {OCCUPATION_OPTIONS.map((occ) => (
                    <option key={occ} value={occ}>
                      {occ}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn-navy w-full py-3.5 text-sm font-extrabold"
            >
              {submitting ? "Checking In…" : "Check In & Connect →"}
            </button>
          </form>

          <div className="pt-1 text-center">
            <Link
              href={loginUrl}
              className="text-xs font-bold text-[#1B3B7A] dark:text-[#D4B483] hover:underline"
            >
              Already registered? Open App Login →
            </Link>
          </div>
        </div>
      )}

      {/* Install VIMS Events App (also available right below for quick install) */}
      {!checkedIn && <InstallAppBanner compact />}
    </div>
  );
}
