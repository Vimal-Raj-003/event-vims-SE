"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";

interface OrganiserEvent {
  id: string;
  name: string;
  status: string;
}

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  sentAt: string;
  recipientCount: number;
}

export default function OrganiserAlertsPage() {
  const [events, setEvents] = useState<OrganiserEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  const [history, setHistory] = useState<AnnouncementItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    apiClient
      .get<OrganiserEvent[] | { data?: OrganiserEvent[] }>("/events")
      .then(({ data }) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
        setEvents(list);
        const live = list.find((e) => e.status === "PUBLISHED") ?? list[0];
        if (live) setSelectedEventId(live.id);
      })
      .catch(() => setEvents([]));
  }, []);

  const loadHistory = useCallback(async (eventId: string) => {
    if (!eventId) {
      setHistory([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const { data } = await apiClient.get<{ items?: AnnouncementItem[] } | AnnouncementItem[]>(
        `/events/${eventId}/announcements`,
      );
      const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
      setHistory(list);
    } catch {
      setHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (selectedEventId) loadHistory(selectedEventId);
  }, [selectedEventId, loadHistory]);

  async function handleSendAlert(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEventId || !title.trim() || !body.trim() || sending) return;
    setSending(true);
    try {
      await apiClient.post(`/events/${selectedEventId}/announcements`, {
        title: title.trim(),
        body: body.trim(),
      });
      setTitle("");
      setBody("");
      showToast("Live alert sent to all event attendees!");
      await loadHistory(selectedEventId);
    } catch {
      showToast("Could not send alert");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5 pb-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-foreground">Create Live Alert</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Push live notifications directly to attendees at your event.
        </p>
      </div>

      {/* Live Alert Composer */}
      <form
        onSubmit={handleSendAlert}
        className="rounded-3xl ios-glass p-4 space-y-3.5"
      >
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-foreground">Select Event</label>
          <select
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            required
            className="w-full rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-sm font-medium text-foreground focus:border-[#0E1F3D] focus:bg-white dark:focus:bg-white/10 focus:outline-none"
          >
            {events.length === 0 && <option value="">No events found</option>}
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name} ({ev.status === "PUBLISHED" ? "Live" : ev.status})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-foreground">Alert Title *</label>
          <input
            type="text"
            required
            maxLength={120}
            placeholder="e.g. Keynote starts in 10 mins — Hall A"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-sm text-foreground focus:border-[#0E1F3D] focus:bg-white dark:focus:bg-white/10 focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-foreground">Message *</label>
          <textarea
            required
            maxLength={500}
            rows={3}
            placeholder="Write your live event announcement…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-sm text-foreground focus:border-[#0E1F3D] focus:bg-white dark:focus:bg-white/10 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={!selectedEventId || !title.trim() || !body.trim() || sending}
          className="w-full rounded-2xl bg-[#0E1F3D] py-3.5 text-sm font-bold text-[#F7F4EE] shadow-md hover:bg-[#1B3B7A] disabled:opacity-50 transition-all"
        >
          {sending ? "Sending Alert…" : "Send Live Alert →"}
        </button>
      </form>

      {/* Sent Alerts History */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
            Sent Alerts ({history.length})
          </h2>
        </div>

        {loadingHistory ? (
          <p className="py-6 text-center text-xs text-muted-foreground">Loading…</p>
        ) : history.length === 0 ? (
          <div className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-6 text-center text-xs text-muted-foreground">
            No alerts sent for this event yet
          </div>
        ) : (
          <div className="space-y-2.5">
            {history.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl ios-glass p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[#0D9488]/10 px-2.5 py-0.5 text-[10px] font-bold text-[#0D9488]">
                    Sent to {item.recipientCount}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {new Date(item.sentAt).toLocaleString([], {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                <p className="text-sm font-bold text-foreground">{item.title}</p>
                <p className="text-xs text-muted-foreground leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
