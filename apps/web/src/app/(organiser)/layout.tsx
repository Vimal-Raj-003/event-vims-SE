"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuthStore } from "@/lib/stores/auth-store";
import { useToast } from "@/hooks/use-toast";
import { LiquidNavBar, type LiquidNavTab } from "@/components/LiquidNavBar";
import { AnimatedPlusIcon } from "@/components/AnimatedPlusIcon";
import { VimsLogo } from "@/components/VimsLogo";

const TABS: LiquidNavTab[] = [
  {
    href: "/dashboard",
    label: "Home",
    icon: (active: boolean) => (
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 0 : 1.7}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
      </svg>
    ),
  },
  {
    href: "/notifications",
    label: "Alerts",
    icon: (active: boolean) => (
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 0 : 1.7}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 110-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 01-1.44-4.282m3.102.069a18.03 18.03 0 01-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 018.835 2.535M10.34 6.66a23.847 23.847 0 008.835-2.535m0 0A23.74 23.74 0 0018.795 3m.38 1.125a23.91 23.91 0 011.014 5.395m-1.014 8.855c-.118.38-.245.754-.38 1.125m.38-1.125a23.91 23.91 0 001.014-5.395m0-3.46c.495.413.811 1.035.811 1.73 0 .695-.316 1.317-.811 1.73m0-3.46a24.347 24.347 0 010 3.46" />
      </svg>
    ),
  },
  {
    href: "/events/new",
    label: "Create",
    icon: (active: boolean) => <AnimatedPlusIcon active={active} className="h-5 w-5" />,
  },
  {
    href: "/events",
    label: "Events",
    icon: (active: boolean) => (
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 0 : 1.75}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 6v.75m0 3v.75m0 3v.75m0 3V18m-9-5.25h5.25M7.5 15h3M3.375 5.25c-.621 0-1.125.504-1.125 1.125v3.026a2.999 2.999 0 010 5.198v3.026c0 .621.504 1.125 1.125 1.125h17.25c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 010-5.198V6.375c0-.621-.504-1.125-1.125-1.125H3.375z" />
      </svg>
    ),
  },
  {
    href: "/invitations",
    label: "Invite",
    icon: (active: boolean) => (
      <svg className="h-5 w-5" fill={active ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={active ? 0 : 1.7}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.455 2.456L21.75 6l-1.036.259a3.375 3.375 0 00-2.455 2.456z" />
      </svg>
    ),
  },
];

export default function OrganiserLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1") {
      localStorage.setItem("vims:organiser_demo", "1");
      return;
    }
    if (localStorage.getItem("vims:organiser_demo") === "1") return;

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
        const canOrganise =
          storedUser.capabilities?.organiser === true ||
          storedUser.capabilities?.admin === true ||
          storedUser.role === "organiser" ||
          storedUser.role === "super-admin";
        if (!canOrganise) {
          router.replace("/home");
        }
      }
    } catch {
      if (!tokens) router.replace("/login");
    }
  }, [user, router]);

  const activeTabIndex = (() => {
    if (pathname === "/events/new") return 2;
    if (pathname.startsWith("/events")) return 3;
    if (pathname.startsWith("/notifications")) return 1;
    if (pathname.startsWith("/invitations")) return 4;
    return 0;
  })();

  const initials = (user?.name ?? "OR")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen ios-canvas text-[#0A1628] flex justify-center">
      <div className="relative flex min-h-screen w-full max-w-[430px] flex-col bg-[#F7F4EE] dark:bg-[#050911] sm:my-4 sm:min-h-[calc(100vh-2rem)] sm:rounded-[34px] sm:border sm:border-[#DFD7C4] dark:sm:border-[#D4B483]/25 sm:shadow-[0_24px_70px_-18px_rgba(10,22,40,0.35)] overflow-x-clip">
        {/* Clean Mobile App Top Header — Brand Left + Profile Top-Right */}
        <header className="sticky top-0 z-30 border-b border-[#E6DEC8] dark:border-white/10 ios-glass sm:rounded-t-[34px]">
          <div className="flex h-14 items-center justify-between px-4">
            <Link href="/dashboard" className="flex items-center gap-2 min-w-0 group">
              <VimsLogo size={34} variant="onLight" className="transition-transform group-hover:scale-105" />
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-extrabold tracking-tight text-[#0A1628] dark:text-[#F5F0E6] leading-none">
                  VIMS <span className="text-[#0D9488] dark:text-[#5EEAD4]">Events</span>
                </span>
                <span className="rounded-full bg-[#0E1F3D]/10 dark:bg-white/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#0E1F3D] dark:text-[#D4B483]">
                  Organiser
                </span>
              </div>
            </Link>

            <Link
              href="/account"
              aria-label="Organiser Profile"
              title="Profile & Business Card"
              className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold transition-all ${
                pathname === "/account"
                  ? "bg-[#0D9488] text-white ring-2 ring-[#0D9488]/30"
                  : "bg-[#0E1F3D] text-[#E6DEC8] hover:scale-105"
              }`}
            >
              {initials}
            </Link>
          </div>
        </header>

        {/* Single-Column Mobile Content */}
        <main className="w-full flex-1 px-4 pb-28 pt-4">
          {children}
        </main>

        {/* Floating Back Button */}
        {pathname !== "/dashboard" && (
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? router.back() : router.push("/dashboard"))}
            aria-label="Go back"
            className="fixed bottom-24 left-4 sm:left-[calc(50%-200px)] z-30 flex h-10 w-10 items-center justify-center rounded-full ios-glass-pill text-[#0E1F3D] dark:text-[#F5F0E6] transition-all"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
        )}

        {/* Mobile Liquid Bottom Nav (Home · Alerts · + Create · Events · Invite) */}
        <div className="mx-auto w-full max-w-[430px]">
          <LiquidNavBar tabs={TABS} activeIndex={activeTabIndex} />
        </div>
      </div>

      <OrganiserToaster />
    </div>
  );
}

function OrganiserToaster() {
  const toasts = useToast();
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-24 inset-x-0 flex flex-col items-center gap-2 z-50 pointer-events-none">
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
