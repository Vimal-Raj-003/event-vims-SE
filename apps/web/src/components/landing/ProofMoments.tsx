"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useScrollReveal } from "@/hooks/use-scroll-reveal";

const CYCLE_MS = 3400;

interface ProofCard {
  key: string;
  accentGlow: string;
  pillNum: string;
  pillTitle: string;
  pillDesc: string;
  render: () => ReactNode;
}

const CARDS: ProofCard[] = [
  {
    key: "speed",
    accentGlow: "from-[#1B3B7A]/16 via-[#C69B6D]/14 to-transparent",
    pillNum: "01",
    pillTitle: "5-minute event setup",
    pillDesc: "Create your event, submit for approval, and generate your official QR in minutes.",
    render: () => (
      <ProofCardShell
        accent="navy"
        icon={
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
        }
        badge={<>↑ 24× faster</>}
        metric={
          <>
            <span className="text-5xl font-extrabold tracking-tight tabular-nums">5</span>
            <span className="text-xl font-bold text-[#D4B483] ml-1.5">min</span>
          </>
        }
        label="Average event setup"
      >
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-16 text-[11px] font-semibold uppercase tracking-wider text-slate-300/75">Typical</span>
            <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-white/15">
              <div className="absolute inset-y-0 left-0 rounded-full bg-slate-400/70 [animation:barGrowFull_900ms_cubic-bezier(0.16,1,0.3,1)_120ms_forwards] [width:0%]" />
            </div>
            <span className="w-14 text-right text-xs font-semibold tabular-nums text-slate-300">~2 hrs</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="w-16 text-[11px] font-bold uppercase tracking-wider text-[#E6DEC8]">VIMS</span>
            <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-white/15">
              <div className="absolute inset-y-0 left-0 rounded-full bg-[#D4B483] [animation:barGrowSmall_1100ms_cubic-bezier(0.16,1,0.3,1)_300ms_forwards] [width:0%]" />
            </div>
            <span className="w-14 text-right text-xs font-bold tabular-nums text-[#E6DEC8]">5 min</span>
          </div>
        </div>
      </ProofCardShell>
    ),
  },
  {
    key: "live",
    accentGlow: "from-[#C69B6D]/20 via-[#9A6B3F]/14 to-transparent",
    pillNum: "02",
    pillTitle: "Real-time networking pulse",
    pillDesc: "Watch live QR check-ins, connections per minute, and 3D KPI insights as they happen.",
    render: () => (
      <ProofCardShell
        accent="bronze"
        icon={
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
        }
        badge={
          <>
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
            </span>
            Live
          </>
        }
        metric={<span className="text-5xl font-extrabold tracking-tight">Real-time</span>}
        label="ROI dashboards"
      >
        <div>
          <div className="flex h-14 items-end gap-1.5">
            {[40, 65, 50, 80, 55, 75, 90, 60, 85, 70, 95, 78].map((h, i) => (
              <div
                key={i}
                className="flex-1 rounded-md bg-gradient-to-t from-[#C69B6D] to-[#F7F4EE] origin-bottom"
                style={{
                  height: `${h}%`,
                  animation: `liveBar 2.4s ease-in-out ${i * 0.07}s infinite alternate`,
                }}
              />
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px] font-medium text-slate-300">
            <span>Connections / min</span>
            <span className="tabular-nums font-bold text-[#D4B483]">+128</span>
          </div>
        </div>
      </ProofCardShell>
    ),
  },
  {
    key: "compliance",
    accentGlow: "from-[#0F766E]/18 via-[#1B3B7A]/12 to-transparent",
    pillNum: "03",
    pillTitle: "Private & consent-first",
    pillDesc: "Contact details unlock only after mutual acceptance, with full audit logging.",
    render: () => (
      <ProofCardShell
        accent="teal"
        icon={
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z" />
        }
        badge={<>✓ Audit-ready</>}
        metric={<span className="text-5xl font-extrabold tracking-tight">DPDP-safe</span>}
        label="Consent-first by design"
      >
        <ul className="space-y-2.5">
          {[
            { label: "Mutual consent capture", delay: "120ms" },
            { label: "Right to erasure", delay: "260ms" },
            { label: "Immutable audit log", delay: "400ms" },
          ].map((item) => (
            <li
              key={item.label}
              className="flex items-center gap-3 text-sm font-medium text-white/90 opacity-0 [animation:checkInLeft_500ms_cubic-bezier(0.16,1,0.3,1)_forwards]"
              style={{ animationDelay: item.delay }}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/90 text-white">
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </span>
              {item.label}
            </li>
          ))}
        </ul>
      </ProofCardShell>
    ),
  },
];

interface ShellProps {
  accent: "navy" | "bronze" | "teal";
  icon: ReactNode;
  badge: ReactNode;
  metric: ReactNode;
  label: string;
  children: ReactNode;
}

function ProofCardShell(props: ShellProps) {
  const cardBg =
    props.accent === "navy"
      ? "bg-gradient-to-br from-[#0E1F3D] via-[#13294F] to-[#0A1628]"
      : props.accent === "bronze"
        ? "bg-gradient-to-br from-[#1B2A4A] via-[#2A231D] to-[#0E1624]"
        : "bg-gradient-to-br from-[#0A1E28] via-[#0E2F36] to-[#081520]";

  const iconBg =
    props.accent === "navy"
      ? "bg-[#E6DEC8] text-[#0A1628]"
      : props.accent === "bronze"
        ? "bg-[#D4B483] text-[#0A1628]"
        : "bg-emerald-500 text-white";

  return (
    <div
      className={`relative overflow-hidden rounded-[28px] border border-[#E6DEC8]/25 ${cardBg} p-7 text-white shadow-[0_24px_60px_-14px_rgba(10,22,40,0.45)]`}
    >
      {/* Subtle top specular glass sheen */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/35 to-transparent" />

      <div className="flex items-start justify-between gap-3">
        <div className={`flex h-12 w-12 items-center justify-center rounded-2xl shadow-md ${iconBg}`}>
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            {props.icon}
          </svg>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E6DEC8]/25 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8] backdrop-blur-md">
          {props.badge}
        </span>
      </div>
      <div className="mt-5 flex items-baseline">
        <span className="text-white">{props.metric}</span>
      </div>
      <div className="mt-1 text-sm font-semibold text-[#D4B483]">{props.label}</div>
      <div className="mt-6 rounded-2xl bg-white/[0.06] border border-white/10 p-4 backdrop-blur-sm">
        {props.children}
      </div>
    </div>
  );
}

export function ProofMoments() {
  const { ref, revealed } = useScrollReveal<HTMLDivElement>();
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      setActive((a) => (a + 1) % CARDS.length);
    }, CYCLE_MS);
    return () => window.clearInterval(id);
  }, [paused]);

  const advance = () => setActive((a) => (a + 1) % CARDS.length);

  // Order cards relative to active: 0 = front, 1 = middle fanned behind, 2 = back fanned opposite
  const ordered = [
    { card: CARDS[active]!, slot: 0 },
    { card: CARDS[(active + 1) % CARDS.length]!, slot: 1 },
    { card: CARDS[(active + 2) % CARDS.length]!, slot: 2 },
  ];

  return (
    <section
      aria-label="Why teams choose VIMS"
      className="relative bg-[#F7F4EE] py-20 lg:py-28 overflow-hidden"
    >
      <div
        ref={ref}
        className={`relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 transition-all duration-700 ease-out motion-reduce:transition-none ${
          revealed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
        }`}
      >
        <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_1fr] gap-12 lg:gap-16 items-center">
          {/* Left Column: Heading + 3 interactive synced proof-point cards (fills side space cleanly) */}
          <div className="space-y-6">
            <div>
              <span className="inline-block rounded-full bg-[#0E1F3D] text-[#E6DEC8] px-3.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] mb-4">
                Why VIMS
              </span>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-[#0A1628] tracking-tight leading-[1.12] text-balance">
                Three proof points.{" "}
                <span className="font-serif font-semibold italic text-[#9A6B3F]">One promise.</span>
              </h2>
              <p className="mt-3 text-sm sm:text-base text-[#0E1F3D]/70 leading-relaxed max-w-lg">
                Faster setup, live ROI, and consent-first privacy — tap any highlight or the card deck to explore.
              </p>
            </div>

            <div
              className="space-y-3"
              onMouseEnter={() => setPaused(true)}
              onMouseLeave={() => setPaused(false)}
            >
              {CARDS.map((c, idx) => {
                const isActive = idx === active;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setActive(idx)}
                    className={`w-full text-left rounded-2xl border p-4 transition-all duration-300 flex items-start gap-3.5 ${
                      isActive
                        ? "border-[#0E1F3D] bg-white shadow-md shadow-[#0A1628]/8 translate-x-1"
                        : "border-[#E6DEC8] bg-white/75 hover:bg-white hover:border-[#C69B6D]"
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold transition-colors ${
                        isActive
                          ? "bg-[#0E1F3D] text-[#E6DEC8]"
                          : "bg-[#EFE9DC] text-[#9A6B3F]"
                      }`}
                    >
                      {c.pillNum}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold text-[#0A1628]">{c.pillTitle}</p>
                      <p className="mt-0.5 text-xs text-[#0E1F3D]/65 leading-relaxed">{c.pillDesc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Stacked 3D Fanned Card Deck */}
          <div
            className="relative mx-auto w-full max-w-md cursor-pointer select-none"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onClick={advance}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                advance();
              }
            }}
            aria-label="Cycle proof point cards"
          >
            {/* Centered subtle halo strictly behind the deck */}
            <motion.div
              key={CARDS[active]!.key}
              initial={{ opacity: 0.3, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.8, ease: "easeOut" }}
              className={`pointer-events-none absolute inset-0 -m-8 rounded-full bg-gradient-radial ${CARDS[active]!.accentGlow} blur-3xl`}
            />

            <div className="relative h-[370px] w-full">
              <AnimatePresence initial={false} mode="popLayout">
                {[...ordered].reverse().map(({ card, slot }) => {
                  const target =
                    slot === 0
                      ? { scale: 1, y: 0, x: 0, rotate: 0, opacity: 1, zIndex: 30 }
                      : slot === 1
                        ? { scale: 0.93, y: -16, x: -16, rotate: -6, opacity: 0.72, zIndex: 20 }
                        : { scale: 0.86, y: -28, x: 18, rotate: 7, opacity: 0.45, zIndex: 10 };

                  return (
                    <motion.div
                      key={card.key}
                      layout
                      initial={{ scale: 0.85, y: -32, opacity: 0 }}
                      animate={target}
                      exit={{
                        y: 165,
                        x: -10,
                        rotate: -5,
                        scale: 0.92,
                        opacity: 0,
                        zIndex: 40,
                      }}
                      transition={{
                        duration: 0.68,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      className="absolute inset-0"
                      style={{ zIndex: target.zIndex }}
                    >
                      {card.render()}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>

            {/* Interactive Deck Dots */}
            <div
              className="mt-8 flex items-center justify-center gap-3"
              role="tablist"
              aria-label="Proof points"
              onClick={(e) => e.stopPropagation()}
            >
              {CARDS.map((c, idx) => {
                const isActive = idx === active;
                return (
                  <button
                    key={c.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={`Show proof point ${idx + 1}`}
                    onClick={() => setActive(idx)}
                    className="group relative h-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E1F3D] focus-visible:ring-offset-2 rounded-full transition-all"
                    style={{ width: isActive ? 32 : 10 }}
                  >
                    <span
                      className={`block h-full w-full rounded-full transition-colors duration-300 ${
                        isActive ? "bg-[#0E1F3D]" : "bg-[#DFD7C4] group-hover:bg-[#C8B99B]"
                      }`}
                    />
                    {isActive && !paused && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 rounded-full bg-[#D4B483] [width:0%] [animation:dotProgress_3400ms_linear_forwards]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
