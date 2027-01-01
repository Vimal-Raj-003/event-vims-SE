"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiClient } from "@/lib/api-client";

interface LiveLoginEntry {
  id: string;
  userId?: string | null;
  fullName: string;
  email: string;
  mobile: string;
  portal: string;
  action: string;
  eventSlug?: string | null;
  createdAt: string;
}

interface RecentDbChange {
  table: string;
  action: string;
  title: string;
  detail: string;
  portal: string;
  createdAt: string;
}

interface LiveLoginsResponse {
  serverTime: string;
  dbCounts: {
    users: number;
    organisers: number;
    attendees: number;
    events: number;
    publishedEvents: number;
    pendingEvents: number;
    connections: number;
    messages: number;
    totalLogins: number;
    todayLogins: number;
  };
  logins: LiveLoginEntry[];
  recentDbChanges: RecentDbChange[];
}

const PORTAL_BADGE: Record<string, string> = {
  super_admin: "bg-[#BE123C]/15 text-[#BE123C] dark:text-rose-300 border-[#BE123C]/30",
  organiser: "bg-[#0D9488]/15 text-[#0D9488] dark:text-[#5EEAD4] border-[#0D9488]/30",
  attendee: "bg-[#9A6B3F]/15 text-[#9A6B3F] dark:text-[#E6DEC8] border-[#9A6B3F]/30",
};

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function AdminLiveLoginsPage() {
  const [data, setData] = useState<LiveLoginsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [portalFilter, setPortalFilter] = useState<"all" | "attendee" | "organiser" | "super_admin">("all");
  const [tab, setTab] = useState<"logins" | "db">("logins");
  const [autoRefresh, setAutoRefresh] = useState(true);

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const { data: res } = await apiClient.get<LiveLoginsResponse>("/admin/live-logins");
      setData(res);
    } catch {
      // keep previous snapshot
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(true);
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => load(false), 6000);
    return () => clearInterval(id);
  }, [autoRefresh, load]);

  const filteredLogins = useMemo(() => {
    const list = data?.logins ?? [];
    if (portalFilter === "all") return list;
    return list.filter((l) => l.portal === portalFilter);
  }, [data?.logins, portalFilter]);

  const counts = data?.dbCounts;

  return (
    <div className="space-y-5 pb-8">
      {/* Header Banner */}
      <div className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-5 text-white shadow-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#5EEAD4]">
            <span className={`h-2 w-2 rounded-full ${autoRefresh ? "bg-emerald-400 animate-pulse" : "bg-slate-400"}`} />
            {autoRefresh ? "Live Sync · Every 6s" : "Auto-Refresh Paused"}
          </div>
          <h1 className="text-xl font-extrabold tracking-tight">Live Logins &amp; Activity</h1>
          <p className="text-xs text-slate-300">
            Real-time authentication and database activity across Web and Mobile portals.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className="rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20 transition-colors"
          >
            {autoRefresh ? "Pause Live" : "Resume Live"}
          </button>
          <button
            type="button"
            onClick={() => load(false)}
            className="rounded-xl bg-[#0D9488] px-3.5 py-2 text-xs font-extrabold text-white hover:brightness-110 transition-all"
          >
            Refresh Now
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: "Today Logins", value: counts?.todayLogins ?? 0, accent: "text-[#0D9488] dark:text-[#5EEAD4]" },
          { label: "Total Logins", value: counts?.totalLogins ?? 0, accent: "text-foreground" },
          { label: "Users", value: counts?.users ?? 0, accent: "text-foreground" },
          { label: "Attendees", value: counts?.attendees ?? 0, accent: "text-[#9A6B3F] dark:text-[#E6DEC8]" },
          { label: "Connections", value: counts?.connections ?? 0, accent: "text-emerald-600 dark:text-emerald-400" },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm"
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {kpi.label}
            </p>
            <p className={`mt-1 text-2xl font-black tabular-nums ${kpi.accent}`}>{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* View Switcher & Portal Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-1">
          <button
            type="button"
            onClick={() => setTab("logins")}
            className={`rounded-xl px-4 py-1.5 text-xs font-extrabold transition-colors ${
              tab === "logins"
                ? "bg-[#0E1F3D] text-[#F7F4EE]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Login Feed ({data?.logins.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab("db")}
            className={`rounded-xl px-4 py-1.5 text-xs font-extrabold transition-colors ${
              tab === "db"
                ? "bg-[#0E1F3D] text-[#F7F4EE]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Recent DB Activity ({data?.recentDbChanges.length ?? 0})
          </button>
        </div>

        {tab === "logins" && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                ["all", "All"],
                ["attendee", "Attendee"],
                ["organiser", "Organiser"],
                ["super_admin", "Super Admin"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPortalFilter(key)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                  portalFilter === key
                    ? "bg-[#0D9488] text-white"
                    : "border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-white/5 text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Content */}
      {loading && !data ? (
        <div className="py-16 text-center text-xs text-muted-foreground">Loading live activity…</div>
      ) : tab === "logins" ? (
        filteredLogins.length === 0 ? (
          <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-10 text-center text-xs text-muted-foreground">
            No login events recorded for this filter yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredLogins.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-extrabold text-foreground truncate">
                      {item.fullName || item.email}
                    </p>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                        PORTAL_BADGE[item.portal] ?? PORTAL_BADGE.attendee
                      }`}
                    >
                      {item.portal.replace("_", " ")}
                    </span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                      {item.action}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {item.email}
                    {item.mobile ? ` · ${item.mobile}` : ""}
                    {item.eventSlug ? ` · Event: ${item.eventSlug}` : ""}
                  </p>
                </div>
                <p className="shrink-0 text-[11px] font-semibold text-muted-foreground tabular-nums">
                  {formatTime(item.createdAt)}
                </p>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-2.5">
          {(data?.recentDbChanges ?? []).map((row, idx) => (
            <div
              key={`${row.table}-${row.createdAt}-${idx}`}
              className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="rounded-md bg-[#0E1F3D]/10 dark:bg-white/10 px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#0E1F3D] dark:text-[#E6DEC8]">
                    {row.table}
                  </span>
                  <span className="text-xs font-extrabold text-foreground truncate">{row.title}</span>
                  <span className="rounded-full bg-[#0D9488]/10 px-2 py-0.5 text-[10px] font-bold text-[#0D9488] dark:text-[#5EEAD4]">
                    {row.action}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground truncate">{row.detail}</p>
              </div>
              <p className="shrink-0 text-[11px] font-semibold text-muted-foreground tabular-nums">
                {formatTime(row.createdAt)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
