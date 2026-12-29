"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface OrganiserEvent {
  id: string;
  name: string;
  slug: string;
  venue: string;
  startAt: string;
  endAt: string;
  status: string;
  attendeeCount: number;
  connectionCount: number;
}

interface OrganiserDetail {
  id: string;
  name: string;
  organisation: string;
  email: string;
  mobile: string;
  status: "ACTIVE" | "SUSPENDED";
  emailVerifiedAt: string | null;
  createdAt: string;
  eventCount: number;
  supportTicketCount: number;
  announcementCount: number;
  totalAttendeeCount: number;
  totalConnectionCount: number;
  events: OrganiserEvent[];
}

const EVENT_STATUS_BADGE: Record<string, string> = {
  PUBLISHED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
  PENDING_APPROVAL: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  REJECTED: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
  DRAFT: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300",
  DELETED: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300",
};

export default function AdminOrganiserDetailPage() {
  const { organiserId } = useParams<{ organiserId: string }>();
  const [org, setOrg] = useState<OrganiserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get<OrganiserDetail>(`/admin/organisers/${organiserId}`);
      setOrg(data);
    } catch {
      setOrg(null);
    } finally {
      setLoading(false);
    }
  }, [organiserId]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleToggleStatus() {
    if (!org || toggling) return;
    setToggling(true);
    try {
      const action = org.status === "ACTIVE" ? "suspend" : "reactivate";
      await apiClient.patch(`/admin/organisers/${org.id}/${action}`);
      showToast(`${org.name} ${action === "suspend" ? "suspended" : "reactivated"}`);
      await load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not update status");
    } finally {
      setToggling(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <LinkLoader label="Loading Organiser…" />
      </div>
    );
  }

  if (!org) {
    return (
      <div className="rounded-3xl ios-glass p-8 text-center space-y-3">
        <p className="text-sm font-extrabold text-destructive">Organiser not found</p>
        <Link
          href="/admin/organisers"
          className="inline-block rounded-xl bg-[#0E1F3D] px-4 py-2 text-xs font-bold text-[#F7F4EE]"
        >
          Back to Organisers
        </Link>
      </div>
    );
  }

  const initials = org.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start pb-6">
      <div className="lg:col-span-5 space-y-4">
      {/* Dark Hero Card */}
      <div className="rounded-3xl bg-[#07101E] border border-[#E6DEC8]/20 p-5 text-white shadow-lg space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#D4B483]/20 border border-[#D4B483]/40 text-sm font-extrabold text-[#E6DEC8]">
              {initials}
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold leading-snug truncate">{org.name}</h1>
              <p className="text-xs text-slate-300 truncate">{org.organisation}</p>
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
              org.status === "ACTIVE"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                : "bg-rose-500/20 text-rose-300 border border-rose-400/30"
            }`}
          >
            {org.status}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            { l: "Events", v: org.eventCount },
            { l: "Attendees", v: org.totalAttendeeCount },
            { l: "Links", v: org.totalConnectionCount },
          ].map((stat) => (
            <div key={stat.l} className="rounded-2xl bg-white/10 py-2.5">
              <p className="text-lg font-extrabold tabular-nums">{stat.v.toLocaleString()}</p>
              <p className="text-[10px] text-slate-300">{stat.l}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 gap-2">
        <Link
          href={`/admin/events/new?organiserId=${encodeURIComponent(org.id)}`}
          className="rounded-2xl bg-[#0D9488] py-3 text-center text-xs font-extrabold text-white shadow-sm hover:brightness-110 transition-all"
        >
          + Create Event
        </Link>
        <button
          type="button"
          disabled={toggling}
          onClick={handleToggleStatus}
          className={`rounded-2xl py-3 text-xs font-extrabold transition-all disabled:opacity-50 ${
            org.status === "ACTIVE"
              ? "border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
              : "border border-emerald-300 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          }`}
        >
          {toggling ? "Updating…" : org.status === "ACTIVE" ? "Suspend Account" : "Reactivate Account"}
        </button>
      </div>

      {/* Contact & Governance Info */}
      <div className="rounded-2xl ios-glass p-4 space-y-2.5">
        <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">
          Contact &amp; Account Details
        </h2>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="col-span-2">
            <p className="font-bold text-muted-foreground">Email</p>
            <p className="text-foreground break-all">{org.email}</p>
          </div>
          <div>
            <p className="font-bold text-muted-foreground">Mobile</p>
            <p className="text-foreground">{org.mobile || "—"}</p>
          </div>
          <div>
            <p className="font-bold text-muted-foreground">Joined</p>
            <p className="text-foreground">
              {new Date(org.createdAt).toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </p>
          </div>
          <div>
            <p className="font-bold text-muted-foreground">Support Tickets</p>
            <p className="text-foreground">{org.supportTicketCount}</p>
          </div>
          <div>
            <p className="font-bold text-muted-foreground">Announcements</p>
            <p className="text-foreground">{org.announcementCount}</p>
          </div>
        </div>
      </div>
      </div>

      {/* Organiser's Events */}
      <section className="lg:col-span-7 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-foreground">
            Events ({org.events.length})
          </h2>
          <Link href="/admin/events" className="text-xs font-bold text-[#0D9488]">
            All events →
          </Link>
        </div>

        {org.events.length === 0 ? (
          <div className="rounded-2xl ios-glass p-6 text-center">
            <p className="text-xs font-bold text-foreground">No events yet</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Create an event on behalf of this organiser above.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {org.events.map((ev) => (
              <Link
                key={ev.id}
                href={`/admin/events/${ev.id}`}
                className="block rounded-2xl ios-glass p-3.5 space-y-1.5 hover:border-[#0D9488]/40 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                      EVENT_STATUS_BADGE[ev.status] ?? "bg-muted text-muted-foreground"
                    }`}
                  >
                    {ev.status === "PENDING_APPROVAL" ? "Pending" : ev.status}
                  </span>
                  <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                    {ev.attendeeCount} attendees · {ev.connectionCount} links
                  </span>
                </div>
                <p className="text-xs font-extrabold text-foreground">{ev.name}</p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {ev.venue} ·{" "}
                  {new Date(ev.startAt).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
