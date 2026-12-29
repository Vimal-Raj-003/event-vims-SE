"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface AdminAttendee {
  id: string;
  eventId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string;
  designation: string;
  company: string;
  businessType: string;
  industry: string;
  city: string;
  role: "ATTENDEE" | "SPONSOR" | "KEY_SPEAKER" | "KEY_ORGANIZER";
  isPaused: boolean;
  consentGiven: boolean;
  profileCompleted: boolean;
  profileViewCount: number;
  registeredAt: string;
  eventName: string;
  event: { id: string; name: string; venue: string; status: string };
}

interface EventOption {
  id: string;
  name: string;
}

interface IndustryCount {
  industry: string;
  count: number;
}

const ROLE_OPTIONS: Array<{ value: AdminAttendee["role"]; label: string; style: string }> = [
  { value: "ATTENDEE", label: "Attendee", style: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200" },
  { value: "SPONSOR", label: "Sponsor", style: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300" },
  { value: "KEY_SPEAKER", label: "Key Speaker", style: "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300" },
  { value: "KEY_ORGANIZER", label: "Key Organizer", style: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300" },
];

const DEFAULT_ROLE_META: { value: AdminAttendee["role"]; label: string; style: string } = {
  value: "ATTENDEE",
  label: "Attendee",
  style: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200",
};

function roleMeta(role: string): { value: AdminAttendee["role"]; label: string; style: string } {
  return ROLE_OPTIONS.find((r) => r.value === role) ?? DEFAULT_ROLE_META;
}

function AdminAttendeesContent() {
  const searchParams = useSearchParams();
  const initialEventId = searchParams.get("eventId") ?? "ALL";

  const [attendees, setAttendees] = useState<AdminAttendee[]>([]);
  const [events, setEvents] = useState<EventOption[]>([]);
  const [industries, setIndustries] = useState<IndustryCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [eventId, setEventId] = useState(initialEventId);
  const [industry, setIndustry] = useState("ALL");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  const [selected, setSelected] = useState<AdminAttendee | null>(null);
  const [updating, setUpdating] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await apiClient.get<{ data: EventOption[] }>("/admin/events?page=1&pageSize=100");
        setEvents(data.data ?? []);
      } catch {
        // ignore
      }
    })();
  }, []);

  const loadAttendees = useCallback(
    async (p: number, ev: string, ind: string, role: string, q: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ page: String(p), pageSize: "20" });
        if (ev && ev !== "ALL") params.set("eventId", ev);
        if (ind && ind !== "ALL") params.set("industry", ind);
        if (role && role !== "ALL") params.set("role", role);
        if (q.trim()) params.set("search", q.trim());

        const { data } = await apiClient.get<{
          data: AdminAttendee[];
          industries: IndustryCount[];
          meta: { totalItems: number; totalPages: number };
        }>(`/admin/attendees?${params}`);

        setAttendees(data.data ?? []);
        setIndustries(data.industries ?? []);
        setTotalItems(data.meta?.totalItems ?? 0);
        setTotalPages(data.meta?.totalPages ?? 1);
      } catch {
        showToast("Could not load attendees");
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    const t = setTimeout(() => loadAttendees(page, eventId, industry, roleFilter, search), 240);
    return () => clearTimeout(t);
  }, [page, eventId, industry, roleFilter, search, loadAttendees]);

  async function handleRoleChange(att: AdminAttendee, nextRole: AdminAttendee["role"]) {
    if (updating || att.role === nextRole) return;
    setUpdating(true);
    try {
      await apiClient.patch(`/admin/attendees/${att.id}/role`, { role: nextRole });
      showToast(`Role updated to ${roleMeta(nextRole).label}`);
      const updated = { ...att, role: nextRole };
      setSelected(updated);
      setAttendees((prev) => prev.map((a) => (a.id === att.id ? updated : a)));
    } catch {
      showToast("Could not update role");
    } finally {
      setUpdating(false);
    }
  }

  async function handleTogglePause(att: AdminAttendee) {
    if (updating) return;
    setUpdating(true);
    try {
      const nextPaused = !att.isPaused;
      await apiClient.patch(`/admin/attendees/${att.id}/pause`, { isPaused: nextPaused });
      showToast(nextPaused ? "Attendee networking paused" : "Attendee networking resumed");
      const updated = { ...att, isPaused: nextPaused };
      setSelected(updated);
      setAttendees((prev) => prev.map((a) => (a.id === att.id ? updated : a)));
    } catch {
      showToast("Could not update status");
    } finally {
      setUpdating(false);
    }
  }

  async function handleExportFiltered() {
    if (exporting) return;
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (eventId !== "ALL") params.set("eventId", eventId);
      if (industry !== "ALL") params.set("industry", industry);
      if (search.trim()) params.set("search", search.trim());

      const res = await apiClient.get(`/admin/export/attendees?${params}`, {
        responseType: "blob",
      });
      const blob = new Blob([res.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vims_attendees_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Excel downloaded!");
    } catch {
      showToast("Export failed");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-foreground tracking-tight">Attendees</h1>
          <p className="text-xs text-muted-foreground">
            {totalItems.toLocaleString()} matching attendee{totalItems === 1 ? "" : "s"}
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportFiltered}
          disabled={exporting}
          className="rounded-xl bg-[#0E1F3D] px-3 py-1.5 text-xs font-bold text-[#F7F4EE] disabled:opacity-50"
        >
          {exporting ? "Exporting…" : "Export .xlsx"}
        </button>
      </div>

      {/* Search + Event + Role Bar */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
        <input
          type="search"
          placeholder="Search name, company, email, city…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="md:col-span-6 w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-2.5 text-sm text-foreground focus:border-[#0E1F3D] dark:focus:border-[#D4B483] focus:outline-none"
        />

        <div className="md:col-span-6 grid grid-cols-2 gap-2">
          <select
            value={eventId}
            onChange={(e) => {
              setEventId(e.target.value);
              setIndustry("ALL");
              setPage(1);
            }}
            className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-3 py-2 text-xs font-bold text-foreground focus:outline-none"
          >
            <option value="ALL">All Events</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>

          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-3 py-2 text-xs font-bold text-foreground focus:outline-none"
          >
            <option value="ALL">All Roles</option>
            {ROLE_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Industry Pills */}
      {industries.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => {
              setIndustry("ALL");
              setPage(1);
            }}
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition-all ${
              industry === "ALL"
                ? "bg-[#0E1F3D] text-[#F7F4EE]"
                : "bg-[#EFE9DC] dark:bg-white/10 text-foreground/75"
            }`}
          >
            All Domains
          </button>
          {industries.slice(0, 12).map((item) => (
            <button
              key={item.industry}
              type="button"
              onClick={() => {
                setIndustry(industry === item.industry ? "ALL" : item.industry);
                setPage(1);
              }}
              className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition-all ${
                industry === item.industry
                  ? "bg-[#0D9488] text-white"
                  : "bg-[#EFE9DC] dark:bg-white/10 text-foreground/75"
              }`}
            >
              {item.industry} · {item.count}
            </button>
          ))}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="flex min-h-[38vh] items-center justify-center">
          <LinkLoader label="Loading Attendees…" />
        </div>
      ) : attendees.length === 0 ? (
        <div className="rounded-3xl ios-glass p-8 text-center">
          <p className="text-sm font-bold text-foreground">No attendees found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try clearing filters or selecting another event.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {attendees.map((att) => {
            const rm = roleMeta(att.role);
            return (
              <button
                key={att.id}
                type="button"
                onClick={() => setSelected(att)}
                className="w-full text-left rounded-2xl ios-glass p-3.5 space-y-2 hover:border-[#0D9488]/40 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-foreground truncate">
                      {att.fullName || att.email}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {[att.designation, att.company].filter(Boolean).join(" · ") || att.email}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${rm.style}`}>
                      {rm.label}
                    </span>
                    {att.isPaused && (
                      <span className="rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 px-2 py-0.5 text-[9px] font-bold">
                        Paused
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground pt-1 border-t border-border/50">
                  <span className="truncate font-semibold text-[#9A6B3F] dark:text-[#D4B483]">
                    {att.eventName}
                  </span>
                  <span className="shrink-0">
                    {[att.industry, att.city].filter(Boolean).join(" · ")}
                  </span>
                </div>
              </button>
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

      {/* Slide-Up Attendee Management Sheet */}
      {mounted &&
        createPortal(
          <AnimatePresence>
            {selected && (
              <div className="fixed inset-0 z-[985] flex items-end lg:items-center justify-center lg:p-6">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setSelected(null)}
                  className="fixed inset-0 bg-[#050A14]/65 backdrop-blur-sm"
                />
                <motion.div
                  initial={{ y: 40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 40, opacity: 0 }}
                  transition={{ type: "spring", damping: 28, stiffness: 320 }}
                  className="relative z-10 w-full max-w-[430px] lg:max-w-lg max-h-[85dvh] overflow-y-auto rounded-t-[28px] lg:rounded-3xl border-t lg:border border-[#E6DEC8] dark:border-white/15 bg-white dark:bg-[#0D1829] px-5 pt-3 lg:pt-5 pb-7 shadow-2xl space-y-4"
                >
                  <div className="mx-auto h-1.5 w-11 rounded-full bg-slate-300 dark:bg-white/20 lg:hidden" />

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
                        {selected.eventName}
                      </p>
                      <h3 className="text-base font-extrabold text-foreground truncate">
                        {selected.fullName}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {[selected.designation, selected.company].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="rounded-2xl bg-[#FBF9F5] dark:bg-white/5 border border-[#EFE9DC] dark:border-white/10 p-3.5 grid grid-cols-2 gap-2.5 text-xs">
                    <div className="col-span-2">
                      <p className="text-[10px] font-bold text-muted-foreground uppercase">Email</p>
                      <p className="font-semibold text-foreground break-all">{selected.email}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold text-muted-foreground uppercase">Phone</p>
                      <p className="font-semibold text-foreground">{selected.phone || "—"}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold text-muted-foreground uppercase">City</p>
                      <p className="font-semibold text-foreground">{selected.city || "—"}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold text-muted-foreground uppercase">Industry</p>
                      <p className="font-semibold text-foreground">{selected.industry || "—"}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold text-muted-foreground uppercase">Profile Views</p>
                      <p className="font-semibold text-foreground">{selected.profileViewCount}</p>
                    </div>
                  </div>

                  {/* Role Switcher */}
                  <div className="space-y-2">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">
                      Assign Event Role
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {ROLE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={updating}
                          onClick={() => handleRoleChange(selected, opt.value)}
                          className={`rounded-xl py-2.5 px-3 text-xs font-extrabold border transition-all disabled:opacity-50 ${
                            selected.role === opt.value
                              ? "border-[#0D9488] bg-[#0D9488] text-white shadow-sm"
                              : "border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 text-foreground"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Pause / Resume Networking */}
                  <button
                    type="button"
                    disabled={updating}
                    onClick={() => handleTogglePause(selected)}
                    className={`w-full rounded-2xl py-3 text-xs font-extrabold transition-all disabled:opacity-50 ${
                      selected.isPaused
                        ? "bg-emerald-600 text-white"
                        : "border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                    }`}
                  >
                    {updating
                      ? "Updating…"
                      : selected.isPaused
                        ? "Resume Attendee Networking"
                        : "Pause Attendee Networking"}
                  </button>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}

export default function AdminAttendeesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[45vh] items-center justify-center">
          <LinkLoader />
        </div>
      }
    >
      <AdminAttendeesContent />
    </Suspense>
  );
}
