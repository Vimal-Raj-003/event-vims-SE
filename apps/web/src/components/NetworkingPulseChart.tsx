"use client";

import { useRef, useState } from "react";
import { motion, useInView } from "framer-motion";

interface DataPoint {
  time: string;
  value: number;
}

const DATASETS: Record<"connections" | "checkins", { label: string; unit: string; points: DataPoint[] }> = {
  connections: {
    label: "Connections",
    unit: "connections",
    points: [
      { time: "9 AM", value: 42 },
      { time: "11 AM", value: 118 },
      { time: "1 PM", value: 96 },
      { time: "3 PM", value: 184 },
      { time: "5 PM", value: 238 },
      { time: "7 PM", value: 192 },
    ],
  },
  checkins: {
    label: "QR Check-ins",
    unit: "check-ins",
    points: [
      { time: "9 AM", value: 210 },
      { time: "11 AM", value: 165 },
      { time: "1 PM", value: 94 },
      { time: "3 PM", value: 78 },
      { time: "5 PM", value: 52 },
      { time: "7 PM", value: 13 },
    ],
  },
};

const W = 560;
const H = 170;
const PAD_X = 28;
const PAD_TOP = 26;
const PAD_BOTTOM = 28;

function buildSmoothPath(coords: { x: number; y: number }[]): string {
  if (coords.length === 0) return "";
  let d = `M ${coords[0]!.x} ${coords[0]!.y}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i]!;
    const p1 = coords[i + 1]!;
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

export function NetworkingPulseChart() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isInView = useInView(containerRef, { once: false, amount: 0.35 });

  const [metric, setMetric] = useState<"connections" | "checkins">("connections");
  const [activeIdx, setActiveIdx] = useState<number>(4);

  const dataset = DATASETS[metric];
  const maxVal = Math.max(...dataset.points.map((p) => p.value), 1) * 1.15;
  const usableW = W - PAD_X * 2;
  const usableH = H - PAD_TOP - PAD_BOTTOM;

  const coords = dataset.points.map((p, i) => ({
    x: PAD_X + (i / (dataset.points.length - 1)) * usableW,
    y: PAD_TOP + usableH - (p.value / maxVal) * usableH,
    ...p,
  }));

  const linePath = buildSmoothPath(coords);
  const areaPath = `${linePath} L ${coords[coords.length - 1]!.x} ${H - PAD_BOTTOM} L ${coords[0]!.x} ${H - PAD_BOTTOM} Z`;
  const activePoint = coords[Math.min(activeIdx, coords.length - 1)]!;
  const totalSum = dataset.points.reduce((acc, p) => acc + p.value, 0);

  return (
    <motion.div
      ref={containerRef}
      initial={{ opacity: 0, y: 20, scale: 0.98 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: false, amount: 0.25 }}
      transition={{ type: "spring", stiffness: 240, damping: 24 }}
      className="rounded-3xl ios-glass p-6 overflow-hidden"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#0F766E] animate-pulse" />
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F]">
              Live Networking Pulse
            </p>
          </div>
          <div className="mt-1 flex items-baseline gap-2.5">
            <h2 className="text-lg font-extrabold text-[#0A1628] tracking-tight">
              {totalSum.toLocaleString()} {dataset.unit}
            </h2>
            <span className="text-xs font-semibold text-[#0E1F3D]/55">
              Peak at {activePoint.time} ({activePoint.value})
            </span>
          </div>
        </div>

        {/* Clean Mode Switcher */}
        <div className="inline-flex rounded-xl border border-[#DFD7C4] bg-[#EFE9DC] p-1 self-start sm:self-auto">
          {(["connections", "checkins"] as const).map((key) => {
            const active = metric === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setMetric(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                  active
                    ? "bg-[#0E1F3D] text-[#E6DEC8] shadow-sm"
                    : "text-[#0E1F3D]/70 hover:text-[#0A1628]"
                }`}
              >
                {DATASETS[key].label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Smooth Charted SVG Curve */}
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-44 sm:h-48 overflow-visible"
          role="img"
          aria-label="Live event networking activity curve"
        >
          <defs>
            <linearGradient id="pulseAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1B3B7A" stopOpacity="0.22" />
              <stop offset="65%" stopColor="#C69B6D" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#C69B6D" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="pulseStrokeGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#0E1F3D" />
              <stop offset="55%" stopColor="#1B3B7A" />
              <stop offset="100%" stopColor="#C69B6D" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal guide lines */}
          {[0.25, 0.55, 0.85].map((ratio) => {
            const y = PAD_TOP + usableH * ratio;
            return (
              <line
                key={ratio}
                x1={PAD_X}
                x2={W - PAD_X}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity={0.07}
                strokeDasharray="4 5"
              />
            );
          })}

          {/* Soft fading area fill under curve */}
          <motion.path
            key={`area-${metric}`}
            d={areaPath}
            fill="url(#pulseAreaGrad)"
            initial={{ opacity: 0 }}
            animate={isInView ? { opacity: 1 } : { opacity: 0 }}
            transition={{ duration: 0.9, ease: "easeOut" }}
          />

          {/* Smooth self-drawing spline curve */}
          <motion.path
            key={`line-${metric}`}
            d={linePath}
            fill="none"
            stroke="url(#pulseStrokeGrad)"
            strokeWidth="3"
            strokeLinecap="round"
            initial={{ pathLength: 0, opacity: 0.3 }}
            animate={isInView ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.3 }}
            transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
          />

          {/* Vertical guide line gliding smoothly to active point */}
          <motion.line
            animate={{ x1: activePoint.x, x2: activePoint.x, y1: activePoint.y, y2: H - PAD_BOTTOM }}
            transition={{ type: "spring", stiffness: 260, damping: 26 }}
            stroke="#C69B6D"
            strokeWidth="1.5"
            strokeDasharray="3 3"
            strokeOpacity={0.65}
          />

          {/* Gliding active pulse halo + dot */}
          <motion.circle
            animate={{ cx: activePoint.x, cy: activePoint.y }}
            transition={{ type: "spring", stiffness: 260, damping: 26 }}
            r={11}
            fill="#C69B6D"
            fillOpacity={0.22}
          />
          <motion.circle
            animate={{ cx: activePoint.x, cy: activePoint.y }}
            transition={{ type: "spring", stiffness: 260, damping: 26 }}
            r={5.5}
            fill="#0E1F3D"
            stroke="#E6DEC8"
            strokeWidth="2.5"
          />

          {/* Interactive hit targets & x-axis labels */}
          {coords.map((pt, i) => {
            const isActive = i === activeIdx;
            return (
              <g
                key={pt.time}
                className="cursor-pointer"
                onMouseEnter={() => setActiveIdx(i)}
                onClick={() => setActiveIdx(i)}
              >
                <rect
                  x={pt.x - usableW / (coords.length * 2)}
                  y={0}
                  width={usableW / coords.length}
                  height={H}
                  fill="transparent"
                />
                {!isActive && (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={3}
                    fill="#9A6B3F"
                    fillOpacity={0.45}
                  />
                )}
                <text
                  x={pt.x}
                  y={H - 6}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight={isActive ? 800 : 600}
                  fill="currentColor"
                  fillOpacity={isActive ? 0.95 : 0.45}
                >
                  {pt.time}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Floating frosted glass callout pill synchronized to active point */}
        <motion.div
          animate={{
            left: `${(activePoint.x / W) * 100}%`,
          }}
          transition={{ type: "spring", stiffness: 260, damping: 26 }}
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-full ios-glass-pill px-3 py-1 text-[11px] font-extrabold text-[#0A1628] whitespace-nowrap"
        >
          {activePoint.time} · <span className="text-[#9A6B3F]">{activePoint.value}</span>
        </motion.div>
      </div>
    </motion.div>
  );
}
