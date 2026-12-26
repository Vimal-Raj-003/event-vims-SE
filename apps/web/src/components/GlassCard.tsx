"use client";

import { forwardRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { motion, useReducedMotion } from "framer-motion";
import { VimsLogo } from "@/components/VimsLogo";

export type CardFinish = "navy" | "ivory" | "obsidian";

interface GlassCardProps {
  firstName: string;
  lastName: string;
  designation: string;
  company: string;
  industry: string;
  services: string[];
  city: string;
  phone: string;
  email: string;
  bio?: string;
  profilePhotoUrl?: string | null;
  companyLogoUrl?: string | null;
  profileViewCount?: number;
  cardShareCount?: number;
  qrScanCount?: number;
  attendeeId: string;
  finish?: CardFinish;
}

const FINISH_STYLES: Record<
  CardFinish,
  {
    shell: string;
    border: string;
    primaryText: string;
    secondaryText: string;
    mutedText: string;
    accentText: string;
    chipBg: string;
    divider: string;
    logoVariant: "onDark" | "onLight";
    avatarBg: string;
    sheen: string;
  }
> = {
  navy: {
    shell: "bg-gradient-to-br from-[#0A1628] via-[#102446] to-[#081222]",
    border: "border-[#D4B483]/35",
    primaryText: "text-white",
    secondaryText: "text-[#E6DEC8]",
    mutedText: "text-slate-300",
    accentText: "text-[#5EEAD4]",
    chipBg: "bg-white/[0.08] border-[#E6DEC8]/20 text-[#E6DEC8]",
    divider: "bg-[#D4B483]/20",
    logoVariant: "onDark",
    avatarBg: "bg-[#E6DEC8] text-[#0A1628]",
    sheen:
      "radial-gradient(at 88% 8%, rgba(212,180,131,0.28) 0px, transparent 48%), radial-gradient(at 10% 94%, rgba(94,234,212,0.14) 0px, transparent 44%)",
  },
  ivory: {
    shell: "bg-gradient-to-br from-[#FBF9F4] via-[#F4EFE4] to-[#EAE2D0]",
    border: "border-[#C8B99B]",
    primaryText: "text-[#0A1628]",
    secondaryText: "text-[#1B3B7A]",
    mutedText: "text-[#0E1F3D]/70",
    accentText: "text-[#0D9488]",
    chipBg: "bg-[#0E1F3D]/[0.07] border-[#0E1F3D]/15 text-[#0E1F3D]",
    divider: "bg-[#0E1F3D]/12",
    logoVariant: "onLight",
    avatarBg: "bg-[#0E1F3D] text-[#E6DEC8]",
    sheen:
      "radial-gradient(at 90% 10%, rgba(154,107,63,0.14) 0px, transparent 50%), radial-gradient(at 12% 92%, rgba(13,148,136,0.08) 0px, transparent 45%)",
  },
  obsidian: {
    shell: "bg-gradient-to-br from-[#060911] via-[#121926] to-[#05080F]",
    border: "border-[#D4B483]/45",
    primaryText: "text-[#F7F4EE]",
    secondaryText: "text-[#D4B483]",
    mutedText: "text-slate-400",
    accentText: "text-[#D4B483]",
    chipBg: "bg-[#D4B483]/12 border-[#D4B483]/25 text-[#E6DEC8]",
    divider: "bg-[#D4B483]/25",
    logoVariant: "onDark",
    avatarBg: "bg-[#D4B483] text-[#060911]",
    sheen:
      "radial-gradient(at 85% 12%, rgba(212,180,131,0.22) 0px, transparent 46%), radial-gradient(at 15% 88%, rgba(255,255,255,0.06) 0px, transparent 44%)",
  },
};

export const GlassCard = forwardRef<HTMLDivElement, GlassCardProps>(
  (
    {
      firstName,
      lastName,
      designation,
      company,
      industry,
      services,
      city,
      phone,
      email,
      profilePhotoUrl,
      companyLogoUrl,
      attendeeId,
      finish = "navy",
    },
    ref,
  ) => {
    const [flipped, setFlipped] = useState(false);
    const prefersReduced = useReducedMotion();
    const style = FINISH_STYLES[finish];
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://se.vimsenterprise.com";
    const profileUrl = `${origin}/profile/${attendeeId || "member"}`;
    const fullName = `${firstName} ${lastName}`.trim() || "VIMS Member";
    const initials = `${firstName?.[0] ?? "V"}${lastName?.[0] ?? "M"}`.toUpperCase();

    return (
      <div
        ref={ref}
        data-flip-card="true"
        className="w-full"
        style={{ perspective: 1500 }}
      >
        <motion.div
          role="button"
          tabIndex={0}
          aria-pressed={flipped}
          aria-label={flipped ? "Show front of digital business card" : "Flip card for full QR code"}
          onClick={() => setFlipped((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setFlipped((v) => !v);
            }
          }}
          animate={{ rotateY: flipped ? 180 : 0 }}
          transition={{
            duration: prefersReduced ? 0 : 0.62,
            ease: [0.22, 1, 0.36, 1],
          }}
          className="relative w-full min-h-[348px] sm:min-h-[364px] cursor-pointer select-none rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]"
          style={{ transformStyle: "preserve-3d" }}
        >
          {/* ── FRONT FACE: EXECUTIVE BUSINESS CARD ───────────────────── */}
          <div
            className={`absolute inset-0 overflow-hidden rounded-2xl border ${style.border} ${style.shell} shadow-[0_22px_50px_-18px_rgba(10,22,40,0.45)] flex flex-col justify-between p-6`}
            style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}
          >
            {/* Subtle metallic sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{ backgroundImage: style.sheen }}
            />

            {/* Hairline foil inset frame */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-2.5 rounded-xl border border-[#D4B483]/18"
            />

            {/* Top Brand Row */}
            <div className="relative z-10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <VimsLogo size={28} variant={style.logoVariant} />
                <span className={`text-xs font-extrabold tracking-tight ${style.primaryText}`}>
                  VIMS <span className={style.accentText}>Events</span>
                </span>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold tracking-wide ${style.chipBg}`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                Verified Member
              </span>
            </div>

            {/* Identity Block */}
            <div className="relative z-10 mt-5 flex items-center gap-4">
              <div className="relative h-16 w-16 shrink-0 rounded-2xl p-[2px] bg-gradient-to-br from-[#D4B483] to-[#9A6B3F]/40 shadow-md">
                {profilePhotoUrl ? (
                  <img
                    src={profilePhotoUrl}
                    alt={fullName}
                    className="h-full w-full rounded-[14px] object-cover"
                  />
                ) : (
                  <div
                    className={`flex h-full w-full items-center justify-center rounded-[14px] text-lg font-extrabold tracking-tight ${style.avatarBg}`}
                  >
                    {initials}
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <h2
                  className={`font-serif text-xl sm:text-2xl font-semibold tracking-tight leading-tight truncate ${style.primaryText}`}
                >
                  {fullName}
                </h2>
                <p className={`mt-0.5 text-sm font-semibold truncate ${style.secondaryText}`}>
                  {designation || "Event Attendee"}
                </p>
                <div className="mt-1 flex items-center gap-1.5 min-w-0">
                  {companyLogoUrl && (
                    <img src={companyLogoUrl} alt={company} className="h-3.5 w-3.5 rounded-sm" />
                  )}
                  <span className={`text-xs font-medium truncate ${style.mutedText}`}>
                    {company || "VIMS Network"}
                    {city ? ` · ${city}` : ""}
                  </span>
                </div>
              </div>
            </div>

            {/* Expertise / Industry Tags */}
            <div className="relative z-10 mt-4 flex flex-wrap gap-1.5">
              {industry && (
                <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${style.chipBg}`}>
                  {industry}
                </span>
              )}
              {(services ?? []).slice(0, 3).map((svc) => (
                <span
                  key={svc}
                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${style.chipBg}`}
                >
                  {svc}
                </span>
              ))}
            </div>

            {/* Divider */}
            <div className={`relative z-10 my-4 h-px ${style.divider}`} />

            {/* Bottom Contact + Crisp QR Block */}
            <div className="relative z-10 flex items-end justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className={`flex items-center gap-2 text-xs ${style.mutedText}`}>
                  <svg className={`h-3.5 w-3.5 shrink-0 ${style.secondaryText}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />
                  </svg>
                  <span className="truncate">{email}</span>
                </div>
                <div className={`flex items-center gap-2 text-xs ${style.mutedText}`}>
                  <svg className={`h-3.5 w-3.5 shrink-0 ${style.secondaryText}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />
                  </svg>
                  <span className="tabular-nums">{phone}</span>
                </div>
                <p className={`pt-1 text-[10px] font-semibold tracking-wide opacity-75 ${style.secondaryText}`}>
                  Click card for full-size scan QR →
                </p>
              </div>

              <div className="shrink-0 rounded-xl bg-white p-1.5 shadow-md ring-1 ring-[#0A1628]/10">
                <QRCodeSVG
                  value={profileUrl}
                  size={66}
                  level="H"
                  bgColor="#ffffff"
                  fgColor="#0A1628"
                />
              </div>
            </div>
          </div>

          {/* ── BACK FACE: LARGE SCANNABLE QR PASS ────────────────────── */}
          <div
            className={`absolute inset-0 overflow-hidden rounded-2xl border ${style.border} ${style.shell} shadow-[0_22px_50px_-18px_rgba(10,22,40,0.45)] flex flex-col items-center justify-between p-6 text-center`}
            style={{
              transform: "rotateY(180deg)",
              backfaceVisibility: "hidden",
              WebkitBackfaceVisibility: "hidden",
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-2.5 rounded-xl border border-[#D4B483]/18"
            />

            <div className="relative z-10 flex items-center gap-2">
              <VimsLogo size={24} variant={style.logoVariant} />
              <span className={`text-xs font-extrabold ${style.primaryText}`}>
                Scan to Connect with {firstName}
              </span>
            </div>

            <div className="relative z-10 my-3 rounded-2xl bg-white p-3.5 shadow-lg ring-1 ring-[#0A1628]/10">
              <QRCodeSVG
                value={profileUrl}
                size={158}
                level="H"
                bgColor="#ffffff"
                fgColor="#0A1628"
              />
            </div>

            <div className="relative z-10 space-y-0.5">
              <p className={`text-sm font-bold ${style.primaryText}`}>{fullName}</p>
              <p className={`text-[11px] ${style.mutedText}`}>
                {designation} · {company}
              </p>
              <p className={`pt-1 text-[10px] font-semibold opacity-75 ${style.secondaryText}`}>
                Click card to return to front
              </p>
            </div>
          </div>
        </motion.div>
      </div>
    );
  },
);

GlassCard.displayName = "GlassCard";
