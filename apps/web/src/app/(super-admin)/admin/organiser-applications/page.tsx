"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface OrganiserAppItem {
  id: string;
  userId: string;
  organisationName: string;
  contactName: string;
  contactEmail: string;
  contactMobile: string;
  website: string | null;
  eventTypes: string | null;
  expectedScale: string | null;
  notes: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  rejectionReason: string | null;
  reviewedAt: string | null;
  createdAt: string;
  user: {
    fullName: string;
    email: string;
    mobile: string | null;
    status: string;
  };
}

type StatusTab = "PENDING" | "APPROVED" | "REJECTED" | "";

export default function AdminOrganiserApplicationsPage() {
  const [items, setItems] = useState<OrganiserAppItem[]>([]);
  const [statusTab, setStatusTab] = useState<StatusTab>("PENDING");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingItem, setRejectingItem] = useState<OrganiserAppItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const loadApplications = useCallback(async () => {
    setLoading(true);
    try {
      const qs = statusTab ? `?status=${statusTab}&pageSize=100` : "?pageSize=100";
      const { data } = await apiClient.get<{ data: OrganiserAppItem[] }>(
        `/admin/organiser-applications${qs}`,
      );
      setItems(data?.data ?? []);
    } catch {
      showToast("Could not load organiser applications");
    } finally {
      setLoading(false);
    }
  }, [statusTab]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  async function handleApprove(item: OrganiserAppItem) {
    if (busyId) return;
    setBusyId(item.id);
    try {
      await apiClient.patch(`/admin/organiser-applications/${item.id}/approve`);
      showToast(`${item.organisationName} approved as Organiser!`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      await loadApplications();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not approve application");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectConfirm() {
    if (!rejectingItem || busyId) return;
    setBusyId(rejectingItem.id);
    try {
      await apiClient.patch(`/admin/organiser-applications/${rejectingItem.id}/reject`, {
        reason: rejectReason.trim() || "Organiser application declined by platform administrator.",
      });
      showToast(`Application for ${rejectingItem.organisationName} rejected`);
      window.dispatchEvent(new Event("vims:admin-refresh"));
      setRejectingItem(null);
      setRejectReason("");
      await loadApplications();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not reject application");
    } finally {
      setBusyId(null);
    }
  }

  const tabs: { key: StatusTab; label: string }[] = [
    { key: "PENDING", label: "Pending" },
    { key: "APPROVED", label: "Approved" },
    { key: "REJECTED", label: "Rejected" },
    { key: "", label: "All" },
  ];

  return (
    <div className="space-y-4 pb-6">
      <div className="rounded-3xl bg-[#07101E] border border-[#E6DEC8]/20 p-5 text-white shadow-lg space-y-1.5">
        <span className="inline-flex rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#D4B483]">
          Organiser Governance
        </span>
        <h1 className="text-xl font-extrabold tracking-tight">Organiser Applications</h1>
        <p className="text-xs text-slate-300">
          Review attendee applications to become VIMS Organisers. Approved accounts keep full Attendee access alongside Organiser permissions.
        </p>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.label}
            type="button"
            onClick={() => setStatusTab(t.key)}
            className={`rounded-xl px-4 py-2 text-xs font-extrabold transition-colors ${
              statusTab === t.key
                ? "bg-[#0E1F3D] text-[#F7F4EE] dark:bg-[#E6DEC8] dark:text-[#0A1628]"
                : "border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex min-h-[35vh] items-center justify-center">
          <LinkLoader label="Loading applications…" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-8 text-center">
          <p className="text-sm font-bold text-foreground">No organiser applications in this view</p>
          <p className="mt-1 text-xs text-muted-foreground">
            New applications from &ldquo;Want to be an Organiser?&rdquo; and Attendee Settings appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold text-foreground">
                      {item.organisationName}
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        item.status === "APPROVED"
                          ? "bg-emerald-100 text-emerald-800"
                          : item.status === "REJECTED"
                            ? "bg-rose-100 text-rose-700"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Applicant: <strong className="text-foreground">{item.contactName}</strong> ·{" "}
                    {item.contactEmail} · {item.contactMobile}
                  </p>
                </div>
                <span className="text-[11px] text-muted-foreground">
                  {new Date(item.createdAt).toLocaleDateString()}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl bg-[#FBF9F5] dark:bg-white/5 p-3 text-xs">
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Event Types</p>
                  <p className="font-semibold text-foreground">{item.eventTypes || "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Expected Scale</p>
                  <p className="font-semibold text-foreground">{item.expectedScale || "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Website</p>
                  {item.website ? (
                    <a
                      href={item.website.startsWith("http") ? item.website : `https://${item.website}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#0D9488] underline break-all"
                    >
                      {item.website}
                    </a>
                  ) : (
                    <p className="font-semibold text-foreground">—</p>
                  )}
                </div>
              </div>

              {item.notes && (
                <p className="text-xs text-muted-foreground leading-relaxed">{item.notes}</p>
              )}

              {item.status === "REJECTED" && item.rejectionReason && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  <strong>Rejection reason:</strong> {item.rejectionReason}
                </div>
              )}

              {item.status === "PENDING" && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleApprove(item)}
                    className="rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
                  >
                    {busyId === item.id ? "Approving…" : "Approve Organiser ✓"}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => {
                      setRejectingItem(item);
                      setRejectReason("");
                    }}
                    className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-4 py-2 text-xs font-extrabold text-rose-700 dark:text-rose-300 hover:bg-rose-100 disabled:opacity-50"
                  >
                    Reject with Reason
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Rejection Modal */}
      {rejectingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] p-5 shadow-2xl space-y-4">
            <div>
              <h3 className="text-base font-extrabold text-foreground">
                Reject {rejectingItem.organisationName}?
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Provide a clear reason so the applicant understands what is needed to re-apply.
              </p>
            </div>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Please provide an active organisation website or official event portfolio."
              className="w-full rounded-xl border border-border bg-muted/30 p-3 text-xs text-foreground focus:border-rose-500 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectingItem(null)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-bold text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === rejectingItem.id || !rejectReason.trim()}
                onClick={handleRejectConfirm}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busyId === rejectingItem.id ? "Rejecting…" : "Confirm Reject"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
