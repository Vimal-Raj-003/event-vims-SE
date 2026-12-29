"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface LiveEvent {
  id: string;
  name: string;
  venue: string;
  startAt: string;
  status: string;
  attendeeCount: number;
  organiser: { name: string; organisation: string };
}

interface LiveAttendee {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  company: string;
  designation: string;
  industry: string;
  city: string;
  eventName: string;
}

interface IndustryStat {
  industry: string;
  count: number;
}

interface ExportHistoryItem {
  id: string;
  filename: string;
  scopeLabel: string;
  filterLabel: string;
  exportedAt: string;
}

const DOMAIN_BAR_COLORS = [
  "bg-[#0D9488]",
  "bg-[#1B3B7A] dark:bg-[#5EEAD4]",
  "bg-[#9A6B3F] dark:bg-[#D4B483]",
  "bg-[#315599] dark:bg-[#93C5FD]",
  "bg-[#0E1F3D] dark:bg-[#E6DEC8]",
  "bg-[#B88B58] dark:bg-[#FDE68A]",
];

const HISTORY_STORAGE_KEY = "vims:admin_export_history";

function triggerBlobDownload(data: BlobPart, filename: string) {
  const blob = new Blob([data], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function AdminDataExportPage() {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [previewAttendees, setPreviewAttendees] = useState<LiveAttendee[]>([]);
  const [industries, setIndustries] = useState<IndustryStat[]>([]);
  const [totalMatching, setTotalMatching] = useState(0);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  const [selectedEventId, setSelectedEventId] = useState<string>("ALL");
  const [selectedIndustry, setSelectedIndustry] = useState<string>("ALL");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [history, setHistory] = useState<ExportHistoryItem[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ExportHistoryItem[];
        if (Array.isArray(parsed)) setHistory(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

  const recordHistory = useCallback((filename: string, scopeLabel: string, filterLabel: string) => {
    const item: ExportHistoryItem = {
      id: `exp-${Date.now()}`,
      filename,
      scopeLabel,
      filterLabel,
      exportedAt: new Date().toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
      }),
    };
    setHistory((prev) => {
      const next = [item, ...prev].slice(0, 8);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    (async () => {
      setLoadingEvents(true);
      try {
        const { data } = await apiClient.get<{ data: LiveEvent[] }>(
          "/admin/events?page=1&pageSize=100",
        );
        setEvents(data.data ?? []);
      } catch {
        setEvents([]);
      } finally {
        setLoadingEvents(false);
      }
    })();
  }, []);

  const loadPreview = useCallback(async () => {
    setLoadingPreview(true);
    try {
      const params = new URLSearchParams({ page: "1", pageSize: "6" });
      if (selectedEventId !== "ALL") params.set("eventId", selectedEventId);
      if (selectedIndustry !== "ALL") params.set("industry", selectedIndustry);
      if (fromDate) params.set("fromDate", fromDate);
      if (toDate) params.set("toDate", toDate);

      const { data } = await apiClient.get<{
        data: LiveAttendee[];
        industries: IndustryStat[];
        meta: { totalItems: number };
      }>(`/admin/attendees?${params}`);

      setPreviewAttendees(data.data ?? []);
      setIndustries(data.industries ?? []);
      setTotalMatching(data.meta?.totalItems ?? 0);
    } catch {
      setPreviewAttendees([]);
      setIndustries([]);
      setTotalMatching(0);
    } finally {
      setLoadingPreview(false);
    }
  }, [selectedEventId, selectedIndustry, fromDate, toDate]);

  useEffect(() => {
    const t = setTimeout(loadPreview, 180);
    return () => clearTimeout(t);
  }, [loadPreview]);

  async function downloadEndpoint(
    key: string,
    endpoint: string,
    filename: string,
    scopeLabel: string,
    filterLabel: string,
  ) {
    if (downloadingKey) return;
    setDownloadingKey(key);
    try {
      const res = await apiClient.get(endpoint, { responseType: "blob" });
      triggerBlobDownload(res.data, filename);
      recordHistory(filename, scopeLabel, filterLabel);
      showToast(`Downloaded ${filename}`);
    } catch {
      showToast("Excel export failed");
    } finally {
      setDownloadingKey(null);
    }
  }

  function handleFilteredExport() {
    const params = new URLSearchParams();
    if (selectedEventId !== "ALL") params.set("eventId", selectedEventId);
    if (selectedIndustry !== "ALL") params.set("industry", selectedIndustry);
    if (fromDate) params.set("fromDate", fromDate);
    if (toDate) params.set("toDate", toDate);

    const evName =
      selectedEventId === "ALL"
        ? "All Events"
        : (events.find((e) => e.id === selectedEventId)?.name ?? "Event");
    const slug = evName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32);
    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = `vims_attendees_${slug}_${dateTag}.xlsx`;

    downloadEndpoint(
      "filtered",
      `/admin/export/attendees?${params}`,
      filename,
      evName,
      selectedIndustry === "ALL" ? "All Domains" : selectedIndustry,
    );
  }

  const totalDomainCount = industries.reduce((sum, item) => sum + item.count, 0) || 1;
  const dateTag = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-4 pb-6">
      {/* Midnight Header */}
      <div className="rounded-3xl bg-[#07101E] border border-[#E6DEC8]/20 p-5 text-white shadow-lg space-y-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
          Live Excel Export Center
        </span>
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">Data Export Center</h1>
          <p className="mt-0.5 text-xs text-slate-300">
            Authenticated `.xlsx` downloads directly from your live database.
          </p>
        </div>

        {/* Master 1-Tap Sheets */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          {[
            {
              key: "master-orgs",
              label: "Organisers",
              url: "/admin/export/organisers",
              file: `vims_organisers_${dateTag}.xlsx`,
            },
            {
              key: "master-events",
              label: "Events",
              url: "/admin/export/events",
              file: `vims_events_${dateTag}.xlsx`,
            },
            {
              key: "master-att",
              label: "Attendees",
              url: "/admin/export/attendees",
              file: `vims_attendees_all_${dateTag}.xlsx`,
            },
          ].map((m) => (
            <button
              key={m.key}
              type="button"
              disabled={!!downloadingKey}
              onClick={() => downloadEndpoint(m.key, m.url, m.file, `All ${m.label}`, "Master Sheet")}
              className="rounded-2xl bg-white/10 hover:bg-white/20 border border-white/10 py-2.5 px-2 text-center transition-all disabled:opacity-50"
            >
              <p className="text-[11px] font-extrabold text-white">
                {downloadingKey === m.key ? "…" : m.label}
              </p>
              <p className="text-[9px] text-[#5EEAD4] font-bold mt-0.5">.xlsx</p>
            </button>
          ))}
        </div>
      </div>

      {/* Responsive 2-Column Laptop Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
      <div className="lg:col-span-7 space-y-5">
      {/* Custom Filter & Export Card */}
      <section className="rounded-2xl ios-glass p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A6B3F] dark:text-[#D4B483]">
              Filtered Export
            </p>
            <h2 className="text-sm font-extrabold text-foreground">
              Event, Domain &amp; Date Range
            </h2>
          </div>
          <span className="rounded-full bg-[#0E1F3D]/10 dark:bg-white/10 px-2.5 py-1 text-[11px] font-extrabold text-foreground tabular-nums">
            {totalMatching} matched
          </span>
        </div>

        <div className="space-y-2.5">
          <select
            value={selectedEventId}
            onChange={(e) => {
              setSelectedEventId(e.target.value);
              setSelectedIndustry("ALL");
            }}
            className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-xs font-bold text-foreground focus:outline-none"
          >
            <option value="ALL">All Events ({events.length})</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name} ({ev.attendeeCount})
              </option>
            ))}
          </select>

          <select
            value={selectedIndustry}
            onChange={(e) => setSelectedIndustry(e.target.value)}
            className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-[#08101E] px-3.5 py-2.5 text-xs font-bold text-foreground focus:outline-none"
          >
            <option value="ALL">All Domains / Industries</option>
            {industries.map((item) => (
              <option key={item.industry} value={item.industry}>
                {item.industry} ({item.count})
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                From
              </label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-[#08101E] px-2.5 py-2 text-xs font-bold text-foreground"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                To
              </label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-[#08101E] px-2.5 py-2 text-xs font-bold text-foreground"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={!!downloadingKey || totalMatching === 0}
              onClick={handleFilteredExport}
              className="flex-1 rounded-2xl bg-[#0D9488] py-3 text-xs font-extrabold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
            >
              {downloadingKey === "filtered"
                ? "Generating Excel…"
                : `Download Filtered .xlsx (${totalMatching})`}
            </button>
            {(selectedEventId !== "ALL" ||
              selectedIndustry !== "ALL" ||
              fromDate ||
              toDate) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedEventId("ALL");
                  setSelectedIndustry("ALL");
                  setFromDate("");
                  setToDate("");
                }}
                className="rounded-2xl border border-[#DFD7C4] dark:border-white/15 px-3 py-3 text-xs font-bold text-foreground"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Live Preview Cards */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-foreground">
            Preview ({previewAttendees.length} of {totalMatching})
          </h2>
          <Link href="/admin/attendees" className="text-xs font-bold text-[#0D9488]">
            Full directory →
          </Link>
        </div>

        {loadingPreview ? (
          <div className="py-8 flex justify-center">
            <LinkLoader />
          </div>
        ) : previewAttendees.length === 0 ? (
          <div className="rounded-2xl ios-glass p-6 text-center text-xs text-muted-foreground">
            No attendees match this filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {previewAttendees.map((att) => (
              <div key={att.id} className="rounded-2xl ios-glass p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-foreground truncate">{att.fullName}</p>
                  {att.industry && (
                    <span className="shrink-0 rounded-full bg-[#EFE9DC] dark:bg-white/10 px-2 py-0.5 text-[9px] font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                      {att.industry}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground truncate">
                  {[att.company, att.designation].filter(Boolean).join(" · ")}
                </p>
                <p className="text-[10px] text-muted-foreground truncate">
                  {att.eventName} · {att.email}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
      </div>

      <div className="lg:col-span-5 space-y-5">
      {/* Live Domain Breakdown */}
      {industries.length > 0 && (
        <section className="rounded-2xl ios-glass p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-foreground">Domain Breakdown</h2>
            <span className="text-[10px] text-muted-foreground">Tap to filter</span>
          </div>
          <div className="space-y-2">
            {industries.slice(0, 6).map((item, idx) => {
              const pct = Math.round((item.count / totalDomainCount) * 100);
              const active = selectedIndustry === item.industry;
              return (
                <button
                  key={item.industry}
                  type="button"
                  onClick={() => setSelectedIndustry(active ? "ALL" : item.industry)}
                  className={`w-full text-left rounded-xl p-2.5 border transition-all ${
                    active
                      ? "border-[#0D9488] bg-[#0D9488]/10"
                      : "border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/[0.03]"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-bold text-foreground truncate">{item.industry}</span>
                    <span className="font-extrabold text-[#9A6B3F] dark:text-[#D4B483] tabular-nums">
                      {item.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#EFE9DC] dark:bg-white/10 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(pct, 6)}%` }}
                      className={`h-full rounded-full ${DOMAIN_BAR_COLORS[idx % DOMAIN_BAR_COLORS.length]}`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Per-Event Downloads */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-extrabold text-foreground">Per-Event Sheets</h2>
        {loadingEvents ? (
          <div className="py-6 flex justify-center">
            <LinkLoader />
          </div>
        ) : events.length === 0 ? (
          <div className="rounded-2xl ios-glass p-5 text-center text-xs text-muted-foreground">
            No events available yet.
          </div>
        ) : (
          <div className="space-y-2">
            {events.slice(0, 8).map((ev) => {
              const key = `ev-${ev.id}`;
              const slug = ev.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 28);
              return (
                <div
                  key={ev.id}
                  className="rounded-2xl ios-glass p-3.5 flex items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-foreground truncate">{ev.name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {ev.attendeeCount} attendees · {ev.organiser.organisation}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!!downloadingKey}
                    onClick={() =>
                      downloadEndpoint(
                        key,
                        `/admin/export/attendees?eventId=${encodeURIComponent(ev.id)}`,
                        `vims_${slug}_${dateTag}.xlsx`,
                        ev.name,
                        "Per-Event",
                      )
                    }
                    className="shrink-0 rounded-xl bg-[#0E1F3D] px-3 py-1.5 text-[11px] font-bold text-[#F7F4EE] disabled:opacity-50"
                  >
                    {downloadingKey === key ? "…" : ".xlsx"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Export History */}
      {history.length > 0 && (
        <section className="rounded-2xl ios-glass p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
              Recent Downloads
            </h2>
            <Link href="/admin/audit-log" className="text-[11px] font-bold text-[#0D9488]">
              Audit Log →
            </Link>
          </div>
          <div className="space-y-2">
            {history.slice(0, 5).map((entry) => (
              <div
                key={entry.id}
                className="rounded-xl bg-[#FBF9F5] dark:bg-white/5 border border-[#EFE9DC] dark:border-white/10 px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground truncate">{entry.scopeLabel}</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {entry.filterLabel} · {entry.exportedAt}
                  </p>
                </div>
                <span className="shrink-0 text-[10px] font-mono text-[#0D9488] font-bold">
                  .xlsx
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      </div>
      </div>
    </div>
  );
}
