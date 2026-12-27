"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiClient } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { AvatarWithStar, RoleChip } from "@/components/profile/RoleBadge";
import { showToast } from "@/hooks/use-toast";
import type { AttendeeRole } from "@/lib/role-utils";

interface ConnectionItem {
  connectionId: string;
  connectedAt: string | null;
  attendee: {
    id: string;
    firstName: string;
    lastName: string;
    designation: string;
    company: string;
    industry: string;
    email: string;
    phone: string;
    profilePhotoUrl?: string;
    services?: string[];
    role?: AttendeeRole;
  };
}

const SAMPLE_CONNECTIONS: ConnectionItem[] = [
  {
    connectionId: "sample-c1",
    connectedAt: null,
    attendee: {
      id: "att-demo-peer1",
      firstName: "Rahul",
      lastName: "Krishnan",
      designation: "CTO",
      company: "CloudNine Solutions",
      industry: "IT Services",
      email: "rahul.krishnan@gmail.com",
      phone: "+919988776655",
      role: "KEY_SPEAKER",
    },
  },
  {
    connectionId: "sample-c2",
    connectedAt: null,
    attendee: {
      id: "att-demo-peer2",
      firstName: "Meena",
      lastName: "Rajendran",
      designation: "Managing Partner",
      company: "StartupFund Ventures",
      industry: "FinTech",
      email: "meena.r@startupfund.io",
      phone: "+919876512340",
      role: "SPONSOR",
    },
  },
  {
    connectionId: "sample-c3",
    connectedAt: null,
    attendee: {
      id: "att-demo-peer3",
      firstName: "Arun",
      lastName: "Nair",
      designation: "Head of Partnerships",
      company: "HealthBridge India",
      industry: "HealthTech",
      email: "arun@healthbridge.in",
      phone: "+919445566778",
      role: "ATTENDEE",
    },
  },
];

export default function MyPeoplePage() {
  const user = useAuthStore((s) => s.user) as { eventId?: string } | null;
  const activeEventId = useAuthStore((s) => s.activeEventId);
  const eventId = activeEventId || user?.eventId || "";

  const [connections, setConnections] = useState<ConnectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const fetchConnections = useCallback(async () => {
    if (!eventId) {
      setConnections(SAMPLE_CONNECTIONS);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data } = await apiClient.get<ConnectionItem[] | { data?: ConnectionItem[] }>(
        `/events/${eventId}/connections`,
      );
      const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
      setConnections(list.length > 0 ? list : SAMPLE_CONNECTIONS);
    } catch {
      setConnections(SAMPLE_CONNECTIONS);
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    fetchConnections();
  }, [fetchConnections]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return connections;
    return connections.filter(({ attendee: a }) =>
      `${a.firstName} ${a.lastName}`.toLowerCase().includes(q) ||
      (a.company ?? "").toLowerCase().includes(q) ||
      (a.designation ?? "").toLowerCase().includes(q) ||
      (a.industry ?? "").toLowerCase().includes(q),
    );
  }, [connections, search]);

  async function downloadVCard(attendeeId: string) {
    try {
      const { data } = await apiClient.get<{ content: string; filename: string }>(
        `/attendees/${attendeeId}/vcard`,
      );
      const blob = new Blob([data.content], { type: "text/vcard" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = data.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      showToast("Could not download vCard");
    }
  }

  return (
    <div className="space-y-4">
      {/* Header + Compact Suggestions Pill */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-extrabold tracking-tight text-foreground">My People</h1>
          <span className="rounded-full bg-[#0E1F3D] px-2.5 py-0.5 text-xs font-bold text-[#E6DEC8]">
            {connections.length}
          </span>
        </div>

        <Link
          href="/suggestions"
          className="inline-flex items-center gap-1.5 rounded-full border border-[#D4B483]/60 bg-[#0E1F3D]/5 dark:bg-white/10 px-3 py-1.5 text-xs font-bold text-[#0E1F3D] dark:text-[#E6DEC8] hover:bg-[#0E1F3D] hover:text-white transition-colors"
        >
          <svg className="h-3.5 w-3.5 text-[#0D9488]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
          </svg>
          Matches
        </Link>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <svg
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          type="text"
          placeholder="Search connections…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] pl-10 pr-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-[#0E1F3D] focus:outline-none"
        />
      </div>

      {/* Connected People List */}
      {loading ? (
        <div className="py-12 text-center text-xs text-muted-foreground">Loading…</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] p-8 text-center space-y-3">
          <p className="text-sm font-bold text-foreground">
            {connections.length === 0 ? "No connections yet" : "No matches"}
          </p>
          <Link
            href="/suggestions"
            className="inline-flex rounded-xl bg-[#0E1F3D] px-4 py-2 text-xs font-bold text-[#F7F4EE]"
          >
            View Matches
          </Link>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((conn) => {
            const a = conn.attendee;
            const isOpen = expanded === conn.connectionId;
            return (
              <div
                key={conn.connectionId}
                className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] overflow-hidden shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : conn.connectionId)}
                  className="flex w-full items-center gap-3 p-3.5 text-left"
                >
                  <AvatarWithStar role={a.role}>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0E1F3D] text-xs font-bold text-[#E6DEC8]">
                      {a.firstName?.[0] ?? ""}
                      {a.lastName?.[0] ?? ""}
                    </div>
                  </AvatarWithStar>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-bold text-foreground truncate">
                        {a.firstName} {a.lastName}
                      </p>
                      <RoleChip role={a.role} />
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {a.designation} · {a.company}
                    </p>
                  </div>
                  <svg
                    className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? "rotate-180" : ""}`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {isOpen && (
                  <div className="border-t border-border/60 px-3.5 pb-3.5 pt-2.5 space-y-2.5">
                    <div className="text-xs text-muted-foreground space-y-1">
                      <p>{a.email}</p>
                      {a.phone && <p>{a.phone}</p>}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {a.phone && (
                        <a
                          href={`tel:${a.phone}`}
                          className="rounded-xl bg-[#0E1F3D] py-2 text-center text-xs font-bold text-[#F7F4EE]"
                        >
                          Call
                        </a>
                      )}
                      <a
                        href={`mailto:${a.email}`}
                        className="rounded-xl border border-[#DFD7C4] bg-[#F7F4EE] py-2 text-center text-xs font-bold text-[#0E1F3D]"
                      >
                        Email
                      </a>
                      <button
                        type="button"
                        onClick={() => downloadVCard(a.id)}
                        className="rounded-xl border border-[#DFD7C4] bg-white py-2 text-center text-xs font-bold text-[#0E1F3D]"
                      >
                        vCard
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
