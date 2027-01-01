"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiClient, clearStoredTokens, getStoredTokens, setStoredTokens } from "@/lib/api-client";
import { usePublicAppOrigin } from "@/lib/public-origin";
import { useAuthStore } from "@/lib/stores/auth-store";
import { GlassCard, type CardFinish } from "@/components/GlassCard";
import { ShareDrawer } from "@/components/ShareDrawer";
import ThemeToggle from "@/components/ThemeToggle";
import { showToast } from "@/hooks/use-toast";

interface OrganiserCardData {
  firstName: string;
  lastName: string;
  designation: string;
  company: string;
  industry: string;
  city: string;
  phone: string;
  email: string;
}

const FINISH_OPTIONS: { key: CardFinish; label: string; swatch: string }[] = [
  { key: "navy", label: "Navy", swatch: "bg-[#0E1F3D] border-[#D4B483]" },
  { key: "ivory", label: "Ivory", swatch: "bg-[#F4EFE4] border-[#9A6B3F]" },
  { key: "obsidian", label: "Obsidian", swatch: "bg-[#090D16] border-[#D4B483]" },
];

export default function OrganiserProfilePage() {
  const router = useRouter();
  const { user, login, logout } = useAuthStore();
  const cardRef = useRef<HTMLDivElement>(null);

  const [finish, setFinish] = useState<CardFinish>("navy");
  const [shareOpen, setShareOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [switchingToAttendee, setSwitchingToAttendee] = useState(false);

  const EMPTY_ORG_CARD: OrganiserCardData = {
    firstName: "",
    lastName: "",
    designation: "",
    company: "",
    industry: "",
    city: "",
    phone: "",
    email: "",
  };

  const nameParts = (user?.name ?? "").trim().split(/\s+/).filter(Boolean);
  const [card, setCard] = useState<OrganiserCardData>({
    firstName: nameParts[0] || "",
    lastName: nameParts.slice(1).join(" ") || "",
    designation: "",
    company: user?.organisation || "",
    industry: "",
    city: "",
    phone: "",
    email: user?.email || "",
  });
  const [draft, setDraft] = useState<OrganiserCardData>(EMPTY_ORG_CARD);

  // Hydrate organiser profile strictly from the live API (never bleed stale hardcoded/localStorage values!)
  useEffect(() => {
    try {
      const savedFinish = localStorage.getItem("vims:org_card_finish") as CardFinish | null;
      if (savedFinish && ["navy", "ivory", "obsidian"].includes(savedFinish)) {
        setFinish(savedFinish);
      }
      localStorage.removeItem("vims:org_card_profile");
    } catch {
      // ignore
    }

    apiClient
      .get<{ name?: string; organisation?: string; email?: string; mobile?: string }>("/organisers/me")
      .then(({ data }) => {
        if (!data) return;
        const parts = (data.name ?? "").trim().split(/\s+/).filter(Boolean);
        setCard((prev) => {
          const next = {
            ...prev,
            firstName: parts[0] || "",
            lastName: parts.slice(1).join(" ") || "",
            company: data.organisation || "",
            email: data.email || "",
            phone: data.mobile || "",
          };
          setDraft(next);
          return next;
        });
      })
      .catch(() => {});
  }, [user?.id]);

  const publicOrigin = usePublicAppOrigin();
  const profileUrl = `${publicOrigin}/login`;

  function handleSelectFinish(next: CardFinish) {
    setFinish(next);
    try {
      localStorage.setItem("vims:org_card_finish", next);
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
      "END:VCARD",
    ].join("\r\n");
    const blob = new Blob([vcf], { type: "text/vcard;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${card.firstName}-${card.lastName}.vcf`.toLowerCase();
    a.click();
    URL.revokeObjectURL(url);
    showToast("Business card downloaded");
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiClient.patch("/organisers/me", {
        name: `${draft.firstName} ${draft.lastName}`.trim(),
        organisation: draft.company.trim(),
        mobile: draft.phone.trim(),
      });
    } catch {
      // keep local save
    } finally {
      setCard(draft);
      setSaving(false);
      setEditing(false);
      showToast("Organiser profile updated");
    }
  }

  async function handleSwitchToAttendee() {
    if (switchingToAttendee) return;
    setSwitchingToAttendee(true);
    try {
      const { data } = await apiClient.post<{
        accessToken?: string;
        role?: string;
        user?: {
          id: string;
          userId?: string;
          name?: string;
          email?: string;
          mobile?: string;
          eventId?: string | null;
          canAttend?: boolean;
          canOrganise?: boolean;
        };
      }>("/auth/switch-portal", { portal: "attendee" });

      if (data?.accessToken) {
        const existingRefresh = getStoredTokens()?.refreshToken ?? "";
        setStoredTokens({
          accessToken: data.accessToken,
          refreshToken: existingRefresh,
        });
        login(
          {
            id: data.user?.id ?? user?.id ?? "",
            userId: data.user?.userId ?? user?.userId,
            email: data.user?.email ?? user?.email ?? "",
            name: data.user?.name ?? user?.name ?? "",
            mobile: data.user?.mobile ?? user?.mobile,
            organisation: user?.organisation,
            organiserId: user?.organiserId,
            eventId: data.user?.eventId ?? user?.eventId,
            attendeeId: data.user?.id ?? user?.attendeeId,
            role: "attendee",
            capabilities: {
              attendee: true,
              organiser: true,
              admin: Boolean(user?.capabilities?.admin || user?.role === "super-admin"),
            },
          },
          data.accessToken,
          existingRefresh,
          true,
        );
      }
      try {
        localStorage.setItem("vims:organiser_as_attendee", "1");
      } catch {
        // ignore
      }
      showToast("Switched to Attendee Mode");
      router.push("/home");
    } catch {
      showToast("Could not switch to Attendee Mode");
    } finally {
      setSwitchingToAttendee(false);
    }
  }

  async function handleLogout() {
    try {
      await apiClient.post("/auth/logout");
    } catch {
      // ignore
    }
    try {
      localStorage.removeItem("vims:org_card_profile");
    } catch {
      // ignore
    }
    logout();
    clearStoredTokens();
    router.push("/login");
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Organiser Digital Business Card */}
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
          services={["Event Organiser", card.company]}
          attendeeId={user?.id ?? "organiser"}
          finish={finish}
        />

        {/* Top-Right Corner Icons: Edit + Download */}
        <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            aria-label="Edit Organiser Profile"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md hover:bg-black/55"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
            </svg>
          </button>
          <button
            type="button"
            onClick={handleDownloadCard}
            aria-label="Download Card"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md hover:bg-black/55"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
          </button>
        </div>
      </div>

      {/* Swatches + Single Share Button */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {FINISH_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => handleSelectFinish(opt.key)}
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
          className="inline-flex items-center gap-2 rounded-2xl bg-[#0E1F3D] px-5 py-2.5 text-xs font-bold text-[#F7F4EE] shadow-md hover:bg-[#1B3B7A]"
        >
          Share My Card
        </button>
      </div>

      {/* Inline Quick Edit */}
      {editing && (
        <form
          onSubmit={handleSave}
          className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 space-y-3 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-foreground">Edit Profile</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setDraft({ ...EMPTY_ORG_CARD, email: draft.email })}
                className="text-xs font-bold text-destructive"
              >
                Clear
              </button>
              <button type="button" onClick={() => setEditing(false)} className="text-xs font-bold text-muted-foreground">
                Cancel
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              autoComplete="off"
              placeholder="e.g. Karthik"
              value={draft.firstName}
              onChange={(e) => setDraft({ ...draft, firstName: e.target.value })}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
            />
            <input
              type="text"
              autoComplete="off"
              placeholder="e.g. Raj"
              value={draft.lastName}
              onChange={(e) => setDraft({ ...draft, lastName: e.target.value })}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
            />
            <input
              type="text"
              autoComplete="off"
              placeholder="e.g. Acme Events"
              value={draft.company}
              onChange={(e) => setDraft({ ...draft, company: e.target.value })}
              className="rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
            />
            <input
              type="text"
              autoComplete="off"
              placeholder="e.g. Event Organiser"
              value={draft.designation}
              onChange={(e) => setDraft({ ...draft, designation: e.target.value })}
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

      {/* Embedded Settings */}
      <section className="space-y-3 pt-1">
        <h2 className="px-1 text-xs font-extrabold uppercase tracking-wider text-[#0E1F3D]/70 dark:text-[#D4B483]">
          Settings
        </h2>

        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="flex w-full items-center justify-between rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-4 text-left shadow-sm"
        >
          <span className="text-sm font-bold text-foreground">Edit Profile</span>
          <svg className="h-4 w-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
        </button>

        <div className="flex items-center justify-between rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-4 shadow-sm">
          <span className="text-sm font-bold text-foreground">Appearance</span>
          <ThemeToggle />
        </div>

        <div className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-4 shadow-sm space-y-2.5">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">
            Switch Mode &amp; Portals
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={switchingToAttendee}
              onClick={handleSwitchToAttendee}
              className="rounded-xl bg-[#0D9488]/12 border border-[#0D9488]/30 py-2.5 text-center text-xs font-extrabold text-[#0D9488] dark:text-[#5EEAD4] disabled:opacity-50"
            >
              {switchingToAttendee ? "Switching…" : "Attendee Mode →"}
            </button>
            <Link
              href="/"
              className="rounded-xl border border-border bg-[#FBF9F5] dark:bg-white/5 py-2.5 text-center text-xs font-bold text-foreground"
            >
              Website ↗
            </Link>
          </div>
          {(user?.capabilities?.admin || user?.role === "super-admin") && (
            <Link
              href="/admin/overview"
              className="block w-full rounded-xl border border-[#BE123C]/30 bg-[#BE123C]/10 py-2 text-center text-xs font-extrabold text-[#BE123C] dark:text-rose-300"
            >
              Open Admin Dashboard →
            </Link>
          )}
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-between rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-4 text-left shadow-sm"
        >
          <span className="text-sm font-bold text-destructive">Log Out</span>
          <svg className="h-4 w-4 text-destructive" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
          </svg>
        </button>
      </section>

      <ShareDrawer
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        cardRef={cardRef}
        attendeeId={user?.id ?? "organiser"}
        attendeeName={`${card.firstName} ${card.lastName}`.trim()}
        profileUrl={profileUrl}
      />
    </div>
  );
}
