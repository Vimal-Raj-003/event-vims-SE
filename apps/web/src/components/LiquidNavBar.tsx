"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export interface LiquidNavTab {
  href: string;
  label: string;
  badge?: number;
  icon: (active: boolean) => ReactNode;
}

interface LiquidNavBarProps {
  tabs: LiquidNavTab[];
  activeIndex: number;
}

// Geometry matching the Flutter LiquidNavBar
const OVERHANG = 28;
const BAR_HEIGHT = 64;
const CIRCLE_RADIUS = 25;
const GAP = 7;
const SHOULDER = 18;
const DURATION_MS = 500;

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function buildDipPath(
  width: number,
  height: number,
  dipX: number,
  top: number,
  radius: number,
  shoulder: number,
): string {
  const half = radius + shoulder;
  const depth = radius;
  const corner = Math.min(18, Math.max(0, dipX - half - 4));
  const rightCorner = Math.min(18, Math.max(0, width - (dipX + half) - 4));

  const x0 = Math.max(corner, dipX - half);
  const x1 = Math.min(width - rightCorner, dipX + half);
  const c1x = dipX - half + shoulder * 0.9;
  const c2x = dipX - radius * 0.95;
  const c3x = dipX + radius * 0.95;
  const c4x = dipX + half - shoulder * 0.9;

  return [
    `M 0 ${top + corner}`,
    corner > 0 ? `Q 0 ${top}, ${corner} ${top}` : `L 0 ${top}`,
    `L ${x0} ${top}`,
    `C ${c1x} ${top}, ${c2x} ${top + depth}, ${dipX} ${top + depth}`,
    `C ${c3x} ${top + depth}, ${c4x} ${top}, ${x1} ${top}`,
    `L ${width - rightCorner} ${top}`,
    rightCorner > 0 ? `Q ${width} ${top}, ${width} ${top + rightCorner}` : `L ${width} ${top}`,
    `L ${width} ${height}`,
    `L 0 ${height}`,
    "Z",
  ].join(" ");
}

export function LiquidNavBar({ tabs, activeIndex }: LiquidNavBarProps) {
  const safeActive = activeIndex >= 0 && activeIndex < tabs.length ? activeIndex : 0;
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(512);

  const animRef = useRef({
    circleFrom: safeActive,
    dipFrom: safeActive,
    to: safeActive,
    circlePos: safeActive,
    dipPos: safeActive,
    sink: 0,
    rafId: 0,
  });

  const [renderState, setRenderState] = useState({
    circlePos: safeActive,
    dipPos: safeActive,
    sink: 0,
  });

  // Measure exact rendered width synchronously & on every resize
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      if (w > 0) setWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // Animate circle (leads with overshoot) + liquid dip (follows a beat later) + sink
  useEffect(() => {
    const state = animRef.current;
    if (state.to === safeActive) return;

    cancelAnimationFrame(state.rafId);

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion) {
      state.circleFrom = safeActive;
      state.dipFrom = safeActive;
      state.to = safeActive;
      state.circlePos = safeActive;
      state.dipPos = safeActive;
      state.sink = 0;
      setRenderState({ circlePos: safeActive, dipPos: safeActive, sink: 0 });
      return;
    }

    state.circleFrom = state.circlePos;
    state.dipFrom = state.dipPos;
    state.to = safeActive;

    const startTime = performance.now();

    const tick = (now: number) => {
      const t = clamp01((now - startTime) / DURATION_MS);

      const circleT = easeOutBack(clamp01(t / 0.85));
      const dipT = easeInOutCubic(clamp01((t - 0.1) / 0.9));
      const sink = Math.sin(Math.PI * t) * 9;

      state.circlePos = lerp(state.circleFrom, state.to, circleT);
      state.dipPos = lerp(state.dipFrom, state.to, dipT);
      state.sink = sink;

      setRenderState({
        circlePos: state.circlePos,
        dipPos: state.dipPos,
        sink: state.sink,
      });

      if (t < 1) {
        state.rafId = requestAnimationFrame(tick);
      } else {
        state.circlePos = state.to;
        state.dipPos = state.to;
        state.sink = 0;
        setRenderState({ circlePos: state.to, dipPos: state.to, sink: 0 });
      }
    };

    state.rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(state.rafId);
  }, [safeActive]);

  const count = tabs.length;
  const cellPct = 100 / count;
  const centrePct = (pos: number) => (pos + 0.5) * cellPct;

  const dipX = ((renderState.dipPos + 0.5) / count) * width;
  const circleY = OVERHANG + 4 + renderState.sink;
  const totalHeight = OVERHANG + BAR_HEIGHT;
  const dipPath = buildDipPath(
    width,
    totalHeight,
    dipX,
    OVERHANG,
    CIRCLE_RADIUS + GAP,
    SHOULDER,
  );

  const activeTab = tabs[safeActive]!;

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 left-0 right-0 z-50 pointer-events-none"
    >
      <div
        ref={containerRef}
        className="relative mx-auto w-full max-w-lg pointer-events-auto select-none"
        style={{ height: totalHeight }}
      >
        {/* Liquid dipped Midnight Navy bar — exact pixel match */}
        <svg
          width={width}
          height={totalHeight}
          viewBox={`0 0 ${width} ${totalHeight}`}
          className="absolute inset-0 block overflow-visible drop-shadow-[0_-6px_18px_rgba(10,22,40,0.28)]"
          aria-hidden="true"
        >
          <path d={dipPath} fill="#0A1628" />
        </svg>

        {/* Inactive tab buttons — percentage-aligned so all 5 cells stay evenly distributed */}
        {tabs.map((tab, i) => {
          const isActive = i === safeActive;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              aria-label={tab.label}
              className="absolute flex items-center justify-center transition-opacity duration-150"
              style={{
                left: `${i * cellPct}%`,
                width: `${cellPct}%`,
                top: OVERHANG,
                height: BAR_HEIGHT,
                opacity: isActive ? 0 : 1,
              }}
            >
              <span className="relative inline-flex items-center justify-center text-[#94A3B8] hover:text-[#E6DEC8] transition-colors">
                {tab.icon(false)}
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2 flex h-4 min-w-[16px] items-center justify-center">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#BE123C] opacity-70" />
                    <span className="relative inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#BE123C] px-1 text-[9px] font-extrabold text-white shadow-sm ring-1 ring-[#0A1628]">
                      {tab.badge > 9 ? "9+" : tab.badge}
                    </span>
                  </span>
                )}
              </span>
            </Link>
          );
        })}

        {/* Active tab label centered right underneath the dip */}
        <div
          className="pointer-events-none absolute -translate-x-1/2 text-center"
          style={{
            left: `${centrePct(renderState.dipPos)}%`,
            top: OVERHANG + CIRCLE_RADIUS + GAP + 7,
          }}
        >
          <span className="text-[9px] font-extrabold uppercase tracking-wide text-[#E6DEC8] whitespace-nowrap">
            {activeTab.label}
          </span>
        </div>

        {/* Floating raised Warm Sand / Bronze gradient circle */}
        <Link
          href={activeTab.href}
          aria-label={activeTab.label}
          className="absolute -translate-x-1/2 flex items-center justify-center rounded-full text-[#0A1628] ring-2 ring-[#E6DEC8]/30"
          style={{
            left: `${centrePct(renderState.circlePos)}%`,
            top: circleY - CIRCLE_RADIUS,
            width: CIRCLE_RADIUS * 2,
            height: CIRCLE_RADIUS * 2,
            background: "linear-gradient(135deg, #F2EBDA 0%, #E6DEC8 45%, #C69B6D 100%)",
            boxShadow:
              "0 8px 22px -2px rgba(198, 155, 109, 0.55), 0 4px 10px rgba(10, 22, 40, 0.35)",
          }}
        >
          <span className="relative inline-flex items-center justify-center">
            {activeTab.icon(true)}
            {activeTab.badge !== undefined && activeTab.badge > 0 && (
              <span className="absolute -top-2 -right-2.5 flex h-4 min-w-[16px] items-center justify-center">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#BE123C] opacity-70" />
                <span className="relative inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#BE123C] px-1 text-[9px] font-extrabold text-white shadow-sm">
                  {activeTab.badge > 9 ? "9+" : activeTab.badge}
                </span>
              </span>
            )}
          </span>
        </Link>
      </div>

      {/* Safe-area bottom fill matching bar color */}
      <div className="mx-auto w-full max-w-lg bg-[#0A1628] pb-[env(safe-area-inset-bottom)]" />
    </nav>
  );
}
