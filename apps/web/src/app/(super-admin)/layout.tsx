"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, useEffect, useCallback, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useAuthStore } from "@/lib/stores/auth-store";
import { apiClient, clearStoredTokens } from "@/lib/api-client";
import { subscribeLiveEvents } from "@/lib/live-stream";
import { showToast, useToast } from "@/hooks/use-toast";
import ThemeToggle from "@/components/ThemeToggle";
import { VimsLogo } from "@/components/VimsLogo";
import { LiquidNavBar, type LiquidNavTab } from "@/components/LiquidNavBar";

interface PendingNotifItem {
  id: string;
  name: string;
  venue: string;
  startAt: string;
  organiser?: { name?: string; organisation?: string };
}

interface NavItem {
  href: string;
  label: string;
  match: (pathname: string, statusQuery: string | null) => boolean;
  badgeKey?: "requests";
  icon: ReactNode;
}

const CONNECTED_PORTALS = [
  {
    href: "/",
    label: "Public Website",
    sub: "Landing & event showcase",
    badge: "Web",
    color: "bg-[#0E1F3D] text-[#E6DEC8]",
  },
  {
    href: "/dashboard",
    label: "Organiser Mode",
    sub: "Event creation & analytics",
    badge: "Org",
    color: "bg-[#0D9488] text-white",
  },
  {
    href: "/home",
    label: "Attendee Mode",
    sub: "QR check-in & networking",
    badge: "User",
    color: "bg-[#9A6B3F] text-white",
  },
];

const MORE_MENU_ITEMS = [
  { href: "/admin/live-logins", label: "Live Logins", desc: "Real-time web & mobile logins and live DB activity" },
  { href: "/admin/settings", label: "Platform Settings", desc: "Configuration, feature flags & system controls" },
  { href: "/admin/audit-log", label: "Audit Log", desc: "Full platform approval, edit & deletion history" },
  { href: "/admin/events/new", label: "Create Event", desc: "Publish a new event directly with live QR" },
  { href: "/admin/requests", label: "Request Handling", desc: "Event approvals, organiser apps, deletions & tickets" },
  { href: "/admin/data", label: "Data Management", desc: "Update or delete attendees, organisers, users & admins" },
];

const SIDEBAR_MAIN: NavItem[] = [
  {
    href: "/admin/overview",
    label: "Dashboard",
    match: (p) => p === "/admin/overview",
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
      </svg>
    ),
  },
  {
    href: "/admin/requests",
    label: "Requests",
    badgeKey: "requests",
    match: (p, q) =>
      p.startsWith("/admin/requests") ||
      p.startsWith("/admin/organiser-applications") ||
      p.startsWith("/admin/deletion-requests") ||
      p.startsWith("/admin/support-tickets") ||
      (p === "/admin/events" && q === "PENDING_APPROVAL"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
  {
    href: "/admin/events",
    label: "Events",
    match: (p, q) => p.startsWith("/admin/events") && q !== "PENDING_APPROVAL",
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
      </svg>
    ),
  },
  {
    href: "/admin/exports",
    label: "Export",
    match: (p) => p.startsWith("/admin/exports"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
      </svg>
    ),
  },
  {
    href: "/admin/data",
    label: "Data",
    match: (p) =>
      p.startsWith("/admin/data") ||
      p.startsWith("/admin/attendees") ||
      p.startsWith("/admin/organisers") ||
      p.startsWith("/admin/users") ||
      p.startsWith("/admin/admins"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
      </svg>
    ),
  },
];

const SIDEBAR_SYSTEM: NavItem[] = [
  {
    href: "/admin/live-logins",
    label: "Live Logins",
    match: (p) => p.startsWith("/admin/live-logins"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
      </svg>
    ),
  },
  {
    href: "/admin/settings",
    label: "Settings",
    match: (p) => p.startsWith("/admin/settings"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
  },
  {
    href: "/admin/audit-log",
    label: "Audit Log",
    match: (p) => p.startsWith("/admin/audit-log"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
];

function getPageTitle(pathname: string, statusQuery: string | null): string {
  if (pathname === "/admin/overview") return "Dashboard";
  if (pathname.startsWith("/admin/requests")) return "Request Handling";
  if (pathname.startsWith("/admin/data")) return "Data Management";
  if (pathname.startsWith("/admin/users")) return "User Management";
  if (pathname.startsWith("/admin/organiser-applications")) return "Organiser Requests";
  if (pathname.startsWith("/admin/admins")) return "Admin Management";
  if (pathname === "/admin/events/new") return "Create Event";
  if (pathname === "/admin/events" && statusQuery === "PENDING_APPROVAL") return "Approval Requests";
  if (pathname.startsWith("/admin/events/")) return "Event Details";
  if (pathname.startsWith("/admin/events")) return "All Events";
  if (pathname.startsWith("/admin/organisers")) return "Organisers";
  if (pathname.startsWith("/admin/attendees")) return "Attendees";
  if (pathname.startsWith("/admin/exports")) return "Export Center";
  if (pathname.startsWith("/admin/deletion-requests")) return "Deletion Requests";
  if (pathname.startsWith("/admin/support-tickets")) return "Support Tickets";
  if (pathname.startsWith("/admin/live-logins")) return "Live Logins";
  if (pathname.startsWith("/admin/audit-log")) return "Audit Log";
  if (pathname.startsWith("/admin/settings")) return "Platform Settings";
  return "VIMS Admin";
}

function SuperAdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const logoutStore = useAuthStore((s) => s.logout);

  const [pendingItems, setPendingItems] = useState<PendingNotifItem[]>([]);
  const [pendingEventsCount, setPendingEventsCount] = useState(0);
  const [pendingOrgApps, setPendingOrgApps] = useState(0);
  const [pendingDeletions, setPendingDeletions] = useState(0);
  const [openTickets, setOpenTickets] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  const totalPendingRequests =
    pendingEventsCount + pendingOrgApps + pendingDeletions + openTickets;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1") {
      localStorage.setItem("vims:admin_demo", "1");
      return;
    }
    if (localStorage.getItem("vims:admin_demo") === "1") return;

    const authRaw = localStorage.getItem("vims:auth");
    const tokens = localStorage.getItem("vims:tokens");
    if (!authRaw && !tokens && !user) {
      router.replace("/login");
      return;
    }

    try {
      const parsed = authRaw ? JSON.parse(authRaw) : null;
      const storedUser = user ?? parsed?.state?.user;
      if (storedUser) {
        const isAdmin =
          storedUser.capabilities?.admin === true || storedUser.role === "super-admin";
        if (!isAdmin) {
          router.replace("/home");
        }
      }
    } catch {
      if (!tokens) router.replace("/login");
    }
  }, [user, router]);

  const loadPendingCounts = useCallback(async () => {
    try {
      const [evRes, analyticsRes] = await Promise.allSettled([
        apiClient.get<{
          meta?: { totalItems?: number };
          data?: PendingNotifItem[];
        }>("/admin/events/pending?pageSize=10"),
        apiClient.get<{
          pendingEvents?: number;
          pendingOrganiserApplications?: number;
          pendingDeletionRequests?: number;
          openSupportTickets?: number;
        }>("/admin/analytics"),
      ]);
      if (evRes.status === "fulfilled") {
        const list = evRes.value.data?.data ?? [];
        setPendingItems(list);
        setPendingEventsCount(evRes.value.data?.meta?.totalItems ?? list.length);
      }
      if (analyticsRes.status === "fulfilled" && analyticsRes.value.data) {
        const a = analyticsRes.value.data;
        if (typeof a.pendingEvents === "number") setPendingEventsCount(a.pendingEvents);
        setPendingOrgApps(a.pendingOrganiserApplications ?? 0);
        setPendingDeletions(a.pendingDeletionRequests ?? 0);
        setOpenTickets(a.openSupportTickets ?? 0);
      }
    } catch {
      // ignore if unauthenticated
    }
  }, []);

  useEffect(() => {
    loadPendingCounts();
    const onRefresh = () => loadPendingCounts();
    window.addEventListener("vims:admin-refresh", onRefresh);

    const unsubscribe = subscribeLiveEvents({
      onEventRequested: (payload) => {
        loadPendingCounts();
        showToast(
          payload?.name
            ? `New event request: ${payload.name}`
            : "New request received!",
        );
      },
      onEventApproved: () => loadPendingCounts(),
      onEventRejected: () => loadPendingCounts(),
    });
    const interval = setInterval(loadPendingCounts, 15000);
    return () => {
      window.removeEventListener("vims:admin-refresh", onRefresh);
      unsubscribe();
      clearInterval(interval);
    };
  }, [loadPendingCounts, pathname]);

  async function handleLogout() {
    try {
      await apiClient.post("/auth/logout");
    } catch {
      /* ignore */
    }
    try {
      localStorage.removeItem("vims:admin_demo");
    } catch {
      /* ignore */
    }
    logoutStore();
    clearStoredTokens();
    setMenuOpen(false);
    router.push("/login");
  }

  // Exact 5-slot Liquid Bottom Navbar matching the reference screenshot:
  // Home (Dashboard) · Requests (with live red badge!) · Events (Live & Old + Export) · Export · Data (Last!)
  const tabs: LiquidNavTab[] = [
    {
      href: "/admin/overview",
      label: "Home",
      icon: (active: boolean) => (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.3 : 1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
        </svg>
      ),
    },
    {
      href: "/admin/requests",
      label: "Requests",
      badge: totalPendingRequests,
      icon: (active: boolean) => (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.4 : 1.9}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
    {
      href: "/admin/events",
      label: "Events",
      icon: (active: boolean) => (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.3 : 1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
        </svg>
      ),
    },
    {
      href: "/admin/exports",
      label: "Export",
      icon: (active: boolean) => (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.3 : 1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
        </svg>
      ),
    },
    {
      href: "/admin/data",
      label: "Data",
      icon: (active: boolean) => (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.3 : 1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
        </svg>
      ),
    },
  ];

  const statusQuery = searchParams.get("status");
  const activeTabIndex = (() => {
    if (
      pathname.startsWith("/admin/requests") ||
      pathname.startsWith("/admin/organiser-applications") ||
      pathname.startsWith("/admin/deletion-requests") ||
      pathname.startsWith("/admin/support-tickets") ||
      (pathname === "/admin/events" && statusQuery === "PENDING_APPROVAL")
    ) {
      return 1;
    }
    if (pathname.startsWith("/admin/events")) return 2;
    if (pathname.startsWith("/admin/exports")) return 3;
    if (
      pathname.startsWith("/admin/data") ||
      pathname.startsWith("/admin/attendees") ||
      pathname.startsWith("/admin/organisers") ||
      pathname.startsWith("/admin/users") ||
      pathname.startsWith("/admin/admins")
    ) {
      return 4;
    }
    return 0;
  })();

  const initials =
    user?.name
      ?.split(/\s+/)
      .map((w: string) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() ?? "VS";

  const pageTitle = getPageTitle(pathname, statusQuery);

  return (
    <div className="min-h-screen ios-canvas text-[#0A1628] dark:text-[#F5F0E6] lg:flex">
      {/* ── DESKTOP / LAPTOP SIDEBAR (lg+) ─────────────────── */}
      <aside className="hidden lg:flex lg:w-64 xl:w-72 shrink-0 flex-col sticky top-0 h-screen border-r border-[#DFD7C4] dark:border-white/10 bg-[#0A1628] text-white">
        <div className="flex h-16 items-center justify-between px-5 border-b border-white/10">
          <Link href="/admin/overview" className="flex items-center gap-2.5 group min-w-0">
            <VimsLogo size={36} variant="onDark" className="transition-transform group-hover:scale-105" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-extrabold tracking-tight text-white leading-none">
                  VIMS <span className="text-[#5EEAD4]">Events</span>
                </span>
                <span className="rounded-full bg-[#BE123C]/25 border border-[#BE123C]/50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-rose-200">
                  Admin
                </span>
              </div>
              <p className="text-[10px] text-[#E6DEC8]/65 mt-0.5">Command Center</p>
            </div>
          </Link>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {/* 5 Core Admin Components */}
          <div className="space-y-1">
            <p className="px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#E6DEC8]/50 mb-1.5">
              Admin Console
            </p>
            {SIDEBAR_MAIN.map((item) => {
              const active = item.match(pathname, statusQuery);
              const badge = item.badgeKey === "requests" ? totalPendingRequests : 0;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold transition-all ${
                    active
                      ? "bg-gradient-to-r from-[#E6DEC8] to-[#D4B483] text-[#0A1628] shadow-sm"
                      : "text-slate-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {badge > 0 && (
                    <span className="shrink-0 rounded-full bg-[#BE123C] px-2 py-0.5 text-[10px] font-black text-white tabular-nums">
                      {badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>

          {/* System & Settings */}
          <div className="space-y-1">
            <p className="px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#E6DEC8]/50 mb-1.5">
              System
            </p>
            {SIDEBAR_SYSTEM.map((item) => {
              const active = item.match(pathname, statusQuery);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold transition-all ${
                    active
                      ? "bg-gradient-to-r from-[#E6DEC8] to-[#D4B483] text-[#0A1628] shadow-sm"
                      : "text-slate-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>

          {/* Connected Portals */}
          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <p className="px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#5EEAD4]/80 mb-1.5">
              Connected Portals
            </p>
            {CONNECTED_PORTALS.map((portal) => (
              <Link
                key={portal.href}
                href={portal.href}
                className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-slate-300 hover:bg-white/10 hover:text-white transition-colors group"
              >
                <div className="min-w-0">
                  <p className="font-bold truncate">{portal.label}</p>
                  <p className="text-[10px] text-slate-400 truncate">{portal.sub}</p>
                </div>
                <span className="text-[10px] font-bold text-[#E6DEC8]/70 group-hover:text-[#5EEAD4] shrink-0">
                  ↗
                </span>
              </Link>
            ))}
          </div>
        </div>

        <div className="border-t border-white/10 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#BE123C] text-xs font-extrabold text-white">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white truncate">
                  {user?.name ?? "VIMS Admin"}
                </p>
                <p className="text-[10px] text-slate-400 truncate">
                  {user?.email ?? "admin@vims.events"}
                </p>
              </div>
            </div>
            <ThemeToggle />
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full rounded-xl border border-rose-500/35 bg-rose-500/15 py-2 text-xs font-extrabold text-rose-200 hover:bg-rose-500/25 transition-colors"
          >
            Log Out
          </button>
        </div>
      </aside>

      {/* ── MAIN WORKSPACE ── */}
      <div className="relative flex min-h-screen flex-1 flex-col bg-[#F7F4EE] dark:bg-[#050911] overflow-x-clip">
        {/* Sticky Mobile App Header (< lg) — Exact Screenshot Look */}
        <header className="sticky top-0 z-30 border-b border-[#E6DEC8] dark:border-white/10 ios-glass lg:hidden">
          <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-4">
            <Link href="/admin/overview" className="flex items-center gap-2 min-w-0 group">
              <VimsLogo size={34} variant="onLight" className="transition-transform group-hover:scale-105" />
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-extrabold tracking-tight text-[#0A1628] dark:text-[#F5F0E6] leading-none">
                  VIMS <span className="text-[#0D9488] dark:text-[#5EEAD4]">Events</span>
                </span>
                <span className="rounded-full bg-[#BE123C]/10 border border-[#BE123C]/25 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#BE123C]">
                  Admin
                </span>
              </div>
            </Link>

            <div className="flex items-center gap-2">
              <Link
                href="/admin/settings"
                aria-label="Platform Settings"
                className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                  pathname.startsWith("/admin/settings")
                    ? "bg-[#0D9488] border-[#0D9488] text-white"
                    : "bg-white/80 dark:bg-white/10 border-[#E6DEC8] dark:border-white/10 text-[#0E1F3D] dark:text-[#E6DEC8]"
                }`}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </Link>

              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                aria-label="Pending requests notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/80 dark:bg-white/10 border border-[#E6DEC8] dark:border-white/10 text-[#0E1F3D] dark:text-[#E6DEC8]"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
                </svg>
                {totalPendingRequests > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#BE123C] px-1 text-[9px] font-black text-white">
                    {totalPendingRequests > 99 ? "99+" : totalPendingRequests}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Admin profile and menu"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#BE123C] text-xs font-extrabold text-white shadow-sm hover:scale-105 transition-transform"
              >
                {initials}
              </button>
            </div>
          </div>
        </header>

        {/* Sticky Desktop / Laptop Top Bar (lg+) */}
        <header className="hidden lg:flex sticky top-0 z-30 h-16 items-center justify-between gap-4 border-b border-[#E6DEC8] dark:border-white/10 ios-glass px-8">
          <div className="flex items-center gap-3 min-w-0">
            {pathname !== "/admin/overview" && (
              <button
                type="button"
                onClick={() => (window.history.length > 1 ? router.back() : router.push("/admin/overview"))}
                aria-label="Go back"
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-white/5 text-foreground hover:bg-[#EFE9DC] dark:hover:bg-white/10 transition-colors"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                </svg>
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-extrabold tracking-tight text-foreground truncate">
                {pageTitle}
              </h2>
              <p className="text-[11px] text-muted-foreground leading-none mt-0.5">
                Live synced with Organiser &amp; Attendee portals
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/admin/events/new"
              className="rounded-xl bg-[#0D9488] px-3.5 py-2 text-xs font-extrabold text-white shadow-sm hover:brightness-110 transition-all"
            >
              + Create Event
            </Link>

            <Link
              href="/admin/settings"
              aria-label="Platform Settings"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white dark:bg-white/10 border border-[#DFD7C4] dark:border-white/15 text-[#0E1F3D] dark:text-[#E6DEC8] hover:border-[#0D9488] transition-colors"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </Link>

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Pending requests notifications"
              className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-white dark:bg-white/10 border border-[#DFD7C4] dark:border-white/15 text-[#0E1F3D] dark:text-[#E6DEC8] hover:border-[#0D9488] transition-colors"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
              </svg>
              {totalPendingRequests > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#BE123C] px-1 text-[9px] font-black text-white">
                  {totalPendingRequests > 99 ? "99+" : totalPendingRequests}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Responsive Main Content */}
        <main className="mx-auto w-full max-w-2xl lg:max-w-7xl flex-1 px-4 lg:px-8 pb-28 lg:pb-10 pt-4 lg:pt-6">
          {children}
        </main>

        {/* Floating Back Button (Mobile Only) */}
        {pathname !== "/admin/overview" && (
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? router.back() : router.push("/admin/overview"))}
            aria-label="Go back"
            className="lg:hidden fixed bottom-24 left-4 z-30 flex h-10 w-10 items-center justify-center rounded-full ios-glass-pill text-[#0E1F3D] dark:text-[#F5F0E6] transition-all"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
        )}

        {/* Mobile Liquid Bottom Navigation Bar (< lg) */}
        <div className="lg:hidden mx-auto w-full max-w-lg">
          <LiquidNavBar tabs={tabs} activeIndex={activeTabIndex} />
        </div>
      </div>

      {/* Portal: Combined Pending Requests Notifications Sheet */}
      {mounted &&
        createPortal(
          <AnimatePresence>
            {notifOpen && (
              <div className="fixed inset-0 z-[980] flex items-end lg:items-center justify-center lg:p-6">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setNotifOpen(false)}
                  className="fixed inset-0 bg-[#050A14]/65 backdrop-blur-sm"
                />
                <motion.div
                  initial={{ y: 40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 40, opacity: 0 }}
                  transition={{ type: "spring", damping: 28, stiffness: 320 }}
                  className="relative z-10 w-full max-w-[430px] lg:max-w-lg max-h-[82dvh] overflow-y-auto rounded-t-[28px] lg:rounded-3xl border-t lg:border border-[#E6DEC8] dark:border-white/15 bg-white dark:bg-[#0D1829] px-5 pt-3 lg:pt-5 pb-7 shadow-2xl space-y-4"
                >
                  <div className="mx-auto h-1.5 w-11 rounded-full bg-slate-300 dark:bg-white/20 lg:hidden" />
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
                        Live Queue
                      </p>
                      <h3 className="text-base font-extrabold text-foreground">
                        Pending Requests ({totalPendingRequests})
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground"
                    >
                      ✕
                    </button>
                  </div>

                  {/* Quick Breakdown Pills */}
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      href="/admin/requests?tab=events"
                      onClick={() => setNotifOpen(false)}
                      className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3 flex items-center justify-between"
                    >
                      <span className="text-xs font-bold text-foreground">Event Requests</span>
                      <span className="rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[11px] font-black">
                        {pendingEventsCount}
                      </span>
                    </Link>
                    <Link
                      href="/admin/requests?tab=organisers"
                      onClick={() => setNotifOpen(false)}
                      className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3 flex items-center justify-between"
                    >
                      <span className="text-xs font-bold text-foreground">Organiser Apps</span>
                      <span className="rounded-full bg-[#0D9488]/20 text-[#0D9488] dark:text-[#5EEAD4] px-2 py-0.5 text-[11px] font-black">
                        {pendingOrgApps}
                      </span>
                    </Link>
                    <Link
                      href="/admin/requests?tab=deletions"
                      onClick={() => setNotifOpen(false)}
                      className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3 flex items-center justify-between"
                    >
                      <span className="text-xs font-bold text-foreground">Deletions</span>
                      <span className="rounded-full bg-rose-500/20 text-rose-700 dark:text-rose-300 px-2 py-0.5 text-[11px] font-black">
                        {pendingDeletions}
                      </span>
                    </Link>
                    <Link
                      href="/admin/requests?tab=tickets"
                      onClick={() => setNotifOpen(false)}
                      className="rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-3 flex items-center justify-between"
                    >
                      <span className="text-xs font-bold text-foreground">Support Tickets</span>
                      <span className="rounded-full bg-sky-500/20 text-sky-700 dark:text-sky-300 px-2 py-0.5 text-[11px] font-black">
                        {openTickets}
                      </span>
                    </Link>
                  </div>

                  {pendingItems.length > 0 && (
                    <div className="space-y-2">
                      {pendingItems.slice(0, 4).map((item) => (
                        <Link
                          key={item.id}
                          href="/admin/requests?tab=events"
                          onClick={() => setNotifOpen(false)}
                          className="block rounded-2xl border border-amber-300/70 dark:border-amber-500/30 bg-amber-50/50 dark:bg-amber-500/10 p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-extrabold text-foreground truncate">
                              {item.name}
                            </p>
                            <span className="shrink-0 rounded-full bg-amber-200/80 text-amber-900 px-2 py-0.5 text-[9px] font-bold">
                              Review →
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-muted-foreground truncate">
                            {item.organiser?.name ? `${item.organiser.name} · ` : ""}
                            {item.venue}
                          </p>
                        </Link>
                      ))}
                    </div>
                  )}

                  <Link
                    href="/admin/requests"
                    onClick={() => setNotifOpen(false)}
                    className="block w-full rounded-2xl bg-[#0D9488] py-3 text-center text-xs font-extrabold text-white shadow-md"
                  >
                    Open Full Request Handling Hub →
                  </Link>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}

      {/* Portal: Slide-Up Admin Profile & System Menu */}
      {mounted &&
        createPortal(
          <AnimatePresence>
            {menuOpen && (
              <div className="fixed inset-0 z-[980] flex items-end lg:items-center justify-center lg:p-6">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setMenuOpen(false)}
                  className="fixed inset-0 bg-[#050A14]/65 backdrop-blur-sm"
                />
                <motion.div
                  initial={{ y: "100%" }}
                  animate={{ y: 0 }}
                  exit={{ y: "100%" }}
                  transition={{ type: "spring", damping: 28, stiffness: 320 }}
                  className="relative z-10 w-full max-w-[430px] lg:max-w-lg max-h-[88dvh] overflow-y-auto rounded-t-[28px] lg:rounded-3xl border-t lg:border border-[#E6DEC8] dark:border-white/15 bg-white dark:bg-[#0D1829] px-5 pt-3 pb-7 shadow-2xl space-y-4"
                >
                  <div className="mx-auto h-1.5 w-11 rounded-full bg-slate-300 dark:bg-white/20 lg:hidden" />

                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#BE123C] text-sm font-extrabold text-white">
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-foreground truncate">
                          {user?.name ?? "VIMS Admin"}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {user?.email ?? "admin@vims.events"}
                        </p>
                      </div>
                    </div>
                    <ThemeToggle />
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground px-1">
                      Quick Access
                    </p>
                    {MORE_MENU_ITEMS.map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center justify-between rounded-2xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 px-3.5 py-2.5 hover:border-[#0E1F3D]/30 transition-colors"
                      >
                        <div>
                          <p className="text-xs font-extrabold text-foreground">{item.label}</p>
                          <p className="text-[11px] text-muted-foreground">{item.desc}</p>
                        </div>
                        <span className="text-xs font-bold text-muted-foreground">→</span>
                      </Link>
                    ))}
                  </div>

                  <div className="space-y-2 pt-2 border-t border-border/60">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0D9488] px-1">
                      Connected Portals
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {CONNECTED_PORTALS.map((portal) => (
                        <Link
                          key={portal.href}
                          href={portal.href}
                          onClick={() => setMenuOpen(false)}
                          className="rounded-2xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-2.5 text-center hover:border-[#0D9488]/50 transition-colors"
                        >
                          <span className={`inline-block rounded-lg px-2 py-0.5 text-[9px] font-extrabold ${portal.color}`}>
                            {portal.badge} ↗
                          </span>
                          <p className="mt-1.5 text-[11px] font-extrabold text-foreground leading-tight">
                            {portal.label.replace(" Mode", "").replace(" Website", "")}
                          </p>
                        </Link>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full rounded-2xl border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 py-3 text-xs font-extrabold text-rose-700 dark:text-rose-300"
                  >
                    Log Out
                  </button>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}

      <AdminToaster />
    </div>
  );
}

export default function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F7F4EE] dark:bg-[#050911]" />}>
      <SuperAdminShell>{children}</SuperAdminShell>
    </Suspense>
  );
}

function AdminToaster() {
  const toasts = useToast();
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-24 lg:bottom-6 inset-x-0 flex flex-col items-center gap-2 z-50 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="px-4 py-2 rounded-full bg-[#0E1F3D] text-[#F7F4EE] text-xs font-semibold shadow-lg border border-[#E6DEC8]/20"
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
