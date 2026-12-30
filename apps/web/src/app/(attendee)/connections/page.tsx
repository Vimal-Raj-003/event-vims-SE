"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { saveContactsToPhone } from "@/lib/phone-contacts";
import { useAuthStore } from "@/lib/stores/auth-store";
import { AvatarWithStar, RoleChip } from "@/components/profile/RoleBadge";
import { showToast } from "@/hooks/use-toast";
import type { AttendeeRole } from "@/lib/role-utils";

interface ConnectionItem {
  connectionId: string;
  eventId?: string;
  eventName?: string;
  isCurrentEvent?: boolean;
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

export default function MyPeoplePage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user) as { eventId?: string } | null;
  const activeEventId = useAuthStore((s) => s.activeEventId);
  const eventId = activeEventId || user?.eventId || "";

  const [connections, setConnections] = useState<ConnectionItem[]>([]);
  const [unreadByPeer, setUnreadByPeer] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<"ALL" | "LIVE" | "PAST">("ALL");
  const [expanded, setExpanded] = useState<string | null>(null);

  const fetchConnections = useCallback(async () => {
    setLoading(true);
    try {
      // Fetch ALL accepted connections across current live + previous attended events
      const { data } = await apiClient.get<{ allConnections?: ConnectionItem[] }>(
        "/attendees/me/history",
      );
      if (Array.isArray(data?.allConnections)) {
        setConnections(data.allConnections);
        return;
      }
    } catch {
      // Fallback to single-event endpoint
    }

    if (!eventId) {
      setConnections([]);
      setLoading(false);
      return;
    }
    try {
      const { data } = await apiClient.get<ConnectionItem[] | { data?: ConnectionItem[] }>(
        `/events/${eventId}/connections`,
      );
      const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
      setConnections(list.map((c) => ({ ...c, isCurrentEvent: true })));
    } catch {
      setConnections([]);
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    fetchConnections().finally(() => setLoading(false));
    apiClient
      .get<{ data?: Array<{ peer: { id: string }; unreadCount: number }> }>("/chat/inbox")
      .then(({ data }) => {
        const map: Record<string, number> = {};
        for (const item of data?.data ?? []) {
          if (item.unreadCount > 0) map[item.peer.id] = item.unreadCount;
        }
        setUnreadByPeer(map);
      })
      .catch(() => {});
  }, [fetchConnections]);

  const hasPastConnections = useMemo(
    () => connections.some((c) => c.isCurrentEvent === false),
    [connections],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return connections.filter((item) => {
      if (scope === "LIVE" && item.isCurrentEvent === false) return false;
      if (scope === "PAST" && item.isCurrentEvent !== false) return false;
      if (!q) return true;
      const a = item.attendee;
      return (
        `${a.firstName} ${a.lastName}`.toLowerCase().includes(q) ||
        (a.company ?? "").toLowerCase().includes(q) ||
        (a.designation ?? "").toLowerCase().includes(q) ||
        (a.industry ?? "").toLowerCase().includes(q) ||
        (item.eventName ?? "").toLowerCase().includes(q)
      );
    });
  }, [connections, search, scope]);

  function handleSaveAllConnections() {
    if (filtered.length === 0) return;
    const count = saveContactsToPhone(
      filtered.map((item) => ({
        name: `${item.attendee.firstName ?? ""} ${item.attendee.lastName ?? ""}`.trim(),
        company: item.attendee.company,
        phone: item.attendee.phone,
      })),
      `vims-my-people-${new Date().toISOString().slice(0, 10)}.vcf`,
    );
    showToast(
      count === 1
        ? "Opening Contacts to save 1 contact…"
        : `Opening Contacts to save all ${count} contacts at once!`,
    );
  }

  function handleExportConnectionsCsv() {
    if (filtered.length === 0) return;
    const esc = (v: string) => `"${(v ?? "").replace(/"/g, '""')}"`;
    const headers = ["Name", "Company", "Designation", "Contact", "Mail", "Industry", "Event"];
    const rows = filtered.map((item) =>
      [
        `${item.attendee.firstName ?? ""} ${item.attendee.lastName ?? ""}`.trim(),
        item.attendee.company ?? "",
        item.attendee.designation ?? "",
        item.attendee.phone ?? "",
        item.attendee.email ?? "",
        item.attendee.industry ?? "",
        item.eventName ?? "",
      ]
        .map(esc)
        .join(","),
    );
    const csv = [headers.join(","), ...rows].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vims-my-people-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Exported ${filtered.length} contacts!`);
  }

  async function downloadVCard(attendeeId: string, fullName: string) {
    const match = connections.find((c) => c.attendee.id === attendeeId);
    if (match) {
      saveContactsToPhone(
        [
          {
            name: fullName,
            company: match.attendee.company,
            phone: match.attendee.phone,
          },
        ],
        `${fullName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") || "contact"}.vcf`,
      );
      showToast("Opening Contacts…");
      return;
    }
    try {
      const { data } = await apiClient.get<string | { content?: string; filename?: string }>(
        `/attendees/${attendeeId}/vcard`,
        { responseType: "text" },
      );
      const vcfText = typeof data === "string" ? data : data?.content ?? "";
      if (!vcfText) throw new Error("Empty vCard");
      const blob = new Blob([vcfText], { type: "text/vcard;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fullName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") || "contact"}.vcf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Contact saved");
    } catch {
      showToast("Could not download contact");
    }
  }

  return (
    <div className="space-y-4">
      {/* Header + Compact Matches Pill */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-extrabold tracking-tight text-foreground">My People</h1>
          <span className="rounded-full bg-[#0E1F3D] px-2.5 py-0.5 text-xs font-bold text-[#E6DEC8]">
            {connections.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Link
            href="/chats"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0D9488] px-3 py-1.5 text-xs font-extrabold text-white shadow-sm hover:brightness-110 transition-all"
          >
            Chats
          </Link>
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
      </div>

      {/* Live vs Previous Events Scope Filter (for returning users) */}
      {hasPastConnections && (
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#EFE9DC] dark:bg-white/10 p-1">
          {(["ALL", "LIVE", "PAST"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setScope(tab)}
              className={`rounded-xl py-1.5 text-xs font-bold transition-all ${
                scope === tab
                  ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                  : "text-[#0E1F3D]/70 dark:text-slate-300"
              }`}
            >
              {tab === "ALL" ? "All Events" : tab === "LIVE" ? "Live Event" : "Past Events"}
            </button>
          ))}
        </div>
      )}

      {/* One-Tap Bulk Save All Contacts to Phone + Export Sheet */}
      {filtered.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleSaveAllConnections}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#0E1F3D] py-2.5 text-xs font-extrabold text-[#F7F4EE] shadow-sm"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M18 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zM3 19.235v-.11a6.375 6.375 0 0112.75 0v.109A12.318 12.318 0 019.374 21c-2.331 0-4.512-.645-6.374-1.766z" />
            </svg>
            Save All ({filtered.length}) to Phone
          </button>
          <button
            type="button"
            onClick={handleExportConnectionsCsv}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#0D9488] py-2.5 text-xs font-extrabold text-white shadow-sm"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
            Export List (.csv)
          </button>
        </div>
      )}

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
          placeholder="Search name, company, event…"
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
                className="rounded-2xl ios-glass overflow-hidden"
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
                    {conn.eventName && (
                      <span className="mt-1 inline-block rounded-full bg-[#EFE9DC] dark:bg-white/10 px-2 py-0.5 text-[9.5px] font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                        {conn.eventName}
                      </span>
                    )}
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
                    <div className="grid grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const targetEventId = conn.eventId || eventId;
                          if (targetEventId) {
                            router.push(
                              `/chats?eventId=${encodeURIComponent(targetEventId)}&peerId=${encodeURIComponent(a.id)}`,
                            );
                          } else {
                            router.push("/chats");
                          }
                        }}
                        className="relative rounded-xl bg-[#0D9488] py-2 text-center text-xs font-extrabold text-white"
                      >
                        Chat
                        {(unreadByPeer[a.id] ?? 0) > 0 && (
                          <span className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-white px-1 text-[9px] font-black text-[#0D9488]">
                            {unreadByPeer[a.id]}
                          </span>
                        )}
                      </button>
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
                        onClick={() => downloadVCard(a.id, `${a.firstName} ${a.lastName}`)}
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
