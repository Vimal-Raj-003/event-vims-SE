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
  desc?: string;
  match: (pathname: string, statusQuery: string | null) => boolean;
  badgeKey?: "pending" | "orgApps";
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
  { href: "/admin/users", label: "User Management", desc: "Search users, roles, block & unblock accounts" },
  { href: "/admin/organiser-applications", label: "Organiser Applications", desc: "Approve or reject organiser requests" },
  { href: "/admin/admins", label: "Admin Management", desc: "Authorised admins & VIMS-ADM IDs" },
  { href: "/admin/events/new", label: "Create Event", desc: "Publish a new event directly with live QR" },
  { href: "/admin/attendees", label: "Attendees Directory", desc: "Search, filter, roles & global directory" },
  { href: "/admin/deletion-requests", label: "Deletion Requests", desc: "DPDP right-to-erasure queue" },
  { href: "/admin/support-tickets", label: "Request Handle", desc: "Organiser & event support tickets" },
  { href: "/admin/audit-log", label: "Audit Log", desc: "Platform action & approval history" },
  { href: "/admin/settings", label: "Platform Settings", desc: "Configuration, flags & Excel exports" },
];

const SIDEBAR_CORE: NavItem[] = [
  {
    href: "/admin/overview",
    label: "Overview",
    match: (p) => p === "/admin/overview",
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
      </svg>
    ),
  },
  {
    href: "/admin/events?status=PENDING_APPROVAL",
    label: "Approval Queue",
    badgeKey: "pending",
    match: (p, q) => p === "/admin/events" && q === "PENDING_APPROVAL",
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },
  {
    href: "/admin/events",
    label: "All Events",
    match: (p, q) => p.startsWith("/admin/events") && p !== "/admin/events/new" && q !== "PENDING_APPROVAL",
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
      </svg>
    ),
  },
  {
    href: "/admin/events/new",
    label: "Create Event",
    match: (p) => p === "/admin/events/new",
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
      </svg>
    ),
  },
  {
    href: "/admin/users",
    label: "Users",
    match: (p) => p.startsWith("/admin/users"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M17.982 18.725A7.488 7.488 0 0012 15.75a7.488 7.488 0 00-5.982 2.975m11.963 0a9 9 0 10-11.963 0m11.963 0A8.966 8.966 0 0112 21a8.966 8.966 0 01-5.982-2.275M15 9.75a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
  },
  {
    href: "/admin/organiser-applications",
    label: "Organiser Requests",
    badgeKey: "orgApps",
    match: (p) => p.startsWith("/admin/organiser-applications"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
      </svg>
    ),
  },
  {
    href: "/admin/organisers",
    label: "Organisers",
    match: (p) => p.startsWith("/admin/organisers") && !p.startsWith("/admin/organiser-applications"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15" />
      </svg>
    ),
  },
  {
    href: "/admin/attendees",
    label: "Attendees",
    match: (p) => p.startsWith("/admin/attendees"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
      </svg>
    ),
  },
  {
    href: "/admin/exports",
    label: "Data Exports",
    match: (p) => p.startsWith("/admin/exports"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
      </svg>
    ),
  },
];

const SIDEBAR_GOVERNANCE: NavItem[] = [
  {
    href: "/admin/admins",
    label: "Admin Management",
    match: (p) => p.startsWith("/admin/admins"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
      </svg>
    ),
  },
  {
    href: "/admin/support-tickets",
    label: "Request Handle",
    match: (p) => p.startsWith("/admin/support-tickets"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 6v.75m0 3v.75m0 3v.75m0 3V18m-9-5.25h5.25M7.5 15h3M3.375 5.25c-.621 0-1.125.504-1.125 1.125v3.026a2.999 2.999 0 010 5.198v3.026c0 .621.504 1.125 1.125 1.125h17.25c.621 0 1.125-.504 1.125-1.125v-3.026a3 3 0 010-5.198V6.375c0-.621-.504-1.125-1.125-1.125H3.375z" />
      </svg>
    ),
  },
  {
    href: "/admin/deletion-requests",
    label: "Deletion Queue",
    match: (p) => p.startsWith("/admin/deletion-requests"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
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
  {
    href: "/admin/settings",
    label: "Platform Settings",
    match: (p) => p.startsWith("/admin/settings"),
    icon: (
      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
  },
];

function getPageTitle(pathname: string, statusQuery: string | null): string {
  if (pathname === "/admin/overview") return "Platform Governance";
  if (pathname.startsWith("/admin/users")) return "User Management";
  if (pathname.startsWith("/admin/organiser-applications")) return "Organiser Applications";
  if (pathname.startsWith("/admin/admins")) return "Admin Management";
  if (pathname === "/admin/events/new") return "Create Event";
  if (pathname === "/admin/events" && statusQuery === "PENDING_APPROVAL") return "Approval Queue";
  if (pathname.startsWith("/admin/events/")) return "Event Details";
  if (pathname.startsWith("/admin/events")) return "All Events";
  if (pathname.startsWith("/admin/organisers/")) return "Organiser Profile";
  if (pathname.startsWith("/admin/organisers")) return "Organisers";
  if (pathname.startsWith("/admin/attendees")) return "Attendees Directory";
  if (pathname.startsWith("/admin/exports")) return "Data Export Center";
  if (pathname.startsWith("/admin/deletion-requests")) return "Deletion Queue";
  if (pathname.startsWith("/admin/support-tickets")) return "Request Handle";
  if (pathname.startsWith("/admin/audit-log")) return "Audit Log";
  if (pathname.startsWith("/admin/settings")) return "Platform Settings";
  return "Super Admin";
}

function SuperAdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const logoutStore = useAuthStore((s) => s.logout);

  const [pendingItems, setPendingItems] = useState<PendingNotifItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingOrgApps, setPendingOrgApps] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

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

  const loadPendingCount = useCallback(async () => {
    try {
      const [evRes, orgAppRes] = await Promise.allSettled([
        apiClient.get<{
          meta?: { totalItems?: number };
          data?: PendingNotifItem[];
        }>("/admin/events/pending?pageSize=10"),
        apiClient.get<{ meta?: { totalItems?: number }; data?: unknown[] }>(
          "/admin/organiser-applications?status=PENDING&pageSize=1",
        ),
      ]);
      if (evRes.status === "fulfilled") {
        const list = evRes.value.data?.data ?? [];
        setPendingItems(list);
        setPendingCount(evRes.value.data?.meta?.totalItems ?? list.length);
      }
      if (orgAppRes.status === "fulfilled") {
        setPendingOrgApps(
          orgAppRes.value.data?.meta?.totalItems ?? orgAppRes.value.data?.data?.length ?? 0,
        );
      }
    } catch {
      // ignore if unauthenticated
    }
  }, []);

  useEffect(() => {
    loadPendingCount();
    const onRefresh = () => loadPendingCount();
    window.addEventListener("vims:admin-refresh", onRefresh);

    const unsubscribe = subscribeLiveEvents({
      onEventRequested: (payload) => {
        loadPendingCount();
        showToast(
          payload?.name
            ? `New event request: ${payload.name}`
            : "New event request received!",
        );
      },
      onEventApproved: () => loadPendingCount(),
      onEventRejected: () => loadPendingCount(),
    });
    const interval = setInterval(loadPendingCount, 15000);
    return () => {
      window.removeEventListener("vims:admin-refresh", onRefresh);
      unsubscribe();
      clearInterval(interval);
    };
  }, [loadPendingCount, pathname]);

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
      href: "/admin/organisers",
      label: "Orgs",
      icon: (active: boolean) => (
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 2.3 : 1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
        </svg>
      ),
    },
    {
      href: "/admin/events?status=PENDING_APPROVAL",
      label: "Approve",
      badge: pendingCount,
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
  ];

  const statusQuery = searchParams.get("status");
  const activeTabIndex = (() => {
    if (pathname.startsWith("/admin/organisers")) return 1;
    if (pathname === "/admin/events" && statusQuery === "PENDING_APPROVAL") return 2;
    if (pathname.startsWith("/admin/events")) return 3;
    if (pathname.startsWith("/admin/exports")) return 4;
    return 0;
  })();

  const initials =
    user?.name
      ?.split(/\s+/)
      .map((w: string) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() ?? "SA";

  const pageTitle = getPageTitle(pathname, statusQuery);

  return (
    <div className="min-h-screen ios-canvas text-[#0A1628] dark:text-[#F5F0E6] lg:flex">
      {/* ── DESKTOP / LAPTOP PERSISTENT SIDEBAR (lg+) ─────────────────── */}
      <aside className="hidden lg:flex lg:w-64 xl:w-72 shrink-0 flex-col sticky top-0 h-screen border-r border-[#DFD7C4] dark:border-white/10 bg-[#0A1628] text-white">
        {/* Sidebar Brand */}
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

        {/* Scrollable Nav */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {/* Core Navigation */}
          <div className="space-y-1">
            <p className="px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#E6DEC8]/50 mb-1.5">
              Operations
            </p>
            {SIDEBAR_CORE.map((item) => {
              const active = item.match(pathname, statusQuery);
              const badge =
                item.badgeKey === "pending"
                  ? pendingCount
                  : item.badgeKey === "orgApps"
                    ? pendingOrgApps
                    : 0;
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
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black tabular-nums ${
                        active ? "bg-[#BE123C] text-white" : "bg-[#BE123C] text-white"
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>

          {/* Governance */}
          <div className="space-y-1">
            <p className="px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#E6DEC8]/50 mb-1.5">
              Governance
            </p>
            {SIDEBAR_GOVERNANCE.map((item) => {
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

          {/* Connected Portals Switcher */}
          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <p className="px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#5EEAD4]/80 mb-1.5">
              Connected Portals
            </p>
            {CONNECTED_PORTALS.map((portal) => (
              <Link
                key={portal.href}
                href={portal.href}
                target="_blank"
                rel="noopener noreferrer"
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

        {/* Sidebar Footer: Admin Profile & Logout */}
        <div className="border-t border-white/10 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#BE123C] text-xs font-extrabold text-white">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-white truncate">
                  {user?.name ?? "VIMS Super Admin"}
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

      {/* ── MAIN WORKSPACE (Mobile App Frame < lg | Full Responsive Workspace lg+) ── */}
      <div className="relative flex min-h-screen flex-1 flex-col bg-[#F7F4EE] dark:bg-[#050911] overflow-x-clip">
        {/* Sticky Mobile App Header (< lg) */}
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
              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                aria-label="Pending event notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/80 dark:bg-white/10 border border-[#E6DEC8] dark:border-white/10 text-[#0E1F3D] dark:text-[#E6DEC8]"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
                </svg>
                {pendingCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#BE123C] px-1 text-[9px] font-black text-white">
                    {pendingCount}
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
            {/* Quick Connected Portal Pills */}
            <div className="hidden xl:flex items-center gap-1 rounded-full border border-[#DFD7C4] dark:border-white/10 bg-white/80 dark:bg-white/5 p-1">
              {CONNECTED_PORTALS.map((portal) => (
                <Link
                  key={portal.href}
                  href={portal.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full px-3 py-1 text-[11px] font-bold text-foreground/80 hover:bg-[#0E1F3D] hover:text-[#F7F4EE] dark:hover:bg-[#E6DEC8] dark:hover:text-[#0A1628] transition-colors"
                >
                  {portal.label} ↗
                </Link>
              ))}
            </div>

            <Link
              href="/admin/events/new"
              className="rounded-xl bg-[#0D9488] px-3.5 py-2 text-xs font-extrabold text-white shadow-sm hover:brightness-110 transition-all"
            >
              + Create Event
            </Link>

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Pending event notifications"
              className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-white dark:bg-white/10 border border-[#DFD7C4] dark:border-white/15 text-[#0E1F3D] dark:text-[#E6DEC8] hover:border-[#0D9488] transition-colors"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
              </svg>
              {pendingCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#BE123C] px-1 text-[9px] font-black text-white">
                  {pendingCount}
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

      {/* Portal: Notifications Sheet (Slide-up on mobile, centered dialog on laptop) */}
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
                  className="relative z-10 w-full max-w-[430px] lg:max-w-lg max-h-[80dvh] overflow-y-auto rounded-t-[28px] lg:rounded-3xl border-t lg:border border-[#E6DEC8] dark:border-white/15 bg-white dark:bg-[#0D1829] px-5 pt-3 lg:pt-5 pb-7 shadow-2xl space-y-4"
                >
                  <div className="mx-auto h-1.5 w-11 rounded-full bg-slate-300 dark:bg-white/20 lg:hidden" />
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
                        Live Queue
                      </p>
                      <h3 className="text-base font-extrabold text-foreground">
                        Approval Notifications ({pendingCount})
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

                  {pendingItems.length === 0 ? (
                    <div className="rounded-2xl bg-[#FBF9F5] dark:bg-white/5 border border-[#EFE9DC] dark:border-white/10 p-5 text-center">
                      <p className="text-xs font-bold text-foreground">All caught up ✓</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        No pending event requests right now.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {pendingItems.map((item) => (
                        <Link
                          key={item.id}
                          href="/admin/events?status=PENDING_APPROVAL"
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
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}

      {/* Portal: Slide-Up Admin Profile, Governance & Connected Portals Menu (Mobile) */}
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
                          {user?.name ?? "VIMS Super Admin"}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {user?.email ?? "admin@vims.events"}
                        </p>
                      </div>
                    </div>
                    <ThemeToggle />
                  </div>

                  {/* Governance Menu */}
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground px-1">
                      Admin Sections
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

                  {/* Connected Portals */}
                  <div className="space-y-2 pt-2 border-t border-border/60">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0D9488] px-1">
                      Connected Portals
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {CONNECTED_PORTALS.map((portal) => (
                        <Link
                          key={portal.href}
                          href={portal.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setMenuOpen(false)}
                          className="rounded-2xl border border-[#EFE9DC] dark:border-white/10 bg-[#FBF9F5] dark:bg-white/5 p-2.5 text-center hover:border-[#0D9488]/50 transition-colors"
                        >
                          <span className={`inline-block rounded-lg px-2 py-0.5 text-[9px] font-extrabold ${portal.color}`}>
                            {portal.badge} ↗
                          </span>
                          <p className="mt-1.5 text-[11px] font-extrabold text-foreground leading-tight">
                            {portal.label.replace(" Portal", "").replace(" Website", "")}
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
    <Suspense fallback={<div className="min-h-screen ios-canvas" />}>
      <SuperAdminShell>{children}</SuperAdminShell>
    </Suspense>
  );
}

function AdminToaster() {
  const toasts = useToast();
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-24 lg:bottom-8 inset-x-0 flex flex-col items-center gap-2 z-[1010] pointer-events-none">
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
