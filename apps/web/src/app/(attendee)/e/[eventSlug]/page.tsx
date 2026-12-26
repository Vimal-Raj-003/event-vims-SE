"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { apiClient } from "@/lib/api-client";

interface EventInfo {
  id: string;
  name: string;
  description: string;
  venue: string;
  startAt: string;
  endAt: string;
  brandPrimary?: string;
}

function formatDateRange(startAt: string, endAt: string): string {
  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) return "Live Event";
  const dateText = start.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const end = new Date(endAt);
  if (Number.isNaN(end.getTime())) return dateText;
  return dateText;
}

export default function EventQrEntryPage() {
  const params = useParams<{ eventSlug: string }>();
  const router = useRouter();
  const rawSlug = params.eventSlug ?? "";

  const [event, setEvent] = useState<EventInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [identifier, setIdentifier] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function loadEvent() {
      setLoading(true);
      try {
        // Resolve event from active public events by slug, shortHash, or id
        const { data } = await apiClient.get<
          Array<{
            id: string;
            name: string;
            venue: string;
            startAt: string;
            endAt: string;
            slug?: string;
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

        if (!cancelled) {
          if (matched) {
            setEvent({
              id: matched.id,
              name: matched.name,
              description: "Scan complete. Enter your registered email or mobile number to continue.",
              venue: matched.venue,
              startAt: matched.startAt,
              endAt: matched.endAt,
            });
          } else {
            setEvent({
              id: "demo-event-2026",
              name: "VIMS TechSummit 2026 (Demo)",
              description: "Scan complete. Enter your registered email or mobile number to continue.",
              venue: "Chennai Trade Centre, Chennai",
              startAt: new Date().toISOString(),
              endAt: new Date(Date.now() + 86400000).toISOString(),
            });
          }
        }
      } catch {
        if (!cancelled) {
          setEvent({
            id: "demo-event-2026",
            name: "VIMS TechSummit 2026 (Demo)",
            description: "Scan complete. Enter your registered email or mobile number to continue.",
            venue: "Chennai Trade Centre, Chennai",
            startAt: new Date().toISOString(),
            endAt: new Date(Date.now() + 86400000).toISOString(),
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadEvent();
    return () => {
      cancelled = true;
    };
  }, [rawSlug]);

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
        event?: { id: string; name: string };
        attendee?: { email: string; firstName: string; lastName: string; profileCompleted: boolean };
      }>("/auth/attendee/check-registration", {
        eventId: event.id,
        identifier: trimmed,
      });

      const resolvedName = check.event?.name ?? event.name;

      if (check.registered && check.attendee?.email) {
        // Already registered → send OTP → verify → business details + connect checkbox/dropdown → portal
        const { data: otpRes } = await apiClient.post<{ otp?: string; otpToken?: string }>(
          "/auth/attendee/request-otp",
          { email: check.attendee.email, eventId: event.id },
        );
        const otp = otpRes?.otpToken ?? otpRes?.otp ?? "";
        router.push(
          `/auth/attendee/verify?email=${encodeURIComponent(check.attendee.email)}&eventId=${encodeURIComponent(event.id)}&eventName=${encodeURIComponent(resolvedName)}&preRegistered=1${otp ? `&devOtp=${otp}` : ""}`,
        );
        return;
      }

      // Non-registered → On-Spot Registration + Business Details + Connect checkbox/dropdown → portal
      router.push(
        `/wizard?mode=onspot&eventId=${encodeURIComponent(event.id)}&eventName=${encodeURIComponent(resolvedName)}&identifier=${encodeURIComponent(trimmed)}`,
      );
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setError(axiosErr.response?.data?.message ?? "Could not check registration. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || !event) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#0E1F3D]/20 border-t-[#0E1F3D]" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Event Hero Card */}
      <div className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-5 text-white shadow-xl">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Event QR Verified
        </div>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight">{event.name}</h1>
        <p className="mt-1 text-xs text-slate-300">
          {event.venue} · {formatDateRange(event.startAt, event.endAt)}
        </p>
      </div>

      {/* Email / Mobile Check Card */}
      <div className="rounded-3xl border border-[#DFD7C4] bg-white p-5 shadow-sm space-y-4">
        <div>
          <h2 className="text-lg font-extrabold text-[#0A1628]">Check in to event</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Already registered? Enter your email or mobile for OTP login. Not registered yet? You&apos;ll register on the spot.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-destructive/25 bg-destructive/5 px-3.5 py-2.5 text-xs font-medium text-destructive">
            {error}
          </div>
        )}

        <form onSubmit={handleContinue} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="qr-identifier" className="block text-xs font-bold text-[#0A1628]">
              Email or Mobile Number
            </label>
            <input
              id="qr-identifier"
              type="text"
              required
              placeholder="you@example.com or 9876500002"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="w-full rounded-2xl border border-[#DFD7C4] bg-[#FBF9F5] px-4 py-3 text-sm text-[#0A1628] placeholder:text-muted-foreground/60 focus:border-[#0E1F3D] focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={!isValid || submitting}
            className="w-full rounded-2xl bg-[#0E1F3D] py-3.5 text-sm font-bold text-[#F7F4EE] shadow-lg shadow-[#0A1628]/20 transition-all hover:bg-[#1B3B7A] disabled:opacity-50"
          >
            {submitting ? "Checking registration…" : "Continue →"}
          </button>
        </form>

        <div className="pt-2 border-t border-[#EFE9DC] text-center">
          <Link
            href="/auth/attendee/login"
            className="text-xs font-semibold text-[#0E1F3D]/70 hover:text-[#0E1F3D] underline"
          >
            Pick a different event
          </Link>
        </div>
      </div>
    </div>
  );
}
