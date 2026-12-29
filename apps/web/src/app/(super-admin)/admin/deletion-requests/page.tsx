"use client";

import { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { apiClient } from "@/lib/api-client";
import { showToast } from "@/hooks/use-toast";
import { LinkLoader } from "@/components/LinkLoader";

interface DeletionReq {
  id: string;
  requesterEmail: string;
  reason?: string | null;
  status: string;
  requestedAt: string;
  event?: {
    id: string;
    name: string;
    organiser: { name: string; organisation?: string };
  } | null;
}

export default function DeletionRequestsPage() {
  const [requests, setRequests] = useState<DeletionReq[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [rejectModal, setRejectModal] = useState<DeletionReq | null>(null);
  const [reason, setReason] = useState("");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get<{ data: DeletionReq[] }>(
        "/admin/deletion-requests?page=1&pageSize=50",
      );
      setRequests(data.data ?? []);
    } catch {
      showToast("Could not load deletion requests");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  async function approve(req: DeletionReq) {
    if (actionId) return;
    setActionId(req.id);
    try {
      await apiClient.patch(`/admin/deletion-requests/${req.id}/approve`);
      showToast(
        req.event
          ? `Event "${req.event.name}" marked for deletion`
          : `Data erased for ${req.requesterEmail}`,
      );
      await loadRequests();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not approve deletion request");
    } finally {
      setActionId(null);
    }
  }

  async function reject() {
    if (!rejectModal || !reason.trim() || actionId) return;
    setActionId(rejectModal.id);
    try {
      await apiClient.patch(`/admin/deletion-requests/${rejectModal.id}/reject`, {
        reason: reason.trim(),
      });
      showToast("Deletion request rejected");
      setRejectModal(null);
      setReason("");
      await loadRequests();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg ?? "Could not reject deletion request");
    } finally {
      setActionId(null);
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-foreground tracking-tight">
            Deletion Requests
          </h1>
          <p className="text-xs text-muted-foreground">DPDP Right-to-Erasure queue</p>
        </div>
        <button
          type="button"
          onClick={loadRequests}
          className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 px-3 py-1.5 text-xs font-bold text-foreground"
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="flex min-h-[45vh] items-center justify-center">
          <LinkLoader label="Loading Queue…" />
        </div>
      ) : requests.length === 0 ? (
        <div className="rounded-3xl ios-glass p-8 text-center space-y-1">
          <p className="text-sm font-extrabold text-foreground">Queue is clear ✓</p>
          <p className="text-xs text-muted-foreground">
            No pending DPDP deletion requests right now.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {requests.map((req) => (
            <div key={req.id} className="rounded-2xl ios-glass p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider mb-1 ${
                      req.event
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                        : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                    }`}
                  >
                    {req.event ? "Event Deletion" : "Attendee Erasure"}
                  </span>
                  <p className="text-sm font-extrabold text-foreground break-all">
                    {req.requesterEmail}
                  </p>
                  {req.event && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Event: <span className="font-semibold text-foreground">{req.event.name}</span>{" "}
                      · {req.event.organiser.name}
                    </p>
                  )}
                  {req.reason && (
                    <p className="mt-1 text-xs text-muted-foreground">Reason: {req.reason}</p>
                  )}
                  <p className="mt-1 text-[10px] font-semibold text-[#9A6B3F] dark:text-[#D4B483]">
                    Requested{" "}
                    {new Date(req.requestedAt).toLocaleDateString("en-GB", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/60">
                <button
                  type="button"
                  onClick={() => approve(req)}
                  disabled={actionId === req.id}
                  className="rounded-xl bg-[#0D9488] py-2.5 text-xs font-extrabold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
                >
                  {actionId === req.id ? "Processing…" : "Approve & Erase"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRejectModal(req);
                    setReason("");
                  }}
                  disabled={actionId === req.id}
                  className="rounded-xl border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-300 disabled:opacity-50"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Slide-Up Rejection Sheet */}
      {mounted &&
        createPortal(
          <AnimatePresence>
            {rejectModal && (
              <div className="fixed inset-0 z-[985] flex items-end lg:items-center justify-center lg:p-6">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setRejectModal(null)}
                  className="fixed inset-0 bg-[#050A14]/65 backdrop-blur-sm"
                />
                <motion.div
                  initial={{ y: 40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 40, opacity: 0 }}
                  transition={{ type: "spring", damping: 28, stiffness: 320 }}
                  className="relative z-10 w-full max-w-[430px] lg:max-w-md rounded-t-[28px] lg:rounded-3xl border-t lg:border border-[#E6DEC8] dark:border-white/15 bg-white dark:bg-[#0D1829] px-5 pt-3 lg:pt-5 pb-7 shadow-2xl space-y-4"
                >
                  <div className="mx-auto h-1.5 w-11 rounded-full bg-slate-300 dark:bg-white/20 lg:hidden" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                      Decline Erasure Request
                    </p>
                    <h2 className="text-base font-extrabold text-foreground">
                      Reject {rejectModal.requesterEmail}
                    </h2>
                  </div>

                  <textarea
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={3}
                    placeholder="Provide a reason for rejection…"
                    className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 text-sm text-foreground focus:border-rose-500 focus:outline-none resize-none"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRejectModal(null);
                        setReason("");
                      }}
                      className="rounded-2xl border border-border py-2.5 text-xs font-bold text-foreground"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={reject}
                      disabled={!reason.trim() || !!actionId}
                      className="rounded-2xl bg-rose-600 py-2.5 text-xs font-extrabold text-white disabled:opacity-50"
                    >
                      {actionId ? "Rejecting…" : "Confirm Reject"}
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
