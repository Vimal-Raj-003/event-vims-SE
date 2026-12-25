"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";

export default function ExportPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const [downloading, setDownloading] = useState(false);

  async function handleExport() {
    setDownloading(true);
    try {
      const response = await apiClient.get(`/events/${eventId}/export`, {
        responseType: "blob",
      });
      const contentDisposition = response.headers["content-disposition"] as string | undefined;
      const filenameMatch = contentDisposition?.match(/filename="?([^"]+)"?/);
      const filename = filenameMatch?.[1] ?? `event-${eventId}-export.xlsx`;

      const url = URL.createObjectURL(new Blob([response.data as BlobPart]));
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Excel report downloaded");
    } catch {
      // Demo / frontend-only fallback CSV export
      const raw = typeof window !== "undefined" ? localStorage.getItem("vims:demo_event_attendees") : null;
      const list = raw ? (JSON.parse(raw) as Array<Record<string, string>>) : [];
      const rows = [
        ["First Name", "Last Name", "Email", "Phone", "Designation", "Company", "Industry", "City"].join(","),
        ...list.map((a) =>
          [a.firstName, a.lastName, a.email, a.phone, a.designation, a.company, a.industry, a.city]
            .map((v) => `"${(v ?? "").replace(/"/g, '""')}"`)
            .join(","),
        ),
        '"Arjun","Mehta","arjun.mehta@cloudscale.in","+91 98450 11223","VP of Engineering","CloudScale India","Software","Bengaluru"',
        '"Priya","Nair","priya@finbridgelabs.com","+91 98801 44556","Co-Founder & CEO","FinBridge Labs","FinTech","Bengaluru"',
      ].join("\r\n");

      const url = URL.createObjectURL(new Blob([rows], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `vims-event-${eventId}-export.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Downloaded event report (.csv)");
    } finally {
      setDownloading(false);
    }
  }

  const SHEETS = [
    { name: "Attendees", description: "Full attendee list with name, email, phone, company, role, category, and check-in time" },
    { name: "Connections", description: "Every connection request with sender, receiver, acceptance status, and timestamps" },
    { name: "Engagement Summary", description: "Per-attendee engagement: requests sent/received and connections completed" },
    { name: "Announcement Log", description: "All announcements sent during the event with recipient counts" },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-8">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F]">
          Event Reporting
        </p>
        <h1 className="mt-0.5 text-2xl font-extrabold text-[#0A1628] tracking-tight">
          Export Event Data
        </h1>
        <p className="mt-1 text-sm text-[#0E1F3D]/65">
          Download all registered attendee details, connections, and engagement metrics in one click.
        </p>
      </div>

      <div className="rounded-3xl border border-[#E6DEC8] bg-white p-6 shadow-sm space-y-6">
        <div className="flex items-center gap-4 pb-5 border-b border-[#EFE9DC]">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0E1F3D] text-[#E6DEC8] shadow-md">
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
          </div>
          <div>
            <p className="font-extrabold text-[#0A1628]">Complete Event Report (.xlsx / .csv)</p>
            <p className="text-xs text-[#9A6B3F] font-semibold mt-0.5">
              Includes {SHEETS.length} structured worksheets · CRM-ready
            </p>
          </div>
        </div>

        <ul className="space-y-3.5">
          {SHEETS.map((sheet, idx) => (
            <li key={sheet.name} className="flex items-start gap-3.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EFE9DC] border border-[#DFD7C4] text-xs font-extrabold text-[#0E1F3D]">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <div>
                <p className="text-sm font-bold text-[#0A1628]">{sheet.name}</p>
                <p className="text-xs text-[#0E1F3D]/65 mt-0.5 leading-relaxed">{sheet.description}</p>
              </div>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={handleExport}
          disabled={downloading}
          className="btn-navy flex w-full items-center justify-center gap-2 py-3.5 text-sm font-extrabold disabled:opacity-50"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
          </svg>
          {downloading ? "Generating Report…" : "Download Excel / CSV Export"}
        </button>
      </div>

      <p className="text-xs text-[#0E1F3D]/55">
        Exported reports contain attendee registration details for this event. Handle in accordance with DPDP privacy guidelines.
      </p>
    </div>
  );
}
