"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient, clearStoredTokens } from "@/lib/api-client";
import { usePublicAppOrigin } from "@/lib/public-origin";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useAttendeeProfile, useBusinessCard, useProfileStatus } from "@/lib/hooks/use-attendee";
import { GlassCard, type CardFinish } from "@/components/GlassCard";
import { ShareDrawer } from "@/components/ShareDrawer";
import ThemeToggle from "@/components/ThemeToggle";
import { showToast } from "@/hooks/use-toast";

interface LocalCardProfile {
  firstName: string;
  lastName: string;
  designation: string;
  company: string;
  industry: string;
  city: string;
  phone: string;
  email: string;
  services: string[];
}

const EMPTY_CARD_PROFILE: LocalCardProfile = {
  firstName: "",
  lastName: "",
  designation: "",
  company: "",
  industry: "",
  city: "",
  phone: "",
  email: "",
  services: [],
};

const FINISH_OPTIONS: { key: CardFinish; swatch: string; label: string }[] = [
  { key: "navy", label: "Navy", swatch: "bg-[#0E1F3D] border-[#D4B483]" },
  { key: "ivory", label: "Ivory", swatch: "bg-[#F4EFE4] border-[#9A6B3F]" },
  { key: "obsidian", label: "Obsidian", swatch: "bg-[#090D16] border-[#D4B483]" },
];

export default function ProfilePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, logout } = useAuthStore();
  const { data: apiCard } = useBusinessCard();
  const { data: profile } = useAttendeeProfile();
  const { data: status } = useProfileStatus();

  const [shareOpen, setShareOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [finish, setFinish] = useState<CardFinish>("navy");
  const [localProfile, setLocalProfile] = useState<LocalCardProfile>(EMPTY_CARD_PROFILE);
  const [draft, setDraft] = useState<LocalCardProfile>(EMPTY_CARD_PROFILE);
  const cardRef = useRef<HTMLDivElement>(null);

  // Embedded Settings states (all options from Settings)
  const [isPaused, setIsPaused] = useState(false);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletionReason, setDeletionReason] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deletionRequested, setDeletionRequested] = useState(false);
  const [orgApp, setOrgApp] = useState<{
    status: "PENDING" | "APPROVED" | "REJECTED";
    organisationName: string;
    rejectionReason?: string | null;
  } | null>(null);

  useEffect(() => {
    apiClient
      .get<{
        application: {
          status: "PENDING" | "APPROVED" | "REJECTED";
          organisationName: string;
          rejectionReason?: string | null;
        } | null;
      }>("/auth/organiser-application/me")
      .then(({ data }) => setOrgApp(data?.application ?? null))
      .catch(() => setOrgApp(null));
  }, [user?.id]);

  // Only persist finish preference — never bleed another account's details from localStorage!
  useEffect(() => {
    try {
      const savedFinish = localStorage.getItem("vims:card_finish") as CardFinish | null;
      if (savedFinish && ["navy", "ivory", "obsidian"].includes(savedFinish)) {
        setFinish(savedFinish);
      }
      // Clean up legacy unscoped local profile key so stale test accounts never leak
      localStorage.removeItem("vims:local_card_profile");
      if (user?.id) {
        const scoped = localStorage.getItem(`vims:card_profile:${user.id}`);
        if (scoped) {
          const parsed = JSON.parse(scoped) as Partial<LocalCardProfile>;
          setLocalProfile({ ...EMPTY_CARD_PROFILE, ...parsed });
        } else {
          setLocalProfile(EMPTY_CARD_PROFILE);
        }
      }
    } catch {
      // ignore
    }
  }, [user?.id]);

  useEffect(() => {
    if (typeof profile?.isPaused === "boolean") {
      setIsPaused(profile.isPaused);
    }
  }, [profile?.isPaused]);

  const card = apiCard
    ? {
        firstName: apiCard.firstName ?? localProfile.firstName,
        lastName: apiCard.lastName ?? localProfile.lastName,
        designation: apiCard.designation ?? localProfile.designation,
        company: apiCard.company ?? localProfile.company,
        industry: apiCard.industry ?? localProfile.industry,
        city: apiCard.city ?? localProfile.city,
        phone: apiCard.phone ?? localProfile.phone,
        email: apiCard.email ?? localProfile.email,
        services: apiCard.services?.length ? apiCard.services : localProfile.services,
        profilePhotoUrl: apiCard.profilePhotoUrl,
        companyLogoUrl: apiCard.companyLogoUrl,
      }
    : { ...localProfile, email: user?.email ?? "", profilePhotoUrl: null, companyLogoUrl: null };

  useEffect(() => {
    if (!editing) {
      setDraft({
        firstName: card.firstName,
        lastName: card.lastName,
        designation: card.designation,
        company: card.company,
        industry: card.industry,
        city: card.city,
        phone: card.phone,
        email: card.email,
        services: card.services,
      });
    }
  }, [apiCard, editing]);

  const viewCount = status?.profileViewCount ?? 0;
  const shareCount = status?.cardShareCount ?? 0;
  const scanCount = status?.qrScanCount ?? 0;
  const publicOrigin = usePublicAppOrigin();
  const profileUrl = `${publicOrigin}/profile/${user?.id ?? "member"}`;

  function selectFinish(next: CardFinish) {
    setFinish(next);
    try {
      localStorage.setItem("vims:card_finish", next);
    } catch {
      // ignore
    }
  }

  function handleDownloadCard() {
    const vcf = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `N:${card.lastName};${card.firstName};;;`,
      `FN:${card.firstName} ${card.lastName}`,
      `ORG:${card.company}`,
      `TITLE:${card.designation}`,
      `TEL;TYPE=CELL:${card.phone}`,
      `EMAIL:${card.email}`,
      `ADR;TYPE=WORK:;;;${card.city};;;`,
      `URL:${profileUrl}`,
      "END:VCARD",
    ].join("\r\n");
    const blob = new Blob([vcf], { type: "text/vcard;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${card.firstName}-${card.lastName}.vcf`.toLowerCase();
    a.click();
    URL.revokeObjectURL(url);
    showToast("Card downloaded");
  }

  async function handleQuickSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiClient.patch("/attendees/me", {
        firstName: draft.firstName.trim(),
        lastName: draft.lastName.trim(),
        phone: draft.phone.trim(),
        designation: draft.designation.trim(),
        company: draft.company.trim(),
        industry: draft.industry.trim(),
        city: draft.city.trim(),
      });
      queryClient.invalidateQueries({ queryKey: ["business-card"] });
      queryClient.invalidateQueries({ queryKey: ["attendee-profile"] });
    } catch {
      // keep local update even if offline
    } finally {
      setLocalProfile(draft);
      try {
        if (user?.id) {
          localStorage.setItem(`vims:card_profile:${user.id}`, JSON.stringify(draft));
        }
      } catch {
        // ignore
      }
      setSaving(false);
      setEditing(false);
      showToast("Profile updated");
    }
  }

  async function togglePause() {
    if (pauseBusy) return;
    const next = !isPaused;
    setIsPaused(next);
    setPauseBusy(true);
    try {
      await apiClient.patch("/attendees/me", { isPaused: next });
      queryClient.invalidateQueries({ queryKey: ["attendee-profile"] });
      showToast(next ? "Profile paused" : "Profile active");
    } catch {
      setIsPaused(!next);
      showToast("Could not update");
    } finally {
      setPauseBusy(false);
    }
  }

  async function handleDataExport() {
    setExportBusy(true);
    try {
      const { data } = await apiClient.get<Record<string, unknown>>("/attendees/me/data-export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "my-vims-data.json";
      a.click();
      URL.revokeObjectURL(url);
      showToast("Data downloaded");
    } catch {
      showToast("Export failed");
    } finally {
      setExportBusy(false);
    }
  }

  async function handleDeletionRequest() {
    setDeleteBusy(true);
    try {
      const trimmed = deletionReason.trim();
      await apiClient.post("/attendees/me/request-deletion", trimmed ? { reason: trimmed } : {});
      setDeletionRequested(true);
      setShowDeleteConfirm(false);
      setDeletionReason("");
      showToast("Deletion request submitted");
    } catch {
      showToast("Could not submit request");
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await apiClient.post("/auth/logout");
    } catch {
      // ignore
    }
    try {
      localStorage.removeItem("vims:local_card_profile");
      if (user?.id) localStorage.removeItem(`vims:card_profile:${user.id}`);
    } catch {
      // ignore
    }
    clearStoredTokens();
    logout();
    router.push("/login");
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Digital Card with Corner Download + Pencil Quick Edit */}
      <div className="relative" ref={cardRef}>
        <GlassCard
          firstName={card.firstName}
          lastName={card.lastName}
          designation={card.designation}
          company={card.company}
          industry={card.industry}
          city={card.city}
          phone={card.phone}
          email={card.email}
          services={card.services}
          profilePhotoUrl={card.profilePhotoUrl}
          companyLogoUrl={card.companyLogoUrl}
          attendeeId={user?.id ?? "member"}
          profileViewCount={viewCount}
          cardShareCount={shareCount}
          qrScanCount={scanCount}
          finish={finish}
        />

        {/* Top-Right Corner Icons on Card: Quick Edit (Pencil) + Download */}
        <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            aria-label="Edit Profile"
            title="Edit Profile"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md hover:bg-black/55 transition-colors"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
            </svg>
          </button>
          <button
            type="button"
            onClick={handleDownloadCard}
            aria-label="Download Card"
            title="Download Card"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md hover:bg-black/55 transition-colors"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
          </button>
        </div>
      </div>

      {/* Card Finish Swatches + Single Share Button */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {FINISH_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => selectFinish(opt.key)}
              aria-label={opt.label}
              className={`h-6 w-6 rounded-full border-2 transition-transform ${opt.swatch} ${
                finish === opt.key ? "scale-110 ring-2 ring-[#0E1F3D]/30" : "opacity-70"
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShareOpen(true)}
          className="inline-flex items-center gap-2 rounded-2xl bg-[#0E1F3D] px-5 py-2.5 text-xs font-bold text-[#F7F4EE] shadow-md hover:bg-[#1B3B7A] transition-colors"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z" />
          </svg>
          Share My Card
        </button>
      </div>

      {/* Quick Edit Drawer (when Pencil or Edit Profile is tapped) */}
      {editing && (
        <form
          onSubmit={handleQuickSave}
          className="rounded-3xl border border-[#DFD7C4] bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-foreground">Edit Profile</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...EMPTY_CARD_PROFILE,
                    email: draft.email,
                    industry: draft.industry,
                    services: draft.services,
                  })
                }
                className="text-xs font-bold text-destructive"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="text-xs font-bold text-muted-foreground"
              >
                Cancel
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              autoComplete="off"
              placeholder="e.g. Priya"
              value={draft.firstName}
              onChange={(e) => setDraft({ ...draft, firstName: e.target.value })}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
            />
            <input
              type="text"
              autoComplete="off"
              placeholder="e.g. Sharma"
              value={draft.lastName}
              onChange={(e) => setDraft({ ...draft, lastName: e.target.value })}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
            />
            <input
              type="text"
              autoComplete="off"
              placeholder="e.g. Product Manager"
              value={draft.designation}
              onChange={(e) => setDraft({ ...draft, designation: e.target.value })}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
            />
            <input
              type="text"
              autoComplete="off"
              placeholder="e.g. Acme Tech"
              value={draft.company}
              onChange={(e) => setDraft({ ...draft, company: e.target.value })}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
            />
            <input
              type="tel"
              autoComplete="off"
              placeholder="e.g. +91 98765 43210"
              value={draft.phone}
              onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
            />
            <input
              type="text"
              autoComplete="off"
              placeholder="e.g. Chennai"
              value={draft.city}
              onChange={(e) => setDraft({ ...draft, city: e.target.value })}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-[#0E1F3D] py-2.5 text-xs font-bold text-[#F7F4EE] disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </form>
      )}

      {/* Embedded Settings Section — Big Visible Accessible Sections */}
      <section id="settings" className="space-y-3 pt-1">
        <h2 className="px-1 text-xs font-extrabold uppercase tracking-wider text-[#0E1F3D]/70 dark:text-[#D4B483]">
          Settings
        </h2>

        {/* Big Visible Edit Profile Card */}
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="flex w-full items-center justify-between rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-4 text-left shadow-sm active:scale-[0.99] transition-all"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0E1F3D]/10 dark:bg-white/10 text-[#0E1F3D] dark:text-[#E6DEC8]">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
              </svg>
            </span>
            <span className="text-sm font-bold text-foreground">Edit Profile</span>
          </div>
          <svg className="h-4 w-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
        </button>

        {/* Organiser Registration / Dual-Capability Portal Card */}
        <div className="rounded-2xl border border-[#D4B483]/50 bg-white dark:bg-[#0D1829] p-4 shadow-sm space-y-2.5">
          {user?.capabilities?.organiser || orgApp?.status === "APPROVED" ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">
                  Organiser Approved
                </span>
                <p className="mt-1 text-sm font-bold text-foreground">Organiser Dashboard</p>
                <p className="text-xs text-muted-foreground">
                  Create and manage events while keeping your Attendee access.
                </p>
              </div>
              <Link
                href="/dashboard"
                className="shrink-0 rounded-xl bg-[#0D9488] px-3.5 py-2 text-xs font-extrabold text-white hover:brightness-110 transition-all"
              >
                Open →
              </Link>
            </div>
          ) : orgApp?.status === "PENDING" ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
                  Pending Approval
                </span>
                <p className="mt-1 text-sm font-bold text-foreground">
                  Organiser Application Submitted
                </p>
                <p className="text-xs text-muted-foreground truncate">
                  {orgApp.organisationName} · Waiting for Admin review
                </p>
              </div>
              <Link
                href="/organiser/apply"
                className="shrink-0 rounded-xl border border-[#DFD7C4] dark:border-white/15 px-3 py-2 text-xs font-bold text-foreground"
              >
                Status
              </Link>
            </div>
          ) : orgApp?.status === "REJECTED" ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex rounded-full bg-rose-100 text-rose-700 px-2 py-0.5 text-[10px] font-bold">
                  Application Rejected
                </span>
                <Link
                  href="/organiser/apply"
                  className="text-xs font-bold text-[#0D9488] hover:underline"
                >
                  Re-Apply →
                </Link>
              </div>
              <p className="text-xs text-muted-foreground">
                {orgApp.rejectionReason || "Your previous organiser application was declined."}
              </p>
            </div>
          ) : (
            <Link
              href="/organiser/apply"
              className="flex items-center justify-between gap-3 group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D4B483]/20 text-[#9A6B3F] dark:text-[#D4B483]">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground">Register as an Organiser</p>
                  <p className="text-xs text-muted-foreground">
                    Host events on VIMS (requires Admin approval)
                  </p>
                </div>
              </div>
              <svg className="h-4 w-4 shrink-0 text-muted-foreground group-hover:translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
              </svg>
            </Link>
          )}
        </div>

        {/* Big Visible Appearance Toggle (Original Oval Dark/Light Toggle) */}
        <div className="flex items-center justify-between rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-4 shadow-sm">
          <span className="text-sm font-bold text-foreground">Appearance</span>
          <ThemeToggle />
        </div>

        {/* Big Visible Pause Profile Card */}
        <div className="flex items-center justify-between rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-4 shadow-sm">
          <span id="pause-profile-label" className="text-sm font-bold text-foreground">
            Pause Profile
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={isPaused}
            aria-labelledby="pause-profile-label"
            onClick={togglePause}
            disabled={pauseBusy}
            className={`relative h-7 w-12 rounded-full transition-colors ${
              isPaused ? "bg-[#0E1F3D]" : "bg-muted"
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${
                isPaused ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {/* Data & Account Card */}
        <div className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] divide-y divide-[#EFE9DC] dark:divide-white/10 shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={handleDataExport}
            disabled={exportBusy}
            className="flex w-full items-center justify-between px-4 py-4 text-left hover:bg-muted/30 transition-colors disabled:opacity-50"
          >
            <span className="text-sm font-bold text-foreground">
              {exportBusy ? "Preparing…" : "Download My Data"}
            </span>
            <svg className="h-4 w-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
          </button>

          <div className="px-4 py-4 space-y-2.5">
            {deletionRequested ? (
              <p className="text-xs font-semibold text-emerald-700">Deletion request submitted.</p>
            ) : showDeleteConfirm ? (
              <div className="space-y-2">
                <textarea
                  value={deletionReason}
                  onChange={(e) => setDeletionReason(e.target.value)}
                  maxLength={500}
                  placeholder="Reason (optional)"
                  className="w-full rounded-xl border border-border bg-muted/30 p-2.5 text-xs"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleDeletionRequest}
                    disabled={deleteBusy}
                    className="rounded-xl bg-destructive px-3.5 py-2 text-xs font-bold text-white"
                  >
                    {deleteBusy ? "Submitting…" : "Confirm Delete"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(false)}
                    className="rounded-xl border border-border px-3.5 py-2 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="flex w-full items-center justify-between text-left"
              >
                <span className="text-sm font-bold text-destructive">Request Data Deletion</span>
                <svg className="h-4 w-4 text-destructive" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-between px-4 py-4 text-left hover:bg-muted/30 transition-colors"
          >
            <span className="text-sm font-bold text-[#0E1F3D] dark:text-[#E6DEC8]">Log Out</span>
            <svg className="h-4 w-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
            </svg>
          </button>
        </div>
      </section>

      {/* Share Drawer (Copy Link + Share channels inside) */}
      <ShareDrawer
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        cardRef={cardRef}
        attendeeId={user?.id ?? "member"}
        profileUrl={profileUrl}
        attendeeName={`${card.firstName} ${card.lastName}`.trim()}
      />
    </div>
  );
}
