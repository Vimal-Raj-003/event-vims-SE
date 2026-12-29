"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiClient } from "@/lib/api-client";
import { subscribeLiveEvents } from "@/lib/live-stream";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface EventItem {
  id: string;
  name: string;
  status: string;
  startAt: string;
  endAt: string;
  venue: string;
  attendeeCount?: number;
  expectedCount?: number;
  slug: string;
  _count?: { attendees?: number };
}

const STATUS_ORDER: Record<string, number> = {
  PENDING_APPROVAL: 0,
  PUBLISHED: 1,
  DRAFT: 2,
  REJECTED: 3,
  ENDED: 4,
  DELETED: 5,
};

export default function OrganiserEventsPage() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"ALL" | "PENDING_APPROVAL" | "PUBLISHED" | "REJECTED">("ALL");
  const [search, setSearch] = useState("");

  const loadEvents = useCallback(() => {
    apiClient
      .get<EventItem[] | { data?: EventItem[] }>("/events")
      .then(({ data }) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
        setEvents(list);
      })
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadEvents();
    return subscribeLiveEvents({
      onEventApproved: (p) => {
        showToast(p?.name ? `"${p.name}" approved & live!` : "Event approved by Admin!");
        loadEvents();
      },
      onEventRejected: (p) => {
        showToast(p?.name ? `"${p.name}" was declined.` : "Event request declined.");
        loadEvents();
      },
    });
  }, [loadEvents]);

  const orderedEvents = useMemo(() => {
    return [...events]
      .filter((ev) => {
        if (filter !== "ALL" && ev.status !== filter) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          return (
            ev.name.toLowerCase().includes(q) ||
            (ev.venue ?? "").toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const oa = STATUS_ORDER[a.status] ?? 9;
        const ob = STATUS_ORDER[b.status] ?? 9;
        if (oa !== ob) return oa - ob;
        return new Date(b.startAt).getTime() - new Date(a.startAt).getTime();
      });
  }, [events, filter, search]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LinkLoader />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-foreground">My Events</h1>
          <p className="text-xs text-muted-foreground">{events.length} events organised</p>
        </div>
        <Link
          href="/events/new"
          className="rounded-xl bg-[#0E1F3D] px-3.5 py-2 text-xs font-bold text-[#F7F4EE]"
        >
          + New
        </Link>
      </div>

      {/* Search */}
      <input
        type="text"
        placeholder="Search your events…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-2.5 text-sm text-foreground focus:border-[#0E1F3D] focus:outline-none"
      />

      {/* Order / Status Filter Pills */}
      <div className="grid grid-cols-4 gap-1 rounded-2xl bg-[#EFE9DC] dark:bg-white/10 p-1">
        {(
          [
            { k: "ALL", label: "All" },
            { k: "PENDING_APPROVAL", label: "Pending" },
            { k: "PUBLISHED", label: "Live" },
            { k: "REJECTED", label: "Rejected" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.k}
            type="button"
            onClick={() => setFilter(tab.k)}
            className={`rounded-xl py-1.5 text-xs font-bold transition-all ${
              filter === tab.k
                ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                : "text-[#0E1F3D]/70 dark:text-slate-300"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Ordered Event Cards */}
      {orderedEvents.length === 0 ? (
        <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-8 text-center">
          <p className="text-sm font-bold text-foreground">No events found</p>
        </div>
      ) : (
        <div className="space-y-3">
          {orderedEvents.map((ev, idx) => {
            const count = ev.attendeeCount ?? ev._count?.attendees ?? 0;
            const dateStr = new Date(ev.startAt).toLocaleDateString("en-GB", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            });
            return (
              <Link
                key={ev.id}
                href={`/events/${ev.id}`}
                className="block rounded-2xl ios-glass p-4 hover:border-[#0E1F3D]/40 transition-all"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-extrabold text-[#9A6B3F] dark:text-[#D4B483]">
                        #{idx + 1}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          ev.status === "PUBLISHED"
                            ? "bg-emerald-100 text-emerald-800"
                            : ev.status === "PENDING_APPROVAL"
                              ? "bg-amber-100 text-amber-800"
                              : ev.status === "REJECTED"
                                ? "bg-rose-100 text-rose-800"
                                : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {ev.status === "PUBLISHED"
                          ? "Live"
                          : ev.status === "PENDING_APPROVAL"
                            ? "Pending Admin"
                            : ev.status === "REJECTED"
                              ? "Rejected"
                              : ev.status}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-extrabold text-foreground truncate">
                      {ev.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground truncate">
                      {ev.venue} · {dateStr}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-lg font-extrabold text-foreground tabular-nums">{count}</p>
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Members</p>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
