"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { HeroBackground } from "./hero/HeroBackground";
import { HeroPhonePreview } from "./hero/HeroPhonePreview";

function useLiveAttendeeCount() {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchCount = async () => {
      try {
        const { data } = await apiClient.get<{ networkingNow: number }>("/public/stats");
        if (!cancelled && typeof data?.networkingNow === "number") {
          setCount(data.networkingNow);
        }
      } catch {
        // Endpoint unavailable — keep count null so the UI hides the number gracefully.
      }
    };
    fetchCount();
    const id = setInterval(fetchCount, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  return count;
}

export default function Hero() {
  const liveCount = useLiveAttendeeCount();

  return (
    <section
      data-landing-hero
      className="vims-hero relative min-h-[650px] lg:min-h-[700px] flex items-center overflow-hidden"
    >
      <HeroBackground />

      <div className="relative mx-auto max-w-7xl w-full px-4 py-24 sm:px-6 sm:py-28 lg:px-8 lg:py-32">
        <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-12 items-center">
          <div className="text-center lg:text-left max-w-2xl mx-auto lg:mx-0">
            <div className="animate-in vims-glass inline-flex items-center gap-2.5 rounded-full px-4 py-1.5 text-xs font-semibold text-[#E6DEC8] mb-8">
              <span className="relative flex h-2 w-2">
                <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#E6DEC8]" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#E6DEC8]" />
              </span>
              One Event QR · Private Verified Community
            </div>

            <h1
              className="animate-in text-4xl font-extrabold text-white sm:text-5xl lg:text-6xl xl:text-[64px] leading-[1.06] tracking-tight text-balance"
              style={{ animationDelay: "80ms" }}
            >
              Turn Every Handshake Into a{" "}
              <span className="hero-measurable relative inline-block font-serif font-semibold italic text-[#E6DEC8]">
                Measurable Connection
              </span>
            </h1>

            <p
              className="animate-in mt-9 text-base text-slate-300 leading-relaxed max-w-xl mx-auto lg:mx-0 sm:text-lg"
              style={{ animationDelay: "160ms" }}
            >
              The event networking platform built for real ROI. Attendees scan one event QR, scan their visiting card, and build lasting connections — while organisers track engagement live.
            </p>

            <div
              className="animate-in mt-8 flex flex-col items-center gap-3.5 sm:flex-row sm:justify-center lg:justify-start"
              style={{ animationDelay: "220ms" }}
            >
              <Link
                href="/auth/organiser/signup"
                className="btn-primary px-7 py-3.5 text-sm sm:text-base"
              >
                Host an Event Free
                <svg
                  className="h-4 w-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2.5}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5-5 5M6 12h12" />
                </svg>
              </Link>
              <Link
                href="/auth/attendee/login"
                className="btn-ghost px-7 py-3.5 text-sm sm:text-base"
              >
                Attendee? Join Event
              </Link>
            </div>

            {/* Trust strip */}
            <div
              className="animate-in mt-10 grid max-w-lg grid-cols-3 gap-6 border-t border-[#E6DEC8]/15 pt-6 mx-auto lg:mx-0 text-left"
              style={{ animationDelay: "300ms" }}
            >
              <div>
                <p className="text-xl font-extrabold text-[#E6DEC8] tabular-nums">5 min</p>
                <p className="text-xs text-slate-400 mt-0.5">Event setup time</p>
              </div>
              <div>
                <p className="text-xl font-extrabold text-[#E6DEC8]">Zero App</p>
                <p className="text-xs text-slate-400 mt-0.5">Instant mobile web</p>
              </div>
              <div>
                <p className="text-xl font-extrabold text-[#E6DEC8]">DPDP-Safe</p>
                <p className="text-xs text-slate-400 mt-0.5">Consent-first privacy</p>
              </div>
            </div>
          </div>

          <div
            className="relative animate-in flex flex-col items-center lg:items-end gap-4"
            style={{ animationDelay: "360ms" }}
          >
            <HeroPhonePreview />
            <div className="hidden lg:inline-flex items-center gap-2 rounded-full vims-glass px-4 py-1.5 text-xs text-[#E6DEC8]/90">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
              </span>
              {liveCount === null ? (
                <span>
                  <strong className="font-semibold text-white">Live</strong> · attendees networking now
                </span>
              ) : liveCount === 0 ? (
                <span>
                  <strong className="font-semibold text-white">Beta</strong> · free to launch your first event
                </span>
              ) : (
                <span aria-label={`${liveCount.toLocaleString()} attendees networking now`}>
                  <strong className="font-semibold text-white tabular-nums">
                    {liveCount.toLocaleString()}
                  </strong>{" "}
                  attendees networking now
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
