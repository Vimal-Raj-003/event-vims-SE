"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { apiClient } from "@/lib/api-client";
import { subscribeLiveEvents } from "@/lib/live-stream";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";
import { EventQrShareSheet, type ApprovedQrEvent } from "@/components/EventQrShareSheet";

interface Analytics {
  totalUsers?: number;
  blockedUsers?: number;
  pendingOrganiserApplications?: number;
  totalOrganisers: number;
  totalEvents: number;
  totalAttendees: number;
  totalConnections: number;
  activeOrganisers?: number;
  publishedEvents?: number;
  draftEvents?: number;
  pendingEvents?: number;
  activeEvents?: number;
  pendingDeletionRequests?: number;
  openSupportTickets?: number;
}

interface Organiser {
  id: string;
  name: string;
  organisation: string;
  email: string;
  status: string;
  eventCount?: number;
  _count?: { events: number };
}

interface AdminEvent {
  id: string;
  name: string;
  slug?: string;
  shortHash?: string;
  description?: string;
  status: string;
  startAt: string;
  venue: string;
  expectedCount?: number | null;
  attendeeCount?: number;
  organiser: { name?: string; organisation: string; email?: string };
  _count?: { attendees: number };
}

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-800",
  SUSPENDED: "bg-rose-100 text-rose-700",
  PUBLISHED: "bg-emerald-100 text-emerald-800",
  PENDING_APPROVAL: "bg-amber-100 text-amber-800",
  REJECTED: "bg-rose-100 text-rose-700",
  DRAFT: "bg-slate-100 text-slate-700",
  ENDED: "bg-slate-100 text-slate-600",
};

export default function AdminOverviewPage() {
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [organisers, setOrganisers] = useState<Organiser[]>([]);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [pendingEvents, setPendingEvents] = useState<AdminEvent[]>([]);
  const [actionId, setActionId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [qrEvent, setQrEvent] = useState<ApprovedQrEvent | null>(null);
  const [qrHeadline, setQrHeadline] = useState("Approved & Event Created");
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const [aRes, oRes, eRes, pRes] = await Promise.all([
        apiClient.get<Analytics>("/admin/analytics"),
        apiClient.get<{ data: Organiser[] }>("/admin/organisers?pageSize=4"),
        apiClient.get<{ data: AdminEvent[] }>("/admin/events?pageSize=6"),
        apiClient.get<{ data: AdminEvent[] }>("/admin/events/pending?pageSize=50"),
      ]);
      setAnalytics(aRes.data);
      setOrganisers(oRes.data?.data ?? []);
      setEvents(eRes.data?.data ?? []);
      setPendingEvents(pRes.data?.data ?? []);
    } catch {
      setAnalytics((prev) =>
        prev ?? {
          totalOrganisers: 0,
          totalEvents: 0,
          totalAttendees: 0,
          totalConnections: 0,
          activeOrganisers: 0,
          publishedEvents: 0,
          pendingEvents: 0,
        },
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll(true);
    const unsubscribe = subscribeLiveEvents({
      onEventRequested: () => loadAll(false),
      onEventApproved: () => loadAll(false),
      onEventRejected: () => loadAll(false),
    });
    const interval = setInterval(() => loadAll(false), 15000);
    return () => {
      unsubscribe();
      clearInterval(interval);
    };
  }, [loadAll]);

  async function handleApproveEvent(ev: AdminEvent) {
    if (actionId) return;
    setActionId(ev.id);
    try {
      const { data } = await apiClient.patch<ApprovedQrEvent>(`/admin/events/${ev.id}/approve`);
      showToast(`"${ev.name}" approved & QR ready!`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      setQrHeadline("Approved · Event QR Ready");
      setQrEvent({
        id: data.id || ev.id,
        name: data.name || ev.name,
        slug: data.slug,
        shortHash: data.shortHash,
        venue: data.venue || ev.venue,
        startAt: data.startAt || ev.startAt,
        status: data.status || "PUBLISHED",
        qrUrl: data.qrUrl,
        checkinPath: data.checkinPath,
        invitePath: data.invitePath,
        qrDataUrl: data.qrDataUrl,
      });
      await loadAll(false);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not approve event");
    } finally {
      setActionId(null);
    }
  }

  async function handleOpenEventQr(ev: AdminEvent) {
    if (actionId) return;
    setActionId(ev.id);
    try {
      const { data } = await apiClient.post<ApprovedQrEvent>(`/admin/events/${ev.id}/qr`);
      setQrHeadline("Live Event QR Code");
      setQrEvent(data);
    } catch {
      showToast("Could not generate QR");
    } finally {
      setActionId(null);
    }
  }

  async function handleRejectEvent(ev: AdminEvent) {
    if (actionId) return;
    const reason = rejectReason.trim() || "Event request declined by Super Admin.";
    setActionId(ev.id);
    try {
      await apiClient.patch(`/admin/events/${ev.id}/reject`, { reason });
      showToast(`"${ev.name}" rejected.`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      setRejectingId(null);
      setRejectReason("");
      await loadAll(false);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not reject event");
    } finally {
      setActionId(null);
    }
  }

  if (loading || !analytics) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center">
        <LinkLoader label="Loading Admin…" />
      </div>
    );
  }

  const kpis = [
    {
      label: "Pending",
      value: (analytics.pendingEvents ?? pendingEvents.length) + (analytics.pendingOrganiserApplications ?? 0),
      accent: "text-amber-600 dark:text-amber-400",
      sub: `${analytics.pendingEvents ?? pendingEvents.length} events · ${analytics.pendingOrganiserApplications ?? 0} org apps`,
    },
    {
      label: "Live Events",
      value: analytics.publishedEvents ?? analytics.activeEvents ?? 0,
      accent: "text-[#0D9488] dark:text-[#5EEAD4]",
      sub: `of ${analytics.totalEvents} total`,
    },
    {
      label: "Users",
      value: analytics.totalUsers ?? analytics.totalAttendees,
      accent: "text-foreground",
      sub: `${analytics.totalOrganisers} orgs · ${analytics.blockedUsers ?? 0} blocked`,
    },
    {
      label: "Attendees",
      value: analytics.totalAttendees,
      accent: "text-foreground",
      sub: `${analytics.totalConnections} links`,
    },
  ];

  return (
    <div className="space-y-4 pb-6">
      {/* Compact Midnight Mobile Hero */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl bg-[#07101E] border border-[#E6DEC8]/20 p-5 text-white shadow-lg space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Admin Governance Console
          </span>
          <button
            type="button"
            onClick={() => loadAll(false)}
            className="rounded-xl bg-white/10 px-2.5 py-1 text-[10px] font-bold text-[#E6DEC8] hover:bg-white/20"
          >
            Refresh
          </button>
        </div>

        <div>
          <h1 className="text-xl font-extrabold tracking-tight leading-snug">
            Platform Governance
          </h1>
          <p className="mt-0.5 text-xs text-slate-300">
            Manage users, approve organiser applications, publish events &amp; share live QR instantly.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <Link
            href="/admin/requests"
            className="rounded-xl bg-[#D4B483]/20 border border-[#D4B483]/40 px-3 py-1.5 text-[11px] font-bold text-[#E6DEC8] hover:bg-[#D4B483]/30 transition-colors"
          >
            Request Handling ({(analytics.pendingEvents ?? 0) + (analytics.pendingOrganiserApplications ?? 0) + (analytics.pendingDeletionRequests ?? 0) + (analytics.openSupportTickets ?? 0)}) →
          </Link>
          <Link
            href="/admin/events"
            className="rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-white/20 transition-colors"
          >
            Live &amp; Old Events →
          </Link>
          <Link
            href="/admin/data"
            className="rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-white/20 transition-colors"
          >
            Data (Edit / Delete) →
          </Link>
          <Link
            href="/admin/exports"
            className="rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-white/20 transition-colors"
          >
            Exports →
          </Link>
          <Link
            href="/admin/settings"
            className="rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-white/20 transition-colors"
          >
            Settings →
          </Link>
        </div>
      </motion.div>

      {/* 2x2 Mobile / 4-col Laptop KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 lg:gap-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-2xl ios-glass p-3.5 lg:p-5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {k.label}
            </p>
            <p className={`mt-1 text-2xl lg:text-3xl font-extrabold tabular-nums leading-none ${k.accent}`}>
              {k.value.toLocaleString()}
            </p>
            <p className="mt-1 text-[10px] lg:text-xs text-muted-foreground truncate">{k.sub}</p>
          </div>
        ))}
      </div>

      {/* Quick Admin Shortcuts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 lg:gap-3">
        <Link
          href="/admin/events/new"
          className="rounded-2xl bg-[#0D9488] px-3.5 py-2.5 lg:py-3 text-center text-xs font-extrabold text-white shadow-sm hover:brightness-110 transition-all"
        >
          + Create Event
        </Link>
        <Link
          href="/admin/data"
          className="rounded-2xl bg-[#0E1F3D] px-3.5 py-2.5 lg:py-3 text-center text-xs font-extrabold text-[#F7F4EE] shadow-sm hover:brightness-110 transition-all"
        >
          Data Manager
        </Link>
        <Link
          href="/admin/requests?tab=tickets"
          className="rounded-2xl ios-glass px-3.5 py-2.5 lg:py-3 flex items-center justify-between text-xs font-bold text-foreground hover:border-[#0D9488]/40 transition-colors"
        >
          <span>Tickets</span>
          <span className="rounded-full bg-amber-100 dark:bg-amber-500/20 px-2 py-0.5 text-[10px] font-extrabold text-amber-800 dark:text-amber-300 tabular-nums">
            {analytics.openSupportTickets ?? 0}
          </span>
        </Link>
        <Link
          href="/admin/requests?tab=deletions"
          className="rounded-2xl ios-glass px-3.5 py-2.5 lg:py-3 flex items-center justify-between text-xs font-bold text-foreground hover:border-[#0D9488]/40 transition-colors"
        >
          <span>Deletions</span>
          <span className="rounded-full bg-rose-100 dark:bg-rose-500/20 px-2 py-0.5 text-[10px] font-extrabold text-rose-700 dark:text-rose-300 tabular-nums">
            {analytics.pendingDeletionRequests ?? 0}
          </span>
        </Link>
      </div>

      {/* Responsive 2-Column Laptop Grid / Stacked Mobile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
      <div className="lg:col-span-7 space-y-5">
      {/* Live Pending Event Approval Requests */}
      <section id="approvals" className="scroll-mt-20 space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-extrabold text-foreground">Event Requests</h2>
            <p className="text-[11px] text-muted-foreground">
              Accept to create event &amp; generate QR
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-400/30 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
            {pendingEvents.length} Pending
          </span>
        </div>

        {pendingEvents.length === 0 ? (
          <div className="rounded-2xl ios-glass p-5 text-center">
            <p className="text-xs font-bold text-foreground">No pending requests right now</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              New organiser event requests will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {pendingEvents.map((req) => (
              <div
                key={req.id}
                className="rounded-2xl border border-amber-300/70 dark:border-amber-500/30 bg-white dark:bg-[#0D1829] p-4 shadow-sm space-y-3"
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-extrabold text-foreground leading-snug">
                      {req.name}
                    </p>
                    <span className="shrink-0 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
                      Pending
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {req.organiser?.name ? `${req.organiser.name} · ` : ""}
                    {req.organiser?.organisation}
                  </p>
                  <p className="text-xs text-foreground/85">{req.venue}</p>
                  {req.description && (
                    <p className="text-[11px] text-muted-foreground line-clamp-2">
                      {req.description}
                    </p>
                  )}
                  <p className="text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                    {req.startAt
                      ? new Date(req.startAt).toLocaleString("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: true,
                        })
                      : "Date TBA"}
                    {req.expectedCount ? ` · ~${req.expectedCount} people` : ""}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={actionId === req.id}
                    onClick={() => handleApproveEvent(req)}
                    className="col-span-2 rounded-xl bg-[#0D9488] py-2.5 text-xs font-extrabold text-white shadow-sm hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
                  >
                    {actionId === req.id ? "Creating…" : "Accept & Generate QR"}
                  </button>
                  <button
                    type="button"
                    disabled={actionId === req.id}
                    onClick={() => {
                      setRejectingId(rejectingId === req.id ? null : req.id);
                      setRejectReason("");
                    }}
                    className="rounded-xl border border-rose-300 dark:border-rose-400/30 bg-rose-50 dark:bg-rose-500/10 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-300"
                  >
                    Reject
                  </button>
                </div>

                {rejectingId === req.id && (
                  <div className="space-y-2 pt-2 border-t border-border/60">
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Reason for rejecting (optional)…"
                      className="w-full rounded-xl border border-border bg-[#FBF9F5] dark:bg-white/5 px-3 py-2 text-xs text-foreground focus:border-rose-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={actionId === req.id}
                      onClick={() => handleRejectEvent(req)}
                      className="w-full rounded-xl bg-rose-600 py-2 text-xs font-bold text-white disabled:opacity-50"
                    >
                      Confirm Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Platform Events with Quick QR Action */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-foreground">Platform Events</h2>
          <Link href="/admin/events" className="text-xs font-bold text-[#0D9488]">
            View all →
          </Link>
        </div>

        <div className="space-y-2">
          {events.map((ev) => (
            <div
              key={ev.id}
              className="rounded-2xl ios-glass p-3.5 flex items-center justify-between gap-2.5"
            >
              <Link href={`/admin/events/${ev.id}`} className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                      STATUS_BADGE[ev.status] ?? "bg-muted text-muted-foreground"
                    }`}
                  >
                    {ev.status === "PENDING_APPROVAL" ? "Pending" : ev.status}
                  </span>
                  <span className="text-[10px] text-muted-foreground tabular-nums">
                    {ev.attendeeCount ?? ev._count?.attendees ?? 0} attendees
                  </span>
                </div>
                <p className="mt-1 text-xs font-extrabold text-foreground truncate">{ev.name}</p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {ev.organiser.organisation} · {ev.venue}
                </p>
              </Link>

              {ev.status === "PUBLISHED" ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  {ev.slug && (
                    <Link
                      href={`/e/${ev.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open Attendee Check-In Portal"
                      className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 px-2.5 py-2 text-[11px] font-bold text-foreground hover:border-[#0D9488]"
                    >
                      Live ↗
                    </Link>
                  )}
                  <button
                    type="button"
                    disabled={actionId === ev.id}
                    onClick={() => handleOpenEventQr(ev)}
                    className="rounded-xl bg-[#0E1F3D] px-3 py-2 text-[11px] font-bold text-[#F7F4EE]"
                  >
                    QR
                  </button>
                </div>
              ) : (
                <Link
                  href={`/admin/events/${ev.id}`}
                  className="shrink-0 rounded-xl border border-[#DFD7C4] dark:border-white/15 px-3 py-2 text-[11px] font-bold text-foreground"
                >
                  Open
                </Link>
              )}
            </div>
          ))}
        </div>
      </section>
      </div>

      <div className="lg:col-span-5 space-y-5">
      {/* Connected Portals Hub */}
      <section className="rounded-2xl ios-glass p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#0D9488]">
              Ecosystem Links
            </p>
            <h2 className="text-sm font-extrabold text-foreground">Connected Portals</h2>
          </div>
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Live Sync
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-2">
          {[
            {
              href: "/",
              title: "Public Website",
              desc: "Landing page, features & event entry",
              tag: "Public",
            },
            {
              href: "/auth/organiser/login",
              title: "Organiser Portal",
              desc: "Submit events, invites & announcements",
              tag: "Organiser",
            },
            {
              href: "/auth/attendee/login",
              title: "Attendee Portal",
              desc: "QR check-in, directory, OCR & chat",
              tag: "Attendee",
            },
          ].map((p) => (
            <Link
              key={p.href}
              href={p.href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 rounded-xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 hover:border-[#0D9488]/50 transition-colors group"
            >
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-foreground group-hover:text-[#0D9488] transition-colors">
                  {p.title}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">{p.desc}</p>
              </div>
              <span className="shrink-0 rounded-lg bg-[#0E1F3D]/10 dark:bg-white/10 px-2 py-1 text-[10px] font-extrabold text-foreground">
                {p.tag} ↗
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Recent Organisers */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-foreground">Organisers</h2>
          <Link href="/admin/organisers" className="text-xs font-bold text-[#0D9488]">
            Manage →
          </Link>
        </div>

        <div className="space-y-2">
          {organisers.map((org) => (
            <Link
              key={org.id}
              href={`/admin/organisers/${org.id}`}
              className="rounded-2xl ios-glass p-3.5 flex items-center justify-between gap-2 hover:border-[#0D9488]/40 transition-colors"
            >
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-foreground truncate">{org.organisation}</p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {org.name} · {org.eventCount ?? org._count?.events ?? 0} events
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  STATUS_BADGE[org.status] ?? STATUS_BADGE.ACTIVE
                }`}
              >
                {org.status}
              </span>
            </Link>
          ))}
        </div>
      </section>
      </div>
      </div>

      {/* Instant QR + Bottom Share Apps Sheet */}
      <EventQrShareSheet
        event={qrEvent}
        headline={qrHeadline}
        onClose={() => setQrEvent(null)}
      />
    </div>
  );
}
