"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useAnalytics, useAttendeeProfile, useSuggestions } from "@/lib/hooks/use-attendee";
import { LinkLoader } from "@/components/LinkLoader";
import { FlipFlashcard } from "@/components/FlipFlashcard";
import { NetworkingPulseChart } from "@/components/NetworkingPulseChart";
import { InstallAppBanner } from "@/components/InstallAppBanner";

export default function DashboardPage() {
  const router = useRouter();
  const { activeEventId } = useAuthStore();
  const { data: analytics, isLoading: analyticsLoading } = useAnalytics();
  const { data: profile } = useAttendeeProfile();
  const { data: suggestionsData } = useSuggestions(activeEventId);

  if (analyticsLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <LinkLoader label="Connecting your network…" />
      </div>
    );
  }

  const a = analytics ?? {
    connections: { total: 0, thisWeek: 0, pending: 0 },
    profileViews: { total: 0, thisWeek: 0, recentViewers: [] },
    cardShares: { total: 0, thisWeek: 0, byMethod: {} },
    qrScans: { total: 0, thisWeek: 0 },
    networkingScore: 0,
    engagementTrend: "flat" as const,
  };

  const topSuggestions = (suggestionsData?.data ?? []).slice(0, 3);

  // Profile completeness
  const allFields = profile
    ? [
        profile.firstName, profile.lastName, profile.email, profile.phone,
        profile.designation, profile.company, profile.industry, profile.city,
        profile.profilePhotoUrl, profile.occupation, profile.businessType,
      ]
    : [];
  const filledCount = allFields.filter((v) => v !== null && v !== undefined && v !== "").length;
  const completenessPercent = allFields.length > 0 ? Math.round((filledCount / allFields.length) * 100) : 0;

  const trendIcon = a.engagementTrend === "up" ? "↑" : a.engagementTrend === "down" ? "↓" : "→";
  const trendColor = a.engagementTrend === "up" ? "text-emerald-400" : a.engagementTrend === "down" ? "text-rose-400" : "text-[#E6DEC8]/80";

  function handleHostEvent() {
    try {
      if (!localStorage.getItem("vims:tokens")) {
        localStorage.setItem(
          "vims:tokens",
          JSON.stringify({ accessToken: "demo-access-token", refreshToken: "demo-refresh-token" }),
        );
      }
      localStorage.setItem("vims:organiser_demo", "1");
    } catch {
      // ignore
    }
    router.push("/events/new");
  }

  return (
    <div className="space-y-5 pb-4">
      {/* Executive Midnight Navy Hero Banner */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 230, damping: 24 }}
        className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-5 sm:p-6 text-white shadow-xl shadow-[#0A1628]/15"
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="vims-glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#E6DEC8]">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Live Event · Active
              </span>
              <span className="rounded-full bg-white/10 border border-white/15 px-2.5 py-1 text-[10px] font-bold text-[#E6DEC8]">
                Profile {completenessPercent}%
              </span>
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                Welcome{profile?.firstName ? `, ${profile.firstName}` : ""}
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-slate-300">
                Your event network, verified cards, and live connections at a glance.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Link href="/scan" className="btn-primary px-4 py-2 text-xs">
                Scan QR / Card
              </Link>
              <button
                type="button"
                onClick={handleHostEvent}
                className="btn-ghost px-4 py-2 text-xs"
              >
                + Host an Event
              </button>
            </div>
          </div>

          {/* Networking Score Ring */}
          <div className="flex items-center gap-4 sm:flex-col sm:gap-1.5 rounded-2xl bg-white/[0.06] border border-[#E6DEC8]/15 px-4 py-3 backdrop-blur-sm self-start sm:self-auto">
            <div className="relative flex h-16 w-16 items-center justify-center">
              <svg className="h-16 w-16 -rotate-90" viewBox="0 0 36 36">
                <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(230,222,200,0.2)" strokeWidth="2.8" />
                <circle
                  cx="18" cy="18" r="15.5" fill="none"
                  stroke="#D4B483"
                  strokeWidth="2.8"
                  strokeDasharray={`${a.networkingScore} 100`}
                  strokeLinecap="round"
                />
              </svg>
              <span className="absolute text-base font-extrabold text-white tabular-nums">
                {a.networkingScore}
              </span>
            </div>
            <div className="sm:text-center">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#E6DEC8]/80">
                Network Score
              </p>
              <p className={`text-xs font-bold ${trendColor}`}>
                {trendIcon} Active
              </p>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Interactive 3D Flip Flashcards Quick Stats Grid (2x2 Mobile View) */}
      <div className="mb-5 grid grid-cols-2 gap-3">
        <FlipFlashcard
          index={0}
          className="h-[152px]"
          front={
            <>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9A6B3F] dark:text-[#D4B483]">
                  Connections
                </span>
                <svg className="h-4 w-4 text-[#0E1F3D]/70 dark:text-[#E6DEC8]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
                </svg>
              </div>
              <div>
                <p className="text-3xl font-extrabold text-[#0A1628] dark:text-[#F5F0E6] tabular-nums leading-none">
                  {a.connections.total}
                </p>
                <p className="mt-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {a.connections.thisWeek > 0 ? `+${a.connections.thisWeek} this week` : "Mutual verified network"}
                </p>
              </div>
            </>
          }
          back={
            <>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#D4B483]">
                Verified Network
              </p>
              <p className="text-xs text-white/90 leading-relaxed font-medium">
                {a.connections.pending > 0
                  ? `${a.connections.pending} new request(s) waiting in Notifications.`
                  : "Browse My Groups to meet more founders & leaders."}
              </p>
              <p className="text-[10px] font-semibold text-[#E6DEC8]/75">
                DPDP mutual consent active
              </p>
            </>
          }
        />

        <FlipFlashcard
          index={1}
          className="h-[152px]"
          front={
            <>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9A6B3F] dark:text-[#D4B483]">
                  Card Shares
                </span>
                <svg className="h-4 w-4 text-[#0E1F3D]/70 dark:text-[#E6DEC8]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z" />
                </svg>
              </div>
              <div>
                <p className="text-3xl font-extrabold text-[#0A1628] dark:text-[#F5F0E6] tabular-nums leading-none">
                  {a.cardShares.total}
                </p>
                <p className="mt-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {a.cardShares.thisWeek > 0 ? `+${a.cardShares.thisWeek} this week` : "Digital card exchanges"}
                </p>
              </div>
            </>
          }
          back={
            <>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#D4B483]">
                Instant Card Share
              </p>
              <p className="text-xs text-white/90 leading-relaxed font-medium">
                Your digital card updates live whenever you edit your role or phone.
              </p>
              <p className="text-[10px] font-semibold text-[#E6DEC8]/75">
                Open Profile to share QR
              </p>
            </>
          }
        />

        <FlipFlashcard
          index={2}
          className="h-[152px]"
          front={
            <>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9A6B3F] dark:text-[#D4B483]">
                  Profile Views
                </span>
                <svg className="h-4 w-4 text-[#0E1F3D]/70 dark:text-[#E6DEC8]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <div>
                <p className="text-3xl font-extrabold text-[#0A1628] dark:text-[#F5F0E6] tabular-nums leading-none">
                  {a.profileViews.total}
                </p>
                <p className="mt-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {a.profileViews.thisWeek > 0 ? `+${a.profileViews.thisWeek} this week` : "Across joined events"}
                </p>
              </div>
            </>
          }
          back={
            <>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#D4B483]">
                Visibility Boost
              </p>
              <p className="text-xs text-white/90 leading-relaxed font-medium">
                Profiles at {completenessPercent}% completeness get 2.4× more event introductions.
              </p>
              <p className="text-[10px] font-semibold text-[#E6DEC8]/75">
                Keep your headline crisp
              </p>
            </>
          }
        />

        <FlipFlashcard
          index={3}
          className="h-[152px]"
          front={
            <>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#9A6B3F] dark:text-[#D4B483]">
                  QR Scans
                </span>
                <svg className="h-4 w-4 text-[#0E1F3D]/70 dark:text-[#E6DEC8]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5z" />
                </svg>
              </div>
              <div>
                <p className="text-3xl font-extrabold text-[#0A1628] dark:text-[#F5F0E6] tabular-nums leading-none">
                  {a.qrScans.total}
                </p>
                <p className="mt-2 text-[11px] font-semibold text-[#0E1F3D]/60 dark:text-[#CBD5E1]">
                  Event &amp; card scans
                </p>
              </div>
            </>
          }
          back={
            <>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#D4B483]">
                Smart Scanner
              </p>
              <p className="text-xs text-white/90 leading-relaxed font-medium">
                Scan event QRs, fellow attendees, or snap multiple paper cards in one photo.
              </p>
              <p className="text-[10px] font-semibold text-[#E6DEC8]/75">
                Tap Scan QR below anytime
              </p>
            </>
          }
        />
      </div>

      {/* Mobile Single-Column Stack: Networking Pulse + People You Should Meet */}
      <div className="space-y-5">
        <div className="space-y-5">
          {/* Smooth Networking Activity Pulse Curve */}
          <NetworkingPulseChart />

          {/* Pending Connections */}
          {a.connections.pending > 0 && (
            <Link
              href="/requests"
              className="flex items-center gap-3 rounded-2xl border border-amber-200 dark:border-amber-400/25 bg-amber-50 dark:bg-amber-500/10 p-4 transition-all hover:bg-amber-100 dark:hover:bg-amber-500/15"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-500/20">
                <span className="text-sm font-bold text-amber-700 dark:text-amber-300">{a.connections.pending}</span>
              </div>
              <div>
                <p className="text-sm font-bold text-amber-900 dark:text-amber-200">Pending Requests</p>
                <p className="text-xs text-amber-700 dark:text-amber-300/80">You have {a.connections.pending} connection request(s) waiting</p>
              </div>
              <svg className="ml-auto h-4 w-4 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
              </svg>
            </Link>
          )}
        </div>

        <div className="space-y-5">
          {/* Suggestions Preview */}
          {topSuggestions.length > 0 && (
            <div className="rounded-3xl ios-glass p-5">
              <div className="mb-3.5 flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">People You Should Meet</h2>
                <Link href="/suggestions" className="text-xs font-bold text-[#9A6B3F] dark:text-[#D4B483] hover:underline">
                  See All →
                </Link>
              </div>
              <div className="space-y-2.5">
                {topSuggestions.map((s: { attendee: { id: string; firstName: string; lastName: string; designation: string; company: string; profilePhotoUrl: string | null }; score: number }, idx: number) => (
                  <motion.div
                    key={s.attendee.id}
                    initial={{ opacity: 0, y: 18, scale: 0.96 }}
                    whileInView={{ opacity: 1, y: 0, scale: 1 }}
                    whileHover={{ y: -4, scale: 1.02 }}
                    whileTap={{ scale: 0.99 }}
                    viewport={{ once: false, amount: 0.2 }}
                    transition={{ type: "spring", stiffness: 280, damping: 22, delay: idx * 0.05 }}
                  >
                    <Link
                      href={`/profile/${s.attendee.id}?from=home`}
                      className="flex items-center gap-3 rounded-2xl border border-[#E6DEC8] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/[0.04] p-3.5 hover:shadow-md transition-all"
                    >
                      <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[#0E1F3D] text-xs font-extrabold text-[#E6DEC8]">
                        {s.attendee.profilePhotoUrl ? (
                          <img src={s.attendee.profilePhotoUrl} alt="" className="h-full w-full rounded-xl object-cover" />
                        ) : (
                          `${s.attendee.firstName?.[0] ?? ""}${s.attendee.lastName?.[0] ?? ""}`
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-[#0A1628] dark:text-[#F5F0E6] truncate">
                          {s.attendee.firstName} {s.attendee.lastName}
                        </p>
                        <p className="text-xs text-[#0E1F3D]/65 dark:text-[#CBD5E1] truncate">
                          {s.attendee.designation} at {s.attendee.company}
                        </p>
                      </div>
                      <svg className="h-4 w-4 shrink-0 text-[#0E1F3D]/40 dark:text-[#E6DEC8]/60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                      </svg>
                    </Link>
                  </motion.div>
                ))}
              </div>
            </div>
          )}

          {/* Recent Profile Viewers */}
          {a.profileViews.recentViewers.length > 0 && (
            <div className="rounded-3xl ios-glass p-5">
              <h2 className="mb-3 text-sm font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">Recent Viewers</h2>
              <div className="flex -space-x-2">
                {a.profileViews.recentViewers.map((viewer: { id: string; firstName: string; lastName: string; profilePhotoUrl: string | null }) => (
                  <Link key={viewer.id} href={`/profile/${viewer.id}?from=home_viewers`} title={`${viewer.firstName} ${viewer.lastName}`}>
                    {viewer.profilePhotoUrl ? (
                      <img
                        src={viewer.profilePhotoUrl}
                        alt={`${viewer.firstName} ${viewer.lastName}`}
                        className="h-9 w-9 rounded-full border-2 border-white object-cover"
                      />
                    ) : (
                      <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#0E1F3D] text-[10px] font-bold text-[#E6DEC8]">
                        {viewer.firstName?.[0]}{viewer.lastName?.[0]}
                      </div>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Action Cards: Multi-Card Snap + Host an Event */}
      <div className="space-y-4">
        <Link
          href="/scan?mode=visiting_card#multi-card"
          className="flex items-center justify-between gap-4 rounded-3xl ios-glass p-5 hover:shadow-md transition-all group"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0E1F3D] text-[#E6DEC8] shadow-sm">
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
                1 Photo → All Mobile Contacts
              </p>
              <h2 className="text-sm font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                Multi-Card Snap &amp; Save to Phone
              </h2>
              <p className="mt-0.5 text-xs text-[#0E1F3D]/65 dark:text-[#CBD5E1]">
                Collected many cards? Capture them all in one photo &amp; save straight to your phone contacts.
              </p>
            </div>
          </div>
          <span className="shrink-0 text-sm font-extrabold text-[#0E1F3D] dark:text-[#E6DEC8] group-hover:translate-x-0.5 transition-transform">
            →
          </span>
        </Link>

        <motion.section
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: false, amount: 0.2 }}
          transition={{ type: "spring", stiffness: 240, damping: 24 }}
          className="rounded-3xl ios-glass p-5 border border-[#D4B483]/45 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0E1F3D] text-[#E6DEC8] shadow-sm">
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
                Become an Organiser
              </p>
              <h2 className="text-sm sm:text-base font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                Want to Host Your Own Event?
              </h2>
              <p className="mt-0.5 text-xs text-[#0E1F3D]/65 dark:text-[#CBD5E1]">
                Create an event, generate your official QR poster, and manage attendees in minutes.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleHostEvent}
            className="btn-navy shrink-0 px-5 py-2.5 text-xs font-extrabold"
          >
            Host an Event →
          </button>
        </motion.section>
      </div>

      {/* Install VIMS Events App Section */}
      <div className="mb-5">
        <InstallAppBanner compact />
      </div>
    </div>
  );
}
