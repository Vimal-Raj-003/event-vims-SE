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

      {/* Warm Champagne Cream & Gold atmospheric wash gently mixing into the Midnight Navy hero */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 70% 55% at 82% 88%, rgba(230, 222, 200, 0.24) 0%, rgba(198, 155, 109, 0.14) 35%, transparent 70%), radial-gradient(ellipse 55% 45% at 18% 95%, rgba(212, 180, 131, 0.16) 0%, transparent 65%)",
        }}
      />

      <div className="relative z-10 mx-auto max-w-7xl w-full px-4 pt-28 pb-36 sm:px-6 sm:pt-32 sm:pb-44 lg:px-8 lg:pt-36 lg:pb-48">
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
              className="animate-in mt-8 flex flex-col items-center gap-3 sm:flex-row sm:flex-wrap sm:justify-center lg:justify-start"
              style={{ animationDelay: "220ms" }}
            >
              <Link
                href="/register"
                className="btn-primary px-7 py-3.5 text-sm sm:text-base"
              >
                Create Account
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
                href="/login"
                className="btn-ghost px-7 py-3.5 text-sm sm:text-base"
              >
                Login
              </Link>
              <Link
                href="/organiser/apply"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D4B483]/40 bg-white/[0.08] px-5 py-3.5 text-xs sm:text-sm font-bold text-[#E6DEC8] hover:bg-white/15 transition-all"
              >
                Want to be an Organiser? →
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
                <p className="text-xl font-extrabold text-[#E6DEC8]">Web &amp; App</p>
                <p className="text-xs text-slate-400 mt-0.5">Instant QR + mobile app</p>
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

      {/* Long, silky multi-stop blend from Midnight Navy into light Navy-Cream mix */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-44 sm:h-56"
        style={{
          background:
            "linear-gradient(180deg, rgba(10,22,40,0) 0%, rgba(22,42,76,0.28) 25%, rgba(78,96,126,0.52) 55%, rgba(168,179,196,0.82) 82%, #DCE2EC 100%)",
        }}
      />
    </section>
  );
}
