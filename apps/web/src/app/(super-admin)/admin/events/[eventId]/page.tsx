"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { subscribeLiveEvents } from "@/lib/live-stream";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";
import { EventQrShareSheet, type ApprovedQrEvent } from "@/components/EventQrShareSheet";

interface AdminEvent {
  id: string;
  name: string;
  slug: string;
  shortHash?: string;
  description: string;
  venue: string;
  startAt: string;
  endAt: string;
  status: string;
  rejectionReason?: string | null;
  brandPrimary: string;
  qrUrl?: string;
  attendeeCount: number;
  connectionCount: number;
  announcementCount: number;
  organiser: {
    id: string;
    name: string;
    organisation: string;
    email: string;
    mobile: string;
    status: string;
  };
}

const SC: Record<string, string> = {
  PUBLISHED: "bg-emerald-100 text-emerald-800",
  PENDING_APPROVAL: "bg-amber-100 text-amber-800",
  REJECTED: "bg-rose-100 text-rose-700",
  DRAFT: "bg-slate-100 text-slate-700",
  DELETED: "bg-red-100 text-red-700",
};

export default function AdminEventDetailPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const router = useRouter();
  const [event, setEvent] = useState<AdminEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [confirmDanger, setConfirmDanger] = useState<"archive" | "delete" | null>(null);
  const [qrEvent, setQrEvent] = useState<ApprovedQrEvent | null>(null);
  const [qrHeadline, setQrHeadline] = useState("Approved · Event QR Ready");

  const load = useCallback(async () => {
    try {
      const { data } = await apiClient.get<AdminEvent>(`/admin/events/${eventId}`);
      setEvent(data);
    } catch {
      setEvent(null);
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    load();
    return subscribeLiveEvents({
      onEventApproved: () => load(),
      onEventRejected: () => load(),
    });
  }, [load]);

  async function handleApprove() {
    if (!event || submitting) return;
    setSubmitting(true);
    try {
      const { data } = await apiClient.patch<ApprovedQrEvent>(`/admin/events/${event.id}/approve`);
      showToast(`"${event.name}" approved & QR ready!`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      setQrHeadline("Approved · Event QR Ready");
      setQrEvent({
        id: data.id || event.id,
        name: data.name || event.name,
        slug: data.slug,
        shortHash: data.shortHash,
        venue: data.venue || event.venue,
        startAt: data.startAt || event.startAt,
        status: data.status || "PUBLISHED",
        qrUrl: data.qrUrl,
        checkinPath: data.checkinPath,
        invitePath: data.invitePath,
        qrDataUrl: data.qrDataUrl,
      });
      await load();
    } catch {
      showToast("Could not approve event");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGenerateQr() {
    if (!event || submitting) return;
    setSubmitting(true);
    try {
      const { data } = await apiClient.post<ApprovedQrEvent>(`/admin/events/${event.id}/qr`);
      setQrHeadline("Live Event QR Code");
      setQrEvent(data);
    } catch {
      showToast("Could not generate QR");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReject() {
    if (!event || submitting) return;
    setSubmitting(true);
    try {
      await apiClient.patch(`/admin/events/${event.id}/reject`, {
        reason: rejectReason.trim() || "Declined by Super Admin.",
      });
      showToast(`"${event.name}" rejected.`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      setShowRejectBox(false);
      setRejectReason("");
      await load();
    } catch {
      showToast("Could not reject event");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleArchiveOrDelete() {
    if (!event || !confirmDanger || submitting) return;
    setSubmitting(true);
    try {
      if (confirmDanger === "archive") {
        await apiClient.patch(`/admin/events/${event.id}/archive`);
        showToast(`"${event.name}" archived.`);
        window.dispatchEvent(new Event("vims:admin-refresh"));
        setConfirmDanger(null);
        await load();
      } else {
        await apiClient.delete(`/admin/events/${event.id}`);
        showToast(`"${event.name}" permanently deleted.`);
        window.dispatchEvent(new Event("vims:admin-refresh"));
        router.replace("/admin/events");
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Action failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LinkLoader />
      </div>
    );
  }
  if (!event) {
    return <div className="py-16 text-center text-sm text-destructive">Event not found</div>;
  }

  return (
    <div className="space-y-4 lg:space-y-6 pb-6">
      {/* Header Card */}
      <div className="rounded-3xl bg-[#07101E] border border-[#E6DEC8]/20 p-5 lg:p-6 text-white space-y-3 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
              SC[event.status] ?? "bg-white/15 text-white"
            }`}
          >
            {event.status === "PENDING_APPROVAL" ? "Pending Approval" : event.status}
          </span>
          <Link
            href={`/admin/attendees?eventId=${encodeURIComponent(event.id)}`}
            className="rounded-xl bg-white/10 px-2.5 py-1 text-[10px] font-bold text-[#E6DEC8] hover:bg-white/20"
          >
            View Attendees →
          </Link>
        </div>
        <div>
          <h1 className="text-xl font-extrabold leading-snug">{event.name}</h1>
          <p className="mt-1 text-xs text-slate-300">{event.venue}</p>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1 text-center">
          {[
            { l: "Attendees", v: event.attendeeCount },
            { l: "Connections", v: event.connectionCount },
            { l: "Alerts", v: event.announcementCount },
          ].map((s) => (
            <div key={s.l} className="rounded-2xl bg-white/10 py-2.5">
              <p className="text-lg font-extrabold tabular-nums">{s.v}</p>
              <p className="text-[10px] text-slate-300">{s.l}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Responsive 2-Column Laptop Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
      <div className="lg:col-span-8 space-y-4">
      {/* Action Card: Accept + QR or Generate & Share QR */}
      {event.status === "PUBLISHED" ? (
        <button
          type="button"
          disabled={submitting}
          onClick={handleGenerateQr}
          className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5z" />
          </svg>
          {submitting ? "Generating QR…" : "Generate & Share Event QR"}
        </button>
      ) : event.status !== "DELETED" ? (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-500/30 bg-amber-50/80 dark:bg-amber-500/10 p-4 space-y-3">
          <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
            {event.status === "PENDING_APPROVAL"
              ? "Accept this request to create the event and generate its QR code."
              : event.status === "REJECTED"
                ? `Rejected: ${event.rejectionReason || "No reason"}`
                : "Event is in Draft status."}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={handleApprove}
              className="col-span-2 rounded-xl bg-[#0D9488] py-2.5 text-xs font-extrabold text-white shadow-sm disabled:opacity-50"
            >
              {submitting ? "Creating…" : "Accept & Generate QR"}
            </button>
            {event.status !== "REJECTED" && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowRejectBox((v) => !v)}
                className="rounded-xl border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-300"
              >
                Reject
              </button>
            )}
          </div>
          {showRejectBox && (
            <div className="space-y-2 pt-2 border-t border-amber-300/60">
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Reason for rejection…"
                className="w-full rounded-xl border border-border bg-white dark:bg-[#0D1829] px-3 py-2 text-xs text-foreground focus:border-rose-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={submitting}
                onClick={handleReject}
                className="w-full rounded-xl bg-rose-600 py-2 text-xs font-bold text-white"
              >
                Confirm Reject
              </button>
            </div>
          )}
        </div>
      ) : null}

      {/* Live Connected Portal Links for Published Events */}
      {event.status === "PUBLISHED" && event.slug && (
        <div className="rounded-2xl ios-glass p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Connected Event Portals
            </h2>
            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
              Live
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Link
              href={`/e/${event.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl bg-[#0E1F3D] px-3 py-2.5 text-center text-xs font-extrabold text-[#F7F4EE] hover:brightness-110 transition-all"
            >
              Attendee Check-In ↗
            </Link>
            <Link
              href={`/invite/${event.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 px-3 py-2.5 text-center text-xs font-extrabold text-foreground hover:border-[#0D9488]"
            >
              Pre-Register Invite ↗
            </Link>
            <Link
              href={`/admin/attendees?eventId=${encodeURIComponent(event.id)}`}
              className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 px-3 py-2.5 text-center text-xs font-extrabold text-foreground hover:border-[#0D9488]"
            >
              Event Attendees →
            </Link>
          </div>
        </div>
      )}

      {/* Details Card */}
      <div className="rounded-2xl ios-glass p-4 space-y-2.5">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
          Event Details
        </h2>
        {(
          [
            ["Description", event.description],
            [
              "Date & Time",
              new Date(event.startAt).toLocaleString("en-GB", {
                day: "2-digit",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: true,
              }),
            ],
            ["Slug", event.slug],
          ] as string[][]
        ).map(([l, v]) => (
          <div key={l} className="text-xs space-y-0.5">
            <p className="font-bold text-muted-foreground">{l}</p>
            <p className="text-foreground break-words">{v}</p>
          </div>
        ))}
      </div>
      </div>

      <div className="lg:col-span-4 space-y-4">
      {/* Organiser Card */}
      <Link
        href={`/admin/organisers/${event.organiser.id}`}
        className="block rounded-2xl ios-glass p-4 space-y-1.5 hover:border-[#0D9488]/40 transition-colors"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
            Organiser
          </h2>
          <span className="text-[11px] font-bold text-[#0D9488]">Profile →</span>
        </div>
        <p className="text-sm font-extrabold text-foreground">{event.organiser.name}</p>
        <p className="text-xs text-muted-foreground">{event.organiser.organisation}</p>
        <p className="text-xs text-muted-foreground">
          {event.organiser.email} · {event.organiser.mobile}
        </p>
      </Link>

      {/* Danger Zone: Archive / Hard Delete */}
      <div className="rounded-2xl border border-rose-200 dark:border-rose-500/25 bg-rose-50/60 dark:bg-rose-500/5 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-extrabold text-rose-700 dark:text-rose-300">
              Governance Controls
            </p>
            <p className="text-[11px] text-muted-foreground">
              {event.status === "DELETED"
                ? "This event is archived and eligible for permanent removal."
                : "Archive hides the event and unlocks permanent deletion."}
            </p>
          </div>
        </div>

        {confirmDanger ? (
          <div className="space-y-2 pt-1">
            <p className="text-xs font-bold text-rose-700 dark:text-rose-300">
              {confirmDanger === "archive"
                ? "Confirm archiving this event?"
                : "Permanently delete this event and ALL attendees/connections?"}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={handleArchiveOrDelete}
                className="rounded-xl bg-rose-600 py-2 text-xs font-extrabold text-white disabled:opacity-50"
              >
                {submitting ? "Working…" : "Yes, Confirm"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDanger(null)}
                className="rounded-xl border border-border bg-white dark:bg-white/10 py-2 text-xs font-bold text-foreground"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : event.status === "DELETED" ? (
          <button
            type="button"
            onClick={() => setConfirmDanger("delete")}
            className="w-full rounded-xl bg-rose-600 py-2.5 text-xs font-extrabold text-white"
          >
            Permanently Delete Event
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDanger("archive")}
            className="w-full rounded-xl border border-rose-300 dark:border-rose-500/35 bg-white dark:bg-rose-500/10 py-2.5 text-xs font-extrabold text-rose-700 dark:text-rose-300"
          >
            Archive Event
          </button>
        )}
      </div>
      </div>
      </div>

      <EventQrShareSheet
        event={qrEvent}
        headline={qrHeadline}
        onClose={() => setQrEvent(null)}
      />
    </div>
  );
}
