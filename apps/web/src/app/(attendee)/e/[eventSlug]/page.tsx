"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { apiClient } from "@/lib/api-client";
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
  const rawSlug = params.eventSlug ?? "";

  // Extract shortHash from the last segment (slug-XXXXXXXX)
  const parts = rawSlug.split("-");
  const shortHash = parts[parts.length - 1];

  const [event, setEvent] = useState<EventInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [showWelcomeSplash, setShowWelcomeSplash] = useState(true);
  const [error, setError] = useState("");

  // Show the 1-second Welcome Connecting Logo right after scanning the QR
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

  if (loading) {
    return (
      <div className="space-y-4 py-4 animate-pulse">
        <div className="h-44 rounded-3xl bg-[#0E1F3D]/15" />
        <div className="rounded-3xl border border-[#E6DEC8] bg-white p-6 space-y-4">
          <div className="flex items-center gap-4">
            <div className="h-14 w-14 rounded-2xl bg-[#EFE9DC]" />
            <div className="flex-1 space-y-2">
              <div className="h-5 w-2/3 rounded-lg bg-[#EFE9DC]" />
              <div className="h-3.5 w-1/2 rounded-lg bg-[#EFE9DC]" />
            </div>
          </div>
          <div className="h-16 rounded-2xl bg-[#F7F4EE]" />
          <div className="h-12 rounded-2xl bg-[#0E1F3D]/15" />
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
        <Link
          href="/auth/attendee/login"
          className="mt-6 btn-navy px-6 py-3 text-sm"
        >
          Browse Events or Enter Code
        </Link>
      </div>
    );
  }

  const registerUrl = `/auth/attendee/register?eventId=${event.id}&eventName=${encodeURIComponent(event.name)}`;
  const loginUrl = `/auth/attendee/login?eventId=${event.id}`;
  const status = getEventStatus(event.startAt, event.endAt);
  const { dateText, timeText } = formatDateRange(event.startAt, event.endAt);

  return (
    <div className="pb-10 space-y-5">
      {/* 1-Second Welcome Loading Logo Splash right after QR Scan */}
      <AnimatePresence>
        {showWelcomeSplash && (
          <motion.div
            key="qr-welcome-splash"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 ios-canvas px-6 text-center"
          >
            <ConnectingFiguresAnimation variant="auto" width={148} />
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="space-y-1"
            >
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#9A6B3F] dark:text-[#D4B483]">
                Welcome
              </p>
              <p className="text-lg font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                {event.name}
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Editorial Hero Banner */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 220, damping: 24, delay: 0.15 }}
        className="relative overflow-hidden rounded-3xl vims-hero text-white shadow-xl shadow-[#0A1628]/20 border border-[#E6DEC8]/20"
      >
        {event.bannerUrl && (
          <div
            className="absolute inset-0 bg-cover bg-center opacity-30"
            style={{ backgroundImage: `url(${event.bannerUrl})` }}
          />
        )}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "linear-gradient(155deg, rgba(10,22,40,0.88) 0%, rgba(14,31,61,0.78) 55%, rgba(27,59,122,0.82) 100%)",
          }}
        />

        <div className="relative z-10 p-6 sm:p-7">
          {/* Status + Verified Pill */}
          <div className="flex items-center justify-between gap-2">
            <span className="vims-glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-bold text-[#E6DEC8]">
              <span className={`h-2 w-2 rounded-full ${status.dotClass} animate-pulse`} />
              {status.label}
            </span>
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#E6DEC8]/70">
              Official Event QR
            </span>
          </div>

          {/* Brand Emblem + Event Name */}
          <div className="mt-6 flex items-start gap-4">
            {event.brandLogoUrl ? (
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-white p-1.5 shadow-lg ring-1 ring-[#E6DEC8]/30">
                <img
                  src={event.brandLogoUrl}
                  alt={event.name}
                  className="h-full w-full object-contain rounded-xl"
                />
              </div>
            ) : (
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#E6DEC8] text-2xl font-extrabold text-[#0A1628] shadow-lg">
                {event.name[0]?.toUpperCase() ?? "V"}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#C69B6D]">
                You&apos;re invited to network
              </p>
              <h1 className="mt-1 text-2xl font-extrabold leading-tight tracking-tight text-white">
                {event.name}
              </h1>
            </div>
          </div>

          {/* Key Details Grid inside Hero */}
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="vims-glass rounded-2xl p-3.5 flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E6DEC8]/15 text-[#E6DEC8]">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
                </svg>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]/70">
                  Date &amp; Time
                </p>
                <p className="mt-0.5 text-xs font-bold text-white leading-snug">{dateText}</p>
                {timeText && <p className="text-[11px] text-slate-300 mt-0.5">{timeText}</p>}
              </div>
            </div>

            <div className="vims-glass rounded-2xl p-3.5 flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E6DEC8]/15 text-[#E6DEC8]">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
                </svg>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]/70">
                  Venue
                </p>
                <p className="mt-0.5 text-xs font-bold text-white leading-snug">
                  {event.venue || "Event Venue"}
                </p>
              </div>
            </div>
          </div>
        </div>
      </motion.div>

      {/* About Event Card */}
      {event.description && (
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.97 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: false, amount: 0.2 }}
          transition={{ type: "spring", stiffness: 240, damping: 24 }}
          className="rounded-3xl ios-glass p-6"
        >
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F] dark:text-[#D4B483] mb-2">
            About This Event
          </p>
          <p className="text-sm text-[#0E1F3D]/80 dark:text-[#CBD5E1] leading-relaxed whitespace-pre-line">
            {event.description}
          </p>
        </motion.div>
      )}

      {/* 3-Step Quick Onboarding Preview */}
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: false, amount: 0.2 }}
        transition={{ type: "spring", stiffness: 240, damping: 24 }}
        className="rounded-3xl ios-glass p-6"
      >
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F] dark:text-[#D4B483] mb-4">
          How Registration Works
        </p>
        <div className="space-y-3.5">
          {[
            {
              step: "01",
              title: "Scan your visiting card or fill quick details",
              desc: "Automatically fills your name, company, role & email in seconds.",
            },
            {
              step: "02",
              title: "Enter the private attendee directory",
              desc: "Discover founders, buyers, and peers attending this event.",
            },
            {
              step: "03",
              title: "Connect with mutual privacy",
              desc: "Phone & email are shared only when both sides accept.",
            },
          ].map((item) => (
            <div key={item.step} className="flex items-start gap-3.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EFE9DC] dark:bg-white/10 border border-[#DFD7C4] dark:border-white/15 text-[11px] font-extrabold text-[#0E1F3D] dark:text-[#E6DEC8]">
                {item.step}
              </div>
              <div>
                <p className="text-sm font-bold text-[#0A1628] dark:text-[#F5F0E6]">{item.title}</p>
                <p className="text-xs text-[#0E1F3D]/65 dark:text-[#CBD5E1] mt-0.5 leading-relaxed">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </motion.div>

      {/* Primary & Secondary CTAs */}
      <div className="space-y-3 pt-1">
        <Link
          href={registerUrl}
          className="btn-navy flex w-full items-center justify-center gap-2 py-4 text-base font-extrabold shadow-lg shadow-[#0A1628]/20"
        >
          Register &amp; Scan Visiting Card
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5-5 5M6 12h12" />
          </svg>
        </Link>
        <Link
          href={loginUrl}
          className="flex w-full items-center justify-center rounded-2xl ios-glass py-3.5 text-sm font-bold text-[#0E1F3D] dark:text-[#F5F0E6] hover:bg-white transition-colors"
        >
          Already Registered? Log In
        </Link>
      </div>

      {/* Install VIMS Events App */}
      <InstallAppBanner compact />

      {/* Privacy Trust Footnote */}
      <div className="flex items-center justify-center gap-2 pt-2 text-center text-xs text-[#0E1F3D]/55 dark:text-slate-400">
        <svg className="h-3.5 w-3.5 text-[#0F766E]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
        </svg>
        <span>Powered by VIMS Enterprise · Private &amp; secure networking</span>
      </div>
    </div>
  );
}
