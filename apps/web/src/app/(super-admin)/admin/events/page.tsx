"use client";
import { Suspense, useState, useEffect, useCallback } from "react";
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
  expectedCount?: number | null;
  status: string;
  attendeeCount: number;
  organiser: { name: string; organisation: string };
}

const STATUS_TABS = [
  { v: "", l: "All" },
  { v: "PENDING_APPROVAL", l: "Pending" },
  { v: "PUBLISHED", l: "Live" },
  { v: "REJECTED", l: "Rejected" },
  { v: "DRAFT", l: "Draft" },
];

const STATUS_STYLE: Record<string, string> = {
  PUBLISHED: "bg-emerald-100 text-emerald-800",
  PENDING_APPROVAL: "bg-amber-100 text-amber-800",
  REJECTED: "bg-rose-100 text-rose-700",
  DRAFT: "bg-slate-100 text-slate-700",
  DELETED: "bg-red-100 text-red-700",
};

function AdminEventsContent() {
  const searchParams = useSearchParams();
  const initialStatus = searchParams.get("status") ?? "";

  const [events, setEvents] = useState<AdminEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [qrEvent, setQrEvent] = useState<ApprovedQrEvent | null>(null);
  const [qrHeadline, setQrHeadline] = useState("Approved · Event QR Ready");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(initialStatus);

  useEffect(() => {
    setStatus(searchParams.get("status") ?? "");
    setPage(1);
  }, [searchParams]);

  const fetchEvents = useCallback(async (p: number, q: string, s: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(p), pageSize: "20" });
      if (q) params.set("search", q);
      if (s) params.set("status", s);
      const { data } = await apiClient.get<{ data: AdminEventItem[]; meta: { totalPages: number } }>(
        `/admin/events?${params}`,
      );
      setEvents(data.data);
      setTotalPages(data.meta.totalPages);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => fetchEvents(page, search, status), 250);
    return () => clearTimeout(t);
  }, [page, search, status, fetchEvents]);

  useEffect(() => {
    return subscribeLiveEvents({
      onEventRequested: () => fetchEvents(page, search, status),
      onEventApproved: () => fetchEvents(page, search, status),
      onEventRejected: () => fetchEvents(page, search, status),
    });
  }, [page, search, status, fetchEvents]);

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
      await fetchEvents(page, search, status);
    } catch {
      showToast("Could not approve event");
    } finally {
      setActionId(null);
    }
  }

  async function handleGenerateQr(ev: AdminEventItem) {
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

  async function handleReject(ev: AdminEventItem) {
    if (actionId) return;
    setActionId(ev.id);
    try {
      await apiClient.patch(`/admin/events/${ev.id}/reject`, {
        reason: rejectReason.trim() || "Declined by Super Admin.",
      });
      showToast(`"${ev.name}" rejected.`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      setRejectingId(null);
      setRejectReason("");
      await fetchEvents(page, search, status);
    } catch {
      showToast("Could not reject event");
    } finally {
      setActionId(null);
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-foreground tracking-tight">
            {status === "PENDING_APPROVAL" ? "Approval Requests" : "All Events"}
          </h1>
          <p className="text-xs text-muted-foreground">
            Accept requests, generate QR &amp; share instantly
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Link
            href="/admin/events/new"
            className="rounded-xl bg-[#0D9488] px-3 py-1.5 text-xs font-extrabold text-white shadow-sm"
          >
            + Create
          </Link>
          <button
            type="button"
            onClick={() => fetchEvents(page, search, status)}
            className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 px-2.5 py-1.5 text-xs font-bold text-foreground"
          >
            ↻
          </button>
        </div>
      </div>

      {/* Search & Status Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <input
          type="search"
          placeholder="Search events or venue…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="w-full lg:max-w-sm rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-2.5 text-sm text-foreground focus:border-[#0E1F3D] focus:outline-none"
        />

        {/* Mobile & Laptop Status Filter Pills */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 lg:pb-0 no-scrollbar">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.v}
              type="button"
              onClick={() => {
                setStatus(tab.v);
                setPage(1);
              }}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                status === tab.v
                  ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                  : "bg-[#EFE9DC] dark:bg-white/10 text-foreground/75"
              }`}
            >
              {tab.l}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile Event Cards */}
      {loading ? (
        <div className="flex min-h-[35vh] items-center justify-center">
          <LinkLoader />
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-3xl ios-glass p-8 text-center">
          <p className="text-sm font-bold text-foreground">No events found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {status === "PENDING_APPROVAL"
              ? "All organiser event requests have been reviewed."
              : "Try switching the status filter."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {events.map((ev) => (
            <div
              key={ev.id}
              className={`rounded-2xl p-4 flex flex-col justify-between gap-3 ${
                ev.status === "PENDING_APPROVAL"
                  ? "border border-amber-300/80 dark:border-amber-500/30 bg-white dark:bg-[#0D1829] shadow-sm"
                  : "ios-glass"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        STATUS_STYLE[ev.status] ?? "bg-muted text-muted-foreground"
                      }`}
                    >
                      {ev.status === "PENDING_APPROVAL" ? "Pending Approval" : ev.status}
                    </span>
                    <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                      {ev.attendeeCount} attendees
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-extrabold text-foreground leading-snug">
                    {ev.name}
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {ev.organiser.name} · {ev.organiser.organisation}
                  </p>
                  <p className="text-xs text-foreground/80 mt-0.5">{ev.venue}</p>
                  <p className="text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mt-1">
                    {new Date(ev.startAt).toLocaleString("en-GB", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: true,
                    })}
                  </p>
                </div>
              </div>

              {ev.status === "PENDING_APPROVAL" ? (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={actionId === ev.id}
                      onClick={() => handleApprove(ev)}
                      className="col-span-2 rounded-xl bg-[#0D9488] py-2.5 text-xs font-extrabold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
                    >
                      {actionId === ev.id ? "Creating…" : "Accept & Generate QR"}
                    </button>
                    <button
                      type="button"
                      disabled={actionId === ev.id}
                      onClick={() => {
                        setRejectingId(rejectingId === ev.id ? null : ev.id);
                        setRejectReason("");
                      }}
                      className="rounded-xl border border-rose-300 bg-rose-50 py-2.5 text-xs font-bold text-rose-700"
                    >
                      Reject
                    </button>
                  </div>

                  {rejectingId === ev.id && (
                    <div className="space-y-2 pt-2 border-t border-border/60">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Reason for rejecting (optional)…"
                        className="w-full rounded-xl border border-border bg-[#FBF9F5] px-3 py-2 text-xs focus:border-rose-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={actionId === ev.id}
                        onClick={() => handleReject(ev)}
                        className="w-full rounded-xl bg-rose-600 py-2 text-xs font-bold text-white"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-2">
                    {ev.status === "PUBLISHED" ? (
                      <button
                        type="button"
                        disabled={actionId === ev.id}
                        onClick={() => handleGenerateQr(ev)}
                        className="rounded-xl bg-[#0D9488] py-2 text-xs font-extrabold text-white shadow-sm"
                      >
                        {actionId === ev.id ? "Loading…" : "Generate & Share QR"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={actionId === ev.id}
                        onClick={() => handleApprove(ev)}
                        className="rounded-xl bg-[#0E1F3D] py-2 text-xs font-bold text-[#F7F4EE]"
                      >
                        Approve Now
                      </button>
                    )}
                    <Link
                      href={`/admin/events/${ev.id}`}
                      className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 py-2 text-center text-xs font-bold text-foreground"
                    >
                      Details →
                    </Link>
                  </div>
                  {ev.status === "PUBLISHED" && ev.slug && (
                    <div className="grid grid-cols-2 gap-2">
                      <Link
                        href={`/e/${ev.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-xl bg-[#FBF9F5] dark:bg-white/5 border border-[#EFE9DC] dark:border-white/10 py-1.5 text-center text-[11px] font-bold text-foreground hover:border-[#0D9488]/50"
                      >
                        Check-In Portal ↗
                      </Link>
                      <Link
                        href={`/invite/${ev.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-xl bg-[#FBF9F5] dark:bg-white/5 border border-[#EFE9DC] dark:border-white/10 py-1.5 text-center text-[11px] font-bold text-foreground hover:border-[#0D9488]/50"
                      >
                        Invite Page ↗
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground pt-2">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="rounded-xl border border-border px-3 py-1.5 disabled:opacity-40"
            >
              Prev
            </button>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="rounded-xl border border-border px-3 py-1.5 disabled:opacity-40"
            >
              Next
            </button>
          </div>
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
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center">
          <LinkLoader />
        </div>
      }
    >
      <AdminEventsContent />
    </Suspense>
  );
}
