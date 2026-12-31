"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { subscribeLiveEvents } from "@/lib/live-stream";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";
import { EventQrShareSheet, type ApprovedQrEvent } from "@/components/EventQrShareSheet";

type RequestTab = "events" | "organisers" | "deletions" | "tickets";

interface EventReqItem {
  id: string;
  name: string;
  slug?: string;
  venue: string;
  startAt: string;
  status: string;
  attendeeCount: number;
  organiser: { name?: string; organisation: string };
}

interface OrgAppItem {
  id: string;
  organisationName?: string;
  organisation?: string;
  contactName?: string;
  contactEmail: string;
  contactMobile: string;
  website?: string | null;
  notes?: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  rejectionReason?: string | null;
  createdAt: string;
  user?: { fullName: string; email: string };
}

interface DeletionItem {
  id: string;
  requesterEmail: string;
  reason?: string | null;
  status: string;
  requestedAt: string;
  event?: { name: string } | null;
}

interface TicketItem {
  id: string;
  subject: string;
  description: string;
  category: string;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
  priority: string;
  adminNote?: string | null;
  createdAt: string;
  organiser?: { name: string; organisation: string; email: string };
}

function AdminRequestsContent() {
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as RequestTab) || "events";

  const [tab, setTab] = useState<RequestTab>(
    ["events", "organisers", "deletions", "tickets"].includes(initialTab)
      ? initialTab
      : "events",
  );
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [eventReqs, setEventReqs] = useState<EventReqItem[]>([]);
  const [orgApps, setOrgApps] = useState<OrgAppItem[]>([]);
  const [deletions, setDeletions] = useState<DeletionItem[]>([]);
  const [tickets, setTickets] = useState<TicketItem[]>([]);

  const [qrEvent, setQrEvent] = useState<ApprovedQrEvent | null>(null);
  const [rejectModal, setRejectModal] = useState<{
    kind: "event" | "organiser" | "deletion";
    id: string;
    title: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  useEffect(() => {
    const q = searchParams.get("tab") as RequestTab | null;
    if (q && ["events", "organisers", "deletions", "tickets"].includes(q)) {
      setTab(q);
    }
  }, [searchParams]);

  const loadAll = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const [evRes, orgRes, delRes, tktRes] = await Promise.allSettled([
        apiClient.get<{ data: EventReqItem[] }>("/admin/events?status=PENDING_APPROVAL&pageSize=50"),
        apiClient.get<{ data: OrgAppItem[] }>("/admin/organiser-applications?status=PENDING&pageSize=50"),
        apiClient.get<{ data: DeletionItem[] }>("/admin/deletion-requests?pageSize=50"),
        apiClient.get<{ data: TicketItem[] }>("/admin/support-tickets?pageSize=50"),
      ]);
      if (evRes.status === "fulfilled") setEventReqs(evRes.value.data?.data ?? []);
      if (orgRes.status === "fulfilled") setOrgApps(orgRes.value.data?.data ?? []);
      if (delRes.status === "fulfilled") setDeletions(delRes.value.data?.data ?? []);
      if (tktRes.status === "fulfilled") setTickets(tktRes.value.data?.data ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll(true);
    return subscribeLiveEvents({
      onEventRequested: () => loadAll(false),
      onEventApproved: () => loadAll(false),
      onEventRejected: () => loadAll(false),
    });
  }, [loadAll]);

  async function approveEvent(ev: EventReqItem) {
    if (busyId) return;
    setBusyId(ev.id);
    try {
      const { data } = await apiClient.patch<ApprovedQrEvent>(`/admin/events/${ev.id}/approve`);
      showToast(`"${ev.name}" accepted & QR generated!`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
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
    } catch {
      showToast("Could not approve event");
    } finally {
      setBusyId(null);
    }
  }

  async function approveOrgApp(app: OrgAppItem) {
    if (busyId) return;
    setBusyId(app.id);
    try {
      await apiClient.patch(`/admin/organiser-applications/${app.id}/approve`);
      showToast(`${app.organisationName || app.organisation} approved as Organiser!`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      await loadAll(false);
    } catch {
      showToast("Could not approve organiser application");
    } finally {
      setBusyId(null);
    }
  }

  async function approveDeletion(item: DeletionItem) {
    if (busyId) return;
    setBusyId(item.id);
    try {
      await apiClient.patch(`/admin/deletion-requests/${item.id}/approve`);
      showToast(`Deletion approved for ${item.requesterEmail}`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      await loadAll(false);
    } catch {
      showToast("Could not process deletion request");
    } finally {
      setBusyId(null);
    }
  }

  async function updateTicketStatus(id: string, status: TicketItem["status"]) {
    if (busyId) return;
    setBusyId(id);
    try {
      await apiClient.patch(`/admin/support-tickets/${id}`, { status });
      showToast(`Ticket marked ${status.replace("_", " ")}`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      await loadAll(false);
    } catch {
      showToast("Could not update ticket");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmReject() {
    if (!rejectModal || busyId) return;
    const reason = rejectReason.trim() || "Declined by Admin.";
    setBusyId(rejectModal.id);
    try {
      if (rejectModal.kind === "event") {
        await apiClient.patch(`/admin/events/${rejectModal.id}/reject`, { reason });
      } else if (rejectModal.kind === "organiser") {
        await apiClient.patch(`/admin/organiser-applications/${rejectModal.id}/reject`, { reason });
      } else {
        await apiClient.patch(`/admin/deletion-requests/${rejectModal.id}/reject`, { reason });
      }
      showToast("Request rejected");
      window.dispatchEvent(new Event("vims:admin-refresh"));
      setRejectModal(null);
      setRejectReason("");
      await loadAll(false);
    } catch {
      showToast("Could not reject request");
    } finally {
      setBusyId(null);
    }
  }

  const q = search.trim().toLowerCase();
  const openTicketsCount = tickets.filter((t) => t.status === "OPEN" || t.status === "IN_PROGRESS").length;

  const filteredEvents = eventReqs.filter(
    (e) =>
      !q ||
      e.name.toLowerCase().includes(q) ||
      e.venue.toLowerCase().includes(q) ||
      (e.organiser?.organisation ?? "").toLowerCase().includes(q),
  );
  const filteredOrgs = orgApps.filter(
    (o) =>
      !q ||
      (o.organisationName || o.organisation || "").toLowerCase().includes(q) ||
      o.contactEmail.toLowerCase().includes(q) ||
      (o.contactName || o.user?.fullName || "").toLowerCase().includes(q),
  );
  const filteredDeletions = deletions.filter(
    (d) =>
      !q ||
      d.requesterEmail.toLowerCase().includes(q) ||
      (d.reason ?? "").toLowerCase().includes(q),
  );
  const filteredTickets = tickets.filter(
    (t) =>
      !q ||
      t.subject.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      (t.organiser?.organisation ?? "").toLowerCase().includes(q),
  );

  const tabs: { id: RequestTab; label: string; count: number }[] = [
    { id: "events", label: "Events", count: eventReqs.length },
    { id: "organisers", label: "Organisers", count: orgApps.length },
    { id: "deletions", label: "Deletions", count: deletions.length },
    { id: "tickets", label: "Tickets", count: openTicketsCount },
  ];

  return (
    <div className="space-y-4 pb-6">
      {/* Header matching reference screenshot */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-foreground tracking-tight">
            Approval Requests
          </h1>
          <p className="text-xs text-muted-foreground">
            Accept event &amp; organiser requests, handle deletions &amp; support tickets
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadAll(false)}
          className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/10 px-3.5 py-2 text-xs font-bold text-foreground hover:border-[#0D9488]"
        >
          Refresh
        </button>
      </div>

      {/* Search */}
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search events, organisations, emails, or tickets…"
        className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-[#0D9488] focus:outline-none"
      />

      {/* 4 Unified Request Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold transition-all ${
              tab === t.id
                ? "bg-[#0E1F3D] dark:bg-[#1B3358] text-white shadow-sm ring-1 ring-[#5EEAD4]/40"
                : "bg-white dark:bg-[#0D1829] border border-[#DFD7C4] dark:border-white/10 text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>{t.label}</span>
            {t.count > 0 && (
              <span className="rounded-full bg-[#BE123C] px-1.5 py-0.5 text-[10px] font-black text-white tabular-nums">
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex min-h-[35vh] items-center justify-center">
          <LinkLoader label="Loading requests…" />
        </div>
      ) : tab === "events" ? (
        filteredEvents.length === 0 ? (
          <EmptyState title="No pending event requests" sub="All submitted events have been reviewed." />
        ) : (
          <div className="space-y-3">
            {filteredEvents.map((ev) => (
              <div
                key={ev.id}
                className="rounded-3xl border border-[#DFD7C4] dark:border-white/12 bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm"
              >
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-amber-100 text-amber-900 px-2.5 py-0.5 text-[10px] font-extrabold">
                    Pending Approval
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {ev.attendeeCount ?? 0} attendees
                  </span>
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-foreground">{ev.name}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {ev.organiser?.name ? `${ev.organiser.name} · ` : ""}
                    {ev.organiser?.organisation}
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
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyId === ev.id}
                    onClick={() => approveEvent(ev)}
                    className="col-span-2 rounded-2xl bg-[#0D9488] py-3 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
                  >
                    {busyId === ev.id ? "Approving…" : "Accept & Generate QR"}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === ev.id}
                    onClick={() => {
                      setRejectModal({ kind: "event", id: ev.id, title: ev.name });
                      setRejectReason("");
                    }}
                    className="rounded-2xl border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-white py-3 text-xs font-extrabold text-rose-700"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : tab === "organisers" ? (
        filteredOrgs.length === 0 ? (
          <EmptyState title="No pending organiser applications" sub="New organiser sign-up requests will appear here." />
        ) : (
          <div className="space-y-3">
            {filteredOrgs.map((app) => {
              const orgName = app.organisationName || app.organisation || "Organisation";
              return (
                <div
                  key={app.id}
                  className="rounded-3xl border border-[#DFD7C4] dark:border-white/12 bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-amber-100 text-amber-900 px-2.5 py-0.5 text-[10px] font-extrabold">
                      Organiser Application
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {new Date(app.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold text-foreground">{orgName}</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {app.contactName || app.user?.fullName} · {app.contactEmail}
                      {app.contactMobile ? ` · ${app.contactMobile}` : ""}
                    </p>
                    {app.notes && (
                      <p className="mt-1.5 text-xs text-foreground/85">{app.notes}</p>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busyId === app.id}
                      onClick={() => approveOrgApp(app)}
                      className="col-span-2 rounded-2xl bg-[#0D9488] py-3 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
                    >
                      {busyId === app.id ? "Approving…" : "Approve Organiser ✓"}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === app.id}
                      onClick={() => {
                        setRejectModal({ kind: "organiser", id: app.id, title: orgName });
                        setRejectReason("");
                      }}
                      className="rounded-2xl border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-white py-3 text-xs font-extrabold text-rose-700"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : tab === "deletions" ? (
        filteredDeletions.length === 0 ? (
          <EmptyState title="No pending deletion requests" sub="DPDP right-to-erasure requests appear here." />
        ) : (
          <div className="space-y-3">
            {filteredDeletions.map((d) => (
              <div
                key={d.id}
                className="rounded-3xl border border-[#DFD7C4] dark:border-white/12 bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-rose-100 text-rose-800 px-2.5 py-0.5 text-[10px] font-extrabold">
                    DPDP Deletion Request
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {new Date(d.requestedAt).toLocaleDateString()}
                  </span>
                </div>
                <div>
                  <p className="text-sm font-extrabold text-foreground">{d.requesterEmail}</p>
                  {d.event?.name && (
                    <p className="text-xs text-muted-foreground">Event: {d.event.name}</p>
                  )}
                  {d.reason && (
                    <p className="mt-1.5 rounded-xl bg-muted/40 p-2.5 text-xs text-foreground/85 whitespace-pre-wrap">
                      {d.reason}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busyId === d.id}
                    onClick={() => approveDeletion(d)}
                    className="rounded-2xl bg-rose-600 py-2.5 text-xs font-extrabold text-white disabled:opacity-50"
                  >
                    Approve &amp; Erase Data
                  </button>
                  <button
                    type="button"
                    disabled={busyId === d.id}
                    onClick={() => {
                      setRejectModal({ kind: "deletion", id: d.id, title: d.requesterEmail });
                      setRejectReason("");
                    }}
                    className="rounded-2xl border border-border py-2.5 text-xs font-bold text-foreground"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredTickets.length === 0 ? (
        <EmptyState title="No support tickets" sub="Organiser & user complaints/tickets will appear here." />
      ) : (
        <div className="space-y-3">
          {filteredTickets.map((t) => (
            <div
              key={t.id}
              className="rounded-3xl border border-[#DFD7C4] dark:border-white/12 bg-white dark:bg-[#0D1829] p-4 space-y-2.5 shadow-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-sky-100 text-sky-900 px-2.5 py-0.5 text-[10px] font-extrabold">
                  {t.status} · {t.priority}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {new Date(t.createdAt).toLocaleDateString()}
                </span>
              </div>
              <h2 className="text-sm font-extrabold text-foreground">{t.subject}</h2>
              <p className="text-xs text-muted-foreground">{t.description}</p>
              {t.organiser && (
                <p className="text-[11px] text-muted-foreground">
                  {t.organiser.name} · {t.organiser.organisation}
                </p>
              )}
              {t.status !== "RESOLVED" && t.status !== "CLOSED" && (
                <div className="flex gap-2 pt-1">
                  {t.status === "OPEN" && (
                    <button
                      type="button"
                      disabled={busyId === t.id}
                      onClick={() => updateTicketStatus(t.id, "IN_PROGRESS")}
                      className="rounded-xl border border-border px-3 py-1.5 text-xs font-bold text-foreground"
                    >
                      Mark In Progress
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === t.id}
                    onClick={() => updateTicketStatus(t.id, "RESOLVED")}
                    className="rounded-xl bg-[#0D9488] px-3.5 py-1.5 text-xs font-extrabold text-white"
                  >
                    Resolve Ticket ✓
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-foreground">
              Reject {rejectModal.title}?
            </h3>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Enter reason for rejection…"
              className="w-full rounded-xl border border-border bg-muted/30 p-3 text-xs text-foreground"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal(null)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-bold text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === rejectModal.id}
                onClick={confirmReject}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}

      <EventQrShareSheet
        event={qrEvent}
        headline="Approved · Event QR Ready"
        onClose={() => setQrEvent(null)}
      />
    </div>
  );
}

function EmptyState({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-8 text-center space-y-1">
      <p className="text-sm font-extrabold text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

export default function AdminRequestsPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-xs text-muted-foreground">Loading…</div>}>
      <AdminRequestsContent />
    </Suspense>
  );
}
