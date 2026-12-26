"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { apiClient } from "@/lib/api-client";

interface Log {
  id: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId?: string;
  metadata: Record<string, unknown>;
  ip?: string;
  createdAt: string;
  organiser?: { name: string; email: string };
}

const DEFAULT_AUDIT_TRAIL: Log[] = [
  {
    id: "aud-demo-1",
    actorRole: "Super Admin",
    action: "Approved & Activated Event QR — TechSummit Bengaluru 2026",
    entityType: "Event QR Approval",
    entityId: "demo-event-2026",
    metadata: { organiser: "TechConnect India", venue: "Sheraton Grand, Bengaluru", decision: "APPROVED" },
    createdAt: new Date(Date.now() - 35 * 60 * 1000).toISOString(),
    organiser: { name: "Super Admin", email: "superadmin@test.com" },
  },
  {
    id: "aud-demo-2",
    actorRole: "Super Admin",
    action: "Exported 3 attendee(s) — TechSummit Bengaluru 2026 (All Categories)",
    entityType: "Data Export",
    metadata: { detail: "File: vims-techsummit-bengaluru-2026-attendees.csv" },
    createdAt: new Date(Date.now() - 80 * 60 * 1000).toISOString(),
    organiser: { name: "Super Admin", email: "superadmin@test.com" },
  },
  {
    id: "aud-demo-3",
    actorRole: "Super Admin",
    action: "Exported 2 attendee(s) — All Events (Manufacturing)",
    entityType: "Data Export",
    metadata: { detail: "File: vims-all-events-manufacturing.csv" },
    createdAt: new Date(Date.now() - 190 * 60 * 1000).toISOString(),
    organiser: { name: "Super Admin", email: "superadmin@test.com" },
  },
];

export default function AuditLogPage() {
  const [apiLogs, setApiLogs] = useState<Log[]>([]);
  const [localLogs, setLocalLogs] = useState<Log[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | "Event QR Approval" | "Data Export">("ALL");
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("vims:audit_trail");
      const parsed = raw ? (JSON.parse(raw) as Log[]) : [];
      if (Array.isArray(parsed)) setLocalLogs(parsed);
    } catch {
      // ignore
    }
  }, []);

  const loadApi = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get<{ data: Log[] }>("/admin/audit-log?page=1&pageSize=25");
      setApiLogs(Array.isArray(data?.data) ? data.data : []);
    } catch {
      setApiLogs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadApi();
  }, [loadApi]);

  const combinedLogs = useMemo(() => {
    const merged = [...localLogs, ...apiLogs];
    const base = merged.length > 0 ? merged : DEFAULT_AUDIT_TRAIL;
    return base.filter((log) => {
      if (categoryFilter !== "ALL" && log.entityType !== categoryFilter) return false;
      if (dateFilter && !log.createdAt.startsWith(dateFilter)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          log.action.toLowerCase().includes(q) ||
          log.entityType.toLowerCase().includes(q) ||
          (log.organiser?.email ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [localLogs, apiLogs, categoryFilter, dateFilter, search]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      {/* Header */}
      <div className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-6 text-white shadow-xl shadow-[#0A1628]/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="vims-glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#E6DEC8]">
            Super Admin · Governance
          </span>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-white">
            Approval &amp; Export Audit Trail
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Track every Event QR approval decision and every attendee Excel export in one timeline.
          </p>
        </div>
        <Link href="/admin/exports" className="btn-primary shrink-0 px-4 py-2.5 text-xs font-extrabold">
          Open Data Export →
        </Link>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="inline-flex rounded-full border border-[#DFD7C4] dark:border-white/15 bg-[#EFE9DC] dark:bg-white/5 p-1">
          {(["ALL", "Event QR Approval", "Data Export"] as const).map((tab) => {
            const active = categoryFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setCategoryFilter(tab)}
                className={`rounded-full px-4 py-1.5 text-xs font-extrabold transition-all ${
                  active
                    ? "bg-[#0E1F3D] dark:bg-[#E6DEC8] text-[#E6DEC8] dark:text-[#0A1628]"
                    : "text-[#0E1F3D]/70 dark:text-slate-300"
                }`}
              >
                {tab === "ALL" ? "All Activity" : tab === "Event QR Approval" ? "QR Approvals" : "Data Exports"}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Filter by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            onClick={(e) => (e.currentTarget as HTMLInputElement).showPicker?.()}
            className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-xs font-semibold text-[#0A1628] dark:text-[#F5F0E6] cursor-pointer"
          />
          <input
            type="search"
            aria-label="Search audit log"
            placeholder="Search approvals or exports…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="sm:w-64 rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2 text-xs font-semibold text-[#0A1628] dark:text-[#F5F0E6]"
          />
        </div>
      </div>

      {/* Audit Trail Cards */}
      <div className="space-y-3">
        {loading && combinedLogs.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">Loading audit trail…</div>
        ) : combinedLogs.length === 0 ? (
          <div className="rounded-3xl ios-glass p-10 text-center text-sm text-[#0E1F3D]/65 dark:text-slate-400">
            No matching audit entries found.
          </div>
        ) : (
          combinedLogs.map((log) => {
            const isExport = log.entityType === "Data Export";
            return (
              <div
                key={log.id}
                className="rounded-2xl ios-glass border border-[#E6DEC8] dark:border-white/10 overflow-hidden"
              >
                <button
                  type="button"
                  className="w-full px-5 py-4 text-left transition-colors"
                  onClick={() => setExpanded(expanded === log.id ? null : log.id)}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${
                          isExport
                            ? "bg-[#0D9488]/15 text-[#0D9488] dark:text-[#5EEAD4]"
                            : "bg-[#EFE9DC] dark:bg-white/10 text-[#9A6B3F] dark:text-[#D4B483]"
                        }`}
                      >
                        {log.entityType}
                      </span>
                      <span className="truncate text-sm font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                        {log.action}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-xs text-[#0E1F3D]/60 dark:text-slate-400">
                      {log.actorRole && <span className="font-bold">{log.actorRole}</span>}
                      <span>{new Date(log.createdAt).toLocaleString("en-GB")}</span>
                    </div>
                  </div>
                  {log.organiser && (
                    <p className="mt-1 text-xs text-[#0E1F3D]/60 dark:text-slate-400">
                      {log.organiser.name} · {log.organiser.email}
                    </p>
                  )}
                </button>
                {expanded === log.id && (
                  <div className="border-t border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5]/80 dark:bg-white/[0.03] px-5 py-3 text-xs text-[#0E1F3D]/75 dark:text-slate-300 space-y-1">
                    {log.entityId && (
                      <p>
                        <span className="font-bold">Reference ID:</span> {log.entityId}
                      </p>
                    )}
                    {Object.entries(log.metadata ?? {}).map(([k, v]) => (
                      <p key={k}>
                        <span className="font-bold capitalize">{k}:</span> {String(v)}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
