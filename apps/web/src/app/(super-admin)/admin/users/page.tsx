"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface AdminUserRow {
  id: string;
  fullName: string;
  email: string;
  mobile: string | null;
  adminLoginId: string | null;
  status: "ACTIVE" | "BLOCKED" | "SUSPENDED" | "PENDING_VERIFICATION";
  blockedReason: string | null;
  emailVerifiedAt: string | null;
  capabilities: {
    attendee: boolean;
    organiser: boolean;
    admin: boolean;
  };
  defaultPortal: string;
  lastLoginAt: string | null;
  createdAt: string;
  eventsOwned: number;
  eventsAttended: number;
}

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
  BLOCKED: "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300",
  SUSPENDED: "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300",
  PENDING_VERIFICATION: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [capabilityFilter, setCapabilityFilter] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [blockingUser, setBlockingUser] = useState<AdminUserRow | null>(null);
  const [blockReason, setBlockReason] = useState("");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("pageSize", "100");
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter) params.set("status", statusFilter);
      if (capabilityFilter) params.set("capability", capabilityFilter);
      const { data } = await apiClient.get<{ data: AdminUserRow[]; meta?: { totalItems?: number } }>(
        `/admin/users?${params.toString()}`,
      );
      setUsers(data?.data ?? []);
      setTotal(data?.meta?.totalItems ?? data?.data?.length ?? 0);
    } catch {
      showToast("Could not load users");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, capabilityFilter]);

  useEffect(() => {
    const timer = setTimeout(() => loadUsers(), 200);
    return () => clearTimeout(timer);
  }, [loadUsers]);

  async function handleConfirmBlock() {
    if (!blockingUser || busyId) return;
    setBusyId(blockingUser.id);
    try {
      await apiClient.patch(`/admin/users/${blockingUser.id}/block`, {
        reason: blockReason.trim() || "Blocked by platform administrator.",
      });
      showToast(`${blockingUser.fullName} blocked`);
      setBlockingUser(null);
      setBlockReason("");
      await loadUsers();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not block user");
    } finally {
      setBusyId(null);
    }
  }

  async function handleUnblock(user: AdminUserRow) {
    if (busyId) return;
    setBusyId(user.id);
    try {
      await apiClient.patch(`/admin/users/${user.id}/unblock`);
      showToast(`${user.fullName} unblocked`);
      await loadUsers();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not unblock user");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Header Banner */}
      <div className="rounded-3xl bg-[#07101E] border border-[#E6DEC8]/20 p-5 text-white shadow-lg flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#5EEAD4]">
            Unified Identity Directory
          </span>
          <h1 className="mt-1.5 text-xl font-extrabold tracking-tight">User Management</h1>
          <p className="mt-0.5 text-xs text-slate-300">
            Manage all VIMS accounts, inspect dual Attendee + Organiser capabilities, and block or restore access.
          </p>
        </div>
        <div className="rounded-2xl bg-white/10 px-4 py-2.5 text-right">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">Total Users</p>
          <p className="text-2xl font-black text-white tabular-nums">{total}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-3.5 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-2.5">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, mobile, or VIMS-ADM ID…"
          className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-[#0D9488] focus:outline-none"
        />
        <select
          value={capabilityFilter}
          onChange={(e) => setCapabilityFilter(e.target.value)}
          className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs font-semibold text-foreground focus:border-[#0D9488] focus:outline-none"
        >
          <option value="">All Roles / Capabilities</option>
          <option value="ATTENDEE">Attendee</option>
          <option value="ORGANISER">Organiser</option>
          <option value="ADMIN">Admin</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs font-semibold text-foreground focus:border-[#0D9488] focus:outline-none"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="BLOCKED">Blocked</option>
          <option value="PENDING_VERIFICATION">Pending Verification</option>
        </select>
      </div>

      {loading ? (
        <div className="flex min-h-[35vh] items-center justify-center">
          <LinkLoader label="Loading users…" />
        </div>
      ) : users.length === 0 ? (
        <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-8 text-center">
          <p className="text-sm font-bold text-foreground">No matching users found</p>
          <p className="mt-1 text-xs text-muted-foreground">Try adjusting your search or filter criteria.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {users.map((u) => {
            const isBlocked = u.status === "BLOCKED" || u.status === "SUSPENDED";
            return (
              <div
                key={u.id}
                className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-extrabold text-foreground truncate">{u.fullName}</h2>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        STATUS_STYLE[u.status] ?? "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {u.status.replace("_", " ")}
                    </span>
                    {u.adminLoginId && (
                      <span className="rounded-full bg-[#BE123C]/12 border border-[#BE123C]/30 px-2 py-0.5 text-[10px] font-extrabold text-[#BE123C] dark:text-rose-300">
                        {u.adminLoginId}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-muted-foreground break-all">
                    {u.email}
                    {u.mobile ? ` · ${u.mobile}` : ""}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {u.capabilities.attendee && (
                      <span className="rounded-lg bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[10px] font-bold text-foreground">
                        Attendee ({u.eventsAttended} events)
                      </span>
                    )}
                    {u.capabilities.organiser && (
                      <span className="rounded-lg bg-[#0D9488]/15 px-2 py-0.5 text-[10px] font-bold text-[#0D9488] dark:text-[#5EEAD4]">
                        Organiser ({u.eventsOwned} owned)
                      </span>
                    )}
                    {u.capabilities.admin && (
                      <span className="rounded-lg bg-[#BE123C]/15 px-2 py-0.5 text-[10px] font-bold text-[#BE123C] dark:text-rose-300">
                        Admin
                      </span>
                    )}
                  </div>

                  {isBlocked && u.blockedReason && (
                    <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                      Block reason: {u.blockedReason}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isBlocked ? (
                    <button
                      type="button"
                      disabled={busyId === u.id}
                      onClick={() => handleUnblock(u)}
                      className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 transition-colors disabled:opacity-50"
                    >
                      {busyId === u.id ? "Restoring…" : "Unblock"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === u.id}
                      onClick={() => {
                        setBlockingUser(u);
                        setBlockReason("");
                      }}
                      className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2 text-xs font-extrabold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors disabled:opacity-50"
                    >
                      Block User
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Block Reason Modal */}
      {blockingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] p-5 shadow-2xl space-y-4">
            <div>
              <h3 className="text-base font-extrabold text-foreground">
                Block {blockingUser.fullName}?
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                This immediately blocks login and revokes active access across Attendee, Organiser, and Admin portals.
              </p>
            </div>
            <textarea
              rows={3}
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="Reason shown to the user (e.g. Policy violation or suspicious activity)"
              className="w-full rounded-xl border border-border bg-muted/30 p-3 text-xs text-foreground focus:border-rose-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBlockingUser(null)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-bold text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === blockingUser.id}
                onClick={handleConfirmBlock}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busyId === blockingUser.id ? "Blocking…" : "Confirm Block"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
