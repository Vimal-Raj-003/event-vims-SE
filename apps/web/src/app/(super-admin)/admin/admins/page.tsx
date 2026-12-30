"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface AdminAccountRow {
  userId: string;
  superAdminId: string | null;
  fullName: string;
  email: string;
  mobile: string | null;
  adminLoginId: string | null;
  status: "ACTIVE" | "BLOCKED" | "SUSPENDED";
  lastLoginAt: string | null;
  createdAt: string;
}

export default function AdminManagementPage() {
  const [admins, setAdmins] = useState<AdminAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [adminLoginId, setAdminLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState("");

  const loadAdmins = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get<{ data: AdminAccountRow[] }>("/admin/admins");
      setAdmins(data?.data ?? []);
    } catch {
      showToast("Could not load admin accounts");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);

  async function handleCreateAdmin(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFormError("");
    setSubmitting(true);
    try {
      const { data } = await apiClient.post<{ adminLoginId?: string }>("/admin/admins", {
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        mobile: mobile.trim() || undefined,
        adminLoginId: adminLoginId.trim().toUpperCase() || undefined,
        password,
      });
      showToast(`Admin created (${data?.adminLoginId ?? "ready"})`);
      setShowCreate(false);
      setFullName("");
      setEmail("");
      setMobile("");
      setAdminLoginId("");
      setPassword("");
      await loadAdmins();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data
        ?.message;
      setFormError(Array.isArray(msg) ? msg.join(", ") : msg ?? "Could not create admin account.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStatus(admin: AdminAccountRow) {
    if (busyId) return;
    const nextStatus = admin.status === "ACTIVE" ? "BLOCKED" : "ACTIVE";
    setBusyId(admin.userId);
    try {
      await apiClient.patch(`/admin/admins/${admin.userId}/status`, { status: nextStatus });
      showToast(
        nextStatus === "ACTIVE"
          ? `${admin.fullName} restored`
          : `${admin.fullName} disabled`,
      );
      await loadAdmins();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not update admin status");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="rounded-3xl bg-[#07101E] border border-[#E6DEC8]/20 p-5 text-white shadow-lg flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex rounded-full bg-[#BE123C]/25 border border-[#BE123C]/40 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-200">
            Authorised Access Only
          </span>
          <h1 className="mt-1.5 text-xl font-extrabold tracking-tight">Admin Management</h1>
          <p className="mt-0.5 text-xs text-slate-300">
            Admins have no public signup. Create or manage authorised administrators with assigned Admin Login IDs (e.g. VIMS-ADM-001).
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError("");
            setShowCreate(true);
          }}
          className="rounded-xl bg-[#0D9488] px-4 py-2.5 text-xs font-extrabold text-white shadow-md hover:brightness-110 transition-all"
        >
          + Add Authorised Admin
        </button>
      </div>

      {loading ? (
        <div className="flex min-h-[35vh] items-center justify-center">
          <LinkLoader label="Loading admins…" />
        </div>
      ) : (
        <div className="space-y-2.5">
          {admins.map((a) => {
            const active = a.status === "ACTIVE";
            return (
              <div
                key={a.userId}
                className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-extrabold text-foreground">{a.fullName}</h2>
                    {a.adminLoginId && (
                      <span className="rounded-full bg-[#0E1F3D] text-[#E6DEC8] px-2.5 py-0.5 text-[10px] font-extrabold tracking-wider">
                        {a.adminLoginId}
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        active
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-rose-100 text-rose-700"
                      }`}
                    >
                      {a.status}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {a.email}
                    {a.mobile ? ` · ${a.mobile}` : ""}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Last login: {a.lastLoginAt ? new Date(a.lastLoginAt).toLocaleString() : "Never"}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={busyId === a.userId}
                  onClick={() => handleToggleStatus(a)}
                  className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-colors disabled:opacity-50 ${
                    active
                      ? "border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      : "bg-emerald-600 text-white"
                  }`}
                >
                  {busyId === a.userId ? "Updating…" : active ? "Disable Admin" : "Restore Admin"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Authorised Admin Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreateAdmin}
            className="w-full max-w-md rounded-3xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] p-5 shadow-2xl space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-foreground">Create Authorised Admin</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="text-xs font-bold text-muted-foreground"
              >
                ✕
              </button>
            </div>

            {formError && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {formError}
              </div>
            )}

            <div className="space-y-2.5">
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Priya Nair"
                  className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">Admin Email *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="priya@vims.events"
                  className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">Mobile (optional)</label>
                  <input
                    type="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Admin ID (auto if blank)
                  </label>
                  <input
                    type="text"
                    value={adminLoginId}
                    onChange={(e) => setAdminLoginId(e.target.value)}
                    placeholder="VIMS-ADM-002"
                    className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs uppercase text-foreground"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Initial Password (min 8 chars) *
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a strong password"
                  className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-bold text-foreground"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50"
              >
                {submitting ? "Creating…" : "Create Admin"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
