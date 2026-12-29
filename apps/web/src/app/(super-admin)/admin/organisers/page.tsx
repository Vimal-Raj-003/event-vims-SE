"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface Organiser {
  id: string;
  name: string;
  organisation: string;
  email: string;
  mobile: string;
  status: "ACTIVE" | "SUSPENDED";
  eventCount: number;
  totalAttendeeCount: number;
  createdAt: string;
}

const STATUS_TABS = [
  { v: "", l: "All" },
  { v: "ACTIVE", l: "Active" },
  { v: "SUSPENDED", l: "Suspended" },
];

export default function AdminOrganisersPage() {
  const [organisers, setOrganisers] = useState<Organiser[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [actionId, setActionId] = useState<string | null>(null);

  const fetchOrganisers = useCallback(async (p: number, q: string, s: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(p), pageSize: "20" });
      if (q.trim()) params.set("search", q.trim());
      if (s) params.set("status", s);
      const { data } = await apiClient.get<{
        data: Organiser[];
        meta: { totalPages: number; totalItems: number };
      }>(`/admin/organisers?${params}`);
      setOrganisers(data.data ?? []);
      setTotalPages(data.meta?.totalPages ?? 1);
      setTotalItems(data.meta?.totalItems ?? (data.data?.length ?? 0));
    } catch {
      showToast("Could not load organisers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => fetchOrganisers(page, search, status), 220);
    return () => clearTimeout(t);
  }, [page, search, status, fetchOrganisers]);

  async function toggle(org: Organiser) {
    setActionId(org.id);
    try {
      const action = org.status === "ACTIVE" ? "suspend" : "reactivate";
      await apiClient.patch(`/admin/organisers/${org.id}/${action}`);
      showToast(`${org.name} ${action === "suspend" ? "suspended" : "reactivated"}`);
      fetchOrganisers(page, search, status);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not update organiser status");
    } finally {
      setActionId(null);
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-foreground tracking-tight">Organisers</h1>
          <p className="text-xs text-muted-foreground">
            {totalItems} registered organiser{totalItems === 1 ? "" : "s"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchOrganisers(page, search, status)}
          className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 px-3 py-1.5 text-xs font-bold text-foreground"
        >
          Refresh
        </button>
      </div>

      {/* Search & Status Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <input
          type="search"
          placeholder="Search name, company, email, phone…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="w-full md:max-w-sm rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-2.5 text-sm text-foreground focus:border-[#0E1F3D] dark:focus:border-[#D4B483] focus:outline-none"
        />

        {/* Status Filter Pills */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 md:pb-0 no-scrollbar">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.v}
              type="button"
              onClick={() => {
                setStatus(tab.v);
                setPage(1);
              }}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                status === tab.v
                  ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                  : "bg-[#EFE9DC] dark:bg-white/10 text-foreground/75"
              }`}
            >
              {tab.l}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex min-h-[38vh] items-center justify-center">
          <LinkLoader />
        </div>
      ) : organisers.length === 0 ? (
        <div className="rounded-3xl ios-glass p-8 text-center">
          <p className="text-sm font-bold text-foreground">No organisers found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try adjusting your search or status filter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {organisers.map((org) => (
            <div key={org.id} className="rounded-2xl ios-glass p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-2">
                <Link
                  href={`/admin/organisers/${org.id}`}
                  className="flex items-center gap-2.5 min-w-0 flex-1 group"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0E1F3D] text-xs font-extrabold text-[#E6DEC8]">
                    {org.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-foreground truncate group-hover:text-[#0D9488] transition-colors">
                      {org.name}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">{org.organisation}</p>
                  </div>
                </Link>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    org.status === "ACTIVE"
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                      : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                  }`}
                >
                  {org.status}
                </span>
              </div>

              <p className="text-[11px] text-muted-foreground truncate">
                {org.email} · {org.mobile}
              </p>

              <div className="flex items-center justify-between pt-2 border-t border-border/60 gap-2">
                <div className="flex items-center gap-2.5 text-xs font-bold text-foreground">
                  <span>{org.eventCount} events</span>
                  <span className="text-muted-foreground">·</span>
                  <span>{org.totalAttendeeCount} attendees</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Link
                    href={`/admin/organisers/${org.id}`}
                    className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 px-2.5 py-1.5 text-[11px] font-bold text-foreground"
                  >
                    View
                  </Link>
                  <button
                    type="button"
                    onClick={() => toggle(org)}
                    disabled={actionId === org.id}
                    className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition-all disabled:opacity-50 ${
                      org.status === "ACTIVE"
                        ? "border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                        : "border border-emerald-300 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    {actionId === org.id ? "…" : org.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                  </button>
                </div>
              </div>
            </div>
          ))}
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
