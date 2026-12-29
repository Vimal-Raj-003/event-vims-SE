"use client";

import { Suspense, useState, useRef, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { apiClient, setStoredTokens } from "@/lib/api-client";
import { useAuthStore } from "@/lib/stores/auth-store";
import { VimsLogo } from "@/components/VimsLogo";

function AttendeeVerifyContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  const setActiveEvent = useAuthStore((s) => s.setActiveEvent);

  const email = searchParams.get("email") ?? "";
  const eventId = searchParams.get("eventId") ?? "";
  const eventName = searchParams.get("eventName") ?? "this event";
  const fromQr = searchParams.get("fromQr") === "1";
  const isDev = process.env.NODE_ENV === "development";
  const devOtpParam = isDev ? (searchParams.get("devOtp") ?? "") : "";

  const [otp, setOtp] = useState(() =>
    isDev && devOtpParam.length === 6 ? devOtpParam.split("") : ["", "", "", "", "", ""],
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [resendCooldown, setResendCooldown] = useState(30);
  const [resentCode, setResentCode] = useState(devOtpParam);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (resendCooldown > 0) {
      const t = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [resendCooldown]);

  function handleOtpChange(idx: number, value: string) {
    const digits = value.replace(/\D/g, "");
    if (!digits) {
      const next = [...otp];
      next[idx] = "";
      setOtp(next);
      return;
    }
    // Support pasting full 6-digit OTP directly into any input box
    if (digits.length > 1) {
      const filled = digits.slice(0, 6).split("");
      const next = ["", "", "", "", "", ""];
      filled.forEach((d, i) => {
        next[i] = d;
      });
      setOtp(next);
      inputRefs.current[Math.min(filled.length, 5)]?.focus();
      return;
    }
    const next = [...otp];
    next[idx] = digits;
    setOtp(next);
    if (idx < 5) {
      inputRefs.current[idx + 1]?.focus();
    }
  }

  function handleKeyDown(idx: number, e: React.KeyboardEvent) {
    if (e.key === "Backspace" && !otp[idx] && idx > 0) {
      inputRefs.current[idx - 1]?.focus();
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    const code = otp.join("");
    if (code.length !== 6) return;
    setError("");
    setLoading(true);
    try {
      const { data } = await apiClient.post<{
        accessToken: string;
        refreshToken: string;
        user: {
          id: string;
          email: string;
          name?: string;
          role: string;
          eventId: string;
          profileCompleted?: boolean;
          hasEventConnections?: boolean;
        };
      }>("/auth/attendee/verify-otp", { email, eventId, otp: code });

      setStoredTokens({ accessToken: data.accessToken, refreshToken: data.refreshToken });
      login(
        {
          id: data.user.id,
          email: data.user.email,
          name: data.user.name || email.split("@")[0] || email,
          role: "attendee",
          eventId: data.user.eventId,
        },
        data.accessToken,
        data.refreshToken,
      );
      setActiveEvent(eventId);
      const isCompleted = Boolean(data.user.profileCompleted);
      const hasEventConnections = Boolean(data.user.hasEventConnections);
      useAuthStore.getState().setProfileCompleted(isCompleted);

      // If profile isn't completed OR this attendee hasn't connected with members in THIS event yet
      // (e.g., Organiser pre-registered attendee scanning the QR for the first time),
      // route to Business Details + Connect with Business Members step first!
      if (!isCompleted || (fromQr && !hasEventConnections)) {
        router.replace(
          `/wizard?eventId=${encodeURIComponent(eventId)}&eventName=${encodeURIComponent(eventName)}&verified=1`,
        );
      } else {
        router.replace("/home");
      }
    } catch (err: unknown) {
      const axiosErr = err as { code?: string; response?: { data?: { message?: string } } };
      if (axiosErr.code === "ERR_NETWORK" || axiosErr.code === "ECONNREFUSED") {
        setError("Cannot connect to the server. Please ensure the API is running.");
      } else {
        const msg = axiosErr.response?.data?.message;
        setError(msg ?? "Invalid or expired code. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (resendCooldown > 0) return;
    try {
      const { data } = await apiClient.post<{ otp?: string; otpToken?: string }>(
        "/auth/attendee/request-otp",
        { email, eventId },
      );
      const nextOtp = data?.otpToken ?? data?.otp ?? "";
      setResendCooldown(30);
      if (isDev && nextOtp.length === 6) {
        setResentCode(nextOtp);
        setOtp(nextOtp.split(""));
      } else {
        setOtp(["", "", "", "", "", ""]);
        inputRefs.current[0]?.focus();
      }
    } catch {
      setError("Failed to resend code. Please try again.");
    }
  }

  return (
    <div className="w-full max-w-md rounded-[28px] vims-neo-card p-6 space-y-6">
      <div className="text-center space-y-2.5">
        <div className="vims-neo-badge mx-auto flex h-16 w-16 items-center justify-center rounded-full">
          <VimsLogo size={38} variant="onLight" />
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 px-3 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Registered for {eventName}
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
          Verify your OTP
        </h1>
        <p className="text-xs leading-relaxed text-muted-foreground">
          We sent a 6-digit verification code to{" "}
          <span className="font-bold text-foreground">{email}</span>
        </p>
        {isDev && resentCode && (
          <p className="inline-block rounded-full bg-[#0E1F3D]/8 dark:bg-white/10 px-3.5 py-1 text-[11px] font-bold text-[#0D9488] dark:text-[#5EEAD4] tabular-nums">
            Demo OTP: {resentCode}
          </p>
        )}
      </div>

      <form onSubmit={handleVerify} className="space-y-5">
        <div className="flex justify-center gap-2.5">
          {otp.map((digit, idx) => (
            <input
              key={idx}
              ref={(el) => {
                inputRefs.current[idx] = el;
              }}
              type="text"
              inputMode="numeric"
              autoComplete={idx === 0 ? "one-time-code" : "off"}
              maxLength={6}
              value={digit}
              onChange={(e) => handleOtpChange(idx, e.target.value)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              className="vims-neo-input h-14 w-11 sm:w-12 rounded-2xl text-center text-2xl font-extrabold tabular-nums"
            />
          ))}
        </div>

        {error && (
          <p className="rounded-2xl border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-center text-xs font-semibold text-destructive">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading || otp.join("").length !== 6}
          className="vims-neo-btn w-full rounded-full py-3.5 text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Verifying OTP…" : "Verify & Continue →"}
        </button>
      </form>

      <div className="text-center">
        <p className="text-xs text-muted-foreground">
          Didn&apos;t receive the code?{" "}
          <button
            type="button"
            onClick={handleResend}
            disabled={resendCooldown > 0}
            className="font-bold text-[#0D9488] dark:text-[#5EEAD4] hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground"
          >
            {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}
          </button>
        </p>
      </div>
    </div>
  );
}

function AttendeeVerifyFallback() {
  return (
    <div className="w-full max-w-md py-12 text-center">
      <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#0D9488]/25 border-t-[#0D9488]" />
    </div>
  );
}

export default function AttendeeVerifyPage() {
  return (
    <Suspense fallback={<AttendeeVerifyFallback />}>
      <AttendeeVerifyContent />
    </Suspense>
  );
}
