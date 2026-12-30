"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { getRealtimeSocket } from "@/lib/realtime-socket";
import { useAuthStore } from "@/lib/stores/auth-store";
import { showToast } from "@/hooks/use-toast";

interface ChatPeer {
  id: string;
  firstName: string;
  lastName: string;
  designation: string;
  company: string;
  email?: string;
  phone?: string;
  profilePhotoUrl?: string | null;
  lastActiveAt?: string;
}

interface InboxItem {
  conversationId: string | null;
  eventId: string;
  eventName: string;
  meAttendeeId: string;
  peer: ChatPeer;
  isOnline: boolean;
  lastMessage: {
    id: string;
    senderId: string;
    isMine: boolean;
    body: string;
    createdAt: string;
    readAt?: string | null;
  } | null;
  unreadCount: number;
  lastMessageAt: string;
  hasMessages: boolean;
}

interface ChatMessage {
  id: string;
  senderId: string;
  body: string;
  createdAt: string;
  readAt?: string | null;
}

function formatChatListTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear();
  if (isYesterday) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function formatDayDivider(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Today";
  const now = new Date();
  if (
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear()
  ) {
    return "Today";
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear()
  ) {
    return "Yesterday";
  }
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function MessageTicks({ read }: { read: boolean }) {
  return (
    <span
      className={`inline-flex items-center ml-1 text-[11px] font-bold leading-none ${
        read ? "text-[#7DD3FC]" : "text-white/65"
      }`}
      title={read ? "Read" : "Delivered"}
    >
      {read ? "✓✓" : "✓"}
    </span>
  );
}

const QUICK_STARTERS = [
  "Hi! Great connecting with you 👋",
  "Would love to catch up at the event!",
  "Let's exchange notes on what we do.",
];

function WhatsAppChatsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const authUser = useAuthStore((s) => s.user);
  const activeEventId = useAuthStore((s) => s.activeEventId);

  const urlPeerId = searchParams.get("peerId");
  const urlEventId = searchParams.get("eventId") || activeEventId || authUser?.eventId || "";

  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"ALL" | "UNREAD" | "CONNECTED">("ALL");

  // Active thread state
  const [selectedEventId, setSelectedEventId] = useState<string>(urlPeerId ? urlEventId : "");
  const [selectedPeerId, setSelectedPeerId] = useState<string>(urlPeerId ?? "");
  const [activePeer, setActivePeer] = useState<ChatPeer | null>(null);
  const [activeMeId, setActiveMeId] = useState<string>(authUser?.attendeeId ?? authUser?.id ?? "");
  const [peerOnline, setPeerOnline] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peerTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadInbox = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoadingInbox(true);
    try {
      const { data } = await apiClient.get<{ data: InboxItem[]; totalUnread: number }>(
        "/chat/inbox",
      );
      setInbox(data?.data ?? []);
    } catch {
      setInbox([]);
    } finally {
      setLoadingInbox(false);
    }
  }, []);

  // Sync URL query params into selected chat
  useEffect(() => {
    if (urlPeerId && urlEventId) {
      setSelectedPeerId(urlPeerId);
      setSelectedEventId(urlEventId);
    } else if (!urlPeerId) {
      setSelectedPeerId("");
    }
  }, [urlPeerId, urlEventId]);

  useEffect(() => {
    loadInbox(true);
    const onFocus = () => loadInbox(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, [loadInbox]);

  // Load selected conversation messages
  useEffect(() => {
    if (!selectedPeerId || !selectedEventId) return;
    let active = true;
    setLoadingMessages(true);
    setPeerTyping(false);

    apiClient
      .get<{
        conversationId: string | null;
        meAttendeeId?: string;
        peer: ChatPeer;
        isOnline?: boolean;
        messages: ChatMessage[];
      }>(`/events/${selectedEventId}/chat/${selectedPeerId}/messages`)
      .then(({ data }) => {
        if (!active) return;
        setActivePeer(data.peer);
        if (data.meAttendeeId) setActiveMeId(data.meAttendeeId);
        setPeerOnline(Boolean(data.isOnline));
        setMessages(data.messages ?? []);
        // Clear unread count in local inbox list & notify header badges
        setInbox((prev) =>
          prev.map((item) =>
            item.peer.id === selectedPeerId && item.eventId === selectedEventId
              ? { ...item, unreadCount: 0 }
              : item,
          ),
        );
        window.dispatchEvent(new Event("vims:chat-sync"));
      })
      .catch(() => {
        if (active) {
          showToast("Could not open this conversation");
        }
      })
      .finally(() => {
        if (active) setLoadingMessages(false);
      });

    return () => {
      active = false;
    };
  }, [selectedPeerId, selectedEventId]);

  // Real-time Socket.IO subscriptions (messages, read receipts, typing, online presence)
  useEffect(() => {
    const socket = getRealtimeSocket();
    if (!socket) return;

    const onIncomingMessage = (payload: {
      eventId?: string;
      peerId?: string;
      message?: ChatMessage;
    }) => {
      if (!payload?.message) return;
      const msg = payload.message;
      const isCurrentThread =
        Boolean(selectedPeerId) &&
        (payload.peerId === selectedPeerId || msg.senderId === selectedPeerId) &&
        (!payload.eventId || payload.eventId === selectedEventId);

      if (isCurrentThread) {
        setMessages((prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg],
        );
        setPeerTyping(false);
        if (msg.senderId === selectedPeerId && selectedEventId) {
          apiClient
            .patch(`/events/${selectedEventId}/chat/${selectedPeerId}/read`)
            .then(() => window.dispatchEvent(new Event("vims:chat-sync")))
            .catch(() => {});
        }
      }
      loadInbox(false);
    };

    const onReadReceipt = (payload: {
      conversationId?: string;
      eventId?: string;
      readBy?: string;
      readAt?: string;
    }) => {
      const readAt = payload.readAt || new Date().toISOString();
      if (selectedPeerId && payload.readBy === selectedPeerId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.senderId === activeMeId && !m.readAt ? { ...m, readAt } : m,
          ),
        );
      }
      loadInbox(false);
    };

    const onTyping = (payload: {
      eventId?: string;
      peerId?: string;
      isTyping?: boolean;
    }) => {
      if (!selectedPeerId || payload.peerId !== selectedPeerId) return;
      setPeerTyping(Boolean(payload.isTyping));
      if (peerTypingTimerRef.current) clearTimeout(peerTypingTimerRef.current);
      if (payload.isTyping) {
        peerTypingTimerRef.current = setTimeout(() => setPeerTyping(false), 3500);
      }
    };

    const onPresence = (payload: { attendeeId?: string; online?: boolean }) => {
      if (!payload.attendeeId) return;
      if (payload.attendeeId === selectedPeerId) {
        setPeerOnline(Boolean(payload.online));
      }
      setInbox((prev) =>
        prev.map((item) =>
          item.peer.id === payload.attendeeId
            ? { ...item, isOnline: Boolean(payload.online) }
            : item,
        ),
      );
    };

    socket.on("chat:message", onIncomingMessage);
    socket.on("chat:read", onReadReceipt);
    socket.on("chat:typing", onTyping);
    socket.on("presence:update", onPresence);

    return () => {
      socket.off("chat:message", onIncomingMessage);
      socket.off("chat:read", onReadReceipt);
      socket.off("chat:typing", onTyping);
      socket.off("presence:update", onPresence);
    };
  }, [selectedPeerId, selectedEventId, activeMeId, loadInbox]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, peerTyping]);

  function openConversation(item: InboxItem) {
    setActivePeer(item.peer);
    setActiveMeId(item.meAttendeeId);
    setPeerOnline(item.isOnline);
    setSelectedEventId(item.eventId);
    setSelectedPeerId(item.peer.id);
    router.push(
      `/chats?eventId=${encodeURIComponent(item.eventId)}&peerId=${encodeURIComponent(item.peer.id)}`,
    );
  }

  function closeConversation() {
    setSelectedPeerId("");
    setActivePeer(null);
    router.push("/chats");
    loadInbox(false);
  }

  function handleTypingChange(value: string) {
    setText(value);
    const socket = getRealtimeSocket();
    if (!socket || !selectedPeerId) return;
    socket.emit("chat:typing", {
      eventId: selectedEventId,
      peerId: selectedPeerId,
      isTyping: value.trim().length > 0,
    });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit("chat:typing", {
        eventId: selectedEventId,
        peerId: selectedPeerId,
        isTyping: false,
      });
    }, 2000);
  }

  async function sendBody(raw: string) {
    const body = raw.trim();
    if (!body || !selectedPeerId || !selectedEventId || sending) return;
    setSending(true);
    setText("");

    const socket = getRealtimeSocket();
    socket?.emit("chat:typing", {
      eventId: selectedEventId,
      peerId: selectedPeerId,
      isTyping: false,
    });

    const tempId = `temp-${Date.now()}`;
    const optimistic: ChatMessage = {
      id: tempId,
      senderId: activeMeId,
      body,
      createdAt: new Date().toISOString(),
      readAt: null,
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      const { data } = await apiClient.post<{
        message: ChatMessage;
        meAttendeeId?: string;
      }>(`/events/${selectedEventId}/chat/${selectedPeerId}/messages`, { body });
      if (data?.meAttendeeId) setActiveMeId(data.meAttendeeId);
      if (data?.message) {
        setMessages((prev) => {
          const withoutTemp = prev.filter((m) => m.id !== tempId);
          return withoutTemp.some((m) => m.id === data.message.id)
            ? withoutTemp
            : [...withoutTemp, data.message];
        });
      }
      loadInbox(false);
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setText(body);
      showToast("Could not send message");
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    sendBody(text);
  }

  const totalUnread = useMemo(
    () => inbox.reduce((sum, item) => sum + item.unreadCount, 0),
    [inbox],
  );

  const filteredInbox = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inbox.filter((item) => {
      if (filter === "UNREAD" && item.unreadCount === 0) return false;
      if (filter === "CONNECTED" && item.hasMessages) return false;
      if (!q) return true;
      const fullName = `${item.peer.firstName} ${item.peer.lastName}`.toLowerCase();
      return (
        fullName.includes(q) ||
        (item.peer.company ?? "").toLowerCase().includes(q) ||
        (item.peer.designation ?? "").toLowerCase().includes(q) ||
        (item.lastMessage?.body ?? "").toLowerCase().includes(q) ||
        (item.eventName ?? "").toLowerCase().includes(q)
      );
    });
  }, [inbox, search, filter]);

  // ── FULL-SCREEN WHATSAPP CONVERSATION VIEW ───────────────────
  if (selectedPeerId && selectedEventId) {
    const peer =
      activePeer ??
      inbox.find(
        (i) => i.peer.id === selectedPeerId && i.eventId === selectedEventId,
      )?.peer ??
      null;
    const peerName = peer ? `${peer.firstName} ${peer.lastName}`.trim() : "Chat";
    const initials = peer
      ? `${peer.firstName?.[0] ?? ""}${peer.lastName?.[0] ?? ""}`.toUpperCase() || "V"
      : "V";

    return (
      <div className="fixed inset-0 z-50 flex justify-center bg-[#ECE5DD] dark:bg-[#050B14]">
        <div className="flex h-[100dvh] w-full max-w-[430px] flex-col bg-[#EFEAE2] dark:bg-[#08111E] sm:my-3 sm:h-[calc(100dvh-1.5rem)] sm:rounded-[30px] sm:border sm:border-[#DFD7C4] dark:sm:border-white/15 sm:shadow-2xl overflow-hidden">
          {/* WhatsApp-Style Top Header */}
          <header className="flex items-center justify-between gap-2 bg-[#0E1F3D] px-3 py-3 text-white shadow-md">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={closeConversation}
                aria-label="Back to Chats"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/10 transition-colors"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                </svg>
              </button>

              <div className="relative shrink-0">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0D9488] text-xs font-extrabold text-white">
                  {initials}
                </div>
                {peerOnline && (
                  <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0E1F3D] bg-emerald-400" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold leading-tight truncate">{peerName}</p>
                <p className="text-[11px] leading-tight truncate mt-0.5">
                  {peerTyping ? (
                    <span className="font-bold text-[#5EEAD4]">typing…</span>
                  ) : peerOnline ? (
                    <span className="font-semibold text-emerald-300">online</span>
                  ) : (
                    <span className="text-slate-300">
                      {[peer?.designation, peer?.company].filter(Boolean).join(" · ") ||
                        "Connected on VIMS"}
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {peer?.phone && (
                <a
                  href={`tel:${peer.phone}`}
                  aria-label="Call"
                  className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10 text-[#E6DEC8]"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />
                  </svg>
                </a>
              )}
              <Link
                href={`/profile/${selectedPeerId}`}
                aria-label="View profile"
                className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10 text-[#E6DEC8]"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                </svg>
              </Link>
            </div>
          </header>

          {/* WhatsApp Chat Wallpaper & Messages */}
          <div
            className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2"
            style={{
              backgroundImage:
                "radial-gradient(rgba(13, 148, 136, 0.08) 1px, transparent 1px)",
              backgroundSize: "18px 18px",
            }}
          >
            {loadingMessages ? (
              <div className="py-12 text-center text-xs text-muted-foreground">
                Loading messages…
              </div>
            ) : messages.length === 0 ? (
              <div className="py-8 flex flex-col items-center text-center space-y-3">
                <div className="rounded-2xl bg-white/90 dark:bg-[#0F1D32] border border-[#DFD7C4] dark:border-white/10 px-4 py-3 max-w-[88%] shadow-sm">
                  <p className="text-xs font-extrabold text-foreground">
                    Connected with {peerName}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed">
                    Messages are saved even if {peer?.firstName ?? "they"} are offline — they&apos;ll get an instant notification when they open VIMS.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                  {QUICK_STARTERS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => sendBody(starter)}
                      className="rounded-full bg-white dark:bg-[#132238] border border-[#0D9488]/35 px-3 py-1.5 text-[11px] font-bold text-[#0D9488] dark:text-[#5EEAD4] shadow-sm hover:bg-[#0D9488] hover:text-white transition-colors"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, idx) => {
                const mine = m.senderId === activeMeId;
                const prev = idx > 0 ? messages[idx - 1] : null;
                const dayLabel = formatDayDivider(m.createdAt);
                const prevDayLabel = prev ? formatDayDivider(prev.createdAt) : null;
                const showDateChip = dayLabel !== prevDayLabel;

                return (
                  <div key={m.id} className="space-y-1.5">
                    {showDateChip && (
                      <div className="flex justify-center py-1">
                        <span className="rounded-full bg-white/90 dark:bg-[#132238] border border-[#DFD7C4]/70 dark:border-white/10 px-3 py-0.5 text-[10px] font-bold text-muted-foreground shadow-sm">
                          {dayLabel}
                        </span>
                      </div>
                    )}
                    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                      <div
                        className={`relative max-w-[82%] rounded-2xl px-3.5 py-2 shadow-sm ${
                          mine
                            ? "bg-[#0D9488] dark:bg-[#0F766E] text-white rounded-tr-sm"
                            : "bg-white dark:bg-[#132238] text-foreground border border-[#DFD7C4]/80 dark:border-white/10 rounded-tl-sm"
                        }`}
                      >
                        <p className="text-[13px] leading-snug whitespace-pre-wrap break-words">
                          {m.body}
                        </p>
                        <div
                          className={`mt-1 flex items-center justify-end gap-0.5 text-[10px] ${
                            mine ? "text-white/80" : "text-muted-foreground"
                          }`}
                        >
                          <span className="tabular-nums">
                            {new Date(m.createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                          {mine && <MessageTicks read={Boolean(m.readAt)} />}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {peerTyping && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-tl-sm bg-white dark:bg-[#132238] border border-[#DFD7C4]/80 dark:border-white/10 px-3.5 py-2 shadow-sm">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0D9488] animate-bounce" />
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0D9488] animate-bounce [animation-delay:120ms]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0D9488] animate-bounce [animation-delay:240ms]" />
                  </span>
                </div>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* WhatsApp-Style Bottom Message Composer */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 bg-[#F7F4EE] dark:bg-[#0B1526] border-t border-[#DFD7C4] dark:border-white/10 px-3 py-2.5"
          >
            <input
              type="text"
              value={text}
              onChange={(e) => handleTypingChange(e.target.value)}
              placeholder={`Message ${peer?.firstName ?? ""}…`}
              className="flex-1 rounded-full border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#132238] px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-[#0D9488] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!text.trim() || sending}
              aria-label="Send message"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0D9488] text-white shadow-md hover:brightness-110 transition-all disabled:opacity-45"
            >
              <svg className="h-5 w-5 translate-x-0.5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z" />
              </svg>
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ── WHATSAPP-STYLE CHATS INBOX LIST ──────────────────────────
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-extrabold tracking-tight text-foreground">Chats</h1>
          {totalUnread > 0 && (
            <span className="rounded-full bg-[#0D9488] px-2.5 py-0.5 text-xs font-extrabold text-white tabular-nums">
              {totalUnread} unread
            </span>
          )}
        </div>
        <Link
          href="/connections"
          className="rounded-full border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] px-3 py-1.5 text-xs font-bold text-foreground"
        >
          My People ({inbox.length})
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
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search chats or connected people…"
          className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] pl-10 pr-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-[#0D9488] focus:outline-none"
        />
      </div>

      {/* WhatsApp-Style Filter Chips */}
      <div className="flex items-center gap-2">
        {(
          [
            { id: "ALL", label: "All" },
            { id: "UNREAD", label: `Unread${totalUnread > 0 ? ` (${totalUnread})` : ""}` },
            { id: "CONNECTED", label: "Start New" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
              filter === tab.id
                ? "bg-[#0D9488] text-white shadow-sm"
                : "bg-white dark:bg-[#0D1829] border border-[#DFD7C4] dark:border-white/10 text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Quick Connected People Row (1-tap to open chat) */}
      {inbox.length > 0 && !search && filter === "ALL" && (
        <div className="flex gap-3 overflow-x-auto pb-1 no-scrollbar">
          {inbox.slice(0, 12).map((item) => {
            const initials = `${item.peer.firstName?.[0] ?? ""}${item.peer.lastName?.[0] ?? ""}`.toUpperCase() || "V";
            return (
              <button
                key={`quick-${item.eventId}-${item.peer.id}`}
                type="button"
                onClick={() => openConversation(item)}
                className="flex w-16 shrink-0 flex-col items-center gap-1 group"
              >
                <div className="relative">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0E1F3D] text-xs font-extrabold text-[#E6DEC8] ring-2 ring-[#0D9488]/30 group-hover:scale-105 transition-transform">
                    {initials}
                  </div>
                  {item.isOnline && (
                    <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#F7F4EE] dark:border-[#050911] bg-emerald-500" />
                  )}
                  {item.unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#0D9488] px-1 text-[10px] font-black text-white">
                      {item.unreadCount}
                    </span>
                  )}
                </div>
                <span className="w-full truncate text-center text-[11px] font-semibold text-foreground">
                  {item.peer.firstName}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Conversations List */}
      {loadingInbox ? (
        <div className="py-12 text-center text-xs text-muted-foreground">Loading chats…</div>
      ) : filteredInbox.length === 0 ? (
        <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-8 text-center space-y-3">
          <p className="text-sm font-bold text-foreground">
            {filter === "UNREAD"
              ? "No unread messages"
              : inbox.length === 0
                ? "Connect with people to start chatting"
                : "No chats match your search"}
          </p>
          <p className="text-xs text-muted-foreground">
            {inbox.length === 0
              ? "Once someone accepts your connection request, they appear here automatically."
              : "Tap any connected person above to start a WhatsApp-style conversation."}
          </p>
          {inbox.length === 0 && (
            <Link
              href="/directory"
              className="inline-flex rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-extrabold text-white"
            >
              Browse Event Directory
            </Link>
          )}
        </div>
      ) : (
        <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] divide-y divide-[#EFE9DC] dark:divide-white/10 overflow-hidden shadow-sm">
          {filteredInbox.map((item) => {
            const initials =
              `${item.peer.firstName?.[0] ?? ""}${item.peer.lastName?.[0] ?? ""}`.toUpperCase() || "V";
            const hasUnread = item.unreadCount > 0;
            return (
              <button
                key={`${item.eventId}-${item.peer.id}`}
                type="button"
                onClick={() => openConversation(item)}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-[#F7F4EE]/70 dark:hover:bg-white/[0.04] transition-colors"
              >
                <div className="relative shrink-0">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0E1F3D] text-sm font-extrabold text-[#E6DEC8]">
                    {initials}
                  </div>
                  {item.isOnline && (
                    <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white dark:border-[#0D1829] bg-emerald-500" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={`text-sm truncate ${
                        hasUnread
                          ? "font-extrabold text-foreground"
                          : "font-bold text-foreground"
                      }`}
                    >
                      {item.peer.firstName} {item.peer.lastName}
                    </p>
                    <span
                      className={`shrink-0 text-[11px] tabular-nums ${
                        hasUnread
                          ? "font-extrabold text-[#0D9488] dark:text-[#5EEAD4]"
                          : "text-muted-foreground"
                      }`}
                    >
                      {item.lastMessage ? formatChatListTime(item.lastMessage.createdAt) : "Connected"}
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <p
                      className={`text-xs truncate ${
                        hasUnread
                          ? "font-semibold text-foreground"
                          : "text-muted-foreground"
                      }`}
                    >
                      {item.lastMessage ? (
                        <>
                          {item.lastMessage.isMine && (
                            <span
                              className={`mr-1 font-bold ${
                                item.lastMessage.readAt
                                  ? "text-sky-500"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {item.lastMessage.readAt ? "✓✓" : "✓"}
                            </span>
                          )}
                          {item.lastMessage.body}
                        </>
                      ) : (
                        `${item.peer.designation || "Member"}${item.peer.company ? ` · ${item.peer.company}` : ""} · Tap to chat`
                      )}
                    </p>

                    {hasUnread && (
                      <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[#0D9488] px-1.5 text-[10px] font-black text-white tabular-nums">
                        {item.unreadCount > 99 ? "99+" : item.unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function ChatsPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-xs text-muted-foreground">
          Loading chats…
        </div>
      }
    >
      <WhatsAppChatsInner />
    </Suspense>
  );
}
