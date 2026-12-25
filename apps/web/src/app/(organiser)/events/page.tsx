"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { apiClient } from "@/lib/api-client";
import { LinkLoader } from "@/components/LinkLoader";

interface EventItem {
  id: string;
  name: string;
  status: string;
  startAt: string;
  endAt: string;
  venue: string;
  attendeeCount: number;
  expectedCount?: number;
  slug: string;
}

const DEMO_EVENTS: EventItem[] = [
  {
    id: "demo-event-2026",
    name: "TechSummit Bengaluru 2026",
    status: "PUBLISHED",
    startAt: "2026-12-24T09:00:00.000Z",
    endAt: "2026-12-24T18:00:00.000Z",
    venue: "Sheraton Grand, Brigade Gateway, Bengaluru",
    attendeeCount: 612,
    expectedCount: 700,
    slug: "techsummit-2026-demo",
  },
  {
    id: "demo-chennai-mixer",
    name: "Founders & Design Mixer Chennai",
    status: "PUBLISHED",
    startAt: "2026-12-28T17:00:00.000Z",
    endAt: "2026-12-28T21:00:00.000Z",
    venue: "ITC Grand Chola, Guindy, Chennai",
    attendeeCount: 248,
    expectedCount: 300,
    slug: "founders-mixer-chennai",
  },
  {
    id: "demo-saas-conclave",
    name: "India B2B SaaS & AI Conclave",
    status: "ENDED",
    startAt: "2026-10-04T09:30:00.000Z",
    endAt: "2026-10-04T19:00:00.000Z",
    venue: "Jio World Convention Centre, Mumbai",
    attendeeCount: 940,
    expectedCount: 1000,
    slug: "india-saas-conclave",
  },
  {
    id: "demo-fintech-forum",
    name: "FinTech Leadership Roundtable",
    status: "DRAFT",
    startAt: "2027-01-18T10:00:00.000Z",
    endAt: "2027-01-18T17:00:00.000Z",
    venue: "The Oberoi, MG Road, Bengaluru",
    attendeeCount: 0,
    expectedCount: 120,
    slug: "fintech-roundtable-2027",
  },
];

const STATUS_CFG: Record<string, { label: string; dot?: string; badge: string }> = {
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
    badge: "bg-slate-100 text-slate-600 border-slate-200",
  },
  CANCELLED: {
    label: "Cancelled",
    badge: "bg-[#BE123C]/10 text-[#BE123C] border-[#BE123C]/20",
  },
};
const getS = (s: string) => (STATUS_CFG[s] ?? STATUS_CFG["DRAFT"])!;

type Filter = "ALL" | "PUBLISHED" | "DRAFT" | "ENDED";

export default function EventsListPage() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [search, setSearch] = useState("");

  useEffect(() => {
    apiClient
      .get<EventItem[]>("/events")
      .then(({ data }) => setEvents(Array.isArray(data) && data.length > 0 ? data : DEMO_EVENTS))
      .catch(() => setEvents(DEMO_EVENTS))
      .finally(() => setLoading(false));
  }, []);

  const visible = events.filter((e) => {
    const matchFilter = filter === "ALL" || e.status === filter;
    const matchSearch =
      !search ||
      e.name.toLowerCase().includes(search.toLowerCase()) ||
      e.venue.toLowerCase().includes(search.toLowerCase());
    return matchFilter && matchSearch;
  });

  const counts = {
    ALL: events.length,
    PUBLISHED: events.filter((e) => e.status === "PUBLISHED").length,
    DRAFT: events.filter((e) => e.status === "DRAFT").length,
    ENDED: events.filter((e) => e.status === "ENDED").length,
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0A1628] tracking-tight">My Events</h1>
          <p className="text-xs text-[#0E1F3D]/60 mt-0.5">
            {events.length} event{events.length !== 1 ? "s" : ""} · {counts.PUBLISHED} live
          </p>
        </div>

        <div className="relative sm:w-72">
          <svg
            className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#0E1F3D]/45"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
          </svg>
          <input
            type="text"
            placeholder="Search events or venues…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-2xl border border-[#DFD7C4] bg-white pl-10 pr-4 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/40 focus:border-[#0E1F3D] focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
          />
        </div>
      </div>

      {/* Warm Linen Filter Tabs */}
      <div className="grid grid-cols-4 gap-1 rounded-2xl border border-[#DFD7C4] bg-[#EFE9DC] p-1 max-w-xl">
        {(["ALL", "PUBLISHED", "DRAFT", "ENDED"] as Filter[]).map((tab) => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            className={`rounded-xl px-3 py-2 text-xs font-bold transition-all ${
              filter === tab
                ? "bg-[#0E1F3D] text-[#E6DEC8] shadow-sm"
                : "text-[#0E1F3D]/70 hover:text-[#0A1628]"
            }`}
          >
            {tab === "ALL" ? "All" : tab === "PUBLISHED" ? "Live" : tab.charAt(0) + tab.slice(1).toLowerCase()}
            <span className="ml-1 opacity-70">({counts[tab]})</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <LinkLoader label="Loading Events…" />
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-3xl border border-[#E6DEC8] bg-white py-16 text-center shadow-sm">
          <p className="text-sm font-bold text-[#0A1628]">
            {search ? "No events match your search" : "No events yet"}
          </p>
          {!search && (
            <Link href="/events/new" className="mt-4 inline-flex btn-navy px-5 py-2.5 text-xs">
              + Create First Event
            </Link>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visible.map((event, idx) => {
            const s = getS(event.status);
            const fillPct =
              event.expectedCount && event.expectedCount > 0
                ? Math.min(100, Math.round((event.attendeeCount / event.expectedCount) * 100))
                : 0;
            const date = new Date(event.startAt).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              year: "numeric",
            });

            return (
              <motion.div
                key={event.id}
                initial={{ opacity: 0, y: 22, scale: 0.97 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: false, amount: 0.2 }}
                transition={{ type: "spring", stiffness: 260, damping: 24, delay: idx * 0.04 }}
                whileHover={{ y: -3, scale: 1.01 }}
              >
                <Link
                  href={`/events/${event.id}`}
                  className="group block rounded-3xl ios-glass p-5 hover:shadow-lg transition-all"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${s.badge}`}
                    >
                      {s.dot && <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />}
                      {s.label}
                    </span>
                    <span className="text-xs font-semibold text-[#0E1F3D]/55">{date}</span>
                  </div>

                  <h2 className="mt-3 text-base font-extrabold text-[#0A1628] group-hover:text-[#1B3B7A] transition-colors">
                    {event.name}
                  </h2>
                  <p className="mt-1 text-xs text-[#0E1F3D]/65 truncate">{event.venue}</p>

                  <div className="mt-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#0A1628] tabular-nums">
                        {event.attendeeCount} attendees
                      </span>
                      {event.expectedCount ? (
                        <span className="text-[11px] font-semibold text-[#9A6B3F] tabular-nums">
                          {fillPct}% of {event.expectedCount}
                        </span>
                      ) : null}
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFE9DC]">
                      <div
                        className="h-full rounded-full bg-[#0E1F3D]"
                        style={{ width: `${Math.max(4, fillPct)}%` }}
                      />
                    </div>
                  </div>
                </Link>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
