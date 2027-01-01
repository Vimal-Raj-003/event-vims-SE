"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import { apiClient } from "@/lib/api-client";
import { getRealtimeSocket } from "@/lib/realtime-socket";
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
    href: "/connections",
    label: "My People",
    icon: (active: boolean) => (
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 0 : 1.7}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 9h3.75M15 12h3.75M15 15h3.75M4.5 19.5h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5zm6-10.125a1.875 1.875 0 11-3.75 0 1.875 1.875 0 013.75 0zm1.294 6.336a6.721 6.721 0 01-3.17.789 6.721 6.721 0 01-3.168-.789 3.376 3.376 0 016.338 0z" />
      </svg>
    ),
  },
  {
    href: "/scan",
    label: "Scan QR",
    icon: (active: boolean) => <AnimatedScanIcon active={active} className="h-5 w-5" />,
  },
  {
    href: "/directory",
    label: "Groups",
    icon: (active: boolean) => (
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 0 : 1.7}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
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

export default function AttendeeLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isPublicQrLanding = pathname.startsWith("/e/");

  // Public QR Event Entry stays clean & never fires authenticated attendee API calls
  if (isPublicQrLanding) {
    return (
      <div className="min-h-screen ios-canvas text-[#0A1628] flex justify-center">
        <div className="relative flex min-h-screen w-full max-w-[430px] flex-col bg-[#F7F4EE] dark:bg-[#050911] sm:my-4 sm:min-h-[calc(100vh-2rem)] sm:rounded-[34px] sm:border sm:border-[#DFD7C4] dark:sm:border-[#D4B483]/25 sm:shadow-[0_24px_70px_-18px_rgba(10,22,40,0.35)] overflow-x-clip">
          <header className="sticky top-0 z-50 border-b border-[#E6DEC8] dark:border-white/10 ios-glass sm:rounded-t-[34px]">
            <div className="flex h-14 items-center justify-between px-4">
              <Link href="/" className="flex items-center gap-2.5">
                <VimsLogo size={34} variant="onLight" />
                <span className="text-sm font-extrabold tracking-tight text-foreground">
                  VIMS <span className="text-[#0D9488] dark:text-[#5EEAD4]">Events</span>
                </span>
              </Link>
              <Link
                href="/login"
                className="rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#14223A] px-3 py-1.5 text-xs font-bold text-foreground hover:bg-[#EFE9DC] dark:hover:bg-white/10 transition-colors"
              >
                Login
              </Link>
            </div>
          </header>
          <main className="w-full flex-1 px-4 pb-12 pt-5">
            {children}
          </main>
          <Toaster />
        </div>
      </div>
    );
  }

  // On-spot / pre-portal wizard renders inside the 430px mobile shell without firing auth guards
  if (pathname.startsWith("/wizard")) {
    return (
      <div className="min-h-screen ios-canvas text-[#0A1628] flex justify-center">
        <div className="relative flex min-h-screen w-full max-w-[430px] flex-col bg-[#F7F4EE] dark:bg-[#050911] sm:my-4 sm:min-h-[calc(100vh-2rem)] sm:rounded-[34px] sm:border sm:border-[#DFD7C4] dark:sm:border-[#D4B483]/25 sm:shadow-[0_24px_70px_-18px_rgba(10,22,40,0.35)] overflow-x-clip">
          <header className="sticky top-0 z-30 border-b border-[#E6DEC8] dark:border-white/10 ios-glass sm:rounded-t-[34px]">
            <div className="flex h-14 items-center justify-between px-4">
              <Link href="/" className="flex items-center gap-2">
                <VimsLogo size={34} variant="onLight" />
                <span className="text-sm font-extrabold tracking-tight text-[#0A1628] dark:text-[#F5F0E6]">
                  VIMS <span className="text-[#0D9488]">Events</span>
                </span>
              </Link>
              <button
                type="button"
                onClick={() => router.back()}
                className="rounded-xl border border-[#DFD7C4] bg-white px-3 py-1.5 text-xs font-bold text-[#0E1F3D]"
              >
                Back
              </button>
            </div>
          </header>
          <main className="w-full flex-1 px-4 pb-10 pt-4">
            {children}
          </main>
          <Toaster />
        </div>
      </div>
    );
  }

  return <AuthenticatedAttendeeLayout>{children}</AuthenticatedAttendeeLayout>;
}

function AuthenticatedAttendeeLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, user, activeEventId, profileCompleted, setProfileCompleted } = useAuthStore();
  const { data: profile, isLoading: profileLoading } = useAttendeeProfile();
  const { data: analytics } = useAnalytics();
  const [extraAnnouncements, setExtraAnnouncements] = useState(0);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [unreadDbNotifs, setUnreadDbNotifs] = useState(0);
  const [chatBanner, setChatBanner] = useState<{
    eventId: string;
    peerId: string;
    senderName: string;
    body: string;
    count?: number;
  } | null>(null);
  const offlineBannerShownRef = useState(() => ({ shown: false }))[0];

  const syncUnreadChatAndNotifs = useCallback(async (showOfflineBanner = false) => {
    try {
      const [inboxRes, notifRes] = await Promise.allSettled([
        apiClient.get<{
          totalUnread?: number;
          data?: Array<{
            eventId: string;
            unreadCount: number;
            peer: { id: string; firstName: string; lastName: string };
            lastMessage?: { body: string } | null;
          }>;
        }>("/chat/inbox"),
        apiClient.get<{ unreadCount?: number }>("/notifications?pageSize=1"),
      ]);

      if (inboxRes.status === "fulfilled") {
        const total = inboxRes.value.data?.totalUnread ?? 0;
        setUnreadChatCount(total);

        // If user received messages while offline, show a WhatsApp-style clickable top banner on return!
        if (
          showOfflineBanner &&
          !offlineBannerShownRef.shown &&
          total > 0 &&
          !pathname.startsWith("/chats")
        ) {
          const unreadThreads = (inboxRes.value.data?.data ?? []).filter((d) => d.unreadCount > 0);
          const top = unreadThreads[0];
          if (top) {
            offlineBannerShownRef.shown = true;
            const senderName = `${top.peer.firstName} ${top.peer.lastName}`.trim();
            setChatBanner({
              eventId: top.eventId,
              peerId: unreadThreads.length === 1 ? top.peer.id : "",
              senderName:
                unreadThreads.length === 1
                  ? senderName
                  : `${senderName} + ${unreadThreads.length - 1} other`,
              body: top.lastMessage?.body ?? "Sent you a new message",
              count: total,
            });
          }
        }
      }

      if (notifRes.status === "fulfilled") {
        setUnreadDbNotifs(notifRes.value.data?.unreadCount ?? 0);
      }
    } catch {
      // ignore if unauthenticated
    }
  }, [offlineBannerShownRef, pathname]);

  useEffect(() => {
    syncUnreadChatAndNotifs(true);
    const onSync = () => syncUnreadChatAndNotifs(false);
    const onWake = () => syncUnreadChatAndNotifs(true);
    window.addEventListener("vims:chat-sync", onSync);
    window.addEventListener("focus", onWake);
    window.addEventListener("online", onWake);

    const socket = getRealtimeSocket();
    const onLiveMessage = (payload: {
      eventId?: string;
      peerId?: string;
      senderName?: string;
      message?: { senderId?: string; body?: string };
    }) => {
      syncUnreadChatAndNotifs(false);
      const myIds = new Set([user?.id, user?.attendeeId].filter(Boolean));
      if (!payload?.message || myIds.has(payload.message.senderId)) return;

      // Show clickable WhatsApp-style top notification banner if not already in that chat
      const currentParams = new URLSearchParams(window.location.search);
      const inSameChat =
        pathname.startsWith("/chats") &&
        currentParams.get("peerId") === payload.peerId;
      if (!inSameChat && payload.eventId && payload.peerId) {
        setChatBanner({
          eventId: payload.eventId,
          peerId: payload.peerId,
          senderName: payload.senderName || "New Message",
          body: payload.message.body || "",
        });
      }

      // Native browser notification when tab is backgrounded
      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        document.visibilityState === "hidden" &&
        Notification.permission === "granted"
      ) {
        const n = new Notification(payload.senderName || "New VIMS Message", {
          body: payload.message.body || "",
        });
        n.onclick = () => {
          window.focus();
          if (payload.eventId && payload.peerId) {
            router.push(
              `/chats?eventId=${encodeURIComponent(payload.eventId)}&peerId=${encodeURIComponent(payload.peerId)}`,
            );
          }
        };
      }
    };

    socket?.on("chat:message", onLiveMessage);
    socket?.on("chat:read", onSync);
    const poll = setInterval(() => syncUnreadChatAndNotifs(false), 20000);

    return () => {
      window.removeEventListener("vims:chat-sync", onSync);
      window.removeEventListener("focus", onWake);
      window.removeEventListener("online", onWake);
      socket?.off("chat:message", onLiveMessage);
      socket?.off("chat:read", onSync);
      clearInterval(poll);
    };
  }, [syncUnreadChatAndNotifs, pathname, router, user?.id, user?.attendeeId]);

  useEffect(() => {
    function syncAnnouncements() {
      try {
        const raw = localStorage.getItem("vims:announcements");
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          setExtraAnnouncements(parsed.filter((a: { unread?: boolean }) => a.unread !== false).length);
        }
      } catch {
        setExtraAnnouncements(0);
      }
    }
    syncAnnouncements();
    window.addEventListener("storage", syncAnnouncements);
    return () => window.removeEventListener("storage", syncAnnouncements);
  }, [pathname]);

  const pendingConnRequests = analytics?.connections?.pending ?? 0;
  const unreadNotifs =
    pathname === "/requests"
      ? 0
      : pendingConnRequests +
        extraAnnouncements +
        Math.max(unreadDbNotifs, unreadChatCount);
  const navTabs: LiquidNavTab[] = TABS.map((t) =>
    t.href === "/connections" && pendingConnRequests > 0
      ? { ...t, badge: pendingConnRequests }
      : t,
  );
  const profileWithMeta = profile as
    | { firstName?: string; lastName?: string; designation?: string; event?: { name: string }; profileCompleted?: boolean }
    | null
    | undefined;
  const apiProfileCompleted = profileWithMeta?.profileCompleted;
  const isPublicQrLanding = pathname.startsWith("/e/");
  const isOnSpotWizard = pathname.startsWith("/wizard");

  useEffect(() => {
    if (isPublicQrLanding || isOnSpotWizard) return;
    if (localStorage.getItem("vims:organiser_as_attendee") === "1") return;

    const authRaw = localStorage.getItem("vims:auth");
    const tokens = localStorage.getItem("vims:tokens");
    if (!authRaw && !tokens) {
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
      return;
    }

    try {
      const parsed = authRaw ? JSON.parse(authRaw) : null;
      const storedUser = parsed?.state?.user;
      if (!storedUser && !tokens) {
        router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
        return;
      }
      // Dual capability: Attendees, Approved Organisers, and Admins can all use Attendee Mode
      if (storedUser?.capabilities && storedUser.capabilities.attendee === false) {
        router.replace("/login");
      }
    } catch {
      if (!tokens) {
        router.replace("/login");
      }
    }
  }, [isPublicQrLanding, isOnSpotWizard, pathname, router]);

  useEffect(() => {
    if (typeof apiProfileCompleted === "boolean" && apiProfileCompleted !== profileCompleted) {
      setProfileCompleted(apiProfileCompleted);
    }
  }, [apiProfileCompleted, profileCompleted, setProfileCompleted]);

  useEffect(() => {
    if (isPublicQrLanding) return;
    if (profileLoading || apiProfileCompleted === undefined) return;
    // Allow newly registered users with 0 joined events to use Attendee Home without being forced into event wizard
    const hasJoinedEvent = Boolean(activeEventId || user?.eventId);
    if (isAuthenticated && hasJoinedEvent && !apiProfileCompleted && !pathname.startsWith("/wizard")) {
      router.replace("/wizard");
    }
  }, [isPublicQrLanding, isAuthenticated, activeEventId, user?.eventId, apiProfileCompleted, profileLoading, pathname, router]);

  const activeTabIndex = Math.max(
    0,
    TABS.findIndex((t) => pathname === t.href || pathname.startsWith(`${t.href}/`)),
  );

  // Dedicated Mobile App View (centered 430px phone shell on desktop, full-bleed on phones)
  return (
    <div className="min-h-screen ios-canvas text-[#0A1628] flex justify-center">
      <div className="relative flex min-h-screen w-full max-w-[430px] flex-col bg-[#F7F4EE] dark:bg-[#050911] sm:my-4 sm:min-h-[calc(100vh-2rem)] sm:rounded-[34px] sm:border sm:border-[#DFD7C4] dark:sm:border-[#D4B483]/25 sm:shadow-[0_24px_70px_-18px_rgba(10,22,40,0.35)] overflow-x-clip">
        {/* Top Mobile App Header */}
        <header className="sticky top-0 z-30 border-b border-[#E6DEC8] dark:border-white/10 ios-glass sm:rounded-t-[34px]">
          <div className="flex h-14 items-center justify-between px-4">
            <Link href="/home" className="flex items-center gap-2 min-w-0 group">
              <VimsLogo size={34} variant="onLight" className="transition-transform group-hover:scale-105" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-extrabold tracking-tight text-[#0A1628] dark:text-[#F5F0E6] leading-none">
                    VIMS <span className="text-[#0D9488] dark:text-[#5EEAD4]">Events</span>
                  </span>
                  <span className="flex h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F766E]" />
                </div>
              </div>
            </Link>

            <div className="flex items-center gap-1">
              <Link
                href="/chats"
                className="relative rounded-xl p-2 text-[#0E1F3D]/80 dark:text-slate-200 hover:bg-[#EFE9DC] dark:hover:bg-white/10 transition-colors"
                aria-label="Chats"
                title="Chats"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 9.75a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375m-13.5 3.01c0 1.6 1.123 2.994 2.707 3.227 1.087.16 2.185.283 3.293.369V21l4.184-4.183a1.14 1.14 0 01.778-.332 48.294 48.294 0 005.83-.498c1.585-.233 2.708-1.626 2.708-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z" />
                </svg>
                {unreadChatCount > 0 && (
                  <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0D9488] px-1 text-[9px] font-extrabold text-white">
                    {unreadChatCount > 9 ? "9+" : unreadChatCount}
                  </span>
                )}
              </Link>
              <Link
                href="/requests"
                className="relative rounded-xl p-2 text-[#0E1F3D]/80 dark:text-slate-200 hover:bg-[#EFE9DC] dark:hover:bg-white/10 transition-colors"
                aria-label="Notifications"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
                </svg>
                {unreadNotifs > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#BE123C] px-1 text-[9px] font-extrabold text-white">
                    {unreadNotifs > 9 ? "9+" : unreadNotifs}
                  </span>
                )}
              </Link>
            </div>
          </div>
        </header>

        {/* Clickable WhatsApp-Style Live & Offline Message Notification Banner */}
        {chatBanner && !pathname.startsWith("/chats") && (
          <div className="px-3 pt-2.5 z-40">
            <div className="flex items-center gap-2.5 rounded-2xl bg-[#0E1F3D] border border-[#5EEAD4]/35 px-3.5 py-2.5 text-white shadow-xl">
              <button
                type="button"
                onClick={() => {
                  const dest = chatBanner.peerId
                    ? `/chats?eventId=${encodeURIComponent(chatBanner.eventId)}&peerId=${encodeURIComponent(chatBanner.peerId)}`
                    : "/chats";
                  setChatBanner(null);
                  router.push(dest);
                }}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0D9488] text-xs font-extrabold text-white">
                  {chatBanner.count && chatBanner.count > 1 ? chatBanner.count : "💬"}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-extrabold text-[#5EEAD4] truncate">
                      {chatBanner.senderName}
                    </p>
                    <span className="text-[10px] font-bold text-[#E6DEC8]/80">· Tap to reply</span>
                  </div>
                  <p className="text-xs text-slate-200 truncate">{chatBanner.body}</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setChatBanner(null)}
                aria-label="Dismiss notification"
                className="rounded-full p-1 text-slate-300 hover:bg-white/10"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Mobile App Single-Column Main Content */}
        <main className="w-full flex-1 px-4 pb-28 pt-4">
          {children}
        </main>

        {/* Floating icon-only back button inside mobile view */}
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
          aria-label="Go back"
          title="Go back"
          className="fixed bottom-24 left-4 sm:left-[calc(50%-200px)] z-30 flex h-10 w-10 items-center justify-center rounded-full ios-glass-pill text-[#0E1F3D] dark:text-[#F5F0E6] transition-all"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
        </button>

        {/* Mobile Liquid Bottom Navigation (hidden during pre-portal onboarding wizard) */}
        {!isOnSpotWizard && (
          <div className="mx-auto w-full max-w-[430px]">
            <LiquidNavBar tabs={navTabs} activeIndex={activeTabIndex} />
          </div>
        )}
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
