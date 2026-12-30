"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { apiClient } from "@/lib/api-client";
import { usePublicAppOrigin } from "@/lib/public-origin";
import { VimsLogo } from "@/components/VimsLogo";
import { InstallAppBanner } from "@/components/InstallAppBanner";

interface PublicEventDetail {
  id: string;
  name: string;
  slug: string;
  shortHash: string;
  description: string;
  startAt: string;
  endAt: string;
  venue: string;
  venueMapUrl?: string | null;
  expectedCount?: number | null;
  status: string;
  bucket: "LIVE" | "UPCOMING" | "PAST";
  organiserName: string;
  organisation: string;
  attendeeCount: number;
  topIndustries: Array<{ industry: string; count: number }>;
}

const BUSINESS_CATEGORIES = [
  "Technology / SaaS",
  "AI & Data",
  "FinTech / Finance",
  "Healthcare",
  "Manufacturing",
  "Real Estate",
  "Retail / E-Commerce",
  "Consulting / Legal",
  "Marketing / Media",
  "Education",
  "Logistics",
  "Other",
];

const fieldCls =
  "w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-[#0E1F3D] dark:focus:border-[#D4B483] focus:outline-none";

export default function PublicEventInvitePage() {
  const params = useParams<{ eventSlug: string }>();
  const slugOrId = params.eventSlug ?? "";

  const [event, setEvent] = useState<PublicEventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<"invite" | "organiser" | null>(null);

  // Pre-registration state (Step 1: Basic -> Step 2: Business -> Done)
  const [regStep, setRegStep] = useState<1 | 2 | 3>(1);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [designation, setDesignation] = useState("");
  const [industry, setIndustry] = useState("Technology / SaaS");
  const [city, setCity] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [regError, setRegError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const { data } = await apiClient.get<PublicEventDetail>(
          `/public/events/by-slug/${encodeURIComponent(slugOrId)}`,
        );
        if (!cancelled) setEvent(data);
      } catch {
        try {
          const { data } = await apiClient.get<
            Array<{
              id: string;
              name: string;
              slug?: string;
              venue: string;
              startAt: string;
              endAt: string;
              organiserName?: string;
              organisation?: string;
              bucket?: "LIVE" | "UPCOMING" | "PAST";
            }>
          >("/public/events/active");
          const first = Array.isArray(data) ? data[0] : null;
          if (!cancelled && first) {
            setEvent({
              id: first.id,
              name: first.name,
              slug: first.slug || first.id,
              shortHash: "",
              description:
                "Connect with founders, executives, and business leaders attending this event. Pre-register now and check in smoothly on event day.",
              startAt: first.startAt,
              endAt: first.endAt,
              venue: first.venue,
              venueMapUrl: null,
              expectedCount: 250,
              status: "PUBLISHED",
              bucket: first.bucket ?? "LIVE",
              organiserName: first.organiserName || "Event Organiser",
              organisation: first.organisation || "VIMS Events",
              attendeeCount: 0,
              topIndustries: [],
            });
          }
        } catch {
          if (!cancelled) setEvent(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [slugOrId]);

  const origin = usePublicAppOrigin();
  const pageUrl = `${origin}/invite/${event?.slug || slugOrId}`;
  const organiserUrl = event ? `${origin}/events/${event.id}` : `${origin}/login`;

  function copyLink(url: string, key: "invite" | "organiser") {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  }

  async function handleShare() {
    if (!event) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: event.name,
          text: `Register for ${event.name} at ${event.venue}`,
          url: pageUrl,
        });
        return;
      } catch {
        // cancelled
      }
    }
    copyLink(pageUrl, "invite");
  }

  function handleBasicNext(e: FormEvent) {
    e.preventDefault();
    setRegError("");
    if (!fullName.trim() || !email.trim() || !phone.trim()) {
      setRegError("Please enter your Name, Email, and Contact number.");
      return;
    }
    setRegStep(2);
  }

  async function handleCompletePreRegister(skipBusiness = false) {
    if (!event || submitting) return;
    setRegError("");
    setSubmitting(true);
    try {
      const parts = fullName.trim().split(/\s+/);
      const firstName = parts[0] || fullName.trim();
      const lastName = parts.slice(1).join(" ");

      await apiClient.post("/auth/attendee/quick-onboard", {
        eventId: event.id,
        firstName,
        lastName,
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        company: skipBusiness ? "" : company.trim(),
        designation: skipBusiness ? "" : designation.trim(),
        industry: skipBusiness ? "" : industry.trim(),
        businessType: skipBusiness ? "Business" : industry.trim() || "Business",
        city: skipBusiness ? "" : city.trim(),
      });

      setRegStep(3);
      setEvent((prev) =>
        prev ? { ...prev, attendeeCount: (prev.attendeeCount ?? 0) + 1 } : prev,
      );
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data
        ?.message;
      setRegError(
        Array.isArray(msg)
          ? msg.join(", ")
          : typeof msg === "string"
            ? msg
            : "Could not complete registration. Please check your details and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen ios-canvas flex items-center justify-center">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0D9488]/30 border-t-[#0D9488]" />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="min-h-screen ios-canvas flex items-center justify-center p-4">
        <div className="w-full max-w-[400px] rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-6 text-center space-y-3">
          <h1 className="text-lg font-extrabold text-foreground">Event Not Found</h1>
          <p className="text-xs text-muted-foreground">
            This event invitation link may have expired or been removed.
          </p>
          <Link
            href="/login"
            className="inline-flex rounded-2xl bg-[#0E1F3D] px-5 py-2.5 text-xs font-bold text-[#F7F4EE]"
          >
            Login to VIMS
          </Link>
        </div>
      </div>
    );
  }

  const start = new Date(event.startAt);
  const dateFormatted = !Number.isNaN(start.getTime())
    ? start.toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "Upcoming Event";
  const timeFormatted = !Number.isNaN(start.getTime())
    ? start.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true })
    : "10:00 AM";

  const statusBadge =
    event.bucket === "LIVE"
      ? { label: "Live Now", dot: "bg-emerald-400 animate-pulse" }
      : event.bucket === "UPCOMING"
        ? { label: "Open for Registration", dot: "bg-sky-400" }
        : { label: "Past Event", dot: "bg-slate-400" };

  return (
    <div className="min-h-screen ios-canvas flex justify-center">
      <div className="relative flex min-h-screen w-full max-w-[430px] flex-col bg-[#F7F4EE] dark:bg-[#050911] sm:my-4 sm:min-h-[calc(100vh-2rem)] sm:rounded-[34px] sm:border sm:border-[#DFD7C4] dark:sm:border-[#D4B483]/25 sm:shadow-[0_24px_70px_-18px_rgba(10,22,40,0.35)] overflow-x-clip">
        {/* Clean Brand Header */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[#E6DEC8] dark:border-white/10 ios-glass px-4 sm:rounded-t-[34px]">
          <Link href="/" className="flex items-center gap-2">
            <VimsLogo size={32} variant="onLight" />
            <span className="text-sm font-extrabold tracking-tight text-foreground">
              VIMS <span className="text-[#0D9488] dark:text-[#5EEAD4]">Events</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={handleShare}
            className="rounded-full bg-[#0E1F3D]/10 dark:bg-white/10 px-3 py-1 text-[11px] font-bold text-foreground"
          >
            Share ↗
          </button>
        </header>

        <main className="flex-1 space-y-4 px-4 py-5 pb-10">
          {/* Event Hero Banner */}
          <div className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-5 text-white shadow-xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
                <span className={`h-1.5 w-1.5 rounded-full ${statusBadge.dot}`} />
                {statusBadge.label}
              </span>
              <span className="text-[11px] font-semibold text-[#D4B483] truncate max-w-[160px]">
                {event.organisation}
              </span>
            </div>

            <h1 className="text-2xl font-extrabold tracking-tight leading-tight">{event.name}</h1>

            <p className="text-xs text-slate-300">
              {dateFormatted} · <span className="font-bold text-[#5EEAD4]">{timeFormatted}</span>
            </p>
            <p className="text-xs text-slate-300">
              {event.venue} · Hosted by <span className="font-bold text-white">{event.organiserName}</span>
            </p>
          </div>

          {/* Quick Unified VIMS Account Banner */}
          <div className="rounded-3xl border border-[#0D9488]/30 bg-white dark:bg-[#0D1829] p-4 shadow-sm space-y-2.5">
            <p className="text-xs font-extrabold text-foreground">
              Have a VIMS account? Join directly after signing in
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Link
                href={`/login?redirect=${encodeURIComponent(`/e/${event.slug || event.id}`)}`}
                className="rounded-xl bg-[#0E1F3D] py-2.5 text-center text-xs font-extrabold text-[#F7F4EE]"
              >
                Login to Join
              </Link>
              <Link
                href={`/register?redirect=${encodeURIComponent(`/e/${event.slug || event.id}`)}`}
                className="rounded-xl border border-[#DFD7C4] dark:border-white/15 py-2.5 text-center text-xs font-bold text-foreground"
              >
                Create Account
              </Link>
            </div>
          </div>

          {/* ── Quick Event Pre-Registration Card ── */}
          <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-5 space-y-4 shadow-sm">
            {regStep === 3 ? (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
                  <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                </div>
                <div>
                  <span className="inline-flex rounded-full bg-emerald-100 text-emerald-800 px-3 py-0.5 text-[10px] font-extrabold uppercase">
                    Pre-Registered ✓
                  </span>
                  <h2 className="mt-2 text-lg font-extrabold text-foreground">
                    You&apos;re Registered for {event.name}!
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                    Your details are saved for <strong className="text-foreground">{email}</strong>.
                    On Event Day, simply scan the Venue Check-In QR, verify via Email OTP, and connect with attendees immediately.
                  </p>
                </div>

                {/* Install App prompt for better service & usage */}
                <InstallAppBanner compact />

                <Link
                  href={`/e/${event.slug || event.id}`}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0D9488] py-3 text-xs font-extrabold text-white shadow-md"
                >
                  At the Venue Now? Check In via Email OTP →
                </Link>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
                      Event Registration
                    </p>
                    <h2 className="text-base font-extrabold text-foreground">
                      {regStep === 1 ? "Step 1: Basic Details" : "Step 2: Business Details"}
                    </h2>
                  </div>
                  <span className="rounded-full bg-[#EFE9DC] dark:bg-white/10 px-2.5 py-1 text-[10px] font-bold text-foreground">
                    {regStep} / 2
                  </span>
                </div>

                {regError && (
                  <div className="rounded-2xl border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-xs font-semibold text-destructive">
                    {regError}
                  </div>
                )}

                {regStep === 1 ? (
                  <form onSubmit={handleBasicNext} className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-foreground mb-1">
                        Full Name <span className="text-destructive">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Karthik Rajan"
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-foreground mb-1">
                        Email Address <span className="text-destructive">*</span>
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@company.com"
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-foreground mb-1">
                        Contact / Mobile <span className="text-destructive">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className={fieldCls}
                      />
                    </div>

                    <button
                      type="submit"
                      className="w-full rounded-2xl bg-[#0E1F3D] py-3.5 text-sm font-extrabold text-[#F7F4EE] shadow-md hover:bg-[#1B3B7A]"
                    >
                      Continue to Business Details →
                    </button>

                    <button
                      type="button"
                      disabled={submitting || !fullName.trim() || !email.trim() || !phone.trim()}
                      onClick={() => handleCompletePreRegister(true)}
                      className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 py-2.5 text-xs font-bold text-foreground disabled:opacity-40"
                    >
                      {submitting ? "Registering…" : "Quick Register (Basic Details Only)"}
                    </button>
                  </form>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-muted-foreground">
                      Save your business profile once — on Event Day, just scan &amp; login with OTP!
                    </p>
                    <div>
                      <label className="block text-xs font-bold text-foreground mb-1">Company / Business</label>
                      <input
                        type="text"
                        value={company}
                        onChange={(e) => setCompany(e.target.value)}
                        placeholder="e.g. VIMS Enterprise"
                        className={fieldCls}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-foreground mb-1">Designation / Role</label>
                      <input
                        type="text"
                        value={designation}
                        onChange={(e) => setDesignation(e.target.value)}
                        placeholder="e.g. Founder & CEO"
                        className={fieldCls}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-bold text-foreground mb-1">Category</label>
                        <select
                          value={industry}
                          onChange={(e) => setIndustry(e.target.value)}
                          className={fieldCls}
                        >
                          {BUSINESS_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-foreground mb-1">City</label>
                        <input
                          type="text"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="Chennai"
                          className={fieldCls}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setRegStep(1)}
                        className="rounded-2xl border border-[#DFD7C4] dark:border-white/15 py-3 text-xs font-bold text-foreground"
                      >
                        ← Back
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleCompletePreRegister(false)}
                        className="col-span-2 rounded-2xl bg-[#0D9488] py-3 text-xs font-extrabold text-white shadow-md disabled:opacity-50"
                      >
                        {submitting ? "Saving…" : "Complete Registration ✓"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-border/60 text-center">
                  <Link
                    href={`/e/${event.slug || event.id}`}
                    className="text-xs font-bold text-[#0D9488] hover:underline"
                  >
                    Already registered or at the venue? Check In via OTP →
                  </Link>
                </div>
              </>
            )}
          </div>

          {/* Install Mobile App Banner */}
          {regStep !== 3 && <InstallAppBanner compact />}

          {/* Detailed Schedule & Venue Card */}
          <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 space-y-3.5 shadow-sm">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
              Event Details
            </p>

            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#D4B483]/15 text-[#9A6B3F] dark:text-[#D4B483]">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Venue</p>
                <p className="text-sm font-bold text-foreground">{event.venue}</p>
                {event.venueMapUrl && (
                  <a
                    href={event.venueMapUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex text-xs font-bold text-[#0D9488] underline"
                  >
                    Open in Google Maps ↗
                  </a>
                )}
              </div>
            </div>

            {event.description && (
              <div className="border-t border-border/60 pt-3 space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  About This Event
                </p>
                <p className="text-xs leading-relaxed text-foreground/90">{event.description}</p>
              </div>
            )}
          </div>

          {/* Share Invite Card */}
          <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 flex items-center gap-3 shadow-sm">
            <div className="shrink-0 rounded-xl bg-white p-1.5 shadow-sm border border-[#EFE9DC]">
              <QRCodeSVG value={pageUrl} size={56} level="M" bgColor="#FFFFFF" fgColor="#0A1628" />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-foreground">Share Invite Link</p>
                <span className="rounded-full bg-[#0D9488]/12 px-2 py-0.5 text-[10px] font-extrabold text-[#0D9488]">
                  {event.attendeeCount} Registered
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => copyLink(pageUrl, "invite")}
                  className="rounded-xl bg-[#0E1F3D] px-3 py-1.5 text-[11px] font-bold text-[#F7F4EE]"
                >
                  {copied === "invite" ? "Copied ✓" : "Copy Link"}
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className="rounded-xl bg-[#0D9488] px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  Share
                </button>
              </div>
            </div>
          </div>

          {/* Organiser Link */}
          <div className="rounded-3xl border border-[#D4B483]/40 bg-white dark:bg-[#0D1829] p-4 flex items-center justify-between gap-3 shadow-sm">
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
                Organiser Access
              </p>
              <p className="text-xs font-bold text-foreground">Manage this event</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => copyLink(organiserUrl, "organiser")}
                className="rounded-xl border border-[#DFD7C4] dark:border-white/15 px-2.5 py-2 text-[11px] font-bold text-foreground"
              >
                {copied === "organiser" ? "Copied ✓" : "Copy"}
              </button>
              <Link
                href={`/events/${event.id}`}
                className="rounded-xl bg-[#0E1F3D] px-3 py-2 text-[11px] font-extrabold text-[#F7F4EE]"
              >
                Manage →
              </Link>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
