"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useAnalytics, useAttendeeProfile } from "@/lib/hooks/use-attendee";
import { useToast } from "@/hooks/use-toast";
import { LiquidNavBar, type LiquidNavTab } from "@/components/LiquidNavBar";
import { AnimatedScanIcon } from "@/components/AnimatedScanIcon";
import { VimsLogo } from "@/components/VimsLogo";

const TABS = [
  {
    href: "/home",
    label: "Home",
    icon: (active: boolean) => (
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 0 : 1.7}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
      </svg>
    ),
  },
  {
    href: "/directory",
    label: "My Groups",
    icon: (active: boolean) => (
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 0 : 1.7}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
      </svg>
    ),
  },
  {
    href: "/scan",
    label: "Scan QR",
    icon: (active: boolean) => <AnimatedScanIcon active={active} className="h-5 w-5" />,
  },
  {
    href: "/connections",
    label: "Notifications",
    icon: (active: boolean) => (
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 0 : 1.7}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
      </svg>
    ),
  },
  {
    href: "/card",
    label: "Profile",
    icon: (active: boolean) => (
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 0 : 1.7}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
      </svg>
    ),
  },
];

const PAGE_TITLES: Record<string, { title: string; subtitle: string }> = {
  "/home":        { title: "Home",          subtitle: "Your event networking overview" },
  "/directory":   { title: "My Groups",     subtitle: "Events you've joined & member directory" },
  "/scan":        { title: "Scan QR & Cards", subtitle: "Scan Event QR, Attendee QR, or Visiting Cards" },
  "/connections": { title: "Notifications", subtitle: "Connection requests & organiser updates" },
  "/card":        { title: "My Profile",    subtitle: "Your digital business card & QR code" },
  "/settings":    { title: "Settings",      subtitle: "Privacy, preferences & account" },
  "/wizard":      { title: "Profile Setup", subtitle: "Complete your attendee profile" },
};

export default function AttendeeLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, profileCompleted, setProfileCompleted } = useAuthStore();
  const { data: profile, isLoading: profileLoading } = useAttendeeProfile();
  const { data: analytics } = useAnalytics();
  const unreadNotifs = pathname === "/connections" ? 0 : (analytics?.connections?.pending ?? 3);
  const navTabs: LiquidNavTab[] = TABS.map((t) =>
    t.href === "/connections" ? { ...t, badge: unreadNotifs } : t,
  );
  const profileWithMeta = profile as
    | { firstName?: string; lastName?: string; designation?: string; event?: { name: string }; profileCompleted?: boolean }
    | null
    | undefined;
  const eventName = profileWithMeta?.event?.name ?? "VIMS Event";
  const apiProfileCompleted = profileWithMeta?.profileCompleted;
  const isPublicQrLanding = pathname.startsWith("/e/");

  useEffect(() => {
    if (isPublicQrLanding) return;
    if (localStorage.getItem("vims:organiser_as_attendee") === "1") return;

    const authRaw = localStorage.getItem("vims:auth");
    const tokens = localStorage.getItem("vims:tokens");
    if (!authRaw && !tokens) {
      router.replace("/auth/attendee/login");
      return;
    }

    try {
      const parsed = authRaw ? JSON.parse(authRaw) : null;
      const role = parsed?.state?.user?.role;
      if (role && role !== "attendee") {
        router.replace("/auth/attendee/login");
      }
    } catch {
      router.replace("/auth/attendee/login");
    }
  }, [isPublicQrLanding, router]);

  useEffect(() => {
    if (typeof apiProfileCompleted === "boolean" && apiProfileCompleted !== profileCompleted) {
      setProfileCompleted(apiProfileCompleted);
    }
  }, [apiProfileCompleted, profileCompleted, setProfileCompleted]);

  useEffect(() => {
    if (isPublicQrLanding) return;
    if (profileLoading || apiProfileCompleted === undefined) return;
    if (isAuthenticated && !apiProfileCompleted && !pathname.startsWith("/wizard")) {
      router.replace("/wizard");
    }
  }, [isPublicQrLanding, isAuthenticated, apiProfileCompleted, profileLoading, pathname, router]);

  const activeTabIndex = Math.max(
    0,
    TABS.findIndex((t) => pathname === t.href || pathname.startsWith(`${t.href}/`)),
  );
  const meta = PAGE_TITLES[pathname] ?? { title: "VIMS Events", subtitle: eventName };
  const initials = `${profileWithMeta?.firstName?.[0] ?? "V"}${profileWithMeta?.lastName?.[0] ?? ""}`.toUpperCase();

  // Public QR Event Entry stays clean & centered without sidebar
  if (isPublicQrLanding) {
    return (
      <div className="flex min-h-screen flex-col bg-[#F7F4EE] text-[#0A1628]">
        <header className="sticky top-0 z-50 border-b border-[#E6DEC8] bg-[#F7F4EE]/92 backdrop-blur-xl">
          <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-4">
            <Link href="/" className="flex items-center gap-2.5">
              <VimsLogo size={36} variant="onLight" />
              <span className="text-sm font-extrabold tracking-tight text-[#0A1628]">
                VIMS <span className="text-[#C2563F]">Events</span>
              </span>
            </Link>
            <Link
              href="/auth/attendee/login"
              className="rounded-xl border border-[#DFD7C4] bg-white px-3 py-1.5 text-xs font-bold text-[#0E1F3D] hover:bg-[#EFE9DC] transition-colors"
            >
              Sign in
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-lg flex-1 px-4 pb-16 pt-5">
          {children}
        </main>
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
          aria-label="Go back"
          title="Go back"
          className="fixed bottom-5 left-4 z-30 flex h-11 w-11 items-center justify-center rounded-full ios-glass-pill text-[#0E1F3D] dark:text-[#F5F0E6] hover:bg-white hover:scale-105 active:scale-95 transition-all"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
        </button>
        <Toaster />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen ios-canvas text-[#0A1628]">
      {/* ── DESKTOP SIDEBAR (lg+) ──────────────────────────────────── */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0A1628] text-white border-r border-[#E6DEC8]/15 z-40">
        {/* Brand */}
        <div className="flex h-16 items-center gap-3 px-5 border-b border-white/10">
          <Link href="/home" className="flex items-center gap-3 group">
            <VimsLogo size={38} variant="onDark" className="transition-transform group-hover:scale-105" />
            <div>
              <p className="text-sm font-extrabold text-white leading-none">
                VIMS <span className="text-[#D96B52]">Events</span>
              </p>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#C69B6D] mt-1">
                Attendee Portal
              </p>
            </div>
          </Link>
        </div>

        {/* Active Event Pill */}
        <div className="px-4 pt-4">
          <div className="rounded-2xl bg-white/[0.06] border border-[#E6DEC8]/15 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#E6DEC8]/70">
                Active Event
              </span>
            </div>
            <p className="mt-1 text-xs font-bold text-white truncate">{eventName}</p>
          </div>
        </div>

        {/* Nav Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navTabs.map((tab) => {
            const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all ${
                  active
                    ? "bg-[#E6DEC8] text-[#0A1628] shadow-sm"
                    : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="shrink-0">{tab.icon(active)}</span>
                  <span className="truncate">{tab.label}</span>
                </span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="relative flex h-5 min-w-[20px] shrink-0 items-center justify-center">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#BE123C] opacity-65" />
                    <span className="relative inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#BE123C] px-1.5 text-[10px] font-extrabold text-white">
                      {tab.badge > 9 ? "9+" : tab.badge}
                    </span>
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Bottom Profile & Settings */}
        <div className="border-t border-white/10 p-3 space-y-1">
          <Link
            href="/settings"
            className={`flex items-center gap-3 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
              pathname === "/settings"
                ? "bg-white/15 text-white"
                : "text-slate-400 hover:bg-white/10 hover:text-white"
            }`}
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            Settings &amp; Privacy
          </Link>

          <Link
            href="/card"
            className="flex items-center gap-3 rounded-xl p-2 hover:bg-white/10 transition-colors"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1B3B7A] border border-[#E6DEC8]/25 text-xs font-extrabold text-[#E6DEC8]">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-white">
                {profileWithMeta?.firstName
                  ? `${profileWithMeta.firstName} ${profileWithMeta.lastName ?? ""}`.trim()
                  : "Attendee"}
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {profileWithMeta?.designation || "View Digital Card"}
              </p>
            </div>
          </Link>
        </div>
      </aside>

      {/* ── MAIN SHELL (Mobile + Desktop) ──────────────────────────── */}
      <div className="flex flex-1 flex-col min-w-0 lg:pl-64">
        {/* Top Header — iOS Liquid Glass */}
        <header className="sticky top-0 z-30 border-b border-white/60 ios-glass">
          <div className="mx-auto flex h-14 lg:h-16 max-w-lg lg:max-w-5xl items-center justify-between px-4 lg:px-8">
            <div className="flex items-center gap-2.5 min-w-0">
              {/* Mobile Brand */}
              <Link href="/home" className="flex lg:hidden items-center gap-2 min-w-0 group">
                <VimsLogo size={36} variant="onLight" className="transition-transform group-hover:scale-105" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-extrabold tracking-tight text-[#0A1628] leading-none">
                      VIMS <span className="text-[#C2563F]">Events</span>
                    </span>
                    <span className="flex h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F766E] animate-pulse" />
                  </div>
                </div>
              </Link>

              {/* Desktop Page Heading */}
              <div className="hidden lg:flex flex-col">
                <h1 className="text-base font-extrabold text-[#0A1628] leading-none">{meta.title}</h1>
                <p className="text-xs text-[#0E1F3D]/60 mt-1">{meta.subtitle}</p>
              </div>
            </div>

            {/* Right Actions */}
            <div className="flex items-center gap-2">
              <Link
                href="/scan"
                className="hidden lg:inline-flex items-center gap-1.5 btn-navy px-4 py-2 text-xs font-bold"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
                </svg>
                Scan QR / Card
              </Link>
              <Link
                href="/settings"
                className="lg:hidden rounded-xl p-2 text-[#0E1F3D]/70 hover:bg-[#EFE9DC] hover:text-[#0A1628] transition-colors"
                aria-label="Settings"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </Link>
            </div>
          </div>
        </header>

        {/* Main Content — responsive width */}
        <main className="mx-auto w-full max-w-lg lg:max-w-5xl flex-1 px-4 lg:px-8 pb-28 lg:pb-10 pt-5 lg:pt-7">
          {children}
        </main>

        {/* Floating iOS Glass icon-only back symbol on every Attendee page */}
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
          aria-label="Go back"
          title="Go back"
          className="fixed bottom-24 left-4 lg:bottom-6 lg:left-[276px] z-30 flex h-11 w-11 items-center justify-center rounded-full ios-glass-pill text-[#0E1F3D] dark:text-[#F5F0E6] hover:bg-white hover:scale-105 active:scale-95 transition-all"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
        </button>
      </div>

      {/* ── MOBILE LIQUID BOTTOM NAV (< lg only) ───────────────────── */}
      <div className="lg:hidden">
        <LiquidNavBar tabs={navTabs} activeIndex={activeTabIndex} />
      </div>

      <Toaster />
    </div>
  );
}

function Toaster() {
  const toasts = useToast();
  return (
    <div className="fixed bottom-20 lg:bottom-6 inset-x-0 flex flex-col items-center gap-2 z-50 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="px-4 py-2 rounded-full bg-[#0E1F3D] text-[#F7F4EE] text-sm font-medium shadow-lg border border-[#E6DEC8]/20"
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
