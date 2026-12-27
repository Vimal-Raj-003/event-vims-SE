"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { apiClient } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useAnalytics, useAttendeeProfile } from "@/lib/hooks/use-attendee";
import { LinkLoader } from "@/components/LinkLoader";
import { InstallAppBanner } from "@/components/InstallAppBanner";
import { ShareDrawer } from "@/components/ShareDrawer";

interface ConnectedPerson {
  connectionId: string;
  attendee: {
    id: string;
    firstName: string;
    lastName: string;
    designation: string;
    company: string;
    industry?: string;
  };
}

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  sentAt: string;
}

const SAMPLE_HOME_CONNECTIONS: ConnectedPerson[] = [
  {
    connectionId: "sample-h1",
    attendee: { id: "att-demo-peer1", firstName: "Rahul", lastName: "Krishnan", designation: "CTO", company: "CloudNine Solutions", industry: "IT Services" },
  },
  {
    connectionId: "sample-h2",
    attendee: { id: "att-demo-peer2", firstName: "Meena", lastName: "Rajendran", designation: "Managing Partner", company: "StartupFund Ventures", industry: "FinTech" },
  },
  {
    connectionId: "sample-h3",
    attendee: { id: "att-demo-peer3", firstName: "Arun", lastName: "Nair", designation: "Head of Partnerships", company: "HealthBridge India", industry: "HealthTech" },
  },
];

export default function DashboardPage() {
  const router = useRouter();
  const { user, activeEventId } = useAuthStore();
  const eventId = activeEventId || (user as { eventId?: string } | null)?.eventId || "";
  const { data: analytics, isLoading: analyticsLoading } = useAnalytics();
  const { data: profile } = useAttendeeProfile();
  const [shareOpen, setShareOpen] = useState(false);
  const [connections, setConnections] = useState<ConnectedPerson[]>([]);
  const [liveUpdates, setLiveUpdates] = useState<AnnouncementItem[]>([]);
  const dummyCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!eventId) {
      setConnections(SAMPLE_HOME_CONNECTIONS);
      return;
    }
    apiClient
      .get<ConnectedPerson[] | { data?: ConnectedPerson[] }>(`/events/${eventId}/connections`)
      .then(({ data }) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
        setConnections(list.length > 0 ? list : SAMPLE_HOME_CONNECTIONS);
      })
      .catch(() => setConnections(SAMPLE_HOME_CONNECTIONS));

    apiClient
      .get<{ items?: AnnouncementItem[] } | AnnouncementItem[]>(`/events/${eventId}/announcements`)
      .then(({ data }) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
        setLiveUpdates(list);
      })
      .catch(() => setLiveUpdates([]));
  }, [eventId]);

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
  const eventName = profileWithEvent?.event?.name ?? "VIMS TechSummit 2026 (Demo)";
  const attendeeName = `${profileWithEvent?.firstName ?? user?.name ?? "Member"} ${profileWithEvent?.lastName ?? ""}`.trim();
  const profileUrl = `${
    typeof window !== "undefined" ? window.location.origin : "https://se.vimsenterprise.com"
  }/profile/${user?.id ?? "member"}`;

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
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Live Event
            </span>
            <h1 className="mt-2 text-xl font-extrabold tracking-tight leading-snug">
              {eventName}
            </h1>
            <p className="mt-1 text-xs text-slate-300">
              Hi{profile?.firstName ? `, ${profile.firstName}` : ""} · Profile {completenessPercent}%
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

      {/* Live Event Updates (shown directly under Live Event when live) */}
      {liveUpdates.length > 0 && (
        <div className="rounded-2xl border border-[#D4B483]/45 bg-white dark:bg-[#0D1829] p-3.5 space-y-2 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0D9488]">
              Live Updates
            </span>
            <Link href="/requests" className="text-[11px] font-bold text-muted-foreground hover:text-foreground">
              All →
            </Link>
          </div>
          {liveUpdates.slice(0, 2).map((u) => (
            <div key={u.id} className="rounded-xl bg-[#FBF9F5] dark:bg-white/5 px-3 py-2">
              <p className="text-xs font-bold text-foreground">{u.title}</p>
              <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">{u.body}</p>
            </div>
          ))}
        </div>
      )}

      {/* Clean Direct-Tap 2x2 Stat Cards (No Flip Pop-ups) */}
      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/connections"
          className="flex flex-col justify-between rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 h-[116px] shadow-sm active:scale-[0.98] transition-all"
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
            Connections
          </span>
          <div className="flex items-end justify-between">
            <span className="text-3xl font-extrabold text-foreground tabular-nums">
              {Math.max(a.connections.total, connections.length)}
            </span>
            <span className="text-[11px] font-bold text-[#0D9488]">View →</span>
          </div>
        </Link>

        <button
          type="button"
          onClick={() => setShareOpen(true)}
          className="flex flex-col justify-between rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 h-[116px] text-left shadow-sm active:scale-[0.98] transition-all"
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
            Card Shares
          </span>
          <div className="flex items-end justify-between w-full">
            <span className="text-3xl font-extrabold text-foreground tabular-nums">
              {a.cardShares.total}
            </span>
            <span className="text-[11px] font-bold text-[#0D9488]">Share →</span>
          </div>
        </button>

        <Link
          href="/card"
          className="flex flex-col justify-between rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 h-[116px] shadow-sm active:scale-[0.98] transition-all"
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
            Profile Views
          </span>
          <div className="flex items-end justify-between">
            <span className="text-3xl font-extrabold text-foreground tabular-nums">
              {a.profileViews.total}
            </span>
            <span className="text-[11px] font-bold text-muted-foreground">{completenessPercent}%</span>
          </div>
        </Link>

        <Link
          href="/scan"
          className="flex flex-col justify-between rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 h-[116px] shadow-sm active:scale-[0.98] transition-all"
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
            QR Scans
          </span>
          <div className="flex items-end justify-between">
            <span className="text-3xl font-extrabold text-foreground tabular-nums">
              {a.qrScans.total}
            </span>
            <span className="text-[11px] font-bold text-[#0D9488]">Scan →</span>
          </div>
        </Link>
      </div>

      {/* Connected People Right Below Live Event Stats */}
      <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-foreground">Your Connections</h2>
          <Link href="/connections" className="text-xs font-bold text-[#0D9488]">
            See All →
          </Link>
        </div>
        {connections.length === 0 ? (
          <p className="py-3 text-center text-xs text-muted-foreground">No connections yet</p>
        ) : (
          <div className="space-y-2">
            {connections.slice(0, 4).map((c) => (
              <Link
                key={c.connectionId}
                href={`/profile/${c.attendee.id}?from=home`}
                className="flex items-center gap-3 rounded-2xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0E1F3D] text-xs font-bold text-[#E6DEC8]">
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
                <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                  Connected
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Compact Install Mobile App */}
      <InstallAppBanner compact />

      {/* Want to host an event? */}
      <div className="flex items-center justify-between gap-3 rounded-2xl ios-glass px-4 py-3.5 border border-[#DFD7C4] dark:border-white/10">
        <p className="text-xs font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
          Want to host an event?
        </p>
        <button
          type="button"
          onClick={() => router.push("/auth/organiser/login")}
          className="shrink-0 rounded-xl bg-[#0E1F3D] px-3.5 py-2 text-xs font-bold text-[#F7F4EE] hover:bg-[#1B3B7A] transition-colors"
        >
          Be an Organiser
        </button>
      </div>

      {/* Share Sheet (WhatsApp, LinkedIn, Email, Copy Link, QR) */}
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
