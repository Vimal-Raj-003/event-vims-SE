"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { apiClient, getStoredTokens, setStoredTokens } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { InstallAppBanner } from "@/components/InstallAppBanner";
import { showToast } from "@/hooks/use-toast";

interface EventInfo {
  id: string;
  name: string;
  slug: string;
  description: string;
  venue: string;
  startAt: string;
  endAt: string;
  bucket: "LIVE" | "UPCOMING" | "PAST";
  attendeeCount: number;
  organisation?: string;
}

type CheckInStep = "email" | "otp" | "verified" | "business";

interface VerifiedProfile {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company: string;
  designation: string;
  industry: string;
  city: string;
}

function formatDateRange(startAt: string): string {
  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) return "Live Event";
  return start.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function EventQrEntryPage() {
  const params = useParams<{ eventSlug: string }>();
  const router = useRouter();
  const rawSlug = params.eventSlug ?? "";

  const [event, setEvent] = useState<EventInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [serverIssue, setServerIssue] = useState(false);

  // Inline QR Check-in state (mirrors the Flutter mobile app flow!)
  const [step, setStep] = useState<CheckInStep>("email");
  const [identifier, setIdentifier] = useState("");
  const [maskedContact, setMaskedContact] = useState("");
  const [otpMessage, setOtpMessage] = useState("");
  const [otp, setOtp] = useState("");
  const [isRegistered, setIsRegistered] = useState(false);
  const [walkInToken, setWalkInToken] = useState("");
  const [businessMode, setBusinessMode] = useState<"manual" | "card">("manual");
  const [scanningCard, setScanningCard] = useState(false);
  const [profile, setProfile] = useState<VerifiedProfile>({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    company: "",
    designation: "",
    industry: "",
    city: "",
  });

  const [submitting, setSubmitting] = useState(false);
  const [joiningEvent, setJoiningEvent] = useState(false);
  const [error, setError] = useState("");
  const cardInputRef = useRef<HTMLInputElement>(null);

  const { isAuthenticated, user, login } = useAuthStore();
  const hasSession = Boolean(isAuthenticated || getStoredTokens()?.accessToken);

  async function handleJoinAuthenticatedEvent() {
    if (!event || joiningEvent) return;
    setError("");
    setJoiningEvent(true);
    try {
      const { data } = await apiClient.post<{
        accessToken: string;
        refreshToken: string;
        attendeeId: string;
        eventId: string;
        eventName?: string;
        profileCompleted?: boolean;
      }>(`/auth/events/${event.id}/join`);

      setStoredTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
      });
      if (user) {
        login(
          {
            ...user,
            eventId: data.eventId,
            attendeeId: data.attendeeId,
          },
          data.accessToken,
          data.refreshToken,
          data.profileCompleted ?? true,
        );
      }
      router.replace("/home");
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(`/e/${rawSlug}`)}`);
        return;
      }
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? "Could not join this event. Please try again.");
    } finally {
      setJoiningEvent(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function loadEvent() {
      setLoading(true);
      setServerIssue(false);

      for (let attempt = 0; attempt < 3; attempt++) {
        if (cancelled) return;
        let sawServerError = false;

        try {
          const { data } = await apiClient.get<{
            id: string;
            name: string;
            slug: string;
            description?: string;
            venue: string;
            startAt: string;
            endAt: string;
            bucket?: "LIVE" | "UPCOMING" | "PAST";
            attendeeCount?: number;
            organisation?: string;
          }>(`/public/events/by-slug/${encodeURIComponent(rawSlug)}`);

          if (!cancelled && data?.id) {
            setEvent({
              id: data.id,
              name: data.name,
              slug: data.slug || data.id,
              description:
                data.description ||
                "Enter your email or mobile number to verify your check-in for this event.",
              venue: data.venue,
              startAt: data.startAt,
              endAt: data.endAt,
              bucket: data.bucket ?? "LIVE",
              attendeeCount: data.attendeeCount ?? 0,
              organisation: data.organisation,
            });
            setLoading(false);
            return;
          }
        } catch (err: unknown) {
          const status = (err as { response?: { status?: number } })?.response?.status;
          if (!status || status >= 500) sawServerError = true;
        }

        try {
          const { data } = await apiClient.get<
            Array<{
              id: string;
              name: string;
              venue: string;
              startAt: string;
              endAt: string;
              slug?: string;
              bucket?: "LIVE" | "UPCOMING" | "PAST";
              organisation?: string;
            }>
          >("/public/events/active");

          const list = Array.isArray(data) ? data : [];
          const matched =
            list.find(
              (e) =>
                e.id === rawSlug ||
                e.slug === rawSlug ||
                (rawSlug === "techsummit-2026-demo" && e.id === "demo-event-2026"),
            ) ?? list[0];

          if (!cancelled && matched) {
            setEvent({
              id: matched.id,
              name: matched.name,
              slug: matched.slug || matched.id,
              description: "Enter your email or mobile number to check in for this event.",
              venue: matched.venue,
              startAt: matched.startAt,
              endAt: matched.endAt,
              bucket: matched.bucket ?? "LIVE",
              attendeeCount: 0,
              organisation: matched.organisation,
            });
            setLoading(false);
            return;
          }
        } catch (err: unknown) {
          const status = (err as { response?: { status?: number } })?.response?.status;
          if (!status || status >= 500) sawServerError = true;
        }

        if (sawServerError && attempt < 2) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }

        if (!cancelled) {
          setServerIssue(sawServerError);
          setEvent(null);
          setLoading(false);
        }
        return;
      }
    }
    loadEvent();
    return () => {
      cancelled = true;
    };
  }, [rawSlug, loadAttempt]);

  useEffect(() => {
    function retryIfEmpty() {
      if (document.visibilityState === "visible" && !event && !loading) {
        setLoadAttempt((n) => n + 1);
      }
    }
    document.addEventListener("visibilitychange", retryIfEmpty);
    window.addEventListener("pageshow", retryIfEmpty);
    return () => {
      document.removeEventListener("visibilitychange", retryIfEmpty);
      window.removeEventListener("pageshow", retryIfEmpty);
    };
  }, [event, loading]);

  const trimmed = identifier.trim();
  const isValidIdentifier = trimmed.includes("@") || trimmed.replace(/\D/g, "").length >= 10;

  async function handleSendOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!event || !isValidIdentifier || submitting) return;
    setError("");
    setSubmitting(true);
    try {
      const { data } = await apiClient.post<{
        sent?: boolean;
        maskedContact?: string;
        maskedEmail?: string;
        message?: string;
      }>("/auth/attendee/send-otp", {
        eventSlug: event.slug || event.id,
        identifier: trimmed,
      });

      setMaskedContact(data?.maskedContact || data?.maskedEmail || trimmed);
      setOtpMessage(data?.message || "A 6-digit verification code has been sent.");
      setOtp("");
      setStep("otp");
      showToast("6-digit OTP sent");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? "Could not send verification OTP. Please check your email or mobile.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!event || otp.trim().length < 6 || submitting) return;
    setError("");
    setSubmitting(true);
    try {
      const { data } = await apiClient.post<{
        verified?: boolean;
        registered?: boolean;
        accessToken?: string;
        walkInToken?: string;
        verifiedEmail?: string;
        verifiedMobile?: string;
        user?: {
          id: string;
          eventId?: string;
          firstName?: string;
          lastName?: string;
          email?: string;
          phone?: string;
          company?: string;
          designation?: string;
          industry?: string;
          city?: string;
          profileCompleted?: boolean;
        };
      }>("/auth/attendee/verify-otp", {
        eventSlug: event.slug || event.id,
        identifier: trimmed,
        otp: otp.trim(),
      });

      if (data?.registered && data.accessToken && data.user) {
        setStoredTokens({ accessToken: data.accessToken, refreshToken: "" });
        login(
          {
            id: data.user.id,
            email: data.user.email || trimmed,
            name: `${data.user.firstName || ""} ${data.user.lastName || ""}`.trim() || "Attendee",
            mobile: data.user.phone || "",
            role: "attendee",
            eventId: data.user.eventId || event.id,
            attendeeId: data.user.id,
            capabilities: { attendee: true, organiser: false, admin: false },
          },
          data.accessToken,
          "",
          Boolean(data.user.profileCompleted),
        );
        setIsRegistered(true);
        setProfile({
          firstName: data.user.firstName || "",
          lastName: data.user.lastName || "",
          email: data.user.email || (trimmed.includes("@") ? trimmed : ""),
          phone: data.user.phone || (!trimmed.includes("@") ? trimmed : ""),
          company: data.user.company || "",
          designation: data.user.designation || "",
          industry: data.user.industry || "",
          city: data.user.city || "",
        });
        setStep("verified");
        showToast("Email verified — you are registered!");
        return;
      }

      // Not registered yet -> walk-in flow
      setIsRegistered(false);
      setWalkInToken(data?.walkInToken || "");
      setProfile((prev) => ({
        ...prev,
        email: data?.verifiedEmail || (trimmed.includes("@") ? trimmed : prev.email),
        phone: data?.verifiedMobile || (!trimmed.includes("@") ? trimmed : prev.phone),
      }));
      setStep("verified");
      showToast("Verified — complete quick registration to join");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? "Invalid or expired OTP. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCardUpload(file: File | null) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("Visiting card image must be under 5 MB.");
      return;
    }
    setError("");
    setScanningCard(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const { data } = await apiClient.post<{
        firstName?: string;
        lastName?: string;
        fullName?: string;
        name?: string;
        email?: string;
        phone?: string;
        mobile?: string;
        company?: string;
        designation?: string;
        industry?: string;
        city?: string;
      }>("/ocr/scan-card", form, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      const full = (data?.fullName || data?.name || "").trim();
      const parts = full ? full.split(/\s+/) : [];
      setProfile((prev) => ({
        firstName: data?.firstName || parts[0] || prev.firstName,
        lastName: data?.lastName || parts.slice(1).join(" ") || prev.lastName,
        email: data?.email || prev.email,
        phone: data?.phone || data?.mobile || prev.phone,
        company: data?.company || prev.company,
        designation: data?.designation || prev.designation,
        industry: data?.industry || prev.industry,
        city: data?.city || prev.city,
      }));
      setBusinessMode("manual");
      showToast("Visiting card scanned — review & confirm details");
    } catch {
      setError("Could not read visiting card automatically. You can fill details manually below.");
      setBusinessMode("manual");
    } finally {
      setScanningCard(false);
    }
  }

  async function handleSaveBusinessDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!event || submitting) return;
    if (!profile.firstName.trim()) {
      setError("Please enter your first name.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      if (isRegistered) {
        await apiClient.patch("/attendees/me", {
          firstName: profile.firstName.trim(),
          lastName: profile.lastName.trim(),
          phone: profile.phone.trim(),
          company: profile.company.trim(),
          designation: profile.designation.trim(),
          industry: profile.industry.trim(),
          city: profile.city.trim(),
          profileCompleted: true,
        });
        showToast("Checked in! Welcome to the event.");
        router.replace("/home");
        return;
      }

      const { data } = await apiClient.post<{
        accessToken: string;
        user: {
          id: string;
          eventId?: string;
          firstName?: string;
          lastName?: string;
          email?: string;
          phone?: string;
        };
      }>("/auth/attendee/walkin", {
        eventSlug: event.slug || event.id,
        firstName: profile.firstName.trim(),
        lastName: profile.lastName.trim(),
        email: profile.email.trim(),
        phone: profile.phone.trim(),
        walkInToken,
        company: profile.company.trim(),
        designation: profile.designation.trim(),
        industry: profile.industry.trim(),
        city: profile.city.trim(),
      });

      if (data?.accessToken) {
        setStoredTokens({ accessToken: data.accessToken, refreshToken: "" });
        login(
          {
            id: data.user?.id || "",
            email: data.user?.email || profile.email,
            name: `${profile.firstName} ${profile.lastName}`.trim(),
            mobile: data.user?.phone || profile.phone,
            role: "attendee",
            eventId: data.user?.eventId || event.id,
            attendeeId: data.user?.id,
            capabilities: { attendee: true, organiser: false, admin: false },
          },
          data.accessToken,
          "",
          true,
        );
      }
      showToast("Registered & checked in!");
      router.replace("/home");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? "Could not save your details. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0D9488]/25 border-t-[#0D9488]" />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="rounded-3xl ios-glass p-6 text-center space-y-3">
        <h1 className="text-lg font-extrabold text-foreground">
          {serverIssue ? "Could Not Reach Event Server" : "Event Not Found"}
        </h1>
        <p className="text-xs text-muted-foreground">
          {serverIssue
            ? "The server was still starting or temporarily busy. Tap Retry to load the event."
            : "This event QR code is no longer active. Please scan the latest venue QR or pick an event."}
        </p>
        <div className="flex items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => setLoadAttempt((n) => n + 1)}
            className="inline-flex rounded-2xl bg-[#0D9488] px-5 py-2.5 text-xs font-bold text-white"
          >
            Retry
          </button>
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

  return (
    <div className="space-y-5">
      {/* Event Hero Card */}
      <div className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-5 text-white shadow-xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            {event.bucket === "LIVE" ? "Live Event Check-In" : "Event QR Verified"}
          </div>
          {event.attendeeCount > 0 && (
            <span className="rounded-full bg-[#0D9488]/25 border border-[#5EEAD4]/30 px-2.5 py-0.5 text-[10px] font-bold text-[#5EEAD4] tabular-nums">
              {event.attendeeCount} Members
            </span>
          )}
        </div>

        <div>
          <h1 className="text-2xl font-extrabold tracking-tight leading-tight">{event.name}</h1>
          <p className="mt-1.5 text-xs text-slate-300 flex items-center gap-1.5">
            <svg className="h-3.5 w-3.5 shrink-0 text-[#D4B483]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
            </svg>
            <span className="truncate">{event.venue} · {formatDateRange(event.startAt)}</span>
          </p>
        </div>
      </div>

      {/* One-Tap Signed-In Event Join Card (only when already logged in & on initial step) */}
      {hasSession && step === "email" && (
        <div className="rounded-[28px] border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-5 shadow-sm space-y-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[10px] font-bold">
              Signed in as {user?.name || user?.email || "VIMS Member"}
            </span>
            <h2 className="text-base font-extrabold text-foreground">
              Join {event.name} with your VIMS account
            </h2>
            <p className="text-xs text-muted-foreground">
              Tap once to check in and enter event networking immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={handleJoinAuthenticatedEvent}
            disabled={joiningEvent}
            className="w-full rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-md hover:brightness-110 transition-all disabled:opacity-50"
          >
            {joiningEvent ? "Joining event…" : "Join Event & Enter Networking →"}
          </button>
        </div>
      )}

      {/* Interactive QR Check-In Card — Soft Neumorphic + Liquid Glass */}
      <div className="rounded-[28px] vims-neo-card p-6 space-y-5">
        {error && (
          <div className="rounded-2xl border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-xs font-semibold text-destructive">
            {error}
          </div>
        )}

        <AnimatePresence mode="wait">
          {step === "email" && (
            <motion.div
              key="step-email"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="space-y-5"
            >
              <div className="flex flex-col items-center text-center space-y-2">
                <div className="vims-neo-badge flex h-14 w-14 items-center justify-center rounded-full text-[#0E1F3D] dark:text-[#E6DEC8]">
                  <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
                  </svg>
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-foreground tracking-tight">
                    Enter Email or Mobile
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    We&apos;ll send a quick OTP to verify your check-in and check if you&apos;re pre-registered.
                  </p>
                </div>
              </div>

              <form onSubmit={handleSendOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="qr-identifier" className="block pl-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Email or Mobile Number
                  </label>
                  <input
                    id="qr-identifier"
                    type="text"
                    required
                    autoComplete="email"
                    placeholder="e.g. you@company.com or 9876500001"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="vims-neo-input w-full rounded-full px-5 py-3.5 text-sm font-medium"
                  />
                </div>

                <button
                  type="submit"
                  disabled={!isValidIdentifier || submitting}
                  className="vims-neo-btn w-full rounded-full py-3.5 text-sm font-extrabold disabled:opacity-50"
                >
                  {submitting ? "Sending OTP…" : "Send OTP →"}
                </button>
              </form>
            </motion.div>
          )}

          {step === "otp" && (
            <motion.div
              key="step-otp"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="space-y-5"
            >
              <div className="text-center space-y-1.5">
                <span className="inline-flex rounded-full bg-[#0D9488]/12 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#0D9488] dark:text-[#5EEAD4]">
                  OTP Verification
                </span>
                <h2 className="text-lg font-extrabold text-foreground">Enter 6-Digit Code</h2>
                <p className="text-xs text-muted-foreground">
                  {otpMessage} {maskedContact ? `(${maskedContact})` : ""}
                </p>
              </div>

              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  autoFocus
                  placeholder="• • • • • •"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="vims-neo-input w-full rounded-2xl px-5 py-4 text-center text-2xl font-extrabold tracking-[0.45em]"
                />

                <button
                  type="submit"
                  disabled={otp.length < 6 || submitting}
                  className="vims-neo-btn w-full rounded-full py-3.5 text-sm font-extrabold disabled:opacity-50"
                >
                  {submitting ? "Verifying…" : "Verify OTP →"}
                </button>

                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setError("");
                      setStep("email");
                    }}
                    className="font-semibold text-muted-foreground hover:text-foreground"
                  >
                    ← Change email
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSendOtp}
                    className="font-bold text-[#0D9488] dark:text-[#5EEAD4] hover:underline disabled:opacity-50"
                  >
                    Resend OTP
                  </button>
                </div>
              </form>
            </motion.div>
          )}

          {step === "verified" && (
            <motion.div
              key="step-verified"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ type: "spring", stiffness: 280, damping: 24 }}
              className="space-y-5 text-center"
            >
              {/* Animated Emerald Checkmark */}
              <motion.div
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 320, damping: 18, delay: 0.05 }}
                className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-[0_12px_28px_-6px_rgba(16,185,129,0.55)]"
              >
                <svg className="h-9 w-9" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              </motion.div>

              <div className="space-y-1">
                <h2 className="text-xl font-extrabold text-foreground">Verified!</h2>
                <p className="text-xs text-muted-foreground">{trimmed}</p>
              </div>

              {/* REGISTERED / NOT REGISTERED Status Card */}
              <div
                className={`rounded-2xl border p-4 text-left space-y-1.5 ${
                  isRegistered
                    ? "border-emerald-500/35 bg-emerald-500/10"
                    : "border-amber-500/35 bg-amber-500/10"
                }`}
              >
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                    isRegistered
                      ? "bg-emerald-600 text-white"
                      : "bg-amber-600 text-white"
                  }`}
                >
                  {isRegistered ? "✓ Registered" : "Walk-In · Not Registered Yet"}
                </span>
                <p className="text-sm font-extrabold text-foreground">
                  {isRegistered
                    ? `You are registered for ${event.name}!`
                    : `Complete quick registration for ${event.name}`}
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {isRegistered
                    ? "Confirm or update your business details (card upload or manual), or skip straight into the Attendee Portal."
                    : "Upload your visiting card or enter your business details below to register and enter networking."}
                </p>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setStep("business")}
                  className="vims-neo-btn w-full rounded-full py-3.5 text-sm font-extrabold"
                >
                  {isRegistered ? "Continue to Business Details →" : "Register & Add Business Details →"}
                </button>
                {isRegistered && (
                  <button
                    type="button"
                    onClick={() => router.replace("/home")}
                    className="w-full rounded-full py-2.5 text-xs font-extrabold text-[#0D9488] dark:text-[#5EEAD4] hover:underline"
                  >
                    Skip directly to Attendee Portal →
                  </button>
                )}
              </div>
            </motion.div>
          )}

          {step === "business" && (
            <motion.div
              key="step-business"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="space-y-4"
            >
              <div className="text-center space-y-1">
                <h2 className="text-lg font-extrabold text-foreground">Business Details</h2>
                <p className="text-xs text-muted-foreground">
                  Scan your visiting card or fill in manually to build your digital card.
                </p>
              </div>

              {/* Mode Switcher: Manual vs Visiting Card Upload */}
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-muted/50 p-1">
                <button
                  type="button"
                  onClick={() => setBusinessMode("manual")}
                  className={`rounded-xl py-2 text-xs font-extrabold transition-colors ${
                    businessMode === "manual"
                      ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Fill Manually
                </button>
                <button
                  type="button"
                  onClick={() => setBusinessMode("card")}
                  className={`rounded-xl py-2 text-xs font-extrabold transition-colors ${
                    businessMode === "card"
                      ? "bg-[#0D9488] text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Upload Card (AI)
                </button>
              </div>

              {businessMode === "card" && (
                <div
                  onClick={() => cardInputRef.current?.click()}
                  className="cursor-pointer rounded-2xl border-2 border-dashed border-[#0D9488]/45 bg-[#0D9488]/5 p-6 text-center space-y-2 hover:bg-[#0D9488]/10 transition-colors"
                >
                  <p className="text-sm font-extrabold text-foreground">
                    {scanningCard ? "Reading your visiting card…" : "Tap to upload or snap Visiting Card"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    JPG, PNG or WebP · Max 5 MB · Auto-fills your details
                  </p>
                  <input
                    ref={cardInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => handleCardUpload(e.target.files?.[0] ?? null)}
                  />
                </div>
              )}

              <form onSubmit={handleSaveBusinessDetails} className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    placeholder="First Name *"
                    value={profile.firstName}
                    onChange={(e) => setProfile({ ...profile, firstName: e.target.value })}
                    className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-medium focus:border-[#0D9488] focus:outline-none"
                  />
                  <input
                    type="text"
                    placeholder="Last Name"
                    value={profile.lastName}
                    onChange={(e) => setProfile({ ...profile, lastName: e.target.value })}
                    className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-medium focus:border-[#0D9488] focus:outline-none"
                  />
                  <input
                    type="email"
                    required={!isRegistered}
                    placeholder="Email *"
                    value={profile.email}
                    onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                    className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-medium focus:border-[#0D9488] focus:outline-none"
                  />
                  <input
                    type="tel"
                    placeholder="Phone"
                    value={profile.phone}
                    onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                    className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-medium focus:border-[#0D9488] focus:outline-none"
                  />
                  <input
                    type="text"
                    placeholder="Company"
                    value={profile.company}
                    onChange={(e) => setProfile({ ...profile, company: e.target.value })}
                    className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-medium focus:border-[#0D9488] focus:outline-none"
                  />
                  <input
                    type="text"
                    placeholder="Designation"
                    value={profile.designation}
                    onChange={(e) => setProfile({ ...profile, designation: e.target.value })}
                    className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-medium focus:border-[#0D9488] focus:outline-none"
                  />
                  <input
                    type="text"
                    placeholder="Industry"
                    value={profile.industry}
                    onChange={(e) => setProfile({ ...profile, industry: e.target.value })}
                    className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-medium focus:border-[#0D9488] focus:outline-none"
                  />
                  <input
                    type="text"
                    placeholder="City"
                    value={profile.city}
                    onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                    className="rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-medium focus:border-[#0D9488] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || scanningCard}
                  className="vims-neo-btn w-full rounded-full py-3.5 text-sm font-extrabold disabled:opacity-50"
                >
                  {submitting ? "Entering Event…" : "Save & Enter Attendee Portal →"}
                </button>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Recommend installing the VIMS app for web users */}
      <InstallAppBanner compact />
    </div>
  );
}
