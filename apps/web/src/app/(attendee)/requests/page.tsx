"use client";

import { useState, useEffect, useCallback } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import { apiClient } from "@/lib/api-client";
import { getRealtimeSocket } from "@/lib/realtime-socket";
import { showToast } from "@/hooks/use-toast";

interface PendingRequestItem {
  connectionId: string;
  message?: string | null;
  requestedAt: string;
  sender: {
    id: string;
    firstName: string;
    lastName: string;
    designation: string;
    company: string;
  };
}

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  sentAt: string;
}

export default function NotificationsPage() {
  const user = useAuthStore((s) => s.user) as { eventId?: string } | null;
  const activeEventId = useAuthStore((s) => s.activeEventId);
  const eventId = activeEventId || user?.eventId || "";

  const [requests, setRequests] = useState<PendingRequestItem[]>([]);
  const [updates, setUpdates] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!eventId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [reqRes, annRes] = await Promise.allSettled([
        apiClient.get<PendingRequestItem[] | { data?: PendingRequestItem[] }>(
          `/events/${eventId}/connections/requests`,
        ),
        apiClient.get<{ items?: AnnouncementItem[] } | AnnouncementItem[]>(
          `/events/${eventId}/announcements`,
        ),
      ]);

      if (reqRes.status === "fulfilled") {
        const raw = reqRes.value.data;
        const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
        setRequests(list);
      }

      if (annRes.status === "fulfilled") {
        const raw = annRes.value.data;
        const list = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
        setUpdates(list);
      }
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    load();
    if (!eventId) return;
    const socket = getRealtimeSocket();
    if (!socket) return;

    const onAnnouncement = (payload: {
      id?: string;
      eventId?: string;
      title?: string;
      body?: string;
      sentAt?: string;
    }) => {
      if (payload.eventId && payload.eventId !== eventId) return;
      if (!payload.title) return;
      const item: AnnouncementItem = {
        id: payload.id || `live-${Date.now()}`,
        title: payload.title,
        body: payload.body ?? "",
        sentAt: payload.sentAt || new Date().toISOString(),
      };
      setUpdates((prev) => [item, ...prev.filter((u) => u.id !== item.id)]);
    };

    const onConnection = () => {
      load();
    };

    socket.on("announcement:new", onAnnouncement);
    socket.on("connection:new", onConnection);
    return () => {
      socket.off("announcement:new", onAnnouncement);
      socket.off("connection:new", onConnection);
    };
  }, [load, eventId]);

  async function respond(connectionId: string, action: "accept" | "decline") {
    if (!eventId) return;
    setBusyId(connectionId);
    try {
      await apiClient.patch(`/events/${eventId}/connections/${connectionId}/${action}`);
      showToast(action === "accept" ? "Connected!" : "Declined");
      setRequests((prev) => prev.filter((r) => r.connectionId !== connectionId));
    } catch {
      showToast("Action failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold tracking-tight text-foreground">Notifications</h1>
        {requests.length + updates.length > 0 && (
          <span className="rounded-full bg-[#0E1F3D] px-2.5 py-0.5 text-xs font-bold text-[#E6DEC8]">
            {requests.length + updates.length}
          </span>
        )}
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs text-muted-foreground">Loading…</div>
      ) : (
        <div className="space-y-5">
          {/* Connection Requests */}
          <div className="space-y-2.5">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Connection Requests ({requests.length})
            </h2>
            {requests.length === 0 ? (
              <div className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-5 text-center text-xs text-muted-foreground">
                No pending requests
              </div>
            ) : (
              requests.map((req) => (
                <div
                  key={req.connectionId}
                  className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0E1F3D] text-xs font-bold text-[#E6DEC8]">
                      {req.sender.firstName?.[0] ?? ""}
                      {req.sender.lastName?.[0] ?? ""}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-foreground truncate">
                        {req.sender.firstName} {req.sender.lastName}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {req.sender.designation} · {req.sender.company}
                      </p>
                    </div>
                  </div>
                  {req.message && (
                    <p className="rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                      {req.message}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busyId === req.connectionId}
                      onClick={() => respond(req.connectionId, "accept")}
                      className="rounded-xl bg-[#0E1F3D] py-2.5 text-xs font-bold text-[#F7F4EE] disabled:opacity-50"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.connectionId}
                      onClick={() => respond(req.connectionId, "decline")}
                      className="rounded-xl border border-border bg-white dark:bg-white/10 py-2.5 text-xs font-bold text-foreground disabled:opacity-50"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Group Updates */}
          <div className="space-y-2.5">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Group Updates ({updates.length})
            </h2>
            {updates.length === 0 ? (
              <div className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-5 text-center text-xs text-muted-foreground">
                No group updates yet
              </div>
            ) : (
              updates.map((u) => (
                <div
                  key={u.id}
                  className="rounded-2xl border border-[#D4B483]/45 bg-white dark:bg-[#0D1829] p-4 space-y-1.5 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center rounded-full bg-[#0D9488]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#0D9488]">
                      Live Event Update
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {new Date(u.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-foreground">{u.title}</p>
                  <p className="text-xs text-muted-foreground leading-relaxed">{u.body}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
