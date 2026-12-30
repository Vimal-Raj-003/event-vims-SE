"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { VimsLogo } from "@/components/VimsLogo";

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const intent = searchParams.get("intent");
  const redirect = searchParams.get("redirect");

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");

    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const { data } = await apiClient.post<{
        email: string;
        devOtp?: string;
        delivery?: { emailDelivered?: boolean; smsDelivered?: boolean; channels?: string[] };
      }>("/auth/register", {
        fullName: fullName.trim(),
        email: email.trim(),
        mobile: mobile.trim(),
        password,
        confirmPassword,
      });

      const params = new URLSearchParams({ email: data.email });
      if (intent) params.set("intent", intent);
      if (redirect && redirect.startsWith("/") && !redirect.startsWith("//")) {
        params.set("redirect", redirect);
      }
      if (data.delivery?.channels?.length) {
        params.set("channels", data.delivery.channels.join(","));
      }
      if (data.devOtp) params.set("devOtp", data.devOtp);

      router.push(`/verify-email?${params.toString()}`);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data
        ?.message;
      setError(Array.isArray(msg) ? (msg[0] ?? "Registration failed.") : (msg ?? "Registration failed."));
    } finally {
      setLoading(false);
    }
  }

  const inputCls =
    "w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-[#0D9488] focus:outline-none";

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[#F7F4EE] dark:bg-[#050911]">
      <div className="flex flex-col justify-center px-5 py-10 sm:px-8 lg:px-14 xl:px-20">
        <div className="mx-auto w-full max-w-md space-y-5">
          <Link href="/" className="inline-flex items-center gap-2.5 group w-fit">
            <VimsLogo size={42} variant="onLight" className="transition-transform group-hover:scale-105" />
            <div>
              <span className="text-lg font-extrabold tracking-tight text-foreground block leading-none">
                VIMS <span className="text-[#0D9488] dark:text-[#5EEAD4]">Events</span>
              </span>
              <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F] dark:text-[#D4B483]">
                Attend · Connect · Grow
              </span>
            </div>
          </Link>

          <div>
            {intent === "organiser" && (
              <span className="mb-2 inline-block rounded-full bg-[#0D9488]/15 border border-[#0D9488]/30 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#0D9488] dark:text-[#5EEAD4]">
                Step 1 of 2 · Create Your VIMS Account
              </span>
            )}
            <h1 className="text-3xl font-extrabold text-foreground tracking-tight">Create Account</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {intent === "organiser"
                ? "Verify your VIMS account first, then submit your organisation details for approval."
                : "Join VIMS Events for free. Verify with a quick 6-digit email OTP."}
            </p>
          </div>

          {error && (
            <div className="rounded-2xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                autoComplete="name"
                placeholder="e.g., Arjun Mehta"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Email Address *
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                Mobile Number *
              </label>
              <input
                type="tel"
                required
                autoComplete="tel"
                placeholder="e.g., 9845011223 or +91 98450 11223"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                className={inputCls}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  Password *
                </label>
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Min. 8 chars"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  Confirm Password *
                </label>
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Re-enter password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="text-xs font-bold text-muted-foreground hover:text-foreground"
            >
              {showPassword ? "Hide passwords" : "Show passwords"}
            </button>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-lg shadow-[#0D9488]/25 hover:brightness-110 active:scale-[0.99] transition-all disabled:opacity-50"
            >
              {loading ? "Creating account & sending OTP…" : "Create Account & Send 6-Digit OTP"}
            </button>
          </form>

          <p className="text-center text-sm text-muted-foreground pt-2 border-t border-border/70">
            Already have an account?{" "}
            <Link
              href={`/login${
                intent
                  ? `?intent=${encodeURIComponent(intent)}`
                  : redirect
                    ? `?redirect=${encodeURIComponent(redirect)}`
                    : ""
              }`}
              className="font-extrabold text-[#0D9488] dark:text-[#5EEAD4] hover:underline"
            >
              Login
            </Link>
          </p>
        </div>
      </div>

      <div className="hidden lg:flex flex-col justify-between vims-hero p-12 border-l border-[#E6DEC8]/15 text-white">
        <div className="max-w-md space-y-4">
          <span className="vims-glass inline-block rounded-full px-3.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#E6DEC8]">
            Welcome to VIMS
          </span>
          <h2 className="text-3xl font-extrabold leading-tight">
            Build your verified digital{" "}
            <span className="font-serif font-semibold italic text-[#E6DEC8]">networking identity.</span>
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            Use your account right away — even before joining your first event. Scan venue QR codes, exchange smart digital cards, or apply to become an Organiser anytime.
          </p>
        </div>
        <div className="space-y-2.5 max-w-md">
          {[
            "Instant 6-digit email OTP verification",
            "Log in anytime with email or mobile number",
            "Apply as an Organiser whenever you are ready to host",
          ].map((item) => (
            <div key={item} className="rounded-2xl vims-glass px-4 py-3 text-sm font-medium text-white/90">
              ✓ {item}
            </div>
          ))}
        </div>
        <p className="text-xs text-[#E6DEC8]/70">DPDP-Compliant · Consent-First Event Networking</p>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F7F4EE] dark:bg-[#050911]" />}>
      <RegisterContent />
    </Suspense>
  );
}
