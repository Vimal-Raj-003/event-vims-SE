"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { toPng } from "html-to-image";
import { apiClient } from "@/lib/api-client";
import { subscribeLiveEvents } from "@/lib/live-stream";
import { getPublicAppOrigin } from "@/lib/public-origin";
import { LinkLoader } from "@/components/LinkLoader";
import { showToast } from "@/hooks/use-toast";

interface EventData {
  id: string;
  name: string;
  status: string;
  rejectionReason?: string | null;
  startAt: string;
  endAt: string;
  venue: string;
  slug: string;
  shortHash: string;
  description: string;
  expectedCount?: number;
}

interface EventStats {
  attendeeCount: number;
  registeredCount?: number;
  joinedCount?: number;
  connectionsSent: number;
  connectionsAccepted: number;
  acceptanceRate: number;
}

interface MemberItem {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  designation: string;
  company: string;
  businessType?: string;
  industry: string;
  city: string;
  role?: string;
}

export default function OrganiserEventDetailPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const qrCardRef = useRef<HTMLDivElement | null>(null);

  const [event, setEvent] = useState<EventData | null>(null);
  const [stats, setStats] = useState<EventStats | null>(null);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [selectedIndustry, setSelectedIndustry] = useState("All");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [showQrPanel, setShowQrPanel] = useState(false);
  const [qrKind, setQrKind] = useState<"checkin" | "invite">("checkin");
  const [downloadingQr, setDownloadingQr] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [addingMember, setAddingMember] = useState(false);
  const [newMember, setNewMember] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    company: "",
    designation: "",
    industry: "SaaS",
  });

  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [evtRes, statsRes, memRes] = await Promise.allSettled([
        apiClient.get<EventData>(`/events/${eventId}`),
        apiClient.get<EventStats>(`/events/${eventId}/stats`),
        apiClient.get<{ data?: MemberItem[] } | MemberItem[]>(
          `/events/${eventId}/attendees?page=1&pageSize=100`,
        ),
      ]);

      if (evtRes.status === "fulfilled") setEvent(evtRes.value.data);
      if (statsRes.status === "fulfilled") setStats(statsRes.value.data);
      if (memRes.status === "fulfilled") {
        const raw = memRes.value.data;
        const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
        setMembers(list);
      }
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    load();
    return subscribeLiveEvents({
      onEventApproved: (p) => {
        if (!p?.eventId || p.eventId === eventId) {
          showToast("Admin approved your event! Event QR is now unlocked.");
          load();
        }
      },
      onEventRejected: (p) => {
        if (!p?.eventId || p.eventId === eventId) {
          showToast("Admin rejected this event request.");
          load();
        }
      },
    });
  }, [load, eventId]);

  const industries = useMemo(
    () => ["All", ...Array.from(new Set(members.map((m) => m.industry).filter(Boolean)))],
    [members],
  );

  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      if (selectedIndustry !== "All" && m.industry !== selectedIndustry) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          `${m.firstName} ${m.lastName}`.toLowerCase().includes(q) ||
          (m.company ?? "").toLowerCase().includes(q) ||
          (m.designation ?? "").toLowerCase().includes(q) ||
          (m.email ?? "").toLowerCase().includes(q) ||
          (m.phone ?? "").toLowerCase().includes(q) ||
          (m.industry ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [members, selectedIndustry, search]);

  const origin = getPublicAppOrigin();
  const slugOrId = event?.slug || eventId;
  const checkinQrUrl = `${origin}/e/${slugOrId}`;
  const inviteQrUrl = `${origin}/invite/${slugOrId}`;
  const activeQrUrl = qrKind === "checkin" ? checkinQrUrl : inviteQrUrl;

  async function handleExportExcel() {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await apiClient.get(`/events/${eventId}/export`, {
        responseType: "blob",
      });
      const blob = new Blob([res.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(event?.name ?? "event").replace(/[^a-zA-Z0-9 -]/g, "")}-export.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Excel exported (.xlsx)!");
    } catch {
      showToast("Export failed");
    } finally {
      setExporting(false);
    }
  }

  async function handleDownloadTemplate() {
    try {
      const res = await apiClient.get(`/events/${eventId}/attendees/import-template`, {
        responseType: "blob",
      });
      const blob = new Blob([res.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "vims-attendees-import-template.xlsx";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Import template downloaded (.xlsx)");
    } catch {
      showToast("Could not download template");
    }
  }

  async function handleBulkUpload(file: File) {
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const { data } = await apiClient.post<{
        imported?: number;
        created?: number;
        skipped?: number;
      }>(`/events/${eventId}/attendees/import`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const added = data?.imported ?? data?.created;
      showToast(
        typeof added === "number"
          ? `Imported ${added} pre-registered member${added === 1 ? "" : "s"}!`
          : "Pre-registered members imported from Excel!",
      );
      await load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Excel import failed — download & use our .xlsx template");
    } finally {
      setImporting(false);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (!newMember.firstName.trim() || !newMember.email.trim() || addingMember) return;
    setAddingMember(true);
    try {
      await apiClient.post(`/events/${eventId}/invite-attendee`, {
        firstName: newMember.firstName.trim(),
        lastName: newMember.lastName.trim() || undefined,
        email: newMember.email.trim(),
        phone: newMember.phone.trim() || undefined,
        company: newMember.company.trim() || undefined,
        designation: newMember.designation.trim() || undefined,
        industry: newMember.industry.trim() || undefined,
      });
      showToast(`${newMember.firstName.trim()} pre-registered! Ready for Event QR OTP check-in.`);
      setNewMember({
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        company: "",
        designation: "",
        industry: "SaaS",
      });
      setShowAddForm(false);
      await load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not add member");
    } finally {
      setAddingMember(false);
    }
  }

  async function handleSubmitForApproval() {
    setPublishing(true);
    try {
      await apiClient.post(`/events/${eventId}/submit-approval`);
      showToast("Event request sent to Super Admin for approval!");
      await load();
    } catch {
      showToast("Could not submit event for approval");
    } finally {
      setPublishing(false);
    }
  }

  function handleCopy(url: string, label: string) {
    navigator.clipboard?.writeText(url).catch(() => {});
    showToast(`${label} copied`);
  }

  async function handleDownloadQrPng() {
    if (!qrCardRef.current || downloadingQr || !event) return;
    setDownloadingQr(true);
    try {
      const dataUrl = await toPng(qrCardRef.current, { pixelRatio: 3, cacheBust: true });
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `${event.name.replace(/[^a-zA-Z0-9-]+/g, "-").toLowerCase()}-${qrKind}-qr.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast("QR PNG downloaded!");
    } catch {
      showToast("Download failed");
    } finally {
      setDownloadingQr(false);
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
    return (
      <div className="rounded-3xl ios-glass p-8 text-center space-y-3">
        <p className="text-sm font-bold text-foreground">Event not found</p>
        <Link href="/events" className="inline-flex rounded-xl bg-[#0E1F3D] px-4 py-2 text-xs font-bold text-white">
          Back to Events
        </Link>
      </div>
    );
  }

  const dateLabel = new Date(event.startAt).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  return (
    <div className="space-y-4 pb-6">
      {/* Event Hero Card */}
      <div className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-5 text-white shadow-xl space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                event.status === "PUBLISHED"
                  ? "bg-emerald-400 animate-pulse"
                  : event.status === "REJECTED"
                    ? "bg-rose-400"
                    : "bg-amber-400 animate-pulse"
              }`}
            />
            {event.status === "PUBLISHED"
              ? "Live Event"
              : event.status === "PENDING_APPROVAL"
                ? "Pending Admin Approval"
                : event.status}
          </span>
          {(event.status === "DRAFT" || event.status === "REJECTED") && (
            <button
              type="button"
              onClick={handleSubmitForApproval}
              disabled={publishing}
              className="rounded-xl bg-[#D4B483] px-3 py-1 text-[11px] font-extrabold text-[#0A1628]"
            >
              {publishing ? "Sending…" : "Send to Admin"}
            </button>
          )}
          {event.status === "PENDING_APPROVAL" && (
            <button
              type="button"
              onClick={() => load()}
              className="rounded-xl bg-white/15 px-3 py-1 text-[11px] font-bold text-white"
            >
              Refresh Status
            </button>
          )}
        </div>

        <div>
          <h1 className="text-xl font-extrabold tracking-tight leading-snug">{event.name}</h1>
          <p className="mt-1 text-xs text-slate-300">
            {event.venue} · {dateLabel}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1 text-center">
          <div className="rounded-2xl bg-white/10 border border-white/10 py-2.5">
            <p className="text-lg font-extrabold tabular-nums">
              {stats?.registeredCount ?? stats?.attendeeCount ?? members.length}
            </p>
            <p className="text-[10px] text-slate-300">Registered</p>
          </div>
          <div className="rounded-2xl bg-white/10 border border-white/10 py-2.5">
            <p className="text-lg font-extrabold text-[#5EEAD4] tabular-nums">
              {stats?.joinedCount ?? 0}
            </p>
            <p className="text-[10px] text-slate-300">Checked In</p>
          </div>
          <div className="rounded-2xl bg-white/10 border border-white/10 py-2.5">
            <p className="text-lg font-extrabold text-[#E6DEC8] tabular-nums">
              {stats?.connectionsAccepted ?? 0}
            </p>
            <p className="text-[10px] text-slate-300">Connected</p>
          </div>
        </div>
      </div>

      {/* Pending / Rejected Notice Banner */}
      {event.status === "PENDING_APPROVAL" && (
        <div className="rounded-2xl border border-amber-300/60 dark:border-amber-500/30 bg-amber-50/80 dark:bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <p className="font-bold">Awaiting Super Admin Approval</p>
          <p className="mt-0.5 opacity-90">
            This event will go live and Event QR will unlock as soon as the Super Admin accepts your request.
          </p>
        </div>
      )}
      {event.status === "REJECTED" && (
        <div className="rounded-2xl border border-rose-300/60 dark:border-rose-500/30 bg-rose-50/80 dark:bg-rose-500/10 px-4 py-3 text-xs text-rose-900 dark:text-rose-200">
          <p className="font-bold">Event Request Rejected by Admin</p>
          <p className="mt-0.5 opacity-90">{event.rejectionReason || "Please review and resubmit."}</p>
        </div>
      )}

      {/* Primary Action Strip: Event QR, Invite Studio, Export, Pre-Register */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            if (event.status !== "PUBLISHED") {
              showToast("Event QR unlocks once Super Admin approves this event.");
              return;
            }
            setShowQrPanel((v) => !v);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-2xl py-3 text-xs font-extrabold shadow-sm ${
            event.status === "PUBLISHED"
              ? "bg-[#0D9488] text-white"
              : "bg-muted text-muted-foreground cursor-not-allowed"
          }`}
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5z" />
          </svg>
          {event.status !== "PUBLISHED"
            ? "QR Locked (Pending)"
            : showQrPanel
              ? "Hide Event QR"
              : "Event QR Code"}
        </button>

        <button
          type="button"
          onClick={handleExportExcel}
          disabled={exporting}
          className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#0E1F3D] py-3 text-xs font-extrabold text-[#F7F4EE] shadow-sm disabled:opacity-50"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
          </svg>
          {exporting ? "Exporting…" : "Export (.xlsx)"}
        </button>

        <Link
          href={`/invitations?eventId=${encodeURIComponent(event.id)}`}
          className="flex items-center justify-center gap-1.5 rounded-2xl border border-[#D4B483]/60 bg-white dark:bg-[#14223A] py-2.5 text-xs font-bold text-foreground"
        >
          Design Invite
        </Link>

        <button
          type="button"
          onClick={() => handleCopy(`${origin}/events/${eventId}`, "Organiser event link")}
          className="flex items-center justify-center gap-1.5 rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#14223A] py-2.5 text-xs font-bold text-foreground"
        >
          Copy Organiser Link
        </button>
      </div>

      {/* Expandable Event QR Panel (Check-In QR vs Invite Poster QR) */}
      {showQrPanel && (
        <div className="rounded-3xl ios-glass p-4 space-y-3">
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#EFE9DC] dark:bg-white/10 p-1">
            <button
              type="button"
              onClick={() => setQrKind("checkin")}
              className={`rounded-xl py-2 text-xs font-bold transition-all ${
                qrKind === "checkin"
                  ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                  : "text-foreground/70"
              }`}
            >
              Venue Check-In QR
            </button>
            <button
              type="button"
              onClick={() => setQrKind("invite")}
              className={`rounded-xl py-2 text-xs font-bold transition-all ${
                qrKind === "invite"
                  ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                  : "text-foreground/70"
              }`}
            >
              Invite Details QR
            </button>
          </div>

          <div
            ref={qrCardRef}
            className="rounded-2xl bg-[#071022] border border-[#D4B483]/30 p-5 text-center text-white space-y-2.5"
          >
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D4B483]">
              {qrKind === "checkin" ? "Direct Event Check-In QR" : "Event Invitation QR"}
            </p>
            <p className="text-base font-extrabold leading-tight">{event.name}</p>
            <div className="mx-auto inline-flex rounded-2xl bg-white p-3 shadow-lg">
              <QRCodeSVG
                value={activeQrUrl}
                size={164}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#0A1628"
              />
            </div>
            <p className="text-[11px] text-slate-300">
              {event.venue} · {dateLabel}
            </p>
            <p className="text-[10px] text-[#5EEAD4]">
              {qrKind === "checkin"
                ? "Scan → Checks registered vs walk-in → OTP & Connect"
                : "Scan → Full Event Details → Join as Attendee"}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                handleCopy(activeQrUrl, qrKind === "checkin" ? "Check-In QR link" : "Invite QR link")
              }
              className="rounded-xl bg-[#0E1F3D] py-2.5 text-xs font-bold text-[#F7F4EE]"
            >
              Copy QR Link
            </button>
            <button
              type="button"
              onClick={handleDownloadQrPng}
              disabled={downloadingQr}
              className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] py-2.5 text-xs font-bold text-foreground"
            >
              {downloadingQr ? "Saving…" : "Download PNG"}
            </button>
          </div>
        </div>
      )}

      {/* Pre-Register Attendees Strip (Interlinked directly with Attendee Event QR Check-In!) */}
      <div className="rounded-3xl ios-glass p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
              Pre-Registered Guest List
            </h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Added or uploaded guests verify instantly via OTP on QR scan.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="shrink-0 rounded-xl bg-[#0E1F3D] px-3 py-1.5 text-[11px] font-bold text-[#F7F4EE]"
          >
            {showAddForm ? "Close" : "+ Add"}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => uploadInputRef.current?.click()}
            disabled={importing}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[#0D9488]/12 border border-[#0D9488]/30 py-2.5 text-xs font-bold text-[#0D9488] dark:text-[#5EEAD4] disabled:opacity-50"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
            </svg>
            {importing ? "Uploading…" : "Upload Excel (.xlsx)"}
          </button>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 py-2.5 text-xs font-bold text-foreground"
          >
            Sample Template
          </button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddMember}
            className="pt-2 border-t border-border/60 space-y-2.5"
          >
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                placeholder="First Name *"
                value={newMember.firstName}
                onChange={(e) => setNewMember({ ...newMember, firstName: e.target.value })}
                className="rounded-xl border border-border bg-white dark:bg-[#08101E] px-3 py-2 text-xs"
              />
              <input
                type="text"
                placeholder="Last Name"
                value={newMember.lastName}
                onChange={(e) => setNewMember({ ...newMember, lastName: e.target.value })}
                className="rounded-xl border border-border bg-white dark:bg-[#08101E] px-3 py-2 text-xs"
              />
              <input
                type="email"
                required
                placeholder="Email *"
                value={newMember.email}
                onChange={(e) => setNewMember({ ...newMember, email: e.target.value })}
                className="rounded-xl border border-border bg-white dark:bg-[#08101E] px-3 py-2 text-xs"
              />
              <input
                type="tel"
                placeholder="Mobile Number"
                value={newMember.phone}
                onChange={(e) => setNewMember({ ...newMember, phone: e.target.value })}
                className="rounded-xl border border-border bg-white dark:bg-[#08101E] px-3 py-2 text-xs"
              />
              <input
                type="text"
                placeholder="Company"
                value={newMember.company}
                onChange={(e) => setNewMember({ ...newMember, company: e.target.value })}
                className="rounded-xl border border-border bg-white dark:bg-[#08101E] px-3 py-2 text-xs"
              />
              <input
                type="text"
                placeholder="Designation"
                value={newMember.designation}
                onChange={(e) => setNewMember({ ...newMember, designation: e.target.value })}
                className="rounded-xl border border-border bg-white dark:bg-[#08101E] px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={addingMember}
              className="w-full rounded-xl bg-[#0E1F3D] py-2.5 text-xs font-extrabold text-[#F7F4EE] disabled:opacity-50"
            >
              {addingMember ? "Adding Member…" : "Pre-Register Member"}
            </button>
          </form>
        )}
      </div>

      <input
        ref={uploadInputRef}
        type="file"
        accept=".xlsx"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            handleBulkUpload(f);
            e.target.value = "";
          }
        }}
      />

      {/* All Event Members Details */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-foreground">
            Registered Members ({filteredMembers.length})
          </h2>
          <Link href="/notifications" className="text-xs font-bold text-[#0D9488]">
            Send Alert →
          </Link>
        </div>

        <input
          type="text"
          placeholder="Search name, company, email, phone…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-2.5 text-sm text-foreground focus:border-[#0D9488] focus:outline-none"
        />

        {industries.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {industries.map((ind) => (
              <button
                key={ind}
                type="button"
                onClick={() => setSelectedIndustry(ind)}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
                  selectedIndustry === ind
                    ? "bg-[#0E1F3D] text-[#E6DEC8]"
                    : "bg-[#EFE9DC] dark:bg-white/10 text-[#0E1F3D]/75 dark:text-slate-300"
                }`}
              >
                {ind}
              </button>
            ))}
          </div>
        )}

        {filteredMembers.length === 0 ? (
          <div className="rounded-3xl ios-glass p-8 text-center text-xs text-muted-foreground">
            No registered members yet
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredMembers.map((m) => {
              const isOpen = expandedId === m.id;
              return (
                <div
                  key={m.id}
                  className="rounded-2xl ios-glass overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : m.id)}
                    className="flex w-full items-center gap-3 p-3.5 text-left"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0E1F3D] text-xs font-bold text-[#E6DEC8]">
                      {m.firstName?.[0] ?? "M"}
                      {m.lastName?.[0] ?? ""}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-foreground truncate">
                        {m.firstName} {m.lastName}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {m.designation || "Pre-registered"} · {m.company || "Independent"}
                      </p>
                    </div>
                    {m.industry && (
                      <span className="shrink-0 rounded-full bg-[#0D9488]/10 px-2 py-0.5 text-[10px] font-bold text-[#0D9488]">
                        {m.industry}
                      </span>
                    )}
                  </button>

                  {isOpen && (
                    <div className="border-t border-border/60 px-3.5 pb-3.5 pt-2.5 space-y-2 text-xs">
                      <div className="grid grid-cols-1 gap-1 text-muted-foreground">
                        <p><span className="font-bold text-foreground">Email:</span> {m.email}</p>
                        {m.phone && <p><span className="font-bold text-foreground">Phone:</span> {m.phone}</p>}
                        {m.city && <p><span className="font-bold text-foreground">City:</span> {m.city}</p>}
                        {m.businessType && (
                          <p><span className="font-bold text-foreground">Business:</span> {m.businessType}</p>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {m.phone && (
                          <a
                            href={`tel:${m.phone}`}
                            className="rounded-xl bg-[#0E1F3D] py-2 text-center text-xs font-bold text-[#F7F4EE]"
                          >
                            Call
                          </a>
                        )}
                        <a
                          href={`mailto:${m.email}`}
                          className="rounded-xl border border-[#DFD7C4] bg-[#F7F4EE] dark:bg-white/10 py-2 text-center text-xs font-bold text-foreground"
                        >
                          Email
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
