"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface AuditLogEntry {
  id: string;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
  ip?: string | null;
  createdAt: string;
  organiser?: { name: string; email: string } | null;
}

const ENTITY_TABS = [
  { v: "", l: "All" },
  { v: "event", l: "Events" },
  { v: "organiser", l: "Organisers" },
  { v: "attendee", l: "Attendees" },
  { v: "data_deletion_request", l: "Deletions" },
  { v: "platform_settings", l: "Settings" },
];

const ENTITY_STYLE: Record<string, string> = {
  event: "bg-[#0D9488]/15 text-[#0D9488] dark:text-[#5EEAD4]",
  organiser: "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300",
  attendee: "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300",
  data_deletion_request: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
  platform_settings: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
};

function formatActionLabel(action: string): string {
  return action
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function AuditLogPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [entityType, setEntityType] = useState("");
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "25" });
      if (entityType) params.set("entityType", entityType);
      if (search.trim()) params.set("search", search.trim());
      if (dateFilter) params.set("date", dateFilter);

      const { data } = await apiClient.get<{
        data: AuditLogEntry[];
        meta: { totalItems: number; totalPages: number };
      }>(`/admin/audit-log?${params}`);

      setLogs(data.data ?? []);
      setTotalItems(data.meta?.totalItems ?? 0);
      setTotalPages(data.meta?.totalPages ?? 1);
    } catch {
      showToast("Could not load audit log");
    } finally {
      setLoading(false);
    }
  }, [page, entityType, search, dateFilter]);

  useEffect(() => {
    const t = setTimeout(loadLogs, 220);
    return () => clearTimeout(t);
  }, [loadLogs]);

  return (
    <div className="space-y-4 pb-6">
      {/* Header */}
      <div className="rounded-3xl bg-[#07101E] border border-[#E6DEC8]/20 p-5 text-white shadow-lg space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
            Governance Trail
          </span>
          <Link
            href="/admin/exports"
            className="rounded-xl bg-white/10 px-2.5 py-1 text-[10px] font-bold text-[#E6DEC8] hover:bg-white/20"
          >
            Exports →
          </Link>
        </div>
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">Audit Log</h1>
          <p className="mt-0.5 text-xs text-slate-300">
            {totalItems.toLocaleString()} recorded platform governance event
            {totalItems === 1 ? "" : "s"}.
          </p>
        </div>
      </div>

      {/* Search & Date + Entity Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="grid grid-cols-3 gap-2 lg:w-[440px]">
          <input
            type="search"
            placeholder="Search action…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="col-span-2 rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-3.5 py-2.5 text-xs text-foreground focus:border-[#0E1F3D] dark:focus:border-[#D4B483] focus:outline-none"
          />
          <input
            type="date"
            aria-label="Filter by date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-2.5 py-2 text-[11px] font-semibold text-foreground"
          />
        </div>

        {/* Entity Type Pills */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 lg:pb-0 no-scrollbar">
          {ENTITY_TABS.map((tab) => (
            <button
              key={tab.v}
              type="button"
              onClick={() => {
                setEntityType(tab.v);
                setPage(1);
              }}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                entityType === tab.v
                  ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                  : "bg-[#EFE9DC] dark:bg-white/10 text-foreground/75"
              }`}
            >
              {tab.l}
            </button>
          ))}
        </div>
      </div>

      {/* Log Entries */}
      {loading ? (
        <div className="flex min-h-[38vh] items-center justify-center">
          <LinkLoader label="Loading Audit Trail…" />
        </div>
      ) : logs.length === 0 ? (
        <div className="rounded-3xl ios-glass p-8 text-center">
          <p className="text-sm font-bold text-foreground">No audit entries found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try clearing the date or category filter.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {logs.map((log) => {
            const isOpen = expanded === log.id;
            const metaEntries = Object.entries(log.metadata ?? {}).filter(
              ([, v]) => v !== null && v !== undefined && v !== "",
            );
            return (
              <div key={log.id} className="rounded-2xl ios-glass overflow-hidden">
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : log.id)}
                  className="w-full p-3.5 text-left space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider ${
                        ENTITY_STYLE[log.entityType] ??
                        "bg-[#EFE9DC] dark:bg-white/10 text-[#9A6B3F] dark:text-[#D4B483]"
                      }`}
                    >
                      {log.entityType.replace(/_/g, " ")}
                    </span>
                    <span className="text-[10px] text-muted-foreground tabular-nums">
                      {new Date(log.createdAt).toLocaleString("en-GB", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>

                  <p className="text-xs font-extrabold text-foreground">
                    {formatActionLabel(log.action)}
                  </p>

                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span className="truncate">
                      {log.organiser
                        ? `${log.organiser.name} (${log.organiser.email})`
                        : log.actorRole || "System"}
                    </span>
                    <span className="text-[10px] font-bold text-[#0D9488] shrink-0">
                      {isOpen ? "Hide" : "Details"}
                    </span>
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-border/60 bg-[#FBF9F5]/80 dark:bg-white/[0.03] px-3.5 py-3 text-[11px] text-muted-foreground space-y-1">
                    {log.entityId && (
                      <p className="break-all">
                        <span className="font-bold text-foreground">Entity ID:</span> {log.entityId}
                      </p>
                    )}
                    {log.ip && (
                      <p>
                        <span className="font-bold text-foreground">IP:</span> {log.ip}
                      </p>
                    )}
                    {metaEntries.map(([k, v]) => (
                      <p key={k} className="break-words">
                        <span className="font-bold text-foreground capitalize">
                          {k.replace(/([A-Z])/g, " $1")}:
                        </span>{" "}
                        {typeof v === "object" ? JSON.stringify(v) : String(v)}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground pt-2">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="rounded-xl border border-border px-3 py-1.5 disabled:opacity-40"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="rounded-xl border border-border px-3 py-1.5 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
