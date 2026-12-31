"use client";

import { Suspense, useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { subscribeLiveEvents } from "@/lib/live-stream";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";
import { EventQrShareSheet, type ApprovedQrEvent } from "@/components/EventQrShareSheet";

interface AdminEventItem {
  id: string;
  name: string;
  slug?: string;
  description?: string;
  venue: string;
  startAt: string;
  endAt?: string;
  expectedCount?: number | null;
  status: string;
  attendeeCount: number;
  organiser: { name: string; organisation: string };
}

type EventLifecycleFilter =
  | "ALL"
  | "LIVE"
  | "UPCOMING"
  | "PAST"
  | "PENDING_APPROVAL"
  | "DRAFT"
  | "REJECTED";

const LIFECYCLE_TABS: { v: EventLifecycleFilter; l: string }[] = [
  { v: "ALL", l: "All" },
  { v: "LIVE", l: "Live" },
  { v: "UPCOMING", l: "Upcoming" },
  { v: "PAST", l: "Past / Old" },
  { v: "PENDING_APPROVAL", l: "Pending" },
  { v: "DRAFT", l: "Draft" },
  { v: "REJECTED", l: "Rejected" },
];

function classifyEvent(ev: AdminEventItem): "LIVE" | "UPCOMING" | "PAST" | "OTHER" {
  if (ev.status !== "PUBLISHED") return "OTHER";
  const now = Date.now();
  const start = new Date(ev.startAt).getTime();
  const end = ev.endAt ? new Date(ev.endAt).getTime() : start + 8 * 60 * 60 * 1000;
  if (end < now) return "PAST";
  if (start > now) return "UPCOMING";
  return "LIVE";
}

function triggerXlsxDownload(data: BlobPart, filename: string) {
  const blob = new Blob([data], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function AdminEventsContent() {
  const searchParams = useSearchParams();
  const initialStatus = searchParams.get("status");

  const [events, setEvents] = useState<AdminEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [qrEvent, setQrEvent] = useState<ApprovedQrEvent | null>(null);
  const [qrHeadline, setQrHeadline] = useState("Live Event QR Code");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<EventLifecycleFilter>(
    initialStatus === "PENDING_APPROVAL"
      ? "PENDING_APPROVAL"
      : initialStatus === "PUBLISHED"
        ? "LIVE"
        : "ALL",
  );

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get<{ data: AdminEventItem[] }>(
        "/admin/events?page=1&pageSize=100",
      );
      setEvents(data?.data ?? []);
    } catch {
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEvents();
    return subscribeLiveEvents({
      onEventRequested: fetchEvents,
      onEventApproved: fetchEvents,
      onEventRejected: fetchEvents,
    });
  }, [fetchEvents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (q) {
        const hay = `${ev.name} ${ev.venue} ${ev.organiser?.name ?? ""} ${ev.organiser?.organisation ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filter === "ALL") return true;
      if (filter === "PENDING_APPROVAL" || filter === "DRAFT" || filter === "REJECTED") {
        return ev.status === filter;
      }
      return classifyEvent(ev) === filter;
    });
  }, [events, search, filter]);

  async function handleApprove(ev: AdminEventItem) {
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
      await fetchEvents();
    } catch {
      showToast("Could not approve event");
    } finally {
      setActionId(null);
    }
  }

  async function handleOpenQr(ev: AdminEventItem) {
    if (actionId) return;
    setActionId(ev.id);
    try {
      const { data } = await apiClient.post<ApprovedQrEvent>(`/admin/events/${ev.id}/qr`);
      setQrHeadline("Live Event QR Code");
      setQrEvent(data);
    } catch {
      showToast("Could not load QR");
    } finally {
      setActionId(null);
    }
  }

  async function handleExportEventAttendees(ev: AdminEventItem) {
    if (exportingId) return;
    setExportingId(ev.id);
    try {
      const { data } = await apiClient.get<BlobPart>(
        `/admin/export/attendees?eventId=${encodeURIComponent(ev.id)}`,
        { responseType: "blob" },
      );
      const safeName = ev.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
      triggerXlsxDownload(data, `${safeName}-attendees.xlsx`);
      showToast(`Exported attendees for "${ev.name}"`);
    } catch {
      showToast("Could not export event attendees");
    } finally {
      setExportingId(null);
    }
  }

  async function handleExportAllEvents() {
    if (exportingId) return;
    setExportingId("ALL");
    try {
      const { data } = await apiClient.get<BlobPart>("/admin/export/events", {
        responseType: "blob",
      });
      triggerXlsxDownload(data, `vims-all-events-${new Date().toISOString().slice(0, 10)}.xlsx`);
      showToast("All events exported (.xlsx)");
    } catch {
      showToast("Could not export events");
    } finally {
      setExportingId(null);
    }
  }

  async function handleArchive(ev: AdminEventItem) {
    if (!confirm(`Archive "${ev.name}"?`)) return;
    setActionId(ev.id);
    try {
      await apiClient.patch(`/admin/events/${ev.id}/archive`);
      showToast(`"${ev.name}" archived`);
      await fetchEvents();
    } catch {
      showToast("Could not archive event");
    } finally {
      setActionId(null);
    }
  }

  async function handleReject(ev: AdminEventItem) {
    if (actionId) return;
    setActionId(ev.id);
    try {
      await apiClient.patch(`/admin/events/${ev.id}/reject`, {
        reason: rejectReason.trim() || "Declined by Admin.",
      });
      showToast(`"${ev.name}" rejected.`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      setRejectingId(null);
      setRejectReason("");
      await fetchEvents();
    } catch {
      showToast("Could not reject event");
    } finally {
      setActionId(null);
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-foreground tracking-tight">
            All Events
          </h1>
          <p className="text-xs text-muted-foreground">
            Manage live, upcoming &amp; past events, share QR codes &amp; export Excel sheets
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={exportingId === "ALL"}
            onClick={handleExportAllEvents}
            className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/10 px-3 py-1.5 text-xs font-bold text-foreground"
          >
            {exportingId === "ALL" ? "Exporting…" : "Export All"}
          </button>
          <Link
            href="/admin/events/new"
            className="rounded-xl bg-[#0D9488] px-3 py-1.5 text-xs font-extrabold text-white shadow-sm"
          >
            + Create
          </Link>
        </div>
      </div>

      {/* Search */}
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search live or old events, venue, organiser…"
        className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-[#0D9488] focus:outline-none"
      />

      {/* Lifecycle Tabs (All | Live | Upcoming | Past / Old | Pending | Draft | Rejected) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {LIFECYCLE_TABS.map((t) => (
          <button
            key={t.v}
            type="button"
            onClick={() => setFilter(t.v)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition-all ${
              filter === t.v
                ? "bg-[#0E1F3D] dark:bg-[#1B3358] text-white shadow-sm ring-1 ring-[#5EEAD4]/40"
                : "bg-white dark:bg-[#0D1829] border border-[#DFD7C4] dark:border-white/10 text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.l}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex min-h-[35vh] items-center justify-center">
          <LinkLoader label="Loading events…" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-8 text-center">
          <p className="text-sm font-bold text-foreground">No events in this filter</p>
          <p className="mt-1 text-xs text-muted-foreground">Try switching tabs or create a new event.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((ev) => {
            const bucket = classifyEvent(ev);
            const badgeText =
              ev.status === "PENDING_APPROVAL"
                ? "Pending Approval"
                : bucket === "LIVE"
                  ? "Live"
                  : bucket === "UPCOMING"
                    ? "Upcoming"
                    : bucket === "PAST"
                      ? "Past / Old"
                      : ev.status;
            const badgeCls =
              ev.status === "PENDING_APPROVAL"
                ? "bg-amber-100 text-amber-900"
                : bucket === "LIVE"
                  ? "bg-emerald-100 text-emerald-800"
                  : bucket === "UPCOMING"
                    ? "bg-sky-100 text-sky-800"
                    : bucket === "PAST"
                      ? "bg-slate-200 text-slate-700"
                      : "bg-rose-100 text-rose-700";

            return (
              <div
                key={ev.id}
                className="rounded-3xl border border-[#DFD7C4] dark:border-white/12 bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${badgeCls}`}>
                      {badgeText}
                    </span>
                    <span className="text-xs font-semibold text-muted-foreground">
                      {ev.attendeeCount ?? 0} attendees
                    </span>
                  </div>
                  <Link
                    href={`/admin/events/${ev.id}`}
                    className="text-xs font-bold text-[#0D9488] hover:underline"
                  >
                    Manage →
                  </Link>
                </div>

                <div>
                  <h2 className="text-base font-extrabold text-foreground">{ev.name}</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {ev.organiser?.name} · {ev.organiser?.organisation}
                  </p>
                  <p className="text-xs text-muted-foreground">{ev.venue}</p>
                  <p className="mt-1 text-xs font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                    {new Date(ev.startAt).toLocaleString("en-GB", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                      hour12: true,
                    })}
                  </p>
                </div>

                {ev.status === "PENDING_APPROVAL" ? (
                  rejectingId === ev.id ? (
                    <div className="space-y-2">
                      <input
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Rejection reason…"
                        className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleReject(ev)}
                          className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-extrabold text-white"
                        >
                          Confirm Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectingId(null)}
                          className="rounded-xl border border-border px-3.5 py-2 text-xs font-bold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={actionId === ev.id}
                        onClick={() => handleApprove(ev)}
                        className="col-span-2 rounded-2xl bg-[#0D9488] py-2.5 text-xs font-extrabold text-white shadow-md"
                      >
                        {actionId === ev.id ? "Approving…" : "Accept & Generate QR"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectingId(ev.id)}
                        className="rounded-2xl border border-rose-300 bg-rose-50 py-2.5 text-xs font-extrabold text-rose-700"
                      >
                        Reject
                      </button>
                    </div>
                  )
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={actionId === ev.id}
                      onClick={() => handleOpenQr(ev)}
                      className="rounded-xl bg-[#0E1F3D] dark:bg-white/15 py-2 text-xs font-bold text-white"
                    >
                      Event QR
                    </button>
                    <button
                      type="button"
                      disabled={exportingId === ev.id}
                      onClick={() => handleExportEventAttendees(ev)}
                      className="rounded-xl bg-[#0D9488]/15 border border-[#0D9488]/35 py-2 text-xs font-extrabold text-[#0D9488] dark:text-[#5EEAD4]"
                    >
                      {exportingId === ev.id ? "Exporting…" : "Export .xlsx"}
                    </button>
                    <button
                      type="button"
                      disabled={actionId === ev.id}
                      onClick={() => handleArchive(ev)}
                      className="rounded-xl border border-rose-300/60 dark:border-rose-500/30 py-2 text-xs font-bold text-rose-600 dark:text-rose-300"
                    >
                      Archive
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <EventQrShareSheet
        event={qrEvent}
        headline={qrHeadline}
        onClose={() => setQrEvent(null)}
      />
    </div>
  );
}

export default function AdminEventsPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-xs text-muted-foreground">Loading…</div>}>
      <AdminEventsContent />
    </Suspense>
  );
}
