"use client";

import { useCallback, useEffect, useState } from "react";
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
    tags?: string[];
    role?: AttendeeRole;
  };
}

interface PendingRequestItem {
  id: string;
  status: string;
  message?: string | null;
  createdAt: string;
  sender?: {
    id: string;
    firstName: string;
    lastName: string;
    designation: string;
    company: string;
    industry: string;
    role?: AttendeeRole;
  };
  receiver?: {
    id: string;
    firstName: string;
    lastName: string;
    designation: string;
    company: string;
    industry: string;
    role?: AttendeeRole;
  };
}

export default function ConnectionsPage() {
  const user = useAuthStore((s) => s.user) as { eventId?: string } | null;
  const activeEventId = useAuthStore((s) => s.activeEventId);
  const eventId = activeEventId || user?.eventId || "";

  const [tab, setTab] = useState<"connected" | "requests">("connected");
  const [connections, setConnections] = useState<ConnectionItem[]>([]);
  const [incoming, setIncoming] = useState<PendingRequestItem[]>([]);
  const [sent, setSent] = useState<PendingRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    if (!eventId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [connRes, pendingRes, sentRes] = await Promise.allSettled([
        apiClient.get<ConnectionItem[]>(`/events/${eventId}/connections`),
        apiClient.get<PendingRequestItem[]>(`/events/${eventId}/connections/pending`),
        apiClient.get<PendingRequestItem[]>(`/events/${eventId}/connections/sent`),
      ]);

      if (connRes.status === "fulfilled") {
        const d = connRes.value.data;
        setConnections(Array.isArray(d) ? d : []);
      }
      if (pendingRes.status === "fulfilled") {
        const d = pendingRes.value.data;
        setIncoming(Array.isArray(d) ? d : []);
      }
      if (sentRes.status === "fulfilled") {
        const d = sentRes.value.data;
        setSent(Array.isArray(d) ? d : []);
      }
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  async function handleRespond(requestId: string, action: "accept" | "decline") {
    setBusyId(requestId);
    try {
      await apiClient.patch(`/connections/${requestId}/${action}`);
      showToast(action === "accept" ? "Connection accepted!" : "Request declined");
      await fetchAll();
    } catch {
      showToast("Action failed. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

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
      showToast("Failed to download vCard.");
    }
  }

  const pendingCount = incoming.length + sent.length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-foreground">My Connections</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            People you&apos;ve connected with at this event
          </p>
        </div>
        <span className="rounded-full bg-[#0E1F3D] px-3 py-1 text-xs font-bold text-[#E6DEC8]">
          {connections.length}
        </span>
      </div>

      {/* Tab Switcher */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#EFE9DC] dark:bg-white/10 p-1">
        <button
          type="button"
          onClick={() => setTab("connected")}
          className={`rounded-xl py-2 text-xs font-bold transition-all ${
            tab === "connected"
              ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
              : "text-[#0E1F3D]/70 dark:text-slate-300"
          }`}
        >
          Connected ({connections.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("requests")}
          className={`rounded-xl py-2 text-xs font-bold transition-all ${
            tab === "requests"
              ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
              : "text-[#0E1F3D]/70 dark:text-slate-300"
          }`}
        >
          Requests ({pendingCount})
        </button>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-muted-foreground">Loading connections…</div>
      ) : tab === "connected" ? (
        connections.length === 0 ? (
          <div className="rounded-3xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] p-8 text-center">
            <p className="text-sm font-bold text-foreground">No connections yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Open Directory to filter members by domain and send connection requests.
            </p>
            <Link
              href="/directory"
              className="mt-4 inline-flex items-center justify-center rounded-xl bg-[#0E1F3D] px-4 py-2 text-xs font-bold text-[#F7F4EE]"
            >
              Browse Event Directory →
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {connections.map((conn) => (
              <div
                key={conn.connectionId}
                className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] shadow-sm overflow-hidden"
              >
                <button
                  type="button"
                  className="w-full p-4 text-left"
                  onClick={() =>
                    setExpanded(expanded === conn.connectionId ? null : conn.connectionId)
                  }
                >
                  <div className="flex items-center gap-3">
                    <AvatarWithStar role={conn.attendee.role}>
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0E1F3D] text-sm font-bold text-[#E6DEC8]">
                        {conn.attendee.firstName?.[0] ?? ""}
                        {conn.attendee.lastName?.[0] ?? ""}
                      </div>
                    </AvatarWithStar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-sm font-bold text-foreground truncate">
                          {conn.attendee.firstName} {conn.attendee.lastName}
                        </p>
                        <RoleChip role={conn.attendee.role} />
                      </div>
                      <p className="text-xs text-muted-foreground truncate">
                        {conn.attendee.designation} · {conn.attendee.company}
                      </p>
                      {conn.attendee.industry && (
                        <span className="mt-1 inline-block rounded-full bg-[#0D9488]/10 px-2 py-0.5 text-[10px] font-bold text-[#0D9488]">
                          {conn.attendee.industry}
                        </span>
                      )}
                    </div>
                    <svg
                      className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                        expanded === conn.connectionId ? "rotate-180" : ""
                      }`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </button>

                {expanded === conn.connectionId && (
                  <div className="border-t border-border/70 px-4 pb-4 pt-3 space-y-3">
                    <div className="space-y-1.5 text-xs text-muted-foreground">
                      <p>
                        <span className="font-semibold text-foreground">Email:</span>{" "}
                        {conn.attendee.email}
                      </p>
                      {conn.attendee.phone && (
                        <p>
                          <span className="font-semibold text-foreground">Phone:</span>{" "}
                          {conn.attendee.phone}
                        </p>
                      )}
                    </div>
                    {Array.isArray(conn.attendee.services) && conn.attendee.services.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {conn.attendee.services.map((s) => (
                          <span
                            key={s}
                            className="rounded-full bg-[#EFE9DC] px-2.5 py-0.5 text-[10px] font-semibold text-[#0E1F3D]"
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => downloadVCard(conn.attendee.id)}
                      className="w-full rounded-xl border border-[#DFD7C4] bg-[#F7F4EE] py-2 text-xs font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
                    >
                      Download vCard
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-4">
          {incoming.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                Incoming Requests ({incoming.length})
              </p>
              {incoming.map((req) => {
                const person = req.sender;
                if (!person) return null;
                return (
                  <div
                    key={req.id}
                    className="rounded-2xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0E1F3D] text-xs font-bold text-[#E6DEC8]">
                        {person.firstName?.[0] ?? ""}
                        {person.lastName?.[0] ?? ""}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-foreground truncate">
                          {person.firstName} {person.lastName}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {person.designation} · {person.company}
                        </p>
                      </div>
                    </div>
                    {req.message && (
                      <p className="text-xs text-muted-foreground bg-muted/40 rounded-xl px-3 py-2">
                        &ldquo;{req.message}&rdquo;
                      </p>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleRespond(req.id, "accept")}
                        className="rounded-xl bg-[#0E1F3D] py-2 text-xs font-bold text-[#F7F4EE] hover:bg-[#1B3B7A] disabled:opacity-50"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleRespond(req.id, "decline")}
                        className="rounded-xl border border-border bg-white py-2 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {sent.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                Sent Requests ({sent.length})
              </p>
              {sent.map((req) => {
                const person = req.receiver;
                if (!person) return null;
                return (
                  <div
                    key={req.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] p-3.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground truncate">
                        {person.firstName} {person.lastName}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {person.designation} · {person.company}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-800">
                      Pending
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {pendingCount === 0 && (
            <div className="rounded-3xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] p-8 text-center">
              <p className="text-sm font-bold text-foreground">No pending requests</p>
              <p className="mt-1 text-xs text-muted-foreground">
                All caught up! New connection requests will appear here.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
