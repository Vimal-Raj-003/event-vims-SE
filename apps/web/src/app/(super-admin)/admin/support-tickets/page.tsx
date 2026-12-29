"use client";

import { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface Ticket {
  id: string;
  subject: string;
  description: string;
  category: string;
  status: string;
  priority: string;
  adminNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  organiser: { id: string; name: string; email: string; organisation: string };
}

interface Meta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

const STATUS_TABS = [
  { v: "", l: "All" },
  { v: "OPEN", l: "Open" },
  { v: "IN_PROGRESS", l: "In Progress" },
  { v: "RESOLVED", l: "Resolved" },
  { v: "CLOSED", l: "Closed" },
];

const STATUS_COLORS: Record<string, string> = {
  OPEN: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  IN_PROGRESS: "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300",
  RESOLVED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
  CLOSED: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300",
};

const PRIORITY_COLORS: Record<string, string> = {
  LOW: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
  MEDIUM: "bg-yellow-100 text-yellow-800 dark:bg-yellow-500/20 dark:text-yellow-300",
  HIGH: "bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300",
  URGENT: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
};

const CATEGORY_LABELS: Record<string, string> = {
  EVENT_ISSUE: "Event",
  ATTENDEE_ISSUE: "Attendee",
  TECHNICAL: "Technical",
  ACCOUNT: "Account",
  OTHER: "Other",
};

export default function SupportTicketsPage() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [filterCategory, setFilterCategory] = useState("");
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [saving, setSaving] = useState(false);
  const [editStatus, setEditStatus] = useState("");
  const [editPriority, setEditPriority] = useState("");
  const [editNote, setEditNote] = useState("");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "20" });
      if (filterStatus) params.set("status", filterStatus);
      if (filterCategory) params.set("category", filterCategory);
      if (search.trim()) params.set("search", search.trim());
      const res = await apiClient.get<{ data: Ticket[]; meta: Meta }>(
        `/admin/support-tickets?${params}`,
      );
      setTickets(res.data.data ?? []);
      setMeta(res.data.meta ?? null);
    } catch {
      showToast("Could not load support tickets");
    } finally {
      setLoading(false);
    }
  }, [page, filterStatus, filterCategory, search]);

  useEffect(() => {
    const t = setTimeout(load, 220);
    return () => clearTimeout(t);
  }, [load]);

  function openTicket(ticket: Ticket) {
    setSelected(ticket);
    setEditStatus(ticket.status);
    setEditPriority(ticket.priority);
    setEditNote(ticket.adminNote ?? "");
  }

  async function saveTicket() {
    if (!selected || saving) return;
    setSaving(true);
    try {
      const res = await apiClient.patch<Ticket>(`/admin/support-tickets/${selected.id}`, {
        status: editStatus,
        priority: editPriority,
        adminNote: editNote || undefined,
      });
      setSelected(res.data);
      setTickets((prev) => prev.map((t) => (t.id === res.data.id ? res.data : t)));
      showToast("Ticket updated");
    } catch {
      showToast("Failed to update ticket");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-foreground tracking-tight">Request Handle</h1>
          <p className="text-xs text-muted-foreground">
            {meta ? `${meta.totalItems} organiser support request${meta.totalItems === 1 ? "" : "s"}` : "Organiser support queue"}
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 px-3 py-1.5 text-xs font-bold text-foreground"
        >
          Refresh
        </button>
      </div>

      {/* Search & Category */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search subject or organiser…"
          className="md:col-span-7 w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-2.5 text-sm text-foreground focus:border-[#0E1F3D] dark:focus:border-[#D4B483] focus:outline-none"
        />

        <select
          value={filterCategory}
          onChange={(e) => {
            setFilterCategory(e.target.value);
            setPage(1);
          }}
          className="md:col-span-5 w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-3.5 py-2 text-xs font-bold text-foreground focus:outline-none"
        >
          <option value="">All Categories</option>
          <option value="EVENT_ISSUE">Event Issue</option>
          <option value="ATTENDEE_ISSUE">Attendee Issue</option>
          <option value="TECHNICAL">Technical</option>
          <option value="ACCOUNT">Account</option>
          <option value="OTHER">Other</option>
        </select>
      </div>

      {/* Status Filter Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.v}
            type="button"
            onClick={() => {
              setFilterStatus(tab.v);
              setPage(1);
            }}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
              filterStatus === tab.v
                ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                : "bg-[#EFE9DC] dark:bg-white/10 text-foreground/75"
            }`}
          >
            {tab.l}
          </button>
        ))}
      </div>

      {/* Ticket Cards */}
      {loading ? (
        <div className="flex min-h-[38vh] items-center justify-center">
          <LinkLoader label="Loading Tickets…" />
        </div>
      ) : tickets.length === 0 ? (
        <div className="rounded-3xl ios-glass p-8 text-center">
          <p className="text-sm font-bold text-foreground">No requests found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Organiser support tickets will appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {tickets.map((ticket) => (
            <button
              key={ticket.id}
              type="button"
              onClick={() => openTicket(ticket)}
              className="w-full text-left rounded-2xl ios-glass p-4 space-y-2.5 hover:border-[#0D9488]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                      STATUS_COLORS[ticket.status] ?? "bg-muted text-muted-foreground"
                    }`}
                  >
                    {ticket.status.replace("_", " ")}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                      PRIORITY_COLORS[ticket.priority] ?? "bg-muted text-muted-foreground"
                    }`}
                  >
                    {ticket.priority}
                  </span>
                  <span className="rounded-full bg-[#EFE9DC] dark:bg-white/10 px-2 py-0.5 text-[9px] font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                    {CATEGORY_LABELS[ticket.category] ?? ticket.category}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                  #{ticket.id.slice(0, 6).toUpperCase()}
                </span>
              </div>

              <div>
                <p className="text-sm font-extrabold text-foreground leading-snug">
                  {ticket.subject}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                  {ticket.description}
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-border/50 text-[11px] text-muted-foreground">
                <span className="truncate font-semibold text-foreground/80">
                  {ticket.organiser.name} · {ticket.organiser.organisation}
                </span>
                <span className="shrink-0">
                  {new Date(ticket.createdAt).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                  })}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground pt-2">
          <span>
            Page {meta.page} of {meta.totalPages}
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
              onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
              disabled={page === meta.totalPages}
              className="rounded-xl border border-border px-3 py-1.5 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Slide-Up Ticket Detail & Edit Sheet */}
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
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
                        #{selected.id.slice(0, 8).toUpperCase()} · {selected.organiser.organisation}
                      </p>
                      <h3 className="text-base font-extrabold text-foreground leading-snug">
                        {selected.subject}
                      </h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {selected.organiser.name} · {selected.organiser.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="rounded-2xl bg-[#FBF9F5] dark:bg-white/5 border border-[#EFE9DC] dark:border-white/10 p-3.5 text-xs text-foreground leading-relaxed whitespace-pre-wrap">
                    {selected.description}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1">
                        Status
                      </label>
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value)}
                        className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-xs font-bold text-foreground focus:outline-none"
                      >
                        <option value="OPEN">Open</option>
                        <option value="IN_PROGRESS">In Progress</option>
                        <option value="RESOLVED">Resolved</option>
                        <option value="CLOSED">Closed</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1">
                        Priority
                      </label>
                      <select
                        value={editPriority}
                        onChange={(e) => setEditPriority(e.target.value)}
                        className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-xs font-bold text-foreground focus:outline-none"
                      >
                        <option value="LOW">Low</option>
                        <option value="MEDIUM">Medium</option>
                        <option value="HIGH">High</option>
                        <option value="URGENT">Urgent</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground mb-1">
                      Admin Note (visible to organiser)
                    </label>
                    <textarea
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      rows={3}
                      placeholder="Add a response or resolution note…"
                      className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 text-xs text-foreground focus:border-[#0D9488] focus:outline-none resize-none"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={saveTicket}
                    disabled={saving}
                    className="w-full rounded-2xl bg-[#0D9488] py-3 text-xs font-extrabold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "Save Ticket Changes"}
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
