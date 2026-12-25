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
  isPaused: boolean;
  role: AttendeeRole;
  isFresh?: boolean;
}

interface Meta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const DEMO_ATTENDEES: Attendee[] = [
  {
    id: "att-1",
    firstName: "Arjun",
    lastName: "Mehta",
    email: "arjun.mehta@cloudscale.in",
    phone: "+91 98450 11223",
    designation: "VP of Engineering",
    company: "CloudScale India",
    businessType: "Business",
    industry: "Software",
    city: "Bengaluru",
    registeredAt: "2026-12-24T09:15:00Z",
    isPaused: false,
    role: "KEY_SPEAKER",
  },
  {
    id: "att-2",
    firstName: "Priya",
    lastName: "Nair",
    email: "priya@finbridgelabs.com",
    phone: "+91 98801 44556",
    designation: "Co-Founder & CEO",
    company: "FinBridge Labs",
    businessType: "Business",
    industry: "FinTech",
    city: "Bengaluru",
    registeredAt: "2026-12-24T09:42:00Z",
    isPaused: false,
    role: "KEY_ORGANIZER",
  },
  {
    id: "att-3",
    firstName: "Sneha",
    lastName: "Venkatesh",
    email: "sneha.v@nexamanufacturing.in",
    phone: "+91 97909 33210",
    designation: "Enterprise Partnerships",
    company: "Nexa Manufacturing",
    businessType: "Business",
    industry: "Manufacturing",
    city: "Chennai",
    registeredAt: "2026-12-24T10:08:00Z",
    isPaused: false,
    role: "SPONSOR",
  },
  {
    id: "att-4",
    firstName: "Rohan",
    lastName: "Kulkarni",
    email: "rohan@kalasystems.design",
    phone: "+91 98230 77889",
    designation: "Head of Product Design",
    company: "Kala Systems",
    businessType: "Business",
    industry: "Design",
    city: "Pune",
    registeredAt: "2026-12-24T10:30:00Z",
    isPaused: false,
    role: "ATTENDEE",
  },
];

function getLocalDemoAttendees(): Attendee[] {
  if (typeof window === "undefined") return DEMO_ATTENDEES;
  try {
    const raw = localStorage.getItem("vims:demo_event_attendees");
    const freshlyRegistered = raw
      ? (JSON.parse(raw) as Attendee[]).map((a) => ({ ...a, isFresh: true }))
      : [];
    return [...freshlyRegistered, ...DEMO_ATTENDEES];
  } catch {
    return DEMO_ATTENDEES;
  }
}

function escapeCsv(val: string): string {
  return `"${(val ?? "").replace(/"/g, '""')}"`;
}

export default function AttendeesPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const [attendees, setAttendees] = useState<Attendee[]>([]);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [eventName, setEventName] = useState<string>("TechSummit Bengaluru 2026");

  const fetchAttendees = useCallback(
    async (q: string, p: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ page: String(p), pageSize: "50" });
        if (q) params.set("search", q);
        const { data } = await apiClient.get<{ data: Attendee[]; meta: Meta }>(
          `/events/${eventId}/attendees?${params}`,
        );
        if (data?.data?.length) {
          setAttendees(data.data);
          setMeta(data.meta);
          return;
        }
        throw new Error("empty");
      } catch {
        const demoAll = getLocalDemoAttendees().filter((a) => {
          if (!q.trim()) return true;
          const needle = q.toLowerCase();
          return (
            `${a.firstName} ${a.lastName}`.toLowerCase().includes(needle) ||
            a.company.toLowerCase().includes(needle) ||
            a.industry.toLowerCase().includes(needle) ||
            a.email.toLowerCase().includes(needle)
          );
        });
        setAttendees(demoAll);
        setMeta({ page: 1, pageSize: 50, total: demoAll.length, totalPages: 1 });
      } finally {
        setLoading(false);
      }
    },
    [eventId],
  );

  useEffect(() => {
    const t = setTimeout(() => fetchAttendees(search, 1), 250);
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
      .catch(() => {
        // keep demo eventName
      });
  }, [eventId]);

  useEffect(() => {
    fetchAttendees(search, page);
  }, [page, fetchAttendees, search]);

  function handleExportCsv() {
    if (attendees.length === 0) return;
    const headers = [
      "First Name",
      "Last Name",
      "Email",
      "Phone",
      "Designation",
      "Company",
      "Industry",
      "City",
      "Role",
      "Registered At",
    ];
    const rows = attendees.map((a) =>
      [
        a.firstName,
        a.lastName,
        a.email,
        a.phone,
        a.designation,
        a.company,
        a.industry,
        a.city,
        a.role,
        new Date(a.registeredAt).toLocaleString("en-IN"),
      ]
        .map(escapeCsv)
        .join(","),
    );
    const csv = [headers.join(","), ...rows].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${eventName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-attendees.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${attendees.length} attendees to Excel / CSV`);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-8">
      {/* Header + Export & Invite Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F]">
            {eventName}
          </p>
          <h1 className="mt-0.5 text-2xl font-extrabold text-[#0A1628] tracking-tight">
            Registered Attendees
          </h1>
          <p className="mt-0.5 text-xs text-[#0E1F3D]/65">
            {meta?.total ?? attendees.length} attendees · Every QR registration appears here automatically
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="btn-navy inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-extrabold"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
            Export Excel / CSV
          </button>
          <Link
            href={`/events/${eventId}/export`}
            className="ios-glass-pill inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-[#0E1F3D] hover:bg-white transition-colors"
          >
            Full Report
          </Link>
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="ios-glass-pill inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold text-[#0E1F3D] hover:bg-white transition-colors"
          >
            + Invite
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <svg
          className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0E1F3D]/45"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          type="search"
          placeholder="Search name, company, email, or category…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="w-full rounded-2xl border border-[#DFD7C4] bg-white py-2.5 pl-10 pr-4 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/40 focus:border-[#0E1F3D] focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
        />
      </div>

      {/* Table Card — iOS Liquid Glass */}
      <div className="overflow-x-auto rounded-3xl ios-glass">
        <table className="min-w-full divide-y divide-[#EFE9DC]">
          <thead className="bg-[#F7F4EE]">
            <tr>
              {["Attendee", "Contact", "Company & Role", "Category", "City", "Badge", "Status"].map((h) => (
                <th
                  key={h}
                  className="px-4 py-3.5 text-left text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#9A6B3F]"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFE9DC]">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-sm text-[#0E1F3D]/55">
                  Loading attendees…
                </td>
              </tr>
            ) : attendees.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-sm text-[#0E1F3D]/55">
                  No attendees found
                </td>
              </tr>
            ) : (
              attendees.map((a) => {
                const roleVisual = getRoleVisuals(a.role);
                return (
                  <tr key={a.id} className="hover:bg-[#FBF9F5] transition-colors">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0E1F3D] text-xs font-extrabold text-[#E6DEC8]">
                          {a.firstName?.[0]}
                          {a.lastName?.[0]}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-extrabold text-[#0A1628]">
                              {a.firstName} {a.lastName}
                            </p>
                            {a.isFresh && (
                              <span className="rounded-full bg-[#0F766E]/10 border border-[#0F766E]/25 px-2 py-0.5 text-[9px] font-bold uppercase text-[#0F766E]">
                                Just Joined
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#0E1F3D]/55">
                            {new Date(a.registeredAt).toLocaleDateString("en-IN", {
                              day: "numeric",
                              month: "short",
                            })}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="text-xs font-semibold text-[#0A1628]">{a.email}</p>
                      <p className="text-xs text-[#0E1F3D]/60 mt-0.5">{a.phone || "—"}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="text-sm font-bold text-[#0A1628]">{a.company || "—"}</p>
                      <p className="text-xs text-[#0E1F3D]/65">{a.designation || "—"}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="rounded-lg bg-[#F7F4EE] border border-[#E6DEC8] px-2.5 py-1 text-[11px] font-bold text-[#9A6B3F]">
                        {a.industry || "General"}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-xs font-semibold text-[#0E1F3D]/75">
                      {a.city || "—"}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {roleVisual ? (
                        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${roleVisual.chipClass}`}>
                          {roleVisual.label}
                        </span>
                      ) : (
                        <span className="text-[#0E1F3D]/45">Attendee</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          a.isPaused
                            ? "bg-slate-100 text-slate-600"
                            : "bg-[#0F766E]/10 text-[#0F766E]"
                        }`}
                      >
                        {a.isPaused ? "Paused" : "Active"}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {inviteOpen && (
        <InviteAttendeeModal
          eventId={eventId}
          eventName={eventName}
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          onInvited={() => fetchAttendees(search, page)}
        />
      )}
    </div>
  );
}
