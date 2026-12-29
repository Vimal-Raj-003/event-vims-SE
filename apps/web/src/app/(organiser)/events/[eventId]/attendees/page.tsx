"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { apiClient } from "@/lib/api-client";
import { InviteAttendeeModal } from "@/components/organiser/InviteAttendeeModal";
import { getRoleVisuals, type AttendeeRole } from "@/lib/role-utils";
import { showToast } from "@/hooks/use-toast";

interface Attendee {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  designation: string;
  company: string;
  businessType: string;
  industry: string;
  city: string;
  registeredAt: string;
  isPaused?: boolean;
  role?: AttendeeRole;
}

interface Meta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export default function AttendeesPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const [attendees, setAttendees] = useState<Attendee[]>([]);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [eventName, setEventName] = useState<string>("Event Members");

  const fetchAttendees = useCallback(
    async (q: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ page: "1", pageSize: "100" });
        if (q.trim()) params.set("search", q.trim());
        const { data } = await apiClient.get<{ data: Attendee[]; meta: Meta }>(
          `/events/${eventId}/attendees?${params}`,
        );
        setAttendees(data?.data ?? []);
        setMeta(data?.meta ?? null);
      } catch {
        setAttendees([]);
        setMeta(null);
      } finally {
        setLoading(false);
      }
    },
    [eventId],
  );

  useEffect(() => {
    const t = setTimeout(() => fetchAttendees(search), 250);
    return () => clearTimeout(t);
  }, [search, fetchAttendees]);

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
            {meta?.total ?? attendees.length} registered members
          </p>
        </div>
        <Link
          href={`/events/${eventId}`}
          className="shrink-0 rounded-xl border border-[#DFD7C4] dark:border-white/15 px-3 py-1.5 text-xs font-bold text-foreground"
        >
          Overview
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleExportExcel}
          disabled={exporting || attendees.length === 0}
          className="rounded-2xl bg-[#0E1F3D] py-2.5 text-xs font-extrabold text-[#F7F4EE] disabled:opacity-50"
        >
          {exporting ? "Exporting…" : "Export Excel (.xlsx)"}
        </button>
        <button
          type="button"
          onClick={() => setInviteOpen(true)}
          className="rounded-2xl bg-[#0D9488] py-2.5 text-xs font-extrabold text-white"
        >
          + Pre-Register
        </button>
      </div>

      <input
        type="search"
        placeholder="Search name, company, email…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-2.5 text-sm text-foreground focus:border-[#0D9488] focus:outline-none"
      />

      {loading ? (
        <div className="py-12 text-center text-xs text-muted-foreground">Loading attendees…</div>
      ) : attendees.length === 0 ? (
        <div className="rounded-3xl ios-glass p-8 text-center text-xs text-muted-foreground">
          No registered attendees yet
        </div>
      ) : (
        <div className="space-y-2.5">
          {attendees.map((a) => {
            const roleVisual = a.role ? getRoleVisuals(a.role) : null;
            return (
              <div key={a.id} className="rounded-2xl ios-glass p-3.5 space-y-1.5">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0E1F3D] text-xs font-bold text-[#E6DEC8]">
                    {a.firstName?.[0] ?? "M"}
                    {a.lastName?.[0] ?? ""}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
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
                  {a.industry && (
                    <span className="shrink-0 rounded-full bg-[#0D9488]/10 px-2 py-0.5 text-[10px] font-bold text-[#0D9488]">
                      {a.industry}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between pt-1 text-[11px] text-muted-foreground">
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
          onInvited={() => fetchAttendees(search)}
        />
      )}
    </div>
  );
}
