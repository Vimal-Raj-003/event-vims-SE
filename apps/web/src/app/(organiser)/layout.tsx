"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import { apiClient, clearStoredTokens } from "@/lib/api-client";
import ChatbotWidget from "@/components/ChatbotWidget";
import ThemeToggle from "@/components/ThemeToggle";
import { useToast } from "@/hooks/use-toast";
import { VimsLogo } from "@/components/VimsLogo";

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  "dashboard":     { title: "Dashboard",      subtitle: "Real-time overview of your events" },
  "events":        { title: "My Events",      subtitle: "Create, publish and manage events" },
  "new":           { title: "Create Event",   subtitle: "Launch a new networking event" },
  "account":       { title: "Settings",       subtitle: "Profile, branding & preferences" },
  "attendees":     { title: "Attendees",      subtitle: "Registered attendees" },
  "announcements": { title: "Announcements",  subtitle: "Broadcast messages to attendees" },
  "export":        { title: "Export Data",    subtitle: "Download event data as Excel" },
  "settings":      { title: "Event Settings", subtitle: "Edit event details & branding" },
};

const NAV_GROUPS = [
  {
    group: "Overview",
    items: [
      {
        href: "/dashboard",
        label: "Dashboard",
        icon: (
          <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
          </svg>
        ),
      },
    ],
  },
  {
    group: "Events",
    items: [
      {
        href: "/events",
        label: "My Events",
        icon: (
          <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
          </svg>
        ),
      },
      {
        href: "/events/new",
        label: "Create Event",
        icon: (
          <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
        ),
      },
    ],
  },
  {
    group: "Account",
    items: [
      {
        href: "/account",
        label: "Settings",
        icon: (
          <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 010 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 010-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        ),
      },
    ],
  },
];

export default function OrganiserLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const user = useAuthStore((s) => s.user);
  const logoutStore = useAuthStore((s) => s.logout);
  const router = useRouter();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1") {
      localStorage.setItem("vims:organiser_demo", "1");
      return;
    }
    if (localStorage.getItem("vims:organiser_demo") === "1") return;

    const auth = localStorage.getItem("vims:auth");
    const tokens = localStorage.getItem("vims:tokens");
    if (!auth && !tokens && !user) {
      router.replace("/auth/organiser/login");
    }
  }, [user, router]);

  useEffect(() => {
    const stored = localStorage.getItem("org-sidebar");
    if (stored === "collapsed") setCollapsed(true);
  }, []);

  useEffect(() => {
    localStorage.setItem("org-sidebar", collapsed ? "collapsed" : "expanded");
  }, [collapsed]);

  async function handleLogout() {
    try { await apiClient.post("/auth/logout"); } catch { /* ignore */ }
    logoutStore();
    clearStoredTokens();
    router.push("/auth/organiser/login");
  }

  function handleSwitchToAttendeeScan() {
    // Allow an Organiser to scan an Event QR / Attendee QR anytime
    try {
      if (!localStorage.getItem("vims:tokens")) {
        localStorage.setItem(
          "vims:tokens",
          JSON.stringify({ accessToken: "demo-access-token", refreshToken: "demo-refresh-token" }),
        );
      }
      localStorage.setItem("vims:organiser_as_attendee", "1");
    } catch {
      // ignore
    }
    setMobileOpen(false);
    router.push("/scan");
  }

  const initials = user?.name?.split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase() ?? "OR";

  return (
    <div className="flex h-screen overflow-hidden ios-canvas">
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-[#0A1628]/60 backdrop-blur-sm lg:hidden" onClick={() => setMobileOpen(false)} />
      )}

      {/* ── Editorial Midnight Navy Sidebar ── */}
      <aside className={`
        fixed inset-y-0 left-0 z-50 flex flex-col bg-[#0A1628] text-white border-r border-[#E6DEC8]/15
        transition-[width,transform] duration-[250ms] ease-[cubic-bezier(0.16,1,0.3,1)]
        lg:relative lg:translate-x-0
        ${mobileOpen ? "translate-x-0 w-64" : "-translate-x-full w-64"}
        ${collapsed ? "lg:w-[64px]" : "lg:w-64"}
      `}>
        {/* Logo */}
        <div className={`flex h-16 items-center border-b border-white/10 ${collapsed ? "justify-center px-0" : "gap-3 px-5"}`}>
          <VimsLogo size={38} variant="onDark" />
          {!collapsed && (
            <div className="overflow-hidden">
              <p className="text-sm font-extrabold text-white leading-none truncate">
                VIMS <span className="text-[#5EEAD4]">Events</span>
              </p>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#C69B6D] mt-1">Organiser</p>
            </div>
          )}
        </div>

        {/* Grouped Nav */}
        <nav aria-label="Organiser navigation" className="flex-1 overflow-y-auto px-2.5 py-4 space-y-4">
          {NAV_GROUPS.map((section) => (
            <div key={section.group} className="space-y-1">
              {!collapsed && (
                <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#E6DEC8]/45">
                  {section.group}
                </p>
              )}
              {section.items.map((item) => {
                const active =
                  pathname === item.href ||
                  (item.href === "/events" && pathname.startsWith("/events/") && pathname !== "/events/new");
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    title={collapsed ? item.label : undefined}
                    className={`group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all duration-150 ${
                      active
                        ? "bg-[#E6DEC8] text-[#0A1628] shadow-sm"
                        : "text-slate-300 hover:bg-white/10 hover:text-white"
                    } ${collapsed ? "justify-center px-0" : ""}`}
                  >
                    <span className="shrink-0">{item.icon}</span>
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* User + Hide Menu + Switch to Attendee Scan */}
        <div className="border-t border-white/10 p-2.5 space-y-1.5">
          {/* Organiser can also join/scan as Attendee */}
          <button
            type="button"
            onClick={handleSwitchToAttendeeScan}
            title="Scan Event QR (Join as Attendee)"
            className={`flex w-full items-center gap-2.5 rounded-xl border border-[#E6DEC8]/25 bg-white/[0.08] px-3 py-2.5 text-xs font-bold text-[#E6DEC8] hover:bg-white/15 transition-all ${
              collapsed ? "justify-center px-0" : ""
            }`}
          >
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5z" />
            </svg>
            {!collapsed && <span className="truncate">Scan QR (Attendee)</span>}
          </button>

          <button
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:flex w-full items-center justify-center rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
            title={collapsed ? "Show Menu" : "Hide Menu"}
          >
            <svg className={`h-4 w-4 transition-transform duration-200 ${collapsed ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
            {!collapsed && <span className="ml-2 text-xs font-medium">Hide Menu</span>}
          </button>

          <div className={`flex items-center gap-3 rounded-xl p-2 hover:bg-white/10 transition-colors ${collapsed ? "justify-center" : ""}`}>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1B3B7A] border border-[#E6DEC8]/25 text-xs font-extrabold text-[#E6DEC8]">
              {initials}
            </div>
            {!collapsed && (
              <>
                <div className="flex-1 min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{user?.name ?? "Organiser"}</p>
                  <p className="truncate text-xs text-slate-400">{user?.email ?? ""}</p>
                </div>
                <button
                  onClick={handleLogout}
                  className="rounded-lg p-1.5 text-slate-400 hover:text-rose-400 hover:bg-white/10 transition-colors"
                  title="Log out"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
                  </svg>
                </button>
              </>
            )}
          </div>
        </div>
      </aside>

      {/* ── Main ── */}
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        <header className="flex h-16 items-center justify-between border-b border-white/60 ios-glass px-4 lg:px-6 z-20">
          <div className="flex items-center gap-2.5">
            <button onClick={() => setMobileOpen(true)} className="rounded-xl p-2 text-muted-foreground hover:bg-muted lg:hidden">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
              </svg>
            </button>

            {(() => {
              const segments = pathname.split("/").filter(Boolean);
              const key = segments[segments.length - 1] ?? "dashboard";
              const meta = PAGE_META[key] ?? { title: key.charAt(0).toUpperCase() + key.slice(1), subtitle: "" };
              return (
                <div className="hidden lg:flex flex-col justify-center">
                  <h1 className="text-[15px] font-extrabold text-foreground leading-none">{meta.title}</h1>
                  {meta.subtitle && <p className="text-[11px] text-muted-foreground mt-0.5">{meta.subtitle}</p>}
                </div>
              );
            })()}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSwitchToAttendeeScan}
              className="hidden md:inline-flex items-center gap-1.5 ios-glass-pill rounded-full px-3.5 py-2 text-xs font-bold text-[#0E1F3D] hover:bg-white transition-all"
            >
              <svg className="h-3.5 w-3.5 text-[#9A6B3F]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
              </svg>
              Scan QR
            </button>
            <div className="hidden lg:inline-flex">
              <ThemeToggle />
            </div>

            <Link
              href="/notifications"
              className="relative rounded-xl p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              title="Notifications"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
              </svg>
              {pathname !== "/notifications" && (
                <span className="absolute top-1 right-1 flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#BE123C] opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#BE123C] ring-1 ring-white dark:ring-[#0A1628]" />
                </span>
              )}
            </Link>

            <Link href="/events/new" className="hidden sm:inline-flex items-center gap-1.5 btn-navy px-4 py-2 text-sm">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              New Event
            </Link>
          </div>
        </header>

        <main className="relative flex-1 overflow-y-auto p-4 lg:p-6">
          {children}
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
            aria-label="Go back"
            title="Go back"
            className={`fixed bottom-5 z-30 flex h-11 w-11 items-center justify-center rounded-full ios-glass-pill text-[#0E1F3D] dark:text-[#F5F0E6] hover:bg-white hover:scale-105 active:scale-95 transition-all ${
              collapsed ? "left-5 lg:left-[84px]" : "left-5 lg:left-[276px]"
            }`}
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
        </main>
      </div>

      <ChatbotWidget />
      <Toaster />
    </div>
  );
}

function Toaster() {
  const toasts = useToast();
  return (
    <div className="fixed bottom-20 inset-x-0 flex flex-col items-center gap-2 z-50 pointer-events-none">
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
