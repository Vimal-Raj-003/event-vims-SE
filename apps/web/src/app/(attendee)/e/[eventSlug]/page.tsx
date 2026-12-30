"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { apiClient, getStoredTokens, setStoredTokens } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { InstallAppBanner } from "@/components/InstallAppBanner";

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
  const [identifier, setIdentifier] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [joiningEvent, setJoiningEvent] = useState(false);
  const [error, setError] = useState("");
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
          // Resolve exact event by slug, shortHash, or ID first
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
              description: data.description || "Enter your email or mobile number to verify your check-in for this event.",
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

  // If iPhone Safari restores an old failed tab when re-scanning the QR, auto-retry immediately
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
  const isValid = trimmed.includes("@") || trimmed.replace(/\D/g, "").length >= 8;

  async function handleContinue(e: React.FormEvent) {
    e.preventDefault();
    if (!event || !isValid || submitting) return;
    setError("");
    setSubmitting(true);
    try {
      const { data: check } = await apiClient.post<{
        registered: boolean;
        isReturningVimsUser?: boolean;
        priorProfile?: {
          email?: string;
          phone?: string;
          firstName?: string;
          lastName?: string;
          company?: string;
          designation?: string;
          businessType?: string;
          industry?: string;
          city?: string;
          websiteUrl?: string;
        };
        event?: { id: string; name: string };
        attendee?: {
          email: string;
          firstName: string;
          lastName: string;
          profileCompleted: boolean;
          hasEventConnections?: boolean;
        };
      }>("/auth/attendee/check-registration", {
        eventId: event.id,
        identifier: trimmed,
      });

      const resolvedName = check.event?.name ?? event.name;

      if (check.registered && check.attendee?.email) {
        // Already registered for THIS event → send OTP → verify → review business details & connect with members → portal
        const { data: otpRes } = await apiClient.post<{ otp?: string; otpToken?: string }>(
          "/auth/attendee/request-otp",
          { email: check.attendee.email, eventId: event.id },
        );
        const otp = otpRes?.otpToken ?? otpRes?.otp ?? "";
        router.push(
          `/auth/attendee/verify?email=${encodeURIComponent(check.attendee.email)}&eventId=${encodeURIComponent(event.id)}&eventName=${encodeURIComponent(resolvedName)}&preRegistered=1&fromQr=1${otp ? `&devOtp=${otp}` : ""}`,
        );
        return;
      }

      // Not registered for THIS event yet → save any returning profile pre-fill for smooth Step 2
      try {
        if (check.isReturningVimsUser && check.priorProfile) {
          sessionStorage.setItem("vims:prior_profile_prefill", JSON.stringify(check.priorProfile));
        } else {
          sessionStorage.removeItem("vims:prior_profile_prefill");
        }
      } catch {
        // ignore storage errors
      }

      router.push(
        `/wizard?mode=onspot&eventId=${encodeURIComponent(event.id)}&eventName=${encodeURIComponent(resolvedName)}&identifier=${encodeURIComponent(trimmed)}${check.isReturningVimsUser ? "&returning=1" : ""}`,
      );
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setError(axiosErr.response?.data?.message ?? "Could not check registration. Please try again.");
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
            {event.bucket === "LIVE" ? "Live Event QR" : "Event QR Verified"}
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

      {/* Unified VIMS Account Event Join Card */}
      <div className="rounded-[28px] border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-5 shadow-sm space-y-4">
        {hasSession ? (
          <>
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
          </>
        ) : (
          <>
            <div className="space-y-1">
              <h2 className="text-base font-extrabold text-foreground">
                Sign in or create a VIMS account to join
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed">
                After logging in or verifying your account, you&apos;ll return right here to join <strong className="text-foreground">{event.name}</strong> automatically.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                href={`/login?redirect=${encodeURIComponent(`/e/${rawSlug}`)}`}
                className="rounded-2xl bg-[#0E1F3D] py-3 text-center text-xs font-extrabold text-[#F7F4EE] shadow-md hover:bg-[#1B3B7A] transition-colors"
              >
                Login
              </Link>
              <Link
                href={`/register?redirect=${encodeURIComponent(`/e/${rawSlug}`)}`}
                className="rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 py-3 text-center text-xs font-extrabold text-foreground hover:bg-[#EFE9DC] dark:hover:bg-white/10 transition-colors"
              >
                Create Account
              </Link>
            </div>
          </>
        )}
      </div>

      {/* Event Registration Check Card — Soft Neumorphic + Liquid Glass (Venue Walk-in / OTP Check-in) */}
      <div className="rounded-[28px] vims-neo-card p-6 space-y-5">
        <div className="flex flex-col items-center text-center space-y-2.5">
          <div className="vims-neo-badge flex h-14 w-14 items-center justify-center rounded-full text-[#0E1F3D] dark:text-[#E6DEC8]">
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
            </svg>
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-foreground tracking-tight">
              Event Day Check-In &amp; Walk-In
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              <strong className="text-foreground">Pre-Registered?</strong> Enter email to get an OTP &amp; connect instantly with your saved business profile.{" "}
              <strong className="text-foreground">Walk-In?</strong> Register &amp; add business details in 30 seconds.
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-xs font-semibold text-destructive">
            {error}
          </div>
        )}

        <form onSubmit={handleContinue} className="space-y-4">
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
            disabled={!isValid || submitting}
            className="vims-neo-btn w-full rounded-full py-3.5 text-sm font-extrabold disabled:opacity-50"
          >
            {submitting ? "Checking event registration…" : "Check Registration & Continue →"}
          </button>
        </form>

        <div className="flex items-center justify-between pt-3 border-t border-[#D9CEB8]/50 dark:border-white/10 text-xs">
          <Link
            href={`/invite/${event.slug || event.id}`}
            className="font-semibold text-[#0D9488] dark:text-[#5EEAD4] hover:underline"
          >
            Pre-Register / Event Details
          </Link>
          <Link
            href="/login"
            className="font-semibold text-muted-foreground hover:text-foreground"
          >
            Login
          </Link>
        </div>
      </div>

      {/* Recommend installing the app for better service & faster usage */}
      <InstallAppBanner compact />
    </div>
  );
}
