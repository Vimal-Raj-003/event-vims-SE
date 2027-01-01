"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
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

interface ChatNotifItem {
  id: string;
  eventType: string;
  title: string;
  body: string;
  isRead: boolean;
  relatedEntityId?: string | null;
  createdAt: string;
}

interface UnreadThreadSummary {
  eventId: string;
  unreadCount: number;
  peer: {
    id: string;
    firstName: string;
    lastName: string;
    company?: string;
    designation?: string;
  };
  lastMessage?: { body: string; createdAt: string } | null;
}

export default function NotificationsPage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user) as { eventId?: string } | null;
  const activeEventId = useAuthStore((s) => s.activeEventId);
  const eventId = activeEventId || user?.eventId || "";

  const [requests, setRequests] = useState<PendingRequestItem[]>([]);
  const [updates, setUpdates] = useState<AnnouncementItem[]>([]);
  const [chatNotifs, setChatNotifs] = useState<ChatNotifItem[]>([]);
  const [unreadThreads, setUnreadThreads] = useState<UnreadThreadSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);

  async function handleClearNotifications() {
    if (clearingAll) return;
    setClearingAll(true);
    try {
      await apiClient.patch("/notifications/read-all").catch(() => {});
      try {
        localStorage.removeItem("vims:announcements");
      } catch {
        // ignore storage errors
      }
      setChatNotifs([]);
      setUpdates([]);
      window.dispatchEvent(new Event("vims:chat-sync"));
      showToast("Notifications cleared");
    } finally {
      setClearingAll(false);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const calls: Promise<unknown>[] = [
        apiClient.get<{ data?: ChatNotifItem[] }>("/notifications?pageSize=30"),
        apiClient.get<{ data?: UnreadThreadSummary[] }>("/chat/inbox"),
      ];
      if (eventId) {
        calls.push(
          apiClient.get<PendingRequestItem[] | { data?: PendingRequestItem[] }>(
            `/events/${eventId}/connections/requests`,
          ),
        );
        calls.push(
          apiClient.get<{ items?: AnnouncementItem[] } | AnnouncementItem[]>(
            `/events/${eventId}/announcements`,
          ),
        );
      }

      const results = await Promise.allSettled(calls);

      const notifRes = results[0];
      if (notifRes?.status === "fulfilled") {
        const list = ((notifRes.value as { data?: { data?: ChatNotifItem[] } }).data?.data ?? []).filter(
          (n) => n.eventType === "CHAT_MESSAGE",
        );
        setChatNotifs(list);
      }

      const inboxRes = results[1];
      if (inboxRes?.status === "fulfilled") {
        const threads = (
          (inboxRes.value as { data?: { data?: UnreadThreadSummary[] } }).data?.data ?? []
        ).filter((t) => t.unreadCount > 0);
        setUnreadThreads(threads);
      }

      const reqRes = results[2];
      if (reqRes?.status === "fulfilled") {
        const raw = (reqRes.value as { data?: PendingRequestItem[] | { data?: PendingRequestItem[] } }).data;
        const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
        setRequests(list);
      }

      const annRes = results[3];
      if (annRes?.status === "fulfilled") {
        const raw = (annRes.value as { data?: { items?: AnnouncementItem[] } | AnnouncementItem[] }).data;
        const list = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
        setUpdates(list);
      }
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    load();
    const socket = getRealtimeSocket();
    if (!socket) return;

    const onAnnouncement = (payload: {
      id?: string;
      eventId?: string;
      title?: string;
      body?: string;
      sentAt?: string;
    }) => {
      if (payload.eventId && eventId && payload.eventId !== eventId) return;
      if (!payload.title) return;
      const item: AnnouncementItem = {
        id: payload.id || `live-${Date.now()}`,
        title: payload.title,
        body: payload.body ?? "",
        sentAt: payload.sentAt || new Date().toISOString(),
      };
      setUpdates((prev) => [item, ...prev.filter((u) => u.id !== item.id)]);
    };

    const onRefresh = () => load();

    socket.on("announcement:new", onAnnouncement);
    socket.on("connection:new", onRefresh);
    socket.on("chat:message", onRefresh);
    return () => {
      socket.off("announcement:new", onAnnouncement);
      socket.off("connection:new", onRefresh);
      socket.off("chat:message", onRefresh);
    };
  }, [load, eventId]);

  async function respond(connectionId: string, action: "accept" | "decline") {
    if (!eventId) return;
    setBusyId(connectionId);
    try {
      await apiClient.patch(`/events/${eventId}/connections/${connectionId}/${action}`);
      showToast(action === "accept" ? "Connected! You can now chat." : "Declined");
      setRequests((prev) => prev.filter((r) => r.connectionId !== connectionId));
    } catch {
      showToast("Action failed");
    } finally {
      setBusyId(null);
    }
  }

  async function openChatFromNotif(n: ChatNotifItem) {
    if (!n.isRead) {
      apiClient
        .patch(`/notifications/${n.id}/read`)
        .then(() => window.dispatchEvent(new Event("vims:chat-sync")))
        .catch(() => {});
    }
    if (n.relatedEntityId && n.relatedEntityId.includes("|")) {
      const [evId, peerId] = n.relatedEntityId.split("|");
      if (evId && peerId) {
        router.push(`/chats?eventId=${encodeURIComponent(evId)}&peerId=${encodeURIComponent(peerId)}`);
        return;
      }
    }
    router.push("/chats");
  }

  const totalCount = unreadThreads.length + requests.length + updates.length;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-extrabold tracking-tight text-foreground">Notifications</h1>
        <div className="flex items-center gap-2">
          {(chatNotifs.length > 0 || updates.length > 0) && (
            <button
              type="button"
              disabled={clearingAll}
              onClick={handleClearNotifications}
              className="rounded-full border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/10 px-3 py-1 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
            >
              {clearingAll ? "Clearing…" : "Clear"}
            </button>
          )}
          <Link
            href="/chats"
            className="rounded-full bg-[#0D9488] px-3 py-1 text-xs font-extrabold text-white"
          >
            Open Chats →
          </Link>
          {totalCount > 0 && (
            <span className="rounded-full bg-[#0E1F3D] px-2.5 py-0.5 text-xs font-bold text-[#E6DEC8]">
              {totalCount}
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs text-muted-foreground">Loading…</div>
      ) : (
        <div className="space-y-5">
          {/* Unread & Recent Messages (Works even when received OFFLINE!) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#0D9488] dark:text-[#5EEAD4]">
                Chat Messages ({unreadThreads.reduce((s, t) => s + t.unreadCount, 0)} unread)
              </h2>
              {chatNotifs.some((n) => !n.isRead) && (
                <button
                  type="button"
                  onClick={() => {
                    apiClient
                      .patch("/notifications/read-all")
                      .then(() => {
                        setChatNotifs((prev) => prev.map((n) => ({ ...n, isRead: true })));
                        window.dispatchEvent(new Event("vims:chat-sync"));
                      })
                      .catch(() => {});
                  }}
                  className="text-[11px] font-bold text-muted-foreground hover:text-foreground"
                >
                  Mark all read
                </button>
              )}
            </div>

            {unreadThreads.length > 0 ? (
              unreadThreads.map((t) => (
                <button
                  key={`unread-${t.eventId}-${t.peer.id}`}
                  type="button"
                  onClick={() =>
                    router.push(
                      `/chats?eventId=${encodeURIComponent(t.eventId)}&peerId=${encodeURIComponent(t.peer.id)}`,
                    )
                  }
                  className="flex w-full items-center gap-3 rounded-2xl border border-[#0D9488]/40 bg-[#0D9488]/8 dark:bg-[#0D9488]/15 p-3.5 text-left shadow-sm hover:brightness-105 transition-all"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0D9488] text-xs font-extrabold text-white">
                    {t.peer.firstName?.[0] ?? ""}
                    {t.peer.lastName?.[0] ?? ""}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-extrabold text-foreground truncate">
                        {t.peer.firstName} {t.peer.lastName}
                      </p>
                      <span className="rounded-full bg-[#0D9488] px-2 py-0.5 text-[10px] font-black text-white">
                        {t.unreadCount} new
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-foreground/85 truncate">
                      {t.lastMessage?.body ?? "Tap to open chat"}
                    </p>
                  </div>
                </button>
              ))
            ) : chatNotifs.length > 0 ? (
              chatNotifs.slice(0, 6).map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => openChatFromNotif(n)}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left shadow-sm transition-colors ${
                    n.isRead
                      ? "border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829]"
                      : "border-[#0D9488]/45 bg-[#0D9488]/8 dark:bg-[#0D9488]/15"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-foreground truncate">{n.title}</p>
                      {!n.isRead && (
                        <span className="h-2 w-2 rounded-full bg-[#0D9488]" />
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground truncate">{n.body}</p>
                  </div>
                  <span className="shrink-0 text-xs font-bold text-[#0D9488]">Reply →</span>
                </button>
              ))
            ) : (
              <div className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-5 text-center text-xs text-muted-foreground">
                No new messages yet
              </div>
            )}
          </div>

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
