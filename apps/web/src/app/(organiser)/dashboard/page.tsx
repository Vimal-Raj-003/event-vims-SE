"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { apiClient } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { LinkLoader } from "@/components/LinkLoader";

interface EventSummary {
  id: string;
  name: string;
  slug?: string;
  status: string;
  startAt: string;
  endAt: string;
  venue: string;
  attendeeCount?: number;
  expectedCount?: number;
  _count?: { attendees?: number };
}

interface IndustrySlice {
  industry: string;
  count: number;
  pct: number;
}

interface LiveAnnouncement {
  id: string;
  title: string;
  body: string;
  sentAt: string;
  recipientCount: number;
}

interface DetailedEventStats {
  eventId: string;
  eventName: string;
  status: string;
  expectedCount: number;
  attendeeCount: number;
  registeredCount: number;
  joinedCount: number;
  connectionsSent: number;
  connectionsAccepted: number;
  acceptanceRate: number;
  activeUsers5m: number;
  industryBreakdown: IndustrySlice[];
  recentAnnouncements: LiveAnnouncement[];
}

const CHART_COLORS = [
  "#0D9488", // Teal
  "#D4B483", // Champagne Gold
  "#6366F1", // Indigo
  "#F59E0B", // Amber
  "#EC4899", // Rose
  "#38BDF8", // Sky
];

function isPastEvent(ev: EventSummary): boolean {
  if (ev.status === "ENDED") return true;
  const end = new Date(ev.endAt).getTime();
  return !Number.isNaN(end) && end < Date.now();
}

function getEventBadge(ev: EventSummary): { label: string; cls: string } {
  if (ev.status === "PUBLISHED" && !isPastEvent(ev)) {
    return { label: "Live", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" };
  }
  if (isPastEvent(ev)) {
    return { label: "Past", cls: "bg-slate-500/15 text-slate-600 dark:text-slate-300" };
  }
  return { label: ev.status, cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300" };
}

function IndustryDonutChart({
  slices,
  total,
}: {
  slices: IndustrySlice[];
  total: number;
}) {
  const radius = 52;
  const strokeWidth = 18;
  const circumference = 2 * Math.PI * radius;

  const topSlices = useMemo(() => {
    if (slices.length <= 5) return slices;
    const head = slices.slice(0, 5);
    const otherCount = slices.slice(5).reduce((sum, s) => sum + s.count, 0);
    return [
      ...head,
      {
        industry: "Other",
        count: otherCount,
        pct: total > 0 ? Math.round((otherCount / total) * 100) : 0,
      },
    ];
  }, [slices, total]);

  let offsetAcc = 0;

  return (
    <div className="flex items-center gap-4">
      <div className="relative h-32 w-32 shrink-0">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            className="text-muted/30"
          />
          {total > 0 &&
            topSlices.map((slice, idx) => {
              const frac = slice.count / total;
              const dash = Math.max(frac * circumference - 2, 2);
              const dashOffset = -offsetAcc * circumference;
              offsetAcc += frac;
              return (
                <circle
                  key={slice.industry}
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${dash} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="butt"
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-xl font-extrabold text-foreground tabular-nums leading-none">
            {total}
          </span>
          <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
            Members
          </span>
        </div>
      </div>

      {/* Legend */}
      <div className="min-w-0 flex-1 space-y-1.5">
        {topSlices.length === 0 ? (
          <p className="text-xs text-muted-foreground">No business categories yet</p>
        ) : (
          topSlices.map((slice, idx) => (
            <div key={slice.industry} className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: CHART_COLORS[idx % CHART_COLORS.length] }}
                />
                <span className="truncate font-semibold text-foreground">{slice.industry}</span>
              </div>
              <span className="shrink-0 font-bold text-muted-foreground tabular-nums">
                {slice.count} ({slice.pct}%)
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default function OrganiserDashboardPage() {
  const user = useAuthStore((s) => s.user);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [selectedStats, setSelectedStats] = useState<DetailedEventStats | null>(null);
  const [liveStats, setLiveStats] = useState<DetailedEventStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [statsLoading, setStatsLoading] = useState(false);

  useEffect(() => {
    apiClient
      .get<EventSummary[] | { data?: EventSummary[] }>("/events")
      .then(({ data }) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
        // Sort: Live first, then Past/Older, then Draft
        const sorted = [...list].sort((a, b) => {
          const rank = (e: EventSummary) =>
            e.status === "PUBLISHED" && !isPastEvent(e) ? 0 : isPastEvent(e) ? 1 : 2;
          return rank(a) - rank(b);
        });
        setEvents(sorted);
        const firstLive = sorted.find((e) => e.status === "PUBLISHED" && !isPastEvent(e));
        const initial = firstLive ?? sorted[0];
        if (initial) setSelectedEventId(initial.id);
        if (firstLive) {
          apiClient
            .get<DetailedEventStats>(`/events/${firstLive.id}/stats`)
            .then((r) => setLiveStats(r.data))
            .catch(() => {});
        }
      })
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedEventId) return;
    setStatsLoading(true);
    apiClient
      .get<DetailedEventStats>(`/events/${selectedEventId}/stats`)
      .then(({ data }) => setSelectedStats(data))
      .catch(() => setSelectedStats(null))
      .finally(() => setStatsLoading(false));
  }, [selectedEventId]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LinkLoader />
      </div>
    );
  }

  const getCount = (e: EventSummary) => e.attendeeCount ?? e._count?.attendees ?? 0;
  const totalEvents = events.length;
  const liveEventList = events.filter((e) => e.status === "PUBLISHED" && !isPastEvent(e));
  const primaryLiveEvent = liveEventList[0] ?? null;
  const totalAttendees = events.reduce((acc, e) => acc + getCount(e), 0);

  const activeSelectedEvent = events.find((e) => e.id === selectedEventId) ?? null;
  const registered = selectedStats?.registeredCount ?? selectedStats?.attendeeCount ?? 0;
  const joined = selectedStats?.joinedCount ?? 0;
  const expected = selectedStats?.expectedCount || activeSelectedEvent?.expectedCount || 0;
  const joinRate = registered > 0 ? Math.round((joined / registered) * 100) : 0;
  const topDomain = selectedStats?.industryBreakdown?.[0];

  return (
    <div className="space-y-4 pb-6">
      {/* Compact Hero */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-5 text-white shadow-lg"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {liveEventList.length} Live · {totalEvents} Events
            </span>
            <h1 className="mt-2 text-xl font-extrabold tracking-tight truncate">
              Hi{user?.name ? `, ${user.name.split(" ")[0]}` : ""}
            </h1>
            <p className="mt-0.5 text-xs text-slate-300 truncate">
              {totalAttendees} total attendees across your events
            </p>
          </div>
          <Link
            href="/events/new"
            className="shrink-0 rounded-2xl bg-[#D4B483] px-3.5 py-2.5 text-xs font-extrabold text-[#0A1628] shadow-sm hover:opacity-95"
          >
            + New
          </Link>
        </div>
      </motion.div>

      {/* Live Event + Live Updates (shown when an event is LIVE) */}
      {primaryLiveEvent && (
        <div className="rounded-3xl ios-glass p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Live Event Updates
                </p>
                <p className="text-sm font-extrabold text-foreground truncate">
                  {primaryLiveEvent.name}
                </p>
              </div>
            </div>
            <Link
              href="/notifications"
              className="shrink-0 rounded-xl bg-[#0E1F3D] px-3 py-1.5 text-[11px] font-bold text-[#F7F4EE]"
            >
              + Push Alert
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[#F7F4EE] dark:bg-white/5 py-2">
              <p className="text-base font-extrabold text-foreground tabular-nums">
                {liveStats?.registeredCount ?? getCount(primaryLiveEvent)}
              </p>
              <p className="text-[10px] font-semibold text-muted-foreground">Registered</p>
            </div>
            <div className="rounded-xl bg-[#F7F4EE] dark:bg-white/5 py-2">
              <p className="text-base font-extrabold text-[#0D9488] tabular-nums">
                {liveStats?.joinedCount ?? 0}
              </p>
              <p className="text-[10px] font-semibold text-muted-foreground">Joined</p>
            </div>
            <div className="rounded-xl bg-[#F7F4EE] dark:bg-white/5 py-2">
              <p className="text-base font-extrabold text-foreground tabular-nums">
                {liveStats?.connectionsAccepted ?? 0}
              </p>
              <p className="text-[10px] font-semibold text-muted-foreground">Connected</p>
            </div>
          </div>

          {liveStats?.recentAnnouncements && liveStats.recentAnnouncements.length > 0 ? (
            <div className="space-y-1.5 pt-1">
              {liveStats.recentAnnouncements.slice(0, 2).map((a) => (
                <div
                  key={a.id}
                  className="rounded-2xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-foreground truncate">{a.title}</p>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {new Date(a.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground line-clamp-2">{a.body}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              No live alerts sent yet — tap <strong>+ Push Alert</strong> to notify attendees.
            </p>
          )}
        </div>
      )}

      {/* Event Analysis (Live & Older Events Switcher + Attendance Funnel + Business Pie/Bar Charts) */}
      <div className="rounded-3xl ios-glass p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-foreground">Event Analysis</h2>
            <p className="text-[11px] text-muted-foreground">
              Switch between Live &amp; Older events
            </p>
          </div>
          {activeSelectedEvent && (
            <Link
              href={`/events/${activeSelectedEvent.id}`}
              className="text-xs font-bold text-[#0D9488]"
            >
              Details →
            </Link>
          )}
        </div>

        {/* Event Switcher Pills (Live + Past/Older + Draft) */}
        {events.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {events.map((ev) => {
              const active = ev.id === selectedEventId;
              const badge = getEventBadge(ev);
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setSelectedEventId(ev.id)}
                  className={`shrink-0 flex items-center gap-1.5 rounded-2xl border px-3 py-1.5 text-xs font-bold transition-all ${
                    active
                      ? "border-[#0E1F3D] bg-[#0E1F3D] text-[#F7F4EE] dark:border-[#D4B483]"
                      : "border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 text-foreground"
                  }`}
                >
                  <span className="max-w-[140px] truncate">{ev.name}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${
                      active ? "bg-white/15 text-[#D4B483]" : badge.cls
                    }`}
                  >
                    {badge.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {statsLoading ? (
          <div className="py-8 flex justify-center">
            <LinkLoader />
          </div>
        ) : (
          <>
            {/* Attendance Numbers: Registered vs Joined */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Registered
                </p>
                <p className="mt-1 text-2xl font-extrabold text-foreground tabular-nums">
                  {registered}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {expected > 0 ? `of ${expected} cap` : "Total listed"}
                </p>
              </div>
              <div className="rounded-2xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Joined
                </p>
                <p className="mt-1 text-2xl font-extrabold text-[#0D9488] tabular-nums">
                  {joined}
                </p>
                <p className="text-[10px] text-muted-foreground">{joinRate}% checked in</p>
              </div>
              <div className="rounded-2xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Connected
                </p>
                <p className="mt-1 text-2xl font-extrabold text-foreground tabular-nums">
                  {selectedStats?.connectionsAccepted ?? 0}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {Math.round(selectedStats?.acceptanceRate ?? 0)}% accept
                </p>
              </div>
            </div>

            {/* Join Progress Bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="text-muted-foreground">Attendee Turnout (Joined / Registered)</span>
                <span className="text-foreground tabular-nums">{joinRate}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#0D9488] to-[#D4B483] transition-all"
                  style={{ width: `${Math.max(joinRate, registered > 0 ? 8 : 0)}%` }}
                />
              </div>
            </div>

            {/* Business Domain Breakdown — shown ONLY once attendees arrive */}
            {registered > 0 && (selectedStats?.industryBreakdown?.length ?? 0) > 0 && (
              <div className="border-t border-border/60 pt-3 space-y-3">
                <div>
                  <p className="text-xs font-extrabold text-foreground">
                    Top Business Categories
                  </p>
                  {topDomain && (
                    <p className="text-[11px] text-muted-foreground">
                      Highest: {topDomain.industry} ({topDomain.count} · {topDomain.pct}%)
                    </p>
                  )}
                </div>

                <IndustryDonutChart
                  slices={selectedStats?.industryBreakdown ?? []}
                  total={registered}
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* Quick Tools */}
      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/events"
          className="flex flex-col justify-between rounded-2xl ios-glass p-4 h-[98px] active:scale-[0.98] transition-all"
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
            Events &amp; Export
          </span>
          <div className="flex items-end justify-between">
            <span className="text-sm font-extrabold text-foreground">All Members</span>
            <span className="text-xs font-bold text-[#0D9488] dark:text-[#5EEAD4]">Open →</span>
          </div>
        </Link>

        <Link
          href="/invitations"
          className="flex flex-col justify-between rounded-2xl ios-glass p-4 h-[98px] active:scale-[0.98] transition-all"
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
            AI Invitation
          </span>
          <div className="flex items-end justify-between">
            <span className="text-sm font-extrabold text-foreground">Poster Studio</span>
            <span className="text-xs font-bold text-[#0D9488] dark:text-[#5EEAD4]">Create →</span>
          </div>
        </Link>
      </div>
    </div>
  );
}
