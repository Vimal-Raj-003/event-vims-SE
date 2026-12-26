"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";

interface ExportAttendee {
  id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  designation: string;
  category: string;
  city: string;
  eventId: string;
  eventName: string;
  joinedAt: string;
  joinedIso: string;
}

interface ExportEvent {
  id: string;
  name: string;
  organiser: string;
  venue: string;
  date: string;
  status: "LIVE" | "ENDED" | "UPCOMING";
}

const EVENTS: ExportEvent[] = [
  {
    id: "demo-event-2026",
    name: "TechSummit Bengaluru 2026",
    organiser: "TechConnect India",
    venue: "Sheraton Grand, Bengaluru",
    date: "24 Dec 2026",
    status: "LIVE",
  },
  {
    id: "demo-chennai-mixer",
    name: "Founders & Design Mixer Chennai",
    organiser: "Madras Design Guild",
    venue: "ITC Grand Chola, Chennai",
    date: "28 Dec 2026",
    status: "LIVE",
  },
  {
    id: "demo-saas-conclave",
    name: "India B2B SaaS & AI Conclave",
    organiser: "StartupFund Ventures",
    venue: "Jio World Centre, Mumbai",
    date: "04 Oct 2026",
    status: "ENDED",
  },
];

const ATTENDEES_DATA: ExportAttendee[] = [
  {
    id: "att-1",
    name: "Arjun Mehta",
    email: "arjun.mehta@cloudscale.in",
    phone: "+91 98450 11223",
    company: "CloudScale India",
    designation: "VP of Engineering",
    category: "Software",
    city: "Bengaluru",
    eventId: "demo-event-2026",
    eventName: "TechSummit Bengaluru 2026",
    joinedAt: "24 Dec 2026",
    joinedIso: "2026-12-24",
  },
  {
    id: "att-2",
    name: "Priya Nair",
    email: "priya@finbridgelabs.com",
    phone: "+91 98801 44556",
    company: "FinBridge Labs",
    designation: "Co-Founder & CEO",
    category: "FinTech",
    city: "Bengaluru",
    eventId: "demo-event-2026",
    eventName: "TechSummit Bengaluru 2026",
    joinedAt: "24 Dec 2026",
    joinedIso: "2026-12-24",
  },
  {
    id: "att-3",
    name: "Sneha Venkatesh",
    email: "sneha.v@nexamanufacturing.in",
    phone: "+91 97909 33210",
    company: "Nexa Manufacturing",
    designation: "Enterprise Partnerships",
    category: "Manufacturing",
    city: "Chennai",
    eventId: "demo-event-2026",
    eventName: "TechSummit Bengaluru 2026",
    joinedAt: "24 Dec 2026",
    joinedIso: "2026-12-24",
  },
  {
    id: "att-4",
    name: "Karthik Subramanian",
    email: "karthik@apexprecision.in",
    phone: "+91 98401 44510",
    company: "Apex Precision Components",
    designation: "Director of Operations",
    category: "Manufacturing",
    city: "Chennai",
    eventId: "demo-chennai-mixer",
    eventName: "Founders & Design Mixer Chennai",
    joinedAt: "25 Dec 2026",
    joinedIso: "2026-12-25",
  },
  {
    id: "att-5",
    name: "Meera Krishnan",
    email: "meera@studioverve.in",
    phone: "+91 98802 77319",
    company: "Studio Verve",
    designation: "Design Director",
    category: "Product & Design",
    city: "Chennai",
    eventId: "demo-chennai-mixer",
    eventName: "Founders & Design Mixer Chennai",
    joinedAt: "25 Dec 2026",
    joinedIso: "2026-12-25",
  },
  {
    id: "att-6",
    name: "Rohan Deshmukh",
    email: "rohan@veridian.ai",
    phone: "+91 97654 22890",
    company: "Veridian AI Systems",
    designation: "Founder & CTO",
    category: "AI & Cloud",
    city: "Pune",
    eventId: "demo-saas-conclave",
    eventName: "India B2B SaaS & AI Conclave",
    joinedAt: "04 Oct 2026",
    joinedIso: "2026-10-04",
  },
  {
    id: "att-7",
    name: "Ananya Iyer",
    email: "ananya@medpulsehealth.in",
    phone: "+91 99012 66402",
    company: "MedPulse Health",
    designation: "Head of Growth",
    category: "Healthcare",
    city: "Hyderabad",
    eventId: "demo-saas-conclave",
    eventName: "India B2B SaaS & AI Conclave",
    joinedAt: "04 Oct 2026",
    joinedIso: "2026-10-04",
  },
  {
    id: "att-8",
    name: "Vikram Patel",
    email: "vikram@stackwave.io",
    phone: "+91 98201 55190",
    company: "StackWave Systems",
    designation: "Principal Architect",
    category: "Software",
    city: "Mumbai",
    eventId: "demo-saas-conclave",
    eventName: "India B2B SaaS & AI Conclave",
    joinedAt: "04 Oct 2026",
    joinedIso: "2026-10-04",
  },
];

const CATEGORIES = [
  "All Categories",
  "Software",
  "Manufacturing",
  "FinTech",
  "Product & Design",
  "AI & Cloud",
  "Healthcare",
];

function escapeCsv(val: string) {
  return `"${(val ?? "").replace(/"/g, '""')}"`;
}

function downloadExcelSheet(rows: ExportAttendee[], filename: string) {
  const header = [
    "Name",
    "Email",
    "Phone",
    "Company",
    "Designation",
    "Category / Domain",
    "City",
    "Event",
    "Joined Date",
  ];
  const body = rows.map((r) =>
    [
      r.name,
      r.email,
      r.phone,
      r.company,
      r.designation,
      r.category,
      r.city,
      r.eventName,
      r.joinedAt,
    ]
      .map(escapeCsv)
      .join(","),
  );
  const content = "\uFEFF" + [header.join(","), ...body].join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const DOMAIN_BAR_COLORS: Record<string, string> = {
  Software: "bg-[#1B3B7A] dark:bg-[#5EEAD4]",
  Manufacturing: "bg-[#0D9488] dark:bg-[#2DD4BF]",
  FinTech: "bg-[#9A6B3F] dark:bg-[#D4B483]",
  "Product & Design": "bg-[#315599] dark:bg-[#93C5FD]",
  "AI & Cloud": "bg-[#0E1F3D] dark:bg-[#E6DEC8]",
  Healthcare: "bg-[#B88B58] dark:bg-[#FDE68A]",
};

interface ExportHistoryItem {
  id: string;
  filename: string;
  scopeLabel: string;
  categoryLabel: string;
  count: number;
  exportedBy: string;
  exportedAt: string;
  rowIds: string[];
}

const DEFAULT_EXPORT_HISTORY: ExportHistoryItem[] = [
  {
    id: "exp-demo-1",
    filename: "vims-techsummit-bengaluru-2026-attendees.csv",
    scopeLabel: "TechSummit Bengaluru 2026",
    categoryLabel: "All Categories",
    count: 3,
    exportedBy: "Super Admin (superadmin@test.com)",
    exportedAt: "Today, 11:42 AM",
    rowIds: ["att-1", "att-2", "att-3"],
  },
  {
    id: "exp-demo-2",
    filename: "vims-all-events-manufacturing.csv",
    scopeLabel: "All Events",
    categoryLabel: "Manufacturing",
    count: 2,
    exportedBy: "Super Admin (superadmin@test.com)",
    exportedAt: "Today, 10:15 AM",
    rowIds: ["att-3", "att-4"],
  },
];

function recordAuditEntry(action: string, entityType: string, detail: string) {
  try {
    const raw = localStorage.getItem("vims:audit_trail");
    const existing = raw ? JSON.parse(raw) : [];
    const entry = {
      id: `aud-${Date.now()}`,
      actorRole: "Super Admin",
      action,
      entityType,
      metadata: { detail },
      createdAt: new Date().toISOString(),
      organiser: { name: "Super Admin", email: "superadmin@test.com" },
    };
    localStorage.setItem(
      "vims:audit_trail",
      JSON.stringify([entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 50)),
    );
  } catch {
    // ignore storage errors
  }
}

export default function AdminDataExportPage() {
  const [selectedEventId, setSelectedEventId] = useState<string>("ALL");
  const [selectedCategory, setSelectedCategory] = useState<string>("All Categories");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [exportHistory, setExportHistory] = useState<ExportHistoryItem[]>(DEFAULT_EXPORT_HISTORY);
  const [toast, setToast] = useState<string>("");

  useEffect(() => {
    try {
      const raw = localStorage.getItem("vims:export_history");
      const parsed = raw ? (JSON.parse(raw) as ExportHistoryItem[]) : [];
      if (Array.isArray(parsed) && parsed.length > 0) {
        setExportHistory(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

  function logExport(
    rows: ExportAttendee[],
    filename: string,
    scopeLabel: string,
    categoryLabel: string,
  ) {
    const item: ExportHistoryItem = {
      id: `exp-${Date.now()}`,
      filename,
      scopeLabel,
      categoryLabel,
      count: rows.length,
      exportedBy: "Super Admin (superadmin@test.com)",
      exportedAt: new Date().toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      }),
      rowIds: rows.map((r) => r.id),
    };
    setExportHistory((prev) => {
      const next = [item, ...prev].slice(0, 12);
      try {
        localStorage.setItem("vims:export_history", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    recordAuditEntry(
      `Exported ${rows.length} attendee(s) — ${scopeLabel} (${categoryLabel})`,
      "Data Export",
      `File: ${filename}`,
    );
  }

  function notify(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2800);
  }

  // Scope filtered by Event + Date Range (used for live Domain Breakdown bars)
  const eventAndDateScoped = useMemo(() => {
    return ATTENDEES_DATA.filter((a) => {
      const matchEvent = selectedEventId === "ALL" || a.eventId === selectedEventId;
      const matchFrom = !fromDate || a.joinedIso >= fromDate;
      const matchTo = !toDate || a.joinedIso <= toDate;
      return matchEvent && matchFrom && matchTo;
    });
  }, [selectedEventId, fromDate, toDate]);

  const filteredAttendees = useMemo(() => {
    return eventAndDateScoped.filter((a) => {
      return selectedCategory === "All Categories" || a.category === selectedCategory;
    });
  }, [eventAndDateScoped, selectedCategory]);

  const domainBreakdown = useMemo(() => {
    const total = eventAndDateScoped.length || 1;
    const domainList = CATEGORIES.filter((c) => c !== "All Categories");
    return domainList
      .map((cat) => {
        const count = eventAndDateScoped.filter((a) => a.category === cat).length;
        const pct = Math.round((count / total) * 100);
        return { category: cat, count, pct };
      })
      .sort((a, b) => b.count - a.count);
  }, [eventAndDateScoped]);

  function handleFilteredDownload() {
    if (filteredAttendees.length === 0) {
      notify("No attendees match this filter yet.");
      return;
    }
    const eventLabel =
      selectedEventId === "ALL"
        ? "All Events"
        : (EVENTS.find((e) => e.id === selectedEventId)?.name ?? "Selected Event");
    const eventSlug = eventLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const catSlug = selectedCategory.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const filename = `vims-${eventSlug}-${catSlug}.csv`;
    downloadExcelSheet(filteredAttendees, filename);
    logExport(filteredAttendees, filename, eventLabel, selectedCategory);
    notify(`Downloaded ${filteredAttendees.length} attendee(s) for Excel`);
  }

  function handlePerEventDownload(ev: ExportEvent) {
    const list = ATTENDEES_DATA.filter((a) => a.eventId === ev.id);
    const slug = ev.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const filename = `vims-${slug}-attendees.csv`;
    downloadExcelSheet(list, filename);
    logExport(list, filename, ev.name, "All Categories");
    notify(`Downloaded ${list.length} attendees from ${ev.name}`);
  }

  function handleCategoryQuickDownload(category: string) {
    const list =
      category === "All Categories"
        ? ATTENDEES_DATA
        : ATTENDEES_DATA.filter((a) => a.category === category);
    const slug = category.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const filename = `vims-domain-${slug}.csv`;
    downloadExcelSheet(list, filename);
    logExport(list, filename, "All Events (Master)", category);
    notify(`Downloaded ${list.length} attendee(s) in ${category}`);
  }

  function handleRedownload(entry: ExportHistoryItem) {
    const rows = ATTENDEES_DATA.filter((a) => entry.rowIds.includes(a.id));
    const list = rows.length > 0 ? rows : ATTENDEES_DATA;
    downloadExcelSheet(list, entry.filename);
    notify(`Re-downloaded ${entry.filename}`);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      {toast && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 rounded-full bg-[#0E1F3D] border border-[#D4B483]/40 px-5 py-2.5 text-xs font-bold text-[#F7F4EE] shadow-xl">
          {toast}
        </div>
      )}

      {/* Midnight Navy Header */}
      <div className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-6 sm:p-7 text-white shadow-xl shadow-[#0A1628]/20">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="vims-glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#E6DEC8]">
              Super Admin · Export Center
            </span>
            <h1 className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Data Export Center
            </h1>
            <p className="mt-1 text-sm text-slate-300 max-w-2xl">
              Download attendees separately for each event, or filter by a specific domain / category to export only the audience you need.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleCategoryQuickDownload("All Categories")}
            className="btn-primary shrink-0 px-5 py-3 text-xs font-extrabold"
          >
            Download Full Master Sheet
          </button>
        </div>
      </div>

      {/* ── DOMAIN BREAKDOWN VISUAL BAR ── */}
      <section className="rounded-3xl ios-glass p-6 space-y-4 border border-[#E6DEC8] dark:border-white/10">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
              Audience Distribution
            </p>
            <h2 className="text-lg font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
              Domain Breakdown
            </h2>
          </div>
          <span className="text-xs font-semibold text-[#0E1F3D]/65 dark:text-slate-400">
            Click any bar to filter &amp; export that domain
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {domainBreakdown.map((item) => {
            const isActive = selectedCategory === item.category;
            return (
              <motion.button
                key={item.category}
                type="button"
                whileHover={{ y: -3, scale: 1.015 }}
                transition={{ type: "spring", stiffness: 280, damping: 22 }}
                onClick={() =>
                  setSelectedCategory(isActive ? "All Categories" : item.category)
                }
                className={`text-left rounded-2xl p-4 border transition-all ${
                  isActive
                    ? "border-[#0E1F3D] dark:border-[#D4B483] bg-[#0E1F3D]/[0.06] dark:bg-white/10 shadow-md"
                    : "border-[#E6DEC8] dark:border-white/10 bg-[#FBF9F5]/80 dark:bg-white/[0.03]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                    {item.category}
                  </span>
                  <span className="text-[11px] font-extrabold text-[#9A6B3F] dark:text-[#D4B483]">
                    {item.count} ({item.pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFE9DC] dark:bg-white/10">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${item.count === 0 ? 0 : Math.max(item.pct, 8)}%` }}
                    transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                    className={`h-full rounded-full ${
                      DOMAIN_BAR_COLORS[item.category] ?? "bg-[#1B3B7A]"
                    }`}
                  />
                </div>
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* ── SECTION 1: DOWNLOAD BY DOMAIN / CATEGORY, EVENT & DATE RANGE ── */}
      <section className="rounded-3xl ios-glass p-6 space-y-5 border border-[#D4B483]/40">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
              Custom Domain, Event &amp; Date Export
            </p>
            <h2 className="text-lg font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
              Filter by Event, Domain &amp; Date Range
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {(fromDate || toDate || selectedCategory !== "All Categories" || selectedEventId !== "ALL") && (
              <button
                type="button"
                onClick={() => {
                  setSelectedEventId("ALL");
                  setSelectedCategory("All Categories");
                  setFromDate("");
                  setToDate("");
                }}
                className="rounded-full border border-[#DFD7C4] dark:border-white/15 px-3 py-1 text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483]"
              >
                Reset Filters
              </button>
            )}
            <span className="inline-flex items-center rounded-full bg-[#0E1F3D]/10 dark:bg-white/10 px-3 py-1 text-xs font-extrabold text-[#0E1F3D] dark:text-[#E6DEC8]">
              {filteredAttendees.length} matching attendee{filteredAttendees.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483] mb-1.5">
              Select Event
            </label>
            <select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-sm font-bold text-[#0A1628] dark:text-[#F5F0E6]"
            >
              <option value="ALL">All Events ({EVENTS.length})</option>
              {EVENTS.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483] mb-1.5">
              Select Category / Domain
            </label>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-sm font-bold text-[#0A1628] dark:text-[#F5F0E6]"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483] mb-1.5">
              From Date
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              onClick={(e) => (e.currentTarget as HTMLInputElement).showPicker?.()}
              className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-sm font-bold text-[#0A1628] dark:text-[#F5F0E6] cursor-pointer"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483] mb-1.5">
              To Date
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              onClick={(e) => (e.currentTarget as HTMLInputElement).showPicker?.()}
              className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-sm font-bold text-[#0A1628] dark:text-[#F5F0E6] cursor-pointer"
            />
          </div>

          <button
            type="button"
            onClick={handleFilteredDownload}
            className="btn-navy py-2.5 px-4 text-xs font-extrabold flex items-center justify-center gap-2"
          >
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
            Download Excel ({filteredAttendees.length})
          </button>
        </div>

        {/* Quick 1-Click Domain Chips */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] font-bold text-[#0E1F3D]/60 dark:text-slate-400 mr-1">
            Quick Domain Pick:
          </span>
          {CATEGORIES.filter((c) => c !== "All Categories").map((cat) => {
            const active = selectedCategory === cat;
            const count = ATTENDEES_DATA.filter((a) => a.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(active ? "All Categories" : cat)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                  active
                    ? "bg-[#0E1F3D] dark:bg-[#E6DEC8] text-[#E6DEC8] dark:text-[#0A1628] shadow-sm"
                    : "border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 text-[#0E1F3D] dark:text-[#F5F0E6]"
                }`}
              >
                {cat} · {count}
              </button>
            );
          })}
        </div>

        {/* Live Filtered Preview Table */}
        <div className="overflow-x-auto rounded-2xl border border-[#E6DEC8] dark:border-white/10">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[#E6DEC8] dark:border-white/10 bg-[#F7F4EE] dark:bg-white/5 text-[10px] font-extrabold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
                <th className="px-4 py-3">Attendee</th>
                <th className="px-4 py-3">Company &amp; Role</th>
                <th className="px-4 py-3">Domain / Category</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE9DC] dark:divide-white/10 text-xs">
              {filteredAttendees.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#0E1F3D]/60 dark:text-slate-400">
                    No attendees match this event + domain combination.
                  </td>
                </tr>
              ) : (
                filteredAttendees.map((att) => (
                  <tr key={att.id} className="bg-white/80 dark:bg-transparent">
                    <td className="px-4 py-3 font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                      {att.name}
                      <span className="block text-[10px] font-medium text-[#0E1F3D]/55 dark:text-slate-400">
                        {att.city}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#0E1F3D]/80 dark:text-slate-300">
                      <span className="font-bold">{att.company}</span>
                      <span className="block text-[11px] opacity-75">{att.designation}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-[#EFE9DC] dark:bg-white/10 px-2.5 py-1 text-[10px] font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                        {att.category}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#0E1F3D]/80 dark:text-slate-300">
                      {att.eventName}
                    </td>
                    <td className="px-4 py-3 text-[#0E1F3D]/70 dark:text-slate-300">
                      <span className="block">{att.email}</span>
                      <span className="block text-[10px] opacity-75">{att.phone}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── SECTION 2: SEPARATE PER-EVENT ATTENDEE DOWNLOADS ── */}
      <section className="space-y-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
            Per-Event Downloads
          </p>
          <h2 className="text-lg font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
            Download Attendees Separately for Each Event
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {EVENTS.map((ev) => {
            const count = ATTENDEES_DATA.filter((a) => a.eventId === ev.id).length;
            return (
              <motion.div
                key={ev.id}
                whileHover={{ y: -4, scale: 1.015 }}
                transition={{ type: "spring", stiffness: 260, damping: 22 }}
                className="rounded-3xl ios-glass p-5 flex flex-col justify-between gap-4 border border-[#E6DEC8] dark:border-white/10"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[#0E1F3D]/10 dark:bg-white/10 px-2.5 py-0.5 text-[10px] font-bold text-[#0E1F3D] dark:text-[#E6DEC8]">
                      {ev.status}
                    </span>
                    <span className="text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                      {ev.date}
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                    {ev.name}
                  </h3>
                  <p className="text-xs text-[#0E1F3D]/65 dark:text-slate-300">
                    {ev.organiser} · {ev.venue}
                  </p>
                </div>

                <div className="pt-2 border-t border-[#EFE9DC] dark:border-white/10 flex items-center justify-between gap-3">
                  <span className="text-xs font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                    {count} Attendees
                  </span>
                  <button
                    type="button"
                    onClick={() => handlePerEventDownload(ev)}
                    className="btn-navy px-3.5 py-2 text-[11px] font-extrabold"
                  >
                    Download Excel
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* ── SECTION 3: RECENT EXPORT HISTORY & AUDIT TRAIL ── */}
      <section className="rounded-3xl ios-glass p-6 space-y-4 border border-[#E6DEC8] dark:border-white/10">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
              Governance &amp; Traceability
            </p>
            <h2 className="text-lg font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
              Recent Export History
            </h2>
          </div>
          <Link
            href="/admin/audit-log"
            className="text-xs font-extrabold text-[#9A6B3F] dark:text-[#D4B483] hover:underline"
          >
            View Full Approval &amp; Export Audit Trail →
          </Link>
        </div>

        <div className="space-y-2.5">
          {exportHistory.slice(0, 5).map((entry) => (
            <div
              key={entry.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#E6DEC8] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/[0.04] px-4 py-3"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                    {entry.scopeLabel}
                  </p>
                  <span className="rounded-full bg-[#EFE9DC] dark:bg-white/10 px-2.5 py-0.5 text-[10px] font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                    {entry.categoryLabel}
                  </span>
                  <span className="text-[10px] font-bold text-[#0F766E] dark:text-[#5EEAD4]">
                    {entry.count} attendee{entry.count === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#0E1F3D]/60 dark:text-slate-400">
                  {entry.exportedBy} · {entry.exportedAt}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleRedownload(entry)}
                className="shrink-0 rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 px-3.5 py-1.5 text-[11px] font-extrabold text-[#0E1F3D] dark:text-[#E6DEC8]"
              >
                Re-download
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
