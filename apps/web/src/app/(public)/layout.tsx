"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useState, useEffect, Fragment } from "react";

const NAV_LINKS = [
  { label: "How It Works", href: "/#how-it-works" },
  { label: "Features",     href: "/#features" },
  { label: "Pricing",      href: "/#pricing" },
];

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isHome = pathname === "/";
  const isAuth = pathname.startsWith("/auth");
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);

  useEffect(() => {
    const check = () => {
      const y = window.scrollY;
      setScrolled(y > 64);
      setScrollProgress(Math.min(y / 64, 1));
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  if (isAuth) return <Fragment>{children}</Fragment>;

  const transparent = isHome && !scrolled;

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F4EE] text-[#0A1628]">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <header
        style={
          isHome
            ? {
                backgroundColor: `rgba(247, 244, 238, ${0.94 * scrollProgress})`,
                borderBottomColor: `rgba(230, 222, 200, ${0.95 * scrollProgress})`,
                boxShadow:
                  scrollProgress > 0.4
                    ? `0 2px 12px rgba(10, 22, 40, ${0.06 * scrollProgress})`
                    : "none",
                backdropFilter:
                  scrollProgress > 0
                    ? `blur(${14 * scrollProgress}px) saturate(160%)`
                    : "none",
                WebkitBackdropFilter:
                  scrollProgress > 0
                    ? `blur(${14 * scrollProgress}px) saturate(160%)`
                    : "none",
              }
            : undefined
        }
        className={`fixed inset-x-0 top-0 z-50 border-b transition-colors duration-200 ${
          isHome
            ? "border-transparent"
            : "border-[#E6DEC8] bg-[#F7F4EE]/95 shadow-sm backdrop-blur-xl"
        }`}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          {/* Logo */}
          <Link href="/" className="group flex items-center gap-2.5">
            <div className="relative h-9 w-9 overflow-hidden rounded-xl shadow-md shadow-[#0A1628]/25 ring-1 ring-[#E6DEC8]/30 transition-transform duration-200 group-hover:scale-105">
              <Image src="/logo.png" alt="VIMS Events" fill className="object-cover" priority />
            </div>
            <div className="flex flex-col">
              <span
                className={`text-base font-extrabold tracking-tight leading-none transition-colors duration-300 ${
                  transparent ? "text-white" : "text-[#0A1628]"
                }`}
              >
                VIMS{" "}
                <span className={transparent ? "text-[#E6DEC8]" : "text-[#1B3B7A]"}>
                  Events
                </span>
              </span>
              <span
                className={`text-[9px] font-bold uppercase tracking-[0.18em] mt-0.5 transition-colors duration-300 ${
                  transparent ? "text-[#E6DEC8]/70" : "text-[#9A6B3F]"
                }`}
              >
                Smart Networking
              </span>
            </div>
          </Link>

          {/* Desktop nav */}
          <nav className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map(({ label, href }) => (
              <a
                key={label}
                href={href}
                className={`rounded-xl px-3.5 py-2 text-sm font-semibold transition-all duration-200 ${
                  transparent
                    ? "text-white/85 hover:text-white hover:bg-white/10"
                    : "text-[#0E1F3D]/75 hover:text-[#0A1628] hover:bg-[#EFE9DC]"
                }`}
              >
                {label}
              </a>
            ))}
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-2.5">
            {/* Login dropdown */}
            <div className="relative group hidden sm:block">
              <button
                className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition-all duration-200 ${
                  transparent
                    ? "text-white/90 hover:text-white hover:bg-white/10"
                    : "text-[#0E1F3D] hover:bg-[#EFE9DC]"
                }`}
              >
                Log In
                <svg
                  className="h-3.5 w-3.5 transition-transform duration-200 group-hover:rotate-180"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>
              <div
                className={`absolute right-0 top-full mt-2 w-52 rounded-2xl border shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 overflow-hidden ${
                  transparent
                    ? "border-[#E6DEC8]/20 bg-[#0E1F3D]/95 backdrop-blur-xl"
                    : "border-[#E6DEC8] bg-white/98 backdrop-blur-xl"
                }`}
              >
                <Link
                  href="/auth/organiser/login"
                  className={`flex items-center gap-2.5 px-4 py-3 text-sm font-medium transition-colors duration-150 ${
                    transparent
                      ? "text-white/85 hover:text-[#E6DEC8] hover:bg-white/10"
                      : "text-[#0E1F3D]/80 hover:text-[#0A1628] hover:bg-[#F7F4EE]"
                  }`}
                >
                  <svg className="h-4 w-4 text-[#9A6B3F]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
                  </svg>
                  Organiser Portal
                </Link>
                <Link
                  href="/auth/attendee/login"
                  className={`flex items-center gap-2.5 px-4 py-3 text-sm font-medium transition-colors duration-150 ${
                    transparent
                      ? "text-white/85 hover:text-[#E6DEC8] hover:bg-white/10"
                      : "text-[#0E1F3D]/80 hover:text-[#0A1628] hover:bg-[#F7F4EE]"
                  }`}
                >
                  <svg className="h-4 w-4 text-[#9A6B3F]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
                  </svg>
                  Attendee Login
                </Link>
                <Link
                  href="/auth/super-admin/login"
                  className={`flex items-center gap-2.5 px-4 py-3 text-sm font-medium transition-colors duration-150 border-t ${
                    transparent
                      ? "border-white/10 text-white/75 hover:text-[#E6DEC8] hover:bg-white/10"
                      : "border-[#EFE9DC] text-[#0E1F3D]/70 hover:text-[#0A1628] hover:bg-[#F7F4EE]"
                  }`}
                >
                  <svg className="h-4 w-4 text-[#9A6B3F]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
                  </svg>
                  Super Admin
                </Link>
              </div>
            </div>

            <Link
              href="/auth/organiser/signup"
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold shadow-md transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.98] ${
                transparent
                  ? "bg-[#E6DEC8] text-[#0A1628] hover:bg-white shadow-black/25"
                  : "bg-[#0E1F3D] text-[#F7F4EE] hover:bg-[#1B3B7A] shadow-[#0A1628]/20"
              }`}
            >
              Get Started
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5-5 5M6 12h12" />
              </svg>
            </Link>

            {/* Mobile hamburger */}
            <button
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="mobile-nav"
              className={`md:hidden rounded-xl p-2 transition-colors duration-200 ${
                transparent ? "text-white hover:bg-white/10" : "text-[#0A1628] hover:bg-[#EFE9DC]"
              }`}
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                {menuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
                )}
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        <div
          id="mobile-nav"
          className={`md:hidden overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            menuOpen
              ? "max-h-72 border-t border-[#E6DEC8]/15 bg-[#0A1628]/98 backdrop-blur-xl"
              : "max-h-0"
          }`}
        >
          <div className="flex flex-col gap-1 px-4 py-4">
            {NAV_LINKS.map(({ label, href }) => (
              <a
                key={label}
                href={href}
                onClick={() => setMenuOpen(false)}
                className="rounded-xl px-4 py-2.5 text-sm font-medium text-white/85 hover:text-[#E6DEC8] hover:bg-white/10 transition-colors"
              >
                {label}
              </a>
            ))}
            <div className="border-t border-white/10 pt-2 mt-1">
              <p className="px-4 py-1 text-[10px] font-bold uppercase tracking-widest text-[#E6DEC8]/50">
                Log In As
              </p>
              <Link
                href="/auth/organiser/login"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium text-white/85 hover:text-[#E6DEC8] hover:bg-white/10 transition-colors"
              >
                Organiser
              </Link>
              <Link
                href="/auth/attendee/login"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium text-white/85 hover:text-[#E6DEC8] hover:bg-white/10 transition-colors"
              >
                Attendee
              </Link>
              <Link
                href="/auth/super-admin/login"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium text-white/85 hover:text-[#E6DEC8] hover:bg-white/10 transition-colors"
              >
                Super Admin
              </Link>
            </div>
          </div>
        </div>
      </header>

      {/* ── Main ────────────────────────────────────────────────────── */}
      <main className="flex-1">{children}</main>

      {/* ── Footer ──────────────────────────────────────────────────── */}
      <footer className="bg-[#0A1628] text-white border-t border-[#E6DEC8]/15">
        <div className="mx-auto max-w-7xl px-4 pt-16 pb-8 sm:px-6 lg:px-8">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            {/* Brand */}
            <div className="lg:col-span-1">
              <Link href="/" className="flex items-center gap-2.5 group w-fit">
                <div className="relative h-10 w-10 overflow-hidden rounded-xl shadow-md ring-1 ring-[#E6DEC8]/25 transition-transform group-hover:scale-105">
                  <Image src="/logo.png" alt="VIMS Events" fill className="object-cover" />
                </div>
                <div>
                  <span className="text-lg font-extrabold text-white tracking-tight block leading-none">
                    VIMS <span className="text-[#E6DEC8]">Events</span>
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#C69B6D]">
                    Smart Business Networking
                  </span>
                </div>
              </Link>
              <p className="mt-4 text-sm text-slate-400 leading-relaxed max-w-xs">
                Smart networking for conferences, meetups, and corporate events. Replace paper cards with verified digital connections.
              </p>
              <div className="mt-5 flex items-center gap-3">
                {[
                  { label: "LinkedIn", path: "M16 8a6 6 0 016 6v7h-4v-7a2 2 0 00-2-2 2 2 0 00-2 2v7h-4v-7a6 6 0 016-6zM2 9h4v12H2z M4 6a2 2 0 100-4 2 2 0 000 4z" },
                  { label: "Twitter", path: "M23 3a10.9 10.9 0 01-3.14 1.53 4.48 4.48 0 00-7.86 3v1A10.66 10.66 0 013 4s-4 9 5 13a11.64 11.64 0 01-7 2c9 5 20 0 20-11.5a4.5 4.5 0 00-.08-.83A7.72 7.72 0 0023 3z" },
                  { label: "GitHub", path: "M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 00-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0020 4.77 5.07 5.07 0 0019.91 1S18.73.65 16 2.48a13.38 13.38 0 00-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 005 4.77a5.44 5.44 0 00-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 009 18.13V22" },
                ].map((s) => (
                  <a
                    key={s.label}
                    href="#"
                    aria-label={s.label}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-400 transition-all duration-200 hover:border-[#E6DEC8]/40 hover:bg-white/10 hover:text-[#E6DEC8]"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d={s.path} />
                    </svg>
                  </a>
                ))}
              </div>
            </div>

            {/* Product */}
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#C69B6D] mb-5">
                Product
              </h4>
              <ul className="space-y-3">
                {["Features", "Pricing", "Security", "DPDP Compliance", "Changelog"].map((l) => (
                  <li key={l}>
                    <a href="#" className="text-sm text-slate-400 hover:text-[#E6DEC8] transition-colors duration-150">
                      {l}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Company */}
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#C69B6D] mb-5">
                Company
              </h4>
              <ul className="space-y-3">
                {["About Us", "Contact", "Blog", "Careers", "Press Kit"].map((l) => (
                  <li key={l}>
                    <a href="#" className="text-sm text-slate-400 hover:text-[#E6DEC8] transition-colors duration-150">
                      {l}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            {/* Legal */}
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#C69B6D] mb-5">
                Legal
              </h4>
              <ul className="space-y-3">
                {["Privacy Policy", "Terms of Service", "Cookie Policy", "GDPR", "DPDP Act"].map((l) => (
                  <li key={l}>
                    <a href="#" className="text-sm text-slate-400 hover:text-[#E6DEC8] transition-colors duration-150">
                      {l}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Bottom bar */}
          <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 sm:flex-row">
            <p className="text-xs text-slate-500">
              © {new Date().getFullYear()} VIMS Enterprise Pvt. Ltd. All rights reserved.
            </p>
            <div className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <p className="text-xs text-slate-400">
                All systems operational · Powered by{" "}
                <span className="text-[#E6DEC8] font-semibold">VIMS Enterprise</span>
              </p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
