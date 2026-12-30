"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { apiClient } from "@/lib/api-client";
import { usePublicAppOrigin } from "@/lib/public-origin";
import { getRealtimeSocket } from "@/lib/realtime-socket";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useAnalytics, useAttendeeProfile } from "@/lib/hooks/use-attendee";
import { LinkLoader } from "@/components/LinkLoader";
import { InstallAppBanner } from "@/components/InstallAppBanner";
import { ShareDrawer } from "@/components/ShareDrawer";
import { showToast } from "@/hooks/use-toast";

interface HistoryConnection {
  connectionId: string;
  eventId: string;
  eventName: string;
  isCurrentEvent: boolean;
  attendee: {
    id: string;
    firstName: string;
    lastName: string;
    designation: string;
    company: string;
    industry?: string;
  };
}

interface HistoryEvent {
  id: string;
  name: string;
  venue: string;
  startAt: string;
  bucket: "LIVE" | "UPCOMING" | "PAST";
  isCurrentEvent: boolean;
  memberCount: number;
  connectedCount: number;
}

interface AttendeeHistoryResponse {
  isReturningUser: boolean;
  totals: {
    totalEvents: number;
    liveEvents: number;
    pastEvents: number;
    totalConnections: number;
    totalProfileViews: number;
    totalCardShares: number;
    totalQrScans: number;
  };
  events: HistoryEvent[];
  allConnections: HistoryConnection[];
}

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  sentAt: string;
}

export default function DashboardPage() {
  const { user, activeEventId } = useAuthStore();
  const eventId = activeEventId || (user as { eventId?: string } | null)?.eventId || "";
  const { data: analytics, isLoading: analyticsLoading } = useAnalytics();
  const { data: profile } = useAttendeeProfile();
  const [shareOpen, setShareOpen] = useState(false);
  const [history, setHistory] = useState<AttendeeHistoryResponse | null>(null);
  const [liveUpdates, setLiveUpdates] = useState<AnnouncementItem[]>([]);
  const dummyCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    apiClient
      .get<AttendeeHistoryResponse>("/attendees/me/history")
      .then(({ data }) => setHistory(data))
      .catch(() => setHistory(null));

    if (!eventId) return;
    apiClient
      .get<{ items?: AnnouncementItem[] } | AnnouncementItem[]>(`/events/${eventId}/announcements`)
      .then(({ data }) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
        setLiveUpdates(list);
      })
      .catch(() => setLiveUpdates([]));

    // Real-time Socket.IO subscription: Live Organiser alerts & new connections appear immediately!
    const socket = getRealtimeSocket();
    if (!socket) return;

    const onAnnouncement = (payload: {
      id?: string;
      eventId?: string;
      title?: string;
      body?: string;
      sentAt?: string;
    }) => {
      if (payload.eventId && payload.eventId !== eventId) return;
      if (!payload.title) return;
      const item: AnnouncementItem = {
        id: payload.id || `live-${Date.now()}`,
        title: payload.title,
        body: payload.body ?? "",
        sentAt: payload.sentAt || new Date().toISOString(),
      };
      setLiveUpdates((prev) => [item, ...prev.filter((u) => u.id !== item.id)]);
      showToast(`Live Alert: ${item.title}`);
    };

    const onConnection = () => {
      apiClient
        .get<AttendeeHistoryResponse>("/attendees/me/history")
        .then(({ data }) => setHistory(data))
        .catch(() => {});
    };

    socket.on("announcement:new", onAnnouncement);
    socket.on("connection:new", onConnection);
    socket.on("connection:accepted", onConnection);
    return () => {
      socket.off("announcement:new", onAnnouncement);
      socket.off("connection:new", onConnection);
      socket.off("connection:accepted", onConnection);
    };
  }, [eventId]);

  const publicOrigin = usePublicAppOrigin();

  if (analyticsLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LinkLoader />
      </div>
    );
  }

  const a = analytics ?? {
    connections: { total: 0, thisWeek: 0, pending: 0 },
    profileViews: { total: 0, thisWeek: 0, recentViewers: [] },
    cardShares: { total: 0, thisWeek: 0, byMethod: {} },
    qrScans: { total: 0, thisWeek: 0 },
    networkingScore: 0,
    engagementTrend: "flat" as const,
  };

  const profileWithEvent = profile as
    | { firstName?: string; lastName?: string; event?: { name?: string }; [key: string]: unknown }
    | null
    | undefined;
  const currentEvent = history?.events.find((e) => e.isCurrentEvent) ?? history?.events[0];
  const hasJoinedEvents = Boolean(eventId || (history?.events?.length ?? 0) > 0);
  const eventName = hasJoinedEvents
    ? (profileWithEvent?.event?.name ?? currentEvent?.name ?? "Your VIMS Event")
    : "Welcome to VIMS Events";
  const attendeeName = `${profileWithEvent?.firstName ?? user?.name ?? "Member"} ${profileWithEvent?.lastName ?? ""}`.trim();
  const profileUrl = `${publicOrigin}/profile/${user?.id ?? "member"}`;
  const canOrganise = Boolean(user?.capabilities?.organiser || user?.role === "organiser");
  const isAdmin = Boolean(user?.capabilities?.admin || user?.role === "super-admin");

  const allConnections = history?.allConnections ?? [];
  const pastEvents = (history?.events ?? []).filter((e) => !e.isCurrentEvent);
  const totalConnections = Math.max(a.connections.total, history?.totals.totalConnections ?? 0);
  const totalProfileViews = Math.max(a.profileViews.total, history?.totals.totalProfileViews ?? 0);
  const totalCardShares = Math.max(a.cardShares.total, history?.totals.totalCardShares ?? 0);
  const totalQrScans = Math.max(a.qrScans.total, history?.totals.totalQrScans ?? 0);

  const allFields = profile
    ? [
        profile.firstName, profile.lastName, profile.email, profile.phone,
        profile.designation, profile.company, profile.industry, profile.city,
        profile.profilePhotoUrl, profile.occupation, profile.businessType,
      ]
    : [];
  const filledCount = allFields.filter((v) => v !== null && v !== undefined && v !== "").length;
  const completenessPercent = allFields.length > 0 ? Math.round((filledCount / allFields.length) * 100) : 0;

  return (
    <div className="space-y-4 pb-4" ref={dummyCardRef}>
      {/* Live Event Hero */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-5 text-white shadow-lg"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {hasJoinedEvents ? "Live Event" : "Attendee Home"}
              </span>
              {history?.isReturningUser && (
                <span className="inline-flex items-center rounded-full bg-[#D4B483]/20 border border-[#D4B483]/35 px-2 py-0.5 text-[10px] font-bold text-[#E6DEC8]">
                  {history.totals.totalEvents} Events Attended
                </span>
              )}
            </div>
            <h1 className="mt-2 text-xl font-extrabold tracking-tight leading-snug">
              {eventName}
            </h1>
            <p className="mt-1 text-xs text-slate-300">
              {hasJoinedEvents
                ? `Hi${profile?.firstName ? `, ${profile.firstName}` : ""} · Profile ${completenessPercent}%`
                : `Hi, ${attendeeName} · Ready to scan an event QR or build your network`}
            </p>
          </div>

          <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
            <svg className="h-16 w-16 -rotate-90" viewBox="0 0 36 36">
              <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(230,222,200,0.2)" strokeWidth="2.8" />
              <circle
                cx="18"
                cy="18"
                r="15.5"
                fill="none"
                stroke="#D4B483"
                strokeWidth="2.8"
                strokeDasharray={`${a.networkingScore} 100`}
                strokeLinecap="round"
              />
            </svg>
            <span className="absolute text-sm font-extrabold text-white tabular-nums">
              {a.networkingScore}
            </span>
          </div>
        </div>
      </motion.div>

      {/* Dual-Capability Quick Portal Switcher (Organiser / Admin) */}
      {(canOrganise || isAdmin) && (
        <div className="flex flex-wrap gap-2">
          {canOrganise && (
            <Link
              href="/dashboard"
              className="flex-1 min-w-[160px] flex items-center justify-between rounded-2xl border border-[#0D9488]/35 bg-[#0D9488]/10 px-3.5 py-2.5 text-xs font-extrabold text-[#0D9488] dark:text-[#5EEAD4] hover:bg-[#0D9488]/15 transition-colors"
            >
              <span>Organiser Dashboard</span>
              <span>→</span>
            </Link>
          )}
          {isAdmin && (
            <Link
              href="/admin/overview"
              className="flex-1 min-w-[160px] flex items-center justify-between rounded-2xl border border-[#BE123C]/30 bg-[#BE123C]/10 px-3.5 py-2.5 text-xs font-extrabold text-[#BE123C] dark:text-rose-300 hover:bg-[#BE123C]/15 transition-colors"
            >
              <span>Admin Dashboard</span>
              <span>→</span>
            </Link>
          )}
        </div>
      )}

      {/* Eventless Welcome Banner for New Attendees */}
      {!hasJoinedEvents && (
        <div className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm space-y-3">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
              Get Started
            </p>
            <h2 className="mt-0.5 text-sm font-extrabold text-foreground">
              You haven&apos;t joined an event yet
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
              Scan an event invitation QR code to join a live event, customize your digital business card, or apply to host your own events.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Link
              href="/scan"
              className="rounded-xl bg-[#0E1F3D] py-2.5 px-3 text-center text-xs font-bold text-[#F7F4EE] hover:bg-[#1B3B7A] transition-colors"
            >
              Scan Event QR
            </Link>
            <Link
              href={canOrganise ? "/dashboard" : "/organiser/apply"}
              className="rounded-xl border border-[#D4B483]/60 bg-[#D4B483]/15 py-2.5 px-3 text-center text-xs font-bold text-[#0E1F3D] dark:text-[#E6DEC8] hover:bg-[#D4B483]/25 transition-colors"
            >
              {canOrganise ? "Organiser Portal" : "Become an Organiser"}
            </Link>
          </div>
        </div>
      )}

      {/* Live Event Updates */}
      {liveUpdates.length > 0 && (
        <div className="rounded-2xl ios-glass p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0D9488] dark:text-[#5EEAD4]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0D9488] animate-pulse" />
              Live Updates
            </span>
            <Link href="/requests" className="text-[11px] font-bold text-muted-foreground hover:text-foreground">
              All →
            </Link>
          </div>
          {liveUpdates.slice(0, 2).map((u) => (
            <div key={u.id} className="rounded-xl bg-[#F7F4EE] dark:bg-white/[0.04] px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-foreground truncate">{u.title}</p>
                <span className="shrink-0 text-[10px] font-medium text-muted-foreground tabular-nums">
                  {new Date(u.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5 leading-relaxed">{u.body}</p>
            </div>
          ))}
        </div>
      )}

      {/* 2x2 Cumulative Networking Stats (Live + Previous Events for Returning Users) */}
      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/connections"
          className="flex flex-col justify-between rounded-2xl ios-glass p-4 h-[118px] active:scale-[0.98] transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
              Connections
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0D9488]/12 text-[#0D9488] dark:text-[#5EEAD4]">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
              </svg>
            </span>
          </div>
          <div className="flex items-end justify-between">
            <span className="text-3xl font-extrabold text-foreground tabular-nums leading-none">
              {totalConnections}
            </span>
            <span className="text-[11px] font-bold text-[#0D9488] dark:text-[#5EEAD4]">
              {history?.isReturningUser ? "All Events →" : "View →"}
            </span>
          </div>
        </Link>

        <button
          type="button"
          onClick={() => setShareOpen(true)}
          className="flex flex-col justify-between rounded-2xl ios-glass p-4 h-[118px] text-left active:scale-[0.98] transition-all"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
              Card Shares
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#D4B483]/20 text-[#9A6B3F] dark:text-[#D4B483]">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z" />
              </svg>
            </span>
          </div>
          <div className="flex items-end justify-between w-full">
            <span className="text-3xl font-extrabold text-foreground tabular-nums leading-none">
              {totalCardShares}
            </span>
            <span className="text-[11px] font-bold text-[#0D9488] dark:text-[#5EEAD4]">Share →</span>
          </div>
        </button>

        <Link
          href="/card"
          className="flex flex-col justify-between rounded-2xl ios-glass p-4 h-[118px] active:scale-[0.98] transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
              Profile Views
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0E1F3D]/10 dark:bg-white/10 text-[#0E1F3D] dark:text-[#E6DEC8]">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </span>
          </div>
          <div className="flex items-end justify-between">
            <span className="text-3xl font-extrabold text-foreground tabular-nums leading-none">
              {totalProfileViews}
            </span>
            <span className="text-[11px] font-bold text-muted-foreground tabular-nums">{completenessPercent}%</span>
          </div>
        </Link>

        <Link
          href="/scan"
          className="flex flex-col justify-between rounded-2xl ios-glass p-4 h-[118px] active:scale-[0.98] transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
              QR Scans
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0D9488]/12 text-[#0D9488] dark:text-[#5EEAD4]">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5z" />
              </svg>
            </span>
          </div>
          <div className="flex items-end justify-between">
            <span className="text-3xl font-extrabold text-foreground tabular-nums leading-none">
              {totalQrScans}
            </span>
            <span className="text-[11px] font-bold text-[#0D9488] dark:text-[#5EEAD4]">Scan →</span>
          </div>
        </Link>
      </div>

      {/* Previous Events History (shown automatically for Returning / Old Users) */}
      {pastEvents.length > 0 && (
        <div className="rounded-3xl ios-glass p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-foreground">
              Previous Events ({pastEvents.length})
            </h2>
            <Link href="/directory" className="text-xs font-bold text-[#0D9488] dark:text-[#5EEAD4]">
              View Groups →
            </Link>
          </div>
          <div className="space-y-2">
            {pastEvents.slice(0, 3).map((ev) => (
              <Link
                key={ev.id}
                href="/directory"
                className="flex items-center justify-between gap-3 rounded-2xl bg-[#F7F4EE] dark:bg-white/[0.04] px-3.5 py-3 hover:bg-[#EFE9DC] dark:hover:bg-white/[0.07] transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground truncate">{ev.name}</p>
                  <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                    {ev.venue} · {new Date(ev.startAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-[#0E1F3D]/10 dark:bg-[#D4B483]/15 px-2.5 py-1 text-[10px] font-extrabold text-[#0E1F3D] dark:text-[#D4B483] tabular-nums">
                  {ev.connectedCount} connected
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Connections Preview (Current + Past Events) */}
      <div className="rounded-3xl ios-glass p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-foreground">
            Your Connections ({allConnections.length})
          </h2>
          <Link href="/connections" className="text-xs font-bold text-[#0D9488] dark:text-[#5EEAD4]">
            See All →
          </Link>
        </div>
        {allConnections.length === 0 ? (
          <p className="py-3 text-center text-xs text-muted-foreground">No connections yet</p>
        ) : (
          <div className="space-y-2">
            {allConnections.slice(0, 4).map((c) => (
              <Link
                key={c.connectionId}
                href="/connections"
                className="flex items-center gap-3 rounded-2xl bg-[#F7F4EE] dark:bg-white/[0.04] p-3 hover:bg-[#EFE9DC] dark:hover:bg-white/[0.07] transition-colors"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0E1F3D] text-xs font-bold text-[#E6DEC8] ring-1 ring-[#D4B483]/30">
                  {c.attendee.firstName?.[0] ?? ""}
                  {c.attendee.lastName?.[0] ?? ""}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-foreground truncate">
                    {c.attendee.firstName} {c.attendee.lastName}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {c.attendee.designation} · {c.attendee.company}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    c.isCurrentEvent
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-[#D4B483]/20 text-[#9A6B3F] dark:text-[#D4B483]"
                  }`}
                >
                  {c.isCurrentEvent ? "Live" : "Past"}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Compact Install Mobile App */}
      <InstallAppBanner compact />

      {/* Share Sheet */}
      <ShareDrawer
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        cardRef={dummyCardRef}
        attendeeId={user?.id ?? "member"}
        attendeeName={attendeeName}
        profileUrl={profileUrl}
      />
    </div>
  );
}
