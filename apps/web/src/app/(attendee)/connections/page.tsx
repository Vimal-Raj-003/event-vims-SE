"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { showToast } from "@/hooks/use-toast";

type NotificationKind = "request" | "announcement" | "activity";

interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  subtitle: string;
  detail: string;
  time: string;
  unread: boolean;
  initials?: string;
  actionState?: "pending" | "accepted" | "declined";
  profileId?: string;
}

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "n-1",
    kind: "request",
    title: "Arjun Mehta",
    subtitle: "VP of Engineering · CloudScale India",
    detail: "Sent you a connection request at TechSummit Bengaluru 2026",
    time: "2m ago",
    unread: true,
    initials: "AM",
    actionState: "pending",
    profileId: "m-1",
  },
  {
    id: "n-2",
    kind: "request",
    title: "Sneha Venkatesh",
    subtitle: "Enterprise Partnerships · Nexa Manufacturing",
    detail: "Wants to connect and exchange contact details",
    time: "18m ago",
    unread: true,
    initials: "SV",
    actionState: "pending",
    profileId: "m-4",
  },
  {
    id: "n-3",
    kind: "announcement",
    title: "Keynote Starting in 10 Minutes",
    subtitle: "TechSummit Bengaluru 2026 · Organiser",
    detail: "Head to Main Hall A for the opening keynote on AI & Enterprise Product Design.",
    time: "32m ago",
    unread: true,
  },
  {
    id: "n-4",
    kind: "activity",
    title: "Priya Nair viewed your profile",
    subtitle: "Co-Founder & CEO · FinBridge Labs",
    detail: "Scanned your digital business card QR code",
    time: "1h ago",
    unread: false,
    initials: "PN",
    profileId: "m-2",
  },
  {
    id: "n-5",
    kind: "announcement",
    title: "Networking Lounge & Coffee Open",
    subtitle: "TechSummit Bengaluru 2026 · Organiser",
    detail: "Meet fellow founders and speakers at the Courtyard Terrace until 5:30 PM.",
    time: "2h ago",
    unread: false,
  },
];

export default function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>(INITIAL_NOTIFICATIONS);
  const [filter, setFilter] = useState<"all" | "request" | "announcement">("all");

  // Merge live Organiser Broadcast Announcements from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem("vims:announcements");
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const liveAnnouncements: NotificationItem[] = parsed.map(
          (a: { id: string; event?: string; title: string; detail: string; time?: string; unread?: boolean }) => ({
            id: a.id,
            kind: "announcement",
            title: a.title,
            subtitle: `${a.event || "VIMS Event"} · Organiser Broadcast`,
            detail: a.detail,
            time: a.time || "Just now",
            unread: a.unread !== false,
          }),
        );
        setItems([...liveAnnouncements, ...INITIAL_NOTIFICATIONS]);
      }
    } catch {
      // ignore
    }
  }, []);

  const unreadCount = items.filter((i) => i.unread).length;

  const filtered = items.filter((item) => {
    if (filter === "all") return true;
    return item.kind === filter;
  });

  function markAllRead() {
    setItems((prev) => prev.map((x) => ({ ...x, unread: false })));
    showToast("All notifications marked as read");
  }

  function handleRequestAction(id: string, name: string, decision: "accepted" | "declined") {
    setItems((prev) =>
      prev.map((x) =>
        x.id === id ? { ...x, unread: false, actionState: decision } : x,
      ),
    );
    showToast(
      decision === "accepted"
        ? `Connected with ${name} — contact details unlocked`
        : `Request from ${name} declined`,
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold text-[#0A1628]">Notifications</h1>
            {unreadCount > 0 && (
              <span className="rounded-full bg-[#0E1F3D] px-2.5 py-0.5 text-[11px] font-extrabold text-[#E6DEC8]">
                {unreadCount} new
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#0E1F3D]/65">
            Connection requests, organiser announcements &amp; card activity
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={markAllRead}
            className="shrink-0 rounded-xl border border-[#DFD7C4] bg-white px-3 py-1.5 text-[11px] font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
          >
            Mark all read
          </button>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl border border-[#DFD7C4] bg-[#EFE9DC] p-1">
        {(
          [
            { key: "all", label: "All" },
            { key: "request", label: "Requests" },
            { key: "announcement", label: "Event Updates" },
          ] as const
        ).map((tab) => {
          const active = filter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`rounded-xl py-2 text-xs font-bold transition-all ${
                active
                  ? "bg-[#0E1F3D] text-[#E6DEC8] shadow-sm"
                  : "text-[#0E1F3D]/70 hover:text-[#0A1628]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Notifications List */}
      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-[#E6DEC8] bg-white p-10 text-center">
          <p className="text-sm font-bold text-[#0A1628]">You&apos;re all caught up</p>
          <p className="mt-1 text-xs text-[#0E1F3D]/60">
            New connection requests and event updates will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <div
              key={item.id}
              onClick={() => {
                if (item.unread) {
                  setItems((prev) =>
                    prev.map((x) => (x.id === item.id ? { ...x, unread: false } : x)),
                  );
                }
              }}
              className={`rounded-3xl border p-4 transition-all ${
                item.unread
                  ? "border-[#0E1F3D]/25 bg-white shadow-sm"
                  : "border-[#E6DEC8] bg-white/80"
              }`}
            >
              <div className="flex items-start gap-3">
                {/* Leading Icon / Avatar */}
                {item.initials ? (
                  <div className="relative shrink-0">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#0E1F3D] text-xs font-extrabold text-[#E6DEC8]">
                      {item.initials}
                    </div>
                    {item.unread && (
                      <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#0F766E]" />
                    )}
                  </div>
                ) : (
                  <div className="relative shrink-0">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EFE9DC] border border-[#DFD7C4] text-[#9A6B3F]">
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 110-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 01-1.44-4.282m3.102.069a18.03 18.03 0 01-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 018.835 2.535M10.34 6.66a23.847 23.847 0 008.835-2.535" />
                      </svg>
                    </div>
                    {item.unread && (
                      <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#9A6B3F]" />
                    )}
                  </div>
                )}

                {/* Content */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {item.profileId ? (
                        <Link
                          href={`/profile/${item.profileId}?from=notifications`}
                          className="text-sm font-extrabold text-[#0A1628] hover:text-[#1B3B7A] truncate block"
                        >
                          {item.title}
                        </Link>
                      ) : (
                        <p className="text-sm font-extrabold text-[#0A1628] truncate">
                          {item.title}
                        </p>
                      )}
                      <p className="text-[11px] font-semibold text-[#9A6B3F] truncate">
                        {item.subtitle}
                      </p>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-[#0E1F3D]/45">
                      {item.time}
                    </span>
                  </div>

                  <p className="mt-1.5 text-xs text-[#0E1F3D]/75 leading-relaxed">
                    {item.detail}
                  </p>

                  {/* Accept / Decline actions for incoming requests */}
                  {item.kind === "request" && (
                    <div className="mt-3 flex items-center gap-2">
                      {item.actionState === "pending" ? (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRequestAction(item.id, item.title, "accepted");
                            }}
                            className="rounded-xl bg-[#0E1F3D] px-4 py-1.5 text-xs font-bold text-[#E6DEC8] hover:bg-[#1B3B7A] transition-colors"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRequestAction(item.id, item.title, "declined");
                            }}
                            className="rounded-xl border border-[#DFD7C4] bg-[#F7F4EE] px-4 py-1.5 text-xs font-bold text-[#0E1F3D]/75 hover:bg-[#EFE9DC] transition-colors"
                          >
                            Decline
                          </button>
                        </>
                      ) : item.actionState === "accepted" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#0F766E]/10 border border-[#0F766E]/25 px-3 py-1 text-[11px] font-bold text-[#0F766E]">
                          ✓ Connected
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-[#EFE9DC] px-3 py-1 text-[11px] font-semibold text-[#0E1F3D]/55">
                          Declined
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
