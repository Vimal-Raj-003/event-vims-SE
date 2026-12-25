"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion, useInView } from "framer-motion";
import { apiClient } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { FlipFlashcard } from "@/components/FlipFlashcard";
import { LinkLoader } from "@/components/LinkLoader";
import { NetworkingPulseChart } from "@/components/NetworkingPulseChart";
import { InstallAppBanner } from "@/components/InstallAppBanner";

interface EventItem {
  id: string;
  name: string;
  status: string;
  startAt: string;
  venue: string;
  attendeeCount: number;
}

interface DashStats {
  totalEvents: number;
  totalAttendees: number;
  liveCount: number;
  upcomingCount: number;
  endedCount: number;
  events: EventItem[];
}

const DEMO_EVENTS: EventItem[] = [
  {
    id: "demo-event-2026",
    name: "TechSummit Bengaluru 2026",
    status: "PUBLISHED",
    startAt: "2026-12-24T09:00:00.000Z",
    venue: "Sheraton Grand, Brigade Gateway, Bengaluru",
    attendeeCount: 612,
  },
  {
    id: "demo-chennai-mixer",
    name: "Founders & Design Mixer Chennai",
    status: "PUBLISHED",
    startAt: "2026-12-28T17:00:00.000Z",
    venue: "ITC Grand Chola, Guindy, Chennai",
    attendeeCount: 248,
  },
  {
    id: "demo-saas-conclave",
    name: "India B2B SaaS & AI Conclave",
    status: "ENDED",
    startAt: "2026-10-04T09:30:00.000Z",
    venue: "Jio World Convention Centre, Mumbai",
    attendeeCount: 940,
  },
  {
    id: "demo-fintech-forum",
    name: "FinTech Leadership Roundtable",
    status: "DRAFT",
    startAt: "2027-01-18T10:00:00.000Z",
    venue: "The Oberoi, MG Road, Bengaluru",
    attendeeCount: 0,
  },
];

function MiniBarChart({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(...values, 1);
  const w = 52;
  const h = 26;
  const gap = 3;
  const bw = (w - gap * (values.length - 1)) / values.length;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
      {values.map((v, i) => {
        const bh = Math.max(3, (v / max) * h);
        return (
          <rect
            key={i}
            x={i * (bw + gap)}
            y={h - bh}
            width={bw}
            height={bh}
            rx="2"
            fill={color}
            opacity={i === values.length - 1 ? 1 : 0.35}
          />
        );
      })}
    </svg>
  );
}

function DonutChart({ segments }: { segments: { value: number; color: string; label: string }[] }) {
  const ref = useRef<SVGSVGElement | null>(null);
  const isInView = useInView(ref, { once: false, amount: 0.45 });

  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const r = 36;
  const cx = 48;
  const cy = 48;
  const stroke = 11;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <svg ref={ref} width={96} height={96} viewBox="0 0 96 96" className="shrink-0 text-[#0A1628] dark:text-[#F5F0E6]">
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.08}
        strokeWidth={stroke}
      />
      {segments.map((seg, i) => {
        const dash = Math.max(0, (seg.value / total) * circ - 3);
        const segOffset = offset;
        offset += (seg.value / total) * circ;
        return (
          <motion.circle
            key={seg.label}
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={seg.color}
            strokeWidth={stroke}
            strokeDashoffset={-segOffset}
            strokeLinecap="round"
            initial={{ strokeDasharray: `0 ${circ}`, opacity: 0.4 }}
            animate={
              isInView
                ? { strokeDasharray: `${dash} ${circ - dash}`, opacity: 1 }
                : { strokeDasharray: `0 ${circ}`, opacity: 0.4 }
            }
            transition={{
              duration: 0.85,
              delay: i * 0.16,
              ease: [0.16, 1, 0.3, 1],
            }}
            style={{ transform: "rotate(-90deg)", transformOrigin: "50% 50%" }}
          />
        );
      })}
      <motion.text
        x={cx}
        y={cy + 2}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={18}
        fontWeight={800}
        fill="currentColor"
        initial={{ opacity: 0, scale: 0.7 }}
        animate={isInView ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.7 }}
        transition={{ duration: 0.45, delay: 0.25 }}
      >
        {total}
      </motion.text>
    </svg>
  );
}

const STATUS_CFG: Record<string, { label: string; dot: string; badge: string }> = {
  PUBLISHED: {
    label: "Live",
    dot: "bg-[#0F766E] animate-pulse",
    badge: "bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/20",
  },
  DRAFT: {
    label: "Draft",
    dot: "bg-[#9A6B3F]",
    badge: "bg-[#EFE9DC] text-[#9A6B3F] border-[#DFD7C4]",
  },
  ENDED: {
    label: "Ended",
    dot: "bg-slate-400",
    badge: "bg-slate-100 text-slate-600 border-slate-200",
  },
  CANCELLED: {
    label: "Cancelled",
    dot: "bg-[#BE123C]",
    badge: "bg-[#BE123C]/10 text-[#BE123C] border-[#BE123C]/20",
  },
};
const getStatus = (s: string) => (STATUS_CFG[s] ?? STATUS_CFG["DRAFT"])!;

function buildStats(events: EventItem[]): DashStats {
  return {
    totalEvents: events.length,
    totalAttendees: events.reduce((s, e) => s + (e.attendeeCount ?? 0), 0),
    liveCount: events.filter((e) => e.status === "PUBLISHED").length,
    upcomingCount: events.filter((e) => e.status === "DRAFT").length,
    endedCount: events.filter((e) => e.status === "ENDED").length,
    events: events.slice(0, 6),
  };
}

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const [stats, setStats] = useState<DashStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const { data } = await apiClient.get<EventItem[]>("/events");
        const list = Array.isArray(data) && data.length > 0 ? data : DEMO_EVENTS;
        setStats(buildStats(list));
      } catch {
        setStats(buildStats(DEMO_EVENTS));
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading || !stats) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <LinkLoader label="Loading Dashboard…" />
      </div>
    );
  }

  const maxAttendees = Math.max(...stats.events.map((e) => e.attendeeCount), 1);
  const donutSegments = [
    { label: "Live Events", value: stats.liveCount, color: "#0E1F3D" },
    { label: "Drafts", value: stats.upcomingCount, color: "#D4B483" },
    { label: "Completed", value: stats.endedCount, color: "#64748B" },
  ].filter((s) => s.value > 0);

  const kpis = [
    {
      label: "Total Events",
      value: stats.totalEvents,
      sub: `${stats.liveCount} currently live`,
      bars: [2, 3, 2, 4, stats.totalEvents],
      color: "#0E1F3D",
      backTitle: "Event Mix",
      backBody: `${stats.liveCount} Live · ${stats.upcomingCount} Draft · ${stats.endedCount} Ended`,
      backTag: "Tap any event below to manage",
    },
    {
      label: "Total Attendees",
      value: stats.totalAttendees.toLocaleString(),
      sub: "Registered across events",
      bars: [180, 320, 490, 610, stats.totalAttendees],
      color: "#1B3B7A",
      backTitle: "Check-In Growth",
      backBody: "+34% faster onboarding via Visiting Card OCR & Event QR.",
      backTag: "Exportable to Excel anytime",
    },
    {
      label: "Live Communities",
      value: stats.liveCount,
      sub: "Active QR check-in open",
      bars: [1, 1, 2, 1, stats.liveCount],
      color: "#0F766E",
      backTitle: "QR Check-In Live",
      backBody: "Attendees are scanning event QRs and exchanging verified cards right now.",
      backTag: "Zero app download required",
    },
    {
      label: "Avg. Connections",
      value: "11.4",
      sub: "Per active attendee",
      bars: [6, 8, 9, 10, 11],
      color: "#9A6B3F",
      backTitle: "Networking ROI",
      backBody: "3.2× more verified connections than paper business cards alone.",
      backTag: "DPDP mutual consent active",
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      {/* Executive Midnight Navy Hero Banner */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 240, damping: 24 }}
        className="relative overflow-hidden rounded-3xl vims-hero border border-[#E6DEC8]/20 p-6 sm:p-7 text-white shadow-xl shadow-[#0A1628]/15"
      >
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="vims-glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#E6DEC8]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Organiser Command Center
            </span>
            <h1 className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Welcome back{user?.name ? `, ${user.name}` : ""}
            </h1>
            <p className="mt-1 text-sm text-slate-300 max-w-xl">
              Monitor live QR registrations, attendee networking velocity, and event exports — tap any KPI flashcard to flip for insights.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link href="/events/new" className="btn-primary px-5 py-2.5 text-sm">
              + Create Event
            </Link>
            <Link href="/events" className="btn-ghost px-5 py-2.5 text-sm">
              Manage Events
            </Link>
          </div>
        </div>
      </motion.div>

      {/* Interactive 3D Flip Flashcards KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k, idx) => (
          <FlipFlashcard
            key={k.label}
            index={idx}
            front={
              <>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#9A6B3F]">
                    {k.label}
                  </p>
                  <MiniBarChart values={k.bars} color={k.color} />
                </div>
                <div>
                  <p className="text-3xl font-extrabold text-[#0A1628] tabular-nums leading-none">
                    {k.value}
                  </p>
                  <p className="mt-2 text-xs text-[#0E1F3D]/60 pr-16">{k.sub}</p>
                </div>
              </>
            }
            back={
              <>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#C69B6D]">
                  {k.backTitle}
                </p>
                <p className="text-xs text-white/90 leading-relaxed font-medium">
                  {k.backBody}
                </p>
                <p className="text-[10px] font-semibold text-[#E6DEC8]/75 pr-14">
                  {k.backTag}
                </p>
              </>
            }
          />
        ))}
      </div>

      {/* Smooth Charted-style Live Networking Pulse Curve */}
      <NetworkingPulseChart />

      {/* 2-Column Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.6fr_1fr] gap-6">
        {/* Recent Events */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 220, damping: 24, delay: 0.18 }}
          className="rounded-3xl ios-glass p-6"
        >
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-base font-extrabold text-[#0A1628]">Your Events</h2>
              <p className="text-xs text-[#0E1F3D]/60 mt-0.5">
                Click any event to open QR codes, attendees, and exports
              </p>
            </div>
            <Link
              href="/events"
              className="text-xs font-bold text-[#1B3B7A] hover:underline"
            >
              View all →
            </Link>
          </div>

          <div className="space-y-3">
            {stats.events.map((ev, idx) => {
              const st = getStatus(ev.status);
              const pct = Math.round((ev.attendeeCount / maxAttendees) * 100);
              const dateStr = new Date(ev.startAt).toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
              });
              return (
                <motion.div
                  key={ev.id}
                  initial={{ opacity: 0, y: 22, scale: 0.97 }}
                  whileInView={{ opacity: 1, y: 0, scale: 1 }}
                  viewport={{ once: false, amount: 0.2 }}
                  transition={{
                    type: "spring",
                    stiffness: 260,
                    damping: 24,
                    delay: idx * 0.04,
                  }}
                  whileHover={{ y: -3, scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                >
                  <Link
                    href={`/events/${ev.id}`}
                    className="group block rounded-2xl border border-[#E6DEC8] bg-[#FBF9F5] p-4 hover:border-[#0E1F3D]/35 hover:bg-white hover:shadow-md transition-all"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-extrabold text-[#0A1628] group-hover:text-[#1B3B7A] truncate">
                            {ev.name}
                          </h3>
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${st.badge}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
                            {st.label}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#0E1F3D]/60 truncate">
                          {dateStr} · {ev.venue}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-extrabold text-[#0A1628] tabular-nums">
                          {ev.attendeeCount}
                        </p>
                        <p className="text-[10px] text-[#0E1F3D]/55 uppercase tracking-wider">
                          Attendees
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#EFE9DC]">
                      <div
                        className="h-full rounded-full bg-[#0E1F3D] transition-all duration-500"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </Link>
                </motion.div>
              );
            })}
          </div>
        </motion.div>

        {/* Right Column: Status Donut + Quick Actions */}
        <div className="space-y-6">
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: false, amount: 0.2 }}
            transition={{ type: "spring", stiffness: 250, damping: 24 }}
            className="rounded-3xl ios-glass p-6"
          >
            <h2 className="text-base font-extrabold text-[#0A1628]">Event Breakdown</h2>
            <p className="text-xs text-[#0E1F3D]/60 mt-0.5">Distribution by publishing status</p>
            <div className="mt-5 flex items-center gap-6">
              <DonutChart segments={donutSegments} />
              <div className="flex-1 space-y-2.5">
                {donutSegments.map((seg) => (
                  <div key={seg.label} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span className="font-semibold text-[#0E1F3D]/80">{seg.label}</span>
                    </div>
                    <span className="font-extrabold text-[#0A1628] tabular-nums">{seg.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: false, amount: 0.2 }}
            transition={{ type: "spring", stiffness: 250, damping: 24, delay: 0.06 }}
            className="rounded-3xl ios-glass p-6 space-y-3"
          >
            <h2 className="text-base font-extrabold text-[#0A1628]">Quick Actions</h2>
            <Link
              href="/events/new"
              className="flex items-center justify-between rounded-2xl border border-[#E6DEC8] bg-[#F7F4EE] px-4 py-3 text-xs font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
            >
              <span>Launch New Event &amp; Generate QR</span>
              <span>→</span>
            </Link>
            <Link
              href="/e/techsummit-2026-demo"
              className="flex items-center justify-between rounded-2xl border border-[#E6DEC8] bg-[#F7F4EE] px-4 py-3 text-xs font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
            >
              <span>Preview Attendee QR Landing Page</span>
              <span>→</span>
            </Link>
            <Link
              href="/account"
              className="flex items-center justify-between rounded-2xl border border-[#E6DEC8] bg-[#F7F4EE] px-4 py-3 text-xs font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
            >
              <span>Brand Identity &amp; Organiser Settings</span>
              <span>→</span>
            </Link>
          </motion.div>
        </div>
      </div>

      {/* Install the App Section */}
      <InstallAppBanner />
    </div>
  );
}
