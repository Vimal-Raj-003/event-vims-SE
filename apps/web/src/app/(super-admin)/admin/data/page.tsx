"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

type DataTab = "attendees" | "organisers" | "users" | "admins";

interface AttendeeRow {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string;
  company: string;
  designation: string;
  industry: string;
  city: string;
  role: string;
  isPaused: boolean;
  eventName: string;
}

interface OrganiserRow {
  id: string;
  name: string;
  organisation: string;
  email: string;
  mobile: string;
  status: string;
  eventCount?: number;
  _count?: { events: number };
}

interface UserRow {
  id: string;
  fullName: string;
  email: string;
  mobile: string | null;
  adminLoginId: string | null;
  status: string;
  blockedReason: string | null;
  capabilities: { attendee: boolean; organiser: boolean; admin: boolean };
  eventsOwned: number;
  eventsAttended: number;
}

interface AdminRow {
  userId: string;
  fullName: string;
  email: string;
  mobile: string | null;
  adminLoginId: string | null;
  status: string;
  lastLoginAt: string | null;
}

function AdminDataContent() {
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as DataTab) || "attendees";

  const [tab, setTab] = useState<DataTab>(
    ["attendees", "organisers", "users", "admins"].includes(initialTab)
      ? initialTab
      : "attendees",
  );
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [attendees, setAttendees] = useState<AttendeeRow[]>([]);
  const [organisers, setOrganisers] = useState<OrganiserRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [admins, setAdmins] = useState<AdminRow[]>([]);

  // Edit Modals
  const [editingAttendee, setEditingAttendee] = useState<AttendeeRow | null>(null);
  const [editingOrganiser, setEditingOrganiser] = useState<OrganiserRow | null>(null);
  const [showCreateAdmin, setShowCreateAdmin] = useState(false);
  const [newAdmin, setNewAdmin] = useState({
    fullName: "",
    email: "",
    mobile: "",
    adminLoginId: "",
    password: "",
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = search.trim() ? `&search=${encodeURIComponent(search.trim())}` : "";
      if (tab === "attendees") {
        const { data } = await apiClient.get<{ data: AttendeeRow[] }>(
          `/admin/attendees?pageSize=60${qs}`,
        );
        setAttendees(data?.data ?? []);
      } else if (tab === "organisers") {
        const { data } = await apiClient.get<{ data: OrganiserRow[] }>(
          `/admin/organisers?pageSize=60${qs}`,
        );
        setOrganisers(data?.data ?? []);
      } else if (tab === "users") {
        const { data } = await apiClient.get<{ data: UserRow[] }>(
          `/admin/users?pageSize=100${qs}`,
        );
        setUsers(data?.data ?? []);
      } else {
        const { data } = await apiClient.get<{ data: AdminRow[] }>("/admin/admins");
        setAdmins(data?.data ?? []);
      }
    } catch {
      showToast("Could not load data");
    } finally {
      setLoading(false);
    }
  }, [tab, search]);

  useEffect(() => {
    const t = setTimeout(() => loadData(), 200);
    return () => clearTimeout(t);
  }, [loadData]);

  // ── Attendee Actions ──
  async function saveAttendee(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAttendee || busyId) return;
    setBusyId(editingAttendee.id);
    try {
      await apiClient.patch(`/admin/attendees/${editingAttendee.id}`, {
        firstName: editingAttendee.firstName,
        lastName: editingAttendee.lastName,
        email: editingAttendee.email,
        phone: editingAttendee.phone,
        company: editingAttendee.company,
        designation: editingAttendee.designation,
        industry: editingAttendee.industry,
        city: editingAttendee.city,
        role: editingAttendee.role,
      });
      showToast("Attendee updated ✓");
      setEditingAttendee(null);
      await loadData();
    } catch {
      showToast("Could not update attendee");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteAttendee(a: AttendeeRow) {
    if (!confirm(`Permanently delete attendee "${a.fullName}" from ${a.eventName}?`)) return;
    setBusyId(a.id);
    try {
      await apiClient.delete(`/admin/attendees/${a.id}`);
      showToast("Attendee deleted");
      await loadData();
    } catch {
      showToast("Could not delete attendee");
    } finally {
      setBusyId(null);
    }
  }

  // ── Organiser Actions ──
  async function saveOrganiser(e: React.FormEvent) {
    e.preventDefault();
    if (!editingOrganiser || busyId) return;
    setBusyId(editingOrganiser.id);
    try {
      await apiClient.patch(`/admin/organisers/${editingOrganiser.id}`, {
        name: editingOrganiser.name,
        organisation: editingOrganiser.organisation,
        email: editingOrganiser.email,
        mobile: editingOrganiser.mobile,
      });
      showToast("Organiser updated ✓");
      setEditingOrganiser(null);
      await loadData();
    } catch {
      showToast("Could not update organiser");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleOrganiserSuspend(o: OrganiserRow) {
    setBusyId(o.id);
    try {
      const action = o.status === "ACTIVE" ? "suspend" : "reactivate";
      await apiClient.patch(`/admin/organisers/${o.id}/${action}`);
      showToast(action === "suspend" ? "Organiser suspended" : "Organiser reactivated");
      await loadData();
    } catch {
      showToast("Action failed");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteOrganiser(o: OrganiserRow) {
    if (!confirm(`Remove organiser "${o.name}" (${o.organisation})?`)) return;
    setBusyId(o.id);
    try {
      await apiClient.delete(`/admin/organisers/${o.id}`);
      showToast("Organiser removed");
      await loadData();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not delete organiser");
    } finally {
      setBusyId(null);
    }
  }

  // ── User Block / Unblock ──
  async function toggleBlockUser(u: UserRow) {
    setBusyId(u.id);
    try {
      const isBlocked = u.status === "BLOCKED" || u.status === "SUSPENDED";
      if (isBlocked) {
        await apiClient.patch(`/admin/users/${u.id}/unblock`);
        showToast(`${u.fullName} unblocked`);
      } else {
        const reason = prompt(`Reason for blocking ${u.fullName}:`, "Policy violation") ?? "";
        if (reason === "") {
          setBusyId(null);
          return;
        }
        await apiClient.patch(`/admin/users/${u.id}/block`, { reason });
        showToast(`${u.fullName} blocked`);
      }
      await loadData();
    } catch {
      showToast("Could not update user status");
    } finally {
      setBusyId(null);
    }
  }

  // ── Admin Creation / Status ──
  async function createAdmin(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("create-admin");
    try {
      const { data } = await apiClient.post<{ adminLoginId?: string }>("/admin/admins", {
        fullName: newAdmin.fullName.trim(),
        email: newAdmin.email.trim(),
        mobile: newAdmin.mobile.trim() || undefined,
        adminLoginId: newAdmin.adminLoginId.trim().toUpperCase() || undefined,
        password: newAdmin.password,
      });
      showToast(`Admin created (${data?.adminLoginId ?? "ready"})`);
      setShowCreateAdmin(false);
      setNewAdmin({ fullName: "", email: "", mobile: "", adminLoginId: "", password: "" });
      await loadData();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not create admin");
    } finally {
      setBusyId(null);
    }
  }

  const tabs: { id: DataTab; label: string }[] = [
    { id: "attendees", label: "Attendees" },
    { id: "organisers", label: "Organisers" },
    { id: "users", label: "All Users" },
    { id: "admins", label: "Admins" },
  ];

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-foreground tracking-tight">
            Data Management
          </h1>
          <p className="text-xs text-muted-foreground">
            View, edit, block, or delete Attendees, Organisers, Users &amp; Admins
          </p>
        </div>
        {tab === "admins" && (
          <button
            type="button"
            onClick={() => setShowCreateAdmin(true)}
            className="rounded-xl bg-[#0D9488] px-3.5 py-2 text-xs font-extrabold text-white shadow-sm"
          >
            + Add Admin
          </button>
        )}
      </div>

      {/* 4 Data Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`shrink-0 rounded-full px-4 py-2 text-xs font-extrabold transition-all ${
              tab === t.id
                ? "bg-[#0E1F3D] dark:bg-[#1B3358] text-white shadow-sm ring-1 ring-[#5EEAD4]/40"
                : "bg-white dark:bg-[#0D1829] border border-[#DFD7C4] dark:border-white/10 text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab !== "admins" && (
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Search ${tab} by name, email, phone, company…`}
          className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-[#0D9488] focus:outline-none"
        />
      )}

      {loading ? (
        <div className="flex min-h-[35vh] items-center justify-center">
          <LinkLoader label={`Loading ${tab}…`} />
        </div>
      ) : tab === "attendees" ? (
        <div className="space-y-2.5">
          {attendees.map((a) => (
            <div
              key={a.id}
              className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-extrabold text-foreground">{a.fullName || a.email}</p>
                  <span className="rounded-full bg-[#0E1F3D]/10 dark:bg-white/10 px-2 py-0.5 text-[10px] font-bold text-foreground">
                    {a.role}
                  </span>
                  {a.isPaused && (
                    <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
                      Paused
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground truncate">
                  {a.email} {a.phone ? `· ${a.phone}` : ""}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {[a.designation, a.company, a.eventName].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingAttendee({ ...a })}
                  className="rounded-xl bg-[#0E1F3D] dark:bg-white/15 px-3 py-1.5 text-xs font-bold text-white"
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={busyId === a.id}
                  onClick={() => deleteAttendee(a)}
                  className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : tab === "organisers" ? (
        <div className="space-y-2.5">
          {organisers.map((o) => (
            <div
              key={o.id}
              className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-extrabold text-foreground">{o.name}</p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      o.status === "ACTIVE"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-rose-100 text-rose-700"
                    }`}
                  >
                    {o.status}
                  </span>
                </div>
                <p className="text-xs font-semibold text-[#0D9488] dark:text-[#5EEAD4]">
                  {o.organisation}
                </p>
                <p className="text-xs text-muted-foreground">
                  {o.email} {o.mobile ? `· ${o.mobile}` : ""} ·{" "}
                  {o.eventCount ?? o._count?.events ?? 0} events
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingOrganiser({ ...o })}
                  className="rounded-xl bg-[#0E1F3D] dark:bg-white/15 px-3 py-1.5 text-xs font-bold text-white"
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={busyId === o.id}
                  onClick={() => toggleOrganiserSuspend(o)}
                  className="rounded-xl border border-amber-300 dark:border-amber-500/40 px-3 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300"
                >
                  {o.status === "ACTIVE" ? "Suspend" : "Restore"}
                </button>
                <button
                  type="button"
                  disabled={busyId === o.id}
                  onClick={() => deleteOrganiser(o)}
                  className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : tab === "users" ? (
        <div className="space-y-2.5">
          {users.map((u) => {
            const blocked = u.status === "BLOCKED" || u.status === "SUSPENDED";
            return (
              <div
                key={u.id}
                className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-extrabold text-foreground">{u.fullName}</p>
                    {u.adminLoginId && (
                      <span className="rounded-full bg-[#BE123C]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#BE123C] dark:text-rose-300">
                        {u.adminLoginId}
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        blocked ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {u.status}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {u.email} {u.mobile ? `· ${u.mobile}` : ""}
                  </p>
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                    {u.capabilities.attendee && (
                      <span className="rounded-md bg-slate-100 dark:bg-white/10 px-2 py-0.5">
                        Attendee ({u.eventsAttended})
                      </span>
                    )}
                    {u.capabilities.organiser && (
                      <span className="rounded-md bg-[#0D9488]/15 text-[#0D9488] dark:text-[#5EEAD4] px-2 py-0.5">
                        Organiser ({u.eventsOwned})
                      </span>
                    )}
                    {u.capabilities.admin && (
                      <span className="rounded-md bg-[#BE123C]/15 text-[#BE123C] dark:text-rose-300 px-2 py-0.5">
                        Admin
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyId === u.id}
                  onClick={() => toggleBlockUser(u)}
                  className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-extrabold ${
                    blocked
                      ? "bg-emerald-600 text-white"
                      : "border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  }`}
                >
                  {blocked ? "Unblock" : "Block"}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2.5">
          {admins.map((a) => (
            <div
              key={a.userId}
              className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm flex items-center justify-between gap-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-extrabold text-foreground">{a.fullName}</p>
                  {a.adminLoginId && (
                    <span className="rounded-full bg-[#0E1F3D] px-2 py-0.5 text-[10px] font-extrabold text-[#E6DEC8]">
                      {a.adminLoginId}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{a.email}</p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  a.status === "ACTIVE"
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-rose-100 text-rose-700"
                }`}
              >
                {a.status}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Edit Attendee Modal */}
      {editingAttendee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={saveAttendee}
            className="w-full max-w-md rounded-3xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] p-5 shadow-2xl space-y-3"
          >
            <h3 className="text-base font-extrabold text-foreground">Update Attendee Data</h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={editingAttendee.firstName}
                onChange={(e) => setEditingAttendee({ ...editingAttendee, firstName: e.target.value })}
                placeholder="First Name"
                className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                value={editingAttendee.lastName}
                onChange={(e) => setEditingAttendee({ ...editingAttendee, lastName: e.target.value })}
                placeholder="Last Name"
                className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                value={editingAttendee.email}
                onChange={(e) => setEditingAttendee({ ...editingAttendee, email: e.target.value })}
                placeholder="Email"
                className="col-span-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                value={editingAttendee.phone}
                onChange={(e) => setEditingAttendee({ ...editingAttendee, phone: e.target.value })}
                placeholder="Phone"
                className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                value={editingAttendee.city}
                onChange={(e) => setEditingAttendee({ ...editingAttendee, city: e.target.value })}
                placeholder="City"
                className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                value={editingAttendee.company}
                onChange={(e) => setEditingAttendee({ ...editingAttendee, company: e.target.value })}
                placeholder="Company"
                className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                value={editingAttendee.designation}
                onChange={(e) => setEditingAttendee({ ...editingAttendee, designation: e.target.value })}
                placeholder="Designation"
                className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingAttendee(null)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === editingAttendee.id}
                className="rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-extrabold text-white"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Organiser Modal */}
      {editingOrganiser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={saveOrganiser}
            className="w-full max-w-md rounded-3xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] p-5 shadow-2xl space-y-3"
          >
            <h3 className="text-base font-extrabold text-foreground">Update Organiser Data</h3>
            <div className="space-y-2">
              <input
                value={editingOrganiser.name}
                onChange={(e) => setEditingOrganiser({ ...editingOrganiser, name: e.target.value })}
                placeholder="Full Name"
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                value={editingOrganiser.organisation}
                onChange={(e) =>
                  setEditingOrganiser({ ...editingOrganiser, organisation: e.target.value })
                }
                placeholder="Organisation"
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                value={editingOrganiser.email}
                onChange={(e) => setEditingOrganiser({ ...editingOrganiser, email: e.target.value })}
                placeholder="Email"
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                value={editingOrganiser.mobile ?? ""}
                onChange={(e) => setEditingOrganiser({ ...editingOrganiser, mobile: e.target.value })}
                placeholder="Mobile"
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingOrganiser(null)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === editingOrganiser.id}
                className="rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-extrabold text-white"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Admin Modal */}
      {showCreateAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={createAdmin}
            className="w-full max-w-md rounded-3xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] p-5 shadow-2xl space-y-3"
          >
            <h3 className="text-base font-extrabold text-foreground">Create Authorised Admin</h3>
            <div className="space-y-2">
              <input
                required
                value={newAdmin.fullName}
                onChange={(e) => setNewAdmin({ ...newAdmin, fullName: e.target.value })}
                placeholder="Full Name *"
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                required
                type="email"
                value={newAdmin.email}
                onChange={(e) => setNewAdmin({ ...newAdmin, email: e.target.value })}
                placeholder="Admin Email *"
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
              <input
                value={newAdmin.adminLoginId}
                onChange={(e) => setNewAdmin({ ...newAdmin, adminLoginId: e.target.value })}
                placeholder="Admin ID (optional, e.g. VIMS-ADM-002)"
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs uppercase"
              />
              <input
                required
                type="password"
                minLength={8}
                value={newAdmin.password}
                onChange={(e) => setNewAdmin({ ...newAdmin, password: e.target.value })}
                placeholder="Password (min 8 chars) *"
                className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateAdmin(false)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === "create-admin"}
                className="rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-extrabold text-white"
              >
                Create Admin
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function AdminDataPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-xs text-muted-foreground">Loading…</div>}>
      <AdminDataContent />
    </Suspense>
  );
}
