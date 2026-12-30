"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { apiClient, getStoredTokens } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { VimsLogo } from "@/components/VimsLogo";

interface ApplicationState {
  canOrganise: boolean;
  application: {
    id: string;
    organisation: string;
    contactEmail: string;
    contactMobile: string;
    websiteUrl?: string | null;
    description?: string | null;
    status: "PENDING" | "APPROVED" | "REJECTED" | string;
    rejectionReason?: string | null;
    createdAt: string;
    reviewedAt?: string | null;
  } | null;
}

export default function OrganiserApplyPage() {
  const user = useAuthStore((s) => s.user);
  const [checking, setChecking] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);
  const [appState, setAppState] = useState<ApplicationState | null>(null);

  const [organisation, setOrganisation] = useState("");
  const [contactEmail, setContactEmail] = useState(user?.email ?? "");
  const [contactMobile, setContactMobile] = useState(user?.mobile ?? "");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submittedMsg, setSubmittedMsg] = useState("");

  useEffect(() => {
    const tokens = getStoredTokens();
    if (!tokens?.accessToken) {
      setLoggedIn(false);
      setChecking(false);
      return;
    }

    apiClient
      .get<ApplicationState>("/auth/organiser-application/me")
      .then(({ data }) => {
        setLoggedIn(true);
        setAppState(data);
        if (user?.email) setContactEmail((prev) => prev || user.email);
        if (user?.mobile) setContactMobile((prev) => prev || user.mobile || "");
      })
      .catch(() => {
        setLoggedIn(false);
      })
      .finally(() => setChecking(false));
  }, [user?.email, user?.mobile]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError("");
    setSubmitting(true);
    try {
      const { data } = await apiClient.post<{ message: string; id: string; organisation: string }>(
        "/auth/organiser-application",
        {
          organisation: organisation.trim(),
          contactEmail: contactEmail.trim() || undefined,
          contactMobile: contactMobile.trim() || undefined,
          websiteUrl: websiteUrl.trim() || undefined,
          description: description.trim() || undefined,
        },
      );
      setSubmittedMsg(data.message);
      setAppState({
        canOrganise: false,
        application: {
          id: data.id,
          organisation: data.organisation,
          contactEmail,
          contactMobile,
          status: "PENDING",
          createdAt: new Date().toISOString(),
        },
      });
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data
        ?.message;
      setError(Array.isArray(msg) ? (msg[0] ?? "Submission failed.") : (msg ?? "Could not submit application."));
    } finally {
      setSubmitting(false);
    }
  }

  const inputCls =
    "w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-[#0D9488] focus:outline-none";

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F4EE] dark:bg-[#050911]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0D9488]/30 border-t-[#0D9488]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F7F4EE] dark:bg-[#050911] px-4 py-10">
      <div className="w-full max-w-lg rounded-3xl ios-glass p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <VimsLogo size={38} variant="onLight" />
            <span className="text-base font-extrabold text-foreground">
              VIMS <span className="text-[#0D9488] dark:text-[#5EEAD4]">Events</span>
            </span>
          </Link>
          <span className="rounded-full bg-[#0D9488]/15 border border-[#0D9488]/30 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#0D9488] dark:text-[#5EEAD4]">
            Organiser Program
          </span>
        </div>

        {!loggedIn ? (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
                Want to be an Organiser?
              </h1>
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                Every Organiser starts with a verified VIMS account. Sign in or create your account first, and we&apos;ll bring you right back to submit your organisation details for Admin approval.
              </p>
            </div>

            <div className="rounded-2xl bg-[#FBF9F5] dark:bg-white/5 border border-[#EFE9DC] dark:border-white/10 p-4 space-y-2 text-xs text-muted-foreground">
              <p className="font-extrabold text-foreground">How Organiser Approval Works</p>
              <p>1. Create or log in to your VIMS account.</p>
              <p>2. Submit your organisation &amp; contact details.</p>
              <p>3. Continue using VIMS as an Attendee while Admin reviews your application.</p>
              <p>4. Once approved, unlock the Organiser Dashboard — while keeping Attendee access at other events.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Link
                href="/register?intent=organiser"
                className="rounded-2xl bg-[#0D9488] py-3.5 text-center text-sm font-extrabold text-white shadow-md hover:brightness-110 transition-all"
              >
                Create Account &amp; Apply
              </Link>
              <Link
                href="/login?redirect=/organiser/apply"
                className="rounded-2xl bg-[#0E1F3D] dark:bg-[#E6DEC8] py-3.5 text-center text-sm font-extrabold text-[#F7F4EE] dark:text-[#0A1628] shadow-md hover:brightness-110 transition-all"
              >
                Login &amp; Apply
              </Link>
            </div>
          </div>
        ) : appState?.canOrganise ? (
          <div className="space-y-4 text-center py-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-2xl">
              ✓
            </div>
            <h1 className="text-2xl font-extrabold text-foreground">Organiser Access Approved!</h1>
            <p className="text-sm text-muted-foreground">
              Your account has approved Organiser permissions alongside full Attendee access.
            </p>
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <Link
                href="/dashboard"
                className="rounded-2xl bg-[#0D9488] py-3 text-center text-xs font-extrabold text-white"
              >
                Open Organiser Dashboard
              </Link>
              <Link
                href="/home"
                className="rounded-2xl border border-border py-3 text-center text-xs font-bold text-foreground"
              >
                Attendee Home
              </Link>
            </div>
          </div>
        ) : appState?.application?.status === "PENDING" ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-300 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-4 space-y-2">
              <span className="inline-block rounded-full bg-amber-200/80 text-amber-900 px-2.5 py-0.5 text-[10px] font-extrabold uppercase">
                Pending Admin Approval
              </span>
              <h1 className="text-xl font-extrabold text-foreground">
                Application Submitted for {appState.application.organisation}
              </h1>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {submittedMsg ||
                  "Our Admin team is reviewing your organiser request. Until approved, you have full normal Attendee access across VIMS."}
              </p>
            </div>
            <Link
              href="/home"
              className="block w-full rounded-2xl bg-[#0E1F3D] dark:bg-[#E6DEC8] py-3.5 text-center text-sm font-extrabold text-[#F7F4EE] dark:text-[#0A1628]"
            >
              Continue to Attendee Home →
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
                Register as an Organiser
              </h1>
              <p className="mt-1 text-xs text-muted-foreground">
                Submit your organisation details for Admin review. You keep full Attendee access at all times.
              </p>
            </div>

            {appState?.application?.status === "REJECTED" && (
              <div className="rounded-2xl border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-3.5 space-y-1">
                <p className="text-xs font-extrabold text-rose-700 dark:text-rose-300">
                  Previous Application Declined
                </p>
                <p className="text-xs text-muted-foreground">
                  Reason: {appState.application.rejectionReason || "Please update your details and re-apply."}
                </p>
              </div>
            )}

            {error && (
              <div className="rounded-2xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  Organisation / Company Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., TechConnect India Pvt. Ltd."
                  value={organisation}
                  onChange={(e) => setOrganisation(e.target.value)}
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Contact Email *
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="events@company.com"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Contact Mobile *
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="9845011223"
                    value={contactMobile}
                    onChange={(e) => setContactMobile(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  Website URL (optional)
                </label>
                <input
                  type="url"
                  placeholder="https://yourorganisation.com"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  className={inputCls}
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  Tell us about the events you host (optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  placeholder="Conferences, founder mixers, B2B summits, expected audience size…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className={`${inputCls} resize-none`}
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-lg shadow-[#0D9488]/25 hover:brightness-110 disabled:opacity-50"
              >
                {submitting ? "Submitting Application…" : "Submit Organiser Application"}
              </button>
            </form>

            <p className="text-center text-xs text-muted-foreground">
              <Link href="/home" className="font-bold hover:text-foreground">
                ← Back to Attendee Home
              </Link>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
