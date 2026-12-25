"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useAutoSpotlight } from "@/hooks/use-auto-spotlight";
import { useScrollReveal } from "@/hooks/use-scroll-reveal";
import { NetworkGraphBackdrop } from "./NetworkGraphBackdrop";

type Role = "organiser" | "attendee";

interface FeatureBlock {
  title: string;
  body: string;
  icon: ReactNode;
}

const SPOTLIGHT_INTERVAL_MS = 2400;

const ICON_PROPS = {
  className: "h-5 w-5",
  fill: "none",
  viewBox: "0 0 24 24",
  stroke: "currentColor",
  strokeWidth: 1.75,
} as const;

const ORGANISER_BLOCKS: FeatureBlock[] = [
  {
    title: "Create & Generate Official QR",
    body: "Launch an event in minutes, submit for quick Admin approval, and activate your official Event QR.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5z" />
      </svg>
    ),
  },
  {
    title: "Live Pulse & 3D KPI Flashcards",
    body: "Track QR check-ins, networking velocity, and event breakdown live on interactive 3D flashcards.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
      </svg>
    ),
  },
  {
    title: "Auto-Sync Attendees & Excel Export",
    body: "Every QR registration lands automatically in your attendee table — download clean Excel sheets in one click.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
      </svg>
    ),
  },
  {
    title: "Join & Network as Attendee Too",
    body: "Switch straight to the QR scanner anytime so organisers can also attend events and exchange cards.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
      </svg>
    ),
  },
  {
    title: "Live Alerts & Request Handling",
    body: "Push instant updates to attendees on web and mobile app, with dedicated Admin request handling.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
      </svg>
    ),
  },
  {
    title: "Private & Consent-First",
    body: "Mutual consent capture, audit logs, and custom event branding built directly into every event.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z" />
      </svg>
    ),
  },
];

const ATTENDEE_BLOCKS: FeatureBlock[] = [
  {
    title: "Snap 1 or Multiple Cards in 1 Photo",
    body: "Spread out all the paper visiting cards you collected, take one photo, and save every contact straight to your phone.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
      </svg>
    ),
  },
  {
    title: "Smart Event QR & Occupation Match",
    body: "Scan the Event QR, auto-fill your details, and connect with all business categories or pick a specific occupation.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
      </svg>
    ),
  },
  {
    title: "My Groups & Event Communities",
    body: "Every event you attend becomes a private group — browse verified members and connect anytime.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
  },
  {
    title: "Digital Business Card & Privacy",
    body: "Share your live digital card with a scan. Phone & email unlock only after both sides accept.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
      </svg>
    ),
  },
  {
    title: "Host Your Own Event Anytime",
    body: "Ready to organise a meetup or conference? Switch straight from Attendee Home to launch your own event.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
      </svg>
    ),
  },
  {
    title: "Installable Mobile App & Phone Sync",
    body: "Install VIMS Events on your home screen for 1-tap QR scanning, instant alerts, and Excel or phone contact sync.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3" />
      </svg>
    ),
  },
];

export function WhatYouGet() {
  const [role, setRole] = useState<Role>("organiser");
  const blocks = role === "organiser" ? ORGANISER_BLOCKS : ATTENDEE_BLOCKS;

  const organiserDesktopRef = useRef<HTMLButtonElement>(null);
  const attendeeDesktopRef = useRef<HTMLButtonElement>(null);
  const organiserMobileRef = useRef<HTMLButtonElement>(null);
  const attendeeMobileRef = useRef<HTMLButtonElement>(null);
  const cardsContainerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  useEffect(() => {
    const node = cardsContainerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setInView(entry.isIntersecting);
      },
      { threshold: 0.2 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const { activeIndex, pause, resume } = useAutoSpotlight({
    count: blocks.length,
    intervalMs: SPOTLIGHT_INTERVAL_MS,
    enabled: inView,
    resetKey: role,
  });

  const { ref: revealRef, revealed } = useScrollReveal<HTMLDivElement>();
  const displayedActive = hoveredIndex ?? activeIndex;

  const switchRoleByKey = (
    e: KeyboardEvent<HTMLButtonElement>,
    surface: "desktop" | "mobile",
  ) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const newRole: Role = role === "organiser" ? "attendee" : "organiser";
    setRole(newRole);
    requestAnimationFrame(() => {
      const targetRef =
        surface === "desktop"
          ? newRole === "organiser"
            ? organiserDesktopRef
            : attendeeDesktopRef
          : newRole === "organiser"
            ? organiserMobileRef
            : attendeeMobileRef;
      targetRef.current?.focus();
    });
  };

  return (
    <section
      id="features"
      className="relative py-16 lg:py-24 scroll-mt-20 overflow-hidden"
      style={{
        background: "linear-gradient(180deg, #F7F4EE 0%, #EFE9DC 100%)",
      }}
    >
      <NetworkGraphBackdrop idPrefix="features-net" accentTone="gold" />
      <div
        ref={revealRef}
        className={`relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 transition-all duration-700 ease-out motion-reduce:transition-none ${
          revealed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
          <div className="max-w-2xl">
            <span className="inline-block rounded-full bg-[#EFE9DC] border border-[#DFD7C4] px-3.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F] mb-3">
              What you get
            </span>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-[#0A1628] tracking-tight leading-[1.1] text-balance mb-3">
              Built for{" "}
              <span className="font-serif font-semibold italic text-[#1B3B7A]">both sides</span> of the room
            </h2>
            <p className="text-base sm:text-lg text-[#0E1F3D]/70 leading-relaxed">
              Everything organisers need to run the event, everything attendees need to make it count.
            </p>
          </div>

          {/* Desktop oval pill toggle */}
          <div
            role="tablist"
            aria-label="Audience"
            className="hidden sm:inline-flex items-center rounded-full border border-[#DFD7C4] bg-[#EFE9DC] p-1.5 shadow-inner"
          >
            <button
              ref={organiserDesktopRef}
              id="tab-organiser-d"
              role="tab"
              aria-selected={role === "organiser"}
              aria-controls="features-panel"
              tabIndex={role === "organiser" ? 0 : -1}
              onClick={() => setRole("organiser")}
              onKeyDown={(e) => switchRoleByKey(e, "desktop")}
              className={`relative rounded-full px-6 py-2.5 text-sm font-bold transition-colors ${
                role === "organiser"
                  ? "text-[#E6DEC8]"
                  : "text-[#0E1F3D]/70 hover:text-[#0A1628]"
              }`}
            >
              {role === "organiser" && (
                <motion.span
                  layoutId="features-role-oval-d"
                  transition={{ type: "spring", stiffness: 360, damping: 28 }}
                  className="absolute inset-0 rounded-full bg-[#0E1F3D] shadow-md"
                />
              )}
              <span className="relative z-10">For Organisers</span>
            </button>
            <button
              ref={attendeeDesktopRef}
              id="tab-attendee-d"
              role="tab"
              aria-selected={role === "attendee"}
              aria-controls="features-panel"
              tabIndex={role === "attendee" ? 0 : -1}
              onClick={() => setRole("attendee")}
              onKeyDown={(e) => switchRoleByKey(e, "desktop")}
              className={`relative rounded-full px-6 py-2.5 text-sm font-bold transition-colors ${
                role === "attendee"
                  ? "text-[#E6DEC8]"
                  : "text-[#0E1F3D]/70 hover:text-[#0A1628]"
              }`}
            >
              {role === "attendee" && (
                <motion.span
                  layoutId="features-role-oval-d"
                  transition={{ type: "spring", stiffness: 360, damping: 28 }}
                  className="absolute inset-0 rounded-full bg-[#0E1F3D] shadow-md"
                />
              )}
              <span className="relative z-10">For Attendees</span>
            </button>
          </div>
        </div>

        {/* Mobile oval pill toggle */}
        <div
          role="tablist"
          aria-label="Audience"
          className="sm:hidden flex items-center rounded-full border border-[#DFD7C4] bg-[#EFE9DC] p-1.5 mt-8 shadow-inner"
        >
          <button
            ref={organiserMobileRef}
            id="tab-organiser-m"
            role="tab"
            aria-selected={role === "organiser"}
            aria-controls="features-panel"
            tabIndex={role === "organiser" ? 0 : -1}
            onClick={() => setRole("organiser")}
            onKeyDown={(e) => switchRoleByKey(e, "mobile")}
            className={`relative flex-1 py-2.5 rounded-full text-sm font-bold transition-colors ${
              role === "organiser" ? "text-[#E6DEC8]" : "text-[#0E1F3D]/70"
            }`}
          >
            {role === "organiser" && (
              <motion.span
                layoutId="features-role-oval-m"
                transition={{ type: "spring", stiffness: 360, damping: 28 }}
                className="absolute inset-0 rounded-full bg-[#0E1F3D] shadow-md"
              />
            )}
            <span className="relative z-10">Organisers</span>
          </button>
          <button
            ref={attendeeMobileRef}
            id="tab-attendee-m"
            role="tab"
            aria-selected={role === "attendee"}
            aria-controls="features-panel"
            tabIndex={role === "attendee" ? 0 : -1}
            onClick={() => setRole("attendee")}
            onKeyDown={(e) => switchRoleByKey(e, "mobile")}
            className={`relative flex-1 py-2.5 rounded-full text-sm font-bold transition-colors ${
              role === "attendee" ? "text-[#E6DEC8]" : "text-[#0E1F3D]/70"
            }`}
          >
            {role === "attendee" && (
              <motion.span
                layoutId="features-role-oval-m"
                transition={{ type: "spring", stiffness: 360, damping: 28 }}
                className="absolute inset-0 rounded-full bg-[#0E1F3D] shadow-md"
              />
            )}
            <span className="relative z-10">Attendees</span>
          </button>
        </div>

        <div
          id="features-panel"
          role="tabpanel"
          aria-labelledby={`tab-${role}-d tab-${role}-m`}
          tabIndex={0}
          ref={cardsContainerRef}
          onMouseEnter={pause}
          onMouseLeave={() => {
            setHoveredIndex(null);
            resume();
          }}
          onFocusCapture={pause}
          onBlurCapture={resume}
          className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5"
        >
          {blocks.map((b, idx) => {
            const isActive = idx === displayedActive;
            return (
              <motion.article
                key={`${role}-${b.title}`}
                initial={{ opacity: 0, y: 20, scale: 0.96 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: false, amount: 0.2 }}
                transition={{ type: "spring", stiffness: 240, damping: 24, delay: idx * 0.045 }}
                onMouseEnter={() => setHoveredIndex(idx)}
                className={`group relative overflow-hidden rounded-3xl border p-6 transition-all duration-300 ${
                  isActive
                    ? "border-[#0E1F3D] bg-[#0E1F3D] text-white shadow-xl shadow-[#0A1628]/20 -translate-y-1.5"
                    : "border-[#E6DEC8] bg-white text-[#0A1628] shadow-sm hover:border-[#C69B6D]"
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-xl border flex items-center justify-center mb-5 transition-colors ${
                    isActive
                      ? "bg-[#E6DEC8] text-[#0A1628] border-[#E6DEC8]"
                      : "bg-[#F7F4EE] text-[#0E1F3D] border-[#E6DEC8]"
                  }`}
                >
                  {b.icon}
                </div>
                <h3
                  className={`text-base font-bold mb-2 ${
                    isActive ? "text-white" : "text-[#0A1628]"
                  }`}
                >
                  {b.title}
                </h3>
                <p
                  className={`text-sm leading-relaxed ${
                    isActive ? "text-slate-300" : "text-[#0E1F3D]/70"
                  }`}
                >
                  {b.body}
                </p>
              </motion.article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
