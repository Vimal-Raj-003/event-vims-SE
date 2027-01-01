"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { apiClient } from "@/lib/api-client";
import { InviteAttendeeModal } from "@/components/organiser/InviteAttendeeModal";
import { BulkImportAttendeesModal } from "@/components/organiser/BulkImportAttendeesModal";
import { getRoleVisuals, type AttendeeRole } from "@/lib/role-utils";
import { showToast } from "@/hooks/use-toast";

interface Attendee {
  id: string;
  firstName: string;
  lastName: string;
  fullName?: string;
  email: string;
  phone: string;
  designation: string;
  company: string;
  businessType?: string;
  industry: string;
  city: string;
  registeredAt: string;
  profileCompleted?: boolean;
  isPaused?: boolean;
  role?: AttendeeRole;
}

export default function AttendeesPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const [attendees, setAttendees] = useState<Attendee[]>([]);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "checked_in" | "pre_registered">("all");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [eventName, setEventName] = useState<string>("Event Members");

  const fetchAttendees = useCallback(async () => {
    setLoading(true);
    try {
      // Primary: Rust organiser members endpoint (includes profileCompleted check-in status)
      const { data } = await apiClient.get<{
        data?: Array<{
          id: string;
          fullName?: string;
          firstName?: string;
          lastName?: string;
          email: string;
          phone: string;
          designation: string;
          company: string;
          industry: string;
          city: string;
          registeredAt: string;
          profileCompleted?: boolean;
          role?: AttendeeRole;
        }>;
      }>(`/organiser/events/${eventId}/members`);

      const list = (data?.data ?? []).map((m) => {
        const parts = (m.fullName ?? "").trim().split(/\s+/).filter(Boolean);
        return {
          id: m.id,
          firstName: m.firstName ?? parts[0] ?? "Member",
          lastName: m.lastName ?? parts.slice(1).join(" "),
          fullName: m.fullName,
          email: m.email,
          phone: m.phone,
          designation: m.designation,
          company: m.company,
          industry: m.industry,
          city: m.city,
          registeredAt: m.registeredAt,
          profileCompleted: Boolean(m.profileCompleted),
          role: m.role,
        };
      });
      setAttendees(list);
    } catch {
      try {
        const { data } = await apiClient.get<{ data: Attendee[] }>(
          `/events/${eventId}/attendees?page=1&pageSize=200`,
        );
        setAttendees(data?.data ?? []);
      } catch {
        setAttendees([]);
      }
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    fetchAttendees();
  }, [fetchAttendees]);

  useEffect(() => {
    if (!eventId) return;
    apiClient
      .get<{ name?: string; data?: { name?: string } }>(`/events/${eventId}`)
      .then(({ data }) => {
        const name = data?.name ?? data?.data?.name;
        if (name) setEventName(name);
      })
      .catch(() => {});
  }, [eventId]);

  const checkedInCount = useMemo(
    () => attendees.filter((a) => Boolean(a.profileCompleted)).length,
    [attendees],
  );
  const preRegisteredCount = attendees.length - checkedInCount;

  const visibleAttendees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attendees.filter((a) => {
      if (filterMode === "checked_in" && !a.profileCompleted) return false;
      if (filterMode === "pre_registered" && a.profileCompleted) return false;
      if (!q) return true;
      return (
        `${a.firstName} ${a.lastName}`.toLowerCase().includes(q) ||
        (a.email || "").toLowerCase().includes(q) ||
        (a.company || "").toLowerCase().includes(q) ||
        (a.phone || "").toLowerCase().includes(q)
      );
    });
  }, [attendees, search, filterMode]);

  async function handleToggleCheckIn(att: Attendee) {
    if (togglingId) return;
    const nextState = !att.profileCompleted;
    setTogglingId(att.id);
    // Optimistic update
    setAttendees((prev) =>
      prev.map((item) => (item.id === att.id ? { ...item, profileCompleted: nextState } : item)),
    );
    try {
      await apiClient.patch(`/organiser/events/${eventId}/members/${att.id}/checkin`, {
        checkedIn: nextState,
      });
      showToast(
        nextState
          ? `${att.firstName} marked as Checked-In`
          : `${att.firstName} marked as Pre-Registered`,
      );
    } catch {
      // Revert on failure
      setAttendees((prev) =>
        prev.map((item) => (item.id === att.id ? { ...item, profileCompleted: !nextState } : item)),
      );
      showToast("Could not update check-in status");
    } finally {
      setTogglingId(null);
    }
  }

  async function handleExportExcel() {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await apiClient.get(`/events/${eventId}/export`, { responseType: "blob" });
      const blob = new Blob([res.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${eventName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-attendees.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Exported attendees to Excel (.xlsx)");
    } catch {
      showToast("Export failed");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold text-foreground tracking-tight truncate">
            {eventName}
          </h1>
          <p className="text-xs text-muted-foreground">
            {attendees.length} total · {checkedInCount} checked in · {preRegisteredCount} pre-registered
          </p>
        </div>
        <Link
          href={`/events/${eventId}`}
          className="shrink-0 rounded-xl border border-[#DFD7C4] dark:border-white/15 px-3 py-1.5 text-xs font-bold text-foreground"
        >
          Overview
        </Link>
      </div>

      {/* Action Buttons: Pre-Register, Bulk Upload Excel/CSV, Export */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => setInviteOpen(true)}
          className="rounded-2xl bg-[#0D9488] py-2.5 px-2 text-xs font-extrabold text-white"
        >
          + Add Member
        </button>
        <button
          type="button"
          onClick={() => setBulkOpen(true)}
          className="rounded-2xl border border-[#0D9488]/40 bg-[#0D9488]/10 py-2.5 px-2 text-xs font-extrabold text-[#0D9488] dark:text-[#5EEAD4]"
        >
          Bulk Excel/CSV
        </button>
        <button
          type="button"
          onClick={handleExportExcel}
          disabled={exporting || attendees.length === 0}
          className="rounded-2xl bg-[#0E1F3D] py-2.5 px-2 text-xs font-extrabold text-[#F7F4EE] disabled:opacity-50"
        >
          {exporting ? "Exporting…" : "Export .xlsx"}
        </button>
      </div>

      {/* Check-In Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => setFilterMode("all")}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
            filterMode === "all"
              ? "bg-[#0E1F3D] text-[#F7F4EE]"
              : "bg-white dark:bg-white/5 border border-[#DFD7C4] dark:border-white/10 text-muted-foreground"
          }`}
        >
          All ({attendees.length})
        </button>
        <button
          type="button"
          onClick={() => setFilterMode("checked_in")}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
            filterMode === "checked_in"
              ? "bg-emerald-600 text-white"
              : "bg-white dark:bg-white/5 border border-[#DFD7C4] dark:border-white/10 text-muted-foreground"
          }`}
        >
          Checked-In ({checkedInCount})
        </button>
        <button
          type="button"
          onClick={() => setFilterMode("pre_registered")}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
            filterMode === "pre_registered"
              ? "bg-amber-600 text-white"
              : "bg-white dark:bg-white/5 border border-[#DFD7C4] dark:border-white/10 text-muted-foreground"
          }`}
        >
          Pre-Registered ({preRegisteredCount})
        </button>
      </div>

      <input
        type="search"
        placeholder="Search name, company, email, phone…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-2.5 text-sm text-foreground focus:border-[#0D9488] focus:outline-none"
      />

      {loading ? (
        <div className="py-12 text-center text-xs text-muted-foreground">Loading attendees…</div>
      ) : visibleAttendees.length === 0 ? (
        <div className="rounded-3xl ios-glass p-8 text-center text-xs text-muted-foreground">
          No matching attendees yet
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleAttendees.map((a) => {
            const roleVisual = a.role ? getRoleVisuals(a.role) : null;
            const isCheckedIn = Boolean(a.profileCompleted);
            return (
              <div key={a.id} className="rounded-2xl ios-glass p-3.5 space-y-2">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0E1F3D] text-xs font-bold text-[#E6DEC8]">
                    {a.firstName?.[0] ?? "M"}
                    {a.lastName?.[0] ?? ""}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-sm font-bold text-foreground truncate">
                        {a.firstName} {a.lastName}
                      </p>
                      {roleVisual && (
                        <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold ${roleVisual.chipClass}`}>
                          {roleVisual.label}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {a.designation || "Attendee"} · {a.company || "Independent"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={togglingId === a.id}
                    onClick={() => handleToggleCheckIn(a)}
                    title={isCheckedIn ? "Click to mark Pre-Registered" : "Click to mark Checked-In"}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold transition-colors disabled:opacity-50 ${
                      isCheckedIn
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35"
                        : "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35"
                    }`}
                  >
                    {isCheckedIn ? "✓ Checked-In" : "Pre-Reg · Tap"}
                  </button>
                </div>
                <div className="flex items-center justify-between pt-1 text-[11px] text-muted-foreground border-t border-border/40">
                  <span className="truncate">{a.email}</span>
                  <span className="shrink-0">{a.phone || a.city || ""}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {inviteOpen && (
        <InviteAttendeeModal
          eventId={eventId}
          eventName={eventName}
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          onInvited={fetchAttendees}
        />
      )}

      <BulkImportAttendeesModal
        eventId={eventId}
        eventName={eventName}
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        onImported={fetchAttendees}
      />
    </div>
  );
}
