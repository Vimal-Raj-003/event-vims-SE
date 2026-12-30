"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiClient, setStoredTokens } from "@/lib/api-client";
import { useAuthStore, type User } from "@/lib/stores/auth-store";
import { VimsLogo } from "@/components/VimsLogo";

function VerifyEmailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const loginStore = useAuthStore((s) => s.login);

  const email = searchParams.get("email") ?? "";
  const intent = searchParams.get("intent");
  const redirect = searchParams.get("redirect");
  const channelsParam = searchParams.get("channels") ?? "";
  const devOtpParam = process.env.NODE_ENV !== "production" ? (searchParams.get("devOtp") ?? "") : "";
  const sentViaSms = channelsParam.split(",").includes("sms");
  const sentViaEmail = channelsParam.split(",").includes("email");

  const [otp, setOtp] = useState<string[]>(() =>
    devOtpParam.length === 6 ? devOtpParam.split("") : ["", "", "", "", "", ""],
  );
  const [devCode, setDevCode] = useState(devOtpParam);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(60);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function handleChange(idx: number, raw: string) {
    const digits = raw.replace(/\D/g, "");
    if (!digits) {
      const next = [...otp];
      next[idx] = "";
      setOtp(next);
      return;
    }
    if (digits.length > 1) {
      const chars = digits.slice(0, 6).split("");
      const next = ["", "", "", "", "", ""];
      chars.forEach((c, i) => {
        next[i] = c;
      });
      setOtp(next);
      inputRefs.current[Math.min(chars.length, 5)]?.focus();
      return;
    }
    const next = [...otp];
    next[idx] = digits;
    setOtp(next);
    if (idx < 5) inputRefs.current[idx + 1]?.focus();
  }

  function handleKeyDown(idx: number, e: React.KeyboardEvent) {
    if (e.key === "Backspace" && !otp[idx] && idx > 0) {
      inputRefs.current[idx - 1]?.focus();
    }
  }

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    const code = otp.join("");
    if (code.length !== 6 || loading) return;
    setError("");
    setLoading(true);

    try {
      const { data } = await apiClient.post<{
        accessToken: string;
        refreshToken: string;
        redirectTo?: string;
        user: User;
      }>("/auth/verify-email", { email, otp: code });

      setStoredTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
      });
      loginStore(data.user, data.accessToken, data.refreshToken, true);

      if (intent === "organiser") {
        router.replace("/organiser/apply");
        return;
      }
      if (redirect && redirect.startsWith("/") && !redirect.startsWith("//")) {
        router.replace(redirect);
        return;
      }
      router.replace(data.redirectTo ?? "/home");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data
        ?.message;
      setError(Array.isArray(msg) ? (msg[0] ?? "Invalid OTP code.") : (msg ?? "Invalid or expired OTP."));
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (cooldown > 0 || resending || !email) return;
    setResending(true);
    setError("");
    setNotice("");
    try {
      const { data } = await apiClient.post<{ message: string; devOtp?: string }>("/auth/resend-otp", {
        email,
      });
      setNotice(data.message);
      if (data.devOtp) setDevCode(data.devOtp);
      setCooldown(60);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? "Could not resend OTP right now.");
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F7F4EE] dark:bg-[#050911] px-4 py-10">
      <div className="w-full max-w-md rounded-3xl ios-glass p-6 sm:p-8 space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <VimsLogo size={44} variant="onLight" />
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">Verify your account</h1>
          <p className="text-xs text-muted-foreground">
            {sentViaEmail && sentViaSms ? (
              <>
                Enter the 6-digit OTP sent to <strong className="text-foreground">{email}</strong> and your registered mobile number.
              </>
            ) : sentViaSms ? (
              <>Enter the 6-digit OTP sent via SMS to your registered mobile number.</>
            ) : (
              <>
                Enter the 6-digit code sent to <strong className="text-foreground">{email || "your email"}</strong>
              </>
            )}
          </p>
        </div>

        {devCode && (
          <div className="rounded-2xl border border-[#0D9488]/30 bg-[#0D9488]/10 px-4 py-2.5 text-center text-xs font-bold text-[#0D9488] dark:text-[#5EEAD4]">
            Local Dev OTP: <span className="font-mono tracking-widest text-sm">{devCode}</span>
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-2xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-5">
          <div className="grid grid-cols-6 gap-2">
            {otp.map((digit, i) => (
              <input
                key={i}
                ref={(el) => {
                  inputRefs.current[i] = el;
                }}
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={digit}
                onChange={(e) => handleChange(i, e.target.value)}
                onKeyDown={(e) => handleKeyDown(i, e)}
                aria-label={`Digit ${i + 1}`}
                className="h-12 w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] text-center text-lg font-extrabold text-foreground focus:border-[#0D9488] focus:outline-none"
              />
            ))}
          </div>

          <button
            type="submit"
            disabled={otp.join("").length !== 6 || loading}
            className="w-full rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white shadow-lg shadow-[#0D9488]/25 hover:brightness-110 disabled:opacity-50"
          >
            {loading ? "Verifying…" : "Verify & Activate Account"}
          </button>
        </form>

        <div className="flex items-center justify-between text-xs pt-2 border-t border-border/60">
          <button
            type="button"
            disabled={cooldown > 0 || resending}
            onClick={handleResend}
            className="font-bold text-[#0D9488] disabled:text-muted-foreground"
          >
            {cooldown > 0 ? `Resend code in ${cooldown}s` : resending ? "Sending…" : "Resend 6-digit OTP"}
          </button>
          <Link href="/login" className="font-semibold text-muted-foreground hover:text-foreground">
            Back to Login
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F7F4EE] dark:bg-[#050911]" />}>
      <VerifyEmailContent />
    </Suspense>
  );
}
