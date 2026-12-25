"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { NetworkGraphBackdrop } from "./NetworkGraphBackdrop";

interface ShowcaseSegment {
  tag: string;
  title: string;
  accentWord: string;
  description: string;
  points: string[];
  visualTitle: string;
  visualStat: string;
  visualSub: string;
  chips: string[];
  ctaLabel: string;
  ctaHref: string;
}

const SEGMENTS: ShowcaseSegment[] = [
  {
    tag: "01 · Attendee Experience",
    title: "Capture Every Paper Card in",
    accentWord: "One Single Photo",
    description:
      "After an event, attendees no longer need to type dozens of visiting cards one by one. Spread out all collected cards, take one photo, and every contact is organised cleanly — ready to save to your phone or download for Excel.",
    points: [
      "Works for a single visiting card or a full stack in one photo",
      "Saves contacts straight to your mobile phonebook or Excel sheet",
      "Keeps all your scanned contacts neatly stored inside your personal vault",
    ],
    visualTitle: "Multi-Card Photo Vault",
    visualStat: "1 Photo → All Contacts",
    visualSub: "Scan or upload · Save straight to Phone & Excel",
    chips: ["Instant Scan", "Batch Photo", "Phone Sync", "Excel Ready"],
    ctaLabel: "Explore Attendee Portal",
    ctaHref: "/auth/attendee/login",
  },
  {
    tag: "02 · Smart Networking & My Groups",
    title: "Every Event Becomes Your",
    accentWord: "Private Community",
    description:
      "Scan the official Event QR on arrival to enter a private verified attendee space. Connect across all business categories or filter to a specific occupation, revisit every event inside My Groups, and even host your own event anytime.",
    points: [
      "Connect with all business categories or pick a specific occupation",
      "Every event you attend stays organised inside My Groups",
      "Switch seamlessly from Attendee to Host an Event whenever you're ready",
    ],
    visualTitle: "My Groups & Smart Match",
    visualStat: "Attend · Connect · Grow",
    visualSub: "Private member lists · Mutual-consent privacy",
    chips: ["Event QR Entry", "Occupation Filter", "My Groups", "Host an Event"],
    ctaLabel: "Preview Post-QR Event Page",
    ctaHref: "/e/techsummit-2026-demo",
  },
  {
    tag: "03 · Organiser & Admin Command",
    title: "Launch, Approve & Measure",
    accentWord: "Everything Live",
    description:
      "Organisers create an event and generate their official QR in minutes, backed by Super Admin approval and request handling. Track live QR check-ins on 3D flashcards, watch the networking pulse live, and export verified attendee lists in one click.",
    points: [
      "Create & Generate QR with streamlined Super Admin approval",
      "Interactive 3D KPI flashcards, animated breakdown & live networking pulse",
      "Organisers can also scan Event QRs as attendees whenever they visit other events",
    ],
    visualTitle: "Organiser & Admin Suite",
    visualStat: "Real-Time Event ROI",
    visualSub: "3D Flashcards · Live Pulse · 1-Click Excel Export",
    chips: ["Create & Generate QR", "Admin Approval", "Live Pulse", "Request Handle"],
    ctaLabel: "Explore Organiser Portal",
    ctaHref: "/auth/organiser/login",
  },
];

export function PlatformShowcase() {
  return (
    <section
      aria-label="Inside VIMS Events"
      className="relative py-20 lg:py-28 overflow-hidden"
      style={{
        background: "linear-gradient(180deg, #EFE9DC 0%, #F7F4EE 50%, #EFE9DC 100%)",
      }}
    >
      <NetworkGraphBackdrop idPrefix="showcase-net" accentTone="navy" />

      <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-20">
        {/* Heading */}
        <div className="max-w-3xl mx-auto text-center">
          <span className="inline-block rounded-full bg-[#0E1F3D] text-[#E6DEC8] px-4 py-1 text-[10px] font-bold uppercase tracking-[0.18em] mb-4">
            Inside VIMS Events
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-[#0A1628] tracking-tight leading-[1.1] text-balance">
            Built for every moment of{" "}
            <span className="font-serif font-semibold italic text-[#0D9488]">event networking</span>
          </h2>
          <p className="mt-3 text-base sm:text-lg text-[#0E1F3D]/70 leading-relaxed">
            From your first QR scan at the venue door to saving paper cards and tracking live ROI — everything works seamlessly across Web and our installable Mobile App.
          </p>
        </div>

        {/* Dedicated Editorial Segments */}
        <div className="space-y-16 lg:space-y-24">
          {SEGMENTS.map((seg, idx) => {
            const reverse = idx % 2 === 1;
            return (
              <div
                key={seg.tag}
                className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-14 items-center"
              >
                {/* Text Explanation */}
                <div className={`space-y-4 ${reverse ? "lg:order-2" : ""}`}>
                  <span className="inline-flex items-center gap-2 rounded-full bg-[#0E1F3D]/10 border border-[#0E1F3D]/15 px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#0E1F3D]">
                    {seg.tag}
                  </span>
                  <h3 className="text-2xl sm:text-3xl font-extrabold text-[#0A1628] leading-tight">
                    {seg.title}{" "}
                    <span className="font-serif font-semibold italic text-[#9A6B3F]">
                      {seg.accentWord}
                    </span>
                  </h3>
                  <p className="text-sm sm:text-base text-[#0E1F3D]/75 leading-relaxed">
                    {seg.description}
                  </p>
                  <ul className="space-y-2.5 pt-1">
                    {seg.points.map((pt) => (
                      <li
                        key={pt}
                        className="flex items-start gap-2.5 text-sm font-medium text-[#0E1F3D]/85"
                      >
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0D9488] text-white">
                          <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                        </span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="pt-2">
                    <Link href={seg.ctaHref} className="btn-navy px-5 py-2.5 text-xs font-extrabold">
                      {seg.ctaLabel} →
                    </Link>
                  </div>
                </div>

                {/* Editorial Visual Highlight Card (pops up smoothly on hover) */}
                <motion.div
                  whileHover={{ y: -6, scale: 1.02 }}
                  transition={{ type: "spring", stiffness: 280, damping: 22 }}
                  className={`relative overflow-hidden rounded-3xl vims-hero border border-[#E6DEC8]/25 p-7 sm:p-8 text-white shadow-2xl shadow-[#0A1628]/20 ${
                    reverse ? "lg:order-1" : ""
                  }`}
                >
                  <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-[#D4B483]/20 blur-3xl" />
                  <div className="pointer-events-none absolute -left-10 -bottom-10 h-36 w-36 rounded-full bg-[#5EEAD4]/15 blur-3xl" />

                  <div className="relative z-10 space-y-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#D4B483]">
                        {seg.visualTitle}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[10px] font-bold text-[#5EEAD4]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#5EEAD4] animate-pulse" />
                        Web &amp; Mobile App
                      </span>
                    </div>

                    <div>
                      <p className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                        {seg.visualStat}
                      </p>
                      <p className="mt-1.5 text-xs sm:text-sm text-slate-300">
                        {seg.visualSub}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-2">
                      {seg.chips.map((chip) => (
                        <span
                          key={chip}
                          className="rounded-full border border-[#E6DEC8]/25 bg-white/[0.08] px-3 py-1.5 text-[11px] font-semibold text-[#E6DEC8] backdrop-blur-sm"
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                  </div>
                </motion.div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
