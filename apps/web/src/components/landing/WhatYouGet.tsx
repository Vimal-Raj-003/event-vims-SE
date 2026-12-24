"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useAutoSpotlight } from "@/hooks/use-auto-spotlight";
import { useScrollReveal } from "@/hooks/use-scroll-reveal";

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
    title: "5-minute event setup",
    body: "Guided wizard handles branding, registration fields, and networking rules in one pass.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
      </svg>
    ),
  },
  {
    title: "Real-time analytics",
    body: "Connections-per-hour, top connectors, drop-off, and response times — visible during the event.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
      </svg>
    ),
  },
  {
    title: "Custom branding",
    body: "Logo, colours, and branded digital business cards matching your event identity end-to-end.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.53 16.122a3 3 0 00-5.78 1.128 2.25 2.25 0 01-2.4 2.245 4.5 4.5 0 008.4-2.245c0-.399-.078-.78-.22-1.128zm0 0a15.998 15.998 0 003.388-1.62m-5.043-.025a15.994 15.994 0 011.622-3.395m3.42 3.42a15.995 15.995 0 004.764-4.648l3.876-5.814a1.151 1.151 0 00-1.597-1.597L14.146 6.32a15.996 15.996 0 00-4.649 4.763m3.42 3.42a6.776 6.776 0 00-3.42-3.42" />
      </svg>
    ),
  },
  {
    title: "Excel export",
    body: "Four structured sheets: attendees, connections, engagement, and audit log — CRM-ready.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
      </svg>
    ),
  },
  {
    title: "Live announcements",
    body: "Push updates to every attendee mid-event with zero app download required.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 110-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 01-1.44-4.282m3.102.069a18.03 18.03 0 01-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 018.835 2.535M10.34 6.66a23.847 23.847 0 008.835-2.535m0 0A23.74 23.74 0 0018.795 3m.38 1.125a23.91 23.91 0 011.014 5.395m-1.014 8.855c-.118.38-.245.754-.38 1.125m.38-1.125a23.91 23.91 0 001.014-5.395m0-3.46c.495.413.811 1.035.811 1.73 0 .695-.316 1.317-.811 1.73m0-3.46a24.347 24.347 0 010 3.46" />
      </svg>
    ),
  },
  {
    title: "DPDP compliant",
    body: "Consent capture, right to access, and right to erasure built directly into the platform.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z" />
      </svg>
    ),
  },
];

const ATTENDEE_BLOCKS: FeatureBlock[] = [
  {
    title: "Visiting card OCR scanner",
    body: "Snap a paper business card with your phone camera to auto-fill your profile in seconds.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
      </svg>
    ),
  },
  {
    title: "One-scan QR exchange",
    body: "Connect with anyone in the room in two seconds. Their vCard lands directly in your contacts.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
      </svg>
    ),
  },
  {
    title: "Smart directory",
    body: "Search by name, company, industry, or role. Filter to find the exact people who matter.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
      </svg>
    ),
  },
  {
    title: "Privacy-first",
    body: "Phone and email are shared only after both sides accept. Pause your visibility any time.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
      </svg>
    ),
  },
  {
    title: "Personal dashboard",
    body: "Every connection saved, every conversation noted. Follow up after the event with context.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
      </svg>
    ),
  },
  {
    title: "vCard / CSV export",
    body: "Walk out with a clean address book. Zero retyping, zero lost paper business cards.",
    icon: (
      <svg {...ICON_PROPS}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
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
      className="relative bg-[#F7F4EE] py-16 lg:py-24 scroll-mt-20 overflow-hidden border-b border-[#E6DEC8]"
    >
      <div
        ref={revealRef}
        className={`relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 transition-all duration-700 ease-out motion-reduce:transition-none ${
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

          {/* Desktop segmented control */}
          <div
            role="tablist"
            aria-label="Audience"
            className="hidden sm:inline-flex rounded-2xl border border-[#DFD7C4] bg-[#EFE9DC] p-1"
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
              className={`rounded-xl px-5 py-2.5 text-sm font-bold transition-all ${
                role === "organiser"
                  ? "bg-[#0E1F3D] text-[#E6DEC8] shadow-sm"
                  : "text-[#0E1F3D]/70 hover:text-[#0A1628]"
              }`}
            >
              For Organisers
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
              className={`rounded-xl px-5 py-2.5 text-sm font-bold transition-all ${
                role === "attendee"
                  ? "bg-[#0E1F3D] text-[#E6DEC8] shadow-sm"
                  : "text-[#0E1F3D]/70 hover:text-[#0A1628]"
              }`}
            >
              For Attendees
            </button>
          </div>
        </div>

        {/* Mobile segmented control */}
        <div role="tablist" aria-label="Audience" className="sm:hidden flex gap-2 mt-8">
          <button
            ref={organiserMobileRef}
            id="tab-organiser-m"
            role="tab"
            aria-selected={role === "organiser"}
            aria-controls="features-panel"
            tabIndex={role === "organiser" ? 0 : -1}
            onClick={() => setRole("organiser")}
            onKeyDown={(e) => switchRoleByKey(e, "mobile")}
            className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-colors ${
              role === "organiser" ? "bg-[#0E1F3D] text-[#E6DEC8]" : "bg-[#EFE9DC] text-[#0E1F3D]/70"
            }`}
          >
            Organisers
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
            className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-colors ${
              role === "attendee" ? "bg-[#0E1F3D] text-[#E6DEC8]" : "bg-[#EFE9DC] text-[#0E1F3D]/70"
            }`}
          >
            Attendees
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
              <article
                key={b.title}
                onMouseEnter={() => setHoveredIndex(idx)}
                className={`group relative overflow-hidden rounded-2xl border p-6 transition-all duration-300 ${
                  isActive
                    ? "border-[#0E1F3D] bg-[#0E1F3D] text-white shadow-xl shadow-[#0A1628]/15 -translate-y-1"
                    : "border-[#E6DEC8] bg-white text-[#0A1628] shadow-sm hover:border-[#C8B99B]"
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
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
