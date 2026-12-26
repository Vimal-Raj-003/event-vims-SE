"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { apiClient } from "@/lib/api-client";
import { FlipFlashcard } from "@/components/FlipFlashcard";
import { LinkLoader } from "@/components/LinkLoader";
import { NetworkingPulseChart } from "@/components/NetworkingPulseChart";
import { InstallAppBanner } from "@/components/InstallAppBanner";

interface Analytics {
  totalOrganisers: number;
  totalEvents: number;
  totalAttendees: number;
  totalConnections: number;
  activeOrganisers: number;
  publishedEvents: number;
  draftEvents: number;
}

interface Organiser {
  id: string;
  name: string;
  organisation: string;
  email: string;
  status: string;
  createdAt: string;
  _count?: { events: number };
}

interface AdminEvent {
  id: string;
  name: string;
  status: string;
  startAt: string;
  venue: string;
  organiser: { organisation: string };
  _count?: { attendees: number; connectionRequests: number };
}

interface PendingEventRequest {
  id: string;
  name: string;
  description?: string;
  venue: string;
  startAt: string;
  expectedCount?: number;
  organiserName: string;
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  submittedAt: string;
}

const DEFAULT_PENDING_REQUESTS: PendingEventRequest[] = [
  {
    id: "evt-req-demo-1",
    name: "Chennai AI Founders Summit 2026",
    venue: "ITC Grand Chola, Guindy, Chennai",
    startAt: "2026-12-30T10:00",
    expectedCount: 350,
    organiserName: "Deeksha Prakash · VIMS Enterprise",
    status: "PENDING_APPROVAL",
    submittedAt: new Date().toISOString(),
  },
];

const DEMO_ANALYTICS: Analytics = {
  totalOrganisers: 38,
  totalEvents: 114,
  totalAttendees: 18420,
  totalConnections: 64310,
  activeOrganisers: 34,
  publishedEvents: 22,
  draftEvents: 15,
};

const DEMO_ORGANISERS: Organiser[] = [
  {
    id: "org-1",
    name: "Priya Sharma",
    organisation: "TechConnect India",
    email: "priya@techconnect.in",
    status: "ACTIVE",
    createdAt: "2026-11-12T00:00:00Z",
    _count: { events: 14 },
  },
  {
    id: "org-2",
    name: "Karthik Rajan",
    organisation: "Madras Design Guild",
    email: "karthik@designguild.in",
    status: "ACTIVE",
    createdAt: "2026-12-01T00:00:00Z",
    _count: { events: 6 },
  },
  {
    id: "org-3",
    name: "Rohan Desai",
    organisation: "StartupFund Ventures",
    email: "rohan@startupfund.vc",
    status: "ACTIVE",
    createdAt: "2026-12-19T00:00:00Z",
    _count: { events: 3 },
  },
];

const DEMO_ADMIN_EVENTS: AdminEvent[] = [
  {
    id: "demo-event-2026",
    name: "TechSummit Bengaluru 2026",
    status: "PUBLISHED",
    startAt: "2026-12-24T09:00:00Z",
    venue: "Sheraton Grand, Bengaluru",
    organiser: { organisation: "TechConnect India" },
    _count: { attendees: 612, connectionRequests: 1840 },
  },
  {
    id: "demo-chennai-mixer",
    name: "Founders & Design Mixer Chennai",
    status: "PUBLISHED",
    startAt: "2026-12-28T17:00:00Z",
    venue: "ITC Grand Chola, Chennai",
    organiser: { organisation: "Madras Design Guild" },
    _count: { attendees: 248, connectionRequests: 690 },
  },
  {
    id: "demo-saas-conclave",
    name: "India B2B SaaS & AI Conclave",
    status: "ENDED",
    startAt: "2026-10-04T09:30:00Z",
    venue: "Jio World Centre, Mumbai",
    organiser: { organisation: "StartupFund Ventures" },
    _count: { attendees: 940, connectionRequests: 3120 },
  },
];

function MiniBar({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(...values, 1);
  const W = 52;
  const H = 26;
  const gap = 3;
  const bw = (W - gap * (values.length - 1)) / values.length;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
      {values.map((v, i) => {
        const bh = Math.max(3, (v / max) * H);
        return (
          <rect
            key={i}
            x={i * (bw + gap)}
            y={H - bh}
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

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: "bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/20",
  SUSPENDED: "bg-[#BE123C]/10 text-[#BE123C] border-[#BE123C]/20",
  PUBLISHED: "bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/20",
  DRAFT: "bg-[#EFE9DC] text-[#9A6B3F] border-[#DFD7C4]",
  ENDED: "bg-slate-100 text-slate-600 border-slate-200",
};

export default function AdminOverviewPage() {
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [organisers, setOrganisers] = useState<Organiser[]>([]);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [eventRequests, setEventRequests] = useState<PendingEventRequest[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("vims:pending_event_requests");
      const parsed = raw ? (JSON.parse(raw) as PendingEventRequest[]) : [];
      if (Array.isArray(parsed) && parsed.length > 0) {
        setEventRequests(parsed);
      } else {
        setEventRequests(DEFAULT_PENDING_REQUESTS);
      }
    } catch {
      setEventRequests(DEFAULT_PENDING_REQUESTS);
    }
  }, []);

  function updateRequestStatus(id: string, nextStatus: "APPROVED" | "REJECTED") {
    setEventRequests((prev) => {
      const target = prev.find((r) => r.id === id);
      const updated = prev.map((r) => (r.id === id ? { ...r, status: nextStatus } : r));
      try {
        localStorage.setItem("vims:pending_event_requests", JSON.stringify(updated));
        if (target) {
          const rawAudit = localStorage.getItem("vims:audit_trail");
          const existingAudit = rawAudit ? JSON.parse(rawAudit) : [];
          const entry = {
            id: `aud-${Date.now()}`,
            actorRole: "Super Admin",
            action:
              nextStatus === "APPROVED"
                ? `Approved & Activated Event QR — ${target.name}`
                : `Rejected Event QR Request — ${target.name}`,
            entityType: "Event QR Approval",
            entityId: target.id,
            metadata: {
              organiser: target.organiserName,
              venue: target.venue,
              decision: nextStatus,
            },
            createdAt: new Date().toISOString(),
            organiser: { name: "Super Admin", email: "superadmin@test.com" },
          };
          localStorage.setItem(
            "vims:audit_trail",
            JSON.stringify([entry, ...(Array.isArray(existingAudit) ? existingAudit : [])].slice(0, 50)),
          );
        }
      } catch {
        // ignore storage errors
      }
      return updated;
    });
  }

  useEffect(() => {
    async function load() {
      try {
        const [aRes, oRes, eRes] = await Promise.all([
          apiClient.get<Analytics>("/admin/analytics"),
          apiClient.get<{ data: Organiser[] }>("/admin/organisers?pageSize=5"),
          apiClient.get<{ data: AdminEvent[] }>("/admin/events?pageSize=6"),
        ]);
        setAnalytics(aRes.data ?? DEMO_ANALYTICS);
        setOrganisers(oRes.data?.data?.length ? oRes.data.data : DEMO_ORGANISERS);
        setEvents(eRes.data?.data?.length ? eRes.data.data : DEMO_ADMIN_EVENTS);
      } catch {
        setAnalytics(DEMO_ANALYTICS);
        setOrganisers(DEMO_ORGANISERS);
        setEvents(DEMO_ADMIN_EVENTS);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading || !analytics) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <LinkLoader label="Loading Platform…" />
      </div>
    );
  }

  const kpis = [
    {
      label: "Organisations",
      value: analytics.totalOrganisers.toLocaleString(),
      sub: `${analytics.activeOrganisers} active tenants`,
      bars: [12, 19, 25, 31, analytics.totalOrganisers],
      color: "#0E1F3D",
    },
    {
      label: "Total Events",
      value: analytics.totalEvents.toLocaleString(),
      sub: `${analytics.publishedEvents} live · ${analytics.draftEvents} drafts`,
      bars: [34, 52, 74, 96, analytics.totalEvents],
      color: "#1B3B7A",
    },
    {
      label: "Total Attendees",
      value: analytics.totalAttendees.toLocaleString(),
      sub: "Verified across platform",
      bars: [4200, 7800, 11400, 14900, analytics.totalAttendees],
      color: "#0F766E",
    },
    {
      label: "Connections",
      value: analytics.totalConnections.toLocaleString(),
      sub: "Mutual accepted handshakes",
      bars: [12000, 24000, 38000, 51000, analytics.totalConnections],
      color: "#9A6B3F",
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      {/* Midnight Navy Platform Status Header */}
      <div className="rounded-3xl bg-[#07101E] border border-[#E6DEC8]/20 p-6 sm:p-7 text-white shadow-xl shadow-[#0A1628]/20">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-[#E6DEC8]/20 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#E6DEC8]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              All Systems Operational · DPDP Compliant
            </span>
            <h1 className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Platform Governance &amp; Overview
            </h1>
            <p className="mt-1 text-sm text-slate-300">
              Cross-tenant visibility across organisers, live events, compliance requests, and audit logs.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/organisers" className="btn-primary px-4 py-2.5 text-xs">
              Manage Organisers
            </Link>
            <Link href="/admin/audit-log" className="btn-ghost px-4 py-2.5 text-xs">
              Audit Log
            </Link>
          </div>
        </div>
      </div>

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
                  <MiniBar values={k.bars} color={k.color} />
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
                  Live Platform Health
                </p>
                <p className="text-xs text-white/90 leading-relaxed font-medium">
                  {k.label}: <strong className="text-[#E6DEC8]">{k.value}</strong> — {k.sub}.
                </p>
                <p className="text-[10px] font-semibold text-[#E6DEC8]/75 pr-14">
                  Audit-logged · DPDP compliant
                </p>
              </>
            }
          />
        ))}
      </div>

      {/* Event & QR Approval Requests from Organisers */}
      <motion.section
        id="approvals"
        initial={{ opacity: 0, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="scroll-mt-24 rounded-2xl ios-glass p-6 space-y-4 border border-[#D4B483]/45"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F] dark:text-[#D4B483]">
              Organiser Submissions
            </p>
            <h2 className="text-base font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
              Event &amp; QR Approval Requests
            </h2>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-400/30 px-3 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300">
            <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
            {eventRequests.filter((r) => r.status === "PENDING_APPROVAL").length} Pending
          </span>
        </div>

        <div className="space-y-3">
          {eventRequests.map((req) => (
            <div
              key={req.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#E6DEC8] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-4"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-extrabold text-[#0A1628] dark:text-[#F5F0E6] truncate">
                    {req.name}
                  </p>
                  {req.status === "APPROVED" && (
                    <span className="rounded-full bg-emerald-100 dark:bg-emerald-500/15 border border-emerald-300 dark:border-emerald-400/30 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      Approved · QR Live ✓
                    </span>
                  )}
                  {req.status === "REJECTED" && (
                    <span className="rounded-full bg-rose-100 dark:bg-rose-500/15 border border-rose-300 dark:border-rose-400/30 px-2.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                      Declined
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#0E1F3D]/70 dark:text-[#CBD5E1]">
                  {req.organiserName} · {req.venue}
                </p>
                <p className="text-[11px] text-[#9A6B3F] dark:text-[#D4B483] font-semibold">
                  {req.startAt ? new Date(req.startAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Date TBA"}
                  {req.expectedCount ? ` · ~${req.expectedCount} attendees` : ""}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {req.status === "PENDING_APPROVAL" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => updateRequestStatus(req.id, "APPROVED")}
                      className="rounded-xl bg-[#0E1F3D] dark:bg-[#E6DEC8] px-4 py-2 text-xs font-extrabold text-white dark:text-[#0A1628] shadow-sm hover:opacity-95 transition-all"
                    >
                      Approve &amp; Activate QR
                    </button>
                    <button
                      type="button"
                      onClick={() => updateRequestStatus(req.id, "REJECTED")}
                      className="rounded-xl border border-rose-300 dark:border-rose-400/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 transition-colors"
                    >
                      Reject
                    </button>
                  </>
                ) : req.status === "APPROVED" ? (
                  <Link
                    href="/e/techsummit-2026-demo"
                    className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/10 px-3.5 py-2 text-xs font-bold text-[#0E1F3D] dark:text-[#E6DEC8] hover:opacity-90"
                  >
                    Preview Live QR →
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => updateRequestStatus(req.id, "APPROVED")}
                    className="rounded-xl border border-[#DFD7C4] dark:border-white/15 px-3 py-1.5 text-[11px] font-bold text-[#0E1F3D] dark:text-[#E6DEC8]"
                  >
                    Re-approve
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </motion.section>

      {/* Smooth Platform Networking Pulse Chart */}
      <NetworkingPulseChart />

      {/* 2-Column Split: Organisers & Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Organisers */}
        <motion.div
          initial={{ opacity: 0, y: 22, scale: 0.97 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: false, amount: 0.18 }}
          transition={{ type: "spring", stiffness: 240, damping: 24 }}
          className="rounded-3xl ios-glass p-6"
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">Recent Organisers</h2>
            <Link href="/admin/organisers" className="text-xs font-bold text-[#1B3B7A] dark:text-[#D4B483] hover:underline">
              View all →
            </Link>
          </div>
          <div className="space-y-2.5">
            {organisers.map((org, idx) => (
              <motion.div
                key={org.id}
                initial={{ opacity: 0, y: 14, scale: 0.97 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                whileHover={{ y: -4, scale: 1.02 }}
                whileTap={{ scale: 0.99 }}
                viewport={{ once: false, amount: 0.2 }}
                transition={{ type: "spring", stiffness: 280, damping: 22, delay: idx * 0.04 }}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[#E6DEC8] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3.5 hover:border-[#C69B6D] hover:bg-white dark:hover:bg-white/10 hover:shadow-md cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#0A1628] dark:text-[#F5F0E6] truncate">
                    {org.organisation}
                  </p>
                  <p className="text-xs text-[#0E1F3D]/65 dark:text-[#CBD5E1] truncate">
                    {org.name} · {org.email}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-bold text-[#0E1F3D]/70 dark:text-[#CBD5E1] tabular-nums">
                    {org._count?.events ?? 0} events
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                      STATUS_BADGE[org.status] ?? STATUS_BADGE.ACTIVE
                    }`}
                  >
                    {org.status}
                  </span>
                </div>
              </motion.div>
            ))}
          </div>
        </motion.div>

        {/* Recent Events */}
        <motion.div
          initial={{ opacity: 0, y: 22, scale: 0.97 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: false, amount: 0.18 }}
          transition={{ type: "spring", stiffness: 240, damping: 24, delay: 0.06 }}
          className="rounded-3xl ios-glass p-6"
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">Platform Events</h2>
            <Link href="/admin/events" className="text-xs font-bold text-[#1B3B7A] dark:text-[#D4B483] hover:underline">
              View all →
            </Link>
          </div>
          <div className="space-y-2.5">
            {events.map((ev, idx) => (
              <motion.div
                key={ev.id}
                initial={{ opacity: 0, y: 14, scale: 0.97 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                whileHover={{ y: -4, scale: 1.02 }}
                whileTap={{ scale: 0.99 }}
                viewport={{ once: false, amount: 0.2 }}
                transition={{ type: "spring", stiffness: 280, damping: 22, delay: idx * 0.04 }}
              >
                <Link
                  href={`/admin/events/${ev.id}`}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[#E6DEC8] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3.5 hover:border-[#0E1F3D]/35 hover:bg-white dark:hover:bg-white/10 transition-all"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[#0A1628] dark:text-[#F5F0E6] truncate">{ev.name}</p>
                    <p className="text-xs text-[#0E1F3D]/65 dark:text-[#CBD5E1] truncate">
                      {ev.organiser.organisation} · {ev.venue}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-bold text-[#0A1628] dark:text-[#F5F0E6] tabular-nums">
                      {ev._count?.attendees ?? 0}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                        STATUS_BADGE[ev.status] ?? STATUS_BADGE.DRAFT
                      }`}
                    >
                      {ev.status}
                    </span>
                  </div>
                </Link>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* Install VIMS Events App */}
      <InstallAppBanner />
    </div>
  );
}
