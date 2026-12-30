"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiClient, getStoredTokens, setStoredTokens, clearStoredTokens } from "@/lib/api-client";
import { useAuthStore, type User } from "@/lib/stores/auth-store";
import { VimsLogo } from "@/components/VimsLogo";

interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  redirectTo?: string;
  user: User;
}

function safeRedirect(raw: string | null): string | null {
  if (!raw) return null;
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return null;
}

function CommonLoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const loginStore = useAuthStore((s) => s.login);

  const redirectParam = safeRedirect(searchParams.get("redirect"));
  const intentParam = searchParams.get("intent");

  const [identifier, setIdentifier] = useState(searchParams.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorEmail, setErrorEmail] = useState<string | null>(null);

  // Restore valid existing session automatically (no need to log in again)
  useEffect(() => {
    let active = true;
    const tokens = getStoredTokens();
    if (!tokens?.accessToken) {
      setCheckingSession(false);
      return;
    }

    apiClient
      .get<{ user: User; redirectTo?: string; accessToken?: string; refreshToken?: string }>("/auth/me")
      .then(({ data }) => {
        if (!active || !data?.user) return;
        const access = data.accessToken ?? tokens.accessToken;
        const refresh = data.refreshToken ?? tokens.refreshToken;
        setStoredTokens({ accessToken: access, refreshToken: refresh });
        loginStore(data.user, access, refresh, true);
        if (intentParam === "organiser") {
          router.replace("/organiser/apply");
          return;
        }
        router.replace(redirectParam ?? data.redirectTo ?? "/home");
      })
      .catch(() => {
        clearStoredTokens();
        if (active) setCheckingSession(false);
      });

    return () => {
      active = false;
    };
  }, [intentParam, redirectParam, loginStore, router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    setErrorCode(null);
    setErrorEmail(null);
    setLoading(true);

    try {
      const { data } = await apiClient.post<LoginResponse>(
        "/auth/login",
        { identifier: identifier.trim(), password },
        { timeout: 15000 },
      );

      setStoredTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
      });
      loginStore(data.user, data.accessToken, data.refreshToken, true);

      if (intentParam === "organiser") {
        router.replace("/organiser/apply");
        return;
      }
      if (redirectParam) {
        router.replace(redirectParam);
        return;
      }
      router.replace(data.redirectTo ?? "/home");
    } catch (err: unknown) {
      const res = (
        err as {
          response?: {
            data?: { code?: string; email?: string; message?: string | string[] };
          };
        }
      )?.response?.data;
      const msg = Array.isArray(res?.message) ? res.message[0] : res?.message;
      setErrorCode(res?.code ?? null);
      setErrorEmail(res?.email ?? null);
      setError(msg ?? "Invalid credentials. Please check your details and try again.");
    } finally {
      setLoading(false);
    }
  }

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F4EE] dark:bg-[#050911]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0D9488]/30 border-t-[#0D9488]" />
      </div>
    );
  }

  const registerHref = `/register${
    intentParam
      ? `?intent=${encodeURIComponent(intentParam)}`
      : redirectParam
        ? `?redirect=${encodeURIComponent(redirectParam)}`
        : ""
  }`;

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[#F7F4EE] dark:bg-[#050911]">
      {/* Left: Single Login Form */}
      <div className="flex flex-col justify-center px-5 py-10 sm:px-8 lg:px-14 xl:px-20">
        <div className="mx-auto w-full max-w-md space-y-6">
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
            <h1 className="text-3xl font-extrabold text-foreground tracking-tight">Sign in to VIMS</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              One account for every event. Use your email, mobile number, or admin ID.
            </p>
          </div>

          {error && (
            <div className="rounded-2xl border border-destructive/25 bg-destructive/10 px-4 py-3 space-y-2">
              <p className="text-sm font-semibold text-destructive">{error}</p>
              {errorCode === "EMAIL_NOT_VERIFIED" && errorEmail && (
                <Link
                  href={`/verify-email?email=${encodeURIComponent(errorEmail)}${
                    redirectParam ? `&redirect=${encodeURIComponent(redirectParam)}` : ""
                  }`}
                  className="inline-block text-xs font-extrabold text-[#0D9488] underline"
                >
                  Verify your email with 6-digit OTP →
                </Link>
              )}
              {errorCode === "PASSWORD_NOT_SET" && errorEmail && (
                <Link
                  href={`/forgot-password?identifier=${encodeURIComponent(errorEmail)}`}
                  className="inline-block text-xs font-extrabold text-[#0D9488] underline"
                >
                  Set your password via Email OTP →
                </Link>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="login-identifier" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Email, Mobile Number, or Admin ID
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                autoComplete="username"
                placeholder="you@company.com, 9845011223, or VIMS-ADM-001"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-[#0D9488] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="login-password" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs font-bold text-[#0D9488] dark:text-[#5EEAD4] hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] px-4 py-3 pr-12 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-[#0D9488] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-bold text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-2xl bg-[#0E1F3D] dark:bg-[#E6DEC8] py-3.5 text-sm font-extrabold text-[#F7F4EE] dark:text-[#0A1628] shadow-lg transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-50"
            >
              {loading ? "Signing in…" : "Login"}
            </button>
          </form>

          <div className="space-y-3 pt-3 border-t border-border/70 text-center">
            <p className="text-sm text-muted-foreground">
              New to VIMS Events?{" "}
              <Link href={registerHref} className="font-extrabold text-[#0D9488] dark:text-[#5EEAD4] hover:underline">
                Create Account
              </Link>
            </p>
            <Link
              href="/organiser/apply"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DFD7C4] dark:border-white/15 bg-white/80 dark:bg-white/5 px-4 py-2 text-xs font-extrabold text-foreground hover:border-[#0D9488] transition-colors"
            >
              Want to be an Organiser? Apply here →
            </Link>
          </div>
        </div>
      </div>

      {/* Right: Editorial Brand Panel */}
      <div className="hidden lg:flex flex-col justify-between vims-hero p-12 relative overflow-hidden border-l border-[#E6DEC8]/15 text-white">
        <div className="relative z-10 max-w-md space-y-4">
          <span className="vims-glass inline-block rounded-full px-3.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#E6DEC8]">
            One VIMS Account
          </span>
          <h2 className="text-3xl font-extrabold leading-tight tracking-tight">
            One login. Automatic access to your{" "}
            <span className="font-serif font-semibold italic text-[#E6DEC8]">right workspace.</span>
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            Whether you&apos;re networking at a conference, managing your own event, or governing the platform, sign in once with your email or mobile number.
          </p>
        </div>

        <div className="relative z-10 space-y-3 max-w-md">
          {[
            "Sign in with Email, Registered Mobile, or Admin Login ID",
            "Approved organisers keep full attendee access at every event",
            "Backend-verified permissions & instant session restoration",
          ].map((text) => (
            <div key={text} className="rounded-2xl vims-glass px-4 py-3 text-sm font-medium text-white/90">
              ✓ {text}
            </div>
          ))}
        </div>

        <p className="relative z-10 text-xs text-[#E6DEC8]/70">
          VIMS Events · Secure Role-Based Networking Platform
        </p>
      </div>
    </div>
  );
}

export default function CommonLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F7F4EE] dark:bg-[#050911]" />}>
      <CommonLoginContent />
    </Suspense>
  );
}
