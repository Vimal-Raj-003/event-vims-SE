"use client";

import { useEffect, useRef, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { getRealtimeSocket } from "@/lib/realtime-socket";
import { useAuthStore } from "@/lib/stores/auth-store";
import { showToast } from "@/hooks/use-toast";

interface ChatMessageItem {
  id: string;
  senderId: string;
  body: string;
  createdAt: string;
  readAt?: string | null;
}

interface ChatSheetProps {
  eventId: string;
  peer: {
    id: string;
    firstName: string;
    lastName: string;
    designation: string;
    company: string;
  } | null;
  onClose: () => void;
}

export function ChatSheet({ eventId, peer, onClose }: ChatSheetProps) {
  const meId = useAuthStore((s) => s.user?.id) ?? "";
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!peer || !eventId) return;
    let active = true;
    setLoading(true);
    apiClient
      .get<{ messages?: ChatMessageItem[] }>(
        `/events/${eventId}/chat/${peer.id}/messages`,
      )
      .then(({ data }) => {
        if (active) setMessages(data?.messages ?? []);
      })
      .catch(() => {
        if (active) setMessages([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const socket = getRealtimeSocket();
    const onIncoming = (payload: {
      eventId?: string;
      peerId?: string;
      message?: ChatMessageItem;
    }) => {
      if (!active || !payload?.message) return;
      if (payload.peerId !== peer.id && payload.message.senderId !== peer.id) return;
      setMessages((prev) =>
        prev.some((m) => m.id === payload.message!.id) ? prev : [...prev, payload.message!],
      );
    };
    socket?.on("chat:message", onIncoming);

    return () => {
      active = false;
      socket?.off("chat:message", onIncoming);
    };
  }, [eventId, peer]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  if (!peer) return null;

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!peer || !text.trim() || sending) return;
    const body = text.trim();
    setSending(true);
    setText("");
    try {
      const { data } = await apiClient.post<{ message: ChatMessageItem }>(
        `/events/${eventId}/chat/${peer.id}/messages`,
        { body },
      );
      if (data?.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message],
        );
      }
    } catch {
      setText(body);
      showToast("Could not send message");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-sm">
      <div className="flex h-[78vh] w-full max-w-[430px] flex-col rounded-t-[28px] border-t border-[#DFD7C4] dark:border-white/15 bg-[#F7F4EE] dark:bg-[#08101E] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E6DEC8] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-foreground truncate">
              {peer.firstName} {peer.lastName}
            </p>
            <p className="text-[11px] text-muted-foreground truncate">
              {peer.designation} · {peer.company}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-muted/60 px-3 py-1 text-xs font-bold text-foreground"
          >
            Close
          </button>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
          {loading ? (
            <p className="py-10 text-center text-xs text-muted-foreground">Loading chat…</p>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center space-y-1">
              <p className="text-xs font-bold text-foreground">Start a conversation</p>
              <p className="text-[11px] text-muted-foreground">
                Say hi to {peer.firstName} and set up a quick meetup!
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.senderId === meId;
              return (
                <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                      mine
                        ? "bg-[#0E1F3D] text-[#F7F4EE] rounded-br-md"
                        : "bg-white dark:bg-[#132238] text-foreground border border-[#DFD7C4] dark:border-white/10 rounded-bl-md"
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    <p
                      className={`mt-1 text-[9px] ${
                        mine ? "text-[#E6DEC8]/70 text-right" : "text-muted-foreground"
                      }`}
                    >
                      {new Date(m.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="flex items-center gap-2 border-t border-[#E6DEC8] dark:border-white/10 bg-white dark:bg-[#0D1829] p-3"
        >
          <input
            type="text"
            placeholder={`Message ${peer.firstName}…`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="flex-1 rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 text-xs text-foreground focus:border-[#0D9488] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!text.trim() || sending}
            className="shrink-0 rounded-2xl bg-[#0D9488] px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-50"
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
