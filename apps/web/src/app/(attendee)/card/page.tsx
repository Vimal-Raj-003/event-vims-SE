"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useBusinessCard, useProfileStatus } from "@/lib/hooks/use-attendee";
import { GlassCard, type CardFinish } from "@/components/GlassCard";
import { ShareDrawer } from "@/components/ShareDrawer";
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
  bio: string;
}

const DEFAULT_CARD_PROFILE: LocalCardProfile = {
  firstName: "Deeksha",
  lastName: "Prakash",
  designation: "Product Lead & Founder",
  company: "VIMS Enterprise",
  industry: "Software & SaaS",
  city: "Chennai, India",
  phone: "+91 98401 44510",
  email: "attendee@test.com",
  services: ["Enterprise Networking", "Product Strategy", "B2B Partnerships"],
  bio: "Building frictionless event networking experiences and connecting founders, engineers, and enterprise leaders.",
};

const FINISH_OPTIONS: { key: CardFinish; label: string; swatch: string }[] = [
  { key: "navy", label: "Midnight Navy", swatch: "bg-[#0E1F3D] border-[#D4B483]" },
  { key: "ivory", label: "Warm Ivory", swatch: "bg-[#F4EFE4] border-[#9A6B3F]" },
  { key: "obsidian", label: "Obsidian Gold", swatch: "bg-[#090D16] border-[#D4B483]" },
];

export default function CardPage() {
  const { user } = useAuthStore();
  const { data: apiCard, isLoading: cardLoading } = useBusinessCard();
  const { data: status } = useProfileStatus();
  const [shareOpen, setShareOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [finish, setFinish] = useState<CardFinish>("navy");
  const [localProfile, setLocalProfile] = useState<LocalCardProfile>(DEFAULT_CARD_PROFILE);
  const [draft, setDraft] = useState<LocalCardProfile>(DEFAULT_CARD_PROFILE);
  const cardRef = useRef<HTMLDivElement>(null);

  // Hydrate saved finish & profile edits from localStorage
  useEffect(() => {
    try {
      const savedFinish = localStorage.getItem("vims:card_finish") as CardFinish | null;
      if (savedFinish && ["navy", "ivory", "obsidian"].includes(savedFinish)) {
        setFinish(savedFinish);
      }
      const savedProfile = localStorage.getItem("vims:local_card_profile");
      if (savedProfile) {
        const parsed = JSON.parse(savedProfile) as Partial<LocalCardProfile>;
        setLocalProfile((prev) => ({ ...prev, ...parsed }));
        setDraft((prev) => ({ ...prev, ...parsed }));
      } else if (user?.name || user?.email) {
        const parts = (user.name ?? "").trim().split(/\s+/);
        const derived: LocalCardProfile = {
          ...DEFAULT_CARD_PROFILE,
          firstName: parts[0] || DEFAULT_CARD_PROFILE.firstName,
          lastName: parts.slice(1).join(" ") || DEFAULT_CARD_PROFILE.lastName,
          email: user.email || DEFAULT_CARD_PROFILE.email,
        };
        setLocalProfile(derived);
        setDraft(derived);
      }
    } catch {
      // ignore storage errors
    }
  }, [user]);

  // Prefer live API business card when backend is online; fall back cleanly to local profile
  const card = apiCard
    ? {
        firstName: apiCard.firstName || localProfile.firstName,
        lastName: apiCard.lastName || localProfile.lastName,
        designation: apiCard.designation || localProfile.designation,
        company: apiCard.company || localProfile.company,
        industry: apiCard.industry || localProfile.industry,
        city: apiCard.city || localProfile.city,
        phone: apiCard.phone || localProfile.phone,
        email: apiCard.email || localProfile.email,
        services:
          apiCard.services && apiCard.services.length > 0
            ? apiCard.services
            : localProfile.services,
        bio: localProfile.bio,
        profilePhotoUrl: apiCard.profilePhotoUrl,
        companyLogoUrl: apiCard.companyLogoUrl,
      }
    : {
        ...localProfile,
        profilePhotoUrl: null,
        companyLogoUrl: null,
      };

  const viewCount = status?.profileViewCount ?? 42;
  const shareCount = status?.cardShareCount ?? 18;
  const scanCount = status?.qrScanCount ?? 27;

  const profileUrl = `${
    typeof window !== "undefined" ? window.location.origin : "https://se.vimsenterprise.com"
  }/profile/${user?.id ?? "member"}`;

  function handleSelectFinish(next: CardFinish) {
    setFinish(next);
    try {
      localStorage.setItem("vims:card_finish", next);
    } catch {
      // ignore
    }
  }

  function handleSaveInlineProfile(e: React.FormEvent) {
    e.preventDefault();
    setLocalProfile(draft);
    try {
      localStorage.setItem("vims:local_card_profile", JSON.stringify(draft));
    } catch {
      // ignore
    }
    setEditing(false);
    showToast("Digital business card updated");
  }

  function handleCopyValue(label: string, value: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(value).catch(() => {});
    }
    showToast(`${label} copied`);
  }

  function handleSaveToPhoneContacts() {
    const vcardLines = [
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

    const blob = new Blob([vcardLines], { type: "text/vcard;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${card.firstName}-${card.lastName}-contact.vcf`.toLowerCase();
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("Contact ready to save to your phone");
  }

  if (cardLoading && !apiCard) {
    return (
      <div className="flex min-h-[55vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0E1F3D] dark:border-[#D4B483] border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#0A1628] dark:text-[#F5F0E6] leading-tight">
            My Digital Business Card
          </h1>
          <p className="mt-1 text-sm text-[#0E1F3D]/65 dark:text-slate-400">
            Click your card to flip to full-size QR, customize its finish, or share in one tap.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setDraft(card);
              setEditing((v) => !v);
            }}
            className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#14223A] px-3.5 py-2 text-xs font-bold text-[#0E1F3D] dark:text-[#F5F0E6]"
          >
            {editing ? "Close Editor" : "Quick Edit"}
          </button>
          <Link
            href="/wizard"
            className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2 text-xs font-bold text-[#9A6B3F] dark:text-[#D4B483]"
          >
            Full Profile Setup
          </Link>
        </div>
      </div>

      {/* Pure Mobile Single-Column Layout */}
      <div className="space-y-5">
        {/* TOP: The Interactive Digital Business Card + Instant Actions */}
        <div className="space-y-4">
          <GlassCard
            ref={cardRef}
            firstName={card.firstName}
            lastName={card.lastName}
            designation={card.designation}
            company={card.company}
            industry={card.industry}
            services={card.services}
            city={card.city}
            phone={card.phone}
            email={card.email}
            profilePhotoUrl={card.profilePhotoUrl}
            companyLogoUrl={card.companyLogoUrl}
            profileViewCount={viewCount}
            cardShareCount={shareCount}
            qrScanCount={scanCount}
            attendeeId={user?.id ?? "member"}
            finish={finish}
          />

          {/* Card Finish Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DFD7C4] dark:border-[#D4B483]/18 bg-white dark:bg-[#14223A] px-4 py-3">
            <span className="text-xs font-bold text-[#0E1F3D]/70 dark:text-slate-300">
              Card Finish
            </span>
            <div className="flex items-center gap-2">
              {FINISH_OPTIONS.map((opt) => {
                const active = finish === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleSelectFinish(opt.key)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold transition-all ${
                      active
                        ? "bg-[#0E1F3D] dark:bg-[#E6DEC8] text-[#E6DEC8] dark:text-[#0A1628]"
                        : "border border-[#DFD7C4] dark:border-white/15 text-[#0E1F3D]/75 dark:text-slate-300"
                    }`}
                  >
                    <span
                      className={`h-2.5 w-2.5 rounded-full border ${opt.swatch}`}
                      aria-hidden="true"
                    />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Action Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="btn-navy py-3 px-4 text-xs font-bold"
            >
              Share My Card
            </button>
            <button
              type="button"
              onClick={handleSaveToPhoneContacts}
              className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#14223A] py-3 px-4 text-xs font-bold text-[#0A1628] dark:text-[#F5F0E6]"
            >
              Save to Phone
            </button>
            <button
              type="button"
              onClick={() => handleCopyValue("Profile link", profileUrl)}
              className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#14223A] py-3 px-4 text-xs font-bold text-[#0A1628] dark:text-[#F5F0E6]"
            >
              Copy Link
            </button>
          </div>
        </div>

        {/* BOTTOM: Quick Inline Editor OR Structured Profile Details & Activity */}
        <div className="space-y-4">
          {editing ? (
            <form
              onSubmit={handleSaveInlineProfile}
              className="rounded-2xl border border-[#DFD7C4] dark:border-[#D4B483]/22 bg-white dark:bg-[#14223A] p-5 sm:p-6 space-y-4 shadow-sm"
            >
              <div>
                <h2 className="text-base font-bold text-[#0A1628] dark:text-[#F5F0E6]">
                  Edit Your Card Details
                </h2>
                <p className="text-xs text-[#0E1F3D]/60 dark:text-slate-400 mt-0.5">
                  Updates your digital card immediately.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                    First Name
                  </label>
                  <input
                    value={draft.firstName}
                    onChange={(e) => setDraft({ ...draft, firstName: e.target.value })}
                    className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                    Last Name
                  </label>
                  <input
                    value={draft.lastName}
                    onChange={(e) => setDraft({ ...draft, lastName: e.target.value })}
                    className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                    Designation / Role
                  </label>
                  <input
                    value={draft.designation}
                    onChange={(e) => setDraft({ ...draft, designation: e.target.value })}
                    className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                    Company
                  </label>
                  <input
                    value={draft.company}
                    onChange={(e) => setDraft({ ...draft, company: e.target.value })}
                    className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                    Industry / Domain
                  </label>
                  <input
                    value={draft.industry}
                    onChange={(e) => setDraft({ ...draft, industry: e.target.value })}
                    className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                    City
                  </label>
                  <input
                    value={draft.city}
                    onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                    className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                    Phone Number
                  </label>
                  <input
                    value={draft.phone}
                    onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                    className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={draft.email}
                    onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                    className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483] mb-1">
                  Short Bio
                </label>
                <textarea
                  rows={2}
                  value={draft.bio}
                  onChange={(e) => setDraft({ ...draft, bio: e.target.value })}
                  className="w-full rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-[#08101E] px-3 py-2 text-sm text-[#0A1628] dark:text-[#F5F0E6]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded-xl border border-[#DFD7C4] dark:border-white/15 px-4 py-2 text-xs font-bold text-[#0E1F3D] dark:text-slate-300"
                >
                  Cancel
                </button>
                <button type="submit" className="btn-navy px-5 py-2 text-xs font-bold">
                  Save Changes
                </button>
              </div>
            </form>
          ) : (
            <>
              {/* Card Performance Summary */}
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: "Profile Views", value: viewCount },
                  { label: "Card Shares", value: shareCount },
                  { label: "QR Scans", value: scanCount },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-2xl border border-[#DFD7C4] dark:border-[#D4B483]/18 bg-white dark:bg-[#14223A] p-4"
                  >
                    <p className="text-2xl font-extrabold text-[#0A1628] dark:text-[#F5F0E6] tabular-nums leading-none">
                      {stat.value}
                    </p>
                    <p className="mt-1.5 text-[11px] font-semibold text-[#0E1F3D]/60 dark:text-slate-400">
                      {stat.label}
                    </p>
                  </div>
                ))}
              </div>

              {/* Professional Details Directory */}
              <div className="rounded-2xl border border-[#DFD7C4] dark:border-[#D4B483]/18 bg-white dark:bg-[#14223A] p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#0A1628] dark:text-[#F5F0E6]">
                    About &amp; Contact Details
                  </h2>
                  <p className="mt-1.5 text-sm text-[#0E1F3D]/75 dark:text-slate-300 leading-relaxed">
                    {card.bio}
                  </p>
                </div>

                <div className="divide-y divide-[#EFE9DC] dark:divide-white/10 text-sm">
                  {[
                    { label: "Email", value: card.email, copyable: true },
                    { label: "Phone", value: card.phone, copyable: true },
                    { label: "Company", value: card.company, copyable: false },
                    { label: "Industry", value: card.industry, copyable: false },
                    { label: "Location", value: card.city, copyable: false },
                  ].map((row) => (
                    <div
                      key={row.label}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <span className="text-xs font-semibold text-[#0E1F3D]/55 dark:text-slate-400">
                        {row.label}
                      </span>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs sm:text-sm font-semibold text-[#0A1628] dark:text-[#F5F0E6] truncate">
                          {row.value}
                        </span>
                        {row.copyable && (
                          <button
                            type="button"
                            onClick={() => handleCopyValue(row.label, row.value)}
                            aria-label={`Copy ${row.label}`}
                            className="rounded-lg p-1 text-[#9A6B3F] dark:text-[#D4B483] hover:bg-[#EFE9DC] dark:hover:bg-white/10"
                          >
                            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Expertise Chips */}
                {card.services.length > 0 && (
                  <div className="pt-1">
                    <p className="text-xs font-semibold text-[#0E1F3D]/55 dark:text-slate-400 mb-2">
                      Focus Areas &amp; Services
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {card.services.map((svc: string) => (
                        <span
                          key={svc}
                          className="rounded-full border border-[#DFD7C4] dark:border-white/15 bg-[#FBF9F5] dark:bg-white/5 px-3 py-1 text-xs font-semibold text-[#0E1F3D] dark:text-[#E6DEC8]"
                        >
                          {svc}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Share Drawer */}
      <ShareDrawer
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        cardRef={cardRef}
        attendeeName={`${card.firstName} ${card.lastName}`}
        attendeeId={user?.id ?? "member"}
        profileUrl={profileUrl}
      />
    </div>
  );
}
